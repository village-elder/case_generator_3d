/**
 * src/ui/panel/dom.ts — DOM-хелпери панелі: поля з повзунком, чипи,
 * підписи, попередження, довідкові таблиці, картки-перемикачі.
 */
import type { RangeSpec } from "../../model/schema.js";
import { formatMm } from "../../model/params.js";
import { icons } from "../icons.js";
import { esc } from "../dom.js";

export { esc };

export interface NumericField {
  root: HTMLElement;
  number: HTMLInputElement;
  range: HTMLInputElement;
  minLabel: HTMLElement;
  maxLabel: HTMLElement;
}

export interface ChipGroup<T> {
  root: HTMLElement;
  buttons: { value: T; el: HTMLButtonElement }[];
}

/** Рядки довідки «назва — значення». */
export type InfoRows = [string, string][];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
}

export function section(title: string, aside?: string): HTMLElement {
  const s = el("section", "panel-sec");
  const h = el("div", "sec-head");
  h.innerHTML = `<h2 class="sec-title mono">${esc(title)}</h2>${aside ? `<span class="sec-aside">${esc(aside)}</span>` : ""}`;
  s.append(h);
  return s;
}

export function note(text: string): HTMLElement {
  const p = el("p", "addon-note");
  p.textContent = text;
  return p;
}

/** Українська множина: 1 комірка, 2 комірки, 5 комірок. */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

export function numericField(
  id: string,
  label: string,
  spec: RangeSpec,
  onValue: (v: number, live: boolean) => void,
): NumericField {
  const root = el("div", "field");
  root.innerHTML = `
    <div class="field-row">
      <label for="${id}" class="field-name">${esc(label)}</label>
      <span class="num-wrap"><input id="${id}" class="num mono" type="text" inputmode="${spec.step < 1 ? "decimal" : "numeric"}" autocomplete="off" spellcheck="false"><span class="unit">мм</span></span>
    </div>
    <input class="rng" type="range" step="${spec.step}" aria-label="${esc(label)}, повзунок">
    <div class="range-limits mono"><span></span><span></span></div>`;
  const number = root.querySelector<HTMLInputElement>(".num")!;
  const range = root.querySelector<HTMLInputElement>(".rng")!;
  const [minLabel, maxLabel] = root.querySelectorAll<HTMLElement>(".range-limits span");
  range.addEventListener("input", () => {
    number.value = range.value;
    onValue(Number(range.value), true);
  });
  range.addEventListener("change", () => onValue(Number(range.value), false));
  // Текстове поле замість type=number: приймає і кому, і крапку незалежно
  // від локалі браузера (десятковий роздільник у дизайн-системі — кома).
  // Поки користувач друкує, sync() не перезаписує поле.
  number.addEventListener("input", () => (number.dataset.editing = "1"));
  number.addEventListener("change", () => {
    delete number.dataset.editing;
    const v = parseFloat(number.value.replace(",", "."));
    if (Number.isFinite(v)) onValue(v, false);
    else number.value = formatMm(Number(range.value));
  });
  number.addEventListener("keydown", (e) => {
    if (e.key === "Enter") number.blur();
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      delete number.dataset.editing;
      const cur = parseFloat(number.value.replace(",", ".")) || Number(range.value);
      const next = Math.round((cur + (e.key === "ArrowUp" ? spec.step : -spec.step) * (e.shiftKey ? 10 : 1)) * 10) / 10;
      onValue(next, false);
    }
  });
  return { root, number, range, minLabel, maxLabel };
}

export function setField(f: NumericField, value: number, min: number, max: number, maxNote?: string, minNote?: string): void {
  f.range.min = String(min);
  f.range.max = String(max);
  f.number.setAttribute("aria-valuemin", String(min));
  f.number.setAttribute("aria-valuemax", String(max));
  if (!f.number.dataset.editing) f.number.value = formatMm(value);
  f.range.value = String(value);
  f.range.style.setProperty("--fill", `${max > min ? ((value - min) / (max - min)) * 100 : 100}%`);
  f.minLabel.textContent = minNote ?? formatMm(min);
  f.maxLabel.textContent = maxNote ?? formatMm(max);
}

/** Поле зі статичними межами схеми. */
export function setSpec(f: NumericField, value: number, spec: RangeSpec): void {
  setField(f, value, spec.min, spec.max);
}

export function chips<T>(values: readonly T[], label: (v: T) => string, pick: (v: T) => void, stretch = false): ChipGroup<T> {
  const root = el("div", `chips${stretch ? " stretch" : ""}`);
  const buttons = values.map((value) => {
    const b = el("button", "chip");
    b.type = "button";
    b.textContent = label(value);
    b.addEventListener("click", () => pick(value));
    root.append(b);
    return { value, el: b };
  });
  return { root, buttons };
}

/** Вибраний чип (aria-pressed). */
export function syncChips<T>(g: ChipGroup<T>, value: T): void {
  for (const b of g.buttons) pressed(b.el, b.value === value);
}

/** Перемикач-кнопка: клас «on» + aria-pressed. */
export function pressed(b: HTMLElement, on: boolean): void {
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
}

