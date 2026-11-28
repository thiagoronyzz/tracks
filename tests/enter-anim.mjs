// Verifica a animação de entrar/sair do carro: trajetória, pose sentada e
// enquadramento. Gera /tmp/enter.png com 4 quadros da manobra.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { loadGLB } from './lib/glbdom.mjs';
import { collectSkinned, gridToPNG, renderView, updateSkin } from './lib/render.mjs';
import { makeGrassTextures } from '../src/world/textures.js';
import { Terrain } from '../src/world/terrain.js';
import { Character, SEAT } from '../src/character/character.js';
import { PlayerController, PHYS_DT, TUNING } from '../src/character/controller.js';
import { Car } from '../src/vehicle/car.js';
import { ENTER_TIME, EXIT_TIME, maneuverCamera, maneuverPose } from '../src/vehicle/maneuver.js';

await RAPIER.init();
const scene = new THREE.Scene();
const world = new RAPIER.World({ x: 0, y: -TUNING.gravity, z: 0 });
world.timestep = PHYS_DT;
const eventQueue = new RAPIER.EventQueue(true);
const textures = { grass: makeGrassTextures({ size: 32, anisotropy: 1 }) };
const terrain = new Terrain({ scene, world, RAPIER, anisotropy: 1, textures });
const character = new Character({
  avatar: await loadGLB('public/models/avatar.glb'),
  motion: await loadGLB('public/models/motion_source.glb'),
  scene,
});
const controller = new PlayerController({ RAPIER, world, terrain, spawn: { x: 0, z: -2 } });
const c = new Car({
  scene, world, RAPIER, terrain, eventQueue,
  position: { x: 6, y: terrain.heightAt(6, 0), z: 0 }, yaw: 0.4, name: 'teste',
});

const carQuat = new THREE.Quaternion();
const carEuler = new THREE.Euler(0, 0, 0, 'YXZ');
function carYawOf(car) {
  const r = car.body.rotation();
  carQuat.set(r.x, r.y, r.z, r.w);
  return carEuler.setFromQuaternion(carQuat, 'YXZ').y;
}
const up = new THREE.Vector3();
function seatRootOf(car, out = new THREE.Vector3()) {
  car.seatPosition(out);
  const r = car.body.rotation();
  carQuat.set(r.x, r.y, r.z, r.w);
  up.set(0, 1, 0).applyQuaternion(carQuat);
  out.addScaledVector(up, -(character.measure.hipY - SEAT.hipDrop) - 0.02);
  return out;
}

const seat = seatRootOf(c);
const door = c.exitPosition();
const carYaw = carYawOf(c);
const from = { x: door.x + 1.9, y: terrain.heightAt(door.x + 1.9, door.z + 1.6), z: door.z + 1.6, yaw: Math.PI };
console.log('assento (root)', seat.toArray().map((v) => +v.toFixed(2)), '| porta', door.toArray().map((v) => +v.toFixed(2)));
console.log('carYaw', carYaw.toFixed(2), '| quadril no assento?', (seat.y + character.measure.hipY - SEAT.hipDrop).toFixed(2), 'vs assento', (seat.y + character.measure.hipY - SEAT.hipDrop).toFixed(2));

const ctx = { from, door, seat, carYaw, heightAt: (x, z) => terrain.heightAt(x, z) };
const items = collectSkinned(scene);
const dt = 1 / 60;
const views = [];
let worstClip = Infinity;
let worstT = 0;

function step(kind, T, dur) {
  const pose = maneuverPose(kind, T, ctx);
  character.update(dt, {
    position: new THREE.Vector3(pose.x, pose.y, pose.z),
    yaw: pose.yaw, speed: pose.speed, grounded: true, vy: 0,
    crouchAmount: pose.crouch, seated: pose.seated, terrain,
    cameraYaw: pose.yaw + 0.4, cameraPitch: 0.1, turnLean: 0,
  });
  updateSkin(scene);
  // o corpo não pode afundar no chão
  const feet = pose.y - terrain.heightAt(pose.x, pose.z);
  if (feet < worstClip && pose.seated < 0.5) { worstClip = feet; worstT = T; }
  return pose;
}

