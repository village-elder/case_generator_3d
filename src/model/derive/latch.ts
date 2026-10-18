/** Защіпки: сторони, кількість і відстань, розміри для обох типів. */
import { type CaseParams, FIN, finLongAt, HINGE_GAP, HINGE_HARDWARE, LATCH_AXLE_DROP, LATCH_CATCH_BASE, LATCH_CATCH_H, LATCH_CLEAR, LATCH_CLIP_MAX, LATCH_LIP_H, LATCH_PER, LATCH_PLATE, LATCH_SIDE_LABEL, type LatchScrew, RUGGED, VARIANTS, type WallSide, isHinged } from "../schema.js";
import { type Base } from "./base.js";
import { BOLT_LENGTHS } from "./hinge.js";
import { isLongSide, screwAlong, wallSide } from "./mounts.js";
import { type Warnings } from "./types.js";
import { formatMm, round2 } from "./util.js";

export interface LatchInstance {
  /** Зовнішня нормаль стінки (+y — спереду, ±x — з боків). */
  n: [number, number];
  /** Відстань від центру до зовнішньої площини (з ребрами). */
  wall: number;
  /** Зсув центру защіпки вздовж стінки (у локальній системі — x). */
  at: number;
}

/** Сторона защіпок: скільки поставлено (n), скільки вміщається (fit), відстань між осями сусідніх (gap; clamped — задану обмежено). */
export interface LatchSide {
  side: WallSide;
  n: number;
  fit: number;
  gap: number;
  clamped: boolean;
}

export interface LatchLayout {
  /** З гачком: відстань між осями вушок пари (ширина защіпки + зазори + ребро). */
  pair?: number;
  /** Усього защіпок (усі сторони). */
  count: number;
  sides: LatchSide[];
  /** Задню сторону пропущено: там завіси. */
  backSkipped: boolean;
  /** Захищений: вушка корпусу й кришки по парі ребер, защіпка між ними (RUGGED). */
  fin: boolean;
  /** Гвинт-вісь і чи в гайку (інакше — у різьбу в пластику дальнього вушка). */
  screw: LatchScrew;
  withNut: boolean;
  width: number;
  /** Радіус втулки защіпки й вушок. */
  knuckle: number;
  hole: number;
  head: number;
  headH: number;
  nut: number;
  nutDepth: number;
  screwLength: number;
  /** Товщина вушка вздовж осі й осьовий зазор. */
  ear: number;
  gap: number;
  plate: number;
  /** Відступ пластини від стінки (з ребрами) і вісь від стінки. */
  stand: number;
  axleOut: number;
  /** Висоти: вісь, зачеп кришки (низ / верх біля пластини), верх защіпки. */
  axleZ: number;
  catchBase: number;
  catchTop: number;
  top: number;
  /** Від стінки до найдальшої точки защіпки. */
  reach: number;
  instances: LatchInstance[];
}

/** Зовнішня нормаль стінки сторони. */
const sideNormal = (side: WallSide): [number, number] =>
  side === "front" ? [0, 1] : side === "back" ? [0, -1] : side === "left" ? [1, 0] : [-1, 0];

/**
 * Защіпки по сторонах: на кожну — до per штук рівномірно (центри на
 * len·(i+1)/(n+1)), але не більше, ніж вміщається: між сусідніми — ≥ 10 мм,
 * від заокруглення кута — ≥ 10 мм. З гачком по 2 на довгій — на парах ребер
 * (±FIN.longAt · довжина). Ззаду при завісах — не ставимо.
 */
