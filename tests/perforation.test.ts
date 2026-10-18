import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildCase, Scope } from "../src/model/geometry.js";
import { deriveGeometry, effectiveParams, floorMountPositions, normalizeParams, type RawParams } from "../src/model/params.js";
import { gridHoles, holeHalf, perfCount, perfLayout } from "../src/model/perforation.js";
import { PRINT } from "../src/model/schema.js";

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const params = (raw: RawParams) => effectiveParams(normalizeParams(raw));

describe("gridHoles", () => {
  it("отвори в межах площі й не ближче перемички до заборонених зон", () => {
    const area = { x0: 0, y0: 0, x1: 100, y1: 50 };
    const keep = [{ x0: 40, y0: -10, x1: 60, y1: 100 }];
    for (const pattern of ["circle", "hex", "slot"] as const) {
      const holes = gridHoles(area, pattern, 8, 3, keep);
      const h = holeHalf(pattern, 8);
      expect(holes.length).toBeGreaterThan(4);
      for (const [x, y] of holes) {
        expect(x - h.x).toBeGreaterThanOrEqual(-1e-6);
        expect(x + h.x).toBeLessThanOrEqual(100 + 1e-6);
        expect(y - h.y).toBeGreaterThanOrEqual(-1e-6);
        expect(y + h.y).toBeLessThanOrEqual(50 + 1e-6);
        // Від зони [40, 60] — щонайменше перемичка.
        expect(x + h.x + 3 <= 40 + 1e-6 || x - h.x - 3 >= 60 - 1e-6).toBe(true);
      }
    }
  });

  it("кола й шестикутники — трикутною сіткою: сусіди на відстані розмір + перемичка", () => {
    const holes = gridHoles({ x0: 0, y0: 0, x1: 60, y1: 60 }, "circle", 8, 3, []);
    const d = Math.min(...holes.slice(1).map(([x, y]) => Math.hypot(x - holes[0][0], y - holes[0][1])));
    expect(d).toBeCloseTo(11, 5);
  });
});

describe("perfLayout", () => {
  it("вимкнено — порожньо; поверхні за вибором", () => {
    expect(perfCount(perfLayout(params({}), deriveGeometry(params({}))))).toBe(0);
    const p = params({ perforation: { enabled: true, walls: false, floor: true, lid: false } });
    const l = perfLayout(p, deriveGeometry(p));
    expect(l.walls).toEqual([]);
    expect(l.lid).toEqual([]);
    expect(l.floor.length).toBeGreaterThan(10);
  });

  it("без кришки — кришку не перфоруємо", () => {
    const p = params({ lid: { type: "none" }, perforation: { enabled: true, walls: true, floor: true, lid: true } });
    expect(perfLayout(p, deriveGeometry(p)).lid).toEqual([]);
  });

  it("отвори в дні обходять бобишки внутрішніх кріплень", () => {
    const p = params({ perforation: { enabled: true, walls: false, floor: true }, floorMounts: { enabled: true, count: 4, spanX: 84, spanY: 44 } });
    const l = perfLayout(p, deriveGeometry(p));
    for (const [fx, fy] of floorMountPositions(p)) {
      for (const [x, y] of l.floor) expect(Math.hypot(x - fx, y - fy)).toBeGreaterThan(8);
    }
  });
});

describe("перфорація в геометрії", () => {
  it("стінки, дно й кришка перфоровані; ребра й корпус цілі", () => {
    const p = params({ type: "reinforced", height: 80, magnets: { enabled: false }, perforation: { enabled: true, walls: true, floor: true, lid: true } });
    const d = deriveGeometry(p);
    const l = perfLayout(p, d);
    const s = new Scope();
    try {
      const { body, lid } = buildCase(wasm, p, s);
      const probe = (m: typeof body, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
        s.keep(m.intersect(s.keep(s.keep(wasm.Manifold.cube([sx, sy, sz], true)).translate([x, y, z])))).volume();
      // Отвір у довгій стінці (+y) — наскрізний.
      const w = l.walls.find((ww) => ww.long && ww.sign === 1)!;
      const [hx, hz] = w.holes[0];
      expect(probe(body, hx, p.width / 2 + d.wall / 2, hz, 1, d.wall + 0.4, 1)).toBeLessThan(1e-4);
      // Отвір у дні — наскрізний; у кришці — теж.
      const [fx, fy] = l.floor[0];
      expect(probe(body, fx, fy, d.floor / 2, 1, 1, d.floor + 0.2)).toBeLessThan(1e-4);
      const [lx, ly] = l.lid[0];
      expect(probe(lid!, lx, ly, d.shell.height - d.floor / 2, 1, 1, d.floor - 0.1)).toBeLessThan(1e-4);
      // Ребра посиленого кейса — на всю висоту без отворів.
      const nL = Math.max(2, Math.round(p.length / PRINT.ribPitch));
      const rx = -d.shell.length / 2 + d.shell.length / (nL + 1);
      // Від верху скосу на кінці ребра (площина фаски дна) до стику.
      const z0 = PRINT.edgeChamfer + PRINT.ribDepth;
      const ribH = d.seamZ - 1 - z0;
      expect(probe(body, rx, d.shell.width / 2 + PRINT.ribDepth / 2, z0 + ribH / 2, 1, PRINT.ribDepth - 0.2, ribH - 1)).toBeCloseTo(
        1 * (PRINT.ribDepth - 0.2) * (ribH - 1),
        1,
      );
      const comps = body.decompose();
      expect(comps.length).toBe(1);
      comps.forEach((c) => c.delete());
      expect(body.status()).toBe("NoError");
    } finally {
      s.free();
    }
  });
});
