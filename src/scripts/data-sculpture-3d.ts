import * as THREE from 'three';

export interface SculptureConfig {
  color?: number;
  emissive?: number;
  morphAmp?: number;
  spinSpeed?: number;
  scale?: number;
  ringSpread?: number;
  label?: string;
  sub?: string;
}

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;
let group: THREE.Group | null = null;
let coreMesh: THREE.Mesh | null = null;
let coreMat: THREE.MeshStandardMaterial | null = null;
let wireMesh: THREE.Mesh | null = null;
let ring1: THREE.Mesh | null = null;
let ring2: THREE.Mesh | null = null;
let ring1Mat: THREE.MeshStandardMaterial | null = null;
let satPoints: THREE.Points | null = null;
let satMat: THREE.PointsMaterial | null = null;
let basePositions: Float32Array | null = null;
let canvas: HTMLCanvasElement | null = null;
let rafId: number | null = null;
let running = false;
let failed = false;

const target = {
  color: 0x38bdf8,
  emissive: 0x1d4ed8,
  morphAmp: 0.14,
  spinSpeed: 0.55,
  scale: 1.0,
  ringSpread: 1.0,
};

const current = {
  morphAmp: 0.14,
  spinSpeed: 0.55,
  scale: 1.0,
  ringSpread: 1.0,
  t: 0,
  mx: 0,
  my: 0,
};

