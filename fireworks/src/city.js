// 城市天际线：程序化楼群 + 窗灯着色器 + 岸线灯火 + 用于江面倒影的 1D 灯光轮廓纹理
import * as THREE from 'three';
import { rand } from './config.js';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITY_VERT = /* glsl */`
attribute float aSeed;
attribute float aFace;
attribute float aTop;
varying vec3 vWorld;
varying vec2 vUv;
varying float vSeed;
varying float vFace;
varying float vTop;
varying float vDist;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  vWorld = wp.xyz;
  vUv = uv;
  vSeed = aSeed;
  vFace = aFace;
  vTop = aTop;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const CITY_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec2 vUv;
varying float vSeed;
varying float vFace;
varying float vTop;
varying float vDist;
uniform float uTime;
uniform vec3 uFog;
uniform vec3 uFlashPos;
uniform vec3 uFlashCol;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash1(float n) { return fract(sin(n * 78.233) * 43758.5453); }

void main() {
  vec3 col;
  if (vFace > 0.5) {
    // 屋顶：深色 + 边缘微亮
    col = vec3(0.014, 0.020, 0.040);
    float edge = smoothstep(0.46, 0.5, max(abs(vUv.x - 0.05), abs(vUv.y - 0.05)));
    col += vec3(0.05, 0.07, 0.12) * edge;
  } else {
    // 墙面基色（上深下浅，带一点点蓝调）
    float hN = clamp(vUv.y / max(vTop, 1.0), 0.0, 1.0);
    col = mix(vec3(0.030, 0.046, 0.088), vec3(0.011, 0.018, 0.038), hN);

    // 窗格：约 3m 宽 x 3.4m 高
    vec2 g = vec2(vUv.x / 3.0, vUv.y / 3.4);
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float win = step(0.16, f.x) * step(f.x, 0.84) * step(0.22, f.y) * step(f.y, 0.82);

    float r = hash(cell + vec2(vSeed * 91.7, vSeed * 37.3));
    float r2 = hash(cell.yx * 1.7 + vSeed * 11.0 + 4.2);
    float r3 = hash(cell * 0.73 + vSeed * 3.1);

    float lit = step(0.60, r);
    // 整层/整列的随机熄灭，打破机械感
    float colOff = step(0.74, hash(vec2(floor(cell.x * 0.31), vSeed * 7.1)));
    float rowOff = step(0.80, hash(vec2(floor(cell.y * 0.27), vSeed * 3.7 + 9.0)));
    lit *= (1.0 - colOff * 0.55) * (1.0 - rowOff * 0.6);
    // 极少数窗会缓慢明灭，像有人走来走去
    float flicker = step(0.965, r2) * (0.5 + 0.5 * sin(uTime * (1.5 + r3 * 3.0) + r * 30.0));
    lit = clamp(lit + flicker * 0.6, 0.0, 1.0);

    vec3 warm = vec3(1.0, 0.70, 0.36);
    vec3 cool = vec3(0.62, 0.78, 1.0);
    vec3 wcol = mix(warm, cool, step(0.78, r2));
    float bright = (0.32 + 0.62 * fract(r * 7.31)) * (0.75 + 0.45 * hash1(vSeed * 1.7));
    // 每栋楼的整体亮度气质不同：有些大楼下班了，有些灯火通明
    float bMood = 0.35 + 0.85 * hash1(vSeed * 2.31);

    col = mix(col, vec3(0.024, 0.038, 0.072), win * (1.0 - lit));
    col += wcol * win * lit * bright * 0.70 * bMood;

    // 高楼顶部冠灯
    if (vTop > 95.0) {
      float crown = step(vTop - 4.5, vUv.y);
      float seg = step(0.82, hash(vec2(floor(vUv.x / 2.2), vSeed)));
      col += vec3(1.0, 0.82, 0.55) * crown * seg * 0.7;
    }
  }

  // 烟花爆炸瞬间照亮楼体（局部衰减）
  float fd = distance(vWorld, uFlashPos);
  col += uFlashCol * exp(-fd * fd / 16000.0) * 0.55;

  // 远景大气雾化
  float fogF = smoothstep(330.0, 1350.0, vDist);
  col = mix(col, uFog, fogF * 0.8);

  gl_FragColor = vec4(col, 1.0);
}
`;

