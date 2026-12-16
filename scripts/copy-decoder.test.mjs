import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'copy-decoder.mjs');

// Runs a copy of copy-decoder.mjs in a scratch tree holding the given decoder.
function run(decoder) {
  const root = mkdtempSync(join(tmpdir(), 'copy-decoder-'));
  mkdirSync(join(root, 'scripts'));
  copyFileSync(script, join(root, 'scripts/copy-decoder.mjs'));
  const pkg = join(root, 'node_modules/heic-to');
  mkdirSync(join(pkg, 'dist/csp'), { recursive: true });
  writeFileSync(join(pkg, 'dist/csp/heic-to.js'), decoder);
  copyFileSync(join(here, '../node_modules/heic-to/LICENSE'), join(pkg, 'LICENSE'));
  const res = spawnSync(process.execPath, [join(root, 'scripts/copy-decoder.mjs')], { encoding: 'utf8' });
  const out = join(root, 'public/vendor/heic-to');
  return { ...res, out, copied: existsSync(join(out, 'heic-to.js')) };
}

describe('copy-decoder', () => {
  it('copies the pinned decoder unmodified, with its licence, into public/', () => {
    const real = readFileSync(join(here, '../node_modules/heic-to/dist/csp/heic-to.js'));
    const res = run(real);
    expect(res.status).toBe(0);
    expect(readFileSync(join(res.out, 'heic-to.js')).equals(real)).toBe(true);
    expect(readFileSync(join(res.out, 'LICENSE'), 'utf8')).toContain('GNU LESSER GENERAL PUBLIC LICENSE');
  });

  it('fails the build when the decoder is not the pinned one', () => {
    const res = run('export const heicTo = () => {};');
    expect(res.status).toBe(1);
    expect(res.stderr).toContain('decoder hash mismatch');
    expect(res.copied).toBe(false);
  });
});
