// Simula a pistola: coleta no chão, tiro em terra/carro/parede, furos de bala,
// partículas, cápsulas, munição e recarga. Sem GPU.
import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { loadGLB } from './lib/glbdom.mjs';
import { makeGrassTextures, makeRoofTexture, makeWoodTexture, makePlasterTexture, makeStoneTexture, makeBarkTexture } from '../src/world/textures.js';
import { Terrain } from '../src/world/terrain.js';
import { Village } from '../src/world/houses.js';
import { Character } from '../src/character/character.js';
import { PlayerController, PHYS_DT, TUNING } from '../src/character/controller.js';
import { ThirdPersonCamera } from '../src/camera/thirdPerson.js';
import { Car } from '../src/vehicle/car.js';
import { Weapon, WEAPONS } from '../src/weapon/weapon.js';
import { PistolPickups } from '../src/weapon/pickups.js';

await RAPIER.init();
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.05, 3000);
const world = new RAPIER.World({ x: 0, y: -TUNING.gravity, z: 0 });
world.timestep = PHYS_DT;
const eventQueue = new RAPIER.EventQueue(true);
const textures = {
  grass: makeGrassTextures({ size: 32, anisotropy: 1 }),
  roof: makeRoofTexture(), wood: makeWoodTexture(), plaster: makePlasterTexture(),
  stone: makeStoneTexture(), bark: makeBarkTexture(),
};
const terrain = new Terrain({ scene, world, RAPIER, anisotropy: 1, textures });
const village = new Village({ scene, world, RAPIER, terrain, textures, count: 5, anisotropy: 1 });
const character = new Character({
  avatar: await loadGLB('public/models/avatar.glb'),
  motion: await loadGLB('public/models/motion_source.glb'),
  scene,
});
const controller = new PlayerController({ RAPIER, world, terrain, spawn: { x: 0, z: -2 } });
const cam = new ThirdPersonCamera({ camera, world, RAPIER, terrain, playerCollider: controller.collider });
const car = new Car({
  scene, world, RAPIER, terrain, eventQueue,
  position: { x: 5, y: terrain.heightAt(5, 6), z: 6 }, yaw: 0.2, name: 'alvo',
});

// áudio espião
const audioCalls = [];
const audio = new Proxy({}, {
  get: (_, k) => (...args) => { audioCalls.push([k, ...args]); },
});

const weapon = new Weapon({
  scene, camera, RAPIER, world, terrain, audio, cars: [car],
  houses: village.houses, playerCollider: controller.collider,
});
const pickups = new PistolPickups({ scene, terrain, count: 10, radius: 22, houses: village.houses });
console.log('pistolas no campo:', pickups.count, '| primeiras posições:',
  pickups.items.slice(0, 3).map((i) => [i.x.toFixed(1), i.z.toFixed(1)].join(',')).join(' | '));

// ---------------------------------------------------------------------------
const dt = 1 / 60;
let time = 0;
const feet = new THREE.Vector3();
function step(n = 1, opts = {}) {
  for (let i = 0; i < n; i++) {
    time += dt;
    controller.step(dt, {
      moveX: 0, moveZ: 0, run: false, crouch: false,
      jumpPressed: false, jumpHeld: false, cameraYaw: 0,
    });
    world.step(eventQueue);
    car.syncVisual();
    feet.copy(controller.position);
    feet.y -= controller.halfHeight + controller.radius;
    character.update(dt, {
      position: feet, yaw: controller.yaw, speed: 0, grounded: true, vy: 0,
      crouchAmount: 0, terrain, groundNormal: controller.groundNormal,
      aim: opts.aim ?? 0, aimPitch: cam.aimPitch, cameraYaw: cam.yaw, cameraPitch: cam.pitch,
    });
    weapon.update(dt, { character, aiming: opts.aiming ?? false, driving: false, camera });
    pickups.update(dt, time, controller.position);
  }
}

