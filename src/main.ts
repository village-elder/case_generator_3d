/**
 * src/main.ts — вхідна точка: стан параметрів, зв'язок панелі, прев'ю,
 * воркера геометрії, URL і експорту.
 */
import "./css/main.css";
import { GeometryClient } from "./geometry-client.js";
import type { PreviewResult } from "./model/export.js";
import { insertPlacements, magnetPlacements } from "./model/geometry.js";
import { buildableParams, defaultFileName, deriveGeometry, effectiveParams, formatDims, normalizeParams, type Derived } from "./model/params.js";
import { bom, bomCounts } from "./model/bom.js";
import { cloneParams, DEFAULT_PARAMS, isSlidingLid, VARIANTS, type CaseParams } from "./model/schema.js";
import { Preview, webglAvailable } from "./preview.js";
import { $, download, esc } from "./ui/dom.js";
import { ExportDialog } from "./ui/export-dialog.js";
import { icons } from "./ui/icons.js";
import { GridEditor } from "./ui/grid-editor.js";
import { MobileChrome } from "./ui/mobile.js";
import { Panel, type ParamsPatch } from "./ui/panel.js";
import { PartsPanel } from "./ui/parts-panel.js";
import { showToast } from "./ui/toast.js";
import { TemplatesDialog } from "./ui/templates-dialog.js";
import { decodeParams, encodeParams } from "./url-state.js";

type ExportState = "idle" | "busy" | "done" | "error";

class App {
  /** Вибір користувача (як у панелі й URL). */
  private params: CaseParams = decodeParams(location.search);
  /** З чим реально будується модель: несумісне з кришкою вимкнено. */
  private eff: CaseParams = effectiveParams(this.params);
  private derived: Derived = deriveGeometry(this.eff);
  private preview: Preview | null = null;
  private geometry: GeometryClient;
  private panel: Panel;
  private gridEditor: GridEditor;
  private parts: PartsPanel | null = null;
  private dialog = new ExportDialog($<HTMLDialogElement>("export-dialog"));
  private templates = new TemplatesDialog(
    (next) => {
      this.fitNext = true;
      this.update((p) => Object.assign(p, cloneParams(next)), false);
    },
    () => encodeParams(this.params) !== encodeParams(DEFAULT_PARAMS),
  );
  /** Телефон: меню, режим шторки, підсумок згорнутої шторки. */
  private mobile = new MobileChrome({
    lift: () => this.parts?.lift(),
    reset: () => this.reset(),
    showAll: () => this.parts?.showAll(),
  });
  private exportState: ExportState = "idle";
  /** Після шаблону — вписати камеру, щойно прийде нова геометрія. */
  private fitNext = false;
  private urlTimer = 0;
  private liveTimer = 0;
  private statusTimer = 0;

  constructor() {
    const vp = $("viewport");
    if (webglAvailable()) {
      try {
        this.preview = new Preview(vp);
      } catch {
        this.preview = null;
      }
    }
    if (this.preview) {
      const pv = this.preview;
      // Лише в dev-режимі: доступ до прев'ю з консолі / тестових скриптів.
      if (import.meta.env.DEV) (window as unknown as { __preview: Preview }).__preview = pv;
      this.parts = new PartsPanel($("parts"), $("parts-empty"), (v) => pv.setView(v), {
        list: $("m-vis-list"),
        onSummary: (hidden, total) => this.mobile.hidden(hidden, total),
      });
    } else {
      $("parts").hidden = true;
      $("nogl").hidden = false;
      vp.classList.add("no-webgl");
    }

    this.geometry = new GeometryClient(
      (r, p) => this.onPreview(r, p),
      (msg) => {
        this.setStatus(null);
        showToast($("toasts"), "error", `Геометрія не зібралась: ${esc(msg)}`, 5000);
      },
    );

    this.gridEditor = new GridEditor(vp, (patch) => this.update(patch, false));
    this.panel = new Panel(
      $("panel"),
      (patch, opts) => this.update(patch, opts?.live ?? false),
      (mode) => this.gridEditor.show(mode),
      $("tabs"),
    );
    this.bindChrome();
    this.render();
    // Перше завантаження WASM може тривати пару секунд — показуємо статус.
    this.statusTimer = window.setTimeout(() => this.setStatus("Завантажую геометричне ядро…"), 250);
    this.geometry.requestPreview(this.eff);
    // Сайт без параметрів у посиланні — починаємо з вибору шаблону.
    if (!new URLSearchParams(location.search).has("c")) this.templates.open();
  }

  private update(patch: ParamsPatch, live: boolean): void {
    const next = cloneParams(this.params);
    patch(next);
    this.params = normalizeParams(next);
    this.eff = effectiveParams(this.params);
    this.derived = deriveGeometry(this.eff);
    this.render();

    // Під час перетягування — невеликий debounce; воркер і так відкидає
    // проміжні запити (див. GeometryClient).
    clearTimeout(this.liveTimer);
    if (live) this.liveTimer = window.setTimeout(() => this.geometry.requestPreview(this.eff), 40);
    else this.geometry.requestPreview(this.eff);

    clearTimeout(this.urlTimer);
    this.urlTimer = window.setTimeout(() => history.replaceState(null, "", `?${encodeParams(this.params)}`), 300);
  }

