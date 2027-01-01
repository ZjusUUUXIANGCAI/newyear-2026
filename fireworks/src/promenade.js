// 江畔观景平台前景：石质江岸/防洪墙 + 石材铺装地面 + 金属观景护栏 + 路灯（含光晕）+
// 长椅/花坛/防撞柱等环境装饰 + 前景光照（路灯光池 + 烟花爆炸彩色补光）。
// 全程序化几何 + 程序化 ShaderMaterial，零贴图；按材质合并为 7 个 Mesh（7 个 draw call）。
import * as THREE from 'three';
import { WORLD } from './world.js';

/* ======================= 世界常量 ======================= */
const DECK = WORLD.deckY;                    // 2.2 步道地面
const HALF_W = WORLD.promenadeHalfW;         // 140
const RAIL_Z = WORLD.promenadeZ;             // -34 护栏
const RAIL_H = WORLD.railingH;               // 1.1
const BACK_Z = WORLD.promenadeBackZ;         // 34
const WATER_EDGE_Z = -38.5;                  // 江岸墙立面 / 地面临水边
const WALL_BOTTOM_Y = -1.5;                  // 墙体入水深度（y）
const GROUND_X = HALF_W + 2;                 // 地面横向半宽（与江岸墙同宽，左右平视看不到尽头）

const LAMP_Z_POLE = -37.4;                   // 灯杆位置（临水侧外沿观景带，离护栏 3.4m，不与栏杆重叠）
const LAMP_Z_HEAD = -36.9;                   // 灯头（悬臂伸向步道一侧）
const LAMP_SPACING = 10;                     // 灯列节距 x = 10k + 5 → ±5, ±15, …
const LAMP_OFFSET = 5;                       // 最近一对在 x=±5，落在默认视角左右，照亮前景铺装
const LAMP_X0 = -Math.floor(HALF_W / LAMP_SPACING) * LAMP_SPACING + LAMP_OFFSET;
const LAMP_X1 = Math.floor(HALF_W / LAMP_SPACING) * LAMP_SPACING - LAMP_OFFSET;
const LAMP_HEAD_Y = DECK + 4.40;             // 灯头发光面（离地约 4.4m）
const LAMP_LIGHT_Y = DECK + 4.3;             // 着色器里点光源高度
const LAMP_POLE_H = 4.55;

