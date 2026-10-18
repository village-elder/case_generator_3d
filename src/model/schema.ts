/**
 * src/model/schema.ts — опис моделі кейса: варіанти, параметри, межі,
 * дефолти. Панель параметрів і валідація будуються з цих даних, тож
 * новий параметр — це новий запис тут + його використання в geometry.ts.
 *
 * Усі розміри — у міліметрах.
 */

export type CaseType = "normal" | "reinforced" | "rugged";

/** Тип кришки (артборд 01b). */
export type HingeBolt = "M2.5" | "M3" | "M4";

export type LidType = "overlap" | "hingePrinted" | "hingeBolt" | "sliding" | "slideCap" | "none";

export interface LidSpec {
  id: LidType;
  label: string;
  /** Уже реалізовано в генераторі; інші показуються в стрічці як «скоро». */
  ready: boolean;
  note: string;
}

export const LID_TYPES: readonly LidSpec[] = [
  { id: "overlap", label: "Накладна", ready: true, note: "Кришка знімається повністю, тримається тертям або магнітами." },
  { id: "hingePrinted", label: "Друковані завіси", ready: true, note: "Без гвинтів і болтів — кришка защіпається на осьові виступи корпусу." },
  { id: "hingeBolt", label: "Завіси з болтами", ready: true, note: "Міцніше за друковані: головка болта врівень, гайка схована." },
  { id: "sliding", label: "Висувна", ready: true, note: "Пази в довгих стінках і задній; кришка висувається над передньою короткою стінкою." },
  { id: "slideCap", label: "Насувна", ready: true, note: "Висувна зовнішня: кришка-ковпак ковзає по напрямній зовні стінок і висувається вперед; ззаду — упор." },
  { id: "none", label: "Без кришки", ready: true, note: "Кришка не генерується: бортик нижнього кейса заходить у виїмку дна верхнього." },
];

/** Висота кришки вручну (статичні межі; залежні — у deriveGeometry). */
export const LID_HEIGHT: RangeSpec = { min: 3, max: 80, step: 1 };
/** Накладна: фальц вручну і зазор фальцу. */
export const OVERLAP_LIP: RangeSpec = { min: 1, max: 10, step: 1 };
export const OVERLAP_GAPS = [0.2, 0.3, 0.4, 0.5] as const;

/** Штабель («Без кришки»): бортик зверху й зазор виїмки в дні. */
export const STACK_LIP: RangeSpec = { min: 2, max: 5, step: 1 };
export const STACK_GAPS = [0.2, 0.3, 0.4, 0.5] as const;

/** Завіси з болтами. */
export const HINGE_WIDTH: RangeSpec = { min: 15, max: 40, step: 1 };
/** Завіси з болтами: кількість і відстань між осями (0 — рівномірно). */
export const HINGE_COUNTS = [1, 2, 3, 4] as const;
export const HINGE_PITCH: RangeSpec = { min: 0, max: 400, step: 1 };
export const HINGE_BOLTS: readonly HingeBolt[] = ["M2.5", "M3", "M4"];
/** Отвір під болт-вісь, головка (циліндрична, діаметр × висота), гайка (під ключ × висота). */
export const HINGE_HARDWARE: Record<HingeBolt, { hole: number; head: number; headH: number; nut: number; nutH: number }> = {
  "M2.5": { hole: 2.9, head: 4.5, headH: 2.5, nut: 5, nutH: 2 },
  M3: { hole: 3.4, head: 5.5, headH: 3, nut: 5.5, nutH: 2.4 },
  M4: { hole: 4.5, head: 7, headH: 4, nut: 7, nutH: 3.2 },
};
/** Зазор між втулками завіси. */
export const HINGE_GAP = 0.3;

/**
 * Друковані завіси: вісь — стрижень між крайніми втулками корпусу, втулка
 * кришки — C-кліпса, що защіпається на нього. Кільце кліпси й люлька
 * корпусу під нею — по 2 мм; проріз кліпси — 0,85 Ø осі (защіпання з натягом).
 */
export const HINGE_AXLE: RangeSpec = { min: 6, max: 10, step: 1 };
export const HINGE_PRINT_GAPS = [0.3, 0.4, 0.5] as const;
export const HINGE_RING = 2;
export const HINGE_CRADLE = 2;
export const HINGE_SLOT = 0.85;
/** Кут відкриття до упору, °. */
export const HINGE_STOP = 110;

export function isHinged(t: LidType): boolean {
  return t === "hingeBolt" || t === "hingePrinted";
}

/** Висувна або насувна (обидві висуваються вздовж довжини, на +x). */
export function isSlidingLid(t: LidType): boolean {
  return t === "sliding" || t === "slideCap";
}

/**
 * Насувна кришка (висувна зовнішня): ковпак зі спідницею з трьох боків
 * ковзає по гребеню зовні верхньої (стоншеної) частини стінок корпусу.
 * Ззаду (−x) — упор на всю товщину стінки, у який упираються кінці спідниці.
 * skirt — товщина спідниці, tongue — виступ гребеня, flat — його пласка
 * частина (скоси 45°), band — висота спідниці, minInner — стоншена стінка
 * під спідницею, endGap — від кінців спідниці до упору. Фіксатор — вертикальний
 * горбик на стінці (bumpOut — виступ, bumpR — радіус) і паз у спідниці з
 * пандусом до її кінця. Рифлення — канавки під палець біля переднього краю.
 */
export const CAP = {
  skirt: 2.2,
  tongue: 1.1,
  flat: 0.4,
  band: 6,
  minInner: 1,
  endGap: 0.5,
  bumpOut: 0.8,
  bumpR: 2.4,
  /** Від кінця спідниці до горбика фіксатора. */
  bumpFromEnd: 7,
  grooveR: 0.6,
  grooveStep: 1.6,
  grooves: 4,
} as const;

