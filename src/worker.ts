/**
 * src/worker.ts — веб-воркер геометрії: ініціалізує manifold-3d (WASM) і
 * виконує булеві операції поза головним потоком, щоб повзунки не гальмували.
 */
import Module, { type ManifoldToplevel } from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { exportCase, previewCase } from "./model/export.js";
import type { WorkerRequest, WorkerResponse } from "./worker-protocol.js";

let wasmPromise: Promise<ManifoldToplevel> | null = null;

function getWasm(): Promise<ManifoldToplevel> {
  wasmPromise ??= Module({ locateFile: () => wasmUrl }).then((w) => {
    w.setup();
    return w;
  });
  return wasmPromise;
}

function post(msg: WorkerResponse, transfer: Transferable[] = []): void {
  (self as unknown as Worker).postMessage(msg, transfer);
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  try {
    const wasm = await getWasm();
    if (req.kind === "preview") {
      const res = previewCase(wasm, req.params);
      const transfer = res.parts.flatMap((p) => [p.mesh.positions.buffer, p.mesh.indices.buffer]);
      post({ kind: "preview", id: req.id, result: res }, transfer);
    } else {
      const res = exportCase(wasm, req.params, req.options);
      post({ kind: "export", id: req.id, result: res }, [res.data]);
    }
  } catch (err) {
    post({ kind: "error", id: req.id, message: err instanceof Error ? err.message : String(err) });
  }
};
