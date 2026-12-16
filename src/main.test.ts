// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const removeBackground = vi.fn();
vi.mock('./segment/client', () => ({ removeBackground }));

// The browser APIs below are the environment, not the unit: jsdom has no
// canvas or image decoding. main.ts itself runs for real.
interface Fake {
  width: number;
  height: number;
  pixels?: Uint8ClampedArray;
  /** A HEIC photo: only a browser with native HEIC support (or the decoder) reads it. */
  heic?: boolean;
}
const html = readFileSync('index.html', 'utf8');
let putData: Uint8ClampedArray | undefined;
let draws: { source?: Blob; args: number[]; canvas: { width: number; height: number } }[] = [];
let fills: { style: string; args: number[]; canvas: { width: number; height: number } }[] = [];
let resultSize: { width: number; height: number } | undefined;
let encodeFails = false;
let decodeFails = false;
let nativeHeic = false;
let counter = 0;
const heicTo = vi.fn();

function fileOf(name: string, type: string, size: number, dims = { width: 2, height: 1 }, heic = false): File {
  const bytes = heic ? new TextEncoder().encode('\0\0\0\x18ftypheic') : new Uint8Array(Math.min(size, 8));
  const f = new File([bytes], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  Object.assign(f, { fake: { ...dims, heic, pixels: new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]) } });
  return f;
}

const heicOf = (name: string, type = 'image/heic', dims = { width: 2, height: 1 }) => fileOf(name, type, 1000, dims, true);

/** What a fake encoded PNG says it is, for blobs made by code under test from canvas.toBlob. */
async function encodedFake(b: Blob): Promise<Fake | undefined> {
  const m = /^png (\d+)x(\d+)$/.exec(await b.text());
  if (!m) return undefined;
  const [width, height] = [Number(m[1]), Number(m[2])];
  return { width, height, pixels: new Uint8ClampedArray(width * height * 4).fill(128) };
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const tick = () => new Promise((r) => setTimeout(r, 0));

async function pick(file: File) {
  const input = $<HTMLInputElement>('file');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await tick();
}

beforeEach(async () => {
  vi.resetModules();
  removeBackground.mockReset();
  putData = undefined;
  draws = [];
  fills = [];
  resultSize = undefined;
  encodeFails = false;
  decodeFails = false;
  nativeHeic = false;
  heicTo.mockReset();
  heicTo.mockImplementation(async ({ blob }: { blob: Blob & { fake?: Fake } }) => ({ ...blob.fake, from: 'decoder', close() {} }));
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'));
  vi.stubGlobal('createImageBitmap', async (b: Blob & { fake?: Fake }) => {
    if (decodeFails) throw new Error('bad image');
    if (b.fake?.heic && !nativeHeic) throw new DOMException('unsupported', 'InvalidStateError');
    const f = b.fake ?? (await encodedFake(b)) ?? { width: 0, height: 0 };
    return { width: f.width, height: f.height, pixels: f.pixels, source: b, close() {} };
  });
  vi.stubGlobal(
    'ImageData',
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number,
      ) {}
    },
  );
  URL.createObjectURL = vi.fn(() => `blob:fake-${++counter}`);
  URL.revokeObjectURL = vi.fn();
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
    let drawn: Fake | undefined;
    const canvas = { width: this.width, height: this.height };
    return {
      fillStyle: '',
      fillRect(...args: number[]) {
        fills.push({ style: this.fillStyle, args, canvas });
      },
      drawImage: (bmp: Fake & { source?: Blob }, ...args: number[]) => {
        drawn = bmp;
        draws.push({ source: bmp.source, args, canvas });
      },
      getImageData: () => ({ data: drawn?.pixels }),
      putImageData: (img: { data: Uint8ClampedArray }) => (putData = img.data),
    };
  } as never;
  HTMLCanvasElement.prototype.toBlob = function (this: HTMLCanvasElement, cb: BlobCallback) {
    if (encodeFails) return cb(null);
    const blob = new Blob([`png ${this.width}x${this.height}`], { type: 'image/png' });
    Object.assign(blob, { fake: { ...(resultSize ?? { width: this.width, height: this.height }) } });
    cb(blob);
  };
  await import('./main');
  const { decoder } = await import('./heic');
  vi.spyOn(decoder, 'load').mockResolvedValue({ heicTo } as never);
});

