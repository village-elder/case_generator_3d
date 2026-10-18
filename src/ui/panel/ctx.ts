/**
 * src/ui/panel/ctx.ts — спільний контекст розділів панелі: зміна параметрів,
 * останній стан і фабрики полів/чипів, уже прив'язані до change().
 */
import type { CaseParams, RangeSpec } from "../../model/schema.js";
import type { Compat, Derived } from "../../model/params.js";
import { chips, el, esc, numericField, nutChips, type ChipGroup, type NumericField } from "./dom.js";

export type ParamsPatch = (p: CaseParams) => void;
/** Що редагує редактор сітки: перегородки корпусу чи лоток. */
export type GridMode = "case" | "tray";
export type AddonKey = "magnets" | "handle" | "screws" | "floorMounts" | "standoffs" | "handHoles" | "cutout" | "perforation" | "latch" | "sideHandles";

export interface PanelCtx {
  change: (patch: ParamsPatch, opts?: { live?: boolean }) => void;
  /** Останні параметри й похідні — для «Вручну» з поточного авто й перемальовки без зміни моделі. */
  last: () => { p: CaseParams; d: Derived } | null;
  onEditGrid: (mode: GridMode) => void;
}

/** Розділ панелі: будується один раз, далі лише sync(). */
export interface Section {
  root: HTMLElement;
  sync(p: CaseParams, d: Derived): void;
}

/** Додатковий елемент: картка з перемикачем; on — з урахуванням сумісності з кришкою. */
export interface Addon {
  card: AddonCard;
  sync(p: CaseParams, d: Derived, on: boolean): void;
}

/** Фабрики, прив'язані до change(): поле пише значення наживо, чипи — на клік. */
export function makeUi(ctx: PanelCtx) {
  return {
    num(id: string, label: string, spec: RangeSpec, set: (p: CaseParams, v: number) => void, o: { compact?: boolean; unit?: string } = {}): NumericField {
      const f = numericField(id, label, spec, (v, live) => ctx.change((p) => set(p, v), { live }));
      if (o.compact ?? true) f.root.classList.add("compact");
      if (o.unit) f.root.querySelector(".unit")!.textContent = o.unit;
      return f;
    },
    pick<T>(values: readonly T[], label: (v: T) => string, set: (p: CaseParams, v: T) => void, stretch = true): ChipGroup<T> {
      return chips(values, label, (v) => ctx.change((p) => set(p, v)), stretch);
    },
    yesNo(set: (p: CaseParams, v: boolean) => void): ChipGroup<boolean> {
      return chips([true, false] as const, (v) => (v ? "Так" : "Ні"), (v) => ctx.change((p) => set(p, v)), true);
    },
    auto(set: (p: CaseParams, v: boolean) => void): ChipGroup<boolean> {
      return chips([true, false] as const, (v) => (v ? "Авто" : "Вручну"), (v) => ctx.change((p) => set(p, v)), true);
    },
    nut(set: (p: CaseParams, v: boolean) => void): ChipGroup<boolean> {
      return nutChips((v) => ctx.change((p) => set(p, v)));
    },
  };
}
export type Ui = ReturnType<typeof makeUi>;

/** Картка додаткового елемента: заголовок із перемикачем, пояснення сумісності, тіло. */
export class AddonCard {
  readonly card: HTMLElement;
  readonly body: HTMLElement;
  readonly input: HTMLInputElement;
  private hint: HTMLElement;
  /** Пояснення сумісності з типом кришки (таблиця H артборду 01b). */
  private compatNote: HTMLElement;

  constructor(ctx: PanelCtx, key: AddonKey | "tray", title: string, icon: string, onToggle: (p: CaseParams, on: boolean) => void, cls = "addon") {
    this.card = el("div", cls);
    const head = el("label", "addon-head");
    const id = `sw-${key}`;
    head.setAttribute("for", id);
    head.innerHTML = `<span class="addon-icon">${icon}</span><span class="addon-text"><span class="addon-title">${esc(title)}</span><span class="addon-hint"></span></span>`;
    this.input = el("input", "sw") as HTMLInputElement;
    this.input.type = "checkbox";
    this.input.id = id;
    this.input.addEventListener("change", () => ctx.change((p) => onToggle(p, this.input.checked)));
    head.append(this.input);
    this.hint = head.querySelector(".addon-hint")!;
    this.body = el("div", "addon-body");
    this.compatNote = el("div", "addon-compat");
    this.compatNote.hidden = true;
    this.card.append(head, this.compatNote, this.body);
  }

  /** Стан перемикача, видимість тіла й підказка під назвою. */
  set(on: boolean, hint: string): void {
    this.input.checked = on;
    this.body.hidden = !on;
    this.hint.textContent = hint;
  }

  /** Несумісне з кришкою — неактивне, з поясненням. */
  setCompat(c: Compat): void {
    this.card.classList.toggle("disabled", !c.ok);
    this.compatNote.hidden = !c.note;
    this.compatNote.textContent = c.note ?? "";
    this.compatNote.classList.toggle("blocked", !c.ok);
    this.input.disabled = !c.ok;
  }
}
