import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

const MAIN_PAGES = [
  'index.html',
  'tools/life-plan/index.html',
  'tools/takehome-tax/index.html',
  'tools/nisa-ideco-exit/index.html',
  'tools/mortgage-compare/index.html',
  'tools/retirement-drawdown/index.html',
];

function readDist(rel) {
  const p = path.join(DIST, rel);
  assert.ok(fs.existsSync(p), `dist file missing (run npm run build first): ${rel}`);
  return fs.readFileSync(p, 'utf8');
}

test('zero external CDN scripts/fonts and zero preview artifacts in built main pages', () => {
  const forbidden = [
    'cdn.jsdelivr.net',
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'preview-cta-',
    '引き算コントロール',
    'モック用代表値',
    'WEBGL 限界突破版',
  ];
  for (const rel of MAIN_PAGES) {
    const html = readDist(rel);
    for (const token of forbidden) {
      assert.ok(!html.includes(token), `Forbidden token "${token}" found in ${rel}`);
    }
  }
});

test('all 6 main pages include ActionDeck and exact official A8.net anchor texts', () => {
  for (const rel of MAIN_PAGES) {
    const html = readDist(rel);
    assert.ok(html.includes('id="rdl-action-deck"'), `Missing ActionDeck in ${rel}`);
    assert.ok(
      html.includes('貯蓄の無料相談サイト「ガーデン」'),
      `Missing official Garden anchor text in ${rel}`,
    );
    assert.ok(
      html.includes('rel="nofollow sponsored noopener"'),
      `Missing compliant rel attribute in ${rel}`,
    );
    assert.ok(
      html.includes('https://www15.a8.net/0.gif?a8mat=4BIYCQ+3GFM7M+4GN2+HV7V6'),
      `Missing Garden 1x1 pixel in ${rel}`,
    );
  }
});

test('retirement-drawdown ActionDeck and ContextualCta do not recommend iDeCo', () => {
  const html = readDist('tools/retirement-drawdown/index.html');
  assert.ok(!html.includes('4BIYCQ+4OHOZ6+3XCC+BXIYQ'), 'iDeCo A8 link must not appear on retirement-drawdown page');
  assert.ok(!html.includes('松井証券ではじめるiDeCo'), 'iDeCo anchor text must not appear on retirement-drawdown page');
  assert.ok(html.includes('auひかり'), 'Internet offer should be present on retirement-drawdown page');
});

test('webgl-shader.ts keeps GLSL strictly ASCII', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src', 'scripts', 'webgl-shader.ts'), 'utf8');
  const blocks = [...src.matchAll(/const BG_(?:VERT|FRAG)\s*=\s*\[([\s\S]*?)\]\.join/g)];
  assert.equal(blocks.length, 2, 'Expected BG_VERT and BG_FRAG blocks');
  for (const m of blocks) {
    const nonAscii = [...m[1]].filter((ch) => ch.charCodeAt(0) > 127);
    assert.equal(nonAscii.length, 0, `Non-ASCII characters found in GLSL: ${nonAscii.join('')}`);
  }
});
