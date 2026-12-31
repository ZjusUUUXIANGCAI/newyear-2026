/* ============ 跨年游乐场 2026 → 2027 · app.js ============ */
(function () {
  'use strict';

  const TARGET_YEAR = 2027;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const pad2 = (n) => String(n).padStart(2, '0');
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const LOCAL_TZ = (Intl.DateTimeFormat().resolvedOptions().timeZone) || 'Asia/Shanghai';
  const TZ_LABELS = {
    'Asia/Shanghai': '北京时间', 'Asia/Chongqing': '北京时间', 'Asia/Hong_Kong': '香港时间',
    'Asia/Taipei': '台北时间', 'Asia/Tokyo': '日本时间', 'Asia/Seoul': '韩国时间',
    'Asia/Singapore': '新加坡时间', 'Europe/London': '伦敦时间', 'Europe/Berlin': '柏林时间',
    'Europe/Paris': '巴黎时间', 'America/New_York': '纽约时间', 'America/Los_Angeles': '洛杉矶时间',
    'Australia/Sydney': '悉尼时间', 'Pacific/Auckland': '奥克兰时间', 'Asia/Kolkata': '印度时间',
    'Asia/Dubai': '迪拜时间', 'Europe/Moscow': '莫斯科时间', 'Africa/Cairo': '开罗时间',
  };

  /* ============================================================
     城市与投影
     ============================================================ */
  const CITIES = [
    { id: 'auckland',  name: '奥克兰',   tz: 'Pacific/Auckland',     lat: -36.85, lon: 174.76,  dx: -8, dy: 18,   anchor: 'end' },
    { id: 'sydney',    name: '悉尼',     tz: 'Australia/Sydney',     lat: -33.87, lon: 151.21,  dx: 8,  dy: 3.5,  anchor: 'start' },
    { id: 'tokyo',     name: '东京',     tz: 'Asia/Tokyo',           lat: 35.68,  lon: 139.69,  dx: 8,  dy: 3.5,  anchor: 'start', major: true },
    { id: 'seoul',     name: '首尔',     tz: 'Asia/Seoul',           lat: 37.57,  lon: 126.98,  dx: 0,  dy: -9,   anchor: 'middle' },
    { id: 'beijing',   name: '北京',     tz: 'Asia/Shanghai',        lat: 39.90,  lon: 116.40,  dx: -9, dy: 4,    anchor: 'end',   major: true },
    { id: 'hongkong',  name: '香港',     tz: 'Asia/Hong_Kong',       lat: 22.32,  lon: 114.17,  dx: 9,  dy: 8,    anchor: 'start' },
    { id: 'singapore', name: '新加坡',   tz: 'Asia/Singapore',       lat: 1.35,   lon: 103.82,  dx: 9,  dy: 7,    anchor: 'start' },
    { id: 'bangkok',   name: '曼谷',     tz: 'Asia/Bangkok',         lat: 13.76,  lon: 100.50,  dx: 9,  dy: 2,    anchor: 'start' },
    { id: 'mumbai',    name: '孟买',     tz: 'Asia/Kolkata',         lat: 19.08,  lon: 72.88,   dx: -8, dy: 4,    anchor: 'end' },
    { id: 'dubai',     name: '迪拜',     tz: 'Asia/Dubai',           lat: 25.20,  lon: 55.27,   dx: 0,  dy: 15,   anchor: 'middle' },
    { id: 'moscow',    name: '莫斯科',   tz: 'Europe/Moscow',        lat: 55.76,  lon: 37.62,   dx: 0,  dy: -10,  anchor: 'middle' },
    { id: 'cairo',     name: '开罗',     tz: 'Africa/Cairo',         lat: 30.04,  lon: 31.24,   dx: -8, dy: 5,    anchor: 'end' },
    { id: 'berlin',    name: '柏林',     tz: 'Europe/Berlin',        lat: 52.52,  lon: 13.40,   dx: 3,  dy: -10,  anchor: 'middle' },
    { id: 'paris',     name: '巴黎',     tz: 'Europe/Paris',         lat: 48.86,  lon: 2.35,    dx: -2, dy: 15,   anchor: 'middle' },
    { id: 'london',    name: '伦敦',     tz: 'Europe/London',        lat: 51.51,  lon: -0.13,   dx: -8, dy: -4,   anchor: 'end',   major: true },
    { id: 'lagos',     name: '拉各斯',   tz: 'Africa/Lagos',         lat: 6.52,   lon: 3.38,    dx: -2, dy: 15,   anchor: 'middle' },
    { id: 'rio',       name: '里约',     tz: 'America/Sao_Paulo',    lat: -22.91, lon: -43.17,  dx: -2, dy: 15,   anchor: 'middle' },
    { id: 'newyork',   name: '纽约',     tz: 'America/New_York',     lat: 40.71,  lon: -74.01,  dx: -8, dy: 4,    anchor: 'end',   major: true },
    { id: 'mexico',    name: '墨西哥城', tz: 'America/Mexico_City',  lat: 19.43,  lon: -99.13,  dx: -6, dy: 15,   anchor: 'middle' },
    { id: 'la',        name: '洛杉矶',   tz: 'America/Los_Angeles',  lat: 34.05,  lon: -118.24, dx: -8, dy: 15,   anchor: 'middle' },
    { id: 'honolulu',  name: '火奴鲁鲁', tz: 'Pacific/Honolulu',     lat: 21.31,  lon: -157.86, dx: 8,  dy: 3,    anchor: 'start' },
  ];

  const WORLD_DATA = (typeof WORLD !== 'undefined') ? WORLD : { w: 1000, h: 400, latMax: 84, latMin: -60, scale: 1000 / 360, paths: [] };
  function project(lon, lat) {
    return { x: (lon + 180) * WORLD_DATA.scale, y: (WORLD_DATA.latMax - lat) * WORLD_DATA.scale };
  }

  /* ============================================================
     时区计算
     ============================================================ */
  const TZ_FMT = new Map();
  function fmtTZ(tz) {
    if (TZ_FMT.has(tz)) return TZ_FMT.get(tz);
    let f = null;
    try {
      f = new Intl.DateTimeFormat('en-GB', {
        timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hour12: false, hourCycle: 'h23',
      });
    } catch (e) { f = null; }
    TZ_FMT.set(tz, f);
    return f;
  }
  function zonedParts(tz, date) {
    const f = fmtTZ(tz);
    if (!f) return null;
    const o = {};
    for (const p of f.formatToParts(date)) {
      if (p.type !== 'literal') o[p.type] = +p.value;
    }
    return o;
  }
  const offsetCache = new Map();
  function tzOffsetMs(tz, ms) {
    const d = new Date(ms);
    const key = tz + '|' + d.getUTCFullYear() + '-' + d.getUTCMonth() + '-' + d.getUTCDate() + '-' + d.getUTCHours();
    const hit = offsetCache.get(key);
    if (hit !== undefined) return hit;
    const p = zonedParts(tz, d);
    let off = 0;
    if (p) {
      const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
      off = asUTC - Math.floor(ms / 1000) * 1000;
    }
    offsetCache.set(key, off);
    if (offsetCache.size > 4000) offsetCache.clear();
    return off;
  }
  function midnightOfYearInTZ(tz) {
    const base = Date.UTC(TARGET_YEAR, 0, 1, 0, 0, 0);
    const off = tzOffsetMs(tz, base);
    let t = base - off;
    const off2 = tzOffsetMs(tz, t);
    if (off2 !== off) t = base - off2;
    return t;
  }
  function splitMs(ms) {
    ms = Math.max(0, ms);
    const s = Math.floor(ms / 1000);
    return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
  }
  function fmtDur(ms) {
    const p = splitMs(ms);
    if (p.d > 0) return p.d + ' 天 ' + pad2(p.h) + ':' + pad2(p.m);
    return pad2(p.h) + ':' + pad2(p.m) + ':' + pad2(p.s);
  }
  const localTimeFmt = new Intl.DateTimeFormat('zh-CN', {
    month: 'long', day: 'numeric', weekday: 'short',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, hourCycle: 'h23',
  });

  /* ============================================================
     声音（WebAudio 现场合成，零素材）
     ============================================================ */
  const sfx = (function () {
    let ctx = null, master = null;
    let enabled = true;
    try { enabled = localStorage.getItem('ny26.sound') !== '0'; } catch (e) { /* ignore */ }

    function init() {
      if (ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.55;
        master.connect(ctx.destination);
      } catch (e) { ctx = null; }
    }
    function unlock() {
      init();
      if (ctx && ctx.state === 'suspended') { ctx.resume().catch(function () {}); }
    }
    document.addEventListener('pointerdown', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });

    function noiseBuf(sec) {
      const len = Math.max(1, Math.floor(ctx.sampleRate * sec));
      const b = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = b.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return b;
    }

    function pop() {
      if (!enabled || !ctx) return;
      const t = ctx.currentTime;
      // 低音“咚”
      const osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(rand(96, 138), t);
      osc.frequency.exponentialRampToValueAtTime(44, t + 0.26);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.42, t + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(g).connect(master);
      osc.start(t); osc.stop(t + 0.4);
      // 爆裂嘶声
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf(0.45);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 0.7;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.26, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
      src.connect(bp).connect(ng).connect(master);
      src.start(t); src.stop(t + 0.42);
    }

    function shred(dur) {
      if (!enabled || !ctx) return;
      dur = dur || 1.15;
      const t = ctx.currentTime, end = t + dur;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf(dur);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2500, t);
      bp.frequency.linearRampToValueAtTime(1200, end);
      bp.Q.value = 0.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5, t + 0.04);
      g.gain.setValueAtTime(0.5, end - 0.22);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      // 抖动 LFO：电机带齿的 “zzzzzt”
      const lfo = ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.setValueAtTime(27, t);
      lfo.frequency.linearRampToValueAtTime(36, end);
      const lfoG = ctx.createGain();
      lfoG.gain.value = 0.2;
      lfo.connect(lfoG).connect(g.gain);
      // 电机低鸣
      const motor = ctx.createOscillator(), mg = ctx.createGain(), lp = ctx.createBiquadFilter();
      motor.type = 'sawtooth';
      motor.frequency.setValueAtTime(60, t);
      motor.frequency.linearRampToValueAtTime(46, end);
      lp.type = 'lowpass'; lp.frequency.value = 170;
      mg.gain.setValueAtTime(0.0001, t);
      mg.gain.exponentialRampToValueAtTime(0.1, t + 0.1);
      mg.gain.exponentialRampToValueAtTime(0.0001, end);
      motor.connect(lp).connect(mg).connect(master);
      src.connect(bp).connect(g).connect(master);
      src.start(t); lfo.start(t); motor.start(t);
      src.stop(end + 0.05); lfo.stop(end + 0.05); motor.stop(end + 0.05);
    }

    function ding() {
      if (!enabled || !ctx) return;
      const t = ctx.currentTime;
      [1046.5, 1568].forEach(function (f, i) {
        const start = t + i * 0.07;
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(0.2, start + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, start + 0.9);
        o.connect(g).connect(master);
        o.start(start); o.stop(start + 1);
      });
    }

    return {
      unlock: unlock,
      pop: pop,
      shred: shred,
      ding: ding,
      enabled: function () { return enabled; },
      toggle: function () {
        enabled = !enabled;
        try { localStorage.setItem('ny26.sound', enabled ? '1' : '0'); } catch (e) { /* ignore */ }
        if (enabled) unlock();
        return enabled;
      },
    };
  })();

  /* ============================================================
     星空背景
     ============================================================ */
  const sky = (function () {
    const c = $('#sky'), ctx = c.getContext('2d');
    let W = 0, H = 0, stars = [], meteors = [], t = 0, last = 0;
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = window.innerWidth; H = window.innerHeight;
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = clamp(Math.round((W * H) / 9000), 70, 210);
      stars = Array.from({ length: n }, function () {
        return {
          x: Math.random() * W, y: Math.random() * H, r: rand(0.4, 1.4),
          p: rand(0, 6.28), s: rand(0.5, 1.5), big: Math.random() < 0.05,
          hue: Math.random() < 0.18 ? '#ffe9b8' : '#cfd9ff',
        };
      });
    }
    function frame(ts) {
      requestAnimationFrame(frame);
      if (ts - last < 33) return;            // ~30fps，省电
      const dt = Math.min(0.1, (ts - last) / 1000) || 0.033;
      last = ts;
      if (document.hidden) return;
      t += dt;
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const a = reduced ? 0.55 : 0.36 + 0.34 * Math.sin(t * s.s + s.p);
        ctx.globalAlpha = Math.max(0.08, a);
        ctx.fillStyle = s.hue;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * (s.big ? 1.5 : 1), 0, 6.2832);
        ctx.fill();
        if (s.big) {
          ctx.globalAlpha = a * 0.16;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 5, 0, 6.2832);
          ctx.fill();
        }
      }
      if (!reduced && Math.random() < dt * 0.1 && meteors.length < 2) {
        meteors.push({ x: rand(W * 0.2, W * 0.95), y: rand(0, H * 0.35), vx: rand(-540, -340), vy: rand(180, 260), life: 1 });
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx * dt; m.y += m.vy * dt; m.life -= dt * 0.85;
        if (m.life <= 0) { meteors.splice(i, 1); continue; }
        const tx = m.x - m.vx * 0.13, ty = m.y - m.vy * 0.13;
        const g = ctx.createLinearGradient(m.x, m.y, tx, ty);
        g.addColorStop(0, 'rgba(255,240,200,' + Math.min(1, m.life).toFixed(2) + ')');
        g.addColorStop(1, 'rgba(255,240,200,0)');
        ctx.globalAlpha = 1;
        ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(m.x, m.y); ctx.lineTo(tx, ty); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    resize();
    window.addEventListener('resize', resize);
    requestAnimationFrame(frame);
    return { resize: resize };
  })();

  /* ============================================================
     烟花引擎（地图上方 canvas）
     ============================================================ */
  const fx = (function () {
    const canvas = $('#fx'), ctx = canvas.getContext('2d');
    let W = 0, H = 0, raf = 0, last = 0, running = false;
    const parts = [];
    const PALETTES = [
      ['#ffd479', '#fff3c4', '#ffb347'],
      ['#ff8fb1', '#ffd1e0', '#ff6b9d'],
      ['#7ee8ff', '#d6f8ff', '#66c7ff'],
      ['#b69cff', '#ffe1ff', '#8f7bff'],
      ['#fff3c4', '#ffd479', '#ff8fb1', '#7ee8ff'],
      ['#ffd479', '#ff8fb1', '#b69cff', '#7ee8ff', '#fff3c4'],
    ];

    function resize() {
      const r = canvas.parentElement.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function start() {
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      cancelAnimationFrame(raf);
    }

    function frame(ts) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (!W || !H) return;
      const dt = Math.min(2.4, (ts - last) / 16.667) || 1;
      last = ts;

      // 拖尾：慢慢擦掉旧帧
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,' + clamp(0.13 * dt, 0.04, 0.5).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);

      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        p.px = p.x; p.py = p.y;
        const drag = Math.pow(p.drag, dt);
        p.vx *= drag;
        p.vy = p.vy * drag + p.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= p.decay * dt;
        if (p.life <= 0) { parts.splice(i, 1); continue; }
        p.tw += 0.3 * dt;
        const twinkle = reduced ? 1 : (0.74 + 0.26 * Math.sin(p.tw));
        ctx.globalAlpha = clamp(p.life * 1.4, 0, 1) * twinkle;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.px, p.py);
        ctx.lineTo(p.x, p.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      if (!parts.length) {
        stop();
        ctx.clearRect(0, 0, W, H);
      }
    }

    function burst(x, y, o) {
      o = o || {};
      if (!W) resize();
      if (!W || !H) return;
      if (reduced) o = Object.assign({}, o, { count: Math.min(o.count || 40, 26) });
      const palette = o.palette || pick(PALETTES);
      const count = o.count || 80;
      const speed = (o.speed || 4.4) * clamp(W / 1100, 0.55, 1.15);
      const gravity = o.gravity === undefined ? 0.05 : o.gravity;
      const slow = o.slow ? 0.62 : 1;
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count + rand(-0.08, 0.08);
        const sp = speed * Math.pow(Math.random(), 0.55) * rand(0.5, 1);
        parts.push({
          x: x, y: y, px: x, py: y,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 1, decay: rand(0.0105, 0.0185) * slow,
          grav: gravity, drag: 0.986,
          size: rand(1.1, 2.3), color: pick(palette),
          tw: rand(0, 6.28),
        });
      }
      // 中心微闪（克制一点，避免过曝一团白）
      for (let i = 0; i < 4; i++) {
        const a = rand(0, 6.28), sp = speed * rand(0.15, 0.55);
        parts.push({
          x: x, y: y, px: x, py: y,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          life: 1, decay: rand(0.07, 0.095), grav: 0.01, drag: 0.95,
          size: rand(1.2, 1.9), color: '#fff6dd', tw: 0,
        });
      }
      start();
    }

    return { resize: resize, burst: burst, clear: function () { parts.length = 0; } };
  })();

  /* ============================================================
     世界地图渲染
     ============================================================ */
  const NS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  const mapStage = $('#mapStage');
  const cityInfoEl = $('#cityInfo');
  let selected = null;
  let infoTimer = 0;

  function buildWorld() {
    const land = $('#land'), grid = $('#grid');
    if (!land || !WORLD_DATA.paths.length) return;
    // 经纬网格
    for (let lon = -120; lon <= 120; lon += 60) {
      const x = (lon + 180) * WORLD_DATA.scale;
      svgEl('line', { x1: x, y1: 0, x2: x, y2: WORLD_DATA.h }, grid);
    }
    [60, 30, 0, -30].forEach(function (lat) {
      const y = (WORLD_DATA.latMax - lat) * WORLD_DATA.scale;
      svgEl('line', { x1: 0, y1: y, x2: WORLD_DATA.w, y2: y }, grid);
    });
    // 陆地轮廓
    const frag = document.createDocumentFragment();
    for (let i = 0; i < WORLD_DATA.paths.length; i++) {
      frag.appendChild(svgEl('path', { d: WORLD_DATA.paths[i] }));
    }
    land.appendChild(frag);
  }

  function buildCities() {
    const g = $('#cities');
    CITIES.forEach(function (c, idx) {
      const p = project(c.lon, c.lat);
      c.x = p.x; c.y = p.y;
      const grp = svgEl('g', {
        class: 'city' + (c.major ? ' major' : ''),
        'data-id': c.id,
        role: 'button',
        tabindex: '0',
        'aria-label': c.name + '：查看跨年倒计时并放烟花',
      });
      svgEl('circle', { class: 'halo', cx: c.x, cy: c.y, r: 7 }, grp);
      svgEl('circle', { class: 'ring', cx: c.x, cy: c.y, r: 7 }, grp);
      svgEl('circle', { class: 'dot', cx: c.x, cy: c.y, r: 3.4 }, grp);
      svgEl('circle', { class: 'hit', cx: c.x, cy: c.y, r: 13 }, grp);
      const t = svgEl('text', { x: c.x + c.dx, y: c.y + c.dy, 'text-anchor': c.anchor || 'middle' }, grp);
      t.textContent = c.name;
      grp.style.setProperty('--d', (-0.45 * (idx % 7)).toFixed(2) + 's');
      grp.addEventListener('click', function (e) { e.stopPropagation(); selectCity(c); });
      grp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCity(c); }
      });
      g.appendChild(grp);
      c.el = grp;
    });
  }

  function buildRelay() {
    const track = $('#relayTrack');
    const sorted = CITIES.slice().sort(function (a, b) { return a.target - b.target; });
    sorted.forEach(function (c) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.setAttribute('role', 'listitem');
      b.setAttribute('aria-label', c.name + '，查看并放烟花');
      const dot = document.createElement('span'); dot.className = 'dot';
      const nm = document.createElement('span'); nm.textContent = c.name;
      const sm = document.createElement('small'); sm.textContent = '';
      b.appendChild(dot); b.appendChild(nm); b.appendChild(sm);
      b.addEventListener('click', function () { selectCity(c); });
      track.appendChild(b);
      c.chip = b;
      c.chipSmall = sm;
    });
  }

  function stagePoint(vbX, vbY) {
    const r = mapStage.getBoundingClientRect();
    return {
      x: (vbX / WORLD_DATA.w) * r.width,
      y: (vbY / WORLD_DATA.h) * r.height,
    };
  }

  function fireCity(c, opts) {
    opts = opts || {};
    const big = opts.big !== false;
    const sound = !!opts.sound;
    if (sound) sfx.pop();
    if (mode !== 'map') return;
    const pos = stagePoint(c.x, c.y);
    const pal = pick(fxPalettes());
    fx.burst(pos.x, pos.y, { count: big ? 110 : 66, speed: big ? 5.4 : 4.2, palette: pal });
    setTimeout(function () {
      fx.burst(pos.x + rand(-24, 24), pos.y + rand(-14, 8), { count: 52, speed: 3.4, palette: pal, gravity: 0.06 });
    }, 170);
    if (big) {
      setTimeout(function () {
        fx.burst(pos.x + rand(-64, 64), pos.y + rand(-26, 18), {
          count: 46, speed: 4.6, palette: pick(fxPalettes()), gravity: 0.075, slow: true,
        });
      }, 400);
    }
  }
  function fxPalettes() {
    return [
      ['#ffd479', '#fff3c4', '#ffb347'],
      ['#ff8fb1', '#ffd1e0', '#ff6b9d'],
      ['#7ee8ff', '#d6f8ff', '#66c7ff'],
      ['#b69cff', '#ffe1ff', '#8f7bff'],
    ];
  }

  function updateCityInfo(c, now) {
    const p = zonedParts(c.tz, new Date(now));
    $('#ciName').textContent = c.name;
    if (p) {
      $('#ciTime').textContent = '当地时间 ' + pad2(p.hour % 24) + ':' + pad2(p.minute) + ':' + pad2(p.second);
    } else {
      $('#ciTime').textContent = '';
    }
    const rem = c.target - now;
    if (rem <= 0) {
      $('#ciState').textContent = '已跨入 2027 🎆';
      cityInfoEl.classList.add('crossed');
    } else {
      $('#ciState').textContent = '还有 ' + fmtDur(rem) + ' 跨年';
      cityInfoEl.classList.remove('crossed');
    }
  }

  function selectCity(c) {
    if (selected && selected !== c) selected.el.classList.remove('selected');
    selected = c;
    c.el.classList.add('selected');
    if (c.chip && c.chip.scrollIntoView) {
      try { c.chip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
    }
    fireCity(c, { big: true, sound: true });
    updateCityInfo(c, Date.now());
    cityInfoEl.classList.add('show');
    clearTimeout(infoTimer);
    infoTimer = setTimeout(function () {
      cityInfoEl.classList.remove('show');
      if (selected) { selected.el.classList.remove('selected'); selected = null; }
    }, 7000);
  }

  /* ============================================================
     倒计时 / Toast
     ============================================================ */
  const toastEl = $('#toast');
  let toastTimer = 0;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 2600);
  }

  let localTarget = 0;
  let lastSec = -1;
  let initialized = false;
  let mode = 'map';
  let ambientTimer = 0;

  function tick(force) {
    const now = Date.now();
    const sec = Math.floor(now / 1000);

    // 跨年状态：每次都要判定
    for (let i = 0; i < CITIES.length; i++) {
      const c = CITIES[i];
      if (now >= c.target) {
        if (!c.crossed) {
          c.crossed = true;
          c.el.classList.add('crossed');
          c.chip.classList.add('crossed');
          if (initialized) celebrate(c);
        }
      }
    }
    if (sec === lastSec && !force) return;
    lastSec = sec;

    // 顶部大倒计时（本地时区）
    const rem = localTarget - now;
    const cdEl = $('#countdown'), doneEl = $('#countdownDone');
    if (rem > 0) {
      const p = splitMs(rem);
      $('#cd-d').textContent = pad2(p.d);
      $('#cd-h').textContent = pad2(p.h);
      $('#cd-m').textContent = pad2(p.m);
      $('#cd-s').textContent = pad2(p.s);
      cdEl.hidden = false; doneEl.hidden = true;
    } else {
      cdEl.hidden = true; doneEl.hidden = false;
    }
    $('#localTime').textContent = '你的时间 · ' + localTimeFmt.format(new Date(now)) + ' · ' + (TZ_LABELS[LOCAL_TZ] || LOCAL_TZ);

    // 接力榜
    let next = null;
    for (let i = 0; i < CITIES.length; i++) {
      const c = CITIES[i];
      if (c.crossed) {
        c.chipSmall.textContent = '已跨年';
      } else {
        if (!next || c.target < next.target) next = c;
        c.chipSmall.textContent = fmtDur(c.target - now);
      }
      c.chip.classList.toggle('next', c === next);
    }
    const rn = $('#relayNext');
    if (next) {
      rn.textContent = '下一个 · ' + next.name + ' ' + fmtDur(next.target - now);
    } else {
      rn.textContent = '全球都跨年了 🎉';
    }

    if (selected) updateCityInfo(selected, now);
  }

  function celebrate(c) {
    toast('🎉 ' + c.name + ' 已跨入 2027', 3000);
    fireCity(c, { big: true, sound: false });
  }

  function scheduleAmbient() {
    clearTimeout(ambientTimer);
    if (reduced) return;
    ambientTimer = setTimeout(function () {
      if (mode === 'map' && !document.hidden) {
        const crossed = CITIES.filter(function (c) { return c.crossed; });
        if (crossed.length) {
          fireCity(pick(crossed), { big: Math.random() < 0.3, sound: false });
        }
      }
      scheduleAmbient();
    }, rand(1100, 2400));
  }

  /* ============================================================
     模式切换
     ============================================================ */
  const tabs = $$('.tab');
  function setMode(m) {
    mode = (m === 'shred') ? 'shred' : 'map';
    document.body.dataset.mode = mode;
    $$('.mode').forEach(function (sec) { sec.classList.toggle('active', sec.id === 'mode-' + mode); });
    tabs.forEach(function (b) {
      const on = b.dataset.mode === mode;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (location.hash !== '#' + mode) {
      try { history.replaceState(null, '', '#' + mode); } catch (e) { /* ignore */ }
    }
    if (mode === 'map') {
      requestAnimationFrame(function () { fx.resize(); });
    }
  }
  tabs.forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.mode); }); });
  window.addEventListener('hashchange', function () { setMode(location.hash.slice(1)); });

  /* ============================================================
     粉碎机
     ============================================================ */
  (function initShredder() {
    const stage = $('#machineStage');
    const machine = $('#machine');
    const slot = $('#slot');
    const paper = $('#paperNote');
    const paperText = $('#paperText');
    const strips = $('#strips');
    const fortune = $('#fortune');
    const fortuneText = $('#fortuneText');
    const form = $('#noteForm');
    const textarea = $('#noteText');
    const charCount = $('#charCount');
    const shredCountEl = $('#shredCount');
    const throwBtn = $('#throwBtn');
    const led = $('#led');
    const MAX = 28;

    let state = 'idle'; // idle | held | flying | shredding | fortune
    let drag = null;
    let lastFortune = -1;
    let count = parseInt(localStorage.getItem('ny26.shredCount') || '0', 10);
    if (!count || count < 0) count = 0;
    shredCountEl.textContent = count;

    const FORTUNES = [
      '2027：所有卡住的事，都会突然通。',
      '你担心的 90% 根本不会发生，剩下 10% 你扛得住。',
      '2027 请继续保持：该吃吃，该睡睡，该赢赢。',
      '明年的你，会感谢今晚认真碎纸的你。',
      '烦恼已碎成屑，风一吹，散在全世界的烟花里。',
      '2027 的第一条锦鲤，已经排队到你门口。',
      '所有没说出口的委屈，今晚一起碎掉。',
      '新的一年：钱包变鼓，头发变多，消息秒回。',
      '2027 的运气已经在路上，请保持手机畅通。',
      '别急，属于你的都在后头。',
      '碎掉的不是事，是你再也不想背的那口气。',
      '2027：喜欢的人会喜欢你，想做的事能做成。',
      '你比你以为的更能扛，也比你以为的更好看。',
      '旧的不碎，新的不来。',
      '2027，愿你的事事如意不需要靠转发锦鲤。',
      '熬夜可以，但别熬成习惯。2027 早点睡。',
      '所有的句号，都是下一句的开头。',
      '2027：少内耗，多干饭，钱到位。',
      '你已经在变好的路上了，别回头看纸屑。',
      '2027 请继续相信：认真生活的人，运气都不会太差。',
      '愿 2027 的每个通知，都是好消息。',
      '把 2026 的不开心，按下粉碎键，清零。',
      '明年今日，你会笑着说：还好当时挺过来了。',
      '祝你 2027：想见的人立刻见到，想买的东西打折。',
    ];

    function setBtn(label, disabled) {
      throwBtn.textContent = label;
      throwBtn.disabled = !!disabled;
    }

    function positionPaperHome() {
      const sr = stage.getBoundingClientRect();
      paper.style.left = (sr.width / 2) + 'px';
      paper.style.top = (sr.height * 0.095) + 'px';
    }

    function showPaper(text) {
      paperText.textContent = text;
      paper.hidden = false;
      paper.style.transition = '';
      paper.style.transform = '';
      paper.getAnimations().forEach(function (a) { try { a.cancel(); } catch (e) {} });
      positionPaperHome();
      paper.classList.remove('dragging');
      paper.classList.add('armed');
      state = 'held';
      machine.classList.remove('drop-hint');
    }

    function nearSlot(cx, cy) {
      const r = slot.getBoundingClientRect();
      const pad = Math.max(48, r.width * 0.24);
      return cx >= r.left - pad && cx <= r.right + pad && cy >= r.top - pad && cy <= r.bottom + pad;
    }

    function snapBackPaper() {
      paper.style.transition = 'left .32s cubic-bezier(.2,.8,.2,1), top .32s cubic-bezier(.2,.8,.2,1)';
      positionPaperHome();
      const done = function () {
        paper.style.transition = '';
        paper.removeEventListener('transitionend', done);
        if (state === 'held') paper.classList.add('armed');
      };
      paper.addEventListener('transitionend', done);
    }

    function shredPaper() {
      if (state !== 'held') return;
      state = 'flying';
      paper.classList.remove('armed', 'dragging');
      paper.style.transition = '';
      machine.classList.remove('drop-hint');
      const pr = paper.getBoundingClientRect();
      const sr = slot.getBoundingClientRect();
      const dx = (sr.left + sr.width / 2) - (pr.left + pr.width / 2);
      const dy = (sr.top + sr.height / 2) - (pr.top + pr.height / 2);
      const anim = paper.animate([
        { transform: 'translate(-50%, -50%) rotate(0deg) scale(1)', opacity: 1 },
        { transform: 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + dy.toFixed(1) + 'px)) rotate(' + rand(-10, 10).toFixed(1) + 'deg) scale(.68)', opacity: 1, offset: 0.72 },
        { transform: 'translate(calc(-50% + ' + dx.toFixed(1) + 'px), calc(-50% + ' + (dy + 18).toFixed(1) + 'px)) rotate(0deg) scale(.08)', opacity: 0 },
      ], { duration: 500, easing: 'cubic-bezier(.5,.05,.55,.95)', fill: 'forwards' });
      anim.onfinish = function () {
        try { anim.cancel(); } catch (e) {}
        paper.hidden = true;
        paper.style.transform = '';
        startShred();
      };
    }

    function spawnStrips() {
      const binH = strips.parentElement.clientHeight || 180;
      for (let i = 0; i < 15; i++) {
        const s = document.createElement('div');
        s.className = 'strip';
        const h = rand(26, Math.min(84, binH * 0.42));
        s.style.width = rand(5, 9).toFixed(1) + 'px';
        s.style.height = h.toFixed(0) + 'px';
        s.style.left = rand(8, 84).toFixed(1) + '%';
        s.style.background = pick([
          'linear-gradient(180deg,#fffaf0,#e8dab8)',
          'linear-gradient(180deg,#fff4de,#e2d2ac)',
          'linear-gradient(180deg,#ffeff3,#f0cfd8)',
        ]);
        strips.appendChild(s);
        const fall = binH + 30 + h;
        const drift = rand(-26, 26), rot = rand(-40, 40);
        const delay = i * 32 + rand(0, 80), dur = rand(520, 860);
        const a = s.animate([
          { transform: 'translate(0, -18px) rotate(0deg)', opacity: 0 },
          { opacity: 1, offset: 0.12 },
          { opacity: 1, offset: 0.8 },
          { transform: 'translate(' + drift.toFixed(1) + 'px, ' + fall.toFixed(0) + 'px) rotate(' + rot.toFixed(0) + 'deg)', opacity: 0 },
        ], { duration: dur, delay: delay, easing: 'cubic-bezier(.35,.1,.65,.95)', fill: 'forwards' });
        a.onfinish = function () { s.remove(); };
      }
    }

    function startShred() {
      state = 'shredding';
      machine.classList.add('shredding');
      led.textContent = 'SHREDDING…';
      sfx.shred(1.15);
      spawnStrips();
      const sr = stage.getBoundingClientRect();
      const sl = slot.getBoundingClientRect();
      confetti.emit(sl.left - sr.left + sl.width / 2, sl.top - sr.top + sl.height / 2, 95);
      setTimeout(function () {
        machine.classList.remove('shredding');
        led.textContent = 'SHRED · 2027';
        showFortune();
      }, 1250);
    }

    function showFortune() {
      state = 'fortune';
      let idx = Math.floor(Math.random() * FORTUNES.length);
      if (idx === lastFortune) idx = (idx + 1) % FORTUNES.length;
      lastFortune = idx;
      fortuneText.textContent = FORTUNES[idx];
      fortune.classList.remove('show');
      void fortune.offsetWidth;
      fortune.classList.add('show');
      sfx.ding();
      count += 1;
      shredCountEl.textContent = count;
      try { localStorage.setItem('ny26.shredCount', String(count)); } catch (e) { /* ignore */ }
      setBtn('写好了 ✍️', false);
      textarea.value = '';
      charCount.textContent = '0';
    }

    function resetFortune(focus) {
      fortune.classList.remove('show');
      if (state === 'fortune') state = 'idle';
      setBtn('写好了 ✍️', false);
      if (focus) setTimeout(function () { textarea.focus(); }, 80);
    }

    /* --- 表单 --- */
    textarea.addEventListener('input', function () {
      if (textarea.value.length > MAX) textarea.value = textarea.value.slice(0, MAX);
      charCount.textContent = textarea.value.length;
    });
    $$('.qchip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        textarea.value = btn.dataset.fill || '';
        charCount.textContent = textarea.value.length;
        textarea.focus();
      });
    });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      const text = textarea.value.replace(/\s+/g, ' ').trim();
      if (!text) {
        textarea.classList.remove('nudge');
        void textarea.offsetWidth;
        textarea.classList.add('nudge');
        textarea.focus();
        return;
      }
      if (state === 'held' || state === 'flying' || state === 'shredding') return;
      if (fortune.classList.contains('show')) resetFortune(false);
      showPaper(text.slice(0, MAX));
      setBtn('把它拖进机器 ↓', true);
    });

    /* --- 拖拽纸条 --- */
    paper.addEventListener('pointerdown', function (e) {
      if (state !== 'held') return;
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      try { paper.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      const pr = paper.getBoundingClientRect();
      drag = {
        id: e.pointerId,
        startX: e.clientX, startY: e.clientY,
        offX: e.clientX - (pr.left + pr.width / 2),
        offY: e.clientY - (pr.top + pr.height / 2),
        moved: false,
      };
      paper.classList.remove('armed');
      paper.classList.add('dragging');
    });
    paper.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 6) drag.moved = true;
      const sr = stage.getBoundingClientRect();
      const x = clamp(e.clientX - sr.left - drag.offX, 24, sr.width - 24);
      const y = clamp(e.clientY - sr.top - drag.offY, 24, sr.height - 20);
      paper.style.left = x.toFixed(1) + 'px';
      paper.style.top = y.toFixed(1) + 'px';
      machine.classList.toggle('drop-hint', nearSlot(e.clientX, e.clientY));
    });
    function endDrag(e, cancelled) {
      if (!drag || e.pointerId !== drag.id) return;
      const moved = drag.moved;
      drag = null;
      paper.classList.remove('dragging');
      machine.classList.remove('drop-hint');
      if (!cancelled && !moved) {
        shredPaper();
      } else if (!cancelled && nearSlot(e.clientX, e.clientY)) {
        shredPaper();
      } else {
        snapBackPaper();
      }
    }
    paper.addEventListener('pointerup', function (e) { endDrag(e, false); });
    paper.addEventListener('pointercancel', function (e) { endDrag(e, true); });

    /* --- 幸运签按钮 --- */
    $('#againBtn').addEventListener('click', function () { resetFortune(true); });
    $('#copyBtn').addEventListener('click', function () {
      const text = fortuneText.textContent || '';
      function ok() { toast('已复制，拿去发给在乎的人 ✨'); }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(ok).catch(fallback);
      } else {
        fallback();
      }
      function fallback() {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
          ok();
        } catch (e) { toast('复制失败，手写一下吧 ✍️'); }
      }
    });

    window.addEventListener('resize', function () {
      if (state === 'held') positionPaperHome();
    });
  })();

  /* ============================================================
     碎纸彩屑（粉碎机舞台 canvas）
     ============================================================ */
  const confetti = (function () {
    const c = $('#confetti'), ctx = c.getContext('2d');
    let W = 0, H = 0, raf = 0, last = 0, running = false;
    const bits = [];
    const COLORS = ['#fff6e0', '#ffe9b8', '#ffd479', '#ff9cc0', '#7ee8ff', '#e9dcb8', '#ffb36b'];
    function resize() {
      const r = c.parentElement.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      W = r.width; H = r.height;
      c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function start() {
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function stop() { running = false; cancelAnimationFrame(raf); }
    function emit(x, y, n) {
      resize();
      if (!W || !H) return;
      if (reduced) n = Math.min(n || 40, 24);
      for (let i = 0; i < (n || 90); i++) {
        const a = rand(-Math.PI * 0.92, -Math.PI * 0.08);
        const sp = rand(3, 10.5);
        bits.push({
          x: x + rand(-16, 16), y: y + rand(-4, 6),
          vx: Math.cos(a) * sp * rand(0.5, 1), vy: Math.sin(a) * sp,
          g: 0.28, w: rand(3, 8), h: rand(1.6, 3.6),
          rot: rand(0, 6.28), vr: rand(-0.4, 0.4),
          color: pick(COLORS), life: 1, decay: rand(0.007, 0.012),
        });
      }
      start();
    }
    function frame(ts) {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      if (!W || !H) return;
      const dt = Math.min(2.2, (ts - last) / 16.667) || 1;
      last = ts;
      ctx.clearRect(0, 0, W, H);
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        b.vy += b.g * dt;
        b.vx *= Math.pow(0.985, dt);
        b.x += b.vx * dt; b.y += b.vy * dt;
        b.rot += b.vr * dt;
        b.life -= b.decay * dt;
        if (b.life <= 0 || b.y > H + 30) { bits.splice(i, 1); continue; }
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.rot);
        ctx.globalAlpha = clamp(b.life * 1.8, 0, 1);
        ctx.fillStyle = b.color;
        ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (!bits.length) { stop(); ctx.clearRect(0, 0, W, H); }
    }
    return { emit: emit, resize: resize };
  })();

  /* ============================================================
     声音按钮 & 全局事件 & 启动
     ============================================================ */
  const soundBtn = $('#soundBtn');
  function paintSound() {
    const on = sfx.enabled();
    soundBtn.textContent = on ? '🔊' : '🔇';
    soundBtn.classList.toggle('off', !on);
    soundBtn.setAttribute('aria-label', on ? '关闭声音' : '打开声音');
  }
  soundBtn.addEventListener('click', function () { sfx.toggle(); paintSound(); });
  paintSound();

  mapStage.addEventListener('pointerdown', function (e) {
    if (e.target && e.target.closest && e.target.closest('.city')) return;
    const r = mapStage.getBoundingClientRect();
    fx.burst(e.clientX - r.left, e.clientY - r.top, { count: 48, speed: 3.4 });
    sfx.pop();
  });

  window.addEventListener('resize', function () { fx.resize(); });

  // 启动
  buildWorld();
  CITIES.forEach(function (c) { c.target = midnightOfYearInTZ(c.tz); });
  localTarget = midnightOfYearInTZ(LOCAL_TZ);
  buildCities();
  buildRelay();
  tick(true);
  initialized = true;
  setInterval(function () { tick(false); }, 250);
  setMode(location.hash.slice(1) || 'map');
  scheduleAmbient();
  requestAnimationFrame(function () { fx.resize(); });
})();
