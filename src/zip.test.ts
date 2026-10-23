import { describe, expect, it } from 'vitest';
import { crc32, zip } from './zip';

const bytes = (s: string) => new TextEncoder().encode(s);

/** Reads a ZIP back through its central directory, the way unzip tools do. */
function readZip(buf: Uint8Array) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const end = buf.length - 22;
  expect(v.getUint32(end, true)).toBe(0x06054b50);
  const count = v.getUint16(end + 10, true);
  let p = v.getUint32(end + 16, true);
  const files = [];
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 20, true);
    expect(v.getUint32(p + 24, true)).toBe(size);
    const nameLen = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen));
    const local = v.getUint32(p + 42, true);
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    expect(v.getUint32(local + 14, true)).toBe(crc);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    files.push({ name, method, crc, data: buf.subarray(start, start + size) });
    p += 46 + nameLen;
  }
  return files;
}

describe('crc32', () => {
  it.each([
    ['', 0],
    ['123456789', 0xcbf43926],
    ['The quick brown fox jumps over the lazy dog', 0x414fa339],
  ])('%j', (input, want) => {
    expect(crc32(bytes(input))).toBe(want);
  });
});

describe('zip', () => {
  it('stores every entry uncompressed, in order, with names and checksums', () => {
    const entries = [
      { name: 'a-desktop-wallpaper-1920x1080.png', data: bytes('first') },
      { name: 'café-youtube-banner-2560x1440.png', data: bytes('second file') },
      { name: 'empty.png', data: new Uint8Array(0) },
    ];
    const files = readZip(zip(entries, new Date(2026, 9, 23, 12, 30, 10)));
    expect(files.map((f) => f.name)).toEqual(entries.map((e) => e.name));
    files.forEach((f, i) => {
      expect(f.method).toBe(0);
      expect(Array.from(f.data)).toEqual(Array.from(entries[i].data));
      expect(f.crc).toBe(crc32(entries[i].data));
    });
  });

  it('writes the DOS date and time and flags UTF-8 names', () => {
    const out = zip([{ name: 'x', data: bytes('x') }], new Date(2026, 9, 23, 12, 30, 10));
    const v = new DataView(out.buffer);
    expect(v.getUint16(6, true) & 0x0800).toBe(0x0800);
    expect(v.getUint16(10, true)).toBe((12 << 11) | (30 << 5) | 5);
    expect(v.getUint16(12, true)).toBe(((2026 - 1980) << 9) | (10 << 5) | 23);
  });

  it('writes a valid empty archive', () => {
    expect(readZip(zip([]))).toEqual([]);
  });
});
