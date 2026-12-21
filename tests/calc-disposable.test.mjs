import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { calculateDisposable, calcBracketDeduction, taxRules } from '../src/lib/calc-disposable-core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const datasetPath = path.join(root, 'data/generated/cities_100.json');
const dataset = JSON.parse(fs.readFileSync(datasetPath, 'utf8'));

test('cities_100.json has exactly 100 unique municipalities using population_latest', () => {
  assert.equal(dataset.cities.length, 100);
  const codes = new Set(dataset.cities.map((c) => c.code));
  const slugs = new Set(dataset.cities.map((c) => c.slug));
  assert.equal(codes.size, 100);
  assert.equal(slugs.size, 100);
  for (const c of dataset.cities) {
    assert.equal('population_2025' in c, false, `${c.slug} must not retain population_2025`);
    assert.ok(Number.isFinite(c.population_latest) && c.population_latest > 0);
    assert.equal(c.population_series.length, 5);
    assert.equal(c.price_per_sqm_series_man.length, 5);
  }
  assert.ok(dataset.meta.content_hash);
  assert.equal(dataset.meta.fiscal_year_label, taxRules.fiscal_year_label);
});

test('higher income yields strictly higher disposable income', () => {
  const fukuoka = dataset.cities.find((c) => c.slug === 'fukuoka-fukuoka');
  assert.ok(fukuoka);
  const low = calculateDisposable(fukuoka, { annualIncomeYen: 4000000, household: 'single', housingMode: 'rent' });
  const mid = calculateDisposable(fukuoka, { annualIncomeYen: 7000000, household: 'single', housingMode: 'rent' });
  const high = calculateDisposable(fukuoka, { annualIncomeYen: 12000000, household: 'single', housingMode: 'rent' });
  assert.ok(low.realDisposableAnnualYen < mid.realDisposableAnnualYen);
  assert.ok(mid.realDisposableAnnualYen < high.realDisposableAnnualYen);
});

test('progressive basic deduction brackets follow 2026 reform', () => {
  const b = taxRules.basic_deduction_income_tax_brackets;
  assert.equal(calcBracketDeduction(3000000, b), 1040000);
  assert.equal(calcBracketDeduction(5500000, b), 670000);
  assert.equal(calcBracketDeduction(10000000, b), 620000);
  assert.equal(calcBracketDeduction(26000000, b), 0);

  const city = dataset.cities.find((c) => c.slug === 'tokyo-minato');
  const low = calculateDisposable(city, { annualIncomeYen: 4000000, household: 'single', housingMode: 'rent' });
  const mid = calculateDisposable(city, { annualIncomeYen: 7000000, household: 'single', housingMode: 'rent' });
  const top = calculateDisposable(city, { annualIncomeYen: 30000000, household: 'single', housingMode: 'rent' });
  assert.equal(low.basicDeductionIncomeTaxYen, 1040000);
  assert.equal(mid.basicDeductionIncomeTaxYen, 670000);
  assert.equal(top.basicDeductionIncomeTaxYen, 0);
});

test('Fukuoka yields higher real disposable income than Minato-ku at identical gross income', () => {
  const minato = dataset.cities.find((c) => c.slug === 'tokyo-minato');
  const fukuoka = dataset.cities.find((c) => c.slug === 'fukuoka-fukuoka');
  assert.ok(minato && fukuoka);
  const rMinato = calculateDisposable(minato, { annualIncomeYen: 8000000, household: 'couple', housingMode: 'rent' });
  const rFukuoka = calculateDisposable(fukuoka, { annualIncomeYen: 8000000, household: 'couple', housingMode: 'rent' });
  assert.ok(rFukuoka.realDisposableAnnualYen > rMinato.realDisposableAnnualYen);
});

test('household deductions reduce tax burden and own mode computes positive property tax', () => {
  const yokohama = dataset.cities.find((c) => c.slug === 'kanagawa-yokohama');
  const single = calculateDisposable(yokohama, { annualIncomeYen: 7000000, household: 'single', housingMode: 'own' });
  const fam2 = calculateDisposable(yokohama, { annualIncomeYen: 7000000, household: 'family2', housingMode: 'own' });
  assert.ok(fam2.nominalTakeHomeYen > single.nominalTakeHomeYen);
  assert.ok(single.annualPropertyTaxYen > 0);
});

test('all 100 municipalities produce finite numbers across households and modes', () => {
  for (const c of dataset.cities) {
    for (const hh of ['single', 'couple', 'family1', 'family2']) {
      for (const mode of ['rent', 'own']) {
        const res = calculateDisposable(c, { annualIncomeYen: 6000000, household: hh, housingMode: mode });
        assert.ok(Number.isFinite(res.realDisposableAnnualYen), `non-finite for ${c.slug}/${hh}/${mode}`);
      }
    }
  }
});

test('validate_dataset.py rejects live regression and abnormal jumps', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rdl-val-'));
  const basePath = path.join(tmpDir, 'baseline.json');
  const badPath = path.join(tmpDir, 'bad.json');
  const validator = path.join(root, 'scripts/validate_dataset.py');

  try {
    const base = structuredClone(dataset);
    base.meta.live_override_cities = 50;
    fs.writeFileSync(basePath, JSON.stringify(base), 'utf8');

    const bad = structuredClone(dataset);
    bad.meta.live_override_cities = 10;
    bad.cities[0].population_latest = Math.round(bad.cities[0].population_latest * 1.5);
    fs.writeFileSync(badPath, JSON.stringify(bad), 'utf8');

    let failed = false;
    try {
      execFileSync('python', [validator, '--data', badPath, '--baseline', basePath], { stdio: 'pipe' });
    } catch {
      failed = true;
    }
    assert.equal(failed, true, 'validator should reject live_override regression and >15% population jump');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
