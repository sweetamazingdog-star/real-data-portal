import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSafeNumberParam,
  parseSafeEnumParam,
  parseSafeListParam,
  parseSafeJsonParam,
  parseLifePlanShareParams,
  safeJsonForScript,
  sanitizeLifePlanStoredData,
} from '../src/lib/url-params-core.mjs';

const ALLOWED_LP = {
  families: ['single', 'dual_income', 'spouse', 'spouse_child'],
  loanCategories: ['new_long_term', 'new_zeh', 'new_energy', 'used_zeh_long', 'used_energy', 'used_other', 'none'],
  whatIfKeys: ['boostIdeco', 'boostNisa20k', 'delayPension70', 'cutFixedCost30k'],
};

test('parseSafeNumberParam clamps bounds and rejects NaN, Infinity, non-numeric, and XSS payloads', () => {
  const opts = { min: 0, max: 50000, integer: true };
  assert.equal(parseSafeNumberParam('2500', opts), 2500);
  assert.equal(parseSafeNumberParam(' 2500.6 ', opts), 2501);
  assert.equal(parseSafeNumberParam('-5000', opts), 0);
  assert.equal(parseSafeNumberParam('999999999999', opts), 50000);
  assert.equal(parseSafeNumberParam('1e20', opts), 50000);
  assert.equal(parseSafeNumberParam('-0', opts), 0);

  // Decimals mode
  assert.equal(parseSafeNumberParam('1.236', { min: 0, max: 10, decimals: 2 }), 1.24);
  assert.equal(parseSafeNumberParam('99.9', { min: 0, max: 10, decimals: 2 }), 10);

  // Rejected invalid payloads -> null
  const invalidPayloads = [
    null,
    undefined,
    '',
    '   ',
    'NaN',
    'Infinity',
    '-Infinity',
    'abc',
    '0x100',
    '"><script>alert(1)</script>',
    '100<img src=x onerror=alert(1)>',
    '{"assets":100}',
    'eyJhIjoxfQ==',
    '1'.repeat(40),
  ];
  for (const raw of invalidPayloads) {
    assert.equal(parseSafeNumberParam(raw, opts), null, `expected null for ${String(raw)}`);
  }
});

test('parseSafeEnumParam and parseSafeListParam enforce strict whitelists', () => {
  assert.equal(parseSafeEnumParam('mortgage', ['rent', 'mortgage']), 'mortgage');
  assert.equal(parseSafeEnumParam(' mortgage ', ['rent', 'mortgage']), 'mortgage');
  assert.equal(parseSafeEnumParam('"><script>alert(1)</script>', ['rent', 'mortgage']), null);
  assert.equal(parseSafeEnumParam('', ['rent', 'mortgage']), null);
  assert.equal(parseSafeEnumParam(null, ['rent', 'mortgage']), null);

  assert.deepEqual(
    parseSafeListParam('boostIdeco,hack,boostIdeco,delayPension70', ALLOWED_LP.whatIfKeys),
    ['boostIdeco', 'delayPension70']
  );
  assert.deepEqual(parseSafeListParam('"><script>alert(1)</script>', ALLOWED_LP.whatIfKeys), []);
  assert.deepEqual(parseSafeListParam('', ALLOWED_LP.whatIfKeys), []);
});

test('parseSafeJsonParam safely absorbs broken JSON, length overflow, and strips prototype-pollution keys', () => {
  assert.equal(parseSafeJsonParam('{broken'), null);
  assert.equal(parseSafeJsonParam('123'), null);
  assert.equal(parseSafeJsonParam('"str"'), null);
  assert.equal(parseSafeJsonParam('{"a":1}'.repeat(1000)), null);
  assert.equal(parseSafeJsonParam(null), null);

  const cleaned = parseSafeJsonParam('{"ok":1,"__proto__":{"polluted":true},"constructor":{"bad":1},"nested":{"prototype":{"x":1},"v":2}}');
  assert.equal(cleaned.ok, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, 'constructor'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned.nested, 'prototype'), false);
  assert.equal(cleaned.nested.v, 2);
});

