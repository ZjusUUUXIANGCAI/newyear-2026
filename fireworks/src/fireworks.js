// 3D 烟花引擎：火箭升空 + 粒子爆炸（菊花/牡丹/垂柳/礼花/环/终极）+ 自动导演 + 水面照明数据
import * as THREE from 'three';
import { rand, pick, clamp, weightedPick } from './config.js';
import { WORLD } from './world.js';

const PALETTE_HEX = {
  gold: ['#ffb347', '#ffd27a', '#fff1c2', '#ff9a3c'],
  blue: ['#4aa8ff', '#7cc8ff', '#cfeaff', '#2f7dff'],
  willow: ['#ffd27a', '#ffbe55', '#ffe9b0', '#ffa93d'],
  colorful: ['#ff4d5a', '#ffd24a', '#5dff9b', '#59b7ff', '#c77dff', '#ffffff', '#ff8ad8'],
  ring: ['#7ee8ff', '#ff7ac8', '#ffffff', '#b69cff'],
  white: ['#ffffff', '#fff3d6', '#ffe9b8'],
};
const PALETTES = {};
for (const k in PALETTE_HEX) PALETTES[k] = PALETTE_HEX[k].map((h) => new THREE.Color(h));

const PARTICLE_VERT = /* glsl */`
attribute vec3 aColor;
attribute float aSize;
attribute float aLife;
attribute float aSeed;
uniform float uPxScale;
uniform float uMaxSize;
varying vec3 vColor;
varying float vLife;
varying float vSeed;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float dist = max(-mv.z, 1.0);
  float size = aSize * (0.55 + 0.45 * aLife);
  gl_PointSize = clamp(size * uPxScale / dist, 1.0, uMaxSize);
  vColor = aColor;
  vLife = aLife;
  vSeed = aSeed;
}
`;

const PARTICLE_FRAG = /* glsl */`
precision highp float;
varying vec3 vColor;
varying float vLife;
varying float vSeed;
uniform float uTime;
void main() {
  if (vLife <= 0.002) discard;
  vec2 uv = gl_PointCoord - 0.5;
  float d = length(uv) * 2.0;
  if (d > 1.0) discard;
  float core = exp(-d * d * 9.0);
  float halo = exp(-d * d * 2.2) * 0.42;
  float shape = core + halo;
  float tw = 0.80 + 0.20 * sin(uTime * 24.0 + vSeed * 47.0);
  vec3 c = vColor;
  // 生命尾段偏暖，像余烬
  c = mix(c, c * vec3(1.15, 0.60, 0.28), smoothstep(0.55, 0.0, vLife) * 0.55);
  float fade = pow(vLife, 1.12);
  float a = shape * fade * tw;
  gl_FragColor = vec4(c * (1.12 + 1.28 * vLife) * tw, a);
}
`;

const TYPE_WEIGHTS = [
  ['chrys', 0.28],
  ['peony', 0.20],
  ['willow', 0.20],
  ['colorful', 0.18],
  ['ring', 0.14],
];

export class Fireworks {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    this.onEvent = null;
    this.MAX = 20000;

    // CPU 粒子字段
    this.pos = new Float32Array(this.MAX * 3);
    this.vel = new Float32Array(this.MAX * 3);
    this.col = new Float32Array(this.MAX * 3);
    this.size = new Float32Array(this.MAX);
    this.life = new Float32Array(this.MAX);
    this.seed = new Float32Array(this.MAX);
    this.age = new Float32Array(this.MAX);
    this.maxLife = new Float32Array(this.MAX);
    this.drag = new Float32Array(this.MAX);
    this.grav = new Float32Array(this.MAX);
    this.emitter = new Uint8Array(this.MAX);
    this.activeIdx = new Int32Array(this.MAX);
    this.freeList = new Int32Array(this.MAX);
    for (let i = 0; i < this.MAX; i++) this.freeList[i] = this.MAX - 1 - i;
    this.activeCount = 0;
    this.freeTop = this.MAX;
    this._colorDirty = false;
    this._dripQ = [];

