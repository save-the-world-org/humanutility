import type * as HeicTo from 'heic-to/csp';

/**
 * The HEIC decoder (heic-to, LGPL-3.0: libheif and libde265 in JavaScript),
 * copied unmodified into public/ by scripts/copy-decoder.mjs. It is a separate
 * file that the page imports only when someone picks a HEIC photo the browser
 * cannot decode itself, so picking a PNG, JPEG or WebP downloads nothing new.
 */
export const DECODER_URL = '/vendor/heic-to/heic-to.js';

export const decoder = {
  // The browser's module map fetches it once and reuses it after that.
  load: (): Promise<typeof HeicTo> => import(/* @vite-ignore */ DECODER_URL),
};

/**
 * Decodes a HEIC/HEIF photo on this device to an upright PNG that keeps the
 * original name, so everything after it works on a format it already handles.
 * Uses the browser's own decoder where it has one (Safari), else the decoder
 * served from this site. Multi-image files give their primary image.
 */
export async function heicToPng(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    const { heicTo } = await decoder.load();
    bitmap = await heicTo({ blob: file, type: 'bitmap' });
  }
  const canvas = document.createElement('canvas');
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas is not available');
    ctx.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  canvas.width = canvas.height = 0; // free the photo-sized canvas
  if (!png) throw new Error('could not encode PNG');
  return new File([png], file.name, { type: 'image/png' });
}
