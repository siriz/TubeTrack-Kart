// The big effects: comic stars, flashes and rings where things collide, flying pieces, light trails of
// a boost, stars around a dizzy driver, confetti. Everything is built once and reused; what is not in
// use is not drawn. Base numbers of pow() are kept ≥ 0: some graphics drivers draw black dots otherwise.

import * as THREE from 'three';

const VIEW = 'varying vec2 v; void main() { v = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const PLANE = new THREE.PlaneGeometry(2, 2);
const NONE = { x: 0, z: 0 };

// Faces the camera. uKind 0: comic star with an ink rim, 1: soft flash of light.
const BURST = /* glsl */ `
  varying vec2 v; uniform float uQ, uKind, uSeed; uniform vec3 uColor;
  float hash(float n) { return fract(sin(n * 91.7 + uSeed) * 43758.5); }
  void main() {
    float r = length(v); float a = atan(v.y, v.x) / 6.28318 + 0.5;
    if (uKind > 0.5) {
      float rays = 0.5 + 0.5 * sin(a * 62.83 + uSeed); float g = max(0.0, 1.0 - r);
      float k = (g * g * (0.4 + 0.7 * rays * rays) + 0.9 * exp(-r * r * 26.0)) * (1.0 - uQ);
      gl_FragColor = vec4(uColor * k + vec3(k * k * 0.35), 0.0); return;
    }
    float n = 13.0; float f = a * n; float id = floor(f); float spike = 1.0 - abs(fract(f) - 0.5) * 2.0;
    float reach = mix(0.46, 0.74 + 0.26 * hash(id), spike) * (1.0 - 0.25 * uQ);
    float e = r / reach; float w = fwidth(e) * 1.2;
    float body = 1.0 - smoothstep(1.0 - w, 1.0 + w, e); if (body < 0.01) discard;
    vec3 c = mix(vec3(1.0), vec3(1.0, 0.86, 0.12), smoothstep(0.42, 0.46, e));
    c = mix(c, uColor, smoothstep(0.66, 0.70, e)); c = mix(c, vec3(0.08, 0.05, 0.2), smoothstep(0.88, 0.91, e));
    float o = body * (1.0 - smoothstep(0.7, 1.0, uQ)); gl_FragColor = vec4(c * o, o);
  }`;
// A ring of light that opens.
const RING = /* glsl */ `
  varying vec2 v; uniform float uQ, uSeed; uniform vec3 uColor;
  void main() {
    float r = length(v); if (r > 1.0) discard; float a = atan(v.y, v.x);
    float x = (r - 0.84) / (0.13 * (1.0 - 0.6 * uQ)); float k = exp(-x * x) + 0.22 * smoothstep(0.2, 0.84, r) * step(r, 0.84);
    k *= (0.8 + 0.2 * sin(a * 9.0 + uSeed)) * (1.0 - uQ) * (1.0 - uQ);
    gl_FragColor = vec4((uColor + vec3(0.35) * exp(-x * x * 5.0)) * k * 1.5, 0.0);
  }`;

const glow = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, // premultiplied: alpha 0 = pure light
  uniforms, vertexShader: VIEW, fragmentShader, ...extra,
});

class Pool {
  constructor(count, make) {
    this.list = Array.from({ length: count }, () => {
      const mesh = new THREE.Mesh(PLANE, make());
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 7;
      return { mesh, age: 1, life: 1, from: 0, to: 1, drift: { x: 0, z: 0 }, flat: false };
    });
    this.next = 0;
  }

  take(x, y, z, from, to, life, drift, color) {
    const o = this.list[this.next++ % this.list.length];
    Object.assign(o, { age: 0, life, from, to });
    o.drift.x = drift.x;
    o.drift.z = drift.z;
    o.mesh.position.set(x, y, z);
    o.mesh.visible = true;
    const u = o.mesh.material.uniforms;
    u.uColor.value.setHex(color);
    u.uSeed.value = Math.random() * 40;
    u.uQ.value = 0;
    return o;
  }

  update(dt, camera) {
    for (const o of this.list) {
      if (!o.mesh.visible) continue;
      o.age += dt;
      const q = o.age / o.life;
      if (q >= 1) { o.mesh.visible = false; continue; }
      const out = 1 - (1 - q) ** 3;
      o.mesh.position.x += o.drift.x * dt;
      o.mesh.position.z += o.drift.z * dt;
      o.mesh.scale.setScalar(o.from + (o.to - o.from) * out);
      if (o.face) o.mesh.quaternion.copy(camera);
      o.mesh.material.uniforms.uQ.value = q;
    }
  }
}

