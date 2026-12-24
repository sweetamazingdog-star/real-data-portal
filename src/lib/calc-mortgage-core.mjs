import { taxRules, formatMan, formatYen } from './calc-disposable-core.mjs';
import { calculateTakehomeCore, QUICK_TABLE_INCOMES_MAN } from './calc-takehome-core.mjs';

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

export const MORTGAGE_LOAN_PAGES_MAN = [
  2000, 2500, 3000, 3500, 4000, 4500, 5000, 5500, 6000, 7000, 8000,
];

function nearestQuickIncomeMan(targetMan) {
  let best = QUICK_TABLE_INCOMES_MAN[0];
  let bestDiff = Math.abs(best - targetMan);
  for (const m of QUICK_TABLE_INCOMES_MAN) {
    const d = Math.abs(m - targetMan);
    if (d < bestDiff) {
      best = m;
      bestDiff = d;
    }
  }
  return best;
}

function buildMortgageBandAnalysis(loanMan, ctx) {
  const {
    amountLabel,
    baseCompare,
    varFlat,
    maxTaxCredit,
    incomeGuide,
    rateStressComparison,
    prepayVsNisaComparison,
  } = ctx;
  const stressPlus1 = rateStressComparison.find((r) => r.deltaPct === 1.0);
  const stressPlus2 = rateStressComparison.find((r) => r.deltaPct === 2.0);
  const pv = prepayVsNisaComparison.prepayVsNisa;
  const diffFixedMinusVarFlat = baseCompare.fixed.totalPaymentYen - varFlat.totalPaymentYen;

  if (loanMan <= 3000) {
    return {
      zoneLabel: '地方・中古・リノベ層ゾーン',
      heading: `借入額${amountLabel}万円の返済・控除ポイント（地方・中古・リノベ検討層）`,
      points: [
        {
          title: `手取り負担を抑えやすい返済水準（固定基準の目安年収 ${incomeGuide.incomeAt25Man.toLocaleString('ja-JP')}万〜${incomeGuide.incomeAt20Man.toLocaleString('ja-JP')}万円）`,
          detail: `35年・元利均等での月々返済額は変動0.60%で${formatYen(varFlat.initialMonthlyPaymentYen)}、全期間固定1.90%でも${formatYen(baseCompare.fixed.initialMonthlyPaymentYen)}です。金利上昇余力を見込んだ固定基準でも、返済負担率25%以内の目安年収は${incomeGuide.incomeAt25Man.toLocaleString('ja-JP')}万円、ゆとり水準（20%）は${incomeGuide.incomeAt20Man.toLocaleString('ja-JP')}万円となります。`,
          accent: 'primary',
        },
        {
          title: '令和8年改正・中古省エネ13年控除の対象確認',
          detail: `中古住宅でも省エネ基準適合なら一般2,000万円・子育て等3,000万円（13年）まで控除対象が拡充されています。借入額${amountLabel}万円で中古省エネ（一般）を適用した場合の13年控除累計目安は${formatMan(maxTaxCredit.usedEnergyGeneralYen)}、新築長期優良（子育て最大）なら${formatMan(maxTaxCredit.newLongChildYen)}です。`,
          accent: 'secondary',
        },
        {
          title: `金利上昇+1.0%〜+2.0%でも増加額を把握しやすい`,
          detail: `変動金利0.60%から+1.0%（1.60%）上昇すると月+${formatYen(stressPlus1.monthlyDiffYen)}、+2.0%（2.60%）上昇すると月+${formatYen(stressPlus2.monthlyDiffYen)}の増加目安です。現行固定1.90%との35年総返済額差（上昇なし時）は${formatMan(diffFixedMinusVarFlat)}となります。`,
          accent: 'primary',
        },
        {
          title: `余剰資金（一括${prepayVsNisaComparison.prepayLumpMan}万＋月${prepayVsNisaComparison.prepayMonthlyMan}万）の比較目安`,
          detail: `5年目以降の繰上返済による利息軽減は${formatMan(pv.interestSavedYen)}（控除減少${formatMan(pv.taxCreditLostYen)}差引後の純メリット${formatMan(pv.prepayNetBenefitYen)}）。同額を新NISA（想定年率${pv.nisaReturnPct.toFixed(1)}%）で運用した場合は利益目安${formatMan(pv.nisaNetBenefitYen)}となり、手元流動性とリスク許容度を踏まえた検討が目安になります。`,
          accent: 'secondary',
        },
      ],
    };
  }

  if (loanMan <= 4500) {
    const gapFrom4500 = 4500 - loanMan;
    const boundaryText =
      gapFrom4500 === 0
        ? `借入額${amountLabel}万円は新築長期優良（一般世帯）の控除上限4,500万円ちょうどに位置します。`
        : `借入額${amountLabel}万円は新築長期優良（一般世帯）上限4,500万円の範囲内に収まり、ZEH水準（一般3,500万円・子育て4,500万円）との差を確認しておきたい帯域です。`;
    return {
      zoneLabel: '一次取得ボリュームゾーン',
      heading: `借入額${amountLabel}万円の返済・控除ポイント（一次取得ボリュームゾーン）`,
      points: [
        {
          title: `新築長期優良4,500万円上限との境界確認`,
          detail: `${boundaryText} 住宅区分・世帯区分別の13年控除累計目安は、新築長期優良（子育て最大）で${formatMan(maxTaxCredit.newLongChildYen)}、新築ZEH（一般）で${formatMan(baseCompare.variable.totalTaxCreditYen)}、中古省エネ（一般）で${formatMan(maxTaxCredit.usedEnergyGeneralYen)}です。`,
          accent: 'primary',
        },
        {
          title: `変動 vs 固定の総額差${formatMan(diffFixedMinusVarFlat)}と分岐金利`,
          detail: `35年・上昇なし時の総返済額は変動0.60%が${formatMan(varFlat.totalPaymentYen)}、固定1.90%が${formatMan(baseCompare.fixed.totalPaymentYen)}です。5年後以降に変動金利が${baseCompare.breakeven.ratePct.toFixed(2)}%超へ上昇すると、実質負担総額で固定金利を上回る計算になります。`,
          accent: 'secondary',
        },
        {
          title: `金利上昇+1.0%で月+${formatYen(stressPlus1.monthlyDiffYen)}／+2.0%で月+${formatYen(stressPlus2.monthlyDiffYen)}`,
          detail: `初期月額は変動${formatYen(varFlat.initialMonthlyPaymentYen)}・固定${formatYen(baseCompare.fixed.initialMonthlyPaymentYen)}。教育費や車の買替え時期と金利上昇が重なる可能性があるため、固定基準の目安世帯年収（25%水準：${incomeGuide.incomeAt25Man.toLocaleString('ja-JP')}万円／20%水準：${incomeGuide.incomeAt20Man.toLocaleString('ja-JP')}万円）と手取り余力を照合しておくと安心です。`,
          accent: 'primary',
        },
        {
          title: `控除期間中の逆ザヤ確認（繰上返済 vs 新NISA）`,
          detail: `一括${prepayVsNisaComparison.prepayLumpMan}万円＋月${prepayVsNisaComparison.prepayMonthlyMan}万円を5年目から繰上返済すると純メリット${formatMan(pv.prepayNetBenefitYen)}（期間短縮${Math.floor(pv.monthsSaved / 12)}年${pv.monthsSaved % 12}ヶ月）。一方、新NISA年率${pv.nisaReturnPct.toFixed(1)}%試算の利益目安は${formatMan(pv.nisaNetBenefitYen)}です。低金利の控除期間中は逆ザヤに留意が必要です。`,
          accent: 'secondary',
        },
      ],
    };
  }

  const overChildCap = Math.max(0, loanMan - 5000);
  const capNote =
    overChildCap > 0
      ? `子育て・若者夫婦世帯の上限5,000万円を${overChildCap.toLocaleString('ja-JP')}万円超える残高は控除計算の対象外となります。`
      : `子育て・若者夫婦世帯の新築長期優良上限（5,000万円）にちょうど収まり、上限枠をフル活用できる水準です。`;
  return {
    zoneLabel: '都市部・ペアローン検討ゾーン',
    heading: `借入額${amountLabel}万円の返済・控除ポイント（都市部・ペアローン検討層）`,
    points: [
      {
        title: `子育て世帯上限5,000万円との差と控除の考え方`,
        detail: `${capNote} 単独ローン時の13年控除累計目安は新築長期優良（子育て最大）で${formatMan(maxTaxCredit.newLongChildYen)}、一般世帯（上限4,500万円）で${formatMan(maxTaxCredit.newLongGeneralYen)}です。共働きペアローン時は各自の年末残高・税額に応じて控除額を個別に確認する考え方もあります。`,
        accent: 'primary',
      },
      {
        title: `借入額が大きいため金利+1.0%〜+2.0%の影響幅が拡大`,
        detail: `変動0.60%・35年の初期月額${formatYen(varFlat.initialMonthlyPaymentYen)}に対し、+1.0%上昇時は月+${formatYen(stressPlus1.monthlyDiffYen)}（年+${formatYen(stressPlus1.annualDiffYen)}）、+2.0%上昇時は月+${formatYen(stressPlus2.monthlyDiffYen)}（年+${formatYen(stressPlus2.annualDiffYen)}）の増加目安となります。`,
        accent: 'secondary',
      },
      {
        title: `固定基準の目安世帯年収は${incomeGuide.incomeAt25Man.toLocaleString('ja-JP')}万〜${incomeGuide.incomeAt20Man.toLocaleString('ja-JP')}万円`,
        detail: `固定1.90%（月${formatYen(baseCompare.fixed.initialMonthlyPaymentYen)}）を返済負担率25%以内で収める目安世帯年収は${incomeGuide.incomeAt25Man.toLocaleString('ja-JP')}万円、20%ゆとり水準は${incomeGuide.incomeAt20Man.toLocaleString('ja-JP')}万円です。育児・介護・収入変動を見込んだ単独返済余力や生活防衛資金の確保もあわせて確認しておきましょう。`,
        accent: 'primary',
      },
      {
        title: `余剰資金（一括${prepayVsNisaComparison.prepayLumpMan}万＋月${prepayVsNisaComparison.prepayMonthlyMan}万）と流動性の両立`,
        detail: `5年目からの繰上返済純メリットは${formatMan(pv.prepayNetBenefitYen)}（利息軽減${formatMan(pv.interestSavedYen)}・短縮${Math.floor(pv.monthsSaved / 12)}年${pv.monthsSaved % 12}ヶ月）、同額の新NISA年率${pv.nisaReturnPct.toFixed(1)}%試算の利益目安は${formatMan(pv.nisaNetBenefitYen)}です。団信保障や手元資金の厚みを維持しながら配分を検討するのが目安です。`,
        accent: 'secondary',
      },
    ],
  };
}

