/** Кріплення: вушка на стінках, отвори в дні, стійки під плату. */
import { type Board, type CaseParams, EAR, FLOOR_BOSS, FLOOR_SPAN, FLOOR_WALL_MIN, type FloorScrew, PRINT, SCREW_HEAD, SCREW_HOLE, STANDOFF_HEADROOM, STANDOFF_HEIGHT, STANDOFF_SPAN, type ScrewSize, VARIANTS, WALL_SIDES, type WallSide, floorHeadDiameter, standoffDiameter } from "../schema.js";
import { type Base } from "./base.js";
import { magnetCorners } from "./magnets.js";
import { type Warnings } from "./types.js";
import { clamp } from "./util.js";

/**
 * Найбільший відступ отворів у дні від стінок: отвори (з кільцем
 * потовщення) лишаються всередині й не зливаються на осі.
 */
/**
 * Межі відстані між осями отворів у дні (як у стійок під плату): бобишки
 * сусідніх отворів не зливаються, вісь — не ближче 8 мм до стінки.
 */
export function floorSpanLimits(length: number, width: number, screw: FloorScrew, head: "csk" | "cyl") {
  const r = floorHeadDiameter(screw, head) / 2 + FLOOR_BOSS;
  const min = Math.max(FLOOR_SPAN.min, Math.ceil(2 * r + 1));
  return {
    min,
    spanX: Math.max(min, Math.floor(length - 2 * FLOOR_WALL_MIN)),
    spanY: Math.max(min, Math.floor(width - 2 * FLOOR_WALL_MIN)),
  };
}

/** Осі отворів у дні (x, y від центру кейса). */
export function floorMountPositions(p: CaseParams): [number, number][] {
  const fm = p.floorMounts;
  const x = fm.spanX / 2;
  if (fm.count === 2) return [[-x, 0], [x, 0]];
  const y = fm.spanY / 2;
  return [[-x, -y], [x, -y], [x, y], [-x, y]];
}

/** Відстані між осями для розмітки на стіні: «84» або «84 × 44». */
export function floorMountSpan(p: CaseParams): string {
  const fm = p.floorMounts;
  return fm.count === 2 ? `${fm.spanX}` : `${fm.spanX} × ${fm.spanY}`;
}

/**
 * Межі плати: висота ≤ H − 5, відстані ≤ внутр. розмір − стійка − 2, зсув
 * центру — щоб стійки лишались щонайменше на 1 мм від стінок.
 */
export function standoffLimits(length: number, width: number, height: number, b: Pick<Board, "size" | "hole" | "spanX" | "spanY">) {
  const od = standoffDiameter(b.size, b.hole);
  return {
    height: Math.max(STANDOFF_HEIGHT.min, height - STANDOFF_HEADROOM),
    spanX: Math.max(STANDOFF_SPAN.min, Math.floor(length - od - 2)),
    spanY: Math.max(STANDOFF_SPAN.min, Math.floor(width - od - 2)),
    x: Math.max(0, Math.floor(length / 2 - b.spanX / 2 - od / 2 - 1)),
    y: Math.max(0, Math.floor(width / 2 - b.spanY / 2 - od / 2 - 1)),
  };
}

/** Осі стійок однієї плати (x, y від центру кейса); 2 — по діагоналі. */
export function boardPositions(b: Board): [number, number][] {
  const x = b.spanX / 2;
  const y = b.spanY / 2;
  if (b.count === 2) return [[b.x - x, b.y - y], [b.x + x, b.y + y]];
  return [[b.x - x, b.y - y], [b.x + x, b.y - y], [b.x + x, b.y + y], [b.x - x, b.y + y]];
}

/** Осі всіх стійок усіх плат із діаметром стійки. */
export function standoffPositions(p: CaseParams): { x: number; y: number; od: number }[] {
  return p.standoffs.boards.flatMap((b) => {
    const od = standoffDiameter(b.size, b.hole);
    return boardPositions(b).map(([x, y]) => ({ x, y, od }));
  });
}

