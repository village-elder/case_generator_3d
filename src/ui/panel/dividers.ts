/**
 * src/ui/panel/dividers.ts — крок «Сітка», блок перегородок (артборд 01c):
 * тип, мініатюра й підсумок сітки, висота, параметри типу, довідка.
 * Сам редактор сітки — над прев'ю (grid-editor.ts).
 */
import { BIN_CORNERS, BIN_GAP, BIN_RIDGE, DIVIDER_HEIGHT, DIVIDER_T, DIVIDER_TYPES, isSlidingLid, type BinCorner, type CaseParams, type DividerType } from "../../model/schema.js";
import { formatMm, type Derived } from "../../model/params.js";
import { activeRemoved, dividerGrid, pieces } from "../../model/dividers.js";
import { icons } from "../icons.js";
import {
  cardStrip,
  el,
  esc,
  gridSummary,
  infoBox,
  labeled,
  miniPlan,
  miniSvg,
  note,
  renderInfo,
  renderWarns,
  section,
  setField,
  syncChips,
  syncRadio,
  warnsBox,
  type ChipGroup,
  type InfoRows,
  type NumericField,
} from "./dom.js";
import { makeUi, type PanelCtx, type Section } from "./ctx.js";

/** Підсумок сітки поряд із мініатюрою (спільне з лотком). */
export function gridHead(boxCls: string, rx: number) {
  const head = el("div", "dv-head");
  const { svg, path } = miniSvg(rx, boxCls);
  const text = el("div", "dv-head-text");
  const summary = el("span", "mono dv-summary");
  const cellMin = el("span", "dv-cellmin");
  text.append(summary, cellMin);
  head.append(svg, text);
  return { head, path, summary, cellMin };
}

/** Кнопка «Редагувати сітку» — відкриває редактор над прев'ю. */
export function editButton(label: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", "btn btn-dark dv-edit");
  b.type = "button";
  b.innerHTML = `${icons.grid()}${label}`;
  b.addEventListener("click", onClick);
  return b;
}

export class DividersSection implements Section {
  readonly root = section("Тип перегородок");
  private cards: { value: DividerType; el: HTMLButtonElement }[];
  private box = el("div", "lid-box");
  private head = gridHead("dv-mini-box", 3);
  private low: ChipGroup<"full" | "low" | "manual">;
  private height: NumericField;
  private scoop: ChipGroup<boolean>;
  private scoopRow: HTMLElement;
  /** Вкладиші в кутах зі стійками магнітів: обійти стійку чи дійти до кута з вирізом. */
  private corner: ChipGroup<BinCorner>;
  private cornerRow: HTMLElement;
  private cornerNote = note("");
  /** Сітка ребер на дні, по якій виставляються вкладиші. */
  private grid: ChipGroup<boolean>;
  private gridRow: HTMLElement;
  /** Сітка окремою деталлю (пластина на дні) замість ребер корпусу. */
  private mat: ChipGroup<boolean>;
  private matRow: HTMLElement;
  /** Ті самі лінії стінками в кришці — вміст не пересипається між комірками. */
  private lid: ChipGroup<boolean>;
  private lidRow: HTMLElement;
  private info = infoBox();
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    const strip = cardStrip(
      "lid-strip",
      "Тип перегородок",
      "lcard dv",
      DIVIDER_TYPES,
      (t) => `<span class="dv-label">${esc(t.label)}</span><span class="dv-sub">${esc(t.sub)}</span>`,
      (id) => ctx.change((p) => (p.dividers.type = id)),
    );
    this.cards = strip.cards;
    this.low = ui.pick(
      ["full", "low", "manual"] as const,
      (v) => (v === "full" ? "На всю" : v === "low" ? "−10 мм" : "Вручну"),
      (p, v) => {
        // «Вручну» стартує з поточної висоти, щоб модель не стрибнула.
        const dv = ctx.last()?.d.dividers;
        if (v === "manual" && !p.dividers.manual && dv) p.dividers.height = Math.round(dv.height);
        p.dividers.manual = v === "manual";
        p.dividers.low = v === "low";
      },
    );
    this.height = ui.num("p-dv-h", "Висота над дном", DIVIDER_HEIGHT, (p, v) => (p.dividers.height = v));
    this.scoop = ui.yesNo((p, v) => (p.dividers.scoop = v));
    this.scoopRow = labeled("Скруглене дно комірок", this.scoop);
    this.corner = ui.pick(BIN_CORNERS, (v) => (v === "around" ? "Обхід стійки" : "До стінки з вирізом"), (p, v) => (p.dividers.binCorner = v));
    this.cornerRow = labeled("Кутові вкладиші біля магнітів", this.corner);
    this.grid = ui.yesNo((p, v) => (p.dividers.binGrid = v));
    this.gridRow = labeled("Сітка на дні корпусу", this.grid);
    this.mat = ui.pick([false, true] as const, (v) => (v ? "Окремою деталлю" : "Частина корпусу"), (p, v) => (p.dividers.binMat = v));
    this.matRow = labeled("Друк сітки", this.mat);
    this.lid = ui.yesNo((p, v) => (p.dividers.lid = v));
    this.lidRow = labeled("Дублювати в кришці", this.lid);
    this.box.append(
      this.head.head,
      editButton("Редагувати сітку", () => ctx.onEditGrid("case")),
      labeled("Висота перегородок", this.low),
      this.height.root,
      this.scoopRow,
      this.gridRow,
      this.matRow,
      this.lidRow,
      this.cornerRow,
      this.cornerNote,
      this.info,
      this.warns,
    );
    this.root.append(strip.root, this.box);
  }

  sync(p: CaseParams, d: Derived): void {
    const dv = p.dividers;
    syncRadio(this.cards, dv.type);
    this.box.hidden = dv.type === "none";
    if (dv.type === "none" || !d.dividers) return;
    const grid = dividerGrid(p);
    miniPlan(this.head.path, grid.segments, p.length, p.width);
    this.head.summary.textContent = gridSummary(dv.rows, dv.cols, activeRemoved(p).length, grid.regions.length);
    this.head.cellMin.textContent = `найменша комірка ${Math.round(d.dividers.cell.w)} × ${Math.round(d.dividers.cell.h)} мм`;
    syncChips(this.low, dv.manual ? "manual" : dv.low ? "low" : "full");
    this.height.root.hidden = !dv.manual;
    setField(this.height, Math.round(d.dividers.height), DIVIDER_HEIGHT.min, Math.max(DIVIDER_HEIGHT.min, d.dividers.maxHeight), `${d.dividers.maxHeight} (до краю)`);
    syncChips(this.scoop, dv.scoop);
    this.scoopRow.hidden = !(dv.type === "fixed" || dv.type === "bins");
    this.gridRow.hidden = dv.type !== "bins";
    syncChips(this.grid, dv.binGrid);
    this.matRow.hidden = dv.type !== "bins" || !dv.binGrid;
    syncChips(this.mat, dv.binMat);
    // Стінки в кришці — лише для накладної й на завісах (висувна й насувна — ковзають, штабель — без кришки).
    this.lidRow.hidden = isSlidingLid(p.lid.type) || p.lid.type === "none";
    syncChips(this.lid, dv.lid);
    // Лише коли вкладиші справді дістають до консолей магнітів.
    const mz = d.magnetZone;
    const cornerOn = dv.type === "bins" && !!mz && d.dividers.top > mz.low;
    this.cornerRow.hidden = !cornerOn;
    this.cornerNote.hidden = !cornerOn;
    syncChips(this.corner, dv.binCorner);
    this.cornerNote.textContent =
      dv.binCorner === "around"
        ? "Стінка кутового вкладиша огинає стійку магніту на всю висоту — вкладиші ставляться в будь-якому порядку."
        : "Вкладиш доходить до кута, під консоллю — виріз. Кутові ставте першими: опустіть ближче до центру й засуньте в кут під стійку, далі — решту.";
    renderInfo(this.info, dividersInfo(p, d, grid.regions.length));
    renderWarns(this.warns, d.warnings.dividers);
  }
}

