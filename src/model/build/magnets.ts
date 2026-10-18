/** Магніти: розкладка гнізд, консолі в кутах, зони, які обходять окремі деталі. */
import type { CrossSection, Manifold, ManifoldToplevel } from "manifold-3d";
import { type Derived, magnetBodyZ, magnetCorners, magnetFillet } from "../params.js";
import { BIN_GAP, type CaseParams, PRINT } from "../schema.js";
import { CORNER_INSET, EPS, SEGMENTS, Scope } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { cornerCenters } from "./primitives.js";

/**
 * Розмір кутової стійки й площини гнізд (верх стійки корпусу / низ стійки
 * кришки). У висувної низ кришки — над дном паза на зазор паза.
 */
export function magnetLayout(p: CaseParams, d: Derived) {
  const pr = p.magnets.diameter / 2 + PRINT.magnetClearance;
  const zBody = magnetBodyZ(p, d);
  // Консоль кришки — урівень із поверхнею кришки поруч: із фальцем — зі
  // стелею паза під нього (той самий зазор стику), без фальцу (захищений,
  // завіси) — з краєм кришки на стику; у висувної — над пазом.
  const gap = p.lid.type === "sliding" ? p.lid.slideGap : d.lipHeight > 0 ? d.joinGap : 0;
  return { pr, side: 2 * pr + 2 * PRINT.magnetPillarWall, zBody, zLid: zBody + gap };
}

/** Осі гнізд магнітів (x, y) — лише в кутах із magnetCorners. */
export function magnetCenters(p: CaseParams, side: number): [number, number][] {
  const signs = magnetCorners(p);
  return cornerCenters(p.length, p.width, side).filter(([x, y]) => signs.some(([sx, sy]) => sx === Math.sign(x) && sy === Math.sign(y)));
}

/**
 * Профіль (переріз) виступу під гніздо магніту в куті: квадрат, притиснутий
 * до кута стінок, з трьома заокругленнями радіусом зовнішніх кутів кейса:
 * опуклий кут, що дивиться в порожнину, і дві галтелі там, де виступ
 * примикає до стінок. Повертається в локальних координатах відносно кута
 * стінок (cx, cy) — щоб масштаб клина тягнув профіль саме до кута.
 */
export function magnetProfile(
  wasm: ManifoldToplevel,
  s: Scope,
  o: { x: number; y: number; side: number; radius: number },
): { cs: CrossSection; cx: number; cy: number } {
  const { CrossSection } = wasm;
  const k = <T extends { delete(): void }>(m: T) => s.keep(m);
  const e = CORNER_INSET;
  const a = o.side + e;
  // Опуклий кут: не більше половини сторони, інакше заокруглення з'їсть
  // стінку навколо гнізда (при r = side/2 вона рівно magnetPillarWall).
  const rc = Math.min(o.radius, o.side / 2);
  // Галтелі біля стінок — не більші за половину сторони: інакше в малої
  // консолі (магніт Ø3) вони довші за неї саму й випирають «пелюстками».
  const rf = magnetFillet(o.side, o.radius);
  const cell = (x: number, y: number, w: number) => k(k(CrossSection.square([w, w])).translate([x, y]));
  const circle = (x: number, y: number, rad: number) => k(k(CrossSection.circle(rad, SEGMENTS)).translate([x, y]));

  // Локально: кут стінок у (0,0), порожнина — у квадранті (−,−),
  // грані стінок — прямі x = −e та y = −e.
  let cs = cell(-a, -a, a);
  // Опуклий кут (−a, −a).
  cs = k(cs.subtract(k(cell(-a, -a, rc).subtract(circle(-a + rc, -a + rc, rc)))));
  // Галтелі біля стінок: у кутах (−a, −e) і (−e, −a) між гранню виступу і
  // стінкою. Клітинка галтелі заходить у стінку на e — нахлест замість
  // дотику площина-в-площину, інакше на стику лишається «шов».
  const fillet = (x: number, y: number, w: number, h: number, ccx: number, ccy: number) =>
    k(k(k(CrossSection.square([w, h])).translate([x, y])).subtract(circle(ccx, ccy, rf)));
  cs = k(cs.add(fillet(-a - rf, -e - rf, rf, rf + e, -a - rf, -e - rf)));
  cs = k(cs.add(fillet(-e - rf, -a - rf, rf + e, rf, -e - rf, -a - rf)));

  // Дзеркалимо в квадрант потрібного кута кейса.
  const sx = Math.sign(o.x);
  const sy = Math.sign(o.y);
  if (sx > 0 && sy < 0) cs = k(cs.mirror([0, 1]));
  else if (sx < 0 && sy > 0) cs = k(cs.mirror([1, 0]));
  else if (sx < 0 && sy < 0) cs = k(k(cs.mirror([1, 0])).mirror([0, 1]));
  // Для (+,+) дзеркалити не треба: порожнина вже в (−,−).
  return { cs, cx: o.x + sx * (o.side / 2 + e), cy: o.y + sy * (o.side / 2 + e) };
}

