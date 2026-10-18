/** Бічні ручки: кріплення на вибраних стінках і самі ручки (статична U-скоба чи складна дужка). */
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { isLongSide, type Derived } from "../params.js";
import { FOLD, HINGE_HARDWARE, PRINT, SIDE_HANDLE, TAP_HOLE, type WallSide } from "../schema.js";
import { EPS, type HardwarePiece, SEGMENTS, Scope, dropToBed } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { foldBail } from "./handles.js";
import { capScrew, dia, mirrorPc, nut, place, rotatePc } from "./hardware.js";
import { chamferedPlate } from "./primitives.js";

/** Поворот навколо z, що ставить зібране для лівої стінки (+x) на стінку side. */
const SIDE_TURN: Record<WallSide, number> = { left: 0, front: 90, right: 180, back: 270 };

/** Зовнішня половина розміру корпусу поперек стінки side (від центру до зовнішньої грані). */
const wallHalf = (d: Derived, side: WallSide): number => (isLongSide(side) ? d.shell.width : d.shell.length) / 2;

/**
 * Статична бічна ручка на лівій стінці (+x) у зібраному положенні: суцільна
 * U-пластина (ніжки на бобишках, хват на виліт) однакової товщини, контур
 * заокруглений, скоси по всіх ребрах — як ручка на кришці. Гвинт — від
 * зовнішньої грані крізь ніжку, головка втоплена до «сідла» біля стінки.
 */
function sideHandleLocal(wasm: ManifoldToplevel, s: Scope, d: Derived, o = d.shell.length / 2): Manifold {
  const { Manifold, CrossSection } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const sh = d.sideHandles!;
  const { leg, grip } = sh;
  const rr = SIDE_HANDLE.round;
  const x0 = o + sh.pad;
  const x1 = o + sh.reach;
  const hw = sh.width / 2;
  const rect = (ax: number, bx: number, ay: number, by: number) => k(k(CrossSection.square([bx - ax, by - ay])).translate([ax, ay]));
  const u = k(CrossSection.union([rect(x0, x1, -hw, -hw + leg), rect(x0, x1, hw - leg, hw), rect(x1 - grip, x1, -hw, hw)]));
  // Опуклі кути — заокруглені, увігнуті (ніжка–хват) — галтель.
  const plan = k(k(k(k(u.offset(-rr, "Round", 2, SEGMENTS)).offset(rr, "Round", 2, SEGMENTS)).offset(rr * 1.5, "Round", 2, SEGMENTS)).offset(-rr * 1.5, "Round", 2, SEGMENTS));
  const plate = k(chamferedPlate(wasm, s, plan, sh.height, PRINT.handleChamfer).translate([0, 0, sh.zTop - sh.height]));
  const alongX = (len: number, r: number, x: number, y: number) =>
    k(k(k(Manifold.cylinder(len, r, r, SEGMENTS)).rotate([0, 90, 0])).translate([x, y, sh.zc]));
  const cuts = sh.ys.flatMap((y) => [alongX(x1 - x0 + 2, sh.hole / 2, x0 - 1, y), alongX(x1 - x0 - sh.seat + 1, (sh.head + 0.6) / 2, x0 + sh.seat, y)]);
  return k(Manifold.difference([plate, ...cuts]));
}

/** Статична бічна ручка для друку: пластиною на столі. */
export function sideHandleForPrint(wasm: ManifoldToplevel, s: Scope, d: Derived): Manifold {
  return dropToBed(s, s.keep(sideHandleLocal(wasm, s, d).rotate([180, 0, 0])));
}

/**
 * Дужка складної бічної ручки — та сама, що складна на кришці (foldBail),
 * з горбиками фіксатора на внутрішніх гранях ніг і вільним отвором під
 * болт. assembled — складена на лівій стінці (+x): ноги звисають від осі
 * вздовж стінки; інакше — пласко для друку.
 */
export function sideFoldBail(wasm: ManifoldToplevel, s: Scope, d: Derived, assembled: boolean, o = d.shell.length / 2): Manifold {
  const { Manifold } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const sh = d.sideHandles!;
  const xin = sh.bail / 2 - sh.post;
  const bumps = [-1, 1].map((sx) => k(k(Manifold.sphere(FOLD.detentR, 24)).translate([sx * xin, -FOLD.detentAt, 0])));
  const hole = k(k(k(Manifold.cylinder(sh.bail + 2, sh.hole / 2, sh.hole / 2, SEGMENTS)).rotate([0, 90, 0])).translate([-sh.bail / 2 - 1, 0, 0]));
  const local = k(Manifold.difference([k(Manifold.union([foldBail(wasm, s, sh.bail, sh.arm, sh.T, sh.post, sh.grip), ...bumps])), hole]));
  if (!assembled) return local;
  // (x, y, z) → (z, x, y): вісь уздовж стінки (y), ноги — донизу.
  return k(k(local.rotate([90, 0, 90])).translate([o + sh.axisX, 0, sh.pivotZ]));
}