const decoderLoads = async () => vi.mocked((await import('./heic')).decoder.load).mock.calls.length;

afterEach(() => vi.unstubAllGlobals());

function cutoutWithAlpha(alpha: number[]) {
  const blob = new Blob(['cut']);
  Object.assign(blob, { fake: { width: 2, height: 1, pixels: new Uint8ClampedArray([0, 0, 0, alpha[0], 0, 0, 0, alpha[1]]) } });
  return blob;
}

describe('upload', () => {
  it('shows the original and enables Remove background for a valid image', async () => {
    await pick(fileOf('a.png', 'image/png', 1000, { width: 2400, height: 1600 }));
    expect($('remove').hasAttribute('disabled')).toBe(false);
    expect($('original-figure').hidden).toBe(false);
    expect($<HTMLImageElement>('original').src).toBe('blob:fake-' + counter);
    expect($('original-caption').textContent).toContain('2400 × 1600');
    expect($('download').hasAttribute('disabled')).toBe(true);
  });

  it.each([
    ['unsupported type', fileOf('a.gif', 'image/gif', 1000), /not supported/],
    ['over 50 MB', fileOf('big.png', 'image/png', 50 * 1024 * 1024 + 1), /larger than 50 MB/],
  ])('rejects %s with a message and starts no processing', async (_n, file, msg) => {
    await pick(file);
    expect($('message').hidden).toBe(false);
    expect($('message').textContent).toMatch(msg);
    expect($('remove').hasAttribute('disabled')).toBe(true);
    expect($('original-figure').hidden).toBe(true);
    expect(removeBackground).not.toHaveBeenCalled();
  });

  it('reports an unreadable image and keeps Remove disabled', async () => {
    decodeFails = true;
    await pick(fileOf('a.png', 'image/png', 1000));
    expect($('message').textContent).toMatch(/could not be read/);
    expect($('remove').hasAttribute('disabled')).toBe(true);
  });

  it('accepts a dropped file and highlights the drop zone while dragging', async () => {
    const drop = $('drop');
    drop.dispatchEvent(new Event('dragover', { cancelable: true }));
    expect(drop.classList.contains('over')).toBe(true);
    drop.dispatchEvent(new Event('dragleave'));
    expect(drop.classList.contains('over')).toBe(false);
    const ev = Object.assign(new Event('drop', { cancelable: true }), {
      dataTransfer: { files: [fileOf('a.webp', 'image/webp', 1000)] },
    });
    drop.dispatchEvent(ev);
    await tick();
    expect(drop.classList.contains('over')).toBe(false);
    expect($('remove').hasAttribute('disabled')).toBe(false);
  });

  it('revokes the previous object URL when another image is loaded', async () => {
    await pick(fileOf('a.png', 'image/png', 1000));
    const first = $<HTMLImageElement>('original').src;
    await pick(fileOf('b.png', 'image/png', 1000));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
  });
});

