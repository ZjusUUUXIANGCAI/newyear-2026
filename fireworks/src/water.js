// 江面：深浅水色 + 城市灯光倒影 + 烟花动态彩色倒影 + 波纹闪光
import * as THREE from 'three';
import { WORLD } from './world.js';

const WATER_VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WATER_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
uniform float uTime;
uniform float uShoreZ;
uniform vec3 uFog;
uniform sampler2D uSkyline;
uniform vec3 uLightPos[6];
uniform vec3 uLightCol[6];
uniform int uLightCount;
uniform float uFlash;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  float dShore = max(p.y - uShoreZ, 0.0);   // 0 = 对岸城市水线，越大越靠近观众
  float far = clamp(dShore / 560.0, 0.0, 1.0);

  vec3 V = normalize(cameraPosition - vWorld);

  // 基础水色
  vec3 col = mix(vec3(0.005, 0.010, 0.026), vec3(0.012, 0.024, 0.050), 0.3 + 0.35 * noise(p * 0.018));
  // 天光反射（掠射角更亮）
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 2.6);
  col += vec3(0.014, 0.026, 0.052) * fres * (0.55 + 0.45 * noise(p * 0.04 + vec2(t * 0.06, 0.0)));

  // 波纹扰动（越近越大）
  float n1 = noise(vec2(p.x * 0.045 + t * 0.32, p.y * 0.14 - t * 0.42)) - 0.5;
  float n2 = noise(vec2(p.x * 0.12 - t * 0.48, p.y * 0.06 + t * 0.28)) - 0.5;
  float wob = (n1 + n2) * (0.5 + 1.4 * far);

  // ---- 城市灯光倒影：纵向光柱，被横向水纹切成碎段 ----
  float colN = noise(vec2(p.x * 0.55, p.y * 0.045 - t * 0.35));
  float rowN = noise(vec2(p.x * 0.16, p.y * 0.24 - t * 0.6));
  float su = p.x / 1600.0 + 0.5 + (colN - 0.5) * (0.015 + 0.055 * far);
  vec3 cityCol = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float off = (float(i) - 1.0) * 0.002 * (1.0 + 5.0 * far);
    cityCol += texture2D(uSkyline, vec2(clamp(su + off, 0.001, 0.999), 0.5)).rgb;
  }
  cityCol *= 0.333;
  float streak = (pow(colN, 1.5) * 1.6 + 0.12) * (0.35 + 0.65 * rowN);
  float cityFade = exp(-dShore / 95.0) * smoothstep(0.0, 8.0, dShore);
  col += cityCol * streak * cityFade * 0.9;

  // ---- 烟花倒影：以爆炸点为中心的彩色光柱 + 抖动 ----
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 lp = uLightPos[i];
    vec3 lc = uLightCol[i];
    float dx = p.x - lp.x + wob * (14.0 + 40.0 * far);
    float width = 34.0 + dShore * 0.11 + abs(lp.z) * 0.06;
    float column = exp(-dx * dx / (width * width));
    float reach = 140.0 + lp.y * 0.85;
    float vert = exp(-dShore / reach) * smoothstep(0.0, 14.0, dShore);
    float rip = 0.35 + 0.65 * noise(vec2(p.x * 0.26, p.y * 0.16 + t * 0.85));
    col += lc * column * vert * rip * 1.30;
  }

  // 夜光 + 爆炸照亮整片水面
  col += vec3(0.010, 0.016, 0.03) * uFlash * (0.25 + 0.5 * exp(-dShore / 300.0));

  // 细碎波光
  float spark = pow(noise(vec2(p.x * 1.05 + t * 0.25, p.y * 0.85 - t * 0.45)), 9.0);
  col += vec3(0.45, 0.58, 0.9) * spark * (0.10 + 0.28 * far);

  // 远处雾化
  float fogF = smoothstep(420.0, 1000.0, length(vWorld.xz - cameraPosition.xz));
  col = mix(col, uFog, fogF * 0.6);

  gl_FragColor = vec4(col, 1.0);
}
`;

export function createWater(skylineTex) {
  const geo = new THREE.PlaneGeometry(3400, 780, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, null);
  mesh.position.set(0, 0, 90); // 覆盖面：z 从 -300（岸线）到 480（观众脚下）
  mesh.frustumCulled = false;

  const lightPos = [];
  const lightCol = [];
  for (let i = 0; i < 6; i++) {
    lightPos.push(new THREE.Vector3(0, 0, 0));
    lightCol.push(new THREE.Vector3(0, 0, 0));
  }

  const uniforms = {
    uTime: { value: 0 },
    uShoreZ: { value: WORLD.shoreZ },
    uFog: { value: WORLD.fogColor.clone().multiplyScalar(0.9) },
    uSkyline: { value: skylineTex },
    uLightPos: { value: lightPos },
    uLightCol: { value: lightCol },
    uLightCount: { value: 0 },
    uFlash: { value: 0 },
  };
  mesh.material = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    uniforms,
    fog: false,
  });

  function update(time, lights, flashAmount) {
    uniforms.uTime.value = time;
    const n = Math.min(6, lights ? lights.length : 0);
    for (let i = 0; i < n; i++) {
      lightPos[i].copy(lights[i].pos);
      lightCol[i].copy(lights[i].col);
    }
    uniforms.uLightCount.value = n;
    uniforms.uFlash.value = flashAmount || 0;
  }

  return { mesh, uniforms, update };
}