/** Coloca a câmera olhando para um alvo a partir de um ponto. */
function aimCameraAt(target, dist = 3.4, side = 0.5) {
  const t = new THREE.Vector3(target.x, target.y, target.z);
  camera.position.set(t.x - Math.sin(0.0) * 0 + side, t.y + 1.15, t.z - dist);
  camera.lookAt(t);
  camera.updateMatrixWorld(true);
}

// ---- 1) coleta ------------------------------------------------------------
console.log('\n== coleta ==');
const pk = pickups.items[0];
controller.respawn(pk.x + 0.8, pk.z + 0.6);
step(30);
const near = pickups.nearest(controller.position, 2.6);
console.log('mais próxima a', near ? near.distance.toFixed(2) + ' m' : 'nenhuma');
const before = pickups.remaining;
pickups.take(near.item);
weapon.equip(true);
console.log('restantes', before, '->', pickups.remaining, '| equipada:', weapon.equipped, '| munição', weapon.ammo, '+', weapon.reserve);

// ---- 2) tiro no chão ------------------------------------------------------
console.log('\n== tiro no chão ==');
const groundTarget = new THREE.Vector3(controller.position.x + 1, terrain.heightAt(controller.position.x + 1, controller.position.z + 7), controller.position.z + 7);
aimCameraAt(groundTarget, 3.0, 0.3);
step(20, { aim: 0.45 });
const ammoBefore = weapon.ammo;
const shot = weapon.fire();
console.log('tiro:', shot ? `ponto ${shot.point.toArray().map((v) => +v.toFixed(2))} superfície ${shot.surface}` : 'nada');
console.log('munição', ammoBefore, '->', weapon.ammo, '| furos', weapon.fx.decalCount);
console.log('chamadas de áudio:', audioCalls.map((c) => c[0]).join(', '));

// confere o furo de bala
const d0 = weapon.fx.decalData[0];
const distToHit = d0 ? d0.point.distanceTo(shot.point) : -1;
console.log('furo a', distToHit.toFixed(3), 'm do ponto de impacto (esperado < 0.02)');
const activePuffs = weapon.fx.particles.filter((p) => p.type === 'puff' && p.life > 0).length;
const activeChips = weapon.fx.particles.filter((p) => p.type === 'chip' && p.life > 0).length;
const activeShells = weapon.fx.shells.filter((s) => s.life > 0).length;
console.log('poeira', activePuffs, '| estilhaços', activeChips, '| cápsulas', activeShells);
console.log('clarão visível?', weapon.fx.flash.visible, '| luz', weapon.fx.flashLight.intensity.toFixed(0));

// a cápsula cai no chão
step(120);
const shell = weapon.fx.shells.find((s) => s.life > 0);
if (shell) {
  const gh = terrain.heightAt(shell.mesh.position.x, shell.mesh.position.z);
  console.log('cápsula no chão?', (shell.mesh.position.y - gh).toFixed(3), 'm acima do solo | parada:', shell.rest);
}

// ---- 3) tiro no carro -----------------------------------------------------
console.log('\n== tiro no carro ==');
const t = car.body.translation();
aimCameraAt({ x: t.x, y: t.y + 0.2, z: t.z }, 3.6, 0.2);
step(8, { aim: 1 });
weapon.cooldown = 0;
const sCar = weapon.fire();
console.log('superfície:', sCar?.surface, '| furos', weapon.fx.decalCount);
const metalShots = audioCalls.filter((c) => c[0] === 'impact').map((c) => c[1]);
console.log('sons de impacto:', metalShots.join(', '));
const sparks = weapon.fx.particles.filter((p) => p.type === 'spark' && p.life > 0).length;
console.log('faíscas no metal:', sparks);

