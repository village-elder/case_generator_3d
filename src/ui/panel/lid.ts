/**
 * src/ui/panel/lid.ts — крок «Кришка» (артборд 01b): стрічка карток типів
 * і параметри обраного типу, довідка й попередження.
 */
import {
  CAP,
  HINGE_AXLE,
  HINGE_BOLTS,
  HINGE_COUNTS,
  HINGE_HARDWARE,
  HINGE_PITCH,
  HINGE_PRINT_GAPS,
  HINGE_STOP,
  HINGE_WIDTH,
  LID_HEIGHT,
  LID_TYPES,
  OVERLAP_GAPS,
  OVERLAP_LIP,
  SLIDE_DEPTHS,
  SLIDE_GAPS,
  SLIDE_THICKNESS,
  STACK_GAPS,
  STACK_LIP,
  VARIANTS,
  isHinged,
  type CaseParams,
  type HingeBolt,
  type LidType,
} from "../../model/schema.js";
import { formatMm, type Derived } from "../../model/params.js";
import { icons } from "../icons.js";
import { cardStrip, el, esc, infoBox, labeled, renderInfo, renderWarns, section, setField, setSpec, syncChips, syncRadio, warnsBox, type ChipGroup, type InfoRows, type NumericField } from "./dom.js";
import { makeUi, type PanelCtx, type Section } from "./ctx.js";

const mm = (v: number) => `${formatMm(v)} мм`;

export class LidSection implements Section {
  readonly root = section("Тип кришки");
  private cards: { value: LidType; el: HTMLButtonElement }[];
  private stack = el("div", "lid-params");
  private stackLip: NumericField;
  private stackGap: ChipGroup<number>;
  /** Висувна: товщина, паз, зазор, фіксатор, виїмка під палець. */
  private slide = el("div", "lid-params");
  private slideT: ChipGroup<number>;
  private slideD: ChipGroup<number>;
  private slideG: ChipGroup<number>;
  private slideDetent: ChipGroup<boolean>;
  private slideFinger: ChipGroup<boolean>;
  /** Насувна: зазор напрямної, фіксатор, рифлення під палець. */
  private cap = el("div", "lid-params");
  private capGap: ChipGroup<number>;
  private capDetent: ChipGroup<boolean>;
  private capGrip: ChipGroup<boolean>;
  /** Завіси: болт-вісь (з болтами) або Ø осі й зазор (друковані), ширина завіси. */
  private hinge = el("div", "lid-params");
  private hingeBolt: ChipGroup<HingeBolt>;
  private hingeBoltRow: HTMLElement;
  private hingeNut: ChipGroup<boolean>;
  private hingeNutRow: HTMLElement;
  private hingeWidth: NumericField;
  /** Завіси з болтами: кількість і відстань між осями (рівномірно / задати). */
  private hingeCountRow: HTMLElement;
  private hingeCount: ChipGroup<number>;
  private hingeLimit = el("span", "addon-note");
  private hingePitchRow = el("div", "latch-gap");
  private hingePitchMode: ChipGroup<"auto" | "manual">;
  private hingePitch: NumericField;
  private hingeAxle: NumericField;
  private hingeGap: ChipGroup<number>;
  private hingeGapRow: HTMLElement;
  /** Висота кришки (накладна, завіси): авто або вручну; фальц накладної — теж. */
  private heightBox = el("div", "lid-params");
  private heightAuto: ChipGroup<boolean>;
  private height: NumericField;
  private lipBox = el("div", "lid-params");
  private lipAuto: ChipGroup<boolean>;
  private lip: NumericField;
  private lipGap: ChipGroup<number>;
  private info = infoBox();
  private note = el("p", "addon-note");
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    const strip = cardStrip("lid-strip", "Тип кришки", "lcard", LID_TYPES, (l) => `<span class="li">${icons.lid[l.id]()}</span><span>${esc(l.label)}</span>`, (id) =>
      ctx.change((p) => (p.lid.type = id)),
    );
    this.cards = strip.cards;

