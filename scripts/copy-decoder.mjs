// Copies the HEIC decoder into public/, so the site serves it from its own
// origin as a separate, unmodified, replaceable file that the page imports only
// when someone picks a HEIC photo.
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// heic-to 1.6.7 (LGPL-3.0, github.com/hoppergee/heic-to): libheif and libde265
// compiled to JavaScript, in the build that needs no 'unsafe-eval'. The hash
// pins the exact file served; see docs/decisions/0001-heic-decoder.md.
const pkg = join(root, 'node_modules/heic-to');
const out = join(root, 'public/vendor/heic-to');
const DECODER = {
  from: join(pkg, 'dist/csp/heic-to.js'),
  sha256: 'e0a515585872c319c601c33551925c9d5fee31746caf0311291ed7e6364c592c',
};

const digest = createHash('sha256').update(readFileSync(DECODER.from)).digest('hex');
if (digest !== DECODER.sha256) {
  console.error(`decoder hash mismatch: got ${digest}, want ${DECODER.sha256}`);
  process.exit(1);
}
mkdirSync(out, { recursive: true });
copyFileSync(DECODER.from, join(out, 'heic-to.js'));
copyFileSync(join(pkg, 'LICENSE'), join(out, 'LICENSE'));
console.log('copied the HEIC decoder into public/vendor/heic-to/');