/** Радіо-кнопки (картки, сегменти): клас «on» + aria-checked. */
export function syncRadio<T>(items: readonly { value: T; el: HTMLElement }[], value: T): void {
  for (const c of items) {
    const on = c.value === value;
    c.el.classList.toggle("on", on);
    c.el.setAttribute("aria-checked", String(on));
  }
}

/**
 * Стрічка карток-типів (кришка, перегородки, защіпки): radiogroup, невипущені
 * типи — неактивні з позначкою «скоро».
 */
export function cardStrip<T extends { id: string; ready: boolean }>(
  cls: string,
  label: string,
  cardCls: string,
  items: readonly T[],
  html: (t: T) => string,
  pick: (id: T["id"]) => void,
): { root: HTMLElement; cards: { value: T["id"]; el: HTMLButtonElement }[] } {
  const root = el("div", cls);
  root.setAttribute("role", "radiogroup");
  root.setAttribute("aria-label", label);
  const cards = items.map((t) => {
    const b = el("button", cardCls);
    b.type = "button";
    b.setAttribute("role", "radio");
    b.innerHTML = html(t) + (t.ready ? "" : '<span class="soon mono">скоро</span>');
    if (!t.ready) {
      b.disabled = true;
      b.title = "З'явиться в наступних версіях";
    } else b.addEventListener("click", () => pick(t.id));
    root.append(b);
    return { value: t.id, el: b };
  });
  return { root, cards };
}

/** Мініатюра сітки 56 × 40: рамка + лінії (оновлюються через miniPlan). */
export function miniSvg(rx: number, boxCls: string): { svg: SVGSVGElement; path: SVGPathElement } {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", "56");
  svg.setAttribute("height", "40");
  svg.setAttribute("viewBox", "0 0 56 40");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<rect x="1" y="1" width="54" height="38" rx="${rx}" class="${boxCls}"/>`;
  const path = document.createElementNS(ns, "path");
  path.setAttribute("class", "dv-mini-lines");
  svg.append(path);
  return { svg, path };
}

/** Лінії мініатюри 54 × 38 — як план у редакторі: вид згори, перед унизу, −x праворуч. */
export function miniPlan(
  path: SVGPathElement,
  segments: readonly { x0: number; y0: number; x1: number; y1: number }[],
  length: number,
  width: number,
): void {
  const sx = 54 / length;
  const sy = 38 / width;
  const X = (x: number) => (1 + (length / 2 - x) * sx).toFixed(1);
  const Y = (y: number) => (1 + (y + width / 2) * sy).toFixed(1);
  path.setAttribute("d", segments.map((s) => `M${X(s.x0)} ${Y(s.y0)}L${X(s.x1)} ${Y(s.y1)}`).join("") || "M0 0");
}

/** «3 × 4 · 2 об’єдн. · 10 комірок». */
export function gridSummary(rows: number, cols: number, merged: number, cells: number): string {
  return `${rows} × ${cols}${merged ? ` · ${merged} об’єдн.` : ""} · ${cells} комір${plural(cells, "ка", "ки", "ок")}`;
}

/** «З гайкою / Без гайки»: без гайки гвинт нарізає різьбу в пластику дальнього вушка. */
export function nutChips(pick: (v: boolean) => void): ChipGroup<boolean> {
  return chips([true, false] as const, (v) => (v ? "З гайкою" : "Без гайки"), pick, true);
}

export function labeled(label: string, g: { root: HTMLElement }): HTMLElement {
  const w = el("div", "labeled");
  const l = el("span", "field-label");
  l.textContent = label;
  g.root.setAttribute("role", "group");
  g.root.setAttribute("aria-label", label);
  w.append(l, g.root);
  return w;
}

export function inlineRow(label: string, g: { root: HTMLElement }): HTMLElement {
  const w = labeled(label, g);
  w.classList.add("inline");
  return w;
}

/** Підпис групи з довідкою після назви: «Гвинт · отвір Ø3,4 мм». */
export function labeledWithNote(label: string, g: { root: HTMLElement }, sep: string): { row: HTMLElement; note: HTMLElement } {
  const row = labeled(label, g);
  const n = el("span", "mono");
  row.querySelector(".field-label")!.append(sep, n);
  return { row, note: n };
}

export function renderWarns(box: HTMLElement, list: string[], kind: "warn" | "info" = "warn"): void {
  // Перемальовуємо лише при зміні тексту — інакше role="alert" озвучувався б
  // на кожен рух повзунка.
  const key = list.join("\n");
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = list
    .map((t) => `<div class="alert ${kind}" role="${kind === "warn" ? "alert" : "status"}">${kind === "warn" ? icons.warn() : icons.info()}<span>${esc(t)}</span></div>`)
    .join("");
}

export const infoBox = () => el("div", "lid-info");
export const warnsBox = (kind: "warn" | "info" = "warn") => el("div", `warns ${kind}`);

/** Довідка «Не змінюється · для довідки»; порожня — без вмісту. Пише в DOM лише при зміні. */
export function renderInfo(box: HTMLElement, rows: InfoRows): void {
  const html = rows.length
    ? '<span class="lid-info-title mono">Не змінюється · для довідки</span>' +
      rows.map(([k, v]) => `<div class="lid-info-row"><span>${esc(k)}</span><span class="mono">${esc(v)}</span></div>`).join("")
    : "";
  if (box.innerHTML !== html) box.innerHTML = html;
}
