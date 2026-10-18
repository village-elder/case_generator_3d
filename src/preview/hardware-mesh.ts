/**
 * src/preview/hardware-mesh.ts — покупне кріплення в прев'ю: гвинти, болти,
 * гайки й термовставки. Різьба й накатка — картинками (без геометрії витків
 * і зубців — дешево). Контур прихований: він потрібен лише в каркасному режимі.
 */
import * as THREE from "three";
import type { HardwarePiece, InsertPlacement } from "../model/geometry.js";
import { EDGE_SOLID, mergedEdges } from "./mesh-utils.js";

const BRASS = 0xc9a23f;
const STEEL = 0xa7afb8;

/** Зібрана деталь: група, основна сітка (для меж) і контур. */
export interface HardwareMesh {
  group: THREE.Group;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
}

/** Повторювана текстура з полотна, яке малюється один раз. */
function cachedTexture(draw: (g: CanvasRenderingContext2D, c: HTMLCanvasElement) => void): () => THREE.CanvasTexture {
  let canvas: HTMLCanvasElement | null = null;
  return () => {
    if (!canvas) {
      canvas = document.createElement("canvas");
      draw(canvas.getContext("2d")!, canvas);
    }
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
}

/**
 * Різьба: один виток на тайл — похила лінія через увесь обхват (по u —
 * навколо, по v — уздовж осі), тож повтор уздовж осі = довжина / крок.
 */
const threadTexture = cachedTexture((g, c) => {
  c.width = 64;
  c.height = 8;
  g.fillStyle = "#c3c9cf";
  g.fillRect(0, 0, 64, 8);
  g.strokeStyle = "#5b6168";
  g.lineWidth = 3;
  // Лінія з кроком 8 px по вертикалі на всю ширину + її продовження через край (безшовно).
  for (const dy of [-8, 0, 8]) {
    g.beginPath();
    g.moveTo(0, 8 + dy);
    g.lineTo(64, dy);
    g.stroke();
  }
});

/** Накатка (ромбики) для бічної поверхні термовставки — один тайл на крок. */
const knurlTexture = cachedTexture((g, c) => {
  c.width = c.height = 32;
  g.fillStyle = "#d8b24c";
  g.fillRect(0, 0, 32, 32);
  g.strokeStyle = "#7d5f18";
  g.lineWidth = 4;
  for (const [a, b] of [[[0, 0], [32, 32]], [[32, 0], [0, 32]]] as const) {
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
  }
});

/** Циліндр уздовж +z від z0 довжиною h (вершина шестикутника — на +x). */
function zCylinder(r0: number, r1: number, z0: number, h: number, seg: number, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1, open);
  g.rotateX(Math.PI / 2);
  g.rotateZ(Math.PI / 2);
  g.translate(0, 0, z0 + h / 2);
  return g;
}

/** Частини → група з прихованим контуром; main — сітка, за якою рахуються межі. */
function assemble(parts: [THREE.BufferGeometry, THREE.Material][], main: THREE.BufferGeometry): HardwareMesh {
  const group = new THREE.Group();
  let mesh: THREE.Mesh | null = null;
  for (const [g, mat] of parts) {
    const ms = new THREE.Mesh(g, mat);
    if (g === main) mesh = ms;
    group.add(ms);
  }
  const edges = new THREE.LineSegments(mergedEdges(parts.map(([g]) => g)), new THREE.LineBasicMaterial({ color: EDGE_SOLID, transparent: true, opacity: 0 }));
  group.add(edges);
  return { group, mesh: mesh!, edges };
}

/**
 * Термовставка (вплавна латунна гайка): бічна поверхня з накаткою, торець-кільце
 * й темний отвір.
 */
