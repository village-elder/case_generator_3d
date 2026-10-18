/** Місця покупних магнітів і термовставок (для прев'ю). */
import { type Derived, boardPositions, deriveGeometry } from "../params.js";
import { type CaseParams, STANDOFF_HOLE } from "../schema.js";
import { type InsertPlacement, type MagnetPlacement } from "./core.js";
import { magnetCenters, magnetLayout } from "./magnets.js";

/** Довжина термовставки за різьбою (типові M2 / M2.5 / M3). */
const INSERT_LENGTH = { M2: 3, "M2.5": 4, M3: 5 } as const;

/**
 * Термовставки (вплавні латунні гайки) у стійках під плату — для прев'ю:
 * врівень із верхом стійки, у її отворі. Малюються в прев'ю самі (циліндр
 * із картинкою накатки), без геометрії у воркері.
 */
export function insertPlacements(p: CaseParams, d: Derived = deriveGeometry(p)): InsertPlacement[] {
  if (!p.standoffs.enabled) return [];
  return p.standoffs.boards.flatMap((b) => {
    if (b.hole !== "insert") return [];
    const height = Math.min(b.height, INSERT_LENGTH[b.size]);
    const top = d.floor + b.height;
    return boardPositions(b).map(([x, y]) => ({
      x,
      y,
      z: top - height,
      radius: STANDOFF_HOLE.insert[b.size] / 2,
      height,
      bore: parseFloat(b.size.slice(1)) / 2,
    }));
  });
}

/**
 * Де стоять магніти в гніздах (для прев'ю). Магніт лежить на дні гнізда:
 * у корпусі гніздо відкрите вгору, у кришці — вниз.
 */
export function magnetPlacements(p: CaseParams, d: Derived = deriveGeometry(p)): MagnetPlacement[] {
  if (!p.magnets.enabled) return [];
  const { side, zBody, zLid } = magnetLayout(p, d);
  const dp = d.magnetPocketDepth;
  const t = p.magnets.thickness;
  const radius = p.magnets.diameter / 2;
  return magnetCenters(p, side).flatMap(([x, y]) => [
    { x, y, z: zBody - dp, radius, thickness: t, part: "body" as const },
    { x, y, z: zLid + dp - t, radius, thickness: t, part: "lid" as const },
  ]);
}