  private onPreview(r: PreviewResult, p0: CaseParams): void {
    clearTimeout(this.statusTimer);
    this.setStatus(null);
    // Як у моделі: деталей у конфлікті немає (і гнізд / вставок під них).
    const p = buildableParams(p0, deriveGeometry(p0));
    const d = deriveGeometry(p);
    const slideOut = isSlidingLid(p.lid.type) ? p.length * 0.8 : 0;
    this.preview?.setParts(r.parts, d, magnetPlacements(p, d), slideOut, insertPlacements(p, d), r.hardware);
    if (this.fitNext) {
      this.fitNext = false;
      this.preview?.fit();
    }
    this.renderFooter();
  }

  private render(): void {
    const p = this.params;
    const d = this.derived;
    this.panel.sync(p, d);
    this.gridEditor.sync(p, d);
    this.parts?.sync(buildableParams(this.eff, d));
    this.mobile.sync(p, bomCounts(bom(this.eff, d)));
    $("type-tag").textContent = VARIANTS[p.type].label;
    $("dims-tag").textContent = `Габарит ${formatDims(d.outer)} мм`;
    $("viewport").setAttribute("aria-label", `3D-прев’ю: кейс ${VARIANTS[p.type].label.toLowerCase()}, габарит ${formatDims(d.outer)} мм`);
    this.renderFooter();
  }

  private renderFooter(): void {
    const d = this.derived;
    $("foot-dims").innerHTML = `<span>${formatDims(d.outer)}</span> <span class="foot-unit">мм</span>`;
    const big = $("big-warn");
    big.hidden = d.warnings.global.length === 0;
    big.textContent = d.warnings.global.join(" ");
    this.renderExportButton();
  }

  /** Файли архіву для діалогу — з того самого комплекту, що й комплект.txt. */
  private partNames(): string[] {
    return bom(this.eff, this.derived).print.map((x) => (x.q > 1 ? `${x.file} × ${x.q}` : x.file));
  }

  private renderExportButton(): void {
    const btn = $<HTMLButtonElement>("export");
    const inner = btn.querySelector(".export-inner")!;
    btn.classList.toggle("is-done", this.exportState === "done");
    btn.classList.toggle("is-error", this.exportState === "error");
    btn.disabled = this.exportState === "busy";
    const html =
      this.exportState === "busy"
        ? `<span class="spin"></span>Генерую…`
        : this.exportState === "done"
          ? `${icons.check(18)}Збережено`
          : this.exportState === "error"
            ? "Не вдалося — ще раз"
            : `${icons.download()}Завантажити STL`;
    if (inner.innerHTML !== html) inner.innerHTML = html;
  }

  private setExportState(s: ExportState): void {
    this.exportState = s;
    this.renderExportButton();
  }

  private async startExport(): Promise<void> {
    if (this.exportState === "busy") return;
    const opts = await this.dialog.open(defaultFileName(this.params), this.partNames());
    if (!opts) return;
    this.setExportState("busy");
    try {
      const res = await this.geometry.export(this.eff, opts);
      download(res.data, res.fileName, res.mime);
      this.setExportState("done");
      const buy = bomCounts(bom(this.eff, this.derived)).buy;
      const what = ` — ${res.parts.join(", ")}${buy ? ` · докупити: ${buy} шт (комплект.txt)` : ""}`;
      showToast($("toasts"), "ok", `<b>Збережено:</b> <span class="mono">${esc(res.fileName)}</span>${esc(what)}`);
      setTimeout(() => this.exportState === "done" && this.setExportState("idle"), 2000);
    } catch (e) {
      this.setExportState("error");
      showToast($("toasts"), "error", esc(e instanceof Error ? e.message : String(e)), 5000);
    }
  }

  private reset(): void {
    this.update((p) => Object.assign(p, cloneParams(DEFAULT_PARAMS)), false);
  }

  private setStatus(text: string | null): void {
    const box = $("vp-status");
    box.hidden = text === null;
    if (text) $("vp-status-text").textContent = text;
  }

  /** Кнопки шапки й прев'ю: експорт, шаблони, скидання, «Поділитися», вид. */
  private bindChrome(): void {
    $("export").addEventListener("click", () => void this.startExport());

    $("templates").addEventListener("click", () => this.templates.open());

    $("reset").addEventListener("click", () => this.reset());

    const shareLabel = $("share-label");
    $("share").addEventListener("click", async () => {
      history.replaceState(null, "", `?${encodeParams(this.params)}`);
      try {
        await navigator.clipboard.writeText(location.href);
        showToast($("toasts"), "ok", "Посилання з параметрами скопійовано");
        shareLabel.textContent = "Скопійовано";
        setTimeout(() => (shareLabel.textContent = "Поділитися"), 2000);
      } catch {
        showToast($("toasts"), "error", "Не вдалося скопіювати — посилання вже в адресному рядку.");
      }
    });

    // Кнопки виду: дія над прев'ю; «Каркас» — перемикач.
    let wire = false;
    const views: Record<string, (pv: Preview, b: HTMLButtonElement) => void> = {
      rotate: (pv) => pv.rotate(45),
      "zoom-in": (pv) => pv.zoom(0.8),
      "zoom-out": (pv) => pv.zoom(1.25),
      fit: (pv) => pv.fit(),
      wire: (pv, b) => {
        wire = !wire;
        pv.setWire(wire);
        b.classList.toggle("on", wire);
        b.setAttribute("aria-pressed", String(wire));
      },
    };
    document.querySelectorAll<HTMLButtonElement>("[data-view]").forEach((b) =>
      b.addEventListener("click", () => this.preview && views[b.dataset.view!]?.(this.preview, b)),
    );
  }
}

document.addEventListener("DOMContentLoaded", () => new App());