/**
 * Консоль під гніздо магніту в куті корпусу: блок (гніздо + шкіра знизу)
 * і під ним клин того самого профілю, що звужується донизу до кута стінок.
 * Масштаб до кута зсуває кожну точку контуру пропорційно її відстані від
 * кута, тож висота клина береться від найдальшої точки профілю — тоді
 * жодна поверхня (зокрема галтелі) не звисає понад overhangAngle.
 * Якщо до дна ближче, клин обрізається й зливається з дном.
 */
function magnetCorbel(
  wasm: ManifoldToplevel,
  s: Scope,
  o: { x: number; y: number; side: number; radius: number; zTop: number; depth: number; floor: number },
): Manifold {
  const k = <T extends { delete(): void }>(m: T) => s.keep(m);
  const { cs, cx, cy } = magnetProfile(wasm, s, o);

  const zBlock = Math.max(o.floor, o.zTop - o.depth - PRINT.minSkin);
  const block = k(k(cs.extrude(o.zTop - zBlock)).translate([cx, cy, zBlock]));
  if (zBlock - o.floor <= EPS) return block;

  const reach = Math.max(...cs.toPolygons().flat().map(([x, y]) => Math.hypot(x, y)));
  const full = reach / Math.tan((PRINT.overhangAngle * Math.PI) / 180);
  const h = Math.min(full, zBlock - o.floor + EPS);
  const top = Math.max(0, 1 - h / full);
  // Широкий бік клина збігається з низом блока вершина-в-вершину (той самий
  // профіль, масштаб 1), тож об'єднання не дає «сходинки» на стику.
  const wedge = k(k(k(cs.extrude(h, 0, 0, [top, top])).mirror([0, 0, 1])).translate([cx, cy, zBlock]));
  return k(wasm.Manifold.union(block, wedge));
}

/**
 * Зони консолей магнітів у кутах (квадрат стійки + галтелі + зазор) і
 * нижня точка консолі: окремі деталі всередині кейса їх обходять.
 */
export function cornerKeepouts(p: CaseParams, d: Derived): { rects: { x0: number; x1: number; y0: number; y1: number }[]; low: number } | null {
  const mz = d.magnetZone;
  if (!mz) return null;
  const { length: L, width: W } = p;
  const a = mz.size + BIN_GAP;
  const low = mz.low;
  const rects = mz.corners.map(([sx, sy]) => ({
    x0: sx > 0 ? L / 2 - a : -L / 2 - 1,
    x1: sx > 0 ? L / 2 + 1 : -L / 2 + a,
    y0: sy > 0 ? W / 2 - a : -W / 2 - 1,
    y1: sy > 0 ? W / 2 + 1 : -W / 2 + a,
  }));
  return { rects, low };
}

/** Магніти: консолі в кутах корпусу й стійки кришки з гніздами. */
export function magnets(c: BuildCtx, body: Manifold, lid: Manifold): { body: Manifold; lid: Manifold } {
  const { wasm, s, p, d, k, Manifold, L, W, oH, f, r, ri, lipT, rrect, prism, cyl, union, diff, slide } = c;
  if (p.magnets.enabled) {
    const { pr, side, zBody: zPillar, zLid: zLidPillar } = magnetLayout(p, d);
    const dp = d.magnetPocketDepth;
    const corners = magnetCenters(p, side);
    const bodyPillars: Manifold[] = [];
    const lidPillars: Manifold[] = [];
    const bodyPockets: Manifold[] = [];
    const lidPockets: Manifold[] = [];
    const lidCeil = oH - f;
    const lipOuter = prism(rrect(L + 2 * lipT, W + 2 * lipT, ri + lipT), 0, oH);
    for (const [x, y] of corners) {
      // Консоль заходить у стінку до гострого кута; обрізаємо по зовнішньому
      // контуру фальцу, щоб у зоні фальцу вона не вилазила в зазор і стінку
      // кришки (нижче фальцу там і так суцільна стінка корпусу).
      const corbel = magnetCorbel(wasm, s, { x, y, side, radius: r, zTop: zPillar, depth: dp, floor: f });
      bodyPillars.push(slide ? corbel : k(corbel.intersect(lipOuter)));
      bodyPockets.push(cyl(pr, zPillar - dp, dp + 1, x, y));
      if (!slide && lidCeil - zLidPillar > EPS) {
        // Стійка кришки — той самий заокруглений профіль, від стелі донизу.
        const pf = magnetProfile(wasm, s, { x, y, side, radius: r });
        lidPillars.push(k(k(pf.cs.extrude(lidCeil - zLidPillar + EPS)).translate([pf.cx, pf.cy, zLidPillar])));
      }
      lidPockets.push(cyl(pr, zLidPillar - 1, dp + 1, x, y));
    }
    body = diff(union([body, ...bodyPillars]), bodyPockets);
    lid = diff(lidPillars.length ? union([lid, ...lidPillars]) : lid, lidPockets);
  }
  return { body, lid };
}
