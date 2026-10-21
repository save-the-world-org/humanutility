import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, validateFile } from './validation';

describe('validateFile', () => {
  it.each([
    { name: 'png', file: { type: 'image/png', size: 1024 }, ok: true },
    { name: 'jpeg', file: { type: 'image/jpeg', size: 1024 }, ok: true },
    { name: 'webp', file: { type: 'image/webp', size: 1024 }, ok: true },
    { name: 'exactly 50 MB', file: { type: 'image/png', size: MAX_FILE_BYTES }, ok: true },
    { name: 'over 50 MB', file: { type: 'image/png', size: MAX_FILE_BYTES + 1 }, ok: false, message: /larger than 50 MB/ },
    { name: 'gif', file: { type: 'image/gif', size: 1024 }, ok: false, message: /PNG, JPEG or WebP/ },
    { name: 'svg', file: { type: 'image/svg+xml', size: 1024 }, ok: false, message: /PNG, JPEG or WebP/ },
    { name: 'unknown type', file: { type: '', size: 1024 }, ok: false, message: /PNG, JPEG or WebP/ },
    { name: 'empty file', file: { type: 'image/png', size: 0 }, ok: false, message: /empty/ },
  ])('$name', ({ file, ok, message }) => {
    const result = validateFile(file);
    expect(result.ok).toBe(ok);
    if (!result.ok) expect(result.message).toMatch(message!);
  });
});
