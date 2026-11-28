// Animação de entrar/sair do carro: trajetória do personagem (caminhar até a
// porta, subir em arco até o banco), yaw, agachamento e peso da pose sentada.
// Fica isolado do laço principal para poder ser testado sem navegador.

import { angleDiff, clamp, lerp, smoothstep } from '../core/math.js';

export const ENTER_TIME = 1.3;
export const EXIT_TIME = 1.0;

const HALF_PI = Math.PI * 0.5;

/** Encurtando ângulos pelo caminho curto. */
const toward = (a, b, u) => a + angleDiff(a, b) * u;

/**
 * Calcula o estado do personagem num instante da manobra.
 * @param {'enter'|'exit'} kind
 * @param {number} T progresso 0..1
 * @param {object} ctx
 *   from: {x,y,z,yaw} posição inicial (a pé, ao entrar)
 *   door: {x,y,z}     ponto ao lado da porta do motorista
 *   seat: {x,y,z}     posição do root sentado
 *   carYaw: number    direção do carro
 *   heightAt(x,z)     altura do terreno
 */
export function maneuverPose(kind, T, ctx) {
  const enter = kind === 'enter';
  const t = clamp(T, 0, 1);
  const { from, door, seat, carYaw, heightAt } = ctx;
  const doorYaw = carYaw + HALF_PI;

  let x;
  let y;
  let z;
  let yaw;
  let crouch;
  let seated;
  let speed;

  if (enter) {
    const walkU = smoothstep(0.0, 0.34, t); // anda até a porta
    const climbU = smoothstep(0.3, 0.94, t); // sobe e desliza para o banco
    const px = lerp(from.x, door.x, walkU);
    const pz = lerp(from.z, door.z, walkU);
    const groundY = heightAt(px, pz);
    const py = lerp(from.y, groundY, walkU);
    // arco: o corpo sobe um pouco ao passar pela soleira e desce no assento
    const arc = Math.sin(Math.PI * climbU) * 0.24;
    x = lerp(px, seat.x, climbU);
    y = lerp(py, seat.y, climbU) + arc;
    z = lerp(pz, seat.z, climbU);
    // encara a porta para abrir, depois gira para a frente do carro
    yaw = toward(toward(from.yaw, doorYaw, walkU), carYaw, climbU);
    crouch = Math.sin(Math.PI * clamp((t - 0.16) / 0.6, 0, 1)) * 0.6;
    seated = smoothstep(0.58, 0.97, t);
    speed = (1 - smoothstep(0.3, 0.6, t)) * 1.45;
  } else {
    const climbU = smoothstep(0.0, 0.36, t); // sai do banco
    const walkU = smoothstep(0.34, 1.0, t); // e se afasta da porta
    // sai um pouco mais para o lado do carro, sem atravessar o chassi
    const outX = door.x + (door.x - seat.x) * 0.22;
    const outZ = door.z + (door.z - seat.z) * 0.22;
    const arc = Math.sin(Math.PI * (1 - climbU)) * 0.22;
    const stepX = lerp(seat.x, door.x, climbU);
    const stepZ = lerp(seat.z, door.z, climbU);
    const stepY = lerp(seat.y + arc, door.y, climbU);
    const px = lerp(stepX, outX, walkU);
    const pz = lerp(stepZ, outZ, walkU);
    const groundY = heightAt(px, pz);
    x = px;
    y = lerp(stepY, groundY, walkU);
    z = pz;
    yaw = toward(toward(carYaw, doorYaw, climbU), doorYaw, walkU);
    crouch = Math.sin(Math.PI * clamp((t - 0.02) / 0.5, 0, 1)) * 0.5;
    seated = 1 - smoothstep(0.02, 0.4, t);
    speed = smoothstep(0.55, 0.9, t) * 1.3;
  }

  return { x, y, z, yaw, crouch, seated, speed };
}

/** Parâmetros de câmera misturados entre "a pé" e "dirigindo". */
export function maneuverCamera(kind, T, foot, car) {
  const t = clamp(T, 0, 1);
  const u = kind === 'enter' ? smoothstep(0.1, 1.0, t) : 1 - smoothstep(0.0, 0.72, t);
  return {
    height: lerp(foot.height, car.height, u),
    shoulder: lerp(foot.shoulder, car.shoulder, u),
    distance: lerp(foot.distance, car.distance, u),
    fov: lerp(foot.fov, car.fov, u),
    u,
  };
}
