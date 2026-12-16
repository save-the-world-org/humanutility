import { removeBackground, type Progress } from './segment/client';
import './style.css';
import {
  applyAlpha,
  containIn,
  coverOf,
  downloadName,
  PACK_PRESETS,
  packFileName,
  PALETTE,
  sameDimensions,
  squareOf,
  type Size,
  type Swatch,
} from './image';
import { heicToPng } from './heic';
import { isGenericType, isHeic, validateFile } from './validation';
import { zip, type ZipEntry } from './zip';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = $<HTMLInputElement>('file');
const drop = $<HTMLLabelElement>('drop');
const message = $<HTMLParagraphElement>('message');
const statusLine = $<HTMLParagraphElement>('status');
const removeButton = $<HTMLButtonElement>('remove');
const squareButton = $<HTMLButtonElement>('square');
const downloadButton = $<HTMLButtonElement>('download');
const resetButton = $<HTMLButtonElement>('reset');
const packButton = $<HTMLButtonElement>('pack');
const backgroundSet = $<HTMLFieldSetElement>('background');
const bgFileInput = $<HTMLInputElement>('bg-file');
const originalImg = $<HTMLImageElement>('original');
const resultImg = $<HTMLImageElement>('result');
const squareImg = $<HTMLImageElement>('square-preview');
const compositeImg = $<HTMLImageElement>('composite');

type Background = { kind: 'colour'; swatch: Swatch } | { kind: 'image'; file: File; size: Size };

const swatchButtons = [undefined, ...PALETTE].map((swatch) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = swatch ? 'swatch' : 'swatch checker';
  b.dataset.slug = swatch?.slug ?? 'none';
  b.title = swatch?.label ?? 'None (transparent)';
  b.setAttribute('aria-label', b.title);
  if (swatch) b.style.backgroundColor = swatch.hex; // CSSOM, so CSP style-src 'self' allows it
  b.addEventListener('click', () => void chooseBackground(swatch && { kind: 'colour', swatch }));
  $('swatches').append(b);
  return b;
});

interface State {
  file: File;
  size: Size;
  originalUrl: string;
  result?: Blob;
  resultUrl?: string;
  square?: { side: number; url: string; blob: Blob };
  background?: Background;
  composite?: { size: Size; url: string };
}
let state: State | undefined;
let busy = false;

function showMessage(text: string) {
  message.textContent = text;
  message.hidden = text === '';
}

function render() {
  removeButton.disabled = !state || busy || !!state.result;
  squareButton.disabled = !state || busy || !!state.square;
  downloadButton.disabled = !(state?.composite || state?.square || state?.result) || busy;
  packButton.disabled = !state || busy;
  resetButton.disabled = !state || busy;
  backgroundSet.disabled = !state || busy;
  const bg = state?.background;
  for (const b of swatchButtons) {
    const pressed = bg ? bg.kind === 'colour' && bg.swatch.slug === b.dataset.slug : b.dataset.slug === 'none';
    b.setAttribute('aria-pressed', String(pressed));
  }
  $('composite-figure').hidden = !state?.composite;
  $('original-figure').hidden = !state;
  $('result-figure').hidden = !state?.resultUrl;
  $('square-figure').hidden = !state?.square;
  if (state) {
    originalImg.src = state.originalUrl;
    $('original-caption').textContent = `Original · ${state.size.width} × ${state.size.height}`;
  }
  if (state?.resultUrl) {
    resultImg.src = state.resultUrl;
    $('result-caption').textContent = `Result · ${state.size.width} × ${state.size.height} · transparent PNG`;
  }
  if (state?.square) {
    squareImg.src = state.square.url;
    $('square-caption').textContent = `Square · ${state.square.side} × ${state.square.side} · transparent PNG`;
  }
  if (state?.composite && state.background) {
    const { size, url } = state.composite;
    compositeImg.src = url;
    const what = state.background.kind === 'colour' ? state.background.swatch.label : 'your image';
    $('composite-caption').textContent = `With background · ${size.width} × ${size.height} · ${what}`;
  }
}

function dropComposite() {
  if (state?.composite) URL.revokeObjectURL(state.composite.url);
  if (state) state.composite = undefined;
}

function dropSquare() {
  if (state?.square) URL.revokeObjectURL(state.square.url);
  if (state) state.square = undefined;
}

function release() {
  if (state) URL.revokeObjectURL(state.originalUrl);
  if (state?.resultUrl) URL.revokeObjectURL(state.resultUrl);
  dropSquare();
  dropComposite();
  state = undefined;
}

function reset() {
  release();
  fileInput.value = '';
  statusLine.textContent = '';
  render();
}

/**
 * Validates an upload and, when it is HEIC, converts it to PNG on this device.
 * Resolves to the image to work on, or undefined after showing why not.
 */
