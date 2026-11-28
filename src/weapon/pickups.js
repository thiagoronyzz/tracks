// Pistolas espalhadas pelo chão do vale: cada uma deitada na terra, com um
// brilho metálico ocasional para ser encontrada, e coleta ao chegar perto.

import * as THREE from 'three';
import { makeRng } from '../core/math.js';
import { buildPistolDropped } from './pistolModel.js';

const GLINT_TEX_SIZE = 64;
const _v = new THREE.Vector3();

/** Brilho em cruz (reflexo do metal), gerado por pixel. */
function makeGlintTexture(size = GLINT_TEX_SIZE) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const cross = Math.exp(-((v * 34) ** 2)) + Math.exp(-((u * 34) ** 2));
      const core = Math.exp(-((u * u + v * v) * 90));
      const k = Math.min(1, cross * 0.75 + core);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 250 - (1 - k) * 30;
      data[i + 2] = 225 - (1 - k) * 60;
      data[i + 3] = k * 255;
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export class PistolPickups {
  constructor({ scene, terrain, count = 46, seed = 7331, center = { x: 0, z: 0 }, radius = 98, houses = [], firstAt = null }) {
    this.scene = scene;
    this.terrain = terrain;
    this.items = [];
    this.texGlint = makeGlintTexture();
    this.rng = makeRng(seed);
    this.model = buildPistolDropped();
    this.group = new THREE.Group();
    this.group.name = 'pistolas-caidas';
    scene.add(this.group);

    let tries = 0;
    while (this.items.length < count && tries < count * 40) {
      tries++;
      // a primeira pistola fica à vista, logo à frente de onde o jogador nasce
      const useFirst = firstAt && this.items.length === 0;
      const a = this.rng() * Math.PI * 2;
      const r = Math.sqrt(this.rng()) * radius;
      const x = useFirst ? firstAt.x : center.x + Math.cos(a) * r;
      const z = useFirst ? firstAt.z : center.z + Math.sin(a) * r;
      // evita o interior das casas
      let blocked = false;
      for (const h of houses) {
        if (Math.hypot(x - h.x, z - h.z) < (h.r || 7) + 1.2) { blocked = true; break; }
      }
      if (blocked) continue;
      // evita encostas muito íngremes
      const h0 = terrain.heightAt(x, z);
      const dx = terrain.heightAt(x + 1.2, z) - h0;
      const dz = terrain.heightAt(x, z + 1.2) - h0;
      if (Math.hypot(dx, dz) > 0.75) continue;

      const mesh = this.model.clone();
      mesh.material = this.model.material;
      mesh.rotation.set(Math.PI * 0.5, this.rng() * Math.PI * 2, 0, 'YXZ');
      // deitada de lado, com uma leve inclinação para acompanhar o terreno
      mesh.rotation.z = Math.PI * 0.5;
      mesh.rotation.y = this.rng() * Math.PI * 2;
      mesh.position.set(x, h0 + 0.035, z);
      this.group.add(mesh);

      const glint = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.texGlint, blending: THREE.AdditiveBlending, transparent: true,
        depthWrite: false, opacity: 0, color: 0xfff3d0,
      }));
      glint.scale.setScalar(0.34);
      glint.position.set(x, h0 + 0.1, z);
      this.group.add(glint);

      this.items.push({
        mesh, glint, x, z, y: h0 + 0.035, taken: false,
        phase: this.rng() * Math.PI * 2,
        _v: new THREE.Vector3(x, h0 + 0.2, z),
      });
    }
    this.count = this.items.length;
  }

  get remaining() {
    return this.items.filter((i) => !i.taken).length;
  }

  /** Pistola mais próxima ao alcance da mão. */
  nearest(pos, maxDist = 2.6) {
    let best = null;
    let bestD = maxDist;
    for (const it of this.items) {
      if (it.taken) continue;
      const d = Math.hypot(pos.x - it.x, pos.z - it.z);
      if (d < bestD) { bestD = d; best = it; }
    }
    return best ? { item: best, distance: bestD } : null;
  }

  take(item) {
    if (!item || item.taken) return false;
    item.taken = true;
    item.mesh.visible = false;
    item.glint.visible = false;
    return true;
  }

  update(dt, time, playerPos) {
    for (const it of this.items) {
      if (it.taken) continue;
      const d = Math.hypot(playerPos.x - it.x, playerPos.z - it.z);
      // brilho fraco e ocasional, mais forte de perto
      const pulse = Math.max(0, Math.sin(time * 1.7 + it.phase));
      const near = d < 26 ? 1 : Math.max(0, 1 - (d - 26) / 40);
      const k = Math.pow(pulse, 6) * near;
      it.glint.material.opacity = k * 0.85;
      it.glint.scale.setScalar(0.3 + k * 0.5);
      it.glint.position.y = it.y + 0.07 + k * 0.02;
    }
  }
}
