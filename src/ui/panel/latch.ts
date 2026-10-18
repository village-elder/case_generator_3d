/**
 * src/ui/panel/latch.ts — защіпки (артборд 03): тип-картки, сторони (можна
 * кілька), кількість і відстань окремо для довгих і коротких сторін.
 */
import { LATCH_CLIP_MAX, LATCH_GAP, LATCH_PER, LATCH_SCREWS, LATCH_SIDE_LABEL, LATCH_TYPES, LATCH_WIDTH, WALL_SIDES, isHinged, type CaseParams, type LatchScrew, type LatchStyle, type WallSide } from "../../model/schema.js";
import { formatMm, isLongSide, type Derived } from "../../model/params.js";
import { icons } from "../icons.js";
import { cardStrip, el, esc, infoBox, labeled, pressed, renderInfo, renderWarns, setField, setSpec, syncChips, syncRadio, warnsBox, type ChipGroup, type InfoRows, type NumericField } from "./dom.js";
import { AddonCard, makeUi, type Addon, type PanelCtx } from "./ctx.js";

/** Кількість на сторону — окремо довгі (перед, зад) і короткі (ліво, право). */
interface LatchGroup {
  long: boolean;
  root: HTMLElement;
  sub: HTMLElement;
  chips: ChipGroup<number>;
  limit: HTMLElement;
  gapRow: HTMLElement;
  gapMode: ChipGroup<"auto" | "manual">;
  gap: NumericField;
}

const lower = (sd: WallSide) => LATCH_SIDE_LABEL[sd].toLowerCase();

export class LatchAddon implements Addon {
  readonly card: AddonCard;
  private types: { value: LatchStyle; el: HTMLButtonElement }[];
  private sides: ChipGroup<WallSide>;
  private groups: LatchGroup[];
  private total = el("span", "mono latch-total");
  private screw: ChipGroup<LatchScrew>;
  private screwRow: HTMLElement;
  private nut: ChipGroup<boolean>;
  private nutRow: HTMLElement;
  private width: NumericField;
  private info = infoBox();
  private warns = warnsBox();

  constructor(ctx: PanelCtx) {
    const ui = makeUi(ctx);
    this.card = new AddonCard(ctx, "latch", "Защіпки", icons.latch(), (p, on) => (p.latch.enabled = on));
    // Тип: картки; є «Відкидна» й «З гачком», решта — на наступні версії.
    const strip = cardStrip(
      "lid-strip latch-types",
      "Тип защіпки",
      "lcard",
      LATCH_TYPES,
      (t) => `<span>${esc(t.label)}</span><span class="lsub">${esc(t.sub)}</span>`,
      (id) => ctx.change((p) => (p.latch.style = id as LatchStyle)),
    );
    this.types = strip.cards as { value: LatchStyle; el: HTMLButtonElement }[];
    // Сторони — можна кілька (хоч одна лишається); ззаду при завісах — недоступно.
    this.sides = ui.pick(["front", "back", "left", "right"] as const, (v) => LATCH_SIDE_LABEL[v], (p, v) => {
      const next = { ...p.latch.sides, [v]: !p.latch.sides[v] };
      if (WALL_SIDES.some((sd) => next[sd] && !(isHinged(p.lid.type) && sd === "back"))) p.latch.sides = next;
    });
    const per = el("div", "labeled latch-per");
    const perLabel = el("span", "field-label");
    perLabel.textContent = "Кількість на сторону";
    per.append(perLabel);
    this.groups = [true, false].map((long) => {
      const g = this.group(ctx, long);
      per.append(g.root);
      return g;
    });
    per.append(this.total);
    this.screw = ui.pick(LATCH_SCREWS, (v) => v, (p, v) => (p.latch.screw = v));
    this.screwRow = labeled("Гвинт-вісь", this.screw);
    this.nut = ui.nut((p, v) => (p.latch.nut = v));
    this.nutRow = labeled("Гайка", this.nut);
    this.width = ui.num("p-la-w", "Ширина", LATCH_WIDTH, (p, v) => (p.latch.width = v), { compact: false });
    this.card.body.append(
      labeled("Тип", strip),
      labeled("Сторони · можна кілька", this.sides),
      per,
      this.screwRow,
      this.nutRow,
      this.width.root,
      this.info,
      this.warns,
    );
  }