/** Бічна ручка в зібраному положенні на стінці side (статична чи складена дужка). */
export function sideHandleOn(wasm: ManifoldToplevel, s: Scope, d: Derived, side: WallSide): Manifold {
  const o = wallHalf(d, side);
  const one = d.sideHandles!.fold ? sideFoldBail(wasm, s, d, true, o) : sideHandleLocal(wasm, s, d, o);
  return s.keep(one.rotate([0, 0, SIDE_TURN[side]]));
}

/**
 * Складні бічні ручки: вушка завіс із болтами на коротких стінках. Звичайні —
 * головка втоплена у зовнішнє вушко, гайка (чи різьба) у внутрішньому; тонкі
 * (як у завіс захищеного) — головка ззовні, болт у різьбу в обох вушках,
 * у кулачку дужки отвір вільний.
 */
export function sideFoldMounts(c: BuildCtx, body: Manifold, hw: HardwarePiece[]): Manifold {
  const { d } = c;
  for (const side of d.sideHandles!.sides) body = sideFoldMountsOn(c, body, hw, side);
  return body;
}

/** Вушка складної ручки на одній стінці: будуються для +x і повертаються на side. */
function sideFoldMountsOn(c: BuildCtx, body: Manifold, hw: HardwarePiece[], side: WallSide): Manifold {
  const { p, d, k, Manifold, box, union, diff, HW } = c;
  const sh = d.sideHandles!;
  const hwSide: HardwarePiece[] = [];
    const g = sh.gap;
    const xw = wallHalf(d, side);
    const xa = xw + sh.axisX;
    const pz = sh.pivotZ;
    const R = sh.knuckle;
    const hb = sh.bail / 2;
    const alongY = (rad: number, y0: number, y1: number, x: number, z: number, segs = SEGMENTS) =>
      k(k(k(k(Manifold.cylinder(y1 - y0, rad, rad, segs)).rotate([0, 0, 90])).rotate([-90, 0, 0])).translate([x, y0, z]));
    const knuckle = (y0: number, y1: number): Manifold => {
      const cyl = alongY(R, y0, y1, xa, pz);
      const lower = k(cyl.intersect(box([2 * R + 2, y1 - y0 + 2, R + 1], [xa, (y0 + y1) / 2, pz - (R + 1) / 2])));
      const strip = box([0.5, y1 - y0, sh.drop], [xw - 0.25, (y0 + y1) / 2, pz - sh.drop / 2]);
      return k(k(Manifold.union([k(Manifold.hull([lower, strip])), cyl])).trimByPlane([0, 0, 1], 0));
    };
    const adds: Manifold[] = [];
    const cuts: Manifold[] = [];
    const nutR = (sh.nut + 0.3) / Math.sqrt(3);
    for (const sy of [1, -1]) {
      // Будуємо для ноги з +y і віддзеркалюємо для −y.
      const legIn = hb - sh.post;
      const yOut = hb + g + sh.seg;
      const yIn = legIn - g - sh.seg;
      const here: Manifold[] = [
        knuckle(hb + g, yOut),
        knuckle(yIn, legIn - g),
      ];
      const tap = TAP_HOLE[p.sideHandles.screw] / 2;
      const axle = sh.thin
        ? // Тонкі: різьба в обох вушках (між ними — кулачок дужки з вільним отвором).
          [alongY(tap, yIn - 1, yOut + 1, xa, pz)]
        : [
            // Без гайки — у внутрішньому вушку отвір під різьбу.
            alongY(sh.hole / 2, sh.nutOn ? yIn - 1 : legIn - g - EPS, yOut + 1, xa, pz),
            alongY(sh.head / 2 + 0.15, yOut - sh.headH, yOut + 1, xa, pz),
            sh.nutOn ? alongY(nutR, yIn - 1, yIn + sh.nutDepth, xa, pz, 6) : alongY(tap, yIn - 1, legIn - g + EPS, xa, pz),
          ];
      const holes = [
        ...axle,
        k(k(Manifold.sphere(FOLD.detentDimple, 24)).translate([xa, legIn, pz - FOLD.detentAt])),
        k(k(Manifold.sphere(FOLD.detentDimple, 24)).translate([xa + FOLD.detentAt, legIn, pz])),
      ];
      const my = (m: Manifold) => (sy > 0 ? m : k(m.mirror([0, 1, 0])));
      adds.push(...here.map(my));
      cuts.push(...holes.map(my));
      if (HW) {
        const d0 = dia(p.sideHandles.screw);
        const hwNut = nut(d0, sh.nut, HINGE_HARDWARE[p.sideHandles.screw].nutH);
        const pcs: HardwarePiece[] = [
          // Болт і гайка — у вушках корпусу: лишаються з ним, виходять уздовж осі.
          // Тонкі — головка ззовні вушка; звичайні — втоплена на headH.
          { ...place(capScrew(d0, sh.head, sh.headH, sh.bolt), "-y", [xa, sh.thin ? yOut + sh.headH : yOut, pz]), pull: [0, 1, 0], clear: sh.bolt + sh.headH },
        ];
        if (sh.nutOn) pcs.push({ ...place(hwNut, "y", [xa, yIn + sh.nutDepth - HINGE_HARDWARE[p.sideHandles.screw].nutH, pz], 90), pull: [0, -1, 0] });
        hwSide.push(...(sy > 0 ? pcs : pcs.map((pc) => mirrorPc(pc, 1))));
      }
    }
    const turn = (m: Manifold) => k(m.rotate([0, 0, SIDE_TURN[side]]));
    body = diff(union([body, ...adds.map(turn)]), cuts.map(turn));
  hw.push(...hwSide.map((pc) => rotatePc(pc, SIDE_TURN[side])));
  return body;
}

