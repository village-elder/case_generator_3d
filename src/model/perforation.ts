/**
 * src/model/perforation.ts — розкладка перфорації (чиста логіка, без WASM):
 * для кожної поверхні (стінки, дно, стеля кришки) — сітка центрів отворів
 * у межах полів, без отворів, що зачіпають інші елементи (ребра, виступи
 * магнітів, кріплення, стійки, отвори для рук, виріз, ручку).
 *
 * Координати граней стінок: X — уздовж стінки від її центру, Y — висота від
 * дна кейса (z). Дно й кришка — світові X, Y.
 */
import {
  DIVIDER_T,
  FOLD,
  HANDLE_SCREW,
  STRIP_SLOT_GAP,
  BIN_RIDGE,
  floorHeadDiameter,
  FLOOR_BOSS,
  HAND_EDGE,
  HAND_FRAME,
  PRINT,
  standoffDiameter,
  type CaseParams,
  type PerfPattern,
  SIDE_HANDLE,
  BAND,
  FIN,
} from "./schema.js";
import { ribPositions, floorMountPositions, foldLayout, handlePost, lidGridSegments, screwAlong, standoffPositions, wallSide, type Derived } from "./params.js";
import { dividerGrid, nodeAcross, pieces } from "./dividers.js";

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface WallHoles {
  long: boolean;
  /** Знак сторони: +1 / −1 (як у onWall). */
  sign: number;
  holes: [number, number][];
}

export interface PerfLayout {
  walls: WallHoles[];
  floor: [number, number][];
  lid: [number, number][];
  /** Напіврозміри отвору (для перевірок і заборонених зон). */
  half: { x: number; y: number };
}

/** Напівширина / напіввисота отвору: коло, шестикутник вершиною вгору, щілина. */
export function holeHalf(pattern: PerfPattern, size: number): { x: number; y: number } {
  if (pattern === "circle") return { x: size / 2, y: size / 2 };
  if (pattern === "hex") return { x: size / 2, y: size / Math.sqrt(3) }; // між гранями = size
  return { x: size / 4, y: size }; // щілина: ширина size/2, довжина 2·size
}

/**
 * Центри отворів у прямокутнику area (уже без полів), з обходом заборонених
 * зон keep (розширених на перемичку). Кола й шестикутники — трикутною
 * сіткою (рівні перемички), щілини — прямокутною. Сітка центрується.
 */
export function gridHoles(area: Rect, pattern: PerfPattern, size: number, bridge: number, keep: Rect[]): [number, number][] {
  const h = holeHalf(pattern, size);
  const tri = pattern !== "slot";
  const dx = tri ? size + bridge : 2 * h.x + bridge;
  const dy = tri ? (size + bridge) * (Math.sqrt(3) / 2) : 2 * h.y + bridge;
  const w = area.x1 - area.x0 - 2 * h.x;
  const hh = area.y1 - area.y0 - 2 * h.y;
  if (w < 0 || hh < 0) return [];
  const rows = Math.floor(hh / dy) + 1;
  const out: [number, number][] = [];
  const y0 = area.y0 + h.y + (hh - (rows - 1) * dy) / 2;
  const cols = Math.floor(w / dx) + 1;
  const x0 = area.x0 + h.x + (w - (cols - 1) * dx) / 2;
  for (let r = 0; r < rows; r++) {
    const shift = tri && r % 2 === 1 ? dx / 2 : 0;
    const y = y0 + r * dy;
    for (let c = 0; c < cols; c++) {
      const x = x0 + c * dx + shift;
      if (x + h.x > area.x1 + 1e-6) continue; // зсунутий ряд може вилізти
      const blocked = keep.some(
        (k) => x + h.x + bridge > k.x0 && x - h.x - bridge < k.x1 && y + h.y + bridge > k.y0 && y - h.y - bridge < k.y1,
      );
      if (!blocked) out.push([x, y]);
    }
  }
  return out;
}

