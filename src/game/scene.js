// Draws the race over the video with a camera that matches the one in the car: same position on the
// road, same direction, same horizon. Everything on the track is placed in the world and stays
// there; only the camera moves, exactly as the car did.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TrackMesh } from './trackMesh.js';
import { Particles, SpeedLines } from './effects.js';
import { surfaceMaterial } from './assets.js';
import { RIVALS, ZONE_BEND } from './race.js';

const VIEW = 125; // m
const DRIFT_COLORS = [[0.25, 0.65, 1.0], [1.0, 0.5, 0.08], [0.85, 0.25, 1.0]];
// How particles behave, see Particles.emit
const STEADY = { fall: 0 };
const SMOKE = { glow: false, grow: 1.4, fall: -0.4 };
const DUST = { glow: false, grow: 0.8, fall: 2 };
const CAPACITY = { coin: 130, gem: 12, box: 20, cone: 60, barrier: 12, barrel: 12, pad: 8, ramp: 6 };

export class RaceScene {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.4, 400);
    this.camera.matrixAutoUpdate = false;
    this.rig = new THREE.Group(); // camera-space things: occluders
    this.scene.add(this.camera);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.sky = new THREE.HemisphereLight(0xeaf2ff, 0x55524a, 1.5);
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.1);
    this.sunAt = new THREE.Vector3(-4, 9, 5);
    this.scene.add(this.sky, this.sun, this.sun.target);

    this.track = new TrackMesh();
    this.scene.add(this.track.mesh);
    this.particles = new Particles();
    this.scene.add(this.particles.points);
    this.lines = new SpeedLines();
    this.scene.add(this.lines.mesh);

    this.time = 0;
    this.light = 0.8;
    this.node = {};
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler(0, 0, 0, 'YXZ');
    this.v = new THREE.Vector3();
    this.w = new THREE.Vector3();
    this.shakeX = 0;
    this.shakeY = 0;
    this.shake = 0;
    this.#buildOccluders();
    this.#buildShadows();
    this.#buildBoards();
    this.#buildGates();
    this.#buildMarks();
  }

  setSize(width, height) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(width, height, false);
    this.particles.material.uniforms.uScale.value = height * this.renderer.getPixelRatio() * 0.9;
  }

  // ───────────────────────────── setup ─────────────────────────────

  attachModels(models) {
    this.models = models;
    this.kart = new KartView(models.kart, null);
    this.scene.add(this.kart.root);
    this.rivals = RIVALS.map((r) => new KartView(models.kart, r.color));
    for (const r of this.rivals) this.scene.add(r.root);
    this.items = {};
    for (const [kind, capacity] of Object.entries(CAPACITY)) {
      const geometry = models.items[kind];
      const material = surfaceMaterial(kind === 'box' ? { transparent: true, opacity: 0.88 } : {});
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.renderOrder = kind === 'box' ? 3 : 2;
      this.items[kind] = mesh;
      this.scene.add(mesh);
    }
    this.rocket = new THREE.Mesh(models.items.rocket, surfaceMaterial());
    this.rocket.visible = false;
    this.scene.add(this.rocket);
  }

  /** Builds every shader and uploads every model now, so that nothing stutters when it first appears. */
  async warmUp() {
    const { scene, camera, renderer } = this;
    await renderer.compileAsync(scene, camera);
    if (this.disposed) return;
    const back = [];
    scene.traverse((o) => {
      if (o.isLight) return;
      back.push([o, o.visible, o.frustumCulled, o.count]);
      o.visible = true;
      o.frustumCulled = false;
      if (o.isInstancedMesh) o.count = 1;
    });
    renderer.render(scene, camera);
    renderer.clear();
    for (const [o, visible, culled, count] of back) {
      o.visible = visible;
      o.frustumCulled = culled;
      if (o.isInstancedMesh) o.count = count;
    }
  }

  /** Real vehicles write depth but no colour: whatever is behind them on the track is hidden. */
  #buildOccluders() {
    const shape = new THREE.Shape();
    // Outline of a car from behind inside its box: narrower at the top.
    for (const [i, [x, y]] of [[0.02, 0.0], [0.98, 0.0], [1.0, 0.42], [0.9, 0.62], [0.8, 0.95], [0.72, 1.0], [0.28, 1.0], [0.2, 0.95], [0.1, 0.62], [0.0, 0.42]].entries()) {
      if (i) shape.lineTo(x, y); else shape.moveTo(x, y);
    }
    const geometry = new THREE.ShapeGeometry(shape);
    const material = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.occluders = new THREE.InstancedMesh(geometry, material, 16);
    this.occluders.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.occluders.frustumCulled = false;
    this.occluders.renderOrder = -10;
    this.rig.add(this.occluders);
    this.rig.matrixAutoUpdate = false;
    this.scene.add(this.rig);
  }

  #buildShadows() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.75)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.42)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, toneMapped: false }), 240);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1.5;
    this.scene.add(this.shadows);
  }

  /** Arrow boards on the outside of bends. */
  #buildBoards() {
    const make = (flip) => {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      g.fillStyle = '#12131c';
      g.beginPath();
      g.roundRect(2, 2, 124, 124, 18);
      g.fill();
      g.strokeStyle = '#ffb21e';
      g.lineWidth = 6;
      g.stroke();
      g.strokeStyle = '#ffd34d';
      g.lineWidth = 21;
      g.lineJoin = 'miter';
      if (flip) { g.translate(128, 0); g.scale(-1, 1); }
      for (const x of [30, 68]) {
        g.beginPath();
        g.moveTo(x, 26);
        g.lineTo(x + 31, 64);
        g.lineTo(x, 102);
        g.stroke();
      }
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).translate(0, 0.95, 0), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, toneMapped: false }), 26);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      mesh.count = 0;
      this.scene.add(mesh);
      return mesh;
    };
    this.boardsRight = make(false);
    this.boardsLeft = make(true);
  }

  /** Start and finish arches, and the warp gate at a scene change. */
  #buildGates() {
    const arch = (text, colors) => {
      const group = new THREE.Group();
      const c = document.createElement('canvas');
      c.width = 1024;
      c.height = 144;
      const g = c.getContext('2d');
      const grad = g.createLinearGradient(0, 0, 1024, 0);
      grad.addColorStop(0, colors[0]);
      grad.addColorStop(1, colors[1]);
      g.fillStyle = grad;
      g.fillRect(0, 0, 1024, 144);
      for (let i = 0; i < 64; i++) for (const y of [0, 128]) { g.fillStyle = (i + (y ? 1 : 0)) % 2 ? '#fff' : '#111'; g.fillRect(i * 16, y, 16, 16); }
      g.fillStyle = '#fff';
      g.font = '900 96px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, 512, 76);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const banner = new THREE.Mesh(new THREE.BoxGeometry(1, 0.95, 0.16), new THREE.MeshBasicMaterial({ map: t, toneMapped: false }));
      banner.position.y = 4.1;
      const postMaterial = new THREE.MeshStandardMaterial({ color: 0xe9edf5, roughness: 0.35, metalness: 0.6 });
      const left = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 4.6, 12).translate(0, 2.3, 0), postMaterial);
      const right = left.clone();
      group.add(banner, left, right);
      group.userData = { banner, left, right };
      group.visible = false;
      this.scene.add(group);
      return group;
    };
    this.startArch = arch('START', ['#ff3d81', '#7a3cff']);
    this.finishArch = arch('FINISH', ['#12b886', '#1c7ed6']);

    this.portals = [];
    for (let i = 0; i < 2; i++) {
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uTime: { value: 0 } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: /* glsl */ `
          varying vec2 vUv; uniform float uTime;
          void main() {
            vec2 p = vUv * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
            float a = atan(p.y, p.x);
            float swirl = 0.5 + 0.5 * sin(a * 5.0 + r * 9.0 - uTime * 7.0);
            float ring = smoothstep(0.80, 0.90, r) * smoothstep(1.0, 0.95, r);
            vec3 col = mix(vec3(0.20, 0.10, 0.75), vec3(0.15, 0.85, 1.0), swirl * (1.0 - r * 0.4));
            col = mix(col, vec3(1.0, 0.95, 1.0), ring + 0.35 * smoothstep(0.35, 0.0, r));
            gl_FragColor = vec4(col, max(ring, 0.80 * smoothstep(1.0, 0.7, r) + 0.12 * swirl));
          }`,
      });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48), material);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.scene.add(mesh);
      this.portals.push(mesh);
    }
  }

  /** Red footprint under real vehicles that are close: these are obstacles too. */
  #buildMarks() {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const g = c.getContext('2d');
    g.strokeStyle = '#ff4030';
    g.lineWidth = 7;
    g.setLineDash([22, 12]);
    g.strokeRect(6, 6, 52, 116);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }), 8);
    this.marks.frustumCulled = false;
    this.marks.renderOrder = 1.6;
    this.marks.count = 0;
    this.scene.add(this.marks);
  }

  // ───────────────────────────── camera ─────────────────────────────

  #aim(cal, pose) {
    const cam = this.camera;
    const near = 0.4;
    const far = 400;
    const fx = 2 * cal.f;
    const vx = cal.vpX + this.shakeX;
    const hy = cal.horizon + pose.nod + this.shakeY;
    // The video's own geometry: picture x = vpX + f·X/Z, y = horizon + f·(16/9)·(h − Y)/Z.
    cam.projectionMatrix.set(
      fx, 0, 1 - 2 * vx, 0,
      0, (fx * 16) / 9, 2 * hy - 1, 0,
      0, 0, -(far + near) / (far - near), (-2 * far * near) / (far - near),
      0, 0, -1, 0,
    );
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    this.v.set(pose.x, cal.height, -pose.z);
    this.q.setFromEuler(this.e.set(0, -pose.th, 0));
    cam.matrix.compose(this.v, this.q, this.w.set(1, 1, 1));
    cam.matrixWorldNeedsUpdate = true;
    cam.updateMatrixWorld(true);
    this.rig.matrix.copy(cam.matrix);
    this.rig.matrixWorldNeedsUpdate = true;
    this.cx = vx;
    this.cy = 1 - hy;
  }

  // ───────────────────────────── frame ─────────────────────────────

  render(race, dt) {
    const { tl, course, pose, kart } = race;
    const cal = tl.camAt(race.t);
    if (!cal || !course.count) return;
    this.time += dt;
    this.#react(race);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    const amp = 0.006 * this.shake * this.shake + (kart.rumble ? 0.0012 : 0);
    this.shakeX = amp * Math.sin(this.time * 61);
    this.shakeY = amp * Math.cos(this.time * 53);
    this.#aim(cal, pose);
    this.#lighting(pose, dt);

    if (this.builtVersion !== race.builtVersion || this.builtS !== race.builtS || this.builtFor !== race) {
      this.track.update(course, pose.s - 2);
      this.#placeBoards(course, pose);
      this.builtVersion = race.builtVersion;
      this.builtS = race.builtS;
      this.builtFor = race;
    }
    const u = this.track.material.uniforms;
    u.uTime.value = this.time;
    u.uLight.value = this.light;
    u.uBoost.value += ((kart.turbo > 0 ? 1 : 0) - u.uBoost.value) * Math.min(1, 6 * dt);
    u.uStart.value = race.startS;
    u.uFinish.value = Math.min(1e7, race.gateS);

    this.shadowCount = 0;
    this.#placeOccluders(race);
    this.#placeItems(race);
    this.#placeKarts(race, dt);
    this.#placeGates(race);
    this.shadows.count = this.shadowCount;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.particles.update(dt);
    this.lines.update(dt, kart.turbo > 0 ? 1 : 0, this.cx, this.cy);
    this.renderer.render(this.scene, this.camera);
  }

  /** Lights follow the video: bright day, dusk, tunnel, night. */
  #lighting(pose, dt) {
    const target = Math.max(0.2, Math.min(1.1, 0.12 + (pose.light ?? 110) / 125));
    this.light += (target - this.light) * Math.min(1, 1.5 * dt);
    const l = this.light;
    this.sky.intensity = 0.5 + 1.3 * l;
    this.sun.intensity = 0.25 + 2.3 * l;
    this.scene.environmentIntensity = 0.25 + 0.6 * l;
    this.sun.position.copy(this.sunAt).add(this.camera.position.setFromMatrixPosition(this.camera.matrixWorld));
    this.sun.target.position.setFromMatrixPosition(this.camera.matrixWorld);
  }

  #shadow(x, z, w, l, yaw) {
    if (this.shadowCount >= 240) return;
    this.q.setFromEuler(this.e.set(0, -yaw, 0));
    this.m.compose(this.v.set(x, 0.02, -z), this.q, this.w.set(w, 1, l));
    this.shadows.setMatrixAt(this.shadowCount++, this.m);
  }

  #placeOccluders(race) {
    const { traffic, tl, course, kart } = race;
    const cal = tl.camAt(race.t);
    let n = 0;
    let marks = 0;
    for (let i = 0; i < traffic.count; i++) {
      const c = traffic.cars[i];
      // Box corners at the distance of the vehicle's tail, in camera space.
      const z = c.z + 0.15;
      const k = z / cal.f;
      const horizon = cal.horizon + race.pose.nod;
      const x1 = (c.x1 - cal.vpX) * k;
      const x2 = (c.x2 - cal.vpX) * k;
      const y1 = (-(c.y2 - horizon) * k * 9) / 16;
      const y2 = (-(c.y1 - horizon) * k * 9) / 16;
      this.m.makeScale(x2 - x1, y2 - y1, 1).setPosition(x1, y1, -z);
      this.occluders.setMatrixAt(n++, this.m);
      const gap = c.s - kart.s;
      if (marks < 8 && gap > -4 && gap < 32 && race.phase === 'run') {
        course.at(c.s + 2.1, c.u, this.node);
        if (c.u > -this.node.left - 0.6 && c.u < this.node.right + 0.6) {
          this.q.setFromEuler(this.e.set(0, -this.node.th, 0));
          this.m.compose(this.v.set(this.node.x, 0.03, -this.node.z), this.q, this.w.set(c.width + 0.5, 1, c.length + 0.9));
          this.marks.setMatrixAt(marks++, this.m);
        }
      }
    }
    this.occluders.count = n;
    this.occluders.instanceMatrix.needsUpdate = true;
    this.marks.count = marks;
    this.marks.instanceMatrix.needsUpdate = true;
  }

  #placeItems(race) {
    const { course, pose, director, kart } = race;
    const count = (this.counts ??= {});
    for (const k in CAPACITY) count[k] = 0;
    for (const it of director.items) {
      if (!it.active) continue;
      const mesh = this.items[it.kind];
      const n = count[it.kind];
      if (n >= CAPACITY[it.kind]) continue;
      const ahead = it.s - pose.s;
      if (ahead > VIEW || ahead < 0.8) continue;
      const flat = it.kind === 'pad' || it.kind === 'ramp';
      if (it.taken && !it.fly && !flat) continue;
      course.at(it.s, it.u, this.node);
      if (this.node.sure < 0.12) continue;
      let y = it.y;
      let yaw = -this.node.th;
      let tilt = 0;
      const { x, z } = this.node;
      let size = Math.min(1, this.node.sure * 2.2);
      // What the kart has passed would fill the picture right in front of the camera: let it vanish.
      if (!flat && !it.taken) size *= Math.min(1, 1 - (kart.s - 0.9 - it.s) / 1.8);
      if (size < 0.02) continue;
      if (it.kind === 'coin') {
        yaw += this.time * 3.2 + it.phase;
        y += 0.42;
        size *= 1.12;
      } else if (it.kind === 'gem') {
        yaw += this.time * 2;
        y += 0.5 + 0.08 * Math.sin(this.time * 3 + it.phase);
      } else if (it.kind === 'box') {
        yaw += this.time * 1.3 + it.phase;
        y += 0.62 + 0.08 * Math.sin(this.time * 2.4 + it.phase);
      }
      if (it.fly) {
        // Knocked away, see Race.
        tilt = it.age * 11;
        yaw += it.age * 6;
        size *= Math.min(1, (1 - it.age) * 4);
      }
      this.q.setFromEuler(this.e.set(tilt, yaw, 0));
      this.m.compose(this.v.set(x, Math.max(0, y), -z), this.q, this.w.set(size, size, size));
      mesh.setMatrixAt(n, this.m);
      count[it.kind] = n + 1;
      if (!flat && ahead < 45) {
        const r = size * (it.kind === 'barrier' ? 1.7 : it.kind === 'box' ? 1 : 0.7);
        this.#shadow(x, z, r, it.kind === 'barrier' ? 0.8 : r * 0.8, this.node.th);
      }
    }
    for (const k in CAPACITY) {
      this.items[k].count = count[k];
      if (count[k]) this.items[k].instanceMatrix.needsUpdate = true;
    }
    const r = race.rocket;
    this.rocket.visible = !!r;
    if (r) {
      course.at(r.s, r.u, this.node);
      this.rocket.position.set(this.node.x, 0.5, -this.node.z);
      this.rocket.rotation.set(0, -this.node.th, this.time * 9);
      this.particles.emit(this.node.x, 0.5, -this.node.z, 0, 0.2, 0, 1, 0.55, 0.15, 0.3, 0.35, STEADY);
    }
  }

  #placeKarts(race, dt) {
    const { course, kart, speed } = race;
    course.at(kart.s, kart.u, this.node);
    const { x, z, th, k } = this.node;
    this.kart.place(this.node, kart.y, kart.yaw, kart.roll, kart.spin, dt, race.wait ? 0 : speed, kart.steer + k * 12, this.time, kart.air);
    this.kart.state(kart, this.time);
    this.#shadow(x, z, 1.75 * (1 - Math.min(0.4, kart.y * 0.2)), 2.35 * (1 - Math.min(0.4, kart.y * 0.2)), th + kart.yaw);
    const blink = kart.safe > 0 && kart.hit <= 0 && Math.floor(this.time * 14) % 2 === 0;
    this.kart.root.visible = !blink;
    // Sparks and smoke from the rear wheels.
    const sin = Math.sin(th + kart.yaw);
    const cos = Math.cos(th + kart.yaw);
    if (kart.drift && !kart.air) {
      const c = DRIFT_COLORS[Math.max(0, kart.driftLevel - 1)];
      const strong = kart.driftLevel > 0;
      for (const side of [-0.55, 0.55]) {
        const px = x - sin * 0.75 + cos * side;
        const pz = z - cos * 0.75 - sin * side;
        if (strong) this.particles.emit(px, 0.06, -pz, (Math.random() - 0.5) * 3 - sin * 2, 1.2 + 2 * Math.random(), -(Math.random() - 0.5) * 3 + cos * 2, c[0], c[1], c[2], 0.14, 0.3);
        if (Math.random() < 0.4) this.particles.emit(px, 0.1, -pz, (Math.random() - 0.5) * 0.8, 0.5, (Math.random() - 0.5) * 0.8, 0.3, 0.3, 0.32, 0.3, 0.45, SMOKE);
      }
    }
    if (kart.turbo > 0) {
      const px = x - sin * 0.95;
      const pz = z - cos * 0.95;
      this.particles.emit(px + (Math.random() - 0.5) * 0.5, 0.32 + kart.y, -pz, -sin * 6, 0.4, cos * 6, 1, 0.55 + 0.3 * Math.random(), 0.15, 0.24, 0.24, STEADY);
    }
    if (kart.rumble && Math.random() < 0.5) this.particles.emit(x, 0.05, -z, (Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2, 0.45, 0.42, 0.38, 0.25, 0.4, DUST);
    for (let i = 0; i < this.rivals.length; i++) {
      const r = race.rivals[i];
      const view = this.rivals[i];
      view.root.visible = r.shown;
      if (!r.shown) continue;
      course.at(r.s, r.u, this.node);
      view.place(this.node, 0, r.yaw, 0, r.out > 0 ? r.out * 7 : 0, dt, race.wait ? 0 : speed, r.yaw * 2, this.time + i, false);
      this.#shadow(this.node.x, this.node.z, 1.75, 2.35, this.node.th);
    }
  }

  #placeBoards(course, pose) {
    let l = 0;
    let r = 0;
    const from = Math.ceil((pose.s + 9) / 8) * 8;
    for (let s = from; s < Math.min(course.end - 2, pose.s + 110); s += 8) {
      course.at(s, 0, this.node);
      const n = this.node;
      if (Math.abs(n.k) < ZONE_BEND * 1.05 || n.sure < 0.5) continue;
      const right = n.k > 0;
      const mesh = right ? this.boardsRight : this.boardsLeft;
      const i = right ? r : l;
      if (i >= 26) continue;
      course.at(s, right ? -n.left - 0.65 : n.right + 0.65, this.node);
      this.q.setFromEuler(this.e.set(0, -this.node.th, 0));
      this.m.compose(this.v.set(this.node.x, 0, -this.node.z), this.q, this.w.set(1.15, 1, 1));
      mesh.setMatrixAt(i, this.m);
      if (right) r++; else l++;
    }
    this.boardsRight.count = r;
    this.boardsLeft.count = l;
    this.boardsRight.instanceMatrix.needsUpdate = true;
    this.boardsLeft.instanceMatrix.needsUpdate = true;
  }

  #placeGates(race) {
    this.#arch(this.startArch, race, race.startS);
    this.#arch(this.finishArch, race, race.gateS);
    const { tl, course, pose } = race;
    let n = 0;
    for (let i = tl.cuts.length - 1; i >= 0 && n < this.portals.length; i--) {
      const cut = tl.cuts[i];
      if (cut.t1 < race.t - 0.05) break;
      if (!cut.sure) continue;
      const s = race.sAtTime(cut.t0) + 0.6;
      if (s - pose.s > 110 || s < pose.s) continue;
      const mesh = this.portals[n++];
      course.at(s, 0, this.node);
      const w = Math.max(3.4, (this.node.left + this.node.right) / 2 + 1);
      course.at(s, (this.node.right - this.node.left) / 2, this.node);
      mesh.visible = true;
      mesh.position.set(this.node.x, 1.5, -this.node.z);
      mesh.rotation.set(0, -this.node.th, 0);
      mesh.scale.set(w, w, 1);
      mesh.material.uniforms.uTime.value = this.time;
    }
    for (; n < this.portals.length; n++) this.portals[n].visible = false;
  }

  #arch(group, race, s) {
    const ahead = s - race.pose.s;
    group.visible = ahead > 0.5 && ahead < 115;
    if (!group.visible) return;
    race.course.at(s, 0, this.node);
    const n = this.node;
    const width = n.left + n.right + 1.2;
    group.position.set(n.x, 0, -n.z);
    group.rotation.y = -n.th;
    const mid = (n.right - n.left) / 2;
    const { banner, left, right } = group.userData;
    banner.scale.x = width;
    banner.position.x = mid;
    left.position.x = mid - width / 2;
    right.position.x = mid + width / 2;
  }

  /** One-off effects for what happened in this frame. */
  #react(race) {
    const { kart, course } = race;
    const P = this.particles;
    for (const e of race.events) {
      if (e.type === 'coin' || e.type === 'gem' || e.type === 'box') {
        course.at(e.item.s, e.item.u, this.node);
        const n = e.type === 'coin' ? 5 : 16;
        for (let i = 0; i < n; i++) {
          const a = Math.random() * 6.28;
          const [r, g, b] = e.type === 'coin' ? [1, 0.8, 0.2] : e.type === 'gem' ? [0.9, 0.4, 1] : [[1, 0.4, 0.4], [0.4, 1, 0.6], [0.4, 0.6, 1]][i % 3];
          P.emit(this.node.x, 0.5 + kart.y, -this.node.z, Math.cos(a) * 1.8 + Math.sin(this.node.th) * race.speed, 1.4 + 2 * Math.random(), Math.sin(a) * 1.8 - Math.cos(this.node.th) * race.speed, r, g, b, 0.16, 0.45);
        }
      } else if (e.type === 'crash' || e.type === 'smash') {
        course.at(kart.s, kart.u, this.node);
        for (let i = 0; i < 22; i++) P.emit(this.node.x, 0.4, -this.node.z, (Math.random() - 0.5) * 7 + Math.sin(this.node.th) * race.speed, 1 + 4 * Math.random(), (Math.random() - 0.5) * 7 - Math.cos(this.node.th) * race.speed, 1, 0.7, 0.3, 0.17, 0.5);
        if (e.type === 'crash') this.shake = 1;
        else this.shake = Math.max(this.shake, 0.45);
      } else if (e.type === 'turbo') this.shake = Math.max(this.shake, 0.4);
      else if (e.type === 'land' || e.type === 'bump') this.shake = Math.max(this.shake, 0.4);
      else if (e.type === 'warp') this.lines.flash = 1;
      else if (e.type === 'rocketHit') {
        course.at(e.rival.s, e.rival.u, this.node);
        for (let i = 0; i < 30; i++) P.emit(this.node.x, 0.6, -this.node.z, (Math.random() - 0.5) * 9, 5 * Math.random(), (Math.random() - 0.5) * 9, 1, 0.5, 0.15, 0.3, 0.6);
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
        m.map?.dispose();
        m.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
  }
}

