import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { unzipSync } from "fflate";
import { bom, type Bom } from "../src/model/bom.js";
import { exportCase } from "../src/model/export.js";
import { buildCase, sideFoldBail, sideHandleForPrint, Scope } from "../src/model/geometry.js";
import { deriveGeometry, normalizeParams, type RawParams } from "../src/model/params.js";
import { SIDE_HANDLE } from "../src/model/schema.js";
import { decodeParams, encodeParams } from "../src/url-state.js";

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const withScope = <T>(fn: (s: Scope) => T): T => {
  const s = new Scope();
  try {
    return fn(s);
  } finally {
    s.free();
  }
};


/** Покупне по призначеннях: об'єднаний рядок («a — 4; b — 2») — назад на окремі. */
function uses(b: Bom): { name: string; why: string; q: number }[] {
  return b.buy.flatMap((x) => {
    const parts = x.why.split("; ").map((w) => /^(.*) — (\d+)$/.exec(w));
    if (parts.length < 2 || parts.some((m) => !m)) return [{ name: x.name, why: x.why, q: x.q }];
    return parts.map((m) => ({ name: x.name, why: m![1], q: Number(m![2]) }));
  });
}

describe("бічні ручки", () => {
  for (const raw of [
    {},
    { type: "reinforced", sideHandles: { screw: "M4", sides: { left: true, right: false } } },
    { sideHandles: { post: 16, bar: 10 } },
    { length: 160, sideHandles: { sides: { left: false, right: false, front: true, back: true } } },
    { type: "reinforced", length: 150, sideHandles: { nut: false, sides: { left: true, right: true, front: true, back: true } } },
  ] as RawParams[]) {
    it(`ціла геометрія, без перетину, осі гвинтів вільні (${raw.type ?? "normal"}, ${JSON.stringify(raw.sideHandles ?? {})})`, () => {
      const p = normalizeParams({ ...raw, sideHandles: { enabled: true, ...(raw.sideHandles ?? {}) } });
      const d = deriveGeometry(p);
      const sh = d.sideHandles!;
      withScope((s) => {
        const parts = buildCase(wasm, p, s, d);
        const body = parts.body;
        const hd = parts.sideHandles!;
        expect(body.status()).toBe("NoError");
        expect(hd.status()).toBe("NoError");
        expect(s.keep(body.intersect(hd)).volume()).toBeLessThan(1e-3);
        // Вісь гвинта: від внутрішньої грані стінки до зовнішньої грані ручки — порожньо.
        const all = s.keep(body.add(hd));
        const turn: Record<string, number> = { left: 0, front: 90, right: 180, back: 270 };
        for (const side of sh.sides) {
          const long = side === "front" || side === "back";
          const [o, i] = long ? [d.shell.width / 2, p.width / 2] : [d.shell.length / 2, p.length / 2];
          for (const y of sh.ys) {
            const len = o + sh.reach + 1 - (i - 1);
            const r = (sh.nutOn ? sh.hole : sh.tap) / 2 - 0.2;
            const rod = s.keep(s.keep(s.keep(wasm.Manifold.cylinder(len, r, r, 24)).rotate([0, 90, 0])).translate([i - 1, y, sh.zc]));
            expect(s.keep(all.intersect(s.keep(rod.rotate([0, 0, turn[side]])))).volume()).toBeLessThan(1e-3);
          }
        }
        // Друк: пластиною на столі, товщина однакова; головка — зі стінками.
        const pr = sideHandleForPrint(wasm, s, d).boundingBox();
        expect(pr.min[2]).toBeCloseTo(0, 5);
        expect(pr.max[2] - pr.min[2]).toBeCloseTo(sh.height, 3);
        expect(sh.height).toBeGreaterThanOrEqual(sh.head + 0.6 + 2 * SIDE_HANDLE.cbWall - 1e-6);
      });
      // Гвинт закінчується врівень із внутрішньою гранню стінки (повна гайка).
      expect(sh.seat + sh.pad + d.wall).toBeCloseTo(sh.screwLength, 5);
      expect(sh.seat).toBeGreaterThanOrEqual(SIDE_HANDLE.seatMin);
      expect(d.warnings.sideHandles).toEqual([]);
    });
  }

  it("габарит, комплект, посилання", () => {
    const p = normalizeParams({ sideHandles: { enabled: true, reach: 25 } });
    const d = deriveGeometry(p);
    expect(d.outer.length).toBeCloseTo(d.shell.length + 50, 5);
    const b = bom(p, d);
    expect(b.print.find((x) => x.file === "бічна-ручка.stl")?.q).toBe(2);
    expect(uses(b).filter((x) => x.why.startsWith("бічні ручки")).map((x) => x.q)).toEqual([4, 4]);
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    const one = normalizeParams({ sideHandles: { enabled: true, sides: { left: false, right: true } } });
    expect(deriveGeometry(one).outer.length).toBeCloseTo(deriveGeometry(one).shell.length + 25, 5);
    // Перед і зад: габарит по ширині; ширина ручки — до довжини кейса − 10.
    const fb = normalizeParams({ length: 200, width: 80, sideHandles: { enabled: true, width: 150, sides: { left: false, right: false, front: true, back: true } } });
    const dfb = deriveGeometry(fb);
    expect(fb.sideHandles.width).toBe(150);
    expect(dfb.outer.width).toBeCloseTo(dfb.shell.width + 50, 5);
    expect(dfb.outer.length).toBeCloseTo(dfb.shell.length, 5);
    expect(bom(fb, dfb).print.find((x) => x.file === "бічна-ручка.stl")?.q).toBe(2);
    // З лівою — ширина вже до ширини кейса − 10.
    expect(normalizeParams({ length: 200, width: 80, sideHandles: { width: 150, sides: { left: true, front: true } } }).sideHandles.width).toBe(70);
    expect(decodeParams(`?${encodeParams(fb)}`)).toEqual(fb);
    // Старі посилання (лише «обидві / ліво / право») — короткі стінки.
    expect(normalizeParams({ sideHandles: { sides: "left" as never } }).sideHandles.sides).toEqual({ left: true, right: false, back: false, front: false });
  });

  it("ззаду під завісами — опускаються", () => {
    const p = normalizeParams({ height: 60, lid: { type: "hingeBolt" }, sideHandles: { enabled: true, sides: { left: false, right: false, back: true } } });
    const d = deriveGeometry(p);
    expect(d.sideHandles!.offset).toBeGreaterThan(p.sideHandles.offset);
    expect(d.warnings.sideHandles.join(" ")).toMatch(/завіси/);
    withScope((s) => {
      const parts = buildCase(wasm, p, s, d);
      expect(s.keep(parts.body.intersect(parts.sideHandles!)).volume()).toBeLessThan(1e-3);
      expect(s.keep(parts.lid!.intersect(parts.sideHandles!)).volume()).toBeLessThan(1e-3);
    });
  });

  it("під защіпками з боків — опускаються й попереджають", () => {
    const p = normalizeParams({ height: 60, latch: { enabled: true, sides: { front: false, left: true, right: true } }, sideHandles: { enabled: true } });
    const d = deriveGeometry(p);
    const la = d.latch!;
    expect(d.sideHandles!.zTop).toBeLessThanOrEqual(la.axleZ - la.knuckle - 4 + 1e-6);
    expect(d.warnings.sideHandles.some((w) => w.includes("защіпки"))).toBe(true);
  });

  it("складні в низькому кейсі — не вміщаються (дужка звисає нижче столу)", () => {
    const d = deriveGeometry(normalizeParams({ sideHandles: { enabled: true, type: "fold" } }));
    expect(d.sideHandles).toBeNull();
    expect(d.warnings.sideHandles[0]).toMatch(/звисає/);
  });

  it("низький кейс — не вміщаються", () => {
    const d = deriveGeometry(normalizeParams({ height: 10, lid: { type: "none" }, sideHandles: { enabled: true } }));
    expect(d.sideHandles).toBeNull();
    expect(d.warnings.sideHandles.length).toBe(1);
  });

  it("ZIP: одна ручка з кількістю", () => {
    const p = normalizeParams({ sideHandles: { enabled: true } });
    const res = exportCase(wasm, p, { fileName: "t" });
    expect(Object.keys(unzipSync(new Uint8Array(res.data)))).toContain("бічна-ручка-2шт.stl");
  });

  for (const raw of [
    { height: 60 },
    { type: "reinforced", height: 60, sideHandles: { screw: "M4", reach: 30 } },
    { height: 60, sideHandles: { ears: "thin" } },
    { type: "rugged", height: 70, sideHandles: { ears: "thin" } },
    { height: 70, sideHandles: { thickness: 12 } },
    { type: "rugged", height: 80, sideHandles: { ears: "thin", thickness: 14 } },
    { height: 70, sideHandles: { post: 14, bar: 9 } },
    { type: "rugged", height: 70, sideHandles: { ears: "thin", post: 15 } },
  ] as RawParams[]) {
    it(`складні: завіси на стінці, дужка 0…90° обертається вільно (${raw.type ?? "normal"}, вушка ${raw.sideHandles?.ears ?? "wide"})`, () => {
      const p = normalizeParams({ ...raw, sideHandles: { enabled: true, type: "fold", ...(raw.sideHandles ?? {}) } });
      const d = deriveGeometry(p);
      const sh = d.sideHandles!;
      expect(sh.fold).toBe(true);
      expect(d.warnings.sideHandles).toEqual([]);
      withScope((s) => {
        const parts = buildCase(wasm, p, s, d);
        expect(parts.body.status()).toBe("NoError");
        expect(parts.sideHandles!.status()).toBe("NoError");
        const bail = sideFoldBail(wasm, s, d, true);
        const vol = (a: typeof bail, b: typeof bail) => s.keep(a.intersect(b)).volume();
        const xa = d.shell.length / 2 + sh.axisX;
        const at = (deg: number) => s.keep(s.keep(s.keep(bail.translate([-xa, 0, -sh.pivotZ])).rotate([0, -deg, 0])).translate([xa, 0, sh.pivotZ]));
        // У 0° і 90° горбики фіксатора в ямках; між ними — лише злегка
        // вдавлюються у вушко (≈0,13 мм³ на горбик, як на кришці).
        for (const deg of [0, 90]) expect(vol(at(deg), parts.body)).toBeLessThan(0.01);
        for (const deg of [20, 45, 70]) expect(vol(at(deg), parts.body)).toBeLessThan(0.3);
        expect(at(90).boundingBox().max[0]).toBeCloseTo(d.shell.length / 2 + sh.reach, 1);
        expect(bail.boundingBox().min[2]).toBeGreaterThan(0);
        const flat = sideFoldBail(wasm, s, d, false).boundingBox();
        expect(flat.max[2] - flat.min[2]).toBeCloseTo(p.sideHandles.thickness, 1);
      });
      // Болт не довший за завісу (звичайні — від утопленої головки, тонкі — від зовнішньої грані).
      expect(sh.bolt).toBeLessThanOrEqual(2 * sh.seg + 2 * sh.gap + sh.post - (sh.thin ? 0 : sh.headH));
      if (sh.thin) {
        // Як у завіс захищеного: вушка 3 мм, крок пари 17, без гайки.
        expect(sh.seg).toBe(3);
        if (!p.sideHandles.post) expect(sh.post + 2 * sh.gap + sh.seg).toBeCloseTo(17, 5);
        expect(sh.nutOn).toBe(false);
        expect(bom(p, d).buy.some((x) => x.name.startsWith("Гайка") && x.why.includes("бічних"))).toBe(false);
        expect(decodeParams(`?${encodeParams(p)}`).sideHandles.ears).toBe("thin");
      }
    }, 30000);
  }

  it("складні: комплект і ZIP — дужка, гвинти й гайки, без гвинтів у стінку", () => {
    const p = normalizeParams({ height: 60, sideHandles: { enabled: true, type: "fold" } });
    const d = deriveGeometry(p);
    const b = bom(p, d);
    expect(b.print.find((x) => x.file === "бічна-ручка.stl")?.q).toBe(2);
    expect(uses(b).filter((x) => x.why.includes("бічн")).map((x) => [x.name, x.q])).toEqual([
      ["Гвинт DIN 912", 4],
      ["Гайка DIN 934", 4],
    ]);
    expect(d.outer.length).toBeCloseTo(d.shell.length + 2 * d.sideHandles!.protrude, 5);
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    const res = exportCase(wasm, p, { fileName: "t" });
    expect(Object.keys(unzipSync(new Uint8Array(res.data)))).toContain("бічна-ручка-2шт.stl");
  });
});

