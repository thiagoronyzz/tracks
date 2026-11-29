// Ponto de entrada: monta o mundo, o personagem e o laço principal.

import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';

import { HUD } from './ui/hud.js';
import { StyleMenu } from './ui/styleMenu.js';
import { Input } from './core/input.js';
import { AudioEngine } from './audio/audio.js';
import { angleDiff, clamp, dampAngle, lerp, smoothstep } from './core/math.js';
import {
  makeGrassTextures,
  makeRoofTexture,
  makeWoodTexture,
  makePlasterTexture,
  makeStoneTexture,
  makeBarkTexture,
} from './world/textures.js';
import { Terrain } from './world/terrain.js';
import { Sky } from './world/sky.js';
import { Village } from './world/houses.js';
import { Scenery } from './world/props.js';
import { GrassField } from './world/grass.js';
import { Character, SEAT } from './character/character.js';
import { PlayerController, PHYS_DT, TUNING } from './character/controller.js';
import { ThirdPersonCamera } from './camera/thirdPerson.js';
import { Car, CAR_TUNING } from './vehicle/car.js';
import { ENTER_TIME, EXIT_TIME, maneuverCamera, maneuverPose } from './vehicle/maneuver.js';
import { Weapon, WEAPON } from './weapon/weapon.js';
import { PistolPickups } from './weapon/pickups.js';
import { BotManager } from './bots/bots.js'; // NOVO: Gerenciador de bots

  const hud = new HUD();
  const styleMenu = new StyleMenu({ scene, character, hud });
  const audio = new AudioEngine();
const isTouch = window.matchMedia('(pointer: coarse)').matches;
const isSmall = Math.min(window.innerWidth, window.innerHeight) < 720;

const MODELS = {
  avatar: '/models/avatar.glb',
  motion: '/models/motion_source.glb',
};

const state = {
  started: false,
  paused: true,
  quality: 2,
  averageFps: 60,
  everStarted: false,
};

// foot | entering | driving | exiting
const vehicle = { mode: 'foot', active: null, timer: 0, near: null };

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function showError(err) {
  const msg = err && (err.stack || err.message) ? err.stack || err.message : String(err);
  console.error(err);
  hud.showError(msg);
}