/** Довідка про обраний тип перегородок. */
function dividersInfo(p: CaseParams, d: Derived, cells: number): InfoRows {
  const dv = p.dividers;
  const info: InfoRows = [
    ["Товщина", `${formatMm(dv.type === "bins" ? 1.2 : DIVIDER_T)} мм`],
    ["Висота", `${formatMm(d.dividers!.height)} мм${p.lid.type === "sliding" ? " (нижче паза)" : ""}`],
  ];
  if (dv.type === "fixed") info.push(["Деталі", "одне ціле з корпусом"]);
  if (dv.type === "bins") info.push(["Вкладиші", `${cells} шт, зазор 0,5 мм`]);
  if (dv.type === "bins" && dv.binGrid)
    info.push(
      dv.binMat
        ? ["Сітка на дні", `окремо, сітка-дна.stl: решітка з ребер ${formatMm(BIN_RIDGE)} мм і рамки під фаскою вкладишів, без підкладки`]
        : ["Сітка на дні", `ребра ${formatMm(BIN_RIDGE)} мм, фаска 45° на вкладишах`],
    );
  if (dv.type === "removable") {
    info.push(
      ["Паз у дні", `1,6 + зазор 0,3 мм, глибина ${formatMm(d.dividers!.floorSlot)} мм`],
      ["Пази на стінках і перегородках", "напрямні 1,2 × 1,5 мм, відкриті згори"],
    );
    // Шматки за довжиною (від вузла до вузла, як у макеті): A: 119 мм × 1 · B: 38 мм × 3.
    const byLen = new Map<number, number>();
    for (const pc of pieces(p)) {
      const len = Math.round((pc.b - pc.a) * (pc.v ? p.width / dv.rows : p.length / dv.cols));
      byLen.set(len, (byLen.get(len) ?? 0) + 1);
    }
    const txt = [...byLen.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([len, n], i) => `${String.fromCharCode(65 + i)}: ${len} мм × ${n}`)
      .join(" · ");
    info.push(["Деталі", txt || "—"]);
  }
  if (dv.type === "grid") {
    const gap = 2 * BIN_GAP;
    const parts = [
      dv.rows > 1 ? `довгі ${Math.round(p.length - gap)} мм × ${dv.rows - 1}` : "",
      dv.cols > 1 ? `короткі ${Math.round(p.width - gap)} мм × ${dv.cols - 1}` : "",
    ].filter(Boolean);
    info.push(["Планки", parts.join(" · ") || "—"], ["Прорізи «в замок»", "на ½ висоти, зазор 0,3 мм"]);
  }
  return info;
}