/** Висувна кришка. */
export const SLIDE_THICKNESS = [2, 2.4, 3] as const;
export const SLIDE_DEPTHS = [1.5, 2, 2.5, 3] as const;
export const SLIDE_GAPS = [0.2, 0.3, 0.4, 0.5] as const;
/** Стінка з пазом — не тонша за це (і не тонша за паз + 1,2). */
export const SLIDE_MIN_WALL = 3;
/** Бортик над пазом, що тримає кришку. */
export const SLIDE_LIP = 1.2;
/** Вертикальна ділянка кромки висувної кришки під скосом 45° (не «ніж»). */
export const SLIDE_TIP = 0.8;
export type ScrewSize = "M2" | "M2.5" | "M3" | "M4" | "M5";

/**
 * Плата на стійках: гвинт, отвір (саморіз / термовставка), висота стійок,
 * відстань між осями X × Y, 2 стійки по діагоналі або 4 у кутах, центр
 * плати — зсув від центру кейса, мм (0, 0 — по центру).
 */
export interface Board {
  size: StandoffScrew;
  hole: "self" | "insert";
  height: number;
  spanX: number;
  spanY: number;
  count: 2 | 4;
  x: number;
  y: number;
}

/**
 * Ребра жорсткості стійок під плату: від цієї висоти стійки — 4 трикутні
 * косинки (±x, ±y) завтовшки STANDOFF_RIB_T, до 1,5 мм нижче верху.
 */
export const STANDOFF_RIB_FROM = 8;
export const STANDOFF_RIB_T = 1.2;

/** Плат на стійках — до 4. Зсув центру плати від центру кейса (статичні межі). */
export const BOARD_MAX = 4;
export const BOARD_OFFSET: RangeSpec = { min: -165, max: 165, step: 1 };

/** Ярус лотка: дно, бортик, своя сітка (як у перегородок корпусу). */
export interface TrayTier {
  floor: number;
  wall: number;
  /** Висота бортика над дном лотка, мм. */
  rim: number;
  rows: number;
  cols: number;
  removed: string[];
  /** Висота перегородок у лотку: до верху бортика або вручну (height над дном лотка). */
  manual: boolean;
  height: number;
  scoop: boolean;
}

