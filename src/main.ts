import { removeBackground } from '@imgly/background-removal';
import './style.css';
import { applyAlpha, downloadName, sameDimensions, squareOf, type Size } from './image';
import { validateFile } from './validation';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = $<HTMLInputElement>('file');
const drop = $<HTMLLabelElement>('drop');
const message = $<HTMLParagraphElement>('message');
const statusLine = $<HTMLParagraphElement>('status');
const removeButton = $<HTMLButtonElement>('remove');
const squareButton = $<HTMLButtonElement>('square');
const downloadButton = $<HTMLButtonElement>('download');
const resetButton = $<HTMLButtonElement>('reset');
const originalImg = $<HTMLImageElement>('original');
const resultImg = $<HTMLImageElement>('result');
const squareImg = $<HTMLImageElement>('square-preview');

interface State {
  file: File;
  size: Size;
  originalUrl: string;
  result?: Blob;
  resultUrl?: string;
  square?: { side: number; url: string };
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
  downloadButton.disabled = !(state?.square || state?.result) || busy;
  resetButton.disabled = !state || busy;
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
}

function dropSquare() {
  if (state?.square) URL.revokeObjectURL(state.square.url);
  if (state) state.square = undefined;
}

function release() {
  if (state) URL.revokeObjectURL(state.originalUrl);
  if (state?.resultUrl) URL.revokeObjectURL(state.resultUrl);
  dropSquare();
  state = undefined;
}

function reset() {
  release();
  fileInput.value = '';
  statusLine.textContent = '';
  render();
}

async function load(file: File) {
  if (busy) return;
  const check = validateFile(file);
  if (!check.ok) {
    showMessage(check.message);
    return;
  }
  release();
  statusLine.textContent = '';
  showMessage('');
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    state = { file, size, originalUrl: URL.createObjectURL(file) };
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
  const cutout = await removeBackground(file, {
    output: { format: 'image/png' },
    progress: (key, current, total) => {
      const what = key.startsWith('fetch') ? 'Downloading the model (first run only)' : 'Removing background';
      statusLine.textContent = total > 0 ? `${what}… ${Math.round((current / total) * 100)}%` : `${what}…`;
    },
  });
  const [original, mask] = await Promise.all([pixelsAt(file, size), pixelsAt(cutout, size)]);
  const { canvas, ctx } = canvasOf(size);
  ctx.putImageData(new ImageData(applyAlpha(original, mask), size.width, size.height), 0, 0);
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('could not encode PNG');
  const out = await createImageBitmap(png);
  const ok = sameDimensions(out, size);
  out.close();
  if (!ok) throw new Error('result size does not match the original');
  return png;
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
  const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!png) throw new Error('could not encode PNG');
  const out = await createImageBitmap(png);
  const ok = sameDimensions(out, { width: side, height: side });
  out.close();
  if (!ok) throw new Error('square size does not match');
  return png;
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
      current.square = { side: squareOf(current.size).side, url: URL.createObjectURL(png) };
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
  if (state.square) {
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
