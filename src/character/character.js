// Personagem: carrega o avatar realista, transfere as animações Mixamo,
// mistura locomoção e aplica camadas procedurais (agachar, pulo, inclinação,
// respiração, olhar, adaptação dos pés ao terreno).

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Retargeter, collectBones } from './retarget.js';
import { buildBoneTracks, applyPose } from './clip.js';
import { clamp, damp, lerp, smoothstep } from '../core/math.js';

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Pose de agachamento (graus). */
export const CROUCH = {
  thigh: 66,
  knee: 102,
  ankle: 24,
  footLift: 0.03,
  hipBack: 0.07,
  spine: 16,
  spine1: 8,
  spine2: 5,
  neck: -7,
  head: -10,
  armForward: 14,
  elbow: 24,
};

/** Pose sentada no banco do motorista (graus / metros). */
export const SEAT = {
  hipDrop: 0.52,   // quadril desce até o assento
  hipBack: 0.10,
  thigh: 84,       // coxas para frente
  knee: 88,        // joelhos dobrados
  ankle: 4,
  spine: 3,
  armForward: 48,  // mãos à frente, no volante
  armIn: 7,
  elbow: 60,
};

export const AIR = {
  thighUp: 24,
  kneeUp: 46,
  ankleUp: 16,
  armForward: 20,
  armOut: 12,
};

const WALK_REF = 1.78;
const RUN_REF = 3.9;
const DEG = Math.PI / 180;

const FOOT_TOE_OUT = 0.13; // ~7,5° de abertura natural dos pés

/** Ponto onde as mãos seguram a pistola (espaço local do personagem, +Z = frente). */
export const AIM_GRIP = {
  right: new THREE.Vector3(-0.085, 1.245, 0.42),
  left: new THREE.Vector3(-0.005, 1.235, 0.375),
};
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const _qFootWorld = new THREE.Quaternion();
const _qFootParentWorld = new THREE.Quaternion();
const _qFootFix = new THREE.Quaternion();
const _vFoot = new THREE.Vector3();
const _aimTmp = new THREE.Vector3();
const _vWant = new THREE.Vector3();

export class Character {
  static async load({ avatarUrl, motionUrl, onProgress }) {
    const loader = new GLTFLoader();
    let n = 0;
    const avatar = await loader.loadAsync(avatarUrl, () => onProgress?.(0.05 + n * 0.02));
    n++;
    const motion = await loader.loadAsync(motionUrl, () => onProgress?.(0.6 + n * 0.02));
    onProgress?.(0.85);
    return { avatar, motion };
  }

  constructor({ avatar, motion, scene }) {
    this.scene = scene;
    this.root = new THREE.Group();
    this.root.name = 'player';
    this.holder = new THREE.Group();
    this.holder.name = 'avatarHolder';
    this.root.add(this.holder);

    const avatarScene = avatar.scene;
    this.holder.add(avatarScene);

    this.meshes = [];
    avatarScene.traverse((o) => {
      if (o.isBone) o.frustumCulled = false;
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (o.isSkinnedMesh) o.skeleton.bones.forEach((b) => (b.frustumCulled = false));
        if (o.material) {
          o.material.envMapIntensity = 0.5;
          if (o.material.map) o.material.map.anisotropy = 4;
          o.material.shadowSide = THREE.FrontSide;
        }
        this.meshes.push(o);
      }
    });

    // retarget + clipes
    this.retargeter = new Retargeter(motion.scene, avatarScene);
    this.holder.rotation.y = this.retargeter.forwardYaw;
    this.bones = collectBones(avatarScene);

