/** Бічні ручки: межі параметрів і розкладка. */
import { type CaseParams, handleHardware, WALL_SIDES, type WallSide, HINGE_HARDWARE, TAP_HOLE, SIDE_FOLD, type SideFoldEars, sideFoldSpec, SIDE_HANDLE, SIDE_HANDLE_OFFSET, SIDE_HANDLE_POST, SIDE_HANDLE_REACH, SIDE_HANDLE_REACH_FIXED_MAX, SIDE_HANDLE_THICKNESS, SIDE_HANDLE_WIDTH, VARIANTS } from "../schema.js";
import { type Base } from "./base.js";
import { BOLT_LENGTHS, type HingeLayout } from "./hinge.js";
import { type LatchLayout } from "./latch.js";
import { isLongSide, screwAlong } from "./mounts.js";
import { type Derived, type Warnings } from "./types.js";
import { formatMm, round2 } from "./util.js";

/** Бічна ручка: не ширша за внутрішній розмір стінки − 10 мм (wall — найкоротша з вибраних стінок). */
export function sideHandleWidthMax(wall: number): number {
  return Math.max(SIDE_HANDLE_WIDTH.min, Math.min(SIDE_HANDLE_WIDTH.max, wall - 10));
}

/** Вибрані стінки бічних ручок (у сталому порядку). */
const sideHandleWalls = (sides: Record<WallSide, boolean>): WallSide[] => WALL_SIDES.filter((sd) => sides[sd]);

/** Внутрішній розмір найкоротшої з вибраних стінок: довгі (перед / зад) — довжина, короткі — ширина. */
export function sideHandleWallSpan(p: Pick<CaseParams, "length" | "width">, sides: Record<WallSide, boolean>): number {
  return Math.min(...sideHandleWalls(sides).map((sd) => (isLongSide(sd) ? p.length : p.width)));
}

type SideHandles = CaseParams["sideHandles"];

/** Найменша ширина ніжки: статичній — під утоплену головку гвинта зі стінками cbWall; складній — SIDE_HANDLE_POST.min. */
export function sideLegMin(type: SideHandles["type"], screw: SideHandles["screw"]): number {
  if (type === "fold") return SIDE_HANDLE_POST.min;
  return Math.max(SIDE_HANDLE_POST.min, Math.ceil(HINGE_HARDWARE[screw].head + 0.6 + 2 * SIDE_HANDLE.cbWall));
}

/**
 * Ширина ніжок і хвату бічної ручки: задані (ніжки — не вужчі за мінімум)
 * або, якщо 0, — за типом (статична — SIDE_HANDLE, складна — sideFoldSpec).
 */
export function sideLegGrip(sh: Pick<SideHandles, "type" | "screw" | "ears" | "post" | "bar">): { leg: number; grip: number } {
  const post = sh.post ? Math.max(sh.post, sideLegMin(sh.type, sh.screw)) : 0;
  if (sh.type !== "fold") return { leg: post || SIDE_HANDLE.leg, grip: sh.bar || SIDE_HANDLE.grip };
  const F = sideFoldSpec(sh.ears, SIDE_FOLD.T, post, sh.bar);
  return { leg: F.post, grip: F.bar };
}

/** Складна: дужка між двома вушками-шарнірами має вмістити ноги-кулачки й хват. */
function sideFoldMinWidth(ears: SideFoldEars, post = 0): number {
  const F = sideFoldSpec(ears, SIDE_FOLD.T, post);
  return Math.ceil(2 * F.post + 16 + 2 * (F.seg + F.gap) - 1e-9);
}

/**
 * Найменша ширина бічної ручки: складна — від sideFoldMinWidth; статична —
 * дві ніжки й проміжок між ними від 16 мм (якщо кейс дозволяє).
 */
export function sideHandleWidthMin(type: SideHandles["type"], width: number, ears: SideFoldEars = "wide", leg = 0): number {
  const min = type === "fold" ? sideFoldMinWidth(ears, leg) : Math.max(SIDE_HANDLE_WIDTH.min, 2 * (leg || SIDE_HANDLE.leg) + 16);
  return Math.min(min, sideHandleWidthMax(width));
}

/**
 * Найменша товщина бічної ручки: складна — SIDE_HANDLE_THICKNESS.min;
 * статична — щоб утоплена головка гвинта мала стінки cbWall.
 */
export function sideHandleThickMin(type: CaseParams["sideHandles"]["type"], screw: CaseParams["sideHandles"]["screw"]): number {
  if (type === "fold") return SIDE_HANDLE_THICKNESS.min;
  const hw = HINGE_HARDWARE[screw];
  return Math.min(SIDE_HANDLE_THICKNESS.max, Math.max(SIDE_HANDLE.thickMin, Math.ceil((hw.head + 0.6 + 2 * SIDE_HANDLE.cbWall) * 2) / 2));
}

