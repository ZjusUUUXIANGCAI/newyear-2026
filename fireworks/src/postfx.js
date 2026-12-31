// Bloom 后期处理与画质档位切换
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.q = quality;
    this.w = 1;
    this.h = 1;
    this.composer = null;
    this.bloom = null;
    this._msaa = -1;
    this._build();
  }

  _build() {
    if (this.composer) {
      try { this.composer.dispose(); } catch (_) { /* ignore */ }
    }
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: this.q.msaa,
    });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(
      new THREE.Vector2(this.w, this.h),
      this.q.bloomStrength,
      this.q.bloomRadius,
      this.q.bloomThreshold
    );
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this._msaa = this.q.msaa;
  }

  resize(w, h) {
    this.w = w;
    this.h = h;
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.pixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
  }

  setQuality(q) {
    const rebuild = this._msaa !== q.msaa;
    this.q = q;
    if (rebuild) this._build();
    if (this.bloom) {
      this.bloom.strength = q.bloomStrength;
      this.bloom.radius = q.bloomRadius;
      this.bloom.threshold = q.bloomThreshold;
    }
  }

  render(dt) {
    if (this.q.bloom && this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
