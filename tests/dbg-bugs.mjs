import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { loadGLB } from './lib/glbdom.mjs';
import { makeGrassTextures } from '../src/world/textures.js';
import { Terrain } from '../src/world/terrain.js';
import { Character } from '../src/character/character.js';
import { Car } from '../src/vehicle/car.js';
import { PHYS_DT, TUNING } from '../src/character/controller.js';

await RAPIER.init();
const scene = new THREE.Scene();
const world = new RAPIER.World({ x: 0, y: -TUNING.gravity, z: 0 });
world.timestep = PHYS_DT;
const eventQueue = new RAPIER.EventQueue(true);
const textures = { grass: makeGrassTextures({ size: 32, anisotropy: 1 }) };
const terrain = new Terrain({ scene, world, RAPIER, anisotropy: 1, textures });

// ---------- 1) rodas: hardPoint é local ou mundo? ----------
const g0 = terrain.heightAt(20, 20);
const car = new Car({ scene, world, RAPIER, terrain, eventQueue, position: { x: 20, y: g0, z: 20 }, yaw: 0.7 });
for (let i = 0; i < 180; i++) { car.update(PHYS_DT, {}); world.step(eventQueue); }
car.syncVisual();
const bt = car.body.translation();
console.log('corpo', bt.x.toFixed(2), bt.y.toFixed(2), bt.z.toFixed(2));
for (const w of car.wheels) {
  const hard = car.vehicle.wheelHardPoint(w.index);
  const susp = car.vehicle.wheelSuspensionLength(w.index);
  const visWorld = w.visual.group.getWorldPosition(new THREE.Vector3());
  console.log(`roda ${w.index} front=${w.front}`,
    '| hardPoint', hard.x.toFixed(2), hard.y.toFixed(2), hard.z.toFixed(2),
    '| susp', susp.toFixed(2),
    '| visual (mundo)', visWorld.x.toFixed(2), visWorld.y.toFixed(2), visWorld.z.toFixed(2),
    '| dist do corpo', visWorld.distanceTo(new THREE.Vector3(bt.x, bt.y, bt.z)).toFixed(2));
}

// ---------- 2) caminhada: o pé vai para frente no balanço? ----------
const ch = new Character({
  avatar: await loadGLB('public/models/avatar.glb'),
  motion: await loadGLB('public/models/motion_source.glb'),
  scene,
});
const feet = new THREE.Vector3(0, 0, 0);
const base = { position: feet, yaw: 0, speed: 0, grounded: true, vy: 0, crouchAmount: 0, landingImpact: 0 };
ch.update(1 / 60, base);
const lf = ch.b.lFoot, rf = ch.b.rFoot;
const samp = [];
for (let i = 0; i < 60; i++) {
  ch.smoothedSpeed = 1.8;
  ch.phase = (i / 60);
  ch.update(1 / 60, { ...base, speed: 1.8 });
  ch.root.updateMatrixWorld(true);
  const l = lf.getWorldPosition(new THREE.Vector3());
  const r = rf.getWorldPosition(new THREE.Vector3());
  samp.push({ ph: +(i / 60).toFixed(3), lz: +l.z.toFixed(3), ly: +l.y.toFixed(3), rz: +r.z.toFixed(3), ry: +r.y.toFixed(3) });
}
const pick = (arr, key) => arr.map((s) => s[key]);
const lz = pick(samp, 'lz'), ly = pick(samp, 'ly');
console.log('\ncaminhada (yaw 0 = frente +Z):');
console.log(' pé esq z:', lz.filter((_, i) => i % 5 === 0).join(' '));
console.log(' pé esq y:', ly.filter((_, i) => i % 5 === 0).join(' '));
// em que fase o pé esquerdo está mais alto (balanço)?
let hi = 0, lo = 0;
for (let i = 1; i < 60; i++) { if (ly[i] > ly[hi]) hi = i; if (ly[i] < ly[lo]) lo = i; }
console.log(' pé esq: mais alto na fase', (hi / 60).toFixed(2), '(z=', lz[hi], ') | mais baixo na fase', (lo / 60).toFixed(2), '(z=', lz[lo], ')');
// durante o balanço o pé deve ir PARA FRENTE (+z), no apoio deve recuar
const vz = (i) => (lz[(i + 1) % 60] - lz[(i + 59) % 60]) * 30; // derivada (passo 1/60)
const swing = [];
for (let i = 0; i < 60; i++) {
  const h = ly[(i + 1) % 60];
  if (h > 0.12) swing.push({ ph: i / 60, vz: vz(i) });
}
const avgSwingVz = swing.reduce((a, s) => a + s.vz, 0) / Math.max(1, swing.length);
console.log(' balanço: amostras', swing.length, '| velocidade média em z durante o balanço', avgSwingVz.toFixed(2), '(positivo = pé indo para frente)');
const stance = [];
for (let i = 0; i < 60; i++) { const h = ly[(i + 1) % 60]; if (h < 0.08) stance.push(vz(i)); }
console.log(' apoio: amostras', stance.length, '| velocidade média em z no apoio', (stance.reduce((a, b) => a + b, 0) / Math.max(1, stance.length)).toFixed(2), '(deve ser negativa: pé preso no chão enquanto o corpo avança)');
