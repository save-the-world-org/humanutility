import { encode } from "fast-png";
import type { Size } from "./matte";

/**
 * Encodes RGBA bytes as an 8-bit RGBA PNG. Encoding from the pixel buffer,
 * rather than through a canvas, keeps the full size on browsers that cap a
 * canvas below a phone photo's pixel count.
 */
export function encodePng(size: Size, rgba: Uint8Array): Uint8Array {
  return encode({ width: size.width, height: size.height, data: rgba, channels: 4, depth: 8 });
}
