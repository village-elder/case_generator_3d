/**
 * src/model/dividers.ts — сітка перегородок (чиста логіка, без WASM):
 * відрізки, прибрані відрізки → комірки-регіони, прямокутники для
 * скругленого дна, положення відрізків у мм.
 *
 * Сітка: рядки йдуть уздовж ширини (y, рядок 0 — ззаду, −y), стовпці —
 * уздовж довжини (x, стовпець 0 — −x; на плані згори, перед унизу, це
 * правий край). Відрізки:
 *  v{r}_{c} — вертикальний (уздовж y) між стовпцями c і c + 1 у рядку r;
 *  h{r}_{c} — горизонтальний (уздовж x) під рядком r у стовпці c.
 */
import { DIVIDER_T, type CaseParams, type TrayTier } from "./schema.js";

export interface Segment {
  id: string;
  /** Вертикальний (уздовж y). */
  v: boolean;
  r: number;
  c: number;
}

export function allSegments(rows: number, cols: number): Segment[] {
  const out: Segment[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols - 1; c++) out.push({ id: `v${r}_${c}`, v: true, r, c });
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols; c++) out.push({ id: `h${r}_${c}`, v: false, r, c });
  return out;
}

/** Лише відрізки, що існують у сітці rows × cols, без повторів, у сталому порядку. */
export function cleanRemoved(ids: readonly unknown[], rows: number, cols: number): string[] {
  const valid = new Set(allSegments(rows, cols).map((s) => s.id));
  return [...new Set(ids.filter((x): x is string => typeof x === "string" && valid.has(x)))].sort(segmentOrder);
}

function segmentOrder(a: string, b: string): number {
  const pa = /^([vh])(\d+)_(\d+)$/.exec(a)!;
  const pb = /^([vh])(\d+)_(\d+)$/.exec(b)!;
  return pa[1] !== pb[1] ? (pa[1] < pb[1] ? -1 : 1) : +pa[2] - +pb[2] || +pa[3] - +pb[3];
}

/**
 * Прибрані відрізки, що діють для обраного типу: решітка «в замок» — планки
 * на всю довжину, об'єднання для неї не діють (вибір зберігається).
 */
/** Сітка під вкладиші — окремою деталлю (пластина на дні), а не ребрами корпусу. */
export const hasBinMat = (p: CaseParams): boolean => p.dividers.type === "bins" && p.dividers.binGrid && p.dividers.binMat;

export function activeRemoved(p: CaseParams): readonly string[] {
  return p.dividers.type === "grid" ? [] : p.dividers.removed;
}

export interface Region {
  /** Комірки [рядок, стовпець]. */
  cells: [number, number][];
  r0: number;
  r1: number;
  c0: number;
  c1: number;
  /** Регіон — повний прямокутник (не Г-подібний). */
  rect: boolean;
}

/** Комірки, злиті прибраними відрізками (union-find). */
export function regions(rows: number, cols: number, removed: readonly string[]): Region[] {
  const off = new Set(removed);
  const par = Array.from({ length: rows * cols }, (_, i) => i);
  const find = (a: number): number => {
    while (par[a] !== a) a = par[a] = par[par[a]];
    return a;
  };
  for (const s of allSegments(rows, cols)) {
    if (!off.has(s.id)) continue;
    const a = s.r * cols + s.c;
    const b = s.v ? a + 1 : a + cols;
    par[find(a)] = find(b);
  }
  const map = new Map<number, Region>();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const root = find(r * cols + c);
      let g = map.get(root);
      if (!g) map.set(root, (g = { cells: [], r0: r, r1: r, c0: c, c1: c, rect: false }));
      g.cells.push([r, c]);
      g.r0 = Math.min(g.r0, r);
      g.r1 = Math.max(g.r1, r);
      g.c0 = Math.min(g.c0, c);
      g.c1 = Math.max(g.c1, c);
    }
  }
  const out = [...map.values()];
  for (const g of out) g.rect = g.cells.length === (g.r1 - g.r0 + 1) * (g.c1 - g.c0 + 1);
  return out;
}

export interface CellRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/**
 * Максимальні прямокутники з комірок регіону: їх об'єднання — регіон.
 * Для Г-подібних дає кілька прямокутників, що перекриваються.
 */
export function maximalRects(g: Region): CellRect[] {
  const has = new Set(g.cells.map(([r, c]) => `${r}_${c}`));
  const full = (q: CellRect) => {
    for (let r = q.r0; r <= q.r1; r++) for (let c = q.c0; c <= q.c1; c++) if (!has.has(`${r}_${c}`)) return false;
    return true;
  };
  const all: CellRect[] = [];
  for (let r0 = g.r0; r0 <= g.r1; r0++)
    for (let r1 = r0; r1 <= g.r1; r1++)
      for (let c0 = g.c0; c0 <= g.c1; c0++)
        for (let c1 = c0; c1 <= g.c1; c1++) {
          const q = { r0, r1, c0, c1 };
          if (full(q)) all.push(q);
        }
  const inside = (a: CellRect, b: CellRect) => a.r0 >= b.r0 && a.r1 <= b.r1 && a.c0 >= b.c0 && a.c1 <= b.c1;
  return all.filter((a) => !all.some((b) => b !== a && inside(a, b)));
}

