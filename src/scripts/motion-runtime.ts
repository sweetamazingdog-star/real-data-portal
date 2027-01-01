// Local-bundled client runtime (zero external CDN, strict CSP compatible)
// Dynamically loads WebGL shader, 3D sculpture, GSAP+ScrollTrigger, and Lenis after initial paint.

const THEME_KEY = 'rdl_theme_v1';

interface GsapLike {
  registerPlugin: (...plugins: unknown[]) => void;
  fromTo: (
    targets: NodeListOf<Element> | Element[],
    fromVars: Record<string, unknown>,
    toVars: Record<string, unknown>,
  ) => void;
  set: (target: Element, vars: Record<string, unknown>) => void;
  quickTo: (
    target: Element,
    prop: string,
    vars: Record<string, unknown>,
  ) => (value: number) => void;
  ticker: {
    add: (fn: (time: number) => void) => void;
    remove: (fn: (time: number) => void) => void;
    lagSmoothing: (threshold: number) => void;
  };
}

interface ScrollTriggerLike {
  create: (config: Record<string, unknown>) => {
    start: number;
    end: number;
    kill: () => void;
  };
  update: () => void;
  refresh: () => void;
}

interface LenisLike {
  on: (event: string, cb: () => void) => void;
  raf: (time: number) => void;
  scrollTo: (target: number | Element, opts?: Record<string, unknown>) => void;
  destroy: () => void;
}

let gsapInst: GsapLike | null = null;
let stInst: ScrollTriggerLike | null = null;
let lenisInst: LenisLike | null = null;
let lenisTickFn: ((time: number) => void) | null = null;
let pinTrigger: { start: number; end: number; kill: () => void } | null = null;
let webglApi: typeof import('./webgl-shader') | null = null;
let sculptureApi: typeof import('./data-sculpture-3d') | null = null;
let splitWrapped = false;
let cursorBound = false;
let assetsLoaded = false;

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const currentTheme = (): 'dark' | 'light' =>
  document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';

function ensureProgressBar(): void {
  if (document.querySelector('.scroll-progress-bar')) return;
  const bar = document.createElement('div');
  bar.className = 'scroll-progress-bar';
  bar.setAttribute('aria-hidden', 'true');
  bar.innerHTML = '<span id="scrollProgressFill"></span>';
  document.body.prepend(bar);
}

function updateScrollProgress(): void {
  const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  const prog = Math.max(0, Math.min(1, window.scrollY / maxS));
  const fill = document.getElementById('scrollProgressFill');
  if (fill) fill.style.transform = `scaleX(${prog.toFixed(4)})`;
  if (webglApi) webglApi.setWebglScroll(prog);
}

function prepareSplitText(): void {
  if (splitWrapped) return;
  splitWrapped = true;
  document.querySelectorAll<HTMLElement>('[data-split-text]').forEach((el) => {
    const lines = el.innerHTML.split(/<br\s*\/?>/i);
    el.innerHTML = lines
      .map((line) => `<span class="split-mask"><span class="split-inner">${line.trim()}</span></span>`)
      .join('');
  });
}

function runSplitText(): void {
  prepareSplitText();
  const nodes = document.querySelectorAll<HTMLElement>('.split-inner');
  if (!nodes.length) return;
  if (!gsapInst || prefersReducedMotion()) {
    nodes.forEach((n) => {
      n.style.transform = 'none';
      n.style.opacity = '1';
    });
    return;
  }
  gsapInst.fromTo(
    nodes,
    { yPercent: 108, opacity: 0, rotateX: -20, transformOrigin: '50% 100%' },
    {
      yPercent: 0,
      opacity: 1,
      rotateX: 0,
      duration: 0.85,
      stagger: 0.09,
      ease: 'expo.out',
      clearProps: 'transform',
    },
  );
}

