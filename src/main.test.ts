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
  resultSize = undefined;
  encodeFails = false;
  decodeFails = false;
  document.body.innerHTML = html.slice(html.indexOf('<body>') + 6, html.indexOf('<script'));
  vi.stubGlobal('createImageBitmap', async (b: Blob & { fake?: Fake }) => {
    if (decodeFails) throw new Error('bad image');
    const f = b.fake ?? { width: 0, height: 0 };
    return { width: f.width, height: f.height, pixels: f.pixels, close() {} };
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
    return {
      drawImage: (bmp: Fake) => (drawn = bmp),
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
