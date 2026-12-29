// Who is who: name tags above the karts, and the glowing ring under the player's own.

import * as THREE from 'three';

const FONT = '"TTK Display", system-ui, sans-serif';

/** The font must be there before a tag is painted. */
export const tagFont = (text) => document.fonts.load(`60px ${FONT}`, text).catch(() => {});

/** A label with a pointer below it. `height` in metres is that of the label without the pointer. */
export class Tag {
  constructor(text, color, { rim = '#1b1240', big = false } = {}) {
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    g.font = `64px ${FONT}`;
    const w = Math.ceil(g.measureText(text).width) + 64;
    c.width = w;
    c.height = 144;
    g.font = `64px ${FONT}`;
    g.lineJoin = 'round';
    g.lineWidth = 12;
    g.beginPath();
    g.roundRect(8, 8, w - 16, 88, 30);
    g.moveTo(w / 2 - 24, 94);
    g.lineTo(w / 2, 130);
    g.lineTo(w / 2 + 24, 94);
    g.strokeStyle = rim;
    g.stroke();
    g.fillStyle = color;
    g.fill();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.strokeStyle = '#1b1240';
    g.lineWidth = 13;
    g.strokeText(text, w / 2, 56);
    g.fillStyle = '#fff';
    g.fillText(text, w / 2, 56);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, depthTest: !big, toneMapped: false }));
    this.sprite.center.set(0.5, 0);
    this.sprite.renderOrder = big ? 9 : 5;
    this.sprite.frustumCulled = false;
    this.shape = w / 144;
  }

  place(x, y, z, height, opacity = 1) {
    this.sprite.visible = opacity > 0.02;
    this.sprite.position.set(x, y, z);
    this.sprite.scale.set(height * this.shape, height, 1);
    this.sprite.material.opacity = opacity;
  }
}

/** Ring on the road below the player's kart. */
export function groundRing() {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(0xffd21f) } },
    vertexShader: 'varying vec2 v; void main() { v = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 v; uniform float uTime; uniform vec3 uColor;
      void main() {
        float r = length(v); if (r > 1.0) discard;
        float a = atan(v.y, v.x) / 6.28318; float beat = 0.85 + 0.15 * sin(uTime * 6.0);
        float ring = smoothstep(0.76, 0.80, r) * smoothstep(0.95, 0.91, r);
        float dash = smoothstep(0.12, 0.2, abs(fract(a * 10.0 + uTime * 0.35) - 0.5) * 2.0 - 0.1);
        float fill = 0.3 * smoothstep(0.25, 0.8, r) * step(r, 0.8);
        gl_FragColor = vec4(uColor, max(ring * (0.35 + 0.65 * dash), fill) * beat);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = 1.7;
  mesh.frustumCulled = false;
  return mesh;
}

/** Bright paint for the rim. Its depth is pushed back, so only the outline around the whole kart shows. */
export function rimMaterial(color) {
  const material = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, transparent: true, depthWrite: false, toneMapped: false });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vec4 behind = projectionMatrix * (mvPosition - vec4(0.0, 0.0, 1.9, 0.0));
      gl_Position.z = behind.z / behind.w * gl_Position.w;`);
  };
  return material;
}

/** The same shape a little larger, seen from inside: a bright rim around the model. */
export function rimGeometry(parts, width) {
  const total = parts.reduce((s, g) => s + g.attributes.position.count, 0);
  const at = new Float32Array(total * 3);
  let o = 0;
  const sums = new Map(); // corner → sum of the normals that meet there
  const key = (g, i) => `${Math.round(g.attributes.position.getX(i) * 500)},${Math.round(g.attributes.position.getY(i) * 500)},${Math.round(g.attributes.position.getZ(i) * 500)}`;
  for (const g of parts) {
    for (let i = 0; i < g.attributes.position.count; i++) {
      const k = key(g, i);
      let n = sums.get(k);
      if (!n) sums.set(k, (n = new THREE.Vector3()));
      n.x += g.attributes.normal.getX(i);
      n.y += g.attributes.normal.getY(i);
      n.z += g.attributes.normal.getZ(i);
    }
  }
  for (const n of sums.values()) n.normalize();
  for (const g of parts) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++, o += 3) {
      const n = sums.get(key(g, i));
      at[o] = p.getX(i) + n.x * width;
      at[o + 1] = p.getY(i) + n.y * width;
      at[o + 2] = p.getZ(i) + n.z * width;
    }
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3));
}
