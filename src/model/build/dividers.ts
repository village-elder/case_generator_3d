/** Окремі перегородки: планки решітки «в замок» і знімні шматки в пазах; спільні відступи від стінок. */
import type { Manifold, ManifoldToplevel } from "manifold-3d";
import { type Derived } from "../params.js";
import { type Piece, nodeAcross, nodeSide, pieces } from "../dividers.js";
import { BIN_GAP, type CaseParams, DIVIDER_T, PRINT, STRIP_SLOT_GAP } from "../schema.js";
import { EPS, Scope, dropToBed } from "./core.js";
import { cornerKeepouts } from "./magnets.js";

/** Штабель із тонким дном: поребрик усередині біля дна (ширина від стінки, верх). */
export function stackCurb(p: CaseParams, d: Derived): { w: number; top: number } | null {
  const depth = d.lipHeight + d.joinGap;
  if (p.lid.type !== "none" || d.floor >= depth + PRINT.minSkin) return null;
  return { w: d.joinGap + PRINT.minWall, top: depth + PRINT.minSkin };
}

/** Відступ окремих деталей від стінок кейса: 0,5 мм, у штабелі — ще й за поребриком. */
export function innerWallGap(p: CaseParams, d: Derived): number {
  return BIN_GAP + (stackCurb(p, d)?.w ?? 0);
}

export interface StripPart {
  m: Manifold;
  /** Однакові планки мають однаковий ключ. */
  key: string;
  long: boolean;
  length: number;
  /**
   * Знімні: з якого боку (знак поперечної осі) напрямні пазів — для
   * орієнтації при друці: −1 / 1 — з одного, 2 — з обох, 0 — немає.
   */
  rails?: -1 | 0 | 1 | 2;
}

/**
 * Решітка «в замок»: планки 1,6 мм від дна до висоти перегородок, з
 * відступом від стінок. Довгі (уздовж x, rows − 1 шт) — з прорізами згори,
 * короткі (уздовж y, cols − 1 шт) — знизу, кожен проріз на ½ висоти з
 * зазором 0,3 мм. Біля консолей магнітів — виріз угорі.
 */
export function buildStrips(wasm: ManifoldToplevel, s: Scope, p: CaseParams, d: Derived): StripPart[] {
  const { Manifold } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const dl = d.dividers!;
  const { rows, cols } = p.dividers;
  const L = p.length;
  const W = p.width;
  const cw = L / cols;
  const rh = W / rows;
  const f = d.floor;
  const top = dl.top;
  const H = top - f;
  const t = DIVIDER_T;
  const g = STRIP_SLOT_GAP;
  // Від стінки (0,5 мм); у штабелі з поребриком — унизу на кінцях виріз під нього.
  const wg = BIN_GAP;
  const curb = stackCurb(p, d);
  const slot = t + g;
  const zMid = f + H / 2;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Manifold =>
    k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
  const ko = cornerKeepouts(p, d);
  const corbels = ko && top > ko.low ? ko.rects.map((q) => box(q.x0, q.x1, q.y0, q.y1, ko.low, top + 1)) : [];

  const out: StripPart[] = [];
  const add = (m: Manifold, long: boolean, length: number) => {
    const b = m.boundingBox();
    const size = b.max.map((v, i) => Math.round((v - b.min[i]) * 20)).join("x");
    out.push({ m, long, length, key: `${long ? "L" : "S"}|${size}|${Math.round(m.volume() * 10)}`});
  };
  for (let i = 1; i < rows; i++) {
    const y = -W / 2 + i * rh;
    const cuts: Manifold[] = [...corbels];
    for (let j = 1; j < cols; j++) {
      const x = -L / 2 + j * cw;
      cuts.push(box(x - slot / 2, x + slot / 2, y - t, y + t, zMid - g / 2, top + 1));
    }
    if (curb) {
      const a = curb.w + g;
      cuts.push(box(-L / 2 - 1, -L / 2 + a, y - t, y + t, f - 1, curb.top + g / 2), box(L / 2 - a, L / 2 + 1, y - t, y + t, f - 1, curb.top + g / 2));
    }
    const plate = box(-L / 2 + wg, L / 2 - wg, y - t / 2, y + t / 2, f, top);
    add(cuts.length ? k(Manifold.difference([plate, ...cuts])) : plate, true, L - 2 * wg);
  }
  for (let j = 1; j < cols; j++) {
    const x = -L / 2 + j * cw;
    const cuts: Manifold[] = [...corbels];
    for (let i = 1; i < rows; i++) {
      const y = -W / 2 + i * rh;
      cuts.push(box(x - t, x + t, y - slot / 2, y + slot / 2, f - 1, zMid + g / 2));
    }
    if (curb) {
      const a = curb.w + g;
      cuts.push(box(x - t, x + t, -W / 2 - 1, -W / 2 + a, f - 1, curb.top + g / 2), box(x - t, x + t, W / 2 - a, W / 2 + 1, f - 1, curb.top + g / 2));
    }
    const plate = box(x - t / 2, x + t / 2, -W / 2 + wg, W / 2 - wg, f, top);
    add(cuts.length ? k(Manifold.difference([plate, ...cuts])) : plate, false, W - 2 * wg);
  }
  return out;
}

