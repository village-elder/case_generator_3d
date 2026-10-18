/**
 * src/ui/dom.ts — загальні DOM-утиліти застосунку: пошук за id,
 * екранування HTML, збереження файлу.
 */

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Віддати браузеру файл на збереження. */
export function download(data: ArrayBuffer, name: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
