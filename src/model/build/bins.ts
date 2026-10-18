/** Вкладиші в комірки, сітка-ребра під ними на дні й лоток. */
import type { CrossSection, Manifold, ManifoldToplevel, Vec3 } from "manifold-3d";
import { type Derived } from "../params.js";
import { activeRemoved, cellRectMm, dividerGrid, maximalRects, pieces, regions, trayGridParams } from "../dividers.js";
import { BIN_CORNER, BIN_GAP, BIN_RIDGE, BIN_WALL, type CaseParams, DIVIDER_T, PRINT, STRIP_SLOT_GAP } from "../schema.js";
import { EPS, SEGMENTS, Scope } from "./core.js";
import { innerWallGap } from "./dividers.js";
import { magnetCenters, magnetLayout, magnetProfile } from "./magnets.js";
import { roundedPocket } from "./primitives.js";

export interface BinPart {
  /** Вкладиш у зібраному положенні (на дні кейса). */
  m: Manifold;
  /** Однакові за формою вкладиші мають однаковий ключ. */
  key: string;
  /** Габарит у плані, мм. */
  size: [number, number];
}

/**
 * Лоток на перегородках: окрема деталь на верху перегородок (вкладишів) —
 * дно, бортик по периметру й своя сітка вбудованих перегородок 1,6 мм (від
 * дна лотка до верху бортика чи вручну), відкритий згори. Контур —
 * порожнина кейса з відступом від стінок (як у вкладишів), кути
 * заокруглені; біля консолей магнітів — виріз, бортик його огинає.
 * Скруглене дно комірок — як у вбудованих. Друкується як стоїть.
 */
export function buildTray(wasm: ManifoldToplevel, s: Scope, p: CaseParams, d: Derived): Manifold | null {
  const tr = d.tray;
  if (!tr) return null;
  const { CrossSection, Manifold } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const tier = p.tray.tiers[0];
  const wg = tr.gap;
  const rr = Math.max(0.5, d.innerRadius - wg);
  const lenX = p.length - 2 * wg;
  const lenY = p.width - 2 * wg;
  let outline = k(k(CrossSection.square([lenX - 2 * rr, lenY - 2 * rr], true)).offset(rr, "Round", 2, SEGMENTS));
  const mz = d.magnetZone;
  if (mz && tr.top > mz.low) {
    const side = magnetLayout(p, d).side;
    for (const [x, y] of magnetCenters(p, side)) {
      const pf = magnetProfile(wasm, s, { x, y, side, radius: d.radius });
      outline = k(outline.subtract(k(k(pf.cs.offset(BIN_GAP, "Round", 2, SEGMENTS)).translate([pf.cx, pf.cy]))));
    }
  }
  const inner = k(outline.offset(-tr.wall, "Round", 2, SEGMENTS));
  const H = tr.top - tr.z0;
  const zf = tr.z0 + tr.floor;
  const shell = k(k(outline.extrude(H)).translate([0, 0, tr.z0]));
  const cavity = k(k(inner.extrude(H)).translate([0, 0, zf]));
  let tray = k(shell.subtract(cavity));

  // Перегородки лотка — та сама логіка, що й у вбудованих корпусу, на
  // внутрішній площі лотка; обрізаються контуром (біля вирізів під магніти).
  const g = trayGridParams(p, tier, tr.inner);
  const grid = dividerGrid(g);
  const h = tr.divTop - zf + EPS;
  const box = (size: Vec3, c: Vec3) => k(k(Manifold.cube(size, true)).translate(c));
  const add: Manifold[] = grid.segments.map((sg) =>
    sg.v
      ? box([DIVIDER_T, sg.y1 - sg.y0, h], [sg.x0, (sg.y0 + sg.y1) / 2, zf - EPS + h / 2])
      : box([sg.x1 - sg.x0, DIVIDER_T, h], [(sg.x0 + sg.x1) / 2, sg.y0, zf - EPS + h / 2]),
  );
  if (tr.scoop > 0) {
    for (const reg of grid.regions) {
      const rects = maximalRects(reg).map((q) => cellRectMm(g, q));
      const base = k(Manifold.union(rects.map((q) => box([q.x1 - q.x0 + 1, q.y1 - q.y0 + 1, h], [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, zf - EPS + h / 2]))));
      const pockets = rects.map((q) => roundedPocket(wasm, s, q.x0, q.x1, q.y0, q.y1, zf, tr.scoop, tr.divTop + 1));
      add.push(k(Manifold.difference([base, k(Manifold.union(pockets))])));
    }
  }
  if (add.length) {
    const inside = k(k(outline.extrude(H + 2)).translate([0, 0, tr.z0 - 1]));
    tray = k(Manifold.union([tray, k(k(Manifold.union(add)).intersect(inside))]));
  }
  return tray;
}

