// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decoder, DECODER_URL, heicToPng } from './heic';

// jsdom has no image decoding or canvas; those are the environment, stubbed.
let nativeFails = false;
let drawn: unknown[] = [];
let encoded: number[][] = [];
const heicTo = vi.fn();

beforeEach(() => {
  nativeFails = false;
  drawn = [];
  encoded = [];
  heicTo.mockReset();
  vi.stubGlobal('createImageBitmap', async () => {
    if (nativeFails) throw new DOMException('unsupported', 'InvalidStateError');
    return { width: 4032, height: 3024, close: vi.fn(), from: 'native' };
  });
  HTMLCanvasElement.prototype.getContext = function () {
    return { drawImage: (b: unknown) => drawn.push(b) };
  } as never;
  HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback, type?: string) {
    encoded.push([this.width, this.height]);
    cb(new Blob(['png'], { type }));
  };
  vi.spyOn(decoder, 'load').mockResolvedValue({ heicTo } as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const heicFile = () => new File(['....ftypheic'], 'IMG_0001.HEIC', { type: 'image/heic' });

describe('heicToPng', () => {
  it('uses the browser’s own decoder when it can, and loads no other', async () => {
    const png = await heicToPng(heicFile());
    expect(png.type).toBe('image/png');
    expect(png.name).toBe('IMG_0001.HEIC'); // downloads are named from it
    expect(encoded).toEqual([[4032, 3024]]);
    expect(drawn).toEqual([expect.objectContaining({ from: 'native' })]);
    expect(decoder.load).not.toHaveBeenCalled();
  });

  it('falls back to the decoder served from this site when the browser cannot decode HEIC', async () => {
    nativeFails = true;
    heicTo.mockResolvedValue({ width: 3024, height: 4032, close: vi.fn(), from: 'wasm' });
    const file = heicFile();
    const png = await heicToPng(file);
    expect(png.type).toBe('image/png');
    expect(decoder.load).toHaveBeenCalledOnce();
    expect(heicTo).toHaveBeenCalledWith({ blob: file, type: 'bitmap' });
    expect(encoded).toEqual([[3024, 4032]]);
    expect(drawn).toEqual([expect.objectContaining({ from: 'wasm' })]);
  });

  it('rejects a file neither decoder can read', async () => {
    nativeFails = true;
    heicTo.mockRejectedValue('HEIF image not found');
    await expect(heicToPng(heicFile())).rejects.toBeTruthy();
  });
});

describe('decoder', () => {
  it('is served from this site', () => {
    expect(DECODER_URL).toBe('/vendor/heic-to/heic-to.js');
  });
});
