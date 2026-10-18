import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildCase, Scope } from "../src/model/geometry.js";
import { deriveGeometry, effectiveParams, normalizeParams, ribPositions, type RawParams } from "../src/model/params.js";
import { CAP, PRINT } from "../src/model/schema.js";

let wasm: ManifoldToplevel;

beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

/** Як у зразку Slide Box: зовні 76,8 × 56,8, стінка 3,4, спідниця 6 + стеля 2 (висота — на 0,5 більша: крок 1 мм). */
const REF: RawParams = { length: 70, width: 50, height: 13, wall: 3.4, floor: 2, lid: { type: "slideCap", slideGap: 0.2 } };

function build(raw: RawParams) {
  const p = effectiveParams(normalizeParams(raw));
  const d = deriveGeometry(p);
  const s = new Scope();
  const parts = buildCase(wasm, p, s, d);
  return { p, d, s, parts };
}

describe("насувна кришка", () => {
  it("посилений: ребра й на кришці (на спідниці до верху) і на упорі корпусу; кришка висувається вільно", () => {
    const { p, d, s, parts } = build({ type: "reinforced", lid: { type: "slideCap", slideDetent: false }, handle: { enabled: false } });
    try {
      const body = parts.body!;
      const lid = parts.lid!;
      for (const m of [body, lid]) expect(m.decompose().length).toBe(1);
      const oW = d.shell.width;
      const oH = d.shell.height;
      const x = ribPositions(p, d.wall).long;
      const probe = (px: number, z: number) => s.keep(s.keep(wasm.Manifold.cube([0.6, 0.4, 0.6], true)).translate([px, oW / 2 + PRINT.ribDepth / 2, z]));
      const front = Math.max(...x);
      // Ребро на спідниці кришки біля верху — є; на корпусі під ним (у зоні спідниці) — немає.
      expect(s.keep(lid.intersect(probe(front, oH - 5))).volume()).toBeGreaterThan(0.05);
      // Кінець ребра біля верху скошений (як унизу корпусу): зовні під самим верхом — порожньо.
      expect(s.keep(lid.intersect(probe(front, oH - 0.4))).volume()).toBeLessThan(1e-6);
      expect(s.keep(body.intersect(probe(front, oH - 3))).volume()).toBeLessThan(1e-6);
      // Задня стінка — упор: її ребра на корпусі до верху стінок.
      const y = ribPositions(p, d.wall).short[0];
      const backProbe = s.keep(s.keep(wasm.Manifold.cube([0.4, 0.6, 0.6], true)).translate([-d.shell.length / 2 - PRINT.ribDepth / 2, y, d.seamZ + 3]));
      expect(s.keep(body.intersect(backProbe)).volume()).toBeGreaterThan(0.05);
      expect(s.keep(body.intersect(lid)).volume()).toBeLessThan(0.01);
      for (const dx of [5, 40, 120]) expect(s.keep(body.intersect(s.keep(lid.translate([dx, 0, 0])))).volume()).toBeLessThan(0.01);
    } finally {
      s.free();
    }
  });

  it("зразкові розміри: корпус 15 мм, кришка-ковпак 8 мм, деталі цілі й не перетинаються", () => {
    const { d, s, parts } = build(REF);
    try {
      expect(d.shell.length).toBeCloseTo(76.8, 5);
      expect(d.shell.width).toBeCloseTo(56.8, 5);
      expect(d.seamZ).toBeCloseTo(9, 5);
      expect(d.lidHeight).toBeCloseTo(8, 5);
      const body = parts.body!;
      const lid = parts.lid!;
      for (const m of [body, lid]) {
        expect(m.status()).toBe("NoError");
        expect(m.decompose().length).toBe(1);
      }
      expect(body.boundingBox().max[2]).toBeCloseTo(15, 3);
      expect(lid.boundingBox().min[2]).toBeCloseTo(9 + 0.2, 3);
      expect(lid.boundingBox().max[2]).toBeCloseTo(17, 3);
      // Закрита кришка не заходить у корпус (крім горбиків фіксатора — вони пружинять).
      const noDetent = build({ ...REF, lid: { type: "slideCap", slideGap: 0.2, slideDetent: false } });
      try {
        expect(s.keep(noDetent.parts.body!.intersect(noDetent.parts.lid!)).volume()).toBeLessThan(0.01);
      } finally {
        noDetent.s.free();
      }
    } finally {
      s.free();
    }
  });

  it("кришка зсувається на +x вільно, а на −x — упор", () => {
    const { s, parts, d } = build({ ...REF, lid: { type: "slideCap", slideGap: 0.2, slideDetent: false } });
    try {
      const body = parts.body!;
      const lid = parts.lid!;
      const at = (dx: number) => s.keep(body.intersect(s.keep(lid.translate([dx, 0, 0])))).volume();
      for (const dx of [5, 20, 40, 80]) expect(at(dx)).toBeLessThan(0.01);
      expect(at(-1)).toBeGreaterThan(0.5);
      // Підняти закриту кришку не можна — гребінь тримає спідницю.
      expect(s.keep(body.intersect(s.keep(lid.translate([0, 0, 1])))).volume()).toBeGreaterThan(1);
      expect(d.warnings.lid).toEqual([]);
    } finally {
      s.free();
    }
  });

  it("фіксатор: горбик заходить у паз спідниці закритої кришки й заважає лише на перших міліметрах", () => {
    const { s, parts } = build(REF);
    try {
      const body = parts.body!;
      const lid = parts.lid!;
      const at = (dx: number) => s.keep(body.intersect(s.keep(lid.translate([dx, 0, 0])))).volume();
      expect(at(0)).toBeLessThan(0.01);
      expect(at(4)).toBeGreaterThan(0.01); // гребінь між пазом і пандусом
      expect(at(CAP.bumpFromEnd + 4)).toBeLessThan(0.01);
    } finally {
      s.free();
    }
  });

  it("несумісне вимкнено, складна ручка стає статичною, товщі стінки — з попередженням", () => {
    const p = effectiveParams(normalizeParams({ ...REF, wall: 2, magnets: { enabled: true }, latch: { enabled: true }, cutout: { enabled: true }, handle: { enabled: true, type: "fold" } }));
    expect(p.magnets.enabled).toBe(false);
    expect(p.latch.enabled).toBe(false);
    expect(p.cutout.enabled).toBe(false);
    expect(p.handle.type).toBe("fixed");
    const d = deriveGeometry(p);
    expect(d.wall).toBeGreaterThanOrEqual(CAP.skirt + p.lid.slideGap + CAP.minInner - 1e-9);
    expect(d.warnings.lid.join(" ")).toMatch(/насувної/);
  });
});