test('parseLifePlanShareParams handles valid links, clamps extremes, and ignores all-invalid XSS queries', () => {
  const allBad = parseLifePlanShareParams(
    '?inc=NaN&age=Infinity&fam="><script>alert(1)</script>&lc=broken&hm=bad&st=evil&inf=99&wi=hack',
    ALLOWED_LP
  );
  assert.equal(allBad.appliedCount, 0);
  assert.deepEqual(allBad.values, {});

  const clamped = parseLifePlanShareParams(
    '?age=-100&ast=999999999999&inc=NaN&lr=99.999&ch=9&fam=unknown&lc=new_zeh&wi=hack,boostIdeco',
    ALLOWED_LP
  );
  assert.equal(clamped.values.age, 20);
  assert.equal(clamped.values.ast, 50000);
  assert.equal('inc' in clamped.values, false);
  assert.equal(clamped.values.lr, 10);
  assert.equal(clamped.values.ch, 3);
  assert.equal('fam' in clamped.values, false);
  assert.equal(clamped.values.lc, 'new_zeh');
  assert.deepEqual(clamped.values.wi, ['boostIdeco']);

  const valid = parseLifePlanShareParams(
    '?age=38&fam=spouse_child&inc=750&hm=mortgage&lm=4200&ly=35&lr=0.75&lc=new_long_term&nisa=50000&ideco=23000&ast=800&inf=1&st=crash25&ch=2&et=private_hs&wi=boostIdeco,delayPension70',
    ALLOWED_LP
  );
  assert.equal(valid.values.age, 38);
  assert.equal(valid.values.fam, 'spouse_child');
  assert.equal(valid.values.inc, 750);
  assert.equal(valid.values.hm, 'mortgage');
  assert.equal(valid.values.lm, 4200);
  assert.equal(valid.values.lr, 0.75);
  assert.equal(valid.values.st, 'crash25');
  assert.equal(valid.values.et, 'private_hs');
  assert.deepEqual(valid.values.wi, ['boostIdeco', 'delayPension70']);
});

test('safeJsonForScript escapes script-breaking characters while preserving JSON round-trip', () => {
  const payload = { msg: '</script><!-- test\u2028line\u2029sep', n: 42 };
  const escaped = safeJsonForScript(payload);
  assert.equal(escaped.includes('<'), false);
  assert.equal(escaped.includes('\u2028'), false);
  assert.equal(escaped.includes('\u2029'), false);
  assert.deepEqual(JSON.parse(escaped), payload);
});

test('sanitizeLifePlanStoredData enforces upper/lower bounds and enum whitelists', () => {
  const dirty = {
    currentAge: 10,
    annualIncomeMan: 9999999,
    mortgagePrincipalMan: -500,
    mortgageYears: 99,
    mortgageRatePct: 25.555,
    nisaMonthlyYen: 900000,
    idecoMonthlyYen: -100,
    currentAssetsMan: 99999999,
    activeReturnPct: 50,
    retirementReturnPct: -5,
    retirementLivingMonthlyMan: 999,
    pensionMonthly65Man: 500,
    familyPreset: '"><script>alert(1)</script>',
    housingMode: 'invalid',
    mortgageCategory: 'broken',
    inflationPct: 99,
  };
  const clean = sanitizeLifePlanStoredData(dirty, {
    families: ALLOWED_LP.families,
    loanCategories: ALLOWED_LP.loanCategories,
  });
  assert.equal(clean.currentAge, 20);
  assert.equal(clean.annualIncomeMan, 3000);
  assert.equal(clean.mortgagePrincipalMan, 0);
  assert.equal(clean.mortgageYears, 50);
  assert.equal(clean.mortgageRatePct, 10);
  assert.equal(clean.nisaMonthlyYen, 300000);
  assert.equal(clean.idecoMonthlyYen, 0);
  assert.equal(clean.currentAssetsMan, 50000);
  assert.equal(clean.activeReturnPct, 12);
  assert.equal(clean.retirementReturnPct, 0);
  assert.equal(clean.retirementLivingMonthlyMan, 200);
  assert.equal(clean.pensionMonthly65Man, 100);
  assert.equal('familyPreset' in clean, false);
  assert.equal('housingMode' in clean, false);
  assert.equal('mortgageCategory' in clean, false);
  assert.equal('inflationPct' in clean, false);

  const ok = sanitizeLifePlanStoredData(
    { familyPreset: 'single', housingMode: 'mortgage', mortgageCategory: 'new_zeh', inflationPct: 2 },
    { families: ALLOWED_LP.families, loanCategories: ALLOWED_LP.loanCategories }
  );
  assert.equal(ok.familyPreset, 'single');
  assert.equal(ok.housingMode, 'mortgage');
  assert.equal(ok.mortgageCategory, 'new_zeh');
  assert.equal(ok.inflationPct, '2');
});