/* ======================= 公共 GLSL ======================= */
const GLSL_COMMON = /* glsl */`
float hash12(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash11(float n) { return fract(sin(n * 78.233) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

// 所有前景材质共享的灯光 uniform（同一批 {value} 引用，update() 改一次全生效）
const GLSL_LIGHTS = /* glsl */`
uniform float uTime;
uniform vec3 uLampCol;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform vec3 uLightPos[6];
uniform vec3 uLightCol[6];
uniform int uLightCount;
`;

/* ======================= 地面铺装着色器 ======================= */
const GROUND_VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const GROUND_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
${GLSL_COMMON}
${GLSL_LIGHTS}

void main() {
  vec2 p = vWorld.xz;

  // ---- 1.2m × 0.8m 错缝石材地砖 ----
  float rowF = p.y / 0.8;
  float row = floor(rowF);
  float xoff = mod(row, 2.0) * 0.6;
  vec2 g = vec2((p.x + xoff) / 1.2, rowF);
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float jd = min(min(f.x, 1.0 - f.x) * 1.2, min(f.y, 1.0 - f.y) * 0.8); // 到砖缝的距离（米）
  float joint = 1.0 - smoothstep(0.004, 0.018, jd);
  float rnd = hash12(cell + vec2(13.7, 3.1));
  float rnd2 = hash12(cell * 1.7 + vec2(5.1, 9.2));

  // 每块砖的冷暖/明度色差 + 细颗粒 + 大尺度潮气磨损
  vec3 albedo = mix(vec3(0.112, 0.112, 0.120), vec3(0.156, 0.150, 0.140), rnd);
  albedo *= 0.84 + 0.30 * rnd2;
  float grain = vnoise(p * 6.5) * 0.6 + vnoise(p * 21.0) * 0.4;
  albedo *= 0.84 + 0.30 * grain;
  albedo *= 0.86 + 0.24 * vnoise(p * 0.21 + vec2(3.7, 8.1));
  albedo *= 0.93 + 0.10 * smoothstep(0.0, 0.07, jd);   // 砖边轻微倒角提亮
  albedo = mix(albedo, albedo * 0.34, joint);           // 砌缝

  // 临水侧深色收边带（花岗岩压边 z ≤ -37.8）+ 浅色压边线
  float darkBand = 1.0 - smoothstep(-37.82, -37.56, p.y);
  albedo = mix(albedo, albedo * vec3(0.40, 0.42, 0.47), darkBand);
  float trimLine = smoothstep(-37.62, -37.54, p.y) * (1.0 - smoothstep(-37.44, -37.36, p.y));
  albedo = mix(albedo, vec3(0.235, 0.228, 0.212), trimLine * 0.5);
  // 浅色步道带：从临水观景带（护栏外侧台阶）一直延伸到主步道 z ≈ -37.5 .. -25.2
  float walk = smoothstep(-37.52, -37.2, p.y) * (1.0 - smoothstep(-26.3, -25.1, p.y));
  albedo = mix(albedo, albedo * 1.30 + vec3(0.012, 0.010, 0.006), walk);
  // 护栏基座下的深色镶边带（z ≈ -34.6 .. -33.6）
  float railBand = smoothstep(-34.64, -34.5, p.y) * (1.0 - smoothstep(-33.7, -33.56, p.y));
  albedo = mix(albedo, albedo * 0.46, railBand * 0.9);
  // 浅色带后缘深色镶边细线
  float edgeLine = 1.0 - smoothstep(0.0, 0.13, abs(p.y + 25.35));
  albedo = mix(albedo, albedo * 0.48, edgeLine * 0.85);

  // ---- 夜空环境光 ----
  vec3 V = normalize(cameraPosition - vWorld);
  float NdV = max(V.y, 0.0);
  vec3 col = albedo * vec3(0.050, 0.064, 0.102) * (0.78 + 0.22 * vnoise(p * 0.13));

  // ---- 路灯光池（距离衰减 + 轻微闪烁）+ 掠射高光 ----
  vec3 lampSum = vec3(0.0);
  vec3 specSum = vec3(0.0);
  float lk0 = floor((p.x - ${LAMP_OFFSET}.0) / ${LAMP_SPACING}.0 + 0.5);
  for (int j = -2; j <= 2; j++) {
    float kk = lk0 + float(j);
    vec3 lp = vec3(kk * ${LAMP_SPACING}.0 + ${LAMP_OFFSET}.0, ${LAMP_LIGHT_Y.toFixed(2)}, ${LAMP_Z_HEAD.toFixed(2)});
    vec2 dxz = p - lp.xz;
    float r2 = dot(dxz, dxz);
    if (r2 > 460.0) continue;                     // 只算 21m 内的灯
    float fl = 0.93 + 0.07 * sin(uTime * (1.7 + kk * 0.37) + kk * 2.3);
    float pool = exp(-r2 * 0.024) * fl;           // 光池（半径约 6m 明显，灯下亮、中间暗）
    lampSum += uLampCol * pool;
    vec3 ld = lp - vWorld;
    vec3 H = normalize(normalize(ld) + V);
    float sp = pow(max(H.y, 0.0), 42.0);          // 灯在石面上的倒影高光
    specSum += uLampCol * pool * sp * 1.6;
  }
  col += albedo * lampSum * 1.95;

  // 掠射角石面微弱反光（菲涅尔）：灯下与远处更亮
  float fres = pow(1.0 - NdV, 4.0);
  col += specSum * (0.45 + 0.9 * fres);
  vec3 skyRef = mix(vec3(0.070, 0.098, 0.160), vec3(0.012, 0.022, 0.044), smoothstep(0.05, 0.55, NdV));
  col += skyRef * fres * 0.42;

  // ---- 烟花爆炸彩色补光（整体染色 + 掠射反射）----
  vec3 boom = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 ld = uLightPos[i] - vWorld;
    float d = length(ld);
    float att = exp(-d * d / 300000.0);
    boom += uLightCol[i] * att * (0.45 + 0.55 * max(ld.y / d, 0.0));
  }
  col += albedo * boom * 0.60 + boom * fres * 0.03;

  float fogD = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * 2.7 * fogD * fogD);
  gl_FragColor = vec4(mix(col, uFogColor, fogF), 1.0);
}
`;

