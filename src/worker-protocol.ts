/**
 * src/worker-protocol.ts — повідомлення між головним потоком і воркером.
 */
import type { ExportOptions, ExportResult, PreviewResult } from "./model/export.js";
import type { CaseParams } from "./model/schema.js";

export type WorkerRequest =
  | { kind: "preview"; id: number; params: CaseParams }
  | { kind: "export"; id: number; params: CaseParams; options: ExportOptions };

export type WorkerResponse =
  | { kind: "preview"; id: number; result: PreviewResult }
  | { kind: "export"; id: number; result: ExportResult }
  | { kind: "error"; id: number; message: string };
