import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel, type Manifold } from "manifold-3d";
import { dividerGrid, pieces, regions } from "../src/model/dividers.js";
import { perfLayout } from "../src/model/perforation.js";
import { buildBins, buildCase, buildPieces, buildStrips, stripForPrint, latchForPrint, latchPivots, magnetPlacements, printOrient, Scope } from "../src/model/geometry.js";
import { deriveGeometry, effectiveParams, lidCompat, floorMountPositions, foldChannel, foldLayout, staticHandleScrew, normalizeParams, standoffPositions, type RawParams } from "../src/model/params.js";
import { FLOOR_BOSS, FLOOR_HOLE, floorHeadDiameter, PRINT, SCREW_HEAD, STANDOFF_HOLE, standoffDiameter } from "../src/model/schema.js";
import { decodeParams, encodeParams } from "../src/url-state.js";
import { hingeStripZ, ribUnderLidHinge } from "../src/model/build/hinges.js";
import { bom } from "../src/model/bom.js";

let wasm: ManifoldToplevel;

beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const ALL_ON: RawParams = {
  magnets: { enabled: true },
  handle: { enabled: true },
  screws: { enabled: true, left: 2, right: 2, countersunk: true },
};

function withScope<T>(fn: (s: Scope) => T): T {
  const s = new Scope();
  try {
    return fn(s);
  } finally {
    s.free();
  }
}

function overlap(s: Scope, a: Manifold, b: Manifold): number {
  return s.keep(a.intersect(b)).volume();
}

function bbox(m: Manifold) {
  const b = m.boundingBox();
  return { min: b.min, max: b.max, size: b.max.map((v, i) => v - b.min[i]) };
}

describe("buildCase", () => {
  for (const type of ["normal", "reinforced"] as const) {
    it(`${type}: усі деталі валідні й не перетинаються`, () => {
      const p = normalizeParams({ type, ...ALL_ON });
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        expect(Object.keys(parts).sort()).toEqual(["body", "handle", "lid"]);
        for (const m of Object.values(parts)) {
          expect(m.status()).toBe("NoError");
          expect(m.volume()).toBeGreaterThan(0);
          expect(m.genus()).toBeGreaterThanOrEqual(0);
        }
        expect(overlap(s, parts.body, parts.lid!)).toBeLessThan(1e-3);
        expect(overlap(s, parts.handle!, parts.lid!)).toBeLessThan(1e-3);
        expect(overlap(s, parts.handle!, parts.body)).toBeLessThan(1e-3);
      });
    });
  }

  it("габарит зібраного кейса = deriveGeometry().outer", () => {
    for (const type of ["normal", "reinforced"] as const) {
      const p = normalizeParams({ type, ...ALL_ON });
      const d = deriveGeometry(p);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const all = s.keep(wasm.Manifold.union(Object.values(parts)));
        const { size, min } = bbox(all);
        expect(size[0]).toBeCloseTo(d.outer.length, 1);
        expect(size[1]).toBeCloseTo(d.outer.width, 1);
        expect(size[2]).toBeCloseTo(d.outer.height, 1);
        expect(min[2]).toBeCloseTo(0, 5);
      });
    }
  });

  it("внутрішній простір не менший за задані розміри", () => {
    for (const thick of [{}, { wall: 1.8, floor: 1.2 }, { wall: 5, floor: 4.5 }]) {
      const p = normalizeParams({ length: 100, width: 60, height: 30, ...thick, magnets: { enabled: false }, handle: { enabled: false } });
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        const d = deriveGeometry(p);
        // Коробка внутрішніх розмірів трохи менша за порожнину — не має чіпляти стінок.
        const inner = s.keep(
          s.keep(wasm.Manifold.cube([p.length - 2 * d.innerRadius, p.width - 0.02, p.height - 0.02], true)).translate([
            0,
            0,
            d.floor + p.height / 2,
          ]),
        );
        expect(overlap(s, inner, body)).toBeLessThan(1e-3);
        expect(overlap(s, inner, lid!)).toBeLessThan(1e-3);
        // Габарит оболонки = внутрішні + 2 × товщина.
        expect(bbox(body).size[0]).toBeCloseTo(p.length + 2 * p.wall, 3);
        const all = s.keep(body.add(lid!));
        expect(bbox(all).size[2]).toBeCloseTo(p.height + 2 * p.floor, 3);
      });
    }
  });

  it("магніти додають гнізда потрібної глибини в обидві деталі", () => {
    const off = normalizeParams({ magnets: { enabled: false }, handle: { enabled: false } });
    const on = normalizeParams({ magnets: { enabled: true, diameter: 8, thickness: 3 }, handle: { enabled: false } });
    withScope((s) => {
      const a = buildCase(wasm, off, s);
      const b = buildCase(wasm, on, s);
      // Стійки додають пластик; гнізда його віднімають — об'єм гнізда перевіряємо окремо.
      expect(b.body.volume()).toBeGreaterThan(a.body.volume());
      const d = deriveGeometry(on);
      const x = on.length / 2 - (8 / 2 + PRINT.magnetClearance + PRINT.magnetPillarWall);
      const y = on.width / 2 - (8 / 2 + PRINT.magnetClearance + PRINT.magnetPillarWall);
      const zTop = d.seamZ + d.lipHeight;
      // Магніт у гнізді корпусу не перетинає корпус.
      const magnet = s.keep(s.keep(wasm.Manifold.cylinder(3, 4, 4, 48)).translate([x, y, zTop - 3.1]));
      expect(overlap(s, magnet, b.body)).toBeLessThan(1e-3);
      // …а без гнізда перетинав би стійку.
      const deeper = s.keep(magnet.translate([0, 0, -1]));
      expect(overlap(s, deeper, b.body)).toBeGreaterThan(1);
    });
  });

  it("мінімальні розміри й максимальні параметри будуються без помилок", () => {
    const cases: RawParams[] = [
      { length: 20, width: 20, height: 10, ...ALL_ON },
      { type: "reinforced", length: 20, width: 20, height: 10, ...ALL_ON },
      { type: "reinforced", length: 250, width: 250, height: 150, ...ALL_ON, magnets: { enabled: true, diameter: 12, thickness: 4 } },
      { length: 20, width: 20, height: 10, wall: 1.8, floor: 1.2, ...ALL_ON },
      { length: 20, width: 20, height: 10, wall: 6, floor: 6, ...ALL_ON },
      { type: "reinforced", wall: 6, floor: 6, ...ALL_ON, magnets: { enabled: true, diameter: 12, thickness: 4 } },
      { length: 60, width: 30, height: 20, screws: { enabled: true, size: "M5", ear: 25, left: 2, right: 2 }, handle: { enabled: true, height: 15 } },
    ];
    for (const raw of cases) {
      const p = normalizeParams(raw);
      withScope((s) => {
        for (const m of Object.values(buildCase(wasm, p, s))) {
          expect(m.status()).toBe("NoError");
          expect(m.volume()).toBeGreaterThan(0);
        }
      });
    }
  });
});

describe("вушка й магніти", () => {
  it("вушка — частина корпусу: одне тіло, габарит із вушками", () => {
    for (const wall of [1.8, 2, 3.2, 6]) {
      const p = normalizeParams({ wall, screws: { enabled: true, left: 2, right: 2 }, magnets: { enabled: false } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const comps = body.decompose();
        expect(comps.length).toBe(1);
        comps.forEach((c) => c.delete());
        const b = body.boundingBox();
        expect(b.max[0] - b.min[0]).toBeCloseTo(d.shell.length + 2 * p.screws.ear, 3);
        // Вушка не заходять у порожнину: біля внутрішньої грані над дном — порожньо.
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.3, 4, d.earThickness - d.floor], false)).translate([p.length / 2 - 0.31, p.width / 4 - 2, d.floor + 0.01]));
        expect(overlap(s, probe, body)).toBeLessThan(1e-4);
      });
    }
  });

  it("косинки пов'язують вушко зі стінкою й не заважають гвинту", () => {
    for (const size of ["M3", "M5"] as const) {
      const p = normalizeParams({ height: 40, screws: { enabled: true, size, ear: 15, left: 1, right: 1 }, magnets: { enabled: false } });
      const d = deriveGeometry(p);
      const oL = d.shell.length;
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const probe = (x: number, y: number, z: number, w = 0.4) =>
          overlap(s, s.keep(s.keep(wasm.Manifold.cube([w, w, w], false)).translate([x, y, z])), body);
        // Над пластиною біля стінки, на краю вушка — косинка.
        expect(probe(oL / 2 + 0.2, d.earWidth / 2 - 1, d.earThickness + 2)).toBeGreaterThan(0.03);
        // Над отвором — порожньо (голівка й викрутка проходять).
        const hx = oL / 2 + p.screws.ear / 2;
        const hr = SCREW_HEAD[size] / 2;
        const head = s.keep(s.keep(wasm.Manifold.cylinder(30, hr, hr, 48)).translate([hx, 0, d.earThickness + 0.01]));
        expect(overlap(s, head, body)).toBeLessThan(1e-3);
        // Косинка не піднімається до стику з кришкою.
        expect(probe(oL / 2 + 0.2, d.earWidth / 2 - 1, d.seamZ - 0.3, 0.2)).toBeLessThan(1e-4);
      });
    }
  });

  it("вушко: заокруглені кінцеві кути й галтелі біля стінки", () => {
    for (const type of ["normal", "reinforced"] as const) {
      const p = normalizeParams({ type, screws: { enabled: true, ear: 14, left: 1, right: 1 }, magnets: { enabled: false } });
      const d = deriveGeometry(p);
      const oL = d.shell.length;
      const ew = d.earWidth;
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const probe = (x: number, y: number) =>
          overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], false)).translate([x, y, 0.5])), body);
        // Галтель: одразу за боковою гранню вушка біля стінки — пластик.
        expect(probe(oL / 2 + 0.05, ew / 2 + 0.1)).toBeGreaterThan(0.02);
        expect(probe(-oL / 2 - 0.35, -ew / 2 - 0.4)).toBeGreaterThan(0.02);
        // Далі від стінки (за радіусом галтелі) — порожньо.
        expect(probe(oL / 2 + d.radius + 0.5, ew / 2 + 0.5)).toBeLessThan(1e-4);
        // Кінцевий кут вушка заокруглений.
        expect(probe(oL / 2 + p.screws.ear - 0.35, ew / 2 - 0.35)).toBeLessThan(1e-4);
      });
    }
  });

  it("на вушку навколо гвинта заокруглень немає", () => {
    const p = normalizeParams({ height: 40, screws: { enabled: true, size: "M3", ear: 14, left: 1, right: 1 }, magnets: { enabled: false } });
    const d = deriveGeometry(p);
    const xo = d.shell.length / 2;
    const et = d.earThickness;
    const yIn = d.earWidth / 2 - d.gussetThickness;
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const cube = (x: number, y: number, z: number) =>
        overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], false)).translate([x, y, z])), body);
      // Кут стінка–вушко на осі вушка — прямий: одразу над вушком біля стінки порожньо.
      expect(cube(xo + 0.3, -0.1, et + 0.3)).toBeLessThan(1e-5);
      // Біля основи косинки на вушку (далі від стінки) — теж без галтелі.
      expect(cube(xo + 4, yIn - 0.5, et + 0.05)).toBeLessThan(1e-5);
    });
  });

  it("з'єднання кріплення зі стінкою: 4 галтелі на косинках, голівка вільна", () => {
    for (const [type, size] of [["normal", "M3"], ["reinforced", "M5"]] as const) {
      const p = normalizeParams({ type, height: 40, screws: { enabled: true, size, ear: 14, left: 1, right: 1 }, magnets: { enabled: false } });
      const d = deriveGeometry(p);
      const xo = d.shell.length / 2;
      const z = d.earThickness + 3;
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const probe = (x: number, y: number) =>
          overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], false)).translate([x, y, z])), body);
        for (const side of [-1, 1]) {
          const yOut = (side * d.earWidth) / 2;
          const yIn = yOut - side * d.gussetThickness;
          // Зовнішній кут: одразу за зовнішньою гранню косинки біля стінки.
          expect(probe(xo + 0.05, yOut + side * 0.25 - 0.1)).toBeGreaterThan(0.004);
          // Внутрішній кут: одразу за гранню з боку отвору біля стінки.
          expect(probe(xo + 0.05, yIn - side * 0.25 - 0.1)).toBeGreaterThan(0.004);
        }
        // Голівка гвинта над вушком вільна.
        const hr = SCREW_HEAD[size] / 2;
        const head = s.keep(s.keep(wasm.Manifold.cylinder(30, hr, hr, 48)).translate([xo + p.screws.ear / 2, 0, d.earThickness + 0.01]));
        expect(overlap(s, head, body)).toBeLessThan(1e-3);
      });
    }
  });

  it("магніти стають у гнізда: не перетинають деталі й торкаються дна гнізда", () => {
    for (const type of ["normal", "reinforced"] as const) {
      const p = normalizeParams({ type, magnets: { enabled: true, diameter: 10, thickness: 4 } });
      const d = deriveGeometry(p);
      const places = magnetPlacements(p, d);
      expect(places.filter((m) => m.part === "body")).toHaveLength(4);
      expect(places.filter((m) => m.part === "lid")).toHaveLength(4);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        for (const m of places) {
          const host = m.part === "body" ? parts.body : parts.lid!;
          const disc = s.keep(s.keep(wasm.Manifold.cylinder(m.thickness, m.radius, m.radius, 48)).translate([m.x, m.y, m.z]));
          expect(overlap(s, disc, host)).toBeLessThan(1e-3);
          // Зсунутий на 0,2 мм у бік дна гнізда — вже врізається.
          const dz = m.part === "body" ? -0.2 : 0.2;
          expect(overlap(s, s.keep(disc.translate([0, 0, dz])), host)).toBeGreaterThan(1);
        }
      });
    }
  });
});

/**
 * Найбільший звис (від вертикалі, градуси) серед граней, що дивляться вниз,
 * не рахуючи граней на столі (z = 0).
 */
function maxOverhang(m: Manifold): number {
  const mesh = m.getMesh();
  const P = mesh.vertProperties;
  const n = mesh.numProp;
  const T = mesh.triVerts;
  let worst = 0;
  for (let t = 0; t < T.length; t += 3) {
    const [a, b, c] = [T[t] * n, T[t + 1] * n, T[t + 2] * n];
    const zMax = Math.max(P[a + 2], P[b + 2], P[c + 2]);
    if (zMax < 1e-4) continue; // лежить на столі
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    // Вироджені трикутники (площа ≈ 0) на стиках булевих операцій — не
    // поверхня друку, а напрямок їхньої нормалі випадковий.
    if (len / 2 < 1e-3 || nz >= 0) continue;
    worst = Math.max(worst, (Math.asin(Math.min(1, -nz / len)) * 180) / Math.PI);
  }
  return worst;
}

describe("консолі магнітів у корпусі", () => {
  const variants: RawParams[] = [
    { magnets: { enabled: true, diameter: 8, thickness: 3 } },
    { type: "reinforced", height: 100, magnets: { enabled: true, diameter: 12, thickness: 4 }, ...ALL_ON },
    { length: 20, width: 20, height: 10, wall: 1.8, floor: 1.2, magnets: { enabled: true, diameter: 6, thickness: 2 } },
    { magnets: { enabled: true, diameter: 3, thickness: 1 } },
    { type: "reinforced", magnets: { enabled: true, diameter: 7, thickness: 1 } },
    { height: 150, wall: 6, floor: 6, magnets: { enabled: true, diameter: 10, thickness: 3 }, screws: { enabled: true } },
  ];

  it("корпус друкується без звисів понад кут друку", () => {
    for (const raw of variants) {
      const p = normalizeParams(raw);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const oriented = printOrient(s, "body", body);
        // Грані клина — ≈ 35°, діагональне ребро — 45°; допуск на тесселяцію.
        expect(maxOverhang(oriented)).toBeLessThanOrEqual(PRINT.overhangAngle + 0.5);
      });
    }
  });

  it("низ кута вільний: консоль не доходить до дна у високому кейсі", () => {
    const p = normalizeParams({ height: 100, magnets: { enabled: true, diameter: 8, thickness: 3 }, handle: { enabled: false } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      // Кубик 8×8×20 мм у куті порожнини, одразу над дном.
      const probe = s.keep(
        s.keep(wasm.Manifold.cube([8, 8, 20], false)).translate([p.length / 2 - 8 - d.innerRadius, p.width / 2 - 8 - d.innerRadius, d.floor + 0.01]),
      );
      expect(overlap(s, probe, body)).toBeLessThan(1e-3);
    });
  });

  it("кут виступу заокруглений, а біля стінок — галтелі радіусом зовнішніх кутів", () => {
    const p = normalizeParams({ magnets: { enabled: true, diameter: 8, thickness: 3 }, handle: { enabled: false } });
    const d = deriveGeometry(p);
    const side = 8 + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
    const x0 = p.length / 2 - side; // внутрішні грані виступу в куті (+,+)
    const y0 = p.width / 2 - side;
    const z = d.seamZ + 1; // посередині блока з гніздом
    withScope((s) => {
      const { body, lid } = buildCase(wasm, p, s);
      const probe = (x: number, y: number, zz = z) =>
        overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], false)).translate([x, y, zz])), body);
      // Гострий кут квадрата зрізано заокругленням.
      expect(probe(x0 + 0.05, y0 + 0.05)).toBeLessThan(1e-4);
      // Галтель заповнює кут між гранню виступу і стінкою (поза квадратом).
      expect(probe(x0 - 0.4, p.width / 2 - 0.4)).toBeGreaterThan(0.02);
      expect(probe(p.length / 2 - 0.4, y0 - 0.4)).toBeGreaterThan(0.02);
      // Кришка має той самий профіль стійок.
      const zl = d.seamZ + d.lipHeight + PRINT.lidClearance + 0.1;
      if (d.shell.height - d.floor - zl > 0.5) {
        const lidProbe = (x: number, y: number) =>
          overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], false)).translate([x, y, zl])), lid!);
        expect(lidProbe(x0 + 0.05, y0 + 0.05)).toBeLessThan(1e-4);
      }
    });
  });

  it("пластику менше, ніж із суцільними стійками до дна", () => {
    const off = normalizeParams({ height: 80, magnets: { enabled: false }, handle: { enabled: false } });
    const on = normalizeParams({ height: 80, magnets: { enabled: true, diameter: 8, thickness: 3 }, handle: { enabled: false } });
    const d = deriveGeometry(on);
    const side = 8 + 2 * PRINT.magnetClearance + 2 * PRINT.magnetPillarWall;
    const columns = 4 * side * side * (d.seamZ + d.lipHeight - d.floor);
    withScope((s) => {
      const added = buildCase(wasm, on, s).body.volume() - buildCase(wasm, off, s).body.volume();
      expect(added).toBeGreaterThan(0);
      expect(added).toBeLessThan(columns * 0.5);
    });
  });
});

