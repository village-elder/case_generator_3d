/**
 * src/model/codec.ts — компактне кодування параметрів кейса для посилання
 * (?c=<hex>) і реєстр фіч, з якого генерується docs/URL_CODEC.md.
 *
 * Пейлоад — потік бітів, записаний 16-вими цифрами:
 *   версія (4 біти) · база (завжди) · записи фіч · 0x0 (кінець) · CRC-8
 * Запис фічі — її 16-вий ID (4 біти) і поля одне за одним. Поле:
 *   діапазон min…max з кроком step → номер кроку (v − min) / step у
 *     ceil(log2(кількість значень)) бітах;
 *   список значень → індекс; так/ні → 1 біт.
 * Фічі немає в записі — вона вимкнена (для кришки — накладна, для
 * перегородок — немає). Межі полів беруться зі схеми, тож реєстр і панель
 * не розходяться; залежні межі (ручка ≤ L − 20 тощо) застосовує
 * normalizeParams після декодування.
 */
import {
  BIN_CORNERS,
  CUT_DEPTH,
  CUT_RADIUS,
  CUT_WIDTH,
  DEFAULT_PARAMS,
  DIMS,
  DIVIDER_MAX,
  DIVIDER_HEIGHT,
  DIVIDER_TYPES,
  EAR,
  FLOOR,
  FLOOR_SCREWS,
  FLOOR_SPAN,
  HAND_HEIGHT,
  HAND_OFFSET,
  HAND_WIDTH,
  HANDLE_HEIGHT,
  HANDLE_LENGTH,
  HANDLE_TYPES,
  HANDLE_BAR,
  HANDLE_POST,
  HANDLE_RECESS,
  HANDLE_SCREWS,
  HANDLE_THICKNESS,
  HINGE_AXLE,
  HINGE_BOLTS,
  HINGE_COUNTS,
  HINGE_PITCH,
  HINGE_PRINT_GAPS,
  HINGE_WIDTH,
  LID_HEIGHT,
  OVERLAP_GAPS,
  OVERLAP_LIP,
  LATCH_GAP,
  LATCH_PER,
  LATCH_SCREWS,
  LATCH_WIDTH,
  SIDE_HANDLE_OFFSET,
  SIDE_HANDLE_REACH,
  SIDE_HANDLE_SCREWS,
  SIDE_HANDLE_POST,
  SIDE_HANDLE_THICKNESS,
  SIDE_HANDLE_WIDTH,
  RIB_COUNT,
  RIB_PITCH,
  RIB_OFFSET,
  type LidType,
  MAGNET_DIAMETERS,
  MAGNET_THICKNESSES,
  PERF_BRIDGE,
  PERF_MARGIN,
  PERF_PATTERNS,
  PERF_SIZE,
  SCREW_COUNTS,
  SCREW_SIDE_COUNTS,
  TRAY_FLOOR,
  TRAY_RIM,
  TRAY_WALL,
  TRAY_DIV_HEIGHT,
  SCREW_SIZES,
  SCREW_SPAN,
  SLIDE_DEPTHS,
  SLIDE_GAPS,
  SLIDE_THICKNESS,
  STACK_GAPS,
  STACK_LIP,
  STANDOFF_HEIGHT,
  STANDOFF_SCREWS,
  STANDOFF_SPAN,
  BOARD_MAX,
  BOARD_OFFSET,
  WALL,
  cloneParams,
  isHinged,
  type CaseParams,
  type RangeSpec,
} from "./schema.js";
import { allSegments } from "./dividers.js";
import { normalizeParams } from "./params.js";

/**
 * Версія формату (перша 16-ва цифра пейлоаду). 3 — ширші межі розмірів
 * (область друку 330 × 320 × 325); 4 — більший виліт бічних ручок (складні).
 * Старіші посилання читаються з тодішніми межами (LEGACY_RANGES).
 */
export const CODEC_VERSION = 4;
/** Найстаріша версія, яку ще вміємо читати. */
const MIN_VERSION = 2;
const ID_BITS = 4;
const END_ID = 0x0;
/** Позначка 0xF — розширення: далі ще EXT_BITS біт номера (номери від 0xF і більше). */
const EXT_ID = 0xf;
const EXT_BITS = 8;

type Value = string | number | boolean;

export type FieldKind =
  /** legacy — межі в старіших версіях формату (ширина поля в старих посиланнях). */
  | { kind: "range"; spec: RangeSpec; legacy?: Legacy[] }
  | { kind: "enum"; values: readonly Value[] }
  | { kind: "bool" };

export interface FieldDef {
  /** Шлях у CaseParams: "magnets.diameter". */
  key: string;
  label: string;
  type: FieldKind;
  /** Поле пишеться лише за умови (від уже записаних полів). */
  when?: { label: string; test: (p: CaseParams) => boolean };
  /** Значення не лежить у параметрах за key, а виводиться з них (і назад) — для старих форм поля. */
  get?: (p: CaseParams) => Value;
  set?: (p: CaseParams, v: Value) => void;
}

