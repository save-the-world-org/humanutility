import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';

const staticDir = mkdtempSync(join(tmpdir(), 'humanutility-'));
writeFileSync(join(staticDir, 'app.js'), 'console.log(1)');
writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>humanutility</title>');
const app = createApp(staticDir);

describe('server', () => {
  it('GET /healthz returns 200', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('serves the built UI at /', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>humanutility</title>');
  });

  it('sets basic security headers', async () => {
    const res = await request(app).get('/');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('lets the in-browser model run from this origin alone', async () => {
    const csp = (await request(app).get('/')).headers['content-security-policy'];
    expect(csp).toMatch(/script-src [^;]*'wasm-unsafe-eval'/);
    // The model and its runtime come from this origin: no other host, and no eval.
    expect(csp).not.toMatch(/'unsafe-eval'/);
    expect(csp).not.toMatch(/https?:\/\//);
    expect(csp).toMatch(/connect-src 'self' blob: data:(;|$)/);
  });

  it.each(['post', 'put'] as const)('does not accept %s uploads', async (method) => {
    const res = await request(app)[method]('/').attach('file', Buffer.from('x'), 'a.png');
    expect(res.status).toBe(404);
  });

  it('revalidates the page but lets assets be cached', async () => {
    const page = await request(app).get('/');
    expect(page.headers['cache-control']).toBe('no-cache, no-transform');
    const asset = await request(app).get('/app.js');
    expect(asset.status).toBe(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=3600');
  });

  it('returns 404 for unknown files', async () => {
    const res = await request(app).get('/missing.js');
    expect(res.status).toBe(404);
  });
});

// Serving must never depend on the date: the probes use /healthz, so a date
// check would take every pod down with it.
describe('server with the clock far ahead', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('GET /healthz returns 200', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('serves the built UI at / with the security headers', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>humanutility</title>');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it.each(['/healthz', '/', '/app.js', '/missing.js'])('never answers 503 at %s', async (path) => {
    const res = await request(app).get(path);
    expect(res.status).not.toBe(503);
  });
});

// The model's review date is data for the scheduled reminder alone. The needles
// are built here so this file does not match itself.
describe('server and the model review date', () => {
  const needles = ['review' + 'By', 'model' + '-pin'];
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');

  function files(dir: string): string[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
    );
  }

  it.each(['server', 'dist-server'])('nothing under %s reads the review date or its file', (dir) => {
    for (const file of files(join(root, dir))) {
      const text = readFileSync(file, 'utf8');
      for (const needle of needles) expect(text, `${file} mentions ${needle}`).not.toContain(needle);
    }
  });
});
