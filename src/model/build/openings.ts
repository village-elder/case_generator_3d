/** Отвори в стінках, дні й кришці: для рук, виріз, перфорація, пази висувної кришки. */
import type { CrossSection, Manifold } from "manifold-3d";
import { HAND_EDGE, HAND_FRAME } from "../schema.js";
import { EPS, SEGMENTS } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { loftRings, stadium } from "./primitives.js";

/** Отвори для рук і виріз для доступу в стінках. */
export function wallOpenings(c: BuildCtx, body: Manifold): Manifold {
  const { wasm, s, p, d, k, CrossSection, t, zs, union, diff, onWall } = c;
  // ── Отвори для рук ────────────────────────────────────────────────────
  // Наскрізні овали по центру двох протилежних сторін; краї заокруглені
  // (HAND_EDGE, не більше половини товщини) з обох боків стінки. У
  // посиленого кейса довкола отвору — потовщена рамка ззовні.
  if (p.handHoles.enabled && d.handFits) {
    const hh = p.handHoles;
    const long = hh.side === "long";
    const zc = zs - hh.offset - hh.height / 2;
    const rr = Math.min(HAND_EDGE, t / 2);
    const frame = d.variant.ribs === "grid" ? d.variant.out : 0;
    const T = t + frame; // зовнішня грань (з рамкою)
    // Перерізи вздовж нормалі стінки: Z = 0 — внутрішня грань, Z = T — зовнішня.
    const rings: { z: number; off: number }[] = [{ z: -1, off: rr }];
    const N = 8;
    const edgeOff = (dd: number) => rr - Math.sqrt(Math.max(0, rr * rr - (rr - dd) * (rr - dd)));
    for (let i = 0; i <= N; i++) rings.push({ z: (rr * i) / N, off: edgeOff((rr * i) / N) });
    for (let i = N; i >= 0; i--) {
      const z = T - (rr * i) / N;
      // На тонкій стінці заокруглення сходяться посередині — без дублікатів.
      if (z > rings[rings.length - 1].z + 1e-4) rings.push({ z, off: edgeOff((rr * i) / N) });
    }
    rings.push({ z: T + 1, off: rr });
    const local = loftRings(
      wasm,
      s,
      rings.map((rg) => ({ z: rg.z, pts: stadium(hh.width, hh.height, rg.off) })),
    );
    const localFrame = frame
      ? k(k(k(CrossSection.ofPolygons([stadium(hh.width, hh.height, rr + HAND_FRAME)])).extrude(frame + 0.5)).translate([0, 0, t - 0.5]))
      : null;
    const cuts = [1, -1].map((sg) => onWall(local, long, sg, zc));
    // Захищений: пояс і ребра виступають за стінку на out — отвір іде й крізь
    // них. Переріз — розмір отвору на зовнішній грані стінки (там, де кінчається
    // заокруглення), тож поверхня продовжується без сходинки; зовнішній край —
    // так само заокруглений.
    const out = d.variant.band ? d.variant.out : 0;
    if (out > 0) {
      const outer = t + out;
      const bandRings: { z: number; off: number }[] = [{ z: t - 0.01, off: rr }];
      for (let i = N; i >= 0; i--) bandRings.push({ z: outer - (rr * i) / N, off: rr + edgeOff((rr * i) / N) });
      bandRings.push({ z: outer + 1, off: 2 * rr });
      const band = loftRings(wasm, s, bandRings.map((rg) => ({ z: rg.z, pts: stadium(hh.width, hh.height, rg.off) })));
      cuts.push(...[1, -1].map((sg) => onWall(band, long, sg, zc)));
    }
    const adds = localFrame ? [1, -1].map((sg) => onWall(localFrame, long, sg, zc)) : [];
    body = diff(adds.length ? union([body, ...adds]) : body, cuts);
  }

  // ── Виріз для доступу ────────────────────────────────────────────────
  // U-подібно зверху стінки: від верху корпусу вниз на depth, нижні кути
  // заокруглені. Зрізає й фальц / бортик над стінкою (кришка цей бік не
  // закриє). Друк: під вирізом — стінка, звису немає.
  if (p.cutout.enabled) {
    const cu = d.cutout;
    const long = p.cutout.side === "long";
    const rr = Math.max(0.5, Math.min(cu.radius, cu.width / 2 - 0.1, cu.depth - 0.1));
    const above = 100; // вище верху корпусу — із запасом
    const shape = k(
      k(k(k(CrossSection.square([cu.width, cu.depth + above])).translate([-cu.width / 2, -cu.depth])).offset(-rr, "Round", 2, SEGMENTS)).offset(
        rr,
        "Round",
        2,
        SEGMENTS,
      ),
    );
    const depthOut = t + d.variant.out + 2;
    const local = k(k(shape.extrude(depthOut + 2)).translate([0, 0, -2]));
    const sides = p.cutout.count === 2 ? [1, -1] : [1];
    body = diff(body, sides.map((sg) => onWall(local, long, sg, zs)));
  }
  return body;
}

