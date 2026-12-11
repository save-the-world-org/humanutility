export type Stage = "model" | "segment" | "compose" | "encode";

export type ErrorKind = "decode" | "memory" | "model" | "unknown";

export type WorkerRequest = { id: number; file: Blob };

export type WorkerMessage =
  | { id: number; type: "progress"; stage: Stage; fraction?: number; loaded?: number; total?: number }
  | { id: number; type: "done"; png: Blob; width: number; height: number }
  | { id: number; type: "error"; kind: ErrorKind; detail: string };

/** Sorts an exception from processing into what the person is told. */
export function classifyError(error: unknown): ErrorKind {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/RangeError|out of memory|allocation failed|bad_alloc|memory/i.test(text)) return "memory";
  return "unknown";
}
