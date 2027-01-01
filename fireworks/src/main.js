// FIREWORKS 2027 · 主入口
import * as THREE from 'three';
import { QUALITY, defaultQuality, TARGET_TIME, formatRemaining, pad2, clamp } from './config.js';
import { WORLD, createWorld } from './world.js';
import { createCity } from './city.js';
import { createPromenade } from './promenade.js';
import { createWater } from './water.js';
import { Fireworks } from './fireworks.js';
import { CameraRig } from './controls.js';
import { AudioEngine } from './audio.js';
import { PostFX } from './postfx.js';

const $ = (s) => document.querySelector(s);

const state = {
  entered: false,
  mode: 'auto',      // 'auto' | 'manual'
  paused: false,
  celebrated: false,
};

let qualityKey = 'balanced';
try {
  const saved = localStorage.getItem('fw2027_quality');
  if (saved && QUALITY[saved]) qualityKey = saved;
  else qualityKey = defaultQuality();
} catch (_) { qualityKey = defaultQuality(); }

let world, city, promenade, water, fw, rig, postfx, audio;
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const tmpVec = new THREE.Vector3();
let toastTimer = null;
let bufferH = 1;
let autoDegraded = false;
let lastFov = 0;
let last = performance.now();
let fpsAcc = 0, fpsFrames = 0;

try {
  boot();
} catch (err) {
  showFatal(err);
}

function boot() {
  const canvas = $('#scene');
  const q = QUALITY[qualityKey];
  world = createWorld(canvas, q);
  const { renderer, scene, camera } = world;

  city = createCity();
  scene.add(city.group);

  promenade = createPromenade();
  scene.add(promenade.group);

  water = createWater({ renderer, scene, camera, skylineTex: city.profileTex, quality: q });
  scene.add(water.mesh);

  postfx = new PostFX(renderer, scene, camera, q);
  fw = new Fireworks(scene, q);
  audio = new AudioEngine();

  rig = new CameraRig(camera, canvas, { onClick: onCanvasClick });
  fw.onEvent = onFireworkEvent;

  setupUI();
  onResize();
  window.addEventListener('resize', onResize);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    toast('WebGL 上下文丢失，正在尝试恢复…');
  }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    toast('已恢复，刷新页面即可继续');
  }, false);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) last = performance.now();
  });

  // 调试 / 验收句柄（step 用于在后台标签页里手动驱动一帧仿真）
  window.__fw = {
    state, fw, world, city, promenade, water, rig, audio, postfx, applyQuality, enter,
    step: (dt = 1 / 60) => stepSim(dt, performance.now() / 1000),
  };

  requestAnimationFrame(frame);
  tickCountdown();
  setInterval(tickCountdown, 250);
}

/* ================= 烟花事件 → 音效 ================= */
function onFireworkEvent(ev, data) {
  const pan = clamp(data.x / 360, -1, 1);
  if (ev === 'boom') {
    const far = clamp((-data.z - 120) / 240, 0, 1) * 0.5;
    audio.boom(data.strength * (1 - far * 0.35), pan, data.type);
  } else if (ev === 'launch') {
    audio.rocket(pan, 0);
  }
}