function latchPlacement(p: CaseParams, shellLength: number, shellWidth: number, span: number, clip: boolean): { sides: LatchSide[]; instances: LatchInstance[]; backSkipped: boolean } {
  const out = VARIANTS[p.type].out;
  const R = VARIANTS[p.type].radius;
  const hinged = isHinged(p.lid.type);
  const backSkipped = hinged && p.latch.sides.back;
  // Порядок як у панелі: перед, зад, ліво, право.
  const order: WallSide[] = ["front", "back", "left", "right"];
  let chosen = order.filter((sd) => p.latch.sides[sd] && !(hinged && sd === "back"));
  if (!chosen.length) chosen = ["front"];
  const sides: LatchSide[] = [];
  const instances: LatchInstance[] = [];
  for (const side of chosen) {
    const long = isLongSide(side);
    const half = (long ? shellLength : shellWidth) / 2;
    const at = (n: number): number[] =>
      clip && long && n === 2 ? [-finLongAt(p.length), finLongAt(p.length)] : Array.from({ length: n }, (_, i) => round2(-half + (2 * half * (i + 1)) / (n + 1)));
    const ok = (xs: number[]) =>
      xs.every((x) => Math.abs(x) + span / 2 <= half - R - 10) && xs.every((x, i) => i === 0 || x - xs[i - 1] >= span + 10);
    let fit = 1;
    for (const n of LATCH_PER) if (n > 1 && ok(at(n))) fit = n;
    const n = Math.min(long ? p.latch.perLong : p.latch.perShort, fit);
    // Відстань між осями сусідніх, задана вручну (0 — рівномірно): симетрично
    // від середини сторони, не ближче, ніж торкаються вушка, і крайня — не на
    // заокругленні кута.
    const want = long ? p.latch.gapLong : p.latch.gapShort;
    let xs = at(n);
    let gap = n > 1 ? round2(xs[1] - xs[0]) : 0;
    let clamped = false;
    if (n > 1 && want > 0) {
      const max = round2((2 * (half - R - 10 - span / 2)) / (n - 1));
      const min = round2(span + 2);
      gap = Math.min(Math.max(want, min), max);
      clamped = gap !== want;
      xs = Array.from({ length: n }, (_, i) => round2((i - (n - 1) / 2) * gap));
    }
    sides.push({ side, n, fit, gap, clamped });
    const wall = round2((long ? shellWidth : shellLength) / 2 + out);
    for (const x of xs) instances.push({ n: sideNormal(side), wall, at: x });
  }
  return { sides, instances, backSkipped };
}

/**
 * Замок-защіпка: на корпусі — два вушка з горизонтальною віссю під стиком,
 * між ними — защіпка (втулка, пластина, губа вгорі, язичок під палець).
 * Губа заходить на зачеп кришки; верх зачепу — дуга з центром на осі, тож
 * кришка, що тягне вгору, не повертає защіпку (сила йде через вісь).
 */
/**
 * Гвинт осі защіпки з гачком: від зовнішньої грані ближнього вушка крізь
 * проріз у дальнє (вушка — FIN.t). Найдовший стандартний, що не виходить за
 * дальнє вушко; якщо він заходить у дальнє вушко менше ніж на половину його
 * товщини — наступний розмір (трохи виступить, зате триматиме).
 */
function clipScrewLength(span: number): number {
  const fit = [...BOLT_LENGTHS].reverse().find((l) => l <= span) ?? BOLT_LENGTHS[0];
  if (fit - (span - FIN.t) >= FIN.t / 2) return fit;
  return BOLT_LENGTHS.find((l) => l > fit) ?? fit;
}

