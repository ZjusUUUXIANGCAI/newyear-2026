// 世界与天空：渲染器、相机、夜空穹顶、星点、雾
import * as THREE from 'three';

export const WORLD = {
  shoreZ: -300,   // 城市水岸线
  launchZ: -238,  // 烟花发射点 z
  fogColor: new THREE.Color(0x050a19),
};

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */`
precision highp float;
varying vec3 vDir;
uniform float uTime;
uniform float uClouds;
uniform vec3 uZenith;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uFlash;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.06, 1.0);
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.20, h));
  col = mix(col, uZenith, smoothstep(0.16, 0.78, h));

  // 城市方向的暖色光晕（地平线附近）
  float towardCity = clamp(-d.z, 0.0, 1.0);
  float band = exp(-pow(max(h, 0.0) * 13.0, 1.35)) * (0.25 + 0.75 * pow(towardCity, 2.0));
  col += uGlow * band;

  // 缓慢漂移的薄云
  if (uClouds > 0.5 && h > 0.015) {
    vec2 uv = d.xz / (d.y + 0.16) * 0.5;
    float c = fbm(uv * 1.4 + vec2(uTime * 0.006, uTime * 0.0016));
    c = smoothstep(0.55, 0.9, c) * smoothstep(0.015, 0.2, h);
    col += vec3(0.022, 0.033, 0.058) * c * (0.3 + 0.7 * pow(towardCity, 1.4));
  }

  // 烟花爆炸照亮夜空（克制，别把夜空洗白）
  col += uFlash * (0.010 + 0.028 * exp(-dot(d, normalize(vec3(0.0, 0.42, -1.0))) * 0.5)) * (0.35 + 0.65 * smoothstep(0.0, 0.45, h));

  gl_FragColor = vec4(col, 1.0);
}
`;

const STAR_VERT = /* glsl */`
attribute float aSize;
attribute float aPhase;
attribute float aSpeed;
attribute vec3 aColor;
uniform float uTime;
uniform float uDpr;
varying float vTw;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vColor = aColor;
  vTw = 0.55 + 0.45 * sin(uTime * aSpeed + aPhase);
  gl_PointSize = aSize * uDpr;
}
`;

const STAR_FRAG = /* glsl */`
precision highp float;
varying float vTw;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 4.5) * vTw;
  gl_FragColor = vec4(vColor * (0.4 + 0.9 * vTw), a);
}
`;

export function createWorld(canvas, quality) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
    stencil: false,
    depth: true,
  });
  renderer.setClearColor(0x02040c, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(WORLD.fogColor.getHex(), 0.00042);

  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 7000);

  /* ---------- 天空穹顶 ---------- */
  const skyUniforms = {
    uTime: { value: 0 },
    uClouds: { value: quality.clouds ? 1 : 0 },
    uZenith: { value: new THREE.Color(0x01030e) },
    uMid: { value: new THREE.Color(0x041233) },
    uHorizon: { value: new THREE.Color(0x0c2460) },
    uGlow: { value: new THREE.Color(0x4a2410).multiplyScalar(0.24) },
    uFlash: { value: new THREE.Color(0x000000) },
  };
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(4200, 40, 24), skyMat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);

  /* ---------- 星点 ---------- */
  const STAR_MAX = 1800;
  const starPos = new Float32Array(STAR_MAX * 3);
  const starSize = new Float32Array(STAR_MAX);
  const starPhase = new Float32Array(STAR_MAX);
  const starSpeed = new Float32Array(STAR_MAX);
  const starColor = new Float32Array(STAR_MAX * 3);
  const tmpC = new THREE.Color();
  for (let i = 0; i < STAR_MAX; i++) {
    const u = rand(0.02, 1);              // 上半球为主，地平线附近更密
    const y = Math.pow(u, 0.85);
    const th = rand(0, Math.PI * 2);
    const rr = Math.sqrt(Math.max(0, 1 - y * y)) * 3900;
    starPos[i * 3] = Math.cos(th) * rr;
    starPos[i * 3 + 1] = y * 3900;
    starPos[i * 3 + 2] = Math.sin(th) * rr;
    const big = Math.random() < 0.05;
    starSize[i] = big ? rand(1.9, 2.8) : rand(0.6, 1.45);
    starPhase[i] = rand(0, 6.28);
    starSpeed[i] = rand(0.35, 1.4);
    const warm = Math.random() < 0.18;
    tmpC.set(warm ? 0xffe6c2 : (Math.random() < 0.4 ? 0xbcd2ff : 0xffffff));
    const b = rand(0.32, 0.95);
    starColor[i * 3] = tmpC.r * b;
    starColor[i * 3 + 1] = tmpC.g * b;
    starColor[i * 3 + 2] = tmpC.b * b;
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSize, 1));
  starGeo.setAttribute('aPhase', new THREE.BufferAttribute(starPhase, 1));
  starGeo.setAttribute('aSpeed', new THREE.BufferAttribute(starSpeed, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColor, 3));
  starGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000);
  const starUniforms = {
    uTime: { value: 0 },
    uDpr: { value: Math.min(window.devicePixelRatio || 1, quality.pixelRatio) },
  };
  const starMat = new THREE.ShaderMaterial({
    vertexShader: STAR_VERT,
    fragmentShader: STAR_FRAG,
    uniforms: starUniforms,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;
  stars.renderOrder = -90;
  scene.add(stars);

  // 依赖简单的 rand / 无用符号避免 lint 报错
  function rand(a, b) { return a + Math.random() * (b - a); }

  const state = { quality };

  function setQuality(q) {
    state.quality = q;
    skyUniforms.uClouds.value = q.clouds ? 1 : 0;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    starUniforms.uDpr.value = dpr;
    starGeo.setDrawRange(0, Math.max(200, Math.floor(STAR_MAX * q.starsRatio)));
  }

  function update(time, flash) {
    skyUniforms.uTime.value = time;
    starUniforms.uTime.value = time;
    if (flash) skyUniforms.uFlash.value.copy(flash); else skyUniforms.uFlash.value.setRGB(0, 0, 0);
    sky.position.copy(camera.position);
  }

  return { renderer, scene, camera, sky, stars, skyUniforms, setQuality, update };
}
