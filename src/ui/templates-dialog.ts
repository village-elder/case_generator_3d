/**
 * src/ui/templates-dialog.ts — «Новий кейс» (артборди 07 / 07m): категорії,
 * картки шаблонів, прев'ю обраного й «Свій кейс». Картки й прев'ю — справжня
 * геометрія з окремого воркера: велике прев'ю обертається, картки — знімки
 * з прихованого прев'ю. Вибір замінює всі параметри конфігуратора (onApply).
 */
import { GeometryClient } from "../geometry-client.js";
import type { PreviewResult } from "../model/export.js";
import { insertPlacements, magnetPlacements } from "../model/geometry.js";
import { deriveGeometry, effectiveParams } from "../model/params.js";
import { Preview, webglAvailable, type ViewState } from "../preview.js";
import { DIMS, isSlidingLid, VARIANTS, type CaseParams, type CaseType } from "../model/schema.js";
import { blankParams, TEMPLATE_CATS, TEMPLATES, templateParams, type CaseTemplate, type TemplateCat } from "../model/templates.js";

const LID: Record<CaseParams["lid"]["type"], string> = {
  overlap: "накладна",
  hingePrinted: "на друкованих завісах",
  hingeBolt: "на завісах із гвинтами",
  sliding: "висувна",
  slideCap: "насувна (висувна зовнішня)",
  none: "без кришки (штабель)",
};
const PARTS: Record<CaseParams["dividers"]["type"], string> = { none: "немає", fixed: "вбудовані", removable: "знімні", bins: "вкладиші", grid: "решітка" };

const X_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const PLUS_ICON = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

const ALL_VISIBLE: ViewState["visible"] = { body: true, lid: true, handle: true, magnets: true, hardware: true, latch: true, sideHandles: true, bins: true, strips: true, pieces: true, tray: true, binMat: true };

/** Деталі шаблону в прев'ю: кришку рознесено (піднято, висунуто чи відкрито), кадр — за моделлю. */
function show(pv: Preview, p: CaseParams, r: PreviewResult): void {
  const eff = effectiveParams(p);
  const d = deriveGeometry(eff);
  pv.setParts(r.parts, d, magnetPlacements(eff, d), isSlidingLid(eff.lid.type) ? eff.length * 0.8 : 0, insertPlacements(eff, d), r.hardware);
  pv.fit();
}

const dims = (p: CaseParams) => `${p.length} × ${p.width} × ${p.height} мм`;

interface TplState {
  cat: "all" | TemplateCat;
  sel: string;
  nT: CaseType;
  nL: number;
  nW: number;
  nH: number;
}

export class TemplatesDialog {
  private dialog: HTMLDialogElement;
  private st: TplState = { cat: "all", sel: TEMPLATES[0]!.id, nT: "normal", nL: 120, nW: 80, nH: 40 };
  private params = new Map<string, CaseParams>(TEMPLATES.map((t) => [t.id, templateParams(t)]));
  private cats: HTMLElement;
  private grid: HTMLElement;
  private pv: HTMLElement;
  private info: HTMLElement;
  private note: HTMLElement;
  private cta: HTMLButtonElement;
  private tags: HTMLElement;
  private busy: HTMLElement;
  /** Велике прев'ю (обертається) і приховане — для знімків карток. */
  private big: Preview | null = null;
  private snap: Preview | null = null;
  private client: GeometryClient | null = null;
  /** Геометрія за ключем (id шаблону або «new:тип:Д:Ш:В») і знімки карток. */
  private results = new Map<string, Promise<PreviewResult>>();
  private shots = new Map<string, string>();
  private bigToken = 0;
  private newTimer = 0;