export interface CaseParams {
  type: CaseType;
  /** Внутрішні розміри — те, що має вміститися в кейс. */
  length: number;
  width: number;
  height: number;
  /** Товщина бічних стінок корпусу й кришки. */
  wall: number;
  /** Товщина дна корпусу (і стелі кришки). */
  floor: number;
  lid: {
    type: LidType;
    /** «Без кришки»: висота бортика зверху. */
    stackLip: number;
    /** «Без кришки»: зазор між бортиком і виїмкою в дні. */
    stackGap: number;
    /** «Висувна»: товщина кришки, глибина паза, зазор, фіксатор, виїмка під палець. «Насувна» — зазор напрямної, фіксатор, рифлення. */
    slideThickness: number;
    slideDepth: number;
    slideGap: number;
    slideDetent: boolean;
    slideFinger: boolean;
    /** Завіси: ширина завіси й болт-вісь. */
    hingeWidth: number;
    hingeBolt: HingeBolt;
    /** Завіси з болтами: гайка в дальньому вушку або болт у різьбі в пластику. */
    hingeNut: boolean;
    /** Завіси з болтами: кількість (скільки вміщається) і відстань між осями сусідніх (0 — рівномірно). */
    hingeCount: number;
    hingePitch: number;
    /** Друковані завіси: Ø осі й зазор. */
    hingeAxle: number;
    hingeGap: number;
    /** Висота кришки: авто (25 % висоти, ≤ 20 мм) або задана вручну (накладна, завіси). */
    heightAuto: boolean;
    height: number;
    /** Накладна: фальц (бортик зверху корпусу) — авто за типом кейса або вручну, і зазор. */
    lipAuto: boolean;
    lip: number;
    lipGap: number;
  };
  magnets: { enabled: boolean; diameter: number; thickness: number };
  /** Ручка по центру кришки: статична (на шипах) або складна (у ніші, на штифтах). */
  handle: {
    enabled: boolean;
    type: HandleType;
    length: number;
    height: number;
    /** Складна: заглиблення складеної ручки нижче верху кришки (разом із віссю й отворами), мм. */
    recess: number;
    /** Товщина ручки (у складної — висота складеної; вісь посередині, тож товща ручка опускає її). */
    thickness: number;
    /** Гвинти кріплення: статичної — знизу кришки в стійки, складної — осі. */
    screw: HandleScrew;
    /** Ширина ніжок (уздовж ручки) і хвату (від краю ручки до прорізу), мм. */
    post: number;
    bar: number;
    /** Гвинти в гайки (статична — у стійках ручки, складна — у вушках) або в різьбу в пластику. */
    nut: boolean;
  };
  screws: {
    enabled: boolean;
    size: ScrewSize;
    /** Виліт вушка від зовнішньої стінки. */
    ear: number;
    countersunk: boolean;
    /** Кількість вушок на кожній стороні: ліва (+x), права (−x), задня (−y), передня (+y) — як бачить глядач спереду. */
    left: ScrewSideCount;
    right: ScrewSideCount;
    back: ScrewSideCount;
    front: ScrewSideCount;
    /** Відстань між осями двох вушок на короткій / довгій стороні, мм. */
    spanShort: number;
    spanLong: number;
  };
  /** Внутрішні кріплення: отвори в дні, кейс прикручується зсередини. */
  floorMounts: {
    enabled: boolean;
    /** Діаметр шурупа / гвинта, мм. */
    screw: FloorScrew;
    head: "csk" | "cyl";
    /** Відстань між осями отворів X × Y (для 2 шт — лише X, по осі), мм. */
    spanX: number;
    spanY: number;
    count: 2 | 4;
  };
  /** Стійки під плату на дні: 1…4 плати, у кожної свій набір стійок. */
  standoffs: {
    enabled: boolean;
    boards: Board[];
  };
  /** Отвори для рук: наскрізні овали по центру двох протилежних сторін. */
  handHoles: {
    enabled: boolean;
    side: "short" | "long";
    width: number;
    height: number;
    /** Відступ верху отвору від верху корпусу. */
    offset: number;
  };
  /** Виріз для доступу: U-подібно зверху стінки. */
  cutout: {
    enabled: boolean;
    side: "long" | "short";
    /** 1 — одна сторона, 2 — обидві протилежні. */
    count: 1 | 2;
    /** Ширина, % сторони. */
    width: number;
    /** Глибина від верху, % висоти корпусу. */
    depth: number;
    /** Радіус нижніх кутів вирізу. */
    radius: number;
  };
  /**
   * Перегородки: тип, сітка, прибрані відрізки (v{рядок}_{стовпець} —
   * вертикальний праворуч від стовпця, h{рядок}_{стовпець} — горизонтальний
   * під рядком), висота (на всю / нижче на 10 мм), скруглене дно комірок.
   */
  dividers: {
    type: DividerType;
    rows: number;
    cols: number;
    removed: string[];
    low: boolean;
    scoop: boolean;
    /**
     * Вкладиші в кутах зі стійками магнітів: «around» — стінка огинає стійку
     * на всю висоту; «under» — вкладиш до самого кута з вирізом лише під
     * консоль (такі ставлять першими й засувають у кут під стійку).
     */
    binCorner: BinCorner;
    /** Вкладиші: сітка ребер на дні корпусу, по якій вони виставляються. */
    binGrid: boolean;
    /** Сітка — окремою деталлю (пластина з ребрами на дні), а не частиною корпусу. */
    binMat: boolean;
    /** Висота вручну (над дном), замість «на всю» / «нижче на 10 мм». */
    manual: boolean;
    height: number;
    /** Дублювати лінії перегородок у кришці — стінки від стелі кришки донизу. */
    lid: boolean;
  };
  /**
   * Лоток на перегородках — окрема деталь на верху перегородок корпусу: дно,
   * бортик по периметру й своя сітка вбудованих перегородок. Ярус поки один;
   * масив — щоб потім додати «+ ярус» без переробки.
   */
  tray: { enabled: boolean; tiers: TrayTier[] };
  /**
   * Ребра жорсткості (посилений і захищений): авто (за розміром / типово) або
   * вручну — для довгої й короткої сторони окремо: кількість ребер, крок між
   * ними й відстань від кута (зовнішнього) до першого. Ребра ставляться
   * дзеркально від обох кутів до середини; непарне — по центру.
   */
  ribs: { manual: boolean; long: RibRow; short: RibRow };
  /**
   * Защіпки: сторони (можна кілька; ззаду — лише без завіс), на кожну
   * довгу (перед, зад) — perLong, на кожну коротку (ліво, право) — perShort
   * (1–3, скільки вміщається), між осями сусідніх — gapLong / gapShort
   * (0 — рівномірно), гвинт-вісь, ширина; nut — гвинт-вісь у гайку
   * чи в різьбу в пластику дальнього вушка.
   */
  latch: { enabled: boolean; sides: Record<WallSide, boolean>; perLong: number; perShort: number; gapLong: number; gapShort: number; screw: LatchScrew; width: number; nut: boolean; style: LatchStyle };
  /**
   * Бічні ручки: окремі U-скоби на коротких сторонах (ліва +x, права −x), по
   * 2 гвинти на ручку; гайки — у гніздах стінки з боку порожнини.
   */
  sideHandles: {
    enabled: boolean;
    /** Статичні (цілісна скоба) або складні (дужка на штифтах в основі). */
    type: HandleType;
    /** Сторони — можна кілька: ліва (+x), права (−x), задня (−y), передня (+y). */
    sides: Record<WallSide, boolean>;
    screw: SideHandleScrew;
    /** Ширина ручки вздовж стінки. */
    width: number;
    /** Виліт від зовнішньої стінки. */
    reach: number;
    /** Від верху корпусу (площини стику) до верху ручки. */
    offset: number;
    /**
     * Товщина ручки: складна — дужки (у площині складання); статична —
     * пластини скоби, не менша за потрібну під утоплену головку гвинта.
     */
    thickness: number;
    /**
     * Ширина ніжок (уздовж стінки) і хвату, мм; 0 — за типом (статична —
     * 12 і 6, складна — 10 і 6, з тонкими вушками — ніжка 13, як крок завіс).
     */
    post: number;
    bar: number;
    /** Гвинти в гайки (статичні — у гніздах стінки, складні — у внутрішньому вушку) або в різьбу в пластику. */
    nut: boolean;
    /**
     * Складні: вушка на стінці — звичайні (SIDE_FOLD.seg, головка втоплена,
     * гайка) або тонкі, як у завіс захищеного кейса (FIN.t, кулачок дужки між
     * ними ширший, болт у різьбу в обох вушках, головка ззовні).
     */
    ears: SideFoldEars;
  };
  /** Перфорація: сітка отворів у стінках, дні, кришці. */
  perforation: {
    enabled: boolean;
    pattern: PerfPattern;
    /** Розмір отвору (діаметр / між гранями / ширина щілини ×2). */
    size: number;
    /** Перемичка між отворами. */
    bridge: number;
    /** Поля від країв поверхні. */
    margin: number;
    walls: boolean;
    floor: boolean;
    lid: boolean;
  };
}

export type PerfPattern = "circle" | "hex" | "slot";

export type StandoffScrew = "M2" | "M2.5" | "M3";

export type FloorScrew = 3 | 4 | 5;

export interface VariantSpec {
  id: CaseType;
  label: string;
  wall: number;
  floor: number;
  /** Зовнішній радіус вертикальних кутів. */
  radius: number;
  /**
   * Ребра на стінках: «grid» — посилений (часті тонкі ребра, PRINT.ribDepth),
   * «fins» — захищений (рідкі ребра врівень із поясом, FIN).
   */
  ribs: "none" | "grid" | "fins";
  /**
   * Виступ за зовнішню стінку (ребра / пояс): від нього відступають завіси,
   * защіпки, вушка, ручки, і на нього — габарит.
   */
  out: number;
  /** Номінальна висота фальцу (буртика) між корпусом і кришкою (0 — ущільнення замість фальцу). */
  lip: number;
  /** Пояс по периметру стику й ущільнення «паз-гребінь» (захищений, як кейс-валіза). */
  band: boolean;
}

