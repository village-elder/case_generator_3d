/** Завіси кришки. */
import type { CrossSection, Manifold } from "manifold-3d";
import { BAND, FIN, HINGE_HARDWARE, HINGE_STOP, PRINT, RUGGED, TAP_HOLE } from "../schema.js";
import { EPS, SEGMENTS } from "./core.js";
import { type Derived } from "../params.js";
import { type BuildCtx } from "./ctx.js";
import { capScrew, dia, nut, place } from "./hardware.js";

/** Завіси: втулки корпусу й кришки (друковані чи з болтом), у захищеного — вушка на парах ребер. */
/**
 * Посилений, завіси з болтами чи друковані: смуга завіси доходить до верху
 * кришки (hingeStripZ), а ребро на задній стінці (центр x, з галтелями) — під
 * її сегментом: на кришці ребра там немає (ні шматка над смугою, ні скосу).
 * Смуга нижче — ребро є, зі своїм скосом угорі (смугу він не дістає).
 */
export function ribUnderLidHinge(d: Derived, x: number): boolean {
  const hg = d.hinge;
  if (!hg || hg.fin || d.variant.ribs !== "grid") return false;
  if (hingeStripZ({ d, oW: d.shell.width, oH: d.shell.height }).lidTop < d.shell.height) return false;
  const half = PRINT.ribWidth / 2 + PRINT.ribFillet;
  return hg.xs.some((cx) => {
    const m0 = cx - hg.width / 2 + hg.segment + hg.gap;
    return x + half > m0 && x - half < m0 + hg.segment;
  });
}

/**
 * Висота смуг завіс на стінці: кришки — до lidTop, корпусу — від bodyBottom
 * (дотична до втулки під 45°, не за верх кришки / низ корпусу). Посилений:
 * смуга, що підходить до краю ближче за глибину скосу ребра (клин — до 1 мм
 * за ребром, плюс фаска), іде до самого краю — фаска краю йде по її контуру,
 * ребро під нею без свого скосу (див. chamfer, hingeSplit).
 */
export function hingeStripZ(c: Pick<BuildCtx, "d" | "oW" | "oH">): { lidTop: number; bodyBottom: number } {
  const hg = c.d.hinge!;
  const reach = -c.oW / 2 - hg.axisY;
  const clear = c.d.variant.ribs === "grid" ? PRINT.ribDepth + 1 + PRINT.edgeChamfer + 0.5 : 0;
  let lidTop = Math.min(hg.axisZ + reach + hg.lidKnuckle * Math.SQRT2, c.oH);
  if (lidTop > c.oH - clear) lidTop = c.oH;
  let bodyBottom = Math.max(0, hg.axisZ - (reach + hg.knuckle * Math.SQRT2));
  if (bodyBottom < clear) bodyBottom = 0;
  return { lidTop, bodyBottom };
}

