/** Вміст корпусу: перегородки, лоток, стінки сітки в кришці. */
import { BIN_GAP, type CaseParams, DIVIDER_LOW, DIVIDER_MIN_CELL, DIVIDER_MIN_H, DIVIDER_SCOOP, DIVIDER_T, FLOOR_BOSS, LID_DIVIDER_GAP, LID_DIVIDER_MIN, PRINT, SLOT_DEPTH_MAX, TRAY_LEDGE, TRAY_RIM, floorHeadDiameter } from "../schema.js";
import { cellSize, dividerGrid, hasFloatingEnd, trayGridParams } from "../dividers.js";
import { type Base } from "./base.js";
import { floorMountPositions, standoffPositions } from "./mounts.js";
import { type Derived, type DividerLayout, type TrayLayout, type Warnings } from "./types.js";
import { formatMm, round2 } from "./util.js";

/** Перегородки й лоток (на перегородках чи на уступі / дні), стінки сітки в кришці, попередження. */
export function dividersStep(p: CaseParams, b: Base, warnings: Warnings, magnetZone: Derived["magnetZone"], boardWarnings: string[][]) {
  const { noLid, sliding, cap, hinged, clr, wall, floor, shell, lipHeight, seamZ } = b;
  let dividers: DividerLayout | null = null;
  let tray: TrayLayout | null = null;
  let traySpace: Derived["traySpace"] = null;
  // Перегородки налазять на отвори в дні чи стійки — не будуються, доки не виправлено.
  let blocked = false;
  // Край корпусу для вмісту: над фальцом — до його верху; висувна — нижче паза;
  // насувна — нижче стелі, що ковзає по верху стінок; штабель — стик.
  const rim = noLid ? seamZ : sliding ? seamZ - 0.5 : cap ? shell.height - floor - 0.5 : seamZ + lipHeight;
  /** Лоток (ярус 0) з дном на z0 і бортиком rimH: контур, внутрішня площа, сітка. */
  const trayAt = (z0: number, rimH: number, ledge: TrayLayout["ledge"]): TrayLayout => {
    const t = p.tray.tiers[0];
    // Відступ від стінок — 0,5 мм; лоток на дні в штабелі — ще й за поребриком біля дна.
    const onFloor = z0 <= floor + 1e-6;
    const curb = onFloor && noLid && floor < lipHeight + clr + PRINT.minSkin ? clr + PRINT.minWall : 0;
    const gap = round2(BIN_GAP + curb);
    const inner = { length: round2(p.length - 2 * gap - 2 * t.wall), width: round2(p.width - 2 * gap - 2 * t.wall) };
    const divH = t.manual ? Math.min(t.height, rimH) : rimH;
    const tcell = cellSize(trayGridParams(p, t, inner));
    const tscoop = t.scoop ? round2(Math.max(0, Math.min(DIVIDER_SCOOP, Math.min(tcell.w, tcell.h) / 2 - 0.5, divH - 1))) : 0;
    if ((t.rows > 1 || t.cols > 1) && Math.min(tcell.w, tcell.h) < DIVIDER_MIN_CELL) {
      warnings.tray.push(`Комірка лотка менша за ${DIVIDER_MIN_CELL} мм — зменште кількість рядків чи стовпців.`);
    }
    return {
      z0: round2(z0),
      top: round2(z0 + t.floor + rimH),
      divTop: round2(z0 + t.floor + divH),
      floor: t.floor,
      wall: t.wall,
      rim: round2(rimH),
      gap,
      inner,
      scoop: tscoop,
      cell: { w: round2(tcell.w), h: round2(tcell.h) },
      ledge,
    };
  };
  if (p.dividers.type !== "none") {
    // Вручну — висота над дном, не вище краю корпусу.
    const top = round2(
      Math.max(floor + DIVIDER_MIN_H, p.dividers.manual ? Math.min(rim, floor + p.dividers.height) : rim - (p.dividers.low ? DIVIDER_LOW : 0)),
    );
    const cell = cellSize(p);
    const scoop = p.dividers.scoop
      ? round2(Math.max(0, Math.min(DIVIDER_SCOOP, Math.min(cell.w, cell.h) / 2 - 0.5, top - floor - 1)))
      : 0;
    const removable = p.dividers.type === "removable";
    const floorSlot = removable ? round2(Math.min(SLOT_DEPTH_MAX, floor - PRINT.minSkin)) : 0;
    // Стінки в кришці: від стелі до верху перегородок + зазор. У завіс — не
    // нижче стику (інакше, відкриваючись, зачепили б передню стінку).
    // Лоток стоїть на верху перегородок і не виходить за край корпусу.
    if (p.tray.enabled) {
      const t = p.tray.tiers[0];
      const space = round2(rim - top);
      const need = round2(t.floor + TRAY_RIM.min);
      traySpace = { space, need };
      if (space < need) {
        warnings.tray.push(`Над перегородками лише ${formatMm(space)} мм, а лотку потрібно щонайменше ${formatMm(need)} мм. Опустіть перегородки: «−10 мм» або «Вручну».`);
      } else {
        const rimH = Math.min(t.rim, Math.floor((space - t.floor) * 10) / 10);
        if (rimH < t.rim) warnings.tray.push(`Бортик лотка обмежено до ${formatMm(rimH)} мм — вище не дає край корпусу.`);
        tray = trayAt(top, rimH, null);
      }
    }
    let lidWalls: DividerLayout["lid"] = null;
    if (p.dividers.lid && !noLid && !sliding && !cap) {
      const z1 = round2(shell.height - floor);
      const z0 = round2(Math.max((tray ? tray.top : top) + LID_DIVIDER_GAP, hinged ? seamZ + LID_DIVIDER_GAP : 0));
      if (z1 - z0 >= LID_DIVIDER_MIN) lidWalls = { z0, z1 };
      else warnings.dividers.push("Кришка низька — між її стелею й перегородками немає місця для стінок. Збільште висоту кришки або знизьте перегородки.");
    }
    dividers = {
      top,
      height: round2(top - floor),
      maxHeight: Math.floor(rim - floor),
      floorSlot,
      scoop,
      cell: { w: round2(cell.w), h: round2(cell.h) },
      lid: lidWalls,
    };
    if (removable && floorSlot < 0.6) warnings.dividers.push("Дно затонке для паза — перегородки ледь триматимуться. Збільште дно до 1,6 мм і більше.");
    if (removable && hasFloatingEnd(p)) {
      warnings.dividers.push(
        "Є перегородка, що обривається посеред кейса й ні в що не впирається — вона не триматиметься. Поверніть сусідній відрізок або приберіть її повністю.",
      );
    }
    if (Math.min(cell.w, cell.h) < DIVIDER_MIN_CELL) {
      warnings.dividers.push(`Комірка менша за ${DIVIDER_MIN_CELL} мм — зменште кількість рядків чи стовпців.`);
    }
    const segs = dividerGrid(p).segments;
    const onLine = (x: number, y: number, rad: number) =>
      segs.some((s) =>
        s.v
          ? Math.abs(x - s.x0) < rad + DIVIDER_T / 2 && y > s.y0 - rad && y < s.y1 + rad
          : Math.abs(y - s.y0) < rad + DIVIDER_T / 2 && x > s.x0 - rad && x < s.x1 + rad,
      );
    const bins = p.dividers.type === "bins";
    if (p.dividers.type === "grid" && p.dividers.rows === 1 && p.dividers.cols === 1) {
      warnings.dividers.push("Сітка 1 × 1 — планок немає. Додайте рядки чи стовпці.");
    }
    // Стійки плат, що самі в конфлікті, не будуються — їх не враховуємо.
    const posts = standoffPositions({ ...p, standoffs: { ...p.standoffs, boards: p.standoffs.boards.filter((_, i) => !boardWarnings[i]?.length) } });
    const standoffsOn = p.standoffs.enabled && posts.length > 0;
    if (bins && (p.floorMounts.enabled || standoffsOn)) {
      warnings.dividers.push("Вкладиші стоять на дні й закривають отвори в дні та стійки під плату — вимкніть їх або оберіть інший тип перегородок.");
      blocked = true;
    }
    if (!bins && p.floorMounts.enabled) {
      const rad = floorHeadDiameter(p.floorMounts.screw, p.floorMounts.head) / 2 + FLOOR_BOSS;
      if (floorMountPositions(p).some(([x, y]) => onLine(x, y, rad))) {
        warnings.dividers.push("Отвір у дні потрапляє під перегородку — змініть сітку або відступ отворів.");
        blocked = true;
      }
      const fmv = p.floorMounts;
      const toWall = Math.min(p.length / 2 - fmv.spanX / 2, fmv.count === 4 ? p.width / 2 - fmv.spanY / 2 : p.width / 2);
      if (scoop && toWall < scoop + rad) {
        warnings.dividers.push("Скруглене дно накриває отвори в дні біля стінок — збільште відступ отворів або вимкніть скруглення.");
        blocked = true;
      }
    }
    if (!bins && standoffsOn) {
      if (posts.some(({ x, y, od }) => onLine(x, y, od / 2))) {
        warnings.dividers.push("Стійка під плату стоїть на лінії перегородки — змініть сітку або відстань між стійками.");
        blocked = true;
      }
    }
  }
  if (p.dividers.type === "none" && p.tray.enabled) {
    const t = p.tray.tiers[0];
    const space = round2(rim - floor);
    const need = round2(t.floor + TRAY_RIM.min);
    traySpace = { space, need };
    if (space < need) {
      warnings.tray.push(`Кейс низький для лотка: є ${formatMm(space)} мм, потрібно щонайменше ${formatMm(need)} мм. Збільште висоту кейса.`);
    } else {
      const full = Math.floor((space - t.floor) * 10) / 10; // бортик лотка на дні
      if (t.rim > full) warnings.tray.push(`Бортик лотка обмежено до ${formatMm(full)} мм — вище не дає край корпусу.`);
      if (t.rim > full - TRAY_LEDGE - 1) {
        tray = trayAt(floor, full, null);
        if (p.floorMounts.enabled || p.standoffs.enabled) {
          warnings.tray.push("Лоток стоїть на дні й закриває отвори в дні та стійки під плату — зменште бортик, щоб лоток ліг на уступ.");
        }
      } else {
        const z0 = rim - t.floor - t.rim;
        tray = trayAt(z0, t.rim, { z: round2(z0), w: TRAY_LEDGE });
      }
    }
  }
  if (dividers && p.dividers.type === "bins" && p.dividers.binGrid && p.dividers.binCorner === "under" && magnetZone && dividers.top > magnetZone.low) {
    warnings.dividers.push(
      "Ребра сітки на дні не дадуть засунути кутовий вкладиш «до стінки з вирізом» по дну в кут. Оберіть «обхід стійки» або вимкніть сітку.",
    );
  }
  if (blocked) warnings.dividers.push(`${p.dividers.type === "bins" ? "Вкладиші" : "Перегородки"}${p.tray.enabled ? " і лоток" : ""} не показано, доки це не виправлено.`);
  return { dividers, tray, traySpace, dividersBlocked: blocked };
}
