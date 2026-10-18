/** Елементи всередині корпусу. */
import type { Manifold, Vec3 } from "manifold-3d";
import { boardPositions, floorMountPositions } from "../params.js";
import { cellRectMm, dividerGrid, hasBinMat, maximalRects, pieces } from "../dividers.js";
import { BIN_RIDGE, DIVIDER_T, FLOOR_BOSS, FLOOR_HOLE, PRINT, STANDOFF_HOLE, STANDOFF_RIB_FROM, STANDOFF_RIB_T, STRIP_SLOT_GAP, floorHeadDiameter, standoffDiameter } from "../schema.js";
import { binRidgeNodes, binRidgeSegments } from "./bins.js";
import { EPS, SEGMENTS } from "./core.js";
import { type BuildCtx } from "./ctx.js";
import { RAIL_DEPTH, RAIL_W, pieceLayout, railBrace, stackCurb } from "./dividers.js";
import { roundedPocket } from "./primitives.js";

/** Усередині корпусу: вбудовані перегородки, сітка під вкладиші, пази знімних, отвори в дні, стійки під плату. */
export function interior(c: BuildCtx, body: Manifold): Manifold {
  const { wasm, s, p, d, k, Manifold, f, box, cyl, union, diff } = c;
  // ── Вбудовані перегородки ─────────────────────────────────────────────
  // Суцільні стінки 1,6 мм від дна до верху перегородок; на перетинах
  // відрізки перекриваються, у стінки кейса заходять на 0,5 мм. Скруглене
  // дно — заповнення біля низу кожної комірки мінус «кишеня» з округлим
  // дном (hull чотирьох сфер і плити); Г-подібні комірки — кілька
  // прямокутників, кишені яких об'єднуються.
  if (d.dividers && p.dividers.type === "fixed") {
    const dl = d.dividers;
    const grid = dividerGrid(p);
    const h = dl.top - f + EPS;
    const add: Manifold[] = grid.segments.map((sg) =>
      sg.v
        ? box([DIVIDER_T, sg.y1 - sg.y0, h], [sg.x0, (sg.y0 + sg.y1) / 2, f - EPS + h / 2])
        : box([sg.x1 - sg.x0, DIVIDER_T, h], [(sg.x0 + sg.x1) / 2, sg.y0, f - EPS + h / 2]),
    );
    const rs = dl.scoop;
    if (rs > 0) {
      for (const g of grid.regions) {
        const rects = maximalRects(g).map((q) => cellRectMm(p, q));
        // Заповнення на всю висоту мінус кишені — заокруглені ящики: дно
        // переходить у стінки галтеллю, а в кутах комірки галтелі стінок
        // з'єднуються вертикальною галтеллю й сферичною чвертю внизу.
        // Заповнення заходить у стінки й перегородки на 0,5 мм — щоб його грані
        // не збігались площинами з гранями кишені (інакше лишаються осколки).
        const base = union(rects.map((q) => box([q.x1 - q.x0 + 1, q.y1 - q.y0 + 1, h], [(q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, f - EPS + h / 2])));
        const pockets = rects.map((q) => roundedPocket(wasm, s, q.x0, q.x1, q.y0, q.y1, f, rs, dl.top + 1));
        add.push(diff(base, [union(pockets)]));
      }
    }
    body = union([body, ...add]);
  }

  // ── Сітка на дні під вкладиші ─────────────────────────────────────────
  // Тригранні ребра 45° заввишки BIN_RIDGE по лініях між вкладишами (ромб
  // навколо лінії на рівні дна — нижня половина в товщі дна). На внутрішніх
  // вузлах ребро не доходить до вузла: там кути сусідніх вкладишів.
  // Окремою деталлю (hasBinMat) — ті самі ребра решіткою з рамкою, див. buildBinMat.
  if (d.dividers && p.dividers.type === "bins" && p.dividers.binGrid && !hasBinMat(p)) {
    const side = BIN_RIDGE * Math.SQRT2;
    const ridges = binRidgeSegments(p).map((sg) => {
      const len = sg.u1 - sg.u0;
      const bar = k(k(Manifold.cube([len, side, side], true)).rotate([45, 0, 0]));
      const mid = (sg.u0 + sg.u1) / 2;
      return sg.v ? k(k(bar.rotate([0, 0, 90])).translate([sg.pos, mid, f])) : k(bar.translate([mid, sg.pos, f]));
    });
    // Вузли — конус 45° (нижня половина ромба — у товщі дна, тож лише верхня).
    const caps = binRidgeNodes(p).map(([x, y]) => k(k(Manifold.cylinder(BIN_RIDGE, BIN_RIDGE, 0, SEGMENTS)).translate([x, y, f - EPS])));
    if (ridges.length) body = union([body, ...ridges, ...caps]);
  }

  // ── Знімні перегородки: паз у дні й напрямні на стінках ────────────
  // Паз 1,6 + 0,3 мм у дні під кожним шматком; де кінець шматка впирається
  // в стінку — на внутрішній грані стінки дві напрямні на всю висоту
  // перегородок (паз, відкритий згори). Стінки й фальц не прорізаються.
  if (d.dividers && p.dividers.type === "removable") {
    const dl = d.dividers;
    const w = DIVIDER_T + STRIP_SLOT_GAP;
    const cuts: Manifold[] = [];
    const rails: Manifold[] = [];
    const curbW = stackCurb(p, d)?.w;
    for (const pc of pieces(p)) {
      const lay = pieceLayout(p, d, pc);
      const along = (a0: number, a1: number, z0: number, z1: number, wide = w) =>
        pc.v
          ? box([wide, a1 - a0, z1 - z0], [lay.pos, (a0 + a1) / 2, (z0 + z1) / 2])
          : box([a1 - a0, wide, z1 - z0], [(a0 + a1) / 2, lay.pos, (z0 + z1) / 2]);
      cuts.push(along(lay.groove[0], lay.groove[1], f - dl.floorSlot, f + EPS));
      for (const sign of lay.wallEnds) {
        const u0 = sign * lay.half;
        // Штабель із поребриком: напрямні не виступають далі за нього.
        const depth = curbW ?? RAIL_DEPTH;
        const u1 = sign * (lay.half - depth);
        for (const a of [-1, 1]) {
          const r0 = lay.pos + a * (w / 2);
          const r1 = lay.pos + a * (w / 2 + RAIL_W);
          const [ua, ub] = [Math.min(u0, u1) - (sign < 0 ? 0.1 : 0), Math.max(u0, u1) + (sign > 0 ? 0.1 : 0)];
          const [ra, rb] = [Math.min(r0, r1), Math.max(r0, r1)];
          rails.push(
            pc.v
              ? box([rb - ra, ub - ua, dl.top - f + EPS], [(ra + rb) / 2, (ua + ub) / 2, (f - EPS + dl.top) / 2])
              : box([ub - ua, rb - ra, dl.top - f + EPS], [(ua + ub) / 2, (ra + rb) / 2, (f - EPS + dl.top) / 2]),
          );
          // Галтель між напрямною й стінкою — із зовнішнього боку (не в паз).
          // Основа — стінка, поперек шматка: «u» скосу — поперечна вісь (x для вертикальних).
          rails.push(railBrace(wasm, s, r1, u0, a, -sign, f - EPS, dl.top, pc.v, depth));
        }
      }
    }
    body = diff(union([body, ...rails]), cuts);
  }

  // ── Внутрішні кріплення: отвори в дні ─────────────────────────────────
  // Бобишка на дні (кільце ширше за голівку на FLOOR_BOSS і вище дна на
  // FLOOR_BOSS), наскрізний отвір і зенківка / цековка згори — головка
  // ховається всередині, ззовні нічого не стирчить. Друк: отвір вертикальний,
  // зенківка розширюється вгору, дно цековки дивиться вгору.
  if (p.floorMounts.enabled) {
    const fm = p.floorMounts;
    const holeR = FLOOR_HOLE[fm.screw] / 2;
    const headR = floorHeadDiameter(fm.screw, fm.head) / 2;
    const top = f + FLOOR_BOSS;
    const bosses: Manifold[] = [];
    const holes: Manifold[] = [];
    for (const [x, y] of floorMountPositions(p)) {
      bosses.push(cyl(headR + FLOOR_BOSS, f - EPS, FLOOR_BOSS + EPS, x, y));
      holes.push(cyl(holeR, -1, top + 2, x, y));
      if (fm.head === "csk") {
        const h = headR - holeR; // конус 90°
        holes.push(k(k(Manifold.cylinder(h + EPS, holeR, headR + EPS, SEGMENTS)).translate([x, y, top - h])));
      } else {
        const depth = Math.max(0, top - PRINT.minSkin * 2);
        holes.push(cyl(headR, top - depth, depth + 1, x, y));
      }
    }
    body = diff(union([body, ...bosses]), holes);
  }

  // ── Стійки під плату ──────────────────────────────────────────────────
  // Для кожної плати — циліндри на дні прямокутником X × Y навколо її
  // центру; глухий отвір згори під саморіз або термовставку — заходить і в
  // дно, лишаючи під собою 0,8 мм.
  if (p.standoffs.enabled) {
    const posts: Manifold[] = [];
    const holes: Manifold[] = [];
    for (const b of p.standoffs.boards) {
      const od = standoffDiameter(b.size, b.hole);
      const holeR = STANDOFF_HOLE[b.hole][b.size] / 2;
      const top = f + b.height;
      for (const [x, y] of boardPositions(b)) {
        posts.push(cyl(od / 2, f - EPS, b.height + EPS, x, y));
        holes.push(cyl(holeR, PRINT.minSkin, top - PRINT.minSkin + 1, x, y));
        // Висока стійка — 4 косинки до дна: вертикальне ребро на стійці до
        // 1,5 мм нижче верху (плата лягає на саму стійку), основа — до Ø стійки.
        if (b.height >= STANDOFF_RIB_FROM) {
          const hg = b.height - 1.5;
          const bl = Math.min(hg, Math.max(3, od));
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const r0 = od / 2 - 0.3; // заходить у стійку
            const pts: Vec3[] = [];
            for (const w of [-STANDOFF_RIB_T / 2, STANDOFF_RIB_T / 2]) {
              const px = (a: number) => [x + dx * a + dy * w, y + dy * a + dx * w] as const;
              const [ax, ay] = px(r0);
              const [bx, by] = px(od / 2 + bl);
              pts.push([ax, ay, f - EPS], [ax, ay, f + hg], [bx, by, f - EPS]);
            }
            posts.push(k(Manifold.hull(pts)));
          }
        }
      }
    }
    body = diff(union([body, ...posts]), holes);
  }
  return body;
}