window.addEventListener('error', (e) => showError(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => showError(e.reason));

async function boot() {
  // ---- renderer -----------------------------------------------------------
  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSmall,
    powerPreference: 'high-performance',
    stencil: false,
  });
  const maxDpr = isTouch ? 1.7 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 3000);
  camera.position.set(0, 3.2, -6);

  hud.setProgress(0.04, 'iniciando a física…');
  await RAPIER.init();

  // ---- texturas -----------------------------------------------------------
  hud.setProgress(0.1, 'pintando as texturas do campo…');
  await nextFrame();
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const textures = {
    grass: makeGrassTextures({ size: 512, anisotropy }),
    roof: makeRoofTexture('#8f4433'),
    wood: makeWoodTexture('#6b4a30'),
    plaster: makePlasterTexture('#efe9dc'),
    stone: makeStoneTexture('#8f877a'),
    bark: makeBarkTexture('#5d4834'),
  };

  // ---- mundo --------------------------------------------------------------
  const world = new RAPIER.World({ x: 0, y: -TUNING.gravity, z: 0 });
  world.timestep = PHYS_DT;

  hud.setProgress(0.2, 'esculpindo morros e o campo…');
  await nextFrame();
  const terrain = new Terrain({ scene, world, RAPIER, anisotropy, textures });

  hud.setProgress(0.38, 'acendendo o sol…');
  await nextFrame();
  const sky = new Sky({
    scene,
    sunAzimuth: 52,
    sunElevation: 26,
    shadowMapSize: isTouch ? 1024 : 2048,
    shadows: true,
  });

  hud.setProgress(0.48, 'construindo as casas…');
  await nextFrame();
  const village = new Village({
    scene, world, RAPIER, terrain, textures,
    count: 13, anisotropy,
  });
  const occupied = village.houses.map((h) => ({ x: h.x, z: h.z, r: h.radius + 2.5 }));

  hud.setProgress(0.58, 'plantando árvores, pedras e cercas…');
  await nextFrame();
  const scenery = new Scenery({
    scene, world, RAPIER, terrain, textures, occupied, anisotropy,
  });

  hud.setProgress(0.7, 'semeando a grama…');
  await nextFrame();
  const grass = new GrassField({
    scene, terrain,
    count: isTouch ? 5200 : 10000,
    radius: isTouch ? 26 : 34,
    anisotropy,
  });

  hud.setProgress(0.74, 'estacionando os carros…');
  await nextFrame();
  const eventQueue = new RAPIER.EventQueue(true);
  const carSpots = [
    { x: 7.5, z: 4.5, yaw: -1.15, color: '#b6412f' },
    { x: -10.5, z: 8.0, yaw: 2.1, color: '#2f5d8c' },
    { x: 13.0, z: -8.5, yaw: 0.55, color: '#c9b13f' },
  ];
  const cars = carSpots.map((spot, i) => new Car({
    scene, world, RAPIER, terrain, eventQueue,
    position: { x: spot.x, y: terrain.heightAt(spot.x, spot.z), z: spot.z },
    yaw: spot.yaw,
    color: spot.color,
    name: 'carro ' + (i + 1),
  }));
  for (const c of cars) {
    c.onImpact = ({ force }) => {
      audio.crash(force / 9000);
      cam.addShake(Math.min(0.55, force / 260000));
    };
    c.onDeath = () => {
      audio.explosion();
      hud.toast('o motor fundiu — o carro pegou fogo', 3200);
    };
  }

  hud.setProgress(0.78, 'carregando o personagem…');
  const { avatar, motion } = await Character.load({
    avatarUrl: MODELS.avatar,
    motionUrl: MODELS.motion,
    onProgress: (p) => hud.setProgress(0.76 + p * 0.12, 'carregando o personagem…'),
  });

  hud.setProgress(0.9, 'ajustando a animação e a física do personagem…');
  await nextFrame();
  const character = new Character({ avatar, motion, scene });

  const controller = new PlayerController({
    RAPIER, world, terrain, spawn: { x: 0, z: -2 },
  });
  controller.yaw = 0;

  const cam = new ThirdPersonCamera({
    camera, world, RAPIER, terrain, playerCollider: controller.collider,
  });
  cam.yaw = Math.PI; // começa olhando o personagem de frente
  cam.pitch = 0.14;
  cam.desiredDistance = isTouch ? 4.6 : 4.0;

  character.footstepCallback = (info) => {
    audio.footstep(info);
  };

  // ---- pistolas espalhadas pelo vale, bots e sistema de tiro ---------------------
  hud.setProgress(0.95, 'espalhando as pistolas pelo campo…');
  await nextFrame();
  const pickups = new PistolPickups({
    scene,
    terrain,
    count: 48,
    radius: 96,
    center: { x: 0, z: 0 },
    houses: village.houses,
    firstAt: { x: 0.6, z: 2.6 }, // à vista quando o jogo começa
  });
  const weapon = new Weapon({
    scene, camera, RAPIER, world, terrain, audio, cars,
    houses: village.houses,
    playerCollider: controller.collider,
  });
  const weaponState = { aiming: false, nearPickup: null, shots: 0 };

  // ---- BOTS (NOVO) ---------------------------------------------------------
  // Nota: o botManager é instanciado após os carros e o personagem
  const botManager = new BotManager({
    scene, world, RAPIER, terrain, textures,
    characterModel: MODELS.avatar,
    motionModel: MODELS.motion,
    count: 12, // 12 bots
    occupied,
    cars,
  });

  // ---- entrada ------------------------------------------------------------
  const input = new Input({
    domElement: canvas,
    onPointerLockChange: (locked) => {
      if (!locked && state.everStarted && !state.paused && !input.dragLook && !isTouch) {
        pauseGame();
      }
    },
    onAction: (code) => {
      if (code === 'KeyH') hud.toggleHelp();
      if (code === 'KeyM') {
        audio.setEnabled(!audio.enabled);
        hud.toast(audio.enabled ? 'som ligado' : 'som desligado', 1400);
      }
      if (code === 'KeyK') {
        styleMenu.toggle();
      }
      if (code === 'KeyL') {
        styleMenu.apply();
      }
      if (code === 'KeyF') {
  });
  input.dragLook = isTouch;
  if (isTouch) {
    input.touch.active = true;
    hud.setTouchMode(true);
    bindTouchControls(input);
  }

  const carGround = new THREE.Vector3();
  const carQuat = new THREE.Quaternion();
  const carEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  function carYawOf(c) {
    const r = c.body.rotation();
    carQuat.set(r.x, r.y, r.z, r.w);
    return carEuler.setFromQuaternion(carQuat, 'YXZ').y;
  }

  // ---------- entrar / sair do carro (animação de verdade) -------------------
  const _vDoor = new THREE.Vector3();
  const _vSeat = new THREE.Vector3();
  const _vRoot = new THREE.Vector3();
  const _vUpCar = new THREE.Vector3();
  const FOOT_CAM = { height: 1.42, shoulder: 0.42, distance: 4.0, fov: 62 };
  const CAR_CAM = { height: 1.12, shoulder: 0, distance: 7.4, fov: 66 };

  function carUp(c, out) {
    const r = c.body.rotation();
    carQuat.set(r.x, r.y, r.z, r.w);
    return out.set(0, 1, 0).applyQuaternion(carQuat);
  }

  /** Posição do root do personagem sentado: o quadril fica sobre o assento. */
  function seatRootOf(c, out = _vSeat) {
    c.seatPosition(out);
    carUp(c, _vUpCar);
    out.addScaledVector(_vUpCar, -(character.measure.hipY - SEAT.hipDrop) - 0.02);
    return out;
  }

  function beginManeuver(kind, c) {
    vehicle.mode = kind === 'enter' ? 'entering' : 'exiting';
    vehicle.active = c;
    vehicle.closedDoor = false;
    vehicle.maneuver = {
      kind,
      t: 0,
      dur: kind === 'enter' ? ENTER_TIME : EXIT_TIME,
      from: {
        x: controller.position.x,
        y: controller.position.y - controller.halfHeight - controller.radius,
        z: controller.position.z,
        yaw: controller.yaw,
      },
    };
    c.openDoor('left', true);
    audio.door?.(true);
    hud.setCarPrompt(null);
    if (controller.collider?.setEnabled) controller.collider.setEnabled(false);
    controller.velocity.set(0, 0, 0);
  }

  const shortAngle = (a, b, u) => a + angleDiff(a, b) * u;

  /** Avança a animação de entrar/sair: caminhada, arco para dentro, pose sentada. */
  function updateManeuver(dt) {
    const m = vehicle.maneuver;
    const c = vehicle.active;
    if (!m || !c) { vehicle.maneuver = null; return; }
    m.t = Math.min(m.dur, m.t + dt);
    const T = m.t / m.dur;
    const enter = m.kind === 'enter';

    const seat = seatRootOf(c, _vSeat);
    const door = c.exitPosition(_vDoor);
    const pose = maneuverPose(m.kind, T, {
      from: m.from,
      door,
      seat,
      carYaw: carYawOf(c),
      heightAt: (x, z) => terrain.heightAt(x, z),
    });
    _vRoot.set(pose.x, pose.y, pose.z);

    character.update(dt, {
      position: _vRoot,
      yaw: pose.yaw,
      speed: pose.speed,
      grounded: true,
      vy: 0,
      crouchAmount: pose.crouch,
      seated: pose.seated,
      terrain,
      groundNormal: controller.groundNormal,
      cameraYaw: cam.yaw,
      cameraPitch: cam.pitch,
      turnLean: 0,
    });

    // câmera acompanha a transição (aproxima/afasta suavemente)
    const cams = maneuverCamera(m.kind, T, FOOT_CAM, CAR_CAM);
    cam.height = cams.height;
    cam.shoulder = cams.shoulder;
    cam.desiredDistance = cams.distance;
    cam.baseFov = cams.fov;

    // porta fecha assim que o corpo está dentro (ou abre ao começar a sair)
    if (enter && T > 0.9 && !vehicle.closedDoor) {
      vehicle.closedDoor = true;
      c.openDoor('left', false);
      audio.door?.(false);
    }
    if (enter && T > 0.78 && vehicle.mode === 'entering') {
      // motorista já no banco: liga o motor antes do fim da animação
      vehicle.engineStarted = true;
    }
    if (enter && vehicle.engineStarted && !vehicle.engineOn) {
      vehicle.engineOn = true;
      audio.startEngine();
      hud.setDriving(true);
    }

    if (m.t >= m.dur - 1e-4) {
      if (enter) finishEnter();
      else finishExit();
    }
    return _vRoot;
  }

  function enterVehicle(c) {
    if (!c || vehicle.mode !== 'foot') return;
    const t = c.body.translation();
    if (Math.hypot(t.x - controller.position.x, t.z - controller.position.z) > 4.2) return;
    vehicle.near = null;
    vehicle.engineOn = false;
    beginManeuver('enter', c);
    hud.toast('entrando no carro…', 1200);
  }

  function finishEnter() {
    const c = vehicle.active;
    vehicle.maneuver = null;
    if (!c) { vehicle.mode = 'foot'; return; }
    c.openDoor('left', false);
    vehicle.mode = 'driving';
    controller.velocity.set(0, 0, 0);
    if (controller.collider?.setEnabled) controller.collider.setEnabled(false);
    cam.height = 1.12;
    cam.shoulder = 0;
    cam.desiredDistance = 7.4;
    cam.baseFov = 66;
    cam.yaw = carYawOf(c);
    if (!vehicle.engineOn) {
      vehicle.engineOn = true;
      audio.startEngine();
    }
    hud.setDriving(true);
    hud.toast('W/S acelera e freia · A/D dirige · Espaço freio de mão', 3200);
  }

  function exitVehicle() {
    const c = vehicle.active;
    if (!c || vehicle.mode !== 'driving') return;
    if (c.speedKmh > 22) {
      hud.toast('pare o carro para descer', 1500);
      return;
    }
    audio.stopEngine();
    vehicle.engineOn = false;
    beginManeuver('exit', c);
  }

  function finishExit() {
    const c = vehicle.active;
    vehicle.maneuver = null;
    if (!c) { vehicle.mode = 'foot'; return; }
    const p = c.exitPosition();
    controller.respawn(p.x + (p.x - c.body.translation().x) * 0.2, p.z + (p.z - c.body.translation().z) * 0.2);
    controller.yaw = carYawOf(c) + Math.PI * 0.5;
    if (controller.collider?.setEnabled) controller.collider.setEnabled(true);
    cam.height = 1.42;
    cam.shoulder = 0.42;
    cam.desiredDistance = 4.0;
    cam.baseFov = 62;
    vehicle.mode = 'foot';
    vehicle.active = null;
    if (!vehicle.closedDoor) {
      vehicle.closedDoor = true;
      c.openDoor('left', false);
      audio.door?.(false);
    }
  }


  function nearestCar() {
    let best = null;
    let bestD = 3.4;
    for (const c of cars) {
      const t = c.body.translation();
      const d = Math.hypot(t.x - controller.position.x, t.z - controller.position.z);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  function startGame() {
    if (!state.everStarted) {
      state.everStarted = true;
      hud.hideStart();
      hud.showGame();
      hud.toggleHelp(false);
    }
    hud.hidePause();
    state.started = true;
    state.paused = false;
    audio.init();
    audio.resume();
    if (!isTouch) {
      try {
        input.requestPointerLock();
      } catch (e) { /* alguns navegadores bloqueiam; cai no arrastar */ }
      window.setTimeout(() => {
        if (!input.pointerLocked) {
          input.dragLook = true;
          hud.toast('arraste com o mouse para olhar ao redor', 3600);
        }
      }, 400);
    }
  }

  function pauseGame() {
    if (!state.everStarted || state.paused) return;
    state.paused = true;
    hud.showPause();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  document.getElementById('play')?.addEventListener('click', startGame);
  document.getElementById('resume')?.addEventListener('click', startGame);
  document.getElementById('pause')?.addEventListener('click', (e) => {
    if (e.target.id === 'pause') startGame();
  });
  document.getElementById('start')?.addEventListener('click', (e) => {
    if (e.target.id === 'start') startGame();
  });

  // ---- laço ---------------------------------------------------------------
  const prevFeet = new THREE.Vector3();
  const curFeet = new THREE.Vector3();
  const feetPos = new THREE.Vector3();
  let prevYaw = controller.yaw;
  let yawRender = controller.yaw;
  let accumulator = 0;
  let time = 0;
  let orbit = Math.PI;
  let turnLean = 0;
  let last = performance.now();
  let fpsTimer = 0;
  let fpsFrames = 0;
  let qualityCooldown = 0;
  let lowFpsTime = 0;
  let statusTimer = 0;

  function currentFeet(out) {
    return out.set(
      controller.position.x,
      controller.position.y - controller.halfHeight - controller.radius,
      controller.position.z
    );
  }

  currentFeet(prevFeet);
  currentFeet(curFeet);

  function frame(now) {
    requestAnimationFrame(frame);
    const rawDt = (now - last) / 1000;
    last = now;
    const dt = clamp(rawDt, 0.0002, 0.05);
    time += dt;

    // fps médio
    fpsTimer += rawDt;
    fpsFrames++;
    if (fpsTimer > 0.5) {
      const fps = fpsFrames / fpsTimer;
      state.averageFps = state.averageFps * 0.5 + fps * 0.5;
      hud.setFps(state.averageFps);
      fpsTimer = 0;
      fpsFrames = 0;
    }

    const inp = input.poll();
    if (inp.lookDx || inp.lookDy) cam.look(inp.lookDx, inp.lookDy);

    // mira (botão direito) só a pé
    const canAim = vehicle.mode === 'foot' && weapon.equipped && state.everStarted && !state.paused;
    weaponState.aiming = canAim && !!inp.aimHeld;
    if (inp.wheel) cam.zoom(inp.wheel);

    prevFeet.copy(curFeet);
    prevYaw = controller.yaw;
    const active = state.everStarted && !state.paused;

    const driving = vehicle.mode === 'driving' && !!vehicle.active;
    const activeCar = vehicle.mode === 'driving' || vehicle.mode === 'entering' || vehicle.mode === 'exiting'
      ? vehicle.active : null;

    if (active) {
      if (vehicle.maneuver) updateManeuver(dt);

      accumulator += dt;
      let steps = 0;
      while (accumulator >= PHYS_DT && steps < 6) {
        if (vehicle.mode === 'foot') {
          controller.step(PHYS_DT, {
            moveX: inp.moveX,
            moveZ: inp.moveZ,
            run: inp.run,
            crouch: inp.crouch,
            jumpPressed: steps === 0 ? inp.jumpPressed : false,
            jumpHeld: inp.jumpHeld,
            cameraYaw: cam.yaw,
          });
        }
        for (const c of cars) {
          if (driving && c === activeCar) {
            c.update(PHYS_DT, {
              throttle: inp.moveZ,
              steer: -inp.moveX,
              brake: 0,
              handbrake: inp.jumpHeld,
            });
          } else {
            c.update(PHYS_DT, {});
          }
        }
        // ATUALIZAÇÃO: Bots também atualizam a cada passo físico
        botManager.update(PHYS_DT);

        world.step(eventQueue);
        for (const c of cars) c.handleContactEvents(eventQueue);
        accumulator -= PHYS_DT;
        steps++;
      }
      if (steps === 6) accumulator = 0;
      for (const c of cars) c.syncVisual();
      // Bots sincronizam visualmente
      botManager.syncVisual();

      // ---- tiro ----
      if (vehicle.mode === 'foot' && weapon.equipped) {
        if (inp.firePressed || (inp.fireHeld && weapon.ammo > 0)) {
          const shot = weapon.fire();
          if (shot && !shot.empty) {
            weaponState.shots++;
            cam.addRecoil(WEAPON.recoilKick);
            cam.addShake(WEAPON.recoilShake);
            if (shot.point) hud.hitMarker(shot.surface === 'metal');
          } else if (shot?.empty && inp.firePressed && !weaponState.emptyNotified) {
            weaponState.emptyNotified = true;
            hud.toast(weapon.reserve > 0 ? 'carregador vazio — recarregando' : 'sem munição — ache outra pistola', 1600);
          }
        }
        if (weapon.ammo > 0) weaponState.emptyNotified = false;
        if (weapon.ammo === 0 && !weapon.reloading && weapon.reserve > 0) weapon.startReload();
      }

      if (controller.justLanded) {
        audio.land(controller.justLanded.impact);
        cam.addShake(controller.justLanded.impact * 0.7);
        controller.justLanded = null;
      }
      if (controller.justJumped) {
        audio.jump();
        controller.justJumped = false;
      }
    } else {
      accumulator = 0;
      if (!state.everStarted) {
        orbit += dt * 0.18;
        cam.yaw = orbit;
        cam.pitch = 0.16;
      }
      for (const c of cars) c.syncVisual();
      botManager.syncVisual();
    }

    currentFeet(curFeet);
    const alpha = active ? clamp(accumulator / PHYS_DT, 0, 1) : 1;
    feetPos.lerpVectors(prevFeet, curFeet, alpha);
    const yawDelta = dampAngle(prevYaw, controller.yaw, 1000, 1);
    yawRender = prevYaw + yawDelta * alpha;
    turnLean = lerp(turnLean, clamp(yawDelta / Math.max(dt, 0.001) * 0.22, -1, 1), 1 - Math.exp(-6 * dt));

    if (driving && activeCar) {
      // motorista visível no banco, mãos no volante
      seatRootOf(activeCar, _vRoot);
      character.update(dt, {
        position: _vRoot,
        yaw: carYawOf(activeCar),
        speed: 0,
        grounded: true,
        vy: 0,
        crouchAmount: 0,
        seated: 1,
        cameraYaw: cam.yaw,
        cameraPitch: cam.pitch,
      });
    } else if (!vehicle.maneuver) {
      character.update(dt, {
        position: feetPos,
        yaw: yawRender,
        aim: weapon.equipped ? (weaponState.aiming ? 1 : 0.45) : 0,
        aimPitch: cam.aimPitch,
        speed: vehicle.mode === 'foot' ? controller.speed : 0,
        grounded: controller.grounded,
        vy: controller.velocity.y,
        crouchAmount: controller.crouchAmount,
        landingImpact: controller.landingImpact,
        terrain,
        groundNormal: controller.groundNormal,
        cameraYaw: cam.yaw,
        cameraPitch: cam.pitch,
        turnLean,
      });
    }

    // alvo da câmera: personagem a pé ou o carro
    let camFeet = vehicle.maneuver ? _vRoot : feetPos;
    let camYawTarget = vehicle.maneuver ? character.root.rotation.y : yawRender;
    let camSpeed = controller.speed;
    let camPhase = character.phase ?? 0;
    if (driving) {
      const t = activeCar.body.translation();
      carGround.set(t.x, t.y, t.z);
      camFeet = carGround;
      camYawTarget = carYawOf(activeCar);
      camSpeed = Math.abs(activeCar.forwardSpeed);
      camPhase = 0;
    }

    cam.playerCollider = driving ? activeCar.collider : controller.collider;
    cam.update(dt, {
      feetPos: camFeet,
      yaw: camYawTarget,
      speed: camSpeed,
      grounded: driving ? true : controller.grounded,
      landingImpact: 0,
      phase: camPhase,
    });

    // pistola na mão + efeitos
    weapon.update(dt, {
      character,
      aiming: weaponState.aiming,
      driving: vehicle.mode !== 'foot',
      camera: cam,
    });
    pickups.update(dt, time, controller.position);

    // aviso de coleta
    const near = vehicle.mode === 'foot' ? pickups.nearest(controller.position, 2.6) : null;
    if ((near?.item || null) !== (weaponState.nearPickup?.item || null)) {
      weaponState.nearPickup = near;
      hud.setPickupPrompt(near ? `pegar pistola (${pickups.remaining} no campo)` : null);
    }

    grass.update(time, camFeet);
    sky.update(dt, camera, camFeet, time);
    if (driving) {
      const rpm = Math.min(1, 0.14 + (camSpeed / CAR_TUNING.maxSpeed) * 0.86);
      if (activeCar.dead) {
        if (!activeCar.engineSilenced) {
          activeCar.engineSilenced = true;
          audio.stopEngine();
        }
      } else {
        audio.setEngine(rpm, Math.abs(inp.moveZ));
      }
      audio.update(0);
    } else {
      audio.update(camSpeed);
    }

    // ---- HUD --------------------------------------------------------------
    statusTimer += dt;
    if (statusTimer > 0.25) {
      statusTimer = 0;
      hud.setAmmo(weapon.equipped && !driving ? weapon.hudState() : null);
      hud.setCrosshair(weaponState.aiming, weapon.equipped);
      if (driving) {
        hud.setStamina(controller.stamina, false);
        hud.setCarPrompt(null);
        hud.setSpeed(activeCar.speedKmh, activeCar.health, activeCar.dead);
        hud.setStatus(activeCar.dead ? 'motor fundido' : activeCar.health < 0.5 ? 'carro avariado' : 'dirigindo');
      } else {
        hud.setDriving(false);
        const showStamina = controller.stamina < 0.995 || (inp.run && controller.speed > TUNING.walkSpeed * 1.1);
        hud.setStamina(controller.stamina, showStamina);
        let status = 'parado';
        if (!controller.grounded) status = 'no ar';
        else if (controller.crouching) status = controller.speed > 0.3 ? 'andando agachado' : 'agachado';
        else if (controller.speed > TUNING.walkSpeed * 1.15) status = 'correndo';
        else if (controller.speed > 0.4) status = 'andando';
        hud.setStatus(status);
        if (vehicle.mode === 'foot' && state.everStarted) {
          vehicle.near = nearestCar();
          hud.setCarPrompt(vehicle.near ? 'entrar no carro' : null);
        }
      }
      if (input.touch.active) updateKnob(input);
    }

    // ---- qualidade adaptativa --------------------------------------------
    qualityCooldown -= dt;
    if (state.averageFps < 42) lowFpsTime += dt;
    else lowFpsTime = Math.max(0, lowFpsTime - dt * 0.5);

    if (lowFpsTime > 2.5 && qualityCooldown <= 0) {
      lowFpsTime = 0;
      qualityCooldown = 3;
      if (state.quality === 2) {
        state.quality = 1;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
        grass.setVisible(false);
      } else if (state.quality === 1) {
        state.quality = 0;
        renderer.shadowMap.enabled = false;
        sky.setShadows(false);
        renderer.setPixelRatio(1);
        hud.toast('modo de desempenho ativado', 2000);
      }
    }

    renderer.render(scene, camera);
  }

  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  }
  window.addEventListener('resize', onResize);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseGame();
  });

  // primeiro frame (compila shaders antes de liberar o jogo)
  hud.setProgress(0.97, 'compilando o cenário…');
  await nextFrame();
  renderer.compile(scene, camera);
  hud.setProgress(1, 'pronto');
  window.setTimeout(() => {
    hud.loadingDone();
    hud.showStart();
    // Abre o menu de estilo no início para o jogador escolher
    styleMenu.toggle();
  }, 180);

  input.dragLook = isTouch;
  last = performance.now();
  requestAnimationFrame(frame);

  // expõe para depuração no console
  window.__game = { scene, camera, renderer, terrain, controller, character, grass, sky, world, state, cars, vehicle, bots: botManager, styleMenu };
}

function bindTouchControls(input) {
  const btnJump = document.getElementById('btnJump');
  const btnRun = document.getElementById('btnRun');
  const btnCrouch = document.getElementById('btnCrouch');
  btnJump?.addEventListener('touchstart', (e) => {
    e.preventDefault();
    input.jumpPressed = true;
    input.jumpHeld = true;
  });
  btnJump?.addEventListener('touchend', () => { input.jumpHeld = false; });
  btnJump?.addEventListener('mousedown', () => { input.jumpPressed = true; input.jumpHeld = true; });
  btnJump?.addEventListener('mouseup', () => { input.jumpHeld = false; });
  btnRun?.addEventListener('click', () => {
    input.run = !input.run;
    btnRun.style.background = input.run ? 'rgba(200,224,138,0.35)' : 'rgba(10,14,16,0.55)';
  });
  btnCrouch?.addEventListener('click', () => {
    input.crouch = !input.crouch;
    btnCrouch.style.background = input.crouch ? 'rgba(200,224,138,0.35)' : 'rgba(10,14,16,0.55)';
  });
  const btnFire = document.getElementById('btnFire');
  const btnAim = document.getElementById('btnAim');
  const btnPick = document.getElementById('btnPick');
  const holdFire = (e) => { e.preventDefault(); input.touchFire = true; input.firePressed = true; };
  const releaseFire = () => { input.touchFire = false; };
  btnFire?.addEventListener('touchstart', holdFire, { passive: false });
  btnFire?.addEventListener('touchend', releaseFire);
  btnFire?.addEventListener('mousedown', holdFire);
  btnFire?.addEventListener('mouseup', releaseFire);
  btnAim?.addEventListener('click', () => {
    input.touchAim = !input.touchAim;
    btnAim.style.background = input.touchAim ? 'rgba(200,224,138,0.35)' : 'rgba(10,14,16,0.55)';
  });
  btnPick?.addEventListener('click', () => { input.pickPressed = true; });
  // ---- pistolas espalhadas pelo vale e sistema de tiro ---------------------
  hud.setProgress(0.95, 'espalhando as pistolas pelo campo…');
  await nextFrame();
  const pickups = new PistolPickups({
    scene,
    terrain,
    count: 48,
    radius: 96,
    center: { x: 0, z: 0 },
    houses: village.houses,
    firstAt: { x: 0.6, z: 2.6 }, // à vista quando o jogo começa
  });
  const weapon = new Weapon({
    scene, camera, RAPIER, world, terrain, audio, cars,
    houses: village.houses,
    playerCollider: controller.collider,
  });
  const weaponState = { aiming: false, nearPickup: null, shots: 0 };

  // ---- BOTS (NOVO) ---------------------------------------------------------
  // Nota: o botManager é instanciado após os carros e o personagem
  const botManager = new BotManager({
    scene, world, RAPIER, terrain, textures,
    characterModel: MODELS.avatar,
    motionModel: MODELS.motion,
    count: 12, // 12 bots
    occupied,
    cars,
  });

  // ---- entrada ------------------------------------------------------------
  const input = new Input({
    domElement: canvas,
    onPointerLockChange: (locked) => {
      if (!locked && state.everStarted && !state.paused && !input.dragLook && !isTouch) {
        pauseGame();
      }
    },
    onAction: (code) => {
      if (code === 'KeyH') hud.toggleHelp();
      if (code === 'KeyM') {
        audio.setEnabled(!audio.enabled);
        hud.toast(audio.enabled ? 'som ligado' : 'som desligado', 1400);
      }
      if (code === 'KeyK') {
        styleMenu.toggle();
      }
      if (code === 'KeyL') {
        styleMenu.apply();
      }
