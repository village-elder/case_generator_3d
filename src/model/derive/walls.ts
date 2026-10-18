/** Стінки: ребра жорсткості, отвори для рук. */
import { type CaseParams, FIN, finLongAt, finShortAt, HAND_WIDTH, PRINT, type RibRow, VARIANTS } from "../schema.js";
import { type Base } from "./base.js";
import { hasEars } from "./mounts.js";
import { type Derived, type Warnings } from "./types.js";
import { round2 } from "./util.js";

/**
 * Найбільша ширина отвору для рук на стороні завдовжки side (внутр.):
 * сторона − 10, а з магнітами — ще й повз виступи під магніти в кутах.
 */
export function handWidthMax(side: number, magnetDiameter: number): number {
  let max = side - 10;
  if (magnetDiameter > 0) {
    const pillar = magnetDiameter + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
    max = Math.min(max, side - 2 * (pillar + 2));
  }
  return Math.max(HAND_WIDTH.min, Math.floor(max));
}

/**
 * Ребра на довгій і короткій стороні: вручну — як задано; авто — посилений:
 * рівномірно з кроком ≈ PRINT.ribPitch (на довгій ≥ 2, на короткій ≥ 1),
 * захищений: на довгих — пари (крок FIN.pair) з центрами на ±FIN.longAt ×
 * довжина, на коротких — по одному на ±FIN.shortAt × ширина. Відстань від
 * кута — від зовнішнього кута оболонки (стінка wall).
 */
export function ribRows(p: CaseParams, wall: number): { long: RibRow; short: RibRow } {
  if (p.ribs.manual) return { long: p.ribs.long, short: p.ribs.short };
  const hl = p.length / 2 + wall;
  const hw = p.width / 2 + wall;
  if (VARIANTS[p.type].ribs === "fins") {
    return {
      long: { count: 4, pitch: FIN.pair, offset: round2(hl - finLongAt(p.length) - FIN.pair / 2) },
      short: { count: 2, pitch: FIN.pair, offset: round2(hw - finShortAt(p.width)) },
    };
  }
  const uniform = (n: number, half: number): RibRow => ({ count: n, pitch: round2((2 * half) / (n + 1)), offset: round2((2 * half) / (n + 1)) });
  return { long: uniform(Math.max(2, Math.round(p.length / PRINT.ribPitch)), hl), short: uniform(Math.max(1, Math.round(p.width / PRINT.ribPitch)), hw) };
}

/**
 * Центри ребер уздовж стінки (від центру кейса): дзеркально від обох кутів —
 * від кута offset, далі через pitch; непарне — по центру. Ребра, що
 * перетнули б середину чи зачепили сусіда з того боку, не ставляться; так
 * само ті, що заходять на заокруглений кут (там ребро відстає від стінки).
 */
export function ribPositions(p: CaseParams, wall: number): { long: number[]; short: number[] } {
  const rows = ribRows(p, wall);
  const v = VARIANTS[p.type];
  // Пів ширини ребра з галтелями (посилений) чи пів товщини (захищений).
  const hw = v.ribs === "fins" ? FIN.t / 2 : PRINT.ribWidth / 2 + PRINT.ribFillet;
  const place = (row: RibRow, half: number): number[] => {
    const k = Math.floor(row.count / 2);
    const out: number[] = [];
    for (let i = 0; i < k; i++) {
      // До 0,5 мм (зсув ≤ 0,25): стінка дробова, тож інакше ребра не збігаються з вушками защіпок і ручок за цілих розмірів.
      const x = Math.round((half - row.offset - i * row.pitch) * 2) / 2;
      if (x <= FIN.t) break; // далі — за серединою
      if (x + hw > half - v.radius) continue; // на заокругленні кута
      out.push(-x, x);
    }
    if (row.count % 2 === 1) out.push(0);
    return out.sort((a, b) => a - b);
  };
  return { long: place(rows.long, p.length / 2 + wall), short: place(rows.short, p.width / 2 + wall) };
}

/** Отвори для рук: чи вміщаються по висоті; конфлікти з вушками. */
export function checkHandHoles(p: CaseParams, b: Base, warnings: Warnings): boolean {
  const { floor, seamZ } = b;
  const handBottom = seamZ - p.handHoles.offset - p.handHoles.height;
  const handFits = handBottom >= floor + 2;
  if (p.handHoles.enabled) {
    if (!handFits) {
      warnings.handHoles.push("Отвір не вміщається по висоті корпусу — зменште висоту отвору чи відступ або збільште висоту кейса.");
    }
    const hs = p.handHoles.side === "long" ? (["back", "front"] as const) : (["left", "right"] as const);
    if (hs.some((sd) => hasEars(p, sd))) {
      warnings.handHoles.push("На цих сторонах є зовнішні кріплення — отвір може зрізати їхні косинки. Оберіть інші сторони.");
    }
  }
  return handFits;
}

/** Виріз для доступу: розміри в мм з відсотків; конфлікти з магнітами й отворами для рук. */
export function cutoutLayout(p: CaseParams, b: Base, warnings: Warnings): Derived["cutout"] {
  const { seamZ } = b;
  const cutSide = p.cutout.side === "long" ? p.length : p.width;
  const cutout = {
    width: round2((cutSide * p.cutout.width) / 100),
    depth: round2((seamZ * p.cutout.depth) / 100),
    radius: p.cutout.radius,
  };
  if (p.cutout.enabled) {
    if (p.magnets.enabled) {
      const pillar = p.magnets.diameter + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
      if (cutout.width > cutSide - 2 * (pillar + 2)) {
        warnings.cutout.push("Виріз зачіпає виступи під магніти в кутах — зменште ширину.");
      }
    }
    if (p.handHoles.enabled && p.handHoles.side === p.cutout.side) {
      warnings.cutout.push("На цих сторонах уже є отвори для рук — виріз їх зріже. Оберіть інші сторони.");
    }
  }
  return cutout;
}
