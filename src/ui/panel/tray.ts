/**
 * src/ui/panel/tray.ts — лоток (артборд 01c «L»): окрема картка з перемикачем
 * під блоком перегородок — місце над перегородками, своя сітка, поля, довідка.
 * Без перегородок лоток лежить на уступі по периметру стінок.
 */
import { DIVIDER_T, TRAY_DIV_HEIGHT, TRAY_FLOOR, TRAY_RIM, TRAY_WALL, type CaseParams } from "../../model/schema.js";
import { formatMm, type Derived } from "../../model/params.js";
import { dividerGrid, trayGridParams } from "../../model/dividers.js";
import { icons } from "../icons.js";
import { el, gridSummary, infoBox, labeled, miniPlan, renderInfo, renderWarns, setField, setSpec, syncChips, warnsBox, type ChipGroup, type InfoRows, type NumericField } from "./dom.js";
import { AddonCard, makeUi, type PanelCtx, type Section } from "./ctx.js";
import { editButton, gridHead } from "./dividers.js";

type Tier = CaseParams["tray"]["tiers"][number];

export class TraySection implements Section {
  readonly root: HTMLElement;
  private card: AddonCard;
  /** Лоток увімкнено на перегородках «на всю» — їх опущено автоматично (нотатка). */
  private auto = false;
  private spaceVal = el("span", "mono");
  private spaceLbl = Object.assign(el("span", "tray-space-lbl"), { textContent: "Місце над перегородками" });
  private barFill = el("div", "tray-bar-fill");
  private useText = el("span", "tray-use");
  private autoNote = el("div", "tray-auto");
  private head = gridHead("dv-mini-box tray-mini-box", 5);
  private floor: NumericField;
  private wall: NumericField;
  private rim: NumericField;
  private hMode: ChipGroup<boolean>;
  private scoop: ChipGroup<boolean>;
  private height: NumericField;
  private info = infoBox();
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    // Увімкнення на перегородках «на всю» — одразу опускає їх на 10 мм.
    this.card = new AddonCard(ctx, "tray", "Лоток на перегородках", icons.tray(), (p, on) => {
      p.tray.enabled = on;
      this.auto = on && p.dividers.type !== "none" && !p.dividers.manual && !p.dividers.low;
      if (this.auto) p.dividers.low = true;
    }, "addon tray-card");
    this.root = this.card.card;

    const space = el("div", "tray-space");
    const spaceHead = el("div", "tray-space-head");
    spaceHead.append(this.spaceLbl, this.spaceVal);
    const bar = el("div", "tray-bar");
    bar.append(this.barFill);
    space.append(spaceHead, bar, this.useText);
    this.autoNote.textContent = "Перегородки корпусу опущено на 10 мм, щоб звільнити місце під лоток.";