export interface FeatureDef {
  id: number;
  key: string;
  label: string;
  /** Чи пишеться запис (фіча ввімкнена / не типова). */
  present: (p: CaseParams) => boolean;
  /** Що зробити при читанні запису, перед полями (увімкнути фічу). */
  enable?: (p: CaseParams) => void;
  fields: FieldDef[];
  /**
   * Список однакових записів після полів (плати на стійках): кількість − 1
   * (⌈log₂ max⌉ біт), далі поля кожного запису; ключі полів — у межах запису.
   */
  list?: { key: string; label: string; max: number; fields: FieldDef[]; make: () => Record<string, unknown> };
  /** Додаткові дані після полів (прибрані відрізки перегородок). */
  extra?: { label: string; doc: string; encode: (w: BitWriter, p: CaseParams) => void; decode: (r: BitReader, p: CaseParams) => void };
  /**
   * Поля, дописані до запису згодом — пишуться в самому кінці (після списку
   * й додаткових даних). Старе посилання без них читається з типовими
   * значеннями, бо декодер знає довжину запису.
   */
  tail?: FieldDef[];
  /**
   * Запис лише для читання старих посилань (не пишеться): опис для
   * документації й перетворення прочитаного в теперішні параметри.
   */
  readOnly?: { doc: string; upgrade: (p: CaseParams) => void };
}

/** Межі поля до версії формату before (не включно). */
interface Legacy {
  before: number;
  spec: RangeSpec;
}
const v3 = (spec: RangeSpec, old: Partial<RangeSpec>): [RangeSpec, Legacy[]] => [spec, [{ before: 3, spec: { ...spec, ...old } }]];
/** Межі, розширені в нових версіях: спека → її межі в старіших (від найстарішої). */
const LEGACY_RANGES = new Map<RangeSpec, Legacy[]>([
  v3(HANDLE_LENGTH, { max: 250 }),
  v3(SCREW_SPAN, { max: 256 }),
  v3(FLOOR_SPAN, { max: 250 }),
  v3(STANDOFF_HEIGHT, { max: 145 }),
  v3(STANDOFF_SPAN, { max: 250 }),
  v3(BOARD_OFFSET, { min: -125, max: 125 }),
  v3(HAND_WIDTH, { max: 240 }),
  v3(DIVIDER_HEIGHT, { max: 145 }),
  v3(TRAY_RIM, { max: 145 }),
  v3(SIDE_HANDLE_WIDTH, { max: 240 }),
  v3(SIDE_HANDLE_OFFSET, { max: 100 }),
  v3(RIB_PITCH, { max: 250 }),
  v3(RIB_OFFSET, { max: 125 }),
  v3(LATCH_GAP, { max: 250 }),
  [SIDE_HANDLE_REACH, [{ before: 4, spec: { ...SIDE_HANDLE_REACH, max: 30 } }]],
]);
const V2_DIMS = { length: 250, width: 250, height: 150 } as const;

const range = (spec: RangeSpec, legacy = LEGACY_RANGES.get(spec)): FieldKind => ({ kind: "range", spec, legacy });
const oneOf = (values: readonly Value[]): FieldKind => ({ kind: "enum", values });
const bool: FieldKind = { kind: "bool" };
const dim = (key: "length" | "width" | "height") => {
  const d = DIMS.find((x) => x.key === key)!;
  return range({ min: d.min, max: d.max, step: d.step }, [{ before: 3, spec: { min: d.min, max: V2_DIMS[key], step: d.step } }]);
};
const lidIs = (...types: CaseParams["lid"]["type"][]) => (p: CaseParams) => types.includes(p.lid.type);

/** База — завжди, без ID, одразу після версії. */
export const BASE_FIELDS: FieldDef[] = [
  { key: "type", label: "Тип кейса", type: oneOf(["normal", "reinforced", "rugged"]) },
  { key: "length", label: "Довжина (внутр.)", type: dim("length") },
  { key: "width", label: "Ширина (внутр.)", type: dim("width") },
  { key: "height", label: "Висота (внутр.)", type: dim("height") },
  { key: "wall", label: "Стінка", type: range(WALL) },
  { key: "floor", label: "Дно", type: range(FLOOR) },
];

const on = (key: keyof CaseParams) => ({
  present: (p: CaseParams) => (p[key] as { enabled: boolean }).enabled,
  enable: (p: CaseParams) => ((p[key] as { enabled: boolean }).enabled = true),
});

