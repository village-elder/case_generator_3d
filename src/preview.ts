/**
 * src/preview.ts — 3D-прев'ю на three.js: деталі кейса, орбітальне керування,
 * каркасний режим, видимість деталей, рознесена кришка й деталі. Рендер на
 * вимогу (без постійного циклу), щоб не палити батарею, коли модель нерухома.
 * Допоміжна геометрія й покупне кріплення — у src/preview/.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { HardwarePiece, InsertPlacement, MagnetPlacement } from "./model/geometry.js";
import type { PreviewPart } from "./model/export.js";
import { AxisGizmo } from "./ui/axis-gizmo.js";
import type { Derived } from "./model/params.js";
import type { WallSide } from "./model/schema.js";
import { hardwareMesh, insertMesh, type HardwareMesh } from "./preview/hardware-mesh.js";
import { creasedGeometry, disposeObject, EDGE_ANGLE, EDGE_SOLID, geometryBox, radialShadowTexture } from "./preview/mesh-utils.js";

/** Деталі, які можна ховати в прев'ю (панель «Видимість деталей»). */
export type ViewPart = "body" | "lid" | "handle" | "magnets" | "hardware" | "latch" | "sideHandles" | "bins" | "strips" | "pieces" | "tray" | "binMat";

export interface ViewState {
  visible: Record<ViewPart, boolean>;
  /** Рознести кришку — підняти її (з ручкою й магнітами) над корпусом. */
  lift: boolean;
  /** Рознести деталі — усі окремі деталі шарами над корпусом. */
  explode: boolean;
}

export const VIEW_COLORS: Record<ViewPart, number> = {
  body: 0xc4461c,
  lid: 0xe8703f,
  handle: 0xf08a5d,
  magnets: 0x8fc1e8,
  hardware: 0xa7afb8,
  latch: 0xd9a441,
  sideHandles: 0xf08a5d,
  bins: 0xd9a48a,
  strips: 0xd9a48a,
  pieces: 0xd9a48a,
  tray: 0xe0b89c,
  binMat: 0xc98f74,
};

/** На скільки защіпка відходить від стінки при рознесенні, мм. */
const LATCH_EXPLODE_OUT = 14;

