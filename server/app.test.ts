import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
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
