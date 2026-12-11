import { decode } from "fast-png";
import { describe, expect, it } from "vitest";
import { composeCutout, type Rect } from "./matte";
import { encodePng } from "./png";

describe("encodePng", () => {
  it("writes an RGBA PNG that decodes to the same pixels", () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 0, 0, 0, 255, 128, 9, 9, 9, 255]);
    const png = encodePng({ width: 2, height: 2 }, rgba);
    const back = decode(png);
    expect([back.width, back.height, back.channels, back.depth]).toEqual([2, 2, 4, 8]);
    expect(Array.from(back.data)).toEqual(Array.from(rgba));
  });

  it("keeps a 24 MP phone photo at full size, 5712×4284, with a transparent background", () => {
    const size = { width: 5712, height: 4284 };
    // Subject in the middle of a 3×3 matte, background all round.
    const matte = new Float32Array([0, 0, 0, 0, 1, 0, 0, 0, 0]);
    const read = (r: Rect) => new Uint8ClampedArray(r.width * r.height * 4).fill(255);
    const png = encodePng(size, composeCutout(size, matte, { width: 3, height: 3 }, read, 2048));

    // PNG signature, then IHDR: width, height, bit depth 8, colour type 6 (RGBA).
    const view = new DataView(png.buffer, png.byteOffset);
    expect(Array.from(png.subarray(1, 4))).toEqual([0x50, 0x4e, 0x47]);
    expect(view.getUint32(16)).toBe(5712);
    expect(view.getUint32(20)).toBe(4284);
    expect(png[24]).toBe(8);
    expect(png[25]).toBe(6);

    const back = decode(png);
    const alpha = (x: number, y: number) => back.data[(y * size.width + x) * 4 + 3];
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(5711, 4283)).toBe(0);
    expect(alpha(2856, 2142)).toBe(255);
  });
});