export const VARIANTS: Record<CaseType, VariantSpec> = {
  normal: {
    id: "normal",
    label: "Звичайний",
    wall: 2,
    floor: 2,
    radius: 3,
    ribs: "none",
    out: 0,
    lip: 4,
    band: false,
  },
  reinforced: {
    id: "reinforced",
    label: "Посилений",
    wall: 3.2,
    floor: 3,
    radius: 5,
    ribs: "grid",
    out: 1.6,
    lip: 6,
    band: false,
  },
  rugged: {
    id: "rugged",
    label: "Захищений",
    wall: 2,
    floor: 1.6,
    radius: 5,
    ribs: "fins",
    out: 6.4,
    lip: 0,
    band: true,
  },
};

/**
 * Захищений кейс (як кейс-валіза): пояс по периметру стику — виступ
 * VariantSpec.out, від стику вертикально h, далі скіс 45° до стінки (на
 * корпусі — донизу, на кришці — догори). У поясі корпусу — паз, на кришці —
 * гребінь (ущільнення замість фальцу): посередині товщини поясу (виступ +
 * стінка), паз w × depth, гребінь (w − 2·clr) × tongue.
 */
export const BAND = { h: 8, w: 2.7, depth: 3, tongue: 1.6, clr: 0.15 } as const;
/**
 * Ребра захищеного кейса: товщина t, врівень із поясом; на довгих сторонах —
 * пари (між центрами pair) з центрами на ±longAt × довжина, на коротких —
 * по одному на ±shortAt × ширина.
 */
export const FIN = { t: 3, pair: 17, longAt: 0.28, shortAt: 1 / 3 } as const;
/** Центр пари ребер (довгі) і ребра (короткі) від середини стінки — до 0,5 мм: тоді вушка ручок стають на ребра за цілої ширини. */
export const finLongAt = (length: number): number => Math.round(FIN.longAt * length * 2) / 2;
export const finShortAt = (width: number): number => Math.round(FIN.shortAt * width * 2) / 2;
/** Ребра на одній стороні: кількість, крок між ребрами, від кута до першого (мм). */
export interface RibRow {
  count: number;
  pitch: number;
  offset: number;
}
export const RIB_COUNT: RangeSpec = { min: 0, max: 20, step: 1 };
export const RIB_PITCH: RangeSpec = { min: 4, max: 330, step: 1 };
export const RIB_OFFSET: RangeSpec = { min: 0, max: 165, step: 1 };

/**
 * Завіси й замок захищеного кейса (як у кейса-валізи) — продовження пар
 * ребер за пояс. Профілі — у площині ребра: u — від зовнішньої грані поясу
 * назовні, v — від стику (до кришки +).
 * Завіса: вісь (pivot, 0); вушка кришки — по ребрах пари, кругле R довкола
 * осі й униз до u = pivot + R, далі вертикально до v = earV і скіс 45° до
 * поясу; кулачок корпусу — між ребрами пари (зазор kGap з боку), кругле R
 * довкола осі, вертикально до v = −knuckleV і скіс 45° до стінки.
 * Замок: вушка корпусу й кришки — по ребрах пари, отвір на (lPivot, ∓lAxle),
 * верх — дуга R довкола (lPivot, ∓R), вертикально до v = ∓lV, скіс 45°.
 * Гвинти M3 × 20 (крізь ребро + проміжок пари + ребро) у різьбу в ребрах.
 */
export const RUGGED = { pivot: 5.2, R: 5, earV: 5.4, knuckleV: 7, kGap: 0.2, lPivot: 5, lAxle: 7.5, lV: 10.1 } as const;

export interface RangeSpec {
  min: number;
  max: number;
  step: number;
}

export interface DimSpec extends RangeSpec {
  key: "length" | "width" | "height";
  label: string;
  default: number;
}

export const DIMS: readonly DimSpec[] = [
  { key: "length", label: "Довжина", min: 20, max: 330, step: 1, default: 120 },
  { key: "width", label: "Ширина", min: 20, max: 320, step: 1, default: 80 },
  { key: "height", label: "Висота", min: 10, max: 325, step: 1, default: 40 },
];

/**
 * Товщини. Дефолт береться з варіанта і скидається при зміні типу кейса.
 * Мінімум стінки — 1,8 мм: біля фальцу стінка ділиться на фальц корпусу,
 * зазор 0,2 і стінку кришки, і обидві частини мають бути ≥ 0,8 мм
 * (2 периметри соплом 0,4) — див. docs/PRINTING_RULES.md, M1.
 */
export const WALL: RangeSpec = { min: 1.8, max: 6, step: 0.1 };
export const FLOOR: RangeSpec = { min: 1.2, max: 6, step: 0.1 };

export const MAGNET_DIAMETERS = [3, 4, 5, 6, 7, 8, 10, 12] as const;
export const MAGNET_THICKNESSES = [1, 2, 3, 4] as const;

/** Ручка: макс. довжина залежить від довжини кейса (L − HANDLE_MARGIN). */
export const HANDLE_LENGTH: RangeSpec = { min: 40, max: 330, step: 1 };
export const HANDLE_HEIGHT: RangeSpec = { min: 15, max: 35, step: 1 };
/** Складна: заглиблення складеної ручки нижче верху кришки. */
export const HANDLE_RECESS: RangeSpec = { min: 0, max: 6, step: 0.5 };
/** Товщина ручки (статичної й складної). */
export const HANDLE_THICKNESS: RangeSpec = { min: 8, max: 16, step: 1 };
export const HANDLE_MARGIN = 20;
/** Ширина ніжок ручки на кришці (статичній з M4 — від 10: гайка в стійці). */
export const HANDLE_POST: RangeSpec = { min: 8, max: 20, step: 1 };
/** Ширина хвату ручки на кришці (не більша за виліт − 5). */
export const HANDLE_BAR: RangeSpec = { min: 5, max: 14, step: 1 };
export type HandleType = "fixed" | "fold";
export const HANDLE_TYPES: readonly HandleType[] = ["fixed", "fold"];
/**
 * Складна ручка: вісь — по центру кришки (y = 0), тож піднята ручка несе
 * кейс без перекосу; складена лежить від осі назад у ніші за контуром ручки
 * (зазор gap, кути заокруглені) врівень із верхом, з двома мілкими
 * півколами під пальці з обох боків хвату. Кріплення — окреме для кожної
 * ноги: гвинт (M3 чи M4) уздовж осі з-під острівця (кришка між ногами; головка
 * втоплена в бобишку з боку центру кришки — шестигранник підходить знизу,
 * між двома бобишками) крізь ногу (вільно — ручка обертається) у вушко
 * кришки за ногою, де нарізає різьбу в пластику. Посилено лише навколо
 * отворів: бобишки врівень із блоком під нішею.
 * Фіксатор 0° / 90° — горбик на внутрішній грані ноги й ямки в торці
 * острівця.
 */
