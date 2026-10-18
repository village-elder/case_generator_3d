/**
 * src/ui/axis-gizmo.ts — вісь орієнтації в панелі «Орієнтація» прев'ю
 * (артборд 03): Право / Ліво — X (довжина; право — −x, права рука глядача,
 * що дивиться на перед), Перед / Зад — Y (ширина; перед — довга сторона +y,
 * де защіпка; ззаду завіси), Верх / Низ — Z. Обертається разом із камерою; додатний
 * напрям — суцільний із крапкою, від'ємний — пунктир і блідіший підпис.
 */
import * as THREE from "three";

const SVG_NS = "http://www.w3.org/2000/svg";
const W = 160;
const H = 124;
const CX = 80;
const CY = 60;
/** Довжина півосі, px. */
const R = 40;
/** Відступ підпису від кінця осі, px. */
const LABEL = 12;

const AXES = [
  { dir: new THREE.Vector3(-1, 0, 0), pos: "Право", neg: "Ліво", cls: "x" },
  { dir: new THREE.Vector3(0, 1, 0), pos: "Перед", neg: "Зад", cls: "y" },
  { dir: new THREE.Vector3(0, 0, 1), pos: "Верх", neg: "Низ", cls: "z" },
] as const;

interface AxisEls {
  solid: SVGLineElement;
  dash: SVGLineElement;
  dot: SVGCircleElement;
  posText: SVGTextElement;
  negText: SVGTextElement;
}

const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] => {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};

export class AxisGizmo {
  readonly root: SVGSVGElement;
  private axes: AxisEls[] = [];
  private v = new THREE.Vector3();

  constructor() {
    this.root = svgEl("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: "axis-gizmo", role: "img" });
    this.root.setAttribute(
      "aria-label",
      "Орієнтація моделі: право й ліво — довжина (X), перед і зад — ширина (Y, перед — довга сторона), верх і низ — висота (Z)",
    );
    const groups = AXES.map((a) => {
      const g = svgEl("g", { class: `ax ax-${a.cls}` });
      const dash = svgEl("line", { class: "ax-dash", x1: CX, y1: CY });
      const solid = svgEl("line", { class: "ax-solid", x1: CX, y1: CY });
      const dot = svgEl("circle", { class: "ax-dot", r: 3.2 });
      const posText = svgEl("text", { class: "ax-label" });
      posText.textContent = a.pos;
      const negText = svgEl("text", { class: "ax-label ax-neg" });
      negText.textContent = a.neg;
      g.append(dash, solid, dot, posText, negText);
      this.axes.push({ solid, dash, dot, posText, negText });
      return g;
    });
    this.root.append(...groups, svgEl("circle", { class: "ax-center", cx: CX, cy: CY, r: 2.5 }));
  }

  /** Перераховує проєкції осей під поточну камеру. */
  update(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    AXES.forEach((a, i) => {
      const d = this.v.copy(a.dir).transformDirection(camera.matrixWorldInverse);
      const dx = d.x * R;
      const dy = -d.y * R;
      const el = this.axes[i];
      el.solid.setAttribute("x2", (CX + dx).toFixed(1));
      el.solid.setAttribute("y2", (CY + dy).toFixed(1));
      el.dash.setAttribute("x2", (CX - dx).toFixed(1));
      el.dash.setAttribute("y2", (CY - dy).toFixed(1));
      el.dot.setAttribute("cx", (CX + dx).toFixed(1));
      el.dot.setAttribute("cy", (CY + dy).toFixed(1));
      const len = Math.hypot(dx, dy) || 1;
      place(el.posText, dx, dy, len, 1);
      place(el.negText, dx, dy, len, -1);
    });
  }
}

/** Підпис за кінцем осі (sign — додатний чи від'ємний кінець). */
function place(t: SVGTextElement, dx: number, dy: number, len: number, sign: 1 | -1): void {
  const ux = (sign * dx) / len;
  const uy = (sign * dy) / len;
  const k = len < 4 ? 0 : 1;
  t.setAttribute("x", (CX + sign * dx + ux * LABEL * k).toFixed(1));
  t.setAttribute("y", (CY + sign * dy + uy * LABEL * k + 4).toFixed(1));
  t.setAttribute("text-anchor", ux > 0.35 ? "start" : ux < -0.35 ? "end" : "middle");
}
