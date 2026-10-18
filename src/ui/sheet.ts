/**
 * src/ui/sheet.ts — шторка параметрів на телефоні (макет 04): три стани.
 * «half» — прев'ю й шторка навпіл (типово); «full» — шторка на весь екран,
 * прев'ю — смужка «показати модель»; «min» — лише смужка «Параметри» над
 * кнопкою завантаження, прев'ю на весь екран. Ручка: торкання — half ↔ full,
 * свайп угору / вниз — на стан вище / нижче. На десктопі класи нічого не міняють.
 */
export type SheetState = "min" | "half" | "full";

const ORDER: SheetState[] = ["min", "half", "full"];
const GRIP_LABEL: Record<SheetState, string> = {
  min: "Параметри моделі: згорнуто. Торкніться, щоб розгорнути до половини",
  half: "Параметри моделі: половина екрана. Торкніться, щоб розгорнути на весь екран",
  full: "Параметри моделі: розгорнуто на весь екран. Торкніться, щоб згорнути до половини",
};

export class Sheet {
  private state: SheetState = "half";

  constructor(
    private app: HTMLElement,
    private grip: HTMLButtonElement,
    peek: HTMLButtonElement,
    vpPeek: HTMLButtonElement,
  ) {
    let y0: number | null = null;
    grip.addEventListener("pointerdown", (e) => {
      y0 = e.clientY;
      grip.setPointerCapture(e.pointerId);
    });
    grip.addEventListener("pointerup", (e) => {
      if (y0 === null) return;
      const dy = e.clientY - y0;
      y0 = null;
      const i = ORDER.indexOf(this.state);
      if (dy < -30) this.set(ORDER[Math.min(2, i + 1)]);
      else if (dy > 30) this.set(ORDER[Math.max(0, i - 1)]);
      else this.set(this.state === "half" ? "full" : "half");
    });
    grip.addEventListener("pointercancel", () => (y0 = null));
    // Клавіатура: Enter / пробіл дають click без pointer-подій.
    grip.addEventListener("click", (e) => {
      if (e.detail === 0) this.set(this.state === "half" ? "full" : "half");
    });
    peek.addEventListener("click", () => this.set("half"));
    vpPeek.addEventListener("click", () => this.set("half"));
  }

  set(s: SheetState): void {
    this.state = s;
    this.app.classList.toggle("sheet-min", s === "min");
    this.app.classList.toggle("sheet-full", s === "full");
    this.grip.setAttribute("aria-expanded", String(s === "full"));
    this.grip.setAttribute("aria-label", GRIP_LABEL[s]);
  }
}
