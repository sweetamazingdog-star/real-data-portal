import { taxRules, formatMan, formatYen, calcIncomeTax } from './calc-disposable-core.mjs';
import { calculateTakehome, FAMILY_PRESETS } from './calc-takehome-core.mjs';
import { simulateRetirementDrawdown } from './calc-retirement-core.mjs';
import { simulateLoanSchedule, MORTGAGE_RULES } from './calc-mortgage-core.mjs';

export { taxRules, formatMan, formatYen, FAMILY_PRESETS, MORTGAGE_RULES };

const NISA_LIFETIME_CAP_YEN = taxRules.nisa.lifetime_limit_yen;
const CAPITAL_GAINS_TAX_RATE = taxRules.nisa.capital_gains_tax_rate;
const MAX_IDECO_MONTHLY_YEN = taxRules.ideco.monthly_caps_2027.category1.monthly_yen;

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
  const rawIdecoMonthlyYen = Math.max(0, Math.round(Number(input.idecoMonthlyYen ?? LIFEPLAN_DEFAULTS.idecoMonthlyYen) || 0));
  const idecoMonthlyYen = currentAge < 65 ? Math.min(rawIdecoMonthlyYen, MAX_IDECO_MONTHLY_YEN) : 0;

  const currentAssetsYen = Math.max(0, Math.round(Number(input.currentAssetsYen ?? LIFEPLAN_DEFAULTS.currentAssetsMan * 10000) || 0));
  const basicLivingMonthlyYen = Math.max(0, Math.round(Number(input.basicLivingMonthlyYen ?? LIFEPLAN_DEFAULTS.basicLivingMonthlyMan * 10000) || 0));
  const pensionMonthly65Yen = Math.max(0, Math.round(Number(input.pensionMonthly65Yen ?? LIFEPLAN_DEFAULTS.pensionMonthly65Man * 10000) || 0));
  const retirementLivingMonthlyYen = Math.max(0, Math.round(Number(input.retirementLivingMonthlyYen ?? LIFEPLAN_DEFAULTS.retirementLivingMonthlyMan * 10000) || 0));

  const activeReturnPct = clamp(input.activeReturnPct ?? LIFEPLAN_DEFAULTS.activeReturnPct, 0, 12);
  const retirementReturnPct = clamp(input.retirementReturnPct ?? LIFEPLAN_DEFAULTS.retirementReturnPct, 0, 10);
  const inflationPct = clamp(input.inflationPct ?? LIFEPLAN_DEFAULTS.inflationPct, 0, 5);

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
  const monthlyInvestYen = nisaMonthlyYen + idecoMonthlyYen;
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

  let nisaBal = currentAssetsYen;
  let nisaPrincipalUsed = 0;
  let taxableBal = 0;
  let taxablePrincipal = 0;
  let idecoBal = 0;

  const timeline = [];
  let assetsAt65GrossYen = currentAssetsYen;
  let idecoExitTaxEstimateYen = 0;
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
      for (let m = 1; m <= 12; m++) {
        // 既存残高・新規拠出の成長
        nisaBal *= 1 + monthlyRate;
        taxableBal *= 1 + monthlyRate;
        idecoBal *= 1 + monthlyRate;

        if (nisaMonthlyYen > 0) {
          const nisaPart = Math.min(nisaMonthlyYen, Math.max(0, NISA_LIFETIME_CAP_YEN - nisaPrincipalUsed));
          const taxablePart = nisaMonthlyYen - nisaPart;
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

      const age = currentAge + y;
      const taxableGain = Math.max(0, taxableBal - taxablePrincipal);
      const taxableNet = taxableBal - taxableGain * CAPITAL_GAINS_TAX_RATE;
      const grossTotal = nisaBal + taxableNet + idecoBal;

      if (age === 65) {
        idecoExitTaxEstimateYen = estimateIdecoLumpTax(idecoBal, workingYears);
        assetsAt65GrossYen = Math.round(grossTotal);
        assetsAt65NetYen = Math.max(0, Math.round(grossTotal - idecoExitTaxEstimateYen));
        loanBalanceAt65Yen = getLoanBalanceAtAge(65);
        timeline.push({
          age: 65,
          phase: 'retirement',
          financialAssetsYen: assetsAt65NetYen,
          loanBalanceYen: loanBalanceAt65Yen,
          netWorthYen: assetsAt65NetYen - loanBalanceAt65Yen,
        });
      } else {
        const loanBal = getLoanBalanceAtAge(age);
        const finAssets = Math.round(grossTotal);
        timeline.push({
          age,
          phase: 'working',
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

  // 4. 老後期取り崩しシミュレーション（65歳〜100歳、Tool #4 再利用）
  const retirement = simulateRetirementDrawdown({
    initialAssetsYen: assetsAt65NetYen,
    monthlyLivingCostYen: retirementLivingMonthlyYen,
    baseMonthlyPension65Yen: pensionMonthly65Yen,
    pensionStartAge: 65,
    expectedReturnPct: retirementReturnPct,
    inflationPct,
    swrPct: 4.0,
    accountType: 'nisa',
    hasSpouse: fam.hasSpouseDeduction,
  });

  if (currentAge >= 65) {
    // すでに65歳以上なら現在年齢から100歳までシームレスに並べる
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
        timeline.push({
          age: pt.age,
          phase: 'retirement',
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
        timeline.push({
          age: pt.age,
          phase: 'retirement',
          financialAssetsYen: pt.balanceYen,
          loanBalanceYen: loanBal,
          netWorthYen: pt.balanceYen - loanBal,
        });
      }
    }
  }

  // 5. 家計バランス総合ランク（S / A / B / C）＆ 優先アクションTOP3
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
  let gradeLabel = '概ね良好（微調整余地あり）';
  if (score >= 85) {
    grade = 'S';
    gradeLabel = '極めて健全（100歳まで安心圏）';
  } else if (score >= 70) {
    grade = 'A';
    gradeLabel = '良好（一部最適化でさらに安心）';
  } else if (score >= 50) {
    grade = 'B';
    gradeLabel = '標準（優先項目の確認推奨）';
  } else {
    grade = 'C';
    gradeLabel = '要見直し（早めの対策を検討）';
  }

  const actions = [];

  if (monthlyFreeCashflowYen < 0) {
    const gap = Math.abs(monthlyFreeCashflowYen);
    actions.push({
      id: 'cashflow_deficit',
      severity: 'high',
      title: '毎月の家計・積立バランスが赤字試算です',
      detail: `住居費・基本生活費・積立投資の合計が手取りを月 ${formatYen(gap)} 上回っています。固定費見直しまたは積立ペースの調整を検討できます。`,
      impactLabel: `毎月 -${formatYen(gap)} 超過`,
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
      title: `老後資産が ${retirement.patternA.depletionAge}歳で枯渇目安です`,
      detail: `100歳まで維持できる予算上限は月 ${formatMan(retirement.safeMonthlyBudget100Yen)}（現在設定比 -${formatMan(monthlyShortfall)}/月）。現役期の積立増額や年金繰下げ（70歳等）の比較が有効です。`,
      impactLabel: `${retirement.patternA.depletionAge}歳枯渇目安`,
      href: `/tools/retirement-drawdown/?assets=${Math.max(0, Math.round(assetsAt65NetYen / 10000))}`,
      linkLabel: '老後取り崩しを詳しく試算 →',
    });
  }

  if (currentAge < 60 && annualIncomeYen >= 3000000 && idecoMonthlyYen === 0) {
    const sampleSave = takehome.idecoComparison.idecoTaxSavingAnnualYen;
    actions.push({
      id: 'ideco_unused',
      severity: 'medium',
      title: 'iDeCo（掛金全額所得控除）が未活用です',
      detail: `月23,000円拠出するケースでは、所得税・住民税が年間約 ${formatYen(sampleSave)} 軽減される試算です（原則60歳まで引き出し不可・受取時課税ルールもあわせて確認）。`,
      impactLabel: `年間約 ${formatYen(sampleSave)} 軽減目安`,
      href: `/tools/nisa-ideco-exit/?income=${Math.round(annualIncomeYen / 10000)}&ideco=23000`,
      linkLabel: 'NISA・iDeCoで試算 →',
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
      title: '住宅ローン控除期間中は「逆ザヤ」に注意',
      detail: `適用金利（${round2(mortgageRatePct).toFixed(2)}%）が控除率（${round2(mortgage.policy.rate * 100).toFixed(2)}%）を下回っているため、控除期間中（${mortgage.policy.years}年間）は繰上返済より新NISA運用を優先比較する考え方が有効です。`,
      impactLabel: `控除0.70% ＞ 金利${round2(mortgageRatePct).toFixed(2)}%`,
      href: `/tools/mortgage-compare/?principal=${Math.round(mortgagePrincipalYen / 10000)}`,
      linkLabel: '繰上 vs NISA を比較 →',
    });
  }

  if (housingRatioPct > 30) {
    actions.push({
      id: 'high_housing_ratio',
      severity: 'medium',
      title: `住居費が手取りの ${housingRatioPct.toFixed(1)}%（30%超）です`,
      detail: '住居費は最も固定化しやすい支出です。借換え・固定費整理・物価や家賃水準の異なる自治体比較もあわせて確認すると余力改善余地を把握できます。',
      impactLabel: `住居費率 ${housingRatioPct.toFixed(1)}%`,
      href: '/',
      linkLabel: '100自治体比較を見る →',
    });
  }

  if (takehome.furusatoLimitYen >= 10000 && actions.length < 3) {
    actions.push({
      id: 'furusato_limit',
      severity: 'info',
      title: `ふるさと納税の活用余地：年間約 ${formatYen(takehome.furusatoLimitYen)}`,
      detail: '自己負担2,000円上限目安の枠内で返礼品を受け取ることができます（iDeCoや住宅ローン控除の併用で上限額は変動します）。',
      impactLabel: `上限目安 ${formatYen(takehome.furusatoLimitYen)}`,
      href: '/tools/takehome-tax/',
      linkLabel: '最新上限を確認 →',
    });
  }

  if (actions.length < 3) {
    actions.push({
      id: 'cost_check_fallback',
      severity: 'info',
      title: '保有ファンドの信託報酬・総経費率を定期点検',
      detail: '長期運用では年率0.5%以上のコスト差が65歳到達資産を大きく左右します。目論見書PDFの自動チェック（ブラウザ内完結）で現状水準を確認できます。',
      impactLabel: `想定運用年率 ${activeReturnPct.toFixed(1)}%`,
      href: '/tools/nisa-ideco-exit/',
      linkLabel: '目論見書PDFをチェック →',
    });
  }

  const priorityActions = actions.slice(0, 3);

  return {
    currentAge,
    familyKey,
    familyLabel: fam.label,
    housingMode,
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
    assetsAt65GrossYen,
    idecoExitTaxEstimateYen,
    assetsAt65NetYen,
    loanBalanceAt65Yen,
    netWorthAt65Yen: assetsAt65NetYen - loanBalanceAt65Yen,
    retirement,
    timeline,
    score,
    grade,
    gradeLabel,
    priorityActions,
  };
}