describe("внутрішні кріплення (отвори в дні)", () => {
  for (const [head, count] of [["csk", 4], ["cyl", 2]] as const) {
    it(`${head}, ${count} шт: наскрізні отвори, голівка всередині, дно знизу рівне`, () => {
      const p = normalizeParams({ floorMounts: { enabled: true, screw: 4, head, count, spanX: 84, spanY: 44 }, magnets: { enabled: false } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const pos = floorMountPositions(p);
        expect(pos).toHaveLength(count);
        const holeR = FLOOR_HOLE[4] / 2;
        const headR = floorHeadDiameter(4, head) / 2;
        for (const [x, y] of pos) {
          // Шуруп проходить крізь дно наскрізь.
          const shank = s.keep(s.keep(wasm.Manifold.cylinder(20, holeR - 0.05, holeR - 0.05, 32)).translate([x, y, -5]));
          expect(overlap(s, shank, body)).toBeLessThan(1e-3);
          // Голівка вміщується згори у зенківку / цековку.
          const top = d.floor + FLOOR_BOSS;
          // Потай: конус — перевіряємо біля верху; циліндрична — на глибині 0,6 мм.
          const [capH, capZ] = head === "csk" ? [0.1, top - 0.15] : [0.5, top - 0.6];
          const cap = s.keep(s.keep(wasm.Manifold.cylinder(capH, headR - 0.3, headR - 0.3, 32)).translate([x, y, capZ]));
          expect(overlap(s, cap, body)).toBeLessThan(1e-3);
          // Навколо — бобишка: пластик вище дна.
          const ring = s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], false)).translate([x + headR + 0.8, y, d.floor + 0.5]));
          expect(overlap(s, ring, body)).toBeGreaterThan(0.004);
        }
        // Ззовні нічого не стирчить: низ корпусу — рівно на z = 0.
        expect(body.boundingBox().min[2]).toBeCloseTo(0, 5);
        expect(maxOverhang(printOrient(s, "body", body))).toBeLessThanOrEqual(PRINT.overhangAngle + 0.5);
      });
    });
  }
});

describe("стійки під плату", () => {
  it("ребра жорсткості: від 8 мм — 4 косинки на стійку, отвір вільний", () => {
    const mk = (height: number) =>
      normalizeParams({ magnets: { enabled: false }, standoffs: { enabled: true, boards: [{ size: "M3", height, spanX: 60, spanY: 30, count: 4 }] } });
    withScope((s) => {
      const vol = (h: number) => buildCase(wasm, mk(h), s).body.volume();
      const probe = (b: Manifold, x: number, y: number, z: number) =>
        overlap(s, b, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([x, y, z])));
      const tall = mk(12);
      const d = deriveGeometry(tall);
      const { body } = buildCase(wasm, tall, s);
      const c = body.decompose();
      expect(c.length).toBe(1);
      c.forEach((x) => x.delete());
      const od = standoffDiameter("M3", "self");
      // Косинка біля стійки (−30, −15) по +x на половині висоти — пластик; отвір порожній.
      expect(probe(body, -30 + od / 2 + 0.6, -15, d.floor + 3)).toBeGreaterThan(0.01);
      expect(probe(body, -30, -15, d.floor + 6)).toBeLessThan(1e-6);
      // Низька стійка (6 мм) — без косинок.
      const low = mk(6);
      const lb = buildCase(wasm, low, s).body;
      expect(probe(lb, -30 + od / 2 + 0.6, -15, deriveGeometry(low).floor + 3)).toBeLessThan(1e-6);
      expect(vol(12) - vol(11)).toBeLessThan(vol(8) - vol(7)); // косинки додаються з 8 мм
    });
  });

  it("кілька плат: стійки кожної — навколо її центру, попередження окремо для кожної", () => {
    const p = normalizeParams({
      length: 200,
      magnets: { enabled: false },
      standoffs: {
        enabled: true,
        boards: [
          { size: "M3", spanX: 40, spanY: 30, count: 4, x: -50, y: 0 },
          { size: "M2", hole: "insert", height: 10, spanX: 30, spanY: 20, count: 2, x: 50, y: 5 },
        ],
      },
    });
    const d = deriveGeometry(p);
    expect(d.boardWarnings).toEqual([[], []]);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      expect(body.status()).toBe("NoError");
      const probe = (x: number, y: number, z: number) =>
        overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([x, y, z])), body);
      // Плата 1: 4 стійки навколо (−50, 0) на висоті 6; плата 2 — 2 по діагоналі навколо (50, 5), висота 10.
      for (const [x, y] of [[-70, -15], [-30, -15], [-30, 15], [-70, 15]]) {
        const od = standoffDiameter("M3", "self");
        expect(probe(x + od / 2 - 0.4, y, d.floor + 5)).toBeGreaterThan(0.01);
      }
      const od2 = standoffDiameter("M2", "insert");
      for (const [x, y] of [[35, -5], [65, 15]]) expect(probe(x + od2 / 2 - 0.4, y, d.floor + 9)).toBeGreaterThan(0.01);
      // Там, де у 2-ї плати немає стійки (інша діагональ), — порожньо.
      expect(probe(65, -5, d.floor + 5)).toBeLessThan(1e-6);
    });
    // Плати перетинаються — попередження у другої.
    const q = normalizeParams({ standoffs: { enabled: true, boards: [{ spanX: 40, spanY: 30 }, { spanX: 40, spanY: 30, x: 10 }] } });
    const w = deriveGeometry(q).boardWarnings;
    expect(w[0]).toEqual([]);
    expect(w[1].join()).toContain("Перетинається з платою 1");
    // Плата в кутку з магнітом — попередження лише в неї.
    const m = normalizeParams({ magnets: { enabled: true }, standoffs: { enabled: true, boards: [{ spanX: 20, spanY: 20 }, { spanX: 20, spanY: 20, x: 42, y: 25 }] } });
    const mw = deriveGeometry(m).boardWarnings;
    expect(mw[0]).toEqual([]);
    expect(mw[1].join()).toContain("гнізда магнітів");
  });

  for (const [hole, count] of [["self", 4], ["insert", 2]] as const) {
    it(`${hole}, ${count} шт: стійки заданої висоти, глухий отвір, дно ціле`, () => {
      const p = normalizeParams({ standoffs: { enabled: true, boards: [{ size: "M3", hole, height: 8, spanX: 60, spanY: 30, count }] }, magnets: { enabled: false } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const pos = standoffPositions(p);
        expect(pos).toHaveLength(count);
        const od = standoffDiameter("M3", hole);
        const holeR = STANDOFF_HOLE[hole].M3 / 2;
        for (const { x, y } of pos) {
          const probe = (px: number, py: number, pz: number) =>
            overlap(s, s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([px, py, pz])), body);
          // Стінка стійки на верхівці — пластик; над верхівкою — порожньо.
          expect(probe(x + (od / 2 + holeR) / 2, y, d.floor + 8 - 0.2)).toBeGreaterThan(0.007);
          expect(probe(x + (od / 2 + holeR) / 2, y, d.floor + 8 + 0.3)).toBeLessThan(1e-5);
          // Отвір глухий: у ньому порожньо, а під ним лишається дно.
          expect(probe(x, y, d.floor + 4)).toBeLessThan(1e-5);
          expect(probe(x, y, PRINT.minSkin / 2)).toBeGreaterThan(0.007);
        }
        if (count === 2) expect(pos.map(({ x, y }) => [x, y])).toEqual([[-30, -15], [30, 15]]);
        expect(maxOverhang(printOrient(s, "body", body))).toBeLessThanOrEqual(PRINT.overhangAngle + 0.5);
      });
    });
  }
});

describe("отвори для рук", () => {
  it("наскрізні овали на коротких сторонах, краї заокруглені", () => {
    const p = normalizeParams({ height: 80, magnets: { enabled: false }, handHoles: { enabled: true, side: "short", width: 60, height: 24, offset: 10 } });
    const d = deriveGeometry(p);
    const zc = d.seamZ - 10 - 12;
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
        overlap(s, s.keep(s.keep(wasm.Manifold.cube([sx, sy, sz], true)).translate([x, y, z])), body);
      for (const sx of [-1, 1]) {
        // Крізь стінку в центрі отвору — порожньо (обидві сторони).
        expect(box(sx * (p.length / 2 + d.wall / 2), 0, zc, d.wall + 2, 40, 10)).toBeLessThan(1e-3);
      }
      // Край заокруглений: біля внутрішньої грані одразу за контуром — порожньо,
      // а посередині товщини стінки там само — пластик.
      const yEdge = 30 + 0.2; // контур по ширині (60 / 2) + 0,2
      expect(box(p.length / 2 + 0.05, yEdge, zc, 0.08, 0.1, 0.5)).toBeLessThan(1e-5);
      expect(box(p.length / 2 + d.wall / 2, yEdge, zc, 0.1, 0.1, 0.5)).toBeGreaterThan(0.004);
      // Довгі сторони — цілі.
      expect(box(0, p.width / 2 + d.wall / 2, zc, 20, d.wall - 0.2, 10)).toBeGreaterThan(1);
    });
  });

  it("посилений: рамка довкола отвору ззовні", () => {
    const p = normalizeParams({ type: "reinforced", height: 80, magnets: { enabled: false }, handHoles: { enabled: true, side: "long", width: 60, height: 24, offset: 10 } });
    const d = deriveGeometry(p);
    const zc = d.seamZ - 10 - 12;
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      // Над отвором, за зовнішньою гранню стінки — рамка.
      const probe = s.keep(s.keep(wasm.Manifold.cube([1, 0.4, 0.4], true)).translate([0, p.width / 2 + d.wall + 0.6, zc + 12 + 2 + 1.5]));
      expect(overlap(s, probe, body)).toBeGreaterThan(0.1);
    });
  });

  it("не вміщається по висоті — отвору немає, є попередження", () => {
    const p = normalizeParams({ height: 20, magnets: { enabled: false }, handHoles: { enabled: true, height: 30, offset: 20 } });
    const d = deriveGeometry(p);
    expect(d.handFits).toBe(false);
    expect(d.warnings.handHoles.length).toBeGreaterThan(0);
    withScope((s) => {
      const withHole = buildCase(wasm, p, s).body.volume();
      const without = buildCase(wasm, normalizeParams({ height: 20, magnets: { enabled: false } }), s).body.volume();
      expect(withHole).toBeCloseTo(without, 3);
    });
  });
});

describe("виріз для доступу", () => {
  for (const count of [1, 2] as const) {
    it(`${count} бік: стінка прорізана від верху на задану глибину, кути заокруглені`, () => {
      const p = normalizeParams({ height: 60, magnets: { enabled: false }, cutout: { enabled: true, side: "long", count, width: 60, depth: 40, radius: 8 } });
      const d = deriveGeometry(p);
      const { width: cw, depth: cd } = d.cutout;
      expect(cw).toBeCloseTo(72); // 60 % від 120
      expect(cd).toBeCloseTo(d.seamZ * 0.4);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const wallY = p.width / 2 + d.wall / 2;
        const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
          overlap(s, s.keep(s.keep(wasm.Manifold.cube([sx, sy, sz], true)).translate([x, y, z])), body);
        // У вирізі (разом із фальцом над ним) — порожньо.
        expect(box(0, wallY, d.seamZ - cd / 2, cw - 20, d.wall + 2, cd - 2)).toBeLessThan(1e-3);
        expect(box(0, p.width / 2 + d.lipThickness / 2, d.seamZ + d.lipHeight / 2, cw - 20, d.lipThickness - 0.1, d.lipHeight - 0.2)).toBeLessThan(1e-3);
        // Під вирізом — стінка.
        expect(box(0, wallY, d.seamZ - cd - 2, 20, d.wall - 0.2, 1)).toBeGreaterThan(1);
        // Нижній кут заокруглений: у самому куті — пластик.
        expect(box(cw / 2 - 0.5, wallY, d.seamZ - cd + 0.5, 0.4, d.wall - 0.2, 0.4)).toBeGreaterThan(0.05);
        // Протилежна сторона: прорізана лише коли 2.
        const opposite = box(0, -wallY, d.seamZ - cd / 2, cw - 20, d.wall - 0.2, cd - 2);
        if (count === 2) expect(opposite).toBeLessThan(1e-3);
        else expect(opposite).toBeGreaterThan(1);
        const comps = body.decompose();
        expect(comps.length).toBe(1);
        comps.forEach((c) => c.delete());
        expect(maxOverhang(printOrient(s, "body", body))).toBeLessThanOrEqual(PRINT.overhangAngle + 0.5);
      });
    });
  }
});

describe("висувна кришка", () => {
  it("паз і кромка кришки — без нависань понад 45° (друк без підтримок)", () => {
    for (const [slideThickness, slideDepth] of [[2.4, 2], [2, 3], [3, 1.5]]) {
      const p = normalizeParams({ lid: { type: "sliding", slideThickness, slideDepth, slideDetent: false }, magnets: { enabled: false }, handle: { enabled: false } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { lid, body } = buildCase(wasm, p, s);
        const z0 = d.floor + p.height + 0.1; // вище дна паза (горбик фіксатора — нижче)
        // Площа граней, що дивляться вниз крутіше за 45°, над дном паза.
        const overhang = (m: typeof body, zMin: number) => {
          const mesh = m.getMesh();
          const v = (i: number) => [0, 1, 2].map((k) => mesh.vertProperties[mesh.triVerts[i] * mesh.numProp + k]);
          let area = 0;
          for (let t = 0; t < mesh.triVerts.length / 3; t++) {
            const [a, b2, c] = [v(3 * t), v(3 * t + 1), v(3 * t + 2)];
            const u = a.map((x, i) => b2[i] - x);
            const w = a.map((x, i) => c[i] - x);
            const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
            const len = Math.hypot(...n);
            if (Math.min(a[2], b2[2], c[2]) > zMin && n[2] / len < -0.72) area += len / 2;
          }
          return area;
        };
        expect(overhang(body, z0), `корпус ${slideThickness}/${slideDepth}`).toBeLessThan(0.5);
        expect(overhang(lid!, lid!.boundingBox().min[2] + 0.05), `кришка ${slideThickness}/${slideDepth}`).toBeLessThan(0.5);
      });
    }
  });

  it("задні кути пластини заокруглені (у пазах), передні — до кута корпусу, без щілини в пазу, за корпус не виходять", () => {
    const p = normalizeParams({ lid: { type: "sliding" }, magnets: { enabled: false }, handle: { enabled: false } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { lid, body } = buildCase(wasm, p, s);
      const b = lid!.boundingBox();
      expect(b.max[0]).toBeLessThanOrEqual(d.shell.length / 2 + 1e-3);
      const z = b.min[2] + 0.3; // нижче скосу кромки
      const probe = (x: number, y: number) => s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([x, y, z]));
      // Ззаду самий кут габариту порожній (заокруглення, як у паза).
      for (const y of [b.min[1] + 0.3, b.max[1] - 0.3]) expect(overlap(s, lid!, probe(b.min[0] + 0.3, y))).toBeLessThan(1e-6);
      // Спереду — пластина на всю ширину паза до самого краю: у куті паза щілини немає.
      for (const y of [b.min[1] + 0.3, b.max[1] - 0.3]) expect(overlap(s, lid!, probe(b.max[0] - 1, y))).toBeGreaterThan(1e-3);
      // І за контур корпусу не виходить.
      const outline = s.keep(s.keep(wasm.CrossSection.square([d.shell.length - 2 * d.radius, d.shell.width - 2 * d.radius], true)).offset(d.radius, "Round", 2, 64));
      expect(s.keep(lid!.subtract(s.keep(s.keep(outline.extrude(200)).translate([0, 0, -50])))).volume()).toBeLessThan(0.01);
      expect(overlap(s, lid!, body)).toBeLessThan(1e-3);
    });
  });

  const slideP = (raw: RawParams = {}) =>
    normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, lid: { type: "sliding", slideDetent: false, ...(raw.lid ?? {}) } });

  for (const type of ["normal", "reinforced"] as const) {
    it(`${type}: кришка висувається вздовж пазів до кінця, не зачіпаючи корпус`, () => {
      const p = slideP({ type });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        expect(body.status()).toBe("NoError");
        expect(lid!.status()).toBe("NoError");
        for (let dx = 0; dx <= d.shell.length + 4; dx += 2) {
          expect(overlap(s, body, s.keep(lid!.translate([dx, 0, 0])))).toBeLessThan(1e-3);
        }
        // Кришка в пазах: вгору, вниз, убік і назад — упирається.
        for (const v of [[0, 0, 1], [0, 0, -1], [0, 1.2, 0], [0, -1.2, 0], [-1, 0, 0]] as [number, number, number][]) {
          expect(overlap(s, body, s.keep(lid!.translate(v)))).toBeGreaterThan(0.1);
        }
        // Передній край кришки — урівень із передньою стінкою.
        expect(lid!.boundingBox().max[0]).toBeCloseTo(d.shell.length / 2, 3);
        expect(d.wall).toBeGreaterThanOrEqual(3);
        const comps = body.decompose();
        expect(comps.length).toBe(1);
        comps.forEach((c) => c.delete());
      });
    });
  }

  for (const type of ["normal", "reinforced"] as const) {
    it(`${type}: 2 магніти спереду, кришка потовщена й висувається вільно`, () => {
      const p = effectiveParams(normalizeParams({ type, lid: { type: "sliding", slideThickness: 2, slideDetent: false }, magnets: { enabled: true, diameter: 8, thickness: 3 }, handle: { enabled: false } }));
      const d = deriveGeometry(p);
      // Гніздо 3,2 + 0,8 над ним.
      expect(p.lid.slideThickness).toBeCloseTo(4, 3);
      expect(d.lidHeight).toBeCloseTo(4, 3);
      const pl = magnetPlacements(p, d);
      expect(pl).toHaveLength(4);
      expect(pl.every((m) => m.x > 0)).toBe(true);
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        for (const m of [body, lid!]) {
          expect(m.status()).toBe("NoError");
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
        for (let dx = 0; dx <= d.shell.length + 4; dx += 2) {
          expect(overlap(s, body, s.keep(lid!.translate([dx, 0, 0])))).toBeLessThan(1e-3);
        }
        // Магніти лежать у своїх гніздах: не перетинають ні корпус, ні кришку.
        for (const m of pl) {
          const mag = s.keep(s.keep(wasm.Manifold.cylinder(m.thickness - 0.05, m.radius, m.radius, 32)).translate([m.x, m.y, m.z + 0.02]));
          expect(overlap(s, mag, body)).toBeLessThan(1e-3);
          expect(overlap(s, mag, lid!)).toBeLessThan(1e-3);
        }
        // Над гніздом у кришці — щонайменше 0,8 мм пластини.
        const lidMag = pl.find((m) => m.part === "lid")!;
        expect(lid!.boundingBox().max[2] - (lidMag.z + lidMag.thickness)).toBeGreaterThanOrEqual(0.8 - 1e-3);
      });
    });
  }

  it("фіксатор: закрита кришка сидить вільно, зсунута — зачіпає горбик", () => {
    const p = slideP({ lid: { type: "sliding", slideDetent: true } });
    withScope((s) => {
      const { body, lid } = buildCase(wasm, p, s);
      expect(overlap(s, body, lid!)).toBeLessThan(1e-3);
      const bumped = overlap(s, body, s.keep(lid!.translate([3, 0, 0])));
      expect(bumped).toBeGreaterThan(0.01);
      expect(bumped).toBeLessThan(2); // лише горбик, кришка трохи вигинається
    });
  });

  it("виїмка під палець зверху кришки; друкується без перевертання", () => {
    const p = slideP({ lid: { type: "sliding", slideFinger: true } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { lid } = buildCase(wasm, p, s);
      const top = lid!.boundingBox().max[2];
      const dip = s.keep(s.keep(wasm.Manifold.cube([0.5, 0.5, 0.3], true)).translate([p.length / 2 - 10, 0, top - 0.2]));
      expect(overlap(s, dip, lid!)).toBeLessThan(1e-5);
      const oriented = printOrient(s, "lid", lid!, false);
      expect(bbox(oriented).size[2]).toBeCloseTo(d.lidHeight, 3);
    });
  });

  it("з ручкою: шипи крізь кришку, кришка з ручкою висувається вільно", () => {
    const p = slideP({ handle: { enabled: true } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body, lid, handle } = buildCase(wasm, p, s);
      expect(overlap(s, handle!, lid!)).toBeLessThan(1e-3);
      const both = s.keep(lid!.add(handle!));
      for (let dx = 0; dx <= d.shell.length + 4; dx += 4) {
        expect(overlap(s, body, s.keep(both.translate([dx, 0, 0])))).toBeLessThan(1e-3);
      }
    });
  });
});