  constructor(
    private onApply: (p: CaseParams) => void,
    private hasChanges: () => boolean,
  ) {
    const d = document.createElement("dialog");
    d.className = "tpl";
    d.tabIndex = -1;
    d.setAttribute("aria-labelledby", "tpl-title");
    d.innerHTML = `
<header class="tpl-head">
  <div class="tpl-titles"><h2 id="tpl-title" class="disp">Новий кейс</h2><span class="tpl-sub">Оберіть готовий шаблон або створіть свій. Будь-який параметр можна змінити потім у конфігураторі.</span></div>
  <span class="tpl-count mono">${TEMPLATES.length} шаблонів</span>
  <button type="button" class="modal-x tpl-x" data-close aria-label="Закрити">${X_ICON}</button>
</header>
<div class="tpl-body">
  <div class="tpl-main">
    <div class="tpl-cats" role="tablist" aria-label="Категорії шаблонів"></div>
    <div class="tpl-scroll"><div class="tpl-grid" role="radiogroup" aria-label="Шаблони"></div></div>
  </div>
  <aside class="tpl-side" aria-label="Прев'ю обраного">
    <div class="tpl-pv"><div class="tpl-tags"></div><span class="tpl-busy" hidden><span class="spin w"></span></span><span class="tpl-drag">тягніть, щоб обертати</span></div>
    <div class="tpl-info"></div>
    <div class="tpl-foot">
      <div class="tpl-note" role="note">Поточні параметри в конфігураторі буде замінено. Щоб зберегти їх, спершу скопіюйте посилання «Поділитися».</div>
      <div class="tpl-btns"><button type="button" class="btn btn-g tpl-cancel" data-close>Скасувати</button><button type="button" class="btn btn-p tpl-cta"></button></div>
    </div>
  </aside>
</div>`;
    document.body.append(d);
    this.dialog = d;
    const q = <T extends HTMLElement>(s: string) => d.querySelector(s) as T;
    this.cats = q(".tpl-cats");
    this.grid = q(".tpl-grid");
    this.pv = q(".tpl-pv");
    this.tags = q(".tpl-tags");
    this.busy = q(".tpl-busy");
    this.info = q(".tpl-info");
    this.note = q(".tpl-note");
    this.cta = q(".tpl-cta");
    d.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => d.close()));
    d.addEventListener("click", (e) => e.target === d && d.close());
    this.cta.addEventListener("click", () => {
      d.close();
      this.onApply(this.current());
    });
  }

  open(): void {
    this.note.hidden = !this.hasChanges();
    this.dialog.showModal();
    // Фокус — на сам діалог, а не на хрестик (інакше рамка фокусу одразу при відкритті).
    this.dialog.focus();
    this.initPreviews();
    this.render();
  }

  /** Перше відкриття: воркер, прев'ю й знімки карток (по черзі, у фоні). */
  private initPreviews(): void {
    if (this.client || !webglAvailable()) return;
    this.client = new GeometryClient(
      () => {},
      () => {},
    );
    try {
      this.big = new Preview(this.pv, true);
      this.big.setView({ visible: ALL_VISIBLE, lift: true, explode: false });
      const host = document.createElement("div");
      host.className = "tpl-snap";
      host.setAttribute("aria-hidden", "true");
      document.body.append(host);
      this.snap = new Preview(host, true);
      this.snap.setView({ visible: ALL_VISIBLE, lift: true, explode: false });
    } catch {
      this.big = this.snap = null;
      return;
    }
    void this.shootCards();
  }

  private result(key: string, p: CaseParams): Promise<PreviewResult> {
    let r = this.results.get(key);
    if (!r) {
      r = this.client!.build(effectiveParams(p));
      this.results.set(key, r);
      r.catch(() => this.results.delete(key));
    }
    return r;
  }

  private async shootCards(): Promise<void> {
    for (const t of TEMPLATES) {
      const p = this.params.get(t.id)!;
      try {
        show(this.snap!, p, await this.result(t.id, p));
        // Картка невелика — модель ближче, ніж у звичайному вписуванні.
        this.snap!.zoom(0.82);
      } catch {
        continue;
      }
      const url = this.snap!.snapshot();
      this.shots.set(t.id, url);
      const pic = this.grid.querySelector<HTMLElement>(`[data-id="${t.id}"] .tcard-pic`);
      if (pic) pic.innerHTML = `<img src="${url}" alt="">`;
    }
  }

  private isNew(): boolean {
    return this.st.sel === "new";
  }

  private tpl(): CaseTemplate {
    return TEMPLATES.find((t) => t.id === this.st.sel) ?? TEMPLATES[0]!;
  }

  private current(): CaseParams {
    const s = this.st;
    return this.isNew() ? blankParams(s.nT, s.nL, s.nW, s.nH) : this.params.get(this.tpl().id)!;
  }

  private set(patch: Partial<TplState>): void {
    Object.assign(this.st, patch);
    this.render();
  }

  private render(): void {
    this.renderCats();
    this.renderGrid();
    this.renderInfo();
    this.renderPreview();
    this.cta.textContent = this.isNew() ? "Створити й відкрити" : "Відкрити в конфігураторі";
  }

  private renderCats(): void {
    this.cats.replaceChildren(
      ...TEMPLATE_CATS.map((c) => {
        const n = c.id === "all" ? TEMPLATES.length : TEMPLATES.filter((t) => t.cat === c.id).length;
        const b = document.createElement("button");
        b.type = "button";
        b.className = `tpl-cat${this.st.cat === c.id ? " on" : ""}`;
        b.setAttribute("role", "tab");
        b.setAttribute("aria-selected", String(this.st.cat === c.id));
        b.innerHTML = `${c.label}<span class="n">${n}</span>`;
        b.addEventListener("click", () => this.set({ cat: c.id }));
        return b;
      }),
    );
  }

  private card(id: string, cls: string, html: string): HTMLButtonElement {
    const on = this.st.sel === id;
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = id;
    b.className = `tcard${cls}${on ? " on" : ""}`;
    b.setAttribute("role", "radio");
    b.setAttribute("aria-checked", String(on));
    b.innerHTML = html;
    b.addEventListener("click", () => this.set({ sel: id }));
    return b;
  }

  private renderGrid(): void {
    const cards: HTMLElement[] = [];
    if (this.st.cat === "all") {
      cards.push(
        this.card(
          "new",
          " new",
          `<div class="tcard-plus"><span>${PLUS_ICON}</span></div><div class="tcard-txt"><span class="tcard-name">Створити свій</span><span class="tcard-sub">Порожній кейс — задайте розміри</span></div>`,
        ),
      );
    }
    for (const t of TEMPLATES) {
      if (this.st.cat !== "all" && t.cat !== this.st.cat) continue;
      const p = this.params.get(t.id)!;
      cards.push(
        this.card(
          t.id,
          "",
          `<div class="tcard-pic">${this.shots.has(t.id) ? `<img src="${this.shots.get(t.id)}" alt="">` : '<span class="spin w"></span>'}</div><div class="tcard-txt"><span class="tcard-name">${t.name}</span><span class="tcard-dims mono">${dims(p)}</span></div>`,
        ),
      );
    }
    this.grid.replaceChildren(...cards);
  }

  private renderPreview(): void {
    const p = this.current();
    const lid = p.lid.type;
    const state = lid === "none" ? "" : isSlidingLid(lid) ? "кришку висунуто" : lid.startsWith("hinge") ? "кришку відкрито" : "кришку піднято";
    const lifted = state ? `<span class="tpl-tag">${state}</span>` : "";
    this.tags.innerHTML = `<span class="tpl-tag mono">${dims(p)}</span>${lifted}`;
    this.pv.setAttribute("aria-label", `${this.isNew() ? "Свій кейс" : this.tpl().name}, ${dims(p)}`);
    if (!this.big) return;
    const key = this.isNew() ? `new:${this.st.nT}:${p.length}:${p.width}:${p.height}` : this.tpl().id;
    const token = ++this.bigToken;
    this.busy.hidden = false;
    this.result(key, p)
      .then((r) => {
        if (token !== this.bigToken) return;
        show(this.big!, p, r);
      })
      .catch(() => {})
      .finally(() => token === this.bigToken && (this.busy.hidden = true));
  }

  /** «Свій кейс»: перебудова після зміни розмірів — з невеликою затримкою. */
  private renderNewPreview(): void {
    clearTimeout(this.newTimer);
    this.newTimer = window.setTimeout(() => this.renderPreview(), 150);
  }

  private renderInfo(): void {
    if (this.isNew()) {
      this.renderNewForm();
      return;
    }
    const t = this.tpl();
    const p = this.params.get(t.id)!;
    const dv = p.dividers;
    const type = VARIANTS[p.type].label.toLowerCase();
    const parts = dv.type === "none" ? PARTS.none : `${PARTS[dv.type]}, ${dv.rows} × ${dv.cols}`;
    const files = ["корпус"];
    if (p.lid.type !== "none") files.push("кришка");
    if (p.handle.enabled && p.lid.type !== "none") files.push("ручка");
    if (p.latch.enabled && p.lid.type !== "none") files.push("защіпка");
    if (p.tray.enabled) files.push("лоток");
    if (dv.type === "bins") files.push("вкладиші");
    if (dv.type === "removable") files.push("перегородки");
    const spec: [string, string][] = [
      ["Тип · кришка", `${type} · ${LID[p.lid.type]}`],
      ["Перегородки", parts],
      ["Додатково", t.add],
      ["Файли", files.join(", ")],
    ];
    this.info.innerHTML = `<div class="tpl-name"><h3 class="disp">${t.name}</h3><span class="tpl-desc">${t.desc}</span><span class="tpl-line mono">${type} · ${LID[p.lid.type]} · ${dv.type === "none" ? PARTS.none : `${PARTS[dv.type]} ${dv.rows} × ${dv.cols}`}</span></div>
<dl class="tpl-spec">${spec.map(([k, v]) => `<div><dt>${k}</dt><dd class="mono">${v}</dd></div>`).join("")}</dl>`;
  }

  private renderNewForm(): void {
    const s = this.st;
    this.info.innerHTML = `<div class="tpl-name tpl-new-name"><h3 class="disp">Свій кейс</h3><span class="tpl-desc">Порожній кейс з накладною кришкою. Кришку, сітку й додаткові елементи налаштуєте в конфігураторі.</span></div>
<div class="tpl-seg" role="radiogroup" aria-label="Тип кейса">${(["normal", "reinforced", "rugged"] as const)
      .map((v) => `<button type="button" class="seg${s.nT === v ? " on" : ""}" role="radio" aria-checked="${s.nT === v}" data-type="${v}">${VARIANTS[v].label}</button>`)
      .join("")}</div>
<div class="tpl-dims">${DIMS.map(
      (d) => `<label><span>${d.label}, мм</span><input class="num mono" type="number" inputmode="numeric" data-dim="${d.key}" min="${d.min}" max="${d.max}" step="1" value="${this.dimValue(d.key)}"></label>`,
    ).join("")}</div>
<span class="tpl-hint">Внутрішні розміри, ${DIMS[0].min}…${DIMS[0].max} × ${DIMS[1].min}…${DIMS[1].max} мм, висота ${DIMS[2].min}…${DIMS[2].max}.</span>`;
    this.info.querySelectorAll<HTMLButtonElement>("[data-type]").forEach((b) =>
      b.addEventListener("click", () => {
        this.st.nT = b.dataset.type as CaseType;
        this.info.querySelectorAll("[data-type]").forEach((x) => {
          x.classList.toggle("on", x === b);
          x.setAttribute("aria-checked", String(x === b));
        });
        this.renderNewPreview();
      }),
    );
    this.info.querySelectorAll<HTMLInputElement>("[data-dim]").forEach((inp) =>
      inp.addEventListener("change", () => {
        const spec = DIMS.find((d) => d.key === inp.dataset.dim)!;
        const v = parseFloat(inp.value);
        if (Number.isNaN(v)) {
          inp.value = String(this.dimValue(spec.key));
          return;
        }
        const c = Math.max(spec.min, Math.min(spec.max, Math.round(v)));
        inp.value = String(c);
        if (spec.key === "length") this.st.nL = c;
        else if (spec.key === "width") this.st.nW = c;
        else this.st.nH = c;
        this.renderNewPreview();
      }),
    );
  }

  private dimValue(k: "length" | "width" | "height"): number {
    return k === "length" ? this.st.nL : k === "width" ? this.st.nW : this.st.nH;
  }
}