/** Деталь сцени: що це, до якої половини належить (корпус / кришка). */
interface Item {
  view: ViewPart;
  half: "lower" | "upper";
  group: THREE.Group;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
  /** Защіпка: вісь відкидання назовні. */
  pivot?: { origin: THREE.Vector3; axis: THREE.Vector3; out: THREE.Vector3 };
  /** Рознесення деталей: зсув угору (у своїй половині) при explode = 1. */
  explodeZ?: number;
  /** Бічна ручка: її стінка; при рознесенні відходить від неї. */
  side?: WallSide;
  explodeX?: number;
  explodeY?: number;
  /** Кріплення: куди виходить із гнізда; з якою деталлю їде (ручка на кришці / бічна). */
  pull?: THREE.Vector3;
  /** Скільки треба пройти, щоб вийти з отвору повністю (гвинт — на свою довжину). */
  clear?: number;
  follow?: "handle" | "side";
}
const EDGE_WIRE = 0xe8703f;
/** Назовні від стінки: ліва +x, права −x, задня −y, передня +y. */
const SIDE_OUT: Record<WallSide, [number, number]> = { left: [1, 0], right: [-1, 0], back: [0, -1], front: [0, 1] };
/** Самостійні деталі — видимі незалежно від своєї половини (корпус / кришка). */
const STANDALONE: readonly ViewPart[] = ["body", "lid", "bins", "strips", "pieces", "tray", "binMat"];
/** Покупне: у каркасному режимі лишається суцільним. */
const isBought = (v: ViewPart) => v === "magnets" || v === "hardware";

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export class Preview {
  private renderer: THREE.WebGLRenderer;
  private gizmo: AxisGizmo | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 1, 5000);
  private controls: OrbitControls;
  private model = new THREE.Group();
  private lower = new THREE.Group();
  private upper = new THREE.Group();
  private items: Item[] = [];
  private view: ViewState = {
    visible: { body: true, lid: true, handle: true, magnets: true, hardware: true, latch: true, sideHandles: true, bins: true, strips: true, pieces: true, tray: true, binMat: true },
    lift: false,
    explode: false,
  };
  private liftHeight = 0;
  private slideOut = 0;
  private hingeAxis: { y: number; z: number } | null = null;
  private liftK = 0;
  private explodeK = 0;
  /** Кадри анімацій, що йдуть (щоб нова скасувала попередню). */
  private anims = { lift: 0, explode: 0 };
  /** Рознесення деталей: підйом кришки (з ручкою) при explode = 1. */
  private explodeUpper = 0;
  /** Ширина панелі «Видимість деталей» справа (px) — кадр центрується лівіше. */
  private rightInset = 0;
  private shadow: THREE.Mesh;
  private wire = false;
  private fittedRadius = 0;
  private frame = 0;

  /** mini — прев'ю шаблонів: без осі орієнтації. */
  constructor(
    private host: HTMLElement,
    private mini = false,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.domElement.className = "vp-canvas";
    host.prepend(this.renderer.domElement);

    // Z — вгору, як у слайсерах і в geometry.ts.
    this.camera.up.set(0, 0, 1);
    if (!mini) {
      // Вісь — панеллю «Орієнтація» під «Видимістю деталей» (макет 03).
      this.gizmo = new AxisGizmo();
      const orient = document.createElement("div");
      orient.className = "orient";
      orient.setAttribute("role", "group");
      orient.setAttribute("aria-label", "Орієнтація");
      orient.innerHTML = '<div class="parts-title mono orient-title">Орієнтація</div>';
      orient.append(this.gizmo.root);
      (host.querySelector(".vp-overlay") ?? host).append(orient);
    }
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = true;
    this.controls.addEventListener("change", () => this.requestRender());

    this.scene.add(new THREE.HemisphereLight(0xfff4ec, 0x2a2420, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1, 1.6, 2.2);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xffe0cc, 0.8);
    rim.position.set(-1.5, -1, 0.6);
    this.scene.add(rim);

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: radialShadowTexture(), transparent: true, depthWrite: false }),
    );
    this.model.add(this.lower, this.upper);
    this.scene.add(this.shadow, this.model);

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  /**
   * slideOut — для висувної кришки: «Рознести» зсуває кришку вздовж +x на
   * цю відстань замість підйому.
   */
  setParts(parts: PreviewPart[], d: Derived, magnets: MagnetPlacement[], slideOut = 0, inserts: InsertPlacement[] = [], hardware: HardwarePiece[] = []): void {
    // Завіси: «Відкрити кришку» — обертання навколо осі завіс.
    this.hingeAxis = d.hinge ? { y: d.hinge.axisY, z: d.hinge.axisZ } : null;
    for (const it of this.items) disposeObject(it.group);
    this.items = [];
    this.lower.clear();
    this.upper.clear();

    for (const part of parts) {
      // Згладжена заливка на заокругленнях, різка — на ребрах понад 30°.
      const geo = creasedGeometry(part.mesh.positions, part.mesh.indices, 30);
      geo.computeBoundingSphere();
      const half = part.id === "lid" || part.id === "handle" || part.upper ? "upper" : "lower";
      const it = this.addItem(part.id, half, geo);
      if (part.side && part.id === "sideHandles") it.side = part.side;
      if (part.pivot) {
        it.pivot = {
          origin: new THREE.Vector3(...part.pivot.origin),
          axis: new THREE.Vector3(...part.pivot.axis).normalize(),
          out: new THREE.Vector3(...part.pivot.out),
        };
      }
    }
    for (const m of magnets) {
      // CylinderGeometry — уздовж Y; повертаємо вздовж Z і ставимо на низ.
      const geo = new THREE.CylinderGeometry(m.radius, m.radius, m.thickness, 32);
      geo.rotateX(Math.PI / 2);
      geo.translate(m.x, m.y, m.z + m.thickness / 2);
      this.addItem("magnets", m.part === "lid" ? "upper" : "lower", geo);
    }
    // Термовставки при рознесенні виходять зі стійки вгору.
    for (const ins of inserts) this.addHardware(insertMesh(ins), "lower", { pull: new THREE.Vector3(0, 0, 1), clear: ins.height });
    for (const pc of hardware)
      this.addHardware(hardwareMesh(pc), pc.upper ? "upper" : "lower", {
        pull: new THREE.Vector3(...pc.pull),
        clear: pc.clear,
        follow: pc.follow,
        side: pc.follow === "side" ? pc.side : undefined,
      });

    // Розмір рознесення як у макеті: висота кришки + max(12, 35 % висоти).
    this.liftHeight = d.lidHeight + Math.max(12, d.shell.height * 0.35);
    this.slideOut = slideOut;
    this.layoutExplode(d.shell.height);
    this.setLiftAmount(this.view.lift ? 1 : 0);
    this.applyView();
    this.applyWire();

    // Тінь — за зібраним кейсом, незалежно від видимості.
    const box = new THREE.Box3();
    for (const it of this.items) box.union(geometryBox(it.mesh.geometry));
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.shadow.position.set(center.x, center.y, box.min.z - 0.05);
    this.shadow.scale.set(size.x * 1.5 + 20, size.y * 1.8 + 20, 1);

    const radius = this.visibleBox().getSize(new THREE.Vector3()).length() / 2;
    if (!this.fittedRadius || radius > this.fittedRadius * 1.35 || radius < this.fittedRadius / 1.8) this.fit();
    this.requestRender();
  }

  private addItem(view: ViewPart, half: Item["half"], geo: THREE.BufferGeometry): Item {
    const mat = new THREE.MeshStandardMaterial({
      color: VIEW_COLORS[view],
      roughness: isBought(view) ? 0.35 : 0.72,
      metalness: isBought(view) ? 0.3 : 0,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo, EDGE_ANGLE),
      new THREE.LineBasicMaterial({ color: EDGE_SOLID, transparent: true, opacity: 0.55 }),
    );
    const group = new THREE.Group();
    group.add(mesh, edges);
    (half === "upper" ? this.upper : this.lower).add(group);
    const it: Item = { view, half, group, mesh, edges };
    this.items.push(it);
    return it;
  }

  /** Кріплення (пункт «Кріплення»): при рознесенні виходить із гнізда вздовж pull. */
  private addHardware(hw: HardwareMesh, half: Item["half"], extra: Pick<Item, "pull" | "clear" | "follow" | "side">): void {
    (half === "upper" ? this.upper : this.lower).add(hw.group);
    this.items.push({ view: "hardware", half, ...hw, ...extra });
  }

  /**
   * Видимість з урахуванням залежностей: ручка й магніти кришки — лише з
   * кришкою, магніти корпусу — лише з корпусом.
   */
  setView(view: ViewState): void {
    const liftChanged = view.lift !== this.view.lift;
    const explodeChanged = view.explode !== this.view.explode;
    this.view = { visible: { ...view.visible }, lift: view.lift, explode: view.explode };
    this.applyView();
    if (liftChanged) this.animateLift();
    if (explodeChanged) this.animateExplode();
    this.requestRender();
  }

  /**
   * Рознесення деталей шарами знизу вгору: корпус → вставки (вкладиші,
   * планки, знімні) → лоток → кришка → ручка над кришкою; проміжок між
   * шарами — за габаритами деталей. Магніти трохи виходять із гнізд.
   */
  private layoutExplode(caseH: number): void {
    // Проміжок між шарами — пропорційно висоті кейса (не менше 25 мм).
    const gap = Math.max(25, caseH * 0.6);
    const mag = gap * 0.5; // магніти виходять із гнізд
    const boxOf = (pred: (it: Item) => boolean) => {
      const b = new THREE.Box3();
      for (const it of this.items) if (pred(it)) b.union(geometryBox(it.mesh.geometry));
      return b;
    };
    const layers: ViewPart[][] = [["binMat"], ["bins", "strips", "pieces"], ["tray"]];
    let top = boxOf((it) => it.view === "body").max.z;
    const lowerOff = new Map<ViewPart, number>();
    for (const views of layers) {
      const b = boxOf((it) => views.includes(it.view));
      if (b.isEmpty()) continue;
      const off = top + gap - b.min.z;
      for (const v of views) lowerOff.set(v, off);
      top = b.max.z + off;
    }
    const lidBox = boxOf((it) => it.view === "lid");
    this.explodeUpper = lidBox.isEmpty() ? 0 : Math.max(0, top + gap - lidBox.min.z);
    const handleBox = boxOf((it) => it.view === "handle");
    const handleOff = lidBox.isEmpty() || handleBox.isEmpty() ? 0 : lidBox.max.z + gap - handleBox.min.z;
    for (const it of this.items) {
      if (it.half === "upper") it.explodeZ = it.view === "handle" || it.follow === "handle" ? handleOff : it.view === "magnets" ? -mag : 0;
      else it.explodeZ = it.view === "magnets" ? mag : (lowerOff.get(it.view) ?? 0);
      // Бічні ручки (і їхнє кріплення) — убік від своєї стінки.
      const out = it.side ? SIDE_OUT[it.side] : [0, 0];
      it.explodeX = out[0] * gap * 0.6;
      it.explodeY = out[1] * gap * 0.6;
      // Кріплення ще й виходить зі свого гнізда (як магніти).
      if (it.pull) {
        const out = Math.max(mag, (it.clear ?? 0) + 3);
        it.explodeX += it.pull.x * out;
        it.explodeY = it.pull.y * out;
        it.explodeZ += it.pull.z * out;
      }
    }
  }

  private animateExplode(): void {
    const from = this.explodeK;
    const to = this.view.explode ? 1 : 0;
    this.tween("explode", 320, (e) => {
      this.explodeK = from + (to - from) * e;
      this.setLiftAmount(this.liftK);
    });
  }

  /**
   * Анімація з плавним гальмуванням (типово ease-out cubic) за ms; попередня того
   * самого виду скасовується. Наприкінці — вписати камеру, якщо модель виросла.
   */
  private tween(kind: keyof Preview["anims"], ms: number, apply: (e: number) => void, ease: (k: number) => number = (k) => 1 - Math.pow(1 - k, 3)): void {
    cancelAnimationFrame(this.anims[kind]);
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms);
      apply(ease(k));
      this.requestRender();
      if (k < 1) this.anims[kind] = requestAnimationFrame(step);
      else if (this.visibleBox().getBoundingSphere(new THREE.Sphere()).radius > this.fittedRadius * 1.1) this.fit();
    };
    this.anims[kind] = requestAnimationFrame(step);
  }

  private applyView(): void {
    const v = this.view.visible;
    for (const it of this.items) {
      const host = it.half === "upper" ? v.lid : v.body;
      // Корпус, кришка й окремі перегородки (вкладиші, планки, знімні) — самостійні; решта — лише разом зі «своєю» половиною.
      // Магніти — покупні, як гвинти: показуються пунктом «Кріплення».
      const own = it.view === "magnets" ? v.hardware : v[it.view];
      it.group.visible = STANDALONE.includes(it.view) ? own : own && host;
    }
  }

  /** 0 — зібрано, 1 — кришку рознесено (піднято або висунуто). */
  private setLiftAmount(k: number): void {
    this.liftK = k;
    const ex = this.explodeK;
    // Защіпки відкидаються назовні на 90° — інакше кришку не зняти й не відкрити.
    for (const it of this.items) {
      if (!it.pivot) {
        it.group.position.set((it.explodeX ?? 0) * ex, (it.explodeY ?? 0) * ex, (it.explodeZ ?? 0) * ex);
        continue;
      }
      const q = new THREE.Quaternion().setFromAxisAngle(it.pivot.axis, (Math.PI / 2) * Math.max(k, ex));
      it.group.quaternion.copy(q);
      it.group.position.copy(it.pivot.origin).sub(it.pivot.origin.clone().applyQuaternion(q));
      // Рознесення: відкинута защіпка ще й відходить від стінки — не лишається у вушках.
      it.group.position.addScaledVector(it.pivot.out, LATCH_EXPLODE_OUT * ex);
    }
    this.upper.rotation.set(0, 0, 0);
    if (ex > 0) {
      // Рознесення деталей — кришка прямо вгору над усіма шарами.
      this.upper.position.set(0, 0, this.explodeUpper * ex);
    } else if (this.hingeAxis) {
      // Поворот навколо осі x, що проходить через (y, z) осі завіс: p' = R·p + (c − R·c).
      const th = THREE.MathUtils.degToRad(100) * k;
      const { y, z } = this.hingeAxis;
      this.upper.rotation.set(th, 0, 0);
      this.upper.position.set(0, y - (y * Math.cos(th) - z * Math.sin(th)), z - (y * Math.sin(th) + z * Math.cos(th)));
    } else if (this.slideOut) this.upper.position.set(this.slideOut * k, 0, 0);
    else this.upper.position.set(0, 0, this.liftHeight * k);
  }

  private animateLift(): void {
    const from = this.liftK;
    const to = this.view.lift ? 1 : 0;
    // Висувна кришка їде далеко (≈ 0,8 довжини): ease-out за 260 мс з місця
    // стрибав на третину шляху — тут плавний розгін і гальмування, довше.
    if (this.slideOut && !this.hingeAxis) {
      const inOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
      this.tween("lift", 700, (e) => this.setLiftAmount(from + (to - from) * e), inOut);
    } else this.tween("lift", 260, (e) => this.setLiftAmount(from + (to - from) * e));
  }

  /** Межі видимих деталей з урахуванням рознесення. */
  private visibleBox(): THREE.Box3 {
    const box = new THREE.Box3();
    this.model.updateMatrixWorld(true);
    for (const it of this.items) {
      if (!it.group.visible) continue;
      const geo = it.mesh.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      box.union(geo.boundingBox!.clone().applyMatrix4(it.mesh.matrixWorld));
    }
    return box;
  }

  setWire(on: boolean): void {
    this.wire = on;
    this.applyWire();
    this.requestRender();
  }

  private applyWire(): void {
    for (const { view, group, edges } of this.items) {
      // Покупне (магніти й кріплення) в каркасному режимі лишається суцільним —
      // його видно крізь стінки; решта — напівпрозора, лишається контур.
      const ghost = this.wire && !isBought(view);
      group.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mat = o.material as THREE.MeshStandardMaterial;
        mat.transparent = ghost;
        mat.opacity = ghost ? 0.06 : 1;
        mat.depthWrite = !ghost;
        mat.needsUpdate = true;
      });
      const em = edges.material as THREE.LineBasicMaterial;
      em.color.setHex(this.wire ? (isBought(view) ? VIEW_COLORS[view] : EDGE_WIRE) : EDGE_SOLID);
      // Намальоване прев'ю кріплення в суцільному режимі — без контурів.
      em.opacity = this.wire ? 0.95 : view === "hardware" ? 0 : 0.55;
      em.depthTest = !this.wire;
    }
  }

  /** Ізометричний ракурс, у який вміщується вся модель. */
  fit(): void {
    const box = this.visibleBox();
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.fittedRadius = sphere.radius;
    const fov = THREE.MathUtils.degToRad(this.camera.fov);
    const fitH = sphere.radius / Math.sin(fov / 2);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const freeAspect = h ? Math.max(0.3, (w - this.rightInset) / h) : this.camera.aspect;
    const fitW = fitH / Math.min(1, freeAspect);
    const dist = Math.max(fitH, fitW) * 1.2;
    // Спереду (+y, де защіпка) і трохи справа — права рука глядача це −x.
    const dir = new THREE.Vector3(-0.62, 1, 0.78).normalize();
    this.controls.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.5, dist / 100);
    this.camera.far = dist * 20;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  /** Камера з точки from дивиться на target (для налагодження й скриншотів). */
  lookFrom(from: [number, number, number], target: [number, number, number]): void {
    this.controls.target.set(...target);
    this.camera.position.set(...from);
    this.controls.update();
    this.requestRender();
  }

  zoom(factor: number): void {
    const t = this.controls.target;
    const offset = this.camera.position.clone().sub(t).multiplyScalar(factor);
    this.camera.position.copy(t).add(offset);
    this.controls.update();
  }

  /** Поворот камери навколо вертикальної осі (градуси, + — ліворуч). */
  rotate(deg: number): void {
    const t = this.controls.target;
    const offset = this.camera.position.clone().sub(t);
    offset.applyAxisAngle(new THREE.Vector3(0, 0, 1), THREE.MathUtils.degToRad(deg));
    this.camera.position.copy(t).add(offset);
    this.controls.update();
  }

  private resize(): void {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Панель деталей перекриває праву частину — зсуваємо центр кадру
    // на половину її ширини, щоб модель стояла посеред вільного місця.
    const panel = this.host.querySelector<HTMLElement>(".parts");
    this.rightInset = panel && panel.offsetParent ? panel.offsetWidth + 24 : 0;
    if (this.rightInset) this.camera.setViewOffset(w, h, this.rightInset / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
      this.gizmo?.update(this.camera);
    });
  }

  /** Кадр одразу в PNG (data URL) — для карток шаблонів. */
  snapshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }
}
