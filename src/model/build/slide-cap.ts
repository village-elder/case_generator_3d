/**
 * Насувна кришка (висувна зовнішня): напрямна-гребінь зовні стоншеної верхньої
 * частини стінок, упор ззаду, фіксатор; кришка — ковпак зі спідницею з трьох
 * боків і пазом під гребінь. Кришка висувається на +x, ззаду (−x) спідниця
 * впирається в упор.
 */
import type { CrossSection, Manifold } from "manifold-3d";
import { CAP } from "../schema.js";
import { EPS } from "./core.js";
import { type BuildCtx } from "./ctx.js";

type Cap = NonNullable<BuildCtx["cap"]>;

/**
 * Гребінь (чи паз під нього, з зазором out) по контуру стінки з відступом
 * base: скіс 45° назовні від tz, пласка частина, скіс назад до верху стінок.
 */
function ridge(c: BuildCtx, cap: Cap, base: number): Manifold {
  const { k, Manifold, prism } = c;
  const { inner, tz, top } = cap;
  const e = CAP.tongue;
  const z1 = tz + e;
  const z2 = z1 + CAP.flat;
  const lo = inner(base);
  const hi = inner(base - e);
  const slab = (cs: CrossSection, z: number) => prism(cs, z - EPS, EPS);
  return k(
    Manifold.union([
      k(Manifold.hull([slab(lo, tz), slab(hi, z1)])),
      prism(hi, z1 - EPS, CAP.flat + 2 * EPS),
      k(Manifold.hull([slab(hi, z2), slab(lo, top)])),
    ]),
  );
}

/** Центр горбика фіксатора на довгій стінці (sy — бік). */
const bumpY = (c: BuildCtx, cap: Cap, sy: number) => sy * (c.oW / 2 - cap.inset + CAP.bumpOut - CAP.bumpR);

/** Корпус: стінки до стику, стоншена частина з гребенем до верху, упор ззаду, горбики фіксатора. */
export function capBody(c: BuildCtx, cap: Cap): Manifold[] {
  const { p, k, CrossSection, oL, oW, r, zs, rrect, prism, cyl } = c;
  const { inset, top, tz, collar, bumpX, inner } = cap;
  const outer = rrect(oL, oW, r);
  const back = k(outer.intersect(k(k(CrossSection.square([collar, oW + 2], false)).translate([-oL / 2, -oW / 2 - 1]))));
  const add = [prism(outer, 0, zs), prism(inner(inset), zs - EPS, top - zs + EPS), prism(back, zs - EPS, top - zs + EPS), ridge(c, cap, inset)];
  if (p.lid.slideDetent) for (const sy of [-1, 1]) add.push(cyl(CAP.bumpR, zs - EPS, tz - zs + EPS, bumpX, bumpY(c, cap, sy)));
  return add;
}

/**
 * Кришка: стеля на всю площу (над упором — теж) і спідниця з трьох боків до
 * упору; у спідниці — паз під гребінь, паз фіксатора з пандусом до кінця
 * спідниці (горбик клацає в паз лише в закритому положенні) і рифлення під
 * палець біля переднього краю.
 */
export function capLid(c: BuildCtx, cap: Cap): Manifold {
  const { p, k, Manifold, CrossSection, oL, oW, f, r, zs, rrect, prism, box, cyl, union, diff } = c;
  const { g, inset, top, tz, skirtX, bumpX, inner } = cap;
  const s = CAP.skirt;
  const outer = rrect(oL, oW, r);
  const ring = k(outer.subtract(inner(s)));
  const skirtCs = k(ring.intersect(k(k(CrossSection.square([oL, oW + 2], false)).translate([skirtX, -oW / 2 - 1]))));
  // Спідниця не сідає на уступ стику — лишається зазор g.
  const lid = union([prism(outer, top, f), prism(skirtCs, zs + g, top - zs - g + EPS)]);
  const cut: Manifold[] = [ridge(c, cap, inset - g)];
  if (p.lid.slideDetent) {
    const R = CAP.bumpR + g;
    const chord = Math.sqrt(R * R - (CAP.bumpR - CAP.bumpOut) ** 2);
    const crest = bumpX - chord - 1;
    // Не глибше за паз під гребінь — інакше над пазом лишився б уступ.
    const deep = Math.min(CAP.bumpOut + g, CAP.tongue);
    // Паз і пандус — до вершини паза під гребінь: нижче неї між ними й скосом
    // паза лишалась би тонка перемичка, що звисає й нічого не тримає.
    const zTop = tz + CAP.tongue;
    for (const sy of [-1, 1]) {
      cut.push(cyl(R, zs - 1, zTop - zs + 1, bumpX, bumpY(c, cap, sy)));
      // Пандус: від гребеня за пазом (глибина 0) до кінця спідниці (горбик проходить вільно).
      const face = sy * (oW / 2 - s);
      const h = zTop - zs + 1;
      const at = (x: number, depth: number) => box([0.01, depth + 0.02, h], [x, face + (sy * depth) / 2, zs - 1 + h / 2]);
      cut.push(k(Manifold.hull([at(crest, 0.01), at(skirtX - 1, deep)])));
    }
  }
  if (p.lid.slideFinger) {
    // Рифлення: вертикальні канавки на довгих сторонах спідниці біля переднього краю.
    for (let i = 0; i < CAP.grooves; i++) {
      const x = oL / 2 - r - 2 - i * CAP.grooveStep;
      if (x < skirtX + 2) break;
      for (const sy of [-1, 1]) cut.push(cyl(CAP.grooveR, zs, top - zs, x, (sy * oW) / 2));
    }
  }
  return diff(lid, cut);
}

/**
 * Посилений: ребра над стиком — на упорі корпусу (x < skirtX − g, до верху
 * стінок) або на кришці: на спідниці — від її низу, над упором — на стелі
 * (від верху стінок) до верху кришки.
 */
export function capRibs(c: BuildCtx, cap: Cap, part: "body" | "lid"): Manifold[] {
  const { k, oL, oW, oH, zs, box, ribs } = c;
  const { g, top, skirtX } = cap;
  const big = oW + 40;
  const zone = part === "body" ? box([skirtX - g + oL, big, big], [(skirtX - g - oL) / 2, 0, 0]) : box([oL, big, big], [skirtX + oL / 2, 0, 0]);
  const clip = (ms: Manifold[], z: Manifold) => ms.map((m) => k(m.intersect(z))).filter((m) => !m.isEmpty());
  if (part === "body") return clip(ribs(zs - EPS, top), zone);
  const collar = box([skirtX + oL, big, big], [(skirtX - oL) / 2, 0, 0]);
  return [...clip(ribs(zs + g, oH), zone), ...clip(ribs(top, oH), collar)];
}