describe("завіси з болтами", () => {
  const openLid = (s: Scope, lid: Manifold, ay: number, az: number, deg: number) =>
    s.keep(s.keep(s.keep(lid.translate([0, -ay, -az])).rotate([deg, 0, 0])).translate([0, ay, az]));

  for (const type of ["normal", "reinforced"] as const) {
    it(`${type}: кришка відкривається на завісах 0…100° без зачеплень`, () => {
      const p = effectiveParams(normalizeParams({ type, lid: { type: "hingeBolt" }, magnets: { enabled: true }, handle: { enabled: true } }));
      const d = deriveGeometry(p);
      const hg = d.hinge!;
      expect(hg.xs).toHaveLength(2);
      withScope((s) => {
        const { body, lid, handle } = buildCase(wasm, p, s);
        const top = s.keep(lid!.add(handle!));
        for (const deg of [0, 15, 30, 45, 60, 75, 90, 100]) {
          expect(overlap(s, body, openLid(s, top, hg.axisY, hg.axisZ, deg))).toBeLessThan(1e-3);
        }
        for (const m of [body, lid!]) {
          expect(m.status()).toBe("NoError");
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
      });
    });
  }

  it("габарит із завісами = deriveGeometry().outer", () => {
    for (const type of ["normal", "reinforced"] as const) {
      const p = effectiveParams(normalizeParams({ type, lid: { type: "hingeBolt" }, magnets: { enabled: false }, handle: { enabled: false } }));
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        const { size } = bbox(s.keep(body.add(lid!)));
        expect(size[1]).toBeCloseTo(d.outer.width, 1);
        expect(size[0]).toBeCloseTo(d.outer.length, 1);
        expect(size[2]).toBeCloseTo(d.outer.height, 1);
      });
    }
  });

  it("болт проходить крізь усі втулки; головка й гайка втоплені", () => {
    const p = effectiveParams(normalizeParams({ lid: { type: "hingeBolt", hingeBolt: "M3", hingeWidth: 24 }, magnets: { enabled: false } }));
    const hg = deriveGeometry(p).hinge!;
    withScope((s) => {
      const { body, lid } = buildCase(wasm, p, s);
      for (const cx of hg.xs) {
        const xa = cx - hg.width / 2;
        const bolt = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(hg.width, hg.hole / 2 - 0.1, hg.hole / 2 - 0.1, 32)).rotate([0, 90, 0])).translate([xa, hg.axisY, hg.axisZ]));
        expect(overlap(s, bolt, body)).toBeLessThan(1e-3);
        expect(overlap(s, bolt, lid!)).toBeLessThan(1e-3);
        // Головка (циліндр) — із зовнішнього краю кейса, гайка (шестигранник) —
        // з боку середини: у правої завіси (cx > 0) дзеркально.
        const outer = cx > 0 ? xa + hg.width - (hg.headH - 0.1) : xa;
        const head = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(hg.headH - 0.1, hg.head / 2, hg.head / 2, 32)).rotate([0, 90, 0])).translate([outer, hg.axisY, hg.axisZ]));
        expect(overlap(s, head, body)).toBeLessThan(1e-3);
        const nutR = hg.nut / Math.sqrt(3);
        const inner = cx > 0 ? xa + 0.1 : xa + hg.width - hg.nutDepth + 0.1;
        const nut = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(hg.nutDepth - 0.2, nutR, nutR, 6)).rotate([0, 90, 0])).translate([inner, hg.axisY, hg.axisZ]));
        expect(overlap(s, nut, body)).toBeLessThan(1e-3);
        // Гайка — ближче до середини кейса, ніж головка.
        expect(Math.abs(inner + hg.nutDepth / 2)).toBeLessThan(Math.abs(outer + hg.headH / 2));
      }
      expect(hg.boltLength).toBeLessThanOrEqual(hg.width - hg.headH);
    });
  });

  it("магніти — лише 2 спереду", () => {
    const p = effectiveParams(normalizeParams({ lid: { type: "hingeBolt" }, magnets: { enabled: true } }));
    const pl = magnetPlacements(p, deriveGeometry(p));
    expect(pl).toHaveLength(4); // 2 кути × (корпус + кришка)
    expect(pl.every((m) => m.y > 0)).toBe(true);
  });
});

describe("друковані завіси", () => {
  const rotX = (s: Scope, m: Manifold, ay: number, az: number, deg: number) =>
    s.keep(s.keep(s.keep(m.translate([0, -ay, -az])).rotate([deg, 0, 0])).translate([0, ay, az]));
  const dir = (deg: number): [number, number] => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];

  for (const raw of [
    { type: "normal" as const },
    { type: "reinforced" as const },
    { type: "normal" as const, height: 25, lid: { hingeAxle: 10, hingeGap: 0.3, hingeWidth: 30 } },
  ]) {
    it(`${JSON.stringify(raw)}: відкривається до 110° і впирається`, () => {
      const p = effectiveParams(
        normalizeParams({ magnets: { enabled: true }, handle: { enabled: true }, ...raw, lid: { type: "hingePrinted", ...raw.lid } }),
      );
      const d = deriveGeometry(p);
      const hg = d.hinge!;
      expect(hg.printed).toBe(true);
      withScope((s) => {
        const { body, lid, handle } = buildCase(wasm, p, s);
        const top = s.keep(lid!.add(handle!));
        for (const deg of [0, 20, 40, 60, 80, 90, 100, 108]) {
          expect(overlap(s, body, rotX(s, top, hg.axisY, hg.axisZ, deg))).toBeLessThan(1e-3);
        }
        // Упор: далі 110° кришка заходить у клин люльки.
        expect(overlap(s, body, rotX(s, top, hg.axisY, hg.axisZ, 116))).toBeGreaterThan(0.05);
        for (const m of [body, lid!]) {
          expect(m.status()).toBe("NoError");
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
        const { size } = bbox(s.keep(body.add(lid!)));
        expect(size[1]).toBeCloseTo(d.outer.width, 1);
      });
    });
  }

  it("вісь-стрижень у корпусі проходить крізь кліпсу; кліпса знімається лише на ~100°", () => {
    const p = effectiveParams(normalizeParams({ lid: { type: "hingePrinted" }, magnets: { enabled: false }, handle: { enabled: false } }));
    const hg = deriveGeometry(p).hinge!;
    withScope((s) => {
      const { body, lid } = buildCase(wasm, p, s);
      const along = (rad: number, x0: number, x1: number) =>
        s.keep(s.keep(s.keep(wasm.Manifold.cylinder(x1 - x0, rad, rad, 48)).rotate([0, 90, 0])).translate([x0, hg.axisY, hg.axisZ]));
      for (const cx of hg.xs) {
        const xa = cx - hg.width / 2;
        const m0 = xa + hg.segment + hg.gap;
        const rod = along(hg.axle / 2 - 0.05, m0 - hg.gap, m0 + hg.segment + hg.gap);
        // Стрижень — суцільний у корпусі, у кришці для нього отвір.
        expect(overlap(s, rod, body)).toBeCloseTo(rod.volume(), 0);
        expect(overlap(s, rod, lid!)).toBeLessThan(1e-3);
      }
      // Корпус без стрижнів — щоб перевірити, чи кліпса проходить повз люльку.
      const rods = s.keep(wasm.Manifold.union(hg.xs.map((cx) => along(hg.axle / 2 + 0.05, cx - hg.width / 2 - 1, cx + hg.width / 2 + 1))));
      const cradle = s.keep(body.subtract(rods));
      const slide = (deg: number, pop: number, dist: number) => {
        const [dy, dz] = dir(pop);
        return overlap(s, cradle, s.keep(rotX(s, lid!, hg.axisY, hg.axisZ, deg).translate([0, dy * dist, dz * dist])));
      };
      // На 100° кліпса знімається вгору (проріз 160° + 100° + 180° = 80°).
      for (const dist of [1, 3, 6, 10, 16]) expect(slide(100, 80, dist)).toBeLessThan(1e-3);
      // Закрита — люлька не пускає кліпсу з осі.
      expect(slide(0, 340, 3)).toBeGreaterThan(0.05);
    });
  });

  it("магніти — лише 2 спереду; URL", () => {
    const p = effectiveParams(normalizeParams({ lid: { type: "hingePrinted" }, magnets: { enabled: true } }));
    const pl = magnetPlacements(p, deriveGeometry(p));
    expect(pl).toHaveLength(4);
    expect(pl.every((m) => m.y > 0)).toBe(true);
  });
});

describe("замок-защіпка", () => {
  /** Поворот навколо осі ±x / ±y, що проходить через origin. */
  const rotAbout = (s: Scope, m: Manifold, pv: { origin: number[]; axis: number[] }, deg: number) => {
    const [ox, oy, oz] = pv.origin;
    const e: [number, number, number] = [pv.axis[0] * deg, pv.axis[1] * deg, 0];
    return s.keep(s.keep(s.keep(m.translate([-ox, -oy, -oz])).rotate(e)).translate([ox, oy, oz]));
  };
  const lidRot = (s: Scope, m: Manifold, ay: number, az: number, deg: number) =>
    s.keep(s.keep(s.keep(m.translate([0, -ay, -az])).rotate([deg, 0, 0])).translate([0, ay, az]));

  for (const raw of [
    { lid: { type: "overlap" as const }, latch: { count: 2 as const } },
    { type: "reinforced" as const, lid: { type: "overlap" as const }, latch: { count: 1 as const, width: 15 } },
    { type: "reinforced" as const, lid: { type: "overlap" as const }, latch: { count: 2 as const, screw: "M2.5" as const, width: 30 } },
    { lid: { type: "hingeBolt" as const }, latch: { count: 1 as const } },
    { lid: { type: "hingePrinted" as const }, latch: { count: 1 as const, screw: "M2.5" as const, width: 30 } },
    { lid: { type: "overlap" as const }, latch: { count: 2 as const, side: "front" as const } },
    { type: "reinforced" as const, length: 180, lid: { type: "hingeBolt" as const }, latch: { count: 2 as const, side: "front" as const, width: 25 } },
  ]) {
    it(`${JSON.stringify(raw)}: тримає кришку, відкидається, кришка знімається`, () => {
      const p = effectiveParams(
        normalizeParams({ ...raw, magnets: { enabled: true }, handle: { enabled: true }, latch: { enabled: true, ...raw.latch } }),
      );
      const d = deriveGeometry(p);
      const la = d.latch!;
      expect(d.warnings.latch).toEqual([]);
      withScope((s) => {
        const { body, lid, handle, latch } = buildCase(wasm, p, s);
        const top = s.keep(lid!.add(handle!));
        for (const m of [body, lid!, latch!]) expect(m.status()).toBe("NoError");
        for (const m of [body, lid!]) {
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
        const comps = latch!.decompose().map((c) => s.keep(c));
        expect(comps.length).toBe(la.count);
        // Закрита: не зачіпає корпус і кришку; кришка вгору — впирається.
        expect(overlap(s, latch!, body)).toBeLessThan(1e-3);
        expect(overlap(s, latch!, top)).toBeLessThan(1e-3);
        expect(overlap(s, latch!, s.keep(lid!.translate([0, 0, 1])))).toBeGreaterThan(0.05);
        // Кожна защіпка відкидається назовні до 90° без зачеплень.
        const pivots = latchPivots(d);
        const opened = pivots.map((pv) => {
          const own = comps.reduce((best, c) => {
            const dist = (m: Manifold) => {
              const b = m.boundingBox();
              return Math.hypot((b.min[0] + b.max[0]) / 2 - pv.origin[0], (b.min[1] + b.max[1]) / 2 - pv.origin[1]);
            };
            return dist(c) < dist(best) ? c : best;
          });
          for (const deg of [15, 30, 45, 60, 75, 90]) {
            const r = rotAbout(s, own, pv, deg);
            expect(overlap(s, r, body)).toBeLessThan(1e-3);
            expect(overlap(s, r, top)).toBeLessThan(1e-3);
          }
          return rotAbout(s, own, pv, 90);
        });
        const openAll = s.keep(wasm.Manifold.union(opened));
        // Відкриті — кришка знімається (накладна) або відкривається (завіси).
        if (d.hinge) {
          for (const deg of [20, 50, 80, 100]) expect(overlap(s, openAll, lidRot(s, top, d.hinge.axisY, d.hinge.axisZ, deg))).toBeLessThan(1e-3);
        } else {
          for (const dz of [1, 3, 6, 10, 20]) expect(overlap(s, openAll, s.keep(top.translate([0, 0, dz])))).toBeLessThan(1e-3);
        }
        // Гвинт-вісь проходить крізь вушка й защіпку.
        const span = la.width + 2 * la.gap + 2 * la.ear;
        const screw = s.keep(wasm.Manifold.cylinder(span, la.hole / 2 - 0.1, la.hole / 2 - 0.1, 32).rotate([0, 90, 0]));
        for (const pv of pivots) {
          const along = pv.axis[0] !== 0;
          const placed = s.keep(
            s.keep(along ? screw.translate([-span / 2, 0, 0]) : s.keep(screw.rotate([0, 0, 90])).translate([0, -span / 2, 0])).translate(pv.origin as [number, number, number]),
          );
          expect(overlap(s, placed, body)).toBeLessThan(1e-3);
          expect(overlap(s, placed, latch!)).toBeLessThan(1e-3);
        }
        // Габарит.
        const { size } = bbox(s.keep(s.keep(body.add(lid!)).add(latch!)));
        expect(size[0]).toBeLessThanOrEqual(d.outer.length + 0.05);
        expect(size[1]).toBeLessThanOrEqual(d.outer.width + 0.05);
        // Для друку — на торці: висота = ширина защіпки.
        const pr = latchForPrint(wasm, s, d);
        expect(bbox(pr).size[2]).toBeCloseTo(la.width, 1);
        expect(bbox(pr).min[2]).toBeCloseTo(0, 3);
      });
    });
  }

  it("без кришки й з висувною — недоступна", () => {
    for (const type of ["none", "sliding"] as const) {
      const p = effectiveParams(normalizeParams({ lid: { type }, latch: { enabled: true } }));
      expect(p.latch.enabled).toBe(false);
      withScope((s) => expect(buildCase(wasm, p, s).latch).toBeUndefined());
    }
  });
});

describe("ребра посиленого кейса", () => {
  for (const lid of ["overlap", "hingeBolt", "hingePrinted", "sliding", "none"] as const) {
    it(`${lid}: ребро від дна до верху корпусу${lid === "sliding" || lid === "none" ? "" : " і далі на кришці до її верху"}`, () => {
      const p = effectiveParams(normalizeParams({ type: "reinforced", lid: { type: lid }, magnets: { enabled: false }, handle: { enabled: false } }));
      const d = deriveGeometry(p);
      const oL = d.shell.length;
      const oW = d.shell.width;
      const nL = Math.max(2, Math.round(p.length / PRINT.ribPitch));
      const x = -oL / 2 + oL / (nL + 1); // перше ребро на довгій стороні
      const y = oW / 2 + PRINT.ribDepth / 2; // посередині виступу ребра, спереду
      withScope((s) => {
        const { body, lid: top } = buildCase(wasm, p, s);
        const probe = (z: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, y, z]));
        const bodyTop = lid === "sliding" ? d.shell.height : d.seamZ;
        // Біля дна й верху кришки кінець ребра скошений площиною фаски — зондуємо над скосом.
        for (const z of [PRINT.edgeChamfer + PRINT.ribDepth + 0.5, bodyTop / 2, bodyTop - 0.3]) expect(overlap(s, body, probe(z))).toBeGreaterThan(0.05);
        if (top && lid !== "sliding") {
          for (const z of [d.seamZ + 0.3, d.shell.height - PRINT.edgeChamfer - PRINT.ribDepth - 0.5]) expect(overlap(s, top, probe(z))).toBeGreaterThan(0.05);
        }
      });
    });
  }
});

