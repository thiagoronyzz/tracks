import { installCanvasStub } from './lib/canvas-stub.mjs';
installCanvasStub();
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { makeGrassTextures, makeRoofTexture, makeWoodTexture, makePlasterTexture, makeStoneTexture, makeBarkTexture } from '../src/world/textures.js';
import { Terrain } from '../src/world/terrain.js';
import { Village } from '../src/world/houses.js';
import { PistolPickups } from '../src/weapon/pickups.js';
await RAPIER.init();
const scene = new THREE.Scene();
const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
const textures = { grass: makeGrassTextures({ size: 16, anisotropy: 1 }), roof: makeRoofTexture(), wood: makeWoodTexture(), plaster: makePlasterTexture(), stone: makeStoneTexture(), bark: makeBarkTexture() };
const terrain = new Terrain({ scene, world, RAPIER, anisotropy: 1, textures });
const village = new Village({ scene, world, RAPIER, terrain, textures, count: 13, anisotropy: 1 });
const t0 = Date.now();
const p = new PistolPickups({ scene, terrain, count: 48, radius: 96, center: { x: 0, z: 0 }, houses: village.houses, firstAt: { x: 0.6, z: 2.6 } });
console.log('pistolas', p.count, 'em', Date.now() - t0, 'ms');
const f = p.items[0];
console.log('primeira em', f.x.toFixed(2), f.z.toFixed(2), '| distância do spawn (0,-2):', Math.hypot(f.x - 0, f.z + 2).toFixed(2), 'm');
const ds = p.items.map((i) => Math.hypot(i.x, i.z + 2)).sort((a, b) => a - b);
console.log('mais próximas do spawn:', ds.slice(0, 5).map((d) => d.toFixed(1)).join(', '), 'm');
// nenhuma dentro de casa?
const inside = p.items.filter((i) => village.houses.some((h) => Math.hypot(i.x - h.x, i.z - h.z) < h.r));
console.log('dentro de casas:', inside.length);
// prompt a 2,6 m
const near = p.nearest({ x: f.x + 1.0, z: f.z + 1.0 }, 2.6);
console.log('coleta detectada a 1,41 m?', !!near);
