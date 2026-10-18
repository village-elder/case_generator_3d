/** Нормалізація сирих параметрів (URL, панель, шаблони) до повного допустимого набору. */
import { BIN_CORNERS, BOARD_MAX, type Board, CUT_DEPTH, CUT_RADIUS, CUT_WIDTH, type CaseParams, type CaseType, DEFAULT_PARAMS, DIMS, DIVIDER_HEIGHT, DIVIDER_MAX, DIVIDER_TYPES, EAR, FLOOR, FLOOR_SCREWS, HANDLE_BAR, HANDLE_HEIGHT, HANDLE_POST, HANDLE_RECESS, HANDLE_SCREWS, HANDLE_THICKNESS, HANDLE_TYPES, HAND_HEIGHT, HAND_OFFSET, HAND_WIDTH, HINGE_AXLE, HINGE_BOLTS, HINGE_PRINT_GAPS, HINGE_WIDTH, LATCH_GAP, LATCH_PER, LATCH_SCREWS, LATCH_WIDTH, LID_HEIGHT, LID_TYPES, type LidType, MAGNET_DIAMETERS, MAGNET_THICKNESSES, OVERLAP_GAPS, OVERLAP_LIP, PERF_BRIDGE, PERF_MARGIN, PERF_PATTERNS, PERF_SIZE, type RangeSpec, RIB_COUNT, RIB_OFFSET, RIB_PITCH, type RibRow, SCREW_COUNTS, SCREW_SIDE_COUNTS, SCREW_SIZES, SIDE_HANDLE_OFFSET, SIDE_HANDLE_POST, SIDE_HANDLE_REACH, SIDE_HANDLE_SCREWS, SIDE_HANDLE_THICKNESS, SIDE_HANDLE_WIDTH, SLIDE_DEPTHS, SLIDE_GAPS, SLIDE_THICKNESS, STACK_GAPS, STACK_LIP, STANDOFF_HEIGHT, STANDOFF_SCREWS, STANDOFF_SPAN, type ScrewSize, TRAY_DIV_HEIGHT, TRAY_FLOOR, TRAY_RIM, TRAY_TIERS_MAX, TRAY_WALL, type TrayTier, VARIANTS, type VariantSpec, WALL, WALL_SIDES, type WallSide, HINGE_COUNTS, HINGE_PITCH } from "../schema.js";
import { cleanRemoved } from "../dividers.js";
import { handleMaxLength, handleMinLength, handlePostOf } from "./handle.js";
import { earMin, floorSpanLimits, screwSpanLimits, standoffLimits } from "./mounts.js";
import { sideHandleOffsetMax, sideHandleReachLimits, sideHandleWallSpan, sideHandleWidthMax, sideHandleWidthMin, sideLegGrip } from "./side-handles.js";
import { type DeepPartial, type RawParams, clamp, num, pick, snap } from "./util.js";
import { handWidthMax } from "./walls.js";

/** Так / ні: не булеве значення → типове. */
const bool = (v: unknown, def: boolean): boolean => (typeof v === "boolean" ? v : def);
/** Ціле в межах [min, max] (не число → типове). */
const int = (v: unknown, def: number, min: number, max: number): number => clamp(Math.round(num(v, def)), min, max);
/** Ціле в межах діапазону зі схеми. */
const intIn = (v: unknown, def: number, spec: RangeSpec): number => int(v, def, spec.min, spec.max);
/** Число зі списку допустимих (не число чи не зі списку → типове). */
const pickNum = <T extends number>(v: unknown, list: readonly T[], def: T): T => pick(num(v, NaN), list, def);

const D = DEFAULT_PARAMS;

/** Те, від чого залежать межі інших параметрів: тип, розміри, стінки. */
interface Base {
  type: CaseType;
  v: VariantSpec;
  length: number;
  width: number;
  height: number;
  wall: number;
  floor: number;
}

function base(raw: RawParams): Base {
  const type = pick<CaseType>(raw.type, ["normal", "reinforced", "rugged"], D.type);
  const dim = (key: "length" | "width" | "height"): number => {
    const spec = DIMS.find((s) => s.key === key)!;
    return int(raw[key], spec.default, spec.min, spec.max);
  };
  // Товщини: якщо не задані — дефолт варіанта; крок 0,1 мм.
  const v = VARIANTS[type];
  const tenth = (n: number) => Math.round(n * 10) / 10;
  return {
    type,
    v,
    length: dim("length"),
    width: dim("width"),
    height: dim("height"),
    wall: clamp(tenth(num(raw.wall, v.wall)), WALL.min, WALL.max),
    floor: clamp(tenth(num(raw.floor, v.floor)), FLOOR.min, FLOOR.max),
  };
}