/* ======================= 江岸墙 + 压顶着色器 ======================= */
const WALL_VERT = /* glsl */`
attribute float aPart;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vPart;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const WALL_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vPart;
${GLSL_COMMON}
${GLSL_LIGHTS}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 alb;
  vec3 col;

  if (vPart < 0.5) {
    // ---- 石砌江岸 / 防洪墙：0.46m 高 × 1.25m 长 错缝条石 ----
    float ch = 0.46;
    float cy = floor(vWorld.y / ch);
    float xo = mod(cy, 2.0) * 0.625 + (hash11(cy * 3.1) - 0.5) * 0.05;
    vec2 g = vec2((vWorld.x + xo) / 1.25, vWorld.y / ch);
    vec2 cell = floor(g);
    vec2 f = fract(g);
    float jd = min(min(f.x, 1.0 - f.x) * 1.25, min(f.y, 1.0 - f.y) * ch);
    float joint = 1.0 - smoothstep(0.007, 0.026, jd);
    float r = hash12(cell + vec2(2.7, 11.1));
    float r2 = hash12(cell * 1.7 + vec2(6.3, 1.9));
    alb = mix(vec3(0.080, 0.086, 0.098), vec3(0.124, 0.124, 0.126), r);
    alb *= 0.80 + 0.34 * r2;
    alb *= 0.80 + 0.36 * (vnoise(vWorld.xy * 6.0) * 0.6 + vnoise(vWorld.xy * 17.0) * 0.4);
    // 近水面潮湿、偏青苔色
    float wet = 1.0 - smoothstep(-0.3, 1.5, vWorld.y);
    alb = mix(alb, alb * vec3(0.46, 0.52, 0.46), wet * 0.7);
    alb = mix(alb, alb * 0.30, joint);

    col = alb * vec3(0.036, 0.048, 0.078);
    // 暖色壁灯：沿墙等距（11.2m），自灯位向上衰减
    float S = 11.2;
    float lx = mod(vWorld.x + 0.5 * S, S) - 0.5 * S;
    float pw = exp(-lx * lx / 8.0);
    float up = exp(-max(vWorld.y - 0.72, 0.0) * 0.95);
    float flick = 0.94 + 0.06 * sin(uTime * 2.1 + floor((vWorld.x + 0.5 * S) / S) * 1.7);
    col += alb * vec3(1.0, 0.60, 0.28) * pw * up * flick * 1.35;
    // 水面 / 水底反光：冷青色，自水线向上衰减
    float wl = exp(-max(vWorld.y, 0.0) * 1.15) * (0.55 + 0.45 * vnoise(vec2(vWorld.x * 0.55, uTime * 0.32)));
    col += alb * vec3(0.15, 0.34, 0.50) * wl * 0.85;
    // 掠射角微弱反光
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    col += vec3(0.045, 0.07, 0.12) * fres * 0.5;
  } else {
    // ---- 压顶石 / 收边线脚 ----
    alb = vec3(0.170, 0.166, 0.158) * (0.80 + 0.36 * vnoise(vec2(vWorld.x * 3.0, vWorld.y * 9.0 + 1.7)));
    col = alb * vec3(0.044, 0.058, 0.090);
    // 附近路灯光（与路灯同节距：x = ${LAMP_SPACING}·k + ${((LAMP_X0 % LAMP_SPACING) + LAMP_SPACING) % LAMP_SPACING}，z = ${LAMP_Z_HEAD.toFixed(2)}，高 ${LAMP_LIGHT_Y.toFixed(2)}）
    float k0 = floor((vWorld.x - ${LAMP_OFFSET}.0) / ${LAMP_SPACING}.0 + 0.5);
    for (int j = -1; j <= 1; j++) {
      vec3 ld = vec3((k0 + float(j)) * ${LAMP_SPACING}.0 + ${LAMP_OFFSET}.0 - vWorld.x, ${LAMP_LIGHT_Y.toFixed(2)} - vWorld.y, ${LAMP_Z_HEAD.toFixed(2)} - vWorld.z);
      float d2 = dot(ld, ld);
      float lam = max(dot(N, normalize(ld)), 0.0);
      col += alb * uLampCol * exp(-d2 * 0.012) * (0.30 + 0.70 * lam) * 1.45;
    }
    // 顶面叠加夜空冷光
    col += alb * vec3(0.045, 0.064, 0.105) * max(N.y, 0.0);
  }

  // ---- 烟花爆炸光 ----
  vec3 boom = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 ld = uLightPos[i] - vWorld;
    float d = length(ld);
    boom += uLightCol[i] * exp(-d * d / 300000.0);
  }
  col += alb * boom * 0.60;

  float fogD = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * 2.7 * fogD * fogD);
  gl_FragColor = vec4(mix(col, uFogColor, fogF), 1.0);
}
`;

/* ======================= 拉丝金属着色器（护栏 + 灯杆） ======================= */
const METAL_VERT = /* glsl */`
attribute float aTint;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vTint;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vTint = aTint;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const METAL_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vTint;
${GLSL_LIGHTS}

void main() {
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorld);
  float NdV = max(dot(N, V), 0.0);
  float fres = pow(1.0 - NdV, 5.0);         // 高光边缘（法线/视角菲涅尔）

  // 深枪灰 / 黑钢基色
  vec3 base = vec3(0.030, 0.035, 0.046) * (0.85 + 0.30 * vTint);
  vec3 col = base * vec3(0.60, 0.80, 1.15);

  // 环境反射：夜空渐变 + 城市方向暖辉（朝 -z 的立面更暖）
  vec3 R = reflect(-V, N);
  float up = clamp(R.y, 0.0, 1.0);
  vec3 env = mix(vec3(0.090, 0.120, 0.195), vec3(0.014, 0.028, 0.058), smoothstep(0.0, 0.55, up));
  float cityDir = clamp(dot(normalize(R.xz + vec2(1e-4, 1e-4)), vec2(0.0, -1.0)), 0.0, 1.0);
  env += vec3(0.34, 0.20, 0.095) * pow(cityDir, 3.0) * (1.0 - smoothstep(0.0, 0.38, up));
  vec3 f0 = vec3(0.085, 0.092, 0.105) * (0.75 + 0.50 * vTint);
  col += env * (f0 + (1.0 - f0) * fres) * 1.45;

  // 路灯光：漫反射 + 金属高光（带暖色）
  float mk0 = floor((vWorld.x - ${LAMP_OFFSET}.0) / ${LAMP_SPACING}.0 + 0.5);
  for (int j = -2; j <= 2; j++) {
    float kk = mk0 + float(j);
    vec3 ld = vec3(kk * ${LAMP_SPACING}.0 + ${LAMP_OFFSET}.0, ${LAMP_LIGHT_Y.toFixed(2)}, ${LAMP_Z_HEAD.toFixed(2)}) - vWorld;
    float d2 = dot(ld, ld);
    if (d2 > 900.0) continue;               // 30m 内
    float d = sqrt(d2);
    vec3 L = ld / d;
    float fl = 0.93 + 0.07 * sin(uTime * (1.7 + kk * 0.37) + kk * 2.3);
    float att = 1.0 / (1.0 + d2 * 0.045);
    float diff = max(dot(N, L), 0.0);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 30.0 + 50.0 * vTint);
    col += (base * diff * 3.0 + vec3(1.0, 0.68, 0.34) * spec * 2.0) * att * fl;
  }

  // 烟花爆炸光：彩色镜面高光 + 轻微染色
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 ld = uLightPos[i] - vWorld;
    float d = length(ld);
    float att = exp(-d * d / 340000.0);
    vec3 L = ld / d;
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 26.0);
    vec3 lc = uLightCol[i];
    col += (lc * spec * 1.1 + base * lc * 0.6 * max(dot(N, L), 0.0)) * att;
  }

  float fogD = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * 2.7 * fogD * fogD);
  gl_FragColor = vec4(mix(col, uFogColor, fogF), 1.0);
}
`;