export const FOLD = {
  gap: 0.5,
  /** Довжина гвинта осі (M3 чи M4 — handleHardware). */
  screwLen: 20,
  /** Бобишки навколо отворів: вушко за ногою й під острівцем (уздовж x); глибина різьби у вушку. Поперек осі — як смуга блоку (foldLayout.bossY). */
  ear: 8,
  islandBoss: 8,
  tapDepth: 6.5,
  /** Півкола під пальці: найбільший радіус і глибина (мілкіші за нішу — лише щоб підчепити хват). */
  finger: 10,
  fingerDepth: 4,
  /** Заокруглення внутрішніх кутів ніші. */
  nicheR: 1.5,
  detentR: 0.75,
  detentDimple: 0.9,
  detentAt: 3,
} as const;
export const FOLD_MARGIN = 20;
/**
 * Статична ручка: 2 гвинти (M3 чи M4) знизу кришки в гайки, вставлені в гнізда
 * знизу стійок ручки. Кришка з бобишками — циліндрична головка (DIN 912) у
 * втопленні; висувна (тонка пластина) — потайна (DIN 7991) врівень із низом.
 */
export const HANDLE_SCREW = {
  /** Бобишка під кришкою навколо отвору: радіус. */
  bossR: 5,
  lengths: [6, 8, 10, 12, 14, 16, 20] as const,
} as const;
/** Найменша довжина складної: між бобишками острівця — місце під шестигранник. */
export const FOLD_MIN_LENGTH = 60;

/** Виліт вушка; мінімум додатково обмежений отвором (див. earMin). */
export const EAR: RangeSpec = { min: 8, max: 25, step: 1 };

export const SCREW_SIZES: readonly ScrewSize[] = ["M2", "M2.5", "M3", "M4", "M5"];

/** Прохідний отвір під гвинт (середній клас точності + запас на друк). */
export const SCREW_HOLE: Record<ScrewSize, number> = {
  M2: 2.4,
  "M2.5": 2.9,
  M3: 3.4,
  M4: 4.5,
  M5: 5.5,
};

/** Діаметр голівки потайного гвинта (≈ 2 × номінал, ISO 10642). */
export const SCREW_HEAD: Record<ScrewSize, number> = {
  M2: 4,
  "M2.5": 5,
  M3: 6,
  M4: 8,
  M5: 10,
};

export const SCREW_COUNTS = [2, 4] as const;
/** Сторони кейса: ліва / права — короткі (+x / −x), задня / передня — довгі (−y / +y). */
export const WALL_SIDES = ["left", "right", "back", "front"] as const;
export type WallSide = (typeof WALL_SIDES)[number];
/** Вушок на одній стороні: немає, 1 по центру, 2 на відстані span. */
export const SCREW_SIDE_COUNTS = [0, 1, 2] as const;
export type ScrewSideCount = (typeof SCREW_SIDE_COUNTS)[number];
/** Відстань між осями двох вушок на одній стороні (статичні межі; залежні — screwSpanLimits). */
export const SCREW_SPAN: RangeSpec = { min: 16, max: 336, step: 1 };

/** Внутрішні кріплення (отвори в дні). */
export const FLOOR_SCREWS = [3, 4, 5] as const;
export const FLOOR_HOLE: Record<FloorScrew, number> = { 3: 3.4, 4: 4.5, 5: 5.5 };
/** Внутрішні кріплення: відстань між осями; вісь — не ближче 8 мм до стінки. */
export const FLOOR_SPAN: RangeSpec = { min: 10, max: 330, step: 1 };
export const FLOOR_WALL_MIN = 8;
/** Стійки під плату. */
export const STANDOFF_SCREWS: readonly StandoffScrew[] = ["M2", "M2.5", "M3"];
export const STANDOFF_HOLE: Record<"self" | "insert", Record<StandoffScrew, number>> = {
  self: { M2: 1.6, "M2.5": 2.0, M3: 2.5 },
  insert: { M2: 3.2, "M2.5": 3.6, M3: 4.0 },
};
/** Від дна до верху кейса над стійкою лишається щонайменше стільки. */
export const STANDOFF_HEADROOM = 5;
export const STANDOFF_HEIGHT: RangeSpec = { min: 3, max: 320, step: 1 };
export const STANDOFF_SPAN: RangeSpec = { min: 10, max: 330, step: 1 };
/** Діаметр стійки: max(6, отвір × 1,8). */
export function standoffDiameter(size: StandoffScrew, hole: "self" | "insert"): number {
  return Math.max(6, Math.round(STANDOFF_HOLE[hole][size] * 1.8 * 10) / 10);
}

/** Отвори для рук. */
export const HAND_WIDTH: RangeSpec = { min: 30, max: 320, step: 1 };
export const HAND_HEIGHT: RangeSpec = { min: 18, max: 35, step: 1 };
export const HAND_OFFSET: RangeSpec = { min: 6, max: 20, step: 1 };
/** Скруглення країв отвору. */
export const HAND_EDGE = 2;
/** Ширина потовщеної рамки посиленого кейса навколо отвору. */
export const HAND_FRAME = 3;

/** Виріз для доступу. */
export const CUT_WIDTH: RangeSpec = { min: 30, max: 90, step: 1 };
export const CUT_DEPTH: RangeSpec = { min: 20, max: 60, step: 1 };
export const CUT_RADIUS: RangeSpec = { min: 5, max: 15, step: 1 };

/** Перфорація. */
export const PERF_PATTERNS: readonly PerfPattern[] = ["circle", "hex", "slot"];
export const PERF_SIZE: RangeSpec = { min: 4, max: 15, step: 1 };
export const PERF_BRIDGE: RangeSpec = { min: 2, max: 6, step: 1 };
export const PERF_MARGIN: RangeSpec = { min: 6, max: 15, step: 1 };

