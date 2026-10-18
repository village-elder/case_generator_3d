import { beforeAll, describe, expect, it } from "vitest";
import Module, { type Manifold, type ManifoldToplevel } from "manifold-3d";
import { buildCase, hardwareSolid, insertPlacements, Scope } from "../src/model/geometry.js";
import { previewCase } from "../src/model/export.js";
import { deriveGeometry, effectiveParams, normalizeParams, type RawParams } from "../src/model/params.js";
import { bom } from "../src/model/bom.js";

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

/** Складна ручка на кришці: гвинт нарізає різьбу у вушку (Ø2,5 під M3) — там перетин задуманий. */
const TAPPED = 2 * Math.PI * (1.5 ** 2 - 1.25 ** 2) * 6.5;

const CASES: [string, RawParams][] = [
  ["завіси з болтами + защіпка", { lid: { type: "hingeBolt" }, latch: { enabled: true }, height: 50 }],
  ["статична ручка", { handle: { enabled: true, type: "fixed" } }],
  ["статична ручка, висувна", { lid: { type: "sliding" }, handle: { enabled: true, type: "fixed" }, magnets: { enabled: false } }],
  ["складна ручка", { handle: { enabled: true, type: "fold" } }],
  ["защіпки з боків", { latch: { enabled: true, sides: { front: false, left: true, right: true } }, height: 50 }],
  ["бічні статичні M4", { sideHandles: { enabled: true, screw: "M4" } }],
  ["бічні складні", { height: 60, sideHandles: { enabled: true, type: "fold" } }],
  ["складна ручка з гайкою", { handle: { enabled: true, type: "fold", nut: true } }],
  ["без гайок: завіси, защіпка, бічні складні", { height: 60, lid: { type: "hingeBolt", hingeNut: false }, latch: { enabled: true, nut: false }, sideHandles: { enabled: true, type: "fold", nut: false } }],
];

describe("стороннє кріплення в прев'ю", () => {
  for (const [name, raw] of CASES) {
    it(`${name}: стоїть у своїх отворах, не заходить у пластик`, () => {
      const p = effectiveParams(normalizeParams(raw));
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const parts = buildCase(wasm, p, s, d, { hardware: true });
        const hw = parts.hardware ?? [];
        expect(hw.length).toBeGreaterThan(0);
        const plastic = [parts.body, parts.lid, parts.handle, parts.latch, parts.sideHandles].filter(Boolean) as Manifold[];
        for (const pc of hw) {
          const { pull } = pc;
          const h = hardwareSolid(wasm, s, pc);
          expect(Math.hypot(...pull)).toBeCloseTo(1, 6);
          expect(h.status()).toBe("NoError");
          // Різьба в пластику: гвинт у отворі під неї (складна ручка без гайки — у вушку; «без гайок» — у дальніх вушках).
          const tapped = (raw.handle?.type === "fold" && !raw.handle.nut) || name.startsWith("без гайок");
          const allow = tapped ? 3 * TAPPED : 0.05;
          for (const m of plastic) expect(s.keep(h.intersect(m)).volume()).toBeLessThan(allow);
        }
      } finally {
        s.free();
      }
    });
  }

  it("у STL не потрапляє; прев'ю — окремою деталлю, у кришці — з кришкою", () => {
    const p = normalizeParams({ handle: { enabled: true, type: "fixed" }, lid: { type: "hingeBolt" } });
    const s = new Scope();
    try {
      expect(buildCase(wasm, p, s).hardware).toBeUndefined();
    } finally {
      s.free();
    }
    const r = previewCase(wasm, p);
    const hw = r.hardware;
    // Болти й гайки завіс — у корпусі; гвинти ручки — у кришці; гайки — їдуть із ручкою.
    expect(hw.filter((x) => !x.upper).length).toBe(4);
    expect(hw.filter((x) => x.upper).length).toBe(4);
    expect(hw.filter((x) => x.follow === "handle").length).toBe(2);
  });

  it("без гайок: у комплекті й у прев'ю гайок немає, у вушках — отвори під різьбу", () => {
    const raw: RawParams = { height: 60, lid: { type: "hingeBolt" }, latch: { enabled: true }, sideHandles: { enabled: true, type: "fold" }, handle: { enabled: false } };
    const withNut = effectiveParams(normalizeParams(raw));
    const noNut = effectiveParams(normalizeParams({ ...raw, lid: { type: "hingeBolt", hingeNut: false }, latch: { enabled: true, nut: false }, sideHandles: { enabled: true, type: "fold", nut: false } }));
    expect(bom(withNut, deriveGeometry(withNut)).buy.some((x) => x.name.startsWith("Гайка"))).toBe(true);
    expect(bom(noNut, deriveGeometry(noNut)).buy.some((x) => x.name.startsWith("Гайка"))).toBe(false);
    const s = new Scope();
    try {
      const a = buildCase(wasm, withNut, s, deriveGeometry(withNut), { hardware: true });
      const b = buildCase(wasm, noNut, s, deriveGeometry(noNut), { hardware: true });
      // Замість шестигранних гнізд — вузькі отвори: пластику більше, деталей кріплення менше.
      expect(b.body.volume()).toBeGreaterThan(a.body.volume() + 1);
      expect(b.hardware!.length).toBeLessThan(a.hardware!.length);
    } finally {
      s.free();
    }
  });

  it("термовставки: у стійках, урівень із верхом, лише для «термовставка»", () => {
    const p = normalizeParams({ standoffs: { enabled: true, boards: [{ size: "M3", hole: "insert", count: 4, height: 8 }, { size: "M2", hole: "self", count: 2 }] } });
    const d = deriveGeometry(p);
    const ins = insertPlacements(p, d);
    expect(ins.length).toBe(4);
    for (const i of ins) {
      expect(i.z + i.height).toBeCloseTo(d.floor + 8, 5);
      expect(i.radius).toBeCloseTo(2, 5);
      expect(i.bore).toBeCloseTo(1.5, 5);
    }
  });
});
