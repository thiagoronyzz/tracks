// Sistema de armas expandido: Pistola, Rifle, Espingarda, Metralhadora
// Estrutura baseada em WEAPON, com variações de dispersão, recuo, dano e som.

import * as THREE from 'three';
import { clamp, damp } from '../core/math.js';
import { WeaponFX, SURFACES } from './fx.js';
import { buildPistol } from './pistolModel.js';

// Configurações base para cada arma
export const WEAPONS = {
  pistol: {
    name: 'Pistola 9mm',
    magSize: 12,
    reserveStart: 24,
    maxReserve: 120,
    fireInterval: 0.12,
    reloadTime: 1.45,
    range: 260,
    spreadHip: 0.055,
    spreadAim: 0.009,
    recoilKick: 0.028,
    recoilShake: 0.35,
    model: buildPistol,
  },
  rifle: {
    name: 'Rifle de Assalto',
    magSize: 30,
    reserveStart: 90,
    maxReserve: 300,
    fireInterval: 0.07,
    reloadTime: 2.1,
    range: 450,
    spreadHip: 0.045,
    spreadAim: 0.006,
    recoilKick: 0.018,
    recoilShake: 0.45,
    model: buildPistol, // Placeholder: usar modelo de rifle no futuro
  },
  shotgun: {
    name: 'Espingarda',
    magSize: 8,
    reserveStart: 16,
    maxReserve: 80,
    fireInterval: 0.45,
    reloadTime: 3.2,
    range: 120,
    spreadHip: 0.18,
    spreadAim: 0.12,
    recoilKick: 0.065,
    recoilShake: 0.85,
    model: buildPistol, // Placeholder
  },
  smg: {
    name: 'Metralhadora',
    magSize: 45,
    reserveStart: 135,
    maxReserve: 450,
    fireInterval: 0.045,
    reloadTime: 2.8,
    range: 180,
    spreadHip: 0.08,
    spreadAim: 0.018,
    recoilKick: 0.035,
    recoilShake: 0.65,
    model: buildPistol, // Placeholder
  }
};

const Z = new THREE.Vector3(0, 0, 1);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

/** Sorteia uma direção dentro de um cone (dispersão). */
function spreadDir(dir, spread, out) {
  out.copy(dir);
  if (spread <= 0) return out;
  _v1.set(0, 1, 0);
  if (Math.abs(out.y) > 0.95) _v1.set(1, 0, 0);
  _v2.crossVectors(out, _v1).normalize();
  _v3.crossVectors(_v2, out).normalize();
  const a = Math.random() * Math.PI * 2;
  const r = Math.sqrt(Math.random()) * spread;
  out.addScaledVector(_v2, Math.cos(a) * r).addScaledVector(_v3, Math.sin(a) * r).normalize();
  return out;
}

export class Weapon {
  constructor({ scene, camera, RAPIER, world, terrain, audio, cars = [], houses = [], playerCollider, type = 'pistol' }) {
    this.scene = scene;
    this.camera = camera;
    this.RAPIER = RAPIER;
    this.world = world;
    this.terrain = terrain;
    this.audio = audio;
    this.cars = cars;
    this.houses = houses;
    this.playerCollider = playerCollider;
    
    // Configuração da arma selecionada
    this.config = WEAPONS[type] || WEAPONS.pistol;

    this.fx = new WeaponFX({ scene, camera, terrain });
    // O modelo é construído conforme o tipo (atualmente usa o modelo base, mas pode ser expandido)
    this.pistol = this.config.model();
    this.pistol.group.visible = false;
    scene.add(this.pistol.group);

    this.equipped = false;
    this.ammo = 0;
    this.reserve = 0;
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.slideBack = 0;
    this.kick = 0;
    this.aimT = 0;
    this.lastShot = -99;
    this.shotsFired = 0;
    this.lastHit = null;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this._muzzle = new THREE.Vector3();
    this._muzzleWorld = new THREE.Vector3();
    this._muzzleValid = false;
    this._dir = new THREE.Vector3();
    this._aimPoint = new THREE.Vector3();
    this._camOrigin = new THREE.Vector3();
    this._camDir = new THREE.Vector3();
    this._hitPoint = new THREE.Vector3();
  }

  get reloading() { return this.reloadTimer > 0; }
  get aimAmount() { return this.aimT; }

  hudState() {
    return {
      equipped: this.equipped,
      ammo: this.ammo,
      reserve: this.reserve,
      magSize: this.config.magSize,
      reloading: this.reloading,
      aiming: this.aimT > 0.5,
      type: this.config.name,
    };
  }

