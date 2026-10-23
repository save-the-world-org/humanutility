import { describe, expect, it } from 'vitest';
import { applyAlpha, containIn, coverOf, downloadName, PACK_PRESETS, packFileName, PALETTE, sameDimensions, squareOf } from './image';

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

describe('PALETTE', () => {
  it('has named, distinct, 6-digit hex colours with filename-safe slugs', () => {
    expect(PALETTE.length).toBeGreaterThanOrEqual(8);
    for (const c of PALETTE) {
      expect(c.hex).toMatch(/^#[0-9a-f]{6}$/);
      expect(c.slug).toMatch(/^[a-z]+$/);
    }
    expect(new Set(PALETTE.map((c) => c.hex)).size).toBe(PALETTE.length);
    expect(new Set(PALETTE.map((c) => c.slug)).size).toBe(PALETTE.length);
  });
});

describe('coverOf', () => {
  it.each([
    // wider background: scale to the canvas height, crop the sides equally
    { name: 'wide bg', src: { width: 400, height: 100 }, dst: { width: 200, height: 200 }, want: { x: -300, y: 0, width: 800, height: 200 } },
    // taller background: scale to the canvas width, crop top and bottom
    { name: 'tall bg', src: { width: 100, height: 400 }, dst: { width: 200, height: 100 }, want: { x: 0, y: -350, width: 200, height: 800 } },
    { name: 'same ratio', src: { width: 50, height: 25 }, dst: { width: 400, height: 200 }, want: { x: 0, y: 0, width: 400, height: 200 } },
  ])('$name', ({ src, dst, want }) => {
    const r = coverOf(src, dst);
    expect(r).toEqual(want);
    expect(r.x).toBeLessThanOrEqual(0);
    expect(r.y).toBeLessThanOrEqual(0);
    expect(r.x + r.width).toBeGreaterThanOrEqual(dst.width);
    expect(r.y + r.height).toBeGreaterThanOrEqual(dst.height);
  });
});

describe('PACK_PRESETS and containIn', () => {
  it('includes a desktop wallpaper, a YouTube banner and a square social image', () => {
    const names = PACK_PRESETS.map((p) => p.name);
    expect(names).toEqual(expect.arrayContaining(['desktop-wallpaper', 'youtube-banner', 'social-square']));
    expect(PACK_PRESETS.find((p) => p.name === 'youtube-banner')).toMatchObject({
      width: 2560, height: 1440, safe: { width: 1546, height: 423 },
    });
    expect(PACK_PRESETS.find((p) => p.name === 'social-square')).toMatchObject({ width: 1080, height: 1080 });
    for (const p of PACK_PRESETS) {
      expect(p.safe.width).toBeLessThanOrEqual(p.width);
      expect(p.safe.height).toBeLessThanOrEqual(p.height);
    }
  });

  const logos = [
    { width: 400, height: 100 },
    { width: 100, height: 400 },
    { width: 256, height: 256 },
    { width: 4000, height: 3000 },
    { width: 3, height: 7 },
  ];
  it.each(PACK_PRESETS.flatMap((p) => logos.map((logo) => ({ p, logo, label: `${p.name} ${logo.width}x${logo.height}` }))))(
    'centres the logo inside the safe area without cropping or distortion: $label',
    ({ p, logo }) => {
      const r = containIn(logo, p);
      const safeX = (p.width - p.safe.width) / 2;
      const safeY = (p.height - p.safe.height) / 2;
      expect(r.x).toBeGreaterThanOrEqual(Math.floor(safeX));
      expect(r.y).toBeGreaterThanOrEqual(Math.floor(safeY));
      expect(r.x + r.width).toBeLessThanOrEqual(Math.ceil(safeX + p.safe.width));
      expect(r.y + r.height).toBeLessThanOrEqual(Math.ceil(safeY + p.safe.height));
      // fills the safe area along one axis
      expect(r.width === p.safe.width || r.height === p.safe.height).toBe(true);
      // centred to the pixel
      expect(Math.abs(r.x - (p.width - r.width - r.x))).toBeLessThanOrEqual(1);
      expect(Math.abs(r.y - (p.height - r.height - r.y))).toBeLessThanOrEqual(1);
      // aspect ratio kept: the axis that does not fill is within half a pixel of exact
      const off = r.width === p.safe.width
        ? Math.abs(r.height - (r.width * logo.height) / logo.width)
        : Math.abs(r.width - (r.height * logo.width) / logo.height);
      expect(off).toBeLessThanOrEqual(0.5);
    },
  );
});

describe('packFileName', () => {
  it.each([
    ['holiday photo.jpg', { name: 'youtube-banner', width: 2560, height: 1440 }, 'holiday photo-youtube-banner-2560x1440.png'],
    ['', { name: 'social-square', width: 1080, height: 1080 }, 'image-social-square-1080x1080.png'],
    ['../../evil.png', { name: 'social-square', width: 1080, height: 1080 }, '.._.._evil-social-square-1080x1080.png'],
    ['..\\..\\C:evil.png', { name: 'social-square', width: 1080, height: 1080 }, '.._.._C_evil-social-square-1080x1080.png'],
    ['a\nb.png', { name: 'social-square', width: 1080, height: 1080 }, 'a_b-social-square-1080x1080.png'],
  ])('%s -> %s', (input, preset, want) => {
    expect(packFileName(input, preset)).toBe(want);
  });
});
