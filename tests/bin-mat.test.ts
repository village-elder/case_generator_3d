import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { unzipSync } from "fflate";
import { buildCase, Scope } from "../src/model/geometry.js";
import { exportCase } from "../src/model/export.js";
import { bom } from "../src/model/bom.js";
import { decodeCase, encodeCase } from "../src/model/codec.js";
import { deriveGeometry, effectiveParams, normalizeParams, type RawParams } from "../src/model/params.js";
import { BIN_RIDGE } from "../src/model/schema.js";

let wasm: ManifoldToplevel;

beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const BINS: RawParams = { length: 120, width: 80, height: 40, dividers: { type: "bins", rows: 2, cols: 3, binGrid: true } };
const MAT: RawParams = { ...BINS, dividers: { ...BINS.dividers, binMat: true } };

function build(raw: RawParams) {
  const p = effectiveParams(normalizeParams(raw));
  const s = new Scope();
  return { p, s, parts: buildCase(wasm, p, s, deriveGeometry(p)) };
}

describe("сітка під вкладиші окремою деталлю", () => {
  it("відкрита решітка з рамкою: одне тіло, без підкладки, не перетинає корпус і вкладиші; на дні корпусу ребер немає", () => {
    const inBody = build(BINS);
    const sep = build(MAT);
    try {
      expect(inBody.parts.binMat).toBeUndefined();
      const mat = sep.parts.binMat!;
      expect(mat.status()).toBe("NoError");
      expect(mat.decompose().length).toBe(1);
      const bb = mat.boundingBox();
      const f = deriveGeometry(sep.p).floor;
      expect(bb.min[2]).toBeCloseTo(f, 3);
      expect(bb.max[2]).toBeLessThanOrEqual(f + BIN_RIDGE + 0.3);
      // Решітка, а не пластина: пластику — до 15 % від суцільної плити такої ж висоти.
      const plate = (bb.max[0] - bb.min[0]) * (bb.max[1] - bb.min[1]) * BIN_RIDGE;
      expect(mat.volume()).toBeLessThan(plate * 0.15);
      const vol = (a: typeof mat, b: typeof mat) => sep.s.keep(a.intersect(b)).volume();
      expect(vol(mat, sep.parts.body!)).toBeLessThan(0.01);
      expect(vol(mat, sep.parts.bins!)).toBeLessThan(0.01);
      expect(sep.parts.body!.volume()).toBeLessThan(inBody.parts.body!.volume());
      // Вкладиші — на дні, як і з сіткою в корпусі.
      expect(sep.parts.bins!.boundingBox().min[2]).toBeCloseTo(f, 3);
    } finally {
      inBody.s.free();
      sep.s.free();
    }
  });

  it("один ряд: паралельні ребра зв'язує рамка — одна деталь", () => {
    const { s, parts } = build({ ...MAT, dividers: { type: "bins", rows: 1, cols: 4, binGrid: true, binMat: true } });
    try {
      expect(parts.binMat!.decompose().length).toBe(1);
      expect(s.keep(parts.binMat!.intersect(parts.bins!)).volume()).toBeLessThan(0.01);
    } finally {
      s.free();
    }
  });

  it("об'єднані комірки: решітка ціла й не заходить під вкладиші", () => {
    const { s, parts } = build({ ...MAT, dividers: { type: "bins", rows: 2, cols: 3, removed: ["h0_0", "h0_2", "v0_0", "v1_1"], binGrid: true, binMat: true } });
    try {
      expect(parts.binMat!.decompose().length).toBe(1);
      expect(s.keep(parts.binMat!.intersect(parts.bins!)).volume()).toBeLessThan(0.01);
    } finally {
      s.free();
    }
  });

  it("зі стійками чи кріпленнями в дні — вкладиші й сітка не будуються, у панелі попередження", () => {
    for (const extra of [{ standoffs: { enabled: true } }, { floorMounts: { enabled: true } }]) {
      const { s, parts } = build({ ...MAT, ...extra });
      try {
        expect(parts.bins).toBeUndefined();
        expect(parts.binMat).toBeUndefined();
      } finally {
        s.free();
      }
      expect(deriveGeometry(normalizeParams({ ...MAT, ...extra })).warnings.dividers.join(" ")).toMatch(/не показано/);
    }
  });

  it("в архіві й комплекті — сітка-дна.stl; у посиланні — зберігається, старі посилання — сітка в корпусі", () => {
    const p = normalizeParams(MAT);
    const zip = unzipSync(new Uint8Array(exportCase(wasm, p, { fileName: "t" }).data));
    expect(Object.keys(zip)).toContain("сітка-дна.stl");
    expect(bom(p, deriveGeometry(p)).print.some((x) => x.file === "сітка-дна.stl")).toBe(true);
    expect(decodeCase(encodeCase(p).hex).dividers.binMat).toBe(true);
    expect(decodeCase(encodeCase(normalizeParams(BINS)).hex).dividers.binMat).toBe(false);
  });
});