describe("відстань між зовнішніми кріпленнями", () => {
  for (const span of [20, 42, 60]) {
    it(`отвори вушок на ±${span / 2} мм`, () => {
      const p = normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, screws: { enabled: true, left: 2, right: 2, spanShort: span } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        expect(body.status()).toBe("NoError");
        const c = body.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        const x = d.shell.length / 2 + p.screws.ear / 2;
        const probe = (y: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, y, d.earThickness / 2]));
        for (const y of [-span / 2, span / 2]) {
          expect(overlap(s, body, probe(y))).toBeLessThan(1e-6); // отвір
          expect(overlap(s, body, probe(y + d.screwHole / 2 + 1))).toBeGreaterThan(0.05); // пластина поруч
        }
      });
    });
  }
});

describe("зовнішні кріплення по сторонах", () => {
  for (const type of ["normal", "reinforced"] as const) {
    it(`${type}: вушка на задній і передній, одне тіло, габарит по y`, () => {
      const p = normalizeParams({ type, magnets: { enabled: false }, handle: { enabled: false }, screws: { enabled: true, left: 0, right: 1, back: 2, front: 1, spanLong: 70 } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        expect(body.status()).toBe("NoError");
        const c = body.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        const b = body.boundingBox();
        const ear = p.screws.ear;
        expect(b.max[1] - b.min[1]).toBeCloseTo(d.shell.width + 2 * ear, 3);
        // Права сторона — −x (права рука глядача, що дивиться на перед).
        expect(b.min[0]).toBeCloseTo(-(d.shell.length / 2 + ear), 3);
        expect(d.outer.width).toBeCloseTo(d.shell.width + 2 * ear, 2);
        expect(d.outer.length).toBeCloseTo(d.shell.length + ear + d.variant.out, 2);
        const probe = (x: number, y: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, y, d.earThickness / 2]));
        const yo = d.shell.width / 2 + ear / 2;
        // Задня: два отвори на ±35, передня — один по центру.
        for (const x of [-35, 35]) {
          expect(overlap(s, body, probe(x, -yo))).toBeLessThan(1e-6);
          expect(overlap(s, body, probe(x + d.screwHole / 2 + 1, -yo))).toBeGreaterThan(0.05);
        }
        expect(overlap(s, body, probe(0, yo))).toBeLessThan(1e-6);
        expect(overlap(s, body, probe(d.screwHole / 2 + 1, yo))).toBeGreaterThan(0.05);
        // Ліва (+x) — без вушок, права (−x) — одне по центру.
        expect(overlap(s, body, probe(d.shell.length / 2 + ear / 2, 0))).toBeLessThan(1e-6);
        expect(overlap(s, body, probe(-d.shell.length / 2 - ear / 2, d.screwHole / 2 + 1))).toBeGreaterThan(0.05);
      });
    });
  }
});

describe("галтелі косинок зовнішніх кріплень", () => {
  for (const type of ["normal", "reinforced"] as const) {
    it(`${type}: біля верху косинки галтель не стирчить за похилу грань`, () => {
      const p = normalizeParams({ type, magnets: { enabled: false }, handle: { enabled: false }, screws: { enabled: true, left: 2, right: 2, ear: 12 } });
      const d = deriveGeometry(p);
      const oL = d.shell.length;
      const oW = d.shell.width;
      const rc = Math.min(d.radius, p.screws.ear / 2, d.earWidth / 2);
      const gl = Math.min(p.screws.ear - rc, d.seamZ - d.earThickness - 0.5);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const probe = (x: number, y: number, z: number) => s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([x, y, z]));
        for (const y of [-oW / 4, oW / 4]) {
          for (const side of [-1, 1]) {
            const yOut = y + (side * d.earWidth) / 2;
            // Висота h над вушком: косинка там виступає від стінки на gl − h.
            for (const h of [gl * 0.6, gl * 0.8, gl - 0.5]) {
              const reach = gl - h;
              // Поруч із косинкою (зовні й з боку отвору), далі за її виступ + 0,3 — порожньо.
              for (const dy of [0.4, -(d.gussetThickness + 0.4)]) {
                // Ребра посиленого (1,6 мм) можуть стояти впритул до вушка — пробуємо далі за ними.
                const x = oL / 2 + Math.max(reach + 0.5, d.variant.out ? d.variant.out + 0.3 : 0);
                expect(overlap(s, body, probe(x, yOut + side * dy, d.earThickness + h))).toBeLessThan(1e-6);
              }
            }
          }
        }
      });
    });
  }
});

describe("вбудовані перегородки", () => {
  const probe = (s: Scope, x: number, y: number, z: number, r = 0.3) =>
    s.keep(s.keep(wasm.Manifold.cube([2 * r, 2 * r, 2 * r], true)).translate([x, y, z]));

  for (const raw of [
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3 } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const }, dividers: { rows: 3, cols: 3, removed: ["v0_0", "h0_0"], scoop: true } },
    { lid: { type: "sliding" as const }, dividers: { rows: 2, cols: 2, low: true } },
    { lid: { type: "none" as const }, dividers: { rows: 1, cols: 4, scoop: true } },
    { lid: { type: "hingePrinted" as const }, dividers: { rows: 4, cols: 5, scoop: true }, magnets: { enabled: true } },
  ]) {
    it(`${JSON.stringify(raw)}: одне ціле з корпусом, не зачіпає кришку`, () => {
      const p = effectiveParams(
        normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, dividers: { type: "fixed", ...raw.dividers } }),
      );
      const d = deriveGeometry(p);
      const dl = d.dividers!;
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        expect(body.status()).toBe("NoError");
        const c = body.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        if (lid) expect(overlap(s, body, lid)).toBeLessThan(1e-3);
        const grid = dividerGrid(p);
        for (const sg of grid.segments) {
          const mx = (sg.x0 + sg.x1) / 2;
          const my = (sg.y0 + sg.y1) / 2;
          // Перегородка є по всій висоті: біля верху — пластик, над верхом — порожньо.
          expect(overlap(s, body, probe(s, mx, my, dl.top - 0.5))).toBeGreaterThan(0.1);
          expect(overlap(s, body, probe(s, mx, my, dl.top + 0.5))).toBeLessThan(1e-6);
        }
        // Прибрані відрізки — порожньо.
        for (const id of p.dividers.removed) {
          const [, v, r, cc] = /^([vh])(\d+)_(\d+)$/.exec(id)!;
          const x = v === "v" ? -p.length / 2 + (+cc + 1) * grid.cw : -p.length / 2 + (+cc + 0.5) * grid.cw;
          const y = v === "v" ? -p.width / 2 + (+r + 0.5) * grid.rh : -p.width / 2 + (+r + 1) * grid.rh;
          expect(overlap(s, body, probe(s, x, y, d.floor + dl.height / 2))).toBeLessThan(1e-6);
        }
        // Скруглене дно: у куті комірки біля дна — пластик, по центру — ні.
        if (dl.scoop) {
          const x0 = -p.length / 2 + grid.cw / 2;
          expect(overlap(s, body, probe(s, -p.length / 2 + 1, -p.width / 2 + grid.rh / 2, d.floor + 1))).toBeGreaterThan(0.1);
          expect(overlap(s, body, probe(s, x0, -p.width / 2 + grid.rh / 2, d.floor + 0.5))).toBeLessThan(1e-6);
        }
      });
    });
  }

  it("скруглене дно: у кутах комірки галтелі з'єднані — вертикальна галтель на всю висоту", () => {
    const p = normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, dividers: { type: "fixed", rows: 2, cols: 3, scoop: true } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const probe = (x: number, y: number, z: number) =>
        overlap(s, body, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([x, y, z])));
      // Кут середньої задньої комірки (перегородки x = −20 та y = 0): біля кута на половині висоти — галтель.
      const x0 = -20 + 0.8;
      const y0 = -0.8;
      expect(probe(x0 + 0.6, y0 - 0.6, d.floor + d.dividers!.height / 2)).toBeGreaterThan(0.01);
      // Посередині стінки комірки на тій самій висоті — порожньо (галтель лише в кутах).
      expect(probe(0, y0 - 0.6, d.floor + d.dividers!.height / 2)).toBeLessThan(1e-6);
      const c = body.decompose();
      expect(c.length).toBe(1);
      c.forEach((x) => x.delete());
    });
  });

  it("висота: до краю корпусу, «нижче» — на 10 мм, висувна — під пазом", () => {
    const base = { dividers: { type: "fixed" as const } };
    const ov = deriveGeometry(normalizeParams(base));
    expect(ov.dividers!.top).toBeCloseTo(ov.seamZ + ov.lipHeight);
    const low = deriveGeometry(normalizeParams({ dividers: { type: "fixed", low: true } }));
    expect(low.dividers!.top).toBeCloseTo(ov.dividers!.top - 10);
    const sl = deriveGeometry(normalizeParams({ ...base, lid: { type: "sliding" } }));
    expect(sl.dividers!.top).toBeLessThan(sl.seamZ);
    // Вручну: висота над дном; більша за край — до краю.
    const man = deriveGeometry(normalizeParams({ dividers: { type: "fixed", manual: true, height: 12 } }));
    expect(man.dividers!.top).toBeCloseTo(man.floor + 12, 3);
    const tall = deriveGeometry(normalizeParams({ dividers: { type: "fixed", manual: true, height: 140 } }));
    expect(tall.dividers!.top).toBeCloseTo(ov.dividers!.top, 3);
  });

  it("перфорація дна обходить перегородки", () => {
    const p = normalizeParams({
      dividers: { type: "fixed", rows: 2, cols: 3, scoop: true },
      perforation: { enabled: true, walls: false, floor: true, size: 5 },
    });
    const d = deriveGeometry(p);
    const pl = perfLayout(p, d);
    expect(pl.floor.length).toBeGreaterThan(0);
    const band = 1.6 / 2 + d.dividers!.scoop;
    for (const [x, y] of pl.floor) {
      for (const sg of dividerGrid(p).segments) {
        const dist = sg.v ? Math.abs(x - sg.x0) - pl.half.x : Math.abs(y - sg.y0) - pl.half.y;
        const within = sg.v ? y > sg.y0 && y < sg.y1 : x > sg.x0 && x < sg.x1;
        if (within) expect(dist).toBeGreaterThanOrEqual(band);
      }
    }
  });

  it("попередження: мала комірка, отвір у дні на лінії", () => {
    const small = deriveGeometry(normalizeParams({ length: 60, dividers: { type: "fixed", rows: 2, cols: 8 } }));
    expect(small.warnings.dividers.join()).toContain("менша за 15");
    // 2 отвори по осі x (y = 0) — на горизонтальній лінії 2 рядків; з 1 рядком — ні.
    const fmOn = deriveGeometry(normalizeParams({ dividers: { type: "fixed", rows: 2, cols: 1 }, floorMounts: { enabled: true, count: 2 } }));
    expect(fmOn.warnings.dividers.join()).toContain("Отвір у дні");
    const fmOff = deriveGeometry(normalizeParams({ dividers: { type: "fixed", rows: 1, cols: 2 }, floorMounts: { enabled: true, count: 2 } }));
    expect(fmOff.warnings.dividers).toEqual([]);
    // L = 120, 3 стовпці → лінії x = ±20; стійки 4 шт з відстанню 40 — на них.
    const st = deriveGeometry(normalizeParams({ dividers: { type: "fixed", rows: 1, cols: 3 }, standoffs: { enabled: true, boards: [{ count: 4, spanX: 40, spanY: 30 }] } }));
    expect(st.warnings.dividers.join()).toContain("Стійка");
  });
});

describe("зона кутових стійок магнітів", () => {
  it("покриває консоль, за нею — порожньо; із завісами й висувною — 2 кути", () => {
    const p = normalizeParams({ magnets: { enabled: true, diameter: 10 }, handle: { enabled: false } });
    const d = deriveGeometry(p);
    const mz = d.magnetZone!;
    expect(mz.corners).toHaveLength(4);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const z = (mz.low + d.seamZ) / 2;
      const cube = (x: number, y: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, y, z]));
      for (const [sx, sy] of mz.corners) {
        // Усередині зони біля кута — консоль; одразу за зоною по діагоналі — порожнина.
        expect(overlap(s, body, cube(sx * (p.length / 2 - mz.size / 3), sy * (p.width / 2 - mz.size / 3)))).toBeGreaterThan(0.01);
        expect(overlap(s, body, cube(sx * (p.length / 2 - mz.size - 0.5), sy * (p.width / 2 - mz.size - 0.5)))).toBeLessThan(1e-6);
        // Уздовж стінки за межею зони — теж порожньо (галтель уміщається в зону).
        expect(overlap(s, body, cube(sx * (p.length / 2 - mz.size - 0.5), sy * (p.width / 2 - 1)))).toBeLessThan(1e-6);
      }
    });
    expect(deriveGeometry(normalizeParams({ lid: { type: "hingeBolt" }, magnets: { enabled: true } })).magnetZone!.corners).toHaveLength(2);
    // Висувна — 2 кути з боку висування (+x).
    const sl = deriveGeometry(effectiveParams(normalizeParams({ lid: { type: "sliding" }, magnets: { enabled: true } }))).magnetZone!;
    expect(sl.corners.every(([sx]) => sx > 0)).toBe(true);
    expect(sl.corners).toHaveLength(2);
  });
});