describe("статичні бічні ручки без гайки", () => {
  for (const screw of ["M3", "M4"] as const) {
    it(`${screw}: у стінці отвір під різьбу (бобишка під ніжкою), без гнізда гайки й гайок у комплекті`, () => {
      const p = normalizeParams({ sideHandles: { enabled: true, screw, nut: false } });
      const d = deriveGeometry(p);
      const sh = d.sideHandles!;
      expect(sh.nutOn).toBe(false);
      // Різьба в стінці з бобишкою — щонайменше 1,5 діаметра.
      expect(sh.pad + d.wall).toBeGreaterThanOrEqual(screw === "M3" ? 5 : 6);
      expect(sh.seat + sh.pad + d.wall).toBeCloseTo(sh.screwLength, 5);
      withScope((s) => {
        const parts = buildCase(wasm, p, s, d);
        expect(s.keep(parts.body.intersect(parts.sideHandles!)).volume()).toBeLessThan(1e-3);
        // Гнізда гайки з боку порожнини немає: під віссю гвинта біля внутрішньої грані — пластик.
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.5, 0.4, 0.4], true)).translate([p.length / 2 + 0.3, sh.ys[0] + sh.tap / 2 + 0.6, sh.zc]));
        expect(s.keep(parts.body.intersect(probe)).volume()).toBeGreaterThan(0.05);
      });
      const buy = bom(p, d).buy.filter((x) => x.why.startsWith("бічні ручки"));
      expect(buy.map((x) => x.name)).toEqual(["Гвинт DIN 912"]);
      expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    });
  }
});

