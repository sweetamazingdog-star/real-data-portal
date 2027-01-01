import * as THREE from 'three';

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let bgMat: THREE.ShaderMaterial | null = null;
let waveMesh: THREE.Mesh | null = null;
let waveGeo: THREE.PlaneGeometry | null = null;
let waveBase: Float32Array | null = null;
let waveMat: THREE.MeshBasicMaterial | null = null;
let points: THREE.Points | null = null;
let ptsMat: THREE.PointsMaterial | null = null;
let canvas: HTMLCanvasElement | null = null;
let rafId: number | null = null;
let running = false;
let failed = false;
let listenersBound = false;

const state = {
  t: 0,
  scrollProg: 0,
  targetScroll: 0,
  scrollVel: 0,
  prevScrollY: typeof window !== 'undefined' ? window.scrollY || 0 : 0,
  mx: 0.5,
  my: 0.45,
  tmx: 0.5,
  tmy: 0.45,
  rippleX: 0.5,
  rippleY: 0.45,
  rippleAge: 10.0,
};

// Fullscreen clip-space vertex shader (strict ASCII + WebGL1 GLSL ES)
const BG_VERT = [
  'varying vec2 vUv;',
  'void main() {',
  '  vUv = uv;',
  '  gl_Position = vec4(position.xy, 0.999, 1.0);',
  '}',
].join('\n');

// Calmed liquid-metal aurora + chromatic refraction fragment shader (strict ASCII)
const BG_FRAG = [
  'precision highp float;',
  'uniform float uTime;',
  'uniform float uScroll;',
  'uniform float uScrollVel;',
  'uniform float uHybridDim;',
  'uniform vec2 uRes;',
  'uniform vec2 uMouse;',
  'uniform vec2 uRipplePos;',
  'uniform float uRippleAge;',
  'varying vec2 vUv;',
  '',
  'vec3 palette(float p, float t) {',
  '  vec3 blue = vec3(0.08, 0.34, 0.98);',
  '  vec3 cyan = vec3(0.04, 0.80, 0.96);',
  '  vec3 violet = vec3(0.56, 0.20, 0.98);',
  '  vec3 magenta = vec3(0.86, 0.28, 0.82);',
  '  vec3 emerald = vec3(0.04, 0.84, 0.60);',
  '  vec3 c1 = mix(blue, violet, smoothstep(0.0, 0.5, p));',
  '  c1 = mix(c1, emerald, smoothstep(0.5, 1.0, p));',
  '  vec3 c2 = mix(cyan, magenta, smoothstep(0.0, 0.5, p));',
  '  c2 = mix(c2, cyan, smoothstep(0.5, 1.0, p));',
  '  return mix(c1, c2, clamp(t, 0.0, 1.0));',
  '}',
  '',
  'void main() {',
  '  vec2 uv = vUv;',
  '  float aspect = uRes.x / max(1.0, uRes.y);',
  '  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);',
  '  vec2 m = vec2((uMouse.x - 0.5) * aspect, uMouse.y - 0.5);',
  '  vec2 rp = vec2((uRipplePos.x - 0.5) * aspect, uRipplePos.y - 0.5);',
  '',
  '  float tm = uTime * (0.48 + clamp(uScrollVel * 0.008, 0.0, 0.85));',
  '  float md = length(p - m);',
  '  float warp = exp(-md * md * 2.8) * 0.26;',
  '  float rd = length(p - rp);',
  '  float rip = sin((rd - uRippleAge * 1.45) * 20.0) * exp(-abs(rd - uRippleAge * 1.45) * 6.0) * exp(-uRippleAge * 1.1) * 0.22;',
  '',
  '  vec2 q = p;',
  '  q.x += sin(q.y * 2.8 + tm * 0.9) * 0.24 + warp * 0.5 + rip;',
  '  q.y += cos(q.x * 2.4 - tm * 0.72) * 0.22 + warp * 0.35 + rip;',
  '  q.x += sin(q.y * 5.2 - tm * 1.1) * 0.09;',
  '  q.y += cos(q.x * 4.8 + tm * 0.95) * 0.08;',
  '',
  '  float r1 = sin(q.y * 4.2 + q.x * 1.6 + tm) * 0.5 + 0.5;',
  '  float r2 = sin(q.y * 6.8 - q.x * 2.4 - tm * 0.85) * 0.5 + 0.5;',
  '  float ridge1 = pow(clamp(r1, 0.0, 1.0), 4.0);',
  '  float ridge2 = pow(clamp(r2, 0.0, 1.0), 5.0);',
  '  float chrome = smoothstep(0.25, 0.95, r1 * 0.6 + r2 * 0.4);',
  '',
  '  float dr = sin((q.x + 0.03) * 7.5 + q.y * 3.0 + tm * 1.2) * 0.5 + 0.5;',
  '  float dg = sin(q.x * 7.5 + q.y * 3.0 + tm * 1.2) * 0.5 + 0.5;',
  '  float db = sin((q.x - 0.03) * 7.5 + q.y * 3.0 + tm * 1.2) * 0.5 + 0.5;',
  '  vec3 disp = vec3(dr, dg, db);',
  '',
  '  vec3 baseDark = vec3(0.02, 0.03, 0.065);',
  '  vec3 colA = palette(uScroll, r1);',
  '  vec3 colB = palette(uScroll, 1.0 - r2);',
  '',
  '  vec3 color = baseDark;',
  '  color += colA * (0.15 + ridge1 * 0.36);',
  '  color += colB * (0.10 + ridge2 * 0.32);',
  '  color += disp * vec3(0.08, 0.14, 0.22) * (0.28 + chrome * 0.42);',
  '  color += vec3(0.65, 0.85, 0.98) * pow(clamp(ridge1 * ridge2 * 2.0, 0.0, 1.0), 2.0) * 0.28;',
  '  color += palette(uScroll, 0.9) * exp(-md * 2.8) * 0.18;',
  '  color = min(color, vec3(0.76, 0.84, 0.92));',
  '',
  '  float alpha = clamp((0.64 + ridge1 * 0.20 + ridge2 * 0.18) * uHybridDim, 0.0, 1.0);',
  '  gl_FragColor = vec4(color, alpha);',
  '}',
].join('\n');