// percorre a manobra inteira
const enterSamples = [];
for (let T = 0; T <= 1.0001; T += 1 / 120) {
  const pose = step('enter', T, ENTER_TIME);
  enterSamples.push({ T, ...pose });
}
const last = enterSamples[enterSamples.length - 1];
const first = enterSamples[0];
console.log('\nENTRAR');
console.log(' início  ', [first.x, first.y, first.z].map((v) => +v.toFixed(2)), 'yaw', first.yaw.toFixed(2), '| devia ser', [from.x, from.y, from.z].map((v) => +v.toFixed(2)));
console.log(' fim     ', [last.x, last.y, last.z].map((v) => +v.toFixed(2)), 'yaw', last.yaw.toFixed(2), '| devia ser', seat.toArray().map((v) => +v.toFixed(2)), carYaw.toFixed(2));
console.log(' sentado no fim?', last.seated.toFixed(2), '| agachado no meio?', Math.max(...enterSamples.map((s) => s.crouch)).toFixed(2));
console.log(' passo médio máximo', Math.max(...enterSamples.map((s) => s.speed)).toFixed(2), 'm/s');
const maxStep = enterSamples.reduce((mx, s, i) => {
  if (!i) return mx;
  const p = enterSamples[i - 1];
  return Math.max(mx, Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z));
}, 0);
console.log(' maior salto por quadro', maxStep.toFixed(3), 'm (suave se < 0.08)');
console.log(' afundou no chão antes de sentar?', worstClip < -0.05 ? `SIM (${worstClip.toFixed(2)} m em T=${worstT.toFixed(2)})` : `não (mínimo ${worstClip.toFixed(3)} m)`);

// quadros da animação (passo a passo, para as camadas amortecidas evoluírem)
{
  const marks = [0.12, 0.45, 0.72, 1.0];
  let mi = 0;
  const n = Math.round(ENTER_TIME / dt);
  for (let i = 0; i <= n; i++) {
    const T = i / n;
    const pose = step('enter', T, ENTER_TIME);
    if (mi < marks.length && T >= marks[mi]) {
      const p = new THREE.Vector3(pose.x, pose.y + 1.0, pose.z);
      const cv = renderView(items, {
        scene, w: 360, h: 460,
        camPos: [p.x + 3.4, p.y + 1.1, p.z + 3.0], target: [p.x, p.y - 0.1, p.z], fov: 0.75,
      });
      views.push({ cv, label: `T=${marks[mi]}` });
      const head = character.b.head.getWorldPosition(new THREE.Vector3());
      const bodyT = c.body.translation();
      console.log(` quadro T=${T.toFixed(2)} yaw=${pose.yaw.toFixed(2)} sentado=${pose.seated.toFixed(2)}`
        + ` | root y=${pose.y.toFixed(2)} chão=${terrain.heightAt(pose.x, pose.z).toFixed(2)}`
        + ` | cabeça=${head.y.toFixed(2)} | carro y=${bodyT.y.toFixed(2)}`);
      mi++;
    }
  }
}

// pose sentada de lado, mais perto
{
  for (let i = 0; i < 40; i++) step('enter', 1, ENTER_TIME); // assentar de vez
  const pose = step('enter', 1, ENTER_TIME);
  const p = new THREE.Vector3(pose.x, pose.y, pose.z);
  const cv = renderView(items, {
    scene, w: 380, h: 420,
    camPos: [p.x + 2.1, p.y + 1.25, p.z + 0.2], target: [p.x, p.y + 0.75, p.z], fov: 0.7,
  });
  views.push({ cv, label: 'sentado (lado)' });
  console.log(' cabeça sentada y', character.b.head.getWorldPosition(new THREE.Vector3()).y.toFixed(2), '| teto do carro', (terrain.heightAt(6, 0) + 1.44).toFixed(2));
}

// SAIR: volta ao chão e longe do carro
const goTo = { from: seat, door, seat, carYaw, heightAt: ctx.heightAt };
const exitSamples = [];
for (let T = 0; T <= 1.0001; T += 1 / 60) exitSamples.push({ T, ...maneuverPose('exit', T, goTo) });
const e0 = exitSamples[0];
const e1 = exitSamples[exitSamples.length - 1];
console.log('\nSAIR');
console.log(' início  ', [e0.x, e0.y, e0.z].map((v) => +v.toFixed(2)), 'sentado', e0.seated.toFixed(2));
console.log(' fim     ', [e1.x, e1.y, e1.z].map((v) => +v.toFixed(2)), 'sentado', e1.seated.toFixed(2), '| chão', terrain.heightAt(e1.x, e1.z).toFixed(2));
console.log(' distância do assento no fim', Math.hypot(e1.x - seat.x, e1.z - seat.z).toFixed(2), 'm');

// câmera da transição
const c0 = maneuverCamera('enter', 0, { height: 1.42, shoulder: 0.42, distance: 4, fov: 62 }, { height: 1.12, shoulder: 0, distance: 7.4, fov: 66 });
const c1 = maneuverCamera('enter', 1, { height: 1.42, shoulder: 0.42, distance: 4, fov: 62 }, { height: 1.12, shoulder: 0, distance: 7.4, fov: 66 });
console.log('\ncâmera T=0', JSON.stringify(c0), '\ncâmera T=1', JSON.stringify(c1));

import { gridToPNG as _grid } from './lib/render.mjs';
_grid(views.map((v) => v.cv), '/tmp/enter.png');
console.log('\nescrito /tmp/enter.png | quadros:', views.map((v) => v.label).join(' | '));
