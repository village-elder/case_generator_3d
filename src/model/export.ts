/**
 * src/model/export.ts — від параметрів до готового файлу для завантаження:
 * ZIP з окремими деталями або один STL з деталями поруч.
 */
import type { ManifoldToplevel } from "manifold-3d";
import { zipSync } from "fflate";
import {
  buildBins,
  buildCase,
  buildPieces,
  buildStrips,
  stripForPrint,
  dropToBed,
  latchForPrint,
  latchLocalParts,
  latchPivots,
  placeLatch,
  sideHandleForPrint,
  sideHandleOn,
  sideFoldBail,
  PART_FILE_NAMES,
  printOrient,
  Scope,
  toMeshData,
  type CaseParts,
  type HardwarePiece,
  type MeshData,
  type PartId,
} from "./geometry.js";
import { meshesToStl } from "./stl.js";
import { type WallSide } from "./schema.js";
import type { CaseParams } from "./schema.js";
import { deriveGeometry } from "./params.js";
import { bom, bomText } from "./bom.js";
import type { Manifold, Vec3 } from "manifold-3d";
import type { BinPart, StripPart } from "./geometry.js";

/** Архів ZIP: кожна деталь окремим STL, уже покладена на стіл для друку. */
export interface ExportOptions {
  /** Без розширення. */
  fileName: string;
}

export interface ExportResult {
  data: ArrayBuffer;
  fileName: string;
  mime: string;
  /** Імена деталей у файлі (для тосту «Збережено»). */
  parts: string[];
}

export function exportCase(wasm: ManifoldToplevel, p: CaseParams, opts: ExportOptions): ExportResult {
  const s = new Scope();
  try {
    const built = buildCase(wasm, p, s);
    const ids = (Object.keys(built) as PartId[]).filter((id) => built[id]);
    const flipLid = p.lid.type !== "sliding";
    const d = deriveGeometry(p);
    // Вкладиші — по файлу на кожну форму з кількістю в назві; друкуються
    // як стоять (відкриті догори).
    const entries: { name: string; m: Manifold; copies: number }[] = [];
    for (const id of ids) {
      if (id === "strips" || id === "pieces") {
        const list = id === "strips" ? buildStrips(wasm, s, p, d) : buildPieces(wasm, s, p, d);
        for (const g of groupStrips(list, id === "pieces" ? "перегородка" : "планка")) {
          entries.push({ name: g.name, m: stripForPrint(s, g.part), copies: g.count });
        }
        continue;
      }
      if (id === "bins") {
        for (const g of groupBins(buildBins(wasm, s, p, d))) {
          entries.push({ name: g.name, m: dropToBed(s, g.m), copies: g.count });
        }
        continue;
      }
      if (id === "sideHandles") {
        // Обидві ручки однакові (дзеркальна — та сама деталь): один файл із кількістю.
        const n = d.sideHandles!.sides.length;
        const tag = n > 1 ? `-${n}шт` : "";
        if (d.sideHandles!.fold) {
          // Складна: лише дужка (вушка — частина корпусу); друк пласко.
          entries.push({ name: `бічна-ручка${tag}.stl`, m: dropToBed(s, sideFoldBail(wasm, s, d, false)), copies: n });
          continue;
        }
        entries.push({ name: `бічна-ручка${tag}.stl`, m: sideHandleForPrint(wasm, s, d), copies: n });
        continue;
      }
      const m = id === "latch" ? latchForPrint(wasm, s, d) : printOrient(s, id, built[id]!, flipLid, p.handle.type === "fold");
      entries.push({ name: PART_FILE_NAMES[id], m, copies: 1 });
    }
    for (const e of entries) {
      const st = e.m.status();
      if (st !== "NoError") throw new Error(`Геометрія не зібралась (${st}).`);
    }
    const base = sanitizeFileName(opts.fileName);
    const names = entries.map((e) => e.name);

    const files: Record<string, Uint8Array> = {};
    for (const e of entries) files[e.name] = new Uint8Array(meshesToStl([toMeshData(e.m)], `${base} ${e.name.replace(/\.stl$/, "")}`));
    // Комплект: що друкується й що докупити (як у вкладці «Комплект»).
    files["комплект.txt"] = new TextEncoder().encode(bomText(bom(p, d), base));
    const zip = zipSync(files, { level: 6 });
    return { data: zip.slice().buffer, fileName: `${base}.zip`, mime: "application/zip", parts: names };
  } finally {
    s.free();
  }
}

/**
 * Однакові вкладиші — одна група: «вкладиш-38x39-4шт.stl». Різні форми з
 * однаковим габаритом (Г-подібні) розрізняються літерою.
 */
