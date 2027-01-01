// Bloom 后期处理 + 轻微暗角 + 画质档位切换
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// 轻微暗角：线性空间乘性压暗，无偏色、不过曝
const VignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.28 },
    uInner: { value: 0.35 },
    uOuter: { value: 1.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uInner;
    uniform float uOuter;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec2 q = vUv - 0.5;
      float r = length(q) * 1.41421356; // 画面角落 ≈ 1.0
      float vig = 1.0 - uStrength * smoothstep(uInner, uOuter, r);
      gl_FragColor = vec4(texel.rgb * vig, texel.a);
    }
  `,
};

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
    this.vignette = null;
    this._msaa = -1;
    this._build();
  }

  _disposeComposer() {
    if (!this.composer) return;
    const passes = this.composer.passes || [];
    for (const p of passes) {
      if (p && typeof p.dispose === 'function') {
        try { p.dispose(); } catch (_) { /* ignore */ }
      }
    }
    try { this.composer.dispose(); } catch (_) { /* ignore */ }
    this.composer = null;
    this.bloom = null;
    this.vignette = null;
  }

  _build() {
    this._disposeComposer();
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
    // 暗角放在 Bloom 之后、OutputPass（色调映射 + sRGB）之前
    this.vignette = new ShaderPass(VignetteShader);
    this.vignette.uniforms.uStrength.value = 0.28;
    this.composer.addPass(this.vignette);
    this.composer.addPass(new OutputPass());
    this._msaa = this.q.msaa;
    if (this.w > 1 || this.h > 1) this.resize(this.w, this.h);
  }

  resize(w, h) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.pixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.w, this.h, false);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(this.w, this.h);
    }
  }

  setQuality(q) {
    if (!q) return;
    const rebuild = this._msaa !== q.msaa;
    this.q = q;
    if (rebuild) {
      this._build();
    } else if (this.bloom) {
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
