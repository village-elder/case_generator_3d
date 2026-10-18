/**
 * src/model/stl.ts — запис бінарного STL (без залежностей).
 *
 * Формат: 80 байт заголовка, uint32 кількість трикутників, далі на кожен
 * трикутник 50 байт: нормаль (3 × float32), 3 вершини (9 × float32),
 * uint16 «attribute byte count» = 0. Little-endian.
 */
import type { MeshData } from "./geometry.js";

export function triangleCount(meshes: readonly MeshData[]): number {
  return meshes.reduce((n, m) => n + m.indices.length / 3, 0);
}

export function meshesToStl(meshes: readonly MeshData[], header = "case-generator-3d"): ArrayBuffer {
  const tris = triangleCount(meshes);
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  const head = new TextEncoder().encode(header.slice(0, 80));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, tris, true);

  let o = 84;
  for (const { positions: p, indices: idx } of meshes) {
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3;
      const b = idx[t + 1] * 3;
      const c = idx[t + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      dv.setFloat32(o, nx, true);
      dv.setFloat32(o + 4, ny, true);
      dv.setFloat32(o + 8, nz, true);
      o += 12;
      for (const v of [a, b, c]) {
        dv.setFloat32(o, p[v], true);
        dv.setFloat32(o + 4, p[v + 1], true);
        dv.setFloat32(o + 8, p[v + 2], true);
        o += 12;
      }
      dv.setUint16(o, 0, true);
      o += 2;
    }
  }
  return buf;
}
