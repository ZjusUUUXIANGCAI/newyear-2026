// FIREWORKS 2027 · 全局配置与工具

export const TARGET_TIME = new Date(2027, 0, 1, 0, 0, 0); // 本地时间跨年零点

export const QUALITY = {
  cinematic: {
    label: 'Cinematic', note: '电影级：满粒子 + 强反射 + 柔和 Bloom',
    maxParticles: 20000, pixelRatio: 2, bloom: true, bloomStrength: 0.28, bloomRadius: 0.42, bloomThreshold: 0.90,
    burstScale: 1.25, starsRatio: 1.0, clouds: true, msaa: 4, reflectionScale: 0.7,
  },
  balanced: {
    label: 'Balanced', note: '均衡：推荐档位，画质与帧率兼得',
    maxParticles: 20000, pixelRatio: 1.5, bloom: true, bloomStrength: 0.22, bloomRadius: 0.38, bloomThreshold: 0.92,
    burstScale: 1.0, starsRatio: 0.75, clouds: true, msaa: 2, reflectionScale: 0.55,
  },
  performance: {
    label: 'Performance', note: '性能：关闭 Bloom、低分辨率反射，适合集显/手机',
    maxParticles: 20000, pixelRatio: 1, bloom: false, bloomStrength: 0, bloomRadius: 0, bloomThreshold: 1,
    burstScale: 0.62, starsRatio: 0.45, clouds: false, msaa: 0, reflectionScale: 0.35,
  },
};

export function defaultQuality() {
  const ua = navigator.userAgent || '';
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const cores = navigator.hardwareConcurrency || 4;
  if (mobile) return 'performance';
  if (cores <= 4) return 'balanced';
  return 'balanced';
}

export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export function weightedPick(entries) {
  // entries: [[value, weight], ...]
  let total = 0;
  for (const e of entries) total += e[1];
  let r = Math.random() * total;
  for (const e of entries) {
    r -= e[1];
    if (r <= 0) return e[0];
  }
  return entries[entries.length - 1][0];
}

export function formatRemaining(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return {
    d: Math.floor(s / 86400),
    h: Math.floor((s % 86400) / 3600),
    m: Math.floor((s % 3600) / 60),
    s: s % 60,
    total: s,
  };
}

export const pad2 = (n) => String(n).padStart(2, '0');