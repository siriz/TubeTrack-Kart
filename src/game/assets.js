// Loads the game's GLB models (built by tools/blender/build_assets.py; other GLB files under the same
// names work too). Colours and surface properties are baked into the vertices, so all coins together
// are a single draw and a kart, whose wheels, head and steering wheel stay movable, takes nine.
// A model that fails to load gets a simple stand-in.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const ITEM_FILES = {
  coin: 'coin', gem: 'gem', box: 'item_box', cone: 'cone', barrier: 'barrier', barrel: 'barrel', pad: 'boost_pad', ramp: 'ramp', rocket: 'rocket',
};
const STAND_IN = {
  coin: () => new THREE.CylinderGeometry(0.28, 0.28, 0.06, 24).rotateX(Math.PI / 2),
  gem: () => new THREE.OctahedronGeometry(0.3),
  box: () => new THREE.BoxGeometry(0.62, 0.62, 0.62),
  cone: () => new THREE.ConeGeometry(0.2, 0.68, 20).translate(0, 0.34, 0),
  barrier: () => new THREE.BoxGeometry(1.5, 0.8, 0.12).translate(0, 0.4, 0),
  barrel: () => new THREE.CylinderGeometry(0.28, 0.32, 0.95, 24).translate(0, 0.48, 0),
  pad: () => new THREE.BoxGeometry(1.7, 0.04, 2.2),
  ramp: () => new THREE.BoxGeometry(2.1, 0.3, 2.2).translate(0, 0.15, 0),
  rocket: () => new THREE.ConeGeometry(0.15, 0.8, 16).rotateX(-Math.PI / 2),
};
const STAND_IN_COLOR = { coin: 0xffc21a, gem: 0xc04bff, box: 0x37a2ff, cone: 0xff5a14, barrier: 0xe8202c, barrel: 0xff6a10, pad: 0x35c8ff, ramp: 0x2432a8, rocket: 0xff2f4b };

const MOVING = /^(Wheel(FL|FR|RL|RR)|Head|SteeringWheel)$/;
const PAINT = /Body|Helmet/; // materials that take the colour of a kart

export async function loadModels(baseUrl = import.meta.env.BASE_URL) {
  const loader = new GLTFLoader();
  const load = (file) => loader.loadAsync(`${baseUrl}models/${file}.glb`).then((g) => g.scene);
  const items = {};
  const jobs = Object.entries(ITEM_FILES).map(async ([kind, file]) => {
    try {
      items[kind] = merge(meshesOf(await load(file)).map((m) => baked(m, m.matrixWorld)));
    } catch (error) {
      console.warn(`[assets] ${file}.glb not loaded, using a stand-in`, error);
      items[kind] = paint(STAND_IN[kind](), new THREE.Color(STAND_IN_COLOR[kind]), 0.2, 0.4, 0.1);
    }
  });
  let kart;
  jobs.push(load('kart').then((scene) => { kart = prepareKart(scene); }, (error) => {
    console.warn('[assets] kart.glb not loaded, using a stand-in', error);
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.5, 1.7).translate(0, 0.35, 0), new THREE.MeshStandardMaterial({ color: 0xff2f4b, name: 'Body' }));
    kart = prepareKart(new THREE.Group().add(m));
  }));
  await Promise.all(jobs);
  return { kart, items };
}

/** Material that takes colour, glow, roughness and metalness from the vertices. */
export function surfaceMaterial(options = {}) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSurface;\nvarying vec3 vSurface;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurface = aSurface;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurface;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurface.y;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurface.z;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vSurface.x;');
  };
  return material;
}

/**
 * Kart scene → { parts: [{ name, at: Vector3, rest, paint }] }: one entry for the fixed body (name '')
 * and one per moving part, geometry relative to the part's own pivot. `paint` holds the surfaces in
 * the kart's colour.
 */
function prepareKart(scene) {
  scene.updateMatrixWorld(true);
  const parts = [{ name: '', node: scene, meshes: [] }];
  const collect = (node, part) => {
    for (const child of node.children) {
      let target = part;
      if (MOVING.test(child.name)) parts.push((target = { name: child.name, node: child, meshes: [] }));
      if (child.isMesh) target.meshes.push(child);
      collect(child, target);
    }
  };
  collect(scene, parts[0]);
  return {
    parts: parts.map(({ name, node, meshes }) => {
      const at = new THREE.Vector3().setFromMatrixPosition(node.matrixWorld);
      const toPivot = new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z);
      const pick = (painted) => {
        const list = meshes.filter((m) => PAINT.test(m.material.name) === painted);
        return list.length ? merge(list.map((m) => baked(m, toPivot.clone().multiply(m.matrixWorld)))) : null;
      };
      return { name, at, rest: pick(false), paint: pick(true) };
    }),
  };
}

function meshesOf(root) {
  root.updateMatrixWorld(true);
  const list = [];
  root.traverse((node) => { if (node.isMesh) list.push(node); });
  if (!list.length) throw new Error('empty model');
  return list;
}

function baked(mesh, matrix) {
  const mat = mesh.material;
  const glow = mat.emissive ? Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b) * (mat.emissiveIntensity ?? 1) : 0;
  return paint(mesh.geometry.clone().applyMatrix4(matrix), mat.color ?? new THREE.Color(1, 1, 1), Math.min(2, glow), mat.roughness ?? 0.5, mat.metalness ?? 0);
}

function paint(geometry, color, glow, roughness, metalness) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  const surface = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    color.toArray(colors, i * 3);
    surface[i * 3] = glow;
    surface[i * 3 + 1] = roughness;
    surface[i * 3 + 2] = metalness;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.setAttribute('aSurface', new THREE.BufferAttribute(surface, 3));
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color', 'aSurface'].includes(name)) g.deleteAttribute(name);
  return g;
}

function merge(parts) {
  const out = new THREE.BufferGeometry();
  const total = parts.reduce((s, p) => s + p.attributes.position.count, 0);
  for (const name of ['position', 'normal', 'color', 'aSurface']) {
    const data = new Float32Array(total * 3);
    let o = 0;
    for (const p of parts) {
      data.set(p.attributes[name].array, o);
      o += p.attributes[name].array.length;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, 3));
  }
  for (const p of parts) p.dispose();
  return out;
}