function syncPinStory(): void {
  const stage = document.getElementById('pinStoryStage');
  if (!stage) return;
  const slides = Array.from(stage.querySelectorAll<HTMLElement>('.pin-slide'));
  const dots = Array.from(stage.querySelectorAll<HTMLButtonElement>('.pin-dot'));
  const counter = document.getElementById('pinCounter');
  const progBar = document.getElementById('pinProgressFill');

  if (pinTrigger) {
    pinTrigger.kill();
    pinTrigger = null;
  }

  const usePin =
    currentTheme() === 'dark' &&
    !prefersReducedMotion() &&
    Boolean(stInst) &&
    Boolean(gsapInst) &&
    window.innerWidth >= 769;

  stage.classList.toggle('is-pinned-mode', usePin);

  if (!usePin) {
    slides.forEach((s) => {
      if (gsapInst) gsapInst.set(s, { clearProps: 'all' });
      s.classList.remove('is-active');
    });
    return;
  }

  const n = slides.length;
  const setSlide = (idxFloat: number): void => {
    const activeIdx = Math.max(0, Math.min(n - 1, Math.round(idxFloat)));
    if (counter) counter.textContent = `0${activeIdx + 1} / 0${n}`;
    if (progBar) {
      progBar.style.transform = `scaleX(${Math.max(0.06, idxFloat / Math.max(1, n - 1)).toFixed(3)})`;
    }
    dots.forEach((d, i) => d.classList.toggle('is-active', i === activeIdx));

    slides.forEach((s, i) => {
      const delta = i - idxFloat;
      const absD = Math.abs(delta);
      const op = Math.max(0, 1 - absD * 1.95);
      gsapInst?.set(s, {
        yPercent: delta * 58,
        scale: Math.max(0.84, 1 - absD * 0.14),
        opacity: op,
        rotateX: delta * -18,
        zIndex: i === activeIdx ? 10 : 1,
        pointerEvents: i === activeIdx ? 'auto' : 'none',
      });
      s.classList.toggle('is-active', i === activeIdx);
    });
  };

  setSlide(0);
  pinTrigger = stInst!.create({
    trigger: stage,
    start: 'top top+=72',
    end: '+=1800',
    pin: true,
    scrub: 0.72,
    anticipatePin: 1,
    onUpdate: (self: { progress: number }) => setSlide(self.progress * (n - 1)),
  });

  dots.forEach((d, i) => {
    d.onclick = () => {
      if (!pinTrigger) return;
      const targetY = pinTrigger.start + (pinTrigger.end - pinTrigger.start) * (i / Math.max(1, n - 1));
      if (lenisInst) lenisInst.scrollTo(targetY, { duration: 0.8 });
      else window.scrollTo({ top: targetY, behavior: 'smooth' });
    };
  });
}

function initCustomCursor(): void {
  if (cursorBound || prefersReducedMotion() || window.matchMedia('(pointer: coarse)').matches) return;
  cursorBound = true;

  const dot = document.createElement('div');
  dot.className = 'rdl-cursor-dot';
  dot.setAttribute('aria-hidden', 'true');

  const ring = document.createElement('div');
  ring.className = 'rdl-cursor-ring';
  ring.setAttribute('aria-hidden', 'true');

  document.body.appendChild(dot);
  document.body.appendChild(ring);

  const moveX = gsapInst
    ? gsapInst.quickTo(ring, 'left', { duration: 0.22, ease: 'power3.out' })
    : (v: number) => {
        ring.style.left = `${v}px`;
      };
  const moveY = gsapInst
    ? gsapInst.quickTo(ring, 'top', { duration: 0.22, ease: 'power3.out' })
    : (v: number) => {
        ring.style.top = `${v}px`;
      };

  window.addEventListener(
    'pointermove',
    (e) => {
      if (currentTheme() !== 'dark') {
        dot.classList.remove('is-visible');
        ring.classList.remove('is-visible');
        return;
      }
      dot.style.left = `${e.clientX}px`;
      dot.style.top = `${e.clientY}px`;
      moveX(e.clientX);
      moveY(e.clientY);
      dot.classList.add('is-visible');
      ring.classList.add('is-visible');
    },
    { passive: true },
  );

  document.addEventListener('pointerover', (e) => {
    const target = e.target as HTMLElement | null;
    if (!target || currentTheme() !== 'dark') return;
    const cta = target.closest('a, button, .rdl-cta-primary-inv, .rdl-cta-ghost, .btn-preset');
    const sculp = target.closest('.sculpture-stage');
    if (cta) {
      ring.classList.add('is-magnet');
      ring.classList.remove('is-orb');
    } else if (sculp) {
      ring.classList.add('is-orb');
      ring.classList.remove('is-magnet');
    } else {
      ring.classList.remove('is-magnet', 'is-orb');
    }
  });

  document.addEventListener('pointerleave', () => {
    dot.classList.remove('is-visible');
    ring.classList.remove('is-visible');
  });
}

