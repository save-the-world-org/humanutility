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
export function downloadName(originalName: string, suffix = 'no-bg', ext = 'png'): string {
  const base = originalName.replace(/\.[^./\\]*$/, '').trim() || 'image';
  return `${base}-${suffix}.${ext}`;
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

export interface Rect extends Size {
  x: number;
  y: number;
}

export interface Swatch {
  slug: string;
  label: string;
  hex: string;
}

/** Design-friendly solid backgrounds, from dark neutrals to soft brights. */
export const PALETTE: readonly Swatch[] = [
  { slug: 'midnight', label: 'Midnight', hex: '#0f172a' },
  { slug: 'slate', label: 'Slate', hex: '#475569' },
  { slug: 'snow', label: 'Snow', hex: '#f8fafc' },
  { slug: 'sand', label: 'Sand', hex: '#f5e6d3' },
  { slug: 'coral', label: 'Coral', hex: '#ff6b6b' },
  { slug: 'sunflower', label: 'Sunflower', hex: '#fcd34d' },
  { slug: 'mint', label: 'Mint', hex: '#6ee7b7' },
  { slug: 'ocean', label: 'Ocean', hex: '#0ea5e9' },
  { slug: 'lavender', label: 'Lavender', hex: '#c4b5fd' },
  { slug: 'forest', label: 'Forest', hex: '#166534' },
];

/**
 * Where to draw `src` so it covers all of `dst` with its aspect ratio kept,
 * cropping the overflow equally on both sides (like CSS background-size: cover).
 */
export function coverOf(src: Size, dst: Size): Rect {
  const scale = Math.max(dst.width / src.width, dst.height / src.height);
  const width = Math.round(src.width * scale);
  const height = Math.round(src.height * scale);
  return { x: Math.floor((dst.width - width) / 2), y: Math.floor((dst.height - height) / 2), width, height };
}

export interface Preset extends Size {
  name: string;
  label: string;
  /** Centred area that stays visible on every device; the logo is fitted inside it. */
  safe: Size;
}

/** Marketing pack formats. The YouTube safe area is YouTube's own "visible on all devices" zone. */
export const PACK_PRESETS: readonly Preset[] = [
  { name: 'desktop-wallpaper', label: 'Desktop wallpaper', width: 1920, height: 1080, safe: { width: 960, height: 540 } },
  { name: 'desktop-wallpaper-4k', label: 'Desktop wallpaper 4K', width: 3840, height: 2160, safe: { width: 1920, height: 1080 } },
  { name: 'youtube-banner', label: 'YouTube banner', width: 2560, height: 1440, safe: { width: 1546, height: 423 } },
  { name: 'social-square', label: 'Square social post', width: 1080, height: 1080, safe: { width: 720, height: 720 } },
];

/**
 * Scales `logo` to the largest size that fits the preset's safe area without
 * cropping or distortion, centred on the whole canvas in whole pixels.
 */
export function containIn(logo: Size, preset: Preset): Rect {
  const { safe } = preset;
  const byWidth = safe.width / logo.width <= safe.height / logo.height;
  const width = byWidth ? safe.width : Math.round((logo.width * safe.height) / logo.height);
  const height = byWidth ? Math.round((logo.height * safe.width) / logo.width) : safe.height;
  return { x: Math.floor((preset.width - width) / 2), y: Math.floor((preset.height - height) / 2), width, height };
}

/**
 * "holiday photo.jpg" + youtube-banner -> "holiday photo-youtube-banner-2560x1440.png".
 * Path separators and control characters become "_" so every ZIP entry
 * extracts flat, never into another folder ("zip slip").
 */
export function packFileName(originalName: string, preset: Pick<Preset, 'name' | 'width' | 'height'>): string {
  const flat = originalName.replace(/[\\/:\u0000-\u001f\u007f]/g, '_');
  return downloadName(flat, `${preset.name}-${preset.width}x${preset.height}`);
}
