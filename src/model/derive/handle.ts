/** Ручка на кришці: межі, кріплення статичної, розкладка складної. */
import { magnetCorners } from "./magnets.js";
import { type CaseParams, FOLD, isHinged, isSlidingLid, FOLD_MARGIN, FOLD_MIN_LENGTH, HANDLE_LENGTH, HANDLE_POST, HANDLE_MARGIN, HANDLE_RECESS, HANDLE_SCREW, type HandleType, handleHardware, handleThickMin, PRINT } from "../schema.js";

/** Максимальна довжина ручки для заданої внутрішньої довжини кейса (складна — з місцем під штифти). */
export function handleMaxLength(length: number, type: HandleType = "fixed"): number {
  return Math.max(HANDLE_LENGTH.min, length - (type === "fold" ? FOLD_MARGIN : HANDLE_MARGIN));
}

/** Ширина ніжок ручки: задана; статичній з M4 — не вужча за 10 (гайка в стійці). */
export function handlePostOf(h: Pick<CaseParams["handle"], "type" | "screw" | "post">): number {
  return Math.max(h.post, h.type === "fixed" && h.screw === "M4" ? 10 : HANDLE_POST.min);
}
export const handlePost = (p: CaseParams): number => handlePostOf(p.handle);

/**
 * Найменша ширина ручки: між ніжками складної — бобишки острівця й місце
 * під шестигранник (як 60 за ніжок 10), статичної — проріз від 20 мм.
 */
export function handleMinLength(type: HandleType, post: number): number {
  return type === "fold" ? FOLD_MIN_LENGTH + 2 * (post - 10) : Math.max(HANDLE_LENGTH.min, 20 + 2 * post);
}

/** Ширина хвату: задана, не більша за висоту (від кришки чи осі) − 5. */
export const handleBarFor = (p: CaseParams, height: number): number => Math.min(p.handle.bar, height - 5);

/**
 * Статична ручка на гвинтах: довжина гвинта (стандартна, кратна ряду) —
 * крізь кришку (з бобишкою чи пластину висувної) і гайку в стійці ручки + 0,5
 * (без гайки — у різьбу в стійці на tapLen);
 * csk — потайна головка (висувна чи насувна кришка), інакше циліндрична у втопленні.
 * through — товщина, яку проходить гвинт до ручки (від опори головки).
 */
export function staticHandleScrew(p: CaseParams, floor: number): { len: number; csk: boolean; through: number } {
  // Висувна й насувна — пластина без бобишок (бобишки зачепили б стінку).
  const csk = isSlidingLid(p.lid.type);
  const hw = handleHardware(p.handle.screw);
  const through = csk ? (p.lid.type === "sliding" ? p.lid.slideThickness : floor) : floor + PRINT.handleBossHeight - hw.capDepth;
  // З гайкою — крізь гайку + 0,5; без — у різьбу в стійці на tapLen.
  const need = through + (p.handle.nut ? hw.nutH + 0.5 : hw.tapLen);
  const len = HANDLE_SCREW.lengths.find((l) => l >= need) ?? HANDLE_SCREW.lengths[HANDLE_SCREW.lengths.length - 1];
  return { len, csk, through };
}

/** Товщина ручки (статичної й складної); статична з M4 — не тонша за 10 (гайка в стійці). */
export const handleThickness = (p: CaseParams): number => Math.max(p.handle.thickness, handleThickMin(p.handle.type, p.handle.screw));

/** Глибина ніші складної ручки від верху кришки: заглиблення + товщина + зазор. */
export const foldNicheDepth = (p: CaseParams): number => p.handle.recess + handleThickness(p) + FOLD.gap;

/**
 * Чи потрібен канал у низу стелі для головки гвинта й ключа: вісь на
 * заглиблення + T/2 нижче верху; головка (з зазором 0,3) має вміститися під
 * стелею завтовшки floor. minRecess — з якого заглиблення (крок 0,5) каналу
 * немає; minThickness — з якої товщини ручки (за поточного заглиблення).
 */
