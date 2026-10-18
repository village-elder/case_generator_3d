/** Ручка на кришці: складна (дужка на осі в ніші) чи статична (арка на гвинтах). */
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { foldChannel, foldLayout, handleBarFor, handlePost, handleThickness, staticHandleScrew } from "../params.js";
import { FOLD, HANDLE_SCREW, handleHardware, PRINT } from "../schema.js";
import { EPS, SEGMENTS, Scope } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { capScrew, cskScrew, dia, nut, place } from "./hardware.js";
import { chamferedPlate, edgeChamferCutter } from "./primitives.js";

/**
 * Дужка складної ручки (на кришці й бічної): U-профіль hl × Hb (ноги post,
 * хват bar, внутрішні й зовнішні кути заокруглені), скоси по ребрах; кінці
 * ніг навколо осі — циліндри зі скосами на торцях, щоб дужка поверталась.
 * Вісь — x через (0, 0, 0), ноги — у бік −y, товщина T по z (−T/2…T/2).
 */
export function foldBail(wasm: ManifoldToplevel, s: Scope, hl: number, Hb: number, T: number, post: number, bar: number): Manifold {
  const { Manifold, CrossSection } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const rc = Math.min(3, post / 3);
  const openW = hl - 2 * post;
  const rounded = (w: number, h: number) =>
    k(k(k(k(CrossSection.square([w, h + 10], false)).translate([-w / 2, -10])).offset(-rc, "Round", 2, SEGMENTS)).offset(rc, "Round", 2, SEGMENTS));
  const outerR = rounded(hl, Hb);
  const open = rounded(openW, Hb - bar);
  // Біля осі профіль подовжений і обрізаний — там ноги переходять у заокруглені кінці без скосу поперек.
  const ch = PRINT.handleChamfer;
  const clipExt = k(k(CrossSection.square([hl + 2, Hb + 2 + ch], false)).translate([-hl / 2 - 1, -ch]));
  const plate = chamferedPlate(wasm, s, k(k(outerR.subtract(open)).intersect(clipExt)), T, ch);
  const u = k(k(k(plate.mirror([0, 1, 0])).translate([0, 0, -T / 2])).trimByPlane([0, -1, 0], 0));
  const alongX = (rad: number, x0: number, x1: number) => k(k(k(Manifold.cylinder(x1 - x0, rad, rad, SEGMENTS)).rotate([0, 90, 0])).translate([x0, 0, 0]));
  const knuckle = (x0: number, x1: number) => k(Manifold.hull([alongX(T / 2, x0 + ch, x1 - ch), alongX(T / 2 - ch, x0, x1)]));
  return k(Manifold.union([u, knuckle(-hl / 2, -hl / 2 + post), knuckle(hl / 2 - post, hl / 2)]));
}