/**
 * 住宅ローン借入額別 専用ページ（2,000万〜8,000万円・11本）の静的生成データを動的算出
 * @param {number} loanMan
 */
export function buildMortgageLoanPageData(loanMan) {
  const man = Math.round(Number(loanMan) || 4000);
  const amountLabel = man.toLocaleString('ja-JP');
  const principalYen = man * 10000;
  const idx = MORTGAGE_LOAN_PAGES_MAN.indexOf(man);
  const prevLoanMan = idx > 0 ? MORTGAGE_LOAN_PAGES_MAN[idx - 1] : null;
  const nextLoanMan = idx >= 0 && idx < MORTGAGE_LOAN_PAGES_MAN.length - 1 ? MORTGAGE_LOAN_PAGES_MAN[idx + 1] : null;

  const baseVarRate = MORTGAGE_DEFAULTS.variableRatePct;
  const baseFixRate = MORTGAGE_DEFAULTS.fixedRatePct;

  const baseCompare = simulateMortgageCompare({
    principalYen,
    years: 35,
    variableRatePct: baseVarRate,
    fixedRatePct: baseFixRate,
    stressScenario: MORTGAGE_DEFAULTS.stressScenario,
    housingCategory: MORTGAGE_DEFAULTS.housingCategory,
    isChildHousehold: false,
    prepayLumpYen: MORTGAGE_DEFAULTS.prepayLumpMan * 10000,
    prepayMonthlyYen: MORTGAGE_DEFAULTS.prepayMonthlyMan * 10000,
    prepayStartYear: MORTGAGE_DEFAULTS.prepayStartYear,
    nisaReturnPct: MORTGAGE_DEFAULTS.nisaReturnPct,
    annualIncomeYen: MORTGAGE_DEFAULTS.householdIncomeMan * 10000,
  });

  const varFlat = simulateLoanSchedule({
    principalYen,
    years: 35,
    baseRatePct: baseVarRate,
    scenario: 'none',
    housingCategory: MORTGAGE_DEFAULTS.housingCategory,
    isChildHousehold: false,
  });

  const newLongChild = simulateLoanSchedule({
    principalYen,
    years: 35,
    baseRatePct: baseVarRate,
    scenario: 'none',
    housingCategory: 'new_long_term',
    isChildHousehold: true,
  });
  const newLongGeneral = simulateLoanSchedule({
    principalYen,
    years: 35,
    baseRatePct: baseVarRate,
    scenario: 'none',
    housingCategory: 'new_long_term',
    isChildHousehold: false,
  });
  const usedEnergyGeneral = simulateLoanSchedule({
    principalYen,
    years: 35,
    baseRatePct: baseVarRate,
    scenario: 'none',
    housingCategory: 'used_energy',
    isChildHousehold: false,
  });

  const maxTaxCredit = {
    newLongChildYen: newLongChild.totalTaxCreditYen,
    newLongGeneralYen: newLongGeneral.totalTaxCreditYen,
    usedEnergyGeneralYen: usedEnergyGeneral.totalTaxCreditYen,
  };

  // 目安世帯年収（固定1.90%・35年ベースで金利上昇余力込み）
  const fixedAnnualYen = baseCompare.fixed.initialMonthlyPaymentYen * 12;
  const varAnnualYen = varFlat.initialMonthlyPaymentYen * 12;
  const incomeAt25Man = Math.ceil(fixedAnnualYen / 0.25 / 100000) * 10;
  const incomeAt20Man = Math.ceil(fixedAnnualYen / 0.20 / 100000) * 10;
  const varIncomeAt25Man = Math.ceil(varAnnualYen / 0.25 / 100000) * 10;
  const varIncomeAt20Man = Math.ceil(varAnnualYen / 0.20 / 100000) * 10;

  const linkMap = new Map();
  const addLink = (targetMan, roleLabel) => {
    const snapped = nearestQuickIncomeMan(targetMan);
    if (!linkMap.has(snapped)) {
      linkMap.set(snapped, {
        incomeMan: snapped,
        label: snapped.toLocaleString('ja-JP'),
        href: `/tools/takehome-tax/income-${snapped}/`,
        roleLabel,
      });
    }
  };
  addLink(incomeAt25Man, '標準目安（25%水準）付近');
  addLink(incomeAt20Man, 'ゆとり目安（20%水準）付近');
  if (linkMap.size < 2) {
    const idxInc = QUICK_TABLE_INCOMES_MAN.indexOf(Array.from(linkMap.keys())[0]);
    if (idxInc > 0) addLink(QUICK_TABLE_INCOMES_MAN[idxInc - 1], '低めシミュレーション');
    else if (idxInc < QUICK_TABLE_INCOMES_MAN.length - 1) addLink(QUICK_TABLE_INCOMES_MAN[idxInc + 1], '高めシミュレーション');
  }
  const linkedIncomes = Array.from(linkMap.values()).sort((a, b) => a.incomeMan - b.incomeMan);

  const incomeGuide = {
    incomeAt25Man,
    incomeAt20Man,
    varIncomeAt25Man,
    varIncomeAt20Man,
    linkedIncomes,
    primaryIncomeMan: linkedIncomes[0].incomeMan,
  };

  // 1) 返済期間別比較（25 / 30 / 35年）
  const termComparison = [25, 30, 35].map((years) => {
    const v = simulateLoanSchedule({ principalYen, years, baseRatePct: baseVarRate, scenario: 'none', housingCategory: 'none' });
    const f = simulateLoanSchedule({ principalYen, years, baseRatePct: baseFixRate, scenario: 'none', housingCategory: 'none' });
    return {
      years,
      varMonthlyYen: v.initialMonthlyPaymentYen,
      varInterestYen: v.totalInterestYen,
      varTotalYen: v.totalPaymentYen,
      fixMonthlyYen: f.initialMonthlyPaymentYen,
      fixInterestYen: f.totalInterestYen,
      fixTotalYen: f.totalPaymentYen,
    };
  });

  // 2) 金利上昇ストレステスト比較（現行 / +0.5 / +1.0 / +1.5 / +2.0%）
  const rateStressComparison = [0, 0.5, 1.0, 1.5, 2.0].map((deltaPct) => {
    const ratePct = round2(baseVarRate + deltaPct);
    const s = simulateLoanSchedule({ principalYen, years: 35, baseRatePct: ratePct, scenario: 'none', housingCategory: 'none' });
    const monthlyDiffYen = s.initialMonthlyPaymentYen - varFlat.initialMonthlyPaymentYen;
    return {
      deltaPct,
      label: deltaPct === 0 ? `現行（${ratePct.toFixed(2)}%）` : `+${deltaPct.toFixed(1)}%（${ratePct.toFixed(2)}%）`,
      ratePct,
      monthlyPaymentYen: s.initialMonthlyPaymentYen,
      monthlyDiffYen,
      annualDiffYen: monthlyDiffYen * 12,
      totalInterestYen: s.totalInterestYen,
      totalPaymentYen: s.totalPaymentYen,
    };
  });

  // 3) 繰上返済 vs 新NISA運用比較（借入額に応じた現実的な余剰資金設定）
  const prepayLumpMan = Math.round(Math.min(500, Math.max(200, man * 0.08)) / 50) * 50;
  const prepayMonthlyMan = man >= 5000 ? 5 : man >= 3500 ? 3 : 2;
  const prepaySim = simulateMortgageCompare({
    principalYen,
    years: 35,
    variableRatePct: baseVarRate,
    fixedRatePct: baseFixRate,
    stressScenario: 'gradual',
    housingCategory: MORTGAGE_DEFAULTS.housingCategory,
    isChildHousehold: man >= 5000,
    prepayLumpYen: prepayLumpMan * 10000,
    prepayMonthlyYen: prepayMonthlyMan * 10000,
    prepayStartYear: 5,
    nisaReturnPct: 5.0,
    annualIncomeYen: incomeAt25Man * 10000,
  });
  const prepayVsNisaComparison = {
    prepayLumpMan,
    prepayMonthlyMan,
    prepayStartYear: 5,
    prepayVsNisa: prepaySim.prepayVsNisa,
  };

  const bandAnalysis = buildMortgageBandAnalysis(man, {
    amountLabel,
    baseCompare,
    varFlat,
    maxTaxCredit,
    incomeGuide,
    rateStressComparison,
    prepayVsNisaComparison,
  });

  const stressPlus1 = rateStressComparison.find((r) => r.deltaPct === 1.0);
  const stressPlus2 = rateStressComparison.find((r) => r.deltaPct === 2.0);
  const faqs = [
    {
      q: `住宅ローン${amountLabel}万円（35年返済）の月々返済額はいくらですか？`,
      a: `35年・元利均等返済の試算目安では、変動金利${baseVarRate.toFixed(2)}%（初期）で月${formatYen(varFlat.initialMonthlyPaymentYen)}（上昇なし時の総返済額${formatMan(varFlat.totalPaymentYen)}）、全期間固定金利${baseFixRate.toFixed(2)}%で月${formatYen(baseCompare.fixed.initialMonthlyPaymentYen)}（総返済額${formatMan(baseCompare.fixed.totalPaymentYen)}）となります。変動金利が段階上昇（5年後+0.5%・10年後+1.0%）するケースの最大月額目安は${formatYen(baseCompare.variable.maxMonthlyPaymentYen)}です。`,
    },
    {
      q: `住宅ローン${amountLabel}万円を組む目安世帯年収はいくらですか？`,
      a: `金利上昇余力を見込んだ全期間固定${baseFixRate.toFixed(2)}%（35年）基準では、返済負担率25%以内で約${incomeAt25Man.toLocaleString('ja-JP')}万円、ゆとり水準の20%以内で約${incomeAt20Man.toLocaleString('ja-JP')}万円が一般的な試算目安です（初期変動${baseVarRate.toFixed(2)}%基準では25%水準で約${varIncomeAt25Man.toLocaleString('ja-JP')}万円）。※実際の融資審査基準は金融機関ごとに異なり、借入可否を保証するものではありません。`,
    },
    {
      q: `住宅ローン${amountLabel}万円で変動金利が+1.0%〜+2.0%上がると月々いくら増えますか？`,
      a: `初期変動${baseVarRate.toFixed(2)}%（月${formatYen(varFlat.initialMonthlyPaymentYen)}）から+1.0%（${stressPlus1.ratePct.toFixed(2)}%）上昇した場合は月+${formatYen(stressPlus1.monthlyDiffYen)}（年+${formatYen(stressPlus1.annualDiffYen)}）、+2.0%（${stressPlus2.ratePct.toFixed(2)}%）上昇した場合は月+${formatYen(stressPlus2.monthlyDiffYen)}（年+${formatYen(stressPlus2.annualDiffYen)}）の増加目安です（35年返済ベース）。`,
    },
    {
      q: `住宅ローン${amountLabel}万円の令和8年改正 住宅ローン減税は最大いくら戻りますか？`,
      a: `控除率0.7%・住民税控除上限97,500円/年・13年間の標準試算では、新築長期優良（子育て・若者夫婦世帯上限5,000万円）で累計最大目安${formatMan(maxTaxCredit.newLongChildYen)}、同・一般世帯（上限4,500万円）で${formatMan(maxTaxCredit.newLongGeneralYen)}、中古省エネ適合（一般上限2,000万円）で${formatMan(maxTaxCredit.usedEnergyGeneralYen)}です。実際の控除額は年末残高や所得税・住民税額により変動します。`,
    },
  ];

  return {
    loanMan: man,
    amountLabel,
    prevLoanMan,
    nextLoanMan,
    baseVarRate,
    baseFixRate,
    baseCompare,
    varFlat,
    maxTaxCredit,
    incomeGuide,
    termComparison,
    rateStressComparison,
    prepayVsNisaComparison,
    bandAnalysis,
    faqs,
  };
}