function lid(rl: RawParams["lid"] = {}): CaseParams["lid"] {
  const d = D.lid;
  return {
    // Невідомий або ще не реалізований тип → накладна.
    type: pick<LidType>(rl.type, LID_TYPES.filter((l) => l.ready).map((l) => l.id), d.type),
    stackLip: intIn(rl.stackLip, d.stackLip, STACK_LIP),
    stackGap: pickNum(rl.stackGap, STACK_GAPS, d.stackGap as 0.3),
    slideThickness: pickNum(rl.slideThickness, SLIDE_THICKNESS, d.slideThickness as 2.4),
    slideDepth: pickNum(rl.slideDepth, SLIDE_DEPTHS, d.slideDepth as 2),
    slideGap: pickNum(rl.slideGap, SLIDE_GAPS, d.slideGap as 0.3),
    slideDetent: bool(rl.slideDetent, d.slideDetent),
    slideFinger: bool(rl.slideFinger, d.slideFinger),
    hingeWidth: intIn(rl.hingeWidth, d.hingeWidth, HINGE_WIDTH),
    hingeBolt: pick(rl.hingeBolt, HINGE_BOLTS, d.hingeBolt),
    hingeNut: bool(rl.hingeNut, d.hingeNut),
    hingeCount: pickNum(rl.hingeCount, HINGE_COUNTS, d.hingeCount as 2),
    hingePitch: intIn(rl.hingePitch, d.hingePitch, HINGE_PITCH),
    hingeAxle: intIn(rl.hingeAxle, d.hingeAxle, HINGE_AXLE),
    hingeGap: pickNum(rl.hingeGap, HINGE_PRINT_GAPS, d.hingeGap as 0.4),
    heightAuto: bool(rl.heightAuto, d.heightAuto),
    height: intIn(rl.height, d.height, LID_HEIGHT),
    lipAuto: bool(rl.lipAuto, d.lipAuto),
    lip: intIn(rl.lip, d.lip, OVERLAP_LIP),
    lipGap: pickNum(rl.lipGap, OVERLAP_GAPS, d.lipGap as 0.2),
  };
}

function magnets(rm: RawParams["magnets"] = {}): CaseParams["magnets"] {
  const d = D.magnets;
  return {
    enabled: bool(rm.enabled, d.enabled),
    diameter: pickNum(rm.diameter, MAGNET_DIAMETERS, d.diameter as 8),
    thickness: pickNum(rm.thickness, MAGNET_THICKNESSES, d.thickness as 3),
  };
}

function handle(rh: RawParams["handle"] = {}, b: Base): CaseParams["handle"] {
  const d = D.handle;
  const type = pick(rh.type, HANDLE_TYPES, d.type);
  const max = handleMaxLength(b.length, type);
  const screw = pick(rh.screw, HANDLE_SCREWS, d.screw);
  // Ширина ручки — не менша, ніж треба між ніжками (handleMinLength).
  const post = intIn(rh.post, d.post, HANDLE_POST);
  const min = Math.min(handleMinLength(type, handlePostOf({ type, screw, post })), max);
  return {
    enabled: bool(rh.enabled, d.enabled),
    type,
    length: int(rh.length, d.length, min, max),
    height: intIn(rh.height, d.height, HANDLE_HEIGHT),
    recess: snap(num(rh.recess, d.recess), HANDLE_RECESS),
    // Статична з M4 у моделі — не тонша за 10 (handleThickness).
    thickness: snap(num(rh.thickness, d.thickness), HANDLE_THICKNESS),
    screw,
    post,
    bar: intIn(rh.bar, d.bar, HANDLE_BAR),
    nut: bool(rh.nut, d.nut),
  };
}

