import { describe, expect, it } from "vitest";
import { ceilToLayer, deriveGeometry, earMin, effectiveParams, floorMountSpan, floorSpanLimits, handWidthMax, lidCompat, formatDims, handleMaxLength, normalizeParams, screwSpanLimits, screwAlong } from "../src/model/params.js";
import { DEFAULT_PARAMS, PRINT } from "../src/model/schema.js";

describe("normalizeParams", () => {
  it("порожній вхід → дефолти", () => {
    expect(normalizeParams({})).toEqual(DEFAULT_PARAMS);
  });

  it("розміри обмежуються межами й округлюються до 1 мм", () => {
    const p = normalizeParams({ length: 5, width: 999, height: 40.6 });
    expect([p.length, p.width, p.height]).toEqual([20, 320, 41]);
  });

  it("сміття замість чисел і невідомі варіанти → дефолт", () => {
    const p = normalizeParams({
      type: "huge" as never,
      length: "abc" as never,
      magnets: { enabled: true, diameter: 9 },
      screws: { enabled: true, size: "M9" as never, left: 3 as never },
    });
    expect(p.type).toBe("normal");
    expect(p.length).toBe(120);
    expect(p.magnets.diameter).toBe(8);
    expect(p.screws.size).toBe("M3");
    expect(p.screws.left).toBe(2);
  });

  it("товщини: дефолт з варіанта, межі та крок 0,1 мм", () => {
    expect(normalizeParams({}).wall).toBe(2);
    expect(normalizeParams({ type: "reinforced" })).toMatchObject({ wall: 3.2, floor: 3 });
    expect(normalizeParams({ type: "reinforced", wall: 2.46, floor: 0.5 })).toMatchObject({ wall: 2.5, floor: 1.2 });
    expect(normalizeParams({ wall: 99, floor: 99 })).toMatchObject({ wall: 6, floor: 6 });
  });

  it("ручка ≤ довжина − 20 мм", () => {
    expect(normalizeParams({ length: 90, handle: { length: 200 } }).handle.length).toBe(70);
    expect(handleMaxLength(90)).toBe(70);
    // Для короткого кейса мінімум ручки (40) важливіший.
    expect(normalizeParams({ length: 30, handle: { length: 10 } }).handle.length).toBe(40);
  });

  it("мінімальний виліт вушка підлаштовується під гвинт", () => {
    expect(earMin("M2")).toBe(9);
    expect(earMin("M3")).toBe(10);
    expect(earMin("M5")).toBe(12);
    expect(normalizeParams({ screws: { size: "M5", ear: 8 } }).screws.ear).toBe(12);
  });
});

describe("кришка й сумісність", () => {
  it("невідомий тип кришки → накладна; параметри штабеля й завіс у межах", () => {
    expect(normalizeParams({ lid: { type: "bogus" as "none" } }).lid.type).toBe("overlap");
    expect(normalizeParams({ lid: { type: "hingePrinted", hingeAxle: 14, hingeGap: 0.7 } }).lid).toMatchObject({ hingeAxle: 10, hingeGap: 0.4 });
    expect(normalizeParams({ lid: { type: "none", stackLip: 9, stackGap: 0.7 } }).lid).toMatchObject({ type: "none", stackLip: 5, stackGap: 0.3 });
  });

  it("без кришки магніти й ручка вимикаються в ефективних параметрах, вибір зберігається", () => {
    const p = normalizeParams({ lid: { type: "none" }, magnets: { enabled: true }, handle: { enabled: true } });
    expect(lidCompat(p).magnets.ok).toBe(false);
    const e = effectiveParams(p);
    expect(e.magnets.enabled).toBe(false);
    expect(e.handle.enabled).toBe(false);
    expect(p.magnets.enabled).toBe(true);
    const back = effectiveParams({ ...p, lid: { ...p.lid, type: "overlap" } });
    expect(back.magnets.enabled).toBe(true);
  });

  it("без кришки: висота оболонки = висота + дно, габарит + бортик", () => {
    const d = deriveGeometry(effectiveParams(normalizeParams({ lid: { type: "none", stackLip: 3 } })));
    expect(d.shell.height).toBe(40 + 2);
    expect(d.outer.height).toBe(42 + 3);
    expect(d.lidHeight).toBe(0);
    expect(d.seamZ).toBe(42);
    expect(d.lipThickness).toBeCloseTo((2 - 0.3) / 2);
  });
});

