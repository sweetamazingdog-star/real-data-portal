import type { SculptureConfig } from './data-sculpture-3d';

type OfferId = 'fp_consultation' | 'securities_account' | 'internet';

interface SculptureGlobal {
  update: (cfg: SculptureConfig) => void;
}

function getText(id: string): string {
  const el = document.getElementById(id);
  return el ? el.textContent?.trim() || '' : '';
}

function getNum(id: string, fallback: number): number {
  const el = document.getElementById(id) as HTMLInputElement | null;
  if (!el) return fallback;
  const v = Number(el.value);
  return Number.isFinite(v) ? v : fallback;
}

function setText(id: string, value: string): void {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function updateSculpture(cfg: SculptureConfig): void {
  const api = (window as unknown as { RdlSculpture?: SculptureGlobal }).RdlSculpture;
  if (api) api.update(cfg);
  else {
    // Still update HUD text immediately even before WebGL finishes lazy loading
    if (cfg.label) setText('sculptureHudLabel', cfg.label);
    if (cfg.sub) setText('sculptureHudSub', cfg.sub);
  }
}

/**
 * Reorders server-rendered official A8.net offer cards into the Best Match slot
 * WITHOUT altering any official href, anchor text, rel, target, or tracking pixel.
 */
function promoteBestOffer(deck: HTMLElement, bestId: OfferId, badgeLeft: string, badgeRight: string): void {
  const bestHost = deck.querySelector<HTMLElement>('[data-best-slot]');
  const sideHost = deck.querySelector<HTMLElement>('[data-side-slot]');
  if (!bestHost || !sideHost) return;

  const cards = Array.from(deck.querySelectorAll<HTMLElement>('[data-offer-card]'));
  const targetCard = cards.find((c) => c.dataset.offerCard === bestId);
  if (!targetCard) return;

  setText('rdlDeckBestLeft', badgeLeft);
  setText('rdlDeckBestRight', badgeRight);

  if (targetCard.parentElement !== bestHost) {
    const prevBest = bestHost.querySelector<HTMLElement>('[data-offer-card]');
    if (prevBest) {
      prevBest.classList.remove('is-best-card');
      sideHost.prepend(prevBest);
    }
    targetCard.classList.add('is-best-card');
    bestHost.appendChild(targetCard);
  }
}

function syncHome(deck: HTMLElement): void {
  const bannerMain = getText('banner-main');
  const kpiA = getText('kpi-a-val');
  const kpiB = getText('kpi-b-val');
  if (bannerMain) {
    setText('rdlDeckTitle', `${bannerMain} — 住み替え前に家計全体で確認する`);
  }
  if (kpiA) setText('rdlDeckAnchorOld', `比較元：${kpiA}`);
  if (kpiB) setText('rdlDeckAnchorNew', `比較先：${kpiB}`);
  promoteBestOffer(deck, 'fp_consultation', 'この結果に最も合う見直し', '無料相談・FP');
}

function syncTakehome(deck: HTMLElement): void {
  const ideco = getNum('th-ideco-mo-yen', 0);
  const inc = getNum('th-income-man', 500);
  const takehome = getText('th-kpi-takehome') || '—';
  const idecoSave = getText('th-kpi-ideco-saving') || '0円';
  const sc = 0.88 + Math.min(0.28, Math.max(0, (inc - 300) / 1200) * 0.28);

  if (ideco <= 0) {
    setText('rdlDeckTitle', 'iDeCo 未活用：所得控除枠の活用で毎年の税負担軽減を確認する');
    setText('rdlDeckAnchorOld', `年間手取り：${takehome}`);
    setText('rdlDeckAnchorNew', `iDeCo節税：${idecoSave}`);
    promoteBestOffer(deck, 'securities_account', 'この結果に最も合う見直し', 'Best Match');
    updateSculpture({
      color: 0xf59e0b,
      emissive: 0xb45309,
      morphAmp: 0.22,
      spinSpeed: 0.65,
      scale: sc * 0.94,
      ringSpread: 0.86,
      label: '節税枠 未活用',
      sub: `年収${inc.toLocaleString('ja-JP')}万円・iDeCo活用で毎年の税負担を軽減できる余地あり`,
    });
  } else {
    setText(
      'rdlDeckTitle',
      `iDeCo 月${ideco.toLocaleString('ja-JP')}円 活用中：次は家計配分と貯蓄効率を無料点検する`,
    );
    setText('rdlDeckAnchorOld', `年間手取り：${takehome}`);
    setText('rdlDeckAnchorNew', `年間節税：${idecoSave}`);
    promoteBestOffer(deck, 'fp_consultation', 'この結果に最も合う見直し', 'FP 無料相談');
    updateSculpture({
      color: 0x34d399,
      emissive: 0x047857,
      morphAmp: 0.06,
      spinSpeed: 1.25,
      scale: sc * 1.05,
      ringSpread: 1.12,
      label: '節税最適化モード',
      sub: `年収${inc.toLocaleString('ja-JP')}万円・iDeCo月${ideco.toLocaleString('ja-JP')}円 活用中`,
    });
  }
}

function syncNisa(deck: HTMLElement): void {
  const modeBtn = document.querySelector<HTMLElement>('.account-mode-btn.active');
  const mode = modeBtn?.dataset.mode || 'both';
  const expBtn = document.querySelector<HTMLElement>('.exp-mode-btn.active');
  const exp = expBtn?.dataset.expMode || 'beginner';
  const idecoMo = exp === 'active' ? getNum('ni-ideco-mo-yen', 23000) : getNum('ni-beg-ideco-mo-yen', 23000);
  const nisaMo = exp === 'active' ? getNum('ni-nisa-mo-yen', 50000) : getNum('ni-beg-nisa-mo-yen', 50000);
  const retPct = exp === 'active' ? getNum('ni-ret-pct', 5) : getNum('ni-beg-ret-pct', 5);
  const feePct = getNum('ni-fee-pct', 0.1);
  const reinvestOn = Boolean((document.getElementById('ni-reinvest-toggle') as HTMLInputElement | null)?.checked);

  const nomTxt = getText('ni-kpi-nom') || '—';
  const realTxt = getText('ni-kpi-real') || '—';
  const savTxt = getText('ni-kpi-saving') || '—';
  const bestNetTxt = getText('ni-kpi-best-net') || '—';
  const overlapTxt = getText('ni-overlap-label');
  const hasOverlap = overlapTxt.includes('重複') && !overlapTxt.includes('なし');

  if (mode === 'nisa' || idecoMo <= 0) {
    setText('rdlDeckTitle', 'iDeCo 未活用：所得控除枠と信託報酬の見直し余地を確認する');
    setText('rdlDeckAnchorOld', `NISA想定残高：${nomTxt}`);
    setText('rdlDeckAnchorNew', `実質購買力：${realTxt}`);
    promoteBestOffer(deck, 'securities_account', 'この結果に最も合う見直し', 'Best Match');
    updateSculpture({
      color: feePct >= 0.5 ? 0xf97316 : 0xf59e0b,
      emissive: feePct >= 0.5 ? 0x9a3412 : 0x78350f,
      morphAmp: feePct >= 0.5 ? 0.28 : 0.2,
      spinSpeed: 0.72 + Math.min(0.6, retPct * 0.05),
      scale: 0.94,
      ringSpread: 0.86,
      label: feePct >= 0.5 ? '高コスト警戒' : 'iDeCo未活用モード',
      sub: `NISA月${nisaMo.toLocaleString('ja-JP')}円・年率${retPct.toFixed(1)}%・所得控除枠に余地`,
    });
  } else if (hasOverlap) {
    setText('rdlDeckTitle', 'iDeCo×退職金の重複調整に注意：受取順序と併用の最適配分を点検');
    setText('rdlDeckAnchorOld', `iDeCo累計節税：${savTxt}`);
    setText('rdlDeckAnchorNew', `最適受取手取り：${bestNetTxt}`);
    promoteBestOffer(deck, 'fp_consultation', 'この結果に最も合う見直し', '出口戦略・無料相談');
    updateSculpture({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      morphAmp: reinvestOn ? 0.14 : 0.22,
      spinSpeed: 0.88 + Math.min(0.55, retPct * 0.05),
      scale: reinvestOn ? 1.04 : 0.99,
      ringSpread: reinvestOn ? 1.08 : 0.94,
      label: '重複課税アラート',
      sub: `${reinvestOn ? '節税再投資ON・' : ''}iDeCo月${idecoMo.toLocaleString('ja-JP')}円・最適手取り${bestNetTxt}`,
    });
  } else {
    setText('rdlDeckTitle', '積立・出口の方向性は良好です。次は取り崩し順序と老後家計全体を点検');
    setText('rdlDeckAnchorOld', `累計節税：${savTxt}`);
    setText('rdlDeckAnchorNew', `到達残高：${nomTxt}`);
    promoteBestOffer(deck, 'fp_consultation', '次のステップに最適', 'FP 無料相談');
    updateSculpture({
      color: 0x10b981,
      emissive: 0x065f46,
      morphAmp: reinvestOn ? 0.04 : 0.08,
      spinSpeed: 0.72 + Math.min(0.65, retPct * 0.06),
      scale: reinvestOn ? 1.1 : 1.05,
      ringSpread: reinvestOn ? 1.2 : 1.12,
      label: '最適化ステータス（良好）',
      sub: `累計節税${savTxt}・${reinvestOn ? '再投資ON・' : ''}想定年率${retPct.toFixed(1)}%`,
    });
  }
}

function syncLifePlan(deck: HTMLElement): void {
  const age = getNum('lp-age', 40);
  const ideco = getNum('lp-ideco-mo-yen', 23000);
  const grade = getText('lp-grade-badge');
  const assets65 = getText('lp-kpi-assets65') || '—';
  const freeCf = getText('lp-kpi-free-cf').replace('積立後の自由余力：', '') || '—';
  const lifespan = getText('lp-kpi-lifespan') || '—';
  const isDeficit = freeCf.includes('-') || freeCf.includes('−');
  const isDepleted = lifespan.includes('枯渇') && !lifespan.includes('100歳');
  const isLowGrade = /ランク\s*[CD]/.test(grade) || isDepleted || isDeficit;

  const idecoCard = deck.querySelector<HTMLElement>('[data-offer-card="securities_account"]');
  if (idecoCard) idecoCard.hidden = age >= 60;

  if (age < 60 && ideco <= 0) {
    setText('rdlDeckTitle', 'iDeCo 未活用：60歳前の所得控除枠で現役〜老後の余力を確認する');
    setText('rdlDeckAnchorOld', `65歳到達資産：${assets65}`);
    setText('rdlDeckAnchorNew', `毎月自由余力：${freeCf}`);
    promoteBestOffer(deck, 'securities_account', 'この結果に最も合う見直し', 'Best Match');
    updateSculpture({
      color: 0xf59e0b,
      emissive: 0x78350f,
      morphAmp: 0.22,
      spinSpeed: 0.78,
      scale: 0.94,
      ringSpread: 0.86,
      label: '節税枠 未活用',
      sub: `${age}歳・iDeCo 0円・65歳資産 ${assets65}`,
    });
  } else if (isLowGrade) {
    setText('rdlDeckTitle', 'キャッシュフローに改善余地あり：赤字・資産寿命の対策を無料で点検');
    setText('rdlDeckAnchorOld', `資産寿命：${lifespan}`);
    setText('rdlDeckAnchorNew', `自由余力：${freeCf}`);
    promoteBestOffer(deck, 'fp_consultation', '優先で見直したい一手', 'FP 無料相談');
    updateSculpture({
      color: 0xf43f5e,
      emissive: 0x881337,
      morphAmp: 0.28,
      spinSpeed: 1.28,
      scale: 0.92,
      ringSpread: 0.82,
      label: '収支・寿命アラート',
      sub: `資産寿命 ${lifespan}・自由余力 ${freeCf}`,
    });
  } else {
    setText('rdlDeckTitle', '生涯バランスは良好です。次は取り崩し・住宅・相続の最適化を点検');
    setText('rdlDeckAnchorOld', `65歳到達資産：${assets65}`);
    setText('rdlDeckAnchorNew', `資産寿命：${lifespan}`);
    promoteBestOffer(deck, 'fp_consultation', '次のステップに最適', 'FP 無料相談');
    updateSculpture({
      color: 0x10b981,
      emissive: 0x065f46,
      morphAmp: 0.06,
      spinSpeed: 0.72,
      scale: 1.06,
      ringSpread: 1.15,
      label: 'ライフプラン安定',
      sub: `65歳資産 ${assets65}・資産寿命 ${lifespan}`,
    });
  }
}

function syncMortgage(deck: HTMLElement): void {
  const burden = getText('mc-burden-badge');
  const diff = getText('mc-kpi-diff') || '—';
  const be = getText('mc-kpi-breakeven') || '—';
  const badgeEl = document.getElementById('mc-burden-badge');
  const isCaution =
    Boolean(badgeEl?.classList.contains('mc-badge-caution')) ||
    burden.includes('注意') ||
    burden.includes('警戒') ||
    burden.includes('高');
  const activeStress = document.querySelector<HTMLElement>('.mc-stress-btn.active');
  const stressLbl = activeStress?.textContent?.trim() || '標準';
  const isHighStress = stressLbl.includes('+2') || stressLbl.includes('+1.5') || stressLbl.includes('急騰');

  promoteBestOffer(
    deck,
    'fp_consultation',
    isCaution ? '優先で見直したい一手' : 'この結果に最も合う見直し',
    'FP 無料相談',
  );

  if (isCaution) {
    setText('rdlDeckTitle', '返済負担率が注意水準です：金利上昇時の家計耐性と固定費を点検する');
    setText('rdlDeckAnchorOld', burden || '返済負担率：注意水準');
    setText('rdlDeckAnchorNew', `損益分岐：${be}`);
    updateSculpture({
      color: 0xf97316,
      emissive: 0x9a3412,
      morphAmp: isHighStress ? 0.3 : 0.22,
      spinSpeed: isHighStress ? 1.45 : 1.05,
      scale: 0.94,
      ringSpread: 0.84,
      label: '返済負担率アラート',
      sub: `${burden}・分岐 ${be}`,
    });
  } else if (isHighStress) {
    setText('rdlDeckTitle', '金利急騰シナリオ試算中：固定化・繰上返済・NISAの優先順位を比較する');
    setText('rdlDeckAnchorOld', `想定：${stressLbl}`);
    setText('rdlDeckAnchorNew', `総支払差：${diff}`);
    updateSculpture({
      color: 0xa855f7,
      emissive: 0x6b21a8,
      morphAmp: 0.2,
      spinSpeed: 1.15,
      scale: 0.98,
      ringSpread: 0.96,
      label: '金利ストレス検証',
      sub: `${stressLbl}・総支払差 ${diff}`,
    });
  } else {
    setText('rdlDeckTitle', '返済バランスは安定範囲です。繰上返済 vs 新NISA の最適配分を確認する');
    setText('rdlDeckAnchorOld', `総支払差：${diff}`);
    setText('rdlDeckAnchorNew', `損益分岐：${be}`);
    updateSculpture({
      color: 0x38bdf8,
      emissive: 0x1d4ed8,
      morphAmp: 0.08,
      spinSpeed: 0.72,
      scale: 1.04,
      ringSpread: 1.1,
      label: '安定返済バランス',
      sub: `分岐 ${be}・総支払差 ${diff}`,
    });
  }
}

function syncRetirement(deck: HTMLElement): void {
  const life = getText('rd-kpi-lifespan') || '—';
  const pNet = getText('rd-kpi-pension-net') || '—';
  const safe = getText('rd-kpi-safe-budget') || '—';
  const claim = getText('rd-claim-badge') || '年金受給開始：65歳';
  const isDepleted = life.includes('枯渇') && !life.includes('100歳以上') && !life.includes('維持');

  // Never recommend iDeCo on retirement drawdown (65+ context)
  promoteBestOffer(
    deck,
    'fp_consultation',
    isDepleted ? '優先で見直したい一手' : '次のステップに最適',
    '老後FP無料相談',
  );

  if (isDepleted) {
    setText('rdlDeckTitle', `試算上「${life}」：年金繰下げと支出見直しで資産寿命を延ばす`);
    setText('rdlDeckAnchorOld', `資産寿命：${life}`);
    setText('rdlDeckAnchorNew', `年金手取り：${pNet}/月`);
    updateSculpture({
      color: 0xf59e0b,
      emissive: 0x78350f,
      morphAmp: 0.24,
      spinSpeed: 0.92,
      scale: 0.94,
      ringSpread: 0.85,
      label: '資産枯渇アラート',
      sub: `${life}・${claim}`,
    });
  } else {
    setText('rdlDeckTitle', '資産寿命にゆとりあり：医療介護費・インフレ・相続の備えを点検する');
    setText('rdlDeckAnchorOld', `資産寿命：${life}`);
    setText('rdlDeckAnchorNew', `安心予算：${safe}`);
    updateSculpture({
      color: 0x10b981,
      emissive: 0x065f46,
      morphAmp: 0.05,
      spinSpeed: 0.68,
      scale: 1.07,
      ringSpread: 1.16,
      label: '100歳維持（良好）',
      sub: `${life}・安心予算 ${safe}`,
    });
  }
}

function initCroSync(): void {
  const deck = document.getElementById('rdl-action-deck');
  if (!deck) return;
  const toolId = deck.dataset.toolId || '';

  const runSync = (): void => {
    if (toolId === 'home') syncHome(deck);
    else if (toolId === 'takehome') syncTakehome(deck);
    else if (toolId === 'nisa') syncNisa(deck);
    else if (toolId === 'lifeplan') syncLifePlan(deck);
    else if (toolId === 'mortgage') syncMortgage(deck);
    else if (toolId === 'retirement') syncRetirement(deck);
  };

  let timer: number | undefined;
  const schedule = (): void => {
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(runSync, 75);
  };

  setTimeout(runSync, 140);
  document.addEventListener('input', schedule);
  document.addEventListener('change', schedule);
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement | null;
    if (
      t?.closest(
        '#compare-tool, #th-simulator, #ni-simulator, #ni-detail-tabs, #ni-quick-table-section, #lp-simulator, #lp-chart-section, #lp-sync-bar, #mc-simulator, #rd-simulator',
      )
    ) {
      schedule();
    }
  });
  window.addEventListener('rdl:sculpture-ready', runSync);

  const observeId: Record<string, string> = {
    home: 'banner-main',
    takehome: 'th-kpi-takehome',
    nisa: 'ni-kpi-nom',
    lifeplan: 'lp-kpi-assets65',
    mortgage: 'mc-kpi-diff',
    retirement: 'rd-kpi-lifespan',
  };
  const target = observeId[toolId] ? document.getElementById(observeId[toolId]) : null;
  if (target && typeof MutationObserver !== 'undefined') {
    new MutationObserver(schedule).observe(target, { childList: true, subtree: true, characterData: true });
  }
}

document.addEventListener('DOMContentLoaded', initCroSync);
