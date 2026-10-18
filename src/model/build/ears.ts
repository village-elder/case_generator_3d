/** Вушка зовнішнього кріплення корпусу. */
import type { CrossSection, Manifold, Vec3 } from "manifold-3d";
import { isLongSide, screwAlong } from "../params.js";
import { SCREW_HEAD, WALL_SIDES } from "../schema.js";
import { CORNER_INSET, EPS, SEGMENTS } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { place } from "./hardware.js";
import { loftToCorner } from "./primitives.js";

/** Вушка зовнішнього кріплення: пластини, косинки з галтелями, отвори (і зенківки). */
export function screwEars(c: BuildCtx): { add: Manifold[]; cut: Manifold[] } {
  const { wasm, s, p, d, k, Manifold, CrossSection, L, oL, oW, t, r, zs, cyl } = c;
  const add: Manifold[] = [];
  const cut: Manifold[] = [];
  for (const side of WALL_SIDES) {
    const ys = screwAlong(p, side, t);
    if (!ys.length) continue;
    // Вушка будуються для лівої сторони (+x, вздовж стінки — y) і
    // переносяться на свою: half — до зовнішньої грані, along — пів сторони.
    const long = isLongSide(side);
    const half = long ? oW / 2 : oL / 2;
    const along = long ? oL / 2 : oW / 2;
    const place = (m: Manifold): Manifold =>
      side === "left" ? m : side === "right" ? k(m.mirror([1, 0, 0])) : k(m.rotate([0, 0, side === "front" ? 90 : -90]));
    const ear = p.screws.ear;
    const ew = d.earWidth;
    const et = d.earThickness;
    // Зовнішні кути вушка — радіусом зовнішніх кутів кейса, але не більше
    // половини довжини/ширини вушка (навколо отвору лишається ≥ 3 мм).
    const rc = Math.min(r, ear / 2, ew / 2);
    // Профіль у локальних координатах: x = 0 — зовнішня грань стінки, +x —
    // назовні, y — від осі вушка. Пластина заходить у стінку на всю її
    // товщину; заокруглені лише зовнішні кути (внутрішні заповнює прямокутник,
    // інакше при радіусі > стінки біля стінки лишалась би виїмка).
    const plateRounded = k(k(k(k(CrossSection.square([ear + t, ew])).translate([-t, -ew / 2])).offset(-rc, "Round", 2, SEGMENTS)).offset(rc, "Round", 2, SEGMENTS));
    const plateBase = k(k(CrossSection.square([ear / 2 + t, ew])).translate([-t, -ew / 2]));
    const plate2d = k(plateRounded.add(plateBase));
    /**
     * Галтель між боковою гранню вушка і стінкою (як у виступів під магніти):
     * радіус зовнішніх кутів, заходить у стінку на 0,4 мм. Біля кута кейса
     * стінка закруглюється — галтель зменшується, щоб не висіти в повітрі.
     */
    // Косинки (див. нижче): довжина = висота, 45°.
    const gl = Math.max(0, Math.min(ear - rc, zs - et - 0.5));
    // Радіус галтелей з'єднання зі стінкою: як зовнішні кути кейса, але галтель
    // косинки має звузитися до нуля всередині її похилої грані — інакше (у
    // посиленого: r = 5 при косинці 7 мм) тупий кінець галтелі стирчить за
    // косинку. Вушко внизу — тим самим радіусом, щоб галтель ішла без сходинки.
    const jr = gl > 1 ? Math.min(r, gl / 2.2) : r;
    /** Радіус галтелі біля стінки для бокової грані вушка з боку sy. */
    const sideFilletR = (yAbs: number, sy: number): number => {
      const edge = yAbs + (sy * ew) / 2; // абсолютний y бокової грані вушка
      const outward = Math.sign(edge) === sy;
      return outward ? Math.min(jr, along - r - Math.abs(edge)) : jr;
    };
    const earFillet = (yAbs: number, sy: number): CrossSection | null => {
      const rf = sideFilletR(yAbs, sy);
      if (rf < 0.3) return null;
      const e = CORNER_INSET;
      const y0 = sy > 0 ? ew / 2 : -ew / 2 - rf;
      const cell = k(k(CrossSection.square([rf + e, rf])).translate([-e, y0]));
      const cut = k(k(CrossSection.circle(rf, SEGMENTS)).translate([rf, sy * (ew / 2 + rf)]));
      return k(cell.subtract(cut));
    };
    const head = SCREW_HEAD[p.screws.size];
    // Косинки: по дві трикутні на вушко, по його краях — пов'язують пластину
    // зі стінкою по висоті (інакше вушко тримається лише смугою завтовшки з
    // пластину). Нахил 45°: висота = довжина вздовж вушка; не доходять до
    // заокругленого кінця вушка й до стику з кришкою. Похила грань дивиться
    // вгору — звису немає.
    const gt = d.gussetThickness;
    /**
     * Галтелі з'єднання кріплення зі стінкою вище вушка: у кожної косинки
     * два увігнуті кути зі стінкою — зовнішній (продовжує вгору галтель
     * вушка) і внутрішній (з боку отвору). Радіус — зовнішніх кутів кейса;
     * угорі звужуються до нуля разом із косинкою. На самому вушку навколо
     * гвинта заокруглень немає. Будуються для правого боку (+x) і
     * дзеркаляться.
     */
    function gussetWallFillets(y: number): Manifold[] {
      const out: Manifold[] = [];
      const xo = half;
      const e = CORNER_INSET;
      /**
       * Профіль галтелі в локальних координатах: кут у (0,0), галтель — у
       * квадранті (+u, dv·v); заходить за обидві грані на e (нахлест).
       */
      const filletProfile = (R: number, dv: number): CrossSection => {
        const cell = k(k(CrossSection.square([R + e, R + e])).translate([-e, dv > 0 ? -e : -R]));
        return k(cell.subtract(k(k(CrossSection.circle(R, SEGMENTS)).translate([R, dv * R]))));
      };
      /**
       * Галтель, що звужується від радіуса R до нуля на довжині len (після
       * ділянки повного радіуса біля вушка): масштаб до кута (0,0) дає подібний
       * профіль меншого радіуса. Так галтель сходить нанівець разом із косинкою, без зрізу площиною (зріз лишав би видимі
       * «кінці»). Звуження йде вгору / від стінки — грані дивляться вгору.
       */
      const taperedFillet = (R: number, dv: number, len: number): Manifold => {
        // Перші R мм від вушка — повний радіус (зовнішня галтель продовжує
        // галтель вушка). Далі радіус спадає за половиною косинусоїди (1 + cos πu) / 2 — на обох
        // кінцях без зламу. Будується одним тілом через перерізи (loft), а не
        // зі склеєних шматків: стики шматків давали видимі сходинки й лінії.
        const hold = Math.min(R, len);
        const L = len - hold;
        const rings: [number, number][] = [
          [0, 1],
          [hold, 1],
        ];
        if (L >= 0.5) {
          const N = 16;
          for (let n = 1; n <= N; n++) rings.push([hold + (L * n) / N, (1 + Math.cos((Math.PI * n) / N)) / 2]);
        } else {
          rings[1][0] = len;
        }
        return loftToCorner(wasm, s, filletProfile(R, dv), rings);
      };

      for (const side of [-1, 1]) {
        const yOut = y + (side * ew) / 2; // зовнішня грань косинки (= край вушка)
        const yIn = yOut - side * gt; // грань з боку отвору
        // Вертикальні галтелі косинка–стінка (профіль у площині x–y).
        for (const [yf, dir, outer] of [
          [yOut, side, true],
          [yIn, -side, false],
        ] as const) {
          const rf = outer ? sideFilletR(y, side) : jr;
          if (rf < 0.3) continue;
          // Від верху вушка звужується до нуля на висоті косинки.
          out.push(k(taperedFillet(rf, dir, gl).translate([xo, yf, et - EPS])));
          // Зовнішня внизу продовжує галтель вушка до столу (сталий радіус).
          if (outer) out.push(k(k(filletProfile(rf, dir).extrude(et)).translate([xo, yf, 0])));
        }
      }
      return out;
    }

    for (const y of ys) {
      let prof = plate2d;
      for (const sy of [-1, 1]) {
        const fl = earFillet(y, sy);
        if (fl) prof = k(prof.add(fl));
      }
      add.push(place(k(k(prof.extrude(et)).translate([half, y, 0]))));
      if (gl > 1) {
        const xw = half - t / 2; // якір у товщі стінки
        const xo = half;
        for (const y0 of [y - ew / 2, y + ew / 2 - gt]) {
          const pts: Vec3[] = [];
          for (const yy of [y0, y0 + gt]) {
            pts.push([xw, yy, et - EPS], [xw, yy, et + gl], [xo, yy, et + gl], [xo + gl, yy, et - EPS]);
          }
          add.push(place(k(Manifold.hull(pts))));
        }
        for (const m of gussetWallFillets(y)) add.push(place(m));
      }
      const hx = half + ear / 2;
      cut.push(place(cyl(d.screwHole / 2, -1, et + 2, hx, y)));
      if (p.screws.countersunk) {
        const coneH = Math.min((head - d.screwHole) / 2, et - 0.6);
        cut.push(
          place(k(k(Manifold.cylinder(coneH + EPS, d.screwHole / 2, d.screwHole / 2 + coneH + EPS, SEGMENTS)).translate([hx, y, et - coneH]))),
        );
      }
    }
  }
  return { add, cut };
}