// ---- 4) tiro na parede da casa -------------------------------------------
console.log('\n== tiro na casa ==');
const house = village.houses.find((h) => Math.hypot(h.x, h.z) < 130) || village.houses[0];
console.log('casa em', house.x.toFixed(1), house.z.toFixed(1), 'raio', house.r.toFixed(1));
const hgx = house.x + house.r + 3.2;
const hgz = house.z + 0.4;
controller.respawn(hgx, hgz);
controller.yaw = Math.atan2(house.x - hgx, house.z - hgz);
step(20, { aim: 1 });
const ux = Math.cos(controller.yaw);
const uz = Math.sin(controller.yaw);
camera.position.set(hgx - Math.sin(controller.yaw) * 2.6, feet.y + 1.65, hgz - Math.cos(controller.yaw) * 2.6);
camera.lookAt(house.x, terrain.heightAt(house.x, house.z) + 1.45, house.z);
camera.updateMatrixWorld(true);
step(4, { aim: 1 });
weapon.cooldown = 0;
const sHouse = weapon.fire();
console.log('superfície:', sHouse?.surface, '| ponto',
  sHouse ? sHouse.point.toArray().map((v) => +v.toFixed(2)) : '-',
  '| distância à casa', sHouse ? Math.hypot(sHouse.point.x - house.x, sHouse.point.z - house.z).toFixed(2) : '-');

// ---- 5) munição e recarga -------------------------------------------------
console.log('\n== munição ==');
let guard = 0;
while (weapon.ammo > 0 && guard++ < 40) { weapon.cooldown = 0; weapon.fire(); step(2, { aim: 1 }); }
console.log('carregador vazio:', weapon.ammo, '| furos totais', weapon.fx.decalCount);
console.log('recarregando automaticamente?', weapon.startReload(), '->', weapon.reloading);
step(Math.round(WEAPONS.pistol.reloadTime / dt) + 6, { aim: 0.6 });
console.log('depois da recarga: munição', weapon.ammo, '+', weapon.reserve, '| recarregando', weapon.reloading);
console.log('recarga sem reserva bloqueada:', (() => { weapon.reserve = 0; weapon.ammo = 3; return weapon.startReload(); })());

// ---- 6) empunhadura -------------------------------------------------------
console.log('\n== empunhadura ==');
weapon.reserve = 30;
weapon.ammo = 12;
step(40, { aim: 1, aiming: true });
const hand = character.handWorld('RightHand');
const gunPos = weapon.pistol.group.position;
console.log('mão', hand.toArray().map((v) => +v.toFixed(3)), '| arma', gunPos.toArray().map((v) => +v.toFixed(3)),
  '| distância', hand.distanceTo(gunPos).toFixed(3), 'm');
const muzzle = weapon.pistol.muzzle.getWorldPosition(new THREE.Vector3());
const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(weapon.pistol.group.quaternion);
const aim = weapon.aimPoint(new THREE.Vector3());
const wantDir = aim.clone().sub(muzzle).normalize();
console.log('boca do cano', muzzle.toArray().map((v) => +v.toFixed(2)), '| direção do cano vs mira (graus)',
  (Math.acos(Math.min(1, fwd.dot(wantDir))) * 180 / Math.PI).toFixed(1));
console.log('ferrolho volta?', (() => { weapon.cooldown = 0; weapon.fire(); return weapon.slideBack.toFixed(2); })());
step(20, { aim: 1, aiming: true });
console.log('ferrolho depois de 0,33 s:', weapon.slideBack.toFixed(2));

// ---- 7) limite de furos (reuso circular) ----------------------------------
console.log('\n== limite de furos ==');
const decalsBefore = weapon.fx.decalCount;
for (let i = 0; i < 260; i++) {
  weapon.cooldown = 0;
  weapon.ammo = 12;
  weapon.fire();
  weapon.fx.update(0.02);
}
console.log('furos antes', decalsBefore, '| depois de 260 tiros', weapon.fx.decalCount,
  '| instâncias', weapon.fx.decals.count, '| (limite', weapon.fx.maxDecals + ')');
console.log('memória de furos guardada:', weapon.fx.decalData.filter(Boolean).length);

// ---- 8) limites -----------------------------------------------------------
console.log('\n== limites ==');
const stats = weapon.fx.stats;
console.log('disparos', stats.shots, '| furos pedidos', stats.decals, '| instâncias no mesh', weapon.fx.decals.count,
  '| limite', weapon.fx.maxDecals);
console.log('NaN em algo?', [gunPos.x, gunPos.y, gunPos.z, muzzle.x, muzzle.y, muzzle.z].some(Number.isNaN) ? 'SIM' : 'não');
