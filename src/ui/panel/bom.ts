/**
 * src/ui/panel/bom.ts — крок «Комплект»: лічильники, що друкується (файли)
 * і що докупити.
 */
import type { CaseParams } from "../../model/schema.js";
import { effectiveParams, type Derived } from "../../model/params.js";
import { bom, bomCounts } from "../../model/bom.js";
import { el, esc } from "./dom.js";
import type { Section } from "./ctx.js";

export class BomSection implements Section {
  readonly root = el("div", "bom");

  constructor() {
    this.root.innerHTML = `
      <div class="bom-counts">
        <div class="bom-count print"><span class="mono bom-n" data-n="print"></span><span>деталей для друку</span></div>
        <div class="bom-count buy"><span class="mono bom-n" data-n="buy"></span><span>сторонніх деталей</span></div>
      </div>
      <section class="bom-sec">
        <div class="bom-head"><h3 class="mono">Друкується · в архіві</h3><span class="mono" data-n="files"></span></div>
        <ul class="bom-list" data-list="print"></ul>
      </section>
      <section class="bom-sec">
        <div class="bom-head"><h3 class="mono">Докупити · сторонні деталі</h3></div>
        <div class="bom-none" hidden>Нічого не потрібно — кейс повністю друкований.</div>
        <ul class="bom-list" data-list="buy"></ul>
      </section>
      <p class="bom-note">Цей самий список кладеться в архів як <span class="mono">комплект.txt</span>. Кількість і розміри перераховуються разом із параметрами.</p>`;
  }

  sync(p: CaseParams, d: Derived): void {
    const b = bom(effectiveParams(p), d);
    const c = bomCounts(b);
    const q = (sel: string) => this.root.querySelector<HTMLElement>(sel)!;
    q('[data-n="print"]').textContent = String(c.print);
    q('[data-n="buy"]').textContent = String(c.buy);
    q('[data-n="files"]').textContent = `файлів: ${b.print.length}`;
    q('[data-list="print"]').innerHTML = b.print
      .map((x) => `<li><span class="bom-name">${esc(x.name)}<span class="bom-sub mono">${esc(x.file)} · ${esc(x.note)}</span></span><span class="mono bom-q">× ${x.q}</span></li>`)
      .join("");
    const buy = q('[data-list="buy"]');
    buy.innerHTML = b.buy
      .map((x) => `<li><span class="bom-name">${esc(x.name)} <span class="mono">${esc(x.spec)}</span><span class="bom-sub">${esc(x.why)}</span></span><span class="mono bom-q">× ${x.q}</span></li>`)
      .join("");
    q(".bom-none").hidden = b.buy.length > 0;
    buy.hidden = b.buy.length === 0;
  }
}