/**
 * Перегородки (артборд 01c): сітка рядки × стовпці, частину відрізків можна
 * прибрати (об'єднати комірки). Рядки йдуть уздовж ширини (y, рядок 0 —
 * ззаду), стовпці — уздовж довжини (x, стовпець 0 — −x, на плані праворуч:
 * план — вид згори, перед унизу).
 */
export type DividerType = "none" | "fixed" | "removable" | "bins" | "grid";
export type BinCorner = "around" | "under";
export const BIN_CORNERS: readonly BinCorner[] = ["around", "under"];

export interface DividerSpec {
  id: DividerType;
  label: string;
  sub: string;
  ready: boolean;
}

export const DIVIDER_TYPES: readonly DividerSpec[] = [
  { id: "none", label: "Немає", sub: "порожній кейс", ready: true },
  { id: "fixed", label: "Вбудовані", sub: "друкуються з корпусом", ready: true },
  { id: "removable", label: "Знімні", sub: "у пазах стінок", ready: true },
  { id: "bins", label: "Вкладиші", sub: "коробочка в комірку", ready: true },
  { id: "grid", label: "Решітка", sub: "планки «в замок»", ready: true },
];
export const DIVIDER_MAX = 8;
/** Товщина перегородки. */
export const DIVIDER_T = 1.6;
/** «Нижче на 10 мм» і найменша висота перегородки над дном. */
export const DIVIDER_LOW = 10;
/** Стінки перегородок у кришці: зазор до верху перегородок (вкладишів) і стінок кейса, найменша висота. */
export const LID_DIVIDER_GAP = 0.5;
export const LID_DIVIDER_MIN = 1.5;
/** Лоток на перегородках: товщина дна й бортика, висота бортика (над дном). */
export const TRAY_FLOOR: RangeSpec = { min: 1.2, max: 4, step: 0.2 };
export const TRAY_WALL: RangeSpec = { min: 1.2, max: 4, step: 0.2 };
export const TRAY_RIM: RangeSpec = { min: 3, max: 320, step: 1 };
/** Висота перегородок у лотку вручну (над дном лотка). */
export const TRAY_DIV_HEIGHT: RangeSpec = { min: 2, max: 60, step: 1 };
/** Ярусів лотка (поки один). */
export const TRAY_TIERS_MAX = 1;
/** Лоток без перегородок: уступ по периметру стінок (ширина й скіс 45° знизу), верх лотка — урівень із краєм корпусу. */
export const TRAY_LEDGE = 2;
/** Висота перегородок вручну над дном (статичні межі; верх — до краю корпусу). */
export const DIVIDER_HEIGHT: RangeSpec = { min: 5, max: 320, step: 1 };
export const DIVIDER_MIN_H = 5;
/** Найменша комірка без попередження. */
export const DIVIDER_MIN_CELL = 15;
/** Радіус скругленого дна комірок (менший, якщо комірка вузька). */
export const DIVIDER_SCOOP = 10;
/** Вкладиші: стінка й дно, зазор між сусідами (по 0,25 з кожного боку) і до стінок кейса, радіус кутів. */
export const BIN_WALL = 1.2;
export const BIN_GAP = 0.5;
export const BIN_CORNER = 1.5;
/**
 * Сітка на дні під вкладиші: тригранні ребра 45° заввишки BIN_RIDGE по
 * лініях між вкладишами; у вкладишів — фаска 45° по нижніх краях до
 * сусідів із зазором 0,3 мм (по нормалі).
 */
export const BIN_RIDGE = 1.2;
/**
 * Сітка окремою деталлю: відкрита решітка з тих самих ребер і рамки по
 * периметру (трикутник під фаскою вкладишів біля стінки); від стінки — зазор
 * BIN_MAT_WALL_GAP.
 */
export const BIN_MAT_WALL_GAP = 0.25;
/** Решітка «в замок» і знімні: зазор у прорізах і пазах (по товщині й по висоті). */
export const STRIP_SLOT_GAP = 0.3;
/** Знімні: найбільша глибина паза в стінці й дні (під пазом лишається ≥ 0,8 мм). */
export const SLOT_DEPTH_MAX = 1.5;

/**
 * Замок-защіпка: окрема деталь на гвинті-осі між двома вушками корпусу;
 * губа вгорі заходить на зачеп кришки. Пластина 3 мм, втулка й вушка —
 * отвір + 2 × 2 мм; зазор у шарнірі — як у завіс.
 */
export type LatchScrew = "M2.5" | "M3";
/** Відкидна (на гвинті-осі, губа на зачепі кришки) чи з гачком (як у кейса-валізи, RUGGED). */
export type LatchStyle = "flip" | "clip";
export const LATCH_SCREWS: readonly LatchScrew[] = ["M2.5", "M3"];
export const LATCH_WIDTH: RangeSpec = { min: 12, max: 40, step: 1 };
/** Найбільша ширина защіпки з гачком: гвинт M3 × 40 проходить ближнє вушко й заходить у дальнє. */
export const LATCH_CLIP_MAX = 34;
/** Відстань між осями сусідніх защіпок, мм; 0 — рівномірно по стороні. */
export const LATCH_GAP: RangeSpec = { min: 0, max: 330, step: 1 };
/** Защіпок на одну сторону. */
export const LATCH_PER = [1, 2, 3] as const;
/** Типи защіпок для панелі: готові — «Відкидна» (flip) і «З гачком» (clip), решта — на наступні версії. */
export const LATCH_TYPES: readonly { id: LatchStyle | "flex" | "toggle" | "slide"; label: string; sub: string; ready: boolean }[] = [
  { id: "flip", label: "Відкидна", sub: "на гвинті-осі", ready: true },
  { id: "clip", label: "З гачком", sub: "гачок чіпляє гвинт корпусу", ready: true },
  { id: "flex", label: "Гнучка", sub: "язичок, без гвинтів", ready: false },
  { id: "toggle", label: "Важільна", sub: "важіль + дужка", ready: false },
  { id: "slide", label: "Засувка", sub: "у напрямних", ready: false },
];
/** Назви сторін для защіпок (порядок у панелі: перед, зад, ліво, право). */
export const LATCH_SIDE_LABEL: Record<WallSide, string> = { front: "Перед", back: "Зад", left: "Ліво", right: "Право" };
export const LATCH_PLATE = 3;
/** Вісь нижче площини стику. */
export const LATCH_AXLE_DROP = 10;
/** Зачеп кришки: низ над стиком, висота; губа защіпки над ним. */
export const LATCH_CATCH_BASE = 1;
export const LATCH_CATCH_H = 2.5;
export const LATCH_LIP_H = 2.5;
export const LATCH_CLEAR = 0.3;