    this.stackGap = ui.pick(STACK_GAPS, mm, (p, v) => (p.lid.stackGap = v));
    this.stackLip = ui.num("p-stack-lip", "Бортик зверху", STACK_LIP, (p, v) => (p.lid.stackLip = v));
    this.stack.append(this.stackLip.root, labeled("Зазор виїмки в дні", this.stackGap));

    this.slideT = ui.pick(SLIDE_THICKNESS, mm, (p, v) => (p.lid.slideThickness = v));
    this.slideD = ui.pick(SLIDE_DEPTHS, mm, (p, v) => (p.lid.slideDepth = v));
    this.slideG = ui.pick(SLIDE_GAPS, mm, (p, v) => (p.lid.slideGap = v));
    this.slideDetent = ui.yesNo((p, v) => (p.lid.slideDetent = v));
    this.slideFinger = ui.yesNo((p, v) => (p.lid.slideFinger = v));
    this.slide.append(
      labeled("Товщина кришки", this.slideT),
      labeled("Глибина паза", this.slideD),
      labeled("Зазор", this.slideG),
      labeled("Фіксатор у закритому положенні", this.slideDetent),
      labeled("Виїмка під палець", this.slideFinger),
    );

    this.capGap = ui.pick(SLIDE_GAPS, mm, (p, v) => (p.lid.slideGap = v));
    this.capDetent = ui.yesNo((p, v) => (p.lid.slideDetent = v));
    this.capGrip = ui.yesNo((p, v) => (p.lid.slideFinger = v));
    this.cap.append(
      labeled("Зазор напрямної", this.capGap),
      labeled("Фіксатор у закритому положенні", this.capDetent),
      labeled("Рифлення під палець", this.capGrip),
    );

    this.hingeBolt = ui.pick(HINGE_BOLTS, (v) => v, (p, v) => (p.lid.hingeBolt = v));
    this.hingeWidth = ui.num("p-hinge-w", "Ширина завіси", HINGE_WIDTH, (p, v) => (p.lid.hingeWidth = v));
    this.hingeAxle = ui.num("p-hinge-axle", "Ø осі", HINGE_AXLE, (p, v) => (p.lid.hingeAxle = v));
    this.hingeGap = ui.pick(HINGE_PRINT_GAPS, mm, (p, v) => (p.lid.hingeGap = v));
    this.hingeNut = ui.nut((p, v) => (p.lid.hingeNut = v));
    this.hingeBoltRow = labeled("Гвинт-вісь", this.hingeBolt);
    this.hingeNutRow = labeled("Гайка", this.hingeNut);
    this.hingeGapRow = labeled("Зазор", this.hingeGap);
    this.hingeCount = ui.pick(HINGE_COUNTS, (v) => `${v} шт`, (p, v) => (p.lid.hingeCount = v));
    this.hingeCountRow = labeled("Кількість завіс", this.hingeCount);
    this.hingeCountRow.append(this.hingeLimit);
    // На «Задати» — стартуємо з поточної фактичної відстані, щоб модель не стрибнула.
    this.hingePitchMode = ui.pick(["auto", "manual"] as const, (v) => (v === "auto" ? "Рівномірно" : "Задати"), (p, v) => {
      p.lid.hingePitch = v === "auto" ? 0 : Math.round(ctx.last()?.d.hinge?.pitch || 40);
    });
    this.hingePitch = ui.num("p-hinge-pitch", "Між осями", HINGE_PITCH, (p, v) => (p.lid.hingePitch = Math.max(1, v)), { compact: false });
    this.hingePitchRow.append(this.hingePitchMode.root, this.hingePitch.root);
    this.hinge.append(this.hingeBoltRow, this.hingeNutRow, this.hingeWidth.root, this.hingeCountRow, labeled("Відстань між завісами", { root: this.hingePitchRow }), this.hingeAxle.root, this.hingeGapRow);