const SHORE_VERT = /* glsl */`
attribute float aPhase;
attribute float aSize;
varying float vPhase;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vPhase = aPhase;
  gl_PointSize = aSize * (300.0 / max(-mv.z, 20.0)) * 5.0;
}
`;

const SHORE_FRAG = /* glsl */`
precision highp float;
varying float vPhase;
uniform float uTime;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 5.0);
  float tw = 0.75 + 0.25 * sin(uTime * 1.7 + vPhase * 6.28);
  gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * 1.05, a * tw * 0.22);
}
`;

export function createCity() {
  const rng = mulberry32(20270101);
  const R = (a, b) => a + rng() * (b - a);

  const buildings = [];
  function addRow(count, xMin, xMax, zMin, zMax, wMin, wMax, hMin, hMax, tallChance, tallH) {
    for (let i = 0; i < count; i++) {
      const x = R(xMin, xMax);
      const z = R(zMin, zMax);
      const w = R(wMin, wMax);
      const d = R(wMin * 0.9, wMax * 1.1);
      let h = R(hMin, hMax);
      if (rng() < tallChance) h = R(tallH * 0.75, tallH);
      buildings.push({ x, z, w, d, h, seed: rng() * 100 });
    }
  }
  addRow(36, -680, 680, -600, -500, 18, 36, 28, 105, 0.16, 165);
  addRow(32, -560, 560, -470, -390, 13, 28, 26, 118, 0.14, 178);
  addRow(26, -470, 470, -370, -305, 10, 22, 9, 44, 0.12, 96);

  // 两座地标塔楼
  buildings.push({ x: 70, z: -450, w: 22, d: 22, h: 215, seed: 7.77 });
  buildings.push({ x: -165, z: -490, w: 20, d: 20, h: 188, seed: 31.4 });

  // ---- 合并几何 ----
  const pos = [], uv = [], seed = [], face = [], top = [], idx = [];
  function quad(p0, p1, p2, p3, uv0, uv1, uv2, uv3, s, f, t) {
    const base = pos.length / 3;
    pos.push(...p0, ...p1, ...p2, ...p3);
    uv.push(...uv0, ...uv1, ...uv2, ...uv3);
    for (let i = 0; i < 4; i++) { seed.push(s); face.push(f); top.push(t); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  const skyline = new Float32Array(512);
  for (const b of buildings) {
    const { x, z, w, d, h, seed: s } = b;
    const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
    // 四个立面（uv 以米为单位：u 沿墙宽，v 沿高度）
    quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0], [w, 0], [w, h], [0, h], s, 0, h); // +z 面（朝观众）
    quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0], [0, 0], [w, 0], [w, h], [0, h], s, 0, h); // -z
    quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0], [0, 0], [d, 0], [d, h], [0, h], s, 0, h); // -x
    quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1], [0, 0], [d, 0], [d, h], [0, h], s, 0, h); // +x
    // 屋顶
    quad([x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1], [0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5], s, 1, h);

    // 岸线倒影轮廓（纹理 u = x / 1600 + 0.5）
    const uC = (x / 1600 + 0.5) * 512;
    const sigma = Math.max(2.5, (w / 1600) * 512 * 0.9);
    const weight = 0.5 + Math.min(1, h / 160) * 0.65;
    for (let k = -8; k <= 8; k++) {
      const px = Math.round(uC + k * sigma * 0.35);
      if (px < 0 || px >= 512) continue;
      const g = Math.exp(-(k * k) / 18.0);
      skyline[px] += weight * g * 0.26;
    }
  }
  for (let i = 0; i < 512; i++) skyline[i] = Math.min(1, skyline[i] * 0.75 + 0.05); // 基础城市辉光

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
  geo.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(top, 1));
  geo.setIndex(idx);

  const uniforms = {
    uTime: { value: 0 },
    uFog: { value: new THREE.Color(0x071026) },
    uFlashPos: { value: new THREE.Vector3(0, 150, -140) },
    uFlashCol: { value: new THREE.Color(0, 0, 0) },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: CITY_VERT,
    fragmentShader: CITY_FRAG,
    uniforms,
    fog: false,
    side: THREE.DoubleSide, // 屋顶/侧面绕序不敏感，避免背面剔除导致缺面
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh);

  // ---- 岸线灯火（暖色点阵）----
  const shoreCount = 170;
  const sPos = new Float32Array(shoreCount * 3);
  const sPhase = new Float32Array(shoreCount);
  const sSize = new Float32Array(shoreCount);
  for (let i = 0; i < shoreCount; i++) {
    sPos[i * 3] = -560 + (i / (shoreCount - 1)) * 1120 + (rng() - 0.5) * 4;
    sPos[i * 3 + 1] = 2.2 + rng() * 2.2;
    sPos[i * 3 + 2] = -296 + rng() * 4;
    sPhase[i] = rng();
    sSize[i] = 0.6 + rng() * 0.8;
  }
  // 高楼航空障碍灯
  const towers = buildings.filter((b) => b.h > 120);
  const beaconCount = towers.length;
  const bPos = new Float32Array(beaconCount * 3);
  const bPhase = new Float32Array(beaconCount);
  const bSize = new Float32Array(beaconCount);
  towers.forEach((b, i) => {
    bPos[i * 3] = b.x; bPos[i * 3 + 1] = b.h + 1.2; bPos[i * 3 + 2] = b.z;
    bPhase[i] = rng(); bSize[i] = 1.6;
  });

  function makePoints(pArr, phArr, szArr, count, frag) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pArr, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phArr, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(szArr, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: SHORE_VERT,
      fragmentShader: frag,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const p = new THREE.Points(g, m);
    p.frustumCulled = false;
    return p;
  }
  const shorePoints = makePoints(sPos, sPhase, sSize, shoreCount, SHORE_FRAG);
  group.add(shorePoints);

  const beaconFrag = /* glsl */`
    precision highp float;
    varying float vPhase;
    uniform float uTime;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      if (d > 1.0) discard;
      float a = exp(-d * d * 4.0);
      float blink = 0.35 + 0.65 * smoothstep(0.75, 1.0, sin(uTime * 1.4 + vPhase * 6.28) * 0.5 + 0.5);
      gl_FragColor = vec4(vec3(1.0, 0.16, 0.12) * 1.4, a * blink);
    }
  `;
  const beaconPoints = beaconCount ? makePoints(bPos, bPhase, bSize, beaconCount, beaconFrag) : null;
  if (beaconPoints) group.add(beaconPoints);

  // ---- 倒影轮廓纹理 ----
  const profileData = new Uint8Array(512 * 4);
  for (let i = 0; i < 512; i++) {
    const v = Math.round(Math.min(1, skyline[i]) * 255);
    profileData[i * 4] = v;
    profileData[i * 4 + 1] = Math.round(v * 0.82);
    profileData[i * 4 + 2] = Math.round(v * 0.6);
    profileData[i * 4 + 3] = 255;
  }
  const profileTex = new THREE.DataTexture(profileData, 512, 1, THREE.RGBAFormat);
  profileTex.minFilter = THREE.LinearFilter;
  profileTex.magFilter = THREE.LinearFilter;
  profileTex.wrapS = THREE.ClampToEdgeWrapping;
  profileTex.needsUpdate = true;

  function update(time, flash) {
    uniforms.uTime.value = time;
    shorePoints.material.uniforms.uTime.value = time;
    if (beaconPoints) beaconPoints.material.uniforms.uTime.value = time;
    if (flash) {
      uniforms.uFlashPos.value.copy(flash.pos);
      uniforms.uFlashCol.value.copy(flash.col);
    } else {
      uniforms.uFlashCol.value.setRGB(0, 0, 0);
    }
  }

  return { group, profileTex, buildings, update };
}
