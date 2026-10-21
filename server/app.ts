import express, { type Express } from 'express';

// The background-removal model files load from the IMG.LY CDN.
// Images never leave the browser; nothing is uploaded to this server.
const MODEL_CDN = 'https://staticimgly.com';

// 'unsafe-eval' is needed because ndarray (used by the model pipeline)
// compiles its accessors with new Function; the page renders no user HTML.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval' blob: ${MODEL_CDN}`,
  `connect-src 'self' blob: data: ${MODEL_CDN}`,
  "img-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "style-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function createApp(staticDir: string): Express {
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': CONTENT_SECURITY_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    next();
  });

  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use(
    express.static(staticDir, {
      index: 'index.html',
      maxAge: '1h',
      // Hashed assets can be cached; the page itself must pick up new deploys.
      setHeaders: (res, path) => {
        if (path.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  return app;
}
