/** База похідної геометрії: кришка, фальц, стик, оболонка й габарит без виступів. */
import { CAP, type CaseParams, LATCH_CATCH_BASE, LATCH_CATCH_H, LATCH_CLEAR, LATCH_LIP_H, PRINT, SCREW_HOLE, SLIDE_LIP, SLIDE_MIN_WALL, VARIANTS, type WallSide, isHinged } from "../schema.js";
import { foldNicheDepth } from "./handle.js";
import { hingeRadii } from "./hinge.js";
import { hasEars } from "./mounts.js";
import { ceilToLayer, round2 } from "./util.js";

/** База: зазор стику, стінка, оболонка, кришка й фальц, площина стику, габарит без виступів. */
export function deriveBase(p: CaseParams) {
  const v = VARIANTS[p.type];
  const noLid = p.lid.type === "none";
  const sliding = p.lid.type === "sliding";
  const cap = p.lid.type === "slideCap";
  const hinged = isHinged(p.lid.type);
  // Зазор у стику: між кришкою й фальцом або (штабель) бортиком і виїмкою.
  const overlap = p.lid.type === "overlap";
  const clr = noLid ? p.lid.stackGap : sliding || cap ? p.lid.slideGap : overlap ? p.lid.lipGap : PRINT.lidClearance;
  // Висувна: стінка з пазом — не тонша за 3 мм і за паз + 1,2 мм.
  // Насувна: під спідницею лишається стоншена стінка з гребенем.
  const wall = sliding
    ? round2(Math.max(p.wall, SLIDE_MIN_WALL, p.lid.slideDepth + 1.2))
    : cap
      ? round2(Math.max(p.wall, CAP.skirt + p.lid.slideGap + CAP.minInner))
      : p.wall;
  const floor = p.floor;
  const shell = {
    length: p.length + 2 * wall,
    width: p.width + 2 * wall,
    // Без кришки немає стелі: зверху — лише бортик для штабеля. Висувна:
    // над порожниною — кришка в пазу (зазор знизу й зверху) і бортик над пазом.
    height: sliding
      ? round2(p.height + floor + p.lid.slideThickness + 2 * p.lid.slideGap + SLIDE_LIP)
      : p.height + (noLid ? 1 : 2) * floor,
  };

  // Глибина гнізда кратна шару й округлена вгору: 3 + 0,15 → 3,2, а не 3,15,
  // яке слайсер міг би зрізати до 3,0 (магніт не влізе).
  const magnetPocketDepth = ceilToLayer(p.magnets.thickness + PRINT.magnetClearance);

  // Кришка — 25 % висоти, не більше 20 мм; але не менше, ніж потрібно для
  // стелі + фальцу (і гнізда магніту, якщо магніти ввімкнені).
  const minLipBand = 2;
  const lidNeed = p.magnets.enabled
    ? Math.max(floor + clr + minLipBand, clr + PRINT.minSkin + magnetPocketDepth + minLipBand)
    : floor + clr + minLipBand;
  // Завіси: втулка кришки має вміститися у висоту кришки.
  let lidNeedHinge = hinged ? Math.max(lidNeed, hingeRadii(p).lid + 0.5) : lidNeed;
  // Складна ручка: ніша + стеля під нею над фальцом (корпусом) із зазором.
  if (p.handle.enabled && p.handle.type === "fold" && !noLid && !sliding) {
    lidNeedHinge = Math.max(lidNeedHinge, foldNicheDepth(p) + floor + clr + (overlap ? (p.lid.lipAuto ? v.lip : p.lid.lip) : 0));
  }
  // Защіпка: зачеп і губа над стиком.
  if (p.latch.enabled) lidNeedHinge = Math.max(lidNeedHinge, LATCH_CATCH_BASE + LATCH_CATCH_H + LATCH_CLEAR + LATCH_LIP_H + 0.5);
  // Накладна з фальцом вручну: кришка має вмістити стелю + зазор + фальц.
  // (з магнітами — ще й гніздо над фальцом).
  if (overlap && !p.lid.lipAuto) {
    lidNeedHinge = Math.max(lidNeedHinge, floor + clr + p.lid.lip, p.magnets.enabled ? clr + PRINT.minSkin + magnetPocketDepth + p.lid.lip : 0);
  }
  // Вручну — не нижче технічного мінімуму й не вище за корпус.
  const lidMax = shell.height - floor - 1;
  const lidMin = round2(Math.min(lidNeedHinge, lidMax));
  let lidHeight = p.lid.heightAuto ? Math.max(Math.min(20, shell.height * 0.25), lidNeedHinge) : Math.max(p.lid.height, lidNeedHinge);
  lidHeight = Math.min(lidHeight, lidMax);
  // Насувна: стеля + спідниця (не вища за корпус без дна й 1 мм).
  lidHeight = noLid ? 0 : sliding ? p.lid.slideThickness : cap ? round2(floor + Math.min(CAP.band, p.height - 1)) : round2(lidHeight);

  const lipCaps = [overlap && !p.lid.lipAuto ? p.lid.lip : v.lip, lidHeight - floor - clr];
  if (p.magnets.enabled) lipCaps.push(lidHeight - clr - PRINT.minSkin - magnetPocketDepth);
  // Штабель: бортик заданої висоти замість фальцу під кришку.
  // Завіси: фальцу немає (заважав би кришці повертатися) — стик пласкій.
  // Захищений: замість фальцу — ущільнення «паз-гребінь» у поясі.
  // Насувна: замість фальцу — гребінь зовні стінок.
  const lipHeight = noLid ? p.lid.stackLip : hinged || cap || v.band ? 0 : round2(Math.max(1, Math.min(...lipCaps)));

  const ribs = v.out;
  const hole = SCREW_HOLE[p.screws.size];
  // Виступ за стінку з кожної сторони: ребра або вушка (що більше).
  const out = (side: WallSide) => Math.max(ribs, hasEars(p, side) ? p.screws.ear : 0);
  const outer = {
    length: round2(shell.length + out("left") + out("right")),
    width: round2(shell.width + out("back") + out("front")),
    // Складна ручка лежить у ніші врівень із кришкою — висоти не додає.
    height: round2(shell.height + (p.handle.enabled && p.handle.type !== "fold" ? p.handle.height : 0) + (noLid ? lipHeight : 0)),
  };
  const seamZ = sliding ? round2(floor + p.height - p.lid.slideGap) : round2(shell.height - lidHeight);
  const lipThickness = round2((wall - clr) / 2);
  return { v, noLid, sliding, cap, hinged, overlap, clr, wall, floor, shell, magnetPocketDepth, lidMin, lidMax, lidHeight, lipHeight, seamZ, lipThickness, outer, ribs, hole };
}

export type Base = ReturnType<typeof deriveBase>;
