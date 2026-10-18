/**
 * src/ui/panel/base.ts — крок «Основа»: тип кейса з ребрами жорсткості,
 * внутрішні розміри, товщина стінок і дна.
 */
import { DIMS, FLOOR, RIB_COUNT, RIB_OFFSET, RIB_PITCH, VARIANTS, WALL, type CaseParams, type CaseType } from "../../model/schema.js";
import { ribRows, variantSummary, type Derived } from "../../model/params.js";
import { el, labeled, note, section, setSpec, syncChips, syncRadio, type ChipGroup, type NumericField } from "./dom.js";
import { makeUi, type PanelCtx, type Section } from "./ctx.js";

type RibSide = "long" | "short";
type RibKey = "count" | "pitch" | "offset";

/** Тип кейса; ребра (посилений і захищений) — авто або вручну для кожної сторони. */
export class CaseTypeSection implements Section {
  readonly root = section("Тип кейса");
  private seg: { value: CaseType; el: HTMLButtonElement }[] = [];
  private desc = el("p", "type-desc mono");
  private ribsBox = el("div", "lid-params");
  private ribsRows = el("div", "lid-params");
  private ribsManual: ChipGroup<boolean>;
  private ribs: Record<RibSide, Record<RibKey, NumericField>>;

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    const group = el("div", "seg-group");
    group.setAttribute("role", "radiogroup");
    group.setAttribute("aria-label", "Тип кейса");
    for (const v of Object.values(VARIANTS)) {
      const b = el("button", "seg") as HTMLButtonElement;
      b.type = "button";
      b.setAttribute("role", "radio");
      b.textContent = v.label;
      // Зміна типу скидає товщини до значень цього типу.
      b.addEventListener("click", () =>
        ctx.change((p) => {
          if (p.type === v.id) return;
          p.type = v.id;
          p.wall = v.wall;
          p.floor = v.floor;
          // Ребра в різних типів рахуються по-різному — назад на авто.
          p.ribs.manual = false;
          // Захищений — із защіпкою з гачком, як у кейса-валізи.
          if (v.band) p.latch.style = "clip";
        }),
      );
      group.append(b);
      this.seg.push({ value: v.id, el: b });
    }
    this.ribsManual = ui.pick(
      [false, true] as const,
      (v) => (v ? "Вручну" : "Авто"),
      (p, v) => {
        // На «Вручну» — стартуємо з поточного автоматичного розміщення.
        const last = ctx.last();
        if (v && !p.ribs.manual && last) {
          const rows = ribRows(p, last.d.wall);
          p.ribs.long = { ...rows.long, pitch: Math.round(rows.long.pitch), offset: Math.round(rows.long.offset) };
          p.ribs.short = { ...rows.short, pitch: Math.round(rows.short.pitch), offset: Math.round(rows.short.offset) };
        }
        p.ribs.manual = v;
      },
    );
    const side = (s: RibSide) => {
      const f = (key: RibKey, label: string, spec: typeof RIB_COUNT) =>
        ui.num(`p-ribs-${s}-${key}`, label, spec, (p, v) => (p.ribs[s][key] = v), { unit: key === "count" ? "шт" : undefined });
      return { count: f("count", "Кількість", RIB_COUNT), pitch: f("pitch", "Крок між ребрами", RIB_PITCH), offset: f("offset", "Від кута до першого", RIB_OFFSET) };
    };
    this.ribs = { long: side("long"), short: side("short") };
    for (const [s, title] of [["long", "По довжині (передня й задня стінки)"], ["short", "По ширині (бокові стінки)"]] as const) {
      const h = el("span", "lid-info-title mono");
      h.textContent = title;
      const fs = this.ribs[s];
      this.ribsRows.append(h, fs.count.root, fs.pitch.root, fs.offset.root);
    }
    this.ribsBox.append(labeled("Ребра жорсткості", this.ribsManual), this.ribsRows);
    this.root.append(group, this.desc, this.ribsBox);
  }

  sync(p: CaseParams, d: Derived): void {
    syncRadio(this.seg, p.type);
    this.desc.textContent = variantSummary(d.variant);
    this.ribsBox.hidden = d.variant.ribs === "none";
    syncChips(this.ribsManual, p.ribs.manual);
    this.ribsRows.hidden = !p.ribs.manual;
    for (const s of ["long", "short"] as const) {
      const r = p.ribs[s];
      const fs = this.ribs[s];
      setSpec(fs.count, r.count, RIB_COUNT);
      setSpec(fs.pitch, r.pitch, RIB_PITCH);
      setSpec(fs.offset, r.offset, RIB_OFFSET);
      // Крок потрібен лише від 3 ребер (з 2 — по одному від кута).
      fs.pitch.root.hidden = r.count < 3;
    }
  }
}

/** Внутрішні розміри. */
export class DimensionsSection implements Section {
  readonly root = section("Розміри", "внутрішні, мм");
  private fields: NumericField[];

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.root.classList.add("dims");
    this.fields = DIMS.map((spec) => ui.num(`p-${spec.key}`, spec.label, spec, (p, v) => (p[spec.key] = v), { compact: false }));
    this.root.append(...this.fields.map((f) => f.root));
  }

  sync(p: CaseParams): void {
    DIMS.forEach((spec, i) => setSpec(this.fields[i], p[spec.key], spec));
  }
}

/** Товщина стінок і дна. */
export class WallsSection implements Section {
  readonly root = section("Стінки", "товщина, мм");
  private wall: NumericField;
  private floor: NumericField;

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.root.classList.add("dims");
    this.wall = ui.num("p-wall", "Стінки", WALL, (p, v) => (p.wall = v), { compact: false });
    this.floor = ui.num("p-floor", "Дно", FLOOR, (p, v) => (p.floor = v), { compact: false });
    this.root.append(
      this.wall.root,
      this.floor.root,
      note("Дно — основа, на якій стоять стінки; така сама товщина в стелі кришки. Типові значення залежать від типу кейса."),
    );
  }

  sync(p: CaseParams): void {
    setSpec(this.wall, p.wall, WALL);
    setSpec(this.floor, p.floor, FLOOR);
  }
}
