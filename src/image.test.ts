import { describe, expect, it } from 'vitest';
import { applyAlpha, downloadName, sameDimensions, squareOf } from './image';

describe('sameDimensions', () => {
  it.each([
    { a: { width: 4000, height: 3000 }, b: { width: 4000, height: 3000 }, want: true },
    { a: { width: 4000, height: 3000 }, b: { width: 1024, height: 768 }, want: false },
    { a: { width: 10, height: 20 }, b: { width: 20, height: 10 }, want: false },
  ])('$a.width x $a.height vs $b.width x $b.height', ({ a, b, want }) => {
    expect(sameDimensions(a, b)).toBe(want);
  });
});

describe('applyAlpha', () => {
  it('keeps the original colours and takes alpha from the mask', () => {
    const original = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]);
    const mask = new Uint8ClampedArray([255, 255, 255, 0, 255, 255, 255, 200]);
    expect(Array.from(applyAlpha(original, mask))).toEqual([10, 20, 30, 0, 40, 50, 60, 200]);
  });

  it('never makes an already transparent pixel opaque', () => {
    const original = new Uint8ClampedArray([1, 2, 3, 0]);
    const mask = new Uint8ClampedArray([0, 0, 0, 255]);
    expect(applyAlpha(original, mask)[3]).toBe(0);
  });

  it('does not modify its inputs', () => {
    const original = new Uint8ClampedArray([1, 2, 3, 255]);
    applyAlpha(original, new Uint8ClampedArray([0, 0, 0, 0]));
    expect(original[3]).toBe(255);
  });

  it('rejects buffers of different sizes', () => {
    expect(() => applyAlpha(new Uint8ClampedArray(8), new Uint8ClampedArray(4))).toThrow(/same size/);
  });
});

describe('downloadName', () => {
  it.each([
    ['holiday photo.jpg', 'holiday photo-no-bg.png'],
    ['cat.final.webp', 'cat.final-no-bg.png'],
    ['scan', 'scan-no-bg.png'],
    ['.png', 'image-no-bg.png'],
    ['', 'image-no-bg.png'],
  ])('%s -> %s', (input, want) => {
    expect(downloadName(input)).toBe(want);
  });
});

describe('downloadName with a suffix', () => {
  it.each([
    ['wide logo.png', 'wide logo-square.png'],
    ['brand.svg.webp', 'brand.svg-square.png'],
    ['', 'image-square.png'],
  ])('%s -> %s', (input, want) => {
    expect(downloadName(input, 'square')).toBe(want);
  });
});

describe('squareOf', () => {
  it.each([
    { name: 'wide', size: { width: 400, height: 100 }, want: { side: 400, x: 0, y: 150 } },
    { name: 'tall', size: { width: 100, height: 400 }, want: { side: 400, x: 150, y: 0 } },
    { name: 'square', size: { width: 256, height: 256 }, want: { side: 256, x: 0, y: 0 } },
    { name: '1x1', size: { width: 1, height: 1 }, want: { side: 1, x: 0, y: 0 } },
    // Whole-pixel offsets keep the image crisp instead of resampling it.
    { name: 'odd gap', size: { width: 5, height: 2 }, want: { side: 5, x: 0, y: 1 } },
  ])('$name: $size.width x $size.height', ({ size, want }) => {
    expect(squareOf(size)).toEqual(want);
  });
});
