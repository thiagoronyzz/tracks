// Confere a pose de mira: as mãos devem chegar na empunhadura da pistola.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import { loadGLB } from './lib/glbdom.mjs';
import { collectSkinned, gridToPNG, renderView, updateSkin } from './lib/render.mjs';
import { AIM_GRIP, Character } from '../src/character/character.js';

const scene = new THREE.Scene();
const t0 = Date.now();
const ch = new Character({ avatar: await loadGLB('public/models/avatar.glb'), motion: await loadGLB('public/models/motion_source.glb'), scene });
console.log('calibração levou', Date.now() - t0, 'ms');
for (const side of ['right', 'left']) {
  const a = ch.aimPose[side];
  console.log(side.padEnd(6), `ombro ${a.pitch.toFixed(0)}° incl ${a.roll.toFixed(0)}° cotovelo ${a.elbow.toFixed(0)}° | erro ${(a.error * 100).toFixed(1)} cm`);
}

const items = collectSkinned(scene);
const dt = 1 / 60;
const base = { position: new THREE.Vector3(0, 0, 0), yaw: 0, speed: 0, grounded: true, vy: 0, crouchAmount: 0, cameraYaw: 0, cameraPitch: 0 };
function run(sec, extra = {}) { for (let i = 0; i < Math.round(sec / dt); i++) ch.update(dt, { ...base, ...extra }); updateSkin(scene); }

run(0.6, { aim: 1 });
const rh = ch.handWorld('RightHand');
const lh = ch.handWorld('LeftHand');
console.log('mão direita', rh.toArray().map(v => +v.toFixed(3)), '| alvo', AIM_GRIP.right.toArray());
console.log('mão esquerda', lh.toArray().map(v => +v.toFixed(3)), '| alvo', AIM_GRIP.left.toArray());

const views = [];
function shot(camPos, target, w = 340, h = 460) {
  views.push(renderView(items, { scene, w, h, camPos, target, fov: 0.8 }));
}
shot([2.6, 1.5, 2.2], [0, 1.25, 0.15]);
shot([2.8, 1.35, 0.1], [0, 1.25, 0.1]);
shot([-0.2, 1.55, -3.2], [0, 1.25, 0.2]);
// apontando para cima
run(0.5, { aim: 1, aimPitch: 0.5 });
shot([2.6, 1.5, 2.2], [0, 1.25, 0.15]);
gridToPNG(views, '/tmp/aim.png');
console.log('escrito /tmp/aim.png');
