/**
 * src/model/build/build.ts — збирання кейса: конвеєр кроків у фіксованому
 * порядку (порядок булевих операцій зберігає геометрію незмінною). Кожен
 * крок — окремий модуль, що отримує спільний контекст (ctx.ts).
 */
import type { Manifold, ManifoldToplevel } from "manifold-3d";
import { type Derived, buildableParams, deriveGeometry } from "../params.js";
import { type CaseParams } from "../schema.js";
import { buildBinMat } from "./bin-mat.js";
import { buildBins, buildTray } from "./bins.js";
import { edgeChamfers } from "./chamfer.js";
import { type CaseParts, type HardwarePiece, Scope } from "./core.js";
import { type BuildCtx, makeCtx } from "./ctx.js";
import { buildPieces, buildStrips } from "./dividers.js";
import { foldHandle, staticHandle } from "./handles.js";
import { hinges } from "./hinges.js";
import { interior } from "./interior.js";
import { latches } from "./latch.js";
import { magnets } from "./magnets.js";
import { perforateBody, perforateLid, slideGrooves, wallOpenings } from "./openings.js";
import { bodyShell, lidShell, stackBottom } from "./shell.js";
import { sideFoldMounts, sideHandleOn, sideStaticMounts } from "./side-handles.js";

/** Окремі деталі всередині (вкладиші, планки, знімні перегородки, лоток) — і до кейса без кришки. */
function looseParts(c: BuildCtx, parts: CaseParts): CaseParts {
  const { wasm, s, p, d, union } = c;
  if (d.dividers && p.dividers.type === "bins") {
    const bins = buildBins(wasm, s, p, d);
    if (bins.length) parts.bins = union(bins.map((b) => b.m));
  }
  if (d.dividers && p.dividers.type === "grid") {
    const strips = buildStrips(wasm, s, p, d);
    if (strips.length) parts.strips = union(strips.map((b) => b.m));
  }
  if (d.dividers && p.dividers.type === "removable") {
    const ps = buildPieces(wasm, s, p, d);
    if (ps.length) parts.pieces = union(ps.map((b) => b.m));
  }
  const mat = buildBinMat(c);
  if (mat) parts.binMat = mat;
  const tray = buildTray(wasm, s, p, d);
  if (tray) parts.tray = tray;
  return parts;
}

export function buildCase(
  wasm: ManifoldToplevel,
  p: CaseParams,
  s: Scope,
  d: Derived = deriveGeometry(p),
  opts: { hardware?: boolean } = {},
): CaseParts {
  // Деталі в конфлікті (див. попередження) у модель не йдуть.
  const q = buildableParams(p, d);
  if (q !== p) [p, d] = [q, deriveGeometry(q)];
  const c = makeCtx(wasm, p, s, d, opts);
  const { k, union, HW, hw, slide } = c;

  // Корпус і все, що в ньому та на ньому.
  let body = bodyShell(c);
  body = wallOpenings(c, body);
  body = interior(c, body);
  body = perforateBody(c, body);
  body = slideGrooves(c, body);
  if (p.lid.type === "none") return looseParts(c, { body: stackBottom(c, body) });

  // Кришка й те, що з'єднує її з корпусом.
  let { lid, lidTop, lidPlate } = lidShell(c);
  ({ body, lid } = hinges(c, body, lid));
  ({ body, lid } = magnets(c, body, lid));
  let handle: Manifold | undefined;
  if (p.handle.enabled && p.handle.type === "fold" && !slide) ({ lid, handle } = foldHandle(c, lid));
  else if (p.handle.enabled) ({ lid, handle } = staticHandle(c, lid, lidTop, lidPlate));
  lid = perforateLid(c, lid, lidTop, lidPlate);

  // Бічні ручки: кріплення на корпусі (і для прев'ю) — на кожній вибраній стінці.
  const sh = d.sideHandles;
  const hwSide: HardwarePiece[] = [];
  if (sh) body = sh.fold ? sideFoldMounts(c, body, hwSide) : sideStaticMounts(c, body, hwSide);

  const parts: CaseParts = { body, lid };
  if (HW && sh) hw.push(...hwSide);
  if (sh) parts.sideHandles = union(sh.sides.map((side) => sideHandleOn(wasm, s, d, side)));
  if (handle) parts.handle = handle;
  looseParts(c, parts);
  if (d.latch && lid) latches(c, parts, body, lid);
  edgeChamfers(c, parts, lidTop);
  if (HW && hw.length) parts.hardware = hw;
  return parts;
}
