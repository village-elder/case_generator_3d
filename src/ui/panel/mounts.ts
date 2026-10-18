/**
 * src/ui/panel/mounts.ts — крок «Монтаж»: зовнішні вушка, кріплення крізь
 * дно, стійки під плати (картка на кожну плату).
 */
import {
  BOARD_MAX,
  EAR,
  FLOOR_HOLE,
  FLOOR_SCREWS,
  FLOOR_SPAN,
  SCREW_COUNTS,
  SCREW_SIDE_COUNTS,
  SCREW_SIZES,
  SCREW_SPAN,
  STANDOFF_HEIGHT,
  STANDOFF_HOLE,
  STANDOFF_RIB_FROM,
  STANDOFF_SCREWS,
  STANDOFF_SPAN,
  WALL_SIDES,
  standoffDiameter,
  type Board,
  type CaseParams,
  type FloorScrew,
  type RangeSpec,
  type ScrewSideCount,
  type StandoffScrew,
  type WallSide,
} from "../../model/schema.js";
import { floorMountSpan, floorSpanLimits, formatMm, newBoard, standoffLimits, type Derived } from "../../model/params.js";
import { icons } from "../icons.js";
import { el, inlineRow, labeled, labeledWithNote, note, renderWarns, setField, syncChips, warnsBox, type ChipGroup, type NumericField } from "./dom.js";
import { AddonCard, makeUi, type Addon, type PanelCtx } from "./ctx.js";

/** Готові розкладки вушок; далі кожну сторону можна змінити окремо. */
type ScrewPreset = "short1" | "short2" | "long2" | "all1" | "all2";
type ScrewSides = Pick<CaseParams["screws"], WallSide>;
const sides = (l: ScrewSideCount, r: ScrewSideCount, b: ScrewSideCount, f: ScrewSideCount): ScrewSides => ({ left: l, right: r, back: b, front: f });
const SCREW_PRESETS: Record<ScrewPreset, { label: string; sides: ScrewSides }> = {
  short1: { label: "Короткі × 1", sides: sides(1, 1, 0, 0) },
  short2: { label: "Короткі × 2", sides: sides(2, 2, 0, 0) },
  long2: { label: "Довгі × 2", sides: sides(0, 0, 2, 2) },
  all1: { label: "Усі × 1", sides: sides(1, 1, 1, 1) },
  all2: { label: "Усі × 2", sides: sides(2, 2, 2, 2) },
};
/** Шаблон, якому відповідає поточна розкладка (або null — власна). */
function screwPreset(s: CaseParams["screws"]): ScrewPreset | null {
  return (Object.keys(SCREW_PRESETS) as ScrewPreset[]).find((k) => WALL_SIDES.every((sd) => SCREW_PRESETS[k].sides[sd] === s[sd])) ?? null;
}

