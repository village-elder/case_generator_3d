/**
 * src/ui/panel/handles.ts — крок «Ручки»: ручка на кришці (статична чи
 * складна), бічні ручки, отвори для рук у стінках.
 */
import {
  FOLD,
  FOLD_MARGIN,
  HAND_HEIGHT,
  HAND_OFFSET,
  HAND_WIDTH,
  HANDLE_HEIGHT,
  HANDLE_LENGTH,
  HANDLE_BAR,
  HANDLE_POST,
  HANDLE_RECESS,
  HANDLE_SCREWS,
  HANDLE_THICKNESS,
  HANDLE_TYPES,
  SIDE_HANDLE,
  SIDE_HANDLE_OFFSET,
  SIDE_HANDLE_REACH,
  SIDE_HANDLE_SCREWS,
  SIDE_HANDLE_POST,
  SIDE_HANDLE_THICKNESS,
  SIDE_HANDLE_WIDTH,
  LATCH_SIDE_LABEL,
  WALL_SIDES,
  type WallSide,
  type CaseParams,
  type HandleScrew,
  type HandleType,
  handleHardware,
  handleThickMin,
  isSlidingLid,
} from "../../model/schema.js";
import { foldChannel, formatMm, handleMinLength, handlePostOf, handWidthMax, sideHandleOffsetMax, sideHandleThickMin, sideHandleWallSpan, sideHandleWidthMax, sideHandleWidthMin, sideLegGrip, sideLegMin, staticHandleScrew, type Derived } from "../../model/params.js";
import { icons } from "../icons.js";
import { infoBox, labeled, note, pressed, renderInfo, renderWarns, setField, setSpec, syncChips, warnsBox, type ChipGroup, type InfoRows, type NumericField } from "./dom.js";
import { AddonCard, makeUi, type Addon, type PanelCtx } from "./ctx.js";