function latchLayout(p: CaseParams, shellLength: number, shellWidth: number, seamZ: number): LatchLayout {
  const ribs = VARIANTS[p.type].out;
  const hw = HINGE_HARDWARE[p.latch.screw];
  const knuckle = round2(hw.hole / 2 + 2);
  const plate = LATCH_PLATE;
  const stand = round2(Math.max(2.4, knuckle - plate / 2 + 0.4));
  const ear = round2(Math.max(hw.headH, hw.nutH + 0.2) + 1.5);
  const gap = HINGE_GAP;
  const span = p.latch.width + 2 * gap + 2 * ear;
  const need = span - hw.headH;
  const screwLength = [...BOLT_LENGTHS].reverse().find((l) => l <= need) ?? BOLT_LENGTHS[0];
  const nutDepth = round2(Math.min(ear - 1, hw.nutH + 0.2 + (need - screwLength)));
  const catchBase = round2(seamZ + LATCH_CATCH_BASE);
  const catchTop = round2(catchBase + LATCH_CATCH_H);
  // Захищений: вушка — продовження пар ребер; 2 спереду — на передніх парах,
  // 1 — по центру (або по одній на коротких сторонах). Защіпка між вушками
  // пари, вісь на корпусі й гвинт-зачіп на кришці — M3 × 20 у різьбу у вушках.
  if (p.latch.style === "clip") {
    // Ширина — самої защіпки; вушка обабіч із зазором 0,5 мм (ширина 13 — вушка рівно на ребрах, крок 17). Гвинт (до 40 мм)
    // має пройти ближнє вушко й зайти в дальнє — тож ширина не більша за LATCH_CLIP_MAX.
    const lw = Math.min(p.latch.width, LATCH_CLIP_MAX);
    const gapW = round2(lw + 1);
    const pair = round2(gapW + FIN.t);
    const span = pair + FIN.t;
    const pl = latchPlacement(p, shellLength, shellWidth, span, true);
    return {
      count: pl.instances.length,
      sides: pl.sides,
      backSkipped: pl.backSkipped,
      fin: true,
      pair,
      screw: "M3",
      withNut: false,
      width: gapW,
      knuckle: 4,
      hole: HINGE_HARDWARE.M3.hole,
      head: HINGE_HARDWARE.M3.head,
      headH: HINGE_HARDWARE.M3.headH,
      nut: HINGE_HARDWARE.M3.nut,
      nutDepth: 0,
      screwLength: clipScrewLength(span),
      ear: FIN.t,
      gap: 0,
      plate: 0,
      stand: 0,
      // Вісь — у вушках кришки (защіпка рухається з кришкою), зачіп — у корпусі.
      axleOut: RUGGED.lPivot,
      axleZ: round2(seamZ + RUGGED.lAxle),
      catchBase: round2(seamZ - RUGGED.lAxle - 3),
      catchTop: round2(seamZ - RUGGED.lAxle + 3),
      top: round2(seamZ + RUGGED.lAxle + 4),
      reach: 2 * RUGGED.lPivot,
      instances: pl.instances,
    };
  }
  const pl = latchPlacement(p, shellLength, shellWidth, p.latch.width + 2 * gap + 2 * ear, false);
  return {
    count: pl.instances.length,
    sides: pl.sides,
    backSkipped: pl.backSkipped,
    fin: false,
    screw: p.latch.screw,
    withNut: p.latch.nut,
    width: p.latch.width,
    knuckle,
    hole: hw.hole,
    head: hw.head,
    headH: hw.headH,
    nut: hw.nut,
    nutDepth,
    screwLength,
    ear,
    gap,
    plate,
    stand,
    axleOut: round2(stand + plate / 2),
    axleZ: round2(seamZ - LATCH_AXLE_DROP),
    catchBase,
    catchTop,
    top: round2(catchTop + LATCH_CLEAR + LATCH_LIP_H),
    reach: round2(Math.max(stand + plate + 2.5, stand + plate / 2 + knuckle)),
    instances: pl.instances,
  };
}

