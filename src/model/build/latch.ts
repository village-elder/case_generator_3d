/** Защіпки: деталі в локальній системі, розстановка по стінках, вісь для прев'ю. */
import type { CrossSection, Manifold, ManifoldToplevel, Vec3 } from "manifold-3d";
import { type Derived, type LatchInstance } from "../params.js";
import { BAND, FIN, HINGE_HARDWARE, LATCH_CLEAR, RUGGED, TAP_HOLE } from "../schema.js";
import { type CaseParts, EPS, SEGMENTS, Scope, dropToBed, layoutRow, rotateEuler } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { capScrew, dia, mirrorPc, nut, place } from "./hardware.js";

/** З локальної системи защіпки (стінка — площина y = 0, назовні +y) на її стінку. */
export function placeLatch(s: Scope, m: Manifold, inst: LatchInstance): Manifold {
  const deg = latchTurn(inst);
  const moved = s.keep(m.translate([inst.at, inst.wall, 0]));
  return deg ? s.keep(moved.rotate([0, 0, deg])) : moved;
}

/** Поворот локальної системи защіпки на її стінку, градуси навколо z. */
function latchTurn(inst: LatchInstance): number {
  return inst.n[1] === 1 ? 0 : inst.n[1] === -1 ? 180 : inst.n[0] === 1 ? -90 : 90;
}

/**
 * Осі защіпок у світових координатах (для прев'ю: відкидання назовні) і
 * нормалі їхніх стінок. Відкидна стоїть над віссю, з гачком — висить під
 * нею, тож обертаються в протилежні боки: обидві — низом/верхом назовні.
 */
export function latchPivots(d: Derived): { origin: Vec3; axis: Vec3; out: Vec3 }[] {
  const la = d.latch;
  if (!la) return [];
  return la.instances.map((inst) => {
    // Точка осі в локальній системі (at, wall + axleOut) → поворот на стінку.
    const a = (latchTurn(inst) * Math.PI) / 180;
    const lx = inst.at;
    const ly = inst.wall + la.axleOut;
    const x = lx * Math.cos(a) - ly * Math.sin(a);
    const y = lx * Math.sin(a) + ly * Math.cos(a);
    const sg = la.fin ? -1 : 1;
    return { origin: [x, y, la.axleZ], axis: [-sg * inst.n[1], sg * inst.n[0], 0], out: [inst.n[0], inst.n[1], 0] };
  });
}

/**
 * Защіпка в локальній системі: стінка (з ребрами) — площина y = 0, назовні
 * +y, x — уздовж стінки від центру защіпки.
 *  - ears: два вушка з отвором під гвинт-вісь, гніздом головки й гайки;
 *  - latch: окрема деталь — втулка, пластина, губа вгорі, язичок;
 *  - hook: зачеп на кришці — верх його — дуга з центром на осі, губа
 *    защіпки лягає на нього з зазором по такій самій дузі.
 */
export function latchLocalParts(wasm: ManifoldToplevel, s: Scope, d: Derived): { ears: Manifold; latch: Manifold; hook: Manifold } {
  const { Manifold } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const la = d.latch!;
  if (la.fin) return ruggedLatchParts(wasm, s, d);
  const ribs = d.variant.out;
  const R = la.knuckle;
  const ya = la.axleOut;
  const za = la.axleZ;
  const w = la.width;
  const g = la.gap;
  const span = w + 2 * g + 2 * la.ear;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Manifold =>
    k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
  const alongX = (rad: number, x0: number, x1: number, segs = SEGMENTS) =>
    k(k(k(Manifold.cylinder(x1 - x0, rad, rad, segs)).rotate([0, 90, 0])).translate([x0, ya, za]));

  // Вушка: hull втулки й полоски в стінці — знизу скіс 45° до стінки.
  const drop = ya + ribs + R * Math.SQRT2;
  const ears: Manifold[] = [];
  for (const [x0, x1] of [
    [-span / 2, -w / 2 - g],
    [w / 2 + g, span / 2],
  ]) {
    const strip = box(x0, x1, -ribs - 0.5, -ribs, Math.max(0, za - drop), za);
    ears.push(k(k(Manifold.hull([alongX(R, x0, x1), strip])).trimByPlane([0, 0, 1], 0)));
  }
  // Без гайки — дальнє вушко з отвором під різьбу.
  const nutOn = la.withNut;
  const earCuts = [
    alongX(la.hole / 2, -span / 2 - 1, nutOn ? span / 2 + 1 : w / 2 + g + EPS, 32),
    alongX(la.head / 2 + 0.15, -span / 2 - 1, -span / 2 + la.headH, 32),
    nutOn
      ? alongX((la.nut + 0.3) / Math.sqrt(3), span / 2 - la.nutDepth, span / 2 + 1, 6)
      : alongX(TAP_HOLE[la.screw] / 2, w / 2 + g - EPS, span / 2 + 1, 32),
  ];
  const earsM = k(Manifold.difference([k(Manifold.union(ears)), ...earCuts]));

  // Зачеп: від стінки кришки до (пластина − зазор), верх — дуга радіусом rc.
  const yOut = la.stand - LATCH_CLEAR;
  const rc = Math.hypot(ya - yOut, la.catchTop - za);
  const hook = k(box(-w / 2, w / 2, -ribs - 0.6, yOut, la.catchBase, la.catchTop + 1).intersect(alongX(rc, -w / 2 - 1, w / 2 + 1, 96)));

  // Защіпка: втулка + пластина + губа (низ — дуга rc + зазор) + язичок.
  const T = la.plate;
  const lipIn = 0.4;
  const lip = k(box(-w / 2, w / 2, lipIn, la.stand + EPS, za, la.top).subtract(alongX(rc + LATCH_CLEAR, -w / 2 - 1, w / 2 + 1, 96)));
  const latch = k(
    Manifold.difference([
      k(
        Manifold.union([
          alongX(R, -w / 2, w / 2),
          box(-w / 2, w / 2, la.stand, la.stand + T, za, la.top),
          lip,
          box(-w / 2, w / 2, la.stand + T - EPS, la.stand + T + 2.5, la.top - 2, la.top),
        ]),
      ),
      alongX(la.hole / 2, -w / 2 - 1, w / 2 + 1, 32),
    ]),
  );
  return { ears: earsM, latch, hook };
}