function bindListeners(): void {
  if (listenersBound || typeof window === 'undefined') return;
  listenersBound = true;
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener(
    'pointermove',
    (e) => {
      state.tmx = e.clientX / Math.max(1, window.innerWidth);
      state.tmy = e.clientY / Math.max(1, window.innerHeight);
    },
    { passive: true },
  );
  window.addEventListener(
    'scroll',
    () => {
      const sy = window.scrollY || 0;
      const d = Math.abs(sy - state.prevScrollY);
      state.prevScrollY = sy;
      state.scrollVel = Math.min(48, state.scrollVel + d * 0.35);
      const maxS = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      state.targetScroll = Math.max(0, Math.min(1, sy / maxS));
    },
    { passive: true },
  );
}

function ensureInit(): boolean {
  if (renderer || failed) return Boolean(renderer);
  try {
    canvas = document.getElementById('webglBgCanvas') as HTMLCanvasElement | null;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'webglBgCanvas';
      canvas.setAttribute('aria-hidden', 'true');
      document.body.prepend(canvas);
    }

    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.6));
    renderer.setSize(window.innerWidth, window.innerHeight);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(56, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 60);
    camera.position.set(0, -1.2, 5.8);
    camera.lookAt(0, 0.1, -1.0);

    const bgGeo = new THREE.PlaneGeometry(2, 2);
    bgMat = new THREE.ShaderMaterial({
      vertexShader: BG_VERT,
      fragmentShader: BG_FRAG,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uScroll: { value: 0 },
        uScrollVel: { value: 0 },
        uHybridDim: { value: 1.0 },
        uRes: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) },
        uRipplePos: { value: new THREE.Vector2(0.5, 0.5) },
        uRippleAge: { value: 10.0 },
      },
    });
    const bgMesh = new THREE.Mesh(bgGeo, bgMat);
    bgMesh.frustumCulled = false;
    bgMesh.renderOrder = -10;
    scene.add(bgMesh);

    waveGeo = new THREE.PlaneGeometry(22, 16, 44, 30);
    waveBase = new Float32Array(waveGeo.attributes.position.array);
    waveMat = new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    waveMesh = new THREE.Mesh(waveGeo, waveMat);
    waveMesh.rotation.x = -0.92;
    waveMesh.position.set(0, -1.35, -1.6);
    scene.add(waveMesh);

    const count = 900;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 20;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 14;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 10 - 0.5;
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    ptsMat = new THREE.PointsMaterial({
      color: 0xbae6fd,
      size: 0.052,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    points = new THREE.Points(pGeo, ptsMat);
    scene.add(points);

    bindListeners();
    return true;
  } catch {
    failed = true;
    return false;
  }
}

