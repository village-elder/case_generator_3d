/**
 * src/model/templates.ts — «Новий кейс» (артборди 07 / 07m): готові шаблони
 * й «Свій кейс». Шаблон — латка поверх DEFAULT_PARAMS (усе, що не задано,
 * вимкнено), результат проходить normalizeParams, як будь-який URL.
 */
import { normalizeParams } from "./params.js";
import { cloneParams, DEFAULT_PARAMS, VARIANTS, type CaseParams, type CaseType } from "./schema.js";

export type TemplateCat = "store" | "elec" | "tools";

export interface CaseTemplate {
  id: string;
  cat: TemplateCat;
  type: CaseType;
  name: string;
  desc: string;
  /** «Додатково» у специфікації. */
  add: string;
  apply: (p: CaseParams) => void;
}

export const TEMPLATE_CATS: readonly { id: "all" | TemplateCat; label: string }[] = [
  { id: "all", label: "Усі" },
  { id: "store", label: "Зберігання" },
  { id: "elec", label: "Електроніка" },
  { id: "tools", label: "Інструменти" },
];

/** Порожній кейс: накладна кришка без магнітів і ручки, решта вимкнена. */
export function blankParams(type: CaseType, length: number, width: number, height: number): CaseParams {
  const p = cloneParams(DEFAULT_PARAMS);
  p.type = type;
  p.wall = VARIANTS[type].wall;
  p.floor = VARIANTS[type].floor;
  p.length = length;
  p.width = width;
  p.height = height;
  p.magnets.enabled = false;
  p.handle.enabled = false;
  return p;
}

function grid(p: CaseParams, type: CaseParams["dividers"]["type"], rows: number, cols: number): void {
  p.dividers.type = type;
  p.dividers.rows = rows;
  p.dividers.cols = cols;
  p.dividers.removed = [];
}