/** Ручка на кришці: статична (на шипах) чи складна (у ніші кришки, на штифтах). */
export class HandleAddon implements Addon {
  readonly card: AddonCard;
  private type: ChipGroup<HandleType>;
  private length: NumericField;
  private height: NumericField;
  /** Складна: заглиблення складеної ручки (разом із віссю й отворами). */
  private recess: NumericField;
  private thick: NumericField;
  private post: NumericField;
  private bar: NumericField;
  private screw: ChipGroup<HandleScrew>;
  private nut: ChipGroup<boolean>;
  private nutRow: HTMLElement;
  private info = infoBox();
  private warns = warnsBox("info");

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "handle", "Ручка", icons.handle(), (p, on) => (p.handle.enabled = on));
    this.length = ui.num("p-hl", "Ширина", HANDLE_LENGTH, (p, v) => (p.handle.length = v));
    this.height = ui.num("p-hh", "Виліт над кришкою", HANDLE_HEIGHT, (p, v) => (p.handle.height = v));
    this.type = ui.pick(HANDLE_TYPES, (v) => (v === "fixed" ? "Статична" : "Складна"), (p, v) => (p.handle.type = v));
    this.recess = ui.num("p-hrec", "Заглиблення в кришку", HANDLE_RECESS, (p, v) => (p.handle.recess = v));
    this.thick = ui.num("p-hthick", "Товщина", HANDLE_THICKNESS, (p, v) => (p.handle.thickness = v));
    this.post = ui.num("p-hpost", "Ширина ніжок", HANDLE_POST, (p, v) => (p.handle.post = v));
    this.bar = ui.num("p-hbar", "Ширина хвату", HANDLE_BAR, (p, v) => (p.handle.bar = v));
    this.screw = ui.pick(HANDLE_SCREWS, (v) => v, (p, v) => (p.handle.screw = v));
    this.nut = ui.nut((p, v) => (p.handle.nut = v));
    this.nutRow = labeled("Гайка", this.nut);
    this.card.body.append(
      labeled("Тип", this.type),
      this.length.root,
      this.height.root,
      this.thick.root,
      this.post.root,
      this.bar.root,
      this.recess.root,
      labeled("Гвинт", this.screw),
      this.nutRow,
      this.info,
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const h = p.handle;
    // Що реально будується: з висувною кришкою складна стає статичною.
    const sliding = isSlidingLid(p.lid.type);
    const fold = h.type === "fold" && !sliding;
    this.card.set(
      on,
      h.enabled ? `${fold ? "складна" : "статична"} · ${h.length} × ${h.height} мм` : fold ? "складна, ховається в кришку" : "статична, на кришці по центру",
    );
    syncChips(this.type, h.type);
    // Висувна кришка — тонка пластина, ніші під складну немає: вибір
    // зберігається (інша кришка поверне складну), але кнопка неактивна, а
    // якщо складну вибрано — попередження, що будується статична.
    for (const b of this.type.buttons) {
      const dis = sliding && b.value === "fold";
      b.el.disabled = dis;
      b.el.title = dis ? "Недоступно з висувною чи насувною кришкою: стеля затонка для ніші" : "";
    }
    this.recess.root.hidden = !fold;
    syncChips(this.screw, h.screw);
    syncChips(this.nut, h.nut);
    // Статична з M4 — не тонша за 10: гайка M4 у стійці ручки.
    const tMin = handleThickMin(fold ? "fold" : "fixed", h.screw);
    setField(this.thick, Math.max(h.thickness, tMin), tMin, HANDLE_THICKNESS.max, undefined, tMin > HANDLE_THICKNESS.min ? `${tMin} (мін. під гайку ${h.screw})` : undefined);
    setSpec(this.recess, h.recess, HANDLE_RECESS);
    const post = handlePostOf(h);
    const hMin = Math.min(handleMinLength(h.type, post), d.handleMax);
    // Ніжки: статичній з M4 — від 10 (гайка); хват — не більший за виліт − 5.
    const pMin = handlePostOf({ ...h, post: HANDLE_POST.min });
    setField(this.post, post, pMin, HANDLE_POST.max, undefined, pMin > HANDLE_POST.min ? `${pMin} (мін. під гайку ${h.screw})` : undefined);
    const barMax = Math.max(HANDLE_BAR.min, Math.min(HANDLE_BAR.max, (fold ? h.height + h.thickness / 2 : h.height) - 5));
    setField(this.bar, Math.min(h.bar, barMax), HANDLE_BAR.min, barMax);
    setField(this.length, h.length, hMin, d.handleMax, `${d.handleMax} (довжина − ${h.type === "fold" ? FOLD_MARGIN : 20})`);
    setSpec(this.height, h.height, HANDLE_HEIGHT);
    renderInfo(this.info, fold ? foldInfo(p, d) : staticInfo(p, d));
    const warns = [...d.warnings.handle];
    if (h.enabled && h.type === "fold" && sliding) {
      warns.unshift("Висувна чи насувна кришка — тонка стеля, ніші під складну ручку немає: будується статична. Оберіть іншу кришку, щоб повернути складну.");
    }
    renderWarns(this.warns, warns, "info");
  }
}

function foldInfo(p: CaseParams, d: Derived): InfoRows {
  const h = p.handle;
  const hw = handleHardware(h.screw);
  const c = foldChannel(p, d.floor);
  const channel = c.needed
    ? `є — для головки гвинта; без каналу: ${[c.minThickness <= HANDLE_THICKNESS.max ? `товщина від ${c.minThickness} мм` : "", `заглиблення від ${formatMm(c.minRecess)} мм`].filter(Boolean).join(" або ")}`
    : "не потрібен";
  return [
    ["Ніша в кришці", `глибина ${formatMm(h.recess + h.thickness + FOLD.gap)} мм (${h.recess ? `заглиблення ${formatMm(h.recess)} + ` : ""}товщина ${formatMm(h.thickness)} + ${formatMm(FOLD.gap)})`],
    ["Канал у стелі", channel],
    ["Вісь", "по центру кришки — кейс несеться без перекосу"],
    ["Кут відкидання", "0° / 90°, фіксація в обох"],
    ["Ніша", "за контуром ручки, заокруглена, 2 півкола під пальці"],
    ["Кріплення", `гвинт ${h.screw} × ${FOLD.screwLen} на кожну ногу: з-під острівця (шестигранник знизу, з боку центру) крізь ногу у вушко${h.nut ? " — у гайку в гнізді з торця вушка" : ""}`],
    ["Отвори", h.nut ? `Ø${formatMm(hw.hole)} наскрізь, у вушку — гніздо гайки` : `острівець і нога Ø${formatMm(hw.hole)}, вушко Ø${formatMm(hw.tap)} під різьбу`],
    ["Деталі", `ручка.stl + 2 гвинти ${h.screw} × ${FOLD.screwLen}${h.nut ? " + 2 гайки" : ""}`],
  ];
}

