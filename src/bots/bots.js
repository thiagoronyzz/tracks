// Gerenciador de bots: personagens com roupas, físicas e comportamentos variados.

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Character, SEAT } from '../character/character.js';
import { PlayerController, PHYS_DT } from '../character/controller.js';
import { Car } from '../vehicle/car.js';
import { clamp, dampAngle, lerp } from '../core/math.js';

const BOT_COLORS = [
  '#c8e08a', '#e8eef0', '#f4f8e9', '#a7b3ba', '#c9b13f', '#2f5d8c', '#b6412f',
  '#8bbf4a', '#d8a13a', '#d4553f', '#eef2f4', '#5c7a3c'
];

const BOT_PHYSICS = {
  walkSpeed: 1.2,
  runSpeed: 2.8,
  gravity: 12.8,
  jumpSpeed: 3.8,
  groundAccel: 18,
  groundDecel: 22,
};

export class BotManager {
  constructor({ scene, world, RAPIER, terrain, textures, characterModel, motionModel, count, occupied, cars }) {
    this.scene = scene;
    this.world = world;
    this.RAPIER = RAPIER;
    this.terrain = terrain;
    this.textures = textures;
    this.bots = [];
    this.cars = cars;
    this.occupied = occupied;
    
    // Carregar avatar e movimento (compartilhado para performance)
    this.avatarPromise = Character.load({
      avatarUrl: characterModel,
      motionUrl: motionModel,
    });

    // Criar bots (alguns andando, outros entrando/dirigindo carros)
    this._createBots(count);
  }

  async _createBots(count) {
    const { avatar, motion } = await this.avatarPromise;
    
    // Estilos diferentes (roupas/cores)
    const styles = [
      { color: BOT_COLORS[0], name: 'estilo urbano', heightScale: 1.0 },
      { color: BOT_COLORS[1], name: 'estilo esportivo', heightScale: 1.05 },
      { color: BOT_COLORS[2], name: 'estilo clássico', heightScale: 0.95 },
      { color: BOT_COLORS[3], name: 'estilo casual', heightScale: 1.0 },
      { color: BOT_COLORS[4], name: 'estilo militar', heightScale: 1.02 },
      { color: BOT_COLORS[5], name: 'estilo moderno', heightScale: 0.98 },
      { color: BOT_COLORS[6], name: 'estilo rústico', heightScale: 1.0 },
      { color: BOT_COLORS[7], name: 'estilo elegante', heightScale: 1.03 },
      { color: BOT_COLORS[8], name: 'estilo técnico', heightScale: 0.97 },
      { color: BOT_COLORS[9], name: 'estilo artístico', heightScale: 1.0 },
      { color: BOT_COLORS[10], name: 'estilo futurista', heightScale: 1.04 },
      { color: BOT_COLORS[11], name: 'estilo clássico 2', heightScale: 0.96 },
    ];

    for (let i = 0; i < count; i++) {
      const style = styles[i % styles.length];
      const spawn = this._findFreeSpot(5);
      if (!spawn) continue;

      const bot = new Bot({
        scene: this.scene,
        world: this.world,
        RAPIER: this.RAPIER,
        terrain: this.terrain,
        avatar,
        motion,
        position: spawn,
        style,
        id: i,
        occupied: this.occupied,
        cars: this.cars,
      });
      
      // Comportamento: 60% andando, 40% dirigindo/entrando em carros
      bot.mode = i % 3 === 0 ? 'driving' : 'walking';
      this.bots.push(bot);
      this.occupied.push({ x: spawn.x, z: spawn.z, r: 1.5 });
    }
  }

  _findFreeSpot(radius) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 50 + Math.random() * 250;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      let ok = true;
      for (const o of this.occupied) {
        if ((x - o.x) ** 2 + (z - o.z) ** 2 < (radius + o.r) ** 2) { ok = false; break; }
      }
      if (!ok) continue;
      if (this.terrain.slopeAt(x, z) > 20) continue;
      return { x, z, y: this.terrain.heightAt(x, z) };
    }
    return null;
  }

  update(dt) {
    for (const bot of this.bots) {
      bot.step(dt);
    }
  }

  syncVisual() {
    for (const bot of this.bots) {
      bot.syncVisual();
    }
  }
}

