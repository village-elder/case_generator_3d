import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildCase, Scope } from "../src/model/geometry.js";
import { deriveGeometry, effectiveParams } from "../src/model/params.js";
import { blankParams, TEMPLATES, templateParams } from "../src/model/templates.js";
import { decodeParams, encodeParams } from "../src/url-state.js";

let wasm: ManifoldToplevel;

beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

describe("шаблони «Новий кейс»", () => {
  for (const t of TEMPLATES) {
    it(`${t.name}: без попереджень, переживає URL, збирається`, () => {
      const p = templateParams(t);
      const eff = effectiveParams(p);
      const d = deriveGeometry(eff);
      // Інформаційне «стінки потовщено під паз» (висувна) — не проблема.
      const warn = Object.values(d.warnings).flat().filter((w) => !w.startsWith("Стінки потовщено"));
      expect(warn).toEqual([]);
      expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
      const s = new Scope();
      try {
        const parts = buildCase(wasm, eff, s, d);
        expect(parts.body.volume()).toBeGreaterThan(0);
      } finally {
        s.free();
      }
    });
  }

  it("розміри й тип шаблону не обрізаються нормалізацією", () => {
    const tools = templateParams(TEMPLATES.find((t) => t.id === "tools")!);
    expect([tools.length, tools.width, tools.height, tools.type]).toEqual([228, 140, 90, "reinforced"]);
    expect(tools.latch.sides).toMatchObject({ left: true, right: true });
    const sd = templateParams(TEMPLATES.find((t) => t.id === "sd")!);
    expect([sd.lid.type, sd.dividers.rows, sd.dividers.cols]).toEqual(["sliding", 2, 5]);
  });

  it("свій кейс: товщини за типом, без магнітів і ручки", () => {
    const p = blankParams("reinforced", 150, 90, 50);
    expect([p.wall, p.floor, p.magnets.enabled, p.handle.enabled, p.lid.type]).toEqual([3.2, 3, false, false, "overlap"]);
  });
});
