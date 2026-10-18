/** Корпус і кришка: оболонки, фальц, ребра й пояс, штабель. */
import type { Manifold } from "manifold-3d";
import { lidGridSegments } from "../params.js";
import { BAND, DIVIDER_T, LID_DIVIDER_GAP, PRINT } from "../schema.js";
import { CORNER_INSET, EPS } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { screwEars } from "./ears.js";
import { cornerKeepouts } from "./magnets.js";
import { capBody, capLid, capRibs } from "./slide-cap.js";
import { ribUnderLidHinge } from "./hinges.js";

/** Корпус: стінки, фальц, ребра чи пояс, вушка кріплення, порожнина й уступ під лоток. */
export function bodyShell(c: BuildCtx): Manifold {
  const { d, k, Manifold, L, W, oL, oW, oH, f, r, ri, zs, lipH, lipT, sliding, bodyTop, rrect, prism, union, diff, bandOut, sealOn, sealRing, band, ribs, fins, cap } = c;
  // Насувна: повна стінка лише до стику, вище — напрямна під спідницею кришки.
  const wallTop = cap ? zs : bodyTop;
  const bodyAdd: Manifold[] = cap ? capBody(c, cap) : [prism(rrect(oL, oW, r), 0, bodyTop)];
  const bodyCut: Manifold[] = [];

  // Фальц: кільце між порожниною і порожниною + lipT (у висувної — немає).
  if (!sliding && lipH > 0) {
    const lipRing = k(rrect(L + 2 * lipT, W + 2 * lipT, ri + lipT).subtract(rrect(L, W, ri)));
    bodyAdd.push(prism(lipRing, zs - EPS, lipH + EPS));
  }
  // До самого верху стінок корпусу (кришка стоїть урівень із зовнішньою стінкою).
  if (d.variant.ribs === "grid") bodyAdd.push(...ribs(0, wallTop));
  // Насувна: над стиком ребра — на упорі ззаду (стінка там на всю товщину до
  // верху), на спідниці — у кришки (як у накладної: ребро корпусу + кришки).
  if (cap && d.variant.ribs === "grid") bodyAdd.push(...capRibs(c, cap, "body"));
  if (bandOut) {
    // Як у кришки (дзеркально, від стику вниз): за скосом поясу лишилось менше
    // за фаску — скіс одним тілом до низу, крізь стінку; ребра — з 11 мм.
    const bb = c.bodyBand;
    const rest = !cap && bb.slopeEnd && bb.rest > 0 ? bb.rest : 0;
    const zv = wallTop - BAND.h;
    if (rest) {
      bodyAdd[0] = prism(rrect(oL, oW, r), zv, bodyTop - zv);
      const inset = rrect(oL - 2 * rest, oW - 2 * rest, Math.max(0.01, r - rest));
      bodyAdd.push(band(wallTop, -1, zv, wallTop), k(Manifold.hull([prism(c.bandCs!, zv, EPS), prism(inset, 0, EPS)])));
      if (bb.fins) bodyAdd.push(...fins(0, zv + EPS, rest));
    } else {
      bodyAdd.push(band(wallTop, -1, 0, wallTop));
      if (bb.fins) bodyAdd.push(...fins(0, zv + EPS));
    }
    if (sealOn) bodyCut.push(prism(sealRing(BAND.w), bodyTop - BAND.depth, BAND.depth + 1));
  }
  const ears = screwEars(c);
  bodyAdd.push(...ears.add);
  bodyCut.push(...ears.cut);

  // Порожнина корпусу (вирізається після всіх додавань, крім стійок).
  bodyCut.push(prism(rrect(L, W, ri), f, oH));

  let body = diff(union(bodyAdd), bodyCut);

  // Лоток без перегородок лежить на уступі по периметру стінок: кільце
  // шириною w, знизу скіс 45° (друк без підтримок). Далі отвори для рук,
  // виріз і перфорація прорізають його разом зі стінками.
  const ledge = d.tray?.ledge;
  if (ledge) {
    const w = ledge.w;
    const zt = ledge.z;
    const h = w + 0.5; // заходить у стінку на 0,5 мм
    const outerCs = rrect(L + 1, W + 1, ri + 0.5);
    const innerCs = rrect(L - 2 * w, W - 2 * w, Math.max(0.5, ri - w));
    const ring = prism(k(outerCs.subtract(innerCs)), zt - h, h);
    const under = k(Manifold.hull([prism(outerCs, zt - h - EPS, EPS), prism(innerCs, zt, EPS)]));
    body = union([body, k(ring.subtract(under))]);
  }
  return body;
}

