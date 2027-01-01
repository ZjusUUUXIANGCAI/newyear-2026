// 城市天际线：现代化国际大都市江畔跨年夜
// · 全部楼体合并为 1 个 BufferGeometry + 1 个 ShaderMaterial（≤1 draw call）
// · 其余：AIA 招牌平面、岸线/桥面灯火 Points、航空障碍灯 Points、斜拉索 LineSegments、桥上车灯 Points
// · 供江面倒影使用的 1024×1 剖面纹理 profileTex（u 映射 x∈[cityMinX, cityMaxX]）
import * as THREE from 'three';
import { WORLD } from './world.js';

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================== 着色器 ============================== */

const CITY_VERT = /* glsl */`
attribute float aSeed;
attribute float aFace;
attribute float aTop;
attribute float aStyle;
attribute float aSpan;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vNrm;
varying float vSeed;
varying float vFace;
varying float vTop;
varying float vStyle;
varying float vSpan;
varying float vDist;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  vWorld = wp.xyz;
  vUv = uv;
  vNrm = mat3(modelMatrix) * normal;
  vSeed = aSeed;
  vFace = aFace;
  vTop = aTop;
  vStyle = aStyle;
  vSpan = aSpan;
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}
`;

const CITY_FRAG = /* glsl */`
precision highp float;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vNrm;
varying float vSeed;
varying float vFace;
varying float vTop;
varying float vStyle;
varying float vSpan;
varying float vDist;

uniform float uTime;
uniform vec3 uFog;
uniform vec3 uFogWarm;
uniform float uFogDensity;
uniform float uCrownBase;
uniform vec3 uLightPos[6];
uniform vec3 uLightCol[6];
uniform int uLightCount;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash1(float n) { return fract(sin(n * 78.233) * 43758.5453); }

vec3 crownColor(int st) {
  if (st == 2) return vec3(0.30, 0.86, 1.00);   // 斜交网格塔：冷青
  if (st == 3) return vec3(0.42, 0.90, 1.00);   // 青色冠顶
  if (st == 5) return vec3(0.82, 0.90, 1.00);   // 冷白方冠
  if (st == 6) return vec3(0.80, 0.70, 1.00);   // 淡紫 LED
  if (st == 7) return vec3(1.00, 0.64, 0.28);   // 琥珀
  if (st == 4) return vec3(1.00, 0.76, 0.40);   // 暖金
  if (st == 8) return vec3(1.00, 0.96, 0.88);   // 施工白灯
  if (st == 12) return vec3(1.00, 0.86, 0.64);  // 桥面灯带
  if (st == 21) return vec3(0.26, 0.50, 1.00);  // 蓝色边线
  if (st == 22) return vec3(1.00, 0.34, 0.72);  // 粉色边线
  if (st == 31) return vec3(0.84, 0.90, 1.00);  // 冷白
  if (st == 32) return vec3(0.28, 0.90, 1.00);  // 青
  return vec3(1.00, 0.76, 0.44);
}

void main() {
  int st = int(vStyle + 0.5);
  int fc = int(vFace + 0.5);
  float hN = clamp(vUv.y / max(vTop, 1.0), 0.0, 1.0);
  float u01 = clamp(vUv.x / max(vSpan, 0.001), 0.0, 1.0);
  float bseed = hash1(vSeed * 2.31 + 1.7);
  float bseed2 = hash1(vSeed * 5.17 + 9.3);
  vec3 N = normalize(vNrm);
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), 3.0);

  vec3 col = vec3(0.0);
  float emitAmt = 0.0;

  if (fc == 1) {
    // ---- 屋顶（深色 + 轻微防水层纹理）----
    col = vec3(0.016, 0.021, 0.038) + vec3(0.030, 0.042, 0.072) * (0.35 + 0.65 * bseed);
    col *= 0.85 + 0.30 * hash(floor(vUv.xy * 0.25) + vSeed);
  } else if (fc == 2) {
    // ---- 发光冠顶 / 灯带 ----
    vec3 cc = crownColor(st);
    float band = 0.84 + 0.16 * sin(vUv.y * 0.5 + vSeed);
    float panel = 0.86 + 0.14 * step(0.5, fract(vUv.x / 2.4 + vSeed));
    col = cc * 1.12 * band * panel;
    if (st == 12) col *= 0.50;   // 桥面灯带克制发光
    if (st == 4) col *= 0.62;    // 古典楼檐口不过曝
    if (st == 4) {
      // 暖金穹顶：顶部更亮 + 竖向肋
      float dg = clamp(vUv.y / 11.0, 0.0, 1.0);
      col = mix(vec3(1.00, 0.60, 0.26), vec3(1.00, 0.92, 0.66), dg) * (0.85 + 0.45 * dg) * 1.25;
      col *= 0.86 + 0.14 * sin(vUv.x * 1.9);
    }
    col *= 0.94 + 0.06 * sin(uTime * 0.9 + vSeed * 3.0 + vUv.x * 0.2);
    emitAmt = 0.65;
  } else if (fc == 3) {
    // ---- 深色结构：塔吊 / 天线 / 设备箱 / 桥墩 ----
    col = vec3(0.020, 0.024, 0.038);
    if (st == 12) col = vec3(0.030, 0.033, 0.044);
    if (st == 4 || st == 41) col = vec3(0.050, 0.032, 0.014);
    float band = 0.82 + 0.18 * step(0.5, fract(vUv.y * 0.33));
    col *= band * (0.75 + 0.5 * bseed);
  } else if (fc == 4) {
    // ---- 金色皇冠（金黄色双峰翼状屋顶）----
    float gy = clamp((vWorld.y - uCrownBase) / 36.0, 0.0, 1.0);
    vec3 gA = vec3(1.00, 0.50, 0.07);
    vec3 gB = vec3(1.00, 0.78, 0.24);
    vec3 gC = vec3(1.00, 0.95, 0.68);
    vec3 gc = mix(gA, gB, smoothstep(0.05, 0.55, gy));
    gc = mix(gc, gC, smoothstep(0.58, 1.00, gy));
    gc *= 0.86 + 0.14 * sin(vUv.x * 1.9 + vSeed);
    gc *= 0.96;
    gc *= 1.0 + 0.10 * sin(uTime * 0.7 + vUv.x * 0.25 + gy * 5.0 + vSeed);
    col = gc;
    emitAmt = 0.70;
  } else {
    // ---- 立面 ----
    if (st == 1) {
      // 中央地标塔：洋红/紫罗兰 LED 媒体立面（下部深蓝玻璃）
      float lower = 1.0 - smoothstep(34.0, 44.0, vUv.y);
      vec2 g = vec2(vUv.x / 3.0, vUv.y / 3.4);
      vec2 cell = floor(g);
      vec2 f = fract(g);
      float vStrip = smoothstep(0.20, 0.06, abs(f.x - 0.5));
      float hBar = smoothstep(0.46, 0.34, abs(f.y - 0.5));
      float led = max(vStrip, hBar * 0.8);
      float wave = 0.5 + 0.5 * sin(uTime * 0.5 + vUv.y * 0.075 + u01 * 5.0 + sin(u01 * 8.0 + uTime * 0.17 + vSeed) * 1.7);
      float wave2 = 0.5 + 0.5 * sin(uTime * 0.19 - u01 * 10.0 + vUv.y * 0.042 + vSeed);
      vec3 mA = vec3(0.784, 0.235, 0.910);
      vec3 mB = vec3(0.894, 0.424, 1.000);
      vec3 mC = vec3(0.541, 0.141, 0.722);
      vec3 mc = mix(mC, mA, smoothstep(0.10, 0.55, wave));
      mc = mix(mc, mB, smoothstep(0.55, 1.00, wave));
      float px = 0.30 + 0.70 * wave2;
      vec3 upLED = mc * (0.30 + 0.85 * led * px);
      // LED 灯珠点阵
      vec2 pf = f - 0.5;
      float bead = smoothstep(0.42, 0.16, length(pf));
      upLED += mc * bead * (0.26 + 0.55 * wave) * (0.4 + 0.6 * hash(cell + vSeed * 7.7));
      // 大块面板熄灯/变暗，打破均匀
      float blk = step(0.84, hash(floor(cell / vec2(2.0, 5.0)) + vSeed * 3.7));
      upLED *= 1.0 - blk * 0.5;
      // 竖向主肋
      float rib = smoothstep(0.035, 0.012, abs(fract(vUv.x / 6.0) - 0.5));
      upLED += mB * rib * 0.34;
      // 下部：深蓝玻璃 + 水平暗带
      float gy = fract(vUv.y / 6.4);
      float hb = step(0.58, gy);
      vec3 low = mix(vec3(0.036, 0.062, 0.130), vec3(0.018, 0.030, 0.068), hb);
      low += vec3(0.10, 0.17, 0.32) * 0.5 * smoothstep(0.15, 0.5, f.x) * step(0.42, gy) * (1.0 - hb);
      low += mC * 0.42 * smoothstep(0.030, 0.010, abs(fract(vUv.x / 6.0) - 0.5));
      low += vec3(0.06, 0.10, 0.20) * fres;
      col = mix(upLED, low, lower);
    } else if (st == 2) {
      // 金色斜交网格塔（BOC 式菱形 X 网格）
      float cell = 13.0;
      float a1 = abs(fract((vUv.x + vUv.y) / cell + 0.5) - 0.5) * cell;
      float a2 = abs(fract((vUv.x - vUv.y) / cell + 0.5) - 0.5) * cell;
      float dm = min(a1, a2);
      float bar = 1.0 - smoothstep(1.0, 1.9, dm);
      float node = 1.0 - smoothstep(1.6, 3.0, length(vec2(a1, a2)));
      vec3 bg = vec3(0.018, 0.028, 0.056);
      bg += vec3(0.060, 0.042, 0.018) * (0.35 + 0.35 * sin(vUv.y * 0.035 + vSeed * 2.0));
      bg *= 0.82 + 0.18 * step(0.5, fract(vUv.y / 3.9));
      bg += vec3(0.05, 0.08, 0.15) * fres;
      float pan = hash(floor(vec2((vUv.x + vUv.y) / cell, (vUv.x - vUv.y) / cell)) + vSeed * 5.3);
      vec3 bc = mix(vec3(1.0, 0.52, 0.09), vec3(1.0, 0.82, 0.30), 0.30 + 0.70 * pan);
      bc *= 0.86 + 0.14 * sin(uTime * 0.8 + pan * 25.0 + vUv.y * 0.02);
      col = bg * (1.0 - bar * 0.92) + bc * bar * (0.95 + 0.45 * node) * (0.80 + 0.35 * hN);
      float vr = smoothstep(0.045, 0.015, min(fract(vUv.x / 10.5), 1.0 - fract(vUv.x / 10.5)));
      col += vec3(1.0, 0.70, 0.22) * vr * 0.35;
      emitAmt = bar * 0.35;
    } else if (st == 3) {
      // 青色冠顶玻璃塔：冷白/淡蓝玻璃幕墙 + 竖向灯带
      vec3 glass = mix(vec3(0.030, 0.052, 0.100), vec3(0.062, 0.098, 0.170), hN);
      float fy = fract(vUv.y / 3.8);
      float fLine = smoothstep(0.10, 0.03, min(fy, 1.0 - fy));
      glass *= 1.0 - 0.48 * fLine;
      float fx = fract(vUv.x / 2.8);
      glass *= 0.82 + 0.30 * smoothstep(0.10, 0.0, min(fx, 1.0 - fx));
      glass += vec3(0.07, 0.11, 0.20) * fres;
      float strip = smoothstep(0.042, 0.015, abs(fract(vUv.x / 5.6 + 0.5) - 0.5));
      float sPhase = hash1(floor(vUv.x / 5.6 + 0.5) + vSeed);
      float sShim = 0.72 + 0.28 * sin(uTime * 0.8 + sPhase * 20.0 + vUv.y * 0.03);
      col = glass;
      col += vec3(0.42, 0.88, 1.0) * strip * sShim * 0.72;
      float rowIdx = floor(vUv.y / 3.8);
      float ribRow = step(0.84, hash(vec2(floor(rowIdx * 0.34), vSeed * 9.1)));
      float ribMask = smoothstep(0.40, 0.30, abs(fy - 0.5));
      col += vec3(0.86, 0.94, 1.0) * ribRow * ribMask * 0.58;
      emitAmt = max(strip * 0.8, ribRow * ribMask * 0.7);
    } else if (st == 4) {
      // 岸边古典柱廊低楼：暖金泛光 + 柱列节奏
      float ty = vUv.y;
      float colP = fract((vUv.x + vSeed * 3.0) / 4.6);
      float isCol = smoothstep(0.08, 0.14, colP) * (1.0 - smoothstep(0.46, 0.52, colP));
      float colCore = smoothstep(0.12, 0.22, colP) * (1.0 - smoothstep(0.38, 0.48, colP));
      vec3 recess = vec3(0.090, 0.060, 0.028);
      vec3 shaft = vec3(0.46, 0.30, 0.13);
      vec3 lit = vec3(0.90, 0.64, 0.32);
      vec3 base = mix(recess, shaft, isCol);
      base = mix(base, lit, colCore * 0.7);
      float capB = smoothstep(21.0, 22.0, ty) * (1.0 - smoothstep(23.0, 24.0, ty));
      base += lit * capB * 0.35;
      float plinth = 1.0 - smoothstep(1.6, 2.4, ty);
      base = mix(base, vec3(0.16, 0.10, 0.045), plinth * 0.75);
      float flood = 0.72 + 0.42 * smoothstep(0.0, 18.0, ty);
      col = base * flood * 0.86;
      emitAmt = 0.42;
    } else if (st == 41) {
      // 暖金石材墙体（古典楼女儿墙/阁楼层）
      float g = 0.5 + 0.5 * sin(vUv.x * 0.33 + vSeed * 2.0);
      col = mix(vec3(0.24, 0.15, 0.068), vec3(0.48, 0.31, 0.145), g);
      col *= 0.85 + 0.25 * hN;
      float p = fract(vUv.x / 5.0 + 0.5);
      col *= 0.86 + 0.24 * smoothstep(0.36, 0.44, p) * (1.0 - smoothstep(0.56, 0.64, p));
      col += vec3(1.0, 0.84, 0.52) * smoothstep(0.86, 1.0, hN) * 0.45;
      emitAmt = 0.35;
    } else if (st == 42) {
      // 穹顶鼓座：竖向肋
      float fx2 = fract(vUv.x / 2.6 + vSeed);
      float rib2 = smoothstep(0.30, 0.42, fx2) * (1.0 - smoothstep(0.58, 0.70, fx2));
      col = mix(vec3(0.13, 0.083, 0.036), vec3(0.66, 0.44, 0.20), rib2);
      col *= 0.82 + 0.30 * hN;
      emitAmt = 0.30;
    } else if (st == 5) {
      // 右侧冷白冠顶方塔：暖黄点阵窗 + 冷白轮廓灯
      vec2 g = vec2(vUv.x / 2.9, vUv.y / 3.4);
      vec2 cell = floor(g);
      vec2 f = fract(g);
      vec2 pf = abs(f - 0.5);
      float win = step(0.26, pf.x) * step(pf.y, 0.34);
      float r = hash(cell + vSeed * 71.3);
      float r2 = hash(cell.yx + vSeed * 17.1);
      float lit = step(0.44, r);
      float rowOff = step(0.80, hash(vec2(floor(cell.y * 0.5), vSeed * 3.3)));
      float colOff = step(0.80, hash(vec2(floor(cell.x * 0.33), vSeed * 8.9)));
      lit *= (1.0 - rowOff * 0.85) * (1.0 - colOff * 0.6);
      float flick = step(0.97, r2) * (0.5 + 0.5 * sin(uTime * (1.4 + r2 * 2.5) + r * 30.0));
      lit = clamp(lit + flick * 0.55, 0.0, 1.0);
      vec3 wc = mix(vec3(1.0, 0.68, 0.32), vec3(1.0, 0.86, 0.58), step(0.62, r2));
      float bright = (0.34 + 0.60 * fract(r * 7.3)) * (0.6 + 0.6 * bseed);
      col = mix(vec3(0.036, 0.045, 0.070), vec3(0.014, 0.020, 0.040), hN);
      col = mix(col, vec3(0.030, 0.036, 0.058), win * (1.0 - lit));
      col += wc * win * lit * bright * 0.95;
      float edge = smoothstep(0.030, 0.010, min(u01, 1.0 - u01));
      col += vec3(0.62, 0.80, 1.0) * edge * 0.58;
      float fl = abs(fract(vUv.y / 27.2) - 0.5);
      col += vec3(0.55, 0.72, 1.0) * smoothstep(0.482, 0.496, fl) * 0.30;
      col += vec3(0.06, 0.09, 0.16) * fres;
      emitAmt = edge * 0.4;
    } else if (st == 6) {
      // 淡紫白 LED 点阵裙楼（缓慢变化）
      vec2 g = vUv.xy / 2.3;
      vec2 cell = floor(g);
      vec2 f = fract(g);
      float ledDot = smoothstep(0.40, 0.14, length(f - 0.5));
      float wv = 0.5 + 0.5 * sin(u01 * 7.0 + vUv.y * 0.07 - uTime * 0.50 + sin(u01 * 12.0 + uTime * 0.21) * 1.2);
      float wv2 = 0.5 + 0.5 * sin(vUv.y * 0.15 + uTime * 0.28 + sin(u01 * 4.5 + vSeed) * 1.6);
      vec2 blk = floor(vUv.xy / vec2(11.5, 8.0));
      float bOn = step(0.20, hash(blk + vSeed * 2.7));
      float gap = step(0.05, fract(vUv.y / 8.0)) * step(0.035, fract(vUv.x / 11.5));
      vec3 lav = mix(vec3(0.62, 0.50, 0.95), vec3(0.95, 0.91, 1.0), smoothstep(0.15, 0.85, wv));
      float lum = (0.26 + 0.86 * wv2) * bOn * gap;
      col = vec3(0.016, 0.020, 0.044) + lav * ledDot * lum * 0.70;
      // 底部橱窗暖光带（0~5m）
      float shop = 1.0 - smoothstep(4.2, 5.4, vUv.y);
      float sx = fract(vUv.x / 3.6 + vSeed * 0.37);
      float shopGlass = step(0.14, sx) * (1.0 - step(0.86, sx));
      col = mix(col, vec3(1.0, 0.74, 0.42) * (0.55 + 0.45 * bseed) * (0.55 + 0.45 * shopGlass), shop * 0.82);
      emitAmt = 0.45;
    } else if (st == 7) {
      // AIA 大楼：暗金/深色幕墙 + 暖琥珀色水平窗带
      vec3 base = mix(vec3(0.040, 0.030, 0.022), vec3(0.020, 0.019, 0.020), hN);
      float by = fract(vUv.y / 4.6);
      float band = smoothstep(0.20, 0.28, by) * (1.0 - smoothstep(0.74, 0.82, by));
      float mx = fract(vUv.x / 3.0);
      float mul = step(0.10, mx) * (1.0 - step(0.90, mx));
      float r = hash(vec2(floor(vUv.x / 3.0), floor(vUv.y / 4.6)) + vSeed * 3.1);
      float rrow = hash(vec2(floor(vUv.y / 4.6), vSeed * 9.7));
      float lit = step(0.22, r) * (1.0 - step(0.86, rrow));
      vec3 amber = mix(vec3(1.0, 0.56, 0.22), vec3(1.0, 0.76, 0.40), r);
      col = base + amber * band * mul * lit * (0.45 + 0.45 * bseed) * 0.80;
      float fin = smoothstep(0.05, 0.015, abs(fract(vUv.x / 9.0 + 0.5) - 0.5));
      col += vec3(0.24, 0.14, 0.06) * fin * 0.65;
      col += vec3(0.30, 0.20, 0.10) * smoothstep(0.88, 1.0, hN) * 0.6;
      col += vec3(0.05, 0.055, 0.07) * fres;
    } else if (st == 8) {
      // 在建深色高楼：暗灰混凝土 + 零星施工灯
      vec3 conc = vec3(0.036, 0.040, 0.052);
      float sy = fract(vUv.y / 3.9);
      float slab = smoothstep(0.40, 0.47, sy) * (1.0 - smoothstep(0.53, 0.60, sy));
      conc *= 0.86 + 0.55 * slab;
      float rawTop = smoothstep(vTop - 30.0, vTop - 20.0, vUv.y);
      float cg = fract(vUv.x / 4.6);
      float frame = step(0.30, cg) * (1.0 - step(0.66, cg));
      conc = mix(conc, conc * (0.35 + 0.85 * frame), rawTop);
      vec2 g = vUv.xy / 3.9;
      vec2 cell = floor(g);
      vec2 pf = abs(fract(g) - 0.5);
      float r = hash(cell + vSeed * 23.7);
      float work = step(0.958, r) * smoothstep(0.36, 0.12, max(pf.x, pf.y));
      float wflick = 0.55 + 0.45 * sin(uTime * (1.8 + r * 4.0) + r * 30.0);
      col = conc;
      col += vec3(0.86, 0.93, 1.0) * work * (0.55 + 0.45 * wflick) * 1.7;
      float lowDone = 1.0 - smoothstep(18.0, 30.0, vUv.y);
      float wr = hash(cell.yx + vSeed * 7.3);
      float wlow = step(0.90, wr) * step(0.22, fract(g.x)) * (1.0 - step(0.78, fract(g.x))) * step(0.26, fract(g.y)) * (1.0 - step(0.78, fract(g.y)));
      col += vec3(1.0, 0.68, 0.36) * wlow * lowDone * 0.8;
      emitAmt = work * 0.8;
    } else if (st == 9) {
      // 暖色住宅楼：小窗点阵
      vec2 g = vec2(vUv.x / 2.6, vUv.y / 3.1);
      vec2 cell = floor(g);
      vec2 f = fract(g);
      float win = step(0.20, f.x) * (1.0 - step(0.80, f.x)) * step(0.28, f.y) * (1.0 - step(0.78, f.y));
      float r = hash(cell + vec2(vSeed * 61.7, vSeed * 29.3));
      float r2 = hash(cell.yx * 1.7 + vSeed * 11.0 + 4.2);
      float lit = step(0.52, r);
      float colOff = step(0.72, hash(vec2(floor(cell.x / 4.0), vSeed * 7.1)));
      float rowOff = step(0.80, hash(vec2(floor(cell.y / 2.0), vSeed * 3.7 + 9.0)));
      lit *= (1.0 - colOff * 0.6) * (1.0 - rowOff * 0.75);
      float flick = step(0.97, r2) * (0.5 + 0.5 * sin(uTime * (1.2 + r * 2.5) + r * 30.0));
      lit = clamp(lit + flick * 0.5, 0.0, 1.0);
      vec3 wc = mix(vec3(1.0, 0.64, 0.30), vec3(1.0, 0.84, 0.58), step(0.70, r2));
      float bright = (0.38 + 0.60 * fract(r * 7.31)) * (0.7 + 0.5 * bseed2);
      col = mix(vec3(0.030, 0.026, 0.036), vec3(0.014, 0.016, 0.028), hN);
      col += wc * win * lit * bright * 0.95;
    } else if (st == 10) {
      // 暖金办公楼：横向窗带 + 竖向石材肋
      float by = fract(vUv.y / 3.6);
      float band = step(0.22, by) * (1.0 - step(0.82, by));
      float r = hash(vec2(floor(vUv.x / 3.2), floor(vUv.y / 3.6)) + vSeed * 33.1);
      float r2 = hash(vec2(floor(vUv.y / 3.6), vSeed));
      float rowOff = step(0.84, r2);
      float lit = step(0.35, r) * (1.0 - rowOff * 0.9);
      float mx = fract(vUv.x / 3.2);
      float mul = step(0.10, mx) * (1.0 - step(0.90, mx));
      vec3 warm = mix(vec3(1.0, 0.66, 0.30), vec3(1.0, 0.86, 0.56), r2);
      vec3 base = mix(vec3(0.050, 0.036, 0.022), vec3(0.022, 0.022, 0.032), hN);
      col = base;
      col += warm * band * mul * lit * (0.55 + 0.45 * fract(r * 5.3)) * (0.55 + 0.45 * bseed) * 1.05;
      col += vec3(0.22, 0.13, 0.05) * (0.5 + 0.5 * sin(vUv.x * 0.4 + vSeed)) * 0.3 * (1.0 - band);
    } else if (st == 11) {
      // 冷调玻璃板楼
      vec3 glass = mix(vec3(0.028, 0.045, 0.085), vec3(0.050, 0.080, 0.140), hN);
      float fy = fract(vUv.y / 3.8);
      float fl = smoothstep(0.10, 0.03, min(fy, 1.0 - fy));
      glass *= 1.0 - 0.45 * fl;
      float fx = abs(fract(vUv.x / 2.6) - 0.5);
      float rib = smoothstep(0.44, 0.48, fx);
      vec2 cell = floor(vec2(vUv.x / 2.6, vUv.y / 3.8));
      float r = hash(cell + vSeed * 47.9);
      float lit = step(0.62, r) * (1.0 - step(0.82, hash(vec2(floor(cell.y * 0.5), vSeed * 5.1))));
      vec3 cool = mix(vec3(0.66, 0.82, 1.0), vec3(0.95, 0.97, 1.0), step(0.5, r));
      col = glass * (0.8 + 0.3 * rib);
      col += cool * rib * lit * 0.55;
      col += vec3(0.22, 0.30, 0.46) * smoothstep(0.86, 1.0, hN) * 0.5;
      col += vec3(0.06, 0.09, 0.16) * fres;
    } else if (st == 14) {
      // 沿江低层商业带：底层橱窗暖光 + 上方小窗
      vec2 g = vec2(vUv.x / 3.0, vUv.y / 3.4);
      vec2 cell = floor(g);
      vec2 f = fract(g);
      float win = step(0.18, f.x) * (1.0 - step(0.82, f.x)) * step(0.26, f.y) * (1.0 - step(0.78, f.y));
      float r = hash(cell + vSeed * 83.1);
      float lit = step(0.52, r);
      float above = smoothstep(4.4, 5.6, vUv.y);
      vec3 wc = mix(vec3(1.0, 0.70, 0.38), vec3(0.78, 0.86, 1.0), step(0.82, r));
      col = mix(vec3(0.040, 0.034, 0.038), vec3(0.016, 0.018, 0.030), hN);
      col += wc * win * lit * (0.35 + 0.45 * fract(r * 5.7)) * above;
      float shop = 1.0 - smoothstep(4.4, 5.6, vUv.y);
      float sx = fract(vUv.x / 3.6 + vSeed * 0.31);
      float glassS = step(0.14, sx) * (1.0 - step(0.86, sx));
      vec3 shopC = mix(vec3(1.0, 0.66, 0.32), vec3(1.0, 0.86, 0.62), hash1(floor(vUv.x / 3.6) + vSeed));
      col = mix(col, shopC * (0.65 + 0.5 * glassS), shop * 0.86);
      col += vec3(1.0, 0.80, 0.52) * smoothstep(0.55, 0.12, abs(vUv.y - 5.7)) * 0.55;
      col += vec3(1.0, 0.78, 0.46) * smoothstep(vTop - 1.4, vTop - 0.3, vUv.y) * 0.40;
      emitAmt = 0.42;
    } else {
      // 通用办公楼（style 0）：窗点阵 + 部分楼层连续灯带 + 楼层/列熄灯
      vec2 g = vec2(vUv.x / 3.2, vUv.y / 3.6);
      vec2 cell = floor(g);
      vec2 f = fract(g);
      float win = step(0.16, f.x) * (1.0 - step(0.84, f.x)) * step(0.24, f.y) * (1.0 - step(0.80, f.y));
      float r = hash(cell + vec2(vSeed * 91.7, vSeed * 37.3));
      float r2 = hash(cell.yx * 1.7 + vSeed * 11.0 + 4.2);
      float r3 = hash(cell * 0.73 + vSeed * 3.1);
      float lit = step(0.58, r);
      float colOff = step(0.74, hash(vec2(floor(cell.x * 0.31), vSeed * 7.1)));
      float rowOff = step(0.82, hash(vec2(floor(cell.y * 0.27), vSeed * 3.7 + 9.0)));
      lit *= (1.0 - colOff * 0.55) * (1.0 - rowOff * 0.65);
      float flick = step(0.965, r2) * (0.5 + 0.5 * sin(uTime * (1.5 + r3 * 3.0) + r * 30.0));
      lit = clamp(lit + flick * 0.6, 0.0, 1.0);
      float rowIdx = floor(g.y);
      float ribRow = step(0.865, hash(vec2(floor(rowIdx * 0.5), vSeed * 13.1)));
      float winRib = step(0.30, f.y) * (1.0 - step(0.78, f.y));
      float winUse = mix(win, winRib, ribRow);
      float litUse = mix(lit, 0.85 + 0.15 * hash(vec2(rowIdx, 3.0)), ribRow);
      float mood = 0.40 + 0.85 * bseed;
      vec3 warm = vec3(1.0, 0.68, 0.35);
      vec3 cool = vec3(0.60, 0.78, 1.0);
      vec3 wcol = mix(warm, cool, step(0.76, r2));
      float bright = (0.30 + 0.62 * fract(r * 7.31)) * mood;
      col = mix(vec3(0.030, 0.044, 0.078), vec3(0.012, 0.018, 0.036), hN);
      col = mix(col, vec3(0.024, 0.036, 0.066), winUse * (1.0 - litUse));
      col += wcol * winUse * litUse * bright * 0.80;
      col += mix(warm, vec3(0.85, 0.9, 1.0), step(0.6, bseed2)) * smoothstep(vTop - 2.0, vTop - 0.6, vUv.y) * 0.5 * step(0.35, bseed);
      col += vec3(0.05, 0.075, 0.13) * fres;
    }
  }

  // ---- 夜空环境 + 烟花点光（最多 6 个）----
  col += vec3(0.010, 0.016, 0.030) * (0.5 + 0.5 * N.y);
  float litFactor = 1.0 - emitAmt * 0.62;
  for (int i = 0; i < 6; i++) {
    if (i >= uLightCount) break;
    vec3 L = uLightPos[i] - vWorld;
    float d2 = dot(L, L);
    float att = 1.0 / (1.0 + d2 * 0.000017);
    float ndl = max(dot(N, normalize(L)), 0.0) * 0.80 + 0.20;
    col += uLightCol[i] * (att * ndl * 0.52 * litFactor);
  }

  // 统一压低整体发光强度，避免 Bloom 泛白、保留楼体细节（电影级夜景暗部为主）
  col *= 0.78;

  // ---- 大气透视（与 world.js FogExp2 同源；地平线略暖）----
  float fogF = 1.0 - exp(-uFogDensity * uFogDensity * 1.82 * vDist * vDist);
  vec3 fogC = mix(uFog, uFogWarm, smoothstep(130.0, 4.0, vWorld.y) * 0.5);
  col = mix(col, fogC, fogF * 0.92);

  gl_FragColor = vec4(col, 1.0);
}
`;

