/**
 * Еталон геометрії: для набору характерних кейсів (усі шаблони + «важкі»
 * поєднання елементів) — об'єм і габарит кожної деталі прев'ю, розташування
 * покупного кріплення й перелік файлів архіву. Страховка для рефакторингу:
 * будь-яка ненавмисна зміна геометрії тут видно.
 *
 * Оновити еталон (лише коли геометрію змінено свідомо):
 *   UPDATE_SNAPSHOT=1 npx vitest run tests/snapshot.test.ts
 */
import { readFileSync, writeFileSync, existsSync } from "fs";
import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { exportCase, previewCase } from "../src/model/export.js";
import { normalizeParams, type RawParams } from "../src/model/params.js";
import { TEMPLATES, templateParams } from "../src/model/templates.js";
import type { CaseParams } from "../src/model/schema.js";
import { unzipSync } from "fflate";

const FILE = new URL("./fixtures/geometry-snapshot.json", import.meta.url);
const UPDATE = !!process.env.UPDATE_SNAPSHOT;

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const ALL: RawParams = {
  magnets: { enabled: true },
  handle: { enabled: true },
  screws: { enabled: true, left: 2, right: 2 },
  floorMounts: { enabled: true },
  standoffs: { enabled: true, boards: [{ size: "M3", hole: "insert", count: 4 }] },
  perforation: { enabled: true },
};

const CASES: [string, RawParams][] = [
  ["типовий", {}],
  ["усе ввімкнено", ALL],
  ["посилений, завіси з болтом, бічні складні, лоток, знімні", { type: "reinforced", lid: { type: "hingeBolt" }, sideHandles: { enabled: true, type: "fold" }, tray: { enabled: true }, dividers: { type: "removable", rows: 2, cols: 3 } }],
  ["захищений, друковані завіси, защіпки з гачком 4 сторони", { type: "rugged", lid: { type: "overlap" }, latch: { enabled: true, style: "clip", sides: { front: true, back: true, left: true, right: true } }, magnets: { enabled: true, diameter: 3, thickness: 2 } }],
  ["захищений, болти, 2 защіпки з відстанню, ребра вручну", { type: "rugged", lid: { type: "hingeBolt" }, latch: { enabled: true, style: "clip", perLong: 2, gapLong: 70, width: 26 }, ribs: { manual: true, long: { count: 6, pitch: 15, offset: 12 }, short: { count: 3, pitch: 20, offset: 18 } } }],
  ["низький захищений", { type: "rugged", length: 110, width: 80, height: 16 }],
  ["висувна, вкладиші", { lid: { type: "sliding" }, dividers: { type: "bins", rows: 2, cols: 2 }, magnets: { enabled: true } }],
  ["без кришки, решітка", { lid: { type: "none" }, dividers: { type: "grid", rows: 3, cols: 2 } }],
  ["відкидні защіпки з боків, складна ручка, виріз", { latch: { enabled: true, sides: { front: false, left: true, right: true } }, handle: { enabled: true, type: "fold" }, cutout: { enabled: true }, handHoles: { enabled: true } }],
  ["картриджі Switch", { length: 28, width: 66, height: 22, magnets: { enabled: false }, handle: { enabled: false }, dividers: { type: "fixed", rows: 2, cols: 5, manual: true, height: 12 } }],
];

const r = (n: number) => Math.round(n * 100) / 100;

/** Об'єм і габарит сітки (знакова сума тетраедрів). */
function meshStats(mesh: { positions: Float32Array; indices: Uint32Array }) {
  const p = mesh.positions;
  let v = 0;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], p[i + k]);
    max[k] = Math.max(max[k], p[i + k]);
  }
  const ix = mesh.indices;
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3;
    v += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return { volume: r(v), min: min.map(r), max: max.map(r) };
}

function snapshotOf(p: CaseParams) {
  const pv = previewCase(wasm, p);
  const parts = pv.parts.map((x) => ({ id: x.id, ...meshStats(x.mesh) }));
  const hardware = pv.hardware.map((h) => ({ kind: h.shape.kind, at: h.at.map(r), axis: h.axis.map((a) => Math.round(a) || 0) }));
  const files = Object.keys(unzipSync(new Uint8Array(exportCase(wasm, p, { fileName: "s" }).data))).sort();
  return { parts, hardware, files };
}

const all: [string, CaseParams][] = [
  ...TEMPLATES.map((t): [string, CaseParams] => [`шаблон ${t.id}`, templateParams(t)]),
  ...CASES.map(([n, raw]): [string, CaseParams] => [n, normalizeParams(raw)]),
];

describe("еталон геометрії", () => {
  const saved: Record<string, unknown> = existsSync(FILE) && !UPDATE ? JSON.parse(readFileSync(FILE, "utf8")) : {};
  const fresh: Record<string, unknown> = {};
  for (const [name, p] of all) {
    it(name, () => {
      const snap = snapshotOf(p);
      fresh[name] = snap;
      if (UPDATE) {
        writeFileSync(FILE, JSON.stringify(fresh, null, 1) + "\n");
        return;
      }
      const exp = saved[name] as ReturnType<typeof snapshotOf>;
      expect(exp, "немає в еталоні — UPDATE_SNAPSHOT=1").toBeDefined();
      expect(snap.files).toEqual(exp.files);
      expect(snap.parts.map((x) => x.id)).toEqual(exp.parts.map((x) => x.id));
      snap.parts.forEach((x, i) => {
        const e = exp.parts[i];
        expect(Math.abs(x.volume - e.volume), `${x.id}: об'єм`).toBeLessThan(Math.max(0.05, Math.abs(e.volume) * 1e-4));
        x.min.forEach((v, k) => expect(Math.abs(v - e.min[k]), `${x.id}: min`).toBeLessThan(0.02));
        x.max.forEach((v, k) => expect(Math.abs(v - e.max[k]), `${x.id}: max`).toBeLessThan(0.02));
      });
      expect(snap.hardware).toEqual(exp.hardware);
    }, 120000);
  }
});