describe("ширина ніжок і хвату бічних ручок", () => {
  it("0 — за типом; задані — у моделі, з мінімумами; ширина ручки росте з ніжками", () => {
    const lay = (sh: RawParams["sideHandles"]) => deriveGeometry(normalizeParams({ height: 70, sideHandles: { enabled: true, ...sh } })).sideHandles!;
    expect([lay({}).leg, lay({}).grip]).toEqual([12, 6]);
    expect([lay({ type: "fold" }).leg, lay({ type: "fold" }).grip]).toEqual([10, 6]);
    expect(lay({ type: "fold", ears: "thin" }).leg).toBe(13);
    expect([lay({ post: 16, bar: 10 }).leg, lay({ post: 16, bar: 10 }).grip]).toEqual([16, 10]);
    expect(lay({ type: "fold", post: 16, bar: 10 }).post).toBe(16);
    // Статична — ніжка під утоплену головку: M4 — від 11.
    expect(lay({ screw: "M4", post: 8 }).leg).toBe(11);
    // Ширина ручки — не менша, ніж дві ніжки з проміжком.
    expect(normalizeParams({ sideHandles: { width: 40, post: 18 } }).sideHandles.width).toBe(52);
    // Складна з товстішим хватом — довша найкоротша дужка (виліт).
    const r = (bar: number) => normalizeParams({ height: 70, sideHandles: { type: "fold", bar, reach: 15 } }).sideHandles.reach;
    expect(r(12)).toBe(r(6) + 6);
    const p = normalizeParams({ sideHandles: { enabled: true, post: 15, bar: 8 } });
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
    expect(normalizeParams({}).sideHandles).toMatchObject({ post: 0, bar: 0 });
  });
});