const SHORE_VERT = /* glsl */`
attribute float aPhase;
attribute float aSize;
attribute vec3 aColor;
varying float vPhase;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vPhase = aPhase;
  vColor = aColor;
  gl_PointSize = aSize * (300.0 / max(-mv.z, 20.0)) * 5.0;
}
`;

const SHORE_FRAG = /* glsl */`
precision highp float;
varying float vPhase;
varying vec3 vColor;
uniform float uTime;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 5.0);
  float tw = 0.78 + 0.22 * sin(uTime * 1.5 + vPhase * 6.283);
  gl_FragColor = vec4(vColor * 1.08, a * tw * 0.46);
}
`;

const BEACON_VERT = /* glsl */`
attribute float aPhase;
attribute float aSize;
attribute vec3 aColor;
attribute float aMode;
varying float vPhase;
varying vec3 vColor;
varying float vMode;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  vPhase = aPhase;
  vColor = aColor;
  vMode = aMode;
  gl_PointSize = aSize * (300.0 / max(-mv.z, 20.0)) * 5.0;
}
`;

const BEACON_FRAG = /* glsl */`
precision highp float;
varying float vPhase;
varying vec3 vColor;
varying float vMode;
uniform float uTime;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 4.0);
  float blink;
  if (vMode > 0.5) {
    blink = 0.70 + 0.30 * sin(uTime * 3.0 + vPhase * 6.283);
  } else {
    blink = 0.20 + 0.80 * smoothstep(0.70, 1.0, 0.5 + 0.5 * sin(uTime * 1.25 + vPhase * 6.283));
  }
  gl_FragColor = vec4(vColor * 1.5, a * blink);
}
`;

