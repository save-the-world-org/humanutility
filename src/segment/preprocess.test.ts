import { describe, expect, it } from "vitest";
import { modelInputSize, toInputTensor } from "./preprocess";

describe("modelInputSize", () => {
  it.each([
    { source: { width: 5712, height: 4284 }, want: { width: 672, height: 512 } },
    { source: { width: 4284, height: 5712 }, want: { width: 512, height: 672 } },
    { source: { width: 100, height: 100 }, want: { width: 512, height: 512 } },
    { source: { width: 3000, height: 40 }, want: { width: 1024, height: 32 } },
  ])("$source.width×$source.height → $want.width×$want.height", ({ source, want }) => {
    const got = modelInputSize(source);
    expect(got).toEqual(want);
    expect(got.width % 32).toBe(0);
    expect(got.height % 32).toBe(0);
  });
});

describe("toInputTensor", () => {
  it("is planar RGB scaled to -1..1", () => {
    const rgba = new Uint8Array([0, 255, 127.5, 255, 255, 0, 0, 0]);
    const t = toInputTensor(rgba, { width: 2, height: 1 });
    expect(Array.from(t).map((v) => Math.round(v * 100) / 100)).toEqual([-1, 1, 1, -1, -0, -1]);
  });

  it("rejects a size that does not match", () => {
    expect(() => toInputTensor(new Uint8Array(4), { width: 2, height: 1 })).toThrow(RangeError);
  });
});