describe('remove background', () => {
  it('previews a result that keeps original colours and original dimensions', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([0, 200]), width: 2, height: 1 });
    await pick(fileOf('photo.jpg', 'image/jpeg', 1000));
    $('remove').click();
    expect($('remove').hasAttribute('disabled')).toBe(true); // busy
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    expect(Array.from(putData!)).toEqual([10, 20, 30, 0, 40, 50, 60, 200]);
    expect($('result-caption').textContent).toContain('2 × 1');
    expect($('download').hasAttribute('disabled')).toBe(false);
    expect(removeBackground).toHaveBeenCalledOnce();
    expect(fetchSpy).not.toHaveBeenCalled(); // the app itself sends no image data anywhere
  });

  it('reports model progress in the status line', async () => {
    removeBackground.mockImplementation(async (_f, onProgress) => {
      onProgress({ stage: 'model', loaded: 25, total: 100 });
      expect($('status').textContent).toBe('Downloading the model (first run only)… 25%');
      onProgress({ stage: 'segment' });
      expect($('status').textContent).toBe('Removing background…');
      onProgress({ stage: 'compose', fraction: 0.5 });
      expect($('status').textContent).toBe('Removing background… 50%');
      return { png: cutoutWithAlpha([255, 255]), width: 2, height: 1 };
    });
    await pick(fileOf('a.png', 'image/png', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
  });

  it('fails visibly and re-enables Remove when the model throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    removeBackground.mockRejectedValue(new Error('oom'));
    await pick(fileOf('a.png', 'image/png', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('message').textContent).toMatch(/removal failed/));
    expect($('remove').hasAttribute('disabled')).toBe(false);
    expect($('result-figure').hidden).toBe(true);
    expect($('download').hasAttribute('disabled')).toBe(true);
  });

  it('fails when the encoded PNG cannot be produced', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([255, 255]), width: 2, height: 1 });
    encodeFails = true;
    await pick(fileOf('a.png', 'image/png', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('message').textContent).toMatch(/removal failed/));
    expect($('result-figure').hidden).toBe(true);
  });

  it('refuses a result whose size differs from the original', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([255, 255]), width: 2, height: 1 });
    resultSize = { width: 1, height: 1 };
    await pick(fileOf('a.png', 'image/png', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('message').textContent).toMatch(/removal failed/));
    expect($('result-figure').hidden).toBe(true);
    expect($('download').hasAttribute('disabled')).toBe(true);
  });
});

