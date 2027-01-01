// 江面：实时平面镜像反射（自实现 Reflector 式斜裁剪）+ 程序化波纹 + 纵向拉丝倒影
import * as THREE from 'three';
import { WORLD } from './world.js';

const WATER_VERT = /* glsl */`
uniform mat4 uTextureMatrix;
varying vec3 vWorld;
varying vec4 vReflCoord;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vReflCoord = uTextureMatrix * wp;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec4 vReflCoord;

uniform sampler2D uRefl;
uniform sampler2D uSkyline;
uniform float uTime;
uniform float uShoreZ;
uniform float uPromenadeZ;
uniform float uCityMinX;
uniform float uCityMaxX;
uniform vec3 uFog;
uniform vec3 uLightPos[6];
uniform vec3 uLightCol[6];
uniform int uLightCount;
uniform float uFlash;
uniform vec3 uFlashCol;
uniform int uTaps;

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// 三层波纹高度：大涌浪(~45m) / 中波纹(~9m) / 细碎(~1.8m)，各层向不同方向缓慢流动
float waveBig(vec2 p, float t) { return vnoise(p * 0.021 + vec2(t * 0.020, t * 0.008) + vec2(13.1, 4.7)); }
float waveMid(vec2 p, float t) { return vnoise(p * vec2(0.105, 0.135) + vec2(-t * 0.055, t * 0.045) + vec2(2.7, 9.3)); }
float waveFine(vec2 p, float t) { return vnoise(p * vec2(0.52, 0.60) + vec2(t * 0.14, -t * 0.11) + vec2(7.9, 1.3)); }

// 有限差分求三层叠加坡度（每层用各自 eps）
vec2 waveSlope(vec2 p, float t, float amp) {
  float e = 3.0;
  float b0 = waveBig(p, t);
  vec2 gB = vec2(waveBig(p + vec2(e, 0.0), t) - b0, waveBig(p + vec2(0.0, e), t) - b0) / e;
  e = 1.1;
  float m0 = waveMid(p, t);
  vec2 gM = vec2(waveMid(p + vec2(e, 0.0), t) - m0, waveMid(p + vec2(0.0, e), t) - m0) / e;
  e = 0.45;
  float f0 = waveFine(p, t);
  vec2 gF = vec2(waveFine(p + vec2(e, 0.0), t) - f0, waveFine(p + vec2(0.0, e), t) - f0) / e;
  return (gB * 1.05 + gM * 0.72 + gF * 0.26) * amp;
}

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  float span = max(abs(uPromenadeZ - uShoreZ), 1.0);
  float dShore = max(p.y - uShoreZ, 0.0);            // 0 = 对岸城市水线，越大越靠近观众
  float nearT = clamp(dShore / span, 0.0, 1.0);      // 0 远(对岸) → 1 近(江岸)
  // 近处振幅明显，远处平缓
  float amp = mix(0.24, 1.0, smoothstep(0.0, 1.0, nearT));

  vec3 V = normalize(cameraPosition - vWorld);

  // ---- 波纹法线 ----
  vec2 slope = waveSlope(p, t, amp);
  vec3 N = normalize(vec3(-slope.x * 1.35, 1.0, -slope.y * 1.35));

  // ---- 实时平面反射：投影坐标 + 横向摆动 + 纵向拉丝多采样 ----
  vec2 uv0 = vReflCoord.xy / max(vReflCoord.w, 1e-4);
  float swayNoise = vnoise(vec2(p.x * 0.09, p.y * 0.11 - t * 0.22)) - 0.5;
  float sway = slope.x * mix(0.0035, 0.011, nearT) + swayNoise * mix(0.003, 0.008, nearT);
  float streakSpan = mix(0.070, 0.020, nearT);       // 远处拉丝更长更顺滑，近处更碎
  float jitterX = mix(0.0015, 0.006, nearT);
  float jitterY = mix(0.004, 0.010, nearT);

  vec3 refl = vec3(0.0);
  float wsum = 0.0;
  float nf = float(uTaps);
  for (int i = 0; i < 5; i++) {
    if (i >= uTaps) break;
    float fi = float(i);
    float k = (fi + 0.5) / nf - 0.5;
    float nx = vnoise(vec2(p.x * 0.21 + fi * 5.17, p.y * 0.07 - t * 0.35 + fi * 2.73)) - 0.5;
    float ny = slope.y * 0.35 + nx * 0.7;
    vec2 uv = uv0 + vec2(sway + nx * jitterX, k * streakSpan + ny * jitterY);
    uv = clamp(uv, vec2(0.002), vec2(0.998));
    float w = 1.0 - abs(k) * 0.85;
    refl += texture2D(uRefl, uv).rgb * w;
    wsum += w;
  }
  refl /= max(wsum, 1e-4);

  // ---- 菲涅尔（Schlick, F0≈0.03）----
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = 0.045 + 0.955 * pow(1.0 - ndv, 5.0);

  // ---- 深水色（线性空间，约 #04070f ~ #0a1322）+ 少量天光 ----
  vec3 deep = mix(vec3(0.0022, 0.0046, 0.0112), vec3(0.0046, 0.0086, 0.0196),
                  0.32 + 0.36 * vnoise(p * 0.018 + vec2(t * 0.03, 0.0)));
  deep += vec3(0.0055, 0.0105, 0.0220) * mix(0.55, 1.15, fres);

  // 反射肩部压缩：烟花倒影是高动态范围，超过 0.4 的部分强压缩并封顶，保住色相又不把江面洗白
  float rmax = max(max(refl.r, refl.g), refl.b);
  refl = refl * 0.78 / (1.0 + 1.8 * max(rmax - 0.4, 0.0));
  vec3 col = mix(deep, refl, fres);

  // ---- 对岸城市灯柱叠加（低权重，反射分辨率低时仍保留灯柱感）----
  float colMask = vnoise(vec2(p.x * 0.42, p.y * 0.045 - t * 0.20));
  float rowMask = vnoise(vec2(p.x * 0.30, p.y * 0.22 + t * 0.30));
  float su = (p.x - uCityMinX) / max(uCityMaxX - uCityMinX, 1.0)
           + (colMask - 0.5) * mix(0.003, 0.014, nearT);
  su = clamp(su, 0.002, 0.998);
  vec3 skyCol = texture2D(uSkyline, vec2(su, 0.5)).rgb;
  float skyStreak = (0.22 + 0.78 * pow(rowMask, 1.5)) * (0.55 + 0.45 * colMask);
  float skyFade = smoothstep(0.0, 22.0, dShore) * exp(-dShore / 150.0);
  col += skyCol * skyStreak * skyFade * 0.10 * (0.45 + 0.55 * fres);

  // ---- 烟花彩色水面染色（竖柱 + 波光闪烁，强度约为旧版 0.5）----
  float wob = vnoise(vec2(p.x * 0.06, p.y * 0.05 - t * 0.25)) - 0.5;
  // 用水平方位斜率对齐：烟花在屏幕上的横向位置固定，倒影是垂直于地平线的光柱（而不是随世界 x 倾斜的斜带）
  float sxA = (vWorld.x - cameraPosition.x) / max(cameraPosition.z - vWorld.z, 12.0);
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 lp = uLightPos[i];
    vec3 lc = uLightCol[i];
    float lxA = (lp.x - cameraPosition.x) / max(cameraPosition.z - lp.z, 12.0);
    float dx = (sxA - lxA) + wob * 0.028;
    float width = 0.060 + 0.045 * nearT;
    float column = exp(-(dx * dx) / (width * width));
    // 真实平面反射里高空烟花会映在近岸水边（被护栏/岸墙遮挡），这里用窄幅长曝光色柱补上对应位置的烟花倒影
    float reach = 130.0 + max(lp.y, 0.0) * 1.9;
    float vert = exp(-dShore / reach) * smoothstep(0.0, 14.0, dShore);
    float rip = 0.30 + 0.70 * vnoise(vec2(p.x * 0.26, p.y * 0.19 + t * 0.8 + float(i) * 3.1));
    // 颜色按最亮通道归一 + 饱和增益：保住烟花本色（蓝/彩/金），又不让大烟花把整段江面洗白
    float mx = max(max(lc.r, lc.g), lc.b);
    vec3 lcN = lc / max(mx, 1e-3);
    float gain = mx / (1.0 + 0.55 * mx);
    // 冷色/彩色光（蓝、青、紫）在暖金江面上更吃亏，按色相亮度加权：冷色光柱更明显，暖金光柱保持克制
    float luma = dot(lcN, vec3(0.299, 0.587, 0.114));
    float hueGain = mix(3.8, 0.50, smoothstep(0.50, 0.57, luma));
    col += lcN * gain * hueGain * column * vert * rip * 0.95;
  }

  // ---- 爆炸整体提亮（克制）----
  col += (vec3(0.006, 0.010, 0.020) + uFlashCol * 0.012) * uFlash * (0.25 + 0.55 * exp(-dShore / 300.0));

  // ---- 细碎波光（高频 noise^9 星点，只在掠射角出现，克制）----
  float sparkN = vnoise(vec2(p.x * 1.05 + t * 0.22, p.y * 0.88 - t * 0.40));
  float spark = pow(sparkN, 9.0);
  float graze = pow(1.0 - clamp(V.y, 0.0, 1.0), 1.6);
  col += vec3(0.42, 0.55, 0.88) * spark * (0.05 + 0.16 * graze) * mix(0.55, 1.0, nearT);

  // ---- 远处向雾色混合 ----
  float fogF = smoothstep(480.0, 1250.0, length(vWorld.xz - cameraPosition.xz));
  col = mix(col, uFog, fogF * 0.65);

  col = clamp(col, vec3(0.0), vec3(4.0));
  gl_FragColor = vec4(col, 1.0);
}
`;