/* ======================= 灯头发光体着色器 ======================= */
const HEAD_VERT = /* glsl */`
varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const HEAD_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
uniform float uTime;
uniform vec3 uFogColor;
uniform float uFogDensity;
void main() {
  // 2700K 暖白/暖金发光面；轻微呼吸 + 逐灯微差
  float fl = 0.94 + 0.06 * sin(uTime * 2.6 + vWorld.x * 0.35);
  float diff = 1.0 + 0.14 * sin(vWorld.x * 1.7 + 0.6);
  vec3 warm = mix(vec3(1.0, 0.68, 0.34), vec3(1.0, 0.86, 0.64), 0.28);
  float fogD = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * 1.82 * fogD * fogD);
  gl_FragColor = vec4(mix(warm * 1.05 * fl * diff, uFogColor, fogF), 1.0);
}
`;

/* ======================= 灯头光晕（朝向相机的加法混合 billboard） ======================= */
const HALO_VERT = /* glsl */`
attribute vec2 aCorner;
uniform float uHaloSize;
uniform float uFogDensity;
varying vec2 vCorner;
varying float vPhase;
varying float vFade;
void main() {
  // 在视图空间沿 XY 展开：始终正对相机；透视缩放由投影矩阵自然完成
  vec4 mv = viewMatrix * vec4(position, 1.0);
  mv.xy += aCorner * uHaloSize;
  gl_Position = projectionMatrix * mv;
  vCorner = aCorner;
  vPhase = position.x;
  vFade = clamp(1.6 / (1.0 + (-mv.z) * 0.012), 0.50, 1.0);   // 远处略淡，近处不过曝
  vFade *= exp(-uFogDensity * uFogDensity * 1.82 * mv.z * mv.z);   // 与场景雾一致，远端灯晕淡出
}
`;

const HALO_FRAG = /* glsl */`
precision highp float;
varying vec2 vCorner;
varying float vPhase;
varying float vFade;
uniform float uTime;
void main() {
  float d = length(vCorner);
  if (d > 1.0) discard;
  float core = exp(-d * d * 10.0);
  float glow = pow(max(1.0 - d, 0.0), 2.8);
  float fl = 0.94 + 0.06 * sin(uTime * 2.4 + vPhase * 0.37);
  float a = (core * 0.55 + glow * 0.30) * vFade * fl;
  // 1LSB 级抖动，消除 8bit 输出下径向渐变的色阶环
  a += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.010;
  gl_FragColor = vec4(vec3(1.0, 0.62, 0.30) * 0.50, max(a, 0.0));
}
`;