/** Перфорація стінок і дна. */
export function perforateBody(c: BuildCtx, body: Manifold): Manifold {
  const { d, k, Manifold, t, f, diff, onWall, perf, holeSection } = c;
  if (perf.walls.length || perf.floor.length) {
    const cuts: Manifold[] = [];
    const depthOut = t + d.variant.out + 0.5;
    for (const w of perf.walls) {
      const local = k(k(holeSection(w.holes).extrude(depthOut + 0.3)).translate([0, 0, -0.3]));
      cuts.push(onWall(local, w.long, w.sign, 0));
    }
    if (perf.floor.length) cuts.push(k(k(holeSection(perf.floor).extrude(f + 2)).translate([0, 0, -1])));
    body = diff(body, cuts);
  }
  return body;
}

/** Висувна кришка: пази в стінках, знижена передня стінка, горбик фіксатора. */
export function slideGrooves(c: BuildCtx, body: Manifold): Manifold {
  const { p, k, Manifold, L, W, oH, ri, prism, box, union, diff, slide } = c;
  if (slide) {
    const { gd, zb, zt, tip, gs, reach, outline } = slide;
    // Паз — на всю ширину кришки аж до переду: вона висувається вперед уся.
    // Знизу — вертикальна ділянка, стеля — скіс 45° від дна паза вгору до
    // входу (без нависання — друк без підтримок).
    const zc = zb + tip + gs;
    const groove = union([
      prism(outline(gd), zb, zc - zb),
      k(Manifold.hull([prism(outline(gd), zc - EPS, EPS), prism(outline(0), zc + gd, EPS)])),
    ]);
    // Передня стінка: кути — повні, як у корпусі (на всю висоту). Пластина
    // кришки проходить пазом (він і так виходить крізь передню стінку), а над
    // пазом стінку знято лише на ширину порожнини — бортики над пазами
    // тягнуться до самого переду (кут між ними й стінкою — гострий).
    const front = box([reach - (L / 2 - ri), W, oH + 1 - zt], [(L / 2 - ri + reach) / 2, 0, zt + (oH + 1 - zt) / 2]);
    body = diff(body, [groove, front]);
    if (p.lid.slideDetent) {
      const bump = k(k(Manifold.sphere(slide.detent.r, 24)).translate([slide.detent.x, 0, zb]));
      body = union([body, bump]);
    }
  }
  return body;
}

/** Перфорація стелі кришки. */
export function perforateLid(c: BuildCtx, lid: Manifold, lidTop: number, lidPlate: number): Manifold {
  const { k, diff, perf, holeSection } = c;
  if (perf.lid.length) {
    lid = diff(lid, [k(k(holeSection(perf.lid).extrude(lidPlate + 1.5)).translate([0, 0, lidTop - lidPlate - 0.5]))]);
  }
  return lid;
}