function groupBins(bins: BinPart[]): { name: string; m: Manifold; count: number }[] {
  const groups = new Map<string, { m: Manifold; count: number; size: [number, number] }>();
  for (const b of bins) {
    const g = groups.get(b.key);
    if (g) g.count++;
    else groups.set(b.key, { m: b.m, count: 1, size: b.size });
  }
  const used = new Map<string, number>();
  return [...groups.values()].map((g) => {
    const dims = `${Math.round(g.size[0])}x${Math.round(g.size[1])}`;
    const n = used.get(dims) ?? 0;
    used.set(dims, n + 1);
    const tag = n ? `-${String.fromCharCode(97 + n)}` : "";
    return { name: `вкладиш-${dims}${tag}${g.count > 1 ? `-${g.count}шт` : ""}.stl`, m: g.m, count: g.count };
  });
}

/**
 * Однакові планки / знімні перегородки — один файл:
 * «планка-довга-119мм-2шт.stl», «перегородка-78мм-2шт.stl».
 */
function groupStrips(strips: StripPart[], kind: "планка" | "перегородка" = "планка"): { name: string; part: StripPart; count: number }[] {
  const groups = new Map<string, { part: StripPart; count: number }>();
  for (const sp of strips) {
    const g = groups.get(sp.key);
    if (g) g.count++;
    else groups.set(sp.key, { part: sp, count: 1 });
  }
  const used = new Map<string, number>();
  return [...groups.values()].map((g) => {
    const base = kind === "планка" ? `планка-${g.part.long ? "довга" : "коротка"}-${Math.round(g.part.length)}мм` : `перегородка-${Math.round(g.part.length)}мм`;
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    const tag = n ? `-${String.fromCharCode(97 + n)}` : "";
    return { name: `${base}${tag}${g.count > 1 ? `-${g.count}шт` : ""}.stl`, part: g.part, count: g.count };
  });
}

export function sanitizeFileName(name: string): string {
  const cleaned = name.trim().replace(/\.(stl|zip)$/i, "").replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-");
  return cleaned || "case";
}

export interface PreviewPart {
  id: PartId;
  mesh: MeshData;
  /** Защіпка: вісь, навколо якої вона відкидається назовні. */
  /** Защіпка: вісь відкидання назовні й нормаль стінки (куди відходить при рознесенні). */
  pivot?: { origin: Vec3; axis: Vec3; out: Vec3 };
  /** Бічна ручка: її стінка. */
  side?: WallSide;
  /** Защіпка з гачком — на вушках кришки: рухається з нею. */
  upper?: boolean;
}

export interface PreviewResult {
  parts: PreviewPart[];
  /** Покупне кріплення (гвинти, гайки) — опис для прев'ю. */
  hardware: HardwarePiece[];
  /** Сумарний об'єм пластику, мм³. */
  volume: number;
}

/** Деталі в зібраному положенні — для 3D-прев'ю. */
export function previewCase(wasm: ManifoldToplevel, p: CaseParams): PreviewResult {
  const s = new Scope();
  try {
    const built = buildCase(wasm, p, s, deriveGeometry(p), { hardware: true });
    const ids = (Object.keys(built) as (keyof CaseParts)[]).filter((id): id is PartId => id !== "hardware" && !!built[id]);
    let volume = 0;
    const parts: PreviewPart[] = ids.flatMap((id): PreviewPart[] => {
      const m = built[id]!;
      const st = m.status();
      if (st !== "NoError") throw new Error(`Геометрія не зібралась (${st}).`);
      volume += m.volume();
      if (id === "sideHandles") {
        // Кожна ручка окремо — щоб у прев'ю рознести їх убік від своїх стінок.
        const dd = deriveGeometry(p);
        return dd.sideHandles!.sides.map((side) => ({ id, mesh: toMeshData(sideHandleOn(wasm, s, dd, side)), side }));
      }
      if (id !== "latch") return [{ id, mesh: toMeshData(m) }];
      // Кожна защіпка окремо — щоб у прев'ю відкидати її навколо своєї осі.
      const d = deriveGeometry(p);
      const local = latchLocalParts(wasm, s, d).latch;
      return latchPivots(d).map((pivot, i) => {
        const one = placeLatch(s, local, d.latch!.instances[i]);
        return { id, mesh: toMeshData(one), pivot, upper: d.latch!.fin };
      });
    });
    // Кріплення — окремо: не входить в об'єм пластику.
    // Кріплення — лише опис (прев'ю малює саме), не входить в об'єм пластику.
    return { parts, volume, hardware: built.hardware ?? [] };
  } finally {
    s.free();
  }
}
