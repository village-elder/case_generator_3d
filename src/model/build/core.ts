/** Спільне для збирання моделі: типи деталей і кріплення, Scope, допоміжні перетворення. */
import type { Manifold, Vec3 } from "manifold-3d";
import { pieces } from "../dividers.js";
import { type WallSide } from "../schema.js";
import { nut } from "./hardware.js";

/** Деталі, що експортуються окремими STL. */
export type PartId = "body" | "lid" | "handle" | "latch" | "sideHandles" | "bins" | "strips" | "pieces" | "tray" | "binMat";

export const PART_FILE_NAMES: Record<PartId, string> = {
  body: "корпус.stl",
  lid: "кришка.stl",
  handle: "ручка.stl",
  latch: "защіпка.stl",
  sideHandles: "бічна-ручка.stl",
  bins: "вкладиші.stl",
  strips: "планки.stl",
  pieces: "перегородки.stl",
  tray: "лоток.stl",
  binMat: "сітка-дна.stl",
};

/** Форма покупної деталі в її власній системі: вісь +z, вершина шестигранника — +x. */
export type HardwareShape =
  /** Гвинт DIN 912: головка z 0…headH (шестигранник під ключ — з боку z = 0), стрижень len. */
  | { kind: "screw"; d: number; head: number; headH: number; len: number }
  /** Потайний: конус 90° від z = 0 (Ø cskD), повна довжина len. */
  | { kind: "csk"; d: number; cskD: number; len: number }
  /** Гайка: шестигранник під ключ af, висота h. */
  | { kind: "nut"; d: number; af: number; h: number };

/**
 * Покупна деталь у прев'ю (гвинт, болт, гайка) — лише опис: форма, де стоїть
 * (початок власної системи, вісь +z, напрям +x), крок різьби. Малює її прев'ю
 * саме (різьба — картинкою), як і термовставки.
 */
export interface HardwarePiece {
  shape: HardwareShape;
  at: Vec3;
  axis: Vec3;
  ref: Vec3;
  /** Крок різьби, мм. */
  pitch: number;
  /** Куди виходить із гнізда при рознесенні (одиничний вектор) і на скільки, щоб вийти повністю (мм). */
  pull: Vec3;
  clear?: number;
  /** У кришці — рухається разом із нею. */
  upper?: boolean;
  /** Їде разом із деталлю: ручкою на кришці або бічною ручкою (side — її стінка). */
  follow?: "handle" | "side";
  side?: WallSide;
}

export interface CaseParts {
  /** Лоток на верху перегородок. */
  tray?: Manifold;
  /** Знімні перегородки (усі разом, вставлені в пази). */
  pieces?: Manifold;
  /** Планки решітки «в замок» (усі разом, зібрані в кейсі). */
  strips?: Manifold;
  /** Вкладиші (усі разом, на своїх місцях у кейсі). */
  bins?: Manifold;
  /** Сітка під вкладиші окремою деталлю (на дні). */
  binMat?: Manifold;
  /** Замок-защіпка (1 або 2), у зібраному закритому положенні. */
  latch?: Manifold;
  /** Бічні ручки (1 або 2), прикручені до коротких стінок. */
  sideHandles?: Manifold;
  /** Стороннє кріплення (лише прев'ю), кожна деталь окремо. */
  hardware?: HardwarePiece[];
  /** Корпус разом із вушками кріплення (вони — частина корпусу). */
  body: Manifold;
  /** Немає для типу «Без кришки». */
  lid?: Manifold;
  handle?: Manifold;
}

export interface MagnetPlacement {
  x: number;
  y: number;
  /** Низ магніту (z) у зібраному положенні. */
  z: number;
  radius: number;
  thickness: number;
  part: "body" | "lid";
}

export interface InsertPlacement {
  x: number;
  y: number;
  /** Низ вставки (z); верх — урівень із верхом стійки. */
  z: number;
  radius: number;
  height: number;
  /** Радіус внутрішнього отвору (номінал різьби). */
  bore: number;
}

/** Збирає всі проміжні WASM-об'єкти, щоб звільнити їх одним викликом. */
export class Scope {
  private items: { delete(): void }[] = [];
  keep<T extends { delete(): void }>(x: T): T {
    this.items.push(x);
    return x;
  }
  free(): void {
    for (const it of this.items) it.delete();
    this.items = [];
  }
}

export const EPS = 0.01;

export const SEGMENTS = 48;

/** Заглиблення кута профілю в стінки — щоб консоль злилася зі стінками. */
export const CORNER_INSET = 0.4;

/** Поворот вектора кутами Ейлера (градуси) — у тому ж порядку, що Manifold.rotate: x, y, z. */
export function rotateEuler(v: Vec3, [rx, ry, rz]: Vec3): Vec3 {
  const r = Math.PI / 180;
  let [x, y, z] = v;
  let c = Math.cos(rx * r);
  let sn = Math.sin(rx * r);
  [y, z] = [y * c - z * sn, y * sn + z * c];
  c = Math.cos(ry * r);
  sn = Math.sin(ry * r);
  [x, z] = [x * c + z * sn, -x * sn + z * c];
  c = Math.cos(rz * r);
  sn = Math.sin(rz * r);
  [x, y] = [x * c - y * sn, x * sn + y * c];
  const q = (n: number) => Math.round(n * 1e9) / 1e9;
  return [q(x), q(y), q(z)];
}

/** Центрує в XY і ставить на z = 0, не змінюючи орієнтації. */
export function dropToBed(s: Scope, m: Manifold): Manifold {
  const b = m.boundingBox();
  return s.keep(m.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]));
}

/** Розкладає деталі в ряд уздовж X із проміжком gap (для одного STL). */
export function layoutRow(s: Scope, parts: Manifold[], gap = 10): Manifold[] {
  const widths = parts.map((m) => {
    const b = m.boundingBox();
    return b.max[0] - b.min[0];
  });
  const total = widths.reduce((a, w) => a + w, 0) + gap * (parts.length - 1);
  let x = -total / 2;
  return parts.map((m, i) => {
    const b = m.boundingBox();
    const moved = s.keep(m.translate([x - b.min[0], -(b.min[1] + b.max[1]) / 2, -b.min[2]]));
    x += widths[i] + gap;
    return moved;
  });
}

export interface MeshData {
  positions: Float32Array;
  indices: Uint32Array;
}

export function toMeshData(m: Manifold): MeshData {
  const mesh = m.getMesh();
  const n = mesh.numProp;
  const count = mesh.vertProperties.length / n;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = mesh.vertProperties[i * n];
    positions[i * 3 + 1] = mesh.vertProperties[i * n + 1];
    positions[i * 3 + 2] = mesh.vertProperties[i * n + 2];
  }
  return { positions, indices: new Uint32Array(mesh.triVerts) };
}
