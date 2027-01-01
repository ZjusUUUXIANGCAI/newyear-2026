// 世界坐标、渲染器、相机、夜空穹顶、星点、雾
import * as THREE from 'three';

// ---- 全局空间约定（单位：米，观众位于 +z 一侧，面向 -z 看对岸城市）----
export const WORLD = {
  waterY: 0,              // 江面高度
  shoreZ: -400,           // 对岸城市水岸线 z
  promenadeZ: -34,        // 近岸观景平台临水边缘（护栏）z
  promenadeBackZ: 120,     // 观景平台向后延伸
  promenadeHalfW: 2200,      // 观景步道沿江延伸到 ±2200m（左右平视看不到尽头）    // 观景平台半宽
  deckY: 2.2,             // 观景台地面高度
  railingH: 1.1,          // 护栏高度
  eyeY: 3.88,             // 人眼高度（deckY + 1.68）
  camHome: { x: 0, y: 3.88, z: -29.4, yaw: 0, pitch: 0.105, fov: 56 },
  launchZ: -352,          // 烟花发射点 z（对岸水线前的江面驳船）
  cityMinX: -960,         // 城市横向范围（供水面倒影轮廓纹理使用）
  cityMaxX: 960,
  skyRadius: 5200,
  fogColor: 0x0a1528,
  fogDensity: 0.00052,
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
uniform float uStars;
uniform vec3 uZenith;
uniform vec3 uUpper;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uCloudCol;
uniform vec3 uCloudLit;
uniform vec3 uFlashCol;
uniform float uFlash;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(11.3, 7.1); a *= 0.5; }
  return v;
}

