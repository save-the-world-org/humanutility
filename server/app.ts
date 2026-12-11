import express, { type Express } from 'express';

// Images never leave the browser; nothing is uploaded to this server. The
// background-removal model and its runtime are served from this origin, so the
// page contacts no other host.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "connect-src 'self' blob: data:",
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
      // no-transform stops a proxy in front, such as Cloudflare's Web Analytics,
      // injecting a third-party script into the page.
      setHeaders: (res, path) => {
        if (path.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache, no-transform');
      },
    }),
  );

  return app;
}