/**
 * Складна дужка завтовшки T: вушко-шарнір (knuckle), вісь від стінки (axisX), скіс
 * внутрішніх вушок униз від осі (drop) і найкоротше плече дужки (armMin) —
 * складена, вона має пройти під скосом і лишити місце хвату.
 */
function foldDims(type: CaseParams["type"], screw: SideHandles["screw"], T: number, bar: number) {
  const F = { ...SIDE_FOLD, T, bar };
  const hw = HINGE_HARDWARE[screw];
  const nutR = (hw.nut + 0.3) / Math.sqrt(3);
  const knuckle = round2(Math.max(F.T / 2, hw.hole / 2 + 2, hw.head / 2 + 0.15 + 1.2, nutR + 1.2));
  const axisX = round2(VARIANTS[type].out + F.gap + F.T / 2);
  const drop = round2(axisX + knuckle * Math.SQRT2);
  const armMin = F.bar + drop + 1;
  return { knuckle, axisX, drop, armMin };
}

/**
 * Виліт бічної ручки від стінки: статична — 15…30; складна (виліт розкладеної
 * дужки) — від найкоротшої дужки, що складається, до SIDE_HANDLE_REACH.max.
 */
export function sideHandleReachLimits(type: CaseParams["type"], sh: Pick<SideHandles, "type" | "screw" | "thickness" | "ears" | "post" | "bar">): { min: number; max: number } {
  if (sh.type !== "fold") return { min: SIDE_HANDLE_REACH.min, max: SIDE_HANDLE_REACH_FIXED_MAX };
  const f = foldDims(type, sh.screw, sh.thickness, sideLegGrip(sh).grip);
  return { min: Math.min(SIDE_HANDLE_REACH.max, Math.ceil(f.axisX + f.armMin - 1e-9)), max: SIDE_HANDLE_REACH.max };
}

/** Відступ бічної ручки від верху: до 60 % (висота − 12 мм). */
export function sideHandleOffsetMax(height: number): number {
  return Math.max(SIDE_HANDLE_OFFSET.min, Math.min(SIDE_HANDLE_OFFSET.max, Math.round((height - 12) * 0.6)));
}

export interface SideHandleLayout {
  fold: boolean;
  /** Складна: вушка вздовж осі — товщина, зазор до кулачка, ширина кулачка (ноги дужки). */
  seg: number;
  gap: number;
  post: number;
  /** Складна: товщина дужки. */
  T: number;
  /** Ширина ніжок (статична — уздовж стінки; складна — = post) і хвату. */
  leg: number;
  grip: number;
  /** Тонкі вушка (як у завіс захищеного): головка болта ззовні, різьба в обох вушках. */
  thin: boolean;
  /** Болт у гайку (складні — лише звичайні вушка; статичні — у гніздах стінки). */
  nutOn: boolean;
  /** Статична без гайки: гвинт у різьбу в стінці (з бобишкою), отвір — TAP_HOLE. */
  tap: number;
  /** Стінки з ручками (ліва +x, права −x, задня −y, передня +y). */
  sides: WallSide[];
  width: number;
  /** Виліт розкладеної ручки від стінки (складна — може бути більшим за заданий: рамі потрібна довжина). */
  reach: number;
  /** Виступ за стінку в зібраному вигляді (складна — складена). */
  protrude: number;
  /** Висота бобишок / місця ручки на стінці: від zTop − height до zTop. */
  height: number;
  /**
   * Складна: вісь (z; x — від зовнішньої грані стінки), радіус вушок, ширина
   * дужки по ногах, довжина дужки (від осі до зовнішньої грані хвата), болт
   * осі й глибина гнізда гайки, скіс вушок донизу від осі.
   */
  pivotZ: number;
  axisX: number;
  knuckle: number;
  bail: number;
  arm: number;
  bolt: number;
  nutDepth: number;
  drop: number;
  /** Фактичний відступ верху ручки від стику (з опусканням під отвори / защіпку). */
  offset: number;
  zTop: number;
  /** Вісь гвинтів (z) і їхні положення вздовж стінки (y). */
  zc: number;
  ys: number[];
  /** Бобишка під ніжкою на зовнішній стінці (0 — не потрібна). */
  pad: number;
  /** Пластику під головкою в ніжці: гвинт закінчується врівень із внутрішньою гранню стінки. */
  seat: number;
  screwLength: number;
  hole: number;
  head: number;
  headH: number;
  nut: number;
  nutH: number;
}

