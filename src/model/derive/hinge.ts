/** Завіси кришки. */
import { type CaseParams, FIN, finLongAt, HINGE_COUNTS, HINGE_CRADLE, HINGE_GAP, HINGE_HARDWARE, HINGE_RING, HINGE_SLOT, RUGGED, VARIANTS } from "../schema.js";
import { type Base } from "./base.js";
import { type Warnings } from "./types.js";
import { round2 } from "./util.js";

export interface HingeLayout {
  /** Друковані (вісь-стрижень + кліпса) чи з болтами. */
  printed: boolean;
  /** Захищений: вушка кришки по парі ребер, кулачок корпусу між ними (RUGGED). */
  fin: boolean;
  /** Радіус втулок корпусу (з болтами — усіх втулок). */
  knuckle: number;
  /** Радіус втулки кришки (друковані — кліпси, менший за корпусні). */
  lidKnuckle: number;
  /** Зазор між втулками (уздовж осі й радіальний). */
  gap: number;
  /** Друковані: Ø осі-стрижня й ширина прорізу кліпси. */
  axle: number;
  slot: number;
  /** Вісь завіс: y (за задньою стінкою) і z (площина стику). */
  axisY: number;
  axisZ: number;
  /** Центри завіс уздовж x. */
  xs: number[];
  /** Скільки вміщається (для вибору кількості), фактична відстань між осями й чи її обмежено. */
  fit: number;
  pitch: number;
  clamped: boolean;
  width: number;
  /** Довжина одного з трьох сегментів (корпус | кришка | корпус). */
  segment: number;
  hole: number;
  head: number;
  headH: number;
  nut: number;
  /** Глибина гнізда гайки (кінець болта — урівень із гайкою). */
  nutDepth: number;
  /** Стандартна довжина болта. */
  boltLength: number;
}

/** Стандартні довжини болтів, мм. */
export const BOLT_LENGTHS = [8, 10, 12, 14, 16, 20, 25, 30, 35, 40];

/** Радіуси втулок завіс: корпусних і кришки. */
export function hingeRadii(p: CaseParams): { body: number; lid: number; gap: number } {
  if (p.lid.type === "hingePrinted") {
    const g = p.lid.hingeGap;
    const lid = round2(p.lid.hingeAxle / 2 + g + HINGE_RING);
    return { body: round2(lid + g + HINGE_CRADLE), lid, gap: g };
  }
  const hw = HINGE_HARDWARE[p.lid.hingeBolt];
  const nutCirc = (hw.nut + 0.3) / Math.sqrt(3); // описане коло шестигранного гнізда
  const r = round2(Math.max(hw.hole / 2 + 2, hw.head / 2 + 0.15 + 1.2, nutCirc + 1.2));
  return { body: r, lid: r, gap: HINGE_GAP };
}

/**
 * Завіси: 2 на задній довгій стороні (−y), по 3 втулки на спільній осі
 * (крайні — корпус, середня — кришка). Вісь — за задньою стінкою на рівні
 * стику, щоб кришка відкривалася без зачеплень. З болтами — болт наскрізь;
 * друковані — корпусні втулки з'єднані стрижнем-віссю, на який
 * защіпається кліпса кришки.
 */
