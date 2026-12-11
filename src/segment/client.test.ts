import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkerMessage } from "./protocol";

type Listener = (event: unknown) => void;

// The browser's Worker is the boundary; the client under test is real.
class FakeWorker {
  static instances: FakeWorker[] = [];
  listeners: Record<string, Set<Listener>> = { message: new Set(), error: new Set() };
  posted: { id: number; file: Blob }[] = [];
  terminated = false;

  constructor() {
    FakeWorker.instances.push(this);
  }
  addEventListener(type: string, fn: Listener) {
    this.listeners[type]!.add(fn);
  }
  removeEventListener(type: string, fn: Listener) {
    this.listeners[type]!.delete(fn);
  }
  postMessage(message: { id: number; file: Blob }) {
    this.posted.push(message);
  }
  terminate() {
    this.terminated = true;
  }
  reply(message: WorkerMessage) {
    for (const fn of [...this.listeners.message!]) fn({ data: message });
  }
  crash(message: string, error?: unknown) {
    for (const fn of [...this.listeners.error!]) fn({ message, error });
  }
}

async function load() {
  vi.resetModules();
  return import("./client");
}

const file = new Blob(["jpeg"], { type: "image/jpeg" });

describe("removeBackground", () => {
  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal("Worker", FakeWorker);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends the picture to the worker, forwards its progress and resolves with the PNG", async () => {
    const { removeBackground } = await load();
    const seen: unknown[] = [];
    const pending = removeBackground(file, (p) => seen.push(p));
    const worker = FakeWorker.instances[0]!;
    const id = worker.posted[0]!.id;
    expect(worker.posted[0]!.file).toBe(file);

    worker.reply({ id: id + 100, type: "progress", stage: "segment" }); // someone else's request
    worker.reply({ id, type: "progress", stage: "model", loaded: 5, total: 10 });
    const png = new Blob(["png"], { type: "image/png" });
    worker.reply({ id, type: "done", png, width: 3, height: 2 });

    await expect(pending).resolves.toEqual({ png, width: 3, height: 2 });
    expect(seen).toEqual([{ stage: "model", fraction: undefined, loaded: 5, total: 10 }]);
    expect(worker.listeners.message!.size).toBe(0);
    expect(worker.listeners.error!.size).toBe(0);
  });

  it("rejects with the worker's error kind", async () => {
    const { removeBackground, ProcessingError } = await load();
    const pending = removeBackground(file, () => {});
    const worker = FakeWorker.instances[0]!;
    worker.reply({ id: worker.posted[0]!.id, type: "error", kind: "decode", detail: "bad file" });

    const error = await pending.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProcessingError);
    expect(error).toMatchObject({ kind: "decode", message: "bad file" });
  });

  it.each([
    { name: "a worker that stopped without a reason", message: "", error: undefined, kind: "unknown", detail: "worker stopped" },
    {
      name: "a worker script that failed to load",
      message: "Failed to fetch dynamically imported module",
      error: undefined,
      kind: "unknown",
      detail: "Failed to fetch dynamically imported module",
    },
    {
      name: "a worker that ran out of memory",
      message: "Uncaught RangeError: Array buffer allocation failed",
      error: new RangeError("Array buffer allocation failed"),
      kind: "memory",
      detail: "Uncaught RangeError: Array buffer allocation failed",
    },
  ])("reports $name as $kind and starts a fresh worker next time", async ({ message, error: cause, kind, detail }) => {
    const { removeBackground, ProcessingError } = await load();
    const first = removeBackground(file, () => {});
    const crashed = FakeWorker.instances[0]!;
    crashed.crash(message, cause);

    const error = await first.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ProcessingError);
    expect(error).toMatchObject({ kind, message: detail });
    expect(crashed.terminated).toBe(true);
    expect(crashed.listeners.message!.size).toBe(0);
    expect(crashed.listeners.error!.size).toBe(0);

    const second = removeBackground(file, () => {});
    expect(FakeWorker.instances).toHaveLength(2);
    const fresh = FakeWorker.instances[1]!;
    fresh.reply({ id: fresh.posted[0]!.id, type: "done", png: file, width: 1, height: 1 });
    await expect(second).resolves.toMatchObject({ width: 1, height: 1 });
  });

  it("reuses one worker, and so one loaded model, for later pictures", async () => {
    const { removeBackground } = await load();
    const a = removeBackground(file, () => {});
    const worker = FakeWorker.instances[0]!;
    worker.reply({ id: worker.posted[0]!.id, type: "done", png: file, width: 1, height: 1 });
    await a;
    const b = removeBackground(file, () => {});
    expect(FakeWorker.instances).toHaveLength(1);
    expect(worker.posted).toHaveLength(2);
    worker.reply({ id: worker.posted[1]!.id, type: "done", png: file, width: 1, height: 1 });
    await b;
  });
});