/** A kart on screen: the model with turning wheels, a leaning body, flames, shield, magnet. */
class KartView {
  constructor(model, color) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.wheels = [];
    this.front = [];
    KartView.rest ??= surfaceMaterial();
    const own = color === null ? KartView.rest : surfaceMaterial({ vertexColors: false, color });
    for (const part of model.parts) {
      const pivot = new THREE.Group();
      pivot.position.copy(part.at);
      if (part.rest) pivot.add(new THREE.Mesh(part.rest, KartView.rest));
      if (part.paint) pivot.add(new THREE.Mesh(part.paint, own));
      this.body.add(pivot);
      if (part.name.startsWith('Wheel')) {
        pivot.rotation.order = 'YXZ';
        this.wheels.push(pivot);
        if (part.name[5] === 'F') this.front.push(pivot);
      } else if (part.name === 'Head') this.head = pivot;
      else if (part.name === 'SteeringWheel') this.wheel = pivot;
    }
    this.angle = 0;
    this.isPlayer = color === null;
    if (this.isPlayer) this.#extras();
  }

  #extras() {
    const flame = new THREE.ConeGeometry(0.13, 0.9, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.45);
    this.flames = [-0.24, 0.24].map((x) => {
      const mesh = new THREE.Mesh(flame, new THREE.MeshBasicMaterial({ color: 0xffa030, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      mesh.position.set(x, 0.36, 0.92);
      mesh.visible = false;
      this.body.add(mesh);
      return mesh;
    });
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.15, 24, 16), new THREE.MeshPhysicalMaterial({ color: 0x6ad7ff, transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false, emissive: 0x2aa6ff, emissiveIntensity: 0.5 }));
    this.shield.position.y = 0.45;
    this.shield.scale.set(0.95, 0.75, 1.1);
    this.shield.renderOrder = 6;
    this.shield.visible = false;
    this.root.add(this.shield);
    this.magnet = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.035, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5470, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.magnet.visible = false;
    this.root.add(this.magnet);
  }

  place(node, y, yaw, roll, spin, dt, speed, steer, time, air) {
    this.root.position.set(node.x, y, -node.z);
    this.root.rotation.set(0, -(node.th + yaw) + spin, 0);
    const buzz = air ? 0 : 0.004 * Math.sin(time * 71) * Math.min(1, speed / 6);
    this.body.position.y = buzz;
    this.body.rotation.set(air ? -0.12 : 0, 0, roll);
    this.angle -= (speed * dt) / 0.22;
    const turn = Math.max(-0.45, Math.min(0.45, steer * 0.35 - yaw * 0.6));
    for (const w of this.wheels) w.rotation.x = this.angle;
    for (const w of this.front) w.rotation.y = -turn;
    if (this.head) this.head.rotation.y = -turn * 0.9;
    if (this.wheel) this.wheel.rotation.z = -turn * 1.6;
  }

  state(kart, time) {
    const on = kart.turbo > 0;
    for (let i = 0; i < this.flames.length; i++) {
      const f = this.flames[i];
      f.visible = on;
      const k = 0.75 + 0.35 * Math.sin(time * 47 + i * 2);
      f.scale.set(1, 1, k * (kart.turbo > 1.2 ? 1.25 : 0.95));
      f.material.color.setHex(kart.turboWhy === 'drift' ? 0x7a6cff : kart.turboWhy === 'bar' ? 0x48b8ff : 0xffa030);
    }
    this.shield.visible = kart.shield > 0 && (kart.shield > 2 || Math.floor(time * 8) % 2 === 0);
    this.magnet.visible = kart.magnet > 0;
    if (this.magnet.visible) {
      this.magnet.scale.setScalar(1.25 - ((time * 1.6) % 1) * 0.7);
      this.magnet.position.y = 0.3;
    }
  }
}
