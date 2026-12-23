import {
  taxRules,
  calcIncomeTax,
  formatMan,
  formatYen,
} from './calc-disposable-core.mjs';
import { calcTakehomeBasicDeduction } from './calc-takehome-core.mjs';

export { taxRules, formatMan, formatYen };

export const RETIREMENT_RULES = taxRules.retirement_2026;
export const CLAIM_AGE_CHIPS = [60, 65, 70, 75];

export const RETIREMENT_PRESETS = [
  {
    id: 'single_std',
    label: 'おひとり様標準（資産2,000万/生活費18万/年金15万）',
    assetsMan: 2000,
    livingMan: 18,
    pensionMan: 15,
    returnPct: 3.0,
    hasSpouse: false,
  },
  {
    id: 'couple_comfort',
    label: '夫婦ゆとり（資産3,000万/生活費28万/年金23.7万）',
    assetsMan: 3000,
    livingMan: 28,
    pensionMan: 23.7,
    returnPct: 3.0,
    hasSpouse: true,
  },
  {
    id: 'semi_retire_4pct',
    label: 'セミリタイア・4%ルール（資産5,000万/生活費25万/年金14万）',
    assetsMan: 5000,
    livingMan: 25,
    pensionMan: 14,
    returnPct: 4.0,
    hasSpouse: false,
  },
];

export const RETIREMENT_DEFAULTS = {
  assetsMan: 2000,
  livingCostMonthlyMan: 22,
  baseMonthlyPension65Man: 15,
  expectedReturnPct: 3.0,
  pensionStartAge: 65,
  inflationPct: 0,
  accountType: 'nisa',
  swrPct: RETIREMENT_RULES.drawdown.default_swr_pct,
  hasSpouse: false,
};