describe('download and reset', () => {
  async function withResult() {
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([255, 255]), width: 2, height: 1 });
    await pick(fileOf('holiday photo.jpg', 'image/jpeg', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
  }

  it('downloads the result PNG under a derived file name', async () => {
    await withResult();
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    $('download').click();
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('holiday photo-no-bg.png');
    expect(clicked[0].getAttribute('href')).toBe($<HTMLImageElement>('result').getAttribute('src'));
  });

  it('does nothing on download before a result exists', async () => {
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await pick(fileOf('a.png', 'image/png', 1000));
    $('download').click(); // disabled buttons ignore click(), so dispatch directly
    $('download').dispatchEvent(new Event('click'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('Start over clears previews, revokes URLs and disables actions', async () => {
    await withResult();
    const urls = [$<HTMLImageElement>('original').src, $<HTMLImageElement>('result').src];
    $('reset').click();
    expect(urls.every((u) => (URL.revokeObjectURL as ReturnType<typeof vi.fn>).mock.calls.some((c) => c[0] === u))).toBe(true);
    expect($('original-figure').hidden).toBe(true);
    expect($('result-figure').hidden).toBe(true);
    expect($('remove').hasAttribute('disabled')).toBe(true);
    expect($('download').hasAttribute('disabled')).toBe(true);
    expect($('status').textContent).toBe('');
  });
});

describe('make square', () => {
  const squareDraw = () => draws.find((d) => d.canvas.width === d.canvas.height && d.args.length === 4);

  it('previews a 400 x 400 square with a 400 x 100 image centered at its original size', async () => {
    await pick(fileOf('logo.png', 'image/png', 1000, { width: 400, height: 100 }));
    expect($('square').hasAttribute('disabled')).toBe(false);
    expect($('square-figure').hidden).toBe(true);
    $('square').click();
    await vi.waitFor(() => expect($('square-figure').hidden).toBe(false));
    expect($('square-caption').textContent).toContain('400 × 400');
    expect(squareDraw()).toMatchObject({ canvas: { width: 400, height: 400 }, args: [0, 150, 400, 100] });
    expect($('square').hasAttribute('disabled')).toBe(true);
    expect($('download').hasAttribute('disabled')).toBe(false);
  });

  it.each([
    { name: 'portrait', dims: { width: 100, height: 400 }, side: 400, args: [150, 0, 100, 400] },
    { name: 'already square', dims: { width: 256, height: 256 }, side: 256, args: [0, 0, 256, 256] },
  ])('uses the larger side and does not scale a $name image', async ({ dims, side, args }) => {
    await pick(fileOf('a.png', 'image/png', 1000, dims));
    $('square').click();
    await vi.waitFor(() => expect($('square-figure').hidden).toBe(false));
    expect(squareDraw()).toMatchObject({ canvas: { width: side, height: side }, args });
    expect($('square-caption').textContent).toContain(`${side} × ${side}`);
  });

  it('downloads the square as <base>-square.png', async () => {
    await pick(fileOf('wide logo.png', 'image/png', 1000, { width: 400, height: 100 }));
    $('square').click();
    await vi.waitFor(() => expect($('square-figure').hidden).toBe(false));
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    $('download').click();
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('wide logo-square.png');
    expect(clicked[0].getAttribute('href')).toBe($<HTMLImageElement>('square-preview').getAttribute('src'));
  });

  it('squares the background-removed result when there is one, and Start over clears it', async () => {
    const cutout = cutoutWithAlpha([0, 255]);
    removeBackground.mockResolvedValue({ png: cutout, width: 2, height: 1 });
    await pick(fileOf('a.png', 'image/png', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    const resultUrl = $<HTMLImageElement>('result').getAttribute('src');
    $('square').click();
    await vi.waitFor(() => expect($('square-figure').hidden).toBe(false));
    const draw = squareDraw()!;
    expect(draw.canvas).toEqual({ width: 2, height: 2 });
    expect(draw.args).toEqual([0, 0, 2, 1]);
    const created = vi.mocked(URL.createObjectURL).mock;
    const resultBlob = created.calls[created.results.findIndex((r) => r.value === resultUrl)][0];
    expect(draw.source).toBe(resultBlob); // the transparent result, not the original file
    expect(draw.source).not.toBe(cutout);
    const squareUrl = $<HTMLImageElement>('square-preview').getAttribute('src');
    $('reset').click();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(squareUrl);
    expect($('square-figure').hidden).toBe(true);
    expect($('square').hasAttribute('disabled')).toBe(true);
  });

  it('drops a square made from the original once the background is removed', async () => {
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([255, 255]), width: 2, height: 1 });
    await pick(fileOf('a.png', 'image/png', 1000));
    $('square').click();
    await vi.waitFor(() => expect($('square-figure').hidden).toBe(false));
    const squareUrl = $<HTMLImageElement>('square-preview').getAttribute('src');
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(squareUrl);
    expect($('square-figure').hidden).toBe(true);
    expect($('square').hasAttribute('disabled')).toBe(false);
  });

  it('fails visibly when the square PNG cannot be encoded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    encodeFails = true;
    await pick(fileOf('a.png', 'image/png', 1000, { width: 400, height: 100 }));
    $('square').click();
    await vi.waitFor(() => expect($('message').textContent).toMatch(/could not make the square/i));
    expect($('square-figure').hidden).toBe(true);
    expect($('square').hasAttribute('disabled')).toBe(false);
    expect($('download').hasAttribute('disabled')).toBe(true);
  });
});

describe('background colour and image', () => {
  const swatch = (slug: string) => document.querySelector<HTMLButtonElement>(`.swatch[data-slug="${slug}"]`)!;
  const clicked: HTMLAnchorElement[] = [];
  function captureDownloads() {
    clicked.length = 0;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
  }
  async function pickBackground(file: File) {
    const input = $<HTMLInputElement>('bg-file');
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await tick();
  }

  it('offers a None swatch and the design palette, disabled until an image is loaded', async () => {
    const slugs = [...document.querySelectorAll<HTMLButtonElement>('.swatch')].map((b) => b.dataset.slug);
    expect(slugs[0]).toBe('none');
    expect(slugs).toEqual(expect.arrayContaining(['midnight', 'snow', 'coral', 'ocean']));
    expect(swatch('ocean').getAttribute('aria-label')).toBe('Ocean');
    expect(swatch('ocean').style.backgroundColor).toBe('rgb(14, 165, 233)');
    expect($<HTMLFieldSetElement>('background').disabled).toBe(true);
    await pick(fileOf('a.png', 'image/png', 1000));
    expect($<HTMLFieldSetElement>('background').disabled).toBe(false);
    expect(swatch('none').getAttribute('aria-pressed')).toBe('true');
  });

  it('previews the cut-out over the chosen colour at its original size and downloads it with the colour in the name', async () => {
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([0, 255]), width: 2, height: 1 });
    await pick(fileOf('holiday photo.jpg', 'image/jpeg', 1000, { width: 2, height: 1 }));
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    const resultUrl = $<HTMLImageElement>('result').getAttribute('src');
    swatch('ocean').click();
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    expect(swatch('ocean').getAttribute('aria-pressed')).toBe('true');
    expect(swatch('none').getAttribute('aria-pressed')).toBe('false');
    expect(fills.at(-1)).toEqual({ style: '#0ea5e9', args: [0, 0, 2, 1], canvas: { width: 2, height: 1 } });
    const draw = draws.at(-1)!;
    expect(draw.canvas).toEqual({ width: 2, height: 1 });
    expect(draw.args).toEqual([0, 0, 2, 1]);
    const created = vi.mocked(URL.createObjectURL).mock;
    expect(draw.source).toBe(created.calls[created.results.findIndex((r) => r.value === resultUrl)][0]);
    expect($('composite-caption').textContent).toBe('With background · 2 × 1 · Ocean');
    captureDownloads();
    $('download').click();
    expect(clicked).toHaveLength(1);
    expect(clicked[0].download).toBe('holiday photo-bg-ocean.png');
    expect(clicked[0].getAttribute('href')).toBe($<HTMLImageElement>('composite').getAttribute('src'));
  });

  it('enables Download for a background on the original image, and None restores the previous behaviour', async () => {
    await pick(fileOf('a.png', 'image/png', 1000));
    swatch('coral').click();
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    expect($('download').hasAttribute('disabled')).toBe(false);
    const compositeUrl = $<HTMLImageElement>('composite').getAttribute('src');
    swatch('none').click();
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(true));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(compositeUrl);
    expect($('download').hasAttribute('disabled')).toBe(true);
  });

  it('re-composites the square, and names the download after both', async () => {
    await pick(fileOf('wide logo.png', 'image/png', 1000, { width: 400, height: 100 }));
    swatch('snow').click();
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    $('square').click();
    await vi.waitFor(() => expect($('composite-caption').textContent).toContain('400 × 400'));
    expect(fills.at(-1)).toMatchObject({ style: '#f8fafc', canvas: { width: 400, height: 400 } });
    captureDownloads();
    $('download').click();
    expect(clicked[0].download).toBe('wide logo-square-bg-snow.png');
  });

  it('draws an uploaded background image scaled to cover the canvas, under the subject', async () => {
    await pick(fileOf('logo.png', 'image/png', 1000, { width: 200, height: 200 }));
    const bg = fileOf('beach.jpg', 'image/jpeg', 1000, { width: 400, height: 100 });
    await pickBackground(bg);
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    const onCanvas = draws.filter((d) => d.canvas.width === 200 && d.canvas.height === 200);
    expect(onCanvas.at(-2)).toMatchObject({ source: bg, args: [-300, 0, 800, 200] });
    expect(onCanvas.at(-1)!.args).toEqual([0, 0, 200, 200]);
    expect($('composite-caption').textContent).toBe('With background · 200 × 200 · your image');
    expect(swatch('none').getAttribute('aria-pressed')).toBe('false');
    captureDownloads();
    $('download').click();
    expect(clicked[0].download).toBe('logo-bg-image.png');
  });

  it('validates the background image like any upload', async () => {
    await pick(fileOf('a.png', 'image/png', 1000));
    await pickBackground(fileOf('bg.gif', 'image/gif', 1000));
    expect($('message').textContent).toMatch(/not supported/);
    expect($('composite-figure').hidden).toBe(true);
  });

  it('Start over clears the background and its preview', async () => {
    await pick(fileOf('a.png', 'image/png', 1000));
    swatch('mint').click();
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    const url = $<HTMLImageElement>('composite').getAttribute('src');
    $('reset').click();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(url);
    expect($('composite-figure').hidden).toBe(true);
    expect(swatch('mint').getAttribute('aria-pressed')).toBe('false');
  });
});

