import { taxRules, formatMan, formatYen, calcIncomeTax } from './calc-disposable-core.mjs';
import { calculateTakehome, FAMILY_PRESETS } from './calc-takehome-core.mjs';
import { simulateRetirementDrawdown } from './calc-retirement-core.mjs';
import { simulateLoanSchedule, MORTGAGE_RULES } from './calc-mortgage-core.mjs';

export { taxRules, formatMan, formatYen, FAMILY_PRESETS, MORTGAGE_RULES };

const NISA_LIFETIME_CAP_YEN = taxRules.nisa.lifetime_limit_yen;
const CAPITAL_GAINS_TAX_RATE = taxRules.nisa.capital_gains_tax_rate;
const MAX_IDECO_MONTHLY_YEN = taxRules.ideco.monthly_caps_2027.category1.monthly_yen;

export const STRESS_SCENARIOS_LP = [
  { id: 'standard', label: '標準', note: '設定した利回り・インフレ率で推移' },
  { id: 'inflation2', label: 'インフレ2%定着（生活費毎年+2%）', note: '現役・老後とも生活費が毎年2%上昇する想定' },
  { id: 'crash25', label: '65歳直前暴落（-25%＋インフレ1%）', note: '64歳時点で金融資産が25%下落し、インフレ1%で推移' },
];

export const EDUCATION_TRACKS = [
  { id: 'public', label: '公立中心（約795万/人）' },
  { id: 'private_hs', label: '高校から私立（約1,390万/人）' },
];

export const WHAT_IF_OPTIONS = [
  { id: 'boostIdeco', label: 'iDeCo活用（月2.3万＋節税再投資）' },
  { id: 'boostNisa20k', label: 'NISA積立＋月2万円' },
  { id: 'delayPension70', label: '公的年金を70歳へ繰下げ' },
  { id: 'cutFixedCost30k', label: '固定費・住居費－月3万円' },
];

export const LIFEPLAN_DEFAULTS = {
  currentAge: 40,
  familyPreset: 'spouse_child',
  annualIncomeMan: 600,
  housingMode: 'rent',
  monthlyRentMan: 11,
  mortgagePrincipalMan: 3500,
  mortgageYears: 30,
  mortgageRatePct: 0.60,
  mortgageCategory: 'new_zeh',
  nisaMonthlyYen: 30000,
  idecoMonthlyYen: 20000,
  currentAssetsMan: 500,
  basicLivingMonthlyMan: 20,
  pensionMonthly65Man: 16,
  retirementLivingMonthlyMan: 22,
  activeReturnPct: 5.0,
  retirementReturnPct: 3.0,
  inflationPct: 0,
  stressScenario: 'standard',
  childrenCount: 0,
  educationTrack: 'public',
  retirementBonusMan: 0,
  periodicMajorCostMan: 0,
};

export const LIFEPLAN_PRESETS = [
  {
    id: 'single_30s_rent',
    label: '30代・独身賃貸（年収500万）',
    currentAge: 33,
    familyPreset: 'single',
    annualIncomeMan: 500,
    housingMode: 'rent',
    monthlyRentMan: 9.5,
    mortgagePrincipalMan: 0,
    mortgageYears: 35,
    mortgageRatePct: 0.60,
    mortgageCategory: 'none',
    nisaMonthlyYen: 30000,
    idecoMonthlyYen: 12000,
    currentAssetsMan: 300,
    basicLivingMonthlyMan: 15,
    pensionMonthly65Man: 14,
    retirementLivingMonthlyMan: 18,
  },
  {
    id: 'family_40s_own',
    label: '40代・子育て持ち家（年収750万・ローン4,000万）',
    currentAge: 40,
    familyPreset: 'spouse_child',
    annualIncomeMan: 750,
    housingMode: 'mortgage',
    monthlyRentMan: 12,
    mortgagePrincipalMan: 4000,
    mortgageYears: 35,
    mortgageRatePct: 0.60,
    mortgageCategory: 'new_zeh',
    nisaMonthlyYen: 40000,
    idecoMonthlyYen: 23000,
    currentAssetsMan: 600,
    basicLivingMonthlyMan: 22,
    pensionMonthly65Man: 16,
    retirementLivingMonthlyMan: 24,
  },
  {
    id: 'spurt_50s',
    label: '50代・老後スパート（年収850万・資産1,500万）',
    currentAge: 52,
    familyPreset: 'spouse',
    annualIncomeMan: 850,
    housingMode: 'mortgage',
    monthlyRentMan: 12,
    mortgagePrincipalMan: 1500,
    mortgageYears: 13,
    mortgageRatePct: 0.70,
    mortgageCategory: 'none',
    nisaMonthlyYen: 80000,
    idecoMonthlyYen: 23000,
    currentAssetsMan: 1500,
    basicLivingMonthlyMan: 23,
    pensionMonthly65Man: 19,
    retirementLivingMonthlyMan: 24,
  },
];

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

