/** Покупне кріплення: опис для прев'ю й тверде тіло для тестів. */
import type { Manifold, ManifoldToplevel, Vec3 } from "manifold-3d";
import { type WallSide } from "../schema.js";
import { type HardwarePiece, type HardwareShape, Scope, rotateEuler } from "./core.js";

/** Крок метричної різьби (крупний). */
function threadPitch(d: number): number {
  return d <= 2 ? 0.4 : d <= 2.5 ? 0.45 : d <= 3 ? 0.5 : d <= 4 ? 0.7 : 0.8;
}

/**
 * Суцільна форма покупної деталі на своєму місці — для тестів (перевірка,
 * що кріплення стоїть в отворах і не заходить у пластик); прев'ю малює саме.
 */
export function hardwareSolid(wasm: ManifoldToplevel, s: Scope, pc: HardwarePiece): Manifold {
  const { Manifold } = wasm;
  const k = <T extends { delete(): void }>(x: T) => s.keep(x);
  const sh = pc.shape;
  let m: Manifold;
  if (sh.kind === "screw") {
    m = k(Manifold.union([k(Manifold.cylinder(sh.headH, sh.head / 2, sh.head / 2, 32)), k(k(Manifold.cylinder(sh.len, sh.d / 2, sh.d / 2, 24)).translate([0, 0, sh.headH]))]));
  } else if (sh.kind === "csk") {
    m = k(Manifold.union([k(Manifold.cylinder((sh.cskD - sh.d) / 2, sh.cskD / 2, sh.d / 2, 32)), k(Manifold.cylinder(sh.len, sh.d / 2, sh.d / 2, 24))]));
  } else {
    const r = sh.af / Math.sqrt(3);
    m = k(k(Manifold.cylinder(sh.h, r, r, 6)).subtract(k(k(Manifold.cylinder(sh.h + 2, sh.d / 2, sh.d / 2, 24)).translate([0, 0, -1]))));
  }
  const [ax, ay, az] = pc.axis;
  const [rx, ry, rz] = pc.ref;
  const [yx, yy, yz] = [ay * rz - az * ry, az * rx - ax * rz, ax * ry - ay * rx];
  // Стовпці: x → ref, y → axis × ref, z → axis, зсув → at.
  return k(m.transform([rx, ry, rz, 0, yx, yy, yz, 0, ax, ay, az, 0, pc.at[0], pc.at[1], pc.at[2], 1]));
}

/** Дзеркало деталі кріплення відносно площини x = 0 (axis 0) чи y = 0 (axis 1). */
export function mirrorPc(pc: HardwarePiece, axis: 0 | 1): HardwarePiece {
  const flip = (v: Vec3): Vec3 => v.map((c, n) => (n === axis ? -c : c)) as Vec3;
  const other: Record<WallSide, WallSide> = axis === 0 ? { left: "right", right: "left", front: "front", back: "back" } : { left: "left", right: "right", front: "back", back: "front" };
  return { ...pc, at: flip(pc.at), axis: flip(pc.axis), ref: flip(pc.ref), pull: flip(pc.pull), side: pc.side && other[pc.side] };
}

/** Поворот деталі кріплення навколо осі z на deg (кратне 90°) — як Manifold.rotate([0, 0, deg]). */
export function rotatePc(pc: HardwarePiece, deg: number): HardwarePiece {
  const a = (deg * Math.PI) / 180;
  const [c, s] = [Math.round(Math.cos(a)), Math.round(Math.sin(a))];
  const rot = (v: Vec3): Vec3 => [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
  return { ...pc, at: rot(pc.at), axis: rot(pc.axis), ref: rot(pc.ref), pull: rot(pc.pull) };
}

/** Діаметр різьби з позначення: «M3» → 3. */
export const dia = (m: string): number => parseFloat(m.slice(1));

/** Орієнтація «+z → напрямок» (кути Ейлера, як у Manifold.rotate). */
const TURN: Record<"x" | "-x" | "y" | "-y" | "z" | "-z", Vec3> = { x: [0, 90, 0], "-x": [0, -90, 0], y: [-90, 0, 0], "-y": [90, 0, 0], z: [0, 0, 0], "-z": [180, 0, 0] };

/** Ставить форму: вісь +z → dir, початок → at; spin — поворот навколо осі до того (градуси, як у гнізда). */
export function place(shape: HardwareShape, dir: keyof typeof TURN, at: Vec3, spin = 0) {
  return {
    shape,
    at,
    axis: rotateEuler([0, 0, 1], TURN[dir]),
    ref: rotateEuler(rotateEuler([1, 0, 0], [0, 0, spin]), TURN[dir]),
    pitch: threadPitch(shape.d),
  };
}

export const capScrew = (d0: number, head: number, headH: number, len: number): HardwareShape => ({ kind: "screw", d: d0, head, headH, len });
export const cskScrew = (d0: number, cskD: number, len: number): HardwareShape => ({ kind: "csk", d: d0, cskD, len });
export const nut = (d0: number, af: number, h: number): HardwareShape => ({ kind: "nut", d: d0, af, h });