export class Fx {
  constructor(scene) {
    this.root = new THREE.Group();
    scene.add(this.root);
    this.bursts = new Pool(12, () => glow(BURST, { uQ: { value: 0 }, uKind: { value: 0 }, uSeed: { value: 0 }, uColor: { value: new THREE.Color() } }));
    this.rings = new Pool(12, () => glow(RING, { uQ: { value: 0 }, uSeed: { value: 0 }, uColor: { value: new THREE.Color() } }));
    for (const p of [this.bursts, this.rings]) for (const o of p.list) this.root.add(o.mesh);
    this.facing = new THREE.Quaternion();
    this.color = new THREE.Color();
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.#pieces();
    this.#stars();
    this.#trails();
  }

  // ───────────────────────────── flashes ─────────────────────────────

  /** Comic star: something hit something. */
  star(x, y, z, size, color, drift = NONE) {
    const o = this.bursts.take(x, y, z, size * 0.35, size, 0.42, drift, color);
    o.face = true;
    o.mesh.material.uniforms.uKind.value = 0;
  }

  /** Flash of light. */
  flash(x, y, z, size, color, drift = NONE, life = 0.4) {
    const o = this.bursts.take(x, y, z, size * 0.5, size, life, drift, color);
    o.face = true;
    o.mesh.material.uniforms.uKind.value = 1;
  }

  /** @param upright false: on the ground, true: across the road, for a heading th */
  ring(x, y, z, size, color, drift = NONE, { life = 0.55, upright = false, th = 0, from = 0.15 } = {}) {
    const o = this.rings.take(x, y, z, size * from, size, life, drift, color);
    o.mesh.rotation.set(upright ? 0 : -Math.PI / 2, upright ? -th : 0, 0, 'YXZ');
  }

  // ───────────────────────────── flying pieces ─────────────────────────────