function staticInfo(p: CaseParams, d: Derived): InfoRows {
  const sc = staticHandleScrew(p, d.floor);
  return [
    ["Кріплення", `2 гвинти ${p.handle.screw} × ${sc.len} знизу кришки (${sc.csk ? "потайні" : "головка в бобишці"}) ${p.handle.nut ? `у гайки ${p.handle.screw} в стійках ручки` : "у різьбу в стійках ручки (нарізає сам)"}`],
    ["Деталь", p.handle.nut ? "ручка.stl — гайки вставити в гнізда знизу стійок перед встановленням" : "ручка.stl"],
  ];
}


/** Бічні ручки: окремі скоби на гвинтах, статичні чи складні. */
export class SideHandlesAddon implements Addon {
  readonly card: AddonCard;
  private type: ChipGroup<"fixed" | "fold">;
  private screw: ChipGroup<"M3" | "M4">;
  private nut: ChipGroup<boolean>;
  private nutRow: HTMLElement;
  /** Складні: вушка звичайні чи тонкі (як у завіс захищеного кейса). */
  private ears: ChipGroup<"wide" | "thin">;
  private earsRow: HTMLElement;
  private sides: ChipGroup<WallSide>;
  private width: NumericField;
  private reach: NumericField;
  private thick: NumericField;
  /** Ніжки й хват: поки не змінено — за типом (0 у параметрах). */
  private post: NumericField;
  private bar: NumericField;
  private offset: NumericField;
  private info = infoBox();
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "sideHandles", "Бічні ручки", icons.sideHandles(), (p, on) => (p.sideHandles.enabled = on));
    this.type = ui.pick(["fixed", "fold"] as const, (v) => (v === "fixed" ? "Статичні" : "Складні"), (p, v) => (p.sideHandles.type = v));
    this.screw = ui.pick(SIDE_HANDLE_SCREWS, (v) => v, (p, v) => (p.sideHandles.screw = v));
    this.nut = ui.nut((p, v) => (p.sideHandles.nut = v));
    this.nutRow = labeled("Гайка", this.nut);
    this.ears = ui.pick(["wide", "thin"] as const, (v) => (v === "wide" ? "Звичайні 7 мм" : "Тонкі 3 мм"), (p, v) => (p.sideHandles.ears = v));
    this.earsRow = labeled("Вушка на стінці", this.ears);
    // Сторони — можна кілька (хоч одна лишається), як у защіпок.
    this.sides = ui.pick(["front", "back", "left", "right"] as const, (v) => LATCH_SIDE_LABEL[v], (p, v) => {
      const next = { ...p.sideHandles.sides, [v]: !p.sideHandles.sides[v] };
      if (WALL_SIDES.some((sd) => next[sd])) p.sideHandles.sides = next;
    });
    this.width = ui.num("p-sh-w", "Ширина", SIDE_HANDLE_WIDTH, (p, v) => (p.sideHandles.width = v));
    this.reach = ui.num("p-sh-d", "Виліт від стінки", SIDE_HANDLE_REACH, (p, v) => (p.sideHandles.reach = v));
    this.thick = ui.num("p-sh-t", "Товщина", SIDE_HANDLE_THICKNESS, (p, v) => (p.sideHandles.thickness = v));
    this.post = ui.num("p-sh-post", "Ширина ніжок", SIDE_HANDLE_POST, (p, v) => (p.sideHandles.post = v));
    this.bar = ui.num("p-sh-bar", "Ширина хвату", HANDLE_BAR, (p, v) => (p.sideHandles.bar = v));
    this.offset = ui.num("p-sh-z", "Від верху корпусу", SIDE_HANDLE_OFFSET, (p, v) => (p.sideHandles.offset = v));
    this.card.body.append(
      labeled("Тип", this.type),
      this.earsRow,
      labeled("Сторони · можна кілька", this.sides),
      this.width.root,
      this.reach.root,
      this.thick.root,
      this.post.root,
      this.bar.root,
      this.offset.root,
      labeled("Гвинт", this.screw),
      this.nutRow,
      this.info,
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const sh = p.sideHandles;
    const sideNames = WALL_SIDES.filter((sd) => sh.sides[sd]).map((sd) => LATCH_SIDE_LABEL[sd].toLowerCase());
    this.card.set(on, sh.enabled ? `${sh.type === "fold" ? "складні" : "статичні"} · ${sideNames.join(", ")} · ${sh.width} × ${sh.reach} мм` : "окремі скоби на гвинтах, на стінках");
    syncChips(this.type, sh.type);
    syncChips(this.screw, sh.screw);
    syncChips(this.nut, sh.nut);
    syncChips(this.ears, sh.ears);
    this.earsRow.hidden = sh.type !== "fold";
    // Тонкі вушка складних — болт у різьбу в обох вушках, гайки немає.
    this.nutRow.hidden = sh.type === "fold" && sh.ears === "thin";
    for (const b of this.sides.buttons) pressed(b.el, sh.sides[b.value]);
    const span = sideHandleWallSpan(p, sh.sides);
    const wMin = sideHandleWidthMin(sh.type, span, sh.ears, sideLegGrip(sh).leg);
    setField(this.width, sh.width, wMin, sideHandleWidthMax(span), undefined, sh.type === "fold" ? `${wMin} (мін. для складних)` : undefined);
    // Складна: виліт розкладеної дужки (складена звисає вздовж стінки).
    this.reach.root.querySelector(".field-name")!.textContent = sh.type === "fold" ? "Виліт розкладеної дужки" : "Виліт від стінки";
    const rl = d.sideHandleReach;
    setField(this.reach, sh.reach, rl.min, rl.max, undefined, sh.type === "fold" ? `${rl.min} (мін. для дужки)` : undefined);
    // Статична: не тонша, ніж потрібно під утоплену головку гвинта.
    const tMin = sideHandleThickMin(sh.type, sh.screw);
    setField(this.thick, Math.max(sh.thickness, tMin), tMin, SIDE_HANDLE_THICKNESS.max, undefined, sh.type === "fixed" ? `${formatMm(tMin)} (мін. під головку ${sh.screw})` : undefined);
    // Ніжки й хват — поточні (задані чи за типом); статичній ніжка — під утоплену головку.
    const lg = sideLegGrip(sh);
    const lMin = sideLegMin(sh.type, sh.screw);
    const auto = (v: number, min: number) => (v ? undefined : `${formatMm(min)} · зараз — за типом`);
    setField(this.post, lg.leg, lMin, SIDE_HANDLE_POST.max, undefined, lMin > SIDE_HANDLE_POST.min ? `${lMin} (мін. під головку ${sh.screw})` : auto(sh.post, lMin));
    setField(this.bar, lg.grip, HANDLE_BAR.min, HANDLE_BAR.max, undefined, auto(sh.bar, HANDLE_BAR.min));
    setField(this.offset, sh.offset, SIDE_HANDLE_OFFSET.min, sideHandleOffsetMax(p.height));
    renderInfo(this.info, sideHandlesInfo(p, d));
    renderWarns(this.warns, on ? d.warnings.sideHandles : []);
  }
}