    const tier = (set: (t: Tier, v: number) => void) => (p: CaseParams, v: number) => set(p.tray.tiers[0], v);
    this.floor = ui.num("p-tray-floor", "Дно лотка", TRAY_FLOOR, tier((t, v) => (t.floor = v)));
    this.wall = ui.num("p-tray-wall", "Бортик лотка", TRAY_WALL, tier((t, v) => (t.wall = v)));
    this.rim = ui.num("p-tray-rim", "Висота бортика", TRAY_RIM, tier((t, v) => (t.rim = v)));
    this.hMode = ui.pick(
      [false, true] as const,
      (v) => (v ? "Вручну" : "До бортика"),
      (p, v) => {
        const t = p.tray.tiers[0];
        // «Вручну» стартує з поточної висоти, щоб модель не стрибнула.
        const tr = ctx.last()?.d.tray;
        if (v && !t.manual && tr) t.height = Math.max(TRAY_DIV_HEIGHT.min, Math.floor(tr.rim));
        t.manual = v;
      },
    );
    this.scoop = ui.yesNo((p, v) => (p.tray.tiers[0].scoop = v));
    this.height = ui.num("p-tray-dh", "Висота перегородок у лотку", TRAY_DIV_HEIGHT, tier((t, v) => (t.height = v)));
    this.card.body.append(
      space,
      this.autoNote,
      this.head.head,
      editButton("Редагувати сітку лотка", () => ctx.onEditGrid("tray")),
      this.floor.root,
      this.wall.root,
      this.rim.root,
      labeled("Висота перегородок у лотку", this.hMode),
      this.height.root,
      labeled("Скруглене дно комірок", this.scoop),
      this.info,
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived): void {
    const noDv = p.dividers.type === "none";
    const on = p.tray.enabled;
    const t = p.tray.tiers[0];
    this.spaceLbl.textContent = noDv ? "Місце в кейсі" : "Місце над перегородками";
    this.root.querySelector(".addon-title")!.textContent = noDv ? "Лоток" : "Лоток на перегородках";
    this.card.set(on, on && d.tray ? `${t.rows} × ${t.cols} · бортик ${formatMm(d.tray.rim)} мм` : "окрема деталь зі своєю сіткою");
    if (!on) {
      this.auto = false;
      return;
    }
    const sp = d.traySpace!;
    const tr = d.tray;
    const use = tr ? tr.floor + tr.rim : 0;
    this.spaceVal.textContent = `${formatMm(sp.space)} мм`;
    this.barFill.style.width = `${Math.round(Math.min(100, sp.space > 0 ? ((tr ? use : sp.need) / sp.space) * 100 : 0))}%`;
    this.barFill.classList.toggle("short", !tr);
    this.useText.textContent = tr
      ? `лоток займе ${formatMm(use)} мм: дно ${formatMm(tr.floor)} + бортик ${formatMm(tr.rim)}`
      : `не вистачає ${formatMm(Math.round((sp.need - sp.space) * 10) / 10)} мм для найнижчого лотка`;
    this.autoNote.hidden = !(this.auto && p.dividers.low && !p.dividers.manual);

    const inner = tr?.inner ?? { length: p.length, width: p.width };
    const grid = dividerGrid(trayGridParams(p, t, inner));
    miniPlan(this.head.path, grid.segments, inner.length, inner.width);
    this.head.summary.textContent = gridSummary(t.rows, t.cols, t.removed.length, grid.regions.length);
    this.head.cellMin.textContent = tr ? `найменша комірка ${Math.round(tr.cell.w)} × ${Math.round(tr.cell.h)} мм` : "";

    const rimMax = Math.max(TRAY_RIM.min, Math.floor(sp.space - t.floor));
    setSpec(this.floor, t.floor, TRAY_FLOOR);
    setSpec(this.wall, t.wall, TRAY_WALL);
    setField(this.rim, Math.min(t.rim, rimMax), TRAY_RIM.min, rimMax, `${rimMax} (до краю корпусу)`);
    syncChips(this.hMode, t.manual);
    syncChips(this.scoop, t.scoop);
    this.height.root.hidden = !t.manual;
    const hMax = Math.max(TRAY_DIV_HEIGHT.min, Math.floor(tr?.rim ?? t.rim));
    setField(this.height, Math.min(t.height, hMax), TRAY_DIV_HEIGHT.min, hMax, `${hMax} (бортик)`);

    const rows = trayInfo(p, d);
    this.info.hidden = rows.length === 0;
    renderInfo(this.info, rows);
    renderWarns(this.warns, d.warnings.tray);
  }
}

function trayInfo(p: CaseParams, d: Derived): InfoRows {
  const tr = d.tray;
  if (!tr) return [];
  const lidDup = p.dividers.lid && !!d.dividers?.lid;
  const rows: InfoRows = [
    ["Внутрішній розмір", `${formatMm(tr.inner.length)} × ${formatMm(tr.inner.width)} мм`],
    ...(lidDup ? ([["Сітка в кришці", "сітка лотка, до верху бортика, зазор 0,5"]] as InfoRows) : []),
    ["Перегородки", `вбудовані, ${formatMm(DIVIDER_T)} мм`],
    ["Контур", "порожнина − 0,5 мм, скруглені кути"],
    [
      "Лежить на",
      tr.ledge
        ? `уступі 45° по периметру стінок, ${formatMm(tr.ledge.z - d.floor)} мм від дна; верх — урівень із краєм`
        : `верху перегородок, ${formatMm(d.dividers!.height)} мм від дна`,
    ],
    ["Деталь", "лоток.stl"],
  ];
  if (p.magnets.enabled && d.magnetZone && tr.top > d.magnetZone.low) rows.push(["Кути", "вирізи під стійки магнітів — кутові комірки менші"]);
  return rows;
}