/* ================= 交互：屏幕上点天空 ================= */
function screenToSky(cx, cy) {
  const rect = world.renderer.domElement.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  ndc.x = ((cx - rect.left) / rect.width) * 2 - 1;
  ndc.y = -((cy - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(ndc, world.camera);
  const cam = world.camera.position;
  const dir = raycaster.ray.direction;
  // 与面向观众的竖直平面 z = -220 求交（烟花空域中心）
  const dz = Math.abs(dir.z) < 1e-4 ? -1e-4 : dir.z;
  let t = (-220 - cam.z) / dz;
  if (!isFinite(t) || t < 40) t = 240;
  tmpVec.copy(cam).addScaledVector(dir, t);
  if (tmpVec.y < 60 || tmpVec.y > 400) return null; // 点在水面/地平线以下不算
  tmpVec.x = clamp(tmpVec.x, -400, 400);
  tmpVec.y = clamp(tmpVec.y, 80, 175);
  tmpVec.z = clamp(tmpVec.z, -330, -160);
  return { x: tmpVec.x, y: tmpVec.y, z: tmpVec.z };
}

function onCanvasClick(cx, cy) {
  if (!state.entered) return;
  if (state.mode !== 'manual') {
    if (state.mode === 'auto') toast('切到「手动发射」再点天空 🎇');
    return;
  }
  if (state.paused) { toast('先点「继续」再发射'); return; }
  const target = screenToSky(cx, cy);
  if (!target) { toast('往天空上点，别点水里 🌊'); return; }
  fw.launch(target);
}

/* ================= 进入场景 & 跨年庆祝 ================= */
function enter(skip) {
  if (state.entered) return;
  state.entered = true;
  state.mode = 'auto';
  state.paused = false;

  audio.unlock();
  audio.setVolume(parseInt($('#volRange').value, 10) / 100);
  audio.startMusic();

  const landing = $('#landing');
  landing.classList.add('hidden');
  setTimeout(() => { landing.style.display = 'none'; }, 1000);
  $('#hud').hidden = false;
  document.body.classList.add('in-scene');

  fw.auto = true;
  fw.timer = 0.9;
  updateModeUI();
  toast('拖动环视江岸 · 滚轮变焦 · 祝你看烟花愉快');

  if (skip || TARGET_TIME.getTime() - Date.now() <= 0) {
    triggerCelebration();
  }
}

function triggerCelebration() {
  if (state.celebrated) return;
  state.celebrated = true;
  fw.startCelebration();
  audio.fanfare();
  const ny = $('#newyear');
  ny.classList.add('show');
  ny.setAttribute('aria-hidden', 'false');
  setTimeout(() => {
    ny.classList.remove('show');
    ny.setAttribute('aria-hidden', 'true');
  }, 11000);
  updateCountdownUI(0);
}

function tickCountdown() {
  const remaining = TARGET_TIME.getTime() - Date.now();
  updateCountdownUI(remaining);
  if (remaining <= 0) {
    if (!state.entered) {
      const c = $('#landingCount');
      if (c && !c.hidden) c.hidden = true;
      const arr = $('#landingArrived');
      if (arr) arr.hidden = false;
    } else if (!state.celebrated) {
      triggerCelebration();
    }
  }
}

function updateCountdownUI(ms) {
  const r = formatRemaining(ms);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = pad2(v); };
  set('lc-d', r.d); set('lc-h', r.h); set('lc-m', r.m); set('lc-s', r.s);

  const hc = $('#hudCount');
  if (hc) {
    if (state.celebrated || ms <= 0) {
      hc.hidden = true;
    } else {
      hc.hidden = !state.entered;
      const prefix = r.d > 0 ? `${r.d} 天 ` : '';
      hc.textContent = `距 2027 还有 ${prefix}${pad2(r.h)}:${pad2(r.m)}:${pad2(r.s)}`;
    }
  }
}

/* ================= UI 绑定 ================= */
function setupUI() {
  $('#enterBtn').addEventListener('click', () => enter(false));
  $('#skipBtn').addEventListener('click', () => enter(true));

  $('#autoBtn').addEventListener('click', () => {
    state.mode = 'auto';
    state.paused = false;
    fw.auto = true;
    if (fw.auto && fw.timer <= 0) fw.timer = 0.5;
    updateModeUI();
  });

  $('#manualBtn').addEventListener('click', () => {
    state.mode = 'manual';
    fw.auto = false;
    updateModeUI();
    toast('手动发射：点击天空任意位置 🎯');
  });

  $('#pauseBtn').addEventListener('click', () => {
    state.paused = !state.paused;
    updateModeUI();
  });

  $('#stopBtn').addEventListener('click', () => {
    fw.clear();
    fw.auto = false;
    state.paused = false;
    state.mode = 'manual';
    updateModeUI();
    toast('已停止。切回「自动秀」或直接点天空继续');
  });

  $('#resetBtn').addEventListener('click', () => {
    rig.reset();
    toast('已恢复默认视角');
  });

  $('#muteBtn').addEventListener('click', () => {
    audio.init();
    audio.unlock();
    audio.setMuted(!audio.muted);
    $('#muteBtn').textContent = audio.muted ? '🔇' : '🔊';
  });

  $('#volRange').addEventListener('input', (e) => {
    audio.unlock();
    const v = parseInt(e.target.value, 10) / 100;
    audio.setVolume(v);
    if (audio.muted && v > 0) {
      audio.setMuted(false);
      $('#muteBtn').textContent = '🔊';
    }
  });

  $('#fsBtn').addEventListener('click', () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      (el.requestFullscreen || el.webkitRequestFullscreen || function () {}).call(el);
    } else {
      (document.exitFullscreen || document.webkitExitFullscreen || function () {}).call(document);
    }
  });

  const settings = $('#settings');
  $('#setBtn').addEventListener('click', (e) => {
    e.stopPropagation();
    settings.hidden = !settings.hidden;
  });
  document.addEventListener('click', (e) => {
    if (!settings.hidden && !settings.contains(e.target) && e.target.id !== 'setBtn') {
      settings.hidden = true;
    }
  });

  document.querySelectorAll('input[name="quality"]').forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) applyQuality(r.value);
    });
  });

  syncQualityRadios();
  updateModeUI();
}