describe("внутрішні кріплення", () => {
  it("відстань X × Y у межах кейса й бобишок; розмітка між осями", () => {
    const p = normalizeParams({ length: 60, width: 40, floorMounts: { enabled: true, screw: 5, head: "csk", count: 4, spanX: 200, spanY: 1 } });
    const lim = floorSpanLimits(60, 40, 5, "csk");
    expect(p.floorMounts.spanX).toBe(60 - 16); // вісь ≥ 8 мм від стінки
    expect(p.floorMounts.spanY).toBe(lim.min); // бобишки не зливаються
    const q = normalizeParams({ floorMounts: { enabled: true, count: 2, spanX: 84 } });
    expect(floorMountSpan(q)).toBe("84");
    expect(floorMountSpan(normalizeParams({ floorMounts: { enabled: true, count: 4 } }))).toBe("84 × 44");
  });

  it("попередження: отвори в кутах під виступами магнітів", () => {
    // Відступ від стінки = (L − X) / 2: 10 мм — у кутах під стійками, 25 — ні.
    const w = (offset: number) =>
      deriveGeometry(
        normalizeParams({ floorMounts: { enabled: true, count: 4, spanX: 120 - 2 * offset, spanY: 80 - 2 * offset }, magnets: { enabled: true, diameter: 8 } }),
      ).warnings.floorMounts;
    expect(w(10).length).toBe(1);
    expect(w(25)).toEqual([]);
  });
});

describe("стійки під плату", () => {
  it("межі: висота ≤ H − 5, відстані ≤ внутр. розмір − стійка − 2", () => {
    const p = normalizeParams({ height: 20, length: 60, width: 40, standoffs: { enabled: true, boards: [{ size: "M3", hole: "insert", height: 50, spanX: 200, spanY: 200, x: 99 }] } });
    const b = p.standoffs.boards[0];
    expect(b.height).toBe(15);
    expect(b.spanX).toBe(Math.floor(60 - 7.2 - 2));
    expect(b.spanY).toBe(Math.floor(40 - 7.2 - 2));
    expect(b.x).toBe(0); // на всю ширину — зсунути нікуди
  });

  it("попередження: стійки біля кутових гнізд магнітів і на отворах у дні", () => {
    const w = (raw: Parameters<typeof normalizeParams>[0]) => deriveGeometry(normalizeParams(raw)).warnings.standoffs;
    // Конфлікт + «не показано, доки не виправлено».
    expect(w({ standoffs: { enabled: true, boards: [{ spanX: 110, spanY: 70 }] }, magnets: { enabled: true } }).length).toBe(2);
    expect(w({ standoffs: { enabled: true, boards: [{ spanX: 60, spanY: 30 }] }, magnets: { enabled: true } })).toEqual([]);
    expect(w({ standoffs: { enabled: true, boards: [{ spanX: 84, spanY: 44 }] }, magnets: { enabled: false }, floorMounts: { enabled: true, count: 4, spanX: 84, spanY: 44 } }).length).toBe(2);
  });
});

describe("отвори для рук", () => {
  it("ширина ≤ сторона − 10, а з магнітами — повз виступи в кутах", () => {
    expect(normalizeParams({ magnets: { enabled: false }, handHoles: { enabled: true, side: "short", width: 200 } }).handHoles.width).toBe(70);
    expect(normalizeParams({ magnets: { enabled: true, diameter: 8 }, handHoles: { enabled: true, side: "short", width: 200 } }).handHoles.width).toBe(
      handWidthMax(80, 8),
    );
    expect(handWidthMax(80, 8)).toBeLessThan(70);
  });
});

describe("виріз для доступу", () => {
  it("примітка сумісності з кришкою; попередження з магнітами й отворами для рук", () => {
    expect(lidCompat(normalizeParams({})).cutout).toEqual({ ok: true, note: "Кришка не закриє бік із вирізом." });
    expect(lidCompat(normalizeParams({ lid: { type: "none" } })).cutout).toEqual({ ok: true });
    const w = (raw: Parameters<typeof normalizeParams>[0]) => deriveGeometry(normalizeParams(raw)).warnings.cutout;
    expect(w({ cutout: { enabled: true, width: 90 }, magnets: { enabled: true } }).length).toBe(1);
    expect(w({ cutout: { enabled: true, width: 50 }, magnets: { enabled: true } })).toEqual([]);
    expect(w({ cutout: { enabled: true, side: "short" }, magnets: { enabled: false }, handHoles: { enabled: true, side: "short" } }).length).toBe(1);
  });
});

describe("висувна кришка: сумісність", () => {
  it("виріз недоступний, отвори для рук — лише короткі, стінка ≥ 3; з магнітами кришка товща", () => {
    const p = normalizeParams({ lid: { type: "sliding" }, magnets: { enabled: true }, cutout: { enabled: true }, handHoles: { enabled: true, side: "long" } });
    const e = effectiveParams(p);
    expect(e.magnets.enabled).toBe(true);
    expect(p.lid.slideThickness).toBe(2.4);
    expect(e.lid.slideThickness).toBe(4); // гніздо 3,2 + 0,8
    expect(e.cutout.enabled).toBe(false);
    expect(e.handHoles.side).toBe("short");
    expect(p.handHoles.side).toBe("long");
    const d = deriveGeometry(e);
    expect(d.wall).toBe(3.2); // max(стінка 2, 3, паз 2 + 1,2)
    expect(d.warnings.lid[0]).toMatch(/потовщено/);
    expect(d.lidHeight).toBe(4);
    expect(deriveGeometry(effectiveParams({ ...p, magnets: { ...p.magnets, enabled: false } })).lidHeight).toBe(2.4);
  });
});