/** Нова плата для «+ Додати плату»: M3, 4 стійки 40 × 30, по черзі ліворуч / праворуч від центру. */
export function newBoard(p: CaseParams): Board {
  const n = p.standoffs.boards.length;
  return { size: "M3", hole: "self", height: 6, spanX: 40, spanY: 30, count: 4, x: Math.round(p.length * (n % 2 ? 0.25 : -0.25)), y: 0 };
}

/**
 * Ширина вушка: не вужча за 14 мм і отвір + 10; між косинками (завтовшки
 * як стінка, 1,6…3 мм) має вміститися голівка гвинта з запасом.
 */
function earWidthFor(size: ScrewSize, wall: number): number {
  const gusset = Math.max(1.6, Math.min(3, wall));
  return Math.max(14, SCREW_HOLE[size] + 10, SCREW_HEAD[size] + 2 * gusset + 1);
}

/**
 * Межі відстані між вушками на одній стороні: не ближче, ніж ширина вушка
 * + 2 мм (інакше зливаються), і не далі, ніж до заокруглення кутів кейса.
 */
export function screwSpanLimits(size: ScrewSize, width: number, wall: number, radius: number): { min: number; max: number } {
  const ew = earWidthFor(size, wall);
  const min = Math.ceil(ew + 2);
  const max = Math.floor(width + 2 * wall - ew - 2 * radius);
  return { min, max: Math.max(min, max) };
}

/** Довга сторона (задня / передня, ±y)? */
export const isLongSide = (side: WallSide): boolean => side === "back" || side === "front";

export const wallSide = (long: boolean, sign: number): WallSide => (long ? (sign > 0 ? "front" : "back") : sign > 0 ? "left" : "right");

/**
 * Осі вушок уздовж сторони (від її середини): 1 — по центру, 2 — на
 * відстані spanShort / spanLong у межах сторони; 0 або вимкнено — порожньо.
 */
export function screwAlong(p: CaseParams, side: WallSide, wall: number): number[] {
  const n = p.screws.enabled ? p.screws[side] : 0;
  if (n === 0) return [];
  if (n === 1) return [0];
  const long = isLongSide(side);
  const lim = screwSpanLimits(p.screws.size, long ? p.length : p.width, wall, VARIANTS[p.type].radius);
  const s = clamp(long ? p.screws.spanLong : p.screws.spanShort, lim.min, lim.max);
  return [-s / 2, s / 2];
}

/** Чи є вушка на стороні. */
export const hasEars = (p: CaseParams, side: WallSide): boolean => p.screws.enabled && p.screws[side] > 0;

/** Мінімальний виліт вушка: отвір + 2 × 3 мм матеріалу. */
export function earMin(size: ScrewSize): number {
  return Math.max(EAR.min, Math.ceil(SCREW_HOLE[size] + 6));
}