function screws(rs: RawParams["screws"] = {}, b: Base): CaseParams["screws"] {
  const d = D.screws;
  const size = pick<ScrewSize>(rs.size, SCREW_SIZES, d.size);
  const span = (v: unknown, def: number, side: number) => {
    const lim = screwSpanLimits(size, side, b.wall, b.v.radius);
    return int(v, def, lim.min, lim.max);
  };
  return {
    enabled: bool(rs.enabled, d.enabled),
    size,
    ear: int(rs.ear, d.ear, earMin(size), EAR.max),
    countersunk: bool(rs.countersunk, d.countersunk),
    left: pickNum(rs.left, SCREW_SIDE_COUNTS, d.left),
    right: pickNum(rs.right, SCREW_SIDE_COUNTS, d.right),
    back: pickNum(rs.back, SCREW_SIDE_COUNTS, d.back),
    front: pickNum(rs.front, SCREW_SIDE_COUNTS, d.front),
    spanShort: span(rs.spanShort, d.spanShort, b.width),
    spanLong: span(rs.spanLong, d.spanLong, b.length),
  };
}

function floorMounts(rf: RawParams["floorMounts"] = {}, b: Base): CaseParams["floorMounts"] {
  const d = D.floorMounts;
  const screw = pickNum(rf.screw, FLOOR_SCREWS, d.screw);
  const head = pick(rf.head, ["csk", "cyl"] as const, d.head);
  const lim = floorSpanLimits(b.length, b.width, screw, head);
  return {
    enabled: bool(rf.enabled, d.enabled),
    screw,
    head,
    count: pickNum(rf.count, SCREW_COUNTS, d.count),
    spanX: int(rf.spanX, d.spanX, lim.min, lim.spanX),
    spanY: int(rf.spanY, d.spanY, lim.min, lim.spanY),
  };
}

function standoffs(rso: RawParams["standoffs"] = {}, b: Base): CaseParams["standoffs"] {
  const so = D.standoffs;
  const b0 = so.boards[0];
  // Плати — масив, щонайменше одна (типова, якщо не задано).
  const rawBoards: DeepPartial<Board>[] = Array.isArray(rso.boards) && rso.boards.length ? (rso.boards as DeepPartial<Board>[]) : [{}];
  const boards = rawBoards.slice(0, BOARD_MAX).map((rb) => {
    const size = pick(rb?.size, STANDOFF_SCREWS, b0.size);
    const hole = pick(rb?.hole, ["self", "insert"] as const, b0.hole);
    const lim0 = standoffLimits(b.length, b.width, b.height, { size, hole, spanX: 0, spanY: 0 });
    const spanX = int(rb?.spanX, b0.spanX, STANDOFF_SPAN.min, lim0.spanX);
    const spanY = int(rb?.spanY, b0.spanY, STANDOFF_SPAN.min, lim0.spanY);
    const lim = standoffLimits(b.length, b.width, b.height, { size, hole, spanX, spanY });
    return {
      size,
      hole,
      height: int(rb?.height, b0.height, STANDOFF_HEIGHT.min, lim.height),
      spanX,
      spanY,
      count: pickNum(rb?.count, SCREW_COUNTS, b0.count),
      x: int(rb?.x, 0, -lim.x, lim.x),
      y: int(rb?.y, 0, -lim.y, lim.y),
    };
  });
  return { enabled: bool(rso.enabled, so.enabled), boards };
}

function handHoles(rhh: RawParams["handHoles"] = {}, rm: RawParams["magnets"] = {}, b: Base): CaseParams["handHoles"] {
  const d = D.handHoles;
  const side = pick(rhh.side, ["short", "long"] as const, d.side);
  const magnetsOn = bool(rm.enabled, D.magnets.enabled);
  const wMax = handWidthMax(side === "long" ? b.length : b.width, magnetsOn ? num(rm.diameter, D.magnets.diameter) : 0);
  return {
    enabled: bool(rhh.enabled, d.enabled),
    side,
    width: int(rhh.width, d.width, HAND_WIDTH.min, wMax),
    height: intIn(rhh.height, d.height, HAND_HEIGHT),
    offset: intIn(rhh.offset, d.offset, HAND_OFFSET),
  };
}

function cutout(rcu: RawParams["cutout"] = {}): CaseParams["cutout"] {
  const d = D.cutout;
  return {
    enabled: bool(rcu.enabled, d.enabled),
    side: pick(rcu.side, ["long", "short"] as const, d.side),
    count: pickNum(rcu.count, [1, 2] as const, d.count),
    width: intIn(rcu.width, d.width, CUT_WIDTH),
    depth: intIn(rcu.depth, d.depth, CUT_DEPTH),
    radius: intIn(rcu.radius, d.radius, CUT_RADIUS),
  };
}

