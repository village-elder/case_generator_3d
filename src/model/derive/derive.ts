/** deriveGeometry: похідна геометрія кроками за елементами. */
import { type CaseParams, FOLD_MARGIN, HANDLE_MARGIN, PRINT } from "../schema.js";
import { type Base, deriveBase } from "./base.js";
import { dividersStep } from "./contents.js";
import { handleMaxLength } from "./handle.js";
import { hingeStep } from "./hinge.js";
import { latchStep } from "./latch.js";
import { magnetZoneOf } from "./magnets.js";
import { checkFloorMounts, checkStandoffs, earMin, earsStep } from "./mounts.js";
import { sideHandlesStep } from "./side-handles.js";
import { type Derived, type Warnings } from "./types.js";
import { formatMm, round2 } from "./util.js";
import { checkHandHoles, cutoutLayout } from "./walls.js";

/** Кришка (висувна, штабель), магніти й ручка — попередження; найбільша довжина ручки. */
function checkLidMagnetsHandle(p: CaseParams, b: Base, warnings: Warnings): number {
  const { noLid, sliding, cap, wall, lipThickness } = b;
  if (sliding && wall > p.wall) {
    warnings.lid.push(`Стінки потовщено до ${formatMm(wall)} мм — під паз висувної кришки.`);
  }
  if (cap && wall > p.wall) {
    warnings.lid.push(`Стінки потовщено до ${formatMm(wall)} мм — під спідницю й напрямну насувної кришки.`);
  }
  if (noLid && lipThickness < PRINT.minWall) {
    warnings.lid.push(
      `Бортик і стінка біля виїмки виходять ${formatMm(lipThickness)} мм — тонше за 0,8. Збільште стінку або зменште зазор.`,
    );
  }
  const minSide = Math.min(p.length, p.width);
  if (p.magnets.enabled && p.magnets.diameter > minSide / 4) {
    warnings.magnets.push(
      `Магніт Ø${p.magnets.diameter} завеликий для ${p.length}×${p.width} мм. Зменште діаметр або збільште кейс.`,
    );
  }
  if (p.magnets.enabled && p.height < 20) {
    warnings.magnets.push("З магнітами висота має бути від 20 мм — інакше кришка не вмістить гніздо.");
  }
  const handleMax = handleMaxLength(p.length, p.handle.type);
  if (p.handle.enabled && p.handle.length >= handleMax) {
    warnings.handle.push(
      p.handle.type === "fold"
        ? `Досягнуто максимуму: довжина кейса ${p.length} мм − ${FOLD_MARGIN}. Збільште довжину, щоб подовжити ручку.`
        : `Досягнуто максимуму: довжина кейса ${p.length} мм − ${HANDLE_MARGIN}. Збільште довжину, щоб подовжити ручку.`,
    );
  }
  return handleMax;
}

/**
 * Похідна геометрія з параметрів: розміри, розкладки елементів і
 * попередження. Кроки йдуть у фіксованому порядку — від бази (кришка, стик)
 * до елементів, що залежать від попередніх (защіпки → бічні ручки).
 */
export function deriveGeometry(p: CaseParams): Derived {
  const b = deriveBase(p);
  const { v, wall, floor, shell, outer, lidHeight, seamZ, lidMin, lidMax, lipHeight, lipThickness, clr, magnetPocketDepth, hole } = b;
  const warnings: Warnings = { lid: [], floorMounts: [], standoffs: [], handHoles: [], cutout: [], perforation: [], latch: [], sideHandles: [], dividers: [], tray: [], magnets: [], handle: [], screws: [], global: [] };
  const handFits = checkHandHoles(p, b, warnings);
  const cutout = cutoutLayout(p, b, warnings);
  const boardWarnings = checkStandoffs(p, warnings);
  checkFloorMounts(p, warnings);
  const hinge = hingeStep(p, b, warnings);
  const handleMax = checkLidMagnetsHandle(p, b, warnings);
  const { gussetThickness, earWidth, spanLim, spanLimLong } = earsStep(p, b, warnings);
  const latch = latchStep(p, b, warnings, earWidth);
  const magnetZone = magnetZoneOf(p, b);
  const { dividers, tray, traySpace, dividersBlocked } = dividersStep(p, b, warnings, magnetZone, boardWarnings);
  const { layout: sideHandles, reach: sideHandleReach } = sideHandlesStep(p, b, warnings, { handFits, latch, hinge, earWidth, cutout, magnetZone });

  // Корпус і кришка друкуються окремо: у плані — габарит у будь-якій орієнтації
  // на столі, у висоту — вища з деталей (корпус без кришки чи кришка).
  const bed = PRINT.bed;
  const fits = (a: number, b: number) => (a <= bed.x && b <= bed.y) || (a <= bed.y && b <= bed.x);
  const bodyH = b.sliding ? shell.height : b.cap ? shell.height - floor : seamZ + lipHeight;
  const printH = round2(Math.max(bodyH, lidHeight));
  if (!fits(outer.length, outer.width) || printH > bed.z) {
    warnings.global.push(
      `Габарит ${formatMm(outer.length)} × ${formatMm(outer.width)} мм, висота корпусу ${formatMm(printH)} мм — не вміщається в область друку ${bed.x} × ${bed.y} × ${bed.z} мм. Перевірте розмір принтера.`,
    );
  }

  return {
    variant: v,
    wall,
    floor,
    radius: v.radius,
    // Внутрішній кут — тим самим радіусом, що й зовнішній: радіус «зовнішній
    // − стінка» давав ~1 мм, який у прев'ю виглядав як шов у куті. Стінка
    // в кутах від цього трохи товща (до стінка·√2 по діагоналі).
    innerRadius: v.radius,
    shell,
    outer,
    lidHeight,
    seamZ,
    hinge,
    latch,
    sideHandles,
    sideHandleReach,
    dividers,
    dividersBlocked,
    tray,
    traySpace,
    lidRange: { min: Math.ceil(lidMin), max: Math.floor(lidMax) },
    magnetZone,
    boardWarnings,
    handFits,
    cutout,
    lipHeight,
    lipThickness,
    joinGap: clr,
    magnetPocketDepth,
    handleMax,
    earMin: earMin(p.screws.size),
    screwSpan: spanLim,
    screwSpanLong: spanLimLong,
    screwHole: hole,
    earWidth,
    gussetThickness,
    earThickness: floor + 1,
    warnings,
  };
}