const CLIP_BIAS = 0.003;

function tapsFor(q) {
  const s = Number(q && q.reflectionScale) || 0.45;
  if (s >= 0.55) return 5;
  if (s >= 0.4) return 5;
  return 3;
}

export function createWater({ renderer, scene, camera, skylineTex, quality }) {
  let curQuality = quality || { reflectionScale: 0.45, pixelRatio: 1 };

  /* ---------- 网格 ---------- */
  const geo = new THREE.PlaneGeometry(2800, 372, 1, 1);
  geo.rotateX(-Math.PI / 2);

  /* ---------- uniforms ---------- */
  const lightPos = [];
  const lightCol = [];
  for (let i = 0; i < 6; i++) {
    lightPos.push(new THREE.Vector3());
    lightCol.push(new THREE.Vector3());
  }

  let skyTex = skylineTex;
  if (!skyTex) {
    const d = new Uint8Array([0, 0, 0, 255]);
    skyTex = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat);
    skyTex.needsUpdate = true;
  }

  const fogColor = new THREE.Color(WORLD.fogColor);

  const uniforms = {
    uRefl: { value: null },
    uTextureMatrix: { value: new THREE.Matrix4() },
    uSkyline: { value: skyTex },
    uTime: { value: 0 },
    uShoreZ: { value: WORLD.shoreZ },
    uPromenadeZ: { value: WORLD.promenadeZ },
    uCityMinX: { value: WORLD.cityMinX },
    uCityMaxX: { value: WORLD.cityMaxX },
    uFog: { value: new THREE.Vector3(fogColor.r, fogColor.g, fogColor.b) },
    uLightPos: { value: lightPos },
    uLightCol: { value: lightCol },
    uLightCount: { value: 0 },
    uFlash: { value: 0 },
    uFlashCol: { value: new THREE.Vector3(0, 0, 0) },
    uTaps: { value: tapsFor(curQuality) },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms,
    fog: false,
    side: THREE.FrontSide,
    depthWrite: true,
  });

  const water = new THREE.Mesh(geo, material);
  water.position.set(0, WORLD.waterY, -216); // z: -402 (对岸水线) → -30 (近岸江岸前)
  water.frustumCulled = false;

  /* ---------- 反射 RT ---------- */
  const halfFloatOK =
    renderer.extensions.has('EXT_color_buffer_half_float') ||
    renderer.extensions.has('EXT_color_buffer_float');

  let rt = null;
  let rtW = 0;
  let rtH = 0;

  function ensureRT(w, h) {
    const nw = Math.max(64, Math.round(w));
    const nh = Math.max(64, Math.round(h));
    if (rt && rtW === nw && rtH === nh) return;
    if (rt) rt.dispose();
    rt = new THREE.WebGLRenderTarget(nw, nh, {
      type: halfFloatOK ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    rt.texture.name = 'WaterReflection';
    rtW = nw;
    rtH = nh;
    uniforms.uRefl.value = rt.texture;
  }

  const _dbSize = new THREE.Vector2();
  function currentScale() {
    return Math.max(0.05, Number(curQuality.reflectionScale) || 0.45);
  }
  function syncRTSize() {
    renderer.getDrawingBufferSize(_dbSize);
    if (_dbSize.x < 1 || _dbSize.y < 1) return;
    const s = currentScale();
    ensureRT(_dbSize.x * s, _dbSize.y * s);
  }

  // 初始占位 RT（首帧 update 会按真实画布尺寸同步）
  ensureRT(960 * currentScale(), 540 * currentScale());

  /* ---------- 镜像相机 / 斜裁剪临时变量（每帧复用） ---------- */
  const mirrorCam = new THREE.PerspectiveCamera();
  const _normal = new THREE.Vector3(0, 1, 0);
  const _planePoint = new THREE.Vector3(0, WORLD.waterY, 0);
  const _camPos = new THREE.Vector3();
  const _camDir = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  const _target = new THREE.Vector3();
  const _rot = new THREE.Matrix4();
  const _plane = new THREE.Plane();
  const _clipPlane = new THREE.Vector4();
  const _q = new THREE.Vector4();
  const _texBias = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0
  );

  function renderReflection() {
    camera.updateMatrixWorld();
    camera.getWorldPosition(_camPos);
    if (_camPos.y <= WORLD.waterY + 0.001) return; // 相机在水下时不渲染反射
    camera.getWorldDirection(_camDir);

    // 镜像相机位置：关于 y = waterY 平面反射
    mirrorCam.position.set(_camPos.x, 2 * WORLD.waterY - _camPos.y, _camPos.z);
    _camDir.reflect(_normal);
    _target.copy(mirrorCam.position).add(_camDir);

    _rot.extractRotation(camera.matrixWorld);
    _camUp.set(0, 1, 0).applyMatrix4(_rot);
    _camUp.reflect(_normal);
    mirrorCam.up.copy(_camUp);
    mirrorCam.lookAt(_target);

    mirrorCam.fov = camera.fov;
    mirrorCam.aspect = camera.aspect;
    mirrorCam.near = camera.near;
    mirrorCam.far = camera.far;
    mirrorCam.layers.mask = camera.layers.mask;
    mirrorCam.updateProjectionMatrix();
    mirrorCam.updateMatrixWorld();

    // textureMatrix = bias * P * V（片元：vReflCoord = textureMatrix * 世界坐标）
    const tm = uniforms.uTextureMatrix.value;
    tm.copy(_texBias);
    tm.multiply(mirrorCam.projectionMatrix);
    tm.multiply(mirrorCam.matrixWorldInverse);

    // 斜裁剪近平面（照搬 Three.js Reflector 数学）：只保留水面以上的几何
    _plane.setFromNormalAndCoplanarPoint(_normal, _planePoint);
    _plane.applyMatrix4(mirrorCam.matrixWorldInverse);

    _clipPlane.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    const pm = mirrorCam.projectionMatrix.elements;
    _q.x = (Math.sign(_clipPlane.x) + pm[8]) / pm[0];
    _q.y = (Math.sign(_clipPlane.y) + pm[9]) / pm[5];
    _q.z = -1.0;
    _q.w = (1.0 + pm[10]) / pm[14];
    _clipPlane.multiplyScalar(2.0 / _clipPlane.dot(_q));
    pm[2] = _clipPlane.x;
    pm[6] = _clipPlane.y;
    pm[10] = _clipPlane.z + 1.0 - CLIP_BIAS;
    pm[14] = _clipPlane.w;

    // 渲染反射到 RT（隐藏水面本身，保存/恢复渲染器状态）
    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevShadowAuto = renderer.shadowMap.autoUpdate;

    water.visible = false;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    if (renderer.state && renderer.state.buffers && renderer.state.buffers.depth) {
      renderer.state.buffers.depth.setMask(true);
    }
    renderer.setRenderTarget(rt);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(prevTarget);

    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    water.visible = true;
  }

  /* ---------- 接口 ---------- */
  function setQuality(q) {
    if (!q) return;
    const prevScale = currentScale();
    curQuality = q;
    const newScale = currentScale();
    uniforms.uTaps.value = tapsFor(q);
    if (!rt || Math.abs(newScale - prevScale) > 1e-6) {
      renderer.getDrawingBufferSize(_dbSize);
      if (_dbSize.x >= 1 && _dbSize.y >= 1) ensureRT(_dbSize.x * newScale, _dbSize.y * newScale);
    }
  }

  function setSize(w, h) {
    const pr = renderer.getPixelRatio() || 1;
    ensureRT(Math.max(1, w) * pr * currentScale(), Math.max(1, h) * pr * currentScale());
  }

  function update(time, lights, flashAmount, flashCol) {
    uniforms.uTime.value = time;
    const n = Math.min(6, lights ? lights.length : 0);
    for (let i = 0; i < n; i++) {
      const L = lights[i];
      if (L && L.pos) lightPos[i].copy(L.pos); else lightPos[i].set(0, 0, 0);
      if (L && L.col) lightCol[i].copy(L.col); else lightCol[i].set(0, 0, 0);
    }
    uniforms.uLightCount.value = n;
    uniforms.uFlash.value = flashAmount || 0;
    if (flashCol) uniforms.uFlashCol.value.set(flashCol.r, flashCol.g, flashCol.b);
    else uniforms.uFlashCol.value.set(0, 0, 0);

    syncRTSize();
    renderReflection();
  }

  return { mesh: water, uniforms, setQuality, setSize, update };
}