// 桥上缓慢移动的车灯（顶点着色器内沿 z 循环移动，无需 CPU 更新）
const CAR_VERT = /* glsl */`
attribute float aX;
attribute float aDir;
attribute float aSpeed;
attribute float aOffset;
attribute float aSize;
attribute vec3 aColor;
uniform float uTime;
varying vec3 vColor;
void main() {
  float L = 444.0;
  float z = -402.0 + mod(aOffset * L + uTime * aSpeed * aDir, L);
  vec4 mv = modelViewMatrix * vec4(aX, 16.5, z, 1.0);
  gl_Position = projectionMatrix * mv;
  vColor = aColor;
  gl_PointSize = aSize * (300.0 / max(-mv.z, 20.0)) * 6.5;
}
`;

const CAR_FRAG = /* glsl */`
precision highp float;
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  float a = exp(-d * d * 4.5);
  gl_FragColor = vec4(vColor * 1.7, a);
}
`;

/* ============================== 构建 ============================== */

// 风格编号（与着色器中的 st 分支一一对应）
const STY = {
  OFFICE: 0, LED: 1, DIAGRID: 2, CYAN: 3, CLASSIC: 4, CROWN: 5, LEDPOD: 6, AIA: 7,
  CONSTR: 8, RESID: 9, GOLD: 10, COOLGLASS: 11, BRIDGE: 12, COMMERCE: 14,
  ACC_BLUE: 21, ACC_PINK: 22, ACC_COOL: 31, ACC_CYAN: 32,
  WARMSTONE: 41, DRUM: 42,
};
const FACE = { WALL: 0, ROOF: 1, CROWN: 2, STRUCT: 3, GOLD: 4 };

