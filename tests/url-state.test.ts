import { describe, expect, it } from "vitest";
import { normalizeParams } from "../src/model/params.js";
import { DEFAULT_PARAMS } from "../src/model/schema.js";
import { decodeParams, encodeParams } from "../src/url-state.js";

describe("url-state", () => {
  it("без параметра, зі сміттям чи пошкодженим пейлоадом → типові параметри", () => {
    const def = normalizeParams(DEFAULT_PARAMS);
    expect(decodeParams("")).toEqual(def);
    expect(decodeParams("?t=r&l=160&mg=8x3")).toEqual(def);
    expect(decodeParams("?c=zzz")).toEqual(def);
    expect(decodeParams("?c=1321e0f044129941c0be")).toEqual(def); // CRC не збігся
  });

  it("encode → decode через query-рядок", () => {
    const p = normalizeParams({
      type: "reinforced",
      length: 160,
      lid: { type: "hingePrinted" },
      screws: { enabled: true, left: 2, right: 2, spanShort: 50 },
      standoffs: { enabled: true, boards: [{ spanX: 40, spanY: 30, x: -30 }, { size: "M2", spanX: 20, spanY: 20, x: 40 }] },
      dividers: { type: "bins", rows: 2, cols: 3, removed: ["h0_0"], binCorner: "under" },
    });
    const q = encodeParams(p);
    expect(q).toMatch(/^c=[0-9a-f]+$/);
    expect(decodeParams(`?${q}`)).toEqual(p);
  });
});

describe("завіси з болтами: кількість і відстань у посиланні", () => {
  it("зберігаються; старе посилання без них — 2, рівномірно", () => {
    const p = normalizeParams({ lid: { type: "hingeBolt", hingeCount: 3, hingePitch: 37 } });
    const back = decodeParams(`?${encodeParams(p)}`);
    expect(back.lid.hingeCount).toBe(3);
    expect(back.lid.hingePitch).toBe(37);
    // Посилання, збережене до появи полів (захищений, завіси з болтами).
    const old = decodeParams("?c=4d199082230440ca2659e0c50700089e8c14324d0284a5cb2281e03848288000000a3");
    expect(old.lid.type).toBe("hingeBolt");
    expect(old.lid.hingeCount).toBe(2);
    expect(old.lid.hingePitch).toBe(0);
  });
});