function resize(): void {
  if (!renderer || !camera) return;
  const w = window.innerWidth;
  const h = Math.max(1, window.innerHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  if (bgMat) bgMat.uniforms.uRes.value.set(w, h);
}

function loop(): void {
  if (!running || !renderer || !scene || !camera || !bgMat || !waveGeo || !waveBase || !waveMat || !points || !ptsMat) {
    return;
  }
  state.t += 0.016;
  state.mx += (state.tmx - state.mx) * 0.07;
  state.my += (state.tmy - state.my) * 0.07;
  state.scrollProg += (state.targetScroll - state.scrollProg) * 0.08;
  state.scrollVel *= 0.9;
  state.rippleAge += 0.028;

  bgMat.uniforms.uTime.value = state.t;
  bgMat.uniforms.uScroll.value = state.scrollProg;
  bgMat.uniforms.uScrollVel.value = state.scrollVel;
  bgMat.uniforms.uHybridDim.value = 1.0;
  bgMat.uniforms.uMouse.value.set(state.mx, 1.0 - state.my);
  bgMat.uniforms.uRipplePos.value.set(state.rippleX, 1.0 - state.rippleY);
  bgMat.uniforms.uRippleAge.value = state.rippleAge;

  const posAttr = waveGeo.attributes.position as THREE.BufferAttribute;
  const pos = posAttr.array as Float32Array;
  const speed = state.t * 1.15;
  for (let i = 0; i < pos.length; i += 3) {
    const bx = waveBase[i];
    const by = waveBase[i + 1];
    pos[i + 2] =
      Math.sin(bx * 0.45 + speed) * Math.cos(by * 0.4 + speed * 0.8) * 0.72 +
      Math.sin(bx * 0.9 - speed * 0.6) * 0.25;
  }
  posAttr.needsUpdate = true;

  waveMat.opacity = 0.14;
  waveMat.color.setHSL(
    0.58 + state.scrollProg * 0.16 - (state.scrollProg > 0.5 ? 0.26 : 0),
    0.88,
    0.66,
  );

  const targetZ = 5.8 - state.scrollProg * 2.55;
  const targetX = (state.mx - 0.5) * 1.05;
  const targetY = -1.2 + (0.5 - state.my) * 0.55 + state.scrollProg * 0.9;
  camera.position.x += (targetX - camera.position.x) * 0.05;
  camera.position.y += (targetY - camera.position.y) * 0.05;
  camera.position.z += (targetZ - camera.position.z) * 0.06;
  camera.lookAt(0, 0.1, -1.0);

  points.rotation.y = state.t * 0.03 + state.scrollProg * 0.48;
  ptsMat.opacity = 0.55;
  ptsMat.color.setHex(0xbae6fd);

  renderer.render(scene, camera);
  rafId = requestAnimationFrame(loop);
}

export function startWebglBg(): void {
  if (!ensureInit() || !canvas) return;
  if (running) return;
  running = true;
  canvas.style.opacity = '1';
  rafId = requestAnimationFrame(loop);
}

export function stopWebglBg(): void {
  running = false;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (canvas) canvas.style.opacity = '0';
}

export function setWebglScroll(prog: number): void {
  state.targetScroll = Math.max(0, Math.min(1, Number(prog) || 0));
}

export function pulseWebgl(nx = 0.5, ny = 0.5): void {
  state.rippleX = Number.isFinite(nx) ? nx : 0.5;
  state.rippleY = Number.isFinite(ny) ? ny : 0.5;
  state.rippleAge = 0.0;
  state.scrollVel = Math.max(state.scrollVel, 18);
}