export const FEATURES: FeatureDef[] = [
  {
    id: 0x1,
    key: "lid",
    label: "Кришка (не типова)",
    // Накладна з усім автоматичним — без запису.
    present: (p) => p.lid.type !== "overlap" || !p.lid.heightAuto || !p.lid.lipAuto || p.lid.lipGap !== 0.2,
    fields: [
      // Порядок кодів фіксований (не порядок карток): нові типи — лише в кінець.
      { key: "lid.type", label: "Тип кришки", type: oneOf(["overlap", "hingePrinted", "hingeBolt", "sliding", "none", "slideCap"] satisfies LidType[]) },
      { key: "lid.stackLip", label: "Бортик штабеля", type: range(STACK_LIP), when: { label: "без кришки", test: lidIs("none") } },
      { key: "lid.stackGap", label: "Зазор штабеля", type: oneOf(STACK_GAPS), when: { label: "без кришки", test: lidIs("none") } },
      { key: "lid.slideThickness", label: "Товщина висувної", type: oneOf(SLIDE_THICKNESS), when: { label: "висувна", test: lidIs("sliding") } },
      { key: "lid.slideDepth", label: "Глибина паза", type: oneOf(SLIDE_DEPTHS), when: { label: "висувна", test: lidIs("sliding") } },
      { key: "lid.slideGap", label: "Зазор паза / напрямної", type: oneOf(SLIDE_GAPS), when: { label: "висувна чи насувна", test: lidIs("sliding", "slideCap") } },
      { key: "lid.slideDetent", label: "Фіксатор", type: bool, when: { label: "висувна чи насувна", test: lidIs("sliding", "slideCap") } },
      { key: "lid.slideFinger", label: "Виїмка / рифлення під палець", type: bool, when: { label: "висувна чи насувна", test: lidIs("sliding", "slideCap") } },
      { key: "lid.hingeBolt", label: "Гвинт-вісь", type: oneOf(HINGE_BOLTS), when: { label: "завіси з гвинтами", test: lidIs("hingeBolt") } },
      { key: "lid.hingeNut", label: "Гвинт у гайку", type: bool, when: { label: "завіси з гвинтами", test: lidIs("hingeBolt") } },
      { key: "lid.hingeWidth", label: "Ширина завіси", type: range(HINGE_WIDTH), when: { label: "завіси", test: (p) => isHinged(p.lid.type) } },
      { key: "lid.hingeAxle", label: "Ø осі", type: range(HINGE_AXLE), when: { label: "друковані завіси", test: lidIs("hingePrinted") } },
      { key: "lid.hingeGap", label: "Зазор завіси", type: oneOf(HINGE_PRINT_GAPS), when: { label: "друковані завіси", test: lidIs("hingePrinted") } },
      { key: "lid.heightAuto", label: "Висота кришки авто", type: bool, when: { label: "накладна, завіси", test: lidIs("overlap", "hingeBolt", "hingePrinted") } },
      {
        key: "lid.height",
        label: "Висота кришки",
        type: range(LID_HEIGHT),
        when: { label: "висота вручну", test: (p) => lidIs("overlap", "hingeBolt", "hingePrinted")(p) && !p.lid.heightAuto },
      },
      { key: "lid.lipAuto", label: "Фальц авто", type: bool, when: { label: "накладна", test: lidIs("overlap") } },
      { key: "lid.lip", label: "Фальц", type: range(OVERLAP_LIP), when: { label: "накладна, фальц вручну", test: (p) => p.lid.type === "overlap" && !p.lid.lipAuto } },
      { key: "lid.lipGap", label: "Зазор фальцу", type: oneOf(OVERLAP_GAPS), when: { label: "накладна", test: lidIs("overlap") } },
    ],
    // Дописано згодом — у кінці запису (старі посилання: 2 завіси, рівномірно).
    tail: [
      { key: "lid.hingeCount", label: "Кількість завіс", type: oneOf(HINGE_COUNTS), when: { label: "завіси з гвинтами", test: lidIs("hingeBolt") } },
      { key: "lid.hingePitch", label: "Між осями завіс (0 — рівномірно)", type: range(HINGE_PITCH), when: { label: "завіси з гвинтами", test: lidIs("hingeBolt") } },
    ],
  },
  {
    id: 0x2,
    key: "magnets",
    label: "Магніти",
    ...on("magnets"),
    fields: [
      { key: "magnets.diameter", label: "Діаметр", type: oneOf(MAGNET_DIAMETERS) },
      { key: "magnets.thickness", label: "Товщина", type: oneOf(MAGNET_THICKNESSES) },
    ],
  },
  {
    id: 0x3,
    key: "handle",
    label: "Ручка",
    ...on("handle"),
    fields: [
      { key: "handle.type", label: "Тип", type: oneOf(HANDLE_TYPES) },
      { key: "handle.length", label: "Ширина", type: range(HANDLE_LENGTH) },
      { key: "handle.height", label: "Виліт", type: range(HANDLE_HEIGHT) },
      { key: "handle.thickness", label: "Товщина", type: range(HANDLE_THICKNESS), when: { label: "складна", test: (p) => p.handle.type === "fold" } },
      { key: "handle.recess", label: "Заглиблення", type: range(HANDLE_RECESS), when: { label: "складна", test: (p) => p.handle.type === "fold" } },
      { key: "handle.nut", label: "Гайка", type: bool, when: { label: "складна", test: (p) => p.handle.type === "fold" } },
    ],
    // Дописано згодом — у кінці запису (старі посилання: статична завтовшки 8, гвинти M3).
    tail: [
      { key: "handle.thickness", label: "Товщина", type: range(HANDLE_THICKNESS), when: { label: "статична", test: (p) => p.handle.type !== "fold" } },
      { key: "handle.screw", label: "Гвинт", type: oneOf(HANDLE_SCREWS) },
      // Старі посилання: статична — з гайками.
      { key: "handle.nut", label: "Гайка", type: bool, when: { label: "статична", test: (p) => p.handle.type !== "fold" } },
      // Старі посилання: ніжки 10, хват 7.
      { key: "handle.post", label: "Ширина ніжок", type: range(HANDLE_POST) },
      { key: "handle.bar", label: "Ширина хвату", type: range(HANDLE_BAR) },
    ],
  },
  {
    id: 0x4,
    key: "screws",
    label: "Зовнішні кріплення",
    ...on("screws"),
    fields: [
      { key: "screws.size", label: "Гвинт", type: oneOf(SCREW_SIZES) },
      { key: "screws.ear", label: "Виліт вушка", type: range(EAR) },
      { key: "screws.countersunk", label: "Потай", type: bool },
      { key: "screws.left", label: "Ліва сторона", type: oneOf(SCREW_SIDE_COUNTS) },
      { key: "screws.right", label: "Права сторона", type: oneOf(SCREW_SIDE_COUNTS) },
      { key: "screws.back", label: "Задня сторона", type: oneOf(SCREW_SIDE_COUNTS) },
      { key: "screws.front", label: "Передня сторона", type: oneOf(SCREW_SIDE_COUNTS) },
      {
        key: "screws.spanShort",
        label: "Відстань на коротких",
        type: range(SCREW_SPAN),
        when: { label: "по 2 на лівій чи правій", test: (p) => p.screws.left === 2 || p.screws.right === 2 },
      },
      {
        key: "screws.spanLong",
        label: "Відстань на довгих",
        type: range(SCREW_SPAN),
        when: { label: "по 2 на задній чи передній", test: (p) => p.screws.back === 2 || p.screws.front === 2 },
      },
    ],
  },
  {
    id: 0x5,
    key: "floorMounts",
    label: "Внутрішні кріплення",
    ...on("floorMounts"),
    fields: [
      { key: "floorMounts.screw", label: "Шуруп", type: oneOf(FLOOR_SCREWS) },
      { key: "floorMounts.head", label: "Головка", type: oneOf(["csk", "cyl"]) },
      { key: "floorMounts.count", label: "Кількість", type: oneOf(SCREW_COUNTS) },
      { key: "floorMounts.spanX", label: "Відстань X", type: range(FLOOR_SPAN) },
      { key: "floorMounts.spanY", label: "Відстань Y", type: range(FLOOR_SPAN), when: { label: "4 шт", test: (p) => p.floorMounts.count === 4 } },
    ],
  },
  {
    id: 0x6,
    key: "standoffs",
    label: "Стійки під плату",
    ...on("standoffs"),
    fields: [],
    list: {
      key: "standoffs.boards",
      label: "Плати",
      max: BOARD_MAX,
      make: () => ({ ...DEFAULT_PARAMS.standoffs.boards[0] }),
      fields: [
        { key: "size", label: "Гвинт", type: oneOf(STANDOFF_SCREWS) },
        { key: "hole", label: "Отвір", type: oneOf(["self", "insert"]) },
        { key: "height", label: "Висота стійки", type: range(STANDOFF_HEIGHT) },
        { key: "spanX", label: "Між осями X", type: range(STANDOFF_SPAN) },
        { key: "spanY", label: "Між осями Y", type: range(STANDOFF_SPAN) },
        { key: "count", label: "Кількість стійок", type: oneOf(SCREW_COUNTS) },
        { key: "x", label: "Зсув центру X від центру кейса", type: range(BOARD_OFFSET) },
        { key: "y", label: "Зсув центру Y від центру кейса", type: range(BOARD_OFFSET) },
      ],
    },
  },
  {
    id: 0x7,
    key: "handHoles",
    label: "Отвори для рук",
    ...on("handHoles"),
    fields: [
      { key: "handHoles.side", label: "Сторони", type: oneOf(["short", "long"]) },
      { key: "handHoles.width", label: "Ширина", type: range(HAND_WIDTH) },
      { key: "handHoles.height", label: "Висота", type: range(HAND_HEIGHT) },
      { key: "handHoles.offset", label: "Від верху корпусу", type: range(HAND_OFFSET) },
    ],
  },
  {
    id: 0x8,
    key: "cutout",
    label: "Виріз для доступу",
    ...on("cutout"),
    fields: [
      { key: "cutout.side", label: "Сторони", type: oneOf(["long", "short"]) },
      { key: "cutout.count", label: "Кількість", type: oneOf([1, 2]) },
      { key: "cutout.width", label: "Ширина, %", type: range(CUT_WIDTH) },
      { key: "cutout.depth", label: "Глибина, %", type: range(CUT_DEPTH) },
      { key: "cutout.radius", label: "Радіус кутів", type: range(CUT_RADIUS) },
    ],
  },
  {
    id: 0x9,
    key: "perforation",
    label: "Перфорація",
    ...on("perforation"),
    fields: [
      { key: "perforation.pattern", label: "Візерунок", type: oneOf(PERF_PATTERNS) },
      { key: "perforation.size", label: "Розмір отвору", type: range(PERF_SIZE) },
      { key: "perforation.bridge", label: "Перемичка", type: range(PERF_BRIDGE) },
      { key: "perforation.margin", label: "Поля", type: range(PERF_MARGIN) },
      { key: "perforation.walls", label: "Стінки", type: bool },
      { key: "perforation.floor", label: "Дно", type: bool },
      { key: "perforation.lid", label: "Кришка", type: bool },
    ],
  },
  {
    id: 0xa,
    key: "latch",
    label: "Замок-защіпка v1",
    present: () => false,
    enable: (p) => (p.latch.enabled = true),
    fields: [
      { key: "latch.v1count", label: "Кількість", type: oneOf([1, 2]) },
      { key: "latch.v1side", label: "Де дві", type: oneOf(["sides", "front"]), when: { label: "2 шт", test: (p) => (p.latch as { v1count?: number }).v1count === 2 } },
      { key: "latch.screw", label: "Гвинт-вісь", type: oneOf(LATCH_SCREWS) },
      { key: "latch.width", label: "Ширина", type: range({ min: 15, max: 30, step: 1 }) },
      { key: "latch.nut", label: "Гвинт у гайку", type: bool },
    ],
    tail: [{ key: "latch.style", label: "Тип защіпки", type: oneOf(["flip", "clip"]) }],
    readOnly: {
      doc: "Лише читання (не пишеться): «1 спереду» → перед × 1, «2 спереду» → перед × 2, «2 з боків» → ліво й право × 1. Тепер — запис 0x10.",
      upgrade: (p) => {
        const l = p.latch as CaseParams["latch"] & { v1count?: number; v1side?: string };
        const two = l.v1count === 2;
        const sides = two && l.v1side !== "front" ? ["left", "right"] : ["front"];
        l.sides = { front: false, back: false, left: false, right: false };
        for (const sd of sides) l.sides[sd as keyof typeof l.sides] = true;
        l.perLong = two && l.v1side === "front" ? 2 : 1;
        l.perShort = 1;
        delete l.v1count;
        delete l.v1side;
      },
    },
  },
  {
    id: 0xb,
    key: "dividers",
    label: "Перегородки",
    present: (p) => p.dividers.type !== "none",
    fields: [
      { key: "dividers.type", label: "Тип", type: oneOf(DIVIDER_TYPES.map((t) => t.id)) },
      { key: "dividers.rows", label: "Рядки", type: range({ min: 1, max: DIVIDER_MAX, step: 1 }) },
      { key: "dividers.cols", label: "Стовпці", type: range({ min: 1, max: DIVIDER_MAX, step: 1 }) },
      { key: "dividers.low", label: "Нижче на 10 мм", type: bool },
      { key: "dividers.manual", label: "Висота вручну", type: bool },
      { key: "dividers.height", label: "Висота над дном", type: range(DIVIDER_HEIGHT), when: { label: "висота вручну", test: (p) => p.dividers.manual } },
      { key: "dividers.scoop", label: "Скруглене дно", type: bool },
      {
        key: "dividers.binCorner",
        label: "Кутові вкладиші біля магнітів",
        type: oneOf(BIN_CORNERS),
        when: { label: "вкладиші", test: (p) => p.dividers.type === "bins" },
      },
      { key: "dividers.binGrid", label: "Сітка на дні під вкладиші", type: bool, when: { label: "вкладиші", test: (p) => p.dividers.type === "bins" } },
      { key: "dividers.lid", label: "Дублювати в кришці", type: bool },
    ],
    extra: {
      label: "Прибрані відрізки",
      doc:
        "1 біт «є прибрані»; якщо 1 — бітова маска всіх відрізків сітки (1 — прибраний) у порядку: " +
        "спершу вертикальні v{рядок}_{стовпець} (рядки 0…rows−1, стовпці 0…cols−2), потім горизонтальні " +
        "h{рядок}_{стовпець} (рядки 0…rows−2, стовпці 0…cols−1). Довжина маски = rows·(cols−1) + (rows−1)·cols.",
      encode: (w, p) => {
        const off = new Set(p.dividers.removed);
        w.write(off.size ? 1 : 0, 1, "є прибрані");
        if (!off.size) return;
        for (const s of allSegments(p.dividers.rows, p.dividers.cols)) w.write(off.has(s.id) ? 1 : 0, 1, s.id);
      },
      decode: (r, p) => {
        const removed: string[] = [];
        if (r.read(1)) for (const s of allSegments(p.dividers.rows, p.dividers.cols)) if (r.read(1)) removed.push(s.id);
        p.dividers.removed = removed;
      },
    },
    // Дописано згодом — у кінці запису (старі посилання: сітка в корпусі).
    tail: [{ key: "dividers.binMat", label: "Сітка окремою деталлю", type: bool, when: { label: "вкладиші із сіткою", test: (p) => p.dividers.type === "bins" && p.dividers.binGrid } }],
  },
  {
    id: 0xc,
    key: "tray",
    label: "Лоток на перегородках",
    present: (p) => p.tray.enabled,
    enable: (p) => (p.tray.enabled = true),
    fields: [
      { key: "tray.tiers.0.floor", label: "Дно лотка", type: range(TRAY_FLOOR) },
      { key: "tray.tiers.0.wall", label: "Бортик лотка", type: range(TRAY_WALL) },
      { key: "tray.tiers.0.rim", label: "Висота бортика", type: range(TRAY_RIM) },
      { key: "tray.tiers.0.rows", label: "Рядки", type: range({ min: 1, max: DIVIDER_MAX, step: 1 }) },
      { key: "tray.tiers.0.cols", label: "Стовпці", type: range({ min: 1, max: DIVIDER_MAX, step: 1 }) },
      { key: "tray.tiers.0.manual", label: "Висота перегородок вручну", type: bool },
      { key: "tray.tiers.0.height", label: "Висота перегородок у лотку", type: range(TRAY_DIV_HEIGHT), when: { label: "вручну", test: (p) => p.tray.tiers[0].manual } },
      { key: "tray.tiers.0.scoop", label: "Скруглене дно комірок", type: bool },
    ],
    extra: {
      label: "Прибрані відрізки лотка",
      doc: "Як у перегородок корпусу (0xB), для сітки лотка: 1 біт «є прибрані», далі — маска відрізків.",
      encode: (w, p) => {
        const t = p.tray.tiers[0];
        const off = new Set(t.removed);
        w.write(off.size ? 1 : 0, 1, "є прибрані");
        if (!off.size) return;
        for (const sg of allSegments(t.rows, t.cols)) w.write(off.has(sg.id) ? 1 : 0, 1, sg.id);
      },
      decode: (r, p) => {
        const t = p.tray.tiers[0];
        const removed: string[] = [];
        if (r.read(1)) for (const sg of allSegments(t.rows, t.cols)) if (r.read(1)) removed.push(sg.id);
        t.removed = removed;
      },
    },
  },
  {
    id: 0xd,
    key: "sideHandles",
    label: "Бічні ручки",
    ...on("sideHandles"),
    fields: [
      { key: "sideHandles.type", label: "Тип", type: oneOf(["fixed", "fold"]) },
      // Ліво / право (короткі стінки); перед і зад — у хвості запису.
      {
        key: "sideHandles.sides",
        label: "Сторони: ліво / право",
        type: oneOf(["both", "left", "right", "none"]),
        get: (p) => (p.sideHandles.sides.left ? (p.sideHandles.sides.right ? "both" : "left") : p.sideHandles.sides.right ? "right" : "none"),
        set: (p, v) => (p.sideHandles.sides = { ...p.sideHandles.sides, left: v === "both" || v === "left", right: v === "both" || v === "right" }),
      },
      { key: "sideHandles.screw", label: "Гвинт", type: oneOf(SIDE_HANDLE_SCREWS) },
      { key: "sideHandles.width", label: "Ширина", type: range(SIDE_HANDLE_WIDTH) },
      { key: "sideHandles.reach", label: "Виліт", type: range(SIDE_HANDLE_REACH) },
      { key: "sideHandles.offset", label: "Від верху корпусу", type: range(SIDE_HANDLE_OFFSET) },
      { key: "sideHandles.nut", label: "Гайка", type: bool, when: { label: "складні", test: (p) => p.sideHandles.type === "fold" } },
    ],
    // Дописано згодом — у кінці запису (старі посилання: звичайні вушка).
    tail: [
      { key: "sideHandles.ears", label: "Вушка", type: oneOf(["wide", "thin"]), when: { label: "складні", test: (p) => p.sideHandles.type === "fold" } },
      // Старі посилання: товщина 8 (статична — не менша за потрібну під головку).
      { key: "sideHandles.thickness", label: "Товщина", type: range(SIDE_HANDLE_THICKNESS) },
      // Старі посилання: статичні — з гайками.
      { key: "sideHandles.nut", label: "Гайка", type: bool, when: { label: "статичні", test: (p) => p.sideHandles.type !== "fold" } },
      // Старі посилання: ніжки й хват — за типом (0).
      { key: "sideHandles.post", label: "Ширина ніжок (0 — за типом)", type: range({ ...SIDE_HANDLE_POST, min: 0 }) },
      { key: "sideHandles.bar", label: "Ширина хвату (0 — за типом)", type: range({ ...HANDLE_BAR, min: 0 }) },
      // Старі посилання: лише короткі стінки.
      { key: "sideHandles.sides.front", label: "Сторони: перед", type: bool },
      { key: "sideHandles.sides.back", label: "Сторони: зад", type: bool },
    ],
  },
  // 0xE — «Ребра вручну» v1 (кількість; у захищеного — пар). Виведено з ужитку,
  // номер не перевикористовувати: такі посилання відкриваються з авто-ребрами.
  {
    id: 0xf,
    key: "ribs",
    label: "Ребра вручну",
    present: (p) => p.type !== "normal" && p.ribs.manual,
    enable: (p) => (p.ribs.manual = true),
    fields: [
      { key: "ribs.long.count", label: "Довга сторона: кількість", type: range(RIB_COUNT) },
      { key: "ribs.long.pitch", label: "Довга сторона: крок", type: range(RIB_PITCH) },
      { key: "ribs.long.offset", label: "Довга сторона: від кута", type: range(RIB_OFFSET) },
      { key: "ribs.short.count", label: "Коротка сторона: кількість", type: range(RIB_COUNT) },
      { key: "ribs.short.pitch", label: "Коротка сторона: крок", type: range(RIB_PITCH) },
      { key: "ribs.short.offset", label: "Коротка сторона: від кута", type: range(RIB_OFFSET) },
    ],
  },
  {
    id: 0x10,
    key: "latch",
    label: "Защіпки",
    ...on("latch"),
    fields: [
      { key: "latch.style", label: "Тип", type: oneOf(["flip", "clip"]) },
      { key: "latch.sides.front", label: "Перед", type: bool },
      { key: "latch.sides.back", label: "Зад", type: bool },
      { key: "latch.sides.left", label: "Ліво", type: bool },
      { key: "latch.sides.right", label: "Право", type: bool },
      { key: "latch.perLong", label: "На перед і зад", type: oneOf(LATCH_PER) },
      { key: "latch.screw", label: "Гвинт-вісь", type: oneOf(LATCH_SCREWS), when: { label: "відкидна", test: (p) => p.latch.style === "flip" } },
      { key: "latch.width", label: "Ширина", type: range(LATCH_WIDTH), when: { label: "відкидна", test: (p) => p.latch.style === "flip" } },
      { key: "latch.nut", label: "Гвинт у гайку", type: bool, when: { label: "відкидна", test: (p) => p.latch.style === "flip" } },
    ],
    tail: [
      { key: "latch.perShort", label: "На ліво і право", type: oneOf(LATCH_PER) },
      { key: "latch.width", label: "Ширина (з гачком)", type: range(LATCH_WIDTH), when: { label: "з гачком", test: (p) => p.latch.style === "clip" } },
      { key: "latch.gapLong", label: "Між осями: перед і зад (0 — рівномірно)", type: range(LATCH_GAP) },
      { key: "latch.gapShort", label: "Між осями: ліво і право (0 — рівномірно)", type: range(LATCH_GAP) },
    ],
  },
];

