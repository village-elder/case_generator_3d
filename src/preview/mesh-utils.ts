/**
 * src/preview/mesh-utils.ts — допоміжна геометрія прев'ю: заломлені нормалі,
 * контури, звільнення ресурсів, м'яка тінь під кейсом.
 */
import * as THREE from "three";

/** Колір контуру в суцільному режимі. */
export const EDGE_SOLID = 0x3a1206;
/** Кут між гранями, з якого малюється ребро-контур (градуси). */
export const EDGE_ANGLE = 25;

/** Межі геометрії за вершинами (без урахування положення в сцені). */
export function geometryBox(geo: THREE.BufferGeometry): THREE.Box3 {
  return new THREE.Box3().setFromBufferAttribute(geo.getAttribute("position") as THREE.BufferAttribute);
}

/**
 * Неіндексована геометрія з «заломленими» нормалями: у кожному куті
 * трикутника нормаль — сума нормалей сусідніх граней, що відхиляються від
 * цієї грані не більше ніж на creaseDeg, зважена за ПЛОЩЕЮ. Стандартний
 * toCreasedNormals з three.js усереднює без ваг, і вузька грань
 * заокруглення нахиляє нормаль великої пласкої стінки — по всій стінці
 * тягнеться темна смуга. З вагою за площею стінка лишається рівною.
 */
export function creasedGeometry(pos: Float32Array, idx: Uint32Array, creaseDeg: number): THREE.BufferGeometry {
  const triCount = idx.length / 3;
  const area = new Float32Array(triCount * 3); // нормаль × 2·площа
  const unit = new Float32Array(triCount * 3);
  const facesOf = new Map<number, number[]>();
  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3] * 3, b = idx[t * 3 + 1] * 3, c = idx[t * 3 + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    area.set([nx, ny, nz], t * 3);
    unit.set([nx / len, ny / len, nz / len], t * 3);
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      const list = facesOf.get(v);
      if (list) list.push(t);
      else facesOf.set(v, [t]);
    }
  }
  const cos = Math.cos(THREE.MathUtils.degToRad(creaseDeg));
  const outPos = new Float32Array(triCount * 9);
  const outNrm = new Float32Array(triCount * 9);
  for (let t = 0; t < triCount; t++) {
    const fx = unit[t * 3], fy = unit[t * 3 + 1], fz = unit[t * 3 + 2];
    for (let k = 0; k < 3; k++) {
      const v = idx[t * 3 + k];
      let sx = 0, sy = 0, sz = 0;
      for (const g of facesOf.get(v)!) {
        if (fx * unit[g * 3] + fy * unit[g * 3 + 1] + fz * unit[g * 3 + 2] < cos) continue;
        sx += area[g * 3];
        sy += area[g * 3 + 1];
        sz += area[g * 3 + 2];
      }
      const l = Math.hypot(sx, sy, sz) || 1;
      const o = t * 9 + k * 3;
      outPos.set([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], o);
      outNrm.set([sx / l, sy / l, sz / l], o);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(outNrm, 3));
  return geo;
}

/** Ребра-контур кількох частин одним набором ліній (для каркасного режиму). */
export function mergedEdges(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const arrays = geos.map((g) => {
    const eg = new THREE.EdgesGeometry(g, EDGE_ANGLE);
    const a = (eg.getAttribute("position") as THREE.BufferAttribute).array as Float32Array;
    eg.dispose();
    return a;
  });
  const out = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrays) {
    out.set(a, o);
    o += a.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(out, 3));
  return g;
}

/** Звільнити геометрію, матеріали й текстури об’єкта. */
export function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    const all = Array.isArray(mat) ? mat : mat ? [mat] : [];
    for (const x of all) {
      (x as THREE.MeshStandardMaterial).map?.dispose(); // накатка термовставок
      x.dispose();
    }
  });
}

/** Радіальний градієнт для тіні під кейсом. */
export function radialShadowTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(0,0,0,0.45)");
  g.addColorStop(0.6, "rgba(0,0,0,0.18)");
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