async function accept(file: File, unreadable: string): Promise<File | undefined> {
  // Only a file whose type the browser does not know is identified by its bytes.
  const head = isGenericType(file.type) ? new Uint8Array(await file.slice(0, 12).arrayBuffer()) : undefined;
  const check = validateFile(file, head);
  if (!check.ok) {
    showMessage(check.message);
    return undefined;
  }
  if (!isHeic(file, head)) return file;
  busy = true;
  statusLine.textContent = 'Converting HEIC photo…';
  render();
  try {
    return await heicToPng(file);
  } catch (err) {
    console.error(err);
    showMessage(unreadable);
    return undefined;
  } finally {
    busy = false;
    statusLine.textContent = '';
  }
}

async function load(file: File) {
  if (busy) return;
  showMessage('');
  const image = await accept(file, 'That HEIC photo could not be read. It may be damaged or too large for this browser; try another file.');
  if (!image) return render();
  release();
  statusLine.textContent = '';
  try {
    const bitmap = await createImageBitmap(image);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    state = { file: image, size, originalUrl: URL.createObjectURL(image) };
  } catch {
    showMessage('That image could not be read. It may be damaged; try another file.');
  }
  render();
}

function canvasOf(size: Size) {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas is not available');
  return { canvas, ctx };
}

/** Encodes the canvas as PNG and checks the PNG decodes at exactly `size`. */
async function toPng(canvas: HTMLCanvasElement, size: Size): Promise<Blob> {
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('could not encode PNG');
  const out = await createImageBitmap(png);
  const got = { width: out.width, height: out.height };
  out.close();
  if (!sameDimensions(got, size)) throw new Error(`PNG is ${got.width} × ${got.height}, expected ${size.width} × ${size.height}`);
  return png;
}

/** Draws an image at exactly `size` and returns its RGBA pixels. */
async function pixelsAt(source: Blob, size: Size): Promise<Uint8ClampedArray> {
  const bitmap = await createImageBitmap(source);
  const { ctx } = canvasOf(size);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  return ctx.getImageData(0, 0, size.width, size.height).data;
}

/**
 * Runs the model in the browser, then copies its alpha mask onto the original
 * pixels so the output always has the original's exact dimensions.
 */
async function cutOut(file: File, size: Size): Promise<Blob> {
  const { png: cutout } = await removeBackground(file, (p) => {
    statusLine.textContent = progressText(p);
  });
  const [original, mask] = await Promise.all([pixelsAt(file, size), pixelsAt(cutout, size)]);
  const { canvas, ctx } = canvasOf(size);
  ctx.putImageData(new ImageData(applyAlpha(original, mask), size.width, size.height), 0, 0);
  return toPng(canvas, size);
}

/** What the status line says while the model runs on this device. */
export function progressText(p: Progress): string {
  if (p.stage === 'model') {
    const pct = p.total && p.loaded !== undefined ? ` ${Math.round((p.loaded / p.total) * 100)}%` : '';
    return `Downloading the model (first run only)…${pct}`;
  }
  if (p.stage === 'compose' && p.fraction !== undefined) return `Removing background… ${Math.round(p.fraction * 100)}%`;
  return 'Removing background…';
}

/**
 * Draws the image unscaled and centered on a transparent square whose side is
 * its larger dimension, and returns it as a PNG.
 */
async function makeSquare(source: Blob, size: Size): Promise<Blob> {
  const { side, x, y } = squareOf(size);
  const bitmap = await createImageBitmap(source);
  const { canvas, ctx } = canvasOf({ width: side, height: side });
  ctx.drawImage(bitmap, x, y, size.width, size.height);
  bitmap.close();
  return toPng(canvas, { width: side, height: side });
}

/** Fills the canvas with a colour, or draws the background image scaled to cover it. */
async function paintBackground(ctx: CanvasRenderingContext2D, size: Size, bg: Background) {
  if (bg.kind === 'colour') {
    ctx.fillStyle = bg.swatch.hex;
    ctx.fillRect(0, 0, size.width, size.height);
    return;
  }
  const bitmap = await createImageBitmap(bg.file);
  const r = coverOf(bg.size, size);
  ctx.drawImage(bitmap, r.x, r.y, r.width, r.height);
  bitmap.close();
}

/** The latest output (square, cut-out or original) over the background, at that output's size. */
async function makeComposite(current: State, bg: Background): Promise<{ png: Blob; size: Size }> {
  const side = current.square?.side;
  const size = side ? { width: side, height: side } : current.size;
  const { canvas, ctx } = canvasOf(size);
  await paintBackground(ctx, size, bg);
  const bitmap = await createImageBitmap(current.square?.blob ?? current.result ?? current.file);
  ctx.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  return { png: await toPng(canvas, size), size };
}

/** Rebuilds the background preview after the background or the image under it changes. */
async function refreshComposite(current: State) {
  if (current.composite) URL.revokeObjectURL(current.composite.url);
  current.composite = undefined;
  const bg = current.background;
  if (!bg) return;
  try {
    const { png, size } = await makeComposite(current, bg);
    if (state === current && current.background === bg) current.composite = { size, url: URL.createObjectURL(png) };
  } catch (err) {
    console.error(err);
    showMessage('Could not apply the background. The image may be too large for this browser.');
  }
}

