import { removeBackground } from '@imgly/background-removal';
import './style.css';
import { applyAlpha, downloadName, sameDimensions, type Size } from './image';
import { validateFile } from './validation';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = $<HTMLInputElement>('file');
const drop = $<HTMLLabelElement>('drop');
const message = $<HTMLParagraphElement>('message');
const statusLine = $<HTMLParagraphElement>('status');
const removeButton = $<HTMLButtonElement>('remove');
const downloadButton = $<HTMLButtonElement>('download');
const resetButton = $<HTMLButtonElement>('reset');
const originalImg = $<HTMLImageElement>('original');
const resultImg = $<HTMLImageElement>('result');

interface State {
  file: File;
  size: Size;
  originalUrl: string;
  result?: Blob;
  resultUrl?: string;
}
let state: State | undefined;
let busy = false;

function showMessage(text: string) {
  message.textContent = text;
  message.hidden = text === '';
}

function render() {
  removeButton.disabled = !state || busy || !!state.result;
  downloadButton.disabled = !state?.result || busy;
  resetButton.disabled = !state || busy;
  $('original-figure').hidden = !state;
  $('result-figure').hidden = !state?.resultUrl;
  if (state) {
    originalImg.src = state.originalUrl;
    $('original-caption').textContent = `Original · ${state.size.width} × ${state.size.height}`;
  }
  if (state?.resultUrl) {
    resultImg.src = state.resultUrl;
    $('result-caption').textContent = `Result · ${state.size.width} × ${state.size.height} · transparent PNG`;
  }
}

function release() {
  if (state) URL.revokeObjectURL(state.originalUrl);
  if (state?.resultUrl) URL.revokeObjectURL(state.resultUrl);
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
  if (!state?.result || !state.resultUrl) return;
  const a = document.createElement('a');
  a.href = state.resultUrl;
  a.download = downloadName(state.file.name);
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
