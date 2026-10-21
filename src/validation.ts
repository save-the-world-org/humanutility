export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

export type Validation = { ok: true } | { ok: false; message: string };

/** Checks an upload before any processing starts. */
export function validateFile(file: { type: string; size: number }): Validation {
  if (!(ACCEPTED_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, message: 'That file type is not supported. Choose a PNG, JPEG or WebP image.' };
  }
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, message: 'That image is larger than 50 MB. Choose a smaller file.' };
  }
  if (file.size === 0) {
    return { ok: false, message: 'That file is empty. Choose another image.' };
  }
  return { ok: true };
}
