/**
 * src/model/params.ts — нормалізація параметрів (обмеження, залежні межі)
 * і похідні величини геометрії (зовнішні розміри, висота кришки, фальц),
 * а також попередження для панелі. Чиста логіка без DOM/WASM.
 *
 * Реалізація — у src/model/derive/: normalize (сирі → допустимі параметри),
 * derive (deriveGeometry кроками), розкладки за елементами (hinge, latch,
 * mounts, handle, side-handles, magnets, walls), compat. Тут — публічне API.
 */
export { variantSummary, lidCompat, effectiveParams, buildableParams } from "./derive/compat.js";
export type { CompatKey, Compat } from "./derive/compat.js";
export { deriveGeometry } from "./derive/derive.js";
export { lidGridSegments } from "./derive/grid.js";
export { handleMaxLength, handleMinLength, handlePost, handlePostOf, handleBarFor, staticHandleScrew, handleThickness, foldChannel, foldLayout } from "./derive/handle.js";

export type { HingeLayout } from "./derive/hinge.js";

export type { LatchInstance, LatchSide, LatchLayout } from "./derive/latch.js";
export { magnetFillet, magnetCorners, magnetBodyZ } from "./derive/magnets.js";
export { floorSpanLimits, standoffLimits, boardPositions, standoffPositions, newBoard, screwSpanLimits, isLongSide, wallSide, screwAlong, earMin, floorMountPositions, floorMountSpan } from "./derive/mounts.js";
export { normalizeParams } from "./derive/normalize.js";
export { sideHandleWidthMax, sideHandleWidthMin, sideHandleWallSpan, sideHandleOffsetMax, sideHandleThickMin, sideLegGrip, sideLegMin } from "./derive/side-handles.js";
export type { SideHandleLayout } from "./derive/side-handles.js";
export type { DividerLayout, TrayLayout, Warnings, Derived } from "./derive/types.js";
export { ceilToLayer, formatMm, formatDims, defaultFileName } from "./derive/util.js";
export type { RawParams } from "./derive/util.js";
export { handWidthMax, ribRows, ribPositions } from "./derive/walls.js";