export function insertMesh(ins: InsertPlacement): HardwareMesh {
  const { x, y, z, radius: r, height: h, bore } = ins;
  const knurl = knurlTexture();
  knurl.repeat.set(Math.max(6, Math.round((2 * Math.PI * r) / 1.1)), Math.max(1, Math.round(h / 1.1)));
  const side = new THREE.CylinderGeometry(r, r, h, 32, 1, true);
  side.rotateX(Math.PI / 2);
  side.translate(x, y, z + h / 2);
  const top = new THREE.RingGeometry(bore, r, 32).translate(x, y, z + h);
  const hole = new THREE.CylinderGeometry(bore, bore, h, 24, 1, true);
  hole.rotateX(Math.PI / 2);
  hole.translate(x, y, z + h / 2);
  return assemble(
    [
      [side, new THREE.MeshStandardMaterial({ color: 0xffffff, map: knurl, metalness: 0.55, roughness: 0.4 })],
      [top, new THREE.MeshStandardMaterial({ color: BRASS, metalness: 0.55, roughness: 0.35 })],
      [hole, new THREE.MeshStandardMaterial({ color: 0x4a3a14, side: THREE.BackSide, metalness: 0.3, roughness: 0.6 })],
    ],
    side,
  );
}

/**
 * Гвинт / болт / гайка за описом: сталь; різьба — картинкою гвинтової лінії
 * з кроком деталі (на стрижні й в отворі гайки). Будується у власній системі
 * деталі (вісь +z, вершина шестигранника +x) і переноситься на місце.
 */
export function hardwareMesh(pc: HardwarePiece): HardwareMesh {
  const sh = pc.shape;
  const steel = new THREE.MeshStandardMaterial({ color: STEEL, metalness: 0.6, roughness: 0.35 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2c3036, metalness: 0.4, roughness: 0.6 });
  const threaded = (len: number, side: THREE.Side = THREE.FrontSide) => {
    const t = threadTexture();
    t.repeat.set(1, Math.max(1, len / pc.pitch));
    return new THREE.MeshStandardMaterial({ color: 0xffffff, map: t, metalness: 0.6, roughness: 0.4, side });
  };
  const parts: [THREE.BufferGeometry, THREE.Material][] = [];
  let main: THREE.BufferGeometry;
  if (sh.kind === "nut") {
    // Шестигранник з отвором (грані — як у гнізда), в отворі — різьба.
    const r = sh.af / Math.sqrt(3);
    const shape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      if (i) shape.lineTo(r * Math.cos(a), r * Math.sin(a));
      else shape.moveTo(r, 0);
    }
    shape.closePath();
    const hole = new THREE.Path();
    hole.absarc(0, 0, sh.d / 2, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    main = new THREE.ExtrudeGeometry(shape, { depth: sh.h, bevelEnabled: false, curveSegments: 24 });
    parts.push([main, steel], [zCylinder(sh.d / 2, sh.d / 2, 0, sh.h, 24, true), threaded(sh.h, THREE.BackSide)]);
  } else {
    // Гвинт — стрижень під циліндричною головкою; потайний — від торця конуса.
    const z0 = sh.kind === "screw" ? sh.headH : 0;
    main = zCylinder(sh.d / 2, sh.d / 2, z0, sh.len, 24, true);
    const tip = new THREE.CircleGeometry(sh.d / 2, 24);
    tip.translate(0, 0, z0 + sh.len);
    const head = sh.kind === "screw" ? zCylinder(sh.head / 2, sh.head / 2, 0, sh.headH, 32) : zCylinder(sh.cskD / 2, sh.d / 2, 0, (sh.cskD - sh.d) / 2, 32);
    // Шестигранник під ключ на торці головки.
    const socket = new THREE.CircleGeometry((sh.d * 0.8) / Math.sqrt(3), 6);
    socket.rotateX(Math.PI);
    socket.translate(0, 0, -0.02);
    parts.push([main, threaded(sh.len)], [tip, steel], [head, steel], [socket, dark]);
  }
  // Перенесення на місце: x → ref, y → axis × ref, z → axis, початок → at.
  const ax = new THREE.Vector3(...pc.axis);
  const rf = new THREE.Vector3(...pc.ref);
  const m = new THREE.Matrix4().makeBasis(rf, new THREE.Vector3().crossVectors(ax, rf), ax).setPosition(...pc.at);
  for (const [g] of parts) {
    g.applyMatrix4(m);
    g.computeBoundingBox();
  }
  return assemble(parts, main);
}
