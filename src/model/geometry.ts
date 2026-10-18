/**
 * src/model/geometry.ts — побудова деталей кейса булевими операціями
 * manifold-3d. Модуль отримує вже ініціалізований WASM (DI), тож однаково
 * працює у веб-воркері й у Vitest (Node).
 *
 * Система координат: мм, центр кейса в XY = 0, z = 0 — дно, z вгору.
 * Деталі повертаються в ЗІБРАНОМУ положенні; орієнтація для друку —
 * printOrient().
 *
 * Будова:
 *  - корпус: оболонка з заокругленими кутами до площини стику seamZ,
 *    над нею — фальц (внутрішня половина стінки) висотою lipHeight;
 *  - кришка: оболонка від seamZ до верху, з пазом під фальц (+ зазор);
 *  - магніти: відкриті гнізда назустріч одне одному (магніт вклеюється
 *    після друку). У корпусі гніздо — у консолі, що виростає з кутових
 *    стінок клином під кутом звису (без підтримок, менше пластику, більше
 *    місця внизу); у кришці — коротка стійка від стелі;
 *  - ручка: окрема деталь-арка з двома шипами; кришка має під шипи
 *    внутрішні бобишки з глухими гніздами;
 *  - вушка: пластини з отворами біля дна на вибраних сторонах (по 1 чи 2).
 *
 * Реалізація — у src/model/build/: контекст (ctx), кроки збирання за
 * елементами й конвеєр buildCase (build). Тут — публічне API.
 */
export { buildCase } from "./build/build.js";
export { PART_FILE_NAMES, Scope, dropToBed, toMeshData } from "./build/core.js";
export type { PartId, HardwareShape, HardwarePiece, CaseParts, MagnetPlacement, InsertPlacement, MeshData } from "./build/core.js";
export { buildStrips, buildPieces, stripForPrint } from "./build/dividers.js";
export { buildBins } from "./build/bins.js";
export type { StripPart } from "./build/dividers.js";
export type { BinPart } from "./build/bins.js";

export { sideHandleForPrint, sideFoldBail, sideHandleOn } from "./build/side-handles.js";
export { hardwareSolid } from "./build/hardware.js";
export { placeLatch, latchPivots, latchLocalParts, latchForPrint } from "./build/latch.js";
export { insertPlacements, magnetPlacements } from "./build/placements.js";
export { printOrient } from "./build/print.js";
