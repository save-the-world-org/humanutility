import type { Size } from "../compose/matte";

// MODNet works best with the short side near 512 and needs both sides to be
// multiples of 32. The long side is capped so a very wide picture cannot ask
// for a huge input.
const REFERENCE_SIDE = 512;
const MAX_SIDE = 1024;
const STRIDE = 32;

function snap(value: number): number {
  return Math.max(STRIDE, Math.floor(value / STRIDE) * STRIDE);
}

/** The size the model sees for a source image of the given size. */
export function modelInputSize(source: Size): Size {
  const ratio = Math.min(
    REFERENCE_SIDE / Math.min(source.width, source.height),
    MAX_SIDE / Math.max(source.width, source.height),
  );
  return { width: snap(source.width * ratio), height: snap(source.height * ratio) };
}

/** RGBA bytes to a planar 1×3×H×W float tensor scaled to -1..1. */
export function toInputTensor(rgba: Uint8ClampedArray | Uint8Array, size: Size): Float32Array {
  const plane = size.width * size.height;
  if (rgba.length !== plane * 4) {
    throw new RangeError("pixel count does not match the size");
  }
  const tensor = new Float32Array(plane * 3);
  for (let p = 0; p < plane; p++) {
    for (let c = 0; c < 3; c++) {
      tensor[c * plane + p] = rgba[p * 4 + c]! / 127.5 - 1;
    }
  }
  return tensor;
}
