import { describe, expect, it } from 'vitest';
import { hasHeicBrand, isHeic, MAX_FILE_BYTES, validateFile } from './validation';

/** The first 12 bytes of an ISO-BMFF file whose ftyp box names `brand`. */
const ftyp = (brand: string) => new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode(`ftyp${brand}`)]);
const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

describe('validateFile', () => {
  it.each([
    { name: 'png', file: { type: 'image/png', size: 1024 }, ok: true },
    { name: 'jpeg', file: { type: 'image/jpeg', size: 1024 }, ok: true },
    { name: 'webp', file: { type: 'image/webp', size: 1024 }, ok: true },
    { name: 'heic', file: { type: 'image/heic', size: 1024 }, ok: true },
    { name: 'heif', file: { type: 'image/heif', size: 1024 }, ok: true },
    { name: 'empty type, .heic name', file: { type: '', size: 1024, name: 'IMG_0001.HEIC' }, ok: true },
    { name: 'octet-stream, .heif name', file: { type: 'application/octet-stream', size: 1024, name: 'a.heif' }, ok: true },
    { name: 'octet-stream, HEIC bytes', file: { type: 'application/octet-stream', size: 1024, name: 'photo' }, head: ftyp('heic'), ok: true },
    { name: 'exactly 50 MB', file: { type: 'image/png', size: MAX_FILE_BYTES }, ok: true },
    { name: 'over 50 MB', file: { type: 'image/png', size: MAX_FILE_BYTES + 1 }, ok: false, message: /larger than 50 MB/ },
    { name: 'heic over 50 MB', file: { type: 'image/heic', size: MAX_FILE_BYTES + 1 }, ok: false, message: /larger than 50 MB/ },
    { name: 'gif', file: { type: 'image/gif', size: 1024 }, ok: false, message: /PNG, JPEG, WebP or HEIC/ },
    { name: 'svg', file: { type: 'image/svg+xml', size: 1024 }, ok: false, message: /PNG, JPEG, WebP or HEIC/ },
    { name: 'gif named .heic', file: { type: 'image/gif', size: 1024, name: 'a.heic' }, ok: false, message: /not supported/ },
    { name: 'unknown type', file: { type: '', size: 1024 }, ok: false, message: /PNG, JPEG, WebP or HEIC/ },
    { name: 'octet-stream, PNG bytes', file: { type: 'application/octet-stream', size: 1024, name: 'x' }, head: pngHead, ok: false, message: /not supported/ },
    { name: 'empty file', file: { type: 'image/png', size: 0 }, ok: false, message: /empty/ },
  ])('$name', ({ file, head, ok, message }) => {
    const result = validateFile(file, head);
    expect(result.ok).toBe(ok);
    if (!result.ok) expect(result.message).toMatch(message!);
  });
});

describe('hasHeicBrand', () => {
  it.each(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'])('accepts %s', (brand) => {
    expect(hasHeicBrand(ftyp(brand))).toBe(true);
  });

  it.each([
    ['avif', ftyp('avif')],
    ['mp4', ftyp('isom')],
    ['png', pngHead],
    ['too short', ftyp('heic').subarray(0, 10)],
    ['brand without ftyp', new Uint8Array([0, 0, 0, 24, 0x6d, 0x6f, 0x6f, 0x76, ...new TextEncoder().encode('heic')])],
  ])('rejects %s', (_n, head) => {
    expect(hasHeicBrand(head)).toBe(false);
  });
});

describe('isHeic', () => {
  it.each([
    { file: { type: 'image/heic', name: 'a' }, want: true },
    { file: { type: 'image/heif-sequence', name: 'a' }, want: true },
    { file: { type: '', name: 'a.heic' }, want: true },
    { file: { type: 'image/png', name: 'a.heic' }, want: false },
    { file: { type: 'image/jpeg', name: 'a.jpg' }, head: ftyp('heic'), want: false },
    { file: { type: '', name: 'a.jpg' }, head: ftyp('mif1'), want: true },
  ])('$file.type $file.name → $want', ({ file, head, want }) => {
    expect(isHeic(file, head)).toBe(want);
  });
});
