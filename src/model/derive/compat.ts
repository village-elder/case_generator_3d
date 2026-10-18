/** Сумісність елементів із типом кришки й параметри, з якими реально будується модель. */
import { type CaseParams, VARIANTS, type VariantSpec, isHinged, isSlidingLid } from "../schema.js";
import { foldMagnetClash } from "./handle.js";
import { magnetZoneSize, slideThicknessWithMagnets } from "./magnets.js";
import { type Derived } from "./types.js";
import { formatMm } from "./util.js";

/** «радіус 3 · фальц 4 · без ребер» — під перемикачем типу. */
export function variantSummary(v: VariantSpec): string {
  if (v.band) return `радіус ${formatMm(v.radius)} · пояс ${formatMm(v.out)} · ущільнення паз-гребінь · ребра`;
  return `радіус ${formatMm(v.radius)} · фальц ${formatMm(v.lip)} · ${v.ribs === "grid" ? "ребра жорсткості" : "без ребер"}`;
}

export type CompatKey = "magnets" | "handle" | "cutout" | "perforation" | "handHoles" | "latch";

export interface Compat {
  ok: boolean;
  /** Пояснення в картці елемента (обмеження або чому недоступно). */
  note?: string;
}

/**
 * Сумісність додаткових елементів із типом кришки (артборд 01b, таблиця H).
 * Несумісне в панелі стає неактивним з поясненням, а не зникає.
 */
export function lidCompat(p: CaseParams): Record<CompatKey, Compat> {
  const c = lidTypeCompat(p);
  // Ніша складної ручки займає кути кришки, де стоять консолі магнітів.
  if (c.magnets.ok && foldMagnetClash(p, magnetZoneSize(p, VARIANTS[p.type].radius)))
    return { ...c, magnets: { ok: false, note: "Ніша складної ручки займає кути кришки — магнітам немає місця. Збільште кейс, зменште висоту ручки або оберіть статичну." } };
  return c;
}

function lidTypeCompat(p: CaseParams): Record<CompatKey, Compat> {
  if (p.lid.type === "none") {
    return {
      magnets: { ok: false, note: "Недоступно без кришки." },
      handle: { ok: false, note: "Недоступно без кришки." },
      cutout: { ok: true },
      perforation: { ok: true, note: "Без кришки — лише стінки й дно." },
      handHoles: { ok: true },
      latch: { ok: false, note: "Недоступно без кришки." },
    };
  }
  if (isHinged(p.lid.type)) {
    return {
      magnets: { ok: true, note: "З завісами — 2 магніти спереду як фіксатор." },
      handle: { ok: true },
      cutout: { ok: true, note: "Кришка не закриє бік із вирізом." },
      perforation: { ok: true },
      handHoles: { ok: true },
      latch: { ok: true, note: "З завісами защіпки — спереду чи з боків; ззаду завіси." },
    };
  }
  if (p.lid.type === "sliding") {
    return {
      magnets: {
        ok: true,
        note: `З висувною — 2 магніти спереду як стопор; кришка потовщується до ${formatMm(slideThicknessWithMagnets(p))} мм під гнізда.`,
      },
      handle: { ok: true, note: "Шипи ручки проходять крізь кришку наскрізь (без бобишок, щоб кришка висувалась). Складна недоступна — пластина затонка для ніші." },
      cutout: { ok: false, note: "Недоступно для висувної кришки — виріз перетинає пази." },
      perforation: { ok: true, note: "Не в зоні пазів; на кришці — лише по центру." },
      handHoles: { ok: true, note: "З висувною кришкою — лише короткі сторони." },
      latch: { ok: false, note: "Недоступно для висувної кришки." },
    };
  }
  if (p.lid.type === "slideCap") {
    return {
      magnets: { ok: false, note: "Недоступно для насувної кришки — у закритому положенні її тримає фіксатор напрямної." },
      handle: { ok: true, note: "Гвинти ручки проходять крізь стелю (без бобишок, щоб кришка висувалась). Складна недоступна — стеля затонка для ніші." },
      cutout: { ok: false, note: "Недоступно для насувної кришки — виріз перетинає напрямну, а спідниця його закриває." },
      perforation: { ok: true, note: "На стінках — нижче спідниці кришки; на кришці — по центру стелі." },
      handHoles: { ok: true, note: "Нижче спідниці кришки." },
      latch: { ok: false, note: "Недоступно для насувної кришки." },
    };
  }
  return {
    magnets: { ok: true },
    handle: { ok: true },
    cutout: { ok: true, note: "Кришка не закриє бік із вирізом." },
    perforation: { ok: true },
    handHoles: { ok: true },
    latch: (p.latch.sides.left && p.latch.sides.right) || (p.latch.sides.front && p.latch.sides.back) ? { ok: true } : { ok: true, note: "Накладна тримається краще із защіпками на двох протилежних сторонах — з одного боку вони не притиснуть протилежний край." },
  };
}

/**
 * Параметри, з якими реально будується модель: несумісні з кришкою
 * елементи вимкнені. Вибір користувача (p) при цьому не змінюється —
 * повернення до сумісної кришки повертає й елементи.
 */
export function effectiveParams(p: CaseParams): CaseParams {
  const c = lidCompat(p);
  const slidingLong = p.lid.type === "sliding" && p.handHoles.side === "long";
  // Висувна й насувна — тонка стеля: ніші під складну ручку немає, лише статична.
  const slidingFold = isSlidingLid(p.lid.type) && p.handle.type === "fold";
  // Висувна з магнітами: пластина товща — гніздо + 0,8 мм над ним.
  const slideT = p.lid.type === "sliding" && p.magnets.enabled ? slideThicknessWithMagnets(p) : p.lid.slideThickness;
  if (c.magnets.ok && c.handle.ok && c.cutout.ok && c.latch.ok && !slidingLong && !slidingFold && slideT === p.lid.slideThickness) return p;
  return {
    ...p,
    lid: { ...p.lid, slideThickness: slideT },
    magnets: { ...p.magnets, enabled: p.magnets.enabled && c.magnets.ok },
    handle: { ...p.handle, enabled: p.handle.enabled && c.handle.ok, type: slidingFold ? "fixed" : p.handle.type },
    cutout: { ...p.cutout, enabled: p.cutout.enabled && c.cutout.ok },
    latch: { ...p.latch, enabled: p.latch.enabled && c.latch.ok },
    // Висувна: довгі стінки зайняті пазами — отвори для рук лише на коротких.
    handHoles: slidingLong ? { ...p.handHoles, side: "short" } : p.handHoles,
  };
}

/**
 * Параметри для побудови моделі: деталі, що налазять на інші (плата зі
 * стійками в конфлікті, перегородки над отворами в дні чи стійками), не
 * будуються, доки користувач не виправить — у панелі про це попередження.
 */
export function buildableParams(p: CaseParams, d: Derived): CaseParams {
  const boards = p.standoffs.boards.filter((_, i) => !d.boardWarnings[i]?.length);
  const dropBoards = p.standoffs.enabled && boards.length < p.standoffs.boards.length;
  if (!dropBoards && !d.dividersBlocked) return p;
  return {
    ...p,
    standoffs: dropBoards ? (boards.length ? { ...p.standoffs, boards } : { ...p.standoffs, enabled: false }) : p.standoffs,
    dividers: d.dividersBlocked ? { ...p.dividers, type: "none", lid: false } : p.dividers,
    tray: d.dividersBlocked ? { ...p.tray, enabled: false } : p.tray,
  };
}
