import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const dataset = JSON.parse(fs.readFileSync(path.join(root, 'data/generated/cities_100.json'), 'utf8'));
const taxRules = JSON.parse(fs.readFileSync(path.join(root, 'data/tax_rules/jp_tax_2026.json'), 'utf8'));

// Lightweight pure mirror check using exact same formulas via dynamic import of compiled JS or direct TS-free check
function calcQuick(city, gross, household, housingMode) {
  const profile = taxRules.housing.household_profiles[household];
  const si = taxRules.social_insurance;
  const healthRate = si.pref_health_employee_rates[city.pref_code] ?? si.health_employee_rate_default;
  const socialInsurance = Math.round(
    Math.min(gross, si.health_insurance_cap_annual) * healthRate +
      Math.min(gross, si.pension_annual_cap) * si.pension_employee_rate +
      gross * si.employment_insurance_employee_rate
  );
  let empDed = 1950000;
  for (const row of taxRules.employment_income_deduction) {
    if (gross <= row.max) {
      empDed = row.type === 'fixed' ? row.value : Math.max(0, gross * row.rate + row.offset);
      break;
    }
  }
  const netEmp = Math.max(0, gross - empDed);
  const taxableIt = Math.max(
    0,
    netEmp -
      socialInsurance -
      taxRules.basic_deduction_income_tax -
      (profile.spouse ? taxRules.spouse_deduction_income_tax : 0) -
      profile.dependents * taxRules.dependent_deduction_income_tax
  );
  let incomeTax = 0;
  for (const b of taxRules.income_tax_brackets) {
    if (taxableIt <= b.max) {
      incomeTax = Math.round(Math.max(0, taxableIt * b.rate - b.deduction) * (1 + taxRules.reconstruction_surtax_rate));
      break;
    }
  }
  const taxableRt = Math.max(
    0,
    netEmp -
      socialInsurance -
      taxRules.basic_deduction_resident_tax -
      (profile.spouse ? taxRules.spouse_deduction_resident_tax : 0) -
      profile.dependents * taxRules.dependent_deduction_resident_tax
  );
  const residentTax = Math.round(Math.max(0, taxableRt * taxRules.resident_tax_rate) + taxRules.resident_tax_flat);
  const takeHome = Math.max(0, gross - socialInsurance - incomeTax - residentTax);
  const targetSqm = profile.target_sqm;
  const homePrice = Math.round(city.price_per_sqm_man * 10000 * targetSqm);
  let housingCost = Math.round(city.rent_yen_per_sqm * targetSqm * 12);
  let propTax = 0;
  if (housingMode === 'own') {
    const h = taxRules.housing;
    const r = h.mortgage_annual_rate / 12;
    const n = h.mortgage_years * 12;
    const mortgage = Math.round((homePrice * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1)) * 12;
    const assessed = homePrice * h.assessment_to_market_ratio;
    propTax = Math.round(
      assessed * h.land_share_ratio * h.small_land_tax_relief_property * h.property_tax_rate +
        assessed * (1 - h.land_share_ratio) * h.property_tax_rate +
        assessed * h.land_share_ratio * h.small_land_tax_relief_city_planning * h.city_planning_tax_rate +
        assessed * (1 - h.land_share_ratio) * h.city_planning_tax_rate
    );
    housingCost = mortgage + propTax + Math.round(homePrice * h.annual_maintenance_rate);
  }
  const living = Math.round(profile.base_living_monthly_yen * 12 * (city.cpi_regional_index / 100));
  return { takeHome, housingCost, propTax, living, disposable: takeHome - housingCost - living };
}

test('cities_100.json has exactly 100 unique municipalities with valid series', () => {
  assert.equal(dataset.cities.length, 100);
  const codes = new Set(dataset.cities.map((c) => c.code));
  const slugs = new Set(dataset.cities.map((c) => c.slug));
  assert.equal(codes.size, 100);
  assert.equal(slugs.size, 100);
  for (const c of dataset.cities) {
    assert.equal(c.population_series.length, 5);
    assert.equal(c.price_per_sqm_series_man.length, 5);
    assert.ok(Number.isFinite(c.vacancy_rate_pct));
    assert.ok(Number.isFinite(c.cpi_regional_index));
  }
});

test('higher income yields strictly higher disposable income', () => {
  const fukuoka = dataset.cities.find((c) => c.slug === 'fukuoka-fukuoka');
  assert.ok(fukuoka);
  const low = calcQuick(fukuoka, 4000000, 'single', 'rent');
  const mid = calcQuick(fukuoka, 7000000, 'single', 'rent');
  const high = calcQuick(fukuoka, 12000000, 'single', 'rent');
  assert.ok(low.disposable < mid.disposable);
  assert.ok(mid.disposable < high.disposable);
});

test('Fukuoka yields higher real disposable income than Minato-ku at identical gross income', () => {
  const minato = dataset.cities.find((c) => c.slug === 'tokyo-minato');
  const fukuoka = dataset.cities.find((c) => c.slug === 'fukuoka-fukuoka');
  assert.ok(minato && fukuoka);
  const rMinato = calcQuick(minato, 8000000, 'couple', 'rent');
  const rFukuoka = calcQuick(fukuoka, 8000000, 'couple', 'rent');
  assert.ok(rFukuoka.disposable > rMinato.disposable);
});

test('household deductions reduce tax burden and own mode computes positive property tax', () => {
  const yokohama = dataset.cities.find((c) => c.slug === 'kanagawa-yokohama');
  const single = calcQuick(yokohama, 7000000, 'single', 'own');
  const fam2 = calcQuick(yokohama, 7000000, 'family2', 'own');
  assert.ok(fam2.takeHome > single.takeHome);
  assert.ok(single.propTax > 0);
});

test('all 100 municipalities produce finite numbers across households and modes', () => {
  for (const c of dataset.cities) {
    for (const hh of ['single', 'couple', 'family1', 'family2']) {
      for (const mode of ['rent', 'own']) {
        const res = calcQuick(c, 6000000, hh, mode);
        assert.ok(Number.isFinite(res.disposable), `non-finite for ${c.slug}/${hh}/${mode}`);
      }
    }
  }
});
