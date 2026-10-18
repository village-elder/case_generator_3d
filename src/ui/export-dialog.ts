/**
 * src/ui/export-dialog.ts — модальне вікно «Завантажити STL»: архів ZIP
 * (кожна деталь окремим STL, уже покладена для друку) і назва файлу.
 */
import type { ExportOptions } from "../model/export.js";

export class ExportDialog {
  private dialog: HTMLDialogElement;
  private resolve: ((v: ExportOptions | null) => void) | null = null;

  constructor(dialog: HTMLDialogElement) {
    this.dialog = dialog;
    const form = dialog.querySelector("form")!;
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      this.close({ fileName: this.field<HTMLInputElement>("fileName").value });
    });
    dialog.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => this.close(null)));
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      this.close(null);
    });
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) this.close(null);
    });
  }

  open(defaultName: string, partNames: string[]): Promise<ExportOptions | null> {
    this.field<HTMLInputElement>("fileName").value = defaultName;
    this.dialog.querySelector("[data-parts]")!.textContent = [...partNames, "комплект.txt"].join(" · ");
    this.dialog.showModal();
    return new Promise((res) => (this.resolve = res));
  }

  private close(v: ExportOptions | null): void {
    if (this.dialog.open) this.dialog.close();
    this.resolve?.(v);
    this.resolve = null;
  }

  private field<T extends HTMLElement>(name: string): T {
    return this.dialog.querySelector<T>(`[name="${name}"]`)!;
  }
}
