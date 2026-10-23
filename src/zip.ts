const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 as used by ZIP and PNG. */
export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/**
 * Builds a ZIP archive with every entry stored uncompressed (PNGs are already
 * compressed). No ZIP64, so the archive must stay under 4 GiB.
 */
export function zip(entries: readonly ZipEntry[], date = new Date()): Uint8Array<ArrayBuffer> {
  const utf8 = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const files = entries.map((e) => ({ ...e, name: utf8.encode(e.name), crc: crc32(e.data) }));
  const localSize = files.reduce((n, f) => n + 30 + f.name.length + f.data.length, 0);
  const centralSize = files.reduce((n, f) => n + 46 + f.name.length, 0);
  const out = new Uint8Array(localSize + centralSize + 22);
  const v = new DataView(out.buffer);

  // Fields shared by the local header (from offset 4) and the central header (from offset 6).
  const common = (p: number, f: (typeof files)[number]) => {
    v.setUint16(p, 20, true); // version needed: 2.0
    v.setUint16(p + 2, 0x0800, true); // names are UTF-8
    v.setUint16(p + 4, 0, true); // stored
    v.setUint16(p + 6, time, true);
    v.setUint16(p + 8, day, true);
    v.setUint32(p + 10, f.crc, true);
    v.setUint32(p + 14, f.data.length, true);
    v.setUint32(p + 18, f.data.length, true);
    v.setUint16(p + 22, f.name.length, true);
  };

  let p = 0;
  const offsets = files.map((f) => {
    const at = p;
    v.setUint32(p, 0x04034b50, true);
    common(p + 4, f);
    out.set(f.name, p + 30);
    out.set(f.data, p + 30 + f.name.length);
    p += 30 + f.name.length + f.data.length;
    return at;
  });
  files.forEach((f, i) => {
    v.setUint32(p, 0x02014b50, true);
    v.setUint16(p + 4, 20, true); // made by: 2.0
    common(p + 6, f);
    v.setUint32(p + 42, offsets[i], true);
    out.set(f.name, p + 46);
    p += 46 + f.name.length;
  });
  v.setUint32(p, 0x06054b50, true);
  v.setUint16(p + 8, files.length, true);
  v.setUint16(p + 10, files.length, true);
  v.setUint32(p + 12, centralSize, true);
  v.setUint32(p + 16, localSize, true);
  return out;
}