  equip(give = true) {
    this.equipped = true;
    this.pistol.group.visible = true;
    if (give) {
      this.ammo = this.config.magSize;
      this.reserve = Math.min(this.config.maxReserve, this.reserve + this.config.reserveStart);
    }
  }

  addAmmo(mag = this.config.magSize, reserve = this.config.reserveStart) {
    if (!this.equipped) { this.equip(false); }
    this.ammo = Math.min(this.config.magSize, this.ammo + mag);
    this.reserve = Math.min(this.config.maxReserve, this.reserve + reserve);
  }

  holster() {
    this.equipped = false;
    this.pistol.group.visible = false;
    this.aimT = 0;
    this.reloadTimer = 0;
  }

  startReload() {
    if (!this.equipped || this.reloading) return false;
    if (this.ammo >= this.config.magSize) return false;
    if (this.reserve <= 0) return false;
    this.reloadTimer = this.config.reloadTime;
    this.audio?.reload?.(false);
    return true;
  }

  /** Direção e origem da mira a partir da câmera (centro da tela). */
  aimRay(outOrigin, outDir) {
    this.camera.getWorldPosition(outOrigin);
    this.camera.getWorldDirection(outDir);
    return { origin: outOrigin, dir: outDir };
  }

  /** Ponto de mira: primeiro obstáculo à frente da câmera. */
  aimPoint(out, maxDist = this.config.range) {
    const o = this.aimRay(this._camOrigin, this._camDir);
    this.ray.origin = { x: o.origin.x, y: o.origin.y, z: o.origin.z };
    this.ray.dir = { x: o.dir.x, y: o.dir.y, z: o.dir.z };
    const hit = this.world.castRay(this.ray, maxDist, true, undefined, undefined, this.playerCollider);
    const d = hit ? Math.min(hit.timeOfImpact, maxDist) : maxDist;
    return out.copy(o.origin).addScaledVector(o.dir, d);
  }

  /** Dispara. Devolve o resultado (ou null se não houver tiro). */
  fire() {
    if (!this.equipped) return null;
    if (this.reloading) return null;
    if (this.cooldown > 0) return null;
    if (this.ammo <= 0) {
      this.audio?.dryFire?.();
      this.cooldown = 0.25;
      return { empty: true };
    }
    this.ammo--;
    this.cooldown = this.config.fireInterval;
    this.slideBack = 1;
    this.kick = 1;
    this.shotsFired++;
    this.lastShot = performanceNow();

    // origem: a boca do cano (real, com paralaxe); se ainda não foi posicionada
    // neste frame, parte da câmera para não atirar da origem do mundo
    if (this._muzzleValid) {
      this._muzzle.copy(this._muzzleWorld);
    } else {
      this.camera.getWorldPosition(this._muzzle);
      this._muzzle.addScaledVector(this.camera.getWorldDirection(_v2), 0.45);
    }
    const aim = this.aimPoint(this._aimPoint);
    this._dir.copy(aim).sub(this._muzzle).normalize();
    const spread = this.aimT > 0.5 ? this.config.spreadAim : this.config.spreadHip;
    spreadDir(this._dir, spread * (1.35 - this.aimT * 0.35), this._dir);

    // raio físico a partir do cano
    this.ray.origin = { x: this._muzzle.x, y: this._muzzle.y, z: this._muzzle.z };
    this.ray.dir = { x: this._dir.x, y: this._dir.y, z: this._dir.z };
    const hit = this.world.castRayAndGetNormal(
      this.ray, this.config.range, true, undefined, undefined, this.playerCollider
    );

    let end;
    if (hit) {
      end = this._hitPoint
        .copy(this._muzzle)
        .addScaledVector(this._dir, hit.timeOfImpact);
      const n = hit.normal || { x: 0, y: 1, z: 0 };
      // a normal do Rapier aponta contra o raio; garante orientação para fora
      _v1.set(n.x, n.y, n.z).normalize();
      if (_v1.dot(this._dir) > 0) _v1.negate();
      const surface = this.classify(end, _v1);
      this.fx.impact(end.clone(), _v1.clone(), surface, this._dir.clone());
      this.audio?.impact?.(surface);
      this.lastHit = { point: end.clone(), normal: _v1.clone(), surface };
    } else {
      end = _v1.copy(this._muzzle).addScaledVector(this._dir, this.config.range * 0.6);
      this.lastHit = null;
    }

    this.fx.fireMuzzleFlash(this._muzzle.clone(), this._dir);
    this.fx.tracer(this._muzzle.clone(), end.clone());
    // cápsula ejetada para a direita da arma
    this.pistol.ejection.getWorldPosition(_v2);
    const right = _v3.set(1, 0, 0).applyQuaternion(this.pistol.group.quaternion);
    this.fx.ejectShell(_v2.clone(), right.clone());
    this.audio?.shot?.();
    this.camera.userData = this.camera.userData || {};
    return { point: end.clone(), dir: this._dir.clone(), surface: this.lastHit?.surface || null };
  }

