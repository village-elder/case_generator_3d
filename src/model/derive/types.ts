/** Похідна геометрія: типи результату deriveGeometry. */
import { type VariantSpec } from "../schema.js";
import { type HingeLayout } from "./hinge.js";
import { type LatchLayout } from "./latch.js";
import { earMin } from "./mounts.js";
import { type SideHandleLayout } from "./side-handles.js";

export interface DividerLayout {
  /** Верх перегородок (z) і висота над дном. */
  top: number;
  height: number;
  /** Знімні: глибина паза в дні (0 для інших типів). */
  floorSlot: number;
  /** Найбільша висота над дном (до краю корпусу) — для поля «вручну». */
  maxHeight: number;
  /** Радіус скругленого дна (0 — без нього). */
  scoop: number;
  /** Найменша комірка, мм. */
  cell: { w: number; h: number };
  /** Стінки в кришці (z низу й верху — до стелі); null — немає. */
  lid: { z0: number; z1: number } | null;
}

/** Лоток на перегородках (ярус 0), у мм від столу. */
export interface TrayLayout {
  /** Низ (верх перегородок корпусу), верх бортика, верх перегородок лотка. */
  z0: number;
  top: number;
  divTop: number;
  floor: number;
  wall: number;
  /** Висота бортика над дном (після обмеження краєм корпусу). */
  rim: number;
  /** Відступ контуру від стінок кейса (0,5 мм). */
  gap: number;
  /** Внутрішня площа лотка. */
  inner: { length: number; width: number };
  /** Радіус скругленого дна комірок (0 — без нього). */
  scoop: number;
  cell: { w: number; h: number };
  /** Без перегородок — уступ по периметру стінок корпусу (верх уступу z, ширина w); null — лежить на перегородках. */
  ledge: { z: number; w: number } | null;
}

export interface Warnings {
  lid: string[];
  floorMounts: string[];
  standoffs: string[];
  handHoles: string[];
  cutout: string[];
  perforation: string[];
  latch: string[];
  sideHandles: string[];
  dividers: string[];
  /** Лоток на перегородках. */
  tray: string[];
  magnets: string[];
  handle: string[];
  screws: string[];
  /** Над кнопкою експорту. */
  global: string[];
}

export interface Derived {
  variant: VariantSpec;
  wall: number;
  floor: number;
  radius: number;
  /** Радіус внутрішніх кутів порожнини. */
  innerRadius: number;
  /** Зовнішні розміри оболонки (без ребер, вушок і ручки). */
  shell: { length: number; width: number; height: number };
  /** Габарит зібраного кейса: з ребрами, вушками й ручкою. */
  outer: { length: number; width: number; height: number };
  /** Висота кришки та площина стику з корпусом (z від дна). */
  lidHeight: number;
  seamZ: number;
  /**
   * Фактична висота фальцу і його товщина. Біля фальцу стінка ділиться
   * порівну: фальц корпусу | зазор | стінка кришки, тож стінка кришки
   * там теж дорівнює lipThickness.
   */
  lipHeight: number;
  lipThickness: number;
  /** Завіси з болтами (або null). */
  hinge: HingeLayout | null;
  latch: LatchLayout | null;
  /** Бічні ручки (null — вимкнено або не вміщаються). */
  sideHandles: SideHandleLayout | null;
  /** Межі вильоту бічних ручок у цьому кейсі (складна — і за висотою: складена дужка над столом). */
  sideHandleReach: { min: number; max: number };
  dividers: DividerLayout | null;
  /** Межі висоти кришки вручну: технічний мінімум і висота корпусу. */
  lidRange: { min: number; max: number };
  /** Попередження окремо для кожної плати на стійках (картки в панелі). */
  /** Перегородки (і лоток на них) налазять на отвори в дні чи стійки — у модель не йдуть. */
  dividersBlocked: boolean;
  boardWarnings: string[][];
  /**
   * Кутові стійки магнітів у корпусі: розмір зони від кута (квадрат стійки
   * + галтелі), нижня точка консолі, кути (знаки x, y). Для перегородок і
   * окремих деталей усередині кейса. null — без магнітів або з висувною.
   */
  magnetZone: { size: number; low: number; corners: [number, number][] } | null;
  /** Лоток (null — вимкнено або не вміщається). */
  tray: TrayLayout | null;
  /** Місце над перегородками для лотка й найменша потреба (дно + 3 мм); null — лоток вимкнено. */
  traySpace: { space: number; need: number } | null;
  /** Виріз для доступу в мм: ширина, глибина від верху, радіус кутів. */
  cutout: { width: number; depth: number; radius: number };
  /** Отвір для рук вміщається по висоті корпусу. */
  handFits: boolean;
  /** Зазор у стику: кришка–фальц або (штабель) бортик–виїмка. */
  joinGap: number;
  /** Глибина гнізда магніту (товщина + зазор). */
  magnetPocketDepth: number;
  handleMax: number;
  earMin: number;
  /** Межі відстані між вушками на короткій / довгій стороні. */
  screwSpan: { min: number; max: number };
  screwSpanLong: { min: number; max: number };
  screwHole: number;
  /** Ширина вушка вздовж стінки. */
  earWidth: number;
  /** Товщина косинок вушка. */
  gussetThickness: number;
  earThickness: number;
  warnings: Warnings;
}
