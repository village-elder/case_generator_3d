/** Фаски країв, що лежать на столі. */
import type { CrossSection, Manifold } from "manifold-3d";
import { ribPositions } from "../params.js";
import { FIN, PRINT } from "../schema.js";
import { type CaseParts, EPS } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { hingeStripZ, ribUnderLidHinge } from "./hinges.js";
import { placeLatch } from "./latch.js";
import { edgeSweep } from "./primitives.js";

/** Фаски по краях, що лежать на столі (низ корпусу, верх кришки); кінці ребер — скіс 45°. */
export function edgeChamfers(c: BuildCtx, parts: CaseParts, lidTop: number): void {
  const { wasm, s, p, d, k, Manifold, CrossSection, oL, oW, oH, t, sliding, box, diff, bandOut, shellCs } = c;
  const ec = PRINT.edgeChamfer;
  /** Ребро на стінці: long — довга сторона (вздовж x), at — позиція, w — ширина, D — виступ. */
  /**
   * w — смуга для перевірок (з запасом 0,5 мм обабіч), cw — ширина зрізу
   * (посилений — з галтелями, захищений — саме ребро, щоб не чіпати пояс
   * поруч), rw — ширина самого ребра.
   */
  type RibZone = { long: boolean; at: number; w: number; cw: number; rw: number; D: number };
  const zones: RibZone[] = [];
  if (d.variant.ribs === "grid") {
    const rp = ribPositions(p, t);
    const w = PRINT.ribWidth + 2 * PRINT.ribFillet + 1;
    const z0 = { w, cw: w, rw: PRINT.ribWidth, D: PRINT.ribDepth };
    zones.push(...rp.long.map((at) => ({ ...z0, long: true, at })), ...rp.short.map((at) => ({ ...z0, long: false, at })));
  }
  if (bandOut) {
    const fp = ribPositions(p, t);
    const w = FIN.t + 1;
    zones.push(
      ...fp.long.map((at) => ({ long: true, at, w, cw: FIN.t, rw: FIN.t, D: bandOut })),
      ...fp.short.map((at) => ({ long: false, at, w, cw: FIN.t, rw: FIN.t, D: bandOut })),
    );
  }
  /** Прямокутник у площині xy біля ребра: u0..u1 — відстань від центру назовні, sg — бік. */
  const zoneRect = (zn: RibZone, sg: number, u0: number, u1: number): CrossSection => {
    const u = sg * (u0 + u1) / 2;
    return k(k(CrossSection.square(zn.long ? [zn.w, u1 - u0] : [u1 - u0, zn.w], true)).translate(zn.long ? [zn.at, u] : [u, zn.at]));
  };
  /**
   * Клин біля низу (z = 0, матеріал над) під площиною 45° z = u − uz
   * (u — відстань від центру назовні), від u = max(half, uz) назовні, шириною
   * w уздовж стінки. Скіс ребра: uz = half − ec — площина фаски стінки,
   * продовжена назовні (лише u ≥ half: стінку під ребром фасує конус, клин
   * починається з тієї ж висоти ec — без сходинки). Фаска кромки ребра:
   * uz = half + D − ec.
   */
  const ribWedge = (zn: RibZone, sg: number, uz: number, w: number): Manifold => {
    const half = zn.long ? oW / 2 : oL / 2;
    const s0 = Math.max(half, uz);
    const far = half + zn.D + 1;
    const tri = k(CrossSection.ofPolygons([[[s0, -1], [far, -1], [far, far - uz], [s0, s0 - uz]]]));
    // (u, z, вздовж) → (вздовж, u, z): ребро на +y; коротка сторона — поворот.
    const wedge = k(k(k(k(tri.extrude(w)).translate([0, 0, -w / 2])).rotate([90, 0, 0])).rotate([0, 0, 90]));
    const side = zn.long ? k(wedge.translate([zn.at, 0, 0])) : k(k(wedge.rotate([0, 0, -90])).translate([0, zn.at, 0]));
    return sg > 0 ? side : k(side.mirror(zn.long ? [0, 1, 0] : [1, 0, 0]));
  };
  // Защіпка й завіси на парі ребер, верх кришки: самі ребра (пара під
  // вушками й ті, що між ними) — без скосів і фасок, на всю товщину стінки,
  // тож ребро врівень із верхом; стінка між ребрами — з фаскою, що
  // впирається в бік ребра. Низ корпусу — як усюди (ребра скошені).
  const inW = d.variant.out + t + 1; // від зовнішньої грані поясу до порожнини й трохи далі
  /** Смуги ребер у зоні з центром c уздовж стінки (локально: x — уздовж, назовні +y від поясу); pair — крок вушок. */
  const ribStrips = (c: number, along: number[], pair: number = FIN.pair) =>
    [...new Set([c - pair / 2, c + pair / 2, ...along.filter((x) => Math.abs(x - c) < (pair + FIN.t) / 2)])].map((x) =>
      box([FIN.t, 80 + inW, oH + 4], [x - c, 40 - inW / 2, oH / 2]),
    );
  const ribsAlong = bandOut ? ribPositions(p, t) : { long: [], short: [] };
  const lidKeep: Manifold[] = [
    ...(d.latch?.fin
      ? d.latch.instances.flatMap((inst) => {
          // Защіпка на довгій стінці (±y) — ребра вздовж x; на короткій — уздовж y.
          const along = inst.n[1] !== 0 ? ribsAlong.long.map((x) => inst.n[1] * x) : ribsAlong.short.map((y) => -inst.n[0] * y);
          return ribStrips(inst.at, along, d.latch!.pair).map((m) => placeLatch(s, m, inst));
        })
      : []),
    ...(d.hinge?.fin
      ? d.hinge.xs.flatMap((cx) => ribStrips(cx, ribsAlong.long).map((m) => k(k(m.mirror([0, 1, 0])).translate([cx, -oW / 2 - d.variant.out, 0]))))
      : []),
  ];
  /**
   * Посилений, завіси на задній стінці: смуга завіси доходить до краю (верху
   * кришки чи низу корпусу; див. hingeStripZ) — ребро під її сегментом не
   * має свого скосу: фаска краю йде по контуру завіси разом із ним, як на
   * завісі без ребра; решта ребер — зі своїм скосом.
   */
  const strips = d.hinge && !d.hinge.fin && d.variant.ribs === "grid" ? hingeStripZ(c) : null;
  const hingeSplit = (zn: RibZone, sg: number, down: boolean): RibZone[] => {
    const hg = d.hinge;
    if (!hg || !strips || !zn.long || sg > 0) return [zn];
    // Кришка: ребра під сегментом завіси немає (ribUnderLidHinge) — і скосу теж.
    if (!down) return ribUnderLidHinge(d, zn.at) ? [] : [zn];
    if (strips.bodyBottom > 0) return [zn];
    const segs = hg.xs.flatMap((cx): [number, number][] => {
      const xa = cx - hg.width / 2;
      const m0 = xa + hg.segment + hg.gap;
      return hg.printed ? [[xa, xa + hg.width]] : [[xa, xa + hg.segment], [m0 + hg.segment + hg.gap, xa + hg.width]];
    });
    // Ребро (з галтелями) під сегментом — усе як частина завіси (без
    // обрізків скосу обабіч сегмента).
    return segs.some(([a, b]) => b > zn.at - zn.cw / 2 && a < zn.at + zn.cw / 2) ? [] : [zn];
  };
  /** Зріз для краю на висоті z: down — низ (матеріал над z), інакше верх. */
  const edgeCut = (m: Manifold, z: number, down: boolean, ribbed: boolean, keepOut: Manifold[] = [], contour?: CrossSection): Manifold => {
    const cs0 = contour ?? k(m.slice(down ? z + 2 * EPS : z - 2 * EPS));
    const cs1 = k(m.slice(down ? z + ec + 0.05 : z - ec - 0.05));
    // Скошуємо лише голі ребра: якщо за ребром на цій площині ще щось є
    // (вушка гвинтів, вушка защіпки чи завіси на парі ребер) — ребро
    // лишається, а фаска йде по контуру того, що на ньому.
    const bevels: Manifold[] = [];
    const rects: CrossSection[] = [];
    const fills: CrossSection[] = [];
    const ribKeep: Manifold[] = [];
    if (ribbed) {
      for (const zn0 of zones) {
        for (const sg of [-1, 1]) for (const zn of hingeSplit(zn0, sg, down)) {
          const half = zn.long ? oW / 2 : oL / 2;
          if (k(cs0.intersect(zoneRect(zn, sg, half + zn.D + 0.3, half + zn.D + 2))).area() > 1e-3) continue;
          // Поруч із ребром на цій площині — пояс (низький кейс): ребро не
          // скошується; фаска — лише по зовнішній кромці ребра, боки рівні;
          // поясу (bw — його виступ тут) — по його контуру, ніби ребра нема.
          // Скіс ребра (площина фаски стінки назовні) зачепив би пояс, якщо
          // той є поруч уже на глибині фаски — тоді ребро лишається цілим.
          // Край захищеного 11…15 мм від стику (скіс поясу доходить до краю) —
          // завжди так; з 16 мм — великий скіс.
          // Пояс охоплює ребро з обох боків; деталь лише з одного боку
          // (смуга завіси поруч) — не пояс.
          const nearBand = (bandOut > 0 && (down ? c.bodyBand.slopeEnd && !c.cap : c.lidBand.slopeEnd)) || [-1, 1].every((dir) => k(cs1.intersect(zoneRect({ ...zn, at: zn.at + dir * (zn.w / 2 + 0.5), w: 1 }, sg, half + 0.05, half + zn.D - 0.05))).area() > 1e-3);
          const sides = [-1, 1].map((dir) => {
            const b = k(cs0.intersect(zoneRect({ ...zn, at: zn.at + dir * (zn.w / 2 + 0.5), w: 1 }, sg, half - 0.05, half + zn.D - 0.05)));
            if (b.area() < 1e-3) return 0;
            const bb = b.bounds();
            const ext = zn.long ? (sg > 0 ? bb.max[1] : -bb.min[1]) : sg > 0 ? bb.max[0] : -bb.min[0];
            return ext - half;
          });
          const bw = Math.min(...sides);
          const cut = { ...zn, w: zn.cw };
          rects.push(zoneRect(cut, sg, half - 0.1, half + zn.D + 1));
          if (nearBand || bw > 0.3) {
            bevels.push(ribWedge(zn, sg, half + zn.D - ec, zn.rw));
            // Саме ребро (і стінку під ним) фаска контуру не чіпає: вона
            // впирається в боки ребра, без канавки й виїмки біля кореня.
            const far = half + zn.D + 2;
            const u0 = half - ec - 1;
            const strip = box(zn.long ? [zn.rw, far - u0, ec + zn.D + 6] : [far - u0, zn.rw, ec + zn.D + 6], zn.long ? [zn.at, sg * (u0 + far) / 2, (ec + zn.D) / 2] : [sg * (u0 + far) / 2, zn.at, (ec + zn.D) / 2]);
            ribKeep.push(strip);
            if (bw > 0.3) fills.push(zoneRect(cut, sg, half - 0.1, half + bw));
          } else bevels.push(ribWedge(zn, sg, half - ec, zn.cw));
        }
      }
    }
    // Лише зовнішні контури (отвори в дні/кришці — без фаски): у отворів
    // сотні ребер, а розгортка конуса по кожному — найдорожча частина.
    const outer = cs0.toPolygons().filter((q) => {
      let a = 0;
      for (let i = 0; i < q.length; i++) a += q[i][0] * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * q[i][1];
      return a > 0;
    });
    // Ребра (з галтелями) обробляє клин — їхній контур замінюємо рівною
    // стінкою (чи поясом, коли він поруч).
    let cs = k(CrossSection.ofPolygons(outer));
    // Посилений: смуга завіси доходить до верху кришки — фаска в межах її
    // сегмента йде по лінії стінки (зрізає верх смуги тим самим скосом), а не
    // обходить тонку смугу контуром (V-виїмка на стику зі стінкою).
    if (!down && strips && strips.lidTop >= oH && d.hinge)
      for (const cx of d.hinge.xs) {
        const m0 = cx - d.hinge.width / 2 + d.hinge.segment + d.hinge.gap;
        rects.push(k(k(CrossSection.square([d.hinge.segment, 30])).translate([m0, -(oW / 2 + 30) + 0.1])));
      }
    if (rects.length) cs = k(k(cs.subtract(k(CrossSection.union(rects)))).add(shellCs));
    if (fills.length) cs = k(cs.add(k(CrossSection.union(fills))));
    cs = k(cs.simplify(0.05));
    const cone = k(k(Manifold.cylinder(ec + 0.5, 0, ec + 0.5, 12)).translate([0, 0, -ec]));
    let sweep = k(edgeSweep(wasm, s, cs, [cone]).mirror([0, 0, 1]));
    if (ribKeep.length) sweep = diff(sweep, ribKeep);
    const cut = bevels.length ? k(Manifold.union([sweep, ...bevels])) : sweep;
    const placed = k((down ? cut : k(cut.mirror([0, 0, 1]))).translate([0, 0, z]));
    // Лишаємо лише смуги, де ребро справді доходить до цієї площини (є
    // матеріал за стінкою), інакше на стінці стирчав би зубчик без фаски.
    const outside = k(cs0.subtract(shellCs));
    const keep = keepOut.filter((m) => k(outside.intersect(k(m.slice(z)))).area() > 1e-3);
    return keep.length ? diff(placed, keep) : placed;
  };
  // Вершини конусів на кутах контуру лишають вироджені уламки нульового
  // об'єму — відкидаємо їх, щоб корпус лишався одним тілом.
  const solid = (m: Manifold): Manifold => {
    const comps = m.decompose();
    if (comps.length < 2) { comps.forEach((c) => c.delete()); return m; }
    const kept = comps.filter((c) => c.volume() > 1e-3);
    comps.filter((c) => !kept.includes(c)).forEach((c) => c.delete());
    return k(Manifold.compose(kept));
  };
  // Захищений: скіс поясу доходить до краю частини (9…15 мм від стику; див.
  // bandSide) — він і є фаскою. Але ребра (з 11 мм) — їхні кінці скошені, як
  // у вищої: фаска лише в межах ребер, скіс поясу без неї. Однаково для низу
  // основи й верху кришки.
  const finZone = (z: number): Manifold => {
    const pos = ribPositions(p, t);
    const far = bandOut + 3;
    return k(Manifold.union([
      ...pos.long.flatMap((x) => [-1, 1].map((sy) => box([FIN.t, 2 * far, 2 * far], [x, sy * oW / 2, z]))),
      ...pos.short.flatMap((y) => [-1, 1].map((sx) => box([2 * far, FIN.t, 2 * far], [sx * oL / 2, y, z]))),
    ]));
  };
  if (!c.bodyBand.slopeEnd || c.cap) parts.body = solid(diff(parts.body, [edgeCut(parts.body, 0, true, true)]));
  else if (c.bodyBand.fins) parts.body = solid(diff(parts.body, [k(edgeCut(parts.body, 0, true, true).intersect(finZone(0)))]));
  // Ребра на кришці — у накладній і насувній (не висувній), до її верху.
  // Висувна: верх кромки в пазах звужений скосом — фаска йде по контуру
  // пластини (там її поглинає скіс, лишається спереду).
  if (parts.lid && !c.lidBand.slopeEnd) parts.lid = solid(diff(parts.lid, [edgeCut(parts.lid, lidTop, false, !sliding && lidTop === oH, lidKeep, c.slide?.plateCs)]));
  else if (parts.lid && c.lidBand.fins) parts.lid = solid(diff(parts.lid, [k(edgeCut(parts.lid, lidTop, false, true, lidKeep).intersect(finZone(oH)))]));
}
