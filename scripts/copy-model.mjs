// Copies the background-removal model into public/, so the site serves it from
// its own origin and the browser contacts no other host.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// MODNet (Apache-2.0, github.com/ZHKKKe/MODNet), the unmodified ONNX export
// published as huggingface.co/Xenova/modnet onnx/model.onnx, as packaged in
// @dloizides/background-removal (MIT). The hash pins the exact weights served.
const MODEL = {
  from: join(root, 'node_modules/@dloizides/background-removal/models/modnet.onnx'),
  to: join(root, 'public/models/modnet.onnx'),
  sha256: '07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9',
};

const digest = createHash('sha256').update(readFileSync(MODEL.from)).digest('hex');
if (digest !== MODEL.sha256) {
  console.error(`model hash mismatch: got ${digest}, want ${MODEL.sha256}`);
  process.exit(1);
}
mkdirSync(dirname(MODEL.to), { recursive: true });
copyFileSync(MODEL.from, MODEL.to);
console.log('copied the model into public/models/');