    this.b = {
      hips: this.bones.get('Hips'),
      spine: this.bones.get('Spine'),
      spine1: this.bones.get('Spine1'),
      spine2: this.bones.get('Spine2'),
      neck: this.bones.get('Neck'),
      head: this.bones.get('Head'),
      lUpLeg: this.bones.get('LeftUpLeg'),
      lLeg: this.bones.get('LeftLeg'),
      lFoot: this.bones.get('LeftFoot'),
      lToe: this.bones.get('LeftToeBase'),
      rUpLeg: this.bones.get('RightUpLeg'),
      rLeg: this.bones.get('RightLeg'),
      rFoot: this.bones.get('RightFoot'),
      rToe: this.bones.get('RightToeBase'),
      lArm: this.bones.get('LeftArm'),
      rArm: this.bones.get('RightArm'),
      lForeArm: this.bones.get('LeftForeArm'),
      rForeArm: this.bones.get('RightForeArm'),
      lShoulder: this.bones.get('LeftShoulder'),
      rShoulder: this.bones.get('RightShoulder'),
    };

    this._qRootWorld = new THREE.Quaternion();
    this._qParent = new THREE.Quaternion();
    this._qParentInv = new THREE.Quaternion();
    this._axisWorld = new THREE.Vector3();
    this._axisLocal = new THREE.Vector3();
    this._qTwist = new THREE.Quaternion();
    this._headWorld = new THREE.Vector3();

    const motionClips = {};
    for (const c of motion.animations) motionClips[c.name.toLowerCase()] = c;
    const bake = (name) => {
      const src = motionClips[name];
      return src ? this.retargeter.bake(src, 36) : null;
    };
    const idle = bake('idle') || bake('walk');
    const walk = bake('walk') || idle;
    const run = bake('run') || walk;
    this.clips = { idle, walk, run, list: [idle, walk, run] };
    this.tracks = buildBoneTracks(this.clips.list);

    this.measure = this._measureRig();
    this.contactPhases = this._measureContacts();
    this.crouchDrop = 0.3;
    this.landDrop = 0.1;
    this.footMeshes = this._findFootMeshes();
    this.footLocalFwd = this._measureFootAxes();
    this.modelOffsetY = this._calibrateFeet();
    this._calibrateOverlayDrops();
    this.aimPose = this._calibrateAim();
    this.holder.position.y = this.modelOffsetY;


    this.time = 0;
    this.smoothedSpeed = 0;
    this.crouchT = 0;
    this.seatT = 0;
    this.aimT = 0;
    this.airT = 0;
    this.landT = 0;
    this.phase = 0;
    this.idleTime = 0;
    this.breathTime = Math.random() * 12;
    this.leanSmoothed = 0;
    this.lookYawSmoothed = 0;
    this.lookPitchSmoothed = 0;
    this.groundNormal = new THREE.Vector3(0, 1, 0);
    this.footstepCallback = null;
    this.clipWeights = [1, 0, 0];