  #pieces() {
    const n = (this.max = 150);
    this.shards = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.35, 0.7), new THREE.MeshLambertMaterial(), n);
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shards.setColorAt(0, this.color); // creates the colour buffer
    this.shards.frustumCulled = false;
    this.shards.count = 0;
    this.shards.renderOrder = 4;
    this.root.add(this.shards);
    this.pieces = [];
  }

  /** @param paper true: confetti that floats down */
  scatter(x, y, z, count, colors, { drift = NONE, speed = 4, up = 4, size = 0.12, life = 1, paper = false, wide = 0 } = {}) {
    for (let i = 0; i < count; i++) {
      if (this.pieces.length >= this.max) this.pieces.shift();
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + 0.65 * Math.random());
      this.pieces.push({
        x: x + (Math.random() - 0.5) * wide, y: y + Math.random() * wide * 0.3, z: z + (Math.random() - 0.5) * wide * 0.4,
        vx: Math.cos(a) * s + drift.x, vy: up * (0.4 + 0.8 * Math.random()), vz: Math.sin(a) * s + drift.z, dx: drift.x, dz: drift.z,
        turn: Math.random() * 6, spin: 5 + 14 * Math.random(), size: size * (0.6 + 0.8 * Math.random()), life: life * (0.7 + 0.5 * Math.random()), age: 0, paper, color: colors[i % colors.length],
      });
    }
  }

  #movePieces(dt) {
    const { pieces, shards } = this;
    let n = 0;
    for (let i = pieces.length - 1; i >= 0; i--) if ((pieces[i].age += dt) > pieces[i].life) pieces.splice(i, 1);
    for (const p of pieces) {
      p.vy -= (p.paper ? 4 : 13) * dt;
      if (p.paper) {
        const k = Math.exp(-2.4 * dt);
        p.vx = p.dx + (p.vx - p.dx) * k + Math.sin(p.age * p.spin * 0.6) * 3 * dt;
        p.vz = p.dz + (p.vz - p.dz) * k;
        p.vy = Math.max(-1.5, p.vy);
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.05) {
        p.y = 0.05;
        p.vy = Math.abs(p.vy) * 0.4;
        p.vx = p.dx + (p.vx - p.dx) * 0.6;
        p.vz = p.dz * 0.8 + (p.vz - p.dz * 0.8) * 0.6;
      }
      p.turn += p.spin * dt;
      const s = p.size * Math.min(1, (p.life - p.age) * 4);
      this.m.compose(this.v.set(p.x, p.y, p.z), this.q.setFromEuler(this.e.set(p.turn, p.turn * 0.7, p.spin)), this.w.set(s, p.paper ? s * 0.2 : s, s));
      shards.setMatrixAt(n, this.m);
      shards.setColorAt(n++, this.color.setHex(p.color));
    }
    shards.count = n;
    shards.visible = n > 0;
    if (!n) return;
    shards.instanceMatrix.needsUpdate = true;
    shards.instanceColor.needsUpdate = true;
  }

  // ───────────────────────────── stars around the head ─────────────────────────────

  #stars() {
    const shape = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const r = i % 2 ? 0.45 : 1;
      shape[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    const geometry = new THREE.ShapeGeometry(shape);
    this.dizzy = new THREE.Group();
    const gold = new THREE.MeshBasicMaterial({ color: 0xffd21f, side: THREE.DoubleSide, toneMapped: false });
    const ink = new THREE.MeshBasicMaterial({ color: 0x1b1240, side: THREE.DoubleSide, toneMapped: false });
    for (let i = 0; i < 5; i++) {
      const star = new THREE.Group();
      const rim = new THREE.Mesh(geometry, ink);
      rim.scale.setScalar(1.45);
      rim.position.z = -0.02;
      star.add(rim, new THREE.Mesh(geometry, gold));
      this.dizzy.add(star);
    }
    this.dizzy.visible = false;
    this.root.add(this.dizzy);
  }

  /** @param power 0..1, 0 hides them */
  daze(x, y, z, power, time) {
    this.dizzy.visible = power > 0;
    if (!power) return;
    this.dizzy.position.set(x, y, z);
    this.dizzy.children.forEach((s, i) => {
      const a = time * 6 + (i / 5) * Math.PI * 2;
      s.position.set(Math.cos(a) * 0.62, 0.07 * Math.sin(a * 2), Math.sin(a) * 0.4);
      s.quaternion.copy(this.facing);
      s.scale.setScalar(0.13 * Math.min(1, power * 3));
    });
  }

  // ───────────────────────────── light trails ─────────────────────────────

  #trails() {
    const n = (this.steps = 22);
    this.trails = [-1, 1].map((side) => {
      const geometry = new THREE.BufferGeometry();
      const place = new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
      const uv = new Float32Array(n * 2 * 2);
      const index = [];
      for (let i = 0; i < n; i++) {
        uv.set([0, i / (n - 1), 1, i / (n - 1)], i * 4);
        if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
      }
      geometry.setAttribute('position', place);
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.setIndex(index);
      const material = glow(/* glsl */ `
        varying vec2 v; uniform vec3 uColor; uniform float uPower;
        void main() { float x = max(0.0, 1.0 - v.x * v.x); float a = max(0.0, 0.5 - 0.5 * v.y) * smoothstep(-1.0, -0.6, v.y); float k = (x * x * 0.4 + x * x * x * x * x * x * 0.6) * a * uPower; gl_FragColor = vec4((uColor + vec3(0.4) * x * x * x * x) * k, 0.0); }`,
      { uColor: { value: new THREE.Color() }, uPower: { value: 0 } }, { depthTest: true });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);
      return { side, mesh, place };
    });
    this.path = []; // newest first: { x, y, z, cos, sin }
  }

  /** Once per frame with the place of the kart's tail. @param power 0 lets the trails fade */
  trail(x, y, z, th, power, color, dt) {
    const { path, trails, steps } = this;
    const material = trails[0].mesh.material.uniforms;
    const now = material.uPower.value + (power - material.uPower.value) * Math.min(1, (power ? 12 : 5) * dt);
    if (now < 0.02 && !power) {
      path.length = 0;
      for (const o of trails) o.mesh.visible = false;
      material.uPower.value = 0;
      return;
    }
    const last = path[1];
    const node = { x, y, z, cos: Math.cos(th), sin: Math.sin(th) };
    if (last && Math.hypot(last.x - x, last.z - z) < 0.35) path[0] = node;
    else path.unshift(node);
    if (path.length > steps) path.length = steps;
    for (const { side, mesh, place } of trails) {
      mesh.visible = path.length > 2;
      mesh.material.uniforms.uPower.value = now;
      if (power) mesh.material.uniforms.uColor.value.setHex(color);
      const a = place.array;
      for (let i = 0; i < steps; i++) {
        const p = path[Math.min(i, path.length - 1)];
        const mid = side * 0.52;
        const half = 0.2 + 0.012 * i;
        a.set([p.x + p.cos * (mid - half), p.y, p.z + p.sin * (mid - half), p.x + p.cos * (mid + half), p.y, p.z + p.sin * (mid + half)], i * 6);
      }
      place.needsUpdate = true;
    }
  }

  // ───────────────────────────── frame ─────────────────────────────

  update(dt, camera) {
    this.facing.setFromRotationMatrix(camera.matrixWorld);
    this.bursts.update(dt, this.facing);
    this.rings.update(dt, this.facing);
    this.#movePieces(dt);
  }
}
