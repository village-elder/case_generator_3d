import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildCase, Scope } from "../src/model/geometry.js";
import { deriveGeometry, effectiveParams, normalizeParams, ribPositions, ribRows, type RawParams } from "../src/model/params.js";
import { decodeParams, encodeParams } from "../src/url-state.js";

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const base = { length: 154, width: 115, height: 50, handle: { enabled: false }, magnets: { enabled: false } } as const;
const vol = (raw: RawParams) => {
  const p = effectiveParams(normalizeParams({ ...base, ...raw }));
  const s = new Scope();
  try {
    const b = buildCase(wasm, p, s).body;
    expect(b.status()).toBe("NoError");
    return b.volume();
  } finally {
    s.free();
  }
};
const row = (count: number, pitch: number, offset: number) => ({ count, pitch, offset });

describe("ребра жорсткості: кількість, крок, від кута", () => {
  it("авто — як було: посилений рівномірно, захищений — пари на ±0,28 довжини", () => {
    const r = normalizeParams({ type: "reinforced", ...base });
    const rp = ribPositions(r, 3.2);
    expect(rp.long.length).toBe(4);
    expect(rp.short.length).toBe(3);
    // Рівномірно: від кута — крок, як між ребрами.
    const half = 154 / 2 + 3.2;
    // (позиції — до 0,5 мм)
    expect(Math.abs(rp.long[3] - (half - (2 * half) / 5))).toBeLessThanOrEqual(0.25);
    const g = normalizeParams({ type: "rugged", ...base });
    expect(ribPositions(g, 2).long).toEqual([-51.5, -34.5, 34.5, 51.5]);
    expect(ribRows(g, 2).long.pitch).toBe(17);
  });

  it("вручну: дзеркально від кутів, непарне — по центру, крок і відступ", () => {
    const p = normalizeParams({ type: "reinforced", ...base, ribs: { manual: true, long: row(5, 20, 15), short: row(2, 10, 30) } });
    const half = 154 / 2 + 3.2;
    // Позиції — до 0,5 мм (стінка дробова; так вушка защіпок і ручок стають на ребра за цілих розмірів).
    const h = (x: number) => Math.round(x * 2) / 2;
    expect(ribPositions(p, 3.2).long).toEqual([-h(half - 35), -h(half - 15), 0, h(half - 15), h(half - 35)].sort((a, b) => a - b));
    expect(ribPositions(p, 3.2).short).toEqual([-h(115 / 2 + 3.2 - 30), h(115 / 2 + 3.2 - 30)]);
    // Ребра, що перетнули б середину, не ставляться.
    const many = normalizeParams({ type: "reinforced", ...base, ribs: { manual: true, long: row(20, 30, 10), short: row(0, 10, 10) } });
    expect(ribPositions(many, 3.2).long.length).toBeLessThan(20);
    expect(ribPositions(many, 3.2).short).toEqual([]);
  });

  for (const type of ["reinforced", "rugged"] as const) {
    it(`${type}: більше ребер — більше пластику, 0 — без ребер`, () => {
      const none = vol({ type, ribs: { manual: true, long: row(0, 17, 20), short: row(0, 17, 20) } });
      const few = vol({ type, ribs: { manual: true, long: row(2, 17, 20), short: row(1, 17, 20) } });
      const many = vol({ type, ribs: { manual: true, long: row(6, 17, 20), short: row(3, 17, 20) } });
      expect(few).toBeGreaterThan(none + 1);
      expect(many).toBeGreaterThan(few + 1);
    });
  }

  it("посилання зберігає ручні ребра; у звичайного — не пишеться", () => {
    const p = normalizeParams({ type: "rugged", ribs: { manual: true, long: row(6, 15, 12), short: row(3, 20, 18) } });
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    const n = normalizeParams({ ribs: { manual: true, long: row(5, 10, 10), short: row(5, 10, 10) } });
    expect(encodeParams(n)).toBe(encodeParams(normalizeParams({})));
  });

  it("захищений: завіси на ±0,28 довжини незалежно від ребер", () => {
    const d = deriveGeometry(effectiveParams(normalizeParams({ type: "rugged", ...base, lid: { type: "hingeBolt" }, ribs: { manual: true, long: row(1, 17, 20), short: row(2, 17, 20) } })));
    expect(d.hinge!.xs).toEqual([-43, 43]);
  });
  it("ребра на заокругленому куті не ставляться: малий кейс без щілин і тунелів", () => {
    for (const type of ["reinforced", "rugged"] as const) {
      const p = effectiveParams(normalizeParams({ type, length: 30, width: 25, height: 15, handle: { enabled: false }, magnets: { enabled: false }, ribs: { manual: true, long: row(4, 4, 0), short: row(3, 4, 2) } }));
      const d = deriveGeometry(p);
      const hw = type === "rugged" ? 1.5 : 2.4;
      const pos = ribPositions(p, d.wall);
      for (const x of pos.long) expect(Math.abs(x) + hw).toBeLessThanOrEqual(p.length / 2 + d.wall - d.radius + 1e-6);
      for (const y of pos.short) expect(Math.abs(y) + hw).toBeLessThanOrEqual(p.width / 2 + d.wall - d.radius + 1e-6);
      const s = new Scope();
      try {
        const { body } = buildCase(wasm, p, s);
        expect(body.genus()).toBe(0);
      } finally {
        s.free();
      }
    }
  });
});