function perforation(rpf: RawParams["perforation"] = {}): CaseParams["perforation"] {
  const d = D.perforation;
  return {
    enabled: bool(rpf.enabled, d.enabled),
    pattern: pick(rpf.pattern, PERF_PATTERNS, d.pattern),
    size: intIn(rpf.size, d.size, PERF_SIZE),
    bridge: intIn(rpf.bridge, d.bridge, PERF_BRIDGE),
    margin: intIn(rpf.margin, d.margin, PERF_MARGIN),
    walls: bool(rpf.walls, d.walls),
    floor: bool(rpf.floor, d.floor),
    lid: bool(rpf.lid, d.lid),
  };
}

function latch(rla: RawParams["latch"] = {}): CaseParams["latch"] {
  const d = D.latch;
  const sides = { ...d.sides };
  for (const sd of WALL_SIDES) sides[sd] = bool(rla.sides?.[sd], sides[sd]);
  // Хоч одна сторона — інакше спереду.
  if (!WALL_SIDES.some((sd) => sides[sd])) sides.front = true;
  return {
    enabled: bool(rla.enabled, d.enabled),
    sides,
    perLong: pickNum(rla.perLong, LATCH_PER, d.perLong as 1),
    perShort: pickNum(rla.perShort, LATCH_PER, d.perShort as 1),
    gapLong: intIn(rla.gapLong, d.gapLong, LATCH_GAP),
    gapShort: intIn(rla.gapShort, d.gapShort, LATCH_GAP),
    screw: pick(rla.screw, LATCH_SCREWS, d.screw),
    width: intIn(rla.width, d.width, LATCH_WIDTH),
    nut: bool(rla.nut, d.nut),
    style: pick(rla.style, ["flip", "clip"] as const, d.style),
  };
}

/** Сторони бічних ручок: можна кілька (хоч одна); старий запис «both / left / right» — короткі стінки. */
function sideHandleSides(raw: unknown, def: Record<WallSide, boolean>): Record<WallSide, boolean> {
  if (raw === "both" || raw === "left" || raw === "right") return { left: raw !== "right", right: raw !== "left", back: false, front: false };
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<WallSide, unknown>>;
  const sides = { ...def };
  for (const sd of WALL_SIDES) sides[sd] = bool(r[sd], sides[sd]);
  if (!WALL_SIDES.some((sd) => sides[sd])) sides.left = sides.right = true;
  return sides;
}

function sideHandles(rsh: RawParams["sideHandles"] = {}, b: Base): CaseParams["sideHandles"] {
  const d = D.sideHandles;
  const type = pick(rsh.type, ["fixed", "fold"] as const, d.type);
  const screw = pick(rsh.screw, SIDE_HANDLE_SCREWS, d.screw);
  const ears = pick(rsh.ears, ["wide", "thin"] as const, d.ears);
  // Статична в моделі — не тонша за потрібну під головку (див. sideHandleThickMin).
  const thickness = snap(num(rsh.thickness, d.thickness), SIDE_HANDLE_THICKNESS);
  // Ніжки й хват: 0 — за типом; інакше в межах (статичній ніжка в моделі — не вужча за sideLegMin).
  const orAuto = (v: unknown, def: number, spec: RangeSpec) => (num(v, def) === 0 ? 0 : intIn(v, def, spec));
  const post = orAuto(rsh.post, d.post, SIDE_HANDLE_POST);
  const bar = orAuto(rsh.bar, d.bar, HANDLE_BAR);
  const reach = sideHandleReachLimits(b.type, { type, screw, thickness, ears, post, bar });
  const { leg } = sideLegGrip({ type, screw, ears, post, bar });
  // Ширина — у межах найкоротшої з вибраних стінок.
  const sides = sideHandleSides(rsh.sides, d.sides);
  const span = sideHandleWallSpan(b, sides);
  return {
    enabled: bool(rsh.enabled, d.enabled),
    type,
    sides,
    screw,
    width: int(rsh.width, d.width, sideHandleWidthMin(type, span, ears, leg), sideHandleWidthMax(span)),
    reach: int(rsh.reach, d.reach, reach.min, reach.max),
    offset: int(rsh.offset, d.offset, SIDE_HANDLE_OFFSET.min, sideHandleOffsetMax(b.height)),
    thickness,
    post,
    bar,
    nut: bool(rsh.nut, d.nut),
    ears,
  };
}