/** Відрізок перегородки в мм: вісь від (x0, y0) до (x1, y1), координати від центру кейса. */
export interface SegmentMm {
  id: string;
  v: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface DividerGrid {
  rows: number;
  cols: number;
  /** Крок сітки, мм (між осями перегородок). */
  cw: number;
  rh: number;
  segments: SegmentMm[];
  regions: Region[];
}

/**
 * Сітка в мм для внутрішнього розміру L × W. Відрізки подовжено на
 * півтовщини до сусідніх (щоб перетини були суцільні) і на 0,5 мм у стінки
 * кейса; вільний кінець (ні в що не впирається) не подовжується.
 */
export function dividerGrid(p: CaseParams): DividerGrid {
  const { rows, cols } = p.dividers;
  const removed = activeRemoved(p);
  const L = p.length;
  const W = p.width;
  const cw = L / cols;
  const rh = W / rows;
  const off = new Set(removed);
  const on = (id: string) => !off.has(id);
  // Вузол (i — лінія рядків 0…rows, j — лінія стовпців 0…cols): чи є там
  // інші відрізки, крім власного.
  const busy = (i: number, j: number, self: string) => {
    const ids: string[] = [];
    if (j > 0 && j < cols) {
      if (i > 0) ids.push(`v${i - 1}_${j - 1}`);
      if (i < rows) ids.push(`v${i}_${j - 1}`);
    }
    if (i > 0 && i < rows) {
      if (j > 0) ids.push(`h${i - 1}_${j - 1}`);
      if (j < cols) ids.push(`h${i - 1}_${j}`);
    }
    return ids.some((id) => id !== self && on(id));
  };
  const ext = (i: number, j: number, self: string, wall: boolean) => (wall ? 0.5 : busy(i, j, self) ? DIVIDER_T / 2 : 0);
  const segments: SegmentMm[] = [];
  for (const s of allSegments(rows, cols)) {
    if (!on(s.id)) continue;
    if (s.v) {
      const x = -L / 2 + (s.c + 1) * cw;
      const e0 = ext(s.r, s.c + 1, s.id, s.r === 0);
      const e1 = ext(s.r + 1, s.c + 1, s.id, s.r + 1 === rows);
      segments.push({ id: s.id, v: true, x0: x, x1: x, y0: -W / 2 + s.r * rh - e0, y1: -W / 2 + (s.r + 1) * rh + e1 });
    } else {
      const y = -W / 2 + (s.r + 1) * rh;
      const e0 = ext(s.r + 1, s.c, s.id, s.c === 0);
      const e1 = ext(s.r + 1, s.c + 1, s.id, s.c + 1 === cols);
      segments.push({ id: s.id, v: false, y0: y, y1: y, x0: -L / 2 + s.c * cw - e0, x1: -L / 2 + (s.c + 1) * cw + e1 });
    }
  }
  return { rows, cols, cw, rh, segments, regions: regions(rows, cols, removed) };
}

/**
 * Внутрішній прямокутник (мм) групи комірок: від стінки кейса або від грані
 * перегородки (вісь ± півтовщини).
 */
export function cellRectMm(p: CaseParams, q: CellRect): { x0: number; x1: number; y0: number; y1: number } {
  const { rows, cols } = p.dividers;
  const cw = p.length / cols;
  const rh = p.width / rows;
  const h = DIVIDER_T / 2;
  return {
    x0: -p.length / 2 + q.c0 * cw + (q.c0 > 0 ? h : 0),
    x1: -p.length / 2 + (q.c1 + 1) * cw - (q.c1 + 1 < cols ? h : 0),
    y0: -p.width / 2 + q.r0 * rh + (q.r0 > 0 ? h : 0),
    y1: -p.width / 2 + (q.r1 + 1) * rh - (q.r1 + 1 < rows ? h : 0),
  };
}

/**
 * Найменша комірка сітки (без об'єднань), мм: середня — між двома
 * перегородками, крайня — між стінкою й перегородкою.
 */
export function cellSize(p: CaseParams): { w: number; h: number } {
  const { rows, cols } = p.dividers;
  const inner = (n: number, span: number) => span / n - (n >= 3 ? DIVIDER_T : n === 2 ? DIVIDER_T / 2 : 0);
  return { w: inner(cols, p.length), h: inner(rows, p.width) };
}

/**
 * Знімна перегородка — шматок однієї лінії сітки: вертикальна лінія line
 * (x між стовпцями line і line + 1) від вузла a до b (лінії рядків) або
 * горизонтальна (y між рядками line і line + 1) від a до b (лінії
 * стовпців). Горизонтальні (уздовж довжини) — суцільні ділянки; вертикальні
 * діляться ще й на кожному вузлі, через який проходить горизонтальна: там
 * кожен шматок стоїть у пазу на суцільній, а не «в замок» на ½ висоти.
 */
export interface Piece {
  v: boolean;
  line: number;
  a: number;
  b: number;
}

export function pieces(p: CaseParams): Piece[] {
  const { rows, cols } = p.dividers;
  const off = new Set(activeRemoved(p));
  const on = (id: string) => !off.has(id);
  const out: Piece[] = [];
  for (let j = 0; j < cols - 1; j++) {
    let run = -1;
    for (let r = 0; r <= rows; r++) {
      const here = r < rows && on(`v${r}_${j}`);
      // Горизонталь іде крізь вузол r — шматок вертикалі тут закінчується.
      const through = r > 0 && r < rows && on(`h${r - 1}_${j}`) && on(`h${r - 1}_${j + 1}`);
      if (run >= 0 && (!here || through)) {
        out.push({ v: true, line: j, a: run, b: r });
        run = -1;
      }
      if (here && run < 0) run = r;
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    let run = -1;
    for (let c = 0; c <= cols; c++) {
      const here = c < cols && on(`h${i}_${c}`);
      if (here && run < 0) run = c;
      if (!here && run >= 0) {
        out.push({ v: false, line: i, a: run, b: c });
        run = -1;
      }
    }
  }
  return out;
}

/**
 * Що в вузлі кінця чи середини шматка з перпендикулярної лінії: «wall» —
 * стінка кейса, «cross» — перпендикуляр іде крізь вузол з обох боків, «side»
 * — лише з одного боку, «none» — нічого.
 */
export function nodeAcross(p: CaseParams, pc: Piece, n: number): "wall" | "cross" | "side" | "none" {
  const { rows, cols } = p.dividers;
  const off = new Set(activeRemoved(p));
  const on = (id: string) => !off.has(id);
  if (pc.v) {
    if (n === 0 || n === rows) return "wall";
    const a = on(`h${n - 1}_${pc.line}`);
    const b = on(`h${n - 1}_${pc.line + 1}`);
    return a && b ? "cross" : a || b ? "side" : "none";
  }
  if (n === 0 || n === cols) return "wall";
  const a = on(`v${pc.line}_${n - 1}`);
  const b = on(`v${pc.line + 1}_${n - 1}`);
  return a && b ? "cross" : a || b ? "side" : "none";
}

/**
 * З якого боку перпендикуляр у вузлі n шматка (для «side»): −1 — з боку
 * меншого x / y, 1 — більшого, 0 — з обох або жодного.
 */
export function nodeSide(p: CaseParams, pc: Piece, n: number): -1 | 0 | 1 {
  const off = new Set(activeRemoved(p));
  const on = (id: string) => !off.has(id);
  const a = pc.v ? on(`h${n - 1}_${pc.line}`) : on(`v${pc.line}_${n - 1}`);
  const b = pc.v ? on(`h${n - 1}_${pc.line + 1}`) : on(`v${pc.line + 1}_${n - 1}`);
  return a === b ? 0 : a ? -1 : 1;
}

/** Є кінець, що обривається посеред кейса й ні в що не впирається. */
export function hasFloatingEnd(p: CaseParams): boolean {
  return pieces(p).some((pc) => [pc.a, pc.b].some((n) => nodeAcross(p, pc, n) === "none"));
}

/** Шаблони редактора: [назва, рядки, стовпці, прибрані]. */
export const DIVIDER_PRESETS: readonly { label: string; rows: number; cols: number; removed: string[] }[] = [
  { label: "2 × 1", rows: 1, cols: 2, removed: [] },
  { label: "3 × 2", rows: 2, cols: 3, removed: [] },
  { label: "4 × 3", rows: 3, cols: 4, removed: [] },
  // Велика комірка + 2 малі: прибрано горизонтальний відрізок у лівому стовпці.
  { label: "1 + 2", rows: 2, cols: 2, removed: ["h0_0"] },
];


/**
 * Сітка ярусу лотка як сітка вбудованих перегородок на внутрішній площі
 * лотка (центр той самий, що й у кейса): ті самі функції дають відрізки,
 * комірки й розміри в мм.
 */
export function trayGridParams(p: CaseParams, tier: TrayTier, inner: { length: number; width: number }): CaseParams {
  return {
    ...p,
    length: inner.length,
    width: inner.width,
    dividers: { ...p.dividers, type: "fixed", rows: tier.rows, cols: tier.cols, removed: tier.removed, scoop: tier.scoop, manual: false, low: false },
  };
}