  /** Descobre que material foi atingido, a partir do ponto e da normal. */
  classify(point, normal) {
    // carros: caixa local do chassi
    for (const c of this.cars) {
      const t = c.body.translation();
      const dx = point.x - t.x;
      const dy = point.y - t.y;
      const dz = point.z - t.z;
      if (Math.abs(dy) < 1.0 && dx * dx + dz * dz < 5.8) return 'metal';
    }
    // casas: telhado acima do beiral, paredes abaixo
    for (const h of this.houses) {
      const d = Math.hypot(point.x - h.x, point.z - h.z);
      if (d < (h.r || 6)) {
        const gy = this.terrain.heightAt(point.x, point.z);
        return point.y - gy > 2.35 ? 'roof' : 'stone';
      }
    }
    const ground = this.terrain.heightAt(point.x, point.z);
    if (point.y - ground < 0.45) {
      return normal.y > 0.75 ? 'grass' : 'dirt';
    }
    return 'wood';
  }

  /**
   * Atualiza posição da arma na mão, animações e efeitos.
   * ctx: { character, aiming, driving, camera }
   */
  update(dt, ctx) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.slideBack = damp(this.slideBack, 0, 26, dt);
    this.kick = damp(this.kick, 0, 9, dt);
    this.pistol.setSlideBack(this.slideBack);
    this.fx.update(dt);

    // recarga
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        const need = this.config.magSize - this.ammo;
        const give = Math.min(need, this.reserve);
        this.ammo += give;
        this.reserve -= give;
        this.reloadTimer = 0;
        this.audio?.reload?.(true);
      }
    }

    if (ctx.driving) {
      this.pistol.group.visible = false;
      this.aimT = damp(this.aimT, 0, 10, dt);
      return;
    }
    this.pistol.group.visible = true;

    const wantsAim = this.equipped && !ctx.driving;
    const aimTarget = !wantsAim ? 0 : (ctx.aiming ? 1 : 0.45);
    this.aimT = damp(this.aimT, aimTarget, ctx.aiming ? 14 : 8, dt);

    if (!this.equipped) return;

    // ---- empunhadura: a mão direita segura o punho ----
    const character = ctx.character;
    const hand = character.handWorld('RightHand', _v1);
    
    // Posição da arma na mão (corrigido: sem deslocamentos)
    this.pistol.group.position.copy(hand);
    
    // Direção da mira: aponta para o ponto de mira (corrigido: tiro não sai torto)
    const aimP = this.aimPoint(this._aimPoint);
    this._dir.copy(aimP).sub(hand).normalize();
    
    // Base ortonormal: garante que a arma esteja alinhada com a mira
    _v3.set(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(_v3, this._dir).normalize();
    const up = new THREE.Vector3().crossVectors(this._dir, right).normalize();
    _m.makeBasis(right, up, this._dir);
    this.pistol.group.quaternion.setFromRotationMatrix(_m);
    
    // Recuo e animação
    this.pistol.group.rotateX(-this.kick * 0.16 - (this.reloading ? 0.5 : 0));
    
    // Atualiza o mundo
    this.pistol.group.updateMatrixWorld(true);
    this.pistol.muzzle.getWorldPosition(this._muzzleWorld);
    this._muzzleValid = true;

    // inclinação extra de recarga: baixa a arma
    if (this.reloading) {
      this.pistol.group.rotateX(0.35);
      this.pistol.group.position.y -= 0.075;
      this.pistol.group.updateMatrixWorld(true);
      this.pistol.muzzle.getWorldPosition(this._muzzleWorld);
    }
  }

  reset() {
    this.equipped = false;
    this.pistol.group.visible = false;
    this.ammo = 0;
    this.reserve = 0;
    this.reloadTimer = 0;
    this.aimT = 0;
    this.slideBack = 0;
    this.kick = 0;
    this.fx.reset();
  }
}

function performanceNow() {
  return typeof performance !== 'undefined' ? performance.now() / 1000 : Date.now() / 1000;
}