/**
 * Вкладиші: коробочка на кожну комірку чи об'єднання (Г-подібне — тієї ж
 * форми). Контур — об'єднання прямокутників комірок з відступом 0,25 мм
 * до сусідніх вкладишів і 0,5 мм до стінок кейса (у штабелі — ще й за
 * поребриком), кути заокруглені, у кутах — виріз під консолі магнітів, якщо
 * вкладиш до них дістає. Стінка й дно 1,2 мм; дно всередині може бути
 * скругленим (як у вбудованих).
 *
 * clearance > 0 — замість вкладишів їхні суцільні оболонки, розширені на
 * clearance по нормалі до бічних стінок і фаски (для сітки окремою деталлю:
 * вона — усе, що лишається під фасками).
 */
export function buildBins(wasm: ManifoldToplevel, s: Scope, p: CaseParams, d: Derived, clearance = 0): BinPart[] {
  const { Manifold, CrossSection } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const dl = d.dividers!;
  const { rows, cols, removed } = p.dividers;
  const L = p.length;
  const W = p.width;
  const cw = L / cols;
  const rh = W / rows;
  const f = d.floor;
  const H = dl.top - f;
  const ri = d.innerRadius;
  const wg = innerWallGap(p, d);
  const half = BIN_GAP / 2;
  const regs = regions(rows, cols, removed);
  const owner = new Map<string, number>();
  regs.forEach((g, i) => g.cells.forEach(([r, c]) => owner.set(`${r}_${c}`, i)));
  const same = (i: number, r: number, c: number) => owner.get(`${r}_${c}`) === i;
  const rect = (x0: number, x1: number, y0: number, y1: number) => k(k(CrossSection.square([x1 - x0, y1 - y0])).translate([x0, y0]));

  // Консолі магнітів у кутах (якщо вкладиш до них дістає). Профіль — той
  // самий, що в консолі (з галтелями), із зазором.
  const mz = d.magnetZone;
  const under = p.dividers.binCorner === "under";
  const corbelProfiles =
    mz && dl.top > mz.low
      ? magnetCenters(p, magnetLayout(p, d).side).map(([x, y]) => magnetProfile(wasm, s, { x, y, side: magnetLayout(p, d).side, radius: d.radius }))
      : [];
  /** «Обхід стійки»: контур консолі + зазор — виріз на всю висоту. */
  const notches = under ? [] : corbelProfiles.map((pf) => k(k(pf.cs.offset(BIN_GAP, "Round", 2, SEGMENTS)).translate([pf.cx, pf.cy])));
  /**
   * «До стінки з вирізом»: об'єм консолі (блок під гніздом + клин 45° донизу
   * до кута), розширений на g — профіль на g ширший і опущений на g·√2
   * (нормаль до похилої грані). Зовні вкладиша вирізається з g = зазор,
   * зсередини — g = зазор + стінка, тож стеля порожнини під вирізом теж 45°.
   */
  const envelope = (g: number): Manifold | null => {
    if (!under || !corbelProfiles.length) return null;
    const { zBody } = magnetLayout(p, d);
    const zBlock = Math.max(f, zBody - d.magnetPocketDepth - PRINT.minSkin) - g * Math.SQRT2;
    const parts = corbelProfiles.map((pf) => {
      const cs = k(pf.cs.offset(g, "Round", 2, SEGMENTS));
      // Блок — лише якщо вкладиш до нього дістає («нижче на 10 мм» —
      // вкладиш може закінчуватися в зоні клина, і висота блоку від'ємна).
      const pieces: Manifold[] = [];
      if (dl.top + 1 > zBlock) pieces.push(k(k(cs.extrude(dl.top + 1 - zBlock)).translate([pf.cx, pf.cy, zBlock])));
      const reach = Math.max(...cs.toPolygons().flat().map(([x, y]) => Math.hypot(x, y)));
      const h = Math.min(reach, zBlock - (f - 1));
      if (h > 0) {
        const tip = Math.max(0, 1 - h / reach);
        pieces.push(k(k(k(cs.extrude(h, 0, 0, [tip, tip])).mirror([0, 0, 1])).translate([pf.cx, pf.cy, zBlock])));
      }
      return pieces.length === 1 ? pieces[0] : k(Manifold.union(pieces));
    });
    return k(Manifold.union(parts));
  };
  const envOuter = envelope(BIN_GAP);
  const envInner = envelope(BIN_GAP + BIN_WALL);
  // Порожнина кейса мінус зазор (кути заокруглені, як у кейса).
  const rc = Math.max(0.01, ri - wg);
  const cavity = k(k(CrossSection.square([L - 2 * wg - 2 * rc, W - 2 * wg - 2 * rc], true)).offset(rc, "Round", 2, SEGMENTS));

  const out: BinPart[] = [];
  regs.forEach((g, i) => {
    // Відступ сторони: стінка кейса, інший вкладиш або своя ж комірка (перекриття).
    const inset = (edge: boolean, nb: boolean) => (edge ? wg : nb ? -EPS : half);
    const cellsCs = g.cells.map(([r, c]) =>
      rect(
        -L / 2 + c * cw + inset(c === 0, same(i, r, c - 1)),
        -L / 2 + (c + 1) * cw - inset(c === cols - 1, same(i, r, c + 1)),
        -W / 2 + r * rh + inset(r === 0, same(i, r - 1, c)),
        -W / 2 + (r + 1) * rh - inset(r === rows - 1, same(i, r + 1, c)),
      ),
    );
    let area = k(CrossSection.union(cellsCs));
    if (notches.length) area = k(area.subtract(k(CrossSection.union(notches))));
    // Радіус кутів не менший за кут порожнини — тоді кутові вкладиші однакові
    // (дзеркальні копії не відрізняються), і однакові групуються при експорті.
    const rb = Math.max(BIN_CORNER, rc);
    // Заокруглюються лише опуклі кути (відкриття: −rb, +rb); внутрішній кут
    // Г-подібного вкладиша лишається гострим, а порожнина в ньому — заокруглена
    // (стінка в куті товща). Так задумано після спроби (bbbe8f9, відкочено в
    // 5149eda) заокруглити й внутрішні кути: закриття +rb, −rb дає галтель,
    // але із сіткою на дні у вузлі сходяться ребра — унизу кут мусить лишатися
    // «долиною» фаски, над ребрами галтель росла під 45°, а порожнину довелося
    // вести за гострим контуром, інакше вона прорізала кут наскрізь. На вигляд
    // вийшло гірше — не повертати без нового рішення щодо форми.
    const outer = k(k(k(area.offset(-rb, "Round", 2, SEGMENTS)).offset(rb, "Round", 2, SEGMENTS)).intersect(cavity));
    if (outer.area() < 1) return;
    const inner = k(outer.offset(-BIN_WALL, "Round", 2, SEGMENTS));
    const e = clearance;
    let solid = k(k((e ? k(outer.offset(e, "Round", 2, SEGMENTS)) : outer).extrude(H)).translate([0, 0, f]));
    // Сітка на дні: фаска 45° по всьому нижньому периметру вкладиша — сідає
    // на ребра з зазором 0,3 мм (по нормалі), а однакові вкладиші
    // взаємозамінні (фаска й біля стінок кейса). Вкладиш — об'єднання
    // максимальних прямокутників, у кожного фаска по всьому низу; у
    // внутрішньому куті Г вони перекриваються, і фаски сходяться «долиною».
    if (p.dividers.binGrid) {
      const c = BIN_RIDGE - half + STRIP_SLOT_GAP * Math.SQRT2;
      const rr = (w: number, h: number, r: number) => {
        const rad = Math.max(0.01, Math.min(r, w / 2 - 0.01, h / 2 - 0.01));
        return k(k(CrossSection.square([w - 2 * rad, h - 2 * rad], true)).offset(rad, "Round", 2, SEGMENTS));
      };
      const parts = maximalRects(g).map((q) => {
        // Сторона прямокутника: стінка кейса, інший вкладиш або своя комірка.
        const edge = (wall: boolean, cells: [number, number][]) => (wall ? wg : cells.some(([r0, c0]) => !same(i, r0, c0)) ? half : 0);
        const rowsOf = [...Array(q.r1 - q.r0 + 1)].map((_, j) => q.r0 + j);
        const colsOf = [...Array(q.c1 - q.c0 + 1)].map((_, j) => q.c0 + j);
        const x0 = -L / 2 + q.c0 * cw + edge(q.c0 === 0, rowsOf.map((r0) => [r0, q.c0 - 1]));
        const x1 = -L / 2 + (q.c1 + 1) * cw - edge(q.c1 === cols - 1, rowsOf.map((r0) => [r0, q.c1 + 1]));
        const y0 = -W / 2 + q.r0 * rh + edge(q.r0 === 0, colsOf.map((c0) => [q.r0 - 1, c0]));
        const y1 = -W / 2 + (q.r1 + 1) * rh - edge(q.r1 === rows - 1, colsOf.map((c0) => [q.r1 + 1, c0]));
        const cx = (x0 + x1) / 2;
        const cy = (y0 + y1) / 2;
        // clearance: контур ширший на e по горизонталі — скіс 45° відходить на e/√2 по нормалі.
        const top = k(k(rr(x1 - x0 + 2 * e, y1 - y0 + 2 * e, rb + e).extrude(H - c)).translate([cx, cy, f + c]));
        const bot = k(k(rr(x1 - x0 + 2 * e - 2 * c, y1 - y0 + 2 * e - 2 * c, rb + e - c).extrude(0.01)).translate([cx, cy, f]));
        return k(Manifold.hull([bot, top]));
      });
      solid = k(k(Manifold.union(parts)).intersect(solid));
    }
    if (e) {
      out.push({ m: solid, key: "", size: [0, 0] });
      return;
    }
    const zf = f + BIN_WALL;
    const innerPrism = k(k(inner.extrude(H)).translate([0, 0, zf]));
    let pocket = innerPrism;
    if (dl.scoop > 0) {
      // Кишені з округлим дном — на кожен максимальний прямокутник регіону,
      // обрізані внутрішнім контуром (вирізи під магніти, заокруглення).
      const pockets = maximalRects(g).map((q) => {
        const edgeX0 = q.c0 === 0 || [...Array(q.r1 - q.r0 + 1)].some((_, j) => !same(i, q.r0 + j, q.c0 - 1));
        const edgeX1 = q.c1 === cols - 1 || [...Array(q.r1 - q.r0 + 1)].some((_, j) => !same(i, q.r0 + j, q.c1 + 1));
        const edgeY0 = q.r0 === 0 || [...Array(q.c1 - q.c0 + 1)].some((_, j) => !same(i, q.r0 - 1, q.c0 + j));
        const edgeY1 = q.r1 === rows - 1 || [...Array(q.c1 - q.c0 + 1)].some((_, j) => !same(i, q.r1 + 1, q.c0 + j));
        const side = (edge: boolean, wall: boolean) => (edge ? (wall ? wg : half) + BIN_WALL : -BIN_WALL);
        const x0 = -L / 2 + q.c0 * cw + side(edgeX0, q.c0 === 0);
        const x1 = -L / 2 + (q.c1 + 1) * cw - side(edgeX1, q.c1 === cols - 1);
        const y0 = -W / 2 + q.r0 * rh + side(edgeY0, q.r0 === 0);
        const y1 = -W / 2 + (q.r1 + 1) * rh - side(edgeY1, q.r1 === rows - 1);
        const rs = Math.max(0.5, Math.min(dl.scoop, (x1 - x0) / 2 - 0.3, (y1 - y0) / 2 - 0.3, H - BIN_WALL - 0.5));
        return roundedPocket(wasm, s, x0, x1, y0, y1, zf, rs, zf + H);
      });
      pocket = k(k(Manifold.union(pockets)).intersect(innerPrism));
    }
    let m = k(solid.subtract(pocket));
    // «До стінки з вирізом»: вирізаємо консоль зі зазором; стінка вкладиша
    // навколо вирізу — між двома оболонками (порожнина теж обходить консоль).
    if (envOuter && envInner) {
      const hit = k(m.intersect(envOuter)).volume() > 1e-6 || k(pocket.intersect(envInner)).volume() > 1e-6;
      if (hit) m = k(Manifold.difference([k(solid.subtract(envOuter)), k(pocket.subtract(envInner))]));
    }
    // Ключ форми: контур відносно свого габариту, округлений.
    const b = outer.bounds();
    const pts = outer
      .toPolygons()
      .flat()
      .map(([x, y]) => `${Math.round((x - b.min[0]) * 20)},${Math.round((y - b.min[1]) * 20)}`)
      .sort();
    // Об'єм — щоб вкладиш із вирізом під консоль не злився з таким самим без нього.
    out.push({ m, key: `${Math.round(H * 20)}|${Math.round(m.volume())}|${pts.join(";")}`, size: [b.max[0] - b.min[0], b.max[1] - b.min[1]] });
  });
  return out;
}