/**
 * Замок захищеного кейса (як у кейса-валізи), у локальній системі защіпки
 * (x — уздовж стінки, y — від зовнішньої грані поясу назовні, z — як є):
 * вушка корпусу й кришки — по ребрах пари (профіль RUGGED), гвинти M3 у
 * різьбу у вушках; защіпка між ними — кільце на осі у вушках кришки
 * (вільно), перемичка ззовні, С-гачок на гвинті корпусу (паща — до стінки,
 * вужча за гвинт — клацає) і язичок-важіль донизу.
 */
function ruggedLatchParts(wasm: ManifoldToplevel, s: Scope, d: Derived): { ears: Manifold; latch: Manifold; hook: Manifold } {
  const { Manifold, CrossSection } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const zs = d.seamZ;
  const R = RUGGED.R;
  const P = RUGGED.lPivot;
  const A = RUGGED.lAxle;
  const a = d.variant.out + 0.5; // у стінку
  const pair = d.latch!.pair ?? FIN.pair;
  const span = pair + FIN.t;
  const circ = (r: number, u: number, v: number) => k(k(CrossSection.circle(r, SEGMENTS)).translate([u, v]));
  const rect = (u0: number, u1: number, v0: number, v1: number) => k(k(CrossSection.square([u1 - u0, v1 - v0])).translate([u0, v0]));
  /** Профіль (u, v від стику) → тіло вздовж x від x0 до x1. */
  const solid = (cs: CrossSection, x0: number, x1: number) => k(k(k(cs.extrude(x1 - x0)).rotate([90, 0, 90])).translate([x0, 0, zs]));
  const ear = (dir: 1 | -1) => {
    const pts: [number, number][] = [[-a, 0], [-a, dir * (RUGGED.lV + 2 * P + a)], [2 * P, dir * RUGGED.lV], [2 * P, dir * R], [P, 0]];
    return k(k(new CrossSection([pts], "NonZero")).add(circ(R, P, dir * R)));
  };
  const alongX = (r: number, v: number) => k(k(k(Manifold.cylinder(span + 2, r, r, SEGMENTS)).rotate([0, 90, 0])).translate([-span / 2 - 1, P, zs + v]));
  const pairs = (cs: CrossSection) => [-pair / 2, pair / 2].map((x) => solid(cs, x - FIN.t / 2, x + FIN.t / 2));
  const tap = TAP_HOLE.M3 / 2;
  const ears = k(k(Manifold.difference([k(Manifold.union(pairs(ear(-1)))), alongX(tap, -A)])).trimByPlane([0, 0, 1], 0));
  const hook = k(k(Manifold.difference([k(Manifold.union(pairs(ear(1)))), alongX(tap, A)])).trimByPlane([0, 0, -1], -d.shell.height));

  // Защіпка: кільце на осі у вушках кришки, перемичка, С-гачок на гвинті
  // корпусу (центр на 0,1 мм ближче до осі), язичок-важіль донизу.
  const hv = -(A - 0.1);
  const ring = k(circ(4, P, A).subtract(circ(HINGE_HARDWARE.M3.hole / 2, P, A)));
  const cHook = k(k(circ(3.6, P, hv).subtract(circ(1.6, P, hv))).subtract(rect(P - 5, P, hv - 1.25, hv + 1.25)));
  // Перемичка й язичок — одна смуга (без сходинок під гачком), кінець язичка заокруглений.
  const arm = rect(P + 1.4, P + 3.4, hv - 10.5, A);
  const tail = circ(1, P + 2.4, hv - 10.5);
  const prof = k(CrossSection.union([ring, cHook, arm, tail]));
  const wl = pair - FIN.t - 1; // між вушками, з зазором 0,5
  // Отвори: вісь і зів гачка (перемичка не заходить у місце гвинта зачепу).
  const latch = solid(k(k(prof.subtract(circ(HINGE_HARDWARE.M3.hole / 2, P, A))).subtract(circ(1.6, P, hv))), -wl / 2, wl / 2);
  return { ears, latch, hook };
}

