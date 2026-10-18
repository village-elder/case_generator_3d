/**
 * Сітка під вкладиші окремою деталлю — відкрита решітка без підкладки: усе,
 * що лишається на дні під нижніми фасками вкладишів із зазором 0,3 мм (по
 * нормалі). Тобто шар заввишки BIN_RIDGE мінус оболонки вкладишів, розширені
 * на зазор: між вкладишами виходять ті самі тригранні ребра 45°, що й сітка в
 * корпусі, біля стінок — рамка, що зв'язує їхні кінці, а у вузлах і біля
 * заокруглених кутів вкладишів — заокруглення того самого радіуса. Від стінки
 * — зазор BIN_MAT_WALL_GAP. Вирізи навколо кріплень у дні й стійок під плату.
 * Вкладиші стоять на дні, як і з сіткою в корпусі. Друкується як лежить.
 */
import type { Manifold } from "manifold-3d";
import { hasBinMat } from "../dividers.js";
import { BIN_GAP, BIN_MAT_WALL_GAP, BIN_RIDGE, STRIP_SLOT_GAP } from "../schema.js";
import { binRidgeSegments, buildBins } from "./bins.js";
import { EPS, SEGMENTS } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { innerWallGap } from "./dividers.js";

export function buildBinMat(c: BuildCtx): Manifold | null {
  const { wasm, s, p, d, k, Manifold, CrossSection, L, W, ri, f, box, union, diff } = c;
  if (!d.dividers || !hasBinMat(p)) return null;
  // Від стінки (у штабелі — за поребриком) із зазором.
  const u0 = innerWallGap(p, d) - BIN_GAP + BIN_MAT_WALL_GAP;
  const rc = Math.max(0.01, ri - u0);
  const cs = k(k(CrossSection.square([L - 2 * u0 - 2 * rc, W - 2 * u0 - 2 * rc], true)).offset(rc, "Round", 2, SEGMENTS));
  const layer = k(k(cs.extrude(BIN_RIDGE)).translate([0, 0, f]));
  // Оболонки вкладишів, розширені так, щоб скіс фаски відійшов на зазор по нормалі.
  const shells = buildBins(wasm, s, p, d, STRIP_SLOT_GAP * Math.SQRT2).map((b) => b.m);

  // Кріплень у дні й стійок тут не буває: вкладиші з ними не будуються (конфлікт).
  const cuts: Manifold[] = [...shells];
  // Опуклі кути у вузлах (зовнішній кут «Г», вільний кінець ребра): під
  // гострим внутрішнім кутом вкладиша вони теж гострі — заокруглюємо конусом
  // 45° того ж профілю, що й ребро. Чверть біля вузла, з якої не виходить
  // жодне з двох суміжних ребер, — мінус конус.
  const dirs = new Map<string, { x: number; y: number; d: Set<string> }>();
  for (const sg of binRidgeSegments(p)) {
    for (const [u, sgn] of [[sg.u0, 1], [sg.u1, -1]] as const) {
      const [x, y] = sg.v ? [sg.pos, u] : [u, sg.pos];
      const key = `${x.toFixed(3)},${y.toFixed(3)}`;
      const n = dirs.get(key) ?? { x, y, d: new Set<string>() };
      n.d.add(sg.v ? `0,${sgn}` : `${sgn},0`);
      dirs.set(key, n);
    }
  }
  const R = BIN_RIDGE + 0.1;
  for (const n of dirs.values()) {
    if (Math.abs(Math.abs(n.x) - L / 2) < 0.01 || Math.abs(Math.abs(n.y) - W / 2) < 0.01) continue; // біля стінки — рамка
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        if (n.d.has(`${sx},0`) || n.d.has(`0,${sy}`)) continue;
        const q = box([R, R, BIN_RIDGE + 2], [n.x + (sx * R) / 2, n.y + (sy * R) / 2, f + BIN_RIDGE / 2]);
        cuts.push(diff(q, [k(k(Manifold.cylinder(BIN_RIDGE + EPS, BIN_RIDGE, 0, SEGMENTS)).translate([n.x, n.y, f - EPS / 2]))]));
      }
    }
  }
  const mat = diff(layer, [union(cuts)]);
  // Уламки нульового об'єму (дотики оболонок) — геть, лишається одна решітка.
  const comps = mat.decompose().map((m) => k(m));
  const kept = comps.filter((m) => m.volume() > 0.05);
  if (!kept.length) return null;
  return kept.length === comps.length ? mat : union(kept);
}
