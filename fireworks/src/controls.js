// 第一人称观景相机：固定站在观景平台 (WORLD.camHome.x, eyeY, WORLD.camHome.z)，
// 只做 yaw / pitch 环视（带限位与松手惯性）+ 镜头变焦（滚轮 / 双指捏合），
// 绝不绕轨飞行、不离开平台、不穿到地面以下。点击（位移 <7px 且 <450ms）触发 onClick。
import * as THREE from 'three';
import { clamp } from './config.js';
import { WORLD } from './world.js';

const YAW_LIMIT = 0.86;      // yaw ∈ [-0.86, 0.86] rad
const PITCH_MIN = -0.36;     // pitch ∈ [-0.36, 0.80] rad
const PITCH_MAX = 0.80;
const ZOOM_MIN = 0.55;       // zoom ∈ [0.55, 1.35]
const ZOOM_MAX = 1.35;
const FOV_MIN = 28;          // fov = clamp(baseFov * zoom, 28, 82)
const FOV_MAX = 82;

const DRAG_YAW = 0.0034;     // 每像素 yaw 增量（向右拖 → 视角向右转）
const DRAG_PITCH = 0.0028;   // 每像素 pitch 增量（向下拖 → 视角向下）
const INERTIA_DECAY = 4.0;   // 松手后速度衰减 exp(-4 * dt)
const RESET_RATE = 5.0;      // reset() 指数缓动速率
const ZOOM_RATE = 9.0;       // zoom 向目标值指数趋近速率

export class CameraRig {
  constructor(camera, dom, opts = {}) {
    this.camera = camera;
    this.dom = dom;
    this.onClick = opts.onClick || null;
    this.enabled = true;

    // 固定站位：观景平台护栏后（约 4.6m），人眼高度
    this.pos = new THREE.Vector3(WORLD.camHome.x, WORLD.eyeY, WORLD.camHome.z);
    this.baseFov = (opts.baseFov && opts.baseFov > 0) ? opts.baseFov : (camera.fov || WORLD.camHome.fov);

    // 初始 home：正对 -z 城市、略仰视、zoom = 1
    this.home = {
      yaw: 0,
      pitch: WORLD.camHome.pitch,   // ≈ 0.085 rad
      zoom: 1,
      fov: clamp(this.baseFov, FOV_MIN, FOV_MAX),
    };
    this.limits = {
      yaw: [-YAW_LIMIT, YAW_LIMIT],
      pitch: [PITCH_MIN, PITCH_MAX],
      zoom: [ZOOM_MIN, ZOOM_MAX],
      fov: [FOV_MIN, FOV_MAX],
    };

    // 暴露给调试的状态
    this.yaw = this.home.yaw;
    this.pitch = this.home.pitch;
    this.zoom = this.home.zoom;
    this.zoomTarget = this.home.zoom;
    this.fov = this.home.fov;

    // 拖动惯性速度（rad/s）
    this._velYaw = 0;
    this._velPitch = 0;
    this._lastMoveT = 0;

    // 指针 / 手势状态
    this.pointers = new Map();
    this.dragging = false;
    this.moved = 0;
    this.downT = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.pinchDist = 0;
    this.resetting = false;

    this._fwd = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._lastFov = -1;

    this._bind();
    this._apply();
  }

  /* ======================= 事件绑定（Pointer Events 统一处理鼠标 + 触摸） ======================= */
  _bind() {
    const dom = this.dom;
    dom.style.touchAction = 'none';

    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { dom.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }

      if (this.pointers.size === 1) {
        // 单指 / 左键：开始环视拖动
        this.dragging = true;
        this.moved = 0;
        this.downT = performance.now();
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this._lastMoveT = this.downT;
        this._velYaw = 0;
        this._velPitch = 0;
        this.resetting = false;
      } else if (this.pointers.size === 2) {
        // 第二指落下：切换为双指捏合变焦，取消拖动
        this.dragging = false;
        this._velYaw = 0;
        this._velPitch = 0;
        const pts = [...this.pointers.values()];
        this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    dom.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
      if (!this.enabled) return;

      if (this.pointers.size === 2) {
        // 双指捏合 → 镜头变焦
        const pts = [...this.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.pinchDist > 0 && d > 0) {
          this.zoomTarget = clamp(this.zoomTarget * (this.pinchDist / d), ZOOM_MIN, ZOOM_MAX);
        }
        this.pinchDist = d;
        return;
      }

      if (this.dragging) {
        const now = performance.now();
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.moved += Math.abs(dx) + Math.abs(dy);

        const dYaw = dx * DRAG_YAW;              // 向右拖 → yaw 增大 → 向右转
        const dPitch = -dy * DRAG_PITCH;         // 向下拖 → pitch 减小 → 向下看
        const y0 = this.yaw;
        const p0 = this.pitch;
        this.yaw = clamp(this.yaw + dYaw, -YAW_LIMIT, YAW_LIMIT);
        this.pitch = clamp(this.pitch + dPitch, PITCH_MIN, PITCH_MAX);

        // 平滑速度（rad/s）；碰到限位的那一轴立即清零
        const dtm = Math.max((now - this._lastMoveT) / 1000, 0.004);
        this._lastMoveT = now;
        const hitYaw = (this.yaw === y0 && dYaw !== 0);
        const hitPitch = (this.pitch === p0 && dPitch !== 0);
        const instYaw = clamp((this.yaw - y0) / dtm, -4, 4);
        const instPitch = clamp((this.pitch - p0) / dtm, -4, 4);
        this._velYaw = hitYaw ? 0 : this._velYaw * 0.55 + instYaw * 0.45;
        this._velPitch = hitPitch ? 0 : this._velPitch * 0.55 + instPitch * 0.45;
      }
    });