/* ======================= 装饰物着色器（木条 / 金属 / 石材 / 灌木 / 土面） ======================= */
const PROP_VERT = /* glsl */`
attribute float aMat;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vMat;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vMat = aMat;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const PROP_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vMat;
${GLSL_COMMON}
${GLSL_LIGHTS}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  float NdV = max(dot(N, V), 0.0);
  float fres = pow(1.0 - NdV, 4.0);

  vec3 alb;
  vec3 f0;
  float gloss;
  float specAmt;

  if (vMat < 0.5) {
    // 木质长椅条板（暖棕 + 木纹）
    float grain = vnoise(vec2(vWorld.x * 2.2 + vWorld.y * 6.0, vWorld.z * 26.0 + vWorld.y * 30.0));
    float streak = vnoise(vec2(vWorld.x * 0.7 + vWorld.y * 3.0, vWorld.y * 55.0 + vWorld.z * 8.0));
    float t = clamp(0.25 + 1.4 * grain * streak, 0.0, 1.0);
    alb = mix(vec3(0.120, 0.052, 0.022), vec3(0.235, 0.118, 0.052), t);
    f0 = vec3(0.040, 0.030, 0.022); gloss = 18.0; specAmt = 0.35;
  } else if (vMat < 1.5) {
    // 深色金属（椅脚 / 防撞柱）
    alb = vec3(0.020, 0.023, 0.030);
    f0 = vec3(0.085, 0.095, 0.110); gloss = 48.0; specAmt = 1.0;
  } else if (vMat < 2.5) {
    // 石材花坛箱体
    float g = vnoise(vWorld.xz * 5.0 + vWorld.y * 7.0) * 0.6 + vnoise(vWorld.xz * 19.0) * 0.4;
    alb = vec3(0.122, 0.122, 0.124) * (0.74 + 0.50 * g);
    f0 = vec3(0.030); gloss = 12.0; specAmt = 0.25;
  } else if (vMat < 3.5) {
    // 低矮灌木（很暗的深绿，轮廓可辨）
    float g = vnoise(vWorld.xz * 8.0 + vWorld.y * 9.0) * 0.55 + vnoise(vWorld.xz * 26.0 + vWorld.y * 20.0) * 0.45;
    alb = mix(vec3(0.012, 0.030, 0.014), vec3(0.044, 0.082, 0.030), g);
    f0 = vec3(0.030, 0.045, 0.025); gloss = 10.0; specAmt = 0.12;
  } else {
    // 花坛土面
    alb = vec3(0.022, 0.016, 0.011) * (0.7 + 0.6 * vnoise(vWorld.xz * 14.0));
    f0 = vec3(0.020); gloss = 6.0; specAmt = 0.05;
  }

  vec3 col = alb * vec3(0.042, 0.054, 0.086);

  // 环境反射（金属/木面略带光泽）
  vec3 R = reflect(-V, N);
  float up = clamp(R.y, 0.0, 1.0);
  vec3 env = mix(vec3(0.080, 0.110, 0.180), vec3(0.014, 0.026, 0.052), smoothstep(0.0, 0.55, up));
  float cityDir = clamp(dot(normalize(R.xz + vec2(1e-4, 1e-4)), vec2(0.0, -1.0)), 0.0, 1.0);
  env += vec3(0.30, 0.18, 0.085) * pow(cityDir, 3.0) * (1.0 - smoothstep(0.0, 0.4, up));
  col += env * (f0 + (1.0 - f0) * fres) * 0.55 * specAmt;

  // 路灯光
  float pk0 = floor((vWorld.x - ${LAMP_OFFSET}.0) / ${LAMP_SPACING}.0 + 0.5);
  for (int j = -2; j <= 2; j++) {
    float kk = pk0 + float(j);
    vec3 ld = vec3(kk * ${LAMP_SPACING}.0 + ${LAMP_OFFSET}.0, ${LAMP_LIGHT_Y.toFixed(2)}, ${LAMP_Z_HEAD.toFixed(2)}) - vWorld;
    float d2 = dot(ld, ld);
    if (d2 > 700.0) continue;
    float d = sqrt(d2);
    vec3 L = ld / d;
    float fl = 0.93 + 0.07 * sin(uTime * (1.7 + kk * 0.37) + kk * 2.3);
    float att = 1.0 / (1.0 + d2 * 0.022);
    float diff = max(dot(N, L), 0.0);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), gloss) * specAmt;
    col += (alb * diff * 1.6 + uLampCol * spec * 1.5) * att * fl;
  }

  // 烟花爆炸光
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 ld = uLightPos[i] - vWorld;
    float d = length(ld);
    float att = exp(-d * d / 320000.0);
    vec3 L = ld / d;
    vec3 H = normalize(L + V);
    float diff = max(dot(N, L), 0.0);
    float spec = pow(max(dot(N, H), 0.0), gloss) * specAmt;
    col += (alb * uLightCol[i] * diff * 0.55 + uLightCol[i] * spec * 0.25) * att;
  }

  float fogD = length(cameraPosition - vWorld);
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * 2.7 * fogD * fogD);
  gl_FragColor = vec4(mix(col, uFogColor, fogF), 1.0);
}
`;

/* ======================= 几何合并工具（无 BufferGeometryUtils） ======================= */
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