function clamp(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

/**
 * 繰上げ（-0.4%/月）・繰下げ（+0.7%/月）の支給率倍率
 * @param {number} startAge
 */
export function calcPensionAdjustmentFactor(startAge) {
  const p = RETIREMENT_RULES.public_pension_2026;
  const age = clamp(Math.round(Number(startAge) || p.standard_age), p.min_start_age, p.max_start_age);
  const diffMonths = (age - p.standard_age) * 12;
  if (diffMonths < 0) {
    return Math.round((1 + diffMonths * p.early_reduction_rate_per_month) * 10000) / 10000;
  }
  return Math.round((1 + diffMonths * p.delayed_increase_rate_per_month) * 10000) / 10000;
}

/**
 * 令和8年度 公的年金等控除額（年金以外の所得1,000万円以下）
 * @param {number} annualPensionYen
 * @param {number} age
 */
export function calcPublicPensionDeduction2026(annualPensionYen, age) {
  const rev = Math.max(0, Math.round(Number(annualPensionYen) || 0));
  if (rev <= 0) return 0;
  const table =
    age >= 65
      ? RETIREMENT_RULES.pension_deduction_under_10m.age_65_plus
      : RETIREMENT_RULES.pension_deduction_under_10m.under_65;
  for (const row of table) {
    if (rev < row.lt) {
      if (row.type === 'fixed') return Math.min(rev, row.value);
      return Math.min(rev, Math.max(0, Math.round(rev * row.rate + row.offset)));
    }
  }
  const last = table[table.length - 1];
  return Math.min(rev, last.value);
}

/**
 * 高齢期の国保/後期高齢者医療・介護保険料（自治体差のある標準モデル概算）
 */
export function calcSeniorSocialInsurance(pensionIncomeYen, age, grossAnnualYen) {
  const gross = Math.max(0, Math.round(Number(grossAnnualYen) || 0));
  if (gross <= 0) {
    return { healthOrLateYen: 0, nursingYen: 0, totalYen: 0 };
  }
  const si = RETIREMENT_RULES.social_insurance_senior_standard;
  const net = Math.max(0, Math.round(Number(pensionIncomeYen) || 0));

  let healthCfg;
  if (age >= 75) healthCfg = si.late_elderly_75_plus;
  else if (age >= 65) healthCfg = si.nhi_65_74;
  else healthCfg = si.nhi_60_64;

  const healthBase = Math.max(0, net - healthCfg.basic_deduction_yen);
  const healthOrLateYen = Math.min(
    healthCfg.annual_cap_yen,
    Math.round(healthCfg.per_capita_yen + healthBase * healthCfg.income_rate)
  );

  let nursingYen = 0;
  if (age >= 65) {
    const nc = si.nursing_65_plus;
    const nursingBase = Math.max(0, net - nc.basic_deduction_yen);
    nursingYen = Math.min(
      nc.annual_cap_yen,
      Math.round(nc.base_annual_yen + nursingBase * nc.income_rate)
    );
  }

  return {
    healthOrLateYen,
    nursingYen,
    totalYen: healthOrLateYen + nursingYen,
  };
}

/**
 * 公的年金の手取り計算（所得税基礎控除104万円対応＋住民税分離＋国保/後期/介護）
 */
export function calcPensionNetIncome(params = {}) {
  const baseMonthly = Math.max(0, Number(params.baseMonthlyPension65Yen ?? 0) || 0);
  const startAge = clamp(Math.round(Number(params.startAge ?? 65) || 65), 60, 75);
  const currentAge = Math.max(60, Math.round(Number(params.currentAge ?? startAge) || startAge));
  const hasSpouse = Boolean(params.hasSpouse);

  const adjustmentFactor = calcPensionAdjustmentFactor(startAge);
  const grossAnnualYen = Math.round(baseMonthly * 12 * adjustmentFactor);
  const grossMonthlyYen = Math.round(grossAnnualYen / 12);

  if (grossAnnualYen <= 0) {
    return {
      grossAnnualYen: 0,
      grossMonthlyYen: 0,
      adjustmentFactor,
      pensionDeductionYen: 0,
      pensionIncomeYen: 0,
      incomeTaxYen: 0,
      residentTaxYen: 0,
      socialInsurance: { healthOrLateYen: 0, nursingYen: 0, totalYen: 0 },
      totalDeductionYen: 0,
      netAnnualYen: 0,
      netMonthlyYen: 0,
      deductionRatePct: 0,
    };
  }

  const pensionDeductionYen = calcPublicPensionDeduction2026(grossAnnualYen, currentAge);
  const pensionIncomeYen = Math.max(0, grossAnnualYen - pensionDeductionYen);
  const socialInsurance = calcSeniorSocialInsurance(pensionIncomeYen, currentAge, grossAnnualYen);

  const basic = calcTakehomeBasicDeduction(pensionIncomeYen);
  const spouseIt = hasSpouse ? taxRules.spouse_deduction_income_tax : 0;
  const spouseRt = hasSpouse ? taxRules.spouse_deduction_resident_tax : 0;

  // 所得税（65歳以上・年金のみ214万円以下 => 雑所得104万以下 => 基礎控除104万以下で確実に0円）
  const rawTaxableIt = pensionIncomeYen - basic.incomeTaxYen - spouseIt - socialInsurance.totalYen;
  const taxableItYen = Math.max(0, Math.floor(rawTaxableIt / 1000) * 1000);
  const incomeTaxYen = calcIncomeTax(taxableItYen);

  // 住民税（単身45万 / 夫婦101万の非課税ライン反映）
  const exemptFloor = hasSpouse
    ? RETIREMENT_RULES.resident_tax_exempt_income.couple_yen
    : RETIREMENT_RULES.resident_tax_exempt_income.single_yen;
  let residentTaxYen = 0;
  if (pensionIncomeYen > exemptFloor) {
    const rawTaxableRt = pensionIncomeYen - basic.residentTaxYen - spouseRt - socialInsurance.totalYen;
    const taxableRtYen = Math.max(0, Math.floor(rawTaxableRt / 1000) * 1000);
    if (taxableRtYen > 0) {
      residentTaxYen = Math.floor(taxableRtYen * taxRules.resident_tax_rate) + taxRules.resident_tax_flat;
    }
  }

  const totalDeductionYen = incomeTaxYen + residentTaxYen + socialInsurance.totalYen;
  const netAnnualYen = Math.max(0, grossAnnualYen - totalDeductionYen);
  const netMonthlyYen = Math.round(netAnnualYen / 12);
  const deductionRatePct = Math.round((totalDeductionYen / grossAnnualYen) * 1000) / 10;

  return {
    grossAnnualYen,
    grossMonthlyYen,
    adjustmentFactor,
    pensionDeductionYen,
    pensionIncomeYen,
    incomeTaxYen,
    residentTaxYen,
    socialInsurance,
    totalDeductionYen,
    netAnnualYen,
    netMonthlyYen,
    deductionRatePct,
  };
}

/**
 * パターンA：生活費不足分の定額取り崩し（インフレ率・課税区分・繰下げ空白期間対応）
 */
export function simulateFixedDrawdownSeries(params = {}) {
  const startAge = Math.round(Number(params.startAge ?? RETIREMENT_RULES.drawdown.default_start_age));
  const endAge = Math.round(Number(params.endAge ?? RETIREMENT_RULES.drawdown.default_end_age));
  const initialAssetsYen = Math.max(0, Math.round(Number(params.initialAssetsYen ?? 0) || 0));
  const monthlyLivingBase = Math.max(0, Number(params.monthlyLivingCostYen ?? 0) || 0);
  const baseMonthlyPension65Yen = Math.max(0, Number(params.baseMonthlyPension65Yen ?? 0) || 0);
  const pensionStartAge = clamp(Math.round(Number(params.pensionStartAge ?? 65) || 65), 60, 75);
  const expectedReturnPct = clamp(Number(params.expectedReturnPct ?? 0) || 0, -5, 15);
  const inflationPct = clamp(Number(params.inflationPct ?? 0) || 0, 0, 8);
  const accountType = params.accountType === 'taxable' ? 'taxable' : 'nisa';
  const hasSpouse = Boolean(params.hasSpouse);
  const extraExpenseByAge =
    params.extraExpenseByAge && typeof params.extraExpenseByAge === 'object'
      ? params.extraExpenseByAge
      : {};

  const annualRate = expectedReturnPct / 100;
  const infRate = inflationPct / 100;
  const gainTaxRate = RETIREMENT_RULES.drawdown.taxable_gain_tax_rate;

  let bal = initialAssetsYen;
  let costBasis = initialAssetsYen;
  let depletionAge = null;
  const series = [];

  for (let age = startAge; age <= endAge; age++) {
    const yearIdx = age - startAge;
    const extraEvt = Math.max(0, Number(extraExpenseByAge[age] ?? 0) || 0);
    const livingAnnual = monthlyLivingBase * 12 * Math.pow(1 + infRate, yearIdx) + extraEvt;
    const pensionNetAnnual =
      age >= pensionStartAge
        ? calcPensionNetIncome({
            baseMonthlyPension65Yen,
            startAge: pensionStartAge,
            currentAge: age,
            hasSpouse,
          }).netAnnualYen
        : 0;

    // 1. 運用成長
    bal *= 1 + annualRate;

    // 2. 不足分取り崩し（余剰なら資産に加算せず生活費内で完結させる安全モデル）
    const deficit = Math.max(0, livingAnnual - pensionNetAnnual);
    let grossWithdraw = deficit;
    if (accountType === 'taxable' && bal > 0 && deficit > 0) {
      const gainRatio = Math.max(0, (bal - costBasis) / bal);
      const effTaxRatio = gainRatio * gainTaxRate;
      grossWithdraw = effTaxRatio < 0.99 ? deficit / (1 - effTaxRatio) : deficit;
    }

    if (bal <= 0) {
      bal = 0;
      costBasis = 0;
      if (depletionAge === null) depletionAge = age;
    } else if (grossWithdraw >= bal) {
      bal = 0;
      costBasis = 0;
      if (depletionAge === null) depletionAge = age;
    } else {
      const frac = grossWithdraw / bal;
      bal -= grossWithdraw;
      costBasis = Math.max(0, costBasis * (1 - frac));
    }

    series.push({
      age,
      balanceYen: Math.round(bal),
      pensionNetMonthlyYen: Math.round(pensionNetAnnual / 12),
      livingMonthlyYen: Math.round(livingAnnual / 12),
    });
  }

  return {
    series,
    depletionAge,
    finalBalanceYen: Math.round(bal),
  };
}

/**
 * 指定年齢（95歳/100歳）まで枯渇しない「毎月安心して使える上限生活費」を二分探索で逆算
 */
export function calcSafeMonthlyBudget(params = {}) {
  const targetAge = Math.round(Number(params.targetAge ?? 100));
  const test = (monthlyYen) => {
    const res = simulateFixedDrawdownSeries({
      ...params,
      monthlyLivingCostYen: monthlyYen,
      endAge: targetAge,
    });
    return res.depletionAge === null;
  };

  let lo = 0;
  let hi = 3000000;
  if (!test(0)) return 0;
  if (test(hi)) return hi;
  for (let i = 0; i < 28; i++) {
    const mid = (lo + hi) / 2;
    if (test(mid)) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo / 1000) * 1000;
}

/**
 * 繰上げ（60歳）・標準（65歳）・繰下げ（70歳・75歳）の額面＆手取り損益分岐年齢比較
 */
export function comparePensionClaimAges(params = {}) {
  const baseMonthly = Math.max(0, Number(params.baseMonthlyPension65Yen ?? 0) || 0);
  const hasSpouse = Boolean(params.hasSpouse);

  const buildCumulative = (startAge) => {
    let cumGross = 0;
    let cumNet = 0;
    const byAge = {};
    for (let age = 60; age <= 105; age++) {
      if (age >= startAge) {
        const p = calcPensionNetIncome({
          baseMonthlyPension65Yen: baseMonthly,
          startAge,
          currentAge: age,
          hasSpouse,
        });
        cumGross += p.grossAnnualYen;
        cumNet += p.netAnnualYen;
      }
      byAge[age] = { cumGross, cumNet };
    }
    return byAge;
  };

  const base65 = buildCumulative(65);
  const rows = CLAIM_AGE_CHIPS.map((startAge) => {
    const refAge = Math.max(65, startAge);
    const snap = calcPensionNetIncome({
      baseMonthlyPension65Yen: baseMonthly,
      startAge,
      currentAge: refAge,
      hasSpouse,
    });
    const cum = buildCumulative(startAge);

    let grossBreakevenAge = null;
    let netBreakevenAge = null;
    if (startAge < 65) {
      // 繰上げ：65歳開始が60歳開始の累計を追い抜く年齢
      for (let age = 66; age <= 105; age++) {
        if (grossBreakevenAge === null && base65[age].cumGross > cum[age].cumGross) grossBreakevenAge = age;
        if (netBreakevenAge === null && base65[age].cumNet > cum[age].cumNet) netBreakevenAge = age;
      }
    } else if (startAge > 65) {
      // 繰下げ：繰下げ開始が65歳開始の累計を追い抜く年齢
      for (let age = startAge + 1; age <= 105; age++) {
        if (grossBreakevenAge === null && cum[age].cumGross > base65[age].cumGross) grossBreakevenAge = age;
        if (netBreakevenAge === null && cum[age].cumNet > base65[age].cumNet) netBreakevenAge = age;
      }
    }

    const diffPct = Math.round((snap.adjustmentFactor - 1) * 1000) / 10;
    return {
      startAge,
      adjustmentFactor: snap.adjustmentFactor,
      diffPct,
      grossMonthlyYen: snap.grossMonthlyYen,
      netMonthlyYen: snap.netMonthlyYen,
      totalDeductionMonthlyYen: Math.round(snap.totalDeductionYen / 12),
      deductionRatePct: snap.deductionRatePct,
      grossBreakevenAge,
      netBreakevenAge,
      netAge85CumYen: cum[85].cumNet,
    };
  });

  return rows;
}

/**
 * 総合シミュレーション（パターンA定額運用あり／現金0%参考／パターンB定率4%／損益分岐比較）
 */
export function simulateRetirementDrawdown(input = {}) {
  const initialAssetsYen = Math.max(0, Math.round(Number(input.initialAssetsYen ?? 0) || 0));
  const monthlyLivingCostYen = Math.max(0, Math.round(Number(input.monthlyLivingCostYen ?? 0) || 0));
  const baseMonthlyPension65Yen = Math.max(0, Math.round(Number(input.baseMonthlyPension65Yen ?? 0) || 0));
  const pensionStartAge = clamp(Math.round(Number(input.pensionStartAge ?? 65) || 65), 60, 75);
  const expectedReturnPct = clamp(Number(input.expectedReturnPct ?? 3.0) || 0, 0, 10);
  const inflationPct = clamp(Number(input.inflationPct ?? 0) || 0, 0, 8);
  const swrPct = clamp(Number(input.swrPct ?? RETIREMENT_RULES.drawdown.default_swr_pct) || 4.0, 1, 12);
  const accountType = input.accountType === 'taxable' ? 'taxable' : 'nisa';
  const hasSpouse = Boolean(input.hasSpouse);
  const extraExpenseByAge =
    input.extraExpenseByAge && typeof input.extraExpenseByAge === 'object'
      ? input.extraExpenseByAge
      : {};

  const pensionRefAge = Math.max(65, pensionStartAge);
  const activePension = calcPensionNetIncome({
    baseMonthlyPension65Yen,
    startAge: pensionStartAge,
    currentAge: pensionRefAge,
    hasSpouse,
  });

  // パターンA：運用あり定額取り崩し
  const patternA = simulateFixedDrawdownSeries({
    initialAssetsYen,
    monthlyLivingCostYen,
    baseMonthlyPension65Yen,
    pensionStartAge,
    expectedReturnPct,
    inflationPct,
    accountType,
    hasSpouse,
    extraExpenseByAge,
    startAge: 65,
    endAge: 100,
  });

  // 参考A0：運用なし（現金0%）定額取り崩し
  const patternCash = simulateFixedDrawdownSeries({
    initialAssetsYen,
    monthlyLivingCostYen,
    baseMonthlyPension65Yen,
    pensionStartAge,
    expectedReturnPct: 0,
    inflationPct,
    accountType: 'nisa',
    hasSpouse,
    extraExpenseByAge,
    startAge: 65,
    endAge: 100,
  });

  // パターンB：定率（4%ルール等）取り崩し
  const annualRate = expectedReturnPct / 100;
  const swrRate = swrPct / 100;
  const gainTaxRate = RETIREMENT_RULES.drawdown.taxable_gain_tax_rate;
  let balB = initialAssetsYen;
  let basisB = initialAssetsYen;
  const patternBSeries = [];
  for (let age = 65; age <= 100; age++) {
    const startBal = balB;
    const grossDraw = startBal * swrRate;
    const gainRatio = startBal > 0 ? Math.max(0, (startBal - basisB) / startBal) : 0;
    const taxOnDraw = accountType === 'taxable' ? grossDraw * gainRatio * gainTaxRate : 0;
    const netDrawMonthly = Math.round((grossDraw - taxOnDraw) / 12);
    const frac = startBal > 0 ? grossDraw / startBal : 0;
    basisB = Math.max(0, basisB * (1 - frac));
    balB = Math.max(0, (startBal - grossDraw) * (1 + annualRate));
    patternBSeries.push({
      age,
      balanceYen: Math.round(balB),
      netDrawMonthlyYen: netDrawMonthly,
    });
  }
  const initialSwrMonthlyNetYen = patternBSeries[0]?.netDrawMonthlyYen ?? 0;
  const swrTotalUsableMonthlyYen = activePension.netMonthlyYen + initialSwrMonthlyNetYen;

  // 安全上限生活費（95歳・100歳まで枯渇しない月額）
  const safeMonthlyBudget95Yen = calcSafeMonthlyBudget({
    initialAssetsYen,
    baseMonthlyPension65Yen,
    pensionStartAge,
    expectedReturnPct,
    inflationPct,
    accountType,
    hasSpouse,
    extraExpenseByAge,
    startAge: 65,
    targetAge: 95,
  });
  const safeMonthlyBudget100Yen = calcSafeMonthlyBudget({
    initialAssetsYen,
    baseMonthlyPension65Yen,
    pensionStartAge,
    expectedReturnPct,
    inflationPct,
    accountType,
    hasSpouse,
    extraExpenseByAge,
    startAge: 65,
    targetAge: 100,
  });

  const claimComparison = comparePensionClaimAges({
    baseMonthlyPension65Yen,
    hasSpouse,
  });

  const points = patternA.series.map((p, idx) => ({
    age: p.age,
    fixedBalanceYen: p.balanceYen,
    cashBalanceYen: patternCash.series[idx]?.balanceYen ?? 0,
    swrBalanceYen: patternBSeries[idx]?.balanceYen ?? 0,
  }));

  return {
    initialAssetsYen,
    monthlyLivingCostYen,
    baseMonthlyPension65Yen,
    pensionStartAge,
    expectedReturnPct,
    inflationPct,
    swrPct,
    accountType,
    hasSpouse,
    activePension,
    patternA,
    patternCash,
    patternB: {
      series: patternBSeries,
      initialSwrMonthlyNetYen,
      swrTotalUsableMonthlyYen,
      finalBalanceYen: Math.round(balB),
    },
    safeMonthlyBudget95Yen,
    safeMonthlyBudget100Yen,
    claimComparison,
    points,
  };
}
