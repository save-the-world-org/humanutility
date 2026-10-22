import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/style.css', 'utf8');
const rootMatch = css.match(/:root\s*\{([^}]*)\}/);
const rootBody = rootMatch?.[1] ?? '';
const rules = css.replace(rootMatch?.[0] ?? '', '');

const tokens = Object.fromEntries(
  [...rootBody.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]),
);

function luminance(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('style.css palette', () => {
  it('defines the palette once as custom properties on :root', () => {
    for (const name of [
      'surface', 'surface-raised', 'text', 'muted', 'accent', 'accent-hover',
      'accent-tint', 'on-accent', 'border', 'danger', 'checker-light', 'checker-dark',
    ]) {
      expect(tokens, name).toHaveProperty(name);
    }
    expect(rootBody).toMatch(/color-scheme:\s*dark/);
  });

  it('has no hard-coded hex colors outside :root', () => {
    expect(rules.match(/#[0-9a-f]{3,8}\b/gi)).toBeNull();
  });

  it.each([
    ['text', 'surface'],
    ['text', 'surface-raised'],
    ['muted', 'surface'],
    ['danger', 'surface'],
    ['on-accent', 'accent'],
    ['on-accent', 'accent-hover'],
    ['muted', 'surface-raised'],
  ])('%s on %s meets WCAG AA (4.5:1)', (fg, bg) => {
    expect(contrast(tokens[fg], tokens[bg])).toBeGreaterThanOrEqual(4.5);
  });

  it('styles the drag-over state, hover, keyboard focus and disabled buttons', () => {
    expect(rules).toMatch(/\.drop\.over\s*\{[^}]*var\(--accent\)[^}]*var\(--accent-tint\)/);
    expect(rules).toMatch(/button:hover:not\(:disabled\)\s*\{[^}]*var\(--accent-hover\)/);
    expect(rules).toMatch(/:focus-visible\s*\{[^}]*outline/);
    expect(rules).toMatch(/button:disabled\s*\{[^}]*var\(--surface-raised\)/);
  });
});

describe('style.css result view (checkerboard and borders)', () => {
  it('draws the checkerboard from two distinct neutral tokens', () => {
    expect(rules).toMatch(/\.checker\s*\{[^}]*conic-gradient\(var\(--checker-dark\)[^}]*var\(--checker-light\)/);
    expect(tokens['checker-light']).not.toBe(tokens['checker-dark']);
    expect(contrast(tokens['checker-light'], tokens['checker-dark'])).toBeGreaterThan(1.3);
  });

  it('keeps image borders on the border token so they stay visible on the dark surface', () => {
    expect(rules).toMatch(/figure img\s*\{[^}]*border:\s*1px solid var\(--border\)/);
    expect(contrast(tokens.border, tokens.surface)).toBeGreaterThan(2);
  });
});
