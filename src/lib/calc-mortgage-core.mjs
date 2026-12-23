import { taxRules, formatMan, formatYen } from './calc-disposable-core.mjs';
import { calculateTakehomeCore } from './calc-takehome-core.mjs';

export { taxRules, formatMan, formatYen };

export const MORTGAGE_RULES = taxRules.mortgage_2026;
export const NISA_LIFETIME_CAP_YEN = taxRules.nisa.lifetime_limit_yen;
export const TAXABLE_GAIN_TAX_RATE = taxRules.nisa.capital_gains_tax_rate;

export const MORTGAGE_DEFAULTS = {
  principalMan: MORTGAGE_RULES.defaults.principal_man,
  years: MORTGAGE_RULES.defaults.years,
  variableRatePct: MORTGAGE_RULES.defaults.variable_rate_pct,
  fixedRatePct: MORTGAGE_RULES.defaults.fixed_rate_pct,
  stressScenario: MORTGAGE_RULES.defaults.stress_scenario,
  housingCategory: MORTGAGE_RULES.defaults.housing_category,
  isChildHousehold: MORTGAGE_RULES.defaults.is_child_household,
  prepayLumpMan: MORTGAGE_RULES.defaults.prepay_lump_man,
  prepayMonthlyMan: MORTGAGE_RULES.defaults.prepay_monthly_man,
  prepayStartYear: MORTGAGE_RULES.defaults.prepay_start_year,
  nisaReturnPct: MORTGAGE_RULES.defaults.nisa_return_pct,
  householdIncomeMan: MORTGAGE_RULES.defaults.household_income_man,
};

export const HOUSING_CATEGORY_LIST = Object.values(MORTGAGE_RULES.categories);

export const STRESS_SCENARIOS = [
  { id: 'none', label: '上昇なし', shortLabel: '上昇なし', note: '完済まで初期金利が維持されるケース' },
  { id: 'gradual', label: '緩やか（+0.5%→+1.0%）', shortLabel: '緩やか(+0.5→1.0%)', note: '5年後に+0.5%、10年後にさらに+0.5%（計+1.0%）' },
  { id: 'step', label: '強め（5年毎+0.5%・最大+2%）', shortLabel: '強め(+0.5%毎)', note: '5年ごとに+0.5%ずつ上昇し、20年後以降+2.0%で推移' },
  { id: 'sharp', label: '急上昇（5年後+2.0%）', shortLabel: '急上昇(5年後+2%)', note: '5年経過後から一気に+2.0%上昇する厳しめの想定' },
];

