/**
 * src/ui/panel.ts — панель параметрів. DOM будується один раз зі схеми
 * (schema.ts), далі sync() лише оновлює значення, межі й видимість —
 * щоб не збивати фокус і перетягування повзунка.
 *
 * Розділи й додаткові елементи — у src/ui/panel/: кожен будує свій DOM і
 * синхронізує його; тут — лише складання кроків і спільний стан.
 */
import type { CaseParams } from "../model/schema.js";
import { lidCompat, type Derived } from "../model/params.js";
import { type AddonKey, type Addon, type GridMode, type PanelCtx, type ParamsPatch, type Section } from "./panel/ctx.js";
import { CaseTypeSection, DimensionsSection, WallsSection } from "./panel/base.js";
import { LidSection } from "./panel/lid.js";
import { DividersSection } from "./panel/dividers.js";
import { TraySection } from "./panel/tray.js";
import { BomSection } from "./panel/bom.js";
import { FloorMountsAddon, ScrewsAddon, StandoffsAddon } from "./panel/mounts.js";
import { HandHolesAddon, HandleAddon, SideHandlesAddon } from "./panel/handles.js";
import { CutoutAddon, MagnetsAddon, PerforationAddon } from "./panel/details.js";
import { LatchAddon } from "./panel/latch.js";
import { Tabs, type TabBlock } from "./panel/tabs.js";

export type { GridMode, ParamsPatch };

/** Елементи, що залежать від типу кришки (таблиця H артборду 01b). */
const LID_DEPENDENT = ["magnets", "handle", "cutout", "perforation", "latch"] as const;

export class Panel {
  private last: { p: CaseParams; d: Derived } | null = null;
  private blocks: Record<TabBlock, Section>;
  private addons: Record<AddonKey, Addon>;
  private tabs: Tabs;

  constructor(
    root: HTMLElement,
    change: (patch: ParamsPatch, opts?: { live?: boolean }) => void,
    /** «Редагувати сітку» — відкрити редактор перегородок над прев'ю. */
    onEditGrid: (mode: GridMode) => void = () => {},
    /** Смуга вкладок-кроків (артборд 03c). */
    tabsNav: HTMLElement = document.createElement("nav"),
  ) {
    const ctx: PanelCtx = { change, last: () => this.last, onEditGrid };
    this.blocks = {
      caseType: new CaseTypeSection(ctx),
      dimensions: new DimensionsSection(ctx),
      walls: new WallsSection(ctx),
      lid: new LidSection(ctx),
      partitions: new DividersSection(ctx),
      tray: new TraySection(ctx),
      bom: new BomSection(),
    };
    this.addons = {
      magnets: new MagnetsAddon(ctx),
      handle: new HandleAddon(ctx),
      screws: new ScrewsAddon(ctx),
      floorMounts: new FloorMountsAddon(ctx),
      standoffs: new StandoffsAddon(ctx),
      handHoles: new HandHolesAddon(ctx),
      cutout: new CutoutAddon(ctx),
      perforation: new PerforationAddon(ctx),
      latch: new LatchAddon(ctx),
      sideHandles: new SideHandlesAddon(ctx),
    };
    root.innerHTML = "";
    const map = <K extends string, V, R>(o: Record<K, V>, f: (v: V) => R) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v as V)])) as Record<K, R>;
    this.tabs = new Tabs(tabsNav, root, map(this.blocks, (b) => b.root), map(this.addons, (a) => a.card.card));
  }

  sync(p: CaseParams, d: Derived): void {
    this.last = { p, d };
    for (const b of Object.values(this.blocks)) b.sync(p, d);
    // Несумісне з кришкою — неактивне, з поясненням; вибір користувача
    // зберігається й повертається разом із сумісною кришкою.
    const compat = lidCompat(p);
    const on = {} as Record<AddonKey, boolean>;
    for (const key of Object.keys(this.addons) as AddonKey[]) on[key] = p[key].enabled;
    for (const key of LID_DEPENDENT) {
      on[key] &&= compat[key].ok;
      this.addons[key].card.setCompat(compat[key]);
    }
    this.tabs.sync(p, d, on);
    for (const key of Object.keys(this.addons) as AddonKey[]) this.addons[key].sync(p, d, on[key]);
  }
}