// 金色皇冠底部高度（着色器里按世界 y 取金色渐变）
const CROWN_BASE = 228;

export function createCity() {
  const rng = mulberry32(20270101);
  const R = (a, b) => a + rng() * (b - a);
  const pickOne = (arr) => arr[(rng() * arr.length) | 0];

  const buildings = [];
  const placed = [];       // 已占用平面包围盒
  const lampArr = [];      // 岸线 / 桥面灯火
  const beaconArr = [];    // 航空障碍灯 + 施工白灯
  const profR = new Float32Array(1024), profG = new Float32Array(1024), profB = new Float32Array(1024), profA = new Float32Array(1024);

  /* ---------- 合并几何缓冲 ---------- */
  const pos = [], nrm = [], uvs = [], seeds = [], faces = [], tops = [], styles = [], spans = [], index = [];

  function pushV(x, y, z, nx, ny, nz, u, v, seed, style, top, face, span) {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uvs.push(u, v);
    seeds.push(seed); faces.push(face); tops.push(top); styles.push(style); spans.push(span);
  }

  // 平面墙：a→b 顺时针（俯视），法线自动取外向
  function addWall(ax, az, bx, bz, y0, y1, seed, style, top, face = 0) {
    const span = Math.hypot(bx - ax, bz - az);
    if (span < 1e-4) return;
    const nx = -(bz - az) / span, nz = (bx - ax) / span;
    const i0 = pos.length / 3;
    pushV(ax, y0, az, nx, 0, nz, 0, y0, seed, style, top, face, span);
    pushV(bx, y0, bz, nx, 0, nz, span, y0, seed, style, top, face, span);
    pushV(bx, y1, bz, nx, 0, nz, span, y1, seed, style, top, face, span);
    pushV(ax, y1, az, nx, 0, nz, 0, y1, seed, style, top, face, span);
    index.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }

  function addCap(corners, y, seed, style, top, face) {
    const i0 = pos.length / 3;
    for (const c of corners) pushV(c[0], y, c[1], 0, 1, 0, c[0], c[1], seed, style, top, face, 1);
    for (let i = 1; i < corners.length - 1; i++) index.push(i0, i0 + i, i0 + i + 1);
  }

  // 任意四点面（给法线提示，自动翻转到与提示同向）
  function addQuadPts(a, b, c, d, n, seed, style, top, face) {
    const i0 = pos.length / 3;
    const u1 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const v1 = Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]);
    pushV(a[0], a[1], a[2], n[0], n[1], n[2], 0, 0, seed, style, top, face, 1);
    pushV(b[0], b[1], b[2], n[0], n[1], n[2], u1, 0, seed, style, top, face, 1);
    pushV(c[0], c[1], c[2], n[0], n[1], n[2], u1, v1, seed, style, top, face, 1);
    pushV(d[0], d[1], d[2], n[0], n[1], n[2], 0, v1, seed, style, top, face, 1);
    index.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }

  // 几何法线版四点面（用于金色皇冠屋面），hint 用于决定正反
  function addQuadAuto(a, b, c, d, uv4, seed, style, top, face, hint) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const L = Math.hypot(nx, ny, nz) || 1;
    nx /= L; ny /= L; nz /= L;
    if (hint && (nx * hint[0] + ny * hint[1] + nz * hint[2]) < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const i0 = pos.length / 3;
    const P = [a, b, c, d];
    for (let k = 0; k < 4; k++) {
      pushV(P[k][0], P[k][1], P[k][2], nx, ny, nz, uv4[k][0], uv4[k][1], seed, style, top, face, 1);
    }
    index.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
  }

  // 盒状棱柱：中心 (cx,cz)，尺寸 w×d，可切角
  function boxCorners(cx, cz, w, d, chamfer = 0) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const c = Math.min(chamfer, w * 0.35, d * 0.35);
    if (c > 0.05) {
      return [[x1 - c, z1], [x1, z1 - c], [x1, z0 + c], [x1 - c, z0], [x0 + c, z0], [x0, z0 + c], [x0, z1 - c], [x0 + c, z1]];
    }
    return [[x1, z1], [x1, z0], [x0, z0], [x0, z1]];
  }

  function circleCorners(cx, cz, r, n, rot = 0) {
    const pts = [];
    for (let i = n - 1; i >= 0; i--) {
      const a = rot + (i / n) * Math.PI * 2;
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
    return pts;
  }

  // 一层楼体（棱柱 + 顶盖）
  function addTier(cx, cz, y0, y1, w, d, seed, style, top, opt = {}) {
    const corners = opt.corners || boxCorners(cx, cz, w, d, opt.chamfer || 0);
    const st = opt.style !== undefined ? opt.style : style;
    const fc = opt.face !== undefined ? opt.face : FACE.WALL;
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length];
      addWall(a[0], a[1], b[0], b[1], y0, y1, seed, st, top, fc);
    }
    if (opt.cap !== false) {
      addCap(corners, y1, seed, st, top, opt.capFace !== undefined ? opt.capFace : FACE.ROOF);
    }
  }

  // 任意两点之间的细长梁（塔吊臂、斜拉杆、天线、桥塔柱…）
  function addBeam(a, b, w, h, seed, style, top, face = FACE.STRUCT) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const L = Math.hypot(dx, dy, dz) || 1e-3;
    const d = [dx / L, dy / L, dz / L];
    let s = [-d[2], 0, d[0]];
    let sl = Math.hypot(s[0], s[1], s[2]);
    if (sl < 1e-4) { s = [1, 0, 0]; sl = 1; }
    s = [s[0] / sl, s[1] / sl, s[2] / sl];
    const u = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]];
    const hw = w * 0.5, hh = h * 0.5;
    const P = (base, ss, uu) => [
      base[0] + s[0] * hw * ss + u[0] * hh * uu,
      base[1] + s[1] * hw * ss + u[1] * hh * uu,
      base[2] + s[2] * hw * ss + u[2] * hh * uu,
    ];
    addQuadPts(P(a, 1, 1), P(b, 1, 1), P(b, 1, -1), P(a, 1, -1), s, seed, style, top, face);
    addQuadPts(P(a, -1, 1), P(b, -1, 1), P(b, -1, -1), P(a, -1, -1), [-s[0], -s[1], -s[2]], seed, style, top, face);
    addQuadPts(P(a, -1, 1), P(b, -1, 1), P(b, 1, 1), P(a, 1, 1), u, seed, style, top, face);
    addQuadPts(P(a, -1, -1), P(b, -1, -1), P(b, 1, -1), P(a, 1, -1), [-u[0], -u[1], -u[2]], seed, style, top, face);
    addQuadPts(P(a, -1, -1), P(a, 1, -1), P(a, 1, 1), P(a, -1, 1), [-d[0], -d[1], -d[2]], seed, style, top, face);
    addQuadPts(P(b, -1, -1), P(b, 1, -1), P(b, 1, 1), P(b, -1, 1), d, seed, style, top, face);
  }

  // 半球穹顶（uv.y = 距穹顶底的高度，供暖金渐变）
  function addDome(cx, cz, yBase, r, seed, style, top, face = FACE.CROWN, lon = 14, lat = 6) {
    const rings = [];
    for (let j = 0; j <= lat; j++) {
      const phi = (j / lat) * Math.PI * 0.5;
      const ry = yBase + Math.cos(phi) * r, rr = Math.sin(phi) * r;
      const row = [];
      for (let i = 0; i <= lon; i++) {
        const th = (i / lon) * Math.PI * 2;
        row.push([
          cx + Math.cos(th) * rr, ry, cz + Math.sin(th) * rr,
          Math.cos(th) * Math.sin(phi), Math.cos(phi), Math.sin(th) * Math.sin(phi),
          th * r, ry - yBase,
        ]);
      }
      rings.push(row);
    }
    for (let j = 0; j < lat; j++) {
      for (let i = 0; i < lon; i++) {
        const a = rings[j][i], b = rings[j][i + 1], c = rings[j + 1][i + 1], d = rings[j + 1][i];
        const i0 = pos.length / 3;
        const q = [a, b, c, d];
        for (let k = 0; k < 4; k++) {
          pushV(q[k][0], q[k][1], q[k][2], q[k][3], q[k][4], q[k][5], q[k][6], q[k][7], seed, style, top, face, 1);
        }
        index.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
      }
    }
  }

  /* ---------- 占地 / 避让 ---------- */
  function occupy(x, z, w, d, pad = 0) {
    placed.push({ x0: x - w / 2 - pad, x1: x + w / 2 + pad, z0: z - d / 2 - pad, z1: z + d / 2 + pad });
  }
  function overlaps(x, z, w, d, pad = 0) {
    const x0 = x - w / 2 - pad, x1 = x + w / 2 + pad, z0 = z - d / 2 - pad, z1 = z + d / 2 + pad;
    for (let i = 0; i < placed.length; i++) {
      const f = placed[i];
      if (x0 < f.x1 && x1 > f.x0 && z0 < f.z1 && z1 > f.z0) return true;
    }
    return false;
  }

  /* ---------- 倒影剖面纹理累加 ---------- */
  const tmpCol = new THREE.Color();
  function profileAdd(b) {
    const xmin = WORLD.cityMinX, xmax = WORLD.cityMaxX;
    const u = ((b.x - xmin) / (xmax - xmin)) * 1023;
    const sigma = Math.max(1.6, ((b.w || 20) * 0.55 / (xmax - xmin)) * 1024);
    const rad = Math.min(40, Math.ceil(sigma * 2.4));
    const h = b.h || 20;
    const bright = (0.30 + 0.70 * Math.min(1, h / 200)) * (b.profW !== undefined ? b.profW : 1);
    tmpCol.setHex(b.col !== undefined ? b.col : 0xffb060);
    const r = tmpCol.r * bright, g = tmpCol.g * bright, bl = tmpCol.b * bright;
    const aW = Math.min(1, h / 220);
    const u0 = Math.round(u);
    for (let i = -rad; i <= rad; i++) {
      const px = u0 + i;
      if (px < 0 || px >= 1024) continue;
      const w = Math.exp(-(i * i) / (2 * sigma * sigma));
      profR[px] += r * w; profG[px] += g * w; profB[px] += bl * w;
      if (aW * w > profA[px]) profA[px] = aW * w;
    }
  }

  function addBeacon(x, y, z, mode = 0) {
    beaconArr.push({ x, y, z, mode, phase: rng() });
  }

  function styleColor(style) {
    switch (style) {
      case STY.LED: return 0xd04cf0;
      case STY.DIAGRID: return 0xffb42a;
      case STY.CYAN: return 0x58d6ff;
      case STY.CLASSIC: return 0xffb44e;
      case STY.CROWN: return 0xd6e4ff;
      case STY.LEDPOD: return 0xc4acff;
      case STY.AIA: return 0xffa040;
      case STY.CONSTR: return 0x263040;
      case STY.RESID: return 0xffb458;
      case STY.GOLD: return 0xffb850;
      case STY.COOLGLASS: return 0x9cc0ff;
      case STY.COMMERCE: return 0xffae5a;
      default: return 0xffb45c;
    }
  }

  function pickAccent() {
    const r = rng();
    if (r < 0.10) return STY.ACC_BLUE;
    if (r < 0.16) return STY.ACC_PINK;
    if (r < 0.38) return STY.ACC_COOL;
    if (r < 0.48) return STY.ACC_CYAN;
    return STY.OFFICE;
  }

  function addCornerStrips(x, z, w, d, y0, y1, seed, style, top) {
    const hw = w / 2 + 0.12, hd = d / 2 + 0.12;
    const corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
    for (const [sx, sz] of corners) {
      addBeam([x + sx * hw, y0, z + sz * hd], [x + sx * hw, y1, z + sz * hd], 0.65, 0.65, seed, style, top, FACE.CROWN);
    }
  }

  /* ======================= 1. 中央地标塔（LED 媒体立面 + 金色皇冠） ======================= */
  function buildGoldCrown(cx, cz, yBase, seed, style, top) {
    const N = 30, halfLen = 17.5;
    const ridge = [], eaveF = [], eaveB = [];
    for (let i = 0; i <= N; i++) {
      const t = -1 + (2 * i) / N;
      const q = Math.abs(t);
      const g1 = Math.exp(-Math.pow((q - 0.64) / 0.30, 2));
      const ridgeY = yBase + 19 + 17 * g1 + 5 * Math.pow(q, 4);
      const eaveY = yBase + 5 + 6.5 * Math.pow(q, 3) + 2.5 * q * q;
      const D = 16.0 - 3.5 * q * q;
      const x = cx + t * halfLen;
      ridge.push([x, ridgeY, cz]);
      eaveF.push([x, eaveY, cz + D]);
      eaveB.push([x, eaveY, cz - D]);
    }
    const rz = 2.4;
    const uvf = (p) => [p[0] - (cx - halfLen), p[1] - yBase];
    for (let i = 0; i < N; i++) {
      const r0 = ridge[i], r1 = ridge[i + 1];
      // 正面（+z）屋面
      addQuadAuto([r0[0], r0[1], cz + rz], [r1[0], r1[1], cz + rz], eaveF[i + 1], eaveF[i],
        [uvf(r0), uvf(r1), uvf(eaveF[i + 1]), uvf(eaveF[i])], seed, style, top, FACE.GOLD, [0, 0.4, 1]);
      // 背面（-z）屋面
      addQuadAuto([r0[0], r0[1], cz - rz], [r1[0], r1[1], cz - rz], eaveB[i + 1], eaveB[i],
        [uvf(r0), uvf(r1), uvf(eaveB[i + 1]), uvf(eaveB[i])], seed, style, top, FACE.GOLD, [0, 0.4, -1]);
      // 檐底（下垂面）
      addQuadAuto(eaveF[i], eaveF[i + 1], eaveB[i + 1], eaveB[i],
        [uvf(eaveF[i]), uvf(eaveF[i + 1]), uvf(eaveB[i + 1]), uvf(eaveB[i])], seed, style, top, FACE.GOLD, [0, -1, 0]);
      // 正脊金梁
      addBeam([r0[0], r0[1] + 0.9, cz], [r1[0], r1[1] + 0.9, cz], 3.4, 2.2, seed, style, top, FACE.GOLD);
    }
    // 两端封板
    addQuadAuto(ridge[0], eaveF[0], eaveB[0], eaveB[0], [uvf(ridge[0]), uvf(eaveF[0]), uvf(eaveB[0]), uvf(eaveB[0])], seed, style, top, FACE.GOLD, [-1, 0, 0]);
    addQuadAuto(ridge[N], eaveF[N], eaveB[N], eaveB[N], [uvf(ridge[N]), uvf(eaveF[N]), uvf(eaveB[N]), uvf(eaveB[N])], seed, style, top, FACE.GOLD, [1, 0, 0]);
    // 双峰金饰（宝顶）
    for (const sx of [-1, 1]) {
      const t = sx * 0.64;
      const q = Math.abs(t);
      const pxx = cx + t * halfLen;
      const ry = yBase + 19 + 17 * Math.exp(-Math.pow((q - 0.64) / 0.30, 2)) + 5 * Math.pow(q, 4);
      addBeam([pxx, ry + 0.8, cz], [pxx, ry + 7.0, cz], 2.4, 2.4, seed, style, top, FACE.GOLD);
      addBeam([pxx, ry + 6.8, cz], [pxx, ry + 11.5, cz], 1.1, 1.1, seed, style, top, FACE.GOLD);
    }
  }

  (function buildLandmark() {
    const b = { x: -15, z: -470, w: 58, d: 58, h: 265, style: STY.LED, col: 0xc83ce8, seed: 3.1416, name: '中央 LED 地标塔' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 104, 58, 58, s, st, top, { chamfer: 2.5, cap: true });
    addTier(b.x, b.z, 103.4, 104.8, 59.4, 59.4, s, STY.ACC_PINK, top, { face: FACE.CROWN, cap: false });
    addTier(b.x, b.z, 104, 160, 48, 48, s, st, top, { chamfer: 2.0, cap: true });
    addTier(b.x, b.z, 159.4, 160.8, 49.4, 49.4, s, STY.ACC_PINK, top, { face: FACE.CROWN, cap: false });
    addTier(b.x, b.z, 160, 206, 38, 38, s, st, top, { chamfer: 1.8, cap: true });
    addTier(b.x, b.z, 205.4, 206.8, 39.4, 39.4, s, STY.ACC_PINK, top, { face: FACE.CROWN, cap: false });
    addTier(b.x, b.z, 206, CROWN_BASE, 28, 28, s, st, top, { chamfer: 1.4, cap: true });
    // 金冠底座
    addTier(b.x, b.z, CROWN_BASE - 3, CROWN_BASE + 4, 33, 25, s, STY.OFFICE, top, { face: FACE.CROWN, cap: false });
    buildGoldCrown(b.x, b.z, CROWN_BASE, s, st, top);
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
    addBeacon(b.x, 270, b.z, 0);
  })();

  /* ======================= 2. 金色斜交网格塔 ======================= */
  (function buildDiagrid() {
    const b = { x: -205, z: -480, w: 42, d: 42, h: 208, style: STY.DIAGRID, col: 0xffb428, seed: 8.71, name: '金色斜交网格塔' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 158, 42, 42, s, st, top, { chamfer: 4.2, cap: true });
    addTier(b.x, b.z, 158, 198, 36, 36, s, st, top, { chamfer: 3.4, cap: true });
    // 冷青发光冠顶
    addTier(b.x, b.z, 198, 208, 38.4, 38.4, s, st, top, { chamfer: 3.0, face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    addTier(b.x, b.z, 208, 217, 26, 26, s, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      addBeam([b.x + sx * 16.6, 204, b.z + sz * 16.6], [b.x + sx * 16.6, 221, b.z + sz * 16.6], 1.6, 1.6, s, st, top, FACE.CROWN);
    }
    addBeam([b.x, 217, b.z], [b.x, 233, b.z], 2.0, 2.0, s, st, top, FACE.CROWN);
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
    addBeacon(b.x, 233.6, b.z, 0);
  })();

  /* ======================= 3. 青色冠顶玻璃塔 ======================= */
  (function buildCyanTower() {
    const b = { x: -118, z: -440, w: 40, d: 40, h: 176, style: STY.CYAN, col: 0x58d6ff, seed: 12.37, name: '青色冠顶玻璃塔' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 148, 40, 40, s, st, top, { chamfer: 3.0, cap: true });
    addTier(b.x, b.z, 148, 170, 34, 34, s, st, top, { chamfer: 2.4, cap: true });
    addTier(b.x, b.z, 170, 182, 36.6, 36.6, s, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    addTier(b.x, b.z, 182, 188, 24, 24, s, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      addBeam([b.x + sx * 17.4, 176, b.z + sz * 17.4], [b.x + sx * 17.4, 194, b.z + sz * 17.4], 1.3, 1.3, s, st, top, FACE.CROWN);
    }
    addBeam([b.x, 188, b.z], [b.x, 203, b.z], 1.5, 1.5, s, st, top, FACE.STRUCT);
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
    addBeacon(b.x, 203.6, b.z, 0);
  })();

  /* ======================= 4. 岸边古典柱廊低楼（含穹顶） ======================= */
  (function buildClassical() {
    const b = { x: -332, z: -404, w: 96, d: 34, h: 30, style: STY.CLASSIC, col: 0xffb450, seed: 5.27, name: '岸边古典柱廊' };
    const s = b.seed, st = b.style, top = b.h;
    // 柱廊主体（0..24）
    addTier(b.x, b.z, 0, 24, 96, 34, s, st, 24, { cap: true });
    // 檐口（发光暖金）+ 女儿墙
    addTier(b.x, b.z, 24, 27.2, 100.5, 38.5, s, st, 27.2, { face: FACE.CROWN, cap: true, capFace: FACE.ROOF });
    addTier(b.x, b.z, 27.2, 30.8, 90, 29, s, STY.WARMSTONE, 30.8, { cap: true });
    // 中央大穹顶
    addTier(b.x, b.z, 27.2, 36.6, 0, 0, s, STY.DRUM, 36.6, { corners: circleCorners(b.x, b.z, 8.6, 14), cap: false });
    addCap(circleCorners(b.x, b.z, 8.6, 14), 36.6, s, STY.DRUM, 36.6, FACE.ROOF);
    addDome(b.x, b.z, 36.6, 8.9, s, st, 36.6, FACE.CROWN);
    addBeam([b.x, 45.4, b.z], [b.x, 51.2, b.z], 1.2, 1.2, s, st, 51.2, FACE.CROWN);
    // 两侧小穹顶
    for (const sx of [-1, 1]) {
      const dx = b.x + sx * 31;
      addTier(dx, b.z, 27.2, 33.6, 0, 0, s, STY.DRUM, 33.6, { corners: circleCorners(dx, b.z, 4.8, 10), cap: false });
      addCap(circleCorners(dx, b.z, 4.8, 10), 33.6, s, STY.DRUM, 33.6, FACE.ROOF);
      addDome(dx, b.z, 33.6, 5.0, s, st, 33.6, FACE.CROWN, 10, 4);
      addBeam([dx, 38.5, b.z], [dx, 42.4, b.z], 0.8, 0.8, s, st, 42.4, FACE.CROWN);
    }
    buildings.push(b);
    occupy(b.x, b.z, b.w + 6, b.d, 3);
    profileAdd(b);
  })();

  /* ======================= 5. 右侧冷白冠顶方塔 ======================= */
  (function buildCrownTower() {
    const b = { x: 122, z: -452, w: 44, d: 44, h: 196, style: STY.CROWN, col: 0xd6e4ff, seed: 17.73, name: '冷白冠顶方塔' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 162, 44, 44, s, st, top, { chamfer: 5.0, cap: true });
    addTier(b.x, b.z, 162, 186, 38, 38, s, st, top, { chamfer: 4.0, cap: true });
    addTier(b.x, b.z, 186, 196, 41, 41, s, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    addTier(b.x, b.z, 196, 203, 29, 29, s, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      addBeam([b.x + sx * 17.6, 196, b.z + sz * 17.6], [b.x + sx * 17.6, 209, b.z + sz * 17.6], 1.5, 1.5, s, st, top, FACE.CROWN);
    }
    addBeam([b.x, 203, b.z], [b.x, 217, b.z], 1.6, 1.6, s, st, top, FACE.STRUCT);
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
    addBeacon(b.x, 217.6, b.z, 0);
  })();

  /* ======================= 6. 淡紫白 LED 点阵裙楼 ×2 ======================= */
  (function buildLEDPodA() {
    const b = { x: 190, z: -408, w: 70, d: 40, h: 68, style: STY.LEDPOD, col: 0xc4acff, seed: 22.19, name: '淡紫 LED 裙楼 A' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 60, 70, 40, s, st, top, { chamfer: 3.0, cap: true });
    addTier(b.x, b.z, 60, 68, 58, 32, s, st, top, { chamfer: 2.0, cap: true });
    addTier(b.x, b.z, 68, 69.8, 60.5, 34.5, s, st, top, { face: FACE.CROWN, cap: false });
    addTier(b.x - 16, b.z - 3, 68, 72.6, 14, 9, s, st, top, { face: FACE.STRUCT, cap: true });
    addTier(b.x + 18, b.z + 2, 68, 71.4, 9, 7, s, st, top, { face: FACE.STRUCT, cap: true });
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
  })();
  (function buildLEDPodB() {
    const b = { x: 246, z: -420, w: 54, d: 40, h: 92, style: STY.LEDPOD, col: 0xc4acff, seed: 26.61, name: '淡紫 LED 裙楼 B' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 80, 54, 40, s, st, top, { chamfer: 2.5, cap: true });
    addTier(b.x, b.z, 80, 90, 44, 32, s, st, top, { chamfer: 2.0, cap: true });
    addTier(b.x, b.z, 90, 91.8, 46, 34.5, s, st, top, { face: FACE.CROWN, cap: false });
    addTier(b.x + 8, b.z - 2, 90, 94.2, 11, 8, s, st, top, { face: FACE.STRUCT, cap: true });
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
  })();

  /* ======================= 7. AIA 大楼（+ 屋顶发光招牌） ======================= */
  const AIA_SIGN = { x: 338, y: 156.2, z: -457.0, w: 32, h: 10.7 };
  (function buildAIA() {
    const b = { x: 338, z: -478, w: 54, d: 46, h: 152, style: STY.AIA, col: 0xffa040, seed: 31.42, name: 'AIA 大楼' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 140, 54, 46, s, st, top, { chamfer: 1.5, cap: true });
    addTier(b.x, b.z, 140, 150, 48, 40, s, st, top, { cap: true });
    addTier(b.x, b.z, 149.0, 150.6, 49.4, 41.4, s, st, top, { face: FACE.CROWN, cap: false });
    // 屋顶设备箱
    addTier(b.x - 15, b.z - 5, 150, 155.6, 16, 12, s, st, top, { face: FACE.STRUCT, cap: true });
    // 招牌背板 + 支撑柱
    addTier(b.x, AIA_SIGN.z - 0.7, 150.4, 162.2, 34.5, 0.8, s, st, top, { face: FACE.STRUCT, cap: true });
    addBeam([b.x - 13, 150, AIA_SIGN.z - 0.7], [b.x - 13, 161.6, AIA_SIGN.z - 0.7], 0.7, 0.7, s, st, top, FACE.STRUCT);
    addBeam([b.x + 13, 150, AIA_SIGN.z - 0.7], [b.x + 13, 161.6, AIA_SIGN.z - 0.7], 0.7, 0.7, s, st, top, FACE.STRUCT);
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
  })();

  /* ======================= 8. 在建深色高楼 + 2 台塔吊 ======================= */
  function buildCrane(mx, mz, yBase, yTop, dir, seed) {
    const H = yTop;            // 塔身顶
    const jy = H - 5;          // 吊臂高度
    const st = STY.CONSTR, top = H;
    // 塔身
    addBeam([mx, yBase, mz], [mx, H, mz], 2.4, 2.4, seed, st, top, FACE.STRUCT);
    // 吊臂（长）+ 平衡臂（短）
    addBeam([mx - dir * 17, jy + 0.4, mz], [mx + dir * 58, jy, mz], 1.5, 2.0, seed, st, top, FACE.STRUCT);
    // 配重
    addTier(mx - dir * 15, mz, jy - 2.4, jy + 1.2, 4.4, 3.4, seed, st, top, { face: FACE.STRUCT, cap: true });
    // 塔帽（尖顶）
    addBeam([mx, H, mz], [mx, H + 11, mz], 1.3, 1.3, seed, st, top, FACE.STRUCT);
    // 斜拉杆
    addBeam([mx, H + 10.4, mz], [mx + dir * 30, jy + 1.4, mz], 0.45, 0.45, seed, st, top, FACE.STRUCT);
    addBeam([mx, H + 10.4, mz], [mx + dir * 56, jy + 1.2, mz], 0.40, 0.40, seed, st, top, FACE.STRUCT);
    addBeam([mx, H + 10.4, mz], [mx - dir * 15, jy + 1.6, mz], 0.45, 0.45, seed, st, top, FACE.STRUCT);
    // 驾驶室 + 吊钩缆绳
    addTier(mx + dir * 2.6, mz + 0.8, jy - 3.2, jy + 0.2, 3.0, 3.0, seed, st, top, { face: FACE.STRUCT, cap: true });
    addBeam([mx + dir * 42, jy + 0.6, mz], [mx + dir * 42, jy - 16, mz], 0.22, 0.22, seed, st, top, FACE.STRUCT);
    // 塔顶白色施工照明灯（小发光盒）
    addTier(mx + dir * 56.5, mz, jy + 1.2, jy + 2.4, 1.5, 1.5, seed, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    addTier(mx, mz, H + 10.4, H + 11.7, 1.4, 1.4, seed, st, top, { face: FACE.CROWN, cap: true, capFace: FACE.CROWN });
    // 白色点光 + 红色航空障碍灯
    addBeacon(mx + dir * 40, jy - 0.5, mz, 1);
    addBeacon(mx + dir * 56.5, jy + 3.4, mz, 0);
    addBeacon(mx, H + 12.6, mz, 0);
  }

  (function buildConstruction() {
    const b = { x: 216, z: -505, w: 46, d: 44, h: 176, style: STY.CONSTR, col: 0x263040, seed: 36.9, name: '在建高楼' };
    const s = b.seed, st = b.style, top = b.h;
    addTier(b.x, b.z, 0, 150, 46, 44, s, st, top, { cap: true });
    addTier(b.x, b.z, 150, 176, 44, 42, s, st, top, { cap: true });
    // 顶部裸露结构柱
    for (const sx of [-19, -11, -3, 5, 13, 21]) {
      for (const sz of [-18, 18]) {
        addBeam([b.x + sx, 176, b.z + sz], [b.x + sx, 185, b.z + sz], 1.1, 1.1, s, st, top, FACE.STRUCT);
      }
    }
    addTier(b.x, b.z, 176, 188, 14, 12, s, st, top, { face: FACE.STRUCT, cap: true });
    // 两台塔吊（臂向相反）
    buildCrane(b.x - 13, b.z + 8, 176, 232, 1, s);
    buildCrane(b.x + 14, b.z - 9, 176, 238, -1, s);
    buildings.push(b);
    occupy(b.x, b.z, b.w, b.d, 3);
    profileAdd(b);
    addBeacon(b.x, 180, b.z, 0);
  })();

  /* ======================= 跨江斜拉桥（x≈-245，双塔在初始画面左侧可见） ======================= */
  const BR = { x: -245, zFar: -404, zNear: 44, deckY: 15, halfW: 8, PYLONS: [-330, -195] };
  (function buildBridge() {
    const BX = BR.x, zc = (BR.zFar + BR.zNear) / 2, len = BR.zNear - BR.zFar;
    const st = STY.BRIDGE;
    // 桥面（含沥青顶面）
    addTier(BX, zc, 13.6, 15.4, 16, len, 0.5, st, 15.4, { face: FACE.STRUCT, cap: true, capFace: FACE.ROOF });
    // 纵梁
    for (const sx of [-1, 1]) {
      addTier(BX + sx * 6.2, zc, 12.2, 13.7, 2.6, len, 0.5, st, 14, { face: FACE.STRUCT, cap: true });
    }
    // 桥面边缘连续灯带（暖白）
    for (const sx of [-1, 1]) {
      addTier(BX + sx * 7.45, zc, 15.4, 16.0, 0.5, len, 0.5, st, 16, { face: FACE.CROWN, cap: false });
      addTier(BX + sx * 7.9, zc + 0, 16.0, 16.5, 0.22, len, 0.5, st, 16.5, { face: FACE.STRUCT, cap: false });
    }
    // 桥墩（水中桥墩从水底起；岸上桥墩落在江畔步道地面 y=2.2 上，支撑引桥越过观景平台后落地）
    for (const pz of [-378, -232, -88, -48, -8, 24]) {
      const py0 = pz > -40 ? 2.2 : 0.0;
      for (const sx of [-1, 1]) {
        addTier(BX + sx * 5.2, pz, py0, 13.0, 2.0, 2.4, 0.5, st, 14, { face: FACE.STRUCT, cap: false });
      }
      addTier(BX, pz, 11.4, 13.7, 15.6, 2.4, 0.5, st, 14, { face: FACE.STRUCT, cap: true });
    }
    // H 型桥塔
    for (const pz of BR.PYLONS) {
      for (const sx of [-1, 1]) {
        const bx0 = BX + sx * 7.4, bx1 = BX + sx * 6.0;
        addBeam([bx0, 0, pz], [bx1, 82, pz], 3.2, 3.4, 0.5, st, 82, FACE.STRUCT);
        // 塔柱正面暖白灯线（强调塔柱轮廓）
        addBeam([bx1 + sx * 0.55, 17.5, pz + 1.95], [bx1 + sx * 0.45, 79.5, pz + 1.95], 0.36, 0.9, 0.5, st, 82, FACE.CROWN);
        addBeacon(bx1, 83.6, pz, 0);
      }
      // 上横梁（H 的横杠）+ 下横梁
      addTier(BX, pz, 63.0, 68.0, 18.6, 3.4, 0.5, st, 82, { face: FACE.STRUCT, cap: true });
      addTier(BX, pz, 27.0, 30.4, 17.6, 2.8, 0.5, st, 82, { face: FACE.STRUCT, cap: true });
      // 塔顶灯带 + 上横梁灯线
      addTier(BX, pz, 83.4, 84.8, 17.4, 1.2, 0.5, st, 84, { face: FACE.CROWN, cap: false });
      addTier(BX, pz, 68.0, 69.2, 18.8, 3.6, 0.5, st, 84, { face: FACE.CROWN, cap: false });
    }
    // 桥面灯火（并入岸线灯火缓冲）
    for (let z = -392; z <= BR.zNear - 10; z += 14) {
      for (const sx of [-1, 1]) {
        lampArr.push({ x: BX + sx * 7.5, y: 16.9, z: z + (sx > 0 ? 3 : 0), col: [1.0, 0.86, 0.68], size: 0.85, phase: rng() });
      }
    }
    // 岸上桥头（引桥落地处的桥台，避免桥面在岸上悬空截断）
    addTier(BX, 43.6, 2.2, 15.4, 18.2, 3.2, 42.6, st, 15.4, { face: FACE.STRUCT, cap: true, capFace: FACE.ROOF });
    // 远岸桥头（引桥在堤岸内侧的桥台，避免桥面在远岸悬空截断）
    addTier(BX, -404.2, 3.2, 15.4, 18.2, 5.0, 42.7, st, 15.4, { face: FACE.STRUCT, cap: true, capFace: FACE.ROOF });
    // 桥体倒影（微弱的暖色光柱）
    profileAdd({ x: BX, w: 34, h: 60, col: 0xffd0a0, profW: 0.55 });
    // 斜拉桥走廊：避免低层商业带和楼群侵入
    occupy(BX, (BR.zFar + BR.zNear) / 2, 44, len + 4, 0);
  })();

  /* ======================= 通用楼体生成 ======================= */
  function addGenericBuilding(x, z, w, d, h, style, opts = {}) {
    const seed = Math.round(rng() * 10000) / 100;
    const detail = opts.detail !== false;
    const b = { x, z, w, d, h, style, seed: seed + 0.01 };
    b.col = opts.cols ? opts.cols[(rng() * opts.cols.length) | 0] : styleColor(style);
    const chamfer = (detail || rng() < 0.4) ? (rng() < 0.30 ? R(1.5, Math.min(w, d) * 0.16) : 0) : 0;

    const hasTier = h > 46 && rng() < (detail ? 0.52 : 0.34);
    let topX = x, topZ = z, topW = w, topD = d;
    if (hasTier) {
      const h1 = h * (rng() < 0.45 ? 0.38 : 0.70);
      const w2 = w * R(0.70, 0.86), d2 = d * R(0.70, 0.86);
      const ox = R(-1.6, 1.6), oz = R(-1.6, 1.6);
      addTier(x, z, 0, h1, w, d, b.seed, style, h, { chamfer, cap: true });
      addTier(x + ox, z + oz, h1, h, w2, d2, b.seed, style, h, { chamfer: chamfer * 0.8, cap: true });
      if (rng() < 0.58) {
        addTier(x, z, h1 - 0.5, h1 + 0.5, w + 0.8, d + 0.8, b.seed, pickAccent(), h, { face: FACE.CROWN, cap: false });
      }
      topX = x + ox; topZ = z + oz; topW = w2; topD = d2;
    } else {
      addTier(x, z, 0, h, w, d, b.seed, style, h, { chamfer, cap: true });
    }

    if (detail) {
      // 屋顶设备箱
      const eqN = rng() < 0.62 ? 1 : (rng() < 0.45 ? 2 : 0);
      for (let k = 0; k < eqN; k++) {
        const ew = R(topW * 0.14, topW * 0.32), ed = R(topD * 0.14, topD * 0.30), eh = R(1.6, 4.4);
        const ex = topX + R(-topW * 0.2, topW * 0.2), ez = topZ + R(-topD * 0.2, topD * 0.2);
        addTier(ex, ez, h, h + eh, ew, ed, b.seed, style, h, { face: FACE.STRUCT, cap: true });
      }
      // 细塔冠 / 天线
      if (h > 64 && rng() < 0.42) {
        const ah = R(6, 22);
        const ax = topX + R(-1.5, 1.5), az = topZ + R(-1.5, 1.5);
        addBeam([ax, h, az], [ax, h + ah, az], 1.1, 1.1, b.seed, style, h, FACE.STRUCT);
        if (h + ah > 112) addBeacon(ax, h + ah + 0.6, az, 0);
      }
      // 顶部冠灯线
      if (rng() < 0.46) {
        addTier(topX, topZ, h - 1.1, h + 0.6, topW + 0.6, topD + 0.6, b.seed, pickAccent(), h, { face: FACE.CROWN, cap: false });
      }
      // 少量蓝/粉 LED 边线
      if (h > 55 && rng() < 0.20) {
        const acc = rng() < 0.5 ? STY.ACC_BLUE : STY.ACC_PINK;
        addCornerStrips(x, z, w, d, 6, h * (hasTier ? 0.55 : 0.94), b.seed, acc, h);
      }
    } else {
      if (h > 90 && rng() < 0.35) {
        addBeam([x, h, z], [x, h + R(5, 16), z], 1.0, 1.0, b.seed, style, h, FACE.STRUCT);
      }
    }

    buildings.push(b);
    if (h > 120) addBeacon(x, h + 1.4, z, 0);
    profileAdd(b);
    return b;
  }

  function scatter(n, xMin, xMax, zMin, zMax, wMin, wMax, dMin, dMax, hMin, hMax, styleFn, opts = {}) {
    let made = 0;
    const pad = opts.pad !== undefined ? opts.pad : 4;
    const hPow = opts.hPow || 1.25;
    for (let att = 0; att < n * 60 && made < n; att++) {
      const w = R(wMin, wMax), d = R(dMin, dMax);
      if (xMax - xMin < w || zMax - zMin < d) continue;
      const x = R(xMin + w / 2, xMax - w / 2);
      const z = R(zMin + d / 2, zMax - d / 2);
      if (overlaps(x, z, w, d, pad)) continue;
      const h = hMin + Math.pow(rng(), hPow) * (hMax - hMin);
      const st = styleFn(x, z, h, made);
      occupy(x, z, w, d, pad);
      addGenericBuilding(x, z, w, d, h, st, opts);
      made++;
    }
    return made;
  }

  /* ======================= 11. 沿江低层商业带（先占位，后方楼群自然退到 z<-420） ======================= */
  scatter(27, -520, 520, -417, -397, 16, 30, 18, 24, 8, 26, () => STY.COMMERCE, {
    cols: [0xffae5a, 0xffbc6c, 0xffa850], pad: 2.0, hPow: 1.5,
  });
  // 沿江商业带向左右两翼延伸（左右平视时近岸建筑不断档）
  const commOpts = { cols: [0xffae5a, 0xffbc6c, 0xffa850, 0xffa24a], pad: 2.0, hPow: 1.5, detail: false };
  scatter(110, -2100, -520, -417, -397, 16, 30, 18, 24, 8, 26, () => STY.COMMERCE, commOpts);
  scatter(110, 520, 2100, -417, -397, 16, 30, 18, 24, 8, 26, () => STY.COMMERCE, commOpts);

  /* ======================= 9. 左侧暖金高层群 ======================= */
  scatter(20, -610, -330, -560, -410, 20, 40, 18, 36, 42, 132, () => {
    const r = rng();
    if (r < 0.60) return STY.GOLD;
    if (r < 0.82) return STY.RESID;
    if (r < 0.92) return STY.COOLGLASS;
    return STY.OFFICE;
  }, { cols: [0xffb050, 0xffc070, 0xffa840, 0xf6c27a], pad: 3.5 });

  /* ======================= 10. 右侧中高层群 ======================= */
  scatter(10, 252, 478, -544, -414, 22, 38, 20, 34, 52, 140, (x, z, h, i) => {
    const r = rng();
    if (i % 2 === 0) return r < 0.6 ? STY.GOLD : STY.RESID;
    return r < 0.45 ? STY.CROWN : (r < 0.8 ? STY.COOLGLASS : STY.OFFICE);
  }, { cols: [0xffb858, 0xffc478, 0xd8e6ff, 0xffb050], pad: 3.0 });

  /* ======================= 12. 远景两排（z -760..-585）+ 两侧补楼 ======================= */
  scatter(58, -750, 750, -760, -585, 26, 56, 26, 50, 55, 190, () => {
    const r = rng();
    if (r < 0.38) return STY.OFFICE;
    if (r < 0.62) return STY.RESID;
    if (r < 0.84) return STY.GOLD;
    return STY.COOLGLASS;
  }, { cols: [0xffb050, 0xffc878, 0xffae5a, 0xa8c4ff, 0xffb86a, 0xff78b0], pad: 5, detail: false, hPow: 1.15 });

  scatter(7, -905, -790, -620, -420, 26, 48, 24, 44, 45, 125, () => {
    const r = rng();
    return r < 0.4 ? STY.OFFICE : (r < 0.7 ? STY.COOLGLASS : STY.GOLD);
  }, { cols: [0xffb050, 0xa8c4ff, 0xffc070], pad: 5, detail: true });
  scatter(7, 790, 905, -620, -420, 26, 48, 24, 44, 45, 125, () => {
    const r = rng();
    return r < 0.4 ? STY.COOLGLASS : (r < 0.7 ? STY.OFFICE : STY.GOLD);
  }, { cols: [0xa8c4ff, 0xffb858, 0xffc070], pad: 5, detail: true });

  // 更深一排（z -1150..-810），正面远景有纵深
  scatter(34, -1300, 1300, -1150, -810, 50, 100, 44, 80, 55, 175, () => {
    const r = rng();
    if (r < 0.34) return STY.OFFICE;
    if (r < 0.58) return STY.RESID;
    if (r < 0.82) return STY.GOLD;
    return STY.COOLGLASS;
  }, { cols: [0xffb050, 0xffc878, 0xffae5a, 0xa8c4ff, 0xffb86a], pad: 8, detail: false, hPow: 1.2 });

  // 左右两翼远景城市（x ±900..±2150）：左右转动视角时地平线连续，不出现“城市地块边缘”
  const wingStyle = () => {
    const r = rng();
    if (r < 0.36) return STY.OFFICE;
    if (r < 0.62) return STY.RESID;
    if (r < 0.82) return STY.GOLD;
    if (r < 0.92) return STY.COOLGLASS;
    return STY.CROWN;
  };
  const wingOpts = { cols: [0xffb050, 0xffc878, 0xffae5a, 0xa8c4ff, 0xffb86a], pad: 6, detail: false, hPow: 1.2 };
  // 近岸一翼（z -760..-430）加密，保证左右平视时岸线连续
  scatter(62, -2150, -930, -760, -430, 40, 84, 36, 70, 42, 140, wingStyle, wingOpts);
  scatter(62, 930, 2150, -760, -430, 40, 84, 36, 70, 42, 140, wingStyle, wingOpts);
  // 纵深一翼（z -1100..-780）
  scatter(42, -2150, -930, -1100, -780, 46, 92, 40, 78, 50, 155, wingStyle, wingOpts);
  scatter(42, 930, 2150, -1100, -780, 46, 92, 40, 78, 50, 155, wingStyle, wingOpts);
  // 更远两角（z -1500..-1120, |x|>1280）
  scatter(30, -2150, -1280, -1500, -1120, 60, 110, 50, 90, 60, 170, wingStyle, wingOpts);
  scatter(30, 1280, 2150, -1500, -1120, 60, 110, 50, 90, 60, 170, wingStyle, wingOpts);

  /* ======================= 对岸滨江堤岸（连续驳岸线：楼群坐在堤岸上，不再直接浮在水里） ======================= */
  (function buildQuay() {
    const st = STY.BRIDGE;
    const QW = 4440;
    // 驳岸墙身（入水 -1.5 → 岸顶 3.2）
    addTier(0, -394.8, -1.5, 3.2, QW, 11, 42.2, st, 12, { face: FACE.STRUCT, cap: true, capFace: FACE.ROOF });
    // 临水侧压顶灯带（暖白细线，沿整个岸线）
    addTier(0, -389.15, 3.15, 3.55, QW + 0.4, 0.5, 42.3, st, 12, { face: FACE.CROWN, cap: false });
    // 岸边栏杆扶手细线
    addTier(0, -389.7, 4.2, 4.34, QW, 0.14, 42.4, st, 12, { face: FACE.STRUCT, cap: false });
    for (let x = -2150; x <= 2150; x += 70) {
      addBeam([x, 3.55, -389.7], [x, 4.2, -389.7], 0.16, 0.16, 42.5, st, 12, FACE.STRUCT);
    }
  })();

  /* ======================= 岸线灯火 ======================= */
  const SHORE_N = 560;
  for (let i = 0; i < SHORE_N; i++) {
    const x = -2100 + (i / (SHORE_N - 1)) * 4200 + (rng() - 0.5) * 4.5;
    const r = rng();
    let col;
    if (r < 0.70) col = [1.0, 0.70, 0.40];
    else if (r < 0.86) col = [1.0, 0.88, 0.74];
    else if (r < 0.94) col = [1.0, 0.56, 0.74];
    else col = [0.66, 0.82, 1.0];
    lampArr.push({ x, y: 4.4 + rng() * 2.6, z: -390.0 + (rng() - 0.5) * 3.0, col, size: 0.60 + rng() * 0.72, phase: rng() });
  }

  /* ======================= 组装主几何 ======================= */
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setAttribute('aFace', new THREE.Float32BufferAttribute(faces, 1));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(tops, 1));
  geo.setAttribute('aStyle', new THREE.Float32BufferAttribute(styles, 1));
  geo.setAttribute('aSpan', new THREE.Float32BufferAttribute(spans, 1));
  geo.setIndex(index);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 120, -480), 1300);

  const lightPos = [], lightCol = [];
  for (let i = 0; i < 6; i++) {
    lightPos.push(new THREE.Vector3(0, 0, 0));
    lightCol.push(new THREE.Vector3(0, 0, 0));
  }
  const uniforms = {
    uTime: { value: 0 },
    uFog: { value: new THREE.Color(WORLD.fogColor) },
    uFogWarm: { value: new THREE.Color(0x2a1c16) },
    uFogDensity: { value: WORLD.fogDensity },
    uCrownBase: { value: CROWN_BASE },
    uLightPos: { value: lightPos },
    uLightCol: { value: lightCol },
    uLightCount: { value: 0 },
  };
  const cityMat = new THREE.ShaderMaterial({
    vertexShader: CITY_VERT,
    fragmentShader: CITY_FRAG,
    uniforms,
    fog: false,
    side: THREE.DoubleSide,
  });
  const cityMesh = new THREE.Mesh(geo, cityMat);
  cityMesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(cityMesh);

  /* ---------- 岸线 / 桥面灯火 Points ---------- */
  const lampCount = lampArr.length;
  const lp = new Float32Array(lampCount * 3), lph = new Float32Array(lampCount), ls = new Float32Array(lampCount), lc = new Float32Array(lampCount * 3);
  for (let i = 0; i < lampCount; i++) {
    const L = lampArr[i];
    lp[i * 3] = L.x; lp[i * 3 + 1] = L.y; lp[i * 3 + 2] = L.z;
    lph[i] = L.phase; ls[i] = L.size;
    lc[i * 3] = L.col[0]; lc[i * 3 + 1] = L.col[1]; lc[i * 3 + 2] = L.col[2];
  }
  const lampGeo = new THREE.BufferGeometry();
  lampGeo.setAttribute('position', new THREE.BufferAttribute(lp, 3));
  lampGeo.setAttribute('aPhase', new THREE.BufferAttribute(lph, 1));
  lampGeo.setAttribute('aSize', new THREE.BufferAttribute(ls, 1));
  lampGeo.setAttribute('aColor', new THREE.BufferAttribute(lc, 3));
  lampGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 10, -250), 900);
  const lampMat = new THREE.ShaderMaterial({
    vertexShader: SHORE_VERT,
    fragmentShader: SHORE_FRAG,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const lampPoints = new THREE.Points(lampGeo, lampMat);
  lampPoints.frustumCulled = false;
  group.add(lampPoints);

  /* ---------- 航空障碍灯 + 施工白灯 Points ---------- */
  const bCount = beaconArr.length;
  const bp = new Float32Array(bCount * 3), bph = new Float32Array(bCount), bs = new Float32Array(bCount), bc = new Float32Array(bCount * 3), bm = new Float32Array(bCount);
  for (let i = 0; i < bCount; i++) {
    const bb = beaconArr[i];
    bp[i * 3] = bb.x; bp[i * 3 + 1] = bb.y; bp[i * 3 + 2] = bb.z;
    bph[i] = bb.phase; bs[i] = bb.mode > 0.5 ? 1.25 : 1.9; bm[i] = bb.mode;
    if (bb.mode > 0.5) { bc[i * 3] = 1.0; bc[i * 3 + 1] = 0.95; bc[i * 3 + 2] = 0.86; }
    else { bc[i * 3] = 1.0; bc[i * 3 + 1] = 0.15; bc[i * 3 + 2] = 0.11; }
  }
  const beaconGeo = new THREE.BufferGeometry();
  beaconGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  beaconGeo.setAttribute('aPhase', new THREE.BufferAttribute(bph, 1));
  beaconGeo.setAttribute('aSize', new THREE.BufferAttribute(bs, 1));
  beaconGeo.setAttribute('aColor', new THREE.BufferAttribute(bc, 3));
  beaconGeo.setAttribute('aMode', new THREE.BufferAttribute(bm, 1));
  beaconGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 120, -450), 1000);
  const beaconMat = new THREE.ShaderMaterial({
    vertexShader: BEACON_VERT,
    fragmentShader: BEACON_FRAG,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const beaconPoints = new THREE.Points(beaconGeo, beaconMat);
  beaconPoints.frustumCulled = false;
  group.add(beaconPoints);

  /* ---------- 斜拉索 LineSegments ---------- */
  const stayPos = [], stayCol = [];
  for (const pz of BR.PYLONS) {
    for (const sx of [-1, 1]) {
      const topX = BR.x + sx * 6.1;
      for (const side of [-1, 1]) {
        const dists = [15, 28, 43, 60, 80, 102];
        for (let k = 0; k < dists.length; k++) {
          const az = pz + side * dists[k];
          if (az > BR.zNear + 20 || az < BR.zFar - 2) continue;
          const topY = (k % 2 === 0) ? 79.0 : 66.0;
          const ax = BR.x + sx * 7.4;
          const c = 0.30 + (k % 2) * 0.10 + (side > 0 ? 0.03 : 0.0);
          stayPos.push(topX, topY, pz + side * 1.6, ax, 16.4, az);
          stayCol.push(c, c * 0.92, c * 0.80, c, c * 0.92, c * 0.80);
        }
      }
    }
  }
  const stayGeo = new THREE.BufferGeometry();
  stayGeo.setAttribute('position', new THREE.Float32BufferAttribute(stayPos, 3));
  stayGeo.setAttribute('color', new THREE.Float32BufferAttribute(stayCol, 3));
  stayGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(BR.x, 45, -215), 260);
  const stayMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const stayLines = new THREE.LineSegments(stayGeo, stayMat);
  stayLines.frustumCulled = false;
  group.add(stayLines);

  /* ---------- 桥上车灯 Points（顶点着色器内沿 z 移动） ---------- */
  const CAR_N = 44;
  const cx = new Float32Array(CAR_N), cdir = new Float32Array(CAR_N), cspd = new Float32Array(CAR_N), coff = new Float32Array(CAR_N), csz = new Float32Array(CAR_N), ccol = new Float32Array(CAR_N * 3);
  const lanes = [-5.1, -1.8, 1.8, 5.1];
  for (let i = 0; i < CAR_N; i++) {
    const lane = lanes[i % 4];
    const dir = lane < 0 ? 1 : -1;
    cx[i] = BR.x + lane;
    cdir[i] = dir;
    cspd[i] = R(9, 19);
    coff[i] = (i / CAR_N + rng() * 0.08) % 1;
    csz[i] = R(1.05, 1.7);
    if (dir > 0) { ccol[i * 3] = 1.0; ccol[i * 3 + 1] = 0.88; ccol[i * 3 + 2] = 0.68; }
    else { ccol[i * 3] = 1.0; ccol[i * 3 + 1] = 0.13; ccol[i * 3 + 2] = 0.09; }
  }
  const carGeo = new THREE.BufferGeometry();
  carGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(CAR_N * 3), 3));
  carGeo.setAttribute('aX', new THREE.BufferAttribute(cx, 1));
  carGeo.setAttribute('aDir', new THREE.BufferAttribute(cdir, 1));
  carGeo.setAttribute('aSpeed', new THREE.BufferAttribute(cspd, 1));
  carGeo.setAttribute('aOffset', new THREE.BufferAttribute(coff, 1));
  carGeo.setAttribute('aSize', new THREE.BufferAttribute(csz, 1));
  carGeo.setAttribute('aColor', new THREE.BufferAttribute(ccol, 3));
  carGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(BR.x, 16, -219), 260);
  const carMat = new THREE.ShaderMaterial({
    vertexShader: CAR_VERT,
    fragmentShader: CAR_FRAG,
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const carPoints = new THREE.Points(carGeo, carMat);
  carPoints.frustumCulled = false;
  group.add(carPoints);

  /* ---------- AIA 屋顶发光招牌（CanvasTexture 平面） ---------- */
  let signMesh = null;
  try {
    const cv = document.createElement('canvas');
    cv.width = 768; cv.height = 256;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, 768, 256);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 208px Arial, "Helvetica Neue", Helvetica, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(255,255,255,0.85)';
    ctx.shadowBlur = 24;
    ctx.fillText('AIA', 384, 136);
    ctx.shadowBlur = 8;
    ctx.fillText('AIA', 384, 136);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    const signMat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide,
    });
    signMesh = new THREE.Mesh(new THREE.PlaneGeometry(AIA_SIGN.w, AIA_SIGN.h), signMat);
    signMesh.position.set(AIA_SIGN.x, AIA_SIGN.y, AIA_SIGN.z);
    signMesh.renderOrder = 5;
    group.add(signMesh);
  } catch (_e) { signMesh = null; }

  /* ---------- 倒影剖面纹理 1024×1 ---------- */
  const profileData = new Uint8Array(1024 * 4);
  for (let i = 0; i < 1024; i++) {
    profileData[i * 4] = Math.round(Math.min(1, profR[i] * 0.62 + 0.010) * 255);
    profileData[i * 4 + 1] = Math.round(Math.min(1, profG[i] * 0.62 + 0.008) * 255);
    profileData[i * 4 + 2] = Math.round(Math.min(1, profB[i] * 0.62 + 0.010) * 255);
    profileData[i * 4 + 3] = Math.round(Math.min(1, profA[i] * 1.1 + 0.06) * 255);
  }
  const profileTex = new THREE.DataTexture(profileData, 1024, 1, THREE.RGBAFormat);
  profileTex.minFilter = THREE.LinearFilter;
  profileTex.magFilter = THREE.LinearFilter;
  profileTex.wrapS = THREE.ClampToEdgeWrapping;
  profileTex.wrapT = THREE.ClampToEdgeWrapping;
  profileTex.generateMipmaps = false;
  profileTex.needsUpdate = true;

  /* ---------- 每帧更新 ---------- */
  function update(time, lights) {
    uniforms.uTime.value = time;
    lampMat.uniforms.uTime.value = time;
    beaconMat.uniforms.uTime.value = time;
    carMat.uniforms.uTime.value = time;
    const n = lights ? Math.min(6, lights.length) : 0;
    for (let i = 0; i < n; i++) {
      lightPos[i].copy(lights[i].pos);
      lightCol[i].copy(lights[i].col);
    }
    uniforms.uLightCount.value = n;
  }

  return { group, profileTex, buildings, update };
}