describe("вкладиші", () => {
  for (const raw of [
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3 } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const }, dividers: { rows: 3, cols: 3, removed: ["v0_0", "h0_0"], scoop: true }, magnets: { enabled: true } },
    { lid: { type: "none" as const }, dividers: { rows: 2, cols: 2, scoop: true } },
    { lid: { type: "sliding" as const }, dividers: { rows: 1, cols: 2, low: true } },
    { lid: { type: "overlap" as const }, dividers: { rows: 4, cols: 4 }, magnets: { enabled: true, diameter: 10 } },
  ]) {
    it(`${JSON.stringify(raw)}: по вкладишу на комірку, не зачіпають кейс і одне одного`, () => {
      const p = effectiveParams(
        normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, dividers: { type: "bins", ...raw.dividers } }),
      );
      const d = deriveGeometry(p);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const bins = buildBins(wasm, s, p, d);
        expect(bins).toHaveLength(regions(p.dividers.rows, p.dividers.cols, p.dividers.removed).length);
        for (const b of bins) {
          expect(b.m.status()).toBe("NoError");
          const c = b.m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
          expect(overlap(s, b.m, parts.body)).toBeLessThan(1e-3);
          if (parts.lid) expect(overlap(s, b.m, parts.lid)).toBeLessThan(1e-3);
          // Порожнисті: над дном по центру габариту — порожньо (для Г — центр першої комірки нижче).
          const bb = b.m.boundingBox();
          expect(bb.min[2]).toBeCloseTo(d.floor, 3);
          expect(bb.max[2]).toBeCloseTo(d.dividers!.top, 3);
        }
        // Попарно не перетинаються, а зсунуті на 0,2 мм — теж (зазор ≥ 0,5).
        for (let i = 0; i < bins.length; i++)
          for (let j = i + 1; j < bins.length; j++) {
            expect(overlap(s, bins[i].m, bins[j].m)).toBeLessThan(1e-3);
            for (const [dx, dy] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]]) {
              expect(overlap(s, s.keep(bins[i].m.translate([dx, dy, 0])), bins[j].m)).toBeLessThan(1e-3);
            }
          }
        // Корпус без вбудованих перегородок; вкладиші — окрема деталь.
        expect(parts.bins).toBeDefined();
      });
    });
  }

  for (const raw of [
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3 }, magnets: { enabled: true, diameter: 8 } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const }, dividers: { rows: 3, cols: 3, scoop: true }, magnets: { enabled: true, diameter: 12, thickness: 4 } },
    { lid: { type: "sliding" as const }, dividers: { rows: 2, cols: 2 }, magnets: { enabled: true, diameter: 10 } },
    // «Нижче на 10 мм»: верх вкладиша в зоні клина консолі, нижче за її блок.
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3, low: true }, magnets: { enabled: true, diameter: 8 } },
    { type: "reinforced" as const, height: 60, dividers: { rows: 2, cols: 2, low: true, scoop: true }, magnets: { enabled: true, diameter: 12, thickness: 4 } },
  ]) {
    it(`${JSON.stringify(raw)}: «до стінки з вирізом» — кутовий засувається в кут під консоль`, () => {
      const p = effectiveParams(
        normalizeParams({ handle: { enabled: false }, ...raw, dividers: { type: "bins", binCorner: "under", ...raw.dividers } }),
      );
      const d = deriveGeometry(p);
      const mz = d.magnetZone!;
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        const bins = buildBins(wasm, s, p, d);
        const around = buildBins(wasm, s, { ...p, dividers: { ...p.dividers, binCorner: "around" } }, d);
        for (const b of bins) {
          expect(b.m.status()).toBe("NoError");
          const c = b.m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
          expect(overlap(s, b.m, body)).toBeLessThan(1e-3);
          if (lid) expect(overlap(s, b.m, lid)).toBeLessThan(1e-3);
          // Друк стоячи: звис не крутіший за 45°.
          expect(maxOverhang(s.keep(b.m.translate([0, 0, -d.floor])))).toBeLessThanOrEqual(45.5);
        }
        for (const [sx, sy] of mz.corners) {
          const cx = sx * (p.length / 2 - 3);
          const cy = sy * (p.width / 2 - 3);
          const probe = s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([cx, cy, d.floor + 0.6]));
          const i = bins.findIndex((b) => overlap(s, b.m, probe) > 0.01);
          // Дно кутового вкладиша доходить під консоль, а «обхід стійки» — ні.
          expect(i).toBeGreaterThanOrEqual(0);
          expect(around.some((b) => overlap(s, b.m, probe) > 0.01)).toBe(false);
          expect(bins[i].m.volume()).toBeGreaterThan(around[i].m.volume());
          // Ставиться першим: опущений ближче до центру, засувається по діагоналі в кут.
          const reach = mz.size + 2;
          for (let t = reach; t >= 0; t -= 0.5) {
            expect(overlap(s, s.keep(bins[i].m.translate([-sx * t, -sy * t, 0])), body)).toBeLessThan(1e-3);
          }
        }
      });
    });
  }

  for (const raw of [
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3 } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const }, dividers: { rows: 3, cols: 3, removed: ["v0_0", "h0_0"], scoop: true }, magnets: { enabled: true } },
    { lid: { type: "none" as const }, dividers: { rows: 2, cols: 2 } },
    { lid: { type: "sliding" as const }, dividers: { rows: 3, cols: 2, low: true } },
  ]) {
    it(`${JSON.stringify(raw)}: сітка на дні — вкладиші сідають на ребра й не з'їжджають`, () => {
      const p = effectiveParams(
        normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, dividers: { type: "bins", binGrid: true, ...raw.dividers } }),
      );
      const d = deriveGeometry(p);
      withScope((s) => {
        const { body } = buildCase(wasm, p, s);
        const plain = buildCase(wasm, { ...p, dividers: { ...p.dividers, binGrid: false } }, s).body;
        expect(body.volume()).toBeGreaterThan(plain.volume() + 1); // ребра є
        // Ребра з'єднані: у внутрішньому вузлі сітки (перетин ліній) — пластик.
        if (p.dividers.rows > 1 && p.dividers.cols > 1 && !p.dividers.removed.length) {
          const nx = -p.length / 2 + p.length / p.dividers.cols;
          const ny = -p.width / 2 + p.width / p.dividers.rows;
          const node = s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([nx, ny, d.floor + 0.5]));
          expect(overlap(s, body, node)).toBeGreaterThan(0.01);
        }
        const c = body.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        const bins = buildBins(wasm, s, p, d);
        for (const b of bins) {
          expect(b.m.status()).toBe("NoError");
          expect(overlap(s, b.m, body)).toBeLessThan(1e-3);
          for (const [dx, dy] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]]) {
            expect(overlap(s, s.keep(b.m.translate([dx, dy, 0])), body)).toBeLessThan(1e-3);
          }
          expect(maxOverhang(s.keep(b.m.translate([0, 0, -d.floor])))).toBeLessThanOrEqual(45.5);
        }
        // Вкладиш, що має сусіда праворуч / попереду, упирається в ребро при зсуві на 1,5 мм.
        const bb = bins.map((b) => b.m.boundingBox());
        const inner = bins.findIndex((_, i) => bb[i].max[0] < p.length / 2 - 5);
        expect(inner).toBeGreaterThanOrEqual(0);
        expect(overlap(s, s.keep(bins[inner].m.translate([1.5, 0, 0])), body)).toBeGreaterThan(0.01);
      });
    });
  }

  it("сітка на дні з «до стінки з вирізом» — фаски під ребра є й у кутових", () => {
    const raw = { magnets: { enabled: true }, handle: { enabled: false }, dividers: { type: "bins" as const, rows: 2, cols: 3, binCorner: "under" as const } };
    const withGrid = effectiveParams(normalizeParams({ ...raw, dividers: { ...raw.dividers, binGrid: true } }));
    const noGrid = effectiveParams(normalizeParams(raw));
    const d = deriveGeometry(withGrid);
    withScope((s) => {
      const a = buildBins(wasm, s, withGrid, d);
      const b = buildBins(wasm, s, noGrid, deriveGeometry(noGrid));
      // Кожен вкладиш має сусіда — у кожного фаска знімає об'єм.
      a.forEach((x, i) => expect(x.m.volume()).toBeLessThan(b[i].m.volume() - 0.5));
      const { body } = buildCase(wasm, withGrid, s);
      for (const x of a) expect(overlap(s, x.m, body)).toBeLessThan(1e-3);
    });
  });

  it("сітка на дні, Г-подібні вкладиші: фаска по всьому низу, у куті згину теж", () => {
    // Конфігурація з ?c=1321e0f0445b4c68182081: 3 × 4, кілька Г-подібних.
    const p = normalizeParams({
      magnets: { enabled: false },
      dividers: { type: "bins", rows: 3, cols: 4, removed: ["h0_0", "h1_2", "v0_1", "v2_2"], binGrid: true },
    });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const bins = buildBins(wasm, s, p, d);
      for (const b of bins) {
        expect(b.m.status()).toBe("NoError");
        const c = b.m.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        expect(overlap(s, b.m, body)).toBeLessThan(1e-3);
        expect(maxOverhang(s.keep(b.m.translate([0, 0, -d.floor])))).toBeLessThanOrEqual(45.5);
        // Нижнє ребро біля стінки кейса теж зрізане: низ вкладиша не доходить до краю габариту.
        const bb = b.m.boundingBox();
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([bb.min[0] + 0.3, (bb.min[1] + bb.max[1]) / 2, d.floor + 0.2]));
        expect(overlap(s, b.m, probe)).toBeLessThan(1e-6);
      }
    });
  });

  it("сітка на дні з «до стінки з вирізом» — попередження", () => {
    const d = deriveGeometry(normalizeParams({ magnets: { enabled: true }, dividers: { type: "bins", binGrid: true, binCorner: "under" } }));
    expect(d.warnings.dividers.join()).toContain("Ребра сітки на дні");
    const ok = deriveGeometry(normalizeParams({ magnets: { enabled: true }, dividers: { type: "bins", binGrid: true, binCorner: "around" } }));
    expect(ok.warnings.dividers).toEqual([]);
  });

  it("порожнина вкладиша й стінка 1,2 мм", () => {
    const p = normalizeParams({ magnets: { enabled: false }, dividers: { type: "bins", rows: 1, cols: 1 } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const [b] = buildBins(wasm, s, p, d);
      const zc = d.floor + d.dividers!.height / 2;
      const cube = (x: number, y: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, y, zc]));
      expect(overlap(s, b.m, cube(0, 0))).toBeLessThan(1e-6);
      // Стінка: від −L/2 + 0,5 (зазор) до + 1,2.
      expect(overlap(s, b.m, cube(-p.length / 2 + 0.5 + 0.6, 0))).toBeGreaterThan(0.05);
      expect(overlap(s, b.m, cube(-p.length / 2 + 0.5 + 1.2 + 0.4, 0))).toBeLessThan(1e-6);
    });
  });

  it("вкладиші з отворами в дні — попередження", () => {
    const d = deriveGeometry(normalizeParams({ dividers: { type: "bins" }, floorMounts: { enabled: true } }));
    expect(d.warnings.dividers.join()).toContain("Вкладиші стоять на дні");
  });
});

describe("решітка «в замок»", () => {
  for (const raw of [
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3 } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const }, dividers: { rows: 3, cols: 3, removed: ["v0_0", "h0_0"] }, magnets: { enabled: true } },
    { lid: { type: "none" as const }, dividers: { rows: 2, cols: 2 } },
    { lid: { type: "sliding" as const }, dividers: { rows: 3, cols: 2, low: true } },
    { lid: { type: "overlap" as const }, dividers: { rows: 4, cols: 5 }, magnets: { enabled: true, diameter: 10 } },
  ]) {
    it(`${JSON.stringify(raw)}: планки складаються без перетинів і стоять у кейсі`, () => {
      const p = effectiveParams(
        normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, dividers: { type: "grid", ...raw.dividers } }),
      );
      const d = deriveGeometry(p);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const strips = buildStrips(wasm, s, p, d);
        // Об'єднання для решітки не діють — усі лінії є.
        expect(strips).toHaveLength(p.dividers.rows - 1 + p.dividers.cols - 1);
        expect(parts.strips).toBeDefined();
        for (const sp of strips) {
          expect(sp.m.status()).toBe("NoError");
          const c = sp.m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
          expect(overlap(s, sp.m, parts.body)).toBeLessThan(1e-3);
          if (parts.lid) expect(overlap(s, sp.m, parts.lid)).toBeLessThan(1e-3);
          const bb = sp.m.boundingBox();
          expect(bb.min[2]).toBeCloseTo(d.floor, 3);
          expect(bb.max[2]).toBeCloseTo(d.dividers!.top, 3);
          // Лежачи для друку — товщина 1,6 мм по висоті.
          const pr = stripForPrint(s, sp).boundingBox();
          expect(pr.max[2] - pr.min[2]).toBeCloseTo(1.6, 3);
        }
        // На перетинах — прорізи з зазором: навіть зсунуті на 0,1 мм не зачіпаються.
        for (let i = 0; i < strips.length; i++)
          for (let j = i + 1; j < strips.length; j++)
            for (const sh of [[0, 0, 0], [0.1, 0, 0], [-0.1, 0, 0], [0, 0.1, 0], [0, -0.1, 0], [0, 0, 0.1], [0, 0, -0.1]] as const) {
              expect(overlap(s, s.keep(strips[i].m.translate([...sh])), strips[j].m)).toBeLessThan(1e-3);
            }
      });
    });
  }
});

describe("знімні перегородки", () => {
  for (const raw of [
    { lid: { type: "overlap" as const }, dividers: { rows: 2, cols: 3 } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const }, dividers: { rows: 3, cols: 3, removed: ["v0_0", "h0_0"] }, magnets: { enabled: true } },
    { lid: { type: "none" as const }, dividers: { rows: 2, cols: 2 } },
    { lid: { type: "sliding" as const }, dividers: { rows: 3, cols: 2, low: true } },
    { lid: { type: "hingePrinted" as const }, dividers: { rows: 2, cols: 2, removed: ["h0_0"] } },
    { lid: { type: "overlap" as const }, dividers: { rows: 4, cols: 4 }, magnets: { enabled: true, diameter: 10 } },
  ]) {
    it(`${JSON.stringify(raw)}: стоять у пазах, тримаються, виймаються вгору`, () => {
      const p = effectiveParams(
        normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, dividers: { type: "removable", ...raw.dividers } }),
      );
      const d = deriveGeometry(p);
      const dl = d.dividers!;
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const ps = buildPieces(wasm, s, p, d);
        expect(ps).toHaveLength(pieces(p).length);
        expect(parts.pieces).toBeDefined();
        const bc = parts.body.decompose();
        expect(bc.length).toBe(1);
        bc.forEach((x) => x.delete());
        for (const sp of ps) {
          expect(sp.m.status()).toBe("NoError");
          const c = sp.m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
          expect(overlap(s, sp.m, parts.body)).toBeLessThan(1e-3);
          if (parts.lid) expect(overlap(s, sp.m, parts.lid)).toBeLessThan(1e-3);
          const bb = sp.m.boundingBox();
          expect(bb.min[2]).toBeCloseTo(d.floor - dl.floorSlot + 0.15, 3);
          // Паз у дні тримає: зсув поперек на 0,5 мм — у корпус.
          const side: [number, number, number] = sp.long ? [0, 0.5, 0] : [0.5, 0, 0];
          expect(overlap(s, s.keep(sp.m.translate(side)), parts.body)).toBeGreaterThan(1e-3);
          // Виймається вгору: пази відкриті догори.
          for (const dz of [0.5, 2, 5, dl.height / 2, dl.height + dl.floorSlot + 1]) {
            expect(overlap(s, s.keep(sp.m.translate([0, 0, dz])), parts.body)).toBeLessThan(1e-3);
          }
        }
        for (let i = 0; i < ps.length; i++)
          for (let j = i + 1; j < ps.length; j++)
            for (const sh of [[0, 0, 0], [0.1, 0, 0], [-0.1, 0, 0], [0, 0.1, 0], [0, -0.1, 0], [0, 0, 0.1]] as const) {
              expect(overlap(s, s.keep(ps[i].m.translate([...sh])), ps[j].m)).toBeLessThan(1e-3);
            }
      });
    });
  }

  it("Т-стик: на наскрізній — паз із напрямних; шматок у ньому тримається, виймається вгору", () => {
    // 2 × 2 без h0_0: вертикаль наскрізна, горизонталь праворуч закінчується на ній; і навпаки.
    for (const removed of [["h0_0"], ["v0_0"]]) {
      const p = effectiveParams(normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, dividers: { type: "removable", rows: 2, cols: 2, removed } }));
      const d = deriveGeometry(p);
      withScope((s) => {
        const ps = buildPieces(wasm, s, p, d);
        const list = pieces(p);
        const through = ps[list.findIndex((x) => x.b - x.a === 2)];
        const ending = ps[list.findIndex((x) => x.b - x.a === 1)];
        expect(overlap(s, ending.m, through.m)).toBeLessThan(1e-3);
        // Напрямні: наскрізна важча за таку саму без стику.
        const plain = buildPieces(wasm, s, { ...p, dividers: { ...p.dividers, removed: [] } }, d);
        expect(through.m.volume()).toBeGreaterThan(Math.min(...plain.map((x) => x.m.volume())));
        // Зсув поперек себе (уздовж наскрізної) на 0,5 мм — упирається в напрямні.
        for (const dd of [0.5, -0.5]) {
          const v: [number, number, number] = ending.long ? [0, dd, 0] : [dd, 0, 0];
          expect(overlap(s, s.keep(ending.m.translate(v)), through.m)).toBeGreaterThan(1e-3);
        }
        // Паз відкритий згори: шматок виймається вгору, не зачіпаючи наскрізну.
        for (const dz of [1, d.dividers!.height / 2, d.dividers!.height + 2]) {
          expect(overlap(s, s.keep(ending.m.translate([0, 0, dz])), through.m)).toBeLessThan(1e-3);
        }
      });
    }
  });

  it("штабель: решітка від стінки з вирізом під поребрик; напрямні знімних — не далі за поребрик", () => {
    const base = { magnets: { enabled: false }, handle: { enabled: false }, lid: { type: "none" as const } };
    const pg = effectiveParams(normalizeParams({ ...base, dividers: { type: "grid", rows: 2, cols: 3 } }));
    const dg = deriveGeometry(pg);
    withScope((s) => {
      const { body } = buildCase(wasm, pg, s);
      for (const sp of buildStrips(wasm, s, pg, dg)) {
        expect(overlap(s, sp.m, body)).toBeLessThan(1e-3);
        const bb = sp.m.boundingBox();
        const reach = sp.long ? pg.length / 2 - bb.max[0] : pg.width / 2 - bb.max[1];
        expect(reach).toBeCloseTo(0.5, 2); // до стінки, а не до поребрика
      }
    });
    const pr = effectiveParams(normalizeParams({ ...base, dividers: { type: "removable", rows: 2, cols: 3 } }));
    const dr = deriveGeometry(pr);
    withScope((s) => {
      const { body } = buildCase(wasm, pr, s);
      const x = -pr.length / 2 + pr.length / 3 + (1.9 / 2 + 0.6);
      const probe = (dy: number) =>
        overlap(s, body, s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([x, -pr.width / 2 + dy, dr.floor + dr.dividers!.height / 2])));
      const curbW = dr.joinGap + 0.8;
      expect(probe(curbW - 0.2)).toBeGreaterThan(0.004); // напрямна
      expect(probe(curbW + 0.3)).toBeLessThan(1e-6); // далі — порожньо
      for (const sp of buildPieces(wasm, s, pr, dr)) expect(overlap(s, sp.m, body)).toBeLessThan(1e-3);
    });
  });

  it("напрямні на стінці з галтеллю зовні, паз між ними вільний", () => {
    const p = effectiveParams(normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, dividers: { type: "removable", rows: 2, cols: 3 } }));
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const x = -p.length / 2 + p.length / 3; // перша вертикаль
      const y = -p.width / 2; // задня стінка
      const z = d.floor + d.dividers!.height / 2;
      const probe = (px: number, py: number) => overlap(s, body, s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([px, py, z])));
      const outer = (1.6 + 0.3) / 2 + 1.2; // зовнішня грань напрямної від осі
      // Галтель R 1,5 у куті напрямна–стінка: біля самого кута — пластик,
      // ближче до центру дуги — порожньо.
      expect(probe(x + outer + 0.25, y + 0.25)).toBeGreaterThan(0.005);
      expect(probe(x + outer + 1.0, y + 1.0)).toBeLessThan(1e-6);
      expect(probe(x + outer + 1.8, y + 0.3)).toBeLessThan(1e-6);
      expect(probe(x, y + 0.8)).toBeLessThan(1e-6); // паз вільний
      expect(probe(x + 0.8, y + 0.8)).toBeLessThan(1e-6); // паз вільний біля напрямної (півпаза 0,95)
    });
  });

  it("кут «Г»: горизонталь виходить за кут і несе паз, вертикаль стоїть у ньому", () => {
    // 2 × 2 без v1_0 і h0_1: вертикаль зверху й горизонталь зліва сходяться в центрі кутом.
    const p = effectiveParams(normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, dividers: { type: "removable", rows: 2, cols: 2, removed: ["v1_0", "h0_1"] } }));
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const ps = buildPieces(wasm, s, p, d);
      expect(ps).toHaveLength(2);
      const hor = ps.find((x) => x.long)!;
      const ver = ps.find((x) => !x.long)!;
      expect(overlap(s, hor.m, ver.m)).toBeLessThan(1e-3);
      for (const x of ps) expect(overlap(s, x.m, body)).toBeLessThan(1e-3);
      // Горизонталь виходить за вузол (x = 0) на паз для вертикалі.
      expect(hor.m.boundingBox().max[0]).toBeGreaterThan(1.6 / 2 + 1.2);
      expect(hor.rails).toBe(-1); // напрямні з боку вертикалі (−y)
      // Кут «Г»: галтель лише біля напрямної з боку довгої частини горизонталі
      // (x < 0); біля зовнішньої напрямної (кінець, x > 0) — ні.
      const zc = d.floor + d.dividers!.height / 2;
      const at = (x: number) => overlap(s, hor.m, s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([x, -(0.8 + 0.25), zc])));
      expect(at(-(1.9 / 2 + 1.2 + 0.25))).toBeGreaterThan(0.004);
      expect(at(1.9 / 2 + 1.2 + 0.25)).toBeLessThan(1e-6);
      // Вертикаль у пазу: убік не зсувається, вгору виймається.
      for (const dx of [0.5, -0.5]) expect(overlap(s, s.keep(ver.m.translate([dx, 0, 0])), hor.m)).toBeGreaterThan(1e-3);
      expect(overlap(s, s.keep(ver.m.translate([0, 0, d.dividers!.height / 2])), hor.m)).toBeLessThan(1e-3);
    });
  });

  it("класична сітка 2 × 3: довга суцільна, поперечні — шматки в пазах на ній і на стінках", () => {
    const p = effectiveParams(normalizeParams({ handle: { enabled: false }, dividers: { type: "removable", rows: 2, cols: 3 } }));
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const ps = buildPieces(wasm, s, p, d);
      // 1 довга + 2 лінії × 2 шматки.
      expect(ps.filter((x) => x.long)).toHaveLength(1);
      expect(ps.filter((x) => !x.long)).toHaveLength(4);
      const long = ps.find((x) => x.long)!;
      expect(long.rails).toBe(2); // напрямні з обох боків на кожному перетині
      for (const x of ps) {
        expect(overlap(s, x.m, body)).toBeLessThan(1e-3);
        if (x.long) continue;
        // Короткий шматок: один кінець — на стінці між напрямними, другий — на довгій.
        for (const dx of [0.5, -0.5]) {
          const moved = s.keep(x.m.translate([dx, 0, 0]));
          expect(overlap(s, moved, long.m) + overlap(s, moved, body)).toBeGreaterThan(1e-3);
        }
      }
    });
    // Стінки й фальц цілі: у корпусі нічого не вирізано над дном.
    const plain = effectiveParams(normalizeParams({ handle: { enabled: false }, dividers: { type: "none" } }));
    withScope((s) => {
      const a = buildCase(wasm, p, s).body;
      const b = buildCase(wasm, plain, s).body;
      const above = s.keep(s.keep(wasm.Manifold.cube([500, 500, 100])).translate([-250, -250, d.floor + 0.01]));
      // Над дном у корпусі зі знімними лише додалось (напрямні), нічого не прибрано.
      expect(s.keep(s.keep(b.intersect(above)).subtract(a)).volume()).toBeLessThan(1e-3);
    });
  });

  it("усі види вузлів разом: шматки не перетинаються, друк без звисів", () => {
    // 3 × 4 з прибраними відрізками: є перетини «+», Т-стики з напрямними й кути «Г».
    const p = effectiveParams(
      normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, dividers: { type: "removable", rows: 3, cols: 4, removed: ["v0_1", "h1_2", "h0_0", "v2_2"] } }),
    );
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const ps = buildPieces(wasm, s, p, d);
      expect(ps.some((x) => x.rails)).toBe(true);
      for (const sp of ps) {
        const c = sp.m.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        expect(overlap(s, sp.m, body)).toBeLessThan(1e-3);
        // Напрямні з одного боку — плиском ними догори, звис не крутіший за 45°.
        if (sp.rails !== 2) expect(maxOverhang(stripForPrint(s, sp))).toBeLessThanOrEqual(45.5);
      }
      for (let i = 0; i < ps.length; i++)
        for (let j = i + 1; j < ps.length; j++)
          for (const sh of [[0, 0, 0], [0.1, 0, 0], [-0.1, 0, 0], [0, 0.1, 0], [0, -0.1, 0]] as const) {
            expect(overlap(s, s.keep(ps[i].m.translate([...sh])), ps[j].m)).toBeLessThan(1e-3);
          }
    });
  });

  it("попередження про вільний кінець", () => {
    const d = deriveGeometry(normalizeParams({ dividers: { type: "removable", rows: 3, cols: 2, removed: ["v1_0", "v2_0", "h0_0", "h0_1"] } }));
    expect(d.warnings.dividers.join()).toContain("ні в що не впирається");
  });
});

