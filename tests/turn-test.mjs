// Confere a virada: ao pedir qualquer direção, o personagem encara e anda nela.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import RAPIER from '@dimforge/rapier3d-compat';
import { Terrain } from '../src/world/terrain.js';
import { makeGrassTextures } from '../src/world/textures.js';
import { PlayerController, PHYS_DT, TUNING } from '../src/character/controller.js';
import { angleDiff } from '../src/core/math.js';

await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: -TUNING.gravity, z: 0 });
world.timestep = PHYS_DT;
const terrain = new Terrain({ scene: { add() {} }, world, RAPIER, anisotropy: 1, textures: { grass: makeGrassTextures({ size: 16, anisotropy: 1 }) } });
const c = new PlayerController({ RAPIER, world, terrain, spawn: { x: 0, z: 0 } });

const dirs = [
  [0, 1, 'frente (W)'], [0, -1, 'trás (S)'], [1, 0, 'direita (D)'], [-1, 0, 'esquerda (A)'],
  [0.7, 0.7, 'diagonal'], [-1, -1, 'diagonal oposta'],
];
for (const [mx, mz, label] of dirs) {
  c.respawn(0, 0);
  c.yaw = 0;
  for (let i = 0; i < 6; i++) world.step();
  for (let i = 0; i < 40; i++) {
    c.step(PHYS_DT, { moveX: mx, moveZ: mz, run: false, crouch: false, jumpPressed: false, jumpHeld: false, cameraYaw: 0 });
    world.step();
  }
  const wantYaw = Math.atan2(mx, mz);
  const err = Math.abs(angleDiff(c.yaw, wantYaw)) * 180 / Math.PI;
  // direção real do deslocamento
  const fwd = { x: Math.sin(c.yaw), z: Math.cos(c.yaw) };
  const dot = fwd.x * Math.sin(wantYaw) + fwd.z * Math.cos(wantYaw);
  console.log(`${label.padEnd(18)} yaw ${c.yaw.toFixed(2)} (quer ${wantYaw.toFixed(2)}) erro ${err.toFixed(1)}°`
    + ` | encarando? ${dot > 0.98 ? 'SIM' : 'não ' + dot.toFixed(2)} | velocidade ${c.speed.toFixed(2)} m/s`);
}