function estimateIdecoLumpTax(idecoBalanceYen, contributionYears) {
  const bal = Math.max(0, Math.round(idecoBalanceYen));
  if (bal <= 0) return 0;
  const yrs = Math.max(1, Math.round(contributionYears));
  const retRule = taxRules.retirement_income_tax;
  const deduction =
    yrs <= retRule.threshold_years
      ? Math.max(retRule.min_deduction_yen, yrs * retRule.per_year_up_to_20_yen)
      : retRule.base_over_20_yen + (yrs - retRule.threshold_years) * retRule.per_year_over_20_yen;
  const excess = Math.max(0, bal - deduction);
  if (excess <= 0) return 0;
  const taxableHalf = Math.floor((excess * retRule.half_taxation_multiplier) / 1000) * 1000;
  return calcIncomeTax(taxableHalf) + Math.floor(taxableHalf * taxRules.resident_tax_rate);
}

/**
 * ライフイベント年次支出スケジュール生成（教育費・10年ごと大型支出）
 */
export function buildLifeEventsSchedule({
  currentAge = 40,
  childrenCount = 0,
  educationTrack = 'public',
  periodicMajorCostYen = 0,
} = {}) {
  const age0 = Math.round(clamp(currentAge, 20, 75));
  const count = Math.round(clamp(childrenCount, 0, 3));
  const isPrivateHs = educationTrack === 'private_hs';
  const major = Math.max(0, Math.round(Number(periodicMajorCostYen) || 0));

  const byAge = {};
  let totalEducationYen = 0;
  let totalMajorYen = 0;

  const add = (age, amt) => {
    if (amt <= 0 || age > 100) return;
    byAge[age] = (byAge[age] ?? 0) + amt;
  };

  for (let c = 0; c < count; c++) {
    const startAge = age0 + 2 + c * 2;
    for (let yr = 0; yr < 15; yr++) {
      const age = startAge + yr;
      if (age >= 65) break;
      let cost = 0;
      if (yr <= 7) cost = isPrivateHs ? 350000 : 250000;
      else if (yr <= 10) cost = isPrivateHs ? 1100000 : 450000;
      else cost = isPrivateHs ? 1950000 : 1150000;
      add(age, cost);
      totalEducationYen += cost;
    }
  }

  if (major > 0) {
    for (let age = age0 + 10; age <= 85; age += 10) {
      add(age, major);
      totalMajorYen += major;
    }
  }

  return {
    byAge,
    totalEducationYen,
    totalMajorYen,
  };
}

/**
 * 全5ツール統合：人生マネー総合キャッシュフロー診断
 */