    const end = (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      const now = performance.now();

      if (this.pointers.size === 0) {
        if (this.dragging) {
          const held = now - this.downT;
          // 点击判定：位移 < 7px 且 < 450ms
          if (this.moved < 7 && held < 450 && this.onClick) this.onClick(e.clientX, e.clientY);
          // 松手前停顿太久，视为没有甩动惯性
          if (now - this._lastMoveT > 120) { this._velYaw = 0; this._velPitch = 0; }
        }
        this.dragging = false;
        this.pinchDist = 0;
      } else if (this.pointers.size === 1) {
        // 双指 → 单指：重置拖动基准，避免视角跳变；本次手势不再触发点击
        const p = [...this.pointers.values()][0];
        this.pinchDist = 0;
        this.dragging = true;
        this.moved = 999;
        this.downT = now;
        this.lastX = p.x;
        this.lastY = p.y;
        this._lastMoveT = now;
        this._velYaw = 0;
        this._velPitch = 0;
      } else {
        this.pinchDist = 0;
      }
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', (e) => {
      this.moved = 999;      // 取消的手势不触发点击
      this._velYaw = 0;
      this._velPitch = 0;
      end(e);
    });

    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;   // 行 → 像素
      this.zoomTarget = clamp(this.zoomTarget * Math.exp(dy * 0.0009), ZOOM_MIN, ZOOM_MAX);
      this.resetting = false;
    }, { passive: false });

    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /* ======================= 公共接口 ======================= */

  // main.js 在 resize 时调用：窄屏 64，否则 56；home 的 fov 同步基于新 baseFov
  setBaseFov(fov) {
    if (!isFinite(fov) || fov <= 0) return;
    this.baseFov = fov;
    this.home.fov = clamp(fov, FOV_MIN, FOV_MAX);
  }

  // 平滑回到 home 的 yaw / pitch / zoom
  reset() {
    this.resetting = true;
    this._velYaw = 0;
    this._velPitch = 0;
  }

  update(dt) {
    const d = clamp(dt || 0, 0, 0.05);

    if (this.resetting) {
      // 指数缓动回到 home，足够接近后吸附并停止
      const k = 1 - Math.exp(-d * RESET_RATE);
      this.yaw += (this.home.yaw - this.yaw) * k;
      this.pitch += (this.home.pitch - this.pitch) * k;
      this.zoom += (this.home.zoom - this.zoom) * k;
      this.zoomTarget = this.zoom;
      this._velYaw = 0;
      this._velPitch = 0;
      if (Math.abs(this.yaw - this.home.yaw) < 0.0008 &&
          Math.abs(this.pitch - this.home.pitch) < 0.0008 &&
          Math.abs(this.zoom - this.home.zoom) < 0.002) {
        this.yaw = this.home.yaw;
        this.pitch = this.home.pitch;
        this.zoom = this.home.zoom;
        this.zoomTarget = this.home.zoom;
        this.resetting = false;
      }
    } else if (!this.dragging && this.pointers.size === 0) {
      // 松手后的惯性滑动：速度指数衰减，碰到限位立即清零
      if (Math.abs(this._velYaw) > 1e-4 || Math.abs(this._velPitch) > 1e-4) {
        let ny = this.yaw + this._velYaw * d;
        if (ny <= -YAW_LIMIT || ny >= YAW_LIMIT) {
          ny = clamp(ny, -YAW_LIMIT, YAW_LIMIT);
          this._velYaw = 0;
        }
        this.yaw = ny;

        let np = this.pitch + this._velPitch * d;
        if (np <= PITCH_MIN || np >= PITCH_MAX) {
          np = clamp(np, PITCH_MIN, PITCH_MAX);
          this._velPitch = 0;
        }
        this.pitch = np;

        const decay = Math.exp(-INERTIA_DECAY * d);
        this._velYaw *= decay;
        this._velPitch *= decay;
        if (Math.abs(this._velYaw) < 0.002) this._velYaw = 0;
        if (Math.abs(this._velPitch) < 0.002) this._velPitch = 0;
      }
    }

    // 变焦：当前 zoom 指数趋近目标值
    const kz = 1 - Math.exp(-d * ZOOM_RATE);
    this.zoom += (this.zoomTarget - this.zoom) * kz;
    if (Math.abs(this.zoomTarget - this.zoom) < 0.0004) this.zoom = this.zoomTarget;

    this._apply();
  }

  /* ======================= 内部：把 yaw/pitch/zoom 应用到相机 ======================= */
  _apply() {
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);

    // 前方向量约定：yaw>0 向右（+x），pitch>0 抬头（+y），yaw=pitch=0 时正对 -z
    this._fwd.set(sy * cp, sp, -cy * cp);

    const cam = this.camera;
    cam.position.set(this.pos.x, this.pos.y, this.pos.z);
    this._look.set(cam.position.x + this._fwd.x, cam.position.y + this._fwd.y, cam.position.z + this._fwd.z);
    cam.lookAt(this._look);

    const fov = clamp(this.baseFov * this.zoom, FOV_MIN, FOV_MAX);
    this.fov = fov;
    if (Math.abs(fov - this._lastFov) > 1e-4) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
      this._lastFov = fov;
    }
  }
}