    // На «Вручну» — стартуємо з поточного автоматичного значення, щоб модель не стрибнула.
    this.heightAuto = ui.auto((p, v) => {
      const last = ctx.last();
      if (!v && p.lid.heightAuto && last) p.lid.height = Math.round(last.d.lidHeight);
      p.lid.heightAuto = v;
    });
    this.height = ui.num("p-lid-h", "Висота кришки", LID_HEIGHT, (p, v) => (p.lid.height = v));
    this.heightBox.append(labeled("Висота кришки", this.heightAuto), this.height.root);
    this.lipAuto = ui.auto((p, v) => {
      const last = ctx.last();
      if (!v && p.lid.lipAuto && last) p.lid.lip = Math.round(last.d.lipHeight);
      p.lid.lipAuto = v;
    });
    this.lip = ui.num("p-lid-lip", "Фальц (бортик зверху)", OVERLAP_LIP, (p, v) => (p.lid.lip = v));
    this.lipGap = ui.pick(OVERLAP_GAPS, mm, (p, v) => (p.lid.lipGap = v));
    this.lipBox.append(labeled("Фальц (бортик зверху)", this.lipAuto), this.lip.root, labeled("Зазор фальцу", this.lipGap));

    const box = el("div", "lid-box");
    box.append(this.stack, this.slide, this.cap, this.hinge, this.heightBox, this.lipBox, this.info, this.note, this.warns);
    this.root.append(strip.root, box);
  }

  sync(p: CaseParams, d: Derived): void {
    const lid = p.lid;
    syncRadio(this.cards, lid.type);
    const noLid = lid.type === "none";
    const sliding = lid.type === "sliding";
    const hinged = isHinged(lid.type);
    const printed = lid.type === "hingePrinted";
    const overlap = lid.type === "overlap";
    this.stack.hidden = !noLid;
    this.slide.hidden = !sliding;
    this.cap.hidden = lid.type !== "slideCap";
    this.hinge.hidden = !hinged;

    this.heightBox.hidden = !(overlap || hinged);
    syncChips(this.heightAuto, lid.heightAuto);
    this.height.root.hidden = lid.heightAuto;
    setField(this.height, lid.heightAuto ? d.lidHeight : Math.max(lid.height, d.lidRange.min), d.lidRange.min, d.lidRange.max, undefined, `${d.lidRange.min} (мінімум)`);
    this.lipBox.hidden = !overlap;
    syncChips(this.lipAuto, lid.lipAuto);
    this.lip.root.hidden = lid.lipAuto;
    setSpec(this.lip, lid.lip, OVERLAP_LIP);
    syncChips(this.lipGap, lid.lipGap);

    this.hingeBoltRow.hidden = printed;
    this.hingeAxle.root.hidden = !printed;
    this.hingeGapRow.hidden = !printed;
    setSpec(this.hingeAxle, lid.hingeAxle, HINGE_AXLE);
    syncChips(this.hingeGap, lid.hingeGap);
    syncChips(this.hingeBolt, lid.hingeBolt);
    syncChips(this.hingeNut, lid.hingeNut);
    // Захищений: завіси з вушок ребер — без гайки й без заданої ширини.
    const finHinge = VARIANTS[p.type].band;
    this.hingeNutRow.hidden = printed || finHinge;
    this.hingeWidth.root.hidden = finHinge && !printed;
    setSpec(this.hingeWidth, lid.hingeWidth, HINGE_WIDTH);
    // Кількість і відстань — лише завіси з болтами (кнопки понад «вміщається» — неактивні).
    const h = d.hinge;
    this.hingeCountRow.hidden = printed || !h;
    const pitchBox = this.hingePitchRow.parentElement!;
    pitchBox.hidden = printed || !h || h.xs.length < 2;
    if (h && !printed) {
      for (const b of this.hingeCount.buttons) b.el.disabled = b.value > h.fit;
      syncChips(this.hingeCount, h.xs.length);
      this.hingeLimit.textContent = h.fit < HINGE_COUNTS[HINGE_COUNTS.length - 1] ? `більше ${h.fit} не вміщається` : "";
      this.hingeLimit.hidden = !this.hingeLimit.textContent;
      const manual = lid.hingePitch > 0;
      syncChips(this.hingePitchMode, manual ? "manual" : "auto");
      this.hingePitch.root.hidden = !manual;
      if (h.xs.length >= 2) setField(this.hingePitch, h.pitch, 1, HINGE_PITCH.max);
    }

    syncChips(this.slideT, lid.slideThickness);
    syncChips(this.slideD, lid.slideDepth);
    syncChips(this.slideG, lid.slideGap);
    syncChips(this.slideDetent, lid.slideDetent);
    syncChips(this.slideFinger, lid.slideFinger);
    syncChips(this.capGap, lid.slideGap);
    syncChips(this.capDetent, lid.slideDetent);
    syncChips(this.capGrip, lid.slideFinger);
    setSpec(this.stackLip, lid.stackLip, STACK_LIP);
    syncChips(this.stackGap, lid.stackGap);

    renderInfo(this.info, lidInfo(p, d));
    this.note.textContent = LID_TYPES.find((l) => l.id === lid.type)!.note;
    renderWarns(this.warns, d.warnings.lid);
  }
}

