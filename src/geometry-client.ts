/**
 * src/geometry-client.ts — обгортка над воркером геометрії.
 *
 * Прев'ю: «виграє останній» — поки воркер рахує, нові запити не
 * ставляться в чергу, а замінюють один відкладений. Так швидке
 * перетягування повзунка не накопичує застарілих перебудов.
 */
import type { ExportOptions, ExportResult, PreviewResult } from "./model/export.js";
import type { CaseParams } from "./model/schema.js";
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.js";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Pending = { resolve: (v: never) => void; reject: (e: Error) => void };

export class GeometryClient {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private previewBusy = false;
  private queuedPreview: CaseParams | null = null;

  constructor(
    private onPreview: (r: PreviewResult, params: CaseParams) => void,
    private onPreviewError: (message: string) => void,
  ) {
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const msg = e.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.kind === "error") p.reject(new Error(msg.message));
      else p.resolve(msg.result as never);
    };
    this.worker.onerror = (e) => {
      const err = new Error(e.message || "Воркер геометрії не запустився.");
      for (const p of this.pending.values()) p.reject(err);
      this.pending.clear();
    };
  }

  private call<T>(req: DistributiveOmit<WorkerRequest, "id">): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject });
      this.worker.postMessage({ ...req, id } as WorkerRequest);
    });
  }

  requestPreview(params: CaseParams): void {
    if (this.previewBusy) {
      this.queuedPreview = params;
      return;
    }
    this.previewBusy = true;
    this.call<PreviewResult>({ kind: "preview", params })
      .then((r) => this.onPreview(r, params))
      .catch((e: Error) => this.onPreviewError(e.message))
      .finally(() => {
        this.previewBusy = false;
        const next = this.queuedPreview;
        this.queuedPreview = null;
        if (next) this.requestPreview(next);
      });
  }

  /** Геометрія прев'ю поза чергою «виграє останній» (шаблони). */
  build(params: CaseParams): Promise<PreviewResult> {
    return this.call<PreviewResult>({ kind: "preview", params });
  }

  export(params: CaseParams, options: ExportOptions): Promise<ExportResult> {
    return this.call<ExportResult>({ kind: "export", params, options });
  }
}