function dividers(rdv: RawParams["dividers"] = {}): CaseParams["dividers"] {
  const d = D.dividers;
  const rows = int(rdv.rows, d.rows, 1, DIVIDER_MAX);
  const cols = int(rdv.cols, d.cols, 1, DIVIDER_MAX);
  return {
    // Невідомий або ще не реалізований тип → без перегородок.
    type: pick(rdv.type, DIVIDER_TYPES.filter((t) => t.ready).map((t) => t.id), d.type),
    rows,
    cols,
    removed: cleanRemoved(Array.isArray(rdv.removed) ? rdv.removed : [], rows, cols),
    low: bool(rdv.low, d.low),
    scoop: bool(rdv.scoop, d.scoop),
    manual: bool(rdv.manual, d.manual),
    height: intIn(rdv.height, d.height, DIVIDER_HEIGHT),
    binCorner: pick(rdv.binCorner, BIN_CORNERS, d.binCorner),
    binGrid: bool(rdv.binGrid, d.binGrid),
    binMat: bool(rdv.binMat, d.binMat),
    lid: bool(rdv.lid, d.lid),
  };
}

function ribs(rr: RawParams["ribs"] = {}): CaseParams["ribs"] {
  const d = D.ribs;
  const row = (r: Partial<RibRow> | undefined, dflt: RibRow): RibRow => ({
    count: intIn(r?.count, dflt.count, RIB_COUNT),
    pitch: intIn(r?.pitch, dflt.pitch, RIB_PITCH),
    offset: intIn(r?.offset, dflt.offset, RIB_OFFSET),
  });
  return { manual: bool(rr.manual, d.manual), long: row(rr.long, d.long), short: row(rr.short, d.short) };
}

function tray(rt: RawParams["tray"] = {}): CaseParams["tray"] {
  const d0 = D.tray.tiers[0];
  const tiers = (Array.isArray(rt.tiers) && rt.tiers.length ? rt.tiers : [d0]).slice(0, TRAY_TIERS_MAX).map((t0) => {
    const t = (t0 ?? {}) as Partial<TrayTier>;
    const rows = int(t.rows, d0.rows, 1, DIVIDER_MAX);
    const cols = int(t.cols, d0.cols, 1, DIVIDER_MAX);
    return {
      floor: snap(num(t.floor, d0.floor), TRAY_FLOOR),
      wall: snap(num(t.wall, d0.wall), TRAY_WALL),
      rim: snap(num(t.rim, d0.rim), TRAY_RIM),
      rows,
      cols,
      removed: cleanRemoved(Array.isArray(t.removed) ? t.removed : [], rows, cols),
      manual: bool(t.manual, d0.manual),
      height: snap(num(t.height, d0.height), TRAY_DIV_HEIGHT),
      scoop: bool(t.scoop, d0.scoop),
    };
  });
  return { enabled: bool(rt.enabled, D.tray.enabled), tiers };
}

/**
 * Приводить довільний (зокрема з URL) набір параметрів до валідного
 * CaseParams: невідомі значення → дефолт, числа — у межі з кроком 1 мм,
 * залежні межі (ручка ≤ L − 20, вушко ≥ отвір + 6) застосовуються тут.
 */
export function normalizeParams(raw: RawParams = {}): CaseParams {
  const b = base(raw);
  return {
    type: b.type,
    length: b.length,
    width: b.width,
    height: b.height,
    wall: b.wall,
    floor: b.floor,
    lid: lid(raw.lid),
    magnets: magnets(raw.magnets),
    handle: handle(raw.handle, b),
    screws: screws(raw.screws, b),
    floorMounts: floorMounts(raw.floorMounts, b),
    standoffs: standoffs(raw.standoffs, b),
    handHoles: handHoles(raw.handHoles, raw.magnets, b),
    cutout: cutout(raw.cutout),
    perforation: perforation(raw.perforation),
    latch: latch(raw.latch),
    sideHandles: sideHandles(raw.sideHandles, b),
    dividers: dividers(raw.dividers),
    ribs: ribs(raw.ribs),
    tray: tray(raw.tray),
  };
}