// 组合矩阵：T * R * S（先缩放 → 再旋转 → 再平移）
function M(x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  _e.set(rx, ry, rz, 'XYZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return new THREE.Matrix4().compose(_p, _q, _s);
}

// 收集若干 (几何体 + 世界矩阵 + 每部分标量属性)，最终拼成一个非索引 BufferGeometry
function createBatch() {
  const P = [];
  const N = [];
  const A = {};
  return {
    add(geom, matrix, attrs) {
      const g = geom.index ? geom.toNonIndexed() : geom.clone();
      if (matrix) g.applyMatrix4(matrix);
      const pa = g.attributes.position.array;
      const na = g.attributes.normal ? g.attributes.normal.array : null;
      const count = g.attributes.position.count;
      for (let i = 0; i < pa.length; i++) P.push(pa[i]);
      if (na) { for (let i = 0; i < na.length; i++) N.push(na[i]); }
      else { for (let i = 0; i < count * 3; i++) N.push(0); }
      if (attrs) {
        for (const k in attrs) {
          if (!A[k]) A[k] = [];
          const arr = A[k];
          const v = attrs[k];
          for (let i = 0; i < count; i++) arr.push(v);
        }
      }
      g.dispose();
    },
    build() {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      for (const k in A) geo.setAttribute(k, new THREE.Float32BufferAttribute(A[k], 1));
      geo.computeBoundingSphere();
      return geo;
    },
  };
}

// 确定性随机（灌木/花坛抖动，保证每次加载一致）
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ======================= 布置数据：沿整条步道铺开（左右平视时不空） ======================= */
// 长椅靠护栏内侧面向水面（z≈-32.35，相机与护栏之间的步道边），x 避开正前方
const BENCHES = [];
for (let k = -56; k <= 56; k++) {
  const x = k * 39 + 7;
  if (Math.abs(x) < 12) continue;
  BENCHES.push({ x, z: -32.35, ry: (k % 3 - 1) * 0.03 });
}

// 花坛放在长椅带的步道内侧（z≈-31.5），与长椅 x 永不同位
const PLANTERS = [];
for (let k = -28; k <= 28; k++) {
  PLANTERS.push({ x: k * 78 + 20, z: -31.5, ry: 0 });
}

// 防撞柱沿临水外沿（z≈-38.0，花坛与岸墙之间），间距 22m，x 为偶数避开灯杆（±5, ±15…）
const BOLLARDS = [];
for (let k = -100; k <= 100; k++) {
  if (k === 0) continue;   // 正前方水边不放短桩（默认视角中央突兀）
  BOLLARDS.push({ x: k * 22, z: -38.0 });
}

/* ======================= 主入口 ======================= */
export function createPromenade() {
  const group = new THREE.Group();
  group.name = 'promenade';

  /* ---------- 共享光源 uniform ---------- */
  const LAMP_LIST = [];
  for (let x = LAMP_X0; x <= LAMP_X1 + 0.01; x += LAMP_SPACING) {
    LAMP_LIST.push({ x, y: LAMP_LIGHT_Y, z: LAMP_Z_HEAD });
  }
  const lightPositions = [];
  const lightColors = [];
  for (let i = 0; i < 6; i++) {
    lightPositions.push(new THREE.Vector3(0, 0, 0));
    lightColors.push(new THREE.Vector3(0, 0, 0));
  }

  const LIGHTS = {
    uTime: { value: 0 },
    uLampCol: { value: new THREE.Vector3(1.0, 0.70, 0.40) },   // ~2700K 暖金
    uFogColor: { value: new THREE.Color(WORLD.fogColor) },
    uFogDensity: { value: WORLD.fogDensity },
    uLightPos: { value: lightPositions },
    uLightCol: { value: lightColors },
    uLightCount: { value: 0 },
  };

  /* ---------- 基础几何（复用） ---------- */
  const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
  const UNIT_SPHERE = new THREE.SphereGeometry(1, 12, 7);
  const GEO_ROUND_RAIL = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
  const GEO_ROD = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true);
  const GEO_LAMP_POLE = new THREE.CylinderGeometry(0.040, 0.062, 1, 10, 3, true);
  const GEO_LAMP_FLANGE = new THREE.CylinderGeometry(0.155, 0.185, 0.07, 12, 1);
  const GEO_BOLLARD = new THREE.CylinderGeometry(0.072, 0.086, 0.70, 10, 1);
  const GEO_BOLLARD_CAP = new THREE.CylinderGeometry(0.058, 0.074, 0.07, 10, 1);
  const GEO_BOLLARD_BAND = new THREE.CylinderGeometry(0.079, 0.090, 0.05, 10, 1, true);

  const mul = (a, b) => new THREE.Matrix4().multiplyMatrices(a, b);

  /* =====================================================================
   * 1) 地面铺装（1 draw call）
   * ===================================================================== */
  const groundGeo = new THREE.PlaneGeometry(GROUND_X * 2, BACK_Z - WATER_EDGE_Z, 1, 1);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = new THREE.ShaderMaterial({
    vertexShader: GROUND_VERT,
    fragmentShader: GROUND_FRAG,
    uniforms: { ...LIGHTS },
    fog: false,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(0, DECK, (BACK_Z + WATER_EDGE_Z) * 0.5);
  ground.name = 'promenade-ground';
  group.add(ground);

  /* =====================================================================
   * 2) 石质江岸 / 防洪墙 + 压顶石线脚（1 draw call）
   * ===================================================================== */
  const wallBatch = createBatch();
  const wallPlane = new THREE.PlaneGeometry(HALF_W * 2, DECK - WALL_BOTTOM_Y, 1, 1);
  wallPlane.translate(0, (DECK + WALL_BOTTOM_Y) * 0.5, WATER_EDGE_Z);
  wallBatch.add(wallPlane, null, { aPart: 0 });
  wallPlane.dispose();
  // 压顶石：略高于地面 0.10m、略探出水面侧 0.14m 的收边线脚，盖住地面与墙的接缝
  wallBatch.add(UNIT_BOX, M(0, DECK + 0.03, WATER_EDGE_Z + 0.18, HALF_W * 2 + 1.0, 0.14, 0.64), { aPart: 1 });
  const wallGeo = wallBatch.build();
  const wallMat = new THREE.ShaderMaterial({
    vertexShader: WALL_VERT,
    fragmentShader: WALL_FRAG,
    uniforms: { ...LIGHTS },
    side: THREE.DoubleSide,
    fog: false,
  });
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.name = 'promenade-wall';
  group.add(wall);

  /* =====================================================================
   * 3) 金属护栏 + 路灯灯杆（1 draw call，共享拉丝金属材质）
   * ===================================================================== */
  const metal = createBatch();

  // 3.1 护栏立柱：约每 2.4m 一根，高 1.1m，截面 6cm
  const POST_N = Math.round((HALF_W * 2) / 2.4) + 1;
  for (let i = 0; i < POST_N; i++) {
    const x = -HALF_W + (i * (HALF_W * 2)) / (POST_N - 1);
    metal.add(UNIT_BOX, M(x, DECK + RAIL_H * 0.5, RAIL_Z, 0.06, RAIL_H, 0.06), { aTint: 0.25 });
    metal.add(UNIT_BOX, M(x, DECK + 0.014, RAIL_Z, 0.13, 0.028, 0.13), { aTint: 0.10 });   // 底座脚板
  }
  const RAIL_LEN = HALF_W * 2 + 0.6;
  // 3.2 顶部扶手（圆润圆柱截面，顶面严格在 deckY + 1.1）
  metal.add(GEO_ROUND_RAIL, M(0, DECK + RAIL_H - 0.042, RAIL_Z, 0.042, RAIL_LEN, 0.042, 0, 0, Math.PI / 2), { aTint: 1.0 });
  // 3.3 底部横梁
  metal.add(UNIT_BOX, M(0, DECK + 0.14, RAIL_Z, RAIL_LEN, 0.06, 0.05), { aTint: 0.35 });
  // 3.4 三道细中栏（半径 18mm，兼顾观感与抗锯齿）
  for (const h of [0.42, 0.66, 0.90]) {
    metal.add(GEO_ROD, M(0, DECK + h, RAIL_Z, 0.018, RAIL_LEN, 0.018, 0, 0, Math.PI / 2), { aTint: 0.6 });
  }

  // 3.5 路灯灯杆（细金属杆 + 短悬臂 + 现代方灯头外壳）
  for (const L of LAMP_LIST) {
    const x = L.x;
    metal.add(GEO_LAMP_FLANGE, M(x, DECK + 0.035, LAMP_Z_POLE), { aTint: 0.15 });
    metal.add(GEO_LAMP_POLE, M(x, DECK + LAMP_POLE_H * 0.5, LAMP_Z_POLE, 1, LAMP_POLE_H, 1), { aTint: 0.30 });
    metal.add(UNIT_BOX, M(x, DECK + 4.47, LAMP_Z_POLE + 0.31, 0.055, 0.06, 0.62), { aTint: 0.50 });      // 悬臂
    metal.add(UNIT_BOX, M(x, DECK + 4.47, LAMP_Z_HEAD, 0.56, 0.10, 0.30), { aTint: 0.60 });              // 灯头外壳
    metal.add(UNIT_BOX, M(x, DECK + 4.535, LAMP_Z_HEAD, 0.62, 0.022, 0.36), { aTint: 0.80 });            // 顶盖
  }

  const metalGeo = metal.build();
  const metalMat = new THREE.ShaderMaterial({
    vertexShader: METAL_VERT,
    fragmentShader: METAL_FRAG,
    uniforms: { ...LIGHTS },
    fog: false,
  });
  const metalMesh = new THREE.Mesh(metalGeo, metalMat);
  metalMesh.name = 'promenade-railing-and-poles';
  group.add(metalMesh);

  /* =====================================================================
   * 4) 灯头发光体（合并 1 个 Mesh，1 draw call）
   * ===================================================================== */
  const headBatch = createBatch();
  for (const L of LAMP_LIST) {
    headBatch.add(UNIT_BOX, M(L.x, LAMP_HEAD_Y, LAMP_Z_HEAD, 0.48, 0.05, 0.24), null);
  }
  const headGeo = headBatch.build();
  const headMat = new THREE.ShaderMaterial({
    vertexShader: HEAD_VERT,
    fragmentShader: HEAD_FRAG,
    uniforms: { uTime: LIGHTS.uTime, uFogColor: LIGHTS.uFogColor, uFogDensity: LIGHTS.uFogDensity },
    fog: false,
  });
  const heads = new THREE.Mesh(headGeo, headMat);
  heads.name = 'promenade-lamp-heads';
  group.add(heads);

  /* =====================================================================
   * 5) 灯头光晕（加法混合 billboard，1 draw call）
   * ===================================================================== */
  const HALO_SIZE = 0.72;   // 世界尺寸（半径，米）——灯头 0.5m 级，光晕约为其 1.4 倍
  const haloGeo = (() => {
    const corners = [[-1, -1], [1, -1], [-1, 1], [-1, 1], [1, -1], [1, 1]];
    const n = LAMP_LIST.length * 6;
    const pos = new Float32Array(n * 3);
    const cor = new Float32Array(n * 2);
    let k = 0;
    for (const L of LAMP_LIST) {
      for (const c of corners) {
        pos[k * 3] = L.x; pos[k * 3 + 1] = DECK + 4.43; pos[k * 3 + 2] = LAMP_Z_HEAD;
        cor[k * 2] = c[0]; cor[k * 2 + 1] = c[1];
        k++;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCorner', new THREE.BufferAttribute(cor, 2));
    g.computeBoundingSphere();
    g.boundingSphere.radius += HALO_SIZE + 0.5;
    return g;
  })();
  const haloMat = new THREE.ShaderMaterial({
    vertexShader: HALO_VERT,
    fragmentShader: HALO_FRAG,
    uniforms: { uTime: LIGHTS.uTime, uHaloSize: { value: HALO_SIZE }, uFogDensity: LIGHTS.uFogDensity },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.name = 'promenade-lamp-halo';
  halo.renderOrder = 3;
  group.add(halo);

  /* =====================================================================
   * 6) 长椅（合并 1 个 Mesh，1 draw call）
   * ===================================================================== */
  const benchBatch = createBatch();
  for (const b of BENCHES) {
    const B = M(b.x, DECK, b.z, 1, 1, 1, 0, b.ry, 0);
    const put = (g, x, y, z, sx, sy, sz, rx, ry, rz, mat) => {
      benchBatch.add(g, mul(B, M(x, y, z, sx, sy, sz, rx, ry, rz)), { aMat: mat });
    };
    // 座面 3 条木条（座面顶约 0.47m）
    for (let i = -1; i <= 1; i++) put(UNIT_BOX, 0, 0.445, i * 0.165, 1.70, 0.045, 0.14, 0, 0, 0, 0);
    // 靠背 2 条木条（略后倾，顶部约 0.83m）
    for (let i = 0; i < 2; i++) {
      const yy = 0.61 + i * 0.15;
      const zz = 0.23 + (yy - 0.44) * 0.14;
      put(UNIT_BOX, 0, yy, zz, 1.70, 0.115, 0.04, 0.14, 0, 0, 0);
    }
    // 金属侧架 + 靠背立柱 + 横撑
    for (const sx of [-0.70, 0.70]) {
      put(UNIT_BOX, sx, 0.215, 0.0, 0.055, 0.43, 0.50, 0, 0, 0, 1);
      put(UNIT_BOX, sx, 0.63, 0.238, 0.055, 0.50, 0.05, 0.14, 0, 0, 1);
    }
    put(UNIT_BOX, 0, 0.16, 0.0, 1.40, 0.045, 0.045, 0, 0, 0, 1);
  }
  const benchGeo = benchBatch.build();

  /* =====================================================================
   * 7) 花坛 + 灌木 + 防撞柱（合并 1 个 Mesh，1 draw call）
   * ===================================================================== */
  const propBatch = createBatch();
  const rng = mulberry32(20270101);

  for (const pl of PLANTERS) {
    const B = M(pl.x, DECK, pl.z, 1, 1, 1, 0, pl.ry, 0);
    const put = (g, x, y, z, sx, sy, sz, rx, ry, rz, mat) => {
      propBatch.add(g, mul(B, M(x, y, z, sx, sy, sz, rx, ry, rz)), { aMat: mat });
    };
    put(UNIT_BOX, 0, 0.18, 0, 1.62, 0.36, 0.64, 0, 0, 0, 2);     // 石材箱体
    put(UNIT_BOX, 0, 0.405, 0, 1.76, 0.09, 0.78, 0, 0, 0, 2);    // 压顶
    put(UNIT_BOX, 0, 0.445, 0, 1.46, 0.05, 0.50, 0, 0, 0, 4);    // 土面
    // 3 团压扁的球体灌木（顶高 < 1m）
    const blobs = [[-0.46, 0.40, 0.225, 0.29], [0.02, 0.46, 0.255, 0.32], [0.47, 0.37, 0.215, 0.27]];
    for (const [bx, brx, bry, brz] of blobs) {
      const jx = bx + (rng() - 0.5) * 0.08;
      const jz = (rng() - 0.5) * 0.10;
      put(UNIT_SPHERE, jx, 0.45 + bry * 0.62, jz, brx, bry, brz, 0, rng() * 3.14, 0, 3);
    }
  }

  for (const bo of BOLLARDS) {
    const B = M(bo.x, DECK, bo.z, 1, 1, 1);
    propBatch.add(GEO_BOLLARD, mul(B, M(0, 0.35, 0)), { aMat: 1 });
    propBatch.add(GEO_BOLLARD_CAP, mul(B, M(0, 0.735, 0)), { aMat: 1 });
    propBatch.add(GEO_BOLLARD_BAND, mul(B, M(0, 0.56, 0)), { aMat: 2 });   // 反光浅色环带
  }
  const propGeo = propBatch.build();

  const propMat = new THREE.ShaderMaterial({
    vertexShader: PROP_VERT,
    fragmentShader: PROP_FRAG,
    uniforms: { ...LIGHTS },
    fog: false,
  });
  const benches = new THREE.Mesh(benchGeo, propMat);
  benches.name = 'promenade-benches';
  group.add(benches);
  const props = new THREE.Mesh(propGeo, propMat);
  props.name = 'promenade-planters-bollards';
  group.add(props);

  // 初始化一次包围球，避免首帧抖动
  group.updateMatrixWorld(true);

  /* ---------- 每帧更新 ---------- */
  function update(time, lights) {
    LIGHTS.uTime.value = time || 0;

    const n = Math.min(6, lights ? lights.length : 0);
    for (let i = 0; i < n; i++) {
      const l = lights[i];
      if (!l) continue;
      if (l.pos) lightPositions[i].copy(l.pos);
      if (l.col) lightColors[i].copy(l.col);
    }
    // 清掉上一帧多余的灯，避免残留
    for (let i = n; i < 6; i++) {
      lightColors[i].set(0, 0, 0);
    }
    LIGHTS.uLightCount.value = n;
  }

  return { group, update, lamps: LAMP_LIST, uniforms: LIGHTS };
}