function syncQualityRadios() {
  document.querySelectorAll('input[name="quality"]').forEach((r) => {
    r.checked = r.value === qualityKey;
  });
}

function applyQuality(key) {
  if (!QUALITY[key]) return;
  qualityKey = key;
  try { localStorage.setItem('fw2027_quality', key); } catch (_) { /* ignore */ }
  const q = QUALITY[key];
  world.setQuality(q);
  fw.setQuality(q);
  postfx.setQuality(q);
  water.setQuality(q);
  onResize();
  syncQualityRadios();
  toast('画质：' + q.label + ' · ' + q.note);
}

function updateModeUI() {
  const autoBtn = $('#autoBtn'), manualBtn = $('#manualBtn'), pauseBtn = $('#pauseBtn'), hint = $('#hudHint');
  if (autoBtn) autoBtn.classList.toggle('active', state.mode === 'auto' && !state.paused);
  if (manualBtn) manualBtn.classList.toggle('active', state.mode === 'manual' && !state.paused);
  if (pauseBtn) {
    pauseBtn.textContent = state.paused ? '继续' : '暂停';
    pauseBtn.classList.toggle('active', state.paused);
  }
  if (hint) {
    hint.textContent = state.mode === 'manual'
      ? '点击天空发射烟花 · 拖动环视 · 滚轮/双指变焦'
      : '拖动环视江岸 · 滚轮变焦 · 切到「手动发射」可点天空';
  }
}

function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

function showFatal(err) {
  const el = $('#fatal');
  if (!el) return;
  el.hidden = false;
  el.textContent = '';
  el.append('FIREWORKS 2027 无法启动：需要支持 WebGL 的浏览器。');
  const br = document.createElement('br');
  const detail = document.createElement('span');
  detail.style.opacity = '0.6';
  detail.style.fontSize = '12px';
  detail.textContent = String((err && err.message) || err);
  el.append(br, detail);
  const landing = $('#landing');
  if (landing) landing.style.display = 'none';
  console.error(err);
}

/* ================= 尺寸 ================= */
function onResize() {
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  world.camera.aspect = w / h;
  const baseFov = w < 700 ? 64 : 56;
  if (rig) rig.setBaseFov(baseFov);
  world.camera.updateProjectionMatrix();
  postfx.resize(w, h);
  water.setSize(w, h);
  const size = world.renderer.getDrawingBufferSize(new THREE.Vector2());
  bufferH = size.y;
  const fov = rig ? rig.fov : baseFov;
  fw.setViewport(bufferH, fov);
  lastFov = fov;
}

/* ================= 主循环 ================= */
function frame(now) {
  requestAnimationFrame(frame);
  const dtRaw = (now - last) / 1000;
  last = now;
  const dt = clamp(dtRaw, 0, 0.05);
  stepSim(dt, now / 1000);

  // 性能降级：进入场景后若持续低于 ~23fps，自动降一档画质（每次会话最多一次）
  if (state.entered && dtRaw > 0 && dtRaw < 0.5) {
    fpsAcc += dtRaw; fpsFrames++;
    if (fpsAcc >= 4) {
      const fps = fpsFrames / fpsAcc;
      fpsAcc = 0; fpsFrames = 0;
      if (!autoDegraded && !document.hidden && fps < 23 && qualityKey !== 'performance') {
        autoDegraded = true;
        applyQuality(qualityKey === 'cinematic' ? 'balanced' : 'performance');
        toast('帧率偏低，已自动降低画质（可在 ⚙ 中调整）');
      }
    }
  }
}

function stepSim(dt, time) {
  // 模拟时间：未进入场景 / 暂停时冻结烟花，但保持水波与星空生动
  const simDt = state.entered && !state.paused ? dt : 0;

  rig.update(dt);
  fw.update(simDt, time);

  if (Math.abs(rig.fov - lastFov) > 0.02) {
    fw.setViewport(bufferH, rig.fov);
    lastFov = rig.fov;
  }

  const lights = fw.getLights();
  const hasFlash = fw.flashActive && fw.flashAmount > 0.012;
  const flashCol = hasFlash ? fw.flashColor : null;
  const flashAmt = hasFlash ? fw.flashAmount : 0;

  world.update(time, flashCol, flashAmt);
  city.update(time, lights);
  promenade.update(time, lights);
  water.update(time, lights, flashAmt, flashCol);

  postfx.render(dt);
}