describe("висота кришки й фальц накладної", () => {
  for (const raw of [
    { lid: { type: "overlap" as const, heightAuto: false, height: 5 }, magnets: { enabled: false } },
    { lid: { type: "overlap" as const, heightAuto: false, height: 30 }, magnets: { enabled: true } },
    { lid: { type: "overlap" as const, lipAuto: false, lip: 8, lipGap: 0.4 }, magnets: { enabled: true } },
    { type: "reinforced" as const, lid: { type: "hingeBolt" as const, heightAuto: false, height: 6 }, magnets: { enabled: false } },
  ]) {
    it(`${JSON.stringify(raw)}: кришка сідає, висота кейса та сама`, () => {
      const p = effectiveParams(normalizeParams({ handle: { enabled: false }, ...raw }));
      const d = deriveGeometry(p);
      expect(d.lidHeight).toBeGreaterThan(d.lidRange.min - 1); // межа для панелі округлена вгору
      if (!p.lid.heightAuto) expect(d.lidHeight).toBeCloseTo(Math.min(Math.max(p.lid.height, d.lidRange.min), d.lidRange.max), 1);
      if (!p.lid.lipAuto) {
        expect(d.lipHeight).toBe(8);
        expect(d.joinGap).toBe(0.4);
      }
      withScope((s) => {
        const { body, lid } = buildCase(wasm, p, s);
        expect(overlap(s, body, lid!)).toBeLessThan(1e-3);
        for (const m of [body, lid!]) {
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
        const { size } = bbox(s.keep(body.add(lid!)));
        expect(size[2]).toBeCloseTo(d.shell.height, 1);
        // Кришка з фальцом знімається вгору.
        for (const dz of [1, 5, 15]) expect(overlap(s, body, s.keep(lid!.translate([0, 0, dz])))).toBeLessThan(1e-3);
      });
    });
  }
});

describe("без кришки — штабель", () => {
  for (const raw of [
    {},
    { type: "reinforced" as const, screws: { enabled: true } },
    { wall: 3, floor: 1.2, lid: { type: "none" as const, stackLip: 5, stackGap: 0.5 } },
  ]) {
    it(`кейси ставляться один на одний: ${JSON.stringify(raw)}`, () => {
      const p = normalizeParams({ magnets: { enabled: false }, handle: { enabled: false }, ...raw, lid: { type: "none", ...(raw as { lid?: object }).lid } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        expect(Object.keys(parts)).toEqual(["body"]);
        const { body } = parts;
        expect(body.status()).toBe("NoError");
        const comps = body.decompose();
        expect(comps.length).toBe(1);
        comps.forEach((c) => c.delete());
        // Верхній кейс стоїть на нижньому з кроком seamZ (= дно + висота):
        // бортик нижнього заходить у виїмку верхнього без перетину…
        const upper = s.keep(body.translate([0, 0, d.seamZ]));
        expect(overlap(s, body, upper)).toBeLessThan(1e-3);
        // …і лежить на ньому (опустити ще на 0,1 мм — уже врізається).
        expect(overlap(s, body, s.keep(body.translate([0, 0, d.seamZ - 0.1])))).toBeGreaterThan(1);
        // Бортик справді всередині виїмки: верхній кейс, зсунутий убік на 1 мм, врізається.
        expect(overlap(s, body, s.keep(body.translate([1, 0, d.seamZ])))).toBeGreaterThan(0.1);
        // Габарит по висоті: дно + висота + бортик.
        const b = body.boundingBox();
        expect(b.max[2] - b.min[2]).toBeCloseTo(d.outer.height, 3);
      });
    });
  }

  it("виїмка не прорізає дно наскрізь (поребрик)", () => {
    const p = normalizeParams({ lid: { type: "none", stackLip: 5, stackGap: 0.3 }, floor: 1.2, magnets: { enabled: false } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const depth = d.lipHeight + d.joinGap;
      // Над стелею виїмки біля стінки всередині кейса — пластик, а не щілина.
      const probe = s.keep(s.keep(wasm.Manifold.cube([0.1, 2, 0.4], false)).translate([p.length / 2 - d.joinGap / 2 - 0.05, -1, depth + 0.1]));
      expect(overlap(s, probe, body)).toBeGreaterThan(0.07);
    });
  });
});

describe("printOrient", () => {
  it("кожна деталь стоїть на z = 0, кришка стелею вниз", () => {
    const p = normalizeParams({ ...ALL_ON });
    const d = deriveGeometry(p);
    withScope((s) => {
      const parts = buildCase(wasm, p, s);
      for (const [id, m] of Object.entries(parts)) {
        const o = printOrient(s, id as "body" | "lid" | "handle", m);
        expect(bbox(o).min[2]).toBeCloseTo(0, 5);
      }
      // Кришка перевернута: найширша частина (стеля) — на столі.
      const lid = printOrient(s, "lid", parts.lid!);
      const slice = s.keep(lid.intersect(s.keep(s.keep(wasm.Manifold.cube([500, 500, 0.5], true)).translate([0, 0, 0.25]))));
      expect(slice.volume()).toBeGreaterThan(0.4 * d.shell.length * d.shell.width * 0.5);
      // Ручка лежить боком: висота = товщина ручки.
      const h = printOrient(s, "handle", parts.handle!);
      expect(bbox(h).size[2]).toBeCloseTo(p.handle.thickness, 3);
    });
  });

  it("статична ручка заданої товщини: друкується боком, висота = товщина; кріплення ті самі", () => {
    const p = normalizeParams({ handle: { enabled: true, type: "fixed", thickness: 12 } });
    withScope((s) => {
      const parts = buildCase(wasm, p, s);
      expect(bbox(printOrient(s, "handle", parts.handle!)).size[2]).toBeCloseTo(12, 3);
      expect(bbox(parts.handle!).size[1]).toBeCloseTo(12, 3);
      expect(s.keep(parts.handle!.intersect(parts.lid!)).volume()).toBeLessThan(1e-3);
    });
    expect(decodeParams(`?${encodeParams(p)}`).handle.thickness).toBe(12);
  });

  for (const lid of ["overlap", "sliding"] as const) {
    it(`статична на M4 (${lid}): гвинти M4 у гайки M4, не тонша за 10, вісь гвинта вільна`, () => {
      const p = normalizeParams({ lid: { type: lid }, handle: { enabled: true, type: "fixed", screw: "M4" } });
      const d = deriveGeometry(p);
      expect(p.handle.thickness).toBe(8);
      withScope((s) => {
        const parts = buildCase(wasm, p, s, d);
        expect(bbox(parts.handle!).size[1]).toBeCloseTo(10, 3);
        expect(overlap(s, parts.handle!, parts.lid!)).toBeLessThan(1e-3);
        // Гвинт M4 (Ø4) крізь кришку й стійку — порожньо.
        const sc = staticHandleScrew(p, d.floor);
        const pegX = p.handle.length / 2 - p.handle.post / 2;
        const top = parts.handle!.boundingBox().min[2];
        for (const sx of [-1, 1]) {
          const rod = s.keep(s.keep(wasm.Manifold.cylinder(sc.len - 1, 1.9, 1.9, 24)).translate([sx * pegX, 0, top - sc.through + 0.5]));
          expect(overlap(s, rod, s.keep(parts.lid!.add(parts.handle!)))).toBeLessThan(1e-3);
        }
      });
      const b = bom(p, d).buy.filter((x) => x.why.includes("ручк"));
      expect(b.map((x) => x.spec.split(" ")[0])).toEqual(["M4", "M4"]);
      expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    });
  }

  it("статична без гайки: у стійках отвір під різьбу, гвинт довший, у комплекті без гайок", () => {
    for (const screw of ["M3", "M4"] as const) {
      const withNut = normalizeParams({ handle: { enabled: true, type: "fixed", screw } });
      const tap = normalizeParams({ handle: { enabled: true, type: "fixed", screw, nut: false } });
      const d = deriveGeometry(tap);
      const sc = staticHandleScrew(tap, d.floor);
      expect(sc.len - sc.through).toBeGreaterThanOrEqual(screw === "M3" ? 5 : 6);
      withScope((s) => {
        const a = buildCase(wasm, withNut, s).handle!;
        const b = buildCase(wasm, tap, s, d).handle!;
        expect(b.volume()).toBeGreaterThan(a.volume()); // без гнізд гайок
        expect(overlap(s, b, buildCase(wasm, tap, s, d).lid!)).toBeLessThan(1e-3);
      });
      const buy = bom(tap, d).buy.filter((x) => x.why.includes("ручк"));
      expect(buy.map((x) => x.name)).toEqual(["Гвинт DIN 912"]);
      expect(decodeParams(`?${encodeParams(tap)}`)).toEqual(tap);
    }
    // Старі посилання (без хвостових полів) — статична з гайками.
    expect(normalizeParams({ handle: { enabled: true } }).handle.nut).toBe(true);
  });

  it("ширина ніжок і хвату: у моделі, з мінімумом ширини ручки; статична з M4 — ніжки від 10", () => {
    for (const type of ["fixed", "fold"] as const) {
      const p = normalizeParams({ length: 160, handle: { enabled: true, type, length: 100, height: 25, post: 16, bar: 11 } });
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const h = parts.handle!;
        // Ніжка 16: зріз ручки поперек ніжки посередині її ширини — ціла ніжка.
        const b = h.boundingBox();
        const cut = (x: number) => s.keep(h.intersect(s.keep(s.keep(wasm.Manifold.cube([0.2, 200, 200], true)).translate([x, 0, 0])))).volume();
        expect(cut(b.max[0] - 15.5)).toBeGreaterThan(cut(b.max[0] - 16.5) * 1.5); // у ніжці — суцільно, за нею — лише хват
        expect(overlap(s, h, parts.lid!)).toBeLessThan(type === "fold" ? 0.3 : 1e-3);
      });
      expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    }
    // Ширина ручки — не менша, ніж треба між ніжками.
    expect(normalizeParams({ handle: { type: "fold", length: 60, post: 15 } }).handle.length).toBe(70);
    expect(normalizeParams({ handle: { type: "fixed", length: 40, post: 14 } }).handle.length).toBe(48);
    // Статична з M4 — ніжки не вужчі за 10.
    const m4 = normalizeParams({ handle: { enabled: true, type: "fixed", screw: "M4", post: 8 } });
    withScope((s) => expect(bbox(buildCase(wasm, m4, s).handle!).size[0]).toBeCloseTo(m4.handle.length, 3));
    // Старі посилання — 10 і 7.
    expect(normalizeParams({}).handle).toMatchObject({ post: 10, bar: 7 });
  });

  it("складна ручка друкується пласко: висота = її товщина", () => {
    const p = normalizeParams({ handle: { enabled: true, type: "fold", thickness: 10 } });
    withScope((s) => {
      const h = printOrient(s, "handle", buildCase(wasm, p, s).handle!, true, true);
      expect(bbox(h).size[2]).toBeCloseTo(10, 3);
    });
  });
});

describe("перегородки в кришці", () => {
  for (const [lid, type] of [
    ["overlap", "fixed"],
    ["overlap", "bins"],
    ["hingePrinted", "grid"],
    ["overlap", "removable"],
  ] as const) {
    it(`${lid} + ${type}: стінки від стелі до верху перегородок + зазор, не заходять у корпус`, () => {
      const p = normalizeParams({ height: 50, lid: { type: lid }, magnets: { enabled: true }, dividers: { type, rows: 2, cols: 3, lid: true } });
      const d = deriveGeometry(p);
      const lw = d.dividers!.lid!;
      expect(lw).not.toBeNull();
      expect(lw.z0).toBeCloseTo(Math.max(d.dividers!.top + 0.5, lid === "hingePrinted" ? d.seamZ + 0.5 : 0), 2);
      expect(lw.z1).toBeCloseTo(d.shell.height - d.floor, 2);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const c = parts.lid!.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        // Стінка на лінії x = −L/6 (між стовпцями 0 і 1), посередині між z0 і z1.
        const x = -p.length / 2 + p.length / 3;
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.4, 4, 0.4], true)).translate([x, 0.6 * (p.width / 4), (lw.z0 + lw.z1) / 2]));
        expect(overlap(s, parts.lid!, probe)).toBeGreaterThan(0.1);
        // Нижче z0 стінки немає.
        const below = s.keep(s.keep(wasm.Manifold.cube([0.4, 4, 0.2], true)).translate([x, 0.6 * (p.width / 4), lw.z0 - 0.2]));
        expect(overlap(s, parts.lid!, below)).toBeLessThan(1e-6);
        // Кришка не перетинає корпус і вкладиші / планки / шматки.
        for (const other of [parts.body, parts.bins, parts.strips, parts.pieces]) {
          if (other) expect(overlap(s, parts.lid!, other)).toBeLessThan(1e-3);
        }
      });
    });
  }

  it("низькі перегородки: стінки кришки заходять нижче стику, оминаючи фальц", () => {
    const p = normalizeParams({ height: 50, lid: { type: "overlap" }, magnets: { enabled: true }, dividers: { type: "fixed", rows: 2, cols: 2, low: true, lid: true } });
    const d = deriveGeometry(p);
    expect(d.dividers!.lid!.z0).toBeLessThan(d.seamZ);
    withScope((s) => {
      const parts = buildCase(wasm, p, s);
      expect(overlap(s, parts.lid!, parts.body)).toBeLessThan(1e-3);
    });
  });

  it("висувна й штабель — стінок у кришці немає", () => {
    for (const type of ["sliding", "none"] as const) {
      const d = deriveGeometry(normalizeParams({ lid: { type }, dividers: { type: "fixed", lid: true } }));
      expect(d.dividers!.lid).toBeNull();
    }
  });
});