describe("товщина бічних ручок", () => {
  it("складна — від 8, статична — не тонша, ніж під утоплену головку; задана — у моделі й посиланні", () => {
    const h = (sh: RawParams["sideHandles"]) => deriveGeometry(normalizeParams({ height: 60, sideHandles: { enabled: true, ...sh } })).sideHandles!;
    expect(h({ type: "fold" }).T).toBe(8);
    expect(h({ type: "fixed" }).height).toBe(10);
    expect(h({ type: "fixed", screw: "M4" }).height).toBe(10.5);
    expect(h({ type: "fixed", thickness: 14 }).height).toBe(14);
    expect(h({ type: "fold", thickness: 12 }).T).toBe(12);
    const p = normalizeParams({ sideHandles: { enabled: true, thickness: 14 } });
    const d = deriveGeometry(p);
    expect(d.sideHandles!.height).toBe(14);
    withScope((s) => {
      const parts = buildCase(wasm, p, s, d);
      expect(s.keep(parts.body.intersect(parts.sideHandles!)).volume()).toBeLessThan(1e-3);
      expect(sideHandleForPrint(wasm, s, d).boundingBox().max[2]).toBeCloseTo(14, 3);
    });
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
  });
});

describe("ширина складних бічних ручок", () => {
  it("складна — не вужча за 51 мм, статична — від 40; завузький кейс — найбільша можлива й попередження", () => {
    const fold = (width: number, caseWidth = 80) => normalizeParams({ width: caseWidth, sideHandles: { enabled: true, type: "fold", width } });
    expect(fold(45).sideHandles.width).toBe(51);
    expect(fold(60).sideHandles.width).toBe(60);
    expect(normalizeParams({ sideHandles: { enabled: true, type: "fixed", width: 45 } }).sideHandles.width).toBe(45);
    const narrow = fold(45, 50);
    expect(narrow.sideHandles.width).toBe(40);
    expect(deriveGeometry(narrow).warnings.sideHandles.join(" ")).toMatch(/від 51 мм — стінка закоротка/);
    expect(deriveGeometry(fold(45)).warnings.sideHandles.join(" ")).not.toMatch(/від 51/);
  });
});