export const TEMPLATES: readonly CaseTemplate[] = [
  {
    id: "screws",
    type: "normal",
    cat: "store",
    name: "Органайзер для кріпежу",
    desc: "Гвинти, гайки, шайби. 12 комірок зі скругленим дном, кришка на магнітах, складна ручка ховається в кришку.",
    add: "скруглене дно комірок, магніти Ø8 × 3, складна ручка",
    apply: (p) => {
      Object.assign(p, { length: 180, width: 110, height: 45 });
      grid(p, "fixed", 3, 4);
      p.dividers.scoop = true;
      Object.assign(p.magnets, { enabled: true, diameter: 8, thickness: 3 });
      Object.assign(p.handle, { enabled: true, type: "fold", length: 80 });
    },
  },
  {
    id: "tray",
    type: "normal",
    cat: "store",
    name: "Кейс із лотком",
    desc: "Два яруси: 6 великих комірок у корпусі й знімний лоток 2 × 4 для дрібниць зверху.",
    add: "лоток 2 × 4, магніти Ø8 × 3",
    apply: (p) => {
      Object.assign(p, { length: 160, width: 100, height: 60 });
      grid(p, "fixed", 2, 3);
      p.dividers.low = true;
      Object.assign(p.magnets, { enabled: true, diameter: 8, thickness: 3 });
      p.tray.enabled = true;
      Object.assign(p.tray.tiers[0]!, { rows: 2, cols: 4, removed: [] });
    },
  },
  {
    id: "stack",
    type: "normal",
    cat: "store",
    name: "Штабельований контейнер",
    desc: "Без кришки: бортик знизу входить у верх нижнього кейса. Чотири коробочки-вкладиші на сітці по дну.",
    add: "штабелювання, вкладиші на сітці, отвори для рук",
    apply: (p) => {
      Object.assign(p, { length: 120, width: 80, height: 50 });
      p.lid.type = "none";
      grid(p, "bins", 2, 2);
      p.dividers.binGrid = true;
      p.handHoles.enabled = true;
    },
  },
  {
    id: "kit",
    type: "rugged",
    cat: "store",
    name: "Кейс-валіза для набору",
    desc: "Захищений кейс з ущільненням по стику: дві защіпки з гачком, складні бічні ручки, знімна решітка з планок.",
    add: "защіпки з гачком ×2, складні бічні ручки, решітка 3 × 4",
    apply: (p) => {
      Object.assign(p, { length: 200, width: 140, height: 70 });
      grid(p, "grid", 3, 4);
      Object.assign(p.latch, { enabled: true, style: "clip", sides: { front: true, back: false, left: false, right: false }, perLong: 2, perShort: 1 });
      Object.assign(p.sideHandles, { enabled: true, type: "fold", sides: { left: true, right: true, back: false, front: false } });
    },
  },
  {
    id: "sd",
    type: "normal",
    cat: "elec",
    name: "Кейс для SD і microSD",
    desc: "Плаский кейс із висувною кришкою: 10 комірок під карти пам’яті.",
    add: "фіксатор кришки, виїмка під палець",
    apply: (p) => {
      Object.assign(p, { length: 90, width: 60, height: 22 });
      Object.assign(p.lid, { type: "sliding", slideDetent: true, slideFinger: true });
      grid(p, "fixed", 2, 5);
    },
  },
  {
    id: "rpi",
    type: "reinforced",
    cat: "elec",
    name: "Корпус для Raspberry Pi",
    desc: "Плата на стійках, стільникова перфорація стінок для охолодження, вушка для кріплення на стіну.",
    add: "стійки M2.5 58 × 49, перфорація шестикутниками, вушка M3",
    apply: (p) => {
      Object.assign(p, { length: 100, width: 70, height: 32 });
      p.standoffs.enabled = true;
      p.standoffs.boards = [{ size: "M2.5", hole: "self", height: 6, spanX: 58, spanY: 49, count: 4, x: 0, y: 0 }];
      Object.assign(p.perforation, { enabled: true, pattern: "hex", walls: true, floor: false, lid: false });
      Object.assign(p.screws, { enabled: true, size: "M3", left: 1, right: 1, back: 0, front: 0 });
    },
  },
  {
    id: "esp",
    type: "normal",
    cat: "elec",
    name: "Корпус для ESP32",
    desc: "Невеликий корпус під DevKit із виїмкою під USB-кабель.",
    add: "стійки M2, виріз у стінці",
    apply: (p) => {
      Object.assign(p, { length: 70, width: 45, height: 25 });
      p.standoffs.enabled = true;
      p.standoffs.boards = [{ size: "M2", hole: "self", height: 5, spanX: 46, spanY: 23, count: 4, x: 0, y: 0 }];
      Object.assign(p.cutout, { enabled: true, side: "short", count: 1, width: 30, depth: 40, radius: 4 });
    },
  },
  {
    id: "hub",
    type: "normal",
    cat: "elec",
    name: "Коробка для мережевого хаба",
    desc: "Насувна кришка, вентиляційні щілини в стінках і кришці, кріплення на стіну зсередини.",
    add: "насувна кришка, перфорація, кріплення в дні",
    apply: (p) => {
      Object.assign(p, { length: 160, width: 110, height: 40 });
      p.lid.type = "slideCap";
      Object.assign(p.perforation, { enabled: true, pattern: "slot", walls: true, floor: false, lid: true });
      Object.assign(p.floorMounts, { enabled: true, screw: 4, head: "csk", count: 2, spanX: 100, spanY: 44 });
    },
  },
  {
    id: "junction",
    type: "rugged",
    cat: "elec",
    name: "Захищена розподільча коробка",
    desc: "Захищений корпус з ущільненням: плата на стійках, защіпки з гачком спереду й ззаду, кріплення в дні.",
    add: "стійки M3, защіпки з гачком ×2, кріплення в дні",
    apply: (p) => {
      Object.assign(p, { length: 150, width: 110, height: 55 });
      p.standoffs.enabled = true;
      p.standoffs.boards = [{ size: "M3", hole: "insert", height: 8, spanX: 70, spanY: 50, count: 4, x: 0, y: 0 }];
      Object.assign(p.latch, { enabled: true, style: "clip", sides: { front: true, back: true, left: false, right: false }, perLong: 1, perShort: 1 });
      Object.assign(p.floorMounts, { enabled: true, screw: 4, head: "csk", count: 2, spanX: 110, spanY: 44 });
    },
  },
  {
    id: "bits",
    type: "reinforced",
    cat: "tools",
    name: "Кейс для біт і свердл",
    desc: "Вузький кейс на друкованих завісах, 6 поздовжніх комірок, замок-защіпка.",
    add: "замок-защіпка M3",
    apply: (p) => {
      Object.assign(p, { length: 170, width: 60, height: 28 });
      p.lid.type = "hingePrinted";
      grid(p, "fixed", 1, 6);
      Object.assign(p.latch, { enabled: true, sides: { front: true, back: false, left: false, right: false }, perLong: 1, perShort: 1, screw: "M3" });
    },
  },
  {
    id: "tools",
    type: "reinforced",
    cat: "tools",
    name: "Ящик для інструментів",
    desc: "Великий посилений ящик на завісах із гвинтами, знімні перегородки й ручка на кришці.",
    add: "ручка 120 мм, замок-защіпка ×2",
    apply: (p) => {
      // 240 за макетом — з защіпками по боках габарит 266 мм, більше столу 256.
      Object.assign(p, { length: 228, width: 140, height: 90 });
      p.lid.type = "hingeBolt";
      grid(p, "removable", 2, 3);
      Object.assign(p.handle, { enabled: true, type: "fixed", length: 120 });
      Object.assign(p.latch, { enabled: true, sides: { front: false, back: false, left: true, right: true }, perLong: 1, perShort: 1, screw: "M3" });
    },
  },
  {
    id: "field",
    type: "rugged",
    cat: "tools",
    name: "Захищений кейс для приладу",
    desc: "Захищений кейс на завісах із гвинтами, защіпки з гачком, ручка на кришці й статичні бічні ручки, перегородки дублюються в кришці.",
    add: "завіси ×3, защіпки з гачком ×2, ручки, перегородки в кришці",
    apply: (p) => {
      // Габарит із бічними ручками — до 256 мм (поширений стіл принтера).
      Object.assign(p, { length: 200, width: 150, height: 80 });
      p.lid.type = "hingeBolt";
      Object.assign(p.lid, { hingeCount: 3 });
      grid(p, "fixed", 2, 2);
      p.dividers.lid = true;
      Object.assign(p.handle, { enabled: true, type: "fixed", length: 100 });
      Object.assign(p.latch, { enabled: true, style: "clip", sides: { front: true, back: false, left: false, right: false }, perLong: 2, perShort: 1 });
      Object.assign(p.sideHandles, { enabled: true, type: "fixed", sides: { left: true, right: true, back: false, front: false } });
    },
  },
];

/** Параметри шаблону — повний нормалізований набір. */
export function templateParams(t: CaseTemplate): CaseParams {
  const p = blankParams(t.type, DEFAULT_PARAMS.length, DEFAULT_PARAMS.width, DEFAULT_PARAMS.height);
  t.apply(p);
  return normalizeParams(p);
}