export function foldChannel(p: CaseParams, floor: number): { needed: boolean; minRecess: number; minThickness: number } {
  const need = handleHardware(p.handle.screw).head / 2 + 0.3 + floor; // від верху кришки до верху головки (з зазором)
  const over = need - handleThickness(p) / 2; // потрібне заглиблення за цієї товщини
  const minRecess = Math.max(0, Math.ceil(over / HANDLE_RECESS.step - 1e-9) * HANDLE_RECESS.step);
  // Товщина, з якою канал не потрібен за цього заглиблення.
  const minThickness = Math.ceil(2 * (need - p.handle.recess) - 1e-9);
  return { needed: p.handle.recess < over - 1e-9, minRecess, minThickness };
}

/**
 * Складна ручка в плані: Hb — від осі до зовнішнього краю хвату (піднята
 * стоїть на висоту хвату над кришкою), bar — товщина хвату, openW — проріз
 * між ногами; xi — торець острівця біля ноги; bossY — піврозмір бобишок і
 * смуги блоку біля осі поперек неї; rOut / rIn — радіуси півкіл
 * під пальці зовні й усередині хвату (обмежені шириною кришки й бобишкою
 * біля осі; 0 — не вміщаються); back — на скільки край острівця біля хвату
 * відсунуто понад зазор, щоб хват, відкриваючись, його не зачепив.
 */
export function foldLayout(p: CaseParams): { Hb: number; bar: number; openW: number; xi: number; bossY: number; rOut: number; rIn: number; back: number; dir: 1 | -1 } {
  const T = handleThickness(p);
  const g = FOLD.gap;
  const Hb = p.handle.height + T / 2;
  const bar = handleBarFor(p, Hb);
  const post = handlePost(p);
  const openW = p.handle.length - 2 * post;
  const xi = openW / 2 - g;
  // Хват повертається навколо осі; найближча до неї його точка — біля
  // заокруглень прорізу, на радіусі r (з зазором). Над віссю ручка
  // стоїть на H (заглиблення + T/2) — острівець під нею має лишитися в
  // межах r: його край відсунуто на r − √(r² − H²) (прямовисно, по всій ніші).
  const rc = Math.min(3, post / 3);
  const r = Hb - bar - rc - g;
  const H = p.handle.recess + T / 2;
  const back = H < r ? Math.ceil((r - Math.sqrt(r * r - H * H)) * 20) / 20 : Math.max(0, r);
  const rOut = Math.max(0, Math.min(FOLD.finger, p.width / 2 - PRINT.minWall - 1 - Hb - g));
  // Бобишки біля осі — завширшки як смуга блоку навколо кінців ніг (без «горба»).
  const bossY = T / 2 + g + PRINT.minWall;
  const rIn = Math.max(0, Math.min(FOLD.finger, openW / 2 - g - 1, Hb - bar - g - back - bossY - 1));
  // Складена лежить уперед (+y); із завісами й магнітами — назад, до завіс:
  // магніти тоді спереду, і ніша з блоком не заходить на їхні консолі.
  const dir = isHinged(p.lid.type) && p.magnets.enabled ? -1 : 1;
  return { Hb, bar, openW, xi, bossY, rOut: rOut >= 3 ? rOut : 0, rIn: rIn >= 3 ? rIn : 0, back, dir };
}

/**
 * Ніша складної ручки (з блоком під нею) заходить на консолі магнітів у
 * кутах кришки з того боку, куди ручка складається: кут ніші — за межею
 * консолі і вздовж, і поперек осі (zone — сторона консолі, мм).
 */
export function foldMagnetClash(p: CaseParams, zone: number): boolean {
  if (!p.handle.enabled || p.handle.type !== "fold" || !p.magnets.enabled) return false;
  const { Hb, dir } = foldLayout(p);
  const skin = PRINT.minWall + FOLD.gap;
  const sides = magnetCorners(p).filter(([, sy]) => sy === dir);
  return sides.length > 0 && p.handle.length / 2 + skin > p.length / 2 - zone && Hb + skin > p.width / 2 - zone;
}
