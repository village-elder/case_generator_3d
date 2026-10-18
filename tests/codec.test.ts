import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { BASE_FIELDS, crc8, decodeCase, encodeCase, FEATURES, fieldBits, type FeatureDef, type FieldDef } from "../src/model/codec.js";
import { codecMarkdown } from "../src/model/codec-doc.js";
import { normalizeParams, type RawParams } from "../src/model/params.js";
import { DEFAULT_PARAMS, DIVIDER_TYPES, LID_TYPES, type CaseParams } from "../src/model/schema.js";
import { decodeParams, encodeParams } from "../src/url-state.js";

const round = (p: CaseParams) => decodeCase(encodeCase(p).hex);

describe("кодек посилання", () => {
  it("типовий кейс — 30 16-вих цифр", () => {
    const p = normalizeParams(DEFAULT_PARAMS);
    const { hex } = encodeCase(p);
    expect(hex).toMatch(/^[0-9a-f]+$/);
    expect(hex.length).toBe(30);
    expect(round(p)).toEqual(p);
    expect(decodeParams(`?${encodeParams(p)}`)).toEqual(p);
  });

  it("усі типи кришок і перегородок, усі фічі — цикл без втрат", () => {
    const sets: RawParams[] = [
      { type: "reinforced", length: 187, width: 93, height: 61, wall: 4.3, floor: 2.7 },
      { lid: { type: "none", stackLip: 4, stackGap: 0.5 } },
      { lid: { type: "overlap", heightAuto: false, height: 7, lipAuto: false, lip: 6, lipGap: 0.3 } },
      { lid: { type: "hingeBolt", heightAuto: false, height: 9 } },
      { lid: { type: "sliding", slideThickness: 3, slideDepth: 2.5, slideGap: 0.4, slideDetent: false, slideFinger: true } },
      { lid: { type: "hingeBolt", hingeBolt: "M4", hingeWidth: 33 } },
      { lid: { type: "hingePrinted", hingeAxle: 7, hingeGap: 0.3, hingeWidth: 22 } },
      { screws: { enabled: true, size: "M5", ear: 17, countersunk: true, left: 2, right: 2, back: 1, front: 2, spanShort: 50, spanLong: 70 } },
      { screws: { enabled: true, size: "M2", ear: 10, left: 1, right: 1 } },
      {
        dividers: { type: "fixed", rows: 2, cols: 3, low: true, lid: true },
        tray: { enabled: true, tiers: [{ floor: 2.2, wall: 1.8, rim: 7, rows: 3, cols: 2, removed: ["v0_0", "h1_1"], manual: true, height: 4, scoop: true }] },
      },
      { dividers: { type: "bins", low: true }, tray: { enabled: true, tiers: [{ rows: 1, cols: 1 }] } },
      { floorMounts: { enabled: true, screw: 5, head: "cyl", count: 4, spanX: 70, spanY: 30 } },
      { floorMounts: { enabled: true, screw: 3, count: 2, spanX: 90 } },
      { standoffs: { enabled: true, boards: [{ size: "M2.5", hole: "insert", height: 9, spanX: 70, spanY: 35, count: 2 }] } },
      {
        length: 200,
        standoffs: {
          enabled: true,
          boards: [
            { size: "M2", hole: "self", height: 5, spanX: 30, spanY: 20, count: 4, x: -50, y: 10 },
            { size: "M3", hole: "insert", height: 12, spanX: 40, spanY: 25, count: 2, x: 45, y: -8 },
            { size: "M2.5", spanX: 20, spanY: 20, x: 0, y: 0 },
            { size: "M3", spanX: 12, spanY: 12, x: 80, y: 20 },
          ],
        },
      },
      { handHoles: { enabled: true, side: "long", width: 60, height: 20, offset: 8 } },
      { cutout: { enabled: true, side: "short", count: 1, width: 45, depth: 30, radius: 12 } },
      { perforation: { enabled: true, pattern: "slot", size: 6, bridge: 4, margin: 10, walls: false, floor: true, lid: true } },
      { latch: { enabled: true, sides: { front: false, left: true, right: true }, screw: "M2.5", width: 27 } },
      { latch: { enabled: true, perLong: 2, width: 18 } }, { latch: { enabled: true, sides: { front: true, back: true, left: true, right: false }, perLong: 3, perShort: 2, width: 12 } },
      ...DIVIDER_TYPES.filter((t) => t.id !== "none").map((t) => ({
        dividers: { type: t.id, rows: 3, cols: 4, removed: ["v0_1", "h1_2", "h0_0"], low: true, scoop: true },
      })),
      { magnets: { enabled: false }, handle: { enabled: false } },
      { dividers: { type: "removable", rows: 2, cols: 2, manual: true, height: 17 } },
    ];
    for (const raw of sets) {
      const p = normalizeParams(raw);
      expect(round(p)).toEqual(p);
    }
    expect(LID_TYPES.length).toBeLessThanOrEqual(8); // 3 біти типу кришки
  });

  it("випадкові набори — цикл без втрат; довільні — ідемпотентні", () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
    const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
    for (let i = 0; i < 300; i++) {
      // Параметри фічі — лише коли вона ввімкнена (вимкнені в посилання не пишуться).
      const mag = rnd() > 0.5;
      const hnd = rnd() > 0.5;
      const scr = rnd() > 0.5;
      const count = pick([2, 4] as const);
      const perf = rnd() > 0.5;
      const dv = pick(DIVIDER_TYPES.map((t) => t.id));
      const p = normalizeParams({
        type: pick(["normal", "reinforced"] as const),
        length: int(20, 330),
        width: int(20, 320),
        height: int(10, 325),
        wall: int(18, 60) / 10,
        floor: int(12, 60) / 10,
        lid: { type: pick(LID_TYPES.map((l) => l.id)) },
        magnets: mag ? { enabled: true, diameter: pick([3, 4, 5, 6, 7, 8, 10, 12] as const), thickness: pick([1, 2, 3, 4] as const) } : { enabled: false },
        handle: hnd ? { enabled: true, length: int(40, 200), height: int(15, 35) } : { enabled: false },
        screws: scr
          ? count === 4
            ? { enabled: true, ear: int(8, 25), left: pick([0, 1] as const), right: 2, back: pick([0, 1] as const), front: 2, spanShort: int(16, 120), spanLong: int(16, 120) }
            : { enabled: true, ear: int(8, 25), left: 1, right: pick([0, 1] as const), back: pick([0, 1] as const), front: 0 }
          : { enabled: false },
        perforation: perf ? { enabled: true, lid: rnd() > 0.5, floor: rnd() > 0.5, size: int(4, 15) } : { enabled: false },
        dividers: dv === "none" ? { type: "none" } : { type: dv, rows: int(1, 8), cols: int(1, 8), removed: ["v0_0", "h0_0", "v1_1"], low: rnd() > 0.5 },
      });
      expect(round(p)).toEqual(p);
      // Довільний набір (вимкнені фічі з нетиповими значеннями): після першого
      // циклу — канонічний, далі не змінюється.
      const q = normalizeParams({ ...p, handle: { ...p.handle, enabled: false, length: int(40, 100) } });
      expect(round(round(q))).toEqual(round(q));
    }
  });

  it("пошкоджене посилання відкидається (CRC), читання — типові параметри", () => {
    const { hex } = encodeCase(normalizeParams({ length: 150 }));
    expect(() => decodeCase(hex)).not.toThrow();
    const flipped = hex.slice(0, 5) + (hex[5] === "a" ? "b" : "a") + hex.slice(6);
    expect(() => decodeCase(flipped)).toThrow(/пошкоджене/);
    expect(decodeParams(`?c=${flipped}`)).toEqual(normalizeParams(DEFAULT_PARAMS));
    expect(crc8("")).toBe("00");
  });

  it("реєстр: унікальні ID 0x1…0x10E (без виведеного 0xE), у кожного поля є біти", () => {
    const ids = FEATURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => id >= 1 && id <= 0x10e && id !== 0xe)).toBe(true);
    for (const f of [...BASE_FIELDS, ...FEATURES.flatMap((x) => x.fields)]) expect(fieldBits(f.type).bits).toBeGreaterThan(0);
  });

  it("docs/URL_CODEC.md збігається з реєстром (оновити: npm run docs:codec)", () => {
    const md = codecMarkdown();
    if (process.env.CODEC_DOC === "write") writeFileSync("docs/URL_CODEC.md", md);
    expect(readFileSync("docs/URL_CODEC.md", "utf8")).toBe(md);
  });
});

