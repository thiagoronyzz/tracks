// Pistola 9 mm modelada peça por peça (aço, polímero e cano polido).
// Sistema local: cano ao longo de +Z, topo em +Y, lado direito em +X.
// Origem no punho (onde a mão segura), como uma arma real.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const PISTOL_DIMS = {
  length: 0.19, // ~19 cm (9 mm compacta)
  height: 0.132,
  width: 0.030,
  barrelLength: 0.108,
  muzzleZ: 0.104,
  slideY: 0.047,
};

const METAL = { color: 0x2f3439, metalness: 0.92, roughness: 0.33 };
const POLYMER = { color: 0x16181b, metalness: 0.12, roughness: 0.62 };
const STEEL = { color: 0x9aa2a9, metalness: 1.0, roughness: 0.16 };
const BLACK = { color: 0x08090a, metalness: 0.3, roughness: 0.5 };

const nonIndexed = (list) => list.map((g) => (g.index ? g.toNonIndexed() : g));

function mat(o) {
  return new THREE.MeshStandardMaterial({ ...o, side: THREE.FrontSide });
}

/** Caixa com um leve chanfro nas arestas (visual mais "usinado"). */
function bevelBox(w, h, d, bevel = 0.0035) {
  const g = new THREE.BoxGeometry(w, h, d, 1, 1, 1);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    // puxa os cantos extremos para dentro -> chanfro barato
    v.x *= 1 - bevel;
    v.z *= 1 - bevel * 1.6;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Monta a pistola. Devolve o grupo com partes animáveis:
 * slide (retrocede no tiro), trigger, muzzle (ponto de saída do projétil),
 * port (porta de ejeção da cápsula).
 */
export function buildPistol({ scale = 1 } = {}) {
  const mSlide = mat(METAL);
  const mPoly = mat(POLYMER);
  const mSteel = mat(STEEL);
  const mBlack = mat(BLACK);

  const slideParts = [];
  const frameParts = [];
  const steelParts = [];

  // ---- ferrolho (slide) ----
  const slideLen = 0.176;
  const slideH = 0.034;
  const slideY = PISTOL_DIMS.slideY;
  const slideZ = 0.014;
  const slide = bevelBox(0.0295, slideH, slideLen, 0.012);
  slide.translate(0, slideY, slideZ);
  slideParts.push(slide);

  // topo levemente abaulado
  const top = new THREE.CylinderGeometry(0.0148, 0.0148, slideLen, 12, 1, false, 0, Math.PI);
  top.rotateZ(Math.PI / 2);
  top.rotateY(Math.PI / 2);
  top.scale(1, 0.55, 1);
  top.translate(0, slideY + slideH * 0.5, slideZ);
  slideParts.push(top);

  // serrilhas traseiras do ferrolho
  for (let i = 0; i < 7; i++) {
    const z = -0.048 + i * 0.0085;
    for (const side of [-1, 1]) {
      const g = bevelBox(0.0022, 0.021, 0.0045, 0.05);
      g.translate(side * 0.0148, slideY + 0.001, z);
      slideParts.push(g);
    }
  }

  // janela de ejeção (escura, lado direito)
  const port = bevelBox(0.002, 0.017, 0.042, 0.02);
  port.translate(0.0142, slideY + 0.008, 0.024);
  const portMeshGeo = port;

  // miras
  const frontSight = bevelBox(0.0035, 0.006, 0.006, 0.08);
  frontSight.translate(0, slideY + slideH * 0.5 + 0.003, 0.094);
  slideParts.push(frontSight);
  for (const side of [-1, 1]) {
    const rs = bevelBox(0.0075, 0.0065, 0.007, 0.06);
    rs.translate(side * 0.0075, slideY + slideH * 0.5 + 0.0032, -0.056);
    slideParts.push(rs);
  }

  // ---- armação (frame) ----
  const frame = bevelBox(0.0265, 0.023, 0.152, 0.02);
  frame.translate(0, 0.019, 0.012);
  frameParts.push(frame);

  // trilhos de deslizamento
  for (const side of [-1, 1]) {
    const rail = bevelBox(0.0025, 0.006, 0.09, 0.05);
    rail.translate(side * 0.0135, 0.032, 0.028);
    frameParts.push(rail);
  }

  // guarda-mato
  const guard = new THREE.TorusGeometry(0.0215, 0.0035, 8, 18, Math.PI * 1.05);
  guard.rotateY(Math.PI / 2);
  guard.rotateX(Math.PI * 0.02);
  guard.scale(0.72, 1.0, 1.06);
  guard.translate(0, -0.004, 0.026);
  frameParts.push(guard);

  // gatilho
  const trigger = bevelBox(0.0062, 0.019, 0.0072, 0.05);
  trigger.translate(0, 0.002, 0.014);
  trigger.rotateX(-0.22);
  frameParts.push(trigger);

  // punho (inclinação de ~19°, como numa pistola real)
  const grip = bevelBox(0.0275, 0.108, 0.046, 0.06);
  grip.rotateX(0.335);
  grip.translate(0, -0.033, -0.049);
  frameParts.push(grip);

  // costas do punho arredondadas + apoio do polegar
  const backstrap = new THREE.CylinderGeometry(0.0138, 0.0152, 0.1, 10, 1, false, -Math.PI * 0.45, Math.PI * 0.9);
  backstrap.rotateX(0.335);
  backstrap.scale(1, 1, 0.92);
  backstrap.translate(0, -0.033, -0.068);
  frameParts.push(backstrap);

  // painéis de aderência (borracha) dos dois lados
  for (const side of [-1, 1]) {
    const panel = bevelBox(0.0035, 0.078, 0.034, 0.08);
    panel.rotateX(0.335);
    panel.translate(side * 0.0138, -0.032, -0.05);
    frameParts.push(panel);
  }

  // base do carregador
  const magBase = bevelBox(0.029, 0.007, 0.05, 0.05);
  magBase.rotateX(0.335);
  magBase.translate(0, -0.086, -0.066);
  frameParts.push(magBase);
  const magazine = bevelBox(0.024, 0.012, 0.042, 0.05);
  magazine.rotateX(0.335);
  magazine.translate(0, -0.079, -0.064);
  frameParts.push(magazine); // some na recarga

  // ---- cano e partes polidas ----
  const barrel = new THREE.CylinderGeometry(0.0088, 0.0088, 0.016, 14);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(0, slideY, 0.1);
  steelParts.push(barrel);
  const bore = new THREE.CylinderGeometry(0.0058, 0.0058, 0.02, 10);
  bore.rotateX(Math.PI / 2);
  bore.translate(0, slideY, 0.101);
  const boreMesh = new THREE.Mesh(bore, mBlack);

  // guia da mola recuperadora (embaixo do cano)
  const rod = new THREE.CylinderGeometry(0.0042, 0.0042, 0.02, 8);
  rod.rotateX(Math.PI / 2);
  rod.translate(0, 0.03, 0.094);
  steelParts.push(rod);

  // ---- junta geometrias por material (poucos draw calls) ----
  const group = new THREE.Group();
  group.name = 'pistola';
  const slideGroup = new THREE.Group();
  slideGroup.name = 'ferrolho';
  group.add(slideGroup);

  const slideMesh = new THREE.Mesh(mergeGeometries(nonIndexed(slideParts)), mSlide);
  slideMesh.castShadow = true;
  slideGroup.add(slideMesh);
  slideGroup.add(new THREE.Mesh(portMeshGeo, mBlack));

  const frameMesh = new THREE.Mesh(mergeGeometries(nonIndexed(frameParts)), mPoly);
  frameMesh.castShadow = true;
  group.add(frameMesh);

  const steelMesh = new THREE.Mesh(mergeGeometries(nonIndexed(steelParts)), mSteel);
  group.add(steelMesh);
  group.add(boreMesh);

  // âncoras
  const muzzle = new THREE.Object3D();
  muzzle.name = 'boca-do-cano';
  muzzle.position.set(0, slideY, PISTOL_DIMS.muzzleZ);
  group.add(muzzle);

  const ejection = new THREE.Object3D();
  ejection.name = 'ejeção';
  ejection.position.set(0.016, slideY + 0.01, 0.02);
  group.add(ejection);

  const gripPoint = new THREE.Object3D();
  gripPoint.name = 'empunhadura';
  gripPoint.position.set(0, -0.03, -0.05);
  group.add(gripPoint);

  group.scale.setScalar(scale);
  group.traverse((o) => {
    o.frustumCulled = false;
    if (o.isMesh) o.castShadow = true;
  });

  return {
    group,
    slide: slideGroup,
    trigger: null,
    muzzle,
    ejection,
    gripPoint,
    materials: { slide: mSlide, polymer: mPoly, steel: mSteel, black: mBlack },
    /** Retrocesso do ferrolho: 0 = fechado, 1 = todo atrás. */
    setSlideBack(u) {
      slideGroup.position.z = -0.026 * u;
    },
    setTrigger(u) {
      // o gatilho é parte da geometria fundida; simula pelo ferrolho + inclinação
      group.rotation.x = u * 0.05;
    },
  };
}

/** Versão leve (uma malha só) para as pistolas caídas no chão. */
export function buildPistolDropped() {
  const body = buildPistol();
  const merged = [];
  body.group.updateMatrixWorld(true);
  body.group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    merged.push(g);
  });
  const geo = mergeGeometries(nonIndexed(merged));
  const material = new THREE.MeshStandardMaterial({
    color: 0x2b3036, metalness: 0.85, roughness: 0.38,
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.name = 'pistola-caida';
  return mesh;
}
