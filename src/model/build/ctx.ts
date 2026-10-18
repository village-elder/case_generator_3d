/**
 * Контекст збирання моделі: параметри, похідні розміри й спільні помічники
 * (заокруглений прямокутник, призма, пояс і ребра, перенесення на стінку,
 * перфорація, пази висувної кришки). Його отримує кожен крок buildCase.
 */
import type { CrossSection, Manifold, ManifoldToplevel, Vec3 } from "manifold-3d";
import { type Derived, ribPositions } from "../params.js";
import { perfLayout } from "../perforation.js";
import { BAND, CAP, type CaseParams, FIN, PRINT, SLIDE_TIP } from "../schema.js";
import { round2 } from "../derive/util.js";
import { EPS, type HardwarePiece, SEGMENTS, Scope } from "./core.js";

export function makeCtx(wasm: ManifoldToplevel, p: CaseParams, s: Scope, d: Derived, opts: { hardware?: boolean } = {}) {
  const { Manifold, CrossSection } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);

  const clr = d.joinGap; // зазор стику: кришка–фальц або бортик–виїмка
  const { length: L, width: W } = p;
  const { length: oL, width: oW, height: oH } = d.shell;
  const t = d.wall;
  const f = d.floor;
  const r = d.radius;
  const ri = d.innerRadius;
  const zs = d.seamZ;
  const lipH = d.lipHeight;
  const lipT = d.lipThickness;

  /** Прямокутник із заокругленими кутами, центрований у (0,0). */
  const rrect = (len: number, wid: number, rad: number): CrossSection => {
    const rr = Math.max(0.01, Math.min(rad, len / 2 - 0.01, wid / 2 - 0.01));
    const core = k(CrossSection.square([len - 2 * rr, wid - 2 * rr], true));
    return k(core.offset(rr, "Round", 2, SEGMENTS));
  };
  const prism = (cs: CrossSection, z0: number, h: number): Manifold =>
    k(k(cs.extrude(h)).translate([0, 0, z0]));
  const box = (size: Vec3, center: Vec3): Manifold => k(k(Manifold.cube(size, true)).translate(center));
  const cyl = (rad: number, z0: number, h: number, x: number, y: number): Manifold =>
    k(k(Manifold.cylinder(h, rad, rad, SEGMENTS)).translate([x, y, z0]));
  const union = (ms: Manifold[]): Manifold => (ms.length === 1 ? ms[0] : k(Manifold.union(ms)));
  const diff = (a: Manifold, bs: Manifold[]): Manifold => (bs.length ? k(Manifold.difference([a, ...bs])) : a);

  const HW = opts.hardware === true;
  const hw: HardwarePiece[] = [];

  const sliding = p.lid.type === "sliding";
  const capOn = p.lid.type === "slideCap";
  // Висувна: стінки на всю висоту (кришка сидить у пазах усередині).
  // Насувна: стінки до стелі кришки (стоншені над стиком, під спідницею).
  const bodyTop = sliding ? oH : capOn ? oH - f : zs;

  /**
   * Вертикальні ребра жорсткості посиленого кейса між z0 і z1: крок ~40 мм,
   * заходять у стінку на 0,5 мм. Корпус і кришка — ті самі позиції, тож
   * ребро кришки продовжує ребро корпусу через стик.
   */
  /** skipBack — ребро на задній стінці (x) не будувати (напр. під завісою на кришці). */
  const ribs = (z0: number, z1: number, skipBack?: (x: number) => boolean): Manifold[] => {
    const out: Manifold[] = [];
    const rw = PRINT.ribWidth;
    const rd = PRINT.ribDepth;
    const h = z1 - z0;
    const rp = ribPositions(p, t);
    // Галтель між боком ребра й стінкою: профіль у площині xy (квадрат без
    // кола) у кутику (cx, cy), що відкривається в бік (dx, dy); на e заходить
    // у ребро й стінку, щоб грані не збігались.
    const R = PRINT.ribFillet;
    const e = 0.05;
    const fillet = (cx: number, cy: number, dx: number, dy: number): Manifold => {
      const sq = k(k(CrossSection.square([R + e, R + e])).translate([dx > 0 ? -e : -R, dy > 0 ? -e : -R]));
      const cs = k(sq.subtract(k(k(CrossSection.circle(R, SEGMENTS)).translate([dx * R, dy * R]))));
      return k(k(cs.extrude(h)).translate([cx, cy, z0]));
    };
    for (const x of rp.long) {
      for (const sy of [-1, 1]) {
        if (sy < 0 && skipBack?.(x)) continue;
        out.push(box([rw, rd + 0.5, h], [x, sy * (oW / 2 + rd / 2 - 0.25), z0 + h / 2]));
        for (const sx of [-1, 1]) out.push(fillet(x + (sx * rw) / 2, (sy * oW) / 2, sx, sy));
      }
    }
    for (const y of rp.short) {
      for (const sx of [-1, 1]) {
        out.push(box([rd + 0.5, rw, h], [sx * (oL / 2 + rd / 2 - 0.25), y, z0 + h / 2]));
        for (const sy of [-1, 1]) out.push(fillet((sx * oL) / 2, y + (sy * rw) / 2, sx, sy));
      }
    }
    return out;
  };

  // ── Захищений: пояс по стику, ребра врівень із ним, ущільнення ───────
  // Пояс виступає на out: від стику вертикально BAND.h, далі скіс 45° до
  // стінки (на корпусі — донизу, на кришці — догори; друк без підтримок).
  // Ребра — від дна (кришки — від поясу до верху) до поясу, врівень із ним.
  // Ущільнення: посередині товщини поясу (виступ + стінка) — паз у корпусі,
  // гребінь на кришці (без кришки чи з висувною — немає).
  const bandOut = d.variant.band ? d.variant.out : 0;
  const bandCs = bandOut ? rrect(oL + 2 * bandOut, oW + 2 * bandOut, r + bandOut) : null;
  /**
   * Захищений: пояс на кришці (від стику вгору) і на основі (від стику вниз) —
   * однакові правила за висотою h частини від стику до її краю (верху кришки
   * чи низу основи): rest — стінка за скосом поясу (45°): ≤ 0 — скіс доходить
   * до краю; до фаски включно — стінку теж скошено тим самим скосом (без
   * бордюру); в обох випадках (slopeEnd) фаски краю немає, скіс і є фаскою.
   * Ребра (fins) — коли за вертикальною частиною поясу більше 2 мм (з 11 мм).
   */
  const bandSide = (h: number) => {
    const rest = bandOut ? Math.round((h - BAND.h - bandOut) * 100) / 100 : Infinity;
    return { rest, slopeEnd: bandOut > 0 && h > BAND.h && rest <= PRINT.edgeChamfer, fins: bandOut > 0 && h - BAND.h > 2 + 1e-6 };
  };
  const lidBand = bandSide(oH - zs);
  const bodyBand = bandSide(capOn ? zs : bodyTop);
  const shellCs = rrect(oL, oW, r);
  const sealOn = bandOut > 0 && !sliding && !capOn && p.lid.type !== "none";
  /** Кільце посередині поясу шириною w (для паза й гребеня). */
  const sealRing = (w: number) => {
    const mid = (bandOut + t) / 2;
    const a = mid - w / 2;
    const b = mid + w / 2;
    return k(rrect(oL + 2 * bandOut - 2 * a, oW + 2 * bandOut - 2 * a, r + bandOut - a).subtract(rrect(oL + 2 * bandOut - 2 * b, oW + 2 * bandOut - 2 * b, Math.max(0.5, r + bandOut - b))));
  };
  /** Пояс від стику zSeam у бік dir (−1 — донизу, корпус; +1 — догори, кришка), обрізаний [zMin, zMax]. */
  const band = (zSeam: number, dir: 1 | -1, zMin: number, zMax: number): Manifold => {
    const zv = zSeam + dir * BAND.h; // кінець вертикальної частини
    const zc = zv + dir * bandOut; // скіс закінчується на стінці
    const vert = prism(bandCs!, Math.min(zSeam, zv), BAND.h);
    const ch = k(Manifold.hull([prism(bandCs!, dir < 0 ? zv : zv - EPS, EPS), prism(shellCs, dir < 0 ? zc - EPS : zc, EPS)]));
    return k(k(k(Manifold.union([vert, ch])).trimByPlane([0, 0, 1], zMin)).trimByPlane([0, 0, -1], -zMax));
  };
  /**
   * Ребра врівень із поясом між z0 і z1: пари на довгих сторонах, по одному —
   * на коротких; заходять у стінку на 0,5 мм (+ inward, де стінку зрізано скосом).
   */
  const fins = (z0: number, z1: number, inward = 0): Manifold[] => {
    if (z1 - z0 <= EPS) return [];
    const out: Manifold[] = [];
    const h = z1 - z0;
    const inner = 0.5 + inward;
    const depth = bandOut + inner;
    const mid = (bandOut - inner) / 2;
    const pos = ribPositions(p, t);
    for (const x of pos.long) {
      for (const sy of [-1, 1]) out.push(box([FIN.t, depth, h], [x, sy * (oW / 2 + mid), z0 + h / 2]));
    }
    for (const y of pos.short) {
      for (const sx of [-1, 1]) out.push(box([depth, FIN.t, h], [sx * (oL / 2 + mid), y, z0 + h / 2]));
    }
    return out;
  };

  /**
   * Локальні координати стінки (X уздовж стінки, Y вгору від z0, Z назовні
   * від внутрішньої грані) → світові для сторони: long — довга (±y), інакше
   * коротка (±x); sign — знак сторони.
   */
  const onWall = (m: Manifold, long: boolean, sign: number, z0: number): Manifold => {
    if (!long) {
      const r = k(m.rotate([90, 0, 90])); // (X, Y, Z) → (Z, X, Y)
      const moved = k(r.translate([L / 2, 0, z0]));
      return sign > 0 ? moved : k(moved.mirror([1, 0, 0]));
    }
    const r = k(m.rotate([90, 0, 0])); // (X, Y, Z) → (X, −Z, Y)
    const moved = k(r.translate([0, -W / 2, z0]));
    return sign < 0 ? moved : k(moved.mirror([0, 1, 0]));
  };

  // ── Перфорація стінок і дна ───────────────────────────────────────────
  // Розкладка — perfLayout (поля, обхід інших елементів). Отвори поверхні
  // збираються в один 2D-контур, видавлюються й вирізаються одним кроком.
  const perf = perfLayout(p, d);
  const holeSection = (pts: [number, number][]): CrossSection => {
    const pf = p.perforation;
    const sz = pf.size;
    const one = (x: number, y: number): CrossSection => {
      if (pf.pattern === "circle") return k(k(CrossSection.circle(sz / 2, 32)).translate([x, y]));
      if (pf.pattern === "hex") return k(k(k(CrossSection.circle(sz / Math.sqrt(3), 6)).rotate(90)).translate([x, y])); // вершиною вгору
      const rr = sz / 4;
      const c = (cy: number) => k(k(CrossSection.circle(rr, 24)).translate([x, y + cy]));
      return k(CrossSection.hull([c(-(sz - rr)), c(sz - rr)])); // щілина sz/2 × 2·sz
    };
    return k(CrossSection.compose(pts.map(([x, y]) => one(x, y))));
  };

  // ── Висувна кришка: пази й знижена передня стінка ────────────────────
  // Пази — у довгих стінках і задній короткій (−x), від дна паза zb на
  // висоту кришка + 2 зазори; над пазом бортик SLIDE_LIP тримає кришку.
  // Передня коротка стінка (+x) знижена до zb — кришка висувається над нею.
  // Фіксатор: горбик на верху передньої стінки, ямка в кришці над ним.
  const slide = sliding
    ? (() => {
        const gd = p.lid.slideDepth;
        const g = p.lid.slideGap;
        const lt = p.lid.slideThickness;
        const zb = zs; // дно паза = верх передньої стінки
        // Пластина кришки в плані: ззаду й з боків — у пазах (зазор g), задні
        // кути заокруглені, як паз; спереду — на всю ширину паза (він виходить
        // крізь передню стінку прямо) до зовнішнього контуру корпусу (у
        // захищеного — до краю поясу): кут кришки — як кут корпусу, без щілини.
        const back = L / 2 + gd - g;
        const halfW = W / 2 + gd - g;
        const plate = k(
          k(rrect(back + oL / 2 + bandOut, 2 * halfW, Math.max(0.5, ri + gd - g)).translate([(oL / 2 + bandOut - back) / 2, 0])).add(
            k(k(CrossSection.square([oL / 2 + bandOut, 2 * halfW])).translate([0, -halfW])),
          ),
        );
        const plateCs = k(plate.intersect(bandOut ? rrect(oL + 2 * bandOut, oW + 2 * bandOut, r + bandOut) : rrect(oL, oW, r)));
        // Профіль кромки — друк без підтримок: знизу вертикальна ділянка tip,
        // далі скіс 45° до повної товщини; стеля паза — той самий скіс вище на
        // gs (нормальний зазор g). Скіс досягає повної товщини якомога ближче
        // до входу в паз; де висоти бракує — стеля виходить вище за zt і на
        // вході зрізає верхню кромку стінки фаскою.
        const tip = Math.min(lt, Math.max(SLIDE_TIP, lt - gd + g));
        const gs = round2(g * Math.SQRT2);
        // Контур паза на відступі e від внутрішньої грані стінки (спереду —
        // прямо до reach, крізь передню стінку).
        const reach = oL / 2 + d.variant.out + 2;
        const outline = (e: number): CrossSection =>
          k(rrect(L + 2 * e, W + 2 * e, ri + e).add(k(k(CrossSection.square([reach, W + 2 * e])).translate([0, -(W / 2 + e)]))));
        return { gd, g, lt, zb, zt: zb + lt + 2 * g, tip, gs, reach, outline, plateCs, detent: { x: L / 2 + t / 2, r: 0.8 } };
      })()
    : null;

  // ── Насувна кришка: напрямна зовні стінок, упор ззаду, фіксатор ─────
  // Від стику zs до верху стінок top стінка стоншена на inset (спідниця +
  // зазор); гребінь — від tz до top: скіс 45° назовні на tongue, пласка
  // частина flat, скіс назад до верху. Упор — коротка ділянка ззаду (−x)
  // на всю товщину стінки довжиною collar (охоплює заокруглені кути).
  // Спідниця кришки — від skirtX до передньої стінки; горбик фіксатора —
  // на довгих стінках за bumpFromEnd від кінця спідниці.
  const cap = capOn
    ? (() => {
        const g = p.lid.slideGap;
        const inset = CAP.skirt + g;
        const top = oH - f;
        const tz = top - (2 * CAP.tongue + CAP.flat);
        const collar = Math.min(oL / 3, Math.max(6, r + 3));
        const skirtX = -oL / 2 + collar + CAP.endGap;
        // Горбик — на прямій ділянці довгої стінки (не на заокругленні).
        const bumpX = Math.min(skirtX + CAP.bumpFromEnd, oL / 2 - r - CAP.bumpR - 1);
        /** Контур стінки, відступлений усередину на off (кути — з тим самим центром). */
        const inner = (off: number) => rrect(oL - 2 * off, oW - 2 * off, Math.max(0.5, r - off));
        return { g, inset, top, tz, collar, skirtX, bumpX, inner };
      })()
    : null;

  return { wasm, s, p, d, k, Manifold, CrossSection, L, W, oL, oW, oH, t, f, r, ri, zs, lipH, lipT, clr, sliding, bodyTop, rrect, prism, box, cyl, union, diff, HW, hw, bandOut, bandCs, shellCs, lidBand, bodyBand, sealOn, sealRing, band, fins, ribs, onWall, perf, holeSection, slide, cap };
}

export type BuildCtx = ReturnType<typeof makeCtx>;
