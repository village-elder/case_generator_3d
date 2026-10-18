/** Сітка, яку дублюють стінки в кришці. */
import { type CaseParams } from "../schema.js";
import { dividerGrid, trayGridParams } from "../dividers.js";
import { type Derived } from "./types.js";

/**
 * Сітка, яку дублюють стінки в кришці: з лотком — сітка лотка (він ближче до
 * кришки), інакше — перегородок корпусу. hx, hy — піврозміри площі сітки:
 * кінці відрізків за ними впираються в стінку.
 */
export function lidGridSegments(p: CaseParams, d: Derived): { segments: ReturnType<typeof dividerGrid>["segments"]; hx: number; hy: number } {
  if (d.tray) {
    const g = trayGridParams(p, p.tray.tiers[0], d.tray.inner);
    return { segments: dividerGrid(g).segments, hx: d.tray.inner.length / 2, hy: d.tray.inner.width / 2 };
  }
  return { segments: dividerGrid(p).segments, hx: p.length / 2, hy: p.width / 2 };
}
