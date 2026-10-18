/**
 * src/ui/panel/details.ts — крок «Деталі»: магніти, виріз для доступу,
 * перфорація. Защіпки — у latch.ts.
 */
import { CUT_DEPTH, CUT_RADIUS, CUT_WIDTH, MAGNET_DIAMETERS, MAGNET_THICKNESSES, PERF_BRIDGE, PERF_MARGIN, PERF_PATTERNS, PERF_SIZE, type CaseParams, type PerfPattern } from "../../model/schema.js";
import { effectiveParams, formatMm, type Derived } from "../../model/params.js";
import { perfCount, perfLayout } from "../../model/perforation.js";
import { icons } from "../icons.js";
import { chips, labeled, note, pressed, renderWarns, setSpec, syncChips, warnsBox, type ChipGroup, type NumericField } from "./dom.js";
import { AddonCard, makeUi, type Addon, type PanelCtx } from "./ctx.js";

/** Відкриті гнізда під магніти в кутах корпусу й кришки. */
export class MagnetsAddon implements Addon {
  readonly card: AddonCard;
  private diameter: ChipGroup<number>;
  private thickness: ChipGroup<number>;
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "magnets", "Магніти", icons.magnet(), (p, on) => (p.magnets.enabled = on));
    this.diameter = ui.pick(MAGNET_DIAMETERS, (v) => `Ø${v}`, (p, v) => (p.magnets.diameter = v), false);
    this.thickness = ui.pick(MAGNET_THICKNESSES, (v) => `${v} мм`, (p, v) => (p.magnets.thickness = v), false);
    this.card.body.append(
      labeled("Діаметр", this.diameter),
      labeled("Товщина", this.thickness),
      note("Гнізда відкриті — магніти вклеюються після друку, по 4 у корпус і кришку."),
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const m = p.magnets;
    this.card.set(
      on,
      m.enabled ? `Ø${m.diameter} × ${m.thickness} мм · ${d.magnetZone && d.magnetZone.corners.length === 2 ? "2 кути спереду" : "4 кути"}` : "4 шт у кутах, тримають кришку",
    );
    syncChips(this.diameter, m.diameter);
    syncChips(this.thickness, m.thickness);
    renderWarns(this.warns, d.warnings.magnets);
  }
}

/** Виріз у верхній частині стінки — доступ до вмісту. */
export class CutoutAddon implements Addon {
  readonly card: AddonCard;
  private side: ChipGroup<"long" | "short">;
  private count: ChipGroup<1 | 2>;
  private width: NumericField;
  private depth: NumericField;
  private radius: NumericField;
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "cutout", "Виріз для доступу", icons.cutout(), (p, on) => (p.cutout.enabled = on));
    this.side = ui.pick(["long", "short"] as const, (v) => (v === "long" ? "Довгі" : "Короткі"), (p, v) => (p.cutout.side = v));
    this.count = ui.pick([1, 2] as const, (v) => (v === 1 ? "1 бік" : "2 протилежні"), (p, v) => (p.cutout.count = v));
    this.width = ui.num("p-cu-w", "Ширина", CUT_WIDTH, (p, v) => (p.cutout.width = v), { unit: "%" });
    this.depth = ui.num("p-cu-d", "Глибина від верху", CUT_DEPTH, (p, v) => (p.cutout.depth = v), { unit: "%" });
    this.radius = ui.num("p-cu-r", "Радіус кутів", CUT_RADIUS, (p, v) => (p.cutout.radius = v));
    this.card.body.append(labeled("Сторони", this.side), labeled("Кількість", this.count), this.width.root, this.depth.root, this.radius.root, this.warns);
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const cu = p.cutout;
    this.card.set(
      on,
      cu.enabled
        ? `${cu.count === 2 ? "обидві" : "одна"} ${cu.side === "long" ? "довгі" : "короткі"} · ${formatMm(d.cutout.width)} × ${formatMm(d.cutout.depth)} мм`
        : "відсутня частина стінки",
    );
    syncChips(this.side, cu.side);
    syncChips(this.count, cu.count);
    setSpec(this.width, cu.width, CUT_WIDTH);
    setSpec(this.depth, cu.depth, CUT_DEPTH);
    setSpec(this.radius, cu.radius, CUT_RADIUS);
    renderWarns(this.warns, d.warnings.cutout);
  }
}

type PerfWhere = "walls" | "floor" | "lid";

/** Вентиляційні отвори: візерунок і поверхні (кілька одночасно). */
export class PerforationAddon implements Addon {
  readonly card: AddonCard;
  private pattern: ChipGroup<PerfPattern>;
  private where: ChipGroup<PerfWhere>;
  private size: NumericField;
  private bridge: NumericField;
  private margin: NumericField;
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "perforation", "Перфорація", icons.perforation(), (p, on) => (p.perforation.enabled = on));
    this.pattern = ui.pick(PERF_PATTERNS, (v) => (v === "circle" ? "Кола" : v === "hex" ? "Шестикутн." : "Щілини"), (p, v) => (p.perforation.pattern = v));
    // «Де» — незалежні перемикачі (кілька одночасно).
    const label = { walls: "Стінки", floor: "Дно", lid: "Кришка" };
    this.where = chips(["walls", "floor", "lid"] as const, (k) => label[k], (k) => ctx.change((p) => (p.perforation[k] = !p.perforation[k])), true);
    this.size = ui.num("p-pf-s", "Розмір отвору", PERF_SIZE, (p, v) => (p.perforation.size = v));
    this.bridge = ui.num("p-pf-b", "Перемичка", PERF_BRIDGE, (p, v) => (p.perforation.bridge = v));
    this.margin = ui.num("p-pf-m", "Поля від країв", PERF_MARGIN, (p, v) => (p.perforation.margin = v));
    this.card.body.append(
      labeled("Візерунок", this.pattern),
      labeled("Де", this.where),
      this.size.root,
      this.bridge.root,
      this.margin.root,
      note("Отвори обходять ребра, фальц, виступи магнітів, кріплення, стійки, отвори для рук і виріз."),
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const pf = p.perforation;
    const count = on ? perfCount(perfLayout(effectiveParams(p), d)) : 0;
    this.card.set(on, pf.enabled ? `${count} отворів · ${formatMm(pf.size)} мм` : "отвори по корпусу й кришці");
    syncChips(this.pattern, pf.pattern);
    const noLid = p.lid.type === "none";
    for (const w of this.where.buttons) {
      const off = w.value === "lid" && noLid;
      pressed(w.el, pf[w.value] && !off);
      w.el.hidden = off;
    }
    setSpec(this.size, pf.size, PERF_SIZE);
    setSpec(this.bridge, pf.bridge, PERF_BRIDGE);
    setSpec(this.margin, pf.margin, PERF_MARGIN);
    renderWarns(this.warns, pf.enabled && count === 0 ? ["Жоден отвір не вміщається — зменште розмір, перемичку чи поля або оберіть інші поверхні."] : []);
  }
}
