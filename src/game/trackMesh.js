// The visible race track: a translucent strip over the real road, red-and-white kerbs along its
// edges, and a low light fence that shows where the road goes even far away. One mesh, one draw.

import * as THREE from 'three';
import { ZONE_BEND } from './race.js';

const MAX_ROWS = 130;
// Cross-section, left to right. e: edge (0 = left, 1 = right, 0.5 = centre), du/y in metres,
// part: 0 road, 1 kerb, 2 fence.
const PROFILE = [
  { e: 0, du: -0.02, y: 0.5, part: 2 }, { e: 0, du: 0.0, y: 0.08, part: 2 },
  { e: 0, du: -0.06, y: 0.0, part: 1 }, { e: 0, du: 0.02, y: 0.1, part: 1 }, { e: 0, du: 0.16, y: 0.08, part: 1 }, { e: 0, du: 0.36, y: 0.012, part: 1 },
  { e: 0, du: 0.36, y: 0.012, part: 0 }, { e: 0.5, du: 0, y: 0.012, part: 0 }, { e: 1, du: -0.36, y: 0.012, part: 0 },
  { e: 1, du: -0.36, y: 0.012, part: 1 }, { e: 1, du: -0.16, y: 0.08, part: 1 }, { e: 1, du: -0.02, y: 0.1, part: 1 }, { e: 1, du: 0.06, y: 0.0, part: 1 },
  { e: 1, du: 0.0, y: 0.08, part: 2 }, { e: 1, du: 0.02, y: 0.5, part: 2 },
];
const COLS = PROFILE.length;

const VERTEX = /* glsl */ `
  attribute vec4 aRoad; // s, u, bend, sure
  attribute vec3 aPart; // part, height 0..1, side −1/0/1
  varying vec4 vRoad;
  varying vec3 vPart;
  varying float vDist;
  void main() {
    vRoad = aRoad;
    vPart = aPart;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    vDist = -p.z;
    gl_Position = projectionMatrix * p;
  }`;

const FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec4 vRoad;
  varying vec3 vPart;
  varying float vDist;
  uniform float uTime, uLight, uBoost, uStart, uFinish;
  // Smooth stripes that do not flicker far away.
  float band(float x, float w) {
    float f = fwidth(x) * 1.2 + 1e-4;
    float d = abs(fract(x) - 0.5);
    return 1.0 - smoothstep(w - f, w + f, d);
  }
  void main() {
    float s = vRoad.x, u = vRoad.y, bend = vRoad.z, sure = vRoad.w;
    float turn = smoothstep(${(ZONE_BEND * 0.75).toFixed(5)}, ${(ZONE_BEND * 1.15).toFixed(5)}, abs(bend));
    float dir = sign(bend);
    float far = 1.0 - smoothstep(75.0, 125.0, vDist);
    float near = smoothstep(1.2, 3.0, vDist);
    float fade = far * near * smoothstep(0.0, 0.45, sure);
    vec3 cool = vec3(0.16, 0.78, 1.0);
    vec3 warm = mix(vec3(1.0, 0.55, 0.08), vec3(1.0, 0.18, 0.62), 0.5 + 0.5 * sin(s * 0.12 - uTime * 2.0));
    vec3 tint = mix(cool, warm, turn);
    vec3 col;
    float a;
    if (vPart.x < 0.5) {
      // Road: a light veil plus arrows along the driving line.
      col = mix(vec3(0.03, 0.06, 0.13), tint, 0.18 + 0.25 * turn);
      a = 0.17 + 0.10 * turn;
      float arrow = s / 7.0 - abs(u) * 0.16;
      float inArrow = band(arrow, 0.055) * (1.0 - smoothstep(0.75, 0.95, abs(u)));
      float fine = 1.0 - smoothstep(35.0, 70.0, vDist);
      col = mix(col, tint * 1.15, inArrow);
      a = mix(a, 0.38 + 0.3 * uBoost, inArrow * fine);
      // Start and finish: chequered strip.
      for (int i = 0; i < 2; i++) {
        float line = i == 0 ? uStart : uFinish;
        float d = s - line;
        if (d > 0.0 && d < 2.4) {
          float c = mod(floor(d / 0.6) + floor((u + 60.0) / 0.6), 2.0);
          col = vec3(c * 0.95);
          a = 0.85;
        }
      }
      // Soft shadow next to the kerb.
      a += 0.12 * smoothstep(0.7, 1.0, vPart.y);
    } else if (vPart.x < 1.5) {
      float stripe = band(s / 2.4, 0.25);
      vec3 red = mix(vec3(0.86, 0.08, 0.10), vec3(1.0, 0.45, 0.02), turn);
      col = mix(vec3(0.96), red, stripe) * (0.62 + 0.45 * vPart.y);
      col *= mix(0.5, 1.0, clamp(uLight, 0.0, 1.0));
      a = 0.95;
    } else {
      // Fence: a glow that thins out upwards; in bends arrows run along it.
      float h = vPart.y;
      col = tint * 1.1;
      a = (0.62 - 0.55 * h) * mix(0.75, 1.0, turn);
      float run = s / 3.0 - uTime * 2.2;
      float chev = band(run - abs(h - 0.5) * 0.55, 0.17);
      float outer = -dir * vPart.z > 0.0 ? 1.0 : 0.0;
      a += turn * outer * chev * 0.55;
      col = mix(col, vec3(1.0, 0.95, 0.8), turn * outer * chev * 0.6);
    }
    a *= fade;
    if (a < 0.004) discard;
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

export class TrackMesh {
  constructor() {
    const n = MAX_ROWS * COLS;
    this.geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.road = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const part = new Float32Array(n * 3);
    for (let r = 0; r < MAX_ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const p = PROFILE[c];
        const o = (r * COLS + c) * 3;
        part[o] = p.part;
        part[o + 1] = p.part === 0 ? (p.e === 0.5 ? 0 : 1) : p.part === 1 ? p.y / 0.1 : p.y > 0.3 ? 1 : 0;
        part[o + 2] = p.e * 2 - 1;
      }
    }
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('aRoad', this.road);
    this.geometry.setAttribute('aPart', new THREE.BufferAttribute(part, 3));
    const index = [];
    for (let r = 0; r < MAX_ROWS - 1; r++) {
      for (let c = 0; c < COLS - 1; c++) {
        if (PROFILE[c].part !== PROFILE[c + 1].part) continue;
        const a = r * COLS + c;
        index.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS);
      }
    }
    this.quads = index.length / (MAX_ROWS - 1);
    this.geometry.setIndex(index);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uLight: { value: 1 }, uBoost: { value: 0 }, uStart: { value: -1e6 }, uFinish: { value: -1e6 } },
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.node = {};
  }

  /**
   * Writes the course around the camera into the buffers. World positions are kept relative to the
   * first row (large coordinates would jitter in 32-bit floats).
   */
  update(course, sFrom) {
    const { position, road, node } = this;
    const rows = Math.min(MAX_ROWS, Math.floor((course.end - sFrom) / course.step));
    if (rows < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    course.at(sFrom, 0, node);
    const ox = node.x;
    const oz = node.z;
    this.mesh.position.set(ox, 0, -oz);
    const P = position.array;
    const R = road.array;
    let v = 0;
    // Rows sit on the course's own nodes, so the strip does not crawl while driving.
    const s0 = Math.ceil(sFrom / course.step) * course.step;
    for (let r = 0; r < rows; r++) {
      const s = s0 + r * course.step;
      course.at(s, 0, node);
      const cos = Math.cos(node.th);
      const sin = Math.sin(node.th);
      for (let c = 0; c < COLS; c++, v++) {
        const p = PROFILE[c];
        const u = (p.e === 0 ? -node.left : p.e === 1 ? node.right : 0) + p.du;
        P[v * 3] = node.x - ox + u * cos;
        P[v * 3 + 1] = p.y;
        P[v * 3 + 2] = -(node.z - oz - u * sin);
        R[v * 4] = s;
        R[v * 4 + 1] = u;
        R[v * 4 + 2] = node.k;
        R[v * 4 + 3] = node.sure;
      }
    }
    position.needsUpdate = true;
    road.needsUpdate = true;
    this.geometry.setDrawRange(0, (rows - 1) * this.quads);
  }
}