describe("deriveGeometry", () => {
  it("зовнішні = внутрішні + 2 × стінка; висота + 2 × дно (звичайний)", () => {
    const d = deriveGeometry(normalizeParams({ handle: { enabled: false } }));
    expect(d.shell).toEqual({ length: 124, width: 84, height: 44 });
    expect(d.outer).toEqual(d.shell);
    expect(formatDims(d.outer)).toBe("124 × 84 × 44");
  });

  it("посилений: товща стінка й ребра додаються до габариту", () => {
    const d = deriveGeometry(normalizeParams({ type: "reinforced", handle: { enabled: false } }));
    expect(d.shell).toEqual({ length: 126.4, width: 86.4, height: 46 });
    expect(d.outer.length).toBeCloseTo(126.4 + 2 * PRINT.ribDepth);
    expect(formatDims(d.shell)).toBe("126,4 × 86,4 × 46");
  });

  it("задані товщини стінок і дна змінюють габарит", () => {
    const d = deriveGeometry(normalizeParams({ wall: 3.5, floor: 4, handle: { enabled: false } }));
    expect(d.shell).toEqual({ length: 127, width: 87, height: 48 });
    expect(d.lipThickness).toBe(1.65);
    expect(d.earThickness).toBe(5);
  });

  it("біля фальцу і фальц, і стінка кришки ≥ 0,8 мм на всьому діапазоні стінок", () => {
    expect(normalizeParams({ wall: 1.6 }).wall).toBe(1.8);
    for (let w = 18; w <= 60; w++) {
      const d = deriveGeometry(normalizeParams({ wall: w / 10 }));
      const lidRim = d.wall - d.lipThickness - PRINT.lidClearance;
      expect(d.lipThickness).toBeGreaterThanOrEqual(PRINT.minWall - 1e-9);
      expect(lidRim).toBeGreaterThanOrEqual(PRINT.minWall - 1e-9);
    }
  });

  it("глибина гнізда магніту кратна шару 0,2 й не менша за товщину + зазор", () => {
    expect(ceilToLayer(3.15)).toBe(3.2);
    expect(ceilToLayer(3.2)).toBe(3.2);
    expect(ceilToLayer(0.6000000001)).toBe(0.6);
    for (const thickness of [2, 3, 4] as const) {
      const d = deriveGeometry(normalizeParams({ magnets: { enabled: true, thickness } }));
      expect(d.magnetPocketDepth).toBe(thickness + 0.2);
      expect(d.magnetPocketDepth).toBeGreaterThanOrEqual(thickness + PRINT.magnetClearance);
    }
  });

  it("вушка й ручка входять у габарит", () => {
    const d = deriveGeometry(normalizeParams({ screws: { enabled: true, ear: 15 }, handle: { enabled: true, height: 30 } }));
    expect(d.outer.length).toBe(124 + 30);
    expect(d.outer.height).toBe(44 + 30);
  });

  it("кришка — 25 % висоти, не більше 20 мм", () => {
    const off = { magnets: { enabled: false } };
    expect(deriveGeometry(normalizeParams({ height: 40, ...off })).lidHeight).toBe(11);
    expect(deriveGeometry(normalizeParams({ height: 150, ...off })).lidHeight).toBe(20);
  });

  it("низький кейс: кришка й фальц не менші за технологічний мінімум", () => {
    for (const magnets of [{ enabled: false }, { enabled: true, thickness: 4 }]) {
      const p = normalizeParams({ height: 10, magnets });
      const d = deriveGeometry(p);
      expect(d.lipHeight).toBeGreaterThanOrEqual(2);
      expect(d.lipHeight).toBeLessThanOrEqual(d.variant.lip);
      // Стеля кришки + фальц + зазор уміщаються в кришку.
      expect(d.floor + d.lipHeight + PRINT.lidClearance).toBeLessThanOrEqual(d.lidHeight + 1e-9);
      if (p.magnets.enabled) {
        expect(d.lidHeight - d.lipHeight - PRINT.lidClearance - d.magnetPocketDepth).toBeGreaterThanOrEqual(PRINT.minSkin - 1e-9);
      }
    }
  });

  it("попередження за правилами валідації специфікації", () => {
    const w = (raw: Parameters<typeof normalizeParams>[0]) => deriveGeometry(normalizeParams(raw)).warnings;
    expect(w({ width: 30, magnets: { enabled: true, diameter: 10 } }).magnets[0]).toMatch(/завеликий/);
    expect(w({ height: 15, magnets: { enabled: true } }).magnets.some((m) => m.includes("від 20 мм"))).toBe(true);
    expect(w({ height: 15, magnets: { enabled: false } }).magnets).toEqual([]);
    expect(w({ length: 100, handle: { enabled: true, length: 80 } }).handle[0]).toMatch(/максимуму/);
    // Область друку 330 × 320 × 325: план — у будь-якій орієнтації, висота — корпус.
    expect(w({ length: 320, width: 300 }).global).toEqual([]);
    expect(w({ length: 300, width: 320 }).global).toEqual([]);
    expect(w({ length: 320, screws: { enabled: true, ear: 12 } }).global[0]).toMatch(/330 × 320 × 325/);
    expect(w({ length: 320, width: 320 }).global[0]).toMatch(/не вміщається/);
    // Висота — вища з деталей: з кришкою корпус нижчий за внутрішню висоту + дно.
    expect(w({ height: 325 }).global).toEqual([]);
    expect(w({ height: 325, lid: { type: "none" } }).global[0]).toMatch(/висота корпусу 330/);
  });
});