async function chooseBackground(bg: Background | undefined) {
  if (!state || busy) return;
  const current = state;
  busy = true;
  showMessage('');
  current.background = bg;
  render();
  await refreshComposite(current);
  busy = false;
  render();
}

/**
 * Renders the logo (the cut-out if there is one) centred in each preset's safe
 * area over the background, and bundles the PNGs into one ZIP.
 */
async function makePack(current: State): Promise<Blob> {
  const bg = current.background ?? { kind: 'colour', swatch: PALETTE[0] };
  const logo = await createImageBitmap(current.result ?? current.file);
  const entries: ZipEntry[] = [];
  try {
    for (const [i, preset] of PACK_PRESETS.entries()) {
      statusLine.textContent = `Making the marketing pack… ${i + 1} of ${PACK_PRESETS.length}`;
      const { canvas, ctx } = canvasOf(preset);
      await paintBackground(ctx, preset, bg);
      const r = containIn(current.size, preset);
      ctx.drawImage(logo, r.x, r.y, r.width, r.height);
      const png = await toPng(canvas, preset);
      canvas.width = canvas.height = 0; // free the large canvas before the next one
      entries.push({ name: packFileName(current.file.name, preset), data: new Uint8Array(await png.arrayBuffer()) });
    }
  } finally {
    logo.close();
  }
  return new Blob([zip(entries)], { type: 'application/zip' });
}

squareButton.addEventListener('click', async () => {
  if (!state || busy || state.square) return;
  const current = state;
  busy = true;
  showMessage('');
  render();
  try {
    const png = await makeSquare(current.result ?? current.file, current.size);
    if (state === current) {
      current.square = { side: squareOf(current.size).side, url: URL.createObjectURL(png), blob: png };
      await refreshComposite(current);
      statusLine.textContent = 'Square ready. Check the preview, then download.';
    }
  } catch (err) {
    console.error(err);
    showMessage('Could not make the square. The image may be too large for this browser.');
  } finally {
    busy = false;
    render();
  }
});

removeButton.addEventListener('click', async () => {
  if (!state || busy) return;
  const current = state;
  busy = true;
  showMessage('');
  statusLine.textContent = 'Removing background…';
  render();
  try {
    const result = await cutOut(current.file, current.size);
    if (state === current) {
      current.result = result;
      current.resultUrl = URL.createObjectURL(result);
      dropSquare(); // a square made before removal still has the background
      await refreshComposite(current);
      statusLine.textContent = 'Done. Check the preview, then download.';
    }
  } catch (err) {
    console.error(err);
    statusLine.textContent = '';
    showMessage('Background removal failed. Try again, or try a smaller image.');
  } finally {
    busy = false;
    render();
  }
});

downloadButton.addEventListener('click', () => {
  if (!state) return;
  const a = document.createElement('a');
  if (state.composite && state.background) {
    a.href = state.composite.url;
    const bg = state.background.kind === 'colour' ? state.background.swatch.slug : 'image';
    a.download = downloadName(state.file.name, `${state.square ? 'square-' : ''}bg-${bg}`);
  } else if (state.square) {
    a.href = state.square.url;
    a.download = downloadName(state.file.name, 'square');
  } else if (state.resultUrl) {
    a.href = state.resultUrl;
    a.download = downloadName(state.file.name);
  } else {
    return;
  }
  a.click();
});

packButton.addEventListener('click', async () => {
  if (!state || busy) return;
  const current = state;
  busy = true;
  showMessage('');
  render();
  try {
    const pack = await makePack(current);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(pack);
    a.download = downloadName(current.file.name, 'marketing-pack', 'zip');
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    statusLine.textContent = `Marketing pack ready: ${PACK_PRESETS.length} PNGs in ${a.download}.`;
  } catch (err) {
    console.error(err);
    statusLine.textContent = '';
    showMessage('Could not make the marketing pack. The images may be too large for this browser.');
  } finally {
    busy = false;
    render();
  }
});

bgFileInput.addEventListener('change', async () => {
  const file = bgFileInput.files?.[0];
  bgFileInput.value = '';
  if (!file || !state || busy) return;
  const image = await accept(file, 'That background image could not be read. Try another file.');
  render();
  if (!image) return;
  try {
    const bitmap = await createImageBitmap(image);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    await chooseBackground({ kind: 'image', file: image, size });
  } catch {
    showMessage('That background image could not be read. Try another file.');
  }
});

resetButton.addEventListener('click', () => {
  showMessage('');
  reset();
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void load(file);
});

drop.addEventListener('dragover', (e) => {
  e.preventDefault();
  drop.classList.add('over');
});
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const file = e.dataTransfer?.files[0];
  if (file) void load(file);
});

render();