describe("лоток на перегородках", () => {
  for (const [lid, type] of [
    ["overlap", "fixed"],
    ["overlap", "bins"],
    ["hingePrinted", "removable"],
    ["sliding", "grid"],
    ["none", "fixed"],
  ] as const) {
    it(`${lid} + ${type}: стоїть на перегородках, своя сітка, не заходить у деталі`, () => {
      const p = normalizeParams({
        height: 50,
        lid: { type: lid },
        magnets: { enabled: true },
        dividers: { type, rows: 2, cols: 3, low: true, lid: true },
        tray: { enabled: true, tiers: [{ floor: 2, wall: 1.6, rim: 6, rows: 2, cols: 2, removed: ["h0_0"] }] },
      });
      const d = deriveGeometry(p);
      const tr = d.tray!;
      expect(tr.z0).toBeCloseTo(d.dividers!.top, 3);
      expect(tr.top).toBeCloseTo(tr.z0 + 2 + 6, 3);
      expect(tr.divTop).toBeCloseTo(tr.top, 3);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const tray = parts.tray!;
        expect(tray.status()).toBe("NoError");
        const c = tray.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        const b = tray.boundingBox();
        expect(b.min[2]).toBeCloseTo(tr.z0, 3);
        expect(b.max[2]).toBeCloseTo(tr.top, 3);
        const cube = (x: number, y: number, z: number, w = 0.4) => s.keep(s.keep(wasm.Manifold.cube([w, w, 0.4], true)).translate([x, y, z]));
        // Дно суцільне; над ним у комірці — порожньо.
        expect(overlap(s, tray, cube(p.length / 4, p.width / 4, tr.z0 + 1, 2))).toBeGreaterThan(1);
        expect(overlap(s, tray, cube(p.length / 4, p.width / 4, tr.z0 + 4, 2))).toBeLessThan(1e-6);
        // Вертикальна перегородка лотка по центру (x = 0) — на всю висоту бортика.
        expect(overlap(s, tray, cube(0, p.width / 4, tr.top - 0.5))).toBeGreaterThan(0.05);
        // Горизонтальна h0_0 (стовпець 0 — −x) прибрана, h0_1 (+x) — є.
        expect(overlap(s, tray, cube(-p.length / 4, 0, tr.top - 1))).toBeLessThan(1e-6);
        expect(overlap(s, tray, cube(p.length / 4, 0, tr.top - 1))).toBeGreaterThan(0.05);
        for (const other of [parts.body, parts.lid, parts.bins, parts.strips, parts.pieces]) {
          if (other) expect(overlap(s, tray, other)).toBeLessThan(1e-3);
        }
      });
    });
  }

  it("перегородки лотка вручну й скруглене дно", () => {
    const p = normalizeParams({
      height: 60,
      magnets: { enabled: false },
      dividers: { type: "fixed", low: true },
      tray: { enabled: true, tiers: [{ rim: 8, rows: 1, cols: 2, manual: true, height: 4, scoop: true }] },
    });
    const d = deriveGeometry(p);
    const tr = d.tray!;
    expect(tr.divTop).toBeCloseTo(tr.z0 + tr.floor + 4, 3);
    expect(tr.scoop).toBeGreaterThan(0);
    withScope((s) => {
      const tray = buildCase(wasm, p, s).tray!;
      const cube = (x: number, z: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, 0, z]));
      expect(overlap(s, tray, cube(0, tr.divTop - 0.5))).toBeGreaterThan(0.03);
      expect(overlap(s, tray, cube(0, tr.divTop + 1))).toBeLessThan(1e-6);
      // Біля перегородки внизу — скруглення (заповнення).
      expect(overlap(s, tray, cube(1.3, tr.z0 + tr.floor + 0.3))).toBeGreaterThan(0.03);
    });
  });

  it("стінки в кришці — за сіткою лотка, до верху бортика", () => {
    const p = normalizeParams({
      height: 50,
      lid: { type: "overlap", heightAuto: false, height: 20 },
      magnets: { enabled: false },
      handle: { enabled: false },
      dividers: { type: "fixed", rows: 1, cols: 3, low: true, lid: true },
      tray: { enabled: true, tiers: [{ rim: 6, rows: 2, cols: 1 }] },
    });
    const d = deriveGeometry(p);
    expect(d.dividers!.lid!.z0).toBeCloseTo(d.tray!.top + 0.5, 2);
    withScope((s) => {
      const parts = buildCase(wasm, p, s);
      const z = (d.dividers!.lid!.z0 + d.dividers!.lid!.z1) / 2;
      const cube = (x: number, y: number) => s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([x, y, z]));
      // Горизонтальна лінія лотка (y = 0) — у кришці є; вертикальні корпусу (x = ±L/6) — ні.
      expect(overlap(s, parts.lid!, cube(p.length / 4, 0))).toBeGreaterThan(0.03);
      expect(overlap(s, parts.lid!, cube(p.length / 6, p.width / 4))).toBeLessThan(1e-6);
      expect(overlap(s, parts.lid!, parts.tray!)).toBeLessThan(1e-3);
    });
  });

  for (const lid of ["overlap", "hingePrinted", "sliding", "none"] as const) {
    it(`без перегородок (${lid}): лоток на уступі по периметру, верх урівень із краєм, без перетинів`, () => {
      const p = normalizeParams({ height: 40, lid: { type: lid }, magnets: { enabled: true }, dividers: { type: "none" }, tray: { enabled: true, tiers: [{ rim: 10, rows: 2, cols: 2 }] } });
      const d = deriveGeometry(p);
      const tr = d.tray!;
      expect(tr.ledge).not.toBeNull();
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const tray = parts.tray!;
        expect(tray.status()).toBe("NoError");
        const bb = tray.boundingBox();
        expect(bb.min[2]).toBeCloseTo(tr.ledge!.z, 3);
        for (const other of [parts.body, parts.lid]) if (other) expect(overlap(s, tray, other)).toBeLessThan(1e-3);
        const c = parts.body.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        // Уступ під лотком біля стінки: пластик під краєм лотка, без звису (скіс 45°).
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([0, p.width / 2 - 1, tr.ledge!.z - 0.3]));
        expect(overlap(s, parts.body, probe)).toBeGreaterThan(0.01);
        // Лоток сідає на уступ: знизу край лотка над уступом.
        expect(overlap(s, tray, s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([0, p.width / 2 - 1, tr.ledge!.z + 0.3])))).toBeGreaterThan(0.01);
      });
    });
  }

  for (const lid of ["overlap", "none"] as const) {
    it(`без перегородок (${lid}), високий бортик: лоток стає на дно, без уступу, без перетинів`, () => {
      const p = normalizeParams({ height: 40, lid: { type: lid }, magnets: { enabled: true }, dividers: { type: "none" }, tray: { enabled: true, tiers: [{ rim: 145 }] } });
      const d = deriveGeometry(p);
      const tr = d.tray!;
      expect(tr.ledge).toBeNull();
      expect(tr.z0).toBeCloseTo(d.floor, 3);
      expect(d.warnings.tray.join(" ")).toMatch(/обмежено/);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const tray = parts.tray!;
        expect(tray.boundingBox().min[2]).toBeCloseTo(d.floor, 3);
        for (const other of [parts.body, parts.lid]) if (other) expect(overlap(s, tray, other)).toBeLessThan(1e-3);
      });
    });
  }

  it("перегородки на всю висоту — лотка немає, попередження", () => {
    const d = deriveGeometry(normalizeParams({ dividers: { type: "fixed" }, tray: { enabled: true } }));
    expect(d.tray).toBeNull();
    expect(d.traySpace!.space).toBeLessThan(d.traySpace!.need);
    expect(d.warnings.tray.join(" ")).toMatch(/лотку потрібно/);
  });

  it("бортик обмежено краєм корпусу", () => {
    const p = normalizeParams({ height: 50, dividers: { type: "fixed", low: true }, tray: { enabled: true, tiers: [{ floor: 1.6, rim: 60 }] } });
    const d = deriveGeometry(p);
    expect(d.tray!.top).toBeLessThanOrEqual(d.seamZ + d.lipHeight + 1e-6);
    expect(d.warnings.tray.join(" ")).toMatch(/обмежено/);
  });
});

describe("складна ручка", () => {
  for (const [lid, type] of [
    ["overlap", "normal"],
    ["hingePrinted", "reinforced"],
    ["overlap", "reinforced"],
  ] as const) {
    it(`${lid} + ${type}: вісь по центру, ніша за контуром, гвинт на кожну ногу`, () => {
      const p = normalizeParams({
        type,
        height: 50,
        lid: { type: lid },
        magnets: { enabled: true },
        handle: { enabled: true, type: "fold", length: 70, height: 22, nut: false },
        dividers: { type: "fixed", rows: 2, cols: 2 },
      });
      const d = deriveGeometry(p);
      const oH = d.shell.height;
      const oL = d.shell.length;
      const fl = foldLayout(p);
      expect(d.outer.height).toBeCloseTo(oH, 2);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const h = parts.handle!;
        const lidM = parts.lid!;
        for (const m of [h, lidM]) {
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
        const b = h.boundingBox();
        expect(b.max[2]).toBeCloseTo(oH, 3);
        expect(b.min[2]).toBeGreaterThan(oH - 8.5 - 1e-3);
        // Складена — уперед (+y); із завісами й магнітами — назад (−y).
        expect(fl.dir).toBe(lid === "hingePrinted" ? -1 : 1);
        expect(fl.dir > 0 ? b.min[1] : -b.max[1]).toBeCloseTo(-4, 2);
        expect(fl.dir > 0 ? b.max[1] : -b.min[1]).toBeCloseTo(fl.Hb, 2);
        expect(overlap(s, h, lidM)).toBeLessThan(1e-3);
        expect(overlap(s, lidM, parts.body)).toBeLessThan(1e-3);
        const zA = oH - 4;
        const probe = (x: number, y: number, z: number, w = 0.4) => s.keep(s.keep(wasm.Manifold.cube([w, w, w], true)).translate([x, y, z]));
        const xe = 35 + 0.5;
        for (const sx of [-1, 1]) {
          // Острівець: бобишка з вільним отвором Ø3,4 і гніздом головки Ø6 з боку центру.
          expect(overlap(s, lidM, probe(sx * (fl.xi - 2), 0, zA))).toBeLessThan(1e-6);
          expect(overlap(s, lidM, probe(sx * (fl.xi - 2), 2.4, zA))).toBeGreaterThan(0.03);
          expect(overlap(s, lidM, probe(sx * (fl.xi - 8 + 1), 2.4, zA))).toBeLessThan(1e-6);
          // Вушко: отвір Ø2,5 під різьбу, у бобишці.
          expect(overlap(s, lidM, probe(sx * (xe + 2), 0, zA, 0.3))).toBeLessThan(1e-6);
          expect(overlap(s, lidM, probe(sx * (xe + 2), 2, zA))).toBeGreaterThan(0.03);
          // Нога: вільний отвір.
          expect(overlap(s, h, probe(sx * 30, 0, zA))).toBeLessThan(1e-6);
          // Бобишки врівень із блоком під нішею: низ бобишки на тій самій висоті.
          const zLow = oH - 8.5 - d.floor + 0.3;
          expect(overlap(s, lidM, probe(sx * (fl.xi - 5), 0, zLow))).toBeGreaterThan(0.03);
          expect(overlap(s, lidM, probe(sx * (xe + 5), 0, zLow))).toBeGreaterThan(0.03);
        }
        // Шлях головки гвинта (Ø5,5) від центру до гнізда в бобишці вільний — стеля не заважає.
        const x1 = fl.xi - 8;
        const headPath = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(x1, 2.75, 2.75, 32)).rotate([0, 90, 0])).translate([-x1 / 2, 0, zA]));
        expect(overlap(s, lidM, headPath)).toBeLessThan(1e-3);
        // Наскрізного отвору немає: над каналом по центру острівця (≈ 1 мм) і в боковій стінці — пластик.
        expect(overlap(s, lidM, probe(0, 0, oH - 0.5))).toBeGreaterThan(0.03);
        expect(overlap(s, lidM, probe(oL / 2 - 0.5, 0, zA))).toBeGreaterThan(0.03);
        // Посилено лише біля отворів: посередині острівця під стелею — порожньо.
        expect(overlap(s, lidM, probe(0, 0, oH - d.floor - 1.5))).toBeLessThan(1e-6);
        if (fl.rOut > 0) {
          expect(overlap(s, lidM, probe(0, fl.dir * (fl.Hb + 0.5 + fl.rOut / 2), oH - 1))).toBeLessThan(1e-6);
          expect(overlap(s, lidM, probe(0, fl.dir * (fl.Hb + 0.5 + fl.rOut / 2), oH - 4 - 1))).toBeGreaterThan(0.03);
        }
      });
    });
  }

  for (const [type, rec] of [["normal", 1.5], ["reinforced", 2.5], ["reinforced", 1]] as const) {
    it(`${type}, заглиблення ${rec}: ручка, вісь і отвори нижче; канал ${type === "reinforced" && rec < 2.5 ? "є" : "не потрібен"}`, () => {
      const p = normalizeParams({ type, height: 50, magnets: { enabled: false }, handle: { enabled: true, type: "fold", length: 80, height: 22, recess: rec } });
      const d = deriveGeometry(p);
      const oH = d.shell.height;
      const fl = foldLayout(p);
      const ch = foldChannel(p, d.floor);
      expect(ch.minRecess).toBe(type === "normal" ? 1.5 : 2.5);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const h = parts.handle!;
        const lidM = parts.lid!;
        expect(h.boundingBox().max[2]).toBeCloseTo(oH - rec, 3);
        expect(overlap(s, h, lidM)).toBeLessThan(1e-3);
        expect(overlap(s, lidM, parts.body)).toBeLessThan(1e-3);
        const zA = oH - rec - 4;
        const x1 = fl.xi - 8;
        // Шлях головки гвинта від центру до гнізда вільний.
        const headPath = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(x1, 2.75, 2.75, 32)).rotate([0, 90, 0])).translate([-x1 / 2, 0, zA]));
        expect(overlap(s, lidM, headPath)).toBeLessThan(1e-3);
        // Над осю по центру острівця: без каналу стеля ціла.
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([0, 0, oH - d.floor + 0.3]));
        if (ch.needed) expect(overlap(s, lidM, probe)).toBeLessThan(1e-6);
        else expect(overlap(s, lidM, probe)).toBeGreaterThan(0.03);
      });
    });
  }

  for (const [type, th] of [["normal", 11], ["reinforced", 13], ["reinforced", 16]] as const) {
    it(`${type}, товщина ${th}: вісь посередині товщі ручки, канал не потрібен, без перетинів`, () => {
      const p = normalizeParams({ type, height: 60, magnets: { enabled: false }, handle: { enabled: true, type: "fold", length: 80, height: 22, thickness: th } });
      const d = deriveGeometry(p);
      const oH = d.shell.height;
      const fl = foldLayout(p);
      const ch = foldChannel(p, d.floor);
      expect(ch.needed).toBe(false);
      expect(ch.minThickness).toBe(type === "normal" ? 11 : 13);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const h = parts.handle!;
        const lidM = parts.lid!;
        const b = h.boundingBox();
        expect(b.max[2]).toBeCloseTo(oH, 3);
        expect(b.min[2]).toBeGreaterThan(oH - th - 0.5 - 1e-3);
        expect(b.min[1]).toBeCloseTo(-th / 2, 2);
        for (const m of [h, lidM]) {
          const c = m.decompose();
          expect(c.length).toBe(1);
          c.forEach((x) => x.delete());
        }
        expect(overlap(s, h, lidM)).toBeLessThan(1e-3);
        expect(overlap(s, lidM, parts.body)).toBeLessThan(1e-3);
        const zA = oH - th / 2;
        const x1 = fl.xi - 8;
        const headPath = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(x1, 2.75, 2.75, 32)).rotate([0, 90, 0])).translate([-x1 / 2, 0, zA]));
        expect(overlap(s, lidM, headPath)).toBeLessThan(1e-3);
        // Каналу немає — стеля над віссю по центру острівця ціла.
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.4, 0.4, 0.4], true)).translate([0, 0, oH - d.floor + 0.3]));
        expect(overlap(s, lidM, probe)).toBeGreaterThan(0.03);
      });
    });
  }

  it("знизу біля осі — рівний брусок: бобишки завширшки як смуга навколо кінців ніг, низ один", () => {
    const p = normalizeParams({ type: "reinforced", height: 50, magnets: { enabled: false }, handle: { enabled: true, type: "fold", length: 80 } });
    const d = deriveGeometry(p);
    const fl = foldLayout(p);
    const zLow = d.shell.height - (8 + 0.5) - d.floor + 0.3;
    withScope((s) => {
      const lidM = buildCase(wasm, p, s).lid!;
      const probe = (x: number, y: number) => s.keep(s.keep(wasm.Manifold.cube([0.3, 0.3, 0.3], true)).translate([x, y, zLow]));
      // Бобишка острівця, зона ніг, вушко — пластик до краю бруска з обох боків осі.
      for (const x of [fl.xi - 6, fl.xi + 2, 40 + 0.5 + 4]) {
        for (const y of [-(fl.bossY - 0.4), fl.bossY - 0.4]) expect(overlap(s, lidM, probe(x, y))).toBeGreaterThan(0.005);
      }
      // За краєм бруска на бобишці острівця (з боку, де немає ноги) — порожньо, без «горба».
      expect(overlap(s, lidM, probe(fl.xi - 6, -(fl.bossY + 0.6)))).toBeLessThan(1e-6);
    });
  });

  it("край ніші зверху — скіс 45°", () => {
    const p = normalizeParams({ height: 50, magnets: { enabled: false }, handle: { enabled: true, type: "fold", length: 80 } });
    const d = deriveGeometry(p);
    const oH = d.shell.height;
    withScope((s) => {
      const lidM = buildCase(wasm, p, s).lid!;
      const probe = (x: number, z: number) => s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([x, 12, z]));
      // Зовнішній бік ноги (x = 40 + 0,5): одразу за краєм ніші угорі — зрізано, глибше — пластик.
      expect(overlap(s, lidM, probe(40.5 + 0.35, oH - 0.15))).toBeLessThan(1e-6);
      expect(overlap(s, lidM, probe(40.5 + 0.35, oH - 1.6))).toBeGreaterThan(0.004);
    });
  });

  for (const [type, T, rec, screw, post, bar] of [["normal", 8, 0, "M3", 10, 7], ["reinforced", 13, 0, "M3", 10, 7], ["normal", 8, 3, "M3", 10, 7], ["reinforced", 16, 6, "M3", 10, 7], ["normal", 8, 0, "M4", 10, 7], ["rugged", 12, 2, "M4", 10, 7], ["normal", 10, 2, "M3", 16, 12], ["normal", 8, 0, "M3", 8, 5]] as const) {
    it(`${type}, товщина ${T}, заглиблення ${rec}, ${screw}, ніжки ${post}, хват ${bar}: відкривається 0…90° без зачепів, кришка без наскрізних отворів`, () => {
      const p = normalizeParams({ type, height: 60, length: 140, handle: { enabled: true, type: "fold", length: 100, height: 22, thickness: T, recess: rec, screw, post, bar, nut: false } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        // Лише два отвори під гвинти (крізь бобишки острівця).
        expect(parts.lid!.genus()).toBe(2);
        const zA = d.shell.height - rec - T / 2;
        for (let a = 0; a <= 90; a += 10) {
          const h = s.keep(s.keep(s.keep(parts.handle!.translate([0, 0, -zA])).rotate([a, 0, 0])).translate([0, 0, zA]));
          // Перетин — лише горбики фіксатора (≈ 0,25 мм³ на обидва), що клацають об торець острівця.
          expect(overlap(s, h, parts.lid!)).toBeLessThan(0.3);
        }
      });
    }, 30000);
  }

  for (const [dv, rows, cols] of [["fixed", 2, 3], ["bins", 3, 3], ["grid", 3, 2]] as const) {
    it(`з «Дублювати в кришці» (${dv} ${rows} × ${cols}): ключ знизу й головка гвинта мають вільний шлях, перетинів немає`, () => {
      const p = normalizeParams({ height: 50, handle: { enabled: true, type: "fold", length: 80 }, dividers: { type: dv, rows, cols, lid: true } });
      const d = deriveGeometry(p);
      const fl = foldLayout(p);
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const lidM = parts.lid!;
        const zA = d.shell.height - 4;
        const x1 = fl.xi - 8;
        const head = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(2 * x1, 2.75, 2.75, 32)).rotate([0, 90, 0])).translate([-x1, 0, zA]));
        const key = s.keep(s.keep(wasm.Manifold.cube([2 * x1 - 1, 3, zA - d.seamZ], false)).translate([-x1 + 0.5, -1.5, d.seamZ]));
        expect(overlap(s, lidM, head)).toBeLessThan(1e-3);
        expect(overlap(s, lidM, key)).toBeLessThan(1e-3);
        for (const other of [parts.body, parts.handle, parts.bins, parts.strips]) if (other) expect(overlap(s, lidM, other)).toBeLessThan(1e-3);
        // Стінки в кришці поза зоною обслуговування лишились.
        expect(d.dividers!.lid).not.toBeNull();
      });
    });
  }

  for (const [T, rec] of [[9, 0.5], [12, 0], [8, 3]] as const) {
    it(`товщина ${T}, заглиблення ${rec}: край виїмки скошений по всьому контуру, без нависань`, () => {
      const p = normalizeParams({ type: "rugged", length: 137, width: 135, height: 101, lid: { type: "hingeBolt" }, handle: { enabled: true, type: "fold", length: 71, height: 21, thickness: T, recess: rec } });
      const d = deriveGeometry(p);
      const oH = d.shell.height;
      const hb = foldLayout(p).Hb;
      withScope((s) => {
        const lidM = buildCase(wasm, p, s, d).lid!;
        // Зона ручки (без зовнішнього краю кришки).
        const zone = s.keep(wasm.CrossSection.square([p.handle.length + 20, hb + 20], false)).translate([-p.handle.length / 2 - 10, -10]);
        const at = (z: number) => s.keep(s.keep(lidM.slice(z)).intersect(zone));
        // Стеля 1,6 мм, скіс 1 мм. Верх, розширений на 0,4 мм, лежить у
        // перерізі під скосом: край скрізь відступає, а не обривається прямовисно.
        const under = at(oH - 1.2);
        expect(s.keep(s.keep(s.keep(at(oH - 0.1).offset(0.4, "Round", 2, 16)).intersect(zone)).subtract(under)).area()).toBeLessThan(0.05);
        // Під скосом — без нависань: вищий переріз лежить у нижчому (край
        // острівця — прямовисна стінка, відсунута під траєкторію хвату). Біля
        // осі не дивимось — там ямки фіксатора.
        const grip = s.keep(wasm.CrossSection.square([p.handle.length + 20, hb + 10], false)).translate([-p.handle.length / 2 - 10, 3]);
        expect(s.keep(s.keep(under.subtract(at(oH - 1.5))).intersect(grip)).area()).toBeLessThan(0.05);
      });
    });
  }

  it("висувна — лише статична; довжина складної 60 … L − 20", () => {
    const e = effectiveParams(normalizeParams({ lid: { type: "sliding" }, handle: { enabled: true, type: "fold" } }));
    expect(e.handle.type).toBe("fixed");
    expect(normalizeParams({ length: 120, handle: { type: "fold", length: 200 } }).handle.length).toBe(100);
    expect(normalizeParams({ length: 120, handle: { type: "fold", length: 40 } }).handle.length).toBe(60);
  });
});