/**
 * Защіпки для друку: кожна стоїть на торці (профіль на столі, отвір під
 * вісь вертикальний — без звисів), кілька — в ряд.
 */
export function latchForPrint(wasm: ManifoldToplevel, s: Scope, d: Derived): Manifold {
  const one = s.keep(latchLocalParts(wasm, s, d).latch.rotate([0, 90, 0]));
  const row = layoutRow(s, d.latch!.instances.map(() => one), 6);
  return row.length === 1 ? dropToBed(s, row[0]) : dropToBed(s, s.keep(wasm.Manifold.union(row)));
}

/** Кріплення защіпки: з локальної системи защіпки на її місце (як placeLatch). */
function latchPiece<T extends { at: Vec3; axis: Vec3; ref: Vec3 }>(pc: T, inst: LatchInstance): T {
  const deg = latchTurn(inst);
  const at: Vec3 = [pc.at[0] + inst.at, pc.at[1] + inst.wall, pc.at[2]];
  const r = (v: Vec3) => rotateEuler(v, [0, 0, deg]);
  return { ...pc, at: r(at), axis: r(pc.axis), ref: r(pc.ref) };
}

/** Защіпки: вушка на корпусі, зачіп / вушка на кришці, деталь защіпки й кріплення для прев'ю. */
export function latches(c: BuildCtx, parts: CaseParts, body: Manifold, lid: Manifold): void {
  const { wasm, s, p, d, Manifold, zs, prism, union, diff, HW, hw, sealOn, sealRing } = c;
  if (!d.latch) return;
    const lp = latchLocalParts(wasm, s, d);
    const bodyAdd: Manifold[] = [];
    const lidAdd: Manifold[] = [];
    for (const inst of d.latch.instances) {
      bodyAdd.push(placeLatch(s, lp.ears, inst));
      lidAdd.push(placeLatch(s, lp.hook, inst));
    }
    // Захищений: вушка замка заходять у пояс — паз ущільнення прорізаємо знову.
    parts.body = sealOn ? diff(union([body, ...bodyAdd]), [prism(sealRing(BAND.w), zs - BAND.depth, BAND.depth + 1)]) : union([body, ...bodyAdd]);
    parts.lid = union([lid, ...lidAdd]);
    parts.latch = union(d.latch.instances.map((inst) => placeLatch(s, lp.latch, inst)));
    if (HW) {
      // Гвинт-вісь у вушках: головка втоплена з одного боку, гайка — з іншого.
      const la = d.latch;
      const span = la.width + 2 * la.gap + 2 * la.ear;
      const d0 = dia(p.latch.screw);
      const nutH = HINGE_HARDWARE[p.latch.screw].nutH;
      const screwL = place(capScrew(d0, la.head, la.headH, la.screwLength), "x", [-span / 2, la.axleOut, la.axleZ]);
      const nutL = place(nut(d0, la.nut, nutH), "x", [span / 2 - la.nutDepth, la.axleOut, la.axleZ]);
      // З гачком: два гвинти (вісь у вушках кришки й зачіп у корпусі), головка ззовні вушка.
      const finScrews = la.fin
        ? [la.axleZ, d.seamZ - RUGGED.lAxle].map((z) => place(capScrew(d0, la.head, la.headH, la.screwLength), "x", [-span / 2 - la.headH, la.axleOut, z]))
        : [];
      for (const inst of la.instances) {
        if (la.fin) {
          const a = (latchTurn(inst) * Math.PI) / 180;
          // Гвинти — ззовні: головка з боку ближчого кута стінки (посередині — як є).
          const sx = inst.at > 0 ? 1 : -1;
          // Перший гвинт — вісь у вушках кришки: рухається з кришкою.
          finScrews.forEach((sc, i) =>
            hw.push({ ...latchPiece(sx > 0 ? mirrorPc({ ...sc, pull: [0, 0, 0] }, 0) : sc, inst), pull: [sx * Math.cos(a), sx * Math.sin(a), 0], clear: la.screwLength + la.headH, upper: i === 0 }),
          );
          continue;
        }
        // Напрямок виходу — повернутий разом із защіпкою навколо z.
        const a = (latchTurn(inst) * Math.PI) / 180;
        const pull = (sx: number): Vec3 => [sx * Math.cos(a), sx * Math.sin(a), 0];
        hw.push({ ...latchPiece(screwL, inst), pull: pull(-1), clear: la.screwLength + la.headH });
        if (la.withNut) hw.push({ ...latchPiece(nutL, inst), pull: pull(1) });
      }
    }
}
