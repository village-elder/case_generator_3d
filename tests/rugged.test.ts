import { beforeAll, describe, expect, it } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { buildCase, hardwareSolid, Scope } from "../src/model/geometry.js";
import { bom } from "../src/model/bom.js";
import { deriveGeometry, effectiveParams, normalizeParams, ribPositions } from "../src/model/params.js";
import { BAND, FIN, LATCH_CLIP_MAX } from "../src/model/schema.js";
import { decodeParams, encodeParams } from "../src/url-state.js";

let wasm: ManifoldToplevel;
beforeAll(async () => {
  wasm = await Module();
  wasm.setup();
});

const base = { type: "rugged", length: 154, width: 115, height: 50, handle: { enabled: false } } as const;

describe("захищений кейс (пояс, ребра, ущільнення)", () => {
  it("защіпка з гачком: гвинт осі заходить у дальнє вушко щонайменше на половину його товщини (інакше — наступний розмір)", () => {
    for (let w = 12; w <= LATCH_CLIP_MAX; w++) {
      const l = deriveGeometry(normalizeParams({ ...base, latch: { enabled: true, style: "clip", width: w } })).latch!;
      const span = l.pair! + FIN.t;
      expect(l.screwLength - (span - FIN.t), `ширина ${w}`).toBeGreaterThanOrEqual(FIN.t / 2);
    }
    // 22 мм: 25 не дістає до дальнього вушка — 30.
    expect(deriveGeometry(normalizeParams({ ...base, latch: { enabled: true, style: "clip", width: 22 } })).latch!.screwLength).toBe(30);
  });

  it("основа — дзеркально кришці: 9…15 мм від низу до стику — скіс поясу до низу без фаски, ребра з 11 мм з малим скосом; з 16 мм — фаска й великий скіс", () => {
    const out = 6.4;
    // Висота кейса → основа (низ — стик): 29 → 12,2; 32 → 15,2; 33 → 16,2 мм.
    for (const height of [29, 32, 33]) {
      const p = normalizeParams({ ...base, height, lid: { type: "overlap", heightAuto: false, height: 20 } });
      const d = deriveGeometry(p);
      const hb = d.seamZ;
      const s = new Scope();
      try {
        const { body } = buildCase(wasm, p, s, d);
        const slope = hb - BAND.h - out <= 1;
        // Нижня зовнішня кромка посередині довгої сторони: там, куди доходить площина скосу поясу (або кромка стінки).
        const edge = d.shell.width / 2 + (slope ? out - (hb - BAND.h) : 0);
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.3, 0.2, 0.2], true)).translate([0, edge - 0.2, 0.15]));
        expect(s.keep(body.intersect(probe)).volume() > 0.005, `основа ${hb} мм`).toBe(slope);
        // Нижній кінець ребра біля кореня: малий скіс — матеріал є; великий — немає.
        const fx = ribPositions(p, d.wall).long[0];
        const root = s.keep(s.keep(wasm.Manifold.cube([0.6, 0.6, 0.3], true)).translate([fx, d.shell.width / 2 + 0.6, 0.25]));
        expect(s.keep(body.intersect(root)).volume() > 0.05, `корінь ребра, основа ${hb} мм`).toBe(slope);
      } finally {
        s.free();
      }
    }
  });

  it("друковані завіси, кришка 16…23 мм: ребро поряд із завісою скошене біля верху, як інші", () => {
    for (const h of [16, 20, 23]) {
      const p = normalizeParams({ ...base, height: 80, lid: { type: "hingePrinted", heightAuto: false, height: h } });
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const { lid } = buildCase(wasm, p, s, d);
        const xs = d.hinge!.xs;
        // Найближче до завіси ребро на задній стінці (−y).
        const fx = ribPositions(p, d.wall).long.reduce((a, x) => (Math.min(...xs.map((c) => Math.abs(x - c))) < Math.min(...xs.map((c) => Math.abs(a - c))) ? x : a));
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.6, 0.6, 0.3], true)).translate([fx, -(d.shell.width / 2 + 0.6), d.shell.height - 0.25]));
        expect(s.keep(lid!.intersect(probe)).volume(), `кришка ${h} мм, ребро x=${fx}`).toBeLessThan(1e-3);
      } finally {
        s.free();
      }
    }
  });

  it("кінці ребер кришки біля верху скошені за будь-якої висоти, де ребра є (з 11 мм)", () => {
    for (const h of [11, 12, 14, 15, 16, 25]) {
      const p = normalizeParams({ ...base, height: 80, lid: { type: "overlap", heightAuto: false, height: h } });
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const { lid } = buildCase(wasm, p, s, d);
        const fx = ribPositions(p, d.wall).long[0];
        // Зовнішня верхня кромка ребра — зрізана скосом.
        const probe = s.keep(s.keep(wasm.Manifold.cube([1, 0.2, 0.2], true)).translate([fx, d.shell.width / 2 + 6.4 - 0.15, d.shell.height - 0.15]));
        const full = s.keep(lid!.intersect(probe)).volume() > 0.01;
        expect(full, `кришка ${h} мм`).toBe(false);
      } finally {
        s.free();
      }
    }
  });

  it("кришка до 10 мм — без ребер (над поясом лише скіс); з 11 мм — з ребрами", () => {
    for (const [h, has] of [[8, false], [9, false], [10, false], [11, true]] as const) {
      const p = normalizeParams({ ...base, height: 80, lid: { type: "overlap", heightAuto: false, height: h } });
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const { lid } = buildCase(wasm, p, s, d);
        // Над поясом біля самого верху, на місці ребра, за межами скосу.
        const fx = ribPositions(p, d.wall).long[0];
        // (на 0,5 мм над вертикальною частиною поясу: скіс поясу тут уже
        // відступив, а скіс кінця ребра — ще вище).
        const probe = s.keep(s.keep(wasm.Manifold.cube([1, 0.2, 0.2], true)).translate([fx, d.shell.width / 2 + 6.4 - 0.2, d.seamZ + BAND.h + 0.5]));
        expect(s.keep(lid!.intersect(probe)).volume() > 0.01, `кришка ${h} мм`).toBe(has);
      } finally {
        s.free();
      }
    }
  });

  it("кришка 9…15 мм: скіс поясу доходить до верху (15 мм — і крізь залишок стінки), фаски верху немає; з 16 мм — є", () => {
    const out = 6.4; // виліт поясу захищеного
    for (const h of [9, 12, 14, 15, 16]) {
      const p = normalizeParams({ ...base, height: 80, lid: { type: "overlap", heightAuto: false, height: h } });
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const { lid } = buildCase(wasm, p, s, d);
        // Зовнішня кромка верху посередині довгої сторони (між ребрами) — там,
        // куди доходить площина скосу поясу; з 16 мм — кромка стінки під фаскою.
        const edge = d.shell.width / 2 + (h <= 15 ? out - (d.lidHeight - BAND.h) : 0);
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.3, 0.2, 0.2], true)).translate([0, edge - 0.2, d.shell.height - 0.15]));
        const full = s.keep(lid!.intersect(probe)).volume() > 0.005;
        expect(full, `кришка ${h} мм`).toBe(h <= 15);
        // Ребро щільно до стінки й під скосом (без щілини біля кореня під верхом).
        const fx = ribPositions(p, d.wall).long[0];
        const root = s.keep(s.keep(wasm.Manifold.cube([1, 0.4, 0.2], true)).translate([fx, edge - (h <= 15 ? 0 : 0.6) - 0.1, d.shell.height - 0.15]));
        if (h > 10 && h <= 15) expect(s.keep(root.subtract(lid!)).volume(), `корінь ребра, кришка ${h} мм`).toBeLessThan(1e-4);
      } finally {
        s.free();
      }
    }
  });

  it("верх кришки: до 15 мм ребра врівень із верхом (без клина); з 16 мм — великий скіс, як на ребрах корпусу", () => {
    for (const h of [12, 15, 16, 25]) {
      const p = normalizeParams({ ...base, height: 80, lid: { type: "overlap", heightAuto: false, height: h } });
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const { lid } = buildCase(wasm, p, s, d);
        const x = ribPositions(p, d.wall).long[0];
        // Біля кореня ребра (над стінкою), під самим верхом: без клина — матеріал є, з клином — немає.
        const probe = s.keep(s.keep(wasm.Manifold.cube([0.6, 0.6, 0.3], true)).translate([x, d.shell.width / 2 + 0.6, d.shell.height - 0.25]));
        expect(s.keep(lid!.intersect(probe)).volume() > 0.05, `кришка ${h} мм`).toBe(h <= 15);
      } finally {
        s.free();
      }
    }
  });

  for (const lid of ["overlap", "hingeBolt", "hingePrinted", "sliding", "none"] as const) {
    it(`${lid}: ціле, кришка не заходить у корпус, без попереджень`, () => {
      const p = effectiveParams(normalizeParams({ ...base, lid: { type: lid }, magnets: { enabled: lid === "overlap" } }));
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const parts = buildCase(wasm, p, s, d);
        expect(parts.body.status()).toBe("NoError");
        if (parts.lid) {
          expect(parts.lid.status()).toBe("NoError");
          expect(s.keep(parts.body.intersect(parts.lid)).volume()).toBeLessThan(0.01);
        }
        // Висувна потовщує стінки під паз — це інформаційне.
        expect(Object.values(d.warnings).flat().filter((w) => !w.startsWith("Стінки потовщено"))).toEqual([]);
      } finally {
        s.free();
      }
    });
  }

  it("габарит — оболонка + пояс з обох боків; фальцу немає; паз і гребінь", () => {
    const p = effectiveParams(normalizeParams(base));
    const d = deriveGeometry(p);
    expect(d.variant.band).toBe(true);
    expect(d.outer.length).toBeCloseTo(d.shell.length + 2 * d.variant.out, 5);
    expect(d.outer.width).toBeCloseTo(d.shell.width + 2 * d.variant.out, 5);
    expect(d.lipHeight).toBe(0);
    const s = new Scope();
    try {
      const { body, lid } = buildCase(wasm, p, s, d);
      // Посередині поясу спереду: під стиком — паз (у корпусі порожньо), гребінь кришки — у ньому.
      const y = d.shell.width / 2 + d.variant.out - (d.variant.out + d.wall) / 2;
      const probe = (z: number) => s.keep(s.keep(wasm.Manifold.cube([1, 0.5, 0.5], true)).translate([0, y, z]));
      expect(s.keep(body.intersect(probe(d.seamZ - 1))).volume()).toBeLessThan(1e-6);
      expect(s.keep(lid!.intersect(probe(d.seamZ - BAND.tongue / 2))).volume()).toBeGreaterThan(0.1);
      // Пояс корпусу виступає на out біля стику.
      const band = s.keep(s.keep(wasm.Manifold.cube([1, 1, 1], true)).translate([0, d.shell.width / 2 + d.variant.out - 0.6, d.seamZ - 3]));
      expect(s.keep(body.intersect(band)).volume()).toBeGreaterThan(0.9);
    } finally {
      s.free();
    }
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
  });

  it("завіси як у кейса-валізи: вушка кришки на парах ребер, кришка відкривається 0…100°", () => {
    const p = effectiveParams(normalizeParams({ ...base, lid: { type: "hingeBolt" } }));
    const d = deriveGeometry(p);
    const hg = d.hinge!;
    expect(hg.fin).toBe(true);
    expect(hg.xs.length).toBe(2);
    const s = new Scope();
    try {
      const { body, lid } = buildCase(wasm, p, s, d);
      for (const deg of [0, 30, 60, 90, 100]) {
        const r = s.keep(s.keep(s.keep(lid!.translate([0, -hg.axisY, -hg.axisZ])).rotate([deg, 0, 0])).translate([0, hg.axisY, hg.axisZ]));
        expect(s.keep(r.intersect(body)).volume()).toBeLessThan(0.01);
      }
    } finally {
      s.free();
    }
  });

  for (const [type, latch, n] of [
    ["rugged", { perLong: 2 }, 2],
    ["rugged", { perLong: 1 }, 1],
    ["normal", { perLong: 2 }, 2],
    ["reinforced", { perLong: 1 }, 1],
    ["rugged", { perLong: 1, width: 30 }, 1],
    ["normal", { perLong: 2, width: 12 }, 2],
  ] as const) {
    it(`замок з гачком (${type}, ${n}): защіпка між вушками, гвинти в отворах, вісь — на кришці`, () => {
      const p = effectiveParams(normalizeParams({ ...base, type, lid: { type: "hingeBolt" }, latch: { enabled: true, style: "clip", ...latch } }));
      const d = deriveGeometry(p);
      expect(d.latch!.fin).toBe(true);
      const s = new Scope();
      try {
        const pr = buildCase(wasm, p, s, d, { hardware: true });
        const v = (a: typeof pr.body, b: typeof pr.body) => s.keep(a.intersect(b)).volume();
        expect(pr.latch!.status()).toBe("NoError");
        expect(v(pr.latch!, pr.body)).toBeLessThan(0.01);
        expect(v(pr.latch!, pr.lid!)).toBeLessThan(0.01);
        expect(v(pr.body, pr.lid!)).toBeLessThan(0.01);
        // Гвинти: вісь — у різьбі вушок корпусу, зачіп — кришки; защіпку не ріжуть (гачок щільно обіймає).
        const screws = (pr.hardware ?? []).filter((h) => Math.abs(h.axis[0]) > 0.5 && h.at[1] > 0);
        expect(screws.length).toBe(2 * n);
        // Вісь (над стиком) — у вушках кришки й рухається з нею; зачіп — у корпусі.
        for (const pc of screws) expect(!!pc.upper).toBe(pc.at[2] > d.seamZ);
        expect(d.latch!.axleZ).toBeGreaterThan(d.seamZ);
        for (const pc of screws) expect(v(hardwareSolid(wasm, s, pc), pr.latch!)).toBeLessThan(0.5);
      } finally {
        s.free();
      }
      const b = bom(p, d);
      expect(b.buy.find((x) => x.why.startsWith("вісь защіпки"))?.q).toBe(2 * n);
      expect(b.buy.some((x) => x.name.startsWith("Гайка") && x.why.includes("защіп"))).toBe(false);
    });
  }
  for (const style of ["flip", "clip"] as const) {
    it(`защіпки (${style}) на всіх чотирьох сторонах: ззаду — повернута на 180°, нічого не перетинається`, () => {
      const p = effectiveParams(
        normalizeParams({ ...base, type: "normal", lid: { type: "overlap" }, magnets: { enabled: false }, latch: { enabled: true, style, sides: { front: true, back: true, left: true, right: true } } }),
      );
      const d = deriveGeometry(p);
      expect(d.latch!.count).toBe(4);
      expect(d.latch!.instances.map((i) => i.n)).toEqual([[0, 1], [0, -1], [1, 0], [-1, 0]]);
      const s = new Scope();
      try {
        const pr = buildCase(wasm, p, s, d);
        const v = (a: typeof pr.body, b: typeof pr.body) => s.keep(a.intersect(b)).volume();
        expect(pr.latch!.decompose().length).toBe(4);
        expect(v(pr.latch!, pr.body)).toBeLessThan(0.01);
        expect(v(pr.latch!, pr.lid!)).toBeLessThan(0.01);
        // Кожна защіпка — біля своєї стінки (габарит назовні з усіх боків).
        const bb = pr.latch!.boundingBox();
        expect(bb.max[1]).toBeGreaterThan(d.shell.width / 2);
        expect(bb.min[1]).toBeLessThan(-d.shell.width / 2);
        expect(bb.max[0]).toBeGreaterThan(d.shell.length / 2);
        expect(bb.min[0]).toBeLessThan(-d.shell.length / 2);
      } finally {
        s.free();
      }
    });
  }

  it("защіпки: ззаду при завісах не ставляться; на сторону — скільки вміщається", () => {
    const p = normalizeParams({ ...base, lid: { type: "hingeBolt" }, latch: { enabled: true, perLong: 3, perShort: 3, width: 40, sides: { front: true, back: true, left: true, right: false } } });
    const d = deriveGeometry(p);
    expect(d.latch!.backSkipped).toBe(true);
    expect(d.latch!.sides.map((q) => q.side)).toEqual(["front", "left"]);
    const left = d.latch!.sides.find((q) => q.side === "left")!;
    expect(left.n).toBe(left.fit);
    expect(left.fit).toBeLessThan(3);
    expect(d.warnings.latch.some((w) => w.includes("Ззаду завіси"))).toBe(true);
    expect(d.warnings.latch.some((w) => w.includes("«ліво і право»") && w.includes("обмежено"))).toBe(true);
  });
  it("защіпка з гачком: ширина — як задано (до 34 мм), вушка розходяться, гвинт довшає", () => {
    const at = (width: number) => {
      const p = effectiveParams(normalizeParams({ ...base, lid: { type: "hingeBolt" }, latch: { enabled: true, style: "clip", width } }));
      const d = deriveGeometry(p);
      const s = new Scope();
      try {
        const bb = buildCase(wasm, p, s, d).latch!.boundingBox();
        return { w: bb.max[0] - bb.min[0], pair: d.latch!.pair!, screw: d.latch!.screwLength, warn: d.warnings.latch.some((x) => x.includes("не ширша")) };
      } finally {
        s.free();
      }
    };
    const a = at(14);
    const b = at(30);
    const c = at(40);
    expect(a.w).toBeCloseTo(14, 1);
    expect(b.w).toBeCloseTo(30, 1);
    expect(b.pair - a.pair).toBeCloseTo(16, 3);
    expect(b.screw).toBeGreaterThan(a.screw);
    // Гвинт проходить ближнє вушко й зазор і заходить у дальнє.
    expect(c.screw).toBeGreaterThanOrEqual(c.pair - 3 / 2 + 2 - 3 / 2);
    expect(c.w).toBeCloseTo(34, 1);
    expect(c.warn).toBe(true);
    expect(b.warn).toBe(false);
  });
  it("защіпки: відстань між осями — задана, симетрично від середини; обмежена вушками й кутом", () => {
    const d = (gapLong: number, perLong = 2) => deriveGeometry(normalizeParams({ ...base, type: "normal", length: perLong > 2 ? 250 : base.length, latch: { enabled: true, perLong, gapLong } }));
    const auto = d(0).latch!;
    const set = d(50).latch!;
    expect(set.instances.map((i) => i.at)).toEqual([-25, 25]);
    expect(set.sides[0].gap).toBe(50);
    expect(auto.sides[0].gap).not.toBe(50);
    const three = d(40, 3).latch!;
    expect(three.instances.map((i) => i.at)).toEqual([-40, 0, 40]);
    // Замало — вушка торкаються; забагато — на заокругленні кута.
    const tight = d(5);
    expect(tight.latch!.sides[0].gap).toBeGreaterThan(5);
    expect(tight.warnings.latch.some((w) => w.includes("торкаються вушка"))).toBe(true);
    const wide = d(250);
    expect(wide.latch!.sides[0].gap).toBeLessThan(250);
    expect(wide.warnings.latch.some((w) => w.includes("заокруглення кута"))).toBe(true);
  });
});

