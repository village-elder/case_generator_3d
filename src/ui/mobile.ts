/**
 * src/ui/mobile.ts — оболонка телефона (макет 04): меню під гамбургером,
 * режим шторки (параметри / видимість деталей), згорнута шторка з підсумком,
 * смужка «Сховано N».
 */
import { isHinged, isSlidingLid, LID_TYPES, VARIANTS, type CaseParams } from "../model/schema.js";
import { $ } from "./dom.js";
import { plural } from "./panel/dom.js";
import { Sheet } from "./sheet.js";

export interface MobileActions {
  /** «Рознести / Відкрити / Висунути кришку». */
  lift: () => void;
  reset: () => void;
  showAll: () => void;
}

export class MobileChrome {
  private app = document.querySelector<HTMLElement>(".app")!;
  private sheet = new Sheet(this.app, $<HTMLButtonElement>("sheet-grip"), $<HTMLButtonElement>("sheet-peek"), $<HTMLButtonElement>("vp-peek"));
  private menuBtn = $("menu-btn");

  constructor(actions: MobileActions) {
    $("mode-params").addEventListener("click", () => this.setMode(false));
    $("mode-vis").addEventListener("click", () => this.setMode(true));
    $("hid-show").addEventListener("click", actions.showAll);

    // Меню: закривається повторним натиском, кліком поза меню, Esc і після дії.
    const menu = $("vis-menu");
    this.menuBtn.addEventListener("click", () => this.setMenu(!this.menuOpen));
    document.addEventListener("pointerdown", (e) => {
      const t = e.target as Node;
      if (this.menuOpen && !menu.contains(t) && !this.menuBtn.contains(t)) this.setMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.menuOpen) {
        this.setMenu(false);
        this.menuBtn.focus();
      }
    });
    const item = (id: string, fn: () => void) =>
      $(id).addEventListener("click", () => {
        this.setMenu(false);
        fn();
      });
    item("m-vis-open", () => {
      this.setMode(true);
      if (this.app.classList.contains("sheet-min")) this.sheet.set("half");
    });
    item("m-lift", actions.lift);
    item("m-reset", actions.reset);
  }

  private get menuOpen(): boolean {
    return this.app.classList.contains("menu-open");
  }

  private setMenu(open: boolean): void {
    this.app.classList.toggle("menu-open", open);
    this.menuBtn.setAttribute("aria-expanded", String(open));
  }

  /** Режим шторки: параметри чи видимість деталей. */
  private setMode(vis: boolean): void {
    this.app.classList.toggle("sheet-vis", vis);
    for (const [id, on] of [["mode-params", !vis], ["mode-vis", vis]] as const) {
      $(id).classList.toggle("on", on);
      $(id).setAttribute("aria-selected", String(on));
    }
  }

  /** «−N» на перемикачі й у меню, «показано n з m», смужка «Сховано N». */
  hidden(hidden: number, total: number): void {
    const minus = hidden ? `−${hidden}` : "";
    for (const id of ["mode-hidden", "m-vis-hidden"]) {
      $(id).textContent = minus;
      $(id).hidden = !hidden;
    }
    $("m-vis-count").textContent = `показано ${total - hidden} з ${total}`;
    $("hid-banner").hidden = !hidden;
    $("hid-text").textContent = `Сховано ${hidden} ${plural(hidden, "деталь", "деталі", "деталей")} — модель показана не повністю`;
  }

  /** Пункт меню для кришки й підсумок згорнутої шторки (комплект — друк / сторонні). */
  sync(p: CaseParams, counts: { print: number; buy: number }): void {
    $("m-lift-label").textContent = isSlidingLid(p.lid.type) ? "Висунути кришку" : isHinged(p.lid.type) ? "Відкрити кришку" : "Рознести кришку";
    $("m-lift").hidden = p.lid.type === "none";
    const lid = LID_TYPES.find((l) => l.id === p.lid.type)!.label.toLowerCase();
    const grid = p.dividers.type === "none" ? [] : [`${p.dividers.rows} × ${p.dividers.cols}`];
    $("peek-sum").textContent = [VARIANTS[p.type].label.toLowerCase(), lid, ...grid].join(" · ");
    $("peek-print").textContent = String(counts.print);
    $("peek-print").title = `друк: ${counts.print}`;
    $("peek-buy").textContent = String(counts.buy);
    $("peek-buy").title = `сторонніх: ${counts.buy}`;
  }
}