// Classe individual do Bot
class Bot {
  constructor({ scene, world, RAPIER, terrain, avatar, motion, position, style, id, occupied, cars }) {
    this.scene = scene;
    this.world = world;
    this.RAPIER = RAPIER;
    this.terrain = terrain;
    this.id = id;
    this.style = style;
    this.mode = 'walking'; // 'walking' ou 'driving'
    this.targetCar = null;
    this.timer = 0;

    // Carregar personagem visual (com modificação de cor/roupa via material)
    this.character = new Character({ avatar, motion, scene });
    // Ajustar cor baseada no estilo (simulação visual simples)
    this.character.holder.traverse((o) => {
      if (o.isMesh && o.material) {
        o.material.color.set(style.color);
      }
    });
    this.character.holder.scale.setScalar(style.heightScale);

    // Controlador físico
    const spawnY = terrain.heightAt(position.x, position.z) + 0.05;
    this.controller = new PlayerController({
      RAPIER, world, terrain, spawn: { x: position.x, z: position.z },
    });
    this.controller.radius = 0.28; // Bots um pouco menores
    this.controller.halfHeight = 0.55;
    this._createBotCollider();
    
    // Configuração de física personalizada
    this.tuning = { ...BOT_PHYSICS };
    
    this.yaw = Math.random() * Math.PI * 2;
    this.controller.yaw = this.yaw;
    this.character.root.rotation.y = this.yaw;
    
    // Posicionamento inicial
    this.controller.position.set(position.x, spawnY + this.controller.halfHeight + this.controller.radius, position.z);
    this.character.root.position.copy(this.controller.position);
    this.scene.add(this.character.root);

    // Se for dirigir, tenta pegar um carro
    if (this.mode === 'driving' && cars.length > 0) {
      this.targetCar = cars[Math.floor(Math.random() * cars.length)];
      // Simular entrada no carro (simplificado para bots)
      this.controller.velocity.set(0, 0, 0);
      this.character.root.position.copy(this.targetCar.body.translation());
      this.character.root.position.y += 0.8;
      this.character.root.rotation.y = this.targetCar.body.rotation().y;
    }
  }

  _createBotCollider() {
    const desc = this.RAPIER.ColliderDesc.capsule(this.controller.halfHeight, this.controller.radius)
      .setFriction(0.4)
      .setRestitution(0);
    if (this.controller.collider) {
      this.world.removeCollider(this.controller.collider, false);
    }
    this.controller.collider = this.world.createCollider(desc, this.controller.body);
  }