// ── Біти ────────────────────────────────────────────────────────────────

export interface TraceItem {
  label: string;
  bits: string;
  value: string;
}

export class BitWriter {
  private bits: number[] = [];
  readonly trace: TraceItem[] = [];
  write(v: number, n: number, label = "", shown?: string): void {
    const chunk: number[] = [];
    for (let i = n - 1; i >= 0; i--) chunk.push((v >> i) & 1);
    this.bits.push(...chunk);
    if (label) this.trace.push({ label, bits: chunk.join(""), value: shown ?? String(v) });
  }
  get length(): number {
    return this.bits.length;
  }
  /** Дописує біти й розбір іншого запису. */
  append(o: BitWriter): void {
    this.bits.push(...o.bits);
    this.trace.push(...o.trace);
  }
  /** 16-ві цифри (доповнено нулями до тетради). */
  hex(): string {
    const b = [...this.bits];
    while (b.length % 4) b.push(0);
    let out = "";
    for (let i = 0; i < b.length; i += 4) out += ((b[i] << 3) | (b[i + 1] << 2) | (b[i + 2] << 1) | b[i + 3]).toString(16);
    return out;
  }
}

export class BitReader {
  private pos = 0;
  private bits: number[];
  constructor(hex: string) {
    this.bits = [...hex].flatMap((h) => {
      const v = parseInt(h, 16);
      return [(v >> 3) & 1, (v >> 2) & 1, (v >> 1) & 1, v & 1];
    });
  }
  get left(): number {
    return this.bits.length - this.pos;
  }
  read(n: number): number {
    if (n > this.left) throw new Error("Посилання обрізане.");
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | this.bits[this.pos++];
    return v;
  }
  /** Наступні n біт — окремим читачем (тіло запису); цей читач їх пропускає. */
  take(n: number): BitReader {
    if (n > this.left) throw new Error("Посилання обрізане.");
    const r = new BitReader("");
    r.bits = this.bits.slice(this.pos, this.pos + n);
    this.pos += n;
    return r;
  }
}