/** Стійки під плату: попередження для кожної плати (магніти, отвори в дні, перетини плат). */
export function checkStandoffs(p: CaseParams, warnings: Warnings): string[][] {
  const boardWarnings: string[][] = p.standoffs.boards.map(() => []);
  if (p.standoffs.enabled) {
    const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
    const signs = magnetCorners(p);
    const ps = p.magnets.diameter + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
    p.standoffs.boards.forEach((b, i) => {
      const od = standoffDiameter(b.size, b.hole);
      const pos = boardPositions(b);
      // Правило 7: стійки не заходять на кутові гнізда магнітів.
      if (p.magnets.enabled && p.lid.type !== "none") {
        const hit = pos.some(([x, y]) =>
          signs.some(([sx, sy]) => Math.sign(x) === sx && Math.sign(y) === sy && p.length / 2 - Math.abs(x) - od / 2 < ps && p.width / 2 - Math.abs(y) - od / 2 < ps),
        );
        if (hit) boardWarnings[i].push("Стійки заходять на кутові гнізда магнітів — зсуньте плату або зменште відстань.");
      }
      if (p.floorMounts.enabled) {
        const fr = floorHeadDiameter(p.floorMounts.screw, p.floorMounts.head) / 2 + FLOOR_BOSS;
        const hit = pos.some(([sx, sy]) => floorMountPositions(p).some(([fx, fy]) => Math.hypot(sx - fx, sy - fy) < od / 2 + fr));
        if (hit) boardWarnings[i].push("Стійки налазять на отвори в дні — зсуньте плату або змініть відстань між отворами.");
      }
      const bb = { x0: b.x - b.spanX / 2 - od / 2, x1: b.x + b.spanX / 2 + od / 2, y0: b.y - b.spanY / 2 - od / 2, y1: b.y + b.spanY / 2 + od / 2 };
      boxes.forEach((q, j) => {
        if (bb.x0 < q.x1 && bb.x1 > q.x0 && bb.y0 < q.y1 && bb.y1 > q.y0) boardWarnings[i].push(`Перетинається з платою ${j + 1} — зсуньте одну з них.`);
      });
      boxes.push(bb);
    });
    // Плата з конфліктом не будується, доки його не усунуто.
    for (const ws of boardWarnings) if (ws.length) ws.push("Стійки плати не показано, доки це не виправлено.");
    for (const [i, ws] of boardWarnings.entries()) for (const w of ws) warnings.standoffs.push(p.standoffs.boards.length > 1 ? `Плата ${i + 1}: ${w}` : w);
  }
  return boardWarnings;
}

/** Отвори в дні: під виступами магнітів у кутах. */
export function checkFloorMounts(p: CaseParams, warnings: Warnings): void {
  if (p.floorMounts.enabled && p.magnets.enabled && p.floorMounts.count === 4) {
    const fm = p.floorMounts;
    const pillar = p.magnets.diameter + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
    const reach = pillar + floorHeadDiameter(fm.screw, fm.head) / 2;
    if (p.length / 2 - fm.spanX / 2 < reach && p.width / 2 - fm.spanY / 2 < reach) {
      warnings.floorMounts.push("Отвори в кутах під виступами магнітів — викрутка не пройде. Зменште відстань X × Y або оберіть 2 отвори по осі.");
    }
  }
}

/** Вушка зовнішнього кріплення: розміри косинок і вушка, межі відстані, попередження. */
export function earsStep(p: CaseParams, b: Base, warnings: Warnings) {
  const { v, hinged, wall } = b;
  const gussetThickness = Math.max(1.6, Math.min(3, wall));
  const earWidth = earWidthFor(p.screws.size, wall);
  const spanLim = screwSpanLimits(p.screws.size, p.width, wall, v.radius);
  const spanLimLong = screwSpanLimits(p.screws.size, p.length, wall, v.radius);
  if (p.screws.enabled) {
    if (WALL_SIDES.every((sd) => p.screws[sd] === 0)) warnings.screws.push("Не вибрано жодної сторони — вушок немає.");
    if ((p.screws.left === 2 || p.screws.right === 2) && spanLim.max <= spanLim.min) {
      warnings.screws.push("Два вушка на короткій стороні не вміщаються — для такої ширини краще по 1.");
    }
    if ((p.screws.back === 2 || p.screws.front === 2) && spanLimLong.max <= spanLimLong.min) {
      warnings.screws.push("Два вушка на довгій стороні не вміщаються — краще по 1.");
    }
    if (hinged && hasEars(p, "back")) {
      warnings.screws.push("Ззаду — завіси кришки; вушка на задній стороні можуть їх зачепити.");
    }
    if (p.cutout.enabled) {
      const cs = p.cutout.side === "long" ? (["front", "back"] as const) : (["right", "left"] as const);
      const hit = cs.slice(0, p.cutout.count).some((sd) => p.screws[sd] === 1);
      if (hit) warnings.screws.push("Вушко по центру сторони під вирізом для доступу — косинки зайдуть у виріз.");
    }
  }
  return { gussetThickness, earWidth, spanLim, spanLimLong };
}
