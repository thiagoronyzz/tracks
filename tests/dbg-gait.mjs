import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import { loadGLB } from './lib/glbdom.mjs';
import { Character } from '../src/character/character.js';

const scene = new THREE.Scene();
const ch = new Character({
  avatar: await loadGLB('public/models/avatar.glb'),
  motion: await loadGLB('public/models/motion_source.glb'),
  scene,
});
const v = (b) => b.getWorldPosition(new THREE.Vector3());
const base = { position: new THREE.Vector3(), yaw: 0, speed: 1.8, grounded: true, vy: 0, crouchAmount: 0, landingImpact: 0 };
const rows = [];
for (let i = 0; i < 40; i++) {
  ch.smoothedSpeed = 1.8;
  ch.phase = i / 40;
  ch.update(1 / 60, base);
  ch.root.updateMatrixWorld(true);
  rows.push({
    ph: +(i / 40).toFixed(2),
    lFoot: +v(ch.b.lFoot).z.toFixed(3),
    rFoot: +v(ch.b.rFoot).z.toFixed(3),
    lHand: +v(ch.b.lForeArm).z.toFixed(3),
    rHand: +v(ch.b.rForeArm).z.toFixed(3),
    head: +v(ch.b.head).z.toFixed(3),
    hips: +v(ch.b.hips).z.toFixed(3),
    spineZ: +v(ch.b.spine2).z.toFixed(3),
  });
}
console.log('fase  péEsq  péDir  mãEsq  mãDir | cabeça  quadril  peito');
for (const r of rows.filter((_, i) => i % 4 === 0)) {
  console.log(String(r.ph).padEnd(5), String(r.lFoot).padStart(6), String(r.rFoot).padStart(6),
    String(r.lHand).padStart(6), String(r.rHand).padStart(6), '|', String(r.head).padStart(6),
    String(r.hips).padStart(7), String(r.spineZ).padStart(6));
}
const corr = (a, b) => {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * db);
};
const pick = (k) => rows.map((r) => r[k]);
console.log('\ncorrelação pé esq × mão esq:', corr(pick('lFoot'), pick('lHand')).toFixed(2), '(deve ser negativa: braço oposto à perna)');
console.log('correlação pé esq × pé dir:', corr(pick('lFoot'), pick('rFoot')).toFixed(2), '(deve ser negativa: pernas alternadas)');
const headAvg = pick('head').reduce((a, b) => a + b, 0) / rows.length;
const hipsAvg = pick('hips').reduce((a, b) => a + b, 0) / rows.length;
console.log('inclinação média: cabeça - quadril em z =', (headAvg - hipsAvg).toFixed(3), '(positivo = tronco à frente)');
