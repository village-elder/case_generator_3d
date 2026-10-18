/** Магніти: кути, площина гнізд, галтелі консолей, висувна з магнітами. */
import { type CaseParams, PRINT, isHinged } from "../schema.js";
import { type Base } from "./base.js";
import { type Derived } from "./types.js";
import { ceilToLayer, round2 } from "./util.js";

/**
 * Сторона кейса за віссю: довга (±y) — передня (+y) / задня (−y), коротка
 * (±x) — ліва (+x) / права (−x): так їх бачить глядач, що дивиться на перед.
 */
/** Радіус галтелей консолі магніту біля стінок: радіус кута кейса, але ≤ половини сторони консолі. */
export const magnetFillet = (side: number, radius: number): number => Math.min(radius, side / 2);

/** Округлення вгору до кратного висоті шару (з допуском на похибку float). */
/** Товщина висувної кришки з магнітами: не менше за гніздо + 0,8 мм, кратно шару. */
export function slideThicknessWithMagnets(p: CaseParams): number {
  const pocket = ceilToLayer(p.magnets.thickness + PRINT.magnetClearance);
  return Math.max(p.lid.slideThickness, round2(ceilToLayer(pocket + PRINT.minSkin)));
}

/**
 * Кути з магнітами (знаки x, y): висувна — 2 спереду по ходу висування
 * (+x), завіси — 2 спереду (+y, навпроти завіс), інакше 4.
 */
export function magnetCorners(p: CaseParams): [number, number][] {
  const all: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  if (p.lid.type === "sliding") return all.filter(([sx]) => sx > 0);
  if (isHinged(p.lid.type)) return all.filter(([, sy]) => sy > 0);
  return all;
}

/** Площина гнізд корпусу: верх фальцу, у висувної — дно паза (верх передньої стінки). */
export function magnetBodyZ(p: CaseParams, d: Pick<Derived, "seamZ" | "lipHeight">): number {
  return p.lid.type === "sliding" ? d.seamZ : d.seamZ + d.lipHeight;
}

/** Сторона консолі магніту (гніздо із зазором і стінками). */
const magnetSide = (p: CaseParams): number => p.magnets.diameter + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
/** Розмір зони консолі в куті: консоль із галтеллю. */
export const magnetZoneSize = (p: CaseParams, radius: number): number => round2(magnetSide(p) + magnetFillet(magnetSide(p), radius));

/** Зона консолей магнітів у кутах (та сама розмітка, що й у buildCase). */
export function magnetZoneOf(p: CaseParams, b: Base): Derived["magnetZone"] {
  const { v, floor, magnetPocketDepth, lipHeight, seamZ } = b;
  let magnetZone: Derived["magnetZone"] = null;
  if (p.magnets.enabled) {
    const side = magnetSide(p);
    const zb = magnetBodyZ(p, { seamZ, lipHeight });
    const low = round2(Math.max(floor, zb - magnetPocketDepth - PRINT.minSkin - side * Math.SQRT2));
    magnetZone = { size: magnetZoneSize(p, v.radius), low, corners: magnetCorners(p) };
  }
  return magnetZone;
}
