// @vitest-environment node
// Runs the model the page ships through ONNX Runtime's WebAssembly backend,
// the same runtime the browser uses, to check the wiring end to end.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as ort from "onnxruntime-web";
import { describe, expect, it } from "vitest";
import { decode } from "fast-png";
import { composeCutout, type Rect } from "../compose/matte";
import { encodePng } from "../compose/png";
import { modelInputSize, toInputTensor } from "./preprocess";

const MODEL = fileURLToPath(
  new URL("../../node_modules/@dloizides/background-removal/models/modnet.onnx", import.meta.url),
);

describe("MODNet model", () => {
  it("turns a 24 MP picture into a full-size RGBA PNG through the real model", async () => {
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create(readFileSync(MODEL), { executionProviders: ["wasm"] });

    const source = { width: 5712, height: 4284 };
    const size = modelInputSize(source);
    const rgba = new Uint8Array(size.width * size.height * 4);
    for (let y = 0; y < size.height; y++) {
      for (let x = 0; x < size.width; x++) {
        const i = (y * size.width + x) * 4;
        const inside = (x - size.width / 2) ** 2 + (y - size.height / 2) ** 2 < (size.height / 3) ** 2;
        rgba.set(inside ? [180, 120, 90, 255] : [40, 160, 220, 255], i);
      }
    }
    const input = new ort.Tensor("float32", toInputTensor(rgba, size), [1, 3, size.height, size.width]);
    const out = (await session.run({ [session.inputNames[0]!]: input }))[session.outputNames[0]!]!;

    expect(out.dims).toEqual([1, 1, size.height, size.width]);
    const matte = out.data as Float32Array;
    expect(matte.every((v) => v >= 0 && v <= 1)).toBe(true);

    // Full size: the source's tiles at 5712×4284, the model's matte scaled up.
    const read = (r: Rect) => {
      const out = new Uint8Array(r.width * r.height * 4);
      for (let i = 3; i < out.length; i += 4) out[i] = 255;
      return out;
    };
    const png = encodePng(source, composeCutout(source, matte, size, read, 2048));
    const view = new DataView(png.buffer, png.byteOffset);
    expect([view.getUint32(16), view.getUint32(20), png[24], png[25]]).toEqual([5712, 4284, 8, 6]);
    const back = decode(png);
    const alpha = (x: number, y: number) => back.data[(y * source.width + x) * 4 + 3];
    console.log(
      `model input ${size.width}×${size.height}; PNG ${back.width}×${back.height}, ${back.channels} channels, ` +
        `${png.length} bytes; alpha corner=${alpha(0, 0)} centre=${alpha(2856, 2142)}`,
    );
  });
});