function hingeLayout(p: CaseParams, shellWidth: number, seamZ: number): HingeLayout {
  // Посилений: вісь ще й за ребрами жорсткості (інакше втулка кришки їх зачепить).
  const ribs = VARIANTS[p.type].out;
  const printed = p.lid.type === "hingePrinted";
  const hw = HINGE_HARDWARE[p.lid.hingeBolt];
  const wH = p.lid.hingeWidth;
  const { body: knuckle, lid: lidKnuckle, gap } = hingeRadii(p);
  const segment = round2((wH - 2 * gap) / 3);
  const x = Math.min(p.length / 4, p.length / 2 - wH / 2 - 5);
  // Болт від дна втопленої головки до зовнішнього торця — найбільший стандартний,
  // що вміщається; гніздо гайки на різницю глибше.
  const need = wH - hw.headH;
  const boltLength = [...BOLT_LENGTHS].reverse().find((l) => l <= need) ?? BOLT_LENGTHS[0];
  const nutDepth = round2(Math.min(segment - 1, hw.nutH + 0.2 + (need - boltLength)));
  // Захищений: завіси — на задніх парах ребер (одна по центру, якщо пари не
  // вміщаються); гвинт крізь обидва вушка й кулачок, у різьбу у вушках.
  if (VARIANTS[p.type].band && !printed) {
    const c = finLongAt(p.length);
    const span = FIN.pair + FIN.t;
    const fits = c + span / 2 <= p.length / 2 - 1;
    const row = hingeRow(p, fits ? c : 0, p.length / 2 - 1 - span / 2, span);
    return {
      printed,
      fin: true,
      knuckle: RUGGED.R,
      lidKnuckle: RUGGED.R,
      gap: RUGGED.kGap,
      axle: 0,
      slot: 0,
      axisY: -round2(shellWidth / 2 + ribs + RUGGED.pivot),
      axisZ: seamZ,
      ...row,
      width: span,
      segment: FIN.t,
      hole: hw.hole,
      head: hw.head,
      headH: hw.headH,
      nut: hw.nut,
      nutDepth: 0,
      boltLength: [...BOLT_LENGTHS].reverse().find((l) => l <= span) ?? BOLT_LENGTHS[0],
    };
  }
  const row = printed ? { xs: x < wH / 2 + 2 ? [0] : [-round2(x), round2(x)], fit: 2, pitch: 0, clamped: false } : hingeRow(p, x < wH / 2 + 2 ? 0 : x, p.length / 2 - wH / 2 - 5, wH);
  return {
    printed,
    fin: false,
    knuckle,
    lidKnuckle,
    gap,
    axle: printed ? p.lid.hingeAxle : 0,
    slot: printed ? round2(p.lid.hingeAxle * HINGE_SLOT) : 0,
    axisY: -round2(shellWidth / 2 + ribs + knuckle + gap),
    axisZ: seamZ,
    ...row,
    width: wH,
    segment,
    hole: hw.hole,
    head: hw.head,
    headH: hw.headH,
    nut: hw.nut,
    nutDepth,
    boltLength,
  };
}

/**
 * Ряд завіс з болтами на задній стінці, симетрично від середини: кількість
 * hingeCount (не більше, ніж вміщається), відстань між осями hingePitch
 * (0 — рівномірно: крайні — там, де дві за замовчуванням (auto), решта
 * рівно між ними). Сусідні не ближче за ширину завіси + 2 мм, крайня — не
 * далі за max від середини.
 */
function hingeRow(p: CaseParams, auto: number, max: number, width: number): { xs: number[]; fit: number; pitch: number; clamped: boolean } {
  const min = round2(width + 2);
  let fit = 1;
  for (const n of HINGE_COUNTS) if (n > 1 && ((n - 1) * min) / 2 <= max) fit = n;
  // Дві «за замовчуванням» не вміщаються (auto = 0) — одна по центру.
  const n = auto > 0 ? Math.min(p.lid.hingeCount, fit) : 1;
  if (n === 1) return { xs: [0], fit: auto > 0 ? fit : 1, pitch: 0, clamped: false };
  const most = round2((2 * max) / (n - 1));
  // Рівномірно (до 0,5 мм — без позицій на кшталт 49,99).
  let pitch = Math.max(Math.round(((2 * auto) / (n - 1)) * 2) / 2, min);
  let clamped = false;
  if (p.lid.hingePitch > 0) {
    pitch = Math.min(Math.max(p.lid.hingePitch, min), most);
    clamped = pitch !== p.lid.hingePitch;
  }
  pitch = Math.min(pitch, most);
  return { xs: Array.from({ length: n }, (_, i) => round2((i - (n - 1) / 2) * pitch)), fit, pitch, clamped };
}

/** Завіси: розкладка, виступ за задню стінку, попередження. */
export function hingeStep(p: CaseParams, b: Base, warnings: Warnings): HingeLayout | null {
  const { hinged, shell, lidHeight, outer } = b;
  const hinge = hinged ? hingeLayout(p, shell.width, round2(shell.height - lidHeight)) : null;
  // Завіси виступають за задню стінку (і ребра) на діаметр втулки + зазор.
  if (hinge) outer.width = round2(outer.width + (hinge.fin ? RUGGED.pivot + RUGGED.R : 2 * hinge.knuckle + hinge.gap));
  if (hinge && hinge.axisZ < hinge.knuckle) {
    warnings.lid.push("Кейс низький для завіс — втулки корпусу обрізано по столу. Збільште висоту або зменште вісь.");
  }
  if (hinge && lidHeight < hinge.lidKnuckle) {
    warnings.lid.push("Кришка нижча за втулку завіси — втулку обрізано по стелі. Збільште висоту кейса.");
  }
  if (hinge && p.handHoles.enabled && p.handHoles.side === "long") {
    warnings.handHoles.push("На задній довгій стороні — завіси кришки; отвір для рук там може їх зачепити. Краще короткі сторони.");
  }
  return hinge;
}