  /** Група сторін: кількість і відстань між осями сусідніх (від 2 шт) — рівномірно чи задана. */
  private group(ctx: PanelCtx, long: boolean): LatchGroup {
    const ui = makeUi(ctx);
    const root = el("div", "latch-group");
    const head = el("div", "latch-group-head");
    const title = el("span", "latch-group-title");
    title.textContent = long ? "Перед і зад" : "Ліво і право";
    const name = title.textContent.toLowerCase();
    const sub = el("span", "latch-group-sub");
    head.append(title, sub);
    const count = ui.pick(LATCH_PER, (v) => `${v} шт`, (p, v) => (long ? (p.latch.perLong = v) : (p.latch.perShort = v)));
    count.root.setAttribute("role", "group");
    count.root.setAttribute("aria-label", `Кількість: ${name}`);
    const limit = el("span", "addon-note");
    const key = long ? "gapLong" : "gapShort";
    const gapRow = el("div", "latch-gap");
    const gapMode = ui.pick(["auto", "manual"] as const, (v) => (v === "auto" ? "Рівномірно" : "Задати"), (p, v) => {
      const q = ctx.last()?.d.latch?.sides.find((x) => isLongSide(x.side) === long);
      p.latch[key] = v === "auto" ? 0 : Math.round(q?.gap || 40);
    });
    gapMode.root.setAttribute("role", "group");
    gapMode.root.setAttribute("aria-label", `Відстань між защіпками: ${name}`);
    const gap = ui.num(`p-la-gap-${long ? "l" : "s"}`, "Між осями", LATCH_GAP, (p, v) => (p.latch[key] = Math.max(1, v)), { compact: false });
    gapRow.append(gapMode.root, gap.root);
    root.append(head, count.root, limit, gapRow);
    return { long, root, sub, chips: count, limit, gapRow, gapMode, gap };
  }

  sync(p: CaseParams, d: Derived, on: boolean): void {
    const lap = p.latch;
    const la = d.latch;
    const typeName = lap.style === "clip" ? "з гачком" : "відкидна";
    const sideNames = (la ? la.sides.map((q) => q.side) : WALL_SIDES.filter((sd) => lap.sides[sd])).map(lower);
    this.card.set(on, lap.enabled && la ? `${typeName} · ${la.count} шт · ${sideNames.join(", ")}` : "тримають кришку закритою");
    syncRadio(this.types, lap.style);
    const hinged = isHinged(p.lid.type);
    for (const b of this.sides.buttons) {
      const dis = hinged && b.value === "back";
      b.el.disabled = dis;
      b.el.title = dis ? "Ззаду — завіси" : "";
      pressed(b.el, !dis && lap.sides[b.value]);
    }
    for (const g of this.groups) {
      const qs = la ? la.sides.filter((q) => isLongSide(q.side) === g.long) : [];
      g.root.hidden = qs.length === 0;
      if (!qs.length) continue;
      g.sub.textContent = qs.map((q) => lower(q.side)).join(" + ");
      const { fit, n } = qs[0];
      for (const b of g.chips.buttons) b.el.disabled = b.value > fit;
      syncChips(g.chips, n);
      g.limit.textContent = fit < 3 ? `більше ${fit} не вміщається при ширині ${formatMm(la!.fin ? Math.min(lap.width, LATCH_CLIP_MAX) : lap.width)} мм` : "";
      g.limit.hidden = fit >= 3;
      // Відстань — від 2 шт; поле — лише «Задати», показує фактичну (після обмеження).
      g.gapRow.hidden = n < 2;
      const manual = (g.long ? lap.gapLong : lap.gapShort) > 0;
      syncChips(g.gapMode, manual ? "manual" : "auto");
      g.gap.root.hidden = !manual;
      if (n >= 2) setField(g.gap, qs[0].gap, 1, LATCH_GAP.max);
    }
    this.total.textContent = la ? `Усього ${la.count} шт: ${la.sides.map((q) => `${lower(q.side)} ${q.n}`).join(", ")}` : "";
    syncChips(this.screw, lap.screw);
    syncChips(this.nut, lap.nut);
    setSpec(this.width, lap.width, LATCH_WIDTH);
    // З гачком: гвинти фіксовані (M3 у різьбу).
    this.screwRow.hidden = this.nutRow.hidden = lap.style === "clip";
    renderInfo(this.info, latchInfo(p, d));
    renderWarns(this.warns, on ? d.warnings.latch : []);
  }
}

function latchInfo(p: CaseParams, d: Derived): InfoRows {
  const la = d.latch;
  if (!la) return [];
  const many = la.count > 1 ? `${la.count} шт, ` : "";
  return la.fin
    ? [
        ["Друк", `окремо, ${many}боком на столі`],
        ["Вісь", "M3, у вушках на кришці"],
        ["Зачіп", "гачок клацає на гвинт у вушках корпусу"],
        ["Гвинти", `2 × M3 × ${la.screwLength} на защіпку, у різьбу`],
      ]
    : [
        ["Друк", `окремо, ${many}на боці`],
        ["Вісь", `${p.latch.screw} × ${la.screwLength}, у вушках на корпусі`],
        ["Гвинт", p.latch.nut ? "у гайку" : "у різьбу в дальньому вушку"],
        ["Зачіп", "виступ на кришці"],
      ];
}