describe("сумісність посилань", () => {
  const links = JSON.parse(readFileSync(new URL("./fixtures/links.json", import.meta.url), "utf8")) as { name: string; raw: RawParams; link: string }[];
  for (const l of links) {
    it(`збережене посилання відкривається: ${l.name}`, () => {
      expect(decodeParams(l.link)).toEqual(normalizeParams(l.raw));
    });
  }

  const p = normalizeParams({ magnets: { enabled: true, diameter: 6, thickness: 2 }, latch: { enabled: true } });
  const decodeHex = (hex: string) => decodeParams(`?c=${hex}`);

  it("новіша версія: незнайомий запис (і розширений ID) пропускається", () => {
    const extra: FeatureDef = { id: 0x20, key: "future", label: "Майбутня фіча", present: () => true, fields: [{ key: "length", label: "щось", type: { kind: "range", spec: { min: 0, max: 1000, step: 1 } } }] };
    const { hex } = encodeCase(p, [...FEATURES, extra]);
    expect(decodeHex(hex)).toEqual(p);
  });

  it("новіша версія: дописані в кінець запису поля не заважають", () => {
    const feats = FEATURES.map((f) => (f.key === "magnets" ? { ...f, tail: [{ key: "magnets.enabled", label: "нове поле", type: { kind: "bool" } } as FieldDef, { key: "latch.width", label: "ще одне", type: { kind: "range", spec: { min: 0, max: 255, step: 1 } } } as FieldDef] } : f));
    expect(decodeHex(encodeCase(p, feats).hex)).toEqual(p);
  });

  it("старіша версія: поле, якого ще не було, — типове", () => {
    const feats = FEATURES.map((f) => (f.key === "magnets" ? { ...f, fields: f.fields.filter((x) => x.key !== "magnets.thickness") } : f));
    const got = decodeHex(encodeCase(p, feats).hex);
    expect(got.magnets.diameter).toBe(6);
    expect(got.magnets.thickness).toBe(DEFAULT_PARAMS.magnets.thickness);
    expect(got.latch).toEqual(p.latch);
  });
});
