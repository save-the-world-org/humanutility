export interface Size {
  width: number;
  height: number;
}

export interface Rect extends Size {
  x: number;
  y: number;
}

/** Splits an image into tiles no wider or taller than maxTile pixels. */
export function planTiles(size: Size, maxTile: number): Rect[] {
  const tiles: Rect[] = [];
  for (let y = 0; y < size.height; y += maxTile) {
    for (let x = 0; x < size.width; x += maxTile) {
      tiles.push({
        x,
        y,
        width: Math.min(maxTile, size.width - x),
        height: Math.min(maxTile, size.height - y),
      });
    }
  }
  return tiles;
}

interface Axis {
  lo: Int32Array;
  hi: Int32Array;
  weight: Float32Array;
}

// For every target pixel along one axis, the two matte samples around it and
// how far between them it sits (pixel centres aligned, edges clamped).
function axis(target: number, source: number): Axis {
  const lo = new Int32Array(target);
  const hi = new Int32Array(target);
  const weight = new Float32Array(target);
  const scale = source / target;
  for (let i = 0; i < target; i++) {
    const at = Math.min(source - 1, Math.max(0, (i + 0.5) * scale - 0.5));
    const l = Math.floor(at);
    lo[i] = l;
    hi[i] = Math.min(l + 1, source - 1);
    weight[i] = at - l;
  }
  return { lo, hi, weight };
}

export type ReadTile = (tile: Rect) => Uint8ClampedArray | Uint8Array;

/**
 * Builds the full-resolution cut-out: reads the source one tile at a time,
 * scales the matte (0..1, matteSize) up to size bilinearly and multiplies it
 * into each pixel's alpha. Returns RGBA bytes of size.width × size.height.
 */
export function composeCutout(
  size: Size,
  matte: Float32Array,
  matteSize: Size,
  readTile: ReadTile,
  maxTile: number,
  onTile?: (done: number, total: number) => void,
): Uint8Array {
  if (matte.length !== matteSize.width * matteSize.height) {
    throw new RangeError("matte length does not match its size");
  }
  const out = new Uint8Array(size.width * size.height * 4);
  const xs = axis(size.width, matteSize.width);
  const ys = axis(size.height, matteSize.height);
  const tiles = planTiles(size, maxTile);
  tiles.forEach((tile, n) => {
    const rgba = readTile(tile);
    if (rgba.length !== tile.width * tile.height * 4) {
      throw new RangeError("tile length does not match its size");
    }
    for (let ty = 0; ty < tile.height; ty++) {
      const y = tile.y + ty;
      const top = ys.lo[y]! * matteSize.width;
      const bottom = ys.hi[y]! * matteSize.width;
      const wy = ys.weight[y]!;
      let src = ty * tile.width * 4;
      let dst = (y * size.width + tile.x) * 4;
      for (let tx = 0; tx < tile.width; tx++) {
        const x = tile.x + tx;
        const l = xs.lo[x]!;
        const h = xs.hi[x]!;
        const wx = xs.weight[x]!;
        const t = matte[top + l]! + (matte[top + h]! - matte[top + l]!) * wx;
        const b = matte[bottom + l]! + (matte[bottom + h]! - matte[bottom + l]!) * wx;
        const m = Math.min(1, Math.max(0, t + (b - t) * wy));
        out[dst] = rgba[src]!;
        out[dst + 1] = rgba[src + 1]!;
        out[dst + 2] = rgba[src + 2]!;
        out[dst + 3] = Math.round(rgba[src + 3]! * m);
        src += 4;
        dst += 4;
      }
    }
    onTile?.(n + 1, tiles.length);
  });
  return out;
}