/**
 * Довжина тіла запису в бітах — групами по 4 біти від старших: 1 біт «далі
 * ще група» + 3 біти значення (0…7 — 4 біти, 8…63 — 8, 64…511 — 12, …).
 */
function writeLength(w: BitWriter, n: number, label: string): void {
  const groups: number[] = [];
  let v = n;
  do {
    groups.unshift(v & 7);
    v >>= 3;
  } while (v > 0);
  const bits = groups.map((g, i) => ((i < groups.length - 1 ? 1 : 0) << 3) | g);
  for (const b of bits) w.write(b, 4);
  w.trace.push({ label, bits: bits.map((b) => b.toString(2).padStart(4, "0")).join(""), value: `${n} біт` });
}

function readLength(r: BitReader): number {
  let n = 0;
  for (;;) {
    const g = r.read(4);
    n = (n << 3) | (g & 7);
    if (!(g & 8)) return n;
  }
}

/** Номер запису: 0x1…0xE — 4 біти; від 0xF — 0xF і ще EXT_BITS біт. */
function writeId(w: BitWriter, id: number, label: string): void {
  if (id < EXT_ID) w.write(id, ID_BITS, label, hexId(id));
  else {
    w.write(EXT_ID, ID_BITS);
    w.write(id - EXT_ID, EXT_BITS);
    w.trace.push({ label, bits: EXT_ID.toString(2) + (id - EXT_ID).toString(2).padStart(EXT_BITS, "0"), value: hexId(id) });
  }
}

