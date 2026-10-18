/** Дрібні помічники параметрів: розбір сирих значень, округлення, форматування. */
import { type CaseParams, PRINT, type RangeSpec } from "../schema.js";

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function num(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

/** Значення в межах діапазону з його кроком. */
export function snap(v: number, spec: RangeSpec): number {
  const n = Math.round((clamp(v, spec.min, spec.max) - spec.min) / spec.step);
  return Math.round((spec.min + n * spec.step) * 100) / 100;
}

export function pick<T>(v: unknown, list: readonly T[], fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function ceilToLayer(n: number, layer: number = PRINT.layer): number {
  return round2(Math.ceil(n / layer - 1e-6) * layer);
}

/** «124,4 × 84 × 44» — десятковий роздільник кома (дизайн-система). */
export function formatMm(n: number): string {
  return (Math.round(n * 10) / 10).toString().replace(".", ",");
}

export function formatDims(d: { length: number; width: number; height: number }): string {
  return `${formatMm(d.length)} × ${formatMm(d.width)} × ${formatMm(d.height)}`;
}

export function defaultFileName(p: CaseParams): string {
  return `case-${p.type}-${p.length}x${p.width}x${p.height}`;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };

export type RawParams = DeepPartial<CaseParams>;
