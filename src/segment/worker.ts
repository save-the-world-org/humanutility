/// <reference lib="webworker" />
// Runs entirely in the browser: decodes the picture, runs the model, builds
// the full-size cut-out and encodes it. Nothing here sends the picture anywhere.
// The WebAssembly-only build: half the download of the WebGPU one, and fast
// enough for a model this size.
import * as ort from "onnxruntime-web/wasm";
import { composeCutout, type Size } from "../compose/matte";
import { encodePng } from "../compose/png";
import { modelInputSize, toInputTensor } from "./preprocess";
import { classifyError, type WorkerMessage, type WorkerRequest } from "./protocol";

declare const self: DedicatedWorkerGlobalScope;

const MODEL_URL = "/models/modnet.onnx";
// Tiles stay well under every browser's canvas size limit.
const MAX_TILE = 2048;

// Threads need a cross-origin isolated page, which the server sets up.
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

let session: Promise<ort.InferenceSession> | undefined;

function post(message: WorkerMessage) {
  self.postMessage(message);
}

async function fetchModel(id: number): Promise<Uint8Array> {
  const response = await fetch(MODEL_URL);
  if (!response.ok || !response.body) throw new Error(`model: HTTP ${response.status}`);
  const total = Number(response.headers.get("content-length")) || undefined;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    post({ id, type: "progress", stage: "model", loaded, total });
  }
  const bytes = new Uint8Array(loaded);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

function loadSession(id: number): Promise<ort.InferenceSession> {
  session ??= fetchModel(id).then((bytes) =>
    ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] }),
  );
  session.catch(() => (session = undefined));
  return session;
}

function context(size: Size) {
  const ctx = new OffscreenCanvas(size.width, size.height).getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("no 2d context");
  return ctx;
}

async function segment(model: ort.InferenceSession, bitmap: ImageBitmap) {
  const inputSize = modelInputSize(bitmap);
  const ctx = context(inputSize);
  ctx.drawImage(bitmap, 0, 0, inputSize.width, inputSize.height);
  const pixels = ctx.getImageData(0, 0, inputSize.width, inputSize.height).data;
  const input = new ort.Tensor("float32", toInputTensor(pixels, inputSize), [1, 3, inputSize.height, inputSize.width]);
  const outputs = await model.run({ [model.inputNames[0]!]: input });
  const output = outputs[model.outputNames[0]!]!;
  const [, , height, width] = output.dims as number[];
  return { matte: (await output.getData()) as Float32Array, size: { width: width!, height: height! } };
}

// Turns the photo upright from its EXIF orientation. Browsers that predate the
// "from-image" option reject it; they apply EXIF orientation by default.
async function decodeImage(file: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return createImageBitmap(file);
  }
}

async function handle({ id, file }: WorkerRequest) {
  let bitmap: ImageBitmap;
  try {
    bitmap = await decodeImage(file);
  } catch (error) {
    post({ id, type: "error", kind: "decode", detail: String(error) });
    return;
  }
  try {
    let model: ort.InferenceSession;
    try {
      model = await loadSession(id);
    } catch (error) {
      post({ id, type: "error", kind: "model", detail: String(error) });
      return;
    }
    post({ id, type: "progress", stage: "segment" });
    const { matte, size: matteSize } = await segment(model, bitmap);

    const size = { width: bitmap.width, height: bitmap.height };
    const tile = context({ width: Math.min(MAX_TILE, size.width), height: Math.min(MAX_TILE, size.height) });
    const rgba = composeCutout(
      size,
      matte,
      matteSize,
      (r) => {
        tile.clearRect(0, 0, r.width, r.height);
        tile.drawImage(bitmap, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
        return tile.getImageData(0, 0, r.width, r.height).data;
      },
      MAX_TILE,
      (done, total) => post({ id, type: "progress", stage: "compose", fraction: done / total }),
    );
    post({ id, type: "progress", stage: "encode" });
    const png = new Blob([encodePng(size, rgba) as Uint8Array<ArrayBuffer>], { type: "image/png" });
    post({ id, type: "done", png, ...size });
  } catch (error) {
    post({ id, type: "error", kind: classifyError(error), detail: String(error) });
  } finally {
    bitmap.close();
  }
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => void handle(event.data);
