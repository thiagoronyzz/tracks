// Efeitos do tiro: clarão e fumaça na boca do cano, traçante, furos de bala
// com borda chamuscada, poeira/estilhaços/faíscas por tipo de superfície e
// cápsulas de latão ejetadas. Tudo em pools limitados para não pesar no FPS.

import * as THREE from 'three';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Textura RGBA gerada pixel a pixel (sem canvas: funciona em qualquer lugar). */
function dataTexture(size, fn) {
  const data = new Uint8Array(size * size * 4);
  const px = [0, 0, 0, 0];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      px[0] = px[1] = px[2] = px[3] = 0;
      fn((x + 0.5) / size, (y + 0.5) / size, px);
      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, px[0] * 255)) | 0;
      data[i + 1] = Math.max(0, Math.min(255, px[1] * 255)) | 0;
      data[i + 2] = Math.max(0, Math.min(255, px[2] * 255)) | 0;
      data[i + 3] = Math.max(0, Math.min(255, px[3] * 255)) | 0;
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

const smooth = (v) => (v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v));
const gauss = (d, w) => Math.exp(-(d / w) * (d / w));

/** Clarão do disparo: núcleo branco, auréola alaranjada e 9 raios. */
export function makeFlashTexture(size = 256) {
  const rays = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + (i % 2) * 0.22;
    rays.push({ a, len: 0.42 + 0.36 * Math.abs(Math.sin(i * 2.7 + 1.3)), w: 0.035 + 0.02 * Math.abs(Math.cos(i * 1.9)) });
  }
  return dataTexture(size, (u, v, out) => {
    const dx = u - 0.5;
    const dy = v - 0.5;
    const r = Math.hypot(dx, dy) * 2;
    const ang = Math.atan2(dy, dx);
    let rayI = 0;
    for (const ray of rays) {
      let d = Math.abs(((ang - ray.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      if (d > Math.PI / 2) continue;
      const along = r * Math.cos(d) * 0.5;
      const perp = r * Math.sin(d) * 0.5;
      if (along < 0 || along > ray.len) continue;
      const k = gauss(perp, ray.w * (1 - along / ray.len * 0.55)) * (1 - along / ray.len);
      rayI = Math.max(rayI, k);
    }
    const core = gauss(r, 0.15);
    const halo = gauss(r, 0.42) * 0.55;
    const warm = Math.min(1, halo + rayI * 0.95);
    const white = core;
    const rr = white + warm * 1.0;
    const gg = white * 0.97 + warm * 0.62;
    const bb = white * 0.88 + warm * 0.16;
    out[0] = Math.min(1, rr);
    out[1] = Math.min(1, gg);
    out[2] = Math.min(1, bb);
    out[3] = Math.max(core, warm * 0.9);
  });
}

/** Furo de bala: buraco preto, borda rasgada e fuligem em volta. */
export function makeHoleTexture(size = 256) {
  const noise = (a) => (Math.sin(a * 11.3 + 1.7) * 0.5 + Math.sin(a * 27.9 + 0.4) * 0.3 + Math.sin(a * 63.1) * 0.2);
  return dataTexture(size, (u, v, out) => {
    const dx = u - 0.5;
    const dy = v - 0.5;
    const r = Math.hypot(dx, dy) * 2;
    const ang = Math.atan2(dy, dx);
    const rimR = 0.16 + noise(ang) * 0.035;
    let a = 0;
    let cr = 0;
    let cg = 0;
    let cb = 0;
    if (r < rimR) {
      // interior do buraco: preto com leve borda metálica clara
      const edge = smooth((r - rimR * 0.62) / (rimR * 0.38));
      a = 1;
      cr = 0.02 + edge * 0.13;
      cg = 0.02 + edge * 0.12;
      cb = 0.02 + edge * 0.10;
    } else {
      // fuligem/poeira em volta
      const t = (r - rimR) / (0.55 - rimR);
      a = Math.pow(1 - smooth(t), 2) * 0.62;
      cr = 0.10 + 0.16 * t;
      cg = 0.09 + 0.14 * t;
      cb = 0.08 + 0.11 * t;
      // grãos de poeira
      const g = Math.sin(u * 219.7 + v * 141.3) * Math.sin(v * 311.1 - u * 97.7);
      if (g > 0.55) { a += 0.18 * (1 - t); }
    }
    out[0] = cr;
    out[1] = cg;
    out[2] = cb;
    out[3] = Math.min(1, a);
  });
}

/** Nuvem suave (fumaça de cano, poeira de impacto). */
export function makePuffTexture(size = 128) {
  return dataTexture(size, (u, v, out) => {
    const dx = u - 0.5;
    const dy = v - 0.5;
    const r = Math.hypot(dx, dy) * 2;
    const a = gauss(r, 0.45) * (0.85 + 0.15 * Math.sin(u * 21.3 + v * 17.9));
    out[0] = 0.94;
    out[1] = 0.94;
    out[2] = 0.92;
    out[3] = Math.min(1, a);
  });
}

/** Faísca: ponto alongado, quente. */
export function makeSparkTexture(size = 64) {
  return dataTexture(size, (u, v, out) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const body = gauss(dy, 0.16) * gauss(dx, 0.55);
    const core = gauss(Math.hypot(dx, dy), 0.2);
    const k = Math.min(1, body * 1.2 + core);
    out[0] = k;
    out[1] = k * 0.86 + core * 0.14;
    out[2] = k * 0.42;
    out[3] = k;
  });
}

// ---------------------------------------------------------------------------
// Parâmetros por superfície: cor da poeira, faíscas, estilhaços.
// ---------------------------------------------------------------------------
export const SURFACES = {
  dirt: { dust: 0xb0a189, spark: 0, chips: 6, chipColor: 0x6d604e, puffs: 5, sound: 'dirt' },
  grass: { dust: 0x9aa070, spark: 0, chips: 7, chipColor: 0x4f5a32, puffs: 4, sound: 'dirt' },
  wood: { dust: 0xc2a273, spark: 0, chips: 10, chipColor: 0x8a6a3e, puffs: 3, sound: 'wood' },
  stone: { dust: 0xcfcac0, spark: 4, chips: 9, chipColor: 0xb8b2a6, puffs: 6, sound: 'stone' },
  roof: { dust: 0xb5684a, spark: 2, chips: 8, chipColor: 0x8d4a33, puffs: 4, sound: 'stone' },
  metal: { dust: 0x9fa4a8, spark: 18, chips: 2, chipColor: 0x5b6066, puffs: 2, sound: 'metal' },
  glass: { dust: 0xdce8ee, spark: 8, chips: 12, chipColor: 0xa9c6d2, puffs: 2, sound: 'stone' },
  foliage: { dust: 0x7f8f52, spark: 0, chips: 8, chipColor: 0x46562c, puffs: 3, sound: 'dirt' },
};

export class WeaponFX {
  constructor({ scene, camera, terrain, maxDecals = 220 }) {
    this.scene = scene;
    this.camera = camera;
    this.terrain = terrain;
    this.time = 0;
    this.stats = { shots: 0, decals: 0, particles: 0, shells: 0 };

    this.texFlash = makeFlashTexture();
    this.texHole = makeHoleTexture();
    this.texPuff = makePuffTexture();
    this.texSpark = makeSparkTexture();

    // ---- clarão do disparo ----
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.texFlash, blending: THREE.AdditiveBlending, depthWrite: false,
      transparent: true, opacity: 1, color: 0xffffff, sizeAttenuation: true,
    }));
    this.flash.visible = false;
    this.flash.scale.setScalar(0.5);
    scene.add(this.flash);

    // cone curto de gás incandescente saindo do cano
    const coneGeo = new THREE.ConeGeometry(0.045, 0.22, 10, 1, true);
    coneGeo.rotateX(Math.PI / 2);
    coneGeo.translate(0, 0, 0.11);
    this.flashCone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({
      color: 0xffcf8a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    this.flashCone.visible = false;
    scene.add(this.flashCone);

    this.flashLight = new THREE.PointLight(0xffd9a0, 0, 18, 2);
    this.flashLight.visible = false;
    scene.add(this.flashLight);

    // fumaça que sobe da boca do cano depois do tiro
    this.muzzleSmoke = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.texPuff, transparent: true, depthWrite: false,
        color: 0xdad6cf, opacity: 0,
      }));
      s.visible = false;
      scene.add(s);
      this.muzzleSmoke.push({ sprite: s, life: 0, max: 1, vel: new THREE.Vector3(), size: 0.2 });
    }

    // ---- furos de bala (instanciados) ----
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalMat = new THREE.MeshStandardMaterial({
      map: this.texHole, transparent: true, alphaTest: 0.28, roughness: 0.95,
      metalness: 0.05, depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide,
    });
    this.decals = new THREE.InstancedMesh(decalGeo, this.decalMat, maxDecals);
    this.decals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.decals.frustumCulled = false;
    this.decals.count = 0;
    this.decals.receiveShadow = true;
    this.decals.name = 'furos-de-bala';
    scene.add(this.decals);
    this.maxDecals = maxDecals;
    this.decalCount = 0;
    this.decalCursor = 0;
    this.decalData = [];

    // ---- faíscas / poeira / estilhaços em pool ----
    this.particles = [];
    const puffMat = () => new THREE.SpriteMaterial({
      map: this.texPuff, transparent: true, depthWrite: false, opacity: 0,
    });
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(puffMat());
      s.visible = false;
      scene.add(s);
      this.particles.push({
        type: 'puff', sprite: s, life: 0, max: 1,
        vel: new THREE.Vector3(), spin: 0, size0: 0.2, size1: 0.6, grav: -0.6, drag: 2.2,
      });
    }
    for (let i = 0; i < 60; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.texSpark, blending: THREE.AdditiveBlending, transparent: true,
        depthWrite: false, opacity: 0, color: 0xffd27a,
      }));
      s.visible = false;
      scene.add(s);
      this.particles.push({
        type: 'spark', sprite: s, life: 0, max: 1,
        vel: new THREE.Vector3(), size0: 0.05, size1: 0.01, grav: -9.8, drag: 1.2,
      });
    }
    // estilhaços (pedacinhos sólidos)
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.012, 0.022),
        new THREE.MeshStandardMaterial({ color: 0x8a6a3e, roughness: 0.9 })
      );
      m.visible = false;
      m.castShadow = false;
      scene.add(m);
      this.particles.push({
        type: 'chip', mesh: m, life: 0, max: 1,
        vel: new THREE.Vector3(), spin: new THREE.Vector3(), grav: -9.8, drag: 0.4,
        radius: 0.012, bounced: 0,
      });
    }

    // ---- cápsulas de latão ----
    this.shells = [];
    const shellGeo = new THREE.CylinderGeometry(0.0048, 0.005, 0.019, 10);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xc9a24a, metalness: 1.0, roughness: 0.28,
    });
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(shellGeo, shellMat);
      m.visible = false;
      m.castShadow = true;
      scene.add(m);
      this.shells.push({
        mesh: m, life: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3(),
        rest: false, restTime: 0,
      });
    }
    this.shellCursor = 0;

    // ---- traçante ----
    this.tracers = [];
    for (let i = 0; i < 6; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({
        color: 0xffe0a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.tracers.push({ line, life: 0, max: 0.06 });
    }
    this.tracerCursor = 0;
  }

  // -------------------------------------------------------------------------
  fireMuzzleFlash(muzzleWorld, dirWorld) {
    this.stats.shots++;
    const p = muzzleWorld;
    this.flash.position.copy(p);
    this.flash.visible = true;
    this.flash.material.rotation = Math.random() * Math.PI * 2;
    const sc = 0.34 + Math.random() * 0.22;
    this.flash.scale.setScalar(sc);
    this.flashFlash = 0.055; // segundos

    this.flashCone.position.copy(p);
    _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v.copy(dirWorld).normalize());
    this.flashCone.quaternion.copy(_q);
    this.flashCone.visible = true;
    this.flashCone.scale.setScalar(0.8 + Math.random() * 0.5);

    this.flashLight.position.copy(p);
    this.flashLight.visible = true;
    this.flashLight.intensity = 26;

    // fumaça saindo do cano
    for (let i = 0; i < 3; i++) {
      const s = this.muzzleSmoke.find((x) => x.life <= 0);
      if (!s) break;
      s.life = 1.1 + Math.random() * 0.7;
      s.max = s.life;
      s.size = 0.12 + Math.random() * 0.1;
      s.sprite.position.copy(p);
      s.sprite.position.addScaledVector(_v.set(dirWorld.x, dirWorld.y + 0.25, dirWorld.z).normalize(), 0.05 + i * 0.04);
      s.vel.set(
        dirWorld.x * (0.5 + Math.random() * 0.4) + (Math.random() - 0.5) * 0.15,
        0.25 + Math.random() * 0.25,
        dirWorld.z * (0.5 + Math.random() * 0.4) + (Math.random() - 0.5) * 0.15
      );
      s.sprite.material.opacity = 0.4;
      s.sprite.scale.setScalar(s.size);
      s.sprite.visible = true;
    }
  }

  tracer(from, to) {
    const t = this.tracers[this.tracerCursor++ % this.tracers.length];
    const arr = t.line.geometry.attributes.position.array;
    arr[0] = from.x; arr[1] = from.y; arr[2] = from.z;
    arr[3] = to.x; arr[4] = to.y; arr[5] = to.z;
    t.line.geometry.attributes.position.needsUpdate = true;
    t.line.visible = true;
    t.life = t.max;
    t.line.material.opacity = 0.9;
  }

  ejectShell(at, rightDir) {
    const s = this.shells[this.shellCursor++ % this.shells.length];
    s.mesh.visible = true;
    s.mesh.position.copy(at);
    s.mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    s.vel.copy(rightDir).multiplyScalar(1.9 + Math.random() * 1.1);
    s.vel.y += 1.6 + Math.random() * 0.9;
    s.vel.z += 0 + (Math.random() - 0.5) * 0.4;
    s.spin.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
    s.life = 9;
    s.rest = false;
    s.restTime = 0;
    this.stats.shells++;
  }

  /** Furo de bala no ponto de impacto, alinhado à normal. */
  addDecal(point, normal, scale = 1) {
    const idx = this.decalCursor % this.maxDecals;
    this.decalCursor++;
    this.decalCount = Math.min(this.decalCount + 1, this.maxDecals);
    const size = (0.055 + Math.random() * 0.03) * scale;
    _q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), _v.copy(normal).normalize());
    // gira em torno da normal para variar
    const spin = new THREE.Quaternion().setFromAxisAngle(_v2.copy(normal).normalize(), Math.random() * Math.PI * 2);
    _q.premultiply(spin);
    // descola um fio da superfície para não brigar com o z-buffer
    _v2.copy(point).addScaledVector(_v.copy(normal).normalize(), 0.006 + Math.random() * 0.004);
    _s.set(size, size, 1);
    _m.compose(_v2, _q, _s);
    this.decals.setMatrixAt(idx, _m);
    this.decals.instanceMatrix.needsUpdate = true;
    this.decals.count = this.decalCount;
    this.decalData[idx] = { point: _v2.clone(), normal: normal.clone(), size };
    this.stats.decals++;
    return idx;
  }

  impact(point, normal, surface = 'dirt', dir = null) {
    const cfg = SURFACES[surface] || SURFACES.dirt;
    this.addDecal(point, normal, surface === 'metal' ? 0.8 : 1);

    const n = _v2.copy(normal).normalize();
    // poeira
    for (let i = 0; i < cfg.puffs; i++) {
      const p = this._take('puff');
      if (!p) break;
      p.life = 0.55 + Math.random() * 0.5;
      p.max = p.life;
      p.size0 = 0.08;
      p.size1 = 0.42 + Math.random() * 0.35;
      p.sprite.position.copy(point).addScaledVector(n, 0.02);
      p.vel.set(
        n.x * (0.9 + Math.random()) + (Math.random() - 0.5) * 0.7,
        n.y * (0.9 + Math.random()) + 0.35 + Math.random() * 0.5,
        n.z * (0.9 + Math.random()) + (Math.random() - 0.5) * 0.7
      );
      p.sprite.material.color.setHex(cfg.dust);
      p.sprite.material.opacity = 0.5;
      p.sprite.scale.setScalar(p.size0);
      p.sprite.visible = true;
    }
    // faíscas
    for (let i = 0; i < cfg.spark; i++) {
      const p = this._take('spark');
      if (!p) break;
      p.life = 0.16 + Math.random() * 0.22;
      p.max = p.life;
      p.sprite.position.copy(point).addScaledVector(n, 0.01);
      p.vel.set(
        n.x * (2 + Math.random() * 3) + (Math.random() - 0.5) * 3.4,
        n.y * (2 + Math.random() * 3) + 1.2 + Math.random() * 2.6,
        n.z * (2 + Math.random() * 3) + (Math.random() - 0.5) * 3.4
      );
      p.sprite.material.opacity = 0.95;
      p.sprite.scale.setScalar(0.06);
      p.sprite.visible = true;
    }
    // estilhaços
    for (let i = 0; i < cfg.chips; i++) {
      const p = this._take('chip');
      if (!p) break;
      p.life = 1.6 + Math.random();
      p.max = p.life;
      p.mesh.material.color.setHex(cfg.chipColor);
      const sc = 0.5 + Math.random() * 0.9;
      p.mesh.scale.setScalar(sc);
      p.radius = 0.012 * sc;
      p.mesh.position.copy(point).addScaledVector(n, 0.03);
      p.vel.set(
        n.x * (1.2 + Math.random() * 2) + (Math.random() - 0.5) * 2.4,
        n.y * (1.2 + Math.random() * 2) + 1.4 + Math.random() * 2.2,
        n.z * (1.2 + Math.random() * 2) + (Math.random() - 0.5) * 2.4
      );
      if (dir) p.vel.addScaledVector(dir, 0.8);
      p.spin.set((Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22, (Math.random() - 0.5) * 22);
      p.bounced = 0;
      p.mesh.visible = true;
    }
    this.stats.particles++;
  }

  _take(type) {
    for (const p of this.particles) {
      if (p.type === type && p.life <= 0) return p;
    }
    return null;
  }

  update(dt) {
    this.time += dt;

    // clarão
    if (this.flashFlash > 0) {
      this.flashFlash -= dt;
      const k = Math.max(0, this.flashFlash / 0.055);
      this.flash.material.opacity = k;
      this.flashCone.material.opacity = 0.85 * k;
      this.flashLight.intensity = 26 * k * k;
      this.flash.visible = k > 0.01;
      this.flashCone.visible = k > 0.01;
      this.flashLight.visible = k > 0.02;
      this.flash.scale.setScalar(this.flash.scale.x * (1 + dt * 3));
    } else if (this.flash.visible) {
      this.flash.visible = false;
      this.flashCone.visible = false;
      this.flashLight.visible = false;
      this.flashLight.intensity = 0;
    }

    // fumaça do cano
    for (const s of this.muzzleSmoke) {
      if (s.life <= 0) continue;
      s.life -= dt;
      const k = Math.max(0, s.life / s.max);
      s.sprite.position.addScaledVector(s.vel, dt);
      s.vel.multiplyScalar(1 - Math.min(0.9, dt * 2.2));
      s.vel.y += dt * 0.25;
      s.sprite.scale.setScalar(s.size + (1 - k) * 0.55);
      s.sprite.material.opacity = 0.4 * k * k;
      if (s.life <= 0) s.sprite.visible = false;
    }

    // partículas
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const k = Math.max(0, p.life / p.max);
      if (p.type === 'puff') {
        p.sprite.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(1 - Math.min(0.95, dt * p.drag));
        p.vel.y += dt * p.grav;
        p.sprite.scale.setScalar(THREE.MathUtils.lerp(p.size1, p.size0, k));
        p.sprite.material.opacity = 0.5 * Math.pow(k, 1.6);
        if (p.life <= 0) p.sprite.visible = false;
      } else if (p.type === 'spark') {
        p.sprite.position.addScaledVector(p.vel, dt);
        p.vel.y += dt * p.grav;
        p.vel.multiplyScalar(1 - Math.min(0.9, dt * p.drag));
        p.sprite.scale.setScalar(p.size0 * (0.4 + k * 0.6));
        p.sprite.material.opacity = 0.95 * k;
        if (p.life <= 0) p.sprite.visible = false;
      } else {
        // estilhaço com gravidade e quique no chão
        p.mesh.position.addScaledVector(p.vel, dt);
        p.vel.y += dt * p.grav;
        p.mesh.rotation.x += p.spin.x * dt;
        p.mesh.rotation.y += p.spin.y * dt;
        p.mesh.rotation.z += p.spin.z * dt;
        const gh = this.terrain ? this.terrain.heightAt(p.mesh.position.x, p.mesh.position.z) : -Infinity;
        if (this.terrain && p.mesh.position.y - p.radius < gh && p.bounced < 2) {
          p.mesh.position.y = gh + p.radius;
          p.vel.y = Math.abs(p.vel.y) * 0.32;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
          p.spin.multiplyScalar(0.5);
          p.bounced++;
        }
        if (p.life <= 0 || (p.bounced >= 2 && Math.abs(p.vel.y) < 0.05)) {
          if (p.life < 0.4) p.mesh.visible = false;
        }
        if (k < 0.25) p.mesh.visible = false;
      }
    }

    // cápsulas
    for (const s of this.shells) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (!s.rest) {
        s.vel.y += dt * -9.8;
        s.mesh.position.addScaledVector(s.vel, dt);
        s.mesh.rotation.x += s.spin.x * dt;
        s.mesh.rotation.y += s.spin.y * dt;
        s.mesh.rotation.z += s.spin.z * dt;
        const gh = this.terrain ? this.terrain.heightAt(s.mesh.position.x, s.mesh.position.z) : -Infinity;
        if (this.terrain && s.mesh.position.y < gh + 0.006) {
          s.mesh.position.y = gh + 0.006;
          if (Math.abs(s.vel.y) < 0.7) {
            s.rest = true;
            s.restTime = s.life;
            // deita a cápsula de lado
            s.mesh.rotation.x = Math.PI / 2;
            s.mesh.rotation.z = Math.random() * Math.PI;
          } else {
            s.vel.y = Math.abs(s.vel.y) * 0.4;
            s.vel.x *= 0.55;
            s.vel.z *= 0.55;
            s.spin.multiplyScalar(0.45);
          }
        }
      }
      if (s.life <= 0) s.mesh.visible = false;
    }

    // traçantes
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.line.material.opacity = Math.max(0, t.life / t.max) * 0.9;
      if (t.life <= 0) t.line.visible = false;
    }
  }

  reset() {
    this.decals.count = 0;
    this.decalCount = 0;
    this.decalCursor = 0;
    for (const p of this.particles) {
      p.life = 0;
      if (p.sprite) p.sprite.visible = false;
      if (p.mesh) p.mesh.visible = false;
    }
    for (const s of this.shells) {
      s.life = 0;
      s.mesh.visible = false;
    }
  }
}