/** Зовнішні вушка для монтажу до поверхні. */
export class ScrewsAddon implements Addon {
  readonly card: AddonCard;
  private size: ChipGroup<CaseParams["screws"]["size"]>;
  private hole: HTMLElement;
  private ear: NumericField;
  private preset: ChipGroup<ScrewPreset>;
  private sides = {} as Record<WallSide, ChipGroup<ScrewSideCount>>;
  private spanShort: NumericField;
  private spanLong: NumericField;
  private countersunk: ChipGroup<boolean>;
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "screws", "Зовнішні кріплення", icons.screw(), (p, on) => (p.screws.enabled = on));
    this.size = ui.pick(SCREW_SIZES, (v) => v, (p, v) => (p.screws.size = v));
    const size = labeledWithNote("Гвинт", this.size, " · отвір ");
    this.hole = size.note;
    this.ear = ui.num("p-ear", "Виліт вушка", EAR, (p, v) => (p.screws.ear = v));
    this.preset = ui.pick(Object.keys(SCREW_PRESETS) as ScrewPreset[], (v) => SCREW_PRESETS[v].label, (p, v) => Object.assign(p.screws, SCREW_PRESETS[v].sides), false);
    for (const side of WALL_SIDES) this.sides[side] = ui.pick(SCREW_SIDE_COUNTS, (v) => (v === 0 ? "—" : String(v)), (p, v) => (p.screws[side] = v), false);
    this.countersunk = ui.pick([false, true], (v) => (v ? "так" : "ні"), (p, v) => (p.screws.countersunk = v), false);
    // Відстань між осями двох вушок на одній стороні (як «Відстань X» у стійок).
    this.spanShort = ui.num("p-scr-span", "Між вушками на коротких", SCREW_SPAN, (p, v) => (p.screws.spanShort = v));
    this.spanLong = ui.num("p-scr-span-long", "Між вушками на довгих", SCREW_SPAN, (p, v) => (p.screws.spanLong = v));
    this.card.body.append(
      size.row,
      this.ear.root,
      labeled("Шаблон", this.preset),
      inlineRow("Ліва", this.sides.left),
      inlineRow("Права", this.sides.right),
      inlineRow("Задня", this.sides.back),
      inlineRow("Передня", this.sides.front),
      this.spanShort.root,
      this.spanLong.root,
      inlineRow("Потай", this.countersunk),
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const s = p.screws;
    this.card.set(on, s.enabled ? `${s.size} · ${WALL_SIDES.reduce((n, sd) => n + s[sd], 0)} шт · виліт ${s.ear} мм` : "вушка для монтажу до поверхні");
    syncChips(this.size, s.size);
    syncChips(this.preset, screwPreset(s));
    for (const side of WALL_SIDES) syncChips(this.sides[side], s[side]);
    this.spanShort.root.hidden = s.left !== 2 && s.right !== 2;
    setField(this.spanShort, s.spanShort, d.screwSpan.min, d.screwSpan.max);
    this.spanLong.root.hidden = s.back !== 2 && s.front !== 2;
    setField(this.spanLong, s.spanLong, d.screwSpanLong.min, d.screwSpanLong.max);
    syncChips(this.countersunk, s.countersunk);
    setField(this.ear, s.ear, d.earMin, EAR.max, undefined, `${d.earMin} (мін. для ${s.size})`);
    this.hole.textContent = `Ø${formatMm(d.screwHole)} мм`;
    renderWarns(this.warns, d.warnings.screws);
  }
}

/** Отвори в дні — кріплення до стіни зсередини. */
export class FloorMountsAddon implements Addon {
  readonly card: AddonCard;
  private screw: ChipGroup<FloorScrew>;
  private hole: HTMLElement;
  private head: ChipGroup<"csk" | "cyl">;
  private count: ChipGroup<2 | 4>;
  private x: NumericField;
  private y: NumericField;
  private span = el("p", "addon-note");
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "floorMounts", "Внутрішні кріплення", icons.floorMounts(), (p, on) => (p.floorMounts.enabled = on));
    this.screw = ui.pick(FLOOR_SCREWS, (v) => `${v} мм`, (p, v) => (p.floorMounts.screw = v));
    const screw = labeledWithNote("Шуруп", this.screw, " · отвір ");
    this.hole = screw.note;
    this.head = ui.pick(["csk", "cyl"] as const, (v) => (v === "csk" ? "Потай" : "Циліндрична"), (p, v) => (p.floorMounts.head = v));
    // Відстань між осями X × Y — як у стійок під плату.
    this.x = ui.num("p-fm-x", "Відстань X", FLOOR_SPAN, (p, v) => (p.floorMounts.spanX = v));
    this.y = ui.num("p-fm-y", "Відстань Y", FLOOR_SPAN, (p, v) => (p.floorMounts.spanY = v));
    this.count = ui.pick(SCREW_COUNTS, (v) => (v === 2 ? "2 по осі" : "4 у кутах"), (p, v) => (p.floorMounts.count = v), false);
    this.card.body.append(screw.row, labeled("Головка", this.head), inlineRow("Кількість", this.count), this.x.root, this.y.root, this.span, this.warns);
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const fm = p.floorMounts;
    this.card.set(on, fm.enabled ? `${fm.count} отв. · ${fm.screw} мм · ${fm.head === "csk" ? "потай" : "циліндр."}` : "отвори в дні — до стіни зсередини");
    syncChips(this.screw, fm.screw);
    syncChips(this.head, fm.head);
    syncChips(this.count, fm.count);
    const lim = floorSpanLimits(p.length, p.width, fm.screw, fm.head);
    setField(this.x, fm.spanX, lim.min, lim.spanX);
    setField(this.y, fm.spanY, lim.min, lim.spanY);
    this.y.root.hidden = fm.count !== 4;
    this.hole.textContent = `Ø${formatMm(FLOOR_HOLE[fm.screw])} мм`;
    this.span.textContent = `Розмітка на стіні, між осями: ${floorMountSpan(p)} мм.`;
    renderWarns(this.warns, d.warnings.floorMounts);
  }
}

