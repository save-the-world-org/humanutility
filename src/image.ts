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

/** "holiday photo.jpg" -> "holiday photo-no-bg.png" */
export function downloadName(originalName: string): string {
  const base = originalName.replace(/\.[^./\\]*$/, '').trim() || 'image';
  return `${base}-no-bg.png`;
}