/**
 * Межі й вузли знімного шматка (спільне для корпусу й шматків): вісь u
 * (y для вертикальних, x для горизонтальних), лінія pos, кінці тіла шматка
 * (main — на всю висоту, low — низ біля поребрика штабеля), межі паза в
 * дні, кінці біля стінки й напрямні на цьому шматку (u вузла й бік).
 *
 * Кінці: стінка — до грані стінки (−зазор), між її напрямними; стик із
 * суцільною («cross») — до її грані (−зазор), між напрямними на ній; кут
 * «Г» («side») — вертикаль так само, а горизонталь виходить за кут настільки,
 * щоб на ній умістились напрямні для вертикалі; вільний кінець — до вузла.
 */
export function pieceLayout(p: CaseParams, d: Derived, pc: Piece) {
  const { rows, cols } = p.dividers;
  const t = DIVIDER_T;
  const g = STRIP_SLOT_GAP;
  const sl = t + g;
  const step = pc.v ? p.width / rows : p.length / cols;
  const half = pc.v ? p.width / 2 : p.length / 2;
  const pos = pc.v ? -p.length / 2 + (pc.line + 1) * (p.length / cols) : -p.width / 2 + (pc.line + 1) * (p.width / rows);
  const at = (n: number) => -half + n * step;
  const curb = stackCurb(p, d);
  // corner — кут «Г»: галтель лише біля напрямної з боку довгої частини (−end).
  const rails: { u: number; side: -1 | 1; corner?: -1 | 1 }[] = [];
  const wallEnds: (-1 | 1)[] = [];
  const end = (n: number, sign: -1 | 1) => {
    const kind = nodeAcross(p, pc, n);
    if (kind === "wall") {
      wallEnds.push(sign);
      return { main: sign * (half - g / 2), low: sign * (half - (curb?.w ?? 0) - g / 2), groove: sign * (half - (curb?.w ?? -EPS)) };
    }
    if (kind === "side" && !pc.v) {
      // Кут «Г»: горизонталь — носій паза для вертикалі.
      const side = nodeSide(p, pc, n);
      if (side) rails.push({ u: at(n), side, corner: sign });
      const u = at(n) + sign * (sl / 2 + RAIL_W);
      return { main: u, low: u, groove: u + sign * g };
    }
    const u = kind === "none" ? at(n) : at(n) - sign * (t / 2 + g / 2);
    // Паз у дні доходить до осі перпендикулярного паза (зливається з ним), але
    // не далі: інакше за дальнім краєм того паза лишався зубчик у дні.
    return { main: u, low: u, groove: kind === "none" ? u : at(n) };
  };
  const e0 = end(pc.a, -1);
  const e1 = end(pc.b, 1);
  // Внутрішні вузли: перпендикулярні шматки закінчуються на цьому — напрямні
  // з їхнього боку (з обох, якщо перетин «+»).
  for (let n = pc.a + 1; n < pc.b; n++) {
    const kind = nodeAcross(p, pc, n);
    if (kind === "cross") rails.push({ u: at(n), side: -1 }, { u: at(n), side: 1 });
    else if (kind === "side") {
      const side = nodeSide(p, pc, n);
      if (side) rails.push({ u: at(n), side });
    }
  }
  return { pos, half, at, e0, e1, rails, wallEnds, groove: [e0.groove, e1.groove] as [number, number] };
}

/**
 * Знімні перегородки: шматок на кожну ділянку лінії (див. pieces). Низ
 * заходить у паз у дні; кінці стоять у пазах із напрямних — на стінці
 * корпусу або на суцільній перегородці; на суцільній навпроти кожного стику
 * — дві напрямні на всю висоту (паз 1,6 + 0,3, відкритий згори). Біля
 * консолей магнітів — виріз.
 */