function sideHandlesInfo(p: CaseParams, d: Derived): InfoRows {
  const sh = p.sideHandles;
  const shd = d.sideHandles;
  if (!shd) return [];
  const n = shd.sides.length;
  const x = n > 1 ? ` × ${n}` : "";
  if (shd.fold)
    return [
      ["Як складається", "донизу, уздовж стінки; фіксатор у 0° і 90°"],
      ["Друк", `дужка${x} пласко; вушка — разом із корпусом`],
      shd.thin
        ? ["Вісь", `гвинт ${sh.screw} × ${shd.bolt} на кожну ногу: головка ззовні, у різьбу в обох вушках ${formatMm(shd.seg)} мм — як у завіс захищеного`]
        : ["Вісь", `гвинт ${sh.screw} × ${shd.bolt} ${shd.nutOn ? "+ гайка" : "у різьбу у вушку"} на кожну ногу, як у завіс`],
      ["Дужка", `${formatMm(shd.bail)} × ${formatMm(shd.arm)} мм, товщина ${formatMm(shd.T)}`],
      ["Габарит по довжині", `складені ${formatMm(d.outer.length)} мм · розкладені ${formatMm(d.outer.length + n * (shd.reach - shd.protrude))} мм`],
    ];
  return [
    ["Переріз хвату", `${formatMm(shd.height)} × ${formatMm(shd.grip)} мм, скоси по ребрах`],
    ["Друк", `окремо, бічна-ручка.stl${x}, верхом на столі`],
    ["Кріплення", `2 гвинти ${sh.screw} × ${shd.screwLength} на ручку, ${shd.nutOn ? "гайки в гніздах стінки з боку порожнини" : `у різьбу в стінці (бобишка під ніжкою)`}`],
    ["Отвори в стінці", `Ø${formatMm(shd.nutOn ? shd.hole : shd.tap)}${shd.nutOn ? "" : " під різьбу"}, крок ${formatMm(sh.width - shd.leg)} мм`],
    ["Габарит по довжині", `${formatMm(d.outer.length)} мм`],
  ];
}