/**
 * Вузли ребер (кінці ділянок, без повторів): там ставиться конус 45° того ж
 * профілю, що й ребро, — на куті «Г» (біля об'єднаних комірок) і на вільному
 * кінці ребро закінчується заокругленням, а не сходинкою від прямих зрізів.
 */
export function binRidgeNodes(p: CaseParams): [number, number][] {
  const seen = new Map<string, [number, number]>();
  for (const sg of binRidgeSegments(p)) {
    for (const u of [sg.u0, sg.u1]) {
      const pt: [number, number] = sg.v ? [sg.pos, u] : [u, sg.pos];
      seen.set(`${pt[0].toFixed(3)},${pt[1].toFixed(3)}`, pt);
    }
  }
  return [...seen.values()];
}

/**
 * Ребра сітки на дні під вкладиші: кожна неперервна ділянка лінії між
 * вкладишами — одне ребро від вузла до вузла (біля стінки — до стінки);
 * перпендикулярні ребра сходяться у вузлах. Уздовж осі u від u0 до u1 на
 * лінії pos.
 */
export function binRidgeSegments(p: CaseParams): { v: boolean; pos: number; u0: number; u1: number }[] {
  const { rows, cols } = p.dividers;
  const cw = p.length / cols;
  const rh = p.width / rows;
  const off = new Set(activeRemoved(p));
  const out: { v: boolean; pos: number; u0: number; u1: number }[] = [];
  const runs = (n: number, on: (k: number) => boolean) => {
    const r: [number, number][] = [];
    let start = -1;
    for (let k = 0; k <= n; k++) {
      const here = k < n && on(k);
      if (here && start < 0) start = k;
      if (!here && start >= 0) {
        r.push([start, k]);
        start = -1;
      }
    }
    return r;
  };
  for (let j = 0; j < cols - 1; j++) {
    for (const [a, b] of runs(rows, (r) => !off.has(`v${r}_${j}`))) {
      out.push({ v: true, pos: -p.length / 2 + (j + 1) * cw, u0: -p.width / 2 + a * rh, u1: -p.width / 2 + b * rh });
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (const [a, b] of runs(cols, (c) => !off.has(`h${i}_${c}`))) {
      out.push({ v: false, pos: -p.width / 2 + (i + 1) * rh, u0: -p.length / 2 + a * cw, u1: -p.length / 2 + b * cw });
    }
  }
  return out;
}