/** Складна ручка на кришці: дужка на осі, ніша під нею, бобишки й отвори під гвинти осі. */
export function foldHandle(c: BuildCtx, lid: Manifold): { lid: Manifold; handle: Manifold } {
  const { wasm, s, p, d, k, Manifold, CrossSection, oL, oW, oH, f, box, union, diff, HW, hw } = c;
  let handle: Manifold;
    // Складна: вісь уздовж x по центру кришки (y = 0) — піднята ручка несе
    // кейс без перекосу; складена лежить від осі вперед (+y) у ніші за своїм
    // контуром (зазор, заокруглені кути) врівень із верхом, з двома мілкими
    // півколами під пальці з обох боків хвату. Кріплення — окреме для кожної
    // ноги: гвинт уздовж осі з-під острівця між ногами (головка з боку
    // центру кришки — шестигранник знизу, між бобишками) крізь ногу (вільно)
    // у вушко за ногою (різьба в пластику). Посилено лише навколо отворів.
    // Фіксатор 0° / 90° — горбик на внутрішній грані ноги й ямки в торці
    // острівця. Модель показує ручку складеною. Будується в бік −y і в кінці
    // віддзеркалюється вперед (my).
    const { Hb, bar, openW, xi, bossY, rOut, rIn, back, dir } = foldLayout(p);
    // Складається вперед (+y) — дзеркально; назад (−y, завіси з магнітами) — як є.
    const my = (m: Manifold) => (dir > 0 ? k(m.mirror([0, 1, 0])) : m);
    const hl = p.handle.length;
    const T = handleThickness(p);
    const H = handleHardware(p.handle.screw);
    const post = handlePost(p);
    const g = FOLD.gap;
    // Складена ручка може бути заглиблена нижче верху кришки — разом із нею
    // ніша, вісь і отвори.
    const rec = p.handle.recess;
    const hTop = oH - rec;
    const depth = rec + T + g;
    const zA = hTop - T / 2;
    const skin = PRINT.minWall;
    const rc = Math.min(3, post / 3);

    // Дужка в площині (x, u): u — від осі вздовж ніг; далі u → −y.
    const outerR = k(k(k(k(CrossSection.square([hl, Hb + 10], false)).translate([-hl / 2, -10])).offset(-rc, "Round", 2, SEGMENTS)).offset(rc, "Round", 2, SEGMENTS));
    const openH = Hb - bar;
    const open = k(k(k(k(CrossSection.square([openW, openH + 10], false)).translate([-openW / 2, -10])).offset(-rc, "Round", 2, SEGMENTS)).offset(rc, "Round", 2, SEGMENTS));
    const clip = k(k(CrossSection.square([hl + 2, Hb + 2], false)).translate([-hl / 2 - 1, 0]));
    const profile = k(k(outerR.subtract(open)).intersect(clip));
    // Ніша — контур ручки з зазором; край острівця біля хвату ще відсунуто
    // на back (прорізом, зсунутим до осі): відкриваючись, хват описує дугу й
    // інакше зачепив би його. Стінки прямовисні, кути — як у ручки.
    const nicheProfile = back > 0 ? k(k(outerR.subtract(k(open.translate([0, -back])))).intersect(clip)) : profile;
    // Дужка зі скосами по ребрах; біля осі профіль подовжений і обрізаний —
    // там ноги переходять у заокруглені кінці без скосу поперек.
    const ch = PRINT.handleChamfer;
    const alongX = (rad: number, x0: number, x1: number, y: number, z: number, segs = SEGMENTS) =>
      k(k(k(Manifold.cylinder(x1 - x0, rad, rad, segs)).rotate([0, 90, 0])).translate([x0, y, z]));
    // Кінці ручки по радіусу Hb від осі (хват ззовні — ледь опуклий): при
    // повороті ручка не виходить за свій контур і не зачіпає зовнішню стінку ніші.
    const bail = k(k(foldBail(wasm, s, hl, Hb, T, post, bar).translate([0, 0, zA])).intersect(alongX(Hb, -hl / 2 - 1, hl / 2 + 1, 0, zA, 4 * SEGMENTS)));
    const xin = hl / 2 - post; // внутрішня грань ноги
    const bumps = [-1, 1].map((sx) => k(k(Manifold.sphere(FOLD.detentR, 24)).translate([sx * xin, -FOLD.detentAt, zA])));
    // Вільний отвір під гвинт крізь ногу — ручка обертається на гвинті.
    const legCuts = [alongX(H.hole / 2, xin - 1, hl / 2 + 1, 0, zA), alongX(H.hole / 2, -hl / 2 - 1, -xin + 1, 0, zA)];
    handle = my(diff(union([bail, ...bumps]), legCuts));

    // Ніша: контур складеної ручки (дужка + кінці ніг за віссю) + зазор,
    // півкола під пальці біля хвату; внутрішні кути заокруглені (закриття).
    const foot = k(
      CrossSection.union([
        k(nicheProfile.mirror([0, 1])),
        k(k(CrossSection.square([post, T / 2 + 0.01])).translate([-hl / 2, 0])),
        k(k(CrossSection.square([post, T / 2 + 0.01])).translate([hl / 2 - post, 0])),
      ]),
    );
    const fingers: CrossSection[] = [];
    if (rOut > 0) fingers.push(k(k(CrossSection.circle(rOut, SEGMENTS)).translate([0, -(Hb + g)])));
    if (rIn > 0) fingers.push(k(k(CrossSection.circle(rIn, SEGMENTS)).translate([0, -(Hb - bar - g - back)])));
    const rn = FOLD.nicheR;
    const closeR = (cs: CrossSection) => k(k(cs.offset(rn, "Round", 2, SEGMENTS)).offset(-rn, "Round", 2, SEGMENTS));
    // Ніша під ручку — на всю глибину; півкола під пальці — мілкіші.
    const nicheBase = closeR(k(foot.offset(g, "Round", 2, SEGMENTS)));
    const nicheCs = fingers.length ? closeR(k(CrossSection.union([nicheBase, ...fingers]))) : nicheBase;
    const fd = Math.min(rec + FOLD.fingerDepth, depth);
    const niche = union([k(k(nicheBase.extrude(depth + 1)).translate([0, 0, oH - depth])), k(k(nicheCs.extrude(fd + 1)).translate([0, 0, oH - fd]))]);
    // Блок під нішею (звисає зі стелі) разом із бобишками навколо отворів —
    // одним контуром, тож бобишки врівень із ним і переходять заокругленням:
    // під острівцем біля торця (головка гвинта з боку центру) і вушко за ногою
    // (гвинт нарізає різьбу в пластику).
    const xe = hl / 2 + g; // торець ніші за ногою
    const E = FOLD.ear;
    const Lb = FOLD.islandBoss;
    const bw = bossY; // як смуга блоку навколо кінців ніг — знизу рівний брусок уздовж осі
    const rect = (x0: number, x1: number) => k(k(CrossSection.square([x1 - x0, 2 * bw])).translate([x0, -bw]));
    const bossCs = [-1, 1].flatMap((sx) => {
      const [a0, a1] = sx > 0 ? [xi - Lb, xi + 1] : [-xi - 1, -xi + Lb];
      const [e0, e1] = sx > 0 ? [xe - 1, xe + E] : [-xe - E, -xe + 1];
      return [rect(a0, a1), rect(e0, e1)];
    });
    // Край виїмки зверху — скіс 45° (як на ручці): не ріже пальці.
    const rimCs = nicheCs;
    const chCut = k(edgeChamferCutter(wasm, s, rimCs, ch).translate([0, 0, oH]));
    const rb2 = 2;
    const blockCs = k(k(k(CrossSection.union([k(rimCs.offset(skin, "Round", 2, SEGMENTS)), ...bossCs])).offset(rb2, "Round", 2, SEGMENTS)).offset(-rb2, "Round", 2, SEGMENTS));
    const block = k(k(blockCs.extrude(depth + f)).translate([0, 0, oH - depth - f]));
    const holes = [-1, 1].flatMap((sx) => {
      const o = (a: number, b: number): [number, number] => (sx > 0 ? [a, b] : [-b, -a]);
      const [h0, h1] = o(xi - Lb - 1, xi + 1); // вільний — крізь бобишку острівця
      const [c0, c1] = o(xi - Lb - 1, xi - Lb + H.headDepth); // гніздо головки з боку центру
      const cuts = [alongX(H.hole / 2, h0, h1, 0, zA), alongX(H.headD / 2, c0, c1, 0, zA)];
      if (!p.handle.nut) {
        const [t0, t1] = o(xe - 1, xe + FOLD.tapDepth); // під різьбу у вушку
        return [...cuts, alongX(H.tap / 2, t0, t1, 0, zA)];
      }
      // З гайкою: крізь вушко вільно, гайка — у гнізді з торця вушка (де кінець гвинта).
      const tip = xi - Lb + H.headDepth + FOLD.screwLen;
      const [e0, e1] = o(xe - 1, xe + E + 1);
      const [n0, n1] = o(tip - H.nutH - 0.4, xe + E + 1);
      return [...cuts, alongX(H.hole / 2, e0, e1, 0, zA), alongX((H.nut + 0.3) / Math.sqrt(3), n0, n1, 0, zA, 6)];
    });
    if (HW) {
      // Гвинти осі: головка на дні гнізда в острівці, стрижень — крізь ногу у вушко.
      const headH = H.headH;
      const c1 = xi - Lb + H.headDepth;
      for (const sx of [1, -1] as const) {
        hw.push({ ...place(capScrew(dia(H.screw), H.head, headH, FOLD.screwLen), sx > 0 ? "x" : "-x", [sx * (c1 - headH), 0, zA]), pull: [-sx, 0, 0], upper: true, clear: FOLD.screwLen });
        if (p.handle.nut) {
          // Гайка в гнізді з торця вушка — виходить назовні вздовж осі.
          const n0 = c1 + FOLD.screwLen - H.nutH - 0.4;
          hw.push({ ...place(nut(dia(H.screw), H.nut, H.nutH), sx > 0 ? "x" : "-x", [sx * n0, 0, zA]), pull: [sx, 0, 0], upper: true, clear: FOLD.ear });
        }
      }
    }
    const dimples = [-1, 1].flatMap((sx) => [
      k(k(Manifold.sphere(FOLD.detentDimple, 24)).translate([sx * xi, -FOLD.detentAt, zA])),
      k(k(Manifold.sphere(FOLD.detentDimple, 24)).translate([sx * xi, 0, zA + FOLD.detentAt])),
    ]);
    // Канал у низу стелі між бобишками острівця вздовж осі: без заглиблення
    // вісь лише на 4 мм нижче верху, і головка гвинта з шестигранником
    // упираються в стелю. Із достатнім заглибленням ручки канал не потрібен.
    const x1 = xi - Lb;
    const cuts = [niche, chCut, ...holes, ...dimples];
    // Зона обслуговування під віссю між бобишками: шестигранник підходить
    // знизу — стінки «Дублювати в кришці» тут прибираються (стеля й бобишки цілі).
    if (d.dividers?.lid) cuts.push(box([2 * x1, 2 * bossY, oH - f + 1], [0, 0, (oH - f - 1) / 2]));
    if (foldChannel(p, f).needed) cuts.push(alongX(H.head / 2 + 0.3, -x1 - EPS, x1 + EPS, 0, zA));
    lid = diff(union([lid, my(block)]), cuts.map(my));
  return { lid, handle };
}