/** Довідка про обраний тип кришки. */
function lidInfo(p: CaseParams, d: Derived): InfoRows {
  const type = p.lid.type;
  const parts = type === "none" ? "лише корпус" : p.handle.enabled ? "корпус, кришка, ручка" : "корпус, кришка";
  if (type === "hingePrinted" && d.hinge)
    return [
      ["Завіс", `${d.hinge.xs.length}, задня довга сторона`],
      ["Частини завіс", "одне ціле з корпусом і кришкою"],
      ["Кут відкриття", `упор на ${HINGE_STOP}°`],
      ["Защіпнути", "кришку на ~100° натиснути вниз"],
      ["Деталі STL", parts],
    ];
  if (isHinged(type) && d.hinge)
    return [
      ["Завіс", `${d.hinge.xs.length}, задня довга сторона`],
      ["Отвір / гайка", `Ø${formatMm(HINGE_HARDWARE[p.lid.hingeBolt].hole)} + шестигр. гніздо`],
      ["Довжина гвинта", `${p.lid.hingeBolt} × ${d.hinge.boltLength} мм`],
      ["Деталі STL", parts],
    ];
  if (type === "sliding")
    return [
      ["Висувається", "з короткої сторони"],
      ["Стінка з пазом", `${formatMm(d.wall)} мм (авто, ≥ 3)`],
      ...(d.lidHeight > p.lid.slideThickness ? ([["Товщина кришки", `${formatMm(d.lidHeight)} мм (під гнізда магнітів)`]] as InfoRows) : []),
      ["Деталі STL", parts],
    ];
  if (type === "slideCap")
    return [
      ["Висувається", "вперед, по напрямній; ззаду — упор"],
      ["Напрямна", `гребінь ${formatMm(CAP.tongue)} мм зовні стінок, паз у спідниці ${formatMm(CAP.skirt)} мм`],
      ["Стінка", `${formatMm(d.wall)} мм; під спідницею — ${formatMm(d.wall - CAP.skirt - p.lid.slideGap)} мм`],
      ["Спідниця", `${formatMm(d.lidHeight - d.floor)} мм заввишки, з трьох боків`],
      ["Деталі STL", parts],
    ];
  if (type === "none")
    return [
      ["Бортик / виїмка", "бортик зверху, виїмка в дні"],
      ["Ставиться на", "такий самий кейс"],
      ["Деталі STL", parts],
    ];
  return [
    ["Висота кришки", `${formatMm(d.lidHeight)} мм`],
    ["Фальц / зазор", `${formatMm(d.lipHeight)} / ${formatMm(d.joinGap)} мм`],
    ["Стінка фальцу", `${formatMm(d.lipThickness)} мм`],
    ["Деталі STL", parts],
  ];
}