/** Защіпки: розкладка, виступ за стінки, попередження. */
export function latchStep(p: CaseParams, b: Base, warnings: Warnings, earWidth: number): LatchLayout | null {
  const { v, wall, shell, lidHeight, seamZ, outer, ribs } = b;
  const latch = p.latch.enabled ? latchLayout(p, shell.length, shell.width, seamZ) : null;
  if (latch) {
    const on = (sd: WallSide) => latch.sides.some((q) => q.side === sd);
    const nLong = Number(on("front")) + Number(on("back"));
    const nShort = Number(on("left")) + Number(on("right"));
    if (nLong) outer.width = round2(outer.width + nLong * latch.reach);
    if (nShort) outer.length = round2(Math.max(outer.length, shell.length + 2 * ribs + nShort * latch.reach));
    const hwAll = latch.width / 2 + latch.gap + latch.ear;
    // З гачком нижче стику — зачіп у вушках корпусу; відкидна — вісь.
    const bottom = latch.fin ? latch.catchBase : latch.axleZ - latch.knuckle;
    if (bottom < 0) warnings.latch.push("Кейс низький для защіпки — вушка обрізано по столу. Збільште висоту.");
    if (lidHeight < latch.top - seamZ + 0.3) warnings.latch.push("Кришка низька для зачепу — губа защіпки виходить вище кришки. Збільште висоту кейса.");
    if (latch.backSkipped) warnings.latch.push("Ззаду завіси — защіпку на задній стороні не ставимо.");
    if (latch.fin && p.latch.width > LATCH_CLIP_MAX) warnings.latch.push(`Защіпка з гачком — не ширша за ${LATCH_CLIP_MAX} мм (гвинт M3 × 40 має дістати дальнє вушко); узято ${LATCH_CLIP_MAX} мм.`);
    // Кількість — окремо для довгих і коротких сторін (артборд 03).
    for (const long of [true, false]) {
      const q = latch.sides.find((x) => isLongSide(x.side) === long);
      const want = long ? p.latch.perLong : p.latch.perShort;
      if (q?.clamped) warnings.latch.push(`Сторони «${long ? "перед і зад" : "ліво і право"}»: відстань між защіпками обмежено до ${formatMm(q.gap)} мм — ${q.gap > (long ? p.latch.gapLong : p.latch.gapShort) ? "ближче торкаються вушка" : "далі крайня заходить на заокруглення кута"}.`);
      if (q && q.fit < want) warnings.latch.push(`Сторони «${long ? "перед і зад" : "ліво і право"}»: при ширині ${formatMm(Math.min(p.latch.width, latch.fin ? LATCH_CLIP_MAX : p.latch.width))} мм вміщається ${q.fit} шт — кількість обмежено до ${q.fit}.`);
    }
    if (p.handHoles.enabled && (p.handHoles.side === "long" ? nLong : nShort)) {
      warnings.latch.push("На тій самій стороні — отвори для рук; защіпка може їх перекрити.");
    }
    // Виріз по центру сторони (з одним — лише на стороні «+»).
    if (p.cutout.enabled) {
      const cs = p.cutout.side === "long" ? (["front", "back"] as const) : (["left", "right"] as const);
      if (cs.slice(0, p.cutout.count).some((sd) => on(sd))) warnings.latch.push("Защіпка потрапляє у виріз для доступу на тій самій стороні. Перенесіть виріз або защіпку.");
    }
    // Защіпки й вушка на одній стороні — косинки зачеплять вушка защіпки.
    for (const inst of latch.instances) {
      const side = wallSide(inst.n[0] === 0, inst.n[0] === 0 ? inst.n[1] : inst.n[0]);
      const ys = screwAlong(p, side, wall);
      if ([inst.at, -inst.at].some((a) => ys.some((y) => Math.abs(y - a) < hwAll + earWidth / 2 + v.radius))) {
        warnings.latch.push("Защіпка над вушком зовнішнього кріплення — косинки її зачеплять. Змініть сторону чи відстань між вушками.");
        break;
      }
    }
    for (const q of latch.sides) {
      const len = isLongSide(q.side) ? shell.length : shell.width;
      if (len < 2 * hwAll + 2 * v.radius + 20) {
        warnings.latch.push(`Сторона «${LATCH_SIDE_LABEL[q.side]}» закоротка для защіпки такої ширини.`);
        break;
      }
    }
  }
  return latch;
}
