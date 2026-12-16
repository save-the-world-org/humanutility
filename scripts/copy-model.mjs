// Copies the background-removal model into public/, so the site serves it from
// its own origin and the browser contacts no other host.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// MODNet (Apache-2.0, github.com/ZHKKKe/MODNet), the unmodified ONNX export
// published as huggingface.co/Xenova/modnet onnx/model.onnx, as packaged in
// @dloizides/background-removal (MIT). The hash in model-pin.json pins the
// exact weights served. The build reads only the hash: the review date beside
// it is for the scheduled reminder, so a lapsed date never blocks a build.
const { sha256 } = JSON.parse(readFileSync(join(root, 'model-pin.json'), 'utf8'));
const MODEL = {
  from: join(root, 'node_modules/@dloizides/background-removal/models/modnet.onnx'),
  to: join(root, 'public/models/modnet.onnx'),
  sha256,
};

const digest = createHash('sha256').update(readFileSync(MODEL.from)).digest('hex');
if (digest !== MODEL.sha256) {
  console.error(`model hash mismatch: got ${digest}, want ${MODEL.sha256}`);
  process.exit(1);
}
mkdirSync(dirname(MODEL.to), { recursive: true });
copyFileSync(MODEL.from, MODEL.to);
console.log('copied the model into public/models/');
