// Phase 3 – facts the audit measured, kept from slipping back (docs/PHASE_3_IMPLEMENTATION_REPORT.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const css = read('src/styles/globals.css');

const token = (name) => {
  const m = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  assert.ok(m, `--${name} is defined as a hex colour`);
  return m[1];
};
const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('text colours used for small copy reach WCAG AA (4.5:1) on both page backgrounds', () => {
  for (const name of ['muted', 'accent-text', 'brand-700']) {
    for (const bg of [token('bg'), token('surface')]) {
      assert.ok(ratio(token(name), bg) >= 4.5, `--${name} on ${bg} is ${ratio(token(name), bg).toFixed(2)}:1`);
    }
  }
});

test('the green and orange TEXT rules use the readable shades', () => {
  assert.match(css, /\.gold, \.accent \{ color: var\(--brand-700\)/);
  assert.match(css, /\.eyebrow \{[^}]*color: var\(--accent-text\)/s);
});

test('the logo shown in the header is the small copy, and the original artwork is still kept', () => {
  assert.match(read('src/components/Logo.jsx'), /chrni-252\.png/);
  assert.ok(fs.statSync(path.join(root, 'assets/chrni-252.png')).size < 40 * 1024, 'the shown logo stays under 40 KB');
  assert.ok(fs.existsSync(path.join(root, 'assets/chrni.png')), 'the original logo file is not deleted');
});

test('web fonts stay render-blocking: loading them late measured a 0.26 layout shift', () => {
  const html = read('index.html');
  assert.match(html, /<link href="https:\/\/fonts\.googleapis\.com[^>]+rel="stylesheet"/);
  assert.doesNotMatch(html, /rel="preload" as="style" href="https:\/\/fonts\.googleapis\.com/);
});

test('the home hero picture is preloaded at the size the screen uses', () => {
  const html = read('index.html');
  assert.match(html, /location\.pathname === '\/'/);
  assert.match(html, /\? 900 : 1900/);
  assert.match(read('src/styles/globals.css'), /@media \(max-width: 800px\) \{\s*\.hero \{[^}]*w=900/);
});

test('the carousel page buttons keep a 24px-wide touch target on phones', () => {
  const phone = css.match(/@media \(max-width: 580px\) \{[\s\S]*?\n\}/g).find((b) => b.includes('.carousel-dots'));
  assert.ok(phone, 'the phone block for the carousel exists');
  assert.doesNotMatch(phone, /\.carousel-dots button \{ width: 1\d?px/);
});

test('a service account is not offered the new-listing form (the API refuses it)', () => {
  const app = read('src/App.jsx');
  const at = app.indexOf('path="property/new"');
  assert.ok(at > 0);
  const line = app.slice(at, at + 260);
  assert.match(line, /ProtectedRoute roles=\{\[[^\]]*'owner'[^\]]*\]\}/);
  assert.doesNotMatch(line, /roles=\{\[[^\]]*'service'/);
});
