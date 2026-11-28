import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { loadGLB } from './lib/glbdom.mjs';
import { renderView, gridToPNG } from './lib/render.mjs';
import { makeGrassTextures } from '../src/world/textures.js';
import { Terrain } from '../src/world/terrain.js';
import { Character } from '../src/character/character.js';
import { PlayerController, PHYS_DT, TUNING } from '../src/character/controller.js';

await RAPIER.init();
const scene = new THREE.Scene();
const world = new RAPIER.World({ x: 0, y: -TUNING.gravity, z: 0 });
world.timestep = PHYS_DT;
const textures = { grass: makeGrassTextures({ size: 32, anisotropy: 1 }) };
const terrain = new Terrain({ scene, world, RAPIER, anisotropy: 1, textures });
const controller = new PlayerController({ RAPIER, world, terrain, spawn: { x: 0, z: -2 } });
const ch = new Character({
  avatar: await loadGLB('public/models/avatar.glb'),
  motion: await loadGLB('public/models/motion_source.glb'),
  scene,
});
const items = [];
scene.traverse((o) => {
  if (!o.isMesh || o.isSkinnedMesh) return;
  const g = o.geometry;
  items.push({ mesh: o, geo: g, pos: g.attributes.position, index: g.index ? g.index.array : null, color: [0.42, 0.5, 0.3], skinned: false });
});
const charItems = [];
ch.root.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry;
  charItems.push({ mesh: o, geo: g, pos: g.attributes.position, index: g.index ? g.index.array : null, color: [0.86, 0.72, 0.58], skinned: !!o.isSkinnedMesh });
});

// anda para +Z (câmera olhando para +Z) por 3 s, amostrando 6 quadros
const input = { moveX: 0, moveZ: 1, run: false, crouch: false, jumpPressed: false, jumpHeld: false, cameraYaw: 0 };
const cvs = [];
let shot = 0;
const N = 6;
for (let i = 0; i < 3 * 120; i++) {
  controller.step(PHYS_DT, input);
  world.step();
  if (i % 12 === 0 && shot < N) {
    const feet = new THREE.Vector3(
      controller.position.x,
      controller.position.y - controller.halfHeight - controller.radius,
      controller.position.z
    );
    ch.update(1 / 60, {
      position: feet, yaw: controller.yaw, speed: controller.speed, grounded: controller.grounded,
      vy: controller.velocity.y, crouchAmount: 0, landingImpact: 0, terrain,
      groundNormal: controller.groundNormal, cameraYaw: 0, cameraPitch: 0,
    });
    ch.root.updateMatrixWorld(true);
    ch.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.update(); });
    const all = [...charItems];
    const camPos = [feet.x + 4.2, feet.y + 1.5, feet.z];
    cvs.push(renderView(all, { scene, w: 300, h: 400, camPos, target: [feet.x, feet.y + 0.95, feet.z], fov: 0.72 }));
    shot++;
  }
}
// grade com os 6 quadros de perfil
gridToPNG(cvs, '/tmp/walk-side.png', ['t0', 't1', 't2', 't3', 't4', 't5']);
console.log('ok, quadros', cvs.length, '| deslocamento final', controller.position.z.toFixed(2), '| yaw', controller.yaw.toFixed(2));
