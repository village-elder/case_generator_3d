/**
 * src/ui/grid-editor.ts — редактор сітки перегородок (артборд 01c, J):
 * план кейса зверху поверх прев'ю. Рядки й стовпці 1…8, шаблони, клік по
 * відрізку прибирає його (об'єднує комірки), по пунктиру — повертає.
 * Зміна кількості рядків чи стовпців скидає об'єднання. Перемикач угорі —
 * «Корпус | Лоток»: сітки незалежні, у лотка — своя, на його внутрішній площі.
 */
import { activeRemoved, cellRectMm, DIVIDER_PRESETS, dividerGrid, allSegments, trayGridParams, type Region } from "../model/dividers.js";
import type { GridMode, ParamsPatch } from "./panel.js";
import { BIN_GAP, DIVIDER_MAX, type CaseParams } from "../model/schema.js";
import { formatMm } from "../model/params.js";
import type { Derived } from "../model/params.js";

/** Частка вікна, яку план займає при відкритті: запас, щоб збільшення розміру не масштабувало весь план. */
const PLAN_ROOM = 0.8;

export class GridEditor {
  private root: HTMLElement;
  private params: CaseParams | null = null;
  private derived: Derived | null = null;
  private open = false;
  private mode: GridMode = "case";
  /**
   * Базовий масштаб плану (px на мм): при відкритті (і при зміні вікна чи
   * режиму) план займає ~80% вікна. Далі масштаб сталий — довжина розтягує
   * план лише по горизонталі, ширина — лише по вертикалі; лише коли план не
   * вміщається, він зменшується цілком, а з меншими розмірами — повертається
   * до базового масштабу.
   */
  private scale: number | null = null;

  constructor(
    host: HTMLElement,
    private change: (patch: ParamsPatch) => void,
  ) {
    this.root = document.createElement("div");
    this.root.className = "grid-editor";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "Редактор сітки перегородок");
    this.root.hidden = true;
    host.append(this.root);

