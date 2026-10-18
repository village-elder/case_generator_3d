/** Орієнтація деталей для друку. */
import type { Manifold } from "manifold-3d";
import { type PartId, Scope, dropToBed } from "./core.js";

/**
 * Орієнтація для друку: корпус — дном на стіл, кришка — догори дном
 * (стеля на столі), ручка — боком (профіль арки на столі; складна вже
 * лежить профілем у площині xy — handleFlat). Кожна деталь центрується в XY
 * і ставиться на z = 0.
 */
export function printOrient(s: Scope, id: PartId, m: Manifold, flipLid = true, handleFlat = false): Manifold {
  // Висувна кришка — пластина: друкується як є (виїмка під палець зверху).
  const rotated =
    id === "lid" && flipLid ? s.keep(m.rotate([180, 0, 0])) : id === "handle" && !handleFlat ? s.keep(m.rotate([-90, 0, 0])) : m;
  return dropToBed(s, rotated);
}