/** Бічні ручки: висота (під отворами для рук і защіпками), розміри, виступ за стінки, попередження. */
export function sideHandlesStep(
  p: CaseParams,
  b: Base,
  warnings: Warnings,
  ctx: { handFits: boolean; latch: LatchLayout | null; hinge: HingeLayout | null; earWidth: number; cutout: Derived["cutout"]; magnetZone: Derived["magnetZone"] },
): { layout: SideHandleLayout | null; reach: { min: number; max: number } } {
  const { v, wall, floor, shell, seamZ, outer, hole } = b;
  const { handFits, latch, hinge, earWidth, cutout, magnetZone } = ctx;
  let sideHandles: SideHandleLayout | null = null;
  const reachLim = sideHandleReachLimits(p.type, p.sideHandles);
  if (p.sideHandles.enabled) {
    const sh = p.sideHandles;
    const hw = HINGE_HARDWARE[sh.screw];
    const sides = sideHandleWalls(sh.sides);
    const onLong = sides.some(isLongSide);
    const onShort = sides.some((sd) => !isLongSide(sd));
    let offset = sh.offset;
    const notes: string[] = [];
    if (p.handHoles.enabled && handFits && (p.handHoles.side === "long" ? onLong : onShort)) {
      const below = p.handHoles.offset + p.handHoles.height + 6;
      if (below > offset) {
        offset = below;
        notes.push("отвори для рук");
      }
    }
    if (latch && latch.sides.some((q) => sides.includes(q.side))) {
      const below = Math.ceil(seamZ - (latch.axleZ - latch.knuckle) + 4);
      if (below > offset) {
        offset = below;
        notes.push("защіпки");
      }
    }
    // Ззаду — під завісами (вушка зі скосом униз від осі), якщо ручка під ними.
    if (hinge && sides.includes("back") && hinge.xs.some((x) => Math.abs(x) < sh.width / 2 + hinge.width / 2 + 2)) {
      const below = Math.ceil(seamZ - (hinge.axisZ - hinge.knuckle * (1 + Math.SQRT2)) + 4);
      if (below > offset) {
        offset = below;
        notes.push("завіси");
      }
    }
    const zTop = round2(seamZ - offset);
    const fold = sh.type === "fold";
    const nutR = (hw.nut + 0.3) / Math.sqrt(3);
    // Гніздо гайки — від внутрішньої грані стінки; над ним до зовнішньої грані бобишки — nutCover.
    // Статична: стінка (з бобишкою pad) — під гніздо гайки з боку порожнини
    // або, без гайки, під різьбу в пластику на tapLen.
    const tapIn = !fold && !sh.nut;
    const need = tapIn ? handleHardware(sh.screw).tapLen - wall : hw.nutH + 0.3 + SIDE_HANDLE.nutCover - wall;
    let pad = need > 0 ? Math.max(need, 1.2) : 0;
    if (v.out) pad = Math.max(pad, v.out);
    pad = round2(pad);
    const screwLength = SIDE_HANDLE.lengths.find((l) => l >= SIDE_HANDLE.seatMin + pad + wall) ?? SIDE_HANDLE.lengths[SIDE_HANDLE.lengths.length - 1];
    const seat = round2(screwLength - pad - wall);
    const { leg, grip } = sideLegGrip(sh);
    const pitch = sh.width - leg;
    // Складна: верх вушок — на zTop; вушка —
    // як у завіс із болтами; складена дужка — між стінкою (з ребрами) і віссю.
    // Вушка вздовж осі (звичайні чи тонкі, як у завіс захищеного).
    const thin = sh.ears === "thin";
    const F = sideFoldSpec(sh.ears, sh.thickness, leg, grip);
    // Хват складеної дужки — нижче скосу внутрішніх вушок (armMin).
    const { knuckle, axisX, drop, armMin } = foldDims(p.type, sh.screw, sh.thickness, grip);
    const pivotZ = round2(zTop - Math.max(knuckle, F.T / 2));
    // Складена дужка звисає від осі на плече — найнижча точка ≥ 0,5 над столом.
    if (sh.type === "fold") reachLim.max = Math.max(reachLim.min, Math.min(reachLim.max, Math.floor(axisX + pivotZ - 0.5 + 1e-9)));
    const armWant = sh.reach - axisX;
    const arm = fold ? round2(Math.max(armMin, armWant)) : 0;
    const bail = round2(sh.width - 2 * (F.seg + F.gap));
    const hingeW = 2 * F.seg + 2 * F.gap + F.post;
    // Звичайні: головка втоплена у зовнішнє вушко; тонкі — головка ззовні, болт у різьбу в обох вушках.
    const boltNeed = thin ? hingeW : hingeW - hw.headH;
    const bolt = [...BOLT_LENGTHS].reverse().find((l) => l <= boltNeed) ?? BOLT_LENGTHS[0];
    const nutDepth = round2(Math.min(F.seg - 1, hw.nutH + 0.2 + (boltNeed - bolt)));
    // Статична: товщина пластини — задана, не менша за потрібну під утоплену головку.
    const thick = Math.max(sh.thickness, sideHandleThickMin("fixed", sh.screw));
    const zc = fold ? pivotZ : round2(zTop - thick / 2);
    const height = fold ? round2(zTop - (pivotZ - drop)) : thick;
    const reach = fold ? round2(axisX + arm) : sh.reach;
    const protrude = fold ? round2(axisX + knuckle) : sh.reach;
    // Статична: під бобишкою — скіс 45° на її виліт.
    const lowest = fold ? Math.min(pivotZ - drop, pivotZ - arm) : zTop - height - pad;
    if (fold && bail < 2 * F.post + 16) {
      warnings.sideHandles.push(`Складним ручкам потрібна ширина від ${sideFoldMinWidth(sh.ears, leg)} мм — стінка закоротка (ручка до ${sideHandleWidthMax(sideHandleWallSpan(p, sh.sides))} мм). Збільште кейс.`);
    } else if (lowest < 0.5 || (!fold && zc - nutR < floor + 0.5)) {
      warnings.sideHandles.push(
        fold
          ? `Складена дужка звисає на ${formatMm(arm)} мм від осі й не вміщається над столом — збільште висоту кейса, зменште виліт чи відступ від верху.`
          : "Ручки не вміщаються по висоті корпусу — зменште відступ від верху або збільште висоту кейса.",
      );
    } else {
      if (notes.length) warnings.sideHandles.push(`Ручки опущено під ${notes.join(" й ")} — верх на ${formatMm(offset)} мм нижче краю корпусу.`);
      if (fold && arm > armWant) warnings.sideHandles.push(`Складній дужці замало вильоту — розкладена виходить на ${formatMm(reach)} мм.`);
      sideHandles = {
        fold,
        sides,
        width: sh.width,
        reach,
        protrude,
        height,
        pivotZ,
        axisX,
        knuckle,
        seg: F.seg,
        gap: F.gap,
        post: F.post,
        T: F.T,
        leg,
        grip,
        thin,
        nutOn: sh.nut && !(fold && thin),
        tap: TAP_HOLE[sh.screw],
        bail,
        arm,
        bolt,
        nutDepth,
        drop,
        offset,
        zTop,
        zc,
        ys: [-pitch / 2, pitch / 2],
        pad,
        seat,
        screwLength,
        hole: hw.hole,
        head: hw.head,
        headH: hw.headH,
        nut: hw.nut,
        nutH: hw.nutH,
      };
      if (!fold && sh.reach - pad - seat < hw.headH + 0.5) warnings.sideHandles.push("Виліт замалий — головка гвинта не сховається в ніжці. Збільште виліт.");
      // Габарит: ручка виходить за стінку (складна — складена); ребра й вушка — у тому ж виступі.
      const ext = (half: number, shellHalf: number, sd: WallSide) => (sides.includes(sd) ? Math.max(half, shellHalf + protrude) : half);
      outer.length = round2(ext(outer.length / 2, shell.length / 2, "left") + ext(outer.length / 2, shell.length / 2, "right"));
      outer.width = round2(ext(outer.width / 2, shell.width / 2, "front") + ext(outer.width / 2, shell.width / 2, "back"));
      const legHalf = leg / 2;
      // Сама стійка (без запасу на галтель): паз гайки йде вздовж x біля стінки.
      const span = sideHandleWallSpan(p, sh.sides);
      if (!fold && sh.nut && magnetZone && zc + nutR > magnetZone.low && pitch / 2 + nutR > span / 2 - (magnetZone.size - v.radius)) {
        warnings.sideHandles.push("Гніздо гайки впирається в кутову стійку магніту — зменште ширину ручки або опустіть її.");
      }
      for (const side of sides) {
        if (screwAlong(p, side, wall).some((y) => Math.abs(y) < sh.width / 2 + earWidth / 2 + v.radius)) {
          warnings.sideHandles.push("Під ручкою — вушко зовнішнього кріплення; косинки можуть заважати ніжкам. Змініть сторону чи відстань між вушками.");
          break;
        }
      }
      if (p.cutout.enabled && zTop > seamZ - cutout.depth) {
        // Виріз: на передній (довгі) чи лівій (короткі) стінці, удвох — і на протилежній.
        const cutWalls: WallSide[] = p.cutout.side === "long" ? (p.cutout.count === 2 ? ["front", "back"] : ["front"]) : p.cutout.count === 2 ? ["left", "right"] : ["left"];
        const hit = sides.some((sd) => cutWalls.includes(sd));
        if (hit && pitch / 2 - legHalf < cutout.width / 2) warnings.sideHandles.push("Виріз для доступу над ручкою зрізає місце під ніжки — опустіть ручку чи звузьте виріз.");
      }
    }
  }
  return { layout: sideHandles, reach: reachLim };
}