    this.root.addEventListener("click", (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!btn || btn.disabled) return;
      const a = btn.dataset.action;
      const seg = btn.dataset.seg;
      const mode = btn.dataset.mode as GridMode | undefined;
      if (mode) {
        this.mode = mode;
        this.scale = null;
        this.render();
      } else if (seg) {
        this.change((p) => {
          const g = target(p, this.mode);
          const set = new Set(g.removed);
          if (set.has(seg)) set.delete(seg);
          else set.add(seg);
          g.removed = [...set];
        });
      } else if (a === "done") this.close();
      else if (a === "reset") this.change((p) => (target(p, this.mode).removed = []));
      else if (a === "rows-" || a === "rows+" || a === "cols-" || a === "cols+") {
        const key = a.startsWith("rows") ? "rows" : "cols";
        const step = a.endsWith("+") ? 1 : -1;
        this.change((p) => {
          const g = target(p, this.mode);
          g[key] = Math.max(1, Math.min(DIVIDER_MAX, g[key] + step));
          g.removed = [];
        });
      } else if (a === "preset") {
        const pr = DIVIDER_PRESETS[Number(btn.dataset.i)];
        this.change((p) => {
          const g = target(p, this.mode);
          g.rows = pr.rows;
          g.cols = pr.cols;
          g.removed = [...pr.removed];
        });
      }
    });
    document.addEventListener("keydown", (e) => {
      if (this.open && e.key === "Escape") this.close();
    });
    new ResizeObserver(() => {
      this.scale = null;
      if (this.open) this.render();
    }).observe(host);
  }

  show(mode: GridMode = "case"): void {
    this.mode = mode;
    this.scale = null;
    this.open = true;
    this.root.hidden = false;
    this.render();
    this.root.querySelector<HTMLButtonElement>("[data-action=done]")?.focus();
  }

  close(): void {
    this.open = false;
    this.root.hidden = true;
  }

  sync(p: CaseParams, d: Derived): void {
    this.params = p;
    this.derived = d;
    // Без перегородок редагувати нічого — закриваємо.
    // Без перегородок редагувати можна лише сітку лотка.
    if (p.dividers.type === "none" && !d.tray) this.close();
    else {
      if (p.dividers.type === "none") this.mode = "tray";
      // Лоток вимкнули — повертаємось до сітки корпусу.
      else if (this.mode === "tray" && !d.tray) this.mode = "case";
      if (this.open) this.render();
    }
  }

  private render(): void {
    const p0 = this.params;
    if (!p0) return;
    const tr = this.mode === "tray" ? this.derived?.tray : null;
    // Сітка лотка — як вбудовані перегородки на його внутрішній площі.
    const p = tr ? trayGridParams(p0, p0.tray.tiers[0], tr.inner) : p0;
    const dv = p.dividers;
    const { length: L, width: W } = p;
    const host = this.root.getBoundingClientRect();
    const fit = Math.max(0.5, Math.min((host.width - 64) / L, (host.height - 240) / W));
    if (this.scale === null) this.scale = fit * PLAN_ROOM;
    const gs = Math.min(this.scale, fit);
    const gw = Math.round(L * gs);
    const gh = Math.round(W * gs);
    const grid = dividerGrid(p);
    const off = new Set(activeRemoved(p));
    const cw = grid.cw * gs;
    const rh = grid.rh * gs;
    // План — вид згори, перед унизу: −x (стовпець 0) праворуч, як у 3D спереду.
    const mx = (x: number, w: number) => gw - x - w;
    // Решітка «в замок» — планки на всю довжину, об'єднання недоступні.
    const lock = !tr && dv.type === "grid";

    const segs = allSegments(dv.rows, dv.cols)
      .map((s) => {
        const on = !off.has(s.id);
        const box = s.v
          ? { x: Math.round((s.c + 1) * cw) - 9, y: Math.round(s.r * rh) + 4, w: 18, h: Math.max(8, Math.round(rh) - 8) }
          : { x: Math.round(s.c * cw) + 4, y: Math.round((s.r + 1) * rh) - 9, w: Math.max(8, Math.round(cw) - 8), h: 18 };
        const where = s.v ? `між стовпцями ${s.c + 1} і ${s.c + 2}, рядок ${s.r + 1}` : `між рядками ${s.r + 1} і ${s.r + 2}, стовпець ${s.c + 1}`;
        return `<button type="button" class="ge-seg ${s.v ? "v" : "h"}${on ? "" : " off"}${lock ? " lock" : ""}" data-seg="${s.id}"
          style="left:${mx(box.x, box.w)}px;top:${box.y}px;width:${box.w}px;height:${box.h}px"
          aria-label="Перегородка ${where}${on ? "" : " (прибрана)"}" aria-pressed="${on}"${lock ? " disabled" : ""}><span class="bar"></span></button>`;
      })
      .join("");
    // Кутові стійки магнітів заходять у кутові комірки, якщо перегородки
    // вищі за низ консолі: показуємо їх на плані, а розмір таких комірок — «≈».
    const mz = this.derived?.magnetZone;
    const reach = tr ? tr.top : (this.derived?.dividers?.top ?? 0);
    const pillars = mz && reach > mz.low ? mz.corners : [];
    // У лотка виріз під стійку — від його внутрішньої грані.
    const pSize = mz ? (tr ? Math.max(0, mz.size + BIN_GAP - tr.gap - tr.wall) : mz.size) : 0;
    const pillarHtml = mz
      ? pillars
          .map(([sx, sy]) => {
            const a = Math.round(pSize * gs);
            return `<span class="ge-pillar" style="left:${sx > 0 ? 0 : gw - a}px;top:${sy < 0 ? 0 : gh - a}px;width:${a}px;height:${a}px" title="Стійка магніту"></span>`;
          })
          .join("")
      : "";
    const inPillar = (g: Region) =>
      pillars.some(([sx, sy]) => g.cells.some(([r, c]) => r === (sy < 0 ? 0 : dv.rows - 1) && c === (sx < 0 ? 0 : dv.cols - 1)));
    const labels = grid.regions.map((g) => this.label(p, g, gs, inPillar(g), gw)).join("");
    const presets = DIVIDER_PRESETS.map((pr, i) => `<button type="button" class="ge-chip mono" data-action="preset" data-i="${i}">${pr.label}</button>`).join("");
    const trayOn = !!this.derived?.tray;
    const modes = (["case", "tray"] as const)
      .map((m) => {
        const on = m === (tr ? "tray" : "case");
        const dis = (m === "tray" && !trayOn) || (m === "case" && p0.dividers.type === "none");
        return `<button type="button" class="emode${on ? " on" : ""}" role="radio" aria-checked="${on}" data-mode="${m}"${dis ? " disabled" : ""}>${m === "case" ? "Корпус" : "Лоток"}</button>`;
      })
      .join("");
    const area = `${tr ? "лоток" : "корпус"} · внутр. ${formatMm(L)} × ${formatMm(W)} мм`;
    const hint = lock
      ? "Решітка «в замок»: планки йдуть на всю довжину, тому об’єднання недоступні — лише кількість рядків і стовпців."
      : "Клік по перегородці — прибрати її й об’єднати сусідні комірки; клік по пунктиру — повернути. Розміри комірок — внутрішні, мм.";

    this.root.innerHTML = `
      <div class="ge-bar">
        <span class="disp ge-title">Сітка перегородок</span>
        <div class="ge-modes" role="radiogroup" aria-label="Що редагуємо">${modes}</div>
        <span class="mono ge-area">${area}</span>
        ${this.stepper("Рядки", "rows", dv.rows)}
        ${this.stepper("Стовпці", "cols", dv.cols)}
        <div class="ge-group"><span class="ge-lbl">Шаблони</span>${presets}</div>
        <button type="button" class="ge-chip" data-action="reset"${activeRemoved(p).length ? "" : " disabled"}>Скинути об’єднання</button>
        <span class="ge-spacer"></span>
        <button type="button" class="btn btn-p ge-done" data-action="done">Готово</button>
      </div>
      <div class="ge-plan" style="width:${gw}px;height:${gh}px">${pillarHtml}${segs}${labels}</div>
      <div class="ge-hint">${hint}</div>
      <div class="ge-legend mono">↑ задня стінка · ↓ передня</div>`;
  }

  private stepper(label: string, key: "rows" | "cols", v: number): string {
    return `<div class="ge-group"><span class="ge-lbl">${label}</span>
      <button type="button" class="ge-step" data-action="${key}-" aria-label="${label}: менше"${v <= 1 ? " disabled" : ""}>−</button>
      <span class="mono ge-val">${v}</span>
      <button type="button" class="ge-step" data-action="${key}+" aria-label="${label}: більше"${v >= DIVIDER_MAX ? " disabled" : ""}>+</button></div>`;
  }

  /**
   * Підпис комірки: внутрішній розмір; для Г-подібних і тих, куди заходить
   * стійка магніту, — «≈» за габаритом.
   */
  private label(p: CaseParams, g: Region, gs: number, pillar: boolean, gw: number): string {
    const { rows, cols } = p.dividers;
    const cw = (p.length / cols) * gs;
    const rh = (p.width / rows) * gs;
    const mm = cellRectMm(p, g);
    const text = `${g.rect && !pillar ? "" : "≈ "}${Math.round(mm.x1 - mm.x0)} × ${Math.round(mm.y1 - mm.y0)}${pillar ? '<small>− стійка магніту</small>' : ""}`;
    const w = Math.round((g.c1 - g.c0 + 1) * cw);
    return `<span class="ge-cell mono" style="left:${gw - Math.round(g.c0 * cw) - w}px;top:${Math.round(g.r0 * rh)}px;width:${w}px;height:${Math.round((g.r1 - g.r0 + 1) * rh)}px"><span>${text}</span></span>`;
  }
}

/** Сітка, яку редагуємо: перегородки корпусу чи ярус лотка (однакові поля). */
function target(p: CaseParams, mode: GridMode): { rows: number; cols: number; removed: string[] } {
  return mode === "tray" ? p.tray.tiers[0] : p.dividers;
}