/**
 * Бічні ручки. Статична — суцільна U-пластина, як ручка на кришці: ніжки
 * leg (уздовж стінки) і хват grip (від стінки), однакова товщина (не менше
 * thickMin; під утоплену головку — головка + 0,6 + 2 × cbWall), скоси по
 * всіх ребрах (PRINT.handleChamfer). Гвинт іде крізь ніжку від зовнішньої грані
 * (втоплена головка) у гайку в стінці корпусу; під ніжками — бобишки на
 * стінці, щоб гніздо гайки вмістилося (і в посиленого — урівень із ребрами).
 */
export type SideHandleScrew = "M3" | "M4";
export const SIDE_HANDLE_SCREWS: readonly SideHandleScrew[] = ["M3", "M4"];
export const SIDE_HANDLE_WIDTH: RangeSpec = { min: 40, max: 320, step: 1 };
export const SIDE_HANDLE_REACH: RangeSpec = { min: 15, max: 50, step: 1 };
/** Статична бічна ручка — виліт до цього (складна — до SIDE_HANDLE_REACH.max, від мінімуму дужки). */
export const SIDE_HANDLE_REACH_FIXED_MAX = 30;
/** Макс. відступ від верху залежить від висоти кейса (sideHandleOffsetMax). */
export const SIDE_HANDLE_OFFSET: RangeSpec = { min: 6, max: 300, step: 1 };
/** Товщина бічної ручки; статичної — щонайменше під утоплену головку (sideHandleThickMin). */
export const SIDE_HANDLE_THICKNESS: RangeSpec = { min: 8, max: 16, step: 0.5 };
/** Ширина ніжок бічної ручки (статичній — щонайменше під утоплену головку, sideLegMin). */
export const SIDE_HANDLE_POST: RangeSpec = { min: 8, max: 20, step: 1 };
export const SIDE_HANDLE = {
  leg: 12,
  grip: 6,
  thickMin: 10,
  cbWall: 1.4,
  /** Під головкою гвинта — щонайменше стільки пластику в ніжці. */
  seatMin: 3,
  /** Заокруглення контуру скоби (у плані). */
  round: 2,
  /** Над гніздом гайки до зовнішньої грані бобишки. */
  nutCover: 1.2,
  /** Паз для гайки з боку порожнини — наскрізь крізь те, що стоїть біля стінки. */
  slot: 12,
  lengths: [6, 8, 10, 12, 14, 16, 20, 25] as const,
} as const;
/**
 * Складна бічна ручка — як складна на кришці, на двох завісах із болтами:
 * на кожну ногу дужки — два вушка на стінці корпусу (друкуються разом із
 * ним, знизу скіс 45°) шириною seg із зазором gap до ноги; болт наскрізь
 * (головка втоплена в зовнішнє вушко, гайка — у внутрішньому). Дужка —
 * товщина T, ноги post, хват bar; фіксатор 0° / 90° — горбик на нозі й
 * ямки у вушку (FOLD.detent*).
 */
export const SIDE_FOLD = {
  seg: 7,
  gap: 0.5,
  T: 8,
  post: 10,
  bar: 6,
} as const;

export type SideFoldEars = "wide" | "thin";
/**
 * Вушка складної бічної ручки вздовж осі: seg — товщина вушка, gap — зазор
 * до кулачка дужки, post — ширина кулачка (ноги дужки). Тонкі — як у завіс
 * захищеного кейса: вушка FIN.t, крок пари FIN.pair.
 */
export function sideFoldSpec(ears: SideFoldEars, T: number = SIDE_FOLD.T, post = 0, bar = 0): { seg: number; gap: number; post: number; T: number; bar: number } {
  const b = bar || SIDE_FOLD.bar;
  if (ears === "wide") return { ...SIDE_FOLD, T, post: post || SIDE_FOLD.post, bar: b };
  // Зазор — як у звичайних (0,5): з меншим горбики фіксатора тиснуть у тонке вушко між 0° і 90°.
  return { ...SIDE_FOLD, T, seg: FIN.t, post: post || FIN.pair - FIN.t - 2 * SIDE_FOLD.gap, bar: b };
}

/**
 * Отвір під різьбу в пластику (гвинт нарізає її сам) — коли без гайки:
 * ≈ внутрішній діаметр різьби.
 */
export const TAP_HOLE: Record<"M2.5" | "M3" | "M4", number> = { "M2.5": 2.1, M3: 2.5, M4: 3.3 };

export type HandleScrew = "M3" | "M4";
export const HANDLE_SCREWS: readonly HandleScrew[] = ["M3", "M4"];
/**
 * Кріплення ручки на кришці за гвинтом (DIN 912 / 7991, гайка DIN 934):
 * отвір вільний і під різьбу в пластику, головка (гніздо — +0,5 по діаметру
 * й глибині), потайна головка, гайка.
 */
export function handleHardware(screw: HandleScrew) {
  const h = HINGE_HARDWARE[screw];
  return {
    screw,
    hole: h.hole,
    tap: TAP_HOLE[screw],
    head: h.head,
    headH: h.headH,
    headD: h.head + 0.5,
    headDepth: h.headH + 0.5,
    /** Статична: втоплення циліндричної головки в бобишці кришки. */
    capDepth: h.headH + 0.2,
    cskD: screw === "M3" ? 6.4 : 8.4,
    /** Без гайки: скільки гвинт іде в різьбу в пластику (≈ 1,5 діаметра). */
    tapLen: screw === "M3" ? 5 : 6,
    nut: h.nut,
    nutH: h.nutH,
  };
}
/** Найменша товщина ручки на кришці: статичній з M4 — щоб гайка вмістилася в стійці. */
export const handleThickMin = (type: HandleType, screw: HandleScrew): number => (type === "fixed" && screw === "M4" ? 10 : HANDLE_THICKNESS.min);

