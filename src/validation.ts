export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const HEIC_TYPES = ['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence'] as const;

// ISO-BMFF major brands of HEIC/HEIF stills and sequences (as iPhones write them).
const HEIC_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

export type Validation = { ok: true } | { ok: false; message: string };

/** A type the browser reports when it does not know the file's format (common on Windows). */
export function isGenericType(type: string): boolean {
  return type === '' || type === 'application/octet-stream';
}

/** Whether the first 12 bytes are an ftyp box naming a HEIC/HEIF brand. */
export function hasHeicBrand(head: Uint8Array): boolean {
  if (head.length < 12) return false;
  const text = String.fromCharCode(...head.subarray(4, 12));
  return text.startsWith('ftyp') && HEIC_BRANDS.has(text.slice(4));
}

/**
 * Whether a file is HEIC/HEIF: by its type, or, when the browser reports none,
 * by its name or its first bytes (`head`).
 */
export function isHeic(file: { type: string; name?: string }, head?: Uint8Array): boolean {
  if ((HEIC_TYPES as readonly string[]).includes(file.type)) return true;
  if (!isGenericType(file.type)) return false;
  return /\.hei[cf]$/i.test(file.name ?? '') || (!!head && hasHeicBrand(head));
}

/** Checks an upload before any processing starts. */
export function validateFile(file: { type: string; size: number; name?: string }, head?: Uint8Array): Validation {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type) && !isHeic(file, head)) {
    return { ok: false, message: 'That file type is not supported. Choose a PNG, JPEG, WebP or HEIC image.' };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: 'That image is larger than 50 MB. Choose a smaller file.' };
  }
  if (file.size === 0) {
    return { ok: false, message: 'That file is empty. Choose another image.' };
  }
  return { ok: true };
}