    // GPU 几何
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.pos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const lifeAttr = new THREE.BufferAttribute(this.life, 1);
    lifeAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(this.col, 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    const sizeAttr = new THREE.BufferAttribute(this.size, 1);
    sizeAttr.setUsage(THREE.DynamicDrawUsage);
    const seedAttr = new THREE.BufferAttribute(this.seed, 1);
    seedAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr);
    geo.setAttribute('aColor', colAttr);
    geo.setAttribute('aSize', sizeAttr);
    geo.setAttribute('aLife', lifeAttr);
    geo.setAttribute('aSeed', seedAttr);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 150, -240), 3000);
    this.geo = geo;
    this.posAttr = posAttr;
    this.lifeAttr = lifeAttr;
    this.colAttr = colAttr;
    this.sizeAttr = sizeAttr;

    this.uniforms = {
      uTime: { value: 0 },
      uPxScale: { value: 1000 },
      uMaxSize: { value: 280 },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      uniforms: this.uniforms,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);

    // 运行时状态
    this.rockets = [];
    this.pending = [];
    this.lights = [];
    this.auto = false;
    this.celebrating = false;
    this.timer = 1.2;
    this.sinceFinale = 0;
    this.time = 0;

    this._lightOut = [];
    for (let i = 0; i < 6; i++) this._lightOut.push({ pos: new THREE.Vector3(), col: new THREE.Vector3() });
    this.lightCount = 0;
    this.flashColor = new THREE.Color(0, 0, 0);
    this.flashPos = new THREE.Vector3(0, 150, -140);
    this.flashAmount = 0;
  }

  setQuality(q) {
    this.q = q;
    this.uniforms.uMaxSize.value = 280;
  }

  setViewport(heightPx, fovDeg) {
    this.uniforms.uPxScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 180 / 2));
  }

  /* ---------------- 粒子池 ---------------- */
  spawn(x, y, z, vx, vy, vz, c, bright, size, life, drag, grav, emitter) {
    if (this.freeTop <= 0) return -1;
    const id = this.freeList[--this.freeTop];
    const i3 = id * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.col[i3] = c.r * bright; this.col[i3 + 1] = c.g * bright; this.col[i3 + 2] = c.b * bright;
    this.size[id] = size * 1.42;
    this.age[id] = 0;
    this.maxLife[id] = life;
    this.life[id] = 1;
    this.seed[id] = Math.random();
    this.drag[id] = drag;
    this.grav[id] = grav;
    this.emitter[id] = emitter ? 1 : 0;
    this.activeIdx[this.activeCount++] = id;
    this._colorDirty = true;
    return id;
  }

  _killAt(i) {
    const id = this.activeIdx[i];
    const last = --this.activeCount;
    this.activeIdx[i] = this.activeIdx[last];
    this.freeList[this.freeTop++] = id;
    this.life[id] = 0;
    this.age[id] = 0;
    this.maxLife[id] = 0;
    this.emitter[id] = 0;
    this._colorDirty = true;
  }

  _dir() {
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const s = Math.sqrt(Math.max(0, 1 - u * u));
    return [s * Math.cos(th), u, s * Math.sin(th)];
  }

  _sphere(x, y, z, palName, n, R, k, o = {}) {
    const pal = PALETTES[palName];
    const count = Math.max(8, Math.round(n * 1.5 * this.q.burstScale));
    const lifeMin = o.lifeMin ?? 1.9, lifeMax = o.lifeMax ?? 2.5;
    const sizeMin = o.sizeMin ?? 1.25, sizeMax = o.sizeMax ?? 2.25;
    const grav = o.grav ?? 6.0;
    const brightMul = o.bright ?? 1;
    const emitChance = o.emitterChance ?? 0;
    for (let i = 0; i < count; i++) {
      const d = this._dir();
      const v0 = R * k * rand(0.84, 1.08);
      const c = pick(pal);
      const emit = emitChance && Math.random() < emitChance ? 1 : 0;
      this.spawn(x, y, z, d[0] * v0, d[1] * v0, d[2] * v0, c, rand(0.72, 1.28) * brightMul,
        rand(sizeMin, sizeMax), rand(lifeMin, lifeMax), k, grav, emit);
    }
  }

  _ring(x, y, z, palName, n, R, k, o = {}) {
    const pal = PALETTES[palName];
    const count = Math.max(10, Math.round(n * 1.4 * this.q.burstScale));
    // 平面法线大致朝向观众，带随机倾斜
    const nx = rand(-0.38, 0.38), ny = rand(-0.3, 0.3), nz = 1;
    const nl = Math.hypot(nx, ny, nz);
    const N = [nx / nl, ny / nl, nz / nl];
    // u = normalize(cross(N, up))
    let ux = N[2], uy = 0, uz = -N[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    // v = cross(N, u)
    const vx = N[1] * uz - N[2] * uy;
    const vy = N[2] * ux - N[0] * uz;
    const vz = N[0] * uy - N[1] * ux;
    const lifeMin = o.lifeMin ?? 1.7, lifeMax = o.lifeMax ?? 2.2;
    const grav = o.grav ?? 4.6;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.06, 0.06);
      const ca = Math.cos(a), sa = Math.sin(a);
      const dx = ux * ca + vx * sa, dy = uy * ca + vy * sa, dz = uz * ca + vz * sa;
      const v0 = R * k * rand(0.9, 1.08);
      const thick = rand(-1, 1) * R * k * 0.07;
      const c = pick(pal);
      this.spawn(x, y, z, dx * v0 + N[0] * thick, dy * v0 + N[1] * thick, dz * v0 + N[2] * thick, c, rand(0.8, 1.22),
        rand(o.sizeMin ?? 1.2, o.sizeMax ?? 1.9), rand(lifeMin, lifeMax), k, grav, 0);
    }
  }

  /* ---------------- 爆炸 ---------------- */
  explode(type, x, y, z) {
    const WHITE = PALETTES.white;
    const flashSize = type === 'finale' ? 64 : (type === 'peony' ? 42 : 36);
    this.spawn(x, y, z, 0, 0, 0, pick(WHITE), 1.8, flashSize, 0.18, 0, 0, 0);
    // 彩色柔光核：几粒大尺寸软光斑，让爆心更有体积感（不做过曝白盘）
    const coreC = type === 'peony' ? PALETTES.blue[0] : type === 'ring' ? PALETTES.ring[0]
      : type === 'colorful' ? PALETTES.colorful[1] : PALETTES.gold[1];
    for (let k = 0; k < 5; k++) {
      this.spawn(x + rand(-3, 3), y + rand(-3, 3), z + rand(-3, 3), rand(-2, 2), rand(-2, 2), 0, coreC, 1.05, rand(14, 26), rand(0.32, 0.55), 0, 0, 0);
    }

    let strength = 1.0, dur = 1.6;
    switch (type) {
      case 'chrys':
        this._sphere(x, y, z, 'gold', 152, 31, 1.5, { lifeMin: 2.0, lifeMax: 2.7, grav: 6.5 });
        this._sphere(x, y, z, 'white', 30, 44, 1.75, { lifeMin: 0.55, lifeMax: 0.9, sizeMin: 0.75, sizeMax: 1.25, grav: 3.5, bright: 1.15 });
        this._sphere(x, y, z, 'white', 20, 12, 2.4, { lifeMin: 0.45, lifeMax: 0.8, sizeMin: 1.3, sizeMax: 2.0, grav: 3, bright: 1.25 });
        break;
      case 'peony':
        this._sphere(x, y, z, 'blue', 128, 27, 1.65, { lifeMin: 1.6, lifeMax: 2.1, grav: 5.5, bright: 1.12 });
        this._sphere(x, y, z, 'white', 26, 38, 2.0, { lifeMin: 0.5, lifeMax: 0.8, sizeMin: 0.75, sizeMax: 1.2, grav: 3.5, bright: 1.15 });
        this._sphere(x, y, z, 'white', 18, 11, 2.3, { lifeMin: 0.5, lifeMax: 0.85, sizeMin: 1.6, sizeMax: 2.6, grav: 4, bright: 1.2 });
        break;
      case 'willow':
        this._sphere(x, y, z, 'willow', 122, 30, 1.0, { lifeMin: 3.6, lifeMax: 4.9, grav: 14.5, sizeMin: 1.05, sizeMax: 1.85, emitterChance: 0.16 });
        this._sphere(x, y, z, 'white', 18, 13, 2.3, { lifeMin: 0.5, lifeMax: 0.8, sizeMin: 1.4, sizeMax: 2.2, grav: 3.5, bright: 1.15 });
        dur = 2.2;
        break;
      case 'colorful':
        this._sphere(x, y, z, 'colorful', 162, 30, 1.55, { lifeMin: 1.9, lifeMax: 2.5, grav: 6.0 });
        this._sphere(x, y, z, 'white', 30, 43, 1.8, { lifeMin: 0.55, lifeMax: 0.9, sizeMin: 0.75, sizeMax: 1.25, grav: 3.5, bright: 1.1 });
        this._sphere(x, y, z, 'white', 18, 12, 2.4, { lifeMin: 0.45, lifeMax: 0.8, sizeMin: 1.4, sizeMax: 2.2, grav: 3.5, bright: 1.2 });
        break;
      case 'ring':
        this._ring(x, y, z, 'ring', 96, 28, 1.75, { lifeMin: 1.7, lifeMax: 2.2, grav: 4.6 });
        this._sphere(x, y, z, 'white', 18, 8, 2.0, { lifeMin: 0.7, lifeMax: 1.0, sizeMin: 1.7, sizeMax: 2.6, grav: 3 });
        break;
      case 'finale':
        strength = 2.4; dur = 2.8;
        this._sphere(x, y, z, 'gold', 264, 54, 1.45, { lifeMin: 2.2, lifeMax: 3.1, grav: 6.5, sizeMin: 1.3, sizeMax: 2.4 });
        this._sphere(x, y, z, 'colorful', 184, 38, 1.6, { lifeMin: 1.8, lifeMax: 2.4, grav: 6.0 });
        this._ring(x, y, z, 'ring', 110, 46, 1.8, { lifeMin: 1.8, lifeMax: 2.3, grav: 4.5 });
        this._sphere(x, y, z, 'willow', 112, 48, 1.0, { lifeMin: 3.8, lifeMax: 4.9, grav: 14, emitterChance: 0.2 });
        this._sphere(x, y, z, 'white', 132, 62, 2.1, { lifeMin: 0.9, lifeMax: 1.4, sizeMin: 0.85, sizeMax: 1.35, grav: 4 });
        this._sphere(x, y, z, 'white', 60, 74, 1.9, { lifeMin: 0.6, lifeMax: 1.0, sizeMin: 0.8, sizeMax: 1.3, grav: 3.5, bright: 1.15 });
        this._sphere(x, y, z, 'white', 30, 18, 2.5, { lifeMin: 0.5, lifeMax: 0.9, sizeMin: 1.5, sizeMax: 2.4, grav: 3.5, bright: 1.25 });
        break;
      default:
        this._sphere(x, y, z, 'gold', 110, 30, 1.5, {});
    }

    const baseC = type === 'peony' ? PALETTES.blue[0]
      : type === 'ring' ? PALETTES.ring[0]
        : type === 'colorful' ? PALETTES.colorful[1]
          : PALETTES.gold[0];
    this.lights.push({
      pos: new THREE.Vector3(x, y, z),
      baseCol: new THREE.Vector3(baseC.r, baseC.g, baseC.b),
      t: 0, dur, strength,
    });
    if (this.lights.length > 24) this.lights.shift();
    if (this.onEvent) this.onEvent('boom', { type, x, y, z, strength });
  }

  /* ---------------- 火箭 ---------------- */
  launch(target, opts = {}) {
    const sx = clamp(target.x + rand(-70, 70), -390, 390);
    const sy = 1.0;
    const sz = WORLD.launchZ + rand(-12, 12);
    const T = clamp(0.85 + (target.y - sy) / 260, 0.9, 1.75);
    const g = 22;
    const vy = (target.y - sy + 0.5 * g * T * T) / T;
    const vx = (target.x - sx) / T;
    const vz = (target.z - sz) / T;
    const type = opts.type || weightedPick(TYPE_WEIGHTS);
    this.rockets.push({ x: sx, y: sy, z: sz, vx, vy, vz, g, t: 0, T, type, trailAcc: 0 });
    if (this.onEvent) this.onEvent('launch', { x: sx, z: sz, T });
  }

  _updateRockets(dt) {
    const GOLD = PALETTES.gold, WHITE = PALETTES.white;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt;
      r.vy -= r.g * dt;
      r.x += r.vx * dt; r.y += r.vy * dt; r.z += r.vz * dt;
      r.trailAcc += dt;
      let guard = 0;
      while (r.trailAcc > 0.016 && guard++ < 6) {
        r.trailAcc -= 0.016;
        this.spawn(
          r.x + rand(-0.7, 0.7), r.y + rand(-0.7, 0.7), r.z + rand(-0.7, 0.7),
          rand(-2.0, 2.0) - r.vx * 0.05, rand(-3.0, 0.6) - r.vy * 0.015, rand(-2.0, 2.0),
          pick(GOLD), rand(0.4, 0.8), rand(0.95, 1.55), rand(0.4, 0.8), 1.7, 3.5, 0
        );
      }
      // 亮头（别做成月亮）
      this.spawn(r.x, r.y, r.z, 0, 0, 0, pick(WHITE), 1.25, 1.9, 0.06, 0, 0, 0);
      if (r.t >= r.T) {
        this.rockets.splice(i, 1);
        this.explode(r.type, r.x, r.y, r.z);
      }
    }
  }

  /* ---------------- 自动导演 ---------------- */
  startAuto() { this.auto = true; }

  startCelebration() {
    this.celebrating = true;
    this.timer = Math.min(this.timer, 0.4);
    this.sinceFinale = 0;
    this.pending.push({ t: 0.2, fn: () => this.launch({ x: 30, y: 94, z: -240 }, { type: 'finale' }) });
    this.pending.push({ t: 2.0, fn: () => this.launch({ x: -135, y: 84, z: -255 }, { type: 'chrys' }) });
    this.pending.push({ t: 2.25, fn: () => this.launch({ x: 140, y: 86, z: -250 }, { type: 'chrys' }) });
    this.pending.push({ t: 2.6, fn: () => this.launch({ x: 10, y: 90, z: -235 }, { type: 'willow' }) });
    this.pending.push({ t: 3.1, fn: () => this.launch({ x: -95, y: 80, z: -265 }, { type: 'ring' }) });
    this.pending.push({ t: 3.3, fn: () => this.launch({ x: 105, y: 84, z: -255 }, { type: 'colorful' }) });
  }

  _autoLaunch() {
    const cel = this.celebrating;
    // 按仰角反推高度：把整朵烟花保持在画面天空区域（约 11°~22° 仰角），远近自然产生视差大小
    const z = rand(-305, -170);
    const d = Math.max(60, -29.4 - z);
    const elev = rand(0.22, 0.36);
    const x = rand(-0.58, 0.58) * d;
    const y = 4 + d * Math.tan(elev);
    this.launch({ x, y, z });
    this.sinceFinale++;

    // 多发齐射
    if (Math.random() < (cel ? 0.34 : 0.16)) {
      const extra = 1 + (Math.random() < 0.4 ? 1 : 0);
      for (let k = 0; k < extra; k++) {
        const ez = rand(-305, -170);
        const ed = Math.max(60, -29.4 - ez);
        const ex = clamp(x + rand(-140, 140), -0.60 * ed, 0.60 * ed);
        const ey = 4 + ed * Math.tan(rand(0.22, 0.36));
        const d = rand(0.12, 0.36) + k * rand(0.06, 0.16);
        this.pending.push({ t: d, fn: () => this.launch({ x: ex, y: ey, z: ez }) });
      }
    }

    // 终极烟花
    const needFinale = cel ? this.sinceFinale >= 8 : this.sinceFinale >= 15;
    if (needFinale) {
      this.sinceFinale = 0;
      const fz = rand(-272, -215), fd = Math.max(60, -29.4 - fz);
      const fx = rand(-0.34, 0.34) * fd, fy = 4 + fd * Math.tan(rand(0.27, 0.37));
      this.pending.push({ t: 0.35, fn: () => this.launch({ x: fx, y: fy, z: fz }, { type: 'finale' }) });
      this.timer = cel ? rand(1.5, 2.3) : rand(2.0, 3.0);
    } else {
      this.timer = cel ? rand(0.42, 1.05) : rand(0.7, 1.75);
      if (Math.random() < 0.12) this.timer += rand(0.8, 1.6); // 偶尔留口气
    }
  }

  /* ---------------- 主更新 ---------------- */
  update(dt, time) {
    this.time = time;
    this.uniforms.uTime.value = time;
    const dtc = Math.min(Math.max(dt, 0), 0.05);
    const moving = dtc > 0;

    if (moving) {
      // 延时队列
      for (let i = this.pending.length - 1; i >= 0; i--) {
        const p = this.pending[i];
        p.t -= dtc;
        if (p.t <= 0) { this.pending.splice(i, 1); p.fn(); }
      }
      // 自动导演
      if (this.auto) {
        this.timer -= dtc;
        if (this.timer <= 0) this._autoLaunch();
      }
      this._updateRockets(dtc);

      // 粒子积分
      const drips = this._dripQ;
      drips.length = 0;
      let i = 0;
      while (i < this.activeCount) {
        const id = this.activeIdx[i];
        const age = (this.age[id] += dtc);
        const ml = this.maxLife[id];
        if (age >= ml) { this._killAt(i); continue; }
        const k = this.drag[id];
        const damp = Math.exp(-k * dtc);
        const ix = id * 3;
        const vx = this.vel[ix] * damp;
        const vy = this.vel[ix + 1] * damp - this.grav[id] * dtc;
        const vz = this.vel[ix + 2] * damp;
        this.vel[ix] = vx; this.vel[ix + 1] = vy; this.vel[ix + 2] = vz;
        this.pos[ix] += vx * dtc; this.pos[ix + 1] += vy * dtc; this.pos[ix + 2] += vz * dtc;
        this.life[id] = 1 - age / ml;
        if (this.emitter[id] && Math.random() < dtc * 9) {
          drips.push(id, vx, vy, vz);
        }
        i++;
      }
      // 垂柳滴落
      const GOLD = PALETTES.gold;
      for (let j = 0; j < drips.length; j += 4) {
        const id = drips[j];
        const ix = id * 3;
        this.spawn(
          this.pos[ix] + rand(-1.5, 1.5), this.pos[ix + 1] + rand(-1, 1), this.pos[ix + 2] + rand(-1.5, 1.5),
          rand(-2, 2) + drips[j + 1] * 0.15, rand(-4, 0) + drips[j + 2] * 0.15, rand(-2, 2),
          pick(GOLD), rand(0.45, 0.9), rand(0.9, 1.4), rand(0.7, 1.3), 1.4, 6.5, 0
        );
      }

      // 爆炸照明衰减
      const ls = this.lights;
      for (let j = ls.length - 1; j >= 0; j--) {
        ls[j].t += dtc;
        if (ls[j].t >= ls[j].dur) ls.splice(j, 1);
      }
      this._updateLightOutput();
    }

    // 上传 GPU
    this.posAttr.needsUpdate = true;
    this.lifeAttr.needsUpdate = true;
    if (this._colorDirty) {
      this.colAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
      this._colorDirty = false;
    }
  }

  _updateLightOutput() {
    const ls = this.lights;
    let count = 0;
    const fc = this.flashColor;
    fc.setRGB(0, 0, 0);
    let bestF = 0;
    for (let i = ls.length - 1; i >= 0 && count < 6; i--) {
      const l = ls[i];
      const f = Math.pow(Math.max(0, 1 - l.t / l.dur), 1.15) * l.strength;
      if (f <= 0.001) continue;
      const o = this._lightOut[count++];
      o.pos.copy(l.pos);
      o.col.copy(l.baseCol).multiplyScalar(f * 1.35);
    }
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i];
      const f = Math.pow(Math.max(0, 1 - l.t / l.dur), 1.15) * l.strength;
      fc.r += l.baseCol.x * f; fc.g += l.baseCol.y * f; fc.b += l.baseCol.z * f;
      if (f > bestF) { bestF = f; this.flashPos.copy(l.pos); }
    }
    fc.multiplyScalar(0.35);
    this.lightCount = count;
    this.flashAmount = clamp(fc.r * 0.45 + fc.g * 0.85 + fc.b * 0.35, 0, 1.8);
    this.flashActive = bestF > 0.01;
  }

  getLights() {
    const out = [];
    for (let i = 0; i < this.lightCount; i++) out.push(this._lightOut[i]);
    return out;
  }

  clear() {
    this.activeCount = 0;
    this.freeTop = this.MAX;
    for (let i = 0; i < this.MAX; i++) {
      this.freeList[i] = this.MAX - 1 - i;
      this.life[i] = 0; this.age[i] = 0; this.maxLife[i] = 0; this.emitter[i] = 0;
    }
    this.rockets.length = 0;
    this.pending.length = 0;
    this.lights.length = 0;
    this.lightCount = 0;
    this.flashColor.setRGB(0, 0, 0);
    this.flashAmount = 0;
    this.flashActive = false;
    this._colorDirty = true;
  }
}