describe("отвори для рук у захищеного", () => {
  it("прорізають і пояс із ребрами: крізь отвір порожньо до зовнішньої грані поясу", () => {
    const p = effectiveParams(normalizeParams({ type: "rugged", length: 137, width: 135, height: 101, lid: { type: "hingeBolt" }, handHoles: { enabled: true, side: "short", width: 50, height: 19, offset: 6 } }));
    const d = deriveGeometry(p);
    const s = new Scope();
    try {
      const body = buildCase(wasm, p, s, d).body;
      expect(body.decompose().length).toBe(1);
      const hh = p.handHoles;
      const zc = d.seamZ - hh.offset - hh.height / 2;
      const x0 = p.length / 2 - 0.5;
      const x1 = d.shell.length / 2 + d.variant.out + 0.5;
      const probe = s.keep(s.keep(wasm.Manifold.cube([x1 - x0, hh.width - hh.height, hh.height - 2], true)).translate([(x0 + x1) / 2, 0, zc]));
      // Отвір справді заходить у пояс (інакше тест нічого не перевіряє).
      expect(zc + hh.height / 2).toBeGreaterThan(d.seamZ - BAND.h - d.variant.out);
      expect(s.keep(body.intersect(probe)).volume()).toBeLessThan(1e-3);
      expect(s.keep(body.intersect(s.keep(probe.mirror([1, 0, 0])))).volume()).toBeLessThan(1e-3);
    } finally {
      s.free();
    }
  });
});
