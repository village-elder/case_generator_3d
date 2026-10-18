/**
 * src/ui/panel/tabs.ts — кроки панелі (артборд 03c): смуга вкладок і розділи.
 * Один розділ на екрані; це не візард — перемикання лише вкладками.
 * Новий додатковий елемент — лише дописати його ключ у групу TABS.
 */
import { LID_TYPES, VARIANTS, type CaseParams } from "../../model/schema.js";
import { effectiveParams, type Derived } from "../../model/params.js";
import { dividerGrid } from "../../model/dividers.js";
import { bom, bomCounts } from "../../model/bom.js";
import { icons } from "../icons.js";
import { el, esc } from "./dom.js";
import type { AddonKey } from "./ctx.js";

type TabKey = "base" | "lid" | "part" | "mount" | "hnd" | "more" | "bom";
export type TabBlock = "caseType" | "dimensions" | "walls" | "lid" | "partitions" | "tray" | "bom";

const TABS: readonly { key: TabKey; label: string; title: string; blocks?: TabBlock[]; groups?: { title: string; addons: AddonKey[] }[] }[] = [
  // Стінки й дно лишаються редагованими (у макеті — «фікс.») — у кроці «Основа».
  { key: "base", label: "Основа", title: "Основа", blocks: ["caseType", "dimensions", "walls"] },
  { key: "lid", label: "Кришка", title: "Кришка", blocks: ["lid"] },
  { key: "part", label: "Сітка", title: "Перегородки", blocks: ["partitions", "tray"] },
  {
    key: "mount",
    label: "Монтаж",
    title: "Кріплення",
    groups: [
      { title: "Кріплення до поверхні", addons: ["screws", "floorMounts"] },
      { title: "Всередині кейса", addons: ["standoffs"] },
    ],
  },
  {
    key: "hnd",
    label: "Ручки",
    title: "Ручки",
    groups: [
      { title: "На кришці", addons: ["handle"] },
      { title: "По боках", addons: ["sideHandles"] },
      { title: "Хват у стінці", addons: ["handHoles"] },
    ],
  },
  {
    key: "more",
    label: "Деталі",
    title: "Деталі",
    groups: [
      { title: "Замикання", addons: ["magnets", "latch"] },
      { title: "Доступ", addons: ["cutout"] },
      { title: "Вентиляція", addons: ["perforation"] },
    ],
  },
  // Комплект (артборд 03): окремо внизу смуги — що друкується й що докупити.
  { key: "bom", label: "Комплект", title: "Комплект", blocks: ["bom"] },
];

/** Додаткові елементи кроку — для бейджа й підсумку. */
const addonsOf = (key: TabKey): AddonKey[] => TABS.find((t) => t.key === key)!.groups!.flatMap((g) => g.addons);

interface TabUi {
  key: TabKey;
  label: string;
  tab: HTMLButtonElement;
  badge: HTMLElement;
  dot: HTMLElement;
  step: HTMLElement;
  summary: HTMLElement;
}

interface TabState {
  badge?: number;
  badgeAria?: string;
  warn: boolean;
  summary: string;
}

export class Tabs {
  /** Активний крок — стан інтерфейсу, у URL не пишеться. */
  private tab: TabKey = "base";
  private uis: TabUi[];
  /** Телефон (макет 04): у «Комплекті» — окремо друк і сторонні. */
  private bomPrint = el("span", "bp bp-print mono");
  private bomBuy = el("span", "bp bp-buy mono");