/** Без кришки — штабель: виїмка в дні під бортик нижнього кейса (і поребрик, якщо дно тонке). */
export function stackBottom(c: BuildCtx, body: Manifold): Manifold {
  const { k, Manifold, L, W, f, ri, lipH, lipT, clr, rrect, prism, union, diff } = c;
    const g = clr;
    const depth = lipH + g;
    const groove = k(
      rrect(L + 2 * (lipT + g), W + 2 * (lipT + g), ri + lipT + g).subtract(
        rrect(L - 2 * g, W - 2 * g, Math.max(ri - g, 0.5)),
      ),
    );
    const add: Manifold[] = [body];
    if (f < depth + PRINT.minSkin) {
      const cw = g + PRINT.minWall; // поребрик: від виїмки до порожнини ≥ 0,8 мм
      const curb = k(
        rrect(L + 2 * CORNER_INSET, W + 2 * CORNER_INSET, ri + CORNER_INSET).subtract(
          rrect(L - 2 * cw, W - 2 * cw, Math.max(ri - cw, 0.5)),
        ),
      );
      add.push(prism(curb, f - EPS, depth + PRINT.minSkin - f + EPS));
    }
    body = diff(union(add), [prism(groove, -1, depth + 1)]);
  return body;
}

  /**
   * Стінки перегородок у кришці (тими самими лініями, що й перегородки): від
   * z0 до стелі z1. Нижче верху фальцу кінці біля стінок відступають від
   * порожнини на зазор (там фальц і консолі магнітів корпусу), вище —
   * доходять до стінки кришки. Кришка друкується догори дном — стінки
   * ростуть від стелі без звисів.
   */
function lidDividerWalls(c: BuildCtx, z0: number, z1: number): Manifold[] {
  const { p, d, Manifold, L, W, zs, lipH, lipT, clr, box, diff } = c;

    const out: Manifold[] = [];
    const g = LID_DIVIDER_GAP;
    const zLip = Math.min(z1, zs + lipH + clr);
    const into = (lipH > 0 ? lipT + clr : 0) + 0.5;
    const ko = cornerKeepouts(p, d);
    // Кінці біля стінки (за межею сітки) — до порожнини кейса ± reach.
    const lg = lidGridSegments(p, d);
    const clip = (a: number, b: number, grid: number, half: number, reach: number): [number, number] => [
      a < -grid + 0.01 ? -half - reach : a,
      b > grid - 0.01 ? half + reach : b,
    ];
    for (const sg of lg.segments) {
      for (const [za, zb, reach] of [
        [z0, zLip, -g],
        [Math.max(z0, zLip), z1 + EPS, into],
      ] as const) {
        if (zb - za < 0.05) continue;
        let m: Manifold;
        if (sg.v) {
          const [y0, y1] = clip(sg.y0, sg.y1, lg.hy, W / 2, reach);
          m = box([DIVIDER_T, y1 - y0, zb - za], [sg.x0, (y0 + y1) / 2, (za + zb) / 2]);
        } else {
          const [x0, x1] = clip(sg.x0, sg.x1, lg.hx, L / 2, reach);
          m = box([x1 - x0, DIVIDER_T, zb - za], [(x0 + x1) / 2, sg.y0, (za + zb) / 2]);
        }
        // Нижче фальцу — оминають консолі магнітів у кутах корпусу.
        if (reach < 0 && ko) m = diff(m, ko.rects.map((q) => box([q.x1 - q.x0, q.y1 - q.y0, zb - za + 2], [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, (za + zb) / 2])));
        out.push(m);
      }
    }
    return out;
  }

