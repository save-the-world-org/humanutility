import { describe, expect, it } from "vitest";
import { composeCutout, planTiles, type Rect } from "./matte";

// A source whose every pixel is (x mod 256, y mod 256, 7, 255).
function source() {
  const reads: Rect[] = [];
  const read = (r: Rect) => {
    reads.push(r);
    const out = new Uint8ClampedArray(r.width * r.height * 4);
    for (let y = 0; y < r.height; y++) {
      for (let x = 0; x < r.width; x++) {
        const i = (y * r.width + x) * 4;
        out[i] = (r.x + x) % 256;
        out[i + 1] = (r.y + y) % 256;
        out[i + 2] = 7;
        out[i + 3] = 255;
      }
    }
    return out;
  };
  return { read, reads };
}

describe("planTiles", () => {
  it.each([
    { size: { width: 10, height: 10 }, max: 4, count: 9 },
    { size: { width: 5712, height: 4284 }, max: 2048, count: 9 },
    { size: { width: 2048, height: 2048 }, max: 2048, count: 1 },
  ])("covers $size.width×$size.height with $count tiles", ({ size, max, count }) => {
    const tiles = planTiles(size, max);
    expect(tiles).toHaveLength(count);
    let area = 0;
    for (const t of tiles) {
      expect(t.width).toBeLessThanOrEqual(max);
      expect(t.height).toBeLessThanOrEqual(max);
      area += t.width * t.height;
    }
    expect(area).toBe(size.width * size.height);
  });
});

describe("composeCutout", () => {
  it("keeps every source pixel and sets alpha from the matte, across tiles wider than 4096", () => {
    const size = { width: 5000, height: 6 };
    // Left column of the matte is subject (1), right column background (0).
    const matte = new Float32Array([1, 0, 1, 0]);
    const { read, reads } = source();
    const out = composeCutout(size, matte, { width: 2, height: 2 }, read, 2048);

    expect(out).toHaveLength(size.width * size.height * 4);
    expect(reads.length).toBe(3);
    const px = (x: number, y: number) => Array.from(out.subarray((y * size.width + x) * 4, (y * size.width + x) * 4 + 4));
    expect(px(0, 0)).toEqual([0, 0, 7, 255]);
    expect(px(4999, 5)).toEqual([4999 % 256, 5, 7, 0]);
    // Halfway across, the matte blends from subject to background.
    expect(px(2500, 3)[3]).toBeGreaterThan(100);
    expect(px(2500, 3)[3]).toBeLessThan(155);
    expect(px(3800, 2)).toEqual([3800 % 256, 2, 7, 0]);
  });

  it("keeps a source pixel's own transparency", () => {
    const read = (r: Rect) => new Uint8ClampedArray(r.width * r.height * 4).fill(100);
    const out = composeCutout({ width: 3, height: 3 }, new Float32Array([1]), { width: 1, height: 1 }, read, 2);
    expect(out[3]).toBe(100);
  });

  it("reports progress per tile", () => {
    const seen: string[] = [];
    const read = (r: Rect) => new Uint8ClampedArray(r.width * r.height * 4);
    composeCutout({ width: 4, height: 4 }, new Float32Array([1]), { width: 1, height: 1 }, read, 2, (d, t) =>
      seen.push(`${d}/${t}`),
    );
    expect(seen).toEqual(["1/4", "2/4", "3/4", "4/4"]);
  });

  it("rejects a matte that does not match its size", () => {
    expect(() =>
      composeCutout({ width: 1, height: 1 }, new Float32Array(3), { width: 2, height: 2 }, () => new Uint8Array(4), 2),
    ).toThrow(RangeError);
  });
});