  constructor(
    nav: HTMLElement,
    private root: HTMLElement,
    blocks: Record<TabBlock, HTMLElement>,
    cards: Record<AddonKey, HTMLElement>,
  ) {
    nav.replaceChildren();
    this.uis = TABS.map((t) => {
      const tab = el("button", "rtab");
      tab.type = "button";
      tab.id = `tab-${t.key}`;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-controls", `panel-${t.key}`);
      tab.innerHTML = `${icons.tab[t.key]()}<span class="rlbl">${esc(t.label)}</span>`;
      if (t.key === "bom") tab.classList.add("rtab-bom");
      const badge = el("span", "rbadge mono");
      const dot = el("span", "rwarn");
      dot.setAttribute("aria-hidden", "true");
      tab.append(badge, dot);
      if (t.key === "bom") tab.append(this.bomPrint, this.bomBuy);
      tab.addEventListener("click", () => this.set(t.key));
      nav.append(tab);

      const step = el("section", "step");
      step.id = `panel-${t.key}`;
      step.setAttribute("role", "tabpanel");
      step.setAttribute("aria-labelledby", `tab-${t.key}`);
      const head = el("div", "step-head");
      const title = el("div", "step-title");
      const summary = el("span", "step-sum mono");
      title.innerHTML = `<h2 class="disp">${esc(t.title)}</h2>`;
      title.append(summary);
      head.append(title);
      step.append(head);
      for (const b of t.blocks ?? []) step.append(blocks[b]);
      for (const g of t.groups ?? []) {
        const group = el("div", "addon-group");
        const label = el("span", "addon-group-title mono");
        label.textContent = g.title;
        group.append(label, ...g.addons.map((a) => cards[a]));
        step.append(group);
      }
      root.append(step);
      return { key: t.key, label: t.label, tab, badge, dot, step, summary };
    });
    // Клавіатура: roving tabindex; ↑/↓ (← / → на мобільному) — між вкладками, Home/End — крайні.
    nav.addEventListener("keydown", (e) => {
      const i = this.uis.findIndex((u) => u.tab === document.activeElement);
      if (i < 0) return;
      const n = this.uis.length;
      const to =
        e.key === "ArrowDown" || e.key === "ArrowRight" ? (i + 1) % n
        : e.key === "ArrowUp" || e.key === "ArrowLeft" ? (i - 1 + n) % n
        : e.key === "Home" ? 0
        : e.key === "End" ? n - 1
        : -1;
      if (to < 0) return;
      e.preventDefault();
      this.uis.forEach((u, j) => (u.tab.tabIndex = j === to ? 0 : -1));
      this.uis[to].tab.focus();
    });
    this.set(this.tab);
  }

  private set(key: TabKey): void {
    this.tab = key;
    for (const u of this.uis) {
      const on = u.key === key;
      u.tab.classList.toggle("on", on);
      u.tab.setAttribute("aria-selected", String(on));
      u.tab.tabIndex = on ? 0 : -1;
      u.step.hidden = !on;
      if (on) u.tab.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }
    this.root.scrollTop = 0;
  }

  /** Бейджі, крапки попереджень, підсумки й підписи вкладок — наживо з тих самих даних. */
  sync(p: CaseParams, d: Derived, on: Record<AddonKey, boolean>): void {
    const w = d.warnings;
    const warned = (keys: AddonKey[]) => keys.some((k) => on[k] && (w[k as keyof typeof w] as string[] | undefined)?.length);
    /** Крок із додатковими елементами: бейдж — скільки ввімкнено. */
    const addonTab = (key: TabKey, none?: string): TabState => {
      const keys = addonsOf(key);
      const n = keys.filter((k) => on[k]).length;
      return { badge: n || undefined, badgeAria: `активних: ${n}`, warn: warned(keys), summary: !n && none ? none : `увімкнено ${n} з ${keys.length}` };
    };
    const cells = p.dividers.type === "none" ? 0 : dividerGrid(p).regions.length;
    const c = bomCounts(bom(effectiveParams(p), d));
    this.bomPrint.textContent = String(c.print);
    this.bomBuy.textContent = String(c.buy);
    const state: Record<TabKey, TabState> = {
      base: { warn: false, summary: `${VARIANTS[p.type].label.toLowerCase()} · ${p.length}×${p.width}×${p.height}` },
      lid: { warn: w.lid.length > 0, summary: LID_TYPES.find((l) => l.id === p.lid.type)!.label },
      part: {
        badge: cells || undefined,
        badgeAria: `комірок: ${cells}`,
        warn: p.dividers.type !== "none" && (w.dividers.length > 0 || (p.tray.enabled && w.tray.length > 0)),
        summary: p.dividers.type === "none" ? "немає" : `${p.dividers.rows} × ${p.dividers.cols}`,
      },
      mount: addonTab("mount"),
      hnd: addonTab("hnd", "нічого не ввімкнено"),
      more: addonTab("more"),
      bom: { badge: c.print + c.buy, badgeAria: `друк: ${c.print}, сторонніх: ${c.buy}`, warn: false, summary: `${c.print} друк · ${c.buy} сторонніх` },
    };
    for (const u of this.uis) {
      const st = state[u.key];
      u.badge.hidden = st.badge === undefined;
      u.badge.textContent = st.badge !== undefined ? String(st.badge) : "";
      u.dot.hidden = !st.warn;
      u.summary.textContent = st.summary;
      u.tab.setAttribute("aria-label", [u.label, st.badge !== undefined ? st.badgeAria : "", st.warn ? "є попередження" : ""].filter(Boolean).join(", "));
    }
  }
}
