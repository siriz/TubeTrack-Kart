// Small effects: one particle pool for sparks, dust and glitter, and the speed streaks of a boost.

import * as THREE from 'three';

const MAX = 900;
const SPARK = {};

export class Particles {
  constructor() {
    this.pos = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 4);
    this.size = new Float32Array(MAX);
    this.life = new Float32Array(MAX);
    this.span = new Float32Array(MAX);
    this.grow = new Float32Array(MAX);
    this.fall = new Float32Array(MAX);
    this.next = 0;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, // premultiplied: alpha 0 = pure glow
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */ `
        attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vColor;
        void main() { vColor = aColor; vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p;
          gl_PointSize = aSize * uScale / max(0.5, -p.z); }`,
      fragmentShader: /* glsl */ `
        varying vec4 vColor;
        void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.25, d); if (a < 0.01) discard;
          gl_FragColor = vec4(vColor.rgb * a, vColor.a * a); }`,
    });
    this.changing = Object.values(this.geometry.attributes);
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.alive = 0;
  }

  /** glow: true = adds light (sparks), false = covers (dust). Position and velocity in world axes. */
  emit(x, y, z, vx, vy, vz, r, g, b, size, life, { glow = true, grow = 0, fall = 6 } = SPARK) {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = glow ? 0 : 1;
    this.size[i] = size;
    this.life[i] = this.span[i] = life;
    this.grow[i] = grow;
    this.fall[i] = fall;
  }

  update(dt) {
    const { pos, vel, col, size, life, span, grow, fall } = this;
    let alive = 0;
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) { size[i] = 0; continue; }
      life[i] -= dt;
      alive++;
      vel[i * 3 + 1] -= fall[i] * dt;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      if (pos[i * 3 + 1] < 0.02) { pos[i * 3 + 1] = 0.02; vel[i * 3 + 1] *= -0.35; }
      size[i] = Math.max(0, size[i] + grow[i] * dt);
      const k = Math.max(0, Math.min(1, dt / Math.max(1e-3, life[i] + dt)));
      if (life[i] < span[i] * 0.6) for (let c = 0; c < 4; c++) col[i * 4 + c] *= 1 - k;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    if (!alive) return;
    for (const a of this.changing) a.needsUpdate = true;
  }
}

/** Streaks rushing out of the vanishing point while boosting; a full-screen triangle. */
export class SpeedLines {
  constructor() {
    this.material = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uPower: { value: 0 }, uCentre: { value: new THREE.Vector2(0.5, 0.5) }, uColor: { value: new THREE.Color(0.6, 0.85, 1) }, uFlash: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform float uTime, uPower, uFlash; uniform vec2 uCentre; uniform vec3 uColor;
        float hash(float n) { return fract(sin(n * 91.7) * 43758.5); }
        void main() {
          vec2 d = (vUv - uCentre) * vec2(1.778, 1.0);
          float r = length(d);
          float a = atan(d.y, d.x) * 28.0;
          float id = floor(a);
          float h = hash(id);
          float line = smoothstep(0.5, 0.0, abs(fract(a) - 0.5) / (0.18 + 0.3 * h)) * step(0.45, h);
          float run = fract(r * 0.9 - uTime * (1.6 + 1.8 * h) + h * 7.0);
          float v = line * smoothstep(0.0, 0.6, run) * smoothstep(1.0, 0.85, run) * smoothstep(0.32, 0.95, r);
          float o = v * uPower * 0.55 + uFlash;
          if (o < 0.004) discard;
          gl_FragColor = vec4(mix(uColor, vec3(1.0), uFlash), o);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.flash = 0;
  }

  update(dt, power, cx, cy) {
    const u = this.material.uniforms;
    u.uTime.value += dt;
    u.uPower.value += (power - u.uPower.value) * Math.min(1, 7 * dt);
    this.flash = Math.max(0, this.flash - dt * 2.4);
    u.uFlash.value = this.flash * this.flash;
    u.uCentre.value.set(cx, cy);
    this.mesh.visible = u.uPower.value > 0.01 || this.flash > 0.01;
  }
}