/** Статичні бічні ручки: бобишки, отвори й гнізда гайок на коротких стінках. */
export function sideStaticMounts(c: BuildCtx, body: Manifold, hw: HardwarePiece[]): Manifold {
  const { d } = c;
  for (const side of d.sideHandles!.sides) body = sideStaticMountsOn(c, body, hw, side);
  return body;
}

/** Бобишки, отвори й гнізда на одній стінці: будуються для +x і повертаються на side. */
function sideStaticMountsOn(c: BuildCtx, body: Manifold, hw: HardwarePiece[], side: WallSide): Manifold {
  const { p, d, k, Manifold, L, W, box, union, diff, HW } = c;
  const sh = d.sideHandles!;
  const hwSide: HardwarePiece[] = [];
    const adds: Manifold[] = [];
    const cuts: Manifold[] = [];
    const { leg } = sh;
    const legH = sh.height;
    const xo = wallHalf(d, side);
    const xi = (isLongSide(side) ? W : L) / 2;
    const alongX = (m: Manifold): Manifold => k(m.rotate([0, 90, 0]));
    for (const y of sh.ys) {
      if (sh.pad > 0) {
        // Площина під ніжку — на всю її висоту (гвинт і головка — у ній, навіть
        // коли бобишка висока, як у захищеного); під нею — скіс 45° до стінки
        // (друк без підтримок).
        const z0 = sh.zTop - legH;
        adds.push(
          k(
            Manifold.hull([
              box([sh.pad + 0.5, leg, legH], [xo + (sh.pad - 0.5) / 2, y, z0 + legH / 2]),
              box([0.5, leg, legH + sh.pad], [xo - 0.25, y, z0 - sh.pad + (legH + sh.pad) / 2]),
            ]),
          ),
        );
      }
      // Крізь стінку з бобишкою: з гайкою — вільний отвір і гніздо гайки з
      // боку порожнини; без гайки — отвір під різьбу в пластику.
      const len = xo + sh.pad + 1 - (xi - 1);
      const rh = (sh.nutOn ? sh.hole : sh.tap) / 2;
      cuts.push(k(alongX(k(Manifold.cylinder(len, rh, rh, SEGMENTS))).translate([xi - 1, y, sh.zc])));
      if (sh.nutOn) {
        const r = (sh.nut + 0.3) / Math.sqrt(3);
        const depth = sh.nutH + 0.3 + SIDE_HANDLE.slot;
        cuts.push(k(alongX(k(Manifold.cylinder(depth, r, r, 6))).translate([xi - SIDE_HANDLE.slot, y, sh.zc])));
      }
      if (HW) {
        // Гвинт від утопленої головки в ніжці до внутрішньої грані стінки; гайка — у гнізді.
        const d0 = dia(p.sideHandles.screw);
        const xs = xo + sh.pad + sh.seat;
        // Виходить крізь ніжку назовні — на весь виліт.
        hwSide.push({ ...place(capScrew(d0, sh.head, sh.headH, sh.screwLength), "-x", [xs + sh.headH, y, sh.zc]), pull: [1, 0, 0], follow: "side", side, clear: sh.reach + d.wall });
        // Гайка лишається в гнізді стінки — виходить у порожнину.
        if (sh.nutOn) hwSide.push({ ...place(nut(d0, sh.nut, sh.nutH), "x", [xi, y, sh.zc]), pull: [-1, 0, 0] });
      }
    }
    const turn = (m: Manifold) => k(m.rotate([0, 0, SIDE_TURN[side]]));
    body = diff(adds.length ? union([body, ...adds.map(turn)]) : body, cuts.map(turn));
  hw.push(...hwSide.map((pc) => rotatePc(pc, SIDE_TURN[side])));
  return body;
}
