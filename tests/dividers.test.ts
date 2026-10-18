import { describe, expect, it } from "vitest";
import { hasFloatingEnd, nodeAcross, pieces, allSegments, cellRectMm, cellSize, cleanRemoved, dividerGrid, maximalRects, regions } from "../src/model/dividers.js";
import { normalizeParams } from "../src/model/params.js";
import { DIVIDER_T } from "../src/model/schema.js";

describe("сітка перегородок", () => {
  it("відрізки: (cols − 1) × rows вертикальних і (rows − 1) × cols горизонтальних", () => {
    const s = allSegments(2, 3);
    expect(s.filter((x) => x.v)).toHaveLength(4);
    expect(s.filter((x) => !x.v)).toHaveLength(3);
  });

  it("прибрані відрізки чистяться від неіснуючих і повторів", () => {
    expect(cleanRemoved(["h0_0", "v9_9", "h0_0", 5, "v0_1"], 2, 3)).toEqual(["h0_0", "v0_1"]);
    expect(cleanRemoved(["h1_0"], 2, 3)).toEqual([]);
  });

  it("об'єднання: Г-подібний регіон і його максимальні прямокутники", () => {
    // 2 × 2: прибрано v0_0 і h0_0 → комірки (0,0), (0,1), (1,0) — «Г».
    const g = regions(2, 2, ["v0_0", "h0_0"]);
    expect(g).toHaveLength(2);
    const big = g.find((x) => x.cells.length === 3)!;
    expect(big.rect).toBe(false);
    const rects = maximalRects(big);
    expect(rects).toHaveLength(2);
    expect(rects).toContainEqual({ r0: 0, r1: 0, c0: 0, c1: 1 });
    expect(rects).toContainEqual({ r0: 0, r1: 1, c0: 0, c1: 0 });
  });

  it("мм: відрізки подовжено до сусідніх і в стінки, вільний кінець — ні", () => {
    const p = normalizeParams({ length: 120, width: 80, dividers: { type: "fixed", rows: 2, cols: 2, removed: ["v1_0"] } });
    const g = dividerGrid(p);
    const v = g.segments.find((s) => s.id === "v0_0")!;
    // Від задньої стінки (−40 − 0,5) до середини (0) + півтовщини, бо там горизонтальна.
    expect(v.y0).toBeCloseTo(-40.5);
    expect(v.y1).toBeCloseTo(DIVIDER_T / 2);
    // 1 × 2 з прибраним нічим, але коротка вертикаль у 2 × 1 без горизонталей — вільних кінців немає.
    const q = normalizeParams({ dividers: { type: "fixed", rows: 3, cols: 2, removed: ["v1_0", "v2_0"] } });
    const top = dividerGrid(q).segments.find((s) => s.id === "v0_0")!;
    // Нижній кінець v0_0 — вузол, де є горизонталі h0_0 і h0_1 → подовжено.
    expect(top.y1).toBeCloseTo(-40 + 80 / 3 + DIVIDER_T / 2);
    const r = normalizeParams({ dividers: { type: "fixed", rows: 3, cols: 2, removed: ["h0_0", "h0_1", "v1_0", "v2_0"] } });
    const free = dividerGrid(r).segments.find((s) => s.id === "v0_0")!;
    expect(free.y1).toBeCloseTo(-40 + 80 / 3);
  });

  it("внутрішні розміри комірок", () => {
    const p = normalizeParams({ length: 120, width: 80, dividers: { type: "fixed", rows: 2, cols: 3 } });
    const c = cellRectMm(p, { r0: 0, r1: 0, c0: 1, c1: 1 });
    expect(c.x1 - c.x0).toBeCloseTo(40 - DIVIDER_T);
    expect(c.y1 - c.y0).toBeCloseTo(40 - DIVIDER_T / 2);
    expect(cellSize(p)).toEqual({ w: 40 - DIVIDER_T, h: 40 - DIVIDER_T / 2 });
  });

  it("знімні: шматки на лініях, стики, вільні кінці", () => {
    // 2 × 3 без об'єднань: горизонталь суцільна на всю довжину, кожна вертикаль —
    // 2 шматки (ділиться на вузлі, через який проходить горизонталь).
    const p = normalizeParams({ dividers: { type: "removable", rows: 2, cols: 3 } });
    const ps = pieces(p);
    expect(ps).toHaveLength(5);
    expect(ps.filter((x) => x.v).map((x) => [x.a, x.b])).toEqual([[0, 1], [1, 2], [0, 1], [1, 2]]);
    expect(nodeAcross(p, ps[0], 1)).toBe("cross"); // кінець вертикалі на суцільній горизонталі
    const h = ps.find((x) => !x.v)!;
    expect([h.a, h.b]).toEqual([0, 3]);
    expect(nodeAcross(p, h, 1)).toBe("cross");
    expect(nodeAcross(p, h, 0)).toBe("wall");
    expect(hasFloatingEnd(p)).toBe(false);
    // Прибрано h0_0: горизонтальний починається від вертикалі (Т-стик), не вільний.
    const t = normalizeParams({ dividers: { type: "removable", rows: 2, cols: 3, removed: ["h0_0"] } });
    const ht = pieces(t).find((x) => !x.v)!;
    expect([ht.a, ht.b]).toEqual([1, 3]);
    expect(nodeAcross(t, ht, 1)).toBe("cross");
    expect(hasFloatingEnd(t)).toBe(false);
    // Прибрано v1_0: вертикаль на лінії 0 закінчується на горизонталі — Т-стик; а в 3 рядки з прибраними h — вільний кінець.
    const f = normalizeParams({ dividers: { type: "removable", rows: 3, cols: 2, removed: ["v1_0", "v2_0", "h0_0", "h0_1"] } });
    expect(hasFloatingEnd(f)).toBe(true);
  });
});
