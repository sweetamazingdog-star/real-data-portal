import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const DIST = path.join(ROOT, 'dist');

const MAIN_PAGES = [
  'index.html',
  'tools/life-plan/index.html',
  'tools/takehome-tax/index.html',
  'tools/nisa-ideco-exit/index.html',
  'tools/mortgage-compare/index.html',
  'tools/retirement-drawdown/index.html',
];

const MAIN_WIDGETS = [
  'src/components/CityCompareWidget.astro',
  'src/components/LifePlanWidget.astro',
  'src/components/TakehomeTaxWidget.astro',
  'src/components/NisaIdecoWidget.astro',
  'src/components/MortgageCompareWidget.astro',
  'src/components/RetirementDrawdownWidget.astro',
];

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function readRel(rel) {
  const p = path.join(ROOT, rel);
  assert.ok(fs.existsSync(p), `source file missing: ${rel}`);
  return fs.readFileSync(p, 'utf8');
}

function readDist(rel) {
  const p = path.join(DIST, rel);
  assert.ok(fs.existsSync(p), `dist file missing (run npm run build first): ${rel}`);
  return fs.readFileSync(p, 'utf8');
}

function hasDistBuild() {
  return fs.existsSync(path.join(DIST, 'index.html'));
}

test('zero external CDN scripts/fonts and zero preview artifacts in source and built main pages', () => {
  const forbidden = [
    'cdn.jsdelivr.net',
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'preview-cta-',
    '引き算コントロール',
    'モック用代表値',
    'WEBGL 限界突破版',
  ];
  for (const full of walkFiles(SRC)) {
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    const content = fs.readFileSync(full, 'utf8');
    for (const token of forbidden) {
      assert.ok(!content.includes(token), `Forbidden token "${token}" found in ${rel}`);
    }
  }
  if (hasDistBuild()) {
    for (const rel of MAIN_PAGES) {
      const html = readDist(rel);
      for (const token of forbidden) {
        assert.ok(!html.includes(token), `Forbidden token "${token}" found in dist/${rel}`);
      }
    }
  }
});

test('all 6 main widgets include ActionDeck and exact official A8.net anchor texts', () => {
  for (const rel of MAIN_WIDGETS) {
    const content = readRel(rel);
    assert.ok(content.includes('<ActionDeck'), `Missing <ActionDeck in ${rel}`);
  }

  const deck = readRel('src/components/ActionDeck.astro');
  assert.ok(deck.includes('id="rdl-action-deck"'), 'Missing id="rdl-action-deck" in ActionDeck.astro');
  assert.ok(deck.includes('rel="nofollow sponsored noopener"'), 'Missing compliant rel attribute in ActionDeck.astro');
  assert.ok(deck.includes('offer.exactAnchorText ? offer.ctaText'), 'Missing exactAnchorText handling in ActionDeck.astro');
  assert.ok(deck.includes('offer.pixelUrl'), 'Missing pixelUrl rendering in ActionDeck.astro');

  const affiliates = readRel('src/config/affiliates.ts');
  assert.ok(affiliates.includes('貯蓄の無料相談サイト「ガーデン」'), 'Missing official Garden anchor text in affiliates.ts');
  assert.ok(
    affiliates.includes('https://www15.a8.net/0.gif?a8mat=4BIYCQ+3GFM7M+4GN2+HV7V6'),
    'Missing Garden 1x1 pixel in affiliates.ts',
  );
  assert.ok(affiliates.includes('松井証券ではじめるiDeCo'), 'Missing Matsui iDeCo anchor text in affiliates.ts');
  assert.ok(affiliates.includes('auひかり'), 'Missing auひかり offer in affiliates.ts');

  if (hasDistBuild()) {
    for (const rel of MAIN_PAGES) {
      const html = readDist(rel);
      assert.ok(html.includes('id="rdl-action-deck"'), `Missing ActionDeck in dist/${rel}`);
      assert.ok(
        html.includes('貯蓄の無料相談サイト「ガーデン」'),
        `Missing official Garden anchor text in dist/${rel}`,
      );
      assert.ok(
        html.includes('rel="nofollow sponsored noopener"'),
        `Missing compliant rel attribute in dist/${rel}`,
      );
      assert.ok(
        html.includes('https://www15.a8.net/0.gif?a8mat=4BIYCQ+3GFM7M+4GN2+HV7V6'),
        `Missing Garden 1x1 pixel in dist/${rel}`,
      );
    }
  }
});

test('retirement-drawdown ActionDeck and ContextualCta do not recommend iDeCo', () => {
  for (const rel of [
    'src/pages/tools/retirement-drawdown.astro',
    'src/components/RetirementDrawdownWidget.astro',
  ]) {
    const content = readRel(rel);
    assert.ok(!content.includes('securities_account'), `securities_account must not appear in ${rel}`);
    assert.ok(!content.includes('4BIYCQ+4OHOZ6+3XCC+BXIYQ'), `iDeCo A8 link must not appear in ${rel}`);
    assert.ok(!content.includes('松井証券ではじめるiDeCo'), `iDeCo anchor text must not appear in ${rel}`);
    assert.ok(content.includes('internet'), `internet offer should be referenced in ${rel}`);
  }

  if (fs.existsSync(path.join(DIST, 'tools/retirement-drawdown/index.html'))) {
    const html = readDist('tools/retirement-drawdown/index.html');
    assert.ok(!html.includes('4BIYCQ+4OHOZ6+3XCC+BXIYQ'), 'iDeCo A8 link must not appear on retirement-drawdown page');
    assert.ok(!html.includes('松井証券ではじめるiDeCo'), 'iDeCo anchor text must not appear on retirement-drawdown page');
    assert.ok(html.includes('auひかり'), 'Internet offer should be present on retirement-drawdown page');
  }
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