    this.scene.add(this.root);
  }

  get walkSpeed() { return WALK_REF; }
  get runSpeed() { return RUN_REF; }

  bone(name) { return this.bones.get(name) || null; }

  _measureRig() {
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.holder.position.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
    const pos = (name) => {
      const b = this.bones.get(name);
      return b ? b.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
    };
    const hips = pos('Hips');
    const up = pos('LeftUpLeg');
    const knee = pos('LeftLeg');
    const ankle = pos('LeftFoot');
    const toe = pos('LeftToeBase');
    return {
      hipY: hips.y,
      ankleY: ankle.y,
      thighLen: up.distanceTo(knee) || 0.45,
      shinLen: knee.distanceTo(ankle) || 0.44,
      toeLen: ankle.distanceTo(toe) || 0.14,
      footLen: Math.max(0.1, ankle.distanceTo(toe)),
    };
  }

  /** Descobre em que fase do ciclo cada pé toca o chão (para os passos). */
  _measureContacts() {
    const walk = this.clips.walk;
    if (!walk) return [0.25, 0.75];
    const lf = this.b.lFoot, rf = this.b.rFoot;
    if (!lf || !rf) return [0.25, 0.75];
    const N = 48;
    const ys = [];
    for (let i = 0; i < N; i++) {
      const phase = i / N;
      applyPose(this.tracks, this.clipWeights ? [0, 1, 0] : [0, 1, 0], [0, phase * walk.duration, 0]);
      this.root.updateMatrixWorld(true);
      ys.push({
        phase,
        l: lf.getWorldPosition(new THREE.Vector3()).y,
        r: rf.getWorldPosition(new THREE.Vector3()).y,
      });
    }
    const minPhase = (key) => {
      let best = 0;
      let bestY = Infinity;
      for (const s of ys) {
        if (s[key] < bestY) { bestY = s[key]; best = s.phase; }
      }
      return best;
    };
    return [minPhase('l'), minPhase('r')];
  }

  /**
   * Direção "para frente" de cada sapato no espaço local do osso do pé.
   * O retarget traz uma diferença de referencial entre os rigs que deixa as
   * pontas dos pés viradas para trás; medimos o eixo real pela geometria.
   */
  _measureFootAxes() {
    const out = {};
    this.footAimOffset = { l: 0, r: 0 };
    if (this.tracks.length) applyPose(this.tracks, [1, 0, 0], [0.3, 0, 0]);
    this._resetForMeasure();
    this.root.updateMatrixWorld(true);
    const q = new THREE.Quaternion();
    const p = new THREE.Vector3();
    for (const [key, footB, toeB] of [
      ['l', this.b.lFoot, this.b.lToe],
      ['r', this.b.rFoot, this.b.rToe],
    ]) {
      if (!footB || !toeB) continue;
      const f = footB.getWorldPosition(new THREE.Vector3());
      const t = toeB.getWorldPosition(new THREE.Vector3());
      const boneDir = t.sub(f);
      boneDir.y = 0;
      if (boneDir.lengthSq() < 1e-6) continue;
      boneDir.normalize();

      // direção real da ponta do sapato (geometria): vértice mais distante do tornozelo
      let best = null;
      let bestD = -1;
      for (const m of this.footMeshes) {
        const pos = m.geometry.attributes.position;
        if (!pos) continue;
        for (let i = 0; i < pos.count; i += 2) {
          p.fromBufferAttribute(pos, i);
          if (m.isSkinnedMesh) m.applyBoneTransform(i, p);
          p.applyMatrix4(m.matrixWorld);
          const dx = p.x - f.x;
          const dz = p.z - f.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.30) continue; // outro pé
          if (p.y > f.y - 0.02) continue; // só a sola
          if (d > bestD) { bestD = d; best = { dx, dz }; }
        }
      }

      footB.getWorldQuaternion(q);
      out[key] = boneDir.clone().applyQuaternion(q.invert()).normalize();
      if (best && bestD > 0.05) {
        const shoeAngle = Math.atan2(best.dx, best.dz);
        const boneAngle = Math.atan2(boneDir.x, boneDir.z);
        let off = shoeAngle - boneAngle;
        while (off > Math.PI) off -= Math.PI * 2;
        while (off < -Math.PI) off += Math.PI * 2;
        this.footAimOffset[key] = off;
      }
    }
    return out;
  }

  /** Alinha a ponta do pé com a direção em que o personagem está virado. */
  _fixFootYaw(yaw) {
    if (!this.footLocalFwd) return;
    for (const [key, footB] of [['l', this.b.lFoot], ['r', this.b.rFoot]]) {
      const local = this.footLocalFwd[key];
      if (!footB || !local || !footB.parent) continue;
      footB.getWorldQuaternion(_qFootWorld);
      const fwd = _vFoot.copy(local).applyQuaternion(_qFootWorld);
      fwd.y = 0;
      if (fwd.lengthSq() < 1e-6) continue;
      fwd.normalize();
      const toeOut = (key === 'l' ? 1 : -1) * FOOT_TOE_OUT;
      const aim = yaw + toeOut - (this.footAimOffset ? this.footAimOffset[key] : 0);
      const want = _vWant.set(Math.sin(aim), 0, Math.cos(aim));
      const dot = Math.max(-1, Math.min(1, fwd.dot(want)));
      const delta = Math.atan2(fwd.z * want.x - fwd.x * want.z, dot);
      if (Math.abs(delta) < 0.004) continue;
      footB.parent.getWorldQuaternion(_qFootParentWorld);
      _qFootFix.setFromAxisAngle(UP_AXIS, delta);
      _qFootWorld.premultiply(_qFootFix);
      footB.quaternion.copy(_qFootParentWorld.invert().multiply(_qFootWorld));
      footB.updateMatrixWorld(true);
    }
  }

  _findFootMeshes() {
    const found = [];
    this.holder.traverse((o) => {
      if (o.isMesh && /foot|shoe|boot/i.test(o.name + ' ' + (o.material?.name || ''))) found.push(o);
    });
    return found.length ? found : this.meshes;
  }

  /** Menor Y da geometria dos pés na pose atual (espaço do mundo). */
  _lowestFootY() {
    const v = new THREE.Vector3();
    let minY = Infinity;
    for (const m of this.footMeshes) {
      const pos = m.geometry.attributes.position;
      if (!pos) continue;
      const step = Math.max(1, Math.floor(pos.count / 1400));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i);
        if (m.isSkinnedMesh) m.applyBoneTransform(i, v);
        v.applyMatrix4(m.matrixWorld);
        if (v.y < minY) minY = v.y;
      }
    }
    return minY;
  }

  _resetForMeasure() {
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.holder.position.set(0, 0, 0);
    this.holder.rotation.y = this.retargeter ? this.retargeter.forwardYaw : 0;
    this.root.updateMatrixWorld(true);
    this.root.getWorldQuaternion(this._qRootWorld);
    if (this.footLocalFwd) this._fixFootYaw(0);
  }

  _calibrateFeet() {
    // menor altura da sola ao longo de todo o ciclo de idle (nenhum quadro afunda)
    let idleMin = Infinity;
    const idle = this.clips.idle;
    if (idle && this.tracks.length) {
      for (let i = 0; i < 16; i++) {
        const t = (i / 16) * idle.duration;
        applyPose(this.tracks, [1, 0, 0], [t, 0, 0]);
        this._resetForMeasure();
        const y = this._lowestFootY();
        if (isFinite(y) && y < idleMin) idleMin = y;
      }
    }
    if (!isFinite(idleMin)) {
      if (this.tracks.length) applyPose(this.tracks, [1, 0, 0], [0, 0, 0]);
      this._resetForMeasure();
      idleMin = this._lowestFootY();
    }
    this.idleFootY = isFinite(idleMin) ? idleMin : 0;

    // passada: procura o ponto mais baixo do contato (o pé afunda mais andando)
    let walkMin = Infinity;
    const walk = this.clips.walk;
    if (walk && this.tracks.length) {
      for (let i = 0; i < 14; i++) {
        const t = (i / 14) * walk.duration;
        applyPose(this.tracks, [0, 1, 0], [0, t, 0]);
        this._resetForMeasure();
        const y = this._lowestFootY();
        if (isFinite(y) && y < walkMin) walkMin = y;
      }
    }
    if (!isFinite(walkMin)) walkMin = idleMin;
    // parado é o estado mais visível: a sola do idle fica exatamente no chão,
    // compensando os 2 cm de folga do controlador cinemático.
    this.walkFootY = walkMin;
    return isFinite(idleMin) ? -idleMin - 0.02 : 0;
  }

  /** Mede de quanto o quadril precisa descer para os pés ficarem no chão. */
  _calibrateOverlayDrops() {
    if (!isFinite(this.idleFootY)) return;
    if (this.tracks.length) applyPose(this.tracks, [1, 0, 0], [0, 0, 0]);
    this._resetForMeasure();
    this._applyCrouchPose(1, 0);
    this._resetForMeasure();
    const crouchY = this._lowestFootY();
    if (isFinite(crouchY)) {
      this.crouchDrop = Math.max(0.08, Math.min(0.55, crouchY - this.idleFootY));
    }

    if (this.tracks.length) applyPose(this.tracks, [1, 0, 0], [0, 0, 0]);
    this._resetForMeasure();
    this._applyLandPose(1, 0);
    this._resetForMeasure();
    const landY = this._lowestFootY();
    if (isFinite(landY)) {
      this.landDrop = Math.max(0.02, Math.min(0.3, landY - this.idleFootY));
    }
  }

  /** Posição da mão em espaço de mundo (usada para segurar a pistola). */
  handWorld(name = 'RightHand', out = new THREE.Vector3()) {
    const b = this.bones.get(name);
    if (!b) return out.copy(this.root.position);
    b.updateWorldMatrix(true, false);
    return b.getWorldPosition(out);
  }

  /**
   * Descobre os ângulos de ombro/cotovelo (e um giro de ombro) que levam cada
   * mão até a empunhadura da pistola: busca em grade + refino, o que funciona
   * com qualquer rig, sem depender dos eixos dos ossos.
   */
  _calibrateAim() {
    const out = {};
    const bonesOf = (side) => ({
      arm: side === 'right' ? this.b.rArm : this.b.lArm,
      fore: side === 'right' ? this.b.rForeArm : this.b.lForeArm,
      hand: this.bones.get(side === 'right' ? 'RightHand' : 'LeftHand'),
    });
    const base = [];
    for (const side of ['right', 'left']) {
      const { arm, fore } = bonesOf(side);
      if (arm) base.push([arm, arm.quaternion.clone()]);
      if (fore) base.push([fore, fore.quaternion.clone()]);
    }
    const restore = () => {
      for (const [b, q] of base) b.quaternion.copy(q);
    };
    const prevPos = this.root.position.clone();
    const prevRot = this.root.rotation.clone();
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    if (this.tracks.length) applyPose(this.tracks, [1, 0, 0], [0, 0, 0]);
    restore();
    this.root.updateWorldMatrix(true, true);
    this.root.getWorldQuaternion(this._qRootWorld);

    for (const side of ['right', 'left']) {
      const { arm, fore, hand } = bonesOf(side);
      if (!arm || !fore || !hand) continue;
      const target = AIM_GRIP[side];
      let best = { d: Infinity, pitch: -80, yaw: 0, roll: 0, elbow: -40 };
      const tryPose = (pitch, yaw, roll, elbow) => {
        restore();
        this.pitch(arm, pitch);
        if (yaw) this.yawBone(arm, yaw);
        if (roll) this.rollBone(arm, roll);
        this.pitch(fore, elbow);
        // só a cadeia do braço precisa ser recalculada (rápido)
        hand.updateWorldMatrix(true, false);
        hand.getWorldPosition(_aimTmp);
        const d = _aimTmp.distanceTo(target);
        if (d < best.d) best = { d, pitch, yaw, roll, elbow };
      };
      for (let p = -118; p <= -30; p += 14) {
        for (let y = -36; y <= 36; y += 18) {
          for (let e = -96; e <= 6; e += 20) tryPose(p, y, 0, e);
        }
      }
      const c0 = { ...best };
      for (let p = c0.pitch - 8; p <= c0.pitch + 8; p += 4) {
        for (let y = c0.yaw - 9; y <= c0.yaw + 9; y += 9) {
          for (let r = -12; r <= 12; r += 12) {
            for (let e = c0.elbow - 10; e <= c0.elbow + 10; e += 5) tryPose(p, y, r, e);
          }
        }
      }
      restore();
      out[side] = { pitch: best.pitch, yaw: best.yaw, roll: best.roll, elbow: best.elbow, error: best.d };
    }

    this.root.position.copy(prevPos);
    this.root.rotation.copy(prevRot);
    this.root.updateMatrixWorld(true);
    return out;
  }

  get headWorldPosition() {
    const head = this.b.head;
    if (!head) return this._headWorld.copy(this.root.position).setY(this.root.position.y + 1.55);
    head.updateWorldMatrix(true, false);
    return head.getWorldPosition(this._headWorld);
  }

  /** Rotação aditiva em torno de um eixo no espaço do personagem. */
  rotateBone(bone, axis, deg) {
    if (!bone || Math.abs(deg) < 1e-4) return;
    const parent = bone.parent;
    if (!parent) return;
    parent.updateWorldMatrix(true, false);
    parent.getWorldQuaternion(this._qParent);
    this._axisWorld.copy(axis).applyQuaternion(this._qRootWorld);
    this._qParentInv.copy(this._qParent).invert();
    this._axisLocal.copy(this._axisWorld).applyQuaternion(this._qParentInv);
    if (this._axisLocal.lengthSq() < 1e-9) return;
    this._qTwist.setFromAxisAngle(this._axisLocal.normalize(), deg * DEG);
    bone.quaternion.premultiply(this._qTwist);
  }

  pitch(bone, deg) { this.rotateBone(bone, X, deg); }
  yawBone(bone, deg) { this.rotateBone(bone, Y, deg); }
  rollBone(bone, deg) { this.rotateBone(bone, Z, deg); }

  /** Move o quadril em metros (up = cima, back = para trás). */
  moveHips(up, back) {
    const hips = this.b.hips;
    if (!hips) return;
    hips.position.y += up;
    hips.position.z += back || 0;
  }

  _applyCrouchPose(c, drop) {
    this.moveHips(-drop * c, CROUCH.hipBack * c);
    this.pitch(this.b.spine, CROUCH.spine * c);
    this.pitch(this.b.spine1, CROUCH.spine1 * c);
    this.pitch(this.b.spine2, CROUCH.spine2 * c);
    this.pitch(this.b.neck, CROUCH.neck * c);
    this.pitch(this.b.head, CROUCH.head * c);
    const legs = [
      [this.b.lUpLeg, this.b.lLeg, this.b.lFoot],
      [this.b.rUpLeg, this.b.rLeg, this.b.rFoot],
    ];
    for (const [up, leg, foot] of legs) {
      this.pitch(up, -CROUCH.thigh * c);
      this.pitch(leg, CROUCH.knee * c);
      this.pitch(foot, -CROUCH.ankle * c);
    }
    this.pitch(this.b.lArm, -CROUCH.armForward * c);
    this.pitch(this.b.rArm, -CROUCH.armForward * c);
    this.pitch(this.b.lForeArm, -CROUCH.elbow * c);
    this.pitch(this.b.rForeArm, -CROUCH.elbow * c);
  }

  _applyLandPose(l, drop) {
    this.moveHips(-drop * l, 0);
    const legs = [
      [this.b.lUpLeg, this.b.lLeg, this.b.lFoot],
      [this.b.rUpLeg, this.b.rLeg, this.b.rFoot],
    ];
    for (const [upB, legB, footB] of legs) {
      this.pitch(upB, -16 * l);
      this.pitch(legB, 30 * l);
      this.pitch(footB, -14 * l);
    }
    this.pitch(this.b.spine, 8 * l);
    this.pitch(this.b.spine1, 4 * l);
  }

  update(dt, ctx) {
    this.time += dt;
    const speed = Math.max(0, ctx.speed || 0);
    this.smoothedSpeed = damp(this.smoothedSpeed, speed, 12, dt);

    // transformações básicas
    this.root.position.copy(ctx.position);
    this.root.rotation.y = ctx.yaw;
    this.root.updateWorldMatrix(true, false);
    this.root.getWorldQuaternion(this._qRootWorld);

    // pesos de locomoção (idle <-> walk <-> run)
    const s = this.smoothedSpeed;
    const idleW = 1 - smoothstep(0.1, 0.85, s);
    const runBlend = smoothstep(WALK_REF * 1.06, RUN_REF * 0.9, s);
    const moveW = 1 - idleW;
    const total = idleW + moveW || 1;
    this.clipWeights = [idleW / total, (moveW * (1 - runBlend)) / total, (moveW * runBlend) / total];

    // fase da passada sincronizada com a distância percorrida
    const stride = lerp(WALK_REF * 1.04, RUN_REF * 0.72, runBlend);
    const prevPhase = this.phase;
    if (this.smoothedSpeed > 0.08) {
      this.phase = (this.phase + (this.smoothedSpeed * dt) / stride) % 1;
    }
    this.idleTime += dt;

    const dur = (i) => (this.clips.list[i] ? this.clips.list[i].duration : 1);
    const times = [
      this.idleTime % dur(0),
      this.phase * dur(1),
      this.phase * dur(2),
    ];
    applyPose(this.tracks, this.clipWeights, times);

    // camadas procedurais
    this.crouchT = damp(this.crouchT, clamp(ctx.crouchAmount ?? 0, 0, 1), 15, dt);
    const airborne = !ctx.grounded;
    this.airT = damp(this.airT, airborne ? 1 : 0, airborne ? 8 : 15, dt);
    this.landT = damp(this.landT, clamp(ctx.landingImpact || 0, 0, 1), 8, dt);
    this.groundNormal.copy(ctx.groundNormal || Y);

    const crouch = this.crouchT;
    const air = this.airT;
    const land = this.landT;
    const moving = smoothstep(0.12, 1.6, s);
    const runW = smoothstep(WALK_REF * 1.12, RUN_REF, s);

    // respiração
    this.breathTime += dt;
    const breath = Math.sin(this.breathTime * 1.5);
    const breathAmp = (1 - moving) * (1 - crouch * 0.4) * (1 - air);
    this.pitch(this.b.spine1, breath * 0.55 * breathAmp);
    this.rollBone(this.b.lShoulder, -breath * 0.8 * breathAmp);
    this.rollBone(this.b.rShoulder, breath * 0.8 * breathAmp);
    this.pitch(this.b.head, Math.sin(this.breathTime * 0.42) * 0.7 * breathAmp);

    // inclinação ao correr / frear
    const targetLean = runW * 7 + land * 7 - crouch * 3;
    this.leanSmoothed = damp(this.leanSmoothed, targetLean, 6, dt);
    this.pitch(this.b.spine, this.leanSmoothed * 0.5);
    this.pitch(this.b.spine1, this.leanSmoothed * 0.35);
    this.pitch(this.b.spine2, this.leanSmoothed * 0.15);
    if (ctx.turnLean) this.rollBone(this.b.spine1, clamp(ctx.turnLean, -1, 1) * 3 * runW);

    // agachar
    if (crouch > 0.002) this._applyCrouchPose(crouch, this.crouchDrop);

    // mira com pistola: braços estendidos para frente (IK por busca, ver _calibrateAim)
    this.aimT = damp(this.aimT, clamp(ctx.aim ?? 0, 0, 1), 11, dt);
    const aim = this.aimT;
    if (aim > 0.002) {
      const lift = clamp((ctx.aimPitch || 0) / DEG, -32, 32) * 0.9;
      for (const side of ['right', 'left']) {
        const cfg = this.aimPose[side];
        const arm = side === 'right' ? this.b.rArm : this.b.lArm;
        const fore = side === 'right' ? this.b.rForeArm : this.b.lForeArm;
        this.pitch(arm, (cfg.pitch + lift) * aim);
        if (cfg.yaw) this.yawBone(arm, cfg.yaw * aim);
        if (cfg.roll) this.rollBone(arm, cfg.roll * aim);
        this.pitch(fore, (cfg.elbow - lift * 0.35) * aim);
      }
      // ombros e tronco acompanham a mira
      this.yawBone(this.b.spine2, -6 * aim);
      this.pitch(this.b.spine1, -2.5 * aim);
      this.pitch(this.b.neck, 2 * aim);
      this.pitch(this.b.head, 3 * aim);
    }

    // sentado no banco (motorista): coxas à frente, tronco apoiado, mãos no volante
    this.seatT = damp(this.seatT, clamp(ctx.seated ?? 0, 0, 1), 8, dt);
    const seat = this.seatT;
    if (seat > 0.002) {
      this.moveHips(-SEAT.hipDrop * seat, SEAT.hipBack * seat);
      const seatLegs = [
        [this.b.lUpLeg, this.b.lLeg, this.b.lFoot, 1],
        [this.b.rUpLeg, this.b.rLeg, this.b.rFoot, -1],
      ];
      for (const [up, leg, foot, side] of seatLegs) {
        this.pitch(up, -SEAT.thigh * seat);
        this.pitch(leg, SEAT.knee * seat);
        this.pitch(foot, -SEAT.ankle * seat);
        this.rollBone(up, side * 6 * seat);
      }
      this.pitch(this.b.spine, SEAT.spine * seat);
      this.pitch(this.b.spine1, SEAT.spine * 0.6 * seat);
      for (const [arm, side] of [[this.b.lArm, 1], [this.b.rArm, -1]]) {
        this.pitch(arm, -SEAT.armForward * seat);
        this.rollBone(arm, side * SEAT.armIn * seat);
      }
      this.pitch(this.b.lForeArm, -SEAT.elbow * seat);
      this.pitch(this.b.rForeArm, -SEAT.elbow * seat);
    }

    // pulo / queda
    if (air > 0.002) {
      const vy = ctx.vy || 0;
      const up = smoothstep(-0.5, 3.4, vy) * air;
      const reach = smoothstep(0.5, -7, vy) * air;
      const legs = [
        [this.b.lUpLeg, this.b.lLeg, this.b.lFoot],
        [this.b.rUpLeg, this.b.rLeg, this.b.rFoot],
      ];
      for (const [upB, legB, footB] of legs) {
        this.pitch(upB, -(AIR.thighUp * up) + reach * 7);
        this.pitch(legB, AIR.kneeUp * up + reach * 12);
        this.pitch(footB, AIR.ankleUp * up + AIR.ankleUp * 0.9 * reach);
      }
      this.pitch(this.b.lArm, -AIR.armForward * up);
      this.pitch(this.b.rArm, -AIR.armForward * up);
      this.rollBone(this.b.lArm, -AIR.armOut * up);
      this.rollBone(this.b.rArm, AIR.armOut * up);
      this.pitch(this.b.lForeArm, -18 * up);
      this.pitch(this.b.rForeArm, -18 * up);
      this.pitch(this.b.spine1, 2.5 * up);
    }

    // absorção do pouso
    if (land > 0.002) this._applyLandPose(land, this.landDrop);

    // pés acompanham a inclinação do terreno
    if (ctx.grounded && ctx.terrain && seat < 0.5) {
      const n = this.groundNormal;
      const footPitch = -Math.atan2(n.z, Math.max(0.25, n.y)) / DEG;
      const footRoll = -Math.atan2(n.x, Math.max(0.25, n.y)) / DEG;
      const wFoot = clamp(1 - air, 0, 1) * 0.85;
      const p = clamp(footPitch, -20, 20) * wFoot;
      const r = clamp(footRoll, -16, 16) * wFoot;
      this.pitch(this.b.lFoot, p);
      this.pitch(this.b.rFoot, p);
      this.rollBone(this.b.lFoot, r);
      this.rollBone(this.b.rFoot, r);
      this.rollBone(this.b.hips, clamp(footRoll, -6, 6) * 0.5);
    }

    // cabeça acompanha o olhar da câmera
    if (ctx.cameraYaw !== undefined && air < 0.5) {
      let dy = ctx.cameraYaw - ctx.yaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const targetYaw = clamp(dy / DEG, -46, 46) * 0.7;
      const targetPitch = clamp((ctx.cameraPitch || 0) / DEG * 0.35, -16, 16);
      this.lookYawSmoothed = damp(this.lookYawSmoothed, targetYaw, 5, dt);
      this.lookPitchSmoothed = damp(this.lookPitchSmoothed, targetPitch, 5, dt);
      this.yawBone(this.b.neck, this.lookYawSmoothed * 0.45);
      this.yawBone(this.b.head, this.lookYawSmoothed * 0.45);
      this.pitch(this.b.neck, this.lookPitchSmoothed * 0.45);
      this.pitch(this.b.head, this.lookPitchSmoothed * 0.4);
    }

    // pontas dos pés alinhadas com a direção do personagem
    this.root.updateMatrixWorld(true);
    this._fixFootYaw(ctx.yaw ?? 0);

    // passos
    if (this.footstepCallback && this.smoothedSpeed > 0.3 && ctx.grounded) {
      const p0 = prevPhase;
      const p1 = this.phase;
      for (const mark of this.contactPhases) {
        const crossed = p0 <= p1 ? p0 < mark && p1 >= mark : mark > p0 || mark <= p1;
        if (crossed) {
          this.footstepCallback({
            position: this.root.position,
            speed: this.smoothedSpeed,
            crouch,
          });
          break;
        }
      }
    }
  }
}