function ensureInit(): boolean {
  if (renderer || failed) return Boolean(renderer);
  canvas = document.getElementById('dataSculptureCanvas') as HTMLCanvasElement | null;
  if (!canvas || !canvas.parentElement) return false;

  try {
    const box = canvas.parentElement;
    const cw = Math.max(220, box.clientWidth || 320);
    const ch = Math.max(200, box.clientHeight || 224);

    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setSize(cw, ch, false);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(42, cw / ch, 0.1, 40);
    camera.position.set(0, 0, 5.2);

    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const keyLight = new THREE.PointLight(0x7dd3fc, 2.2, 20);
    keyLight.position.set(4, 3.5, 4);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x34d399, 1.8, 20);
    rimLight.position.set(-4, -2.8, 2.5);
    scene.add(rimLight);
    const backLight = new THREE.DirectionalLight(0xa78bfa, 1.1);
    backLight.position.set(0, 4, -4);
    scene.add(backLight);

    group = new THREE.Group();
    scene.add(group);

    const coreGeo = new THREE.IcosahedronGeometry(1.06, 3);
    basePositions = new Float32Array(coreGeo.attributes.position.array);
    coreMat = new THREE.MeshStandardMaterial({
      color: target.color,
      emissive: target.emissive,
      emissiveIntensity: 0.62,
      metalness: 0.78,
      roughness: 0.18,
      flatShading: true,
    });
    coreMesh = new THREE.Mesh(coreGeo, coreMat);
    group.add(coreMesh);

    const wireGeo = new THREE.IcosahedronGeometry(1.24, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
    });
    wireMesh = new THREE.Mesh(wireGeo, wireMat);
    group.add(wireMesh);

    ring1Mat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: target.color,
      emissiveIntensity: 0.85,
      metalness: 0.9,
      roughness: 0.12,
    });
    ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.58, 0.032, 16, 80), ring1Mat);
    ring1.rotation.x = Math.PI * 0.36;
    group.add(ring1);

    const ring2Mat = new THREE.MeshStandardMaterial({
      color: 0xa7f3d0,
      emissive: 0x10b981,
      emissiveIntensity: 0.75,
      metalness: 0.88,
      roughness: 0.16,
    });
    ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.86, 0.022, 16, 90), ring2Mat);
    ring2.rotation.y = Math.PI * 0.42;
    group.add(ring2);

    const pCount = 180;
    const pArr = new Float32Array(pCount * 3);
    for (let i = 0; i < pCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const rad = 2.0 + Math.random() * 0.75;
      pArr[i * 3] = rad * Math.sin(phi) * Math.cos(theta);
      pArr[i * 3 + 1] = rad * Math.sin(phi) * Math.sin(theta);
      pArr[i * 3 + 2] = rad * Math.cos(phi);
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    satMat = new THREE.PointsMaterial({
      color: target.color,
      size: 0.048,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    satPoints = new THREE.Points(pGeo, satMat);
    group.add(satPoints);

    box.addEventListener('pointermove', (e) => {
      const r = box.getBoundingClientRect();
      current.mx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 1.4;
      current.my = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 1.0;
    });
    box.addEventListener('pointerleave', () => {
      current.mx = 0;
      current.my = 0;
    });

    window.addEventListener('resize', resize, { passive: true });
    return true;
  } catch {
    failed = true;
    return false;
  }
}

function resize(): void {
  if (!renderer || !camera || !canvas || !canvas.parentElement) return;
  const box = canvas.parentElement;
  const cw = Math.max(220, box.clientWidth || 320);
  const ch = Math.max(200, box.clientHeight || 224);
  camera.aspect = cw / ch;
  camera.updateProjectionMatrix();
  renderer.setSize(cw, ch, false);
}

function loop(): void {
  if (
    !running ||
    !renderer ||
    !scene ||
    !camera ||
    !group ||
    !coreMesh ||
    !coreMat ||
    !wireMesh ||
    !ring1 ||
    !ring2 ||
    !ring1Mat ||
    !satPoints ||
    !satMat ||
    !basePositions
  ) {
    return;
  }

  current.morphAmp += (target.morphAmp - current.morphAmp) * 0.07;
  current.spinSpeed += (target.spinSpeed - current.spinSpeed) * 0.07;
  current.scale += (target.scale - current.scale) * 0.08;
  current.ringSpread += (target.ringSpread - current.ringSpread) * 0.08;
  current.t += 0.016 * current.spinSpeed;

  const pos = coreMesh.geometry.attributes.position as THREE.BufferAttribute;
  const arr = pos.array as Float32Array;
  for (let i = 0; i < arr.length; i += 3) {
    const bx = basePositions[i];
    const by = basePositions[i + 1];
    const bz = basePositions[i + 2];
    const n =
      Math.sin(bx * 2.8 + current.t * 2.2) *
      Math.cos(by * 2.5 - current.t * 1.7) *
      Math.sin(bz * 2.6 + current.t * 1.3);
    const disp = 1 + n * current.morphAmp;
    arr[i] = bx * disp;
    arr[i + 1] = by * disp;
    arr[i + 2] = bz * disp;
  }
  pos.needsUpdate = true;
  coreMesh.geometry.computeVertexNormals();

  coreMesh.rotation.y += 0.008 * current.spinSpeed;
  coreMesh.rotation.x += 0.004 * current.spinSpeed;
  wireMesh.rotation.y -= 0.006 * current.spinSpeed;
  wireMesh.rotation.z += 0.003 * current.spinSpeed;

  ring1.rotation.z += 0.014 * current.spinSpeed;
  ring1.scale.setScalar(current.ringSpread);
  ring2.rotation.x -= 0.011 * current.spinSpeed;
  ring2.scale.setScalar(0.92 + current.ringSpread * 0.14);

  satPoints.rotation.y += 0.006 * current.spinSpeed;
  satPoints.rotation.x = Math.sin(current.t * 0.5) * 0.25;

  group.scale.setScalar(current.scale);
  group.rotation.y += (current.mx - group.rotation.y) * 0.06;
  group.rotation.x += (current.my - group.rotation.x) * 0.06;

  coreMat.color.lerp(new THREE.Color(target.color), 0.08);
  coreMat.emissive.lerp(new THREE.Color(target.emissive), 0.08);
  ring1Mat.emissive.lerp(new THREE.Color(target.color), 0.08);
  satMat.color.lerp(new THREE.Color(target.color), 0.08);

  renderer.render(scene, camera);
  rafId = requestAnimationFrame(loop);
}

export function startSculpture(): void {
  if (!ensureInit()) return;
  resize();
  if (running) return;
  running = true;
  rafId = requestAnimationFrame(loop);
}

export function stopSculpture(): void {
  running = false;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

export function updateSculpture(cfg: SculptureConfig): void {
  if (typeof cfg.color === 'number') target.color = cfg.color;
  if (typeof cfg.emissive === 'number') target.emissive = cfg.emissive;
  if (typeof cfg.morphAmp === 'number') target.morphAmp = cfg.morphAmp;
  if (typeof cfg.spinSpeed === 'number') target.spinSpeed = cfg.spinSpeed;
  if (typeof cfg.scale === 'number') target.scale = cfg.scale;
  if (typeof cfg.ringSpread === 'number') target.ringSpread = cfg.ringSpread;

  const lbl = document.getElementById('sculptureHudLabel');
  const sub = document.getElementById('sculptureHudSub');
  if (lbl && cfg.label) lbl.textContent = cfg.label;
  if (sub && cfg.sub) sub.textContent = cfg.sub;
}

if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).RdlSculpture = {
    start: startSculpture,
    stop: stopSculpture,
    update: updateSculpture,
    isRunning: () => running,
  };
}