export const MORTGAGE_PRESETS = [
  {
    id: 'new_mansion',
    label: '新築マンション（4,500万/35年/ZEH）',
    principalMan: 4500,
    years: 35,
    variableRatePct: 0.60,
    fixedRatePct: 1.90,
    housingCategory: 'new_zeh',
    isChildHousehold: false,
    stressScenario: 'gradual',
  },
  {
    id: 'suburban_house',
    label: '郊外戸建て（3,500万/35年/長期優良）',
    principalMan: 3500,
    years: 35,
    variableRatePct: 0.60,
    fixedRatePct: 1.90,
    housingCategory: 'new_long_term',
    isChildHousehold: true,
    stressScenario: 'gradual',
  },
  {
    id: 'used_reno',
    label: '中古リノベ（2,800万/35年/中古省エネ）',
    principalMan: 2800,
    years: 35,
    variableRatePct: 0.70,
    fixedRatePct: 2.00,
    housingCategory: 'used_energy',
    isChildHousehold: false,
    stressScenario: 'gradual',
  },
  {
    id: 'refinance',
    label: '借換え検討（残債2,500万/20年/控除なし）',
    principalMan: 2500,
    years: 20,
    variableRatePct: 0.55,
    fixedRatePct: 1.75,
    housingCategory: 'none',
    isChildHousehold: false,
    stressScenario: 'step',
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

/**
 * 元利均等返済の毎月返済額
 * @param {number} principalYen
 * @param {number} annualRatePct
 * @param {number} months
 * @returns {number}
 */
export function calcMonthlyPayment(principalYen, annualRatePct, months) {
  const p = Number(principalYen);
  const m = Math.round(Number(months));
  if (!Number.isFinite(p) || p <= 0 || !Number.isFinite(m) || m <= 0) return 0;
  const rPct = Math.max(0, Number(annualRatePct) || 0);
  if (rPct <= 0) return p / m;
  const r = rPct / 100 / 12;
  const factor = Math.pow(1 + r, m);
  return (p * r * factor) / (factor - 1);
}

/**
 * 指定月（1始まり）の変動適用金利（年率%）
 * @param {number} baseRatePct
 * @param {number} month1Based
 * @param {string} scenario
 * @param {number | null} customRateAfter5Pct
 * @returns {number}
 */
export function getVariableRateAtMonth(baseRatePct, month1Based, scenario = 'gradual', customRateAfter5Pct = null) {
  const base = Math.max(0, Number(baseRatePct) || 0);
  if (customRateAfter5Pct !== null && Number.isFinite(customRateAfter5Pct)) {
    return month1Based <= 60 ? base : Math.max(0, Number(customRateAfter5Pct));
  }
  switch (scenario) {
    case 'none':
      return base;
    case 'sharp':
      return month1Based <= 60 ? base : base + 2.0;
    case 'step': {
      const steps = Math.min(4, Math.floor((month1Based - 1) / 60));
      return base + steps * 0.5;
    }
    case 'gradual':
    default:
      if (month1Based <= 60) return base;
      if (month1Based <= 120) return base + 0.5;
      return base + 1.0;
  }
}

/**
 * 令和8年度（2026〜2030年入居）住宅ローン減税ルール取得
 * @param {string} housingCategory
 * @param {boolean} isChildHousehold
 */
export function getMortgageDeductionPolicy(housingCategory = 'new_zeh', isChildHousehold = false) {
  const cat = MORTGAGE_RULES.categories[housingCategory] ?? MORTGAGE_RULES.categories.new_zeh;
  return {
    id: cat.id,
    label: cat.label,
    limitYen: isChildHousehold ? cat.limit_child_yen : cat.limit_general_yen,
    years: cat.years,
    rate: MORTGAGE_RULES.deduction_rate,
    residentTaxCapYen: MORTGAGE_RULES.resident_tax_cap_yen,
    note: cat.note,
  };
}

/**
 * 月次キャッシュフローベースの住宅ローン返済・減税スケジュール計算
 */
export function simulateLoanSchedule(params = {}) {
  const principalYen = Math.max(0, Math.round(Number(params.principalYen ?? 0) || 0));
  const years = Math.round(clamp(params.years ?? 35, 1, 50));
  const totalMonths = years * 12;
  const baseRatePct = clamp(params.baseRatePct ?? 0.6, 0, 15);
  const scenario = params.scenario ?? 'none';
  const customRateAfter5Pct =
    params.customRateAfter5Pct !== undefined && params.customRateAfter5Pct !== null
      ? clamp(params.customRateAfter5Pct, 0, 15)
      : null;

  const policy = getMortgageDeductionPolicy(params.housingCategory ?? 'new_zeh', Boolean(params.isChildHousehold));
  const prepayLumpYen = Math.max(0, Math.round(Number(params.prepayLumpYen ?? 0) || 0));
  const prepayMonthlyYen = Math.max(0, Math.round(Number(params.prepayMonthlyYen ?? 0) || 0));
  const prepayStartYear = Math.round(clamp(params.prepayStartYear ?? 5, 1, years));
  const prepayMonth = Math.min(totalMonths, prepayStartYear * 12);

  let balance = principalYen;
  let totalPayment = 0;
  let totalInterest = 0;
  let totalTaxCredit = 0;
  let actualPrepayTotal = 0;
  let payoffMonths = principalYen > 0 ? totalMonths : 0;
  let paidOffRecorded = principalYen <= 0;

  let prevRate = -1;
  let scheduledPayment = 0;
  let minMonthlyPayment = Infinity;
  let maxMonthlyPayment = 0;
  let initialMonthlyPayment = 0;

  const prepayCashflows = [];
  const yearly = [
    {
      year: 0,
      ratePct: round2(baseRatePct),
      monthlyPaymentYen: 0,
      remainingBalanceYen: principalYen,
      cumulativePaymentYen: 0,
      cumulativeInterestYen: 0,
      cumulativeTaxCreditYen: 0,
      cumulativeNetCostYen: 0,
    },
  ];

  for (let m = 1; m <= totalMonths; m++) {
    const ratePct = getVariableRateAtMonth(baseRatePct, m, scenario, customRateAfter5Pct);
    const remainingMonths = totalMonths - m + 1;

    if (balance > 0) {
      if (ratePct !== prevRate) {
        scheduledPayment = calcMonthlyPayment(balance, ratePct, remainingMonths);
        prevRate = ratePct;
      }
      const monthlyRate = ratePct / 100 / 12;
      const interest = balance * monthlyRate;
      let principalPart = scheduledPayment - interest;
      if (principalPart >= balance || remainingMonths === 1) {
        principalPart = balance;
      }
      const paymentThisMonth = principalPart + interest;
      balance = Math.max(0, balance - principalPart);
      totalInterest += interest;
      totalPayment += paymentThisMonth;

      if (m === 1) initialMonthlyPayment = Math.round(paymentThisMonth);
      // 完済最終月の端数以外は最大/最小月額として集計
      if (balance > 0 || m === 1) {
        minMonthlyPayment = Math.min(minMonthlyPayment, paymentThisMonth);
        maxMonthlyPayment = Math.max(maxMonthlyPayment, paymentThisMonth);
      }

      // 期間短縮型の繰上返済
      let extra = 0;
      if (balance > 0 && m === prepayMonth && prepayLumpYen > 0) {
        extra += Math.min(balance, prepayLumpYen);
      }
      if (balance - extra > 0 && m > prepayMonth && prepayMonthlyYen > 0) {
        extra += Math.min(balance - extra, prepayMonthlyYen);
      }
      if (extra > 0) {
        balance = Math.max(0, balance - extra);
        totalPayment += extra;
        actualPrepayTotal += extra;
        prepayCashflows.push({ month: m, amountYen: Math.round(extra) });
      }

      if (balance <= 0.5 && !paidOffRecorded) {
        balance = 0;
        payoffMonths = m;
        paidOffRecorded = true;
      }
    }

    if (m % 12 === 0) {
      const year = m / 12;
      if (policy.years > 0 && year <= policy.years && balance > 0) {
        const eligibleBalance = Math.min(balance, policy.limitYen);
        const credit = Math.floor((eligibleBalance * policy.rate) / 100) * 100;
        totalTaxCredit += credit;
      }
      yearly.push({
        year,
        ratePct: round2(ratePct),
        monthlyPaymentYen: balance > 0 ? Math.round(scheduledPayment) : 0,
        remainingBalanceYen: Math.round(balance),
        cumulativePaymentYen: Math.round(totalPayment),
        cumulativeInterestYen: Math.round(totalInterest),
        cumulativeTaxCreditYen: Math.round(totalTaxCredit),
        cumulativeNetCostYen: Math.round(totalPayment - totalTaxCredit),
      });
    }
  }

  if (minMonthlyPayment === Infinity) minMonthlyPayment = 0;

  const totalPaymentYen = Math.round(totalPayment);
  const totalInterestYen = Math.round(totalInterest);
  const totalTaxCreditYen = Math.round(totalTaxCredit);
  const netTotalCostYen = Math.max(0, totalPaymentYen - totalTaxCreditYen);

  return {
    principalYen,
    years,
    totalMonths,
    baseRatePct: round2(baseRatePct),
    policy,
    initialMonthlyPaymentYen: initialMonthlyPayment,
    minMonthlyPaymentYen: Math.round(minMonthlyPayment),
    maxMonthlyPaymentYen: Math.round(maxMonthlyPayment),
    totalPaymentYen,
    totalInterestYen,
    totalTaxCreditYen,
    netTotalCostYen,
    payoffMonths,
    actualPrepayTotalYen: Math.round(actualPrepayTotal),
    prepayCashflows,
    yearly,
  };
}

/**
 * 5年後以降に変動金利が「何%以上」に上がると全期間固定より実質総額が高くなるかを二分探索で逆算
 */
export function findBreakevenRateAfter5Years(params = {}) {
  const principalYen = Math.max(0, Math.round(Number(params.principalYen ?? 0) || 0));
  const years = Math.round(clamp(params.years ?? 35, 1, 50));
  if (principalYen <= 0 || years <= 5) {
    return { status: 'short_term', ratePct: null, deltaFromInitialPct: null };
  }

  const baseRatePct = clamp(params.variableRatePct ?? 0.6, 0, 15);
  const fixedSchedule =
    params.fixedSchedule ??
    simulateLoanSchedule({
      principalYen,
      years,
      baseRatePct: params.fixedRatePct ?? 1.9,
      scenario: 'none',
      housingCategory: params.housingCategory,
      isChildHousehold: params.isChildHousehold,
    });
  const targetNet = fixedSchedule.netTotalCostYen;

  const evalAt = (rateAfter5) =>
    simulateLoanSchedule({
      principalYen,
      years,
      baseRatePct,
      scenario: 'none',
      customRateAfter5Pct: rateAfter5,
      housingCategory: params.housingCategory,
      isChildHousehold: params.isChildHousehold,
    }).netTotalCostYen;

  const lowNet = evalAt(0);
  if (lowNet >= targetNet) {
    return { status: 'already_higher', ratePct: 0, deltaFromInitialPct: round2(0 - baseRatePct) };
  }
  const highNet = evalAt(15);
  if (highNet < targetNet) {
    return { status: 'above_15', ratePct: 15, deltaFromInitialPct: round2(15 - baseRatePct) };
  }

  let lo = 0;
  let hi = 15;
  for (let i = 0; i < 44; i++) {
    const mid = (lo + hi) / 2;
    if (evalAt(mid) < targetNet) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const ratePct = round2((lo + hi) / 2);
  return {
    status: 'found',
    ratePct,
    deltaFromInitialPct: round2(ratePct - baseRatePct),
  };
}

/**
 * 繰上返済（期間短縮型） vs 新NISA非課税運用の同額キャッシュフロー比較
 */
export function comparePrepayVsNisa(params = {}) {
  const baseSchedule = params.baseSchedule;
  const prepaySchedule = params.prepaySchedule;
  const nisaReturnPct = clamp(params.nisaReturnPct ?? 5.0, 0, 15);
  const policy = params.policy ?? baseSchedule.policy;
  const prepayStartYear = Math.round(clamp(params.prepayStartYear ?? 5, 1, baseSchedule.years));
  const totalMonths = baseSchedule.totalMonths;
  const monthlyRate = nisaReturnPct / 100 / 12;

  const interestSavedYen = Math.max(0, baseSchedule.totalInterestYen - prepaySchedule.totalInterestYen);
  const taxCreditLostYen = Math.max(0, baseSchedule.totalTaxCreditYen - prepaySchedule.totalTaxCreditYen);
  const prepayNetBenefitYen = interestSavedYen - taxCreditLostYen;
  const monthsSaved = Math.max(0, baseSchedule.payoffMonths - prepaySchedule.payoffMonths);

  let totalContributed = 0;
  let nisaPrincipalUsed = 0;
  let nisaFinalGross = 0;
  let taxableFinalAfterTax = 0;
  let nisaOverflowUsed = false;

  for (const cf of prepaySchedule.prepayCashflows) {
    const amt = Math.max(0, cf.amountYen);
    if (amt <= 0) continue;
    const monthsGrow = Math.max(0, totalMonths - cf.month);
    const growthFactor = monthlyRate > 0 ? Math.pow(1 + monthlyRate, monthsGrow) : 1;

    const nisaPart = Math.min(amt, Math.max(0, NISA_LIFETIME_CAP_YEN - nisaPrincipalUsed));
    const taxablePart = amt - nisaPart;

    nisaPrincipalUsed += nisaPart;
    totalContributed += amt;
    nisaFinalGross += nisaPart * growthFactor;

    if (taxablePart > 0) {
      nisaOverflowUsed = true;
      const taxableFv = taxablePart * growthFactor;
      const taxableGain = Math.max(0, taxableFv - taxablePart);
      taxableFinalAfterTax += taxableFv - taxableGain * TAXABLE_GAIN_TAX_RATE;
    }
  }

  const nisaFinalValueAfterTaxYen = Math.round(nisaFinalGross + taxableFinalAfterTax);
  const totalContributedYen = Math.round(totalContributed);
  const nisaNetBenefitYen = nisaFinalValueAfterTaxYen - totalContributedYen;
  const netAdvantageYen = nisaNetBenefitYen - prepayNetBenefitYen;

  let winner = 'tie';
  if (Math.abs(netAdvantageYen) >= 1000) {
    winner = netAdvantageYen > 0 ? 'nisa' : 'prepay';
  }

  const variableRateAtPrepayStartPct = round2(params.variableRateAtPrepayStartPct ?? baseSchedule.baseRatePct);
  const creditRatePct = round2(policy.rate * 100);
  const isReverseSpreadDuringCredit =
    policy.years > 0 &&
    prepayStartYear <= policy.years &&
    variableRateAtPrepayStartPct < creditRatePct;

  return {
    totalContributedYen,
    nisaReturnPct: round1(nisaReturnPct),
    prepayStartYear,
    horizonYears: baseSchedule.years,
    interestSavedYen,
    taxCreditLostYen,
    prepayNetBenefitYen,
    monthsSaved,
    nisaFinalValueAfterTaxYen,
    nisaNetBenefitYen,
    nisaOverflowUsed,
    netAdvantageYen,
    winner,
    variableRateAtPrepayStartPct,
    creditRatePct,
    isReverseSpreadDuringCredit,
  };
}

/**
 * 手取りベースの返済負担率評価（Tool #3 の手取りロジック再利用）
 */
export function evaluateRepaymentBurden(params = {}) {
  const annualIncomeYen = Math.max(0, Math.round(Number(params.annualIncomeYen ?? 0) || 0));
  const initialMonthlyPaymentYen = Math.max(0, Number(params.initialMonthlyPaymentYen ?? 0));
  const maxMonthlyPaymentYen = Math.max(0, Number(params.maxMonthlyPaymentYen ?? 0));

  if (annualIncomeYen <= 0) {
    return {
      annualIncomeYen: 0,
      takeHomeMonthlyYen: 0,
      initialRatioPct: 0,
      maxRatioPct: 0,
      tier: 'unknown',
      label: '年収未入力',
      badgeClass: 'summary-badge-info',
    };
  }

  const th = calculateTakehomeCore({ annualIncomeYen, ageGroup: 'under_40' });
  const takeHomeMonthlyYen = th.takeHomeMonthlyYen;
  const initialRatioPct = takeHomeMonthlyYen > 0 ? round1((initialMonthlyPaymentYen / takeHomeMonthlyYen) * 100) : 0;
  const maxRatioPct = takeHomeMonthlyYen > 0 ? round1((maxMonthlyPaymentYen / takeHomeMonthlyYen) * 100) : 0;

  let tier = 'comfortable';
  let label = 'ゆとり水準（20%以下）';
  let badgeClass = 'summary-badge-good';
  if (maxRatioPct > 30) {
    tier = 'caution';
    label = '注意水準（30%超）';
    badgeClass = 'mc-badge-caution';
  } else if (maxRatioPct > 25) {
    tier = 'tight';
    label = 'やや高め（25〜30%）';
    badgeClass = 'summary-badge-check';
  } else if (maxRatioPct > 20) {
    tier = 'standard';
    label = '標準水準（20〜25%）';
    badgeClass = 'summary-badge-good';
  }

  return {
    annualIncomeYen,
    takeHomeMonthlyYen,
    initialRatioPct,
    maxRatioPct,
    tier,
    label,
    badgeClass,
  };
}

/**
 * 住宅ローン総合比較シミュレーション
 */
export function simulateMortgageCompare(input = {}) {
  const principalYen = Math.max(0, Math.round(Number(input.principalYen ?? MORTGAGE_DEFAULTS.principalMan * 10000) || 0));
  const years = Math.round(clamp(input.years ?? MORTGAGE_DEFAULTS.years, 1, 50));
  const variableRatePct = clamp(input.variableRatePct ?? MORTGAGE_DEFAULTS.variableRatePct, 0, 15);
  const fixedRatePct = clamp(input.fixedRatePct ?? MORTGAGE_DEFAULTS.fixedRatePct, 0, 15);
  const stressScenario = input.stressScenario ?? MORTGAGE_DEFAULTS.stressScenario;
  const housingCategory = input.housingCategory ?? MORTGAGE_DEFAULTS.housingCategory;
  const isChildHousehold = Boolean(input.isChildHousehold);
  const prepayLumpYen = Math.max(0, Math.round(Number(input.prepayLumpYen ?? MORTGAGE_DEFAULTS.prepayLumpMan * 10000) || 0));
  const prepayMonthlyYen = Math.max(0, Math.round(Number(input.prepayMonthlyYen ?? MORTGAGE_DEFAULTS.prepayMonthlyMan * 10000) || 0));
  const prepayStartYear = Math.round(clamp(input.prepayStartYear ?? MORTGAGE_DEFAULTS.prepayStartYear, 1, years));
  const nisaReturnPct = clamp(input.nisaReturnPct ?? MORTGAGE_DEFAULTS.nisaReturnPct, 0, 15);
  const annualIncomeYen = Math.max(0, Math.round(Number(input.annualIncomeYen ?? MORTGAGE_DEFAULTS.householdIncomeMan * 10000) || 0));

  const variable = simulateLoanSchedule({
    principalYen,
    years,
    baseRatePct: variableRatePct,
    scenario: stressScenario,
    housingCategory,
    isChildHousehold,
  });

  const fixed = simulateLoanSchedule({
    principalYen,
    years,
    baseRatePct: fixedRatePct,
    scenario: 'none',
    housingCategory,
    isChildHousehold,
  });

  const variablePrepay = simulateLoanSchedule({
    principalYen,
    years,
    baseRatePct: variableRatePct,
    scenario: stressScenario,
    housingCategory,
    isChildHousehold,
    prepayLumpYen,
    prepayMonthlyYen,
    prepayStartYear,
  });

  const breakeven = findBreakevenRateAfter5Years({
    principalYen,
    years,
    variableRatePct,
    fixedRatePct,
    housingCategory,
    isChildHousehold,
    fixedSchedule: fixed,
  });

  const variableRateAtPrepayStartPct = getVariableRateAtMonth(
    variableRatePct,
    Math.min(years * 12, prepayStartYear * 12),
    stressScenario
  );

  const prepayVsNisa = comparePrepayVsNisa({
    baseSchedule: variable,
    prepaySchedule: variablePrepay,
    nisaReturnPct,
    policy: variable.policy,
    variableRateAtPrepayStartPct,
    prepayStartYear,
    totalMonths: variable.totalMonths,
  });

  const netDiffFixedMinusVarYen = fixed.netTotalCostYen - variable.netTotalCostYen;
  const cheaperType =
    Math.abs(netDiffFixedMinusVarYen) < 1000
      ? 'tie'
      : netDiffFixedMinusVarYen > 0
        ? 'variable'
        : 'fixed';

  const burden = evaluateRepaymentBurden({
    annualIncomeYen,
    initialMonthlyPaymentYen: variable.initialMonthlyPaymentYen,
    maxMonthlyPaymentYen: variable.maxMonthlyPaymentYen,
  });

  return {
    principalYen,
    years,
    variableRatePct: round2(variableRatePct),
    fixedRatePct: round2(fixedRatePct),
    stressScenario,
    housingCategory: variable.policy.id,
    isChildHousehold,
    policy: variable.policy,
    variable,
    fixed,
    netDiffFixedMinusVarYen,
    cheaperType,
    breakeven,
    prepayVsNisa,
    burden,
  };
}