async function ensureHeavyAssets(): Promise<void> {
  if (assetsLoaded || prefersReducedMotion() || currentTheme() !== 'dark') return;
  assetsLoaded = true;
  try {
    const [wMod, sMod, gsapMod, stMod, lenisMod] = await Promise.all([
      import('./webgl-shader'),
      import('./data-sculpture-3d'),
      import('gsap'),
      import('gsap/ScrollTrigger'),
      import('lenis'),
    ]);
    webglApi = wMod;
    sculptureApi = sMod;
    const g = (gsapMod as unknown as { gsap?: GsapLike; default?: GsapLike }).gsap ||
      (gsapMod as unknown as { default?: GsapLike }).default;
    const st = (stMod as unknown as { ScrollTrigger?: ScrollTriggerLike; default?: ScrollTriggerLike }).ScrollTrigger ||
      (stMod as unknown as { default?: ScrollTriggerLike }).default;
    if (g && st) {
      gsapInst = g;
      stInst = st;
      gsapInst.registerPlugin(stInst);
    }

    const LenisCtor = (lenisMod as unknown as { default?: new (opts: Record<string, unknown>) => LenisLike }).default;
    if (LenisCtor && window.innerWidth > 640 && currentTheme() === 'dark') {
      lenisInst = new LenisCtor({
        duration: 1.15,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
        wheelMultiplier: 0.95,
      });
      lenisInst.on('scroll', () => {
        stInst?.update();
        updateScrollProgress();
      });
      if (gsapInst) {
        lenisTickFn = (time: number) => lenisInst?.raf(time * 1000);
        gsapInst.ticker.add(lenisTickFn);
        gsapInst.ticker.lagSmoothing(0);
      }
    }

    applyThemeEffects();
    initCustomCursor();
    runSplitText();
    window.dispatchEvent(new CustomEvent('rdl:sculpture-ready'));
  } catch {
    // Graceful degradation: core calculators and content always work without WebGL/GSAP
  }
}

function applyThemeEffects(): void {
  const isDark = currentTheme() === 'dark' && !prefersReducedMotion();
  if (webglApi) {
    if (isDark) webglApi.startWebglBg();
    else webglApi.stopWebglBg();
  }
  if (sculptureApi) {
    if (isDark) sculptureApi.startSculpture();
    else sculptureApi.stopSculpture();
  }
  if (!isDark && lenisInst) {
    if (lenisTickFn && gsapInst) {
      gsapInst.ticker.remove(lenisTickFn);
      lenisTickFn = null;
    }
    try {
      lenisInst.destroy();
    } catch {
      // ignore
    }
    lenisInst = null;
  }
  syncPinStory();
  if (stInst) setTimeout(() => stInst?.refresh(), 100);
}

function syncThemeToggleUi(): void {
  const btn = document.getElementById('rdl-theme-toggle');
  if (!btn) return;
  const isDark = currentTheme() === 'dark';
  btn.textContent = isDark ? 'ライト' : 'ダーク';
  btn.setAttribute('aria-label', isDark ? 'ライトテーマに切り替え' : 'ダークテーマに切り替え');
  btn.setAttribute('aria-pressed', isDark ? 'false' : 'true');
}

function initThemeToggle(): void {
  syncThemeToggleUi();
  const btn = document.getElementById('rdl-theme-toggle');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      // ignore storage errors
    }
    syncThemeToggleUi();
    if (next === 'dark' && !assetsLoaded) {
      void ensureHeavyAssets();
    } else {
      applyThemeEffects();
    }
  });
}

function initAnchorLinks(): void {
  document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((a) => {
    const id = a.getAttribute('href') || '';
    if (id.length < 2) return;
    a.addEventListener('click', (e) => {
      const target = document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      if (lenisInst) lenisInst.scrollTo(target, { offset: -72, duration: 0.85 });
      else target.scrollIntoView({ behavior: 'smooth' });
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  ensureProgressBar();
  initThemeToggle();
  initAnchorLinks();
  updateScrollProgress();

  window.addEventListener(
    'scroll',
    () => {
      if (!lenisInst) updateScrollProgress();
    },
    { passive: true },
  );

  document.addEventListener('click', (e) => {
    if (webglApi && currentTheme() === 'dark') {
      webglApi.pulseWebgl(
        e.clientX / Math.max(1, window.innerWidth),
        e.clientY / Math.max(1, window.innerHeight),
      );
    }
  });

  window.addEventListener('resize', () => syncPinStory(), { passive: true });

  // Defer heavy WebGL/animation imports until after initial paint to protect LCP
  const schedule = () => {
    void ensureHeavyAssets();
  };
  if ('requestIdleCallback' in window) {
    (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
      schedule,
      { timeout: 600 },
    );
  } else {
    setTimeout(schedule, 120);
  }
});
