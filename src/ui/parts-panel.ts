/**
 * src/ui/parts-panel.ts — «Видимість деталей» у кутку прев'ю (макет 03):
 * показати/сховати окремі деталі — корпус, кришку, ручку, кріплення (з магнітами), защіпку.
 * Частини деталей (вушка кріплення — частина корпусу) тут не перемикаються.
 * Також: рознести кришку, рознести всі деталі шарами, показати все. Стан — лише вигляд, в URL не пишеться.
 * Понад 6 деталей — групами (Основа, Сітка, Ручки, Замикання, Кріплення), що
 * згортаються, з «оком» на всю групу. На телефоні той самий стан показує
 * режим шторки «Видимість» (завжди групами).
 */
import { hasBinMat, pieces } from "../model/dividers.js";
import { isHinged, isSlidingLid, WALL_SIDES, type CaseParams } from "../model/schema.js";
import { VIEW_COLORS, type ViewPart, type ViewState } from "../preview.js";
import { icons } from "./icons.js";

type Group = "base" | "grid" | "hnd" | "lock" | "mount";
const GROUPS: readonly [Group, string][] = [
  ["base", "Основа"],
  ["grid", "Сітка"],
  ["hnd", "Ручки"],
  ["lock", "Замикання"],
  ["mount", "Кріплення"],
];
const GROUP_OF: Record<ViewPart, Group> = {
  body: "base",
  lid: "base",
  tray: "base",
  bins: "grid",
  binMat: "grid",
  strips: "grid",
  pieces: "grid",
  handle: "hnd",
  sideHandles: "hnd",
  latch: "lock",
  magnets: "mount",
  hardware: "mount",
};
/** Скільки деталей ще показувати одним списком (макет 03). */
const FLAT_MAX = 6;

interface PartDef {
  view: ViewPart;
  label: string;
  /** Деталь існує лише разом з іншою видимою деталлю. */
  needs?: "body" | "lid";
}

function defaultViewState(): ViewState {
  return { visible: { body: true, lid: true, handle: true, magnets: true, hardware: true, latch: true, sideHandles: true, bins: true, strips: true, pieces: true, tray: true, binMat: true }, lift: false, explode: false };
}

export class PartsPanel {
  private state = defaultViewState();
  private params: CaseParams | null = null;

  /** Розгорнуті групи (спільні для десктопа й телефона). */
  private open: Record<Group, boolean> = { base: true, grid: false, hnd: false, lock: false, mount: false };