/** Потовщення дна навколо отвору (кільце), мм по висоті. */
export const FLOOR_BOSS = 2;
/** Діаметр голівки: потай ≈ 2 × отвір, циліндрична ≈ 1,8 × отвір + 1. */
export function floorHeadDiameter(screw: FloorScrew, head: "csk" | "cyl"): number {
  const h = FLOOR_HOLE[screw];
  return head === "csk" ? h * 2 : h * 1.8 + 1;
}

/** Технологічні константи друку. */
export const PRINT = {
  /** Зазор фальцу кришки. */
  lidClearance: 0.2,
  /** Радіальний зазор і запас глибини гнізда магніту. */
  magnetClearance: 0.15,
  /** Мінімальна товщина пластику над/під гніздом. */
  minSkin: 0.8,
  /** Мінімальна товщина стінки будь-якого елемента (2 периметри). */
  minWall: 0.8,
  /** Висота шару: глибини, від яких залежить посадка, кратні їй. */
  layer: 0.2,
  /** Максимальний звис від вертикалі для друку без підтримок, градуси. */
  overhangAngle: 45,
  /** Стінка стійки навколо гнізда магніту. */
  magnetPillarWall: 1.6,
  /** Ребра жорсткості посиленого кейса: ширина — як у ребер-вушок защіпки з гачком (FIN.t). */
  ribWidth: 3,
  ribDepth: 1.6,
  ribPitch: 40,
  /** Галтель між ребром жорсткості й стінкою (посилений). */
  ribFillet: 1.2,
  /** Ручка (окрема деталь на шипах); товщина, ніжки й хват — p.handle. */
  handlePegDiameter: 5,
  handlePegClearance: 0.3,
  handleBossHeight: 4,
  /** Скоси 45° по ребрах ручки — не ріжуть руку, без «слонячої ноги» при друці. */
  handleChamfer: 1,
  /** Фаска 45° по зовнішньому краю низу корпусу й верху кришки (там, що лежить на столі). */
  edgeChamfer: 1,
  /** Область друку принтера, мм: ширина (x) × глибина (y) × висота. */
  bed: { x: 330, y: 320, z: 325 },
  /** Густина PLA, г/см³. */
  plaDensity: 1.24,
} as const;

export const DEFAULT_PARAMS: CaseParams = {
  type: "normal",
  length: 120,
  width: 80,
  height: 40,
  wall: 2,
  floor: 2,
  lid: {
    type: "overlap",
    stackLip: 3,
    stackGap: 0.3,
    slideThickness: 2.4,
    slideDepth: 2,
    slideGap: 0.3,
    slideDetent: true,
    slideFinger: true,
    hingeWidth: 20,
    hingeBolt: "M3",
    hingeNut: true,
    hingeCount: 2,
    hingePitch: 0,
    hingeAxle: 8,
    hingeGap: 0.4,
    heightAuto: true,
    height: 12,
    lipAuto: true,
    lip: 4,
    lipGap: 0.2,
  },
  magnets: { enabled: true, diameter: 8, thickness: 3 },
  handle: { enabled: true, type: "fixed", length: 80, height: 22, recess: 0, thickness: 8, screw: "M3", post: 10, bar: 7, nut: true },
  screws: { enabled: false, size: "M3", ear: 12, countersunk: false, left: 2, right: 2, back: 0, front: 0, spanShort: 42, spanLong: 80 },
  floorMounts: { enabled: false, screw: 4, head: "csk", spanX: 84, spanY: 44, count: 4 },
  standoffs: { enabled: false, boards: [{ size: "M3", hole: "self", height: 6, spanX: 80, spanY: 40, count: 4, x: 0, y: 0 }] },
  handHoles: { enabled: false, side: "short", width: 50, height: 24, offset: 10 },
  cutout: { enabled: false, side: "long", count: 2, width: 60, depth: 40, radius: 8 },
  perforation: { enabled: false, pattern: "circle", size: 8, bridge: 3, margin: 8, walls: true, floor: false, lid: false },
  latch: { enabled: false, sides: { left: false, right: false, back: false, front: true }, perLong: 1, perShort: 1, gapLong: 0, gapShort: 0, screw: "M3", width: 20, nut: true, style: "flip" },
  sideHandles: { enabled: false, type: "fixed", sides: { left: true, right: true, back: false, front: false }, screw: "M3", width: 60, reach: 25, offset: 10, thickness: 8, post: 0, bar: 0, nut: true, ears: "wide" },
  dividers: { type: "none", rows: 2, cols: 3, removed: [], low: false, scoop: false, binCorner: "around", binGrid: false, binMat: false, manual: false, height: 20, lid: false },
  tray: { enabled: false, tiers: [{ floor: 1.6, wall: 1.6, rim: 8, rows: 1, cols: 2, removed: [], manual: false, height: 5, scoop: false }] },
  ribs: { manual: false, long: { count: 4, pitch: 17, offset: 20 }, short: { count: 2, pitch: 17, offset: 20 } },
};

export function cloneParams(p: CaseParams): CaseParams {
  return {
    ...p,
    lid: { ...p.lid },
    magnets: { ...p.magnets },
    handle: { ...p.handle },
    screws: { ...p.screws },
    floorMounts: { ...p.floorMounts },
    standoffs: { ...p.standoffs, boards: p.standoffs.boards.map((b) => ({ ...b })) },
    handHoles: { ...p.handHoles },
    cutout: { ...p.cutout },
    perforation: { ...p.perforation },
    latch: { ...p.latch, sides: { ...p.latch.sides } },
    sideHandles: { ...p.sideHandles, sides: { ...p.sideHandles.sides } },
    dividers: { ...p.dividers, removed: [...p.dividers.removed] },
    tray: { ...p.tray, tiers: p.tray.tiers.map((t) => ({ ...t, removed: [...t.removed] })) },
    ribs: { manual: p.ribs.manual, long: { ...p.ribs.long }, short: { ...p.ribs.short } },
  };
}