describe('marketing pack', () => {
  async function readZipNames(blob: Blob): Promise<string[]> {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const v = new DataView(buf.buffer);
    const end = buf.length - 22;
    let p = v.getUint32(end + 16, true);
    const names = [];
    for (let i = 0; i < v.getUint16(end + 10, true); i++) {
      const len = v.getUint16(p + 28, true);
      names.push(new TextDecoder().decode(buf.subarray(p + 46, p + 46 + len)));
      p += 46 + len;
    }
    return names;
  }

  it('downloads one ZIP with a PNG per preset, the logo centred in each safe area', async () => {
    const { PACK_PRESETS, containIn } = await import('./image');
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([0, 255]), width: 2, height: 1 });
    await pick(fileOf('brand.png', 'image/png', 1000, { width: 400, height: 100 }));
    expect($('pack').hasAttribute('disabled')).toBe(false);
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    document.querySelector<HTMLButtonElement>('.swatch[data-slug="midnight"]')!.click();
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    draws = [];
    fills = [];
    $('pack').click();
    await vi.waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0].download).toBe('brand-marketing-pack.zip');
    const created = vi.mocked(URL.createObjectURL).mock;
    const zipBlob = created.calls[created.results.findIndex((r) => r.value === clicked[0].getAttribute('href'))][0] as Blob;
    expect(zipBlob.type).toBe('application/zip');
    expect(await readZipNames(zipBlob)).toEqual(PACK_PRESETS.map((p) => `brand-${p.name}-${p.width}x${p.height}.png`));
    for (const p of PACK_PRESETS) {
      const canvas = { width: p.width, height: p.height };
      expect(fills).toContainEqual({ style: '#0f172a', args: [0, 0, p.width, p.height], canvas });
      const r = containIn({ width: 400, height: 100 }, p);
      expect(draws).toContainEqual(expect.objectContaining({ args: [r.x, r.y, r.width, r.height], canvas }));
    }
    expect($('status').textContent).toMatch(/marketing pack ready/i);
  });

  it('uses the first palette colour when no background is chosen', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await pick(fileOf('a.png', 'image/png', 1000));
    $('pack').click();
    await vi.waitFor(() => expect($('status').textContent).toMatch(/ready/));
    expect(new Set(fills.map((f) => f.style))).toEqual(new Set(['#0f172a']));
  });

  it('fails visibly when a pack image cannot be encoded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await pick(fileOf('a.png', 'image/png', 1000));
    encodeFails = true;
    $('pack').click();
    await vi.waitFor(() => expect($('message').textContent).toMatch(/could not make the marketing pack/i));
    expect($('pack').hasAttribute('disabled')).toBe(false);
  });
});

