/** Геометричні примітиви: розгортки вздовж контуру, скоси, лофти, кишені. */
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { Scope } from "./core.js";

/**
 * Сума Мінковського контуру cs з опуклим інструментом, лише вздовж меж:
 * для кожного відрізка — опукла оболонка інструментів на його кінцях.
 * Точно й швидко (опуклі частини), на відміну від minkowskiSum з
 * неопуклим тілом. tools — копії інструмента на різних висотах (оболонка
 * бере їх усі).
 */
export function edgeSweep(wasm: ManifoldToplevel, s: Scope, cs: CrossSection, tools: Manifold[]): Manifold {
  const { Manifold } = wasm;
  const parts: Manifold[] = [];
  for (const poly of cs.toPolygons()) {
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      const pts = tools.flatMap((t) => [s.keep(t.translate([ax, ay, 0])), s.keep(t.translate([bx, by, 0]))]);
      parts.push(s.keep(Manifold.hull(pts)));
    }
  }
  return s.keep(Manifold.union(parts));
}

/**
 * Пластина профілю cs завтовшки T (z від 0) зі скосами 45° розміром c по
 * всіх ребрах обох граней: утягнутий на c профіль + подвійний конус (сума
 * Мінковського через edgeSweep) — скоси рівні й на заокругленнях та
 * внутрішніх кутах.
 */
export function chamferedPlate(wasm: ManifoldToplevel, s: Scope, cs: CrossSection, T: number, c: number): Manifold {
  const { Manifold } = wasm;
  const core = s.keep(s.keep(cs.offset(-c, "Round", 2, 24)).simplify(0.01));
  const up = s.keep(Manifold.cylinder(c, c, 0, 12));
  const bicone = s.keep(Manifold.hull([up, s.keep(up.mirror([0, 0, 1]))]));
  const tools = [s.keep(bicone.translate([0, 0, c])), s.keep(bicone.translate([0, 0, T - c]))];
  return s.keep(Manifold.union([s.keep(core.extrude(T)), edgeSweep(wasm, s, core, tools)]));
}

/**
 * Різак скосу 45° розміром c по краю отвору cs на верхній грані (z = 0 —
 * верх): на глибині c — рівно контур, угорі — контур + c (конус уздовж меж).
 */
export function edgeChamferCutter(wasm: ManifoldToplevel, s: Scope, cs: CrossSection, c: number): Manifold {
  const { Manifold } = wasm;
  const cone = s.keep(s.keep(Manifold.cylinder(c + 0.5, 0, c + 0.5, 8)).translate([0, 0, -c]));
  return edgeSweep(wasm, s, s.keep(cs.simplify(0.03)), [cone]);
}

/**
 * Кишеня з округлим дном: ящик x0…x1 × y0…y1 від z0 до z1, у якого нижні
 * ребра — чверть кола радіуса r, вертикальні кути — циліндри r, а нижні
 * кути — сферичні чверті (hull чотирьох сфер унизу й чотирьох циліндрів).
 * Поверхня гладка всюди, без конусів на стиках.
 */
export function roundedPocket(wasm: ManifoldToplevel, s: Scope, x0: number, x1: number, y0: number, y1: number, z0: number, r: number, z1: number): Manifold {
  const k = <T extends { delete(): void }>(m: T) => s.keep(m);
  const ball = k(wasm.Manifold.sphere(r, 32));
  const post = k(wasm.Manifold.cylinder(z1 - z0 - r, r, r, 32));
  const cs: [number, number][] = [
    [x0 + r, y0 + r],
    [x1 - r, y0 + r],
    [x0 + r, y1 - r],
    [x1 - r, y1 - r],
  ];
  const parts = cs.flatMap(([x, y]) => [k(ball.translate([x, y, z0 + r])), k(post.translate([x, y, z0 + r]))]);
  return k(wasm.Manifold.hull(parts));
}

/**
 * Тіло через перерізи одного профілю, масштабованого до точки (0,0):
 * rings — [z, масштаб] за зростанням z; останній масштаб 0 дає вершину.
 * Одна замкнена сітка без внутрішніх стиків (на відміну від склеювання
 * кількох extrude).
 */
