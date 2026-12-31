// 观景台视角控制：拖动旋转（限制范围）、滚轮/双指缩放、恢复默认视角、点击（区分拖拽）
import * as THREE from 'three';
import { clamp } from './config.js';

export class CameraRig {
  constructor(camera, dom, opts = {}) {
    this.camera = camera;
    this.dom = dom;
    this.onClick = opts.onClick || null;

    this.target = new THREE.Vector3(0, 72, -140);
    this.home = { yaw: 0, elev: -0.34, dist: 185 };
    this.yaw = this.home.yaw;
    this.elev = this.home.elev;
    this.dist = this.home.dist;

    this.limits = {
      yaw: [-0.72, 0.72],
      elev: [-0.62, -0.1],
      dist: [135, 270],
    };

    this.pointers = new Map();
    this.dragging = false;
    this.moved = 0;
    this.downT = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.pinchDist = 0;
    this.resetting = false;
    this.enabled = true;

    this._bind();
    this.apply();
  }

  _bind() {
    const dom = this.dom;
    dom.style.touchAction = 'none';

    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { dom.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      if (this.pointers.size === 1) {
        this.dragging = true;
        this.moved = 0;
        this.downT = performance.now();
        this.lastX = e.clientX;
        this.lastY = e.clientY;
        this.resetting = false;
      } else if (this.pointers.size === 2) {
        this.dragging = false;
        const pts = [...this.pointers.values()];
        this.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    dom.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX; p.y = e.clientY;

      if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.pinchDist > 0 && d > 0) {
          this.dist = clamp(this.dist * (this.pinchDist / d), this.limits.dist[0], this.limits.dist[1]);
        }
        this.pinchDist = d;
        return;
      }

      if (this.dragging) {
        const dx = e.clientX - this.lastX;
        const dy = e.clientY - this.lastY;
        this.lastX = e.clientX; this.lastY = e.clientY;
        this.moved += Math.abs(dx) + Math.abs(dy);
        this.yaw = clamp(this.yaw - dx * 0.0042, this.limits.yaw[0], this.limits.yaw[1]);
        this.elev = clamp(this.elev + dy * 0.0032, this.limits.elev[0], this.limits.elev[1]);
      }
    });

    const end = (e) => {
      const had = this.pointers.has(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (!had) return;
      if (this.dragging && this.pointers.size === 0) {
        const dt = performance.now() - this.downT;
        if (this.moved < 7 && dt < 450 && this.onClick) {
          this.onClick(e.clientX, e.clientY);
        }
      }
      if (this.pointers.size < 2) this.pinchDist = 0;
      if (this.pointers.size === 0) this.dragging = false;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);

    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.0009), this.limits.dist[0], this.limits.dist[1]);
      this.resetting = false;
    }, { passive: false });

    dom.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  reset() {
    this.resetting = true;
  }

  update(dt) {
    if (this.resetting) {
      const f = 1 - Math.exp(-Math.min(dt, 0.05) * 4.5);
      this.yaw += (this.home.yaw - this.yaw) * f;
      this.elev += (this.home.elev - this.elev) * f;
      this.dist += (this.home.dist - this.dist) * f;
      if (Math.abs(this.yaw - this.home.yaw) < 0.001 && Math.abs(this.elev - this.home.elev) < 0.001 && Math.abs(this.dist - this.home.dist) < 0.2) {
        this.yaw = this.home.yaw; this.elev = this.home.elev; this.dist = this.home.dist;
        this.resetting = false;
      }
    }
    this.apply();
  }

  apply() {
    const ce = Math.cos(this.elev), se = Math.sin(this.elev);
    const cam = this.camera;
    cam.position.set(
      this.target.x + Math.sin(this.yaw) * ce * this.dist,
      Math.max(4, this.target.y + se * this.dist),
      this.target.z + Math.cos(this.yaw) * ce * this.dist
    );
    cam.lookAt(this.target);
  }
}