export function buildPieces(wasm: ManifoldToplevel, s: Scope, p: CaseParams, d: Derived): StripPart[] {
  const { Manifold } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const dl = d.dividers!;
  const t = DIVIDER_T;
  const g = STRIP_SLOT_GAP;
  const sl = t + g;
  const bottom = d.floor - dl.floorSlot + g / 2;
  const top = dl.top;
  // Штабель із поребриком: біля стінки низ шматка — перед поребриком.
  const curb = stackCurb(p, d);
  const lowTop = curb ? Math.max(bottom, curb.top + g / 2) : bottom;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): Manifold =>
    k(k(Manifold.cube([x1 - x0, y1 - y0, z1 - z0])).translate([Math.min(x0, x1), Math.min(y0, y1), z0]));
  const ko = cornerKeepouts(p, d);
  const corbels = ko && top > ko.low ? ko.rects.map((q) => box(q.x0, q.x1, q.y0, q.y1, ko.low, top + 1)) : [];

  const out: StripPart[] = [];
  for (const pc of pieces(p)) {
    const lay = pieceLayout(p, d, pc);
    const { pos, e0, e1 } = lay;
    // Уздовж осі u (x для горизонтальних, y для вертикальних), поперек — w.
    const block = (u0: number, u1: number, w0: number, w1: number, z0: number, z1: number) =>
      pc.v
        ? box(Math.min(w0, w1), Math.max(w0, w1), Math.min(u0, u1), Math.max(u0, u1), z0, z1)
        : box(Math.min(u0, u1), Math.max(u0, u1), Math.min(w0, w1), Math.max(w0, w1), z0, z1);
    const parts: Manifold[] = [block(e0.low, e1.low, pos - t / 2, pos + t / 2, bottom, top), block(e0.main, e1.main, pos - t / 2, pos + t / 2, lowTop, top)];
    const railSides = new Set<number>();
    for (const r of lay.rails) {
      railSides.add(r.side);
      const w0 = pos + r.side * (t / 2 - 0.1);
      const w1 = pos + r.side * (t / 2 + RAIL_DEPTH);
      for (const a of [-1, 1]) {
        parts.push(block(r.u + a * (sl / 2), r.u + a * (sl / 2 + RAIL_W), w0, w1, d.floor + g / 2, top));
        // Галтель до грані перегородки — зовні; у куті «Г» — лише з боку довгої частини.
        if (!r.corner || a === -r.corner) parts.push(railBrace(wasm, s, r.u + a * (sl / 2 + RAIL_W), pos + r.side * (t / 2), a, r.side, d.floor + g / 2, top, !pc.v));
      }
    }
    const solid = k(Manifold.union(parts));
    const m = corbels.length ? k(Manifold.difference([solid, ...corbels])) : solid;
    const b = m.boundingBox();
    const size = b.max.map((v, i) => Math.round((v - b.min[i]) * 20)).join("x");
    const rails = railSides.size === 2 ? 2 : railSides.size === 1 ? ([...railSides][0] as -1 | 1) : 0;
    out.push({ m, long: !pc.v, length: Math.abs(e1.main - e0.main), key: `${size}|${Math.round(m.volume() * 10)}|${rails}`, rails });
  }
  return out;
}

/**
 * Напрямні паза для знімних перегородок: товщина й виступ. Із зовнішнього
 * боку (не з боку паза) — увігнута галтель до основи (стінки чи
 * перегородки) радіусом у виступ напрямної, для міцності; у кутовому
 * з'єднанні «Г» — лише біля напрямної з боку довгої частини перегородки.
 */
export const RAIL_W = 1.2;

export const RAIL_DEPTH = 1.5;

/**
 * Галтель напрямної: профіль «квадрат R × R мінус коло R» у куті між
 * зовнішньою гранню напрямної й основою. (u, w) — корінь зовнішньої грані
 * на основі; du — назовні від паза вздовж основи, dw — від основи вздовж
 * напрямної; uIsX — вісь u збігається з x (інакше з y).
 */
export function railBrace(wasm: ManifoldToplevel, s: Scope, u: number, w: number, du: number, dw: number, z0: number, z1: number, uIsX: boolean, depth = RAIL_DEPTH): Manifold {
  const k = <T extends { delete(): void }>(m: T) => s.keep(m);
  const e = 0.1; // нахлест в основу й напрямну
  const R = depth;
  const toXY = (a: number, b: number): [number, number] => (uIsX ? [a, b] : [b, a]);
  const [ax, ay] = toXY(Math.min(u - du * e, u + du * R), Math.min(w - dw * e, w + dw * R));
  const [bx, by] = toXY(Math.max(u - du * e, u + du * R), Math.max(w - dw * e, w + dw * R));
  const cell = k(k(wasm.CrossSection.square([bx - ax, by - ay])).translate([ax, ay]));
  const [cx, cy] = toXY(u + du * R, w + dw * R);
  const cut = k(k(wasm.CrossSection.circle(R, 48)).translate([cx, cy]));
  return k(k(k(cell.subtract(cut)).extrude(z1 - z0)).translate([0, 0, z0]));
}

/**
 * Планку / знімну перегородку для друку — плиском на стіл, напрямними пазів
 * догори; з напрямними з обох боків — стоячи, як у кейсі (без звисів).
 */
export function stripForPrint(s: Scope, sp: StripPart): Manifold {
  if (sp.rails === 2) return dropToBed(s, sp.m);
  const up = sp.rails === -1 ? -1 : 1; // бік, що має дивитися догори
  // rotate([±90,0,0]): ±y → +z; rotate([0,∓90,0]): ±x → +z.
  return dropToBed(s, s.keep(sp.m.rotate(sp.long ? [90 * up, 0, 0] : [0, -90 * up, 0])));
}