  constructor(
    private root: HTMLElement,
    private empty: HTMLElement,
    private onChange: (v: ViewState) => void,
    /** Телефон: список у режимі шторки «Видимість» і підсумок для смужки «Сховано N». */
    private mobile?: { list: HTMLElement; onSummary: (hidden: number, total: number) => void },
  ) {
    const onClick = (e: Event) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!btn || btn.disabled) return;
      const part = btn.dataset.part as ViewPart | undefined;
      const group = btn.dataset.group as Group | undefined;
      if (part) this.state.visible[part] = !this.state.visible[part];
      else if (group && btn.dataset.groupAction === "open") this.open[group] = !this.open[group];
      else if (group && btn.dataset.groupAction === "vis") {
        const items = this.defs().filter((d) => GROUP_OF[d.view] === group);
        const anyOn = items.some((d) => this.state.visible[d.view]);
        for (const d of items) this.state.visible[d.view] = !anyOn;
      } else if (btn.dataset.action === "lift") this.toggleLift();
      else if (btn.dataset.action === "explode") {
        this.state.explode = !this.state.explode;
        if (this.state.explode) this.state.lift = false;
      } else if (btn.dataset.action === "all") this.state = defaultViewState();
      this.commit();
    };
    root.addEventListener("click", onClick);
    mobile?.list.addEventListener("click", onClick);
    empty.querySelector("button")!.addEventListener("click", () => this.showAll());
  }

  /** Показати все (смужка «Сховано N» на телефоні, порожня сцена). */
  showAll(): void {
    this.state = defaultViewState();
    this.commit();
  }

  /** Рознести / відкрити / висунути кришку. */
  toggleLift(): void {
    this.state.lift = !this.state.lift;
    if (this.state.lift) this.state.explode = false;
  }

  /** Те саме з меню телефона: перемикає й перемальовує. */
  lift(): void {
    this.toggleLift();
    this.commit();
  }

  /** Перебудовує список під увімкнені додаткові елементи. */
  sync(p: CaseParams): void {
    this.params = p;
    this.render();
  }

  private defs(): PartDef[] {
    const p = this.params;
    const list: PartDef[] = [{ view: "body", label: "Корпус" }];
    if (p?.lid.type !== "none") list.push({ view: "lid", label: "Кришка" });
    if (p?.handle.enabled) list.push({ view: "handle", label: "Ручка", needs: "lid" });
    // Покупне — гвинти, болти, гайки, термовставки й магніти — одним пунктом.
    if (p && hasHardware(p)) list.push({ view: "hardware", label: "Кріплення" });
    if (p?.dividers.type === "bins") list.push({ view: "bins", label: "Вкладиші" });
    if (p && hasBinMat(p)) list.push({ view: "binMat", label: "Сітка на дні" });
    if (p?.dividers.type === "grid" && (p.dividers.rows > 1 || p.dividers.cols > 1)) list.push({ view: "strips", label: "Планки" });
    if (p?.dividers.type === "removable" && pieces(p).length) list.push({ view: "pieces", label: "Перегородки" });
    if (p?.tray.enabled) list.push({ view: "tray", label: "Лоток" });
    if (p?.latch.enabled) list.push({ view: "latch", label: Math.max(p.latch.perLong, p.latch.perShort) > 1 || WALL_SIDES.filter((sd) => p.latch.sides[sd]).length > 1 ? "Защіпки" : "Защіпка", needs: "body" });
    if (p?.sideHandles.enabled) list.push({ view: "sideHandles", label: WALL_SIDES.filter((sd) => p.sideHandles.sides[sd]).length > 1 ? "Бічні ручки" : "Бічна ручка", needs: "body" });
    return list;
  }

  private commit(): void {
    this.render();
    this.onChange(this.state);
  }

  /** Рядки списку: одним списком чи групами (заголовок групи — згорнути й «око» на всю групу). */
  private rowsHtml(grouped: boolean): string {
    const v = this.state.visible;
    const defs = this.defs();
    const row = (d: PartDef, inGroup: boolean) => {
      const dis = !!d.needs && !v[d.needs];
      const on = v[d.view] && !dis;
      const color = `#${VIEW_COLORS[d.view].toString(16).padStart(6, "0")}`;
      return `<button type="button" class="part${on ? "" : " off"}${inGroup ? " part-in" : ""}" data-part="${d.view}" aria-pressed="${on}"${dis ? " disabled" : ""}>
        <span class="part-dot" style="background:${color}"></span><span class="part-label">${d.label}</span>${on ? icons.eye() : icons.eyeOff()}</button>`;
    };
    if (!grouped) return defs.map((d) => row(d, false)).join("");
    return GROUPS.map(([g, label]) => {
      const items = defs.filter((d) => GROUP_OF[d.view] === g);
      if (!items.length) return "";
      const nv = items.filter((d) => v[d.view]).length;
      const open = this.open[g];
      return `<div class="part-group">
        <button type="button" class="part part-gh${nv ? "" : " off"}" data-group="${g}" data-group-action="open" aria-expanded="${open}">
          ${open ? icons.chevron(14) : icons.chevronRight(14)}<span class="part-label">${label}</span><span class="part-count mono">${nv}/${items.length}</span></button>
        <button type="button" class="part part-geye${nv ? "" : " off"}" data-group="${g}" data-group-action="vis" aria-label="${nv ? "Сховати" : "Показати"} групу ${label}">${nv ? icons.eye() : icons.eyeOff()}</button>
      </div>${open ? items.map((d) => row(d, true)).join("") : ""}`;
    }).join("");
  }

  private render(): void {
    const v = this.state.visible;
    const defs = this.defs();
    const rows = this.rowsHtml(defs.length > FLAT_MAX);
    const hasLid = this.params?.lid.type !== "none";
    const liftDis = !(v.body && v.lid) || !hasLid;
    const liftOn = this.state.lift && !liftDis;
    const html = `<div class="parts-title mono">Видимість деталей</div><div class="vlist">${rows}</div>
      <div class="parts-sep"></div>
      <button type="button" class="part${liftOn ? " on" : ""}" data-action="lift" aria-pressed="${liftOn}"${liftDis ? " disabled" : ""}>${icons.lift()}<span class="part-label">${this.params && isSlidingLid(this.params.lid.type) ? "Висунути кришку" : this.params && isHinged(this.params.lid.type) ? "Відкрити кришку" : "Рознести кришку"}</span></button>
      <button type="button" class="part${this.state.explode ? " on" : ""}" data-action="explode" aria-pressed="${this.state.explode}">${icons.explode()}<span class="part-label">Рознести деталі</span></button>
      <button type="button" class="part" data-action="all">${icons.reset()}<span class="part-label">Показати все</span></button>`;
    paint(this.root, html);
    if (this.mobile) {
      paint(this.mobile.list, this.rowsHtml(true));
      this.mobile.onSummary(defs.filter((d) => !v[d.view]).length, defs.length);
    }
    const dvt = this.params?.dividers.type;
    this.empty.hidden = v.body || (v.lid && hasLid) || (v.bins && dvt === "bins") || (v.strips && dvt === "grid") || (v.pieces && dvt === "removable") || (v.tray && !!this.params?.tray.enabled) || (v.binMat && !!this.params && hasBinMat(this.params));
  }
}

/** Перемальовує, зберігаючи фокус клавіатури на тій самій кнопці. */
function paint(host: HTMLElement, html: string): void {
  const a = document.activeElement instanceof HTMLElement && host.contains(document.activeElement) ? document.activeElement : null;
  const key = a ? (a.dataset.part ?? a.dataset.action ?? (a.dataset.group ? `${a.dataset.group}:${a.dataset.groupAction}` : undefined)) : undefined;
  host.innerHTML = html;
  if (!key) return;
  const [g, ga] = key.split(":");
  const sel = ga ? `[data-group="${g}"][data-group-action="${ga}"]` : `[data-part="${key}"],[data-action="${key}"]`;
  host.querySelector<HTMLElement>(sel)?.focus();
}

/** Чи є в моделі покупне кріплення, яке показує прев'ю. */
function hasHardware(p: CaseParams): boolean {
  const lid = p.lid.type !== "none";
  return (
    p.magnets.enabled ||
    p.lid.type === "hingeBolt" ||
    (lid && (p.latch.enabled || p.handle.enabled)) ||
    p.sideHandles.enabled ||
    (p.standoffs.enabled && p.standoffs.boards.some((b) => b.hole === "insert"))
  );
}