  step(dt) {
    if (this.mode === 'walking') {
      // Movimento aleatório (caminhando em todas as direções)
      const angle = Math.random() * Math.PI * 2;
      const moveX = Math.sin(angle);
      const moveZ = Math.cos(angle);
      const wantRun = Math.random() > 0.8;
      
      // Atualiza input simulado
      const input = {
        moveX, moveZ,
        run: wantRun,
        crouch: false,
        jumpPressed: Math.random() > 0.995,
        jumpHeld: false,
        cameraYaw: this.controller.yaw,
      };

      // Passo físico com física customizada
      const T = this.tuning;
      const wishLen = Math.hypot(moveX, moveZ);
      let targetSpeed = wantRun ? T.runSpeed : T.walkSpeed;
      targetSpeed *= wishLen;

      const targetVX = wishLen > 1e-4 ? (moveX / wishLen) * targetSpeed : 0;
      const targetVZ = wishLen > 1e-4 ? (moveZ / wishLen) * targetSpeed : 0;

      const accel = this.controller.grounded ? T.groundAccel : T.airAccel;
      const dx = targetVX - this.controller.velocity.x;
      const dz = targetVZ - this.controller.velocity.z;
      const dist = Math.hypot(dx, dz);
      const maxStep = accel * dt;
      if (dist > 1e-6) {
        if (dist <= maxStep) {
          this.controller.velocity.x = targetVX;
          this.controller.velocity.z = targetVZ;
        } else {
          this.controller.velocity.x += (dx / dist) * maxStep;
          this.controller.velocity.z += (dz / dist) * maxStep;
        }
      }

      // Alinhamento 100% para frente (como o jogador)
      if (wishLen > 0.08) {
        this.controller.yaw = Math.atan2(moveX, moveZ);
      }

      // Gravidade e pulo
      this.controller.velocity.y -= T.gravity * dt;
      if (this.controller.velocity.y < -32) this.controller.velocity.y = -32;
      
      if (this.controller.grounded && this.controller.velocity.y <= 0) {
        this.controller.velocity.y = -1.2;
      }

      // Movimento
      const desired = {
        x: this.controller.velocity.x * dt,
        y: this.controller.velocity.y * dt,
        z: this.controller.velocity.z * dt,
      };
      
      if (this.controller.velocity.y > 0) this.controller.controller.disableSnapToGround();
      else this.controller.controller.enableSnapToGround(0.4);

      this.controller.controller.computeColliderMovement(
        this.controller.collider, desired, undefined, undefined
      );
      const mv = this.controller.controller.computedMovement();
      
      this.controller.position.x += mv.x;
      this.controller.position.y += mv.y;
      this.controller.position.z += mv.z;
      this.controller.body.setNextKinematicTranslation({
        x: this.controller.position.x, y: this.controller.position.y, z: this.controller.position.z,
      });
      
      this.controller.grounded = this.controller.controller.computedGrounded();
      
      // Atualiza visual do bot
      const feetPos = new THREE.Vector3(
        this.controller.position.x,
        this.controller.position.y - this.controller.halfHeight - this.controller.radius,
        this.controller.position.z
      );
      
      this.character.update(dt, {
        position: feetPos,
        yaw: this.controller.yaw,
        speed: this.controller.speed,
        grounded: this.controller.grounded,
        vy: this.controller.velocity.y,
        crouchAmount: 0,
        landingImpact: 0,
        terrain: this.terrain,
        groundNormal: this.controller.groundNormal,
        cameraYaw: this.controller.yaw,
        cameraPitch: 0.14,
        turnLean: 0,
      });

      // Mudança aleatória de direção a cada 3 segundos
      this.timer += dt;
      if (this.timer > 3.0) {
        this.timer = 0;
        // Ocasionalmente entra em carro
        if (Math.random() > 0.7 && this.cars.length > 0) {
          this.mode = 'driving';
          this.targetCar = this.cars[Math.floor(Math.random() * this.cars.length)];
        }
      }

    } else if (this.mode === 'driving' && this.targetCar) {
      // Simulação de bot dirigindo
      const car = this.targetCar;
      const input = {
        moveZ: Math.random() > 0.3 ? 1 : -1, // acelera ou freia
        moveX: Math.random() * 0.5 - 0.25, // dirige
        jumpHeld: false,
      };
      
      car.update(dt, {
        throttle: input.moveZ,
        steer: -input.moveX,
        brake: 0,
        handbrake: false,
      });
      
      // Posiciona o bot no carro (sentado)
      const seatPos = car.seatPosition(new THREE.Vector3());
      const carYaw = car.body.rotation().y; // simplificado
      
      this.character.root.position.copy(seatPos);
      this.character.root.position.y += 0.6;
      this.character.root.rotation.y = carYaw;
      
      this.character.update(dt, {
        position: seatPos,
        yaw: carYaw,
        speed: 0,
        grounded: true,
        vy: 0,
        crouchAmount: 0,
        seated: 1,
        terrain: this.terrain,
        groundNormal: new THREE.Vector3(0, 1, 0),
        cameraYaw: carYaw,
        cameraPitch: 0.14,
        turnLean: 0,
      });
      
      // Ocasionalmente sai do carro
      if (this.timer > 5.0 && Math.random() > 0.9) {
        this.mode = 'walking';
        this.timer = 0;
      }
    }
  }

  syncVisual() {
    this.character.root.updateMatrixWorld(true);
  }
}
