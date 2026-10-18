/**
 * src/url-state.ts — параметри кейса ↔ query-рядок, щоб посиланням можна
 * було поділитися конфігурацією: один параметр ?c=<16-вий пейлоад>
 * (див. model/codec.ts і docs/URL_CODEC.md). Без параметра або з
 * пошкодженим пейлоадом — типові параметри.
 */
import { decodeCase, encodeCase } from "./model/codec.js";
import { normalizeParams } from "./model/params.js";
import { DEFAULT_PARAMS, type CaseParams } from "./model/schema.js";

export function encodeParams(p: CaseParams): string {
  return `c=${encodeCase(p).hex}`;
}

export function decodeParams(search: string): CaseParams {
  const c = new URLSearchParams(search).get("c");
  if (c !== null) {
    try {
      return decodeCase(c);
    } catch {
      // Пошкоджене посилання — типові параметри.
    }
  }
  return normalizeParams(DEFAULT_PARAMS);
}