export function loftToCorner(wasm: ManifoldToplevel, s: Scope, cs: CrossSection, rings: [number, number][]): Manifold {
  const polys = cs.toPolygons();
  // Профіль галтелі — один контур; беремо найбільший на випадок дрібних уламків.
  const poly = polys.reduce((a, b) => (b.length > a.length ? b : a));
  const n = poly.length;
  const verts: number[] = [];
  const tris: number[] = [];
  const full = rings.filter(([, sc]) => sc > 1e-9);
  const apex = rings.length > full.length ? rings[rings.length - 1][0] : null;
  for (const [z, sc] of full) for (const [x, y] of poly) verts.push(x * sc, y * sc, z);
  ringSides(tris, full.length, n);
  const last = (full.length - 1) * n;
  if (apex !== null) {
    const top = verts.length / 3;
    verts.push(0, 0, apex);
    for (let i = 0; i < n; i++) tris.push(last + i, last + ((i + 1) % n), top);
  } else {
    // Верхня кришка (дивиться вгору).
    for (const [p, q, r] of wasm.triangulate([poly])) tris.push(last + p, last + q, last + r);
  }
  // Нижня кришка (дивиться вниз — зворотний обхід).
  for (const [p, q, r] of wasm.triangulate([poly])) tris.push(r, q, p);
  return meshSolid(wasm, s, verts, tris);
}

/** Тіло з вершин (x, y, z підряд) і трикутників. */
function meshSolid(wasm: ManifoldToplevel, s: Scope, verts: number[], tris: number[]): Manifold {
  const mesh = new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) });
  mesh.merge();
  return s.keep(new wasm.Manifold(mesh));
}

/** Бічні грані між сусідніми кільцями по n вершин (контур CCW → нормалі назовні). */
function ringSides(tris: number[], count: number, n: number): void {
  for (let j = 0; j + 1 < count; j++) {
    const a = j * n;
    const b = (j + 1) * n;
    for (let i = 0; i < n; i++) {
      const i1 = (i + 1) % n;
      tris.push(a + i, a + i1, b + i1, a + i, b + i1, b + i);
    }
  }
}

/** Овал (стадіон) ширини w і висоти h, розширений на off; контур CCW. */
export function stadium(w: number, h: number, off: number, n = 24): [number, number][] {
  const a = Math.max(0, (w - h) / 2);
  const R = h / 2 + off;
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = -Math.PI / 2 + (Math.PI * i) / n;
    pts.push([a + R * Math.cos(t), R * Math.sin(t)]);
  }
  for (let i = 0; i <= n; i++) {
    const t = Math.PI / 2 + (Math.PI * i) / n;
    pts.push([-a + R * Math.cos(t), R * Math.sin(t)]);
  }
  return pts;
}

/**
 * Тіло через перерізи з однаковою кількістю точок (контури CCW), z за
 * зростанням; кришки на обох кінцях. Одна сітка без внутрішніх стиків.
 */
export function loftRings(wasm: ManifoldToplevel, s: Scope, rings: { z: number; pts: [number, number][] }[]): Manifold {
  const n = rings[0].pts.length;
  const verts: number[] = [];
  const tris: number[] = [];
  for (const rg of rings) for (const [x, y] of rg.pts) verts.push(x, y, rg.z);
  ringSides(tris, rings.length, n);
  const last = (rings.length - 1) * n;
  for (const [p, q, r] of wasm.triangulate([rings[rings.length - 1].pts])) tris.push(last + p, last + q, last + r);
  for (const [p, q, r] of wasm.triangulate([rings[0].pts])) tris.push(r, q, p);
  return meshSolid(wasm, s, verts, tris);
}

export function cornerCenters(L: number, W: number, side: number): [number, number][] {
  const x = L / 2 - side / 2;
  const y = W / 2 - side / 2;
  return [
    [-x, -y],
    [x, -y],
    [x, y],
    [-x, y],
  ];
}
