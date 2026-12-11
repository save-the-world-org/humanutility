import { classifyError, type ErrorKind, type Stage, type WorkerMessage } from "./protocol";

export interface Progress {
  stage: Stage;
  /** 0..1 where known. */
  fraction?: number;
  loaded?: number;
  total?: number;
}

export interface Cutout {
  png: Blob;
  width: number;
  height: number;
}

export class ProcessingError extends Error {
  constructor(
    readonly kind: ErrorKind,
    detail: string,
  ) {
    super(detail);
  }
}

export type RemoveBackground = (file: Blob, onProgress: (p: Progress) => void) => Promise<Cutout>;

let worker: Worker | undefined;
let nextId = 0;

/** Removes the background in a Web Worker on this device. */
export const removeBackground: RemoveBackground = (file, onProgress) => {
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const w = worker;
  const id = ++nextId;
  return new Promise<Cutout>((resolve, reject) => {
    const listen = (event: MessageEvent<WorkerMessage>) => {
      const m = event.data;
      if (m.id !== id) return;
      if (m.type === "progress") {
        onProgress({ stage: m.stage, fraction: m.fraction, loaded: m.loaded, total: m.total });
        return;
      }
      w.removeEventListener("message", listen);
      w.removeEventListener("error", fail);
      if (m.type === "done") resolve({ png: m.png, width: m.width, height: m.height });
      else reject(new ProcessingError(m.kind, m.detail));
    };
    const fail = (event: ErrorEvent) => {
      w.removeEventListener("message", listen);
      w.removeEventListener("error", fail);
      // A worker that crashed or failed to load is replaced on the next try. Only a
      // crash that says it ran out of memory is reported as one.
      w.terminate();
      if (worker === w) worker = undefined;
      const kind = classifyError(event.error ?? event.message ?? "");
      reject(new ProcessingError(kind, event.message || "worker stopped"));
    };
    w.addEventListener("message", listen);
    w.addEventListener("error", fail);
    w.postMessage({ id, file });
  });
};
