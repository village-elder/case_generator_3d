import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { unzipSync } from "fflate";

/** Лише STL з архіву (без комплект.txt). */
function unzipStl(data: Uint8Array): Record<string, Uint8Array> {
  return Object.fromEntries(Object.entries(unzipSync(data)).filter(([n]) => n.endsWith(".stl")));
}
import { exportCase, previewCase, sanitizeFileName } from "../src/model/export.js";
import { normalizeParams } from "../src/model/params.js";
import { meshesToStl, triangleCount } from "../src/model/stl.js";

let wasm: ManifoldToplevel;

beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

/** Читає бінарний STL: кількість трикутників і межі по осях. */
function readStl(buf: ArrayBuffer | Uint8Array) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const n = dv.getUint32(80, true);
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let t = 0; t < n; t++) {
    for (let v = 0; v < 3; v++) {
      for (let a = 0; a < 3; a++) {
        const x = dv.getFloat32(84 + t * 50 + 12 + v * 12 + a * 4, true);
        min[a] = Math.min(min[a], x);
        max[a] = Math.max(max[a], x);
      }
    }
  }
  return { n, bytes: u8.byteLength, min, max };
}

describe("meshesToStl", () => {
  it("пише заголовок, кількість, нормаль і вершини", () => {
    const tri = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]) };
    const buf = meshesToStl([tri, tri]);
    const dv = new DataView(buf);
    expect(buf.byteLength).toBe(84 + 2 * 50);
    expect(dv.getUint32(80, true)).toBe(2);
    expect([dv.getFloat32(84, true), dv.getFloat32(88, true), dv.getFloat32(92, true)]).toEqual([0, 0, 1]);
    expect(dv.getFloat32(84 + 12 + 12, true)).toBe(1);
    expect(triangleCount([tri, tri])).toBe(2);
  });
});

describe("exportCase", () => {
  const p = normalizeParams({ screws: { enabled: true } });

  it("ZIP: окремий STL на кожну деталь, деталі стоять на столі", () => {
    const res = exportCase(wasm, p, { fileName: "test" });
    expect(res.fileName).toBe("test.zip");
    const files = unzipStl(new Uint8Array(res.data));
    expect(Object.keys(files).sort()).toEqual(["корпус.stl", "кришка.stl", "ручка.stl"].sort());
    // Комплект — поруч у тому самому архіві.
    const txt = new TextDecoder().decode(unzipSync(new Uint8Array(res.data))["комплект.txt"]);
    expect(txt).toMatch(/ДРУКУЄТЬСЯ/);
    expect(txt).toMatch(/Магніт неодимовий Ø8 × 3 мм × 8/);
    for (const data of Object.values(files)) {
      const s = readStl(data);
      expect(s.bytes).toBe(84 + 50 * s.n);
      expect(s.n).toBeGreaterThan(12);
      expect(s.min[2]).toBeCloseTo(0, 4);
    }
  });

});

describe("previewCase", () => {
  it("повертає деталі й сумарний об'єм", () => {
    const res = previewCase(wasm, normalizeParams({ handle: { enabled: false }, magnets: { enabled: false } }));
    expect(res.parts.map((x) => x.id)).toEqual(["body", "lid"]);
    // Оболонка 124×84×44 мінус порожнина 120×80×40 (мінус заокруглення) ≈ 74 см³.
    expect(res.volume / 1000).toBeGreaterThan(60);
    expect(res.volume / 1000).toBeLessThan(90);
  });

  it("защіпки — окремими деталями з осями відкидання", () => {
    const res = previewCase(wasm, normalizeParams({ handle: { enabled: false }, latch: { enabled: true, sides: { front: false, left: true, right: true } } }));
    const latches = res.parts.filter((x) => x.id === "latch");
    expect(latches).toHaveLength(2);
    expect(latches.every((x) => x.pivot)).toBe(true);
  });
});

describe("експорт вкладишів", () => {
  it("ZIP: однакові вкладиші — один файл із кількістю", () => {
    const pl = normalizeParams({ handle: { enabled: false }, magnets: { enabled: false }, dividers: { type: "bins", rows: 2, cols: 3 } });
    const files = unzipStl(new Uint8Array(exportCase(wasm, pl, { fileName: "t" }).data));
    const names = Object.keys(files).filter((n) => n.startsWith("вкладиш")).sort();
    // Кутові 4 (39,25 × 39,25) і середні 2 (39,5 × 39,25) — дві форми.
    expect(names).toHaveLength(2);
    expect(names.some((n) => n.endsWith("-4шт.stl"))).toBe(true);
    expect(names.some((n) => n.endsWith("-2шт.stl"))).toBe(true);
    for (const n of names) expect(readStl(files[n]).min[2]).toBeCloseTo(0, 4);
  });
});

describe("експорт решітки", () => {
  it("ZIP: довгі й короткі планки — по файлу з кількістю, лежать плиском", () => {
    const pl = normalizeParams({ handle: { enabled: false }, magnets: { enabled: false }, dividers: { type: "grid", rows: 3, cols: 3 } });
    const files = unzipStl(new Uint8Array(exportCase(wasm, pl, { fileName: "t" }).data));
    const names = Object.keys(files).filter((n) => n.startsWith("планка")).sort();
    expect(names).toEqual(["планка-довга-119мм-2шт.stl", "планка-коротка-79мм-2шт.stl"]);
    for (const n of names) {
      const st = readStl(files[n]);
      expect(st.min[2]).toBeCloseTo(0, 4);
      expect(st.max[2]).toBeCloseTo(1.6, 3);
    }
  });
});

describe("експорт знімних перегородок", () => {
  it("ZIP: шматки за формою з кількістю, лежать плиском", () => {
    const pl = normalizeParams({ handle: { enabled: false }, magnets: { enabled: false }, dividers: { type: "removable", rows: 2, cols: 3 } });
    const files = unzipStl(new Uint8Array(exportCase(wasm, pl, { fileName: "t" }).data));
    const names = Object.keys(files).filter((n) => n.startsWith("перегородка")).sort();
    // Довга суцільна (напрямні з обох боків — стоячи) + 4 однакові короткі (плиском).
    const long = names.find((n) => !/-\d+шт\.stl$/.test(n))!;
    const short = names.find((n) => n.endsWith("-4шт.stl"))!;
    expect(names).toHaveLength(2);
    expect(readStl(files[short]).max[2]).toBeCloseTo(1.6, 3);
    expect(readStl(files[long]).max[2]).toBeGreaterThan(10);
  });
});

describe("експорт із защіпкою", () => {
  it("ZIP містить защіпка.stl з обома защіпками на столі", () => {
    const pl = normalizeParams({ handle: { enabled: false }, latch: { enabled: true, sides: { front: false, left: true, right: true } } });
    const files = unzipStl(new Uint8Array(exportCase(wasm, pl, { fileName: "t" }).data));
    expect(Object.keys(files).sort()).toEqual(["защіпка.stl", "корпус.stl", "кришка.stl"].sort());
    const st = readStl(files["защіпка.stl"]);
    expect(st.min[2]).toBeCloseTo(0, 4);
    expect(st.max[2]).toBeCloseTo(20, 1);
  });
});

describe("sanitizeFileName", () => {
  it("прибирає розширення й заборонені символи", () => {
    expect(sanitizeFileName(" my/case.stl ")).toBe("my-case");
    expect(sanitizeFileName("кейс:1.zip")).toBe("кейс-1");
    expect(sanitizeFileName("   ")).toBe("case");
  });
});
