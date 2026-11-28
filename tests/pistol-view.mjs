// Renderiza a pistola em três vistas para conferir o modelo.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import { renderView, gridToPNG } from './lib/render.mjs';
import { buildPistol } from '../src/weapon/pistolModel.js';

const scene = new THREE.Scene();
const p = buildPistol();
p.group.position.set(0, 0, 0);
scene.add(p.group);
scene.updateMatrixWorld(true);

const items = [];
scene.traverse((o) => {
  if (!o.isMesh) return;
  const c = o.material.color || new THREE.Color(1, 0, 1);
  const tint = c.clone().convertLinearToSRGB();
  items.push({
    mesh: o, geo: o.geometry, pos: o.geometry.attributes.position,
    index: o.geometry.index ? o.geometry.index.array : null,
    color: [tint.r, tint.g, tint.b], skinned: false,
  });
});
console.log('malhas', items.length, '| triângulos', items.reduce((a, i) => a + (i.index ? i.index.length : i.pos.count) / 3, 0));
const box = new THREE.Box3().setFromObject(p.group);
console.log('tamanho (cm)', box.getSize(new THREE.Vector3()).toArray().map((v) => +(v * 100).toFixed(1)));

const views = [
  { name: 'lado esquerdo', camPos: [-0.62, 0.02, 0.04], target: [0, 0.0, 0.02], fov: 0.42 },
  { name: '3/4', camPos: [-0.46, 0.26, 0.42], target: [0, 0.0, 0.02], fov: 0.5 },
  { name: 'lado direito', camPos: [0.62, 0.0, 0.03], target: [0, 0.0, 0.02], fov: 0.42 },
  { name: 'frente', camPos: [0.03, 0.07, 0.55], target: [0, 0.02, 0.02], fov: 0.32 },
  { name: 'de cima', camPos: [0.0, 0.62, 0.03], target: [0, 0.0, 0.02], fov: 0.42 },
];
const cvs = [];
for (const v of views) {
  cvs.push(renderView(items, { scene, w: 340, h: 300, camPos: v.camPos, target: v.target, fov: v.fov }));
  console.log('ok', v.name);
}
gridToPNG(cvs, '/tmp/pistol.png');
console.log('escrito /tmp/pistol.png');