/** Наскрізні отвори для рук у стінках. */
export class HandHolesAddon implements Addon {
  readonly card: AddonCard;
  private side: ChipGroup<"short" | "long">;
  private width: NumericField;
  private height: NumericField;
  private offset: NumericField;
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "handHoles", "Отвори для рук", icons.handHoles(), (p, on) => (p.handHoles.enabled = on));
    this.side = ui.pick(["short", "long"] as const, (v) => (v === "short" ? "Короткі" : "Довгі"), (p, v) => (p.handHoles.side = v));
    this.width = ui.num("p-hh-w", "Ширина", HAND_WIDTH, (p, v) => (p.handHoles.width = v));
    this.height = ui.num("p-hh-h", "Висота", HAND_HEIGHT, (p, v) => (p.handHoles.height = v));
    this.offset = ui.num("p-hh-o", "Від верху корпусу", HAND_OFFSET, (p, v) => (p.handHoles.offset = v));
    this.card.body.append(
      labeled("Сторони", this.side),
      this.width.root,
      this.height.root,
      this.offset.root,
      note("Овал із заокругленими краями по центру обох сторін; у посиленого кейса — потовщена рамка."),
      this.warns,
    );
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const hh = p.handHoles;
    this.card.set(on, hh.enabled ? `${hh.side === "short" ? "короткі" : "довгі"} сторони · ${hh.width} × ${hh.height} мм` : "наскрізні, для перенесення");
    syncChips(this.side, hh.side);
    setField(this.width, hh.width, HAND_WIDTH.min, handWidthMax(hh.side === "long" ? p.length : p.width, p.magnets.enabled ? p.magnets.diameter : 0));
    setSpec(this.height, hh.height, HAND_HEIGHT);
    setSpec(this.offset, hh.offset, HAND_OFFSET);
    renderWarns(this.warns, d.warnings.handHoles);
  }
}