function readId(r: BitReader): number {
  const id = r.read(ID_BITS);
  return id === EXT_ID ? EXT_ID + r.read(EXT_BITS) : id;
}

/** Межі поля-діапазону в заданій версії формату. */
const specOf = (t: { spec: RangeSpec; legacy?: Legacy[] }, version: number): RangeSpec => t.legacy?.find((l) => version < l.before)?.spec ?? t.spec;

/** Кількість значень і бітів поля (у заданій версії формату). */
export function fieldBits(t: FieldKind, version = CODEC_VERSION): { count: number; bits: number } {
  const count = t.kind === "bool" ? 2 : t.kind === "enum" ? t.values.length : Math.round((specOf(t, version).max - specOf(t, version).min) / t.spec.step) + 1;
  return { count, bits: Math.max(1, Math.ceil(Math.log2(count))) };
}

function getPath(p: object, key: string): Value {
  return key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], p) as Value;
}

function setPath(p: object, key: string, v: Value): void {
  const ks = key.split(".");
  const last = ks.pop()!;
  const o = ks.reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], p) as Record<string, unknown>;
  o[last] = v;
}

function encodeField(w: BitWriter, f: FieldDef, p: object): void {
  const { bits } = fieldBits(f.type);
  const v = f.get ? f.get(p as CaseParams) : getPath(p, f.key);
  const t = f.type;
  let idx: number;
  if (t.kind === "bool") idx = v ? 1 : 0;
  else if (t.kind === "enum") idx = Math.max(0, t.values.indexOf(v));
  else idx = Math.min(Math.max(0, Math.round(((v as number) - t.spec.min) / t.spec.step)), fieldBits(t).count - 1);
  w.write(idx, bits, f.label, String(v));
}