/** Картка однієї плати на стійках. */
interface BoardUi {
  root: HTMLElement;
  toggle: HTMLButtonElement;
  sum: HTMLElement;
  body: HTMLElement;
  screw: ChipGroup<StandoffScrew>;
  hole: ChipGroup<"self" | "insert">;
  holeLabel: HTMLElement;
  count: ChipGroup<2 | 4>;
  height: NumericField;
  spanX: NumericField;
  spanY: NumericField;
  cx: NumericField;
  cy: NumericField;
  warns: HTMLElement;
}

/** Стійки під плату: 1…4 плати, у кожної — свій набір стійок (картка, що розгортається). */
export class StandoffsAddon implements Addon {
  readonly card: AddonCard;
  private list = el("div", "boards");
  private add = el("button", "btn btn-g board-add");
  private boards: BoardUi[] = [];
  /** Розгорнуті картки плат — лише стан інтерфейсу. */
  private open: boolean[] = [true];
  private warns = warnsBox();

  constructor(private ctx: PanelCtx) {
    this.card = new AddonCard(ctx, "standoffs", "Стійки під плату", icons.standoffs(), (p, on) => (p.standoffs.enabled = on));
    this.add.type = "button";
    this.add.addEventListener("click", () => {
      this.open = this.open.map(() => false).concat(true);
      ctx.change((p) => p.standoffs.boards.push(newBoard(p)));
    });
    this.card.body.append(
      this.list,
      this.add,
      note(
        `Кожна плата — свій набір стійок: гвинт, отвір, висота, розстановка й положення. Стійки від ${STANDOFF_RIB_FROM} мм заввишки — з 4 ребрами жорсткості. Сховайте кришку, щоб побачити стійки.`,
      ),
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const so = p.standoffs;
    const b0 = so.boards[0];
    this.card.set(
      on,
      !so.enabled
        ? "на дні — під плату чи пристрій"
        : so.boards.length === 1
          ? `${b0.count} шт · ${b0.size} · ${b0.spanX} × ${b0.spanY} мм`
          : `${so.boards.length} плати · ${[...new Set(so.boards.map((b) => b.size))].join(", ")}`,
    );
    this.syncBoards(p, d);
    // Загальні попередження — у картках плат; тут не дублюємо.
    renderWarns(this.warns, []);
  }

  /** Картки плат: перебудова лише коли змінилась кількість, далі — синхронізація значень. */
  private syncBoards(p: CaseParams, d: Derived): void {
    const boards = p.standoffs.boards;
    if (this.boards.length !== boards.length) {
      this.boards = boards.map((_, i) => this.buildBoard(i));
      this.list.replaceChildren(...this.boards.map((u) => u.root));
    }
    while (this.open.length < boards.length) this.open.push(false);
    this.open.length = boards.length;
    boards.forEach((b, i) => {
      const u = this.boards[i];
      const warns = d.boardWarnings[i] ?? [];
      const lim = standoffLimits(p.length, p.width, p.height, b);
      const centred = b.x === 0 && b.y === 0;
      u.sum.textContent = `${b.size} · ${b.spanX} × ${b.spanY} · h ${b.height} · ${b.count} шт · ${
        centred ? "по центру" : `${Math.round(p.length / 2 + b.x)}, ${Math.round(p.width / 2 + b.y)}`
      }`;
      u.root.classList.toggle("warn", warns.length > 0);
      u.body.hidden = !this.open[i];
      u.toggle.setAttribute("aria-expanded", String(this.open[i]));
      syncChips(u.screw, b.size);
      syncChips(u.hole, b.hole);
      syncChips(u.count, b.count);
      u.holeLabel.textContent = `Ø${formatMm(STANDOFF_HOLE[b.hole][b.size])} мм, стійка Ø${formatMm(standoffDiameter(b.size, b.hole))} мм`;
      setField(u.height, b.height, STANDOFF_HEIGHT.min, lim.height, `${lim.height} (висота − 5)`);
      setField(u.spanX, b.spanX, STANDOFF_SPAN.min, lim.spanX);
      setField(u.spanY, b.spanY, STANDOFF_SPAN.min, lim.spanY);
      // Центр — у мм від лівого заднього внутрішнього кута (як у макеті).
      setField(u.cx, Math.round(p.length / 2 + b.x), Math.round(p.length / 2 - lim.x), Math.round(p.length / 2 + lim.x));
      setField(u.cy, Math.round(p.width / 2 + b.y), Math.round(p.width / 2 - lim.y), Math.round(p.width / 2 + lim.y));
      renderWarns(u.warns, warns);
    });
    this.add.innerHTML = `${icons.plus()}Додати плату <span class="mono">${boards.length} / ${BOARD_MAX}</span>`;
    this.add.disabled = boards.length >= BOARD_MAX;
  }

  private buildBoard(i: number): BoardUi {
    const { ctx } = this;
    const ui = makeUi(ctx);
    const board = (p: CaseParams) => p.standoffs.boards[i];
    const root = el("div", "board");
    const head = el("div", "board-head");
    const toggle = el("button", "board-toggle");
    toggle.type = "button";
    toggle.setAttribute("aria-controls", `board-${i}`);
    const name = el("span", "board-name");
    name.textContent = `Плата ${i + 1}`;
    const sum = el("span", "board-sum mono");
    const text = el("span", "board-text");
    text.append(name, sum);
    toggle.append(text);
    toggle.insertAdjacentHTML("beforeend", `<span class="board-chev">${icons.chevron()}</span>`);
    toggle.addEventListener("click", () => {
      this.open[i] = !this.open[i];
      // Лише стан інтерфейсу — перемальовуємо картки без перебудови моделі.
      const last = ctx.last();
      if (last) this.syncBoards(last.p, last.d);
    });
    const del = el("button", "board-del");
    del.type = "button";
    del.setAttribute("aria-label", `Видалити плату ${i + 1}`);
    del.innerHTML = icons.trash();
    del.addEventListener("click", () => {
      this.open.splice(i, 1);
      ctx.change((p) => {
        // Остання плата: вимикаємо стійки, а плату лишаємо на потім.
        if (p.standoffs.boards.length === 1) p.standoffs.enabled = false;
        else p.standoffs.boards.splice(i, 1);
      });
    });
    head.append(toggle, del);
    const body = el("div", "board-body");
    body.id = `board-${i}`;
    const screw = ui.pick(STANDOFF_SCREWS, (v) => v, (p, v) => (board(p).size = v));
    const hole = ui.pick(["self", "insert"] as const, (v) => (v === "self" ? "Під саморіз" : "Термовставка"), (p, v) => (board(p).hole = v));
    const holeRow = labeledWithNote("Отвір", hole, " · ");
    const count = ui.pick(SCREW_COUNTS, (v) => (v === 2 ? "2 по діагоналі" : "4"), (p, v) => (board(p).count = v));
    const field = (key: string, label: string, spec: RangeSpec, set: (b: Board, v: number, p: CaseParams) => void) =>
      ui.num(`p-b${i}-${key}`, label, spec, (p, v) => set(board(p), v, p));
    const height = field("h", "Висота стійки", STANDOFF_HEIGHT, (b, v) => (b.height = v));
    const spanX = field("x", "Між осями X", STANDOFF_SPAN, (b, v) => (b.spanX = v));
    const spanY = field("y", "Між осями Y", STANDOFF_SPAN, (b, v) => (b.spanY = v));
    const cx = field("cx", "Центр плати X", { min: 0, max: 330, step: 1 }, (b, v, p) => (b.x = v - p.length / 2));
    const cy = field("cy", "Центр плати Y", { min: 0, max: 330, step: 1 }, (b, v, p) => (b.y = v - p.width / 2));
    const warns = warnsBox();
    body.append(labeled("Гвинт", screw), holeRow.row, labeled("Кількість стійок", count), height.root, spanX.root, spanY.root, cx.root, cy.root, warns);
    root.append(head, body);
    return { root, toggle, sum, body, screw, hole, holeLabel: holeRow.note, count, height, spanX, spanY, cx, cy, warns };
  }
}
