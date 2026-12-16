import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = join(dirname(fileURLToPath(import.meta.url)), 'copy-model.mjs');
const weights = Buffer.from('fake weights');
const sha256 = createHash('sha256').update(weights).digest('hex');

// Runs a copy of copy-model.mjs in a scratch tree holding a fake model and pin.
function run(pin) {
  const root = mkdtempSync(join(tmpdir(), 'copy-model-'));
  mkdirSync(join(root, 'scripts'));
  copyFileSync(script, join(root, 'scripts/copy-model.mjs'));
  const models = join(root, 'node_modules/@dloizides/background-removal/models');
  mkdirSync(models, { recursive: true });
  writeFileSync(join(models, 'modnet.onnx'), weights);
  writeFileSync(join(root, 'model-pin.json'), JSON.stringify(pin));
  const res = spawnSync(process.execPath, [join(root, 'scripts/copy-model.mjs')], { encoding: 'utf8' });
  return { ...res, copied: existsSync(join(root, 'public/models/modnet.onnx')) };
}

describe('copy-model', () => {
  it('copies the model when the review date has passed', () => {
    const res = run({ model: 'MODNet', sha256, reviewBy: '2000-01-01' });
    expect(res.status).toBe(0);
    expect(res.copied).toBe(true);
  });

  it('still fails the build on a hash mismatch', () => {
    const res = run({ model: 'MODNet', sha256: '0'.repeat(64), reviewBy: '2999-01-01' });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('model hash mismatch');
    expect(res.copied).toBe(false);
  });
});