function decodeField(r: BitReader, f: FieldDef, p: object, version: number): void {
  const { bits, count } = fieldBits(f.type, version);
  const idx = Math.min(r.read(bits), count - 1);
  const t = f.type;
  const v = t.kind === "bool" ? idx === 1 : t.kind === "enum" ? t.values[idx] : Math.round((specOf(t, version).min + idx * t.spec.step) * 1000) / 1000;
  if (f.set) f.set(p as CaseParams, v);
  else setPath(p, f.key, v);
}

/** CRC-8 (поліном 0x07) по байтах із пар 16-вих цифр. */
export function crc8(hex: string): string {
  let crc = 0;
  const h = hex.length % 2 ? `${hex}0` : hex;
  for (let i = 0; i < h.length; i += 2) {
    crc ^= parseInt(h.slice(i, i + 2), 16);
    for (let b = 0; b < 8; b++) crc = crc & 0x80 ? ((crc << 1) ^ 0x07) & 0xff : (crc << 1) & 0xff;
  }
  return crc.toString(16).padStart(2, "0");
}

/** Кодує параметри в 16-вий пейлоад (без «c=»); trace — розбір для документації. */
export function encodeCase(p: CaseParams, features: readonly FeatureDef[] = FEATURES): { hex: string; trace: TraceItem[] } {
  const w = new BitWriter();
  w.write(CODEC_VERSION, 4, "Версія", String(CODEC_VERSION));
  // База — теж із довжиною: нові базові поля можна дописувати в кінець.
  const base = new BitWriter();
  for (const f of BASE_FIELDS) encodeField(base, f, p);
  writeLength(w, base.length, "База: довжина");
  w.append(base);
  // features — інший реєстр лише для тестів сумісності (як записала б інша версія сайту).
  for (const feat of features) {
    if (!feat.present(p)) continue;
    const body = new BitWriter();
    for (const f of feat.fields) if (!f.when || f.when.test(p)) encodeField(body, f, p);
    if (feat.list) {
      const items = getPath(p, feat.list.key) as unknown as object[];
      body.write(items.length - 1, listBits(feat.list.max), `${feat.list.label}: кількість`, String(items.length));
      items.forEach((it, i) => {
        for (const f of feat.list!.fields) encodeField(body, { ...f, label: `${feat.list!.label} ${i + 1}: ${f.label}` }, it);
      });
    }
    feat.extra?.encode(body, p);
    for (const f of feat.tail ?? []) if (!f.when || f.when.test(p)) encodeField(body, f, p);
    writeId(w, feat.id, `ID ${hexId(feat.id)} — ${feat.label}`);
    writeLength(w, body.length, `${hexId(feat.id)}: довжина`);
    w.append(body);
  }
  w.write(END_ID, ID_BITS, "Кінець", hexId(END_ID));
  const out = w.hex();
  return { hex: out + crc8(out), trace: w.trace };
}