const box = (cx: number, cy: number, rx: number, ry: number): Rect => ({ x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry });

/** Розкладка перфорації для параметрів (ефективних) і похідних розмірів. */
export function perfLayout(p: CaseParams, d: Derived): PerfLayout {
  const pf = p.perforation;
  const empty: PerfLayout = { walls: [], floor: [], lid: [], half: holeHalf(pf.pattern, pf.size) };
  if (!pf.enabled) return empty;
  const { length: L, width: W } = p;
  const { length: oL, width: oW } = d.shell;
  const f = d.floor;
  const zs = d.seamZ;
  const ri = d.innerRadius;
  const m = pf.margin;
  const noLid = p.lid.type === "none";
  const pillar = p.magnets.enabled ? p.magnets.diameter + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall : 0;

  // ── Стінки ──
  const walls: WallHoles[] = [];
  if (pf.walls) {
    for (const long of [true, false]) {
      const side = long ? L : W;
      const outerSide = long ? oL : oW;
      for (const sign of [1, -1]) {
        const keep: Rect[] = [];
        // Ребра посиленого кейса (ззовні, на всю висоту) ділять стінку на
        // секції; сітка будується в кожній секції окремо й центрується в ній —
        // інакше суцільна сітка, перерізана ребрами, лишає хаотичні купки.
        const ribX: number[] = [];
        if (d.variant.ribs === "grid") {
          ribX.push(...ribPositions(p, d.wall)[long ? "long" : "short"]);
        }
        // Захищений: ребра врівень із поясом (пари на довгих, поодинокі на
        // коротких) і сам пояс зі скосом біля стику — отвори їх обходять.
        if (d.variant.ribs === "fins") {
          const half = FIN.t / 2 + 1;
          const xs = ribPositions(p, d.wall)[long ? "long" : "short"];
          for (const x of xs) keep.push({ x0: x - half, y0: -1e3, x1: x + half, y1: 1e3 });
          keep.push({ x0: -1e3, y0: zs - BAND.h - d.variant.out - 1, x1: 1e3, y1: 1e3 });
        }
        // Виступи під магніти в кутах (консолі згори).
        if (pillar) {
          const low = zs - (pillar * 2.5 + d.magnetPocketDepth + 2);
          keep.push({ x0: -side / 2 - 1, y0: low, x1: -side / 2 + pillar + 1, y1: 1e3 });
          keep.push({ x0: side / 2 - pillar - 1, y0: low, x1: side / 2 + 1, y1: 1e3 });
        }
        // Отвори для рук на цих сторонах.
        if (p.handHoles.enabled && d.handFits && (p.handHoles.side === "long") === long) {
          const hh = p.handHoles;
          const pad = Math.min(HAND_EDGE, d.wall / 2) + (d.variant.ribs === "grid" ? HAND_FRAME : 0);
          keep.push(box(0, zs - hh.offset - hh.height / 2, hh.width / 2 + pad, hh.height / 2 + pad));
        }
        // Бічні ручки: бобишки й гнізда гайок під ніжками.
        const shl = d.sideHandles;
        if (shl && shl.sides.includes(wallSide(long, sign))) {
          const half = shl.leg / 2 + shl.pad + 1.5;
          // Статична: бобишка ще й скосом униз на свій виліт.
          const low = shl.fold ? 0 : shl.pad;
          for (const y of shl.ys) keep.push(box(y, shl.zTop - (shl.height + low) / 2, half, (shl.height + low) / 2 + 1.5));
        }
        // Виріз для доступу (з однією — лише сторона +).
        if (p.cutout.enabled && (p.cutout.side === "long") === long && (p.cutout.count === 2 || sign === 1)) {
          keep.push({ x0: -d.cutout.width / 2, y0: zs - d.cutout.depth, x1: d.cutout.width / 2, y1: 1e3 });
        }
        // Вушка з косинками й галтелями на цій стороні.
        {
          const ys = screwAlong(p, wallSide(long, sign), d.wall);
          const topG = zs - 0.5;
          for (const y of ys) keep.push({ x0: y - d.earWidth / 2 - d.radius, y0: -1e3, x1: y + d.earWidth / 2 + d.radius, y1: topG });
        }
        // Завіси на задній довгій стінці.
        if (d.hinge && long && sign === -1) {
          const hg = d.hinge;
          const drop = (1 + Math.SQRT2) * hg.knuckle + hg.gap + d.variant.out + 1;
          for (const cx of hg.xs) keep.push({ x0: cx - hg.width / 2 - 1, y0: hg.axisZ - drop, x1: cx + hg.width / 2 + 1, y1: 1e3 });
        }
        // Защіпки на цій стінці: вушка зі скосом під віссю. Позиції
        // симетричні відносно центру сторони, тож знак «at» неважливий.
        if (d.latch) {
          const la = d.latch;
          const half = la.width / 2 + la.gap + la.ear + 1;
          const low = la.axleZ - la.axleOut - d.variant.out - la.knuckle * Math.SQRT2 - 1;
          for (const inst of la.instances) if (long ? inst.n[0] === 0 && inst.n[1] === sign : inst.n[0] === sign) keep.push({ x0: inst.at - half, y0: low, x1: inst.at + half, y1: 1e3 });
        }
        // Знімні: вертикальні пази в стінці, де в неї впираються лінії.
        if (d.dividers && p.dividers.type === "removable") {
          const band = (DIVIDER_T + STRIP_SLOT_GAP) / 2 + 1;
          for (const pc of pieces(p)) {
            if (pc.v !== long) continue;
            // Вузол 0 — стінка −y / −x (sign −1), останній — +y / +x.
            if (![pc.a, pc.b].some((n) => nodeAcross(p, pc, n) === "wall" && (n === 0 ? -1 : 1) === sign)) continue;
            const u = pc.v ? -L / 2 + (pc.line + 1) * (L / p.dividers.cols) : -W / 2 + (pc.line + 1) * (W / p.dividers.rows);
            keep.push({ x0: u - band, y0: -1e3, x1: u + band, y1: 1e3 });
          }
        }
        // Уступ під лоток без перегородок.
        if (d.tray?.ledge) keep.push({ x0: -1e3, y0: d.tray.ledge.z - d.tray.ledge.w - 1.5, x1: 1e3, y1: d.tray.ledge.z + 1 });
        // Штабель: поребрик усередині біля дна.
        if (noLid) keep.push({ x0: -1e3, y0: -1e3, x1: 1e3, y1: d.lipHeight + d.joinGap + PRINT.minSkin });
        const area: Rect = { x0: -side / 2 + ri + m, y0: f + m, x1: side / 2 - ri - m, y1: zs - m };
        const holes: [number, number][] = [];
        const rib = PRINT.ribWidth / 2 + PRINT.ribFillet; // з галтелями біля стінки
        const cuts = [area.x0 - rib - pf.bridge, ...ribX, area.x1 + rib + pf.bridge];
        for (let i = 0; i + 1 < cuts.length; i++) {
          const bay: Rect = {
            x0: Math.max(area.x0, cuts[i] + rib + pf.bridge),
            y0: area.y0,
            x1: Math.min(area.x1, cuts[i + 1] - rib - pf.bridge),
            y1: area.y1,
          };
          if (bay.x1 > bay.x0) holes.push(...gridHoles(bay, pf.pattern, pf.size, pf.bridge, keep));
        }
        if (holes.length) walls.push({ long, sign, holes });
      }
    }
  }

  // ── Дно ──
  let floor: [number, number][] = [];
  if (pf.floor) {
    const keep: Rect[] = [];
    if (p.floorMounts.enabled) {
      const r = floorHeadDiameter(p.floorMounts.screw, p.floorMounts.head) / 2 + FLOOR_BOSS;
      for (const [x, y] of floorMountPositions(p)) keep.push(box(x, y, r, r));
    }
    if (p.standoffs.enabled) {
      for (const { x, y, od } of standoffPositions(p)) keep.push(box(x, y, od / 2, od / 2));
    }
    // Вбудовані перегородки: смуга під кожною (разом зі скругленим дном,
    // якщо воно є), і скруглення біля стінок кейса.
    let mf = m;
    if (d.dividers && (p.dividers.type === "fixed" || p.dividers.type === "removable")) {
      const band = DIVIDER_T / 2 + d.dividers.scoop + (p.dividers.type === "removable" ? STRIP_SLOT_GAP / 2 + 1 : 0);
      for (const s of dividerGrid(p).segments) keep.push({ x0: s.x0 - band, y0: s.y0 - band, x1: s.x1 + band, y1: s.y1 + band });
      mf = Math.max(m, d.dividers.scoop);
    }
    // Сітка на дні під вкладиші: смуга під кожним ребром.
    if (d.dividers && p.dividers.type === "bins" && p.dividers.binGrid) {
      const band = BIN_RIDGE + 1;
      for (const s of lidGridSegments(p, d).segments) keep.push({ x0: s.x0 - band, y0: s.y0 - band, x1: s.x1 + band, y1: s.y1 + band });
    }
    const area: Rect = { x0: -L / 2 + ri + mf, y0: -W / 2 + ri + mf, x1: L / 2 - ri - mf, y1: W / 2 - ri - mf };
    floor = gridHoles(area, pf.pattern, pf.size, pf.bridge, keep);
  }

  // ── Стеля кришки ──
  let lid: [number, number][] = [];
  if (pf.lid && !noLid) {
    const keep: Rect[] = [];
    if (pillar) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) keep.push(box(sx * (L / 2 - pillar / 2), sy * (W / 2 - pillar / 2), pillar / 2 + 1, pillar / 2 + 1));
    }
    if (p.handle.enabled && p.handle.type === "fold") {
      // Ніша складної ручки (з півколами), вушка й бобишки біля осі.
      const fl = foldLayout(p);
      const m0 = PRINT.minWall + FOLD.gap + 1;
      const yb = fl.bossY + m0;
      const xb = p.handle.length / 2 + FOLD.ear + m0;
      const yf = fl.Hb + fl.rOut + m0; // складена ручка — уперед (+y) чи назад (dir)
      keep.push(fl.dir > 0 ? { x0: -xb, y0: -yb, x1: xb, y1: yf } : { x0: -xb, y0: -yf, x1: xb, y1: yb });
    } else if (p.handle.enabled) {
      const pegX = p.handle.length / 2 - handlePost(p) / 2;
      const bossR = HANDLE_SCREW.bossR;
      for (const sx of [-1, 1]) keep.push(box(sx * pegX, 0, bossR, bossR));
    }
    // Стінки перегородок у кришці: смуга під кожною.
    if (d.dividers?.lid) {
      const band = DIVIDER_T / 2 + 1;
      for (const s of lidGridSegments(p, d).segments) keep.push({ x0: s.x0 - band, y0: s.y0 - band, x1: s.x1 + band, y1: s.y1 + band });
    }
    const area: Rect = { x0: -L / 2 + ri + m, y0: -W / 2 + ri + m, x1: L / 2 - ri - m, y1: W / 2 - ri - m };
    lid = gridHoles(area, pf.pattern, pf.size, pf.bridge, keep);
  }

  return { walls, floor, lid, half: holeHalf(pf.pattern, pf.size) };
}

/** Загальна кількість отворів (для підказки в панелі). */
export function perfCount(l: PerfLayout): number {
  return l.walls.reduce((n, w) => n + w.holes.length, 0) + l.floor.length + l.lid.length;
}