void main() {
  vec3 d = normalize(vDir);
  float h = clamp(d.y, -0.08, 1.0);

  // 夜空四段渐变：地平线微亮 → 中层深蓝 → 天顶近黑
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.14, h));
  col = mix(col, uUpper, smoothstep(0.10, 0.42, h));
  col = mix(col, uZenith, smoothstep(0.36, 0.95, h));

  // 城市方向的光污染辉光带（地平线附近，朝向 -z 最强，左右略微衰减）
  float towardCity = clamp(-d.z, 0.0, 1.0);
  float side = smoothstep(0.55, 1.0, 1.0 - abs(d.x) * 0.55);
  float band = exp(-pow(max(h, 0.0) * 11.0, 1.3)) * (0.18 + 0.82 * pow(towardCity, 2.2)) * side;
  col += uGlow * band;

  // 长曝光薄云：斜向拉长的 FBM，靠近城市方向被灯光染成暖琥珀灰
  if (uClouds > 0.5 && h > 0.01) {
    vec2 uv = d.xz / (d.y + 0.17);
    // 沿东南-西北方向拉长的条纹云
    vec2 q = vec2(uv.x * 0.55 + uv.y * 0.24, uv.y * 1.45 - uv.x * 0.22);
    float c = fbm(q * 1.25 + vec2(uTime * 0.0045, uTime * 0.0012));
    float c2 = fbm(q * 3.1 - vec2(uTime * 0.006, 0.0));
    c = smoothstep(0.38, 0.80, c * 0.82 + c2 * 0.18);
    c *= smoothstep(0.01, 0.14, h) * (1.0 - smoothstep(0.62, 1.0, h));
    vec3 cloud = mix(uCloudCol, uCloudLit, clamp(pow(towardCity, 1.3) * (0.55 + 0.65 * band), 0.0, 1.0));
    col = mix(col, cloud, c * 0.86);
  }

  // 烟花爆炸照亮夜空：整体轻微提亮 + 天顶方向柔和泛光
  if (uFlash > 0.001) {
    float lift = 0.30 + 0.70 * smoothstep(-0.05, 0.55, h);
    col += uFlashCol * uFlash * 0.032 * lift;
  }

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
  // 地平线附近被城市光污染洗淡
  float elev = normalize(position).y;
  float vis = smoothstep(0.06, 0.34, elev);
  vColor = aColor * vis;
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
  float a = exp(-d * d * 4.6) * vTw;
  gl_FragColor = vec4(vColor * (0.35 + 0.85 * vTw), a);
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
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(WORLD.fogColor, WORLD.fogDensity);

  const camera = new THREE.PerspectiveCamera(WORLD.camHome.fov, 16 / 9, 0.3, 9000);
  camera.position.set(WORLD.camHome.x, WORLD.camHome.y, WORLD.camHome.z);

  /* ---------- 天空穹顶 ---------- */
  const skyUniforms = {
    uTime: { value: 0 },
    uClouds: { value: quality.clouds ? 1 : 0 },
    uZenith: { value: new THREE.Color(0x01040e) },
    uUpper: { value: new THREE.Color(0x050f24) },
    uMid: { value: new THREE.Color(0x081731) },
    uHorizon: { value: new THREE.Color(0x122747) },
    uGlow: { value: new THREE.Color(0x7a3e1e).multiplyScalar(0.42) },
    uCloudCol: { value: new THREE.Color(0x24314e) },
    uCloudLit: { value: new THREE.Color(0x8a6848) },
    uFlashCol: { value: new THREE.Color(0x000000) },
    uFlash: { value: 0 },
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
  const sky = new THREE.Mesh(new THREE.SphereGeometry(WORLD.skyRadius, 48, 28), skyMat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);

  /* ---------- 星点 ---------- */
  const STAR_MAX = 2000;
  const starPos = new Float32Array(STAR_MAX * 3);
  const starSize = new Float32Array(STAR_MAX);
  const starPhase = new Float32Array(STAR_MAX);
  const starSpeed = new Float32Array(STAR_MAX);
  const starColor = new Float32Array(STAR_MAX * 3);
  const tmpC = new THREE.Color();
  const starR = WORLD.skyRadius * 0.94;
  for (let i = 0; i < STAR_MAX; i++) {
    const u = rand(0.02, 1);
    const y = Math.pow(u, 0.9);
    const th = rand(0, Math.PI * 2);
    const rr = Math.sqrt(Math.max(0, 1 - y * y)) * starR;
    starPos[i * 3] = Math.cos(th) * rr;
    starPos[i * 3 + 1] = y * starR;
    starPos[i * 3 + 2] = Math.sin(th) * rr;
    const big = Math.random() < 0.045;
    starSize[i] = big ? rand(1.8, 2.7) : rand(0.55, 1.4);
    starPhase[i] = rand(0, 6.28);
    starSpeed[i] = rand(0.35, 1.4);
    const warm = Math.random() < 0.16;
    tmpC.set(warm ? 0xffe6c2 : (Math.random() < 0.42 ? 0xbcd2ff : 0xffffff));
    const b = rand(0.28, 0.9);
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
  starGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 6000);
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

  function rand(a, b) { return a + Math.random() * (b - a); }

  const state = { quality };

  function setQuality(q) {
    state.quality = q;
    skyUniforms.uClouds.value = q.clouds ? 1 : 0;
    const dpr = Math.min(window.devicePixelRatio || 1, q.pixelRatio);
    starUniforms.uDpr.value = dpr;
    starGeo.setDrawRange(0, Math.max(200, Math.floor(STAR_MAX * q.starsRatio)));
  }

  // flashCol: THREE.Color-like（或多光源叠加后的颜色）；amount: 0..~2
  function update(time, flashCol, flashAmount) {
    skyUniforms.uTime.value = time;
    starUniforms.uTime.value = time;
    if (flashCol) skyUniforms.uFlashCol.value.copy(flashCol); else skyUniforms.uFlashCol.value.setRGB(0, 0, 0);
    skyUniforms.uFlash.value = flashAmount || 0;
    sky.position.copy(camera.position);
    // 星点跟随相机，始终无限远
    stars.position.copy(camera.position);
  }

  return { renderer, scene, camera, sky, stars, skyUniforms, setQuality, update };
}