/** Порожня основа для декодування: усе вимкнено, кришка накладна, перегородок немає. */
function blank(): CaseParams {
  const p = cloneParams(DEFAULT_PARAMS);
  for (const k of ["magnets", "handle", "screws", "floorMounts", "standoffs", "handHoles", "cutout", "perforation", "latch", "sideHandles"] as const) {
    p[k].enabled = false;
  }
  p.lid.type = "overlap";
  p.dividers.type = "none";
  return p;
}

/**
 * Поля запису — поки в його тілі вистачає біт: старе посилання, записане
 * до появи поля, лишає йому типове значення.
 */
function decodeFields(r: BitReader, fields: FieldDef[], p: object, cp: CaseParams, version: number): void {
  for (const f of fields) {
    if (f.when && !f.when.test(cp)) continue;
    if (r.left < fieldBits(f.type, version).bits) return;
    decodeField(r, f, p, version);
  }
}

/**
 * Декодує 16-вий пейлоад; кидає помилку, якщо CRC не збігся чи дані обрізані.
 * Незнайомий запис (з новішої версії сайту) пропускається за довжиною, зайві
 * біти в кінці відомого запису (дописані згодом поля) — теж.
 */
export function decodeCase(hex: string): CaseParams {
  const s = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{3,}$/.test(s)) throw new Error("Посилання пошкоджене.");
  const body = s.slice(0, -2);
  if (crc8(body) !== s.slice(-2)) throw new Error("Посилання пошкоджене (контрольна сума).");
  const r = new BitReader(body);
  const version = r.read(4);
  if (version < MIN_VERSION || version > CODEC_VERSION) throw new Error(`Невідома версія посилання: ${version}.`);
  const p = blank();
  decodeFields(r.take(readLength(r)), BASE_FIELDS, p, p, version);
  while (r.left >= ID_BITS) {
    const id = readId(r);
    if (id === END_ID) break;
    const rec = r.take(readLength(r));
    const feat = FEATURES.find((x) => x.id === id);
    if (!feat) continue; // з новішої версії — пропускаємо
    feat.enable?.(p);
    decodeFields(rec, feat.fields, p, p, version);
    if (feat.list) {
      const n = rec.read(listBits(feat.list.max)) + 1;
      const items = Array.from({ length: n }, () => {
        const it = feat.list!.make();
        decodeFields(rec, feat.list!.fields, it, p, version);
        return it;
      });
      setPath(p, feat.list.key, items as unknown as Value);
    }
    feat.extra?.decode(rec, p);
    decodeFields(rec, feat.tail ?? [], p, p, version);
    feat.readOnly?.upgrade(p);
  }
  return normalizeParams(p);
}

/** Біт на кількість записів списку (зберігається кількість − 1). */
export const listBits = (max: number) => Math.max(1, Math.ceil(Math.log2(max)));

export const hexId = (id: number) => `0x${id.toString(16).toUpperCase()}`;
