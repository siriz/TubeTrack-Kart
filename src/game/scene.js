// Draws the race over the video with a camera that matches the one in the car: same position on the
// road, same direction, same horizon. Everything on the track is placed in the world and stays
// there; only the camera moves, exactly as the car did.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TrackMesh } from './trackMesh.js';
import { Particles, SpeedLines } from './effects.js';
import { Fx } from './fx.js';
import { Tag, groundRing, rimGeometry, rimMaterial, tagFont } from './tags.js';
import { surfaceMaterial } from './assets.js';
import { t } from '../ui/lang.js';
import { RIVALS, ZONE_BEND } from './race.js';

const VIEW = 125; // m
const DRIFT_COLORS = [[0.25, 0.65, 1.0], [1.0, 0.5, 0.08], [0.85, 0.25, 1.0]];
// How particles behave, see Particles.emit
const STEADY = { fall: 0 };
const SMOKE = { glow: false, grow: 1.4, fall: -0.4 };
const DUST = { glow: false, grow: 0.8, fall: 2 };
const FIRE = { fall: -1.5, grow: 0.5 };
const TURBO_COLORS = { drift: 0x8a5cff, bar: 0x25b4ff, item: 0xff9a1c, pad: 0x2fe6ff, jump: 0x7dff5c, rocketStart: 0xff6a1c };
const PARTY = [0xff2f4b, 0xffd21f, 0x2fd05f, 0x1e9bff, 0x8b5cff, 0xffffff];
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

    this.fx = new Fx(this.scene);
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1; // less shaking and flashing
    this.drift = { x: 0, z: 0 }; // speed over the ground: effects at the kart travel with it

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

  async attachModels(models) {
    this.models = models;
    this.kart = new KartView(models.kart, null);
    this.scene.add(this.kart.root);
    this.rivals = RIVALS.map((r) => new KartView(models.kart, r.color));
    for (const r of this.rivals) this.scene.add(r.root);
    // The player: ring on the road, bright rim, a tag that never hides. The others: a name.
    this.ring = groundRing();
    this.scene.add(this.ring);
    await tagFont(t('me') + RIVALS.map((r) => t(`rivals.${r.name}`)).join(''));
    this.tag = new Tag(t('me'), '#ff2f4b', { rim: '#ffd21f', big: true });
    this.names = RIVALS.map((r) => new Tag(t(`rivals.${r.name}`), `#${r.color.toString(16).padStart(6, '0')}`));
    for (const n of [this.tag, ...this.names]) this.scene.add(n.sprite);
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
    const amp = this.calm * 0.0085 * this.shake * this.shake + (kart.rumble ? 0.0012 : 0);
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
    this.fx.update(dt, this.camera);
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
      // A magnet at work: a glittering tail behind everything it pulls.
      if (kart.magnet > 0 && !it.taken && (it.kind === 'coin' || it.kind === 'gem') && it.s - kart.s < 14 && it.s > kart.s && Math.random() < 0.35) {
        course.at(it.s, it.u, this.node);
        this.particles.emit(this.node.x, it.y + 0.45, -this.node.z, 0, 0.3, 0, 1, 0.35, 0.65, 0.16, 0.4, STEADY);
      }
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
      this.particles.emit(this.node.x, 0.5, -this.node.z, 0, 0.2, 0, 1, 0.55, 0.15, 0.45, 0.35, STEADY);
      this.particles.emit(this.node.x, 0.5, -this.node.z, (Math.random() - 0.5), 0.6, (Math.random() - 0.5), 0.8, 0.8, 0.85, 0.35, 0.8, SMOKE);
    }
  }

  #placeKarts(race, dt) {
    const { course, kart, speed } = race;
    course.at(kart.s, kart.u, this.node);
    const { x, z, th, k } = this.node;
    this.kart.place(this.node, kart.y, kart.yaw, kart.roll, kart.spin, dt, race.wait ? 0 : speed, kart.steer + k * 12, this.time, kart.air);
    this.kart.state(kart, this.time);
    this.#shadow(x, z, 1.75 * (1 - Math.min(0.4, kart.y * 0.2)), 2.35 * (1 - Math.min(0.4, kart.y * 0.2)), th + kart.yaw);
    this.drift.x = Math.sin(th) * (race.wait ? 0 : speed);
    this.drift.z = -Math.cos(th) * (race.wait ? 0 : speed);
    this.ring.position.set(x, 0.035, -z);
    this.ring.rotation.y = -th;
    this.ring.scale.set(2.5, 1, 3);
    this.ring.material.uniforms.uTime.value = this.time;
    const intro = race.phase === 'countdown' ? 1 : Math.max(0, 1 - race.clock / 4); // large until everyone knows
    this.tag.place(x, 1.62 + kart.y + 0.05 * Math.sin(this.time * 5) + 0.12 * intro, -z, 0.4 + 0.3 * intro, race.phase === 'finished' ? 0 : 1);
    this.fx.daze(x, 1.5 + kart.y, -z, Math.max(0, Math.min(1, kart.hit)), this.time);
    this.fx.trail(x - Math.sin(th + kart.yaw) * 0.85, 0.24 + kart.y, -z + Math.cos(th + kart.yaw) * 0.85, th, kart.turbo > 0 ? 1 : 0, TURBO_COLORS[kart.turboWhy] ?? 0x2fe6ff, dt);
    const blink = kart.safe > 0 && kart.hit <= 0 && Math.floor(this.time * 14) % 2 === 0;
    this.kart.fade(blink ? 0.35 : 1); // see-through, but the bright rim stays: never lose sight of your own kart
    // Sparks and smoke from the rear wheels.
    const sin = Math.sin(th + kart.yaw);
    const cos = Math.cos(th + kart.yaw);
    if (kart.drift && !kart.air) {
      const c = DRIFT_COLORS[Math.max(0, kart.driftLevel - 1)];
      const strong = kart.driftLevel > 0;
      for (const side of [-0.55, 0.55]) {
        const px = x - sin * 0.75 + cos * side;
        const pz = z - cos * 0.75 - sin * side;
        if (strong) this.particles.emit(px, 0.06, -pz, (Math.random() - 0.5) * 4 - sin * 2, 1.4 + 2.6 * Math.random(), -(Math.random() - 0.5) * 4 + cos * 2, c[0], c[1], c[2], 0.13 + 0.05 * kart.driftLevel, 0.34);
        if (Math.random() < 0.4) this.particles.emit(px, 0.1, -pz, (Math.random() - 0.5) * 0.8, 0.5, (Math.random() - 0.5) * 0.8, 0.3, 0.3, 0.32, 0.3, 0.45, SMOKE);
      }
    }
    if (kart.turbo > 0) {
      const px = x - sin * 0.95;
      const pz = z - cos * 0.95;
      for (let i = 0; i < 2; i++) this.particles.emit(px + (Math.random() - 0.5) * 0.7, 0.32 + kart.y, -pz, -sin * 6 + this.drift.x * 0.7, 0.4, cos * 6 + this.drift.z * 0.7, 1, 0.55 + 0.3 * Math.random(), 0.15, 0.3, 0.26, STEADY);
    }
    if (kart.rumble && Math.random() < 0.5) this.particles.emit(x, 0.05, -z, (Math.random() - 0.5) * 2, 1.4, (Math.random() - 0.5) * 2, 0.45, 0.42, 0.38, 0.25, 0.4, DUST);
    for (let i = 0; i < this.rivals.length; i++) {
      const r = race.rivals[i];
      const view = this.rivals[i];
      // A rival that falls behind would drive between the camera and the player: it fades out there.
      const solid = Math.max(0, Math.min(1, (r.gap + 3.2) / 2));
      view.root.visible = r.shown && solid > 0;
      if (view.root.visible) view.fade(solid);
      this.names[i].sprite.visible = false;
      if (!view.root.visible) continue;
      course.at(r.s, r.u, this.node);
      view.place(this.node, 0, r.yaw, 0, r.out > 0 ? r.out * 7 : 0, dt, race.wait ? 0 : speed, r.yaw * 2, this.time + i, false);
      this.#shadow(this.node.x, this.node.z, 1.75, 2.35, this.node.th);
      const far = r.s - race.pose.s;
      if (r.gap > 1.5 && far < 55) this.names[i].place(this.node.x, 1.5, -this.node.z, 0.2 + 0.016 * far, Math.min(0.92, (55 - far) / 15));
      if (r.out > 0.05 && Math.random() < 0.5) this.particles.emit(this.node.x, 0.5, -this.node.z, (Math.random() - 0.5) * 1.5, 1.2, (Math.random() - 0.5) * 1.5, 0.25, 0.24, 0.28, 0.4, 0.7, SMOKE);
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
    if (!race.events.length) return;
    const P = this.particles;
    const { fx, drift } = this;
    course.at(kart.s, kart.u, this.node);
    const { x: kx, z: kz, th } = this.node;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    const y = 0.55 + kart.y;
    /** A point beside (+ right) and ahead of the kart. */
    const near = (side, ahead) => [kx + cos * side + sin * ahead, -(kz - sin * side + cos * ahead)];
    const sparks = (x, py, z, n, force, r, g, b, size = 0.17, life = 0.5, how = undefined) => {
      for (let i = 0; i < n; i++) P.emit(x, py, z, (Math.random() - 0.5) * force + drift.x, force * (0.15 + 0.55 * Math.random()), (Math.random() - 0.5) * force + drift.z, r, g, b, size, life, how);
    };
    const shake = (n) => { this.shake = Math.max(this.shake, n); };
    for (const e of race.events) {
      switch (e.type) {
        case 'coin':
        case 'gem':
        case 'box': {
          course.at(e.item.s, e.item.u, this.node);
          const { x, z } = this.node;
          if (e.type === 'coin') {
            sparks(x, y, -z, 6, 3.4, 1, 0.8, 0.2, 0.16, 0.45);
            fx.flash(x, y, -z, 0.7, 0xffc21a, drift, 0.22);
          } else if (e.type === 'gem') {
            sparks(x, y, -z, 22, 5, 0.9, 0.4, 1, 0.2, 0.6);
            fx.flash(x, y, -z, 1.9, 0xc04bff, drift);
            fx.ring(kx, 0.08, -kz, 2.2, 0xc04bff, drift);
          } else {
            fx.flash(x, y, -z, 2, 0x8b5cff, drift);
            fx.scatter(x, y, -z, 20, [0x8b5cff, 0xb79bff, 0xffffff, 0xffd21f], { drift, speed: 4, up: 4.5, size: 0.17, life: 0.8 });
            sparks(x, y, -z, 14, 5, 0.6, 0.6, 1, 0.18, 0.5);
          }
          break;
        }
        case 'gotItem':
          fx.flash(kx, y + 0.3, -kz, 1.7, 0xffd21f, drift);
          fx.ring(kx, 0.08, -kz, 2, 0xffd21f, drift);
          break;
        case 'use': this.#use(e.item, kx, kz, y, near); break;
        case 'crash': {
          const car = e.what === 'car';
          const [x, z] = near(0.75 * e.side, car ? 0.5 : 0.8);
          fx.star(x, 0.85, z, car ? 2.1 : 1.6, 0xff3a2a, drift);
          fx.flash(x, 0.7, z, car ? 3.4 : 2.4, 0xffa040, drift);
          fx.ring(kx, 0.08, -kz, car ? 4.4 : 3.2, 0xffb060, drift);
          fx.scatter(x, 0.6, z, car ? 26 : 14, car ? [0xff2f4b, 0xffffff, 0xffd21f, 0x3a3f58] : [0xff6a10, 0xffffff, 0xff2f4b], { drift, speed: 5.5, up: 6, size: 0.17, life: 1 });
          if (e.lost) fx.scatter(kx, 0.9, -kz, e.lost * 2, [0xffc21a, 0xffe06a], { drift, speed: 3.5, up: 6.5, size: 0.2, life: 1.1 });
          sparks(x, 0.5, z, 34, 9, 1, 0.7, 0.3, 0.2, 0.55);
          sparks(x, 0.35, z, 10, 3, 0.4, 0.38, 0.4, 0.6, 0.8, SMOKE);
          shake(car ? 1.35 : 1.05);
          this.kart.kick = 1;
          break;
        }
        case 'smash': {
          const [x, z] = near(0, 0.9);
          fx.star(x, 0.7, z, 1.1, 0xff8a1c, drift);
          fx.scatter(x, 0.5, z, 10, [0xff5a14, 0xffffff], { drift, speed: 5, up: 5, size: 0.15 });
          sparks(x, 0.5, z, 16, 7, 1, 0.7, 0.3);
          shake(0.45);
          break;
        }
        case 'shield': {
          const [x, z] = near(0.8 * e.side, 0.4);
          fx.flash(x, 0.7, z, 2.8, 0x4fe0ff, drift);
          fx.ring(kx, 0.6, -kz, 3, 0x6ff0ff, drift, { upright: true, th });
          fx.ring(kx, 0.08, -kz, 3.6, 0x4fc8ff, drift);
          fx.scatter(kx, 0.7, -kz, 30, [0x9ff2ff, 0x4fc8ff, 0xffffff], { drift, speed: 6, up: 4.5, size: 0.18, life: 0.9 });
          shake(0.6);
          break;
        }
        case 'bump': {
          const [x, z] = near(0.65 * e.dir, 0.1);
          fx.star(x, 0.6, z, 0.75, 0xff8a1c, drift);
          sparks(x, 0.45, z, 16, 6, 1, 0.8, 0.35, 0.14, 0.4);
          shake(0.5);
          break;
        }
        case 'turbo': {
          const color = TURBO_COLORS[e.why] ?? 0x2fe6ff;
          const [x, z] = near(0, -0.9);
          fx.ring(x, 0.55 + kart.y, z, e.why === 'jump' ? 1.4 : 2.3, color, { x: drift.x * 0.75, z: drift.z * 0.75 }, { upright: true, th });
          fx.flash(x, 0.45 + kart.y, z, 1.3, color, drift, 0.25);
          sparks(x, 0.4 + kart.y, z, 12, 5, ...new THREE.Color(color).toArray(), 0.2, 0.4);
          shake(0.4);
          break;
        }
        case 'driftLevel': {
          const [x, z] = near(0, -0.75);
          const [r, g, b] = DRIFT_COLORS[e.level - 1];
          sparks(x, 0.15, z, 18, 5, r, g, b, 0.2, 0.4);
          fx.ring(x, 0.08, z, 1.5, [0x40a6ff, 0xff8014, 0xd940ff][e.level - 1], drift, { life: 0.35 });
          break;
        }
        case 'jump': fx.ring(kx, 0.08, -kz, 2, 0x7dff5c, { x: 0, z: 0 }); break;
        case 'land':
          for (const side of [-0.7, 0.7]) sparks(...((q) => [q[0], 0.1, q[1]])(near(side, -0.2)), 7, 3, 0.6, 0.57, 0.52, 0.4, 0.5, DUST);
          fx.ring(kx, 0.06, -kz, 2.6, 0xffffff, drift, { life: 0.35 });
          this.kart.kick = 0.7;
          shake(0.45);
          break;
        case 'nearMiss': fx.ring(kx, 0.6, -kz, 2.6, 0xffd21f, drift, { upright: true, th }); break;
        case 'warp': this.lines.flash = this.calm; break;
        case 'rocketHit': {
          course.at(e.rival.s, e.rival.u, this.node);
          const { x, z } = this.node;
          const big = 1 + 0.03 * Math.max(0, e.rival.gap); // readable from afar
          fx.star(x, 0.9, -z, 2.3 * big, 0xff5a1c, drift);
          fx.flash(x, 0.8, -z, 4 * big, 0xff8a2a, drift, 0.55);
          fx.ring(x, 0.08, -z, 4.5 * big, 0xffa040, drift);
          fx.scatter(x, 0.6, -z, 30, [e.rival.color, 0x3a3f58, 0xffffff, 0xffa040], { drift, speed: 7, up: 7, size: 0.2 * big, life: 1.1 });
          sparks(x, 0.6, -z, 26, 9, 1, 0.5, 0.15, 0.35, 0.6);
          sparks(x, 0.6, -z, 12, 4, 0.3, 0.28, 0.3, 0.9, 1, SMOKE);
          break;
        }
        case 'finish':
          for (const side of [-2.4, 0, 2.4]) {
            const [x, z] = near(side, 3);
            fx.scatter(x, 1.6, z, 50, PARTY, { drift, speed: 3.5, up: 5, size: 0.17, life: 3, paper: true, wide: 2 });
          }
          break;
        default:
      }
    }
  }

  /** The moment an item goes off; what lasts is drawn by KartView.state and the trails. */
  #use(item, kx, kz, y, near) {
    const { fx, drift } = this;
    if (item === 'magnet') {
      for (const [i, size] of [3.6, 2.6, 1.7].entries()) fx.ring(kx, 0.1 + 0.25 * i, -kz, size, 0xff4f9a, drift, { life: 0.5 + 0.12 * i });
      fx.flash(kx, y, -kz, 2.2, 0xff4f9a, drift);
    } else if (item === 'shield') {
      fx.ring(kx, 0.08, -kz, 2.8, 0x4fe0ff, drift);
      fx.flash(kx, y, -kz, 2.6, 0x4fe0ff, drift);
      this.kart.pop = 0;
    } else if (item === 'rocket') {
      const [x, z] = near(0, 1.2);
      fx.flash(x, 0.6, z, 2.2, 0xffa040, drift);
      for (let i = 0; i < 14; i++) this.particles.emit(x, 0.5, z, (Math.random() - 0.5) * 3 + drift.x * 0.95, 0.8 * Math.random(), (Math.random() - 0.5) * 3 + drift.z * 0.95, 0.85, 0.85, 0.9, 0.3, 0.45, SMOKE);
      this.shake = Math.max(this.shake, 0.45);
    } else {
      fx.flash(kx, y, -kz, 2, 0xff9a1c, drift, 0.3);
      for (let i = 0; i < 24; i++) this.particles.emit(kx, 0.4, -kz, (Math.random() - 0.5) * 6 + drift.x * 0.92, 3 * Math.random(), (Math.random() - 0.5) * 6 + drift.z * 0.92, 1, 0.5, 0.1, 0.22, 0.4, FIRE);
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
    // From behind a kart is mostly white and grey: a rival's colour tints those parts too.
    const own = color === null ? KartView.rest : surfaceMaterial({ vertexColors: false, color });
    const rest = color === null ? KartView.rest : surfaceMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.12) });
    const rim = color === null ? rimMaterial(0xffe11f) : null;
    this.paints = color === null ? [KartView.rest] : [own, rest];
    for (const part of model.parts) {
      const pivot = new THREE.Group();
      pivot.position.copy(part.at);
      if (part.rest) pivot.add(new THREE.Mesh(part.rest, rest));
      if (part.paint) pivot.add(new THREE.Mesh(part.paint, own));
      if (rim) {
        const mesh = new THREE.Mesh(rimGeometry([part.rest, part.paint].filter(Boolean), 0.04), rim);
        mesh.renderOrder = 2.2;
        pivot.add(mesh);
      }
      this.body.add(pivot);
      if (part.name.startsWith('Wheel')) {
        pivot.rotation.order = 'YXZ';
        this.wheels.push(pivot);
        if (part.name[5] === 'F') this.front.push(pivot);
      } else if (part.name === 'Head') this.head = pivot;
      else if (part.name === 'SteeringWheel') this.wheel = pivot;
    }
    this.angle = 0;
    this.kick = 0; // 1 after a hit: the body squashes and springs back
    this.pop = 1; // 0 when the shield goes up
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
    this.shield = new THREE.Mesh(new THREE.SphereGeometry(1.25, 32, 20), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'varying vec3 n, e, o; void main() { o = position; vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalize(normalMatrix * normal); e = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: /* glsl */ `
        varying vec3 n, e, o; uniform float uTime;
        float hex(vec2 p) { p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5; p = abs(fract(p) - 0.5); return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0); }
        void main() {
          float f = max(0.0, 1.0 - abs(dot(normalize(n), normalize(e))));
          float cell = smoothstep(0.16, 0.02, hex(vec2(atan(o.z, o.x) * 2.6, o.y * 3.4)));
          float sweep = 0.5 + 0.5 * sin(o.y * 4.0 - uTime * 5.0);
          float k = 0.05 + f * f * 0.8 + cell * (0.08 + 0.2 * sweep);
          gl_FragColor = vec4(vec3(0.25, 0.85, 1.0) * k + vec3(0.35) * f * f * f, 0.12 * k);
        }`,
    }));
    this.shield.position.y = 0.45;
        this.shield.renderOrder = 6;
    this.shield.visible = false;
    this.root.add(this.shield);
    this.magnet = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 8, 40).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff4f9a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.magnet.visible = false;
    this.root.add(this.magnet);
  }

  place(node, y, yaw, roll, spin, dt, speed, steer, time, air) {
    this.root.position.set(node.x, y, -node.z);
    this.root.rotation.set(0, -(node.th + yaw) + spin, 0);
    const buzz = air ? 0 : 0.004 * Math.sin(time * 71) * Math.min(1, speed / 6);
    this.body.position.y = buzz;
    this.body.rotation.set(air ? -0.12 : 0, 0, roll);
    this.kick = Math.max(0, this.kick - 2.4 * dt);
    const squash = this.kick * Math.cos((1 - this.kick) * 11);
    this.body.scale.set(1 + 0.2 * squash, 1 - 0.32 * squash, 1 + 0.12 * squash);
    this.pop = Math.min(1, this.pop + 3.2 * dt);
    this.angle -= (speed * dt) / 0.22;
    const turn = Math.max(-0.45, Math.min(0.45, steer * 0.35 - yaw * 0.6));
    for (const w of this.wheels) w.rotation.x = this.angle;
    for (const w of this.front) w.rotation.y = -turn;
    if (this.head) this.head.rotation.y = -turn * 0.9;
    if (this.wheel) this.wheel.rotation.z = -turn * 1.6;
  }

  /** 1 = solid, 0 = gone */
  fade(opacity) {
    for (const m of this.paints) {
      if (m.transparent !== opacity < 1) {
        m.transparent = opacity < 1;
        m.needsUpdate = true;
      }
      m.opacity = opacity;
    }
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
    if (this.shield.visible) {
      const p = this.pop;
      const s = p < 1 ? 1 + 0.35 * Math.sin(p * Math.PI * 1.5) - (1 - p) ** 2 : 1; // springs open
      this.shield.scale.set(0.95 * s, 0.75 * s, 1.1 * s);
      this.shield.material.uniforms.uTime.value = time;
    }
    if (this.magnet.visible) {
      this.magnet.scale.setScalar(1.25 - ((time * 1.6) % 1) * 0.7);
      this.magnet.position.y = 0.3;
    }
  }
}
