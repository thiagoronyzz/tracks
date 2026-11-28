// Renderiza o personagem segurando a pistola (pose de mira) para conferir a
// empunhadura e o alinhamento do cano.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { loadGLB } from './lib/glbdom.mjs';
import { collectSkinned, gridToPNG, renderView, updateSkin } from './lib/render.mjs';
import { makeGrassTextures } from '../src/world/textures.js';
import { Terrain } from '../src/world/terrain.js';
import { Character } from '../src/character/character.js';
import { Weapon } from '../src/weapon/weapon.js';

await RAPIER.init();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 800);
const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
world.timestep = 1 / 120;
const terrain = new Terrain({
  scene: new THREE.Scene(), world, RAPIER, anisotropy: 1,
  textures: { grass: makeGrassTextures({ size: 16, anisotropy: 1 }) },
});
const character = new Character({
  avatar: await loadGLB('public/models/avatar.glb'),
  motion: await loadGLB('public/models/motion_source.glb'),
  scene,
});
const weapon = new Weapon({ scene, camera, RAPIER, world, terrain, audio: {}, cars: [], houses: [] });
weapon.equip(true);

const dt = 1 / 60;
const ctx = {
  position: new THREE.Vector3(0, 0, 0), yaw: 0, speed: 0, grounded: true, vy: 0,
  crouchAmount: 0, terrain, groundNormal: new THREE.Vector3(0, 1, 0),
  aim: 1, aimPitch: 0, cameraYaw: 0, cameraPitch: 0,
};
for (let i = 0; i < 60; i++) {
  // câmera atrás e acima do ombro, como no jogo
  camera.position.set(0.45, 1.5, -2.6);
  camera.lookAt(0, 1.3, 6);
  camera.updateMatrixWorld(true);
  character.update(dt, ctx);
  weapon.update(dt, { character, aiming: true, driving: false, camera });
}
updateSkin(scene);
const hand = character.handWorld('RightHand');
const muzzle = weapon.pistol.muzzle.getWorldPosition(new THREE.Vector3());
console.log('mão', hand.toArray().map((v) => +v.toFixed(3)));
console.log('boca do cano', muzzle.toArray().map((v) => +v.toFixed(3)), '| distância da mão', hand.distanceTo(muzzle).toFixed(3));

const items = collectSkinned(scene);
// junta as peças da pistola
weapon.pistol.group.updateMatrixWorld(true);
weapon.pistol.group.traverse((o) => {
  if (!o.isMesh) return;
  const c = o.material.color || new THREE.Color(1, 1, 1);
  const t = c.clone().convertLinearToSRGB();
  items.push({
    mesh: o, geo: o.geometry, pos: o.geometry.attributes.position,
    index: o.geometry.index ? o.geometry.index.array : null,
    color: [t.r, t.g, t.b], skinned: false,
  });
});
console.log('malhas', items.length);

const views = [
  { camPos: [1.9, 1.45, 1.5], target: [0, 1.25, 0.3], fov: 0.62 },   // 3/4 frente
  { camPos: [2.4, 1.35, -0.2], target: [0, 1.25, 0.25], fov: 0.62 },  // lado
  { camPos: [0.45, 1.5, -2.2], target: [0, 1.3, 4], fov: 0.8 },       // câmera do jogo
  { camPos: [0.3, 1.62, 1.05], target: [0, 1.3, 0.5], fov: 0.55 },    // detalhe da empunhadura
];
const cvs = views.map((v) => renderView(items, { scene, w: 380, h: 420, ...v }));
gridToPNG(cvs, '/tmp/gun-in-hand.png');
console.log('escrito /tmp/gun-in-hand.png');