export function simulateLifePlan(input = {}) {
  const currentAge = Math.round(clamp(input.currentAge ?? LIFEPLAN_DEFAULTS.currentAge, 20, 75));
  const familyKey = Object.prototype.hasOwnProperty.call(FAMILY_PRESETS, input.familyPreset)
    ? input.familyPreset
    : LIFEPLAN_DEFAULTS.familyPreset;
  const fam = FAMILY_PRESETS[familyKey];

  const annualIncomeYen = Math.max(0, Math.round(Number(input.annualIncomeYen ?? LIFEPLAN_DEFAULTS.annualIncomeMan * 10000) || 0));
  const housingMode = input.housingMode === 'mortgage' ? 'mortgage' : 'rent';
  const monthlyRentYen = Math.max(0, Math.round(Number(input.monthlyRentYen ?? LIFEPLAN_DEFAULTS.monthlyRentMan * 10000) || 0));
  const mortgagePrincipalYen = Math.max(0, Math.round(Number(input.mortgagePrincipalYen ?? LIFEPLAN_DEFAULTS.mortgagePrincipalMan * 10000) || 0));
  const mortgageYears = Math.round(clamp(input.mortgageYears ?? LIFEPLAN_DEFAULTS.mortgageYears, 1, 50));
  const mortgageRatePct = clamp(input.mortgageRatePct ?? LIFEPLAN_DEFAULTS.mortgageRatePct, 0, 15);
  const mortgageCategory = input.mortgageCategory ?? LIFEPLAN_DEFAULTS.mortgageCategory;

  const nisaMonthlyYen = Math.max(0, Math.round(Number(input.nisaMonthlyYen ?? LIFEPLAN_DEFAULTS.nisaMonthlyYen) || 0));
  const extraNisaMonthlyYen = Math.max(0, Math.round(Number(input.extraNisaMonthlyYen ?? 0) || 0));
  const rawIdecoMonthlyYen = Math.max(0, Math.round(Number(input.idecoMonthlyYen ?? LIFEPLAN_DEFAULTS.idecoMonthlyYen) || 0));
  const idecoMonthlyYen = currentAge < 65 ? Math.min(rawIdecoMonthlyYen, MAX_IDECO_MONTHLY_YEN) : 0;

  const currentAssetsYen = Math.max(0, Math.round(Number(input.currentAssetsYen ?? LIFEPLAN_DEFAULTS.currentAssetsMan * 10000) || 0));
  const basicLivingMonthlyYen = Math.max(0, Math.round(Number(input.basicLivingMonthlyYen ?? LIFEPLAN_DEFAULTS.basicLivingMonthlyMan * 10000) || 0));
  const pensionMonthly65Yen = Math.max(0, Math.round(Number(input.pensionMonthly65Yen ?? LIFEPLAN_DEFAULTS.pensionMonthly65Man * 10000) || 0));
  const pensionStartAge = Math.round(clamp(input.pensionStartAge ?? 65, 60, 75));
  const retirementLivingMonthlyYen = Math.max(0, Math.round(Number(input.retirementLivingMonthlyYen ?? LIFEPLAN_DEFAULTS.retirementLivingMonthlyMan * 10000) || 0));

  const activeReturnPct = clamp(input.activeReturnPct ?? LIFEPLAN_DEFAULTS.activeReturnPct, 0, 12);
  const retirementReturnPct = clamp(input.retirementReturnPct ?? LIFEPLAN_DEFAULTS.retirementReturnPct, 0, 10);
  const inflationPct = clamp(input.inflationPct ?? LIFEPLAN_DEFAULTS.inflationPct, 0, 5);
  const stressScenario =
    input.stressScenario === 'inflation2' || input.stressScenario === 'crash25'
      ? input.stressScenario
      : 'standard';

  const effectiveInflationPct =
    stressScenario === 'inflation2'
      ? Math.max(2, inflationPct)
      : stressScenario === 'crash25'
        ? Math.max(1, inflationPct)
        : inflationPct;

  const childrenCount = Math.round(clamp(input.childrenCount ?? 0, 0, 3));
  const educationTrack = input.educationTrack === 'private_hs' ? 'private_hs' : 'public';
  const retirementBonusYen = Math.max(0, Math.round(Number(input.retirementBonusYen ?? 0) || 0));
  const periodicMajorCostYen = Math.max(0, Math.round(Number(input.periodicMajorCostYen ?? 0) || 0));
  const skipCrashPreview = Boolean(input.skipCrashPreview);

  const events = buildLifeEventsSchedule({
    currentAge,
    childrenCount,
    educationTrack,
    periodicMajorCostYen,
  });

  // 1. 住居・住宅ローン（Tool #5 再利用）
  let mortgage = null;
  let monthlyLoanPaymentYen = 0;
  let maintenanceMonthlyYen = 0;
  let monthlyHousingYen = monthlyRentYen;
  let year1LoanCreditYen = 0;

  if (housingMode === 'mortgage' && mortgagePrincipalYen > 0) {
    mortgage = simulateLoanSchedule({
      principalYen: mortgagePrincipalYen,
      years: mortgageYears,
      baseRatePct: mortgageRatePct,
      scenario: 'none',
      housingCategory: mortgageCategory,
      isChildHousehold: familyKey === 'spouse_child',
    });
    monthlyLoanPaymentYen = mortgage.initialMonthlyPaymentYen;
    maintenanceMonthlyYen = Math.round((mortgagePrincipalYen * 0.008) / 12);
    monthlyHousingYen = monthlyLoanPaymentYen + maintenanceMonthlyYen;
    year1LoanCreditYen = mortgage.yearly[1]?.cumulativeTaxCreditYen ?? 0;
  }

  // 2. 現役期手取り・キャッシュフロー（Tool #3 再利用）
  const ageGroup = currentAge >= 65 ? '65_plus' : currentAge >= 40 ? '40_64' : 'under_40';
  const takehome = calculateTakehome({
    annualIncomeYen,
    ageGroup,
    hasSpouseDeduction: fam.hasSpouseDeduction,
    depGeneral: fam.depGeneral,
    depSpecific: fam.depSpecific,
    hasChildUnder23: fam.hasChildUnder23,
    idecoMonthlyYen,
    housingLoanCreditYen: year1LoanCreditYen,
  });

  const monthlyTakeHomeYen = takehome.takeHomeMonthlyYen;
  const monthlyOutflowYen = monthlyHousingYen + basicLivingMonthlyYen;
  const monthlyInvestYen = nisaMonthlyYen + extraNisaMonthlyYen + idecoMonthlyYen;
  const monthlySurplusBeforeInvestYen = monthlyTakeHomeYen - monthlyOutflowYen;
  const monthlyFreeCashflowYen = monthlySurplusBeforeInvestYen - monthlyInvestYen;
  const housingRatioPct = monthlyTakeHomeYen > 0 ? round1((monthlyHousingYen / monthlyTakeHomeYen) * 100) : 0;
  const savingsRatePct = monthlyTakeHomeYen > 0 ? round1((monthlySurplusBeforeInvestYen / monthlyTakeHomeYen) * 100) : 0;

  const getLoanBalanceAtAge = (age) => {
    if (!mortgage) return 0;
    const elapsed = age - currentAge;
    if (elapsed <= 0) return mortgage.principalYen;
    if (elapsed >= mortgage.years) return 0;
    return mortgage.yearly[elapsed]?.remainingBalanceYen ?? 0;
  };

  // 3. 現役期の積立複利シミュレーション（現在年齢 -> 65歳）
  const workingYears = Math.max(0, 65 - currentAge);
  const monthlyRate = activeReturnPct / 100 / 12;
  const infRate = effectiveInflationPct / 100;
  const totalNisaMonthly = nisaMonthlyYen + extraNisaMonthlyYen;

  let nisaBal = currentAssetsYen;
  let nisaPrincipalUsed = 0;
  let taxableBal = 0;
  let taxablePrincipal = 0;
  let idecoBal = 0;

  const timeline = [];
  const cashflowTable = [];
  let assetsAt65GrossYen = currentAssetsYen;
  let idecoExitTaxEstimateYen = 0;
  let retirementBonusNetYen = 0;
  let assetsAt65NetYen = currentAssetsYen;
  let loanBalanceAt65Yen = getLoanBalanceAtAge(65);

  if (currentAge < 65) {
    timeline.push({
      age: currentAge,
      phase: 'working',
      financialAssetsYen: Math.round(currentAssetsYen),
      loanBalanceYen: getLoanBalanceAtAge(currentAge),
      netWorthYen: Math.round(currentAssetsYen) - getLoanBalanceAtAge(currentAge),
    });

    for (let y = 1; y <= workingYears; y++) {
      const age = currentAge + y;
      for (let m = 1; m <= 12; m++) {
        nisaBal *= 1 + monthlyRate;
        taxableBal *= 1 + monthlyRate;
        idecoBal *= 1 + monthlyRate;

        if (totalNisaMonthly > 0) {
          const nisaPart = Math.min(totalNisaMonthly, Math.max(0, NISA_LIFETIME_CAP_YEN - nisaPrincipalUsed));
          const taxablePart = totalNisaMonthly - nisaPart;
          nisaPrincipalUsed += nisaPart;
          nisaBal += nisaPart;
          if (taxablePart > 0) {
            taxablePrincipal += taxablePart;
            taxableBal += taxablePart;
          }
        }
        if (idecoMonthlyYen > 0) {
          idecoBal += idecoMonthlyYen;
        }
      }

      // 現役期のライフイベント支出（教育費・大型支出）を金融資産から控除
      const eventExpenseYen = events.byAge[age] ?? 0;
      if (eventExpenseYen > 0) {
        if (nisaBal >= eventExpenseYen) {
          nisaBal -= eventExpenseYen;
        } else {
          const rem = eventExpenseYen - nisaBal;
          nisaBal = 0;
          taxableBal = Math.max(0, taxableBal - rem);
        }
      }

      // 65歳直前暴落ストレス（-25%）
      if (stressScenario === 'crash25' && age === 65) {
        nisaBal *= 0.75;
        taxableBal *= 0.75;
        idecoBal *= 0.75;
      }

      const taxableGain = Math.max(0, taxableBal - taxablePrincipal);
      const taxableNet = taxableBal - taxableGain * CAPITAL_GAINS_TAX_RATE;
      const grossTotal = nisaBal + taxableNet + idecoBal;
      const loanBal = getLoanBalanceAtAge(age);

      const livingInflatedAnnual = Math.round(basicLivingMonthlyYen * 12 * Math.pow(1 + infRate, y - 1));
      const loanActive = Boolean(mortgage && y <= mortgage.years);
      const housingAnnual =
        housingMode === 'mortgage'
          ? (loanActive ? monthlyLoanPaymentYen * 12 : 0) + maintenanceMonthlyYen * 12
          : Math.round(monthlyRentYen * 12 * Math.pow(1 + infRate, y - 1));
      const livingAndHousingYen = livingInflatedAnnual + housingAnnual;
      const netIncomeYen = takehome.takeHomeAnnualYen;
      const annualBalanceYen = netIncomeYen - livingAndHousingYen - eventExpenseYen;

      if (age === 65) {
        idecoExitTaxEstimateYen = estimateIdecoLumpTax(idecoBal, workingYears);
        if (retirementBonusYen > 0) {
          const bonusServiceYears = Math.max(20, workingYears + 10);
          retirementBonusNetYen = retirementBonusYen - estimateIdecoLumpTax(retirementBonusYen, bonusServiceYears);
        }
        assetsAt65GrossYen = Math.round(grossTotal + retirementBonusNetYen);
        assetsAt65NetYen = Math.max(0, Math.round(grossTotal - idecoExitTaxEstimateYen + retirementBonusNetYen));
        loanBalanceAt65Yen = loanBal;

        timeline.push({
          age: 65,
          phase: 'retirement',
          financialAssetsYen: assetsAt65NetYen,
          loanBalanceYen: loanBal,
          netWorthYen: assetsAt65NetYen - loanBal,
        });
        cashflowTable.push({
          age: 65,
          phase: 'working',
          netIncomeYen: netIncomeYen + retirementBonusNetYen,
          livingAndHousingYen,
          eventExpenseYen,
          annualBalanceYen: annualBalanceYen + retirementBonusNetYen,
          financialAssetsYen: assetsAt65NetYen,
          loanBalanceYen: loanBal,
          netWorthYen: assetsAt65NetYen - loanBal,
        });
      } else {
        const finAssets = Math.round(grossTotal);
        timeline.push({
          age,
          phase: 'working',
          financialAssetsYen: finAssets,
          loanBalanceYen: loanBal,
          netWorthYen: finAssets - loanBal,
        });
        cashflowTable.push({
          age,
          phase: 'working',
          netIncomeYen,
          livingAndHousingYen,
          eventExpenseYen,
          annualBalanceYen,
          financialAssetsYen: finAssets,
          loanBalanceYen: loanBal,
          netWorthYen: finAssets - loanBal,
        });
      }
    }
  } else {
    assetsAt65GrossYen = currentAssetsYen;
    assetsAt65NetYen = currentAssetsYen;
    loanBalanceAt65Yen = getLoanBalanceAtAge(currentAge);
  }

  // 4. 老後期イベント支出（大型支出＋65歳以降も残る住宅ローン返済）
  const extraExpenseByAge = {};
  for (let age = 66; age <= 100; age++) {
    let extra = events.byAge[age] ?? 0;
    if (mortgage && age - currentAge <= mortgage.years && age - currentAge >= 1) {
      extra += monthlyLoanPaymentYen * 12;
    }
    if (extra > 0) extraExpenseByAge[age] = extra;
  }

  // 5. 老後期取り崩しシミュレーション（65歳〜100歳、Tool #4 再利用）
  const retirement = simulateRetirementDrawdown({
    initialAssetsYen: assetsAt65NetYen,
    monthlyLivingCostYen: retirementLivingMonthlyYen,
    baseMonthlyPension65Yen: pensionMonthly65Yen,
    pensionStartAge,
    expectedReturnPct: retirementReturnPct,
    inflationPct: effectiveInflationPct,
    swrPct: 4.0,
    accountType: 'nisa',
    hasSpouse: fam.hasSpouseDeduction,
    extraExpenseByAge,
  });

  if (currentAge >= 65) {
    const startBal = Math.round(currentAssetsYen);
    const startLoan = getLoanBalanceAtAge(currentAge);
    timeline.push({
      age: currentAge,
      phase: 'retirement',
      financialAssetsYen: startBal,
      loanBalanceYen: startLoan,
      netWorthYen: startBal - startLoan,
    });
    for (const pt of retirement.patternA.series) {
      if (pt.age > currentAge) {
        const loanBal = getLoanBalanceAtAge(pt.age);
        const evt = events.byAge[pt.age] ?? 0;
        const pensionAnnual = pt.pensionNetMonthlyYen * 12;
        const baseLivingAnnual = Math.max(0, pt.livingMonthlyYen * 12 - (extraExpenseByAge[pt.age] ?? 0));
        timeline.push({
          age: pt.age,
          phase: 'retirement',
          financialAssetsYen: pt.balanceYen,
          loanBalanceYen: loanBal,
          netWorthYen: pt.balanceYen - loanBal,
        });
        cashflowTable.push({
          age: pt.age,
          phase: 'retirement',
          netIncomeYen: pensionAnnual,
          livingAndHousingYen: baseLivingAnnual,
          eventExpenseYen: evt,
          annualBalanceYen: pensionAnnual - baseLivingAnnual - evt,
          financialAssetsYen: pt.balanceYen,
          loanBalanceYen: loanBal,
          netWorthYen: pt.balanceYen - loanBal,
        });
      }
    }
  } else {
    for (const pt of retirement.patternA.series) {
      if (pt.age >= 66) {
        const loanBal = getLoanBalanceAtAge(pt.age);
        const evt = events.byAge[pt.age] ?? 0;
        const extraTotal = extraExpenseByAge[pt.age] ?? 0;
        const pensionAnnual = pt.pensionNetMonthlyYen * 12;
        const baseLivingAnnual = Math.max(0, pt.livingMonthlyYen * 12 - extraTotal);
        const housingLoanExtra = Math.max(0, extraTotal - evt);
        timeline.push({
          age: pt.age,
          phase: 'retirement',
          financialAssetsYen: pt.balanceYen,
          loanBalanceYen: loanBal,
          netWorthYen: pt.balanceYen - loanBal,
        });
        cashflowTable.push({
          age: pt.age,
          phase: 'retirement',
          netIncomeYen: pensionAnnual,
          livingAndHousingYen: baseLivingAnnual + housingLoanExtra,
          eventExpenseYen: evt,
          annualBalanceYen: pensionAnnual - (baseLivingAnnual + housingLoanExtra) - evt,
          financialAssetsYen: pt.balanceYen,
          loanBalanceYen: loanBal,
          netWorthYen: pt.balanceYen - loanBal,
        });
      }
    }
  }

  // 6. 家計バランス総合ランク（S / A / B / C）＆ 優先アクションTOP3
  let score = 70;
  if (monthlyFreeCashflowYen >= 0) score += 10;
  else score -= 22;

  if (savingsRatePct >= 20) score += 10;
  else if (savingsRatePct >= 10) score += 5;
  else if (savingsRatePct < 0) score -= 12;

  if (housingRatioPct > 0 && housingRatioPct <= 25) score += 5;
  else if (housingRatioPct > 30) score -= 10;

  if (retirement.patternA.depletionAge === null) score += 12;
  else if (retirement.patternA.depletionAge >= 90) score += 2;
  else if (retirement.patternA.depletionAge >= 80) score -= 12;
  else score -= 22;

  if (currentAge < 60 && annualIncomeYen >= 3000000 && idecoMonthlyYen > 0) score += 5;
  score = Math.round(clamp(score, 0, 100));

  let grade = 'B';
  let gradeLabel = '標準的な水準（確認ポイントあり）';
  if (score >= 85) {
    grade = 'S';
    gradeLabel = '試算上ゆとりあり（100歳維持の目安）';
  } else if (score >= 70) {
    grade = 'A';
    gradeLabel = '試算上おおむね良好（確認の目安あり）';
  } else if (score >= 50) {
    grade = 'B';
    gradeLabel = '標準的な水準（確認ポイントあり）';
  } else {
    grade = 'C';
    gradeLabel = '見直し検討の目安（収支・老後の確認ポイントあり）';
  }

  const actions = [];

  if (monthlyFreeCashflowYen < 0) {
    const gap = Math.abs(monthlyFreeCashflowYen);
    actions.push({
      id: 'cashflow_deficit',
      severity: 'high',
      title: '毎月の家計・積立バランスが超過する試算です',
      detail: `前提条件では、住居費・基本生活費・積立投資の合計が手取りを月 ${formatYen(gap)} 上回ります。固定費や積立額の配分見直しを検討の目安にできます。`,
      impactLabel: `試算差額 -${formatYen(gap)}/月`,
      href: '/tools/takehome-tax/',
      linkLabel: '手取り・固定費を確認 →',
    });
  }

  if (retirement.patternA.depletionAge !== null) {
    const monthlyShortfall = Math.max(
      0,
      retirementLivingMonthlyYen - retirement.safeMonthlyBudget100Yen
    );
    actions.push({
      id: 'retirement_depletion',
      severity: 'high',
      title: `前提条件では老後資産が ${retirement.patternA.depletionAge}歳で枯渇する目安です`,
      detail: `100歳維持の予算目安は月 ${formatMan(retirement.safeMonthlyBudget100Yen)}（現在設定との試算差額 -${formatMan(monthlyShortfall)}/月）。積立額や年金受給開始年齢の比較も検討の目安になります。`,
      impactLabel: `${retirement.patternA.depletionAge}歳枯渇の目安`,
      href: `/tools/retirement-drawdown/?assets=${Math.max(0, Math.round(assetsAt65NetYen / 10000))}`,
      linkLabel: '老後取り崩しを比較 →',
    });
  }

  if (currentAge < 60 && annualIncomeYen >= 3000000 && idecoMonthlyYen === 0) {
    const sampleSave = takehome.idecoComparison.idecoTaxSavingAnnualYen;
    actions.push({
      id: 'ideco_unused',
      severity: 'medium',
      title: 'iDeCo（掛金全額所得控除）は未設定です',
      detail: `仮に月23,000円拠出する前提条件での試算差額として、所得税・住民税が年間約 ${formatYen(sampleSave)} 軽減される目安です（原則60歳まで引き出し不可・受取時課税ルールもあわせて確認）。`,
      impactLabel: `試算差額 約${formatYen(sampleSave)}/年`,
      href: `/tools/nisa-ideco-exit/?income=${Math.round(annualIncomeYen / 10000)}&ideco=23000`,
      linkLabel: 'NISA・iDeCoで比較 →',
    });
  }

  const isMortgageReverseSpread =
    Boolean(mortgage) &&
    mortgage.policy.years > 0 &&
    round2(mortgageRatePct) < round2(mortgage.policy.rate * 100);

  if (isMortgageReverseSpread) {
    actions.push({
      id: 'mortgage_reverse_spread',
      severity: 'medium',
      title: '住宅ローン控除期間中の「逆ザヤ」確認目安',
      detail: `前提条件の適用金利（${round2(mortgageRatePct).toFixed(2)}%）が控除率（${round2(mortgage.policy.rate * 100).toFixed(2)}%）を下回るため、控除期間中（${mortgage.policy.years}年間）は繰上返済とNISA運用を比較検討する目安になります。`,
      impactLabel: `控除0.70% ＞ 金利${round2(mortgageRatePct).toFixed(2)}%`,
      href: `/tools/mortgage-compare/?principal=${Math.round(mortgagePrincipalYen / 10000)}`,
      linkLabel: '繰上 vs NISA を比較 →',
    });
  }

  if (housingRatioPct > 30) {
    actions.push({
      id: 'high_housing_ratio',
      severity: 'medium',
      title: `住居費が手取りの ${housingRatioPct.toFixed(1)}%（30%超）の目安です`,
      detail: '住居費は固定化しやすい支出です。借換え・固定費整理・物価や家賃水準の異なる自治体比較は、余力を確認する際の検討の目安になります。',
      impactLabel: `住居費率 ${housingRatioPct.toFixed(1)}%`,
      href: '/',
      linkLabel: '100自治体比較を見る →',
    });
  }

  if (takehome.furusatoLimitYen >= 10000 && actions.length < 3) {
    actions.push({
      id: 'furusato_limit',
      severity: 'info',
      title: `ふるさと納税の試算上限目安：年間約 ${formatYen(takehome.furusatoLimitYen)}`,
      detail: '自己負担2,000円上限目安の一般的な試算枠です（iDeCoや住宅ローン控除等の併用状況により実際の枠は変動します）。',
      impactLabel: `確認目安 ${formatYen(takehome.furusatoLimitYen)}`,
      href: '/tools/takehome-tax/',
      linkLabel: '最新上限を確認 →',
    });
  }

  if (actions.length < 3) {
    actions.push({
      id: 'cost_check_fallback',
      severity: 'info',
      title: '保有ファンドの信託報酬・総経費率の確認目安',
      detail: '長期運用では年率0.5%以上のコスト差が前提条件での試算差額として蓄積しやすいため、目論見書PDFチェック（ブラウザ内完結）で現状水準を確認できます。',
      impactLabel: `想定運用年率 ${activeReturnPct.toFixed(1)}%`,
      href: '/tools/nisa-ideco-exit/',
      linkLabel: '目論見書PDFをチェック →',
    });
  }

  const endNetWorthYen = timeline[timeline.length - 1]?.netWorthYen ?? 0;

  let crash25Preview = null;
  if (!skipCrashPreview) {
    const crashPlan =
      stressScenario === 'crash25'
        ? null
        : simulateLifePlan({
            ...input,
            stressScenario: 'crash25',
            skipCrashPreview: true,
          });
    crash25Preview = crashPlan
      ? {
          depletionAge: crashPlan.retirement.patternA.depletionAge,
          finalBalanceYen: crashPlan.retirement.patternA.finalBalanceYen,
        }
      : {
          depletionAge: retirement.patternA.depletionAge,
          finalBalanceYen: retirement.patternA.finalBalanceYen,
        };
  }

  return {
    currentAge,
    familyKey,
    familyLabel: fam.label,
    housingMode,
    stressScenario,
    effectiveInflationPct,
    pensionStartAge,
    annualIncomeYen,
    takehome,
    monthlyHousingYen,
    monthlyLoanPaymentYen,
    maintenanceMonthlyYen,
    monthlyRentYen,
    basicLivingMonthlyYen,
    monthlyOutflowYen,
    monthlyInvestYen,
    nisaMonthlyYen,
    extraNisaMonthlyYen,
    idecoMonthlyYen,
    monthlySurplusBeforeInvestYen,
    monthlyFreeCashflowYen,
    housingRatioPct,
    savingsRatePct,
    workingYears,
    activeReturnPct,
    retirementReturnPct,
    inflationPct,
    mortgage,
    isMortgageReverseSpread,
    currentAssetsYen,
    retirementBonusYen,
    retirementBonusNetYen,
    events,
    assetsAt65GrossYen,
    idecoExitTaxEstimateYen,
    assetsAt65NetYen,
    loanBalanceAt65Yen,
    netWorthAt65Yen: assetsAt65NetYen - loanBalanceAt65Yen,
    endNetWorthYen,
    retirement,
    crash25Preview,
    timeline,
    cashflowTable,
    score,
    grade,
    gradeLabel,
    priorityActions: actions.slice(0, 3),
  };
}

