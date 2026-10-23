export interface Size {
  width: number;
  height: number;
}

export function sameDimensions(a: Size, b: Size): boolean {
  return a.width === b.width && a.height === b.height;
}

/**
 * Returns a copy of the original RGBA pixels with each alpha value taken from
 * the mask's alpha channel. Both buffers must describe the same dimensions, so
 * the result always keeps the original's full size.
 */
export function applyAlpha(original: Uint8ClampedArray, mask: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  if (original.length !== mask.length || original.length % 4 !== 0) {
    throw new Error('original and mask must be RGBA buffers of the same size');
  }
  const out = new Uint8ClampedArray(original);
  for (let i = 3; i < out.length; i += 4) {
    out[i] = Math.min(original[i], mask[i]);
  }
  return out;
}

/** "holiday photo.jpg" -> "holiday photo-no-bg.png"; with suffix "square" -> "holiday photo-square.png" */
export function downloadName(originalName: string, suffix = 'no-bg'): string {
  const base = originalName.replace(/\.[^./\\]*$/, '').trim() || 'image';
  return `${base}-${suffix}.png`;
}

export interface Square {
  side: number;
  x: number;
  y: number;
}

/**
 * Returns the side of the smallest square that holds `size` unscaled, and the
 * offset that centers it. Offsets are whole pixels so the image stays crisp.
 */
export function squareOf(size: Size): Square {
  const side = Math.max(size.width, size.height);
  return { side, x: Math.floor((side - size.width) / 2), y: Math.floor((side - size.height) / 2) };
}
