/**
 * src/model/bom.ts — «Комплект» (артборд 03, вкладка внизу панелі): що
 * друкується (файли архіву, кількість, як класти на стіл) і що докупити
 * (магніти, гвинти, гайки, термовставки — розмір, кількість, навіщо).
 * Однакові покупні деталі (назва + розмір) зводяться в один рядок.
 * Рахується з тих самих параметрів, що й модель (effectiveParams + Derived);
 * текстова версія кладеться в ZIP як комплект.txt.
 */
import { activeRemoved, hasBinMat, pieces, regions } from "./dividers.js";
import { buildableParams, deriveGeometry, magnetCorners, staticHandleScrew, type Derived } from "./params.js";
import { FOLD, WALL_SIDES, type CaseParams } from "./schema.js";

export interface BomPrint {
  name: string;
  file: string;
  q: number;
  note: string;
}

export interface BomBuy {
  name: string;
  spec: string;
  q: number;
  why: string;
}

export interface Bom {
  print: BomPrint[];
  buy: BomBuy[];
}

/** Комплект для ефективних параметрів p (несумісне з кришкою вже вимкнено). */
export function bom(p0: CaseParams, d0: Derived): Bom {
  // Як і в моделі: деталей у конфлікті в комплекті немає.
  const p = buildableParams(p0, d0);
  const d = p === p0 ? d0 : deriveGeometry(p);
  const print: BomPrint[] = [];
  const buy: BomBuy[] = [];
  const lid = p.lid.type !== "none";

  print.push({ name: "Корпус", file: "корпус.stl", q: 1, note: "дном донизу" });
  if (lid) {
    const note = p.lid.type === "sliding" ? "як лежить" : p.lid.type === "hingePrinted" ? "стелею донизу, разом із втулками завіс" : "стелею донизу";
    print.push({ name: "Кришка", file: "кришка.stl", q: 1, note });
  }
  if (p.handle.enabled && lid) {
    const fold = p.handle.type === "fold";
    print.push({ name: fold ? "Складна ручка" : "Ручка", file: "ручка.stl", q: 1, note: fold ? "пласко" : "боком, профілем на столі" });
  }
  if (d.latch) print.push({ name: d.latch.fin ? "Защіпка з гачком" : "Защіпка", file: "защіпка.stl", q: d.latch.count, note: d.latch.fin ? "боком" : "на торці" });
  if (d.sideHandles) {
    const n = d.sideHandles.sides.length;
    if (d.sideHandles.fold) print.push({ name: "Бічна ручка (складна)", file: "бічна-ручка.stl", q: n, note: "пласко; вушка — разом із корпусом" });
    else print.push({ name: "Бічна ручка", file: "бічна-ручка.stl", q: n, note: "верхом на столі; обидві однакові" });
  }

  if (d.tray) print.push({ name: "Лоток", file: "лоток.stl", q: 1, note: "дном донизу" });
  if (d.dividers && p.dividers.type === "bins") {
    const n = regions(p.dividers.rows, p.dividers.cols, activeRemoved(p)).length;
    print.push({ name: "Вкладиші", file: "вкладиш-….stl", q: n, note: "відкритими догори; однакові — один файл із кількістю" });
  }
  if (d.dividers && hasBinMat(p)) print.push({ name: "Сітка на дні", file: "сітка-дна.stl", q: 1, note: "як лежить; кладеться на дно, вкладиші — на неї" });
  if (d.dividers && p.dividers.type === "grid") {
    const n = p.dividers.rows - 1 + p.dividers.cols - 1;
    if (n > 0) print.push({ name: "Планки решітки", file: "планка-….stl", q: n, note: "пласко; однакові — один файл із кількістю" });
  }
  if (d.dividers && p.dividers.type === "removable") {
    const n = pieces(p).length;
    if (n > 0) print.push({ name: "Перегородки", file: "перегородка-….stl", q: n, note: "напрямними догори; однакові — один файл із кількістю" });
  }

  if (p.magnets.enabled && lid) {
    const n = magnetCorners(p).length;
    buy.push({
      name: "Магніт неодимовий",
      spec: `Ø${p.magnets.diameter} × ${p.magnets.thickness} мм`,
      q: 2 * n,
      why: `${n} у корпусі + ${n} у кришці`,
    });
  }
  if (d.hinge && !d.hinge.printed) {
    const n = d.hinge.xs.length;
    buy.push({ name: "Гвинт DIN 912", spec: `${p.lid.hingeBolt} × ${d.hinge.boltLength}`, q: n, why: d.hinge.fin ? "вісь завіс (у різьбу у вушках кришки)" : "вісь завіс" });
    if (p.lid.hingeNut && !d.hinge.fin) buy.push({ name: "Гайка DIN 934", spec: p.lid.hingeBolt, q: n, why: "завіси" });
  }
  if (d.latch) {
    if (d.latch.fin) {
      buy.push({ name: "Гвинт DIN 912", spec: `${d.latch.screw} × ${d.latch.screwLength}`, q: 2 * d.latch.count, why: "вісь защіпки й зачіп кришки, у різьбу у вушках" });
    } else {
      buy.push({ name: "Гвинт DIN 912", spec: `${p.latch.screw} × ${d.latch.screwLength}`, q: d.latch.count, why: "вісь защіпки" });
      if (p.latch.nut) buy.push({ name: "Гайка DIN 934", spec: p.latch.screw, q: d.latch.count, why: "защіпка" });
    }
  }
  if (d.sideHandles) {
    const n = 2 * d.sideHandles.sides.length;
    if (d.sideHandles.fold) {
      const why = d.sideHandles.thin ? "вісь складних бічних ручок, 2 на ручку (у різьбу у вушках)" : "вісь складних бічних ручок, 2 на ручку";
      buy.push({ name: "Гвинт DIN 912", spec: `${p.sideHandles.screw} × ${d.sideHandles.bolt}`, q: n, why });
      if (d.sideHandles.nutOn) buy.push({ name: "Гайка DIN 934", spec: p.sideHandles.screw, q: n, why: "у внутрішніх вушках бічних ручок" });
    } else {
      buy.push({ name: "Гвинт DIN 912", spec: `${p.sideHandles.screw} × ${d.sideHandles.screwLength}`, q: n, why: d.sideHandles.nutOn ? "бічні ручки, 2 на ручку" : "бічні ручки, 2 на ручку (у різьбу в стінці)" });
      if (d.sideHandles.nutOn) buy.push({ name: "Гайка DIN 934", spec: p.sideHandles.screw, q: n, why: "бічні ручки, у гніздах стінки зсередини" });
    }
  }

  if (p.handle.enabled && lid) {
    if (p.handle.type === "fold") {
      buy.push({ name: "Гвинт DIN 912", spec: `${p.handle.screw} × ${FOLD.screwLen}`, q: 2, why: p.handle.nut ? "вісь складної ручки" : "вісь складної ручки (нарізає різьбу у вушку)" });
      if (p.handle.nut) buy.push({ name: "Гайка DIN 934", spec: p.handle.screw, q: 2, why: "у вушках складної ручки" });
    } else {
      const sc = staticHandleScrew(p, d.floor);
      buy.push({ name: sc.csk ? "Гвинт потай DIN 7991" : "Гвинт DIN 912", spec: `${p.handle.screw} × ${sc.len}`, q: 2, why: p.handle.nut ? "ручка, знизу кришки" : "ручка, знизу кришки (у різьбу в стійках)" });
      if (p.handle.nut) buy.push({ name: "Гайка DIN 934", spec: p.handle.screw, q: 2, why: "у гніздах стійок ручки" });
    }
  }
  if (p.screws.enabled) {
    const n = WALL_SIDES.reduce((a, s) => a + p.screws[s], 0);
    if (n > 0) {
      buy.push({
        name: p.screws.countersunk ? "Гвинт / саморіз з потайною головкою" : "Гвинт / саморіз",
        spec: `${p.screws.size}, довжина за місцем`,
        q: n,
        why: "зовнішні вушка — до поверхні",
      });
    }
  }
  if (p.floorMounts.enabled) {
    buy.push({
      name: p.floorMounts.head === "csk" ? "Шуруп / гвинт з потайною головкою" : "Шуруп / гвинт",
      spec: `Ø${p.floorMounts.screw}, довжина за місцем`,
      q: p.floorMounts.count,
      why: "отвори в дні",
    });
  }
  if (p.standoffs.enabled) {
    p.standoffs.boards.forEach((b, i) => {
      const tag = p.standoffs.boards.length > 1 ? ` · плата ${i + 1}` : "";
      if (b.hole === "insert") {
        buy.push({ name: "Термовставка латунна", spec: b.size, q: b.count, why: `стійки під плату${tag}` });
        buy.push({ name: "Гвинт DIN 7985", spec: `${b.size} × 6`, q: b.count, why: `плата${tag}` });
      } else {
        buy.push({ name: "Саморіз для пластику", spec: b.size, q: b.count, why: `плата${tag}` });
      }
    });
  }
  return { print, buy: mergeBuy(buy) };
}