describe("виліт бічних ручок", () => {
  it("складна: від найкоротшої дужки, що складається (кожне значення змінює модель), до 50; статична — 15…30", () => {
    for (const type of ["normal", "reinforced", "rugged"] as const) {
      const p = normalizeParams({ type, height: 60, sideHandles: { enabled: true, type: "fold", reach: 15 } });
      const d = deriveGeometry(p);
      // Мінімум — уже робочий: розкладена дужка рівно такого вильоту (без «замало вильоту»).
      expect(d.sideHandles!.reach).toBeLessThanOrEqual(p.sideHandles.reach + 1e-9);
      expect(d.warnings.sideHandles.join(" ")).not.toMatch(/замало вильоту/);
      const longer = deriveGeometry(normalizeParams({ type, height: 60, sideHandles: { enabled: true, type: "fold", reach: p.sideHandles.reach + 5 } }));
      expect(longer.sideHandles!.reach).toBeGreaterThan(d.sideHandles!.reach + 4);
    }
    expect(normalizeParams({ sideHandles: { type: "fixed", reach: 45 } }).sideHandles.reach).toBe(30);
    expect(normalizeParams({ sideHandles: { type: "fold", reach: 45 } }).sideHandles.reach).toBe(45);
    // Посилання зберігає виліт понад старі 30 мм.
    const p = normalizeParams({ type: "rugged", sideHandles: { enabled: true, type: "fold", reach: 44 } });
    expect(decodeParams(`?${encodeParams(p)}`).sideHandles.reach).toBe(44);
  });
});
