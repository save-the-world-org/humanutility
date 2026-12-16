# 1. Decode HEIC in the browser with an LGPL-3.0 decoder

- Status: accepted
- Date: 2026-12-16
- Issue: #17
- Decided by: jared

## Context

The background remover rejected iPhone photos (`.heic`, `.heif`). HEIC must
open in every browser (Chrome, Edge, Firefox and Safari), and the photo must
never leave the device. Only Safari decodes HEIC itself, so other browsers need
a decoder that runs in the page.

HEIC images are HEVC-coded. The decoders that do this in WebAssembly are builds
of libheif and libde265, which are LGPL-3.0. The org's dependency rule allows
only MIT, Apache 2 or BSD. Packages with permissive labels (`heic2any`,
`@discourse/heic`) bundle the same LGPL code, so they were ruled out. Converting
on the server would break the promise that images are never uploaded.
ImageMagick (or a WebAssembly build of it, such as magick-wasm) reads HEIC
through the same libheif and libde265, so it carries the same licence and patent
questions, at several times the download size.

## Decision

Use [heic-to](https://github.com/hoppergee/heic-to) 1.6.7, pinned, which
declares LGPL-3.0, as a recorded exception to the permissive-only rule:

- Its build that needs no `'unsafe-eval'` (`dist/csp/heic-to.js`: libheif and
  libde265 compiled to plain JavaScript, its decoding worker inside it) is
  copied unmodified, with its `LICENSE`, by `scripts/copy-decoder.mjs` to
  `/vendor/heic-to/`, and pinned there by SHA-256. heic-to publishes no
  separate `.wasm` file (its WebAssembly build needs `'unsafe-eval'`, which
  this site's policy refuses, and `@jsquash/heic` is not on npm), so the
  separate, replaceable unit is this one file: it is never bundled into the
  app's own code, and anyone can swap in another build of the library by
  replacing it.
- The page imports it from this site only when a HEIC photo is picked and the
  browser cannot decode it itself. The page contacts no other host, and the
  current Content-Security-Policy already allows it (`script-src 'self'`,
  `worker-src 'self' blob:` for the worker it starts from a blob).
- The README names the decoder and its licence.

HEVC patent exposure is accepted: decoding happens on the person's own device,
the site is free and non-commercial, and nothing is sold.

## Consequences

- HEIC works in every browser; Safari downloads nothing extra.
- About 3 MB is downloaded once, from this site, the first time a HEIC photo is
  picked outside Safari.
- Upgrading heic-to means updating the pinned hash in
  `scripts/copy-decoder.mjs`, and re-checking the licence.