describe('HEIC photos', () => {
  const clicked: HTMLAnchorElement[] = [];
  function captureDownloads() {
    clicked.length = 0;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
  }
  const shown = () => vi.waitFor(() => expect($('original-figure').hidden).toBe(false));

  it('shows an iPhone photo upright at its size via the decoder where the browser cannot read HEIC', async () => {
    const photo = heicOf('IMG_0001.HEIC', 'image/heic', { width: 3024, height: 4032 });
    await pick(photo);
    await shown();
    expect($('original-caption').textContent).toBe('Original · 3024 × 4032');
    expect($('remove').hasAttribute('disabled')).toBe(false);
    expect($('message').hidden).toBe(true);
    expect(heicTo).toHaveBeenCalledWith({ blob: photo, type: 'bitmap' });
    expect(await decoderLoads()).toBe(1);
    expect($('status').textContent).toBe('');
  });

  it('says it is converting while the photo decodes', async () => {
    let finish!: () => void;
    heicTo.mockImplementation(({ blob }) => new Promise((r) => (finish = () => r({ ...blob.fake, close() {} }))));
    await pick(heicOf('IMG_0002.heic'));
    await vi.waitFor(() => expect($('status').textContent).toBe('Converting HEIC photo…'));
    expect($('remove').hasAttribute('disabled')).toBe(true);
    finish();
    await shown();
    expect($('status').textContent).toBe('');
  });

  it("uses the browser's own HEIC support (Safari) and then loads no decoder", async () => {
    nativeHeic = true;
    await pick(heicOf('IMG_0003.HEIC', 'image/heif', { width: 4032, height: 3024 }));
    await shown();
    expect($('original-caption').textContent).toContain('4032 × 3024');
    expect(await decoderLoads()).toBe(0);
  });

  it.each([
    ['a PNG', () => fileOf('a.png', 'image/png', 1000)],
    ['a JPEG', () => fileOf('a.jpg', 'image/jpeg', 1000)],
    ['a WebP', () => fileOf('a.webp', 'image/webp', 1000)],
  ])('downloads no decoder for %s', async (_n, file) => {
    await pick(file());
    await shown();
    expect(await decoderLoads()).toBe(0);
  });

  it.each([
    ['an empty type and a .heic name', () => heicOf('IMG_0004.heic', '')],
    ['application/octet-stream and a .HEIF name', () => heicOf('IMG_0004.HEIF', 'application/octet-stream')],
    ['application/octet-stream and HEIC bytes only', () => heicOf('IMG_0004', 'application/octet-stream')],
  ])('recognises a HEIC with %s', async (_n, file) => {
    await pick(file());
    await shown();
    expect($('remove').hasAttribute('disabled')).toBe(false);
  });

  it('reports a fake .heic that cannot be decoded and starts no processing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    heicTo.mockRejectedValue('HEIF image not found');
    await pick(fileOf('renamed.heic', '', 1000, undefined, true));
    await vi.waitFor(() => expect($('message').textContent).toMatch(/could not be read/));
    expect($('original-figure').hidden).toBe(true);
    expect($('remove').hasAttribute('disabled')).toBe(true);
    expect($('status').textContent).toBe('');
    expect(removeBackground).not.toHaveBeenCalled();
  });

  it('applies the 50 MB limit to HEIC', async () => {
    await pick(fileOf('big.heic', 'image/heic', 50 * 1024 * 1024 + 1, undefined, true));
    expect($('message').textContent).toMatch(/larger than 50 MB/);
    expect(await decoderLoads()).toBe(0);
  });

  it('removes the background, squares and packs a HEIC photo as PNGs named from the original', async () => {
    removeBackground.mockResolvedValue({ png: cutoutWithAlpha([0, 255]), width: 2, height: 1 });
    await pick(heicOf('IMG_0001.HEIC'));
    await shown();
    $('remove').click();
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    expect(removeBackground.mock.calls[0][0].type).toBe('image/png'); // the model gets the PNG
    expect($('result-caption').textContent).toContain('2 × 1 · transparent PNG');
    captureDownloads();
    $('download').click();
    expect(clicked[0].download).toBe('IMG_0001-no-bg.png');
    $('square').click();
    await vi.waitFor(() => expect($('square-figure').hidden).toBe(false));
    $('download').click();
    expect(clicked[1].download).toBe('IMG_0001-square.png');
    $('pack').click();
    await vi.waitFor(() => expect(clicked).toHaveLength(3));
    expect(clicked[2].download).toBe('IMG_0001-marketing-pack.zip');
  });

  it('accepts a HEIC background image and scales it to cover the canvas like a PNG', async () => {
    await pick(fileOf('logo.png', 'image/png', 1000, { width: 200, height: 200 }));
    const input = $<HTMLInputElement>('bg-file');
    const bg = heicOf('beach.heif', 'image/heif', { width: 400, height: 100 });
    Object.defineProperty(input, 'files', { value: [bg], configurable: true });
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect($('composite-figure').hidden).toBe(false));
    const onCanvas = draws.filter((d) => d.canvas.width === 200 && d.canvas.height === 200);
    expect(onCanvas.at(-2)).toMatchObject({ args: [-300, 0, 800, 200] });
    expect((onCanvas.at(-2)!.source as File).type).toBe('image/png');
    expect($('composite-caption').textContent).toBe('With background · 200 × 200 · your image');
    expect($('message').hidden).toBe(true);
  });
});
