/**
 * src/ui/toast.ts — короткі сповіщення поверх прев'ю (успіх / помилка).
 */
import { icons } from "./icons.js";

export function showToast(host: HTMLElement, kind: "ok" | "error", html: string, ms = 3200): void {
  const t = document.createElement("div");
  t.className = `toast ${kind}`;
  t.setAttribute("role", kind === "ok" ? "status" : "alert");
  t.innerHTML = `<span class="toast-badge">${kind === "ok" ? icons.check(12, 3) : icons.cross()}</span><span class="toast-text">${html}</span>`;
  host.append(t);
  setTimeout(() => {
    t.classList.add("out");
    setTimeout(() => t.remove(), 250);
  }, ms);
}