describe("відстань між зовнішніми кріпленнями", () => {
  it("у межах: не зливаються й не заходять на заокруглення", () => {
    const lim = screwSpanLimits("M3", 80, 2, 3);
    expect(lim.min).toBe(16); // вушко 14 + 2
    expect(lim.max).toBe(84 - 14 - 6);
    expect(normalizeParams({ screws: { spanShort: 5 } }).screws.spanShort).toBe(lim.min);
    expect(normalizeParams({ screws: { spanShort: 999 } }).screws.spanShort).toBe(lim.max);
    const limL = screwSpanLimits("M3", 120, 2, 3);
    expect(normalizeParams({ screws: { spanLong: 999 } }).screws.spanLong).toBe(limL.max);
    const p = normalizeParams({ screws: { enabled: true, left: 2, right: 2, spanShort: 50 } });
    expect(screwAlong(p, "left", p.wall)).toEqual([-25, 25]);
    expect(screwAlong({ ...p, screws: { ...p.screws, left: 1 } }, "left", p.wall)).toEqual([0]);
    expect(screwAlong(p, "front", p.wall)).toEqual([]);
    expect(screwAlong({ ...p, screws: { ...p.screws, front: 2, spanLong: 70 } }, "front", p.wall)).toEqual([-35, 35]);
  });
});

describe("завіси з болтами: кількість і відстань", () => {
  const hinge = (type: "normal" | "rugged", lid: Record<string, unknown>, length = 200) =>
    deriveGeometry(normalizeParams({ type, length, width: 120, lid: { type: "hingeBolt", ...lid } })).hinge!;
  it("типово — 2, як раніше; рівномірно — крайні там само, решта рівно між ними (крок до 0,5 мм)", () => {
    for (const type of ["normal", "rugged"] as const) {
      const two = hinge(type, {}).xs;
      expect(two).toHaveLength(2);
      const x = two[1];
      expect(hinge(type, { hingeCount: 3 }).xs).toEqual([-x, 0, x]);
      const four = hinge(type, { hingeCount: 4 });
      expect(four.xs).toHaveLength(4);
      expect(four.pitch * 2 % 1).toBe(0);
      expect(four.xs[3] - four.xs[2]).toBeCloseTo(four.pitch, 6);
      expect(hinge(type, { hingeCount: 1 }).xs).toEqual([0]);
    }
  });
  it("задана відстань — симетрично; обмежена: не ближче ширини + 2, крайня не за межею стінки", () => {
    const h = hinge("normal", { hingeCount: 3, hingePitch: 30 });
    expect(h.xs).toEqual([-30, 0, 30]);
    expect(h.clamped).toBe(false);
    const far = hinge("normal", { hingeCount: 2, hingePitch: 500 });
    expect(far.clamped).toBe(true);
    expect(far.xs[1] + 20 / 2).toBeLessThanOrEqual(200 / 2 + 5);
    const near = hinge("normal", { hingeCount: 2, hingePitch: 5 });
    expect(near.pitch).toBe(20 + 2);
  });
  it("більше, ніж вміщається, — скільки вміщається", () => {
    const h = hinge("normal", { hingeCount: 4 }, 60);
    expect(h.xs.length).toBe(h.fit);
    expect(h.fit).toBeLessThan(4);
  });
  it("друковані завіси — як раніше (поля кількості не діють)", () => {
    const p = normalizeParams({ length: 200, lid: { type: "hingePrinted", hingeCount: 4 } });
    expect(deriveGeometry(p).hinge!.xs).toHaveLength(2);
  });
});