describe("ребра жорсткості посиленого", () => {
  it("галтелі між ребром і стінкою — на корпусі й кришці, одне тіло", () => {
    const p = normalizeParams({ type: "reinforced", magnets: { enabled: false }, handle: { enabled: false } });
    const d = deriveGeometry(p);
    const oL = d.shell.length;
    const oW = d.shell.width;
    const nL = Math.max(2, Math.round(p.length / PRINT.ribPitch));
    const x = -oL / 2 + oL / (nL + 1); // перше ребро на довгій стінці
    const R = PRINT.ribFillet;
    withScope((s) => {
      const parts = buildCase(wasm, p, s);
      for (const [m, z] of [
        [parts.body, d.seamZ / 2],
        [parts.lid!, (d.seamZ + d.shell.height) / 2],
      ] as const) {
        const c = m.decompose();
        expect(c.length).toBe(1);
        c.forEach((q) => q.delete());
        const probe = (px: number, py: number) => s.keep(s.keep(wasm.Manifold.cube([0.12, 0.12, 0.4], true)).translate([px, py, z]));
        // У кутику біля стінки поруч із ребром — галтель.
        expect(overlap(s, m, probe(x + PRINT.ribWidth / 2 + 0.12, oW / 2 + 0.12))).toBeGreaterThan(0.002);
        // Далі від ребра (за радіусом) — порожньо.
        expect(overlap(s, m, probe(x + PRINT.ribWidth / 2 + R + 0.3, oW / 2 + 0.3))).toBeLessThan(1e-6);
      }
    });
  });
});

describe("знімні перегородки — пази в дні", () => {
  it("у Т-вузлі паз не виходить за дальній край перпендикулярного паза", () => {
    // ?c=1b21e0f1c90c5444500d5a2e2028026: 2 × 4, h0_1 і h0_3 прибрані — три Т-вузли.
    const p = normalizeParams({ type: "reinforced", lid: { type: "none" }, magnets: { enabled: false }, dividers: { type: "removable", rows: 2, cols: 4, low: true, removed: ["h0_1", "h0_3"] } });
    const d = deriveGeometry(p);
    withScope((s) => {
      const { body } = buildCase(wasm, p, s);
      const box = (x0: number, x1: number) => s.keep(s.keep(wasm.Manifold.cube([x1 - x0, 1.6, 0.3], false)).translate([x0, -0.8, d.floor - 0.4]));
      for (const [nx, far] of [[-30, 1], [0, -1], [30, 1]] as const) {
        const edge = nx + far * 0.95;
        const [a, b] = far > 0 ? [edge + 0.01, edge + 0.3] : [edge - 0.3, edge - 0.01];
        // За дальнім краєм — суцільне дно.
        expect(overlap(s, body, box(a, b))).toBeCloseTo(0.29 * 1.6 * 0.3, 3);
      }
    });
  });
});

describe("скоси ручки", () => {
  for (const type of ["fixed", "fold"] as const) {
    it(`${type}: ребра зрізані під 45°, одне тіло`, () => {
      const p = normalizeParams({ height: 50, handle: { enabled: true, type, length: 80, height: 22 } });
      const d = deriveGeometry(p);
      withScope((s) => {
        const h = buildCase(wasm, p, s).handle!;
        const c = h.decompose();
        expect(c.length).toBe(1);
        c.forEach((x) => x.delete());
        const b = h.boundingBox();
        const probe = (x: number, y: number, z: number) => s.keep(s.keep(wasm.Manifold.cube([0.2, 0.2, 0.2], true)).translate([x, y, z]));
        if (type === "fixed") {
          // Верх хвату по центру: ребро біля грані (y = ±4) зрізане, середина — ні.
          expect(overlap(s, h, probe(0, b.max[1] - 0.15, b.max[2] - 0.15))).toBeLessThan(1e-6);
          expect(overlap(s, h, probe(0, 0, b.max[2] - 0.15))).toBeGreaterThan(0.005);
        } else {
          // Складена (уперед): зовнішній край хвату (y = +Hb) на верхній грані зрізаний.
          expect(overlap(s, h, probe(0, b.max[1] - 0.15, d.shell.height - 0.15))).toBeLessThan(1e-6);
          expect(overlap(s, h, probe(0, b.max[1] - 2, d.shell.height - 0.15))).toBeGreaterThan(0.005);
        }
      });
    });
  }
});

describe("статична ручка на гвинтах", () => {
  for (const [lid, type] of [["overlap", "normal"], ["hingePrinted", "reinforced"], ["sliding", "normal"]] as const) {
    it(`${lid} + ${type}: гнізда під гайки в стійках, отвори крізь кришку співвісні, без перетинів`, () => {
      const p = effectiveParams(normalizeParams({ type, height: 50, lid: { type: lid }, magnets: { enabled: false }, handle: { enabled: true, type: "fixed", length: 80, height: 22 } }));
      const d = deriveGeometry(p);
      const sc = staticHandleScrew(p, d.floor);
      expect(sc.csk).toBe(lid === "sliding");
      withScope((s) => {
        const parts = buildCase(wasm, p, s);
        const h = parts.handle!;
        const lidM = parts.lid!;
        const hb = h.boundingBox();
        const lidTop = lidM.boundingBox().max[2];
        // Шипів немає: ручка стоїть на кришці пласко.
        expect(hb.min[2]).toBeCloseTo(lidTop, 2);
        expect(overlap(s, h, lidM)).toBeLessThan(1e-3);
        const pegX = 40 - 5;
        const probe = (x: number, y: number, z: number, w = 0.4) => s.keep(s.keep(wasm.Manifold.cube([w, w, w], true)).translate([x, y, z]));
        for (const sx of [-1, 1]) {
          // Гніздо під гайку знизу стійки (шестигранник ширший за отвір).
          expect(overlap(s, h, probe(sx * pegX + 2.4, 0, lidTop + 1.2))).toBeLessThan(1e-6);
          expect(overlap(s, h, probe(sx * pegX + 2.4, 0, lidTop + 4))).toBeGreaterThan(0.03);
          // Отвір під гвинт крізь кришку — на тій самій осі.
          expect(overlap(s, lidM, probe(sx * pegX, 0, lidTop - 1, 0.3))).toBeLessThan(1e-6);
          expect(overlap(s, lidM, probe(sx * pegX + 2.6, 0, lidTop - 0.5, 0.3))).toBeGreaterThan(0.005);
        }
        expect(sc.len).toBeGreaterThanOrEqual(sc.through + 2.4 + 0.5);
      });
    });
  }
});

describe("складна ручка й магніти", () => {
  const raw = (lid: "hingePrinted" | "overlap"): RawParams => ({ length: 80, width: 60, height: 25, lid: { type: lid }, magnets: { enabled: true }, handle: { enabled: true, type: "fold", nut: false } });
  it("із завісами ручка складається назад — ніша не заходить на консолі магнітів спереду", () => {
    const e = effectiveParams(normalizeParams(raw("hingePrinted")));
    expect(e.magnets.enabled).toBe(true);
    expect(foldLayout(e).dir).toBe(-1);
    withScope((s) => {
      const { lid } = buildCase(wasm, e, s);
      const d = deriveGeometry(e);
      const z = d.magnetZone!.size;
      // Кути спереду (+y): кришка в зоні консолей — суцільна над гніздом (ніші там немає).
      const top = lid!.boundingBox().max[2];
      for (const sx of [-1, 1]) {
        const probe = s.keep(s.keep(wasm.Manifold.cube([z - 3, z - 3, 1.5], true)).translate([sx * (e.length / 2 - z / 2), e.width / 2 - z / 2, top - 0.75]));
        expect(s.keep(probe.subtract(lid!)).volume()).toBeLessThan(1e-3);
      }
    });
  });
  it("накладна з 4 магнітами: ніша займає кути — магніти вимикаються з поясненням", () => {
    const p = normalizeParams(raw("overlap"));
    expect(effectiveParams(p).magnets.enabled).toBe(false);
    expect(lidCompat(p).magnets.note).toMatch(/Ніша складної ручки/);
    // Більший кейс — магніти на місці.
    expect(effectiveParams(normalizeParams({ ...raw("overlap"), length: 160, width: 120 })).magnets.enabled).toBe(true);
  });
});

describe("посилений, завіси з болтами над ребром", () => {
  it("кришка 12 мм: смуга завіси до верху без V-виїмки — біля стінки вона не вище за низ фаски", () => {
    const p = decodeParams("?c=4d14a23c0f9c90db2600921fe0381802800000b1");
    const d = deriveGeometry(p);
    withScope((s) => {
      const { lid } = buildCase(wasm, p, s, d);
      // 0,5 мм за стінкою, на 0,6 мм під верхом: раніше тут стирчала вершина смуги (а між нею й фаскою — виїмка).
      const probe = s.keep(s.keep(wasm.Manifold.cube([0.6, 0.2, 0.2], true)).translate([0, -(d.shell.width / 2 + 0.5), d.shell.height - 0.6]));
      expect(overlap(s, lid!, probe)).toBeLessThan(1e-6);
    });
  });
  it("кришка 24 мм: смуга завіси нижче верху — ребро над нею є (зі своїм скосом)", () => {
    const p = decodeParams("?c=4d14a23c0f9c90db2601521fe0381802800000f7");
    const d = deriveGeometry(p);
    expect(ribUnderLidHinge(d, 0)).toBe(false);
    const { lidTop } = hingeStripZ({ d, oW: d.shell.width, oH: d.shell.height });
    expect(lidTop).toBeLessThan(d.shell.height);
    withScope((s) => {
      const { lid } = buildCase(wasm, p, s, d);
      // Між верхом смуги й зоною скосу — ребро.
      const z = (lidTop + d.shell.height - 4) / 2;
      const probe = s.keep(s.keep(wasm.Manifold.cube([0.6, 0.6, 0.3], true)).translate([0, -(d.shell.width / 2 + 1), z]));
      expect(overlap(s, lid!, probe)).toBeGreaterThan(0.05);
    });
  });
  it("ребра під сегментом завіси на кришці немає (ні шматка над смугою, ні скосу); кришка ціла, з корпусом не перетинається", () => {
    // Одна завіса по центру — просто на ребрі x = 0; кришка 7 і 16 мм.
    for (const q of ["c=4d14a23c0f9c90db2600421fe03818028000001a", "c=4d14a23c0f9c90db2600d21fe0381802800000ab"]) {
      const p = decodeParams(`?${q}`);
      const d = deriveGeometry(p);
      expect(ribUnderLidHinge(d, 0)).toBe(true);
      expect(ribUnderLidHinge(d, 27)).toBe(false);
      withScope((s) => {
        const { lid, body } = buildCase(wasm, p, s, d);
        expect(lid!.decompose().length).toBe(1);
        expect(overlap(s, lid!, body)).toBeLessThan(1e-3);
        // Над смугою завіси (вище за її верх) на місці ребра — порожньо; сусіднє ребро x = 27 — є.
        const { lidTop } = hingeStripZ({ d, oW: d.shell.width, oH: d.shell.height });
        const z = Math.min(d.shell.height - 2, lidTop + 1);
        const at = (x: number) => s.keep(s.keep(wasm.Manifold.cube([0.6, 0.6, 0.3], true)).translate([x, -(d.shell.width / 2 + 1), z]));
        expect(lidTop).toBe(d.shell.height);
        expect(overlap(s, lid!, at(27))).toBeGreaterThan(0.05);
      });
    }
  });
});
