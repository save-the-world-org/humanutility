// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const removeBackground = vi.fn();
vi.mock('@imgly/background-removal', () => ({ removeBackground }));

// The browser APIs below are the environment, not the unit: jsdom has no
// canvas or image decoding. main.ts itself runs for real.
interface Fake {
  width: number;
  height: number;
  pixels?: Uint8ClampedArray;
}
const html = readFileSync('index.html', 'utf8');
let putData: Uint8ClampedArray | undefined;
let draws: { source?: Blob; args: number[]; canvas: { width: number; height: number } }[] = [];
let resultSize: { width: number; height: number } | undefined;
let encodeFails = false;
let decodeFails = false;
let counter = 0;

function fileOf(name: string, type: string, size: number, dims = { width: 2, height: 1 }): File {
  const f = new File([new Uint8Array(Math.min(size, 8))], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  Object.assign(f, { fake: { ...dims, pixels: new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]) } });
  return f;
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
  resultSize = undefined;
  encodeFails = false;
  decodeFails = false;
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'));
  vi.stubGlobal('createImageBitmap', async (b: Blob & { fake?: Fake }) => {
    if (decodeFails) throw new Error('bad image');
    const f = b.fake ?? { width: 0, height: 0 };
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
    const blob = new Blob(['png'], { type: 'image/png' });
    Object.assign(blob, { fake: { ...(resultSize ?? { width: this.width, height: this.height }) } });
    cb(blob);
  };
  await import('./main');
});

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
    removeBackground.mockResolvedValue(cutoutWithAlpha([0, 200]));
    await pick(fileOf('photo.jpg', 'image/jpeg', 1000));
    $('remove').click();
    expect($('remove').hasAttribute('disabled')).toBe(true); // busy
    await vi.waitFor(() => expect($('result-figure').hidden).toBe(false));
    expect(Array.from(putData!)).toEqual([10, 20, 30, 0, 40, 50, 60, 200]);
    expect($('result-caption').textContent).toContain('2 × 1');
    expect($('download').hasAttribute('disabled')).toBe(false);
    expect(removeBackground).toHaveBeenCalledOnce();
    expect(fetchSpy).not.toHaveBeenCalled(); // the app itself sends no image data anywhere
    expect(removeBackground.mock.calls[0][1].output.format).toBe('image/png');
  });

  it('reports model progress in the status line', async () => {
    removeBackground.mockImplementation(async (_f, opts) => {
      opts.progress('fetch:model', 25, 100);
      expect($('status').textContent).toBe('Downloading the model (first run only)… 25%');
      opts.progress('compute:inference', 0, 0);
      expect($('status').textContent).toBe('Removing background…');
      return cutoutWithAlpha([255, 255]);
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
    removeBackground.mockResolvedValue(cutoutWithAlpha([255, 255]));
    encodeFails = true;
    await pick(fileOf('a.png', 'image/png', 1000));
    $('remove').click();
    await vi.waitFor(() => expect($('message').textContent).toMatch(/removal failed/));
    expect($('result-figure').hidden).toBe(true);
  });

  it('refuses a result whose size differs from the original', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    removeBackground.mockResolvedValue(cutoutWithAlpha([255, 255]));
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
    removeBackground.mockResolvedValue(cutoutWithAlpha([255, 255]));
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
    removeBackground.mockResolvedValue(cutout);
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
    removeBackground.mockResolvedValue(cutoutWithAlpha([255, 255]));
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