export function hinges(c: BuildCtx, body: Manifold, lid: Manifold): { body: Manifold; lid: Manifold } {
  const { p, d, k, Manifold, CrossSection, oW, oH, t, zs, prism, box, union, diff, HW, hw, sealOn, sealRing } = c;
  if (d.hinge) {
    const hg = d.hinge;
    const ay = hg.axisY;
    const az = hg.axisZ;
    const g = hg.gap;
    const yWall = -oW / 2;
    const reach = yWall - ay; // від осі до зовнішньої площини стінки
    const alongX = (rad: number, x0: number, x1: number, segs = SEGMENTS) =>
      k(k(k(Manifold.cylinder(x1 - x0, rad, rad, segs)).rotate([0, 90, 0])).translate([x0, ay, az]));
    const { lidTop, bodyBottom } = hingeStripZ(c);
    const knuckle = (x0: number, x1: number, up: boolean, R: number): Manifold => {
      const z0 = up ? az : bodyBottom;
      // Смуга до верху кришки (посилений): біля стінки — до низу фаски верху,
      // далі грань смуги переходить у фаску стінки без V-виїмки (конус фаски
      // по лінії стінки зрізає й назовні).
      const z1 = up ? (lidTop >= oH && d.variant.ribs === "grid" ? oH - PRINT.edgeChamfer : lidTop) : az;
      const strip = box([x1 - x0, 0.5 + EPS, z1 - z0], [(x0 + x1) / 2, yWall + 0.25, (z0 + z1) / 2]);
      // Скіс до стінки — лише від «своєї» половини циліндра (корпус — нижня,
      // кришка — верхня), інакше hull заходить за площину стику до іншої деталі.
      const cylFull = alongX(R, x0, x1);
      const halfBox = box([x1 - x0 + 2, 2 * R + 2, R + 1], [(x0 + x1) / 2, ay, up ? az + (R + 1) / 2 : az - (R + 1) / 2]);
      const half = k(cylFull.intersect(halfBox));
      const kn = k(Manifold.union(k(Manifold.hull([half, strip])), cylFull));
      // Низький кейс: втулки не нижче столу й не вище стелі кришки.
      return up ? k(kn.trimByPlane([0, 0, -1], -oH)) : k(kn.trimByPlane([0, 0, 1], 0));
    };
    /** Багатокутник у площині (y, z) відносно осі → призма вздовж x. */
    const yzPrism = (pts: [number, number][], x0: number, x1: number): Manifold =>
      k(k(k(k(new CrossSection([pts], "Positive").extrude(x1 - x0)).rotate([0, 90, 0])).rotate([90, 0, 0])).translate([x0, ay, az]));
    const bodyK: Manifold[] = [];
    const lidK: Manifold[] = [];
    const bodyCut: Manifold[] = [];
    const lidCut: Manifold[] = [];
    const axles: Manifold[] = [];
    // Захищений: профілі в площині ребра (u — від поясу назовні, v — від
    // стику догори) → тіло вздовж x від x0 до x1 біля передньої стінки, для
    // задньої — дзеркально (див. RUGGED).
    const uo = oW / 2 + d.variant.out;
    const finSolid = (pts: [number, number][], circles: [number, number][], x0: number, x1: number, back: boolean): Manifold => {
      let cs = k(new CrossSection([pts], "NonZero"));
      for (const c of circles) cs = k(cs.add(k(k(CrossSection.circle(RUGGED.R, SEGMENTS)).translate(c))));
      const m = k(k(k(cs.extrude(x1 - x0)).rotate([90, 0, 90])).translate([x0, uo, zs]));
      return back ? k(m.mirror([0, 1, 0])) : m;
    };
    for (const cx of hg.xs) {
      if (hg.fin) {
        // Вушка кришки — по ребрах пари; кулачок корпусу — між ними. Гвинт
        // крізь усе: у вушках — під різьбу, у кулачку — вільно.
        const a = d.variant.out + 0.5; // у стінку
        const P = RUGGED.pivot;
        const eo = P + RUGGED.R;
        const ear: [number, number][] = [[-a, 0], [eo, 0], [eo, RUGGED.earV], [-a, RUGGED.earV + eo + a]];
        const kn: [number, number][] = [[-a, 0], [-a, -(RUGGED.knuckleV + eo + a)], [eo, -RUGGED.knuckleV], [eo, 0]];
        for (const dx of [-FIN.pair / 2, FIN.pair / 2]) {
          lidK.push(k(finSolid(ear, [[P, 0]], cx + dx - FIN.t / 2, cx + dx + FIN.t / 2, true).trimByPlane([0, 0, -1], -oH)));
        }
        const kw = FIN.pair - FIN.t - 2 * RUGGED.kGap;
        bodyK.push(k(finSolid(kn, [[P, 0]], cx - kw / 2, cx + kw / 2, true).trimByPlane([0, 0, 1], 0)));
        const x0 = cx - hg.width / 2;
        const x1 = cx + hg.width / 2;
        lidCut.push(alongX(TAP_HOLE[p.lid.hingeBolt] / 2, x0 - 1, x1 + 1, 32));
        bodyCut.push(alongX(hg.hole / 2, x0 - 1, x1 + 1, 32));
        if (HW) {
          const hh = HINGE_HARDWARE[p.lid.hingeBolt];
          // Болт — ззовні: головка з боку ближчого кута (як у звичайних завісах).
          const sx = cx > 0 ? 1 : -1;
          const bolt = capScrew(dia(p.lid.hingeBolt), hh.head, hh.headH, hg.boltLength);
          const pc = sx > 0 ? place(bolt, "-x", [x1 + hh.headH, ay, az]) : place(bolt, "x", [x0 - hh.headH, ay, az]);
          hw.push({ ...pc, pull: [sx, 0, 0], clear: hg.boltLength + hh.headH });
        }
        continue;
      }
      const xa = cx - hg.width / 2;
      const sgm = hg.segment;
      const m0 = xa + sgm + g;
      const m1 = m0 + sgm;
      lidK.push(knuckle(m0, m1, true, hg.lidKnuckle));
      if (!hg.printed) {
        // З болтами: болт наскрізь; головка втоплена в крайню втулку,
        // гайка — у шестигранному гнізді з іншого боку. Болт — із зовнішнього
        // краю кейса, гайка — з боку середини (у правої завіси — дзеркально).
        bodyK.push(knuckle(xa, xa + sgm, false, hg.knuckle), knuckle(m1 + g, xa + hg.width, false, hg.knuckle));
        const sd = cx > 0 ? -1 : 1; // напрямок від головки до гайки
        const headX = sd > 0 ? xa : xa + hg.width;
        const nutX = sd > 0 ? xa + hg.width : xa;
        const alongSpan = (rad: number, a0: number, a1: number, segs = 32) => alongX(rad, Math.min(a0, a1), Math.max(a0, a1), segs);
        // Без гайки — у дальньому вушку отвір під різьбу (болт нарізає її сам).
        const nutOn = p.lid.hingeNut;
        const far = nutX - sd * sgm; // внутрішня грань вушка з боку гайки
        const hole = alongSpan(hg.hole / 2, headX - sd, nutOn ? nutX + sd : far + sd * EPS);
        bodyCut.push(hole);
        lidCut.push(hole);
        bodyCut.push(alongSpan(hg.head / 2 + 0.15, headX - sd, headX + sd * hg.headH));
        bodyCut.push(
          nutOn ? alongSpan((hg.nut + 0.3) / Math.sqrt(3), nutX - sd * hg.nutDepth, nutX + sd, 6) : alongSpan(TAP_HOLE[p.lid.hingeBolt] / 2, far - sd * EPS, nutX + sd),
        );
        if (HW) {
          const hh = HINGE_HARDWARE[p.lid.hingeBolt];
          const d0 = dia(p.lid.hingeBolt);
          const dir = sd > 0 ? "x" : "-x";
          hw.push({ ...place(capScrew(d0, hg.head, hg.headH, hg.boltLength), dir, [headX, ay, az]), pull: [-sd, 0, 0], clear: hg.boltLength + hg.headH });
          if (nutOn) hw.push({ ...place(nut(d0, hg.nut, hh.nutH), dir, [nutX - sd * hg.nutDepth, ay, az]), pull: [sd, 0, 0] });
        }
        continue;
      }
      // Друковані: втулка корпусу на всю ширину завіси, а в середньому
      // сегменті від неї лишається люлька під кліпсою кришки: нижня
      // половина кільця (R кліпси + зазор … R корпусу) і клин ззаду — упор.
      // Кришка обертається до 110°, доки дотична скосу її втулки (кут α від
      // осі) не ляже на площину клина: n(α + 110°)·p = R кліпси.
      const Rl = hg.lidKnuckle;
      bodyK.push(knuckle(xa, xa + hg.width, false, hg.knuckle));
      const h = lidTop - az;
      const alpha = Math.atan2(h, reach) + Math.acos(Math.min(1, Rl / Math.hypot(reach, h)));
      const psi = alpha + (HINGE_STOP * Math.PI) / 180;
      const n: [number, number] = [Math.cos(psi), Math.sin(psi)];
      const t: [number, number] = [-n[1], n[0]];
      const B = 4 * (hg.knuckle + reach);
      // Зона, яку замітає кришка до упору: над −g (крім клина) і сектор
      // від 180° до ψ, обидві — по той бік площини упору, що й вісь.
      // Спершу — сектор/верх, потім відтинаємо все за площиною упору.
      const xEnd = sgm + 2 * g;
      const sweep = yzPrism(
        [
          [reach - EPS, -g],
          [reach - EPS, B],
          [-B, B],
          [B * Math.cos(psi), B * Math.sin(psi)],
          [(-g * Math.cos(psi)) / Math.sin(psi), -g],
        ],
        m0 - g,
        m0 - g + xEnd,
      );
      const stopSide = yzPrism(
        [
          [Rl * n[0] - B * t[0], Rl * n[1] - B * t[1]],
          [Rl * n[0] + B * t[0], Rl * n[1] + B * t[1]],
          [Rl * n[0] + B * t[0] - B * n[0], Rl * n[1] + B * t[1] - B * n[1]],
          [Rl * n[0] - B * t[0] - B * n[0], Rl * n[1] - B * t[1] - B * n[1]],
        ],
        m0 - g - EPS,
        m0 - g + xEnd + EPS,
      );
      bodyCut.push(k(sweep.intersect(stopSide)), alongX(Rl + g, m0 - g, m1 + g));
      // Вісь-стрижень між крайніми втулками.
      axles.push(alongX(hg.axle / 2, m0 - g - 0.5, m1 + g + 0.5));
      // Кліпса: отвір під вісь + проріз із заходом 45° (назад-угору, 160°),
      // через який кліпса защіпається на вісь при кришці, відкритій на ~100°.
      const bore = hg.axle / 2 + g;
      const beta = (160 * Math.PI) / 180;
      const u: [number, number] = [Math.cos(beta), Math.sin(beta)];
      const v: [number, number] = [-u[1], u[0]];
      const w = hg.slot / 2;
      const lead = 1;
      const at = (a: number, b: number): [number, number] => [a * u[0] + b * v[0], a * u[1] + b * v[1]];
      lidCut.push(
        alongX(bore, m0 - 1, m1 + 1),
        yzPrism([at(0, -w), at(Rl - lead, -w), at(Rl + 1, -w - lead - 1), at(Rl + 1, w + lead + 1), at(Rl - lead, w), at(0, w)], m0 - 1, m1 + 1),
      );
    }
    // Захищений: вушка завіс заходять у пояс — паз ущільнення прорізаємо знову.
    if (sealOn) bodyCut.push(prism(sealRing(BAND.w), zs - BAND.depth, BAND.depth + 1));
    body = union([diff(union([body, ...bodyK]), bodyCut), ...axles]);
    lid = diff(union([lid, ...lidK]), lidCut);
  }
  return { body, lid };
}