/** Кришка: висувна пластина, насувний ковпак чи накладна / на завісах (ребра, пояс, гребінь ущільнення, стінки сітки). */
export function lidShell(c: BuildCtx): { lid: Manifold; lidTop: number; lidPlate: number } {
  const { p, d, k, Manifold, L, W, oL, oW, oH, f, r, ri, zs, lipH, lipT, clr, rrect, prism, union, diff, bandOut, sealOn, sealRing, band, slide, cap, ribs, fins } = c;
  let lid: Manifold;
  /** Верх кришки (z) — сюди стає ручка. */
  let lidTop = oH;
  /** Товщина стелі кришки під ручкою / перфорацією. */
  let lidPlate = f;
  if (cap) {
    lid = capLid(c, cap);
    if (d.variant.ribs === "grid") lid = union([lid, ...capRibs(c, cap, "lid")]);
    lidPlate = f;
  } else if (slide) {
    // Пластина в пазах: ззаду й з боків заходить у паз із зазором, спереду —
    // до зовнішнього контуру корпусу.
    const { g, gd, lt, zb, tip, outline, plateCs } = slide;
    const z0 = zb + g;
    // Кромка в пазах: вертикально tip, далі скіс 45° (передній край — прямий).
    const e = gd - g;
    const edge = union([
      prism(outline(e), z0, tip),
      k(Manifold.hull([prism(outline(e), z0 + tip - EPS, EPS), prism(outline(e - (lt - tip)), z0 + lt - EPS, EPS)])),
    ]);
    lid = k(prism(plateCs, z0, lt).intersect(edge));
    lidTop = z0 + lt;
    lidPlate = lt;
    const lidCuts: Manifold[] = [];
    if (p.lid.slideDetent) {
      // Ямка під горбик фіксатора (з зазором).
      lidCuts.push(k(k(Manifold.sphere(slide.detent.r + g, 24)).translate([slide.detent.x, 0, zb])));
    }
    if (p.lid.slideFinger) {
      // Виїмка під палець: неглибока сферична чаша зверху біля переднього краю.
      const R = 15;
      const depth = lt / 2;
      lidCuts.push(k(k(Manifold.sphere(R, 64)).translate([L / 2 - 10, 0, lidTop + R - depth])));
    }
    lid = diff(lid, lidCuts);
  } else {
    // Захищений: над скосом поясу лишилось менше за фаску — скіс одним тілом
    // від пояса до верху, крізь стінку (як у нижчої кришки, де він сам доходить
    // до верху); стінка — до початку скосу.
    const rest = c.lidBand.slopeEnd && c.lidBand.rest > 0 ? c.lidBand.rest : 0;
    const zv = zs + BAND.h;
    const lidAdd: Manifold[] = [rest ? prism(rrect(oL, oW, r), zs, zv - zs) : prism(rrect(oL, oW, r), zs, d.lidHeight)];
    // Посилений: ребра й на стінках кришки — від стику до верху.
    // Ребро під сегментом завіси кришку не має — його закриває завіса.
    if (d.variant.ribs === "grid") lidAdd.push(...ribs(zs, oH, (x) => ribUnderLidHinge(d, x)));
    // Захищений: пояс від стику догори, ребра над ним, гребінь ущільнення знизу.
    if (bandOut) {
      if (rest) {
        const inset = rrect(oL - 2 * rest, oW - 2 * rest, Math.max(0.01, r - rest));
        lidAdd.push(band(zs, 1, zs, zv), k(Manifold.hull([prism(c.bandCs!, zv - EPS, EPS), prism(inset, oH - EPS, EPS)])), ...fins(zv - EPS, oH, rest));
      } else {
        // Ребра — лише якщо над вертикальною частиною поясу більше 2 мм (див.
        // bandSide): нижче це короткі смужки на скосі.
        lidAdd.push(band(zs, 1, zs, oH));
        if (c.lidBand.fins) lidAdd.push(...fins(zs + BAND.h - EPS, oH));
      }
      if (sealOn) lidAdd.push(prism(sealRing(BAND.w - 2 * BAND.clr), zs - BAND.tongue, BAND.tongue + EPS));
    }
    const lidCut: Manifold[] = [prism(rrect(L, W, ri), zs - EPS, d.lidHeight - f + EPS)];
    // Паз під фальц (у завіс фальцу немає — стик пласкій).
    if (lipH > 0) lidCut.push(prism(rrect(L + 2 * (lipT + clr), W + 2 * (lipT + clr), ri + lipT + clr), zs - EPS, lipH + clr + EPS));
    lid = diff(union(lidAdd), lidCut);
    const lw = d.dividers?.lid;
    if (lw) lid = union([lid, ...lidDividerWalls(c, lw.z0, lw.z1)]);
  }
  return { lid, lidTop, lidPlate };
}