/**
 * Plan A（現状）vs Plan B（What-If 最適化後）のリアルタイム比較シミュレーション
 */
export function simulateLifePlanComparison(input = {}, whatIf = {}) {
  const activeToggles = {
    boostIdeco: Boolean(whatIf.boostIdeco),
    boostNisa20k: Boolean(whatIf.boostNisa20k),
    delayPension70: Boolean(whatIf.delayPension70),
    cutFixedCost30k: Boolean(whatIf.cutFixedCost30k),
  };
  const hasWhatIf =
    activeToggles.boostIdeco ||
    activeToggles.boostNisa20k ||
    activeToggles.delayPension70 ||
    activeToggles.cutFixedCost30k;

  const planA = simulateLifePlan(input);
  if (!hasWhatIf) {
    return {
      planA,
      planB: planA,
      hasWhatIf: false,
      activeToggles,
      endNetWorthDiffYen: 0,
      age65AssetsDiffYen: 0,
      lifespanDiffYears: 0,
    };
  }

  const nextInput = { ...input };
  let extraNisa = Math.max(0, Number(input.extraNisaMonthlyYen ?? 0) || 0);

  if (activeToggles.boostIdeco && planA.currentAge < 65 && planA.idecoMonthlyYen < 23000) {
    nextInput.idecoMonthlyYen = 23000;
    const fam = FAMILY_PRESETS[planA.familyKey] ?? FAMILY_PRESETS.spouse_child;
    const ageGroup = planA.currentAge >= 40 ? '40_64' : 'under_40';
    const thBoost = calculateTakehome({
      annualIncomeYen: planA.annualIncomeYen,
      ageGroup,
      hasSpouseDeduction: fam.hasSpouseDeduction,
      depGeneral: fam.depGeneral,
      depSpecific: fam.depSpecific,
      hasChildUnder23: fam.hasChildUnder23,
      idecoMonthlyYen: 23000,
    });
    const annualSavingDelta = Math.max(0, planA.takehome.totalTaxYen - thBoost.totalTaxYen);
    extraNisa += Math.round(annualSavingDelta / 12);
  }

  if (activeToggles.boostNisa20k) {
    nextInput.nisaMonthlyYen = planA.nisaMonthlyYen + 20000;
  }

  if (activeToggles.delayPension70) {
    nextInput.pensionStartAge = 70;
  }

  if (activeToggles.cutFixedCost30k) {
    if (planA.housingMode === 'rent' && planA.monthlyRentYen >= 30000) {
      nextInput.monthlyRentYen = planA.monthlyRentYen - 30000;
    } else {
      nextInput.basicLivingMonthlyYen = Math.max(0, planA.basicLivingMonthlyYen - 30000);
    }
    nextInput.retirementLivingMonthlyYen = Math.max(
      0,
      Number(input.retirementLivingMonthlyYen ?? LIFEPLAN_DEFAULTS.retirementLivingMonthlyMan * 10000) - 30000
    );
    extraNisa += 30000;
  }

  nextInput.extraNisaMonthlyYen = extraNisa;
  const planB = simulateLifePlan(nextInput);

  const lifeA = planA.retirement.patternA.depletionAge ?? 100;
  const lifeB = planB.retirement.patternA.depletionAge ?? 100;

  return {
    planA,
    planB,
    hasWhatIf: true,
    activeToggles,
    endNetWorthDiffYen: planB.endNetWorthYen - planA.endNetWorthYen,
    age65AssetsDiffYen: planB.assetsAt65NetYen - planA.assetsAt65NetYen,
    lifespanDiffYears: lifeB - lifeA,
  };
}