/**
 * Однакові деталі (назва й розмір) — одним рядком: кількість сумується, у
 * «навіщо» — кожне призначення зі своєю кількістю, щоб купити одним пакетом.
 */
function mergeBuy(buy: BomBuy[]): BomBuy[] {
  const groups = new Map<string, BomBuy[]>();
  for (const x of buy) {
    const key = `${x.name}\u0000${x.spec}`;
    const g = groups.get(key);
    if (g) g.push(x);
    else groups.set(key, [x]);
  }
  return [...groups.values()].map((g) =>
    g.length === 1 ? g[0] : { ...g[0], q: g.reduce((a, x) => a + x.q, 0), why: g.map((x) => `${x.why} — ${x.q}`).join("; ") },
  );
}

/** Кількість деталей для друку й сторонніх деталей (бейджі вкладки). */
export function bomCounts(b: Bom): { print: number; buy: number } {
  return { print: b.print.reduce((a, x) => a + x.q, 0), buy: b.buy.reduce((a, x) => a + x.q, 0) };
}

/** Текст комплект.txt для архіву. */
export function bomText(b: Bom, title: string): string {
  const lines = [`Комплект — ${title}`, "", "ДРУКУЄТЬСЯ (файли в архіві)"];
  for (const x of b.print) lines.push(`  ${x.name} — ${x.file} × ${x.q} (${x.note})`);
  lines.push("", "ДОКУПИТИ — сторонні деталі");
  if (!b.buy.length) lines.push("  Нічого не потрібно — кейс повністю друкований.");
  for (const x of b.buy) lines.push(`  ${x.name} ${x.spec} × ${x.q} — ${x.why}`);
  return lines.join("\n") + "\n";
}