/** Статична ручка на кришці: арка зі скосами на гвинтах у гайки стійок. */
export function staticHandle(c: BuildCtx, lid: Manifold, lidTop: number, lidPlate: number): { lid: Manifold; handle: Manifold } {
  const { wasm, s, p, k, Manifold, CrossSection, oH, f, cyl, union, diff, HW, hw, slide, cap } = c;
  // Тонка висувна чи насувна кришка — гвинти крізь пластину, без бобишок.
  const thin = !!slide || !!cap;
  let handle: Manifold;
    const hl = p.handle.length;
    const hh = p.handle.height;
    const T = handleThickness(p);
    const post = handlePost(p);
    const bar = handleBarFor(p, hh);
    const bossH = PRINT.handleBossHeight;
    // Кріплення — 2 гвинти (M3 чи M4) знизу кришки в гайки, вставлені в гнізда знизу
    // стійок ручки. Кришка з бобишками — циліндрична головка у втопленні;
    // висувна (тонка пластина, без бобишок — зачепили б стінку) — потайна
    // врівень із низом.
    const HS = handleHardware(p.handle.screw);
    const bossR = HANDLE_SCREW.bossR;
    const scr = staticHandleScrew(p, f);
    const pegX = hl / 2 - post / 2;

    // Профіль арки в площині XY (y — висота), далі extrude по Z і поворот.
    const rc = Math.min(3, post / 3);
    const outer = k(k(k(CrossSection.square([hl, hh + 10], false)).translate([-hl / 2, -10])).offset(-rc, "Round", 2, SEGMENTS));
    const outerR = k(outer.offset(rc, "Round", 2, SEGMENTS));
    const openW = hl - 2 * post;
    const openH = hh - bar;
    const open = k(k(k(k(CrossSection.square([openW, openH + 10], false)).translate([-openW / 2, -10])).offset(-rc, "Round", 2, SEGMENTS)).offset(rc, "Round", 2, SEGMENTS));
    // Скоси по ребрах; знизу профіль подовжений і обрізаний площиною кришки —
    // ручка стає на кришку пласко, без скосу.
    const ch = PRINT.handleChamfer;
    const floorClip = k(k(CrossSection.square([hl + 2, hh + 2 + ch], false)).translate([-hl / 2 - 1, -ch]));
    const profile = k(k(outerR.subtract(open)).intersect(floorClip));
    const plate = chamferedPlate(wasm, s, profile, T, ch);
    const arch = k(k(k(plate.rotate([90, 0, 0])).translate([0, T / 2, lidTop])).trimByPlane([0, 0, 1], lidTop));
    // Стійки: знизу гніздо під гайку (шестигранник) і отвір під кінець
    // гвинта; без гайки — отвір під різьбу в пластику.
    const nutR = (HS.nut + 0.2) / Math.sqrt(3);
    const nutH = HS.nutH + 0.3;
    const tipDepth = scr.len - scr.through + 1; // куди доходить кінець гвинта в ручці
    const handleCuts = [-1, 1].flatMap((sx) =>
      p.handle.nut
        ? [k(k(Manifold.cylinder(nutH + EPS, nutR, nutR, 6)).translate([sx * pegX, 0, lidTop - EPS])), cyl(HS.hole / 2, lidTop - EPS, tipDepth + EPS, sx * pegX, 0)]
        : [cyl(HS.tap / 2, lidTop - EPS, tipDepth + EPS, sx * pegX, 0)],
    );
    handle = diff(arch, handleCuts);

    // Кришка: бобишки під стійками (друкуються від стелі) і отвори під гвинти
    // з втопленням головки знизу; висувна — потайна головка в пластині.
    const bosses = thin ? [] : [-1, 1].map((sx) => cyl(bossR, oH - f - bossH, bossH + EPS, sx * pegX, 0));
    const zLow = thin ? lidTop - lidPlate : oH - f - bossH; // низ кришки під ручкою
    const screwCuts = [-1, 1].flatMap((sx) => {
      const x = sx * pegX;
      const head = thin
        ? k(k(Manifold.cylinder(HS.cskD / 2 + EPS, HS.cskD / 2 + EPS, 0, SEGMENTS)).translate([x, 0, zLow - EPS])) // конус 90°
        : cyl(HS.headD / 2, zLow - 1, HS.capDepth + 1, x, 0);
      return [cyl(HS.hole / 2, zLow - 1, lidTop - zLow + 2, x, 0), head];
    });
    lid = diff(bosses.length ? union([lid, ...bosses]) : lid, screwCuts);
    if (HW) {
      // Гвинти знизу кришки (головка в утопленні, у висувної — потайна) і гайки в стійках ручки.
      const d0 = dia(HS.screw);
      for (const sx of [-1, 1]) {
        const x = sx * pegX;
        hw.push(
          {
            ...(thin ? place(cskScrew(d0, HS.cskD, scr.len), "z", [x, 0, zLow]) : place(capScrew(d0, HS.head, HS.headH, scr.len), "z", [x, 0, zLow + HS.capDepth - HS.headH])),
            pull: [0, 0, -1],
            upper: true,
            clear: scr.len,
          },
        );
        // Гайка — у гнізді знизу стійки ручки: їде з ручкою й виходить донизу.
        if (p.handle.nut) hw.push({ ...place(nut(d0, HS.nut, HS.nutH), "z", [x, 0, lidTop]), pull: [0, 0, -1], upper: true, follow: "handle" });
      }
    }
  return { lid, handle };
}
