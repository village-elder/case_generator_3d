import { describe, expect, it } from "vitest";
import { bom, bomCounts, bomText } from "../src/model/bom.js";
import { deriveGeometry, effectiveParams, normalizeParams } from "../src/model/params.js";

describe("комплект", () => {
  it("типовий кейс: корпус, кришка, ручка; магніти й гвинти ручки з гайками", () => {
    const p = effectiveParams(normalizeParams({}));
    const b = bom(p, deriveGeometry(p));
    expect(b.print.map((x) => x.file)).toEqual(["корпус.stl", "кришка.stl", "ручка.stl"]);
    const mag = b.buy.find((x) => x.name.startsWith("Магніт"))!;
    expect(mag.q).toBe(8);
    expect(mag.spec).toBe("Ø8 × 3 мм");
    expect(b.buy.some((x) => x.why.startsWith("ручка"))).toBe(true);
    expect(bomText(b, "кейс")).toMatch(/ДОКУПИТИ/);
  });

  it("завіси з болтами, защіпки, вкладиші, лоток, стійки з термовставками", () => {
    const p = effectiveParams(
      normalizeParams({
        lid: { type: "hingeBolt" },
        magnets: { enabled: false },
        handle: { enabled: false },
        latch: { enabled: true, sides: { front: false, left: true, right: true } },
        dividers: { type: "bins", rows: 2, cols: 3, low: true },
        tray: { enabled: true },
      }),
    );
    const d = deriveGeometry(p);
    const b = bom(p, d);
    const files = b.print.map((x) => x.file);
    expect(files).toContain("защіпка.stl");
    expect(files).toContain("лоток.stl");
    expect(b.print.find((x) => x.name === "Вкладиші")!.q).toBe(6);
    expect(b.buy.filter((x) => x.why === "вісь завіс")[0].q).toBe(d.hinge!.xs.length);
    expect(b.buy.find((x) => x.why === "вісь защіпки")!.q).toBe(2);
    // Стійки з термовставками — без вкладишів (вкладиші над стійками — конфлікт).
    const ps = effectiveParams(normalizeParams({ standoffs: { enabled: true, boards: [{ size: "M2.5", hole: "insert", count: 4 }] } }));
    expect(bom(ps, deriveGeometry(ps)).buy.find((x) => x.name.startsWith("Термовставка"))!.q).toBe(4);
    const c = bomCounts(b);
    expect(c.print).toBe(b.print.reduce((a, x) => a + x.q, 0));
  });

  it("однакові гвинти й гайки — одним рядком із сумою й призначенням кожного", () => {
    const p = effectiveParams(normalizeParams({ lid: { type: "hingeBolt" }, latch: { enabled: true } }));
    const d = deriveGeometry(p);
    const b = bom(p, d);
    const keys = b.buy.map((x) => `${x.name} ${x.spec}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(b.buy.some((x) => x.name.startsWith("Болт"))).toBe(false);
    const nuts = b.buy.filter((x) => x.name === "Гайка DIN 934");
    for (const n of nuts) if (n.why.includes(";")) expect(n.why).toMatch(/ — \d+; /);
  });

  it("без кришки й без кріплень — нічого не докупити", () => {
    const p = effectiveParams(normalizeParams({ lid: { type: "none" }, magnets: { enabled: false }, handle: { enabled: false } }));
    const b = bom(p, deriveGeometry(p));
    expect(b.buy).toEqual([]);
    expect(bomText(b, "кейс")).toMatch(/Нічого не потрібно/);
  });
});
