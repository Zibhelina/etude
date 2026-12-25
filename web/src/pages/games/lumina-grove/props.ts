// Shrine props, optical beams, interaction sparks, and selection ring for Lumina Grove.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { BLUE, GREEN, LENS_HALF, MIRROR_HALF, PRISM_R, RED, WHITE, type Piece, type Target, type TraceResult } from "./optics";
import { createBeamMaterial, createMoonConeMaterial, createSparkMaterial, type GroveUniforms } from "./shaders";
import {
  BEAM_Y,
  MEADOW_Y,
  TAU,
  addContactShadow,
  addMesh,
  bandColor,
  buildPedestal,
  createGlowSprite,
  lathe,
  starGeometry,
  stoneGeometry,
  taperedTube,
  type GroveMaterials,
} from "./geometry";

export const RING_R = 1.08;
export const RING_Y = MEADOW_Y + 0.05;
const MAX_SEGMENTS = 320;
const MAX_HITS = 48;
const SPARKS_PER_HIT = 9;

export interface Disposable {
  dispose: () => void;
}

export interface PieceView {
  piece: Piece;
  group: THREE.Group;
  turner: THREE.Group;
  /** Angle the piece is easing toward. */
  goal: number;
  /** Unsnapped angle accumulated from input. */
  raw: number;
  held: boolean;
}

export interface TargetView {
  target: Target;
  crystal: THREE.Mesh;
  crystalMat: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
  pool: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  wave: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  invite: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  color: THREE.Color;
  dormant: THREE.Color;
  awake: THREE.Color;
  /** 0 dormant glass, 1 lit glass. */
  wake: number;
  charge: number;
  lit: boolean;
  litAt: number;
}

export interface PropContext {
  levelGroup: THREE.Group;
  mats: GroveMaterials;
  glowTex: THREE.Texture;
  u: GroveUniforms;
  rng: () => number;
  trash: Disposable[];
  emitterOrbs: THREE.Mesh[];
}

// ---------------------------------------------------------------- beams & sparks

export function buildBeams(scene: THREE.Scene, u: GroveUniforms): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const attr = (size: number) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SEGMENTS * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  geo.setAttribute("aStart", attr(3));
  geo.setAttribute("aEnd", attr(3));
  geo.setAttribute("aColor", attr(3));
  geo.setAttribute("aInfo", attr(4));
  geo.instanceCount = 0;
  for (const flat of [true, false]) {
    const mesh = new THREE.Mesh(geo, createBeamMaterial(u, flat));
    mesh.frustumCulled = false;
    mesh.renderOrder = flat ? 2 : 5;
    scene.add(mesh);
  }
  return geo;
}

export function buildSparks(
  scene: THREE.Scene,
  u: GroveUniforms,
  glowTex: THREE.Texture,
  pixelScale: { value: number },
  rng: () => number,
): THREE.BufferGeometry {
  const n = MAX_HITS * SPARKS_PER_HIT;
  const geo = new THREE.BufferGeometry();
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) seed.set([rng(), rng(), rng(), i % SPARKS_PER_HIT === 0 ? 2 : 0], i * 4);
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));
  geo.setDrawRange(0, 0);
  const pts = new THREE.Points(geo, createSparkMaterial(u, glowTex, pixelScale));
  pts.frustumCulled = false;
  pts.renderOrder = 7;
  scene.add(pts);
  return geo;
}

export function uploadBeams(beamGeo: THREE.InstancedBufferGeometry, sparkGeo: THREE.BufferGeometry, trace: TraceResult): void {
  const start = beamGeo.getAttribute("aStart");
  const end = beamGeo.getAttribute("aEnd");
  const color = beamGeo.getAttribute("aColor");
  const info = beamGeo.getAttribute("aInfo");
  const segs = trace.segments;
  const n = Math.min(segs.length, MAX_SEGMENTS);
  for (let i = 0; i < n; i++) {
    const s = segs[i];
    const c = bandColor(s.mask);
    start.setXYZ(i, s.x0, BEAM_Y, s.z0);
    end.setXYZ(i, s.x1, BEAM_Y, s.z1);
    color.setXYZ(i, c.r, c.g, c.b);
    // Separated colours carry a third of the light but should still sing.
    info.setXYZW(i, s.dist, s.power * (s.mask === WHITE ? 1 : 1.35) * (s.insideGlass ? 0.6 : 1), s.sub, s.open ? 1 : 0);
  }
  beamGeo.instanceCount = n;
  for (const a of [start, end, color, info]) a.needsUpdate = true;

  const pos = sparkGeo.getAttribute("position");
  const sc = sparkGeo.getAttribute("aColor");
  let k = 0;
  for (const hit of trace.interactions) {
    if (hit.sub !== 0 || k >= MAX_HITS) continue;
    const c = bandColor(hit.mask);
    for (let j = 0; j < SPARKS_PER_HIT; j++) {
      pos.setXYZ(k * SPARKS_PER_HIT + j, hit.x, BEAM_Y, hit.z);
      sc.setXYZ(k * SPARKS_PER_HIT + j, c.r, c.g, c.b);
    }
    k++;
  }
  sparkGeo.setDrawRange(0, k * SPARKS_PER_HIT);
  pos.needsUpdate = true;
  sc.needsUpdate = true;
}

// ---------------------------------------------------------------- shrine props

export function buildPiece(ctx: PropContext, piece: Piece): PieceView {
  const { mats, rng, trash, levelGroup } = ctx;
  const group = new THREE.Group();
  group.position.set(piece.x, 0, piece.z);
  buildPedestal(group, 0.46, 0.42, mats, rng);
  const turner = new THREE.Group();
  turner.rotation.y = -piece.angle;
  group.add(turner);
  addMesh(new THREE.CylinderGeometry(0.34, 0.38, 0.07, 24), mats.brass, turner, 0, 0.45, 0);
  const own = <T extends Disposable>(m: T): T => {
    trash.push(m);
    return m;
  };
  const fork = (half: number) => {
    const arc = new THREE.TorusGeometry(half + 0.09, 0.034, 8, 30, Math.PI).rotateZ(Math.PI);
    addMesh(arc, mats.brass, turner, 0, BEAM_Y, 0);
    for (const s of [-1, 1]) addMesh(new THREE.SphereGeometry(0.075, 14, 10), mats.brass, turner, s * (half + 0.06), BEAM_Y, 0);
  };

  if (piece.kind === "mirror") {
    fork(MIRROR_HALF);
    addMesh(new THREE.TorusGeometry(MIRROR_HALF + 0.01, 0.036, 12, 56), mats.brass, turner, 0, BEAM_Y, 0);
    addMesh(new THREE.CylinderGeometry(MIRROR_HALF - 0.02, MIRROR_HALF - 0.02, 0.03, 44).rotateX(Math.PI / 2), mats.silver, turner, 0, BEAM_Y, 0);
    const crest = addMesh(starGeometry(0.1), mats.gold, turner, 0, BEAM_Y + MIRROR_HALF + 0.09, -0.01);
    crest.rotation.z = Math.PI / 5;
  } else if (piece.kind === "lens") {
    fork(LENS_HALF);
    addMesh(new THREE.TorusGeometry(LENS_HALF, 0.045, 12, 44), mats.brass, turner, 0, BEAM_Y, 0);
    const glass = own(new THREE.MeshPhysicalMaterial({ color: "#aee8ff", transparent: true, opacity: 0.34, roughness: 0.03, metalness: 0, clearcoat: 1, envMapIntensity: 3, emissive: "#3a7ab8", emissiveIntensity: 0.25, depthWrite: false }));
    const bulge = addMesh(new THREE.SphereGeometry(LENS_HALF - 0.02, 40, 26), glass, turner, 0, BEAM_Y, 0, false);
    bulge.scale.z = 0.24;
    bulge.renderOrder = 4;
  } else if (piece.kind === "gate") {
    const tint = bandColor(piece.mask ?? WHITE);
    const post = (x: number) => addMesh(new RoundedBoxGeometry(0.13, 1.12, 0.2, 3, 0.04), mats.stone, turner, x, 1.02, 0);
    post(-0.66);
    post(0.66);
    const arch = new THREE.TorusGeometry(0.66, 0.075, 10, 26, Math.PI);
    addMesh(arch, mats.stone, turner, 0, 1.55, 0).scale.y = 0.62;
    const pane = own(new THREE.MeshPhysicalMaterial({ color: tint, transparent: true, opacity: 0.4, roughness: 0.08, clearcoat: 1, envMapIntensity: 2.2, emissive: tint, emissiveIntensity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    const shape = new THREE.Shape();
    shape.moveTo(-0.6, 0.5);
    shape.lineTo(0.6, 0.5);
    shape.lineTo(0.6, 1.55);
    shape.absellipse(0, 1.55, 0.6, 0.37, 0, Math.PI, false, 0);
    addMesh(new THREE.ShapeGeometry(shape, 18), pane, turner, 0, 0, 0, false).renderOrder = 4;
    addMesh(new THREE.OctahedronGeometry(0.1), own(new THREE.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: 1.6 })), turner, 0, 2.05, 0, false);
  } else {
    const h = 1.02;
    const y = 0.55 + h / 2;
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU;
      const claw = addMesh(new THREE.ConeGeometry(0.055, 0.3, 6), mats.brass, turner, Math.cos(a) * PRISM_R * 0.88, 0.6, Math.sin(a) * PRISM_R * 0.88);
      claw.rotation.set(Math.sin(a) * -0.3, 0, Math.cos(a) * 0.3);
    }
    addMesh(new THREE.CylinderGeometry(PRISM_R * 0.98, PRISM_R * 0.8, 0.07, 3, 1, false, Math.PI / 2), mats.brass, turner, 0, 0.52, 0);
    const glass = own(new THREE.MeshPhysicalMaterial({
      color: "#d9ccff", transparent: true, opacity: 0.36, roughness: 0.02, metalness: 0, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.6,
      envMapIntensity: 4, emissive: "#7a5cff", emissiveIntensity: 0.16, flatShading: true, depthWrite: false, side: THREE.DoubleSide,
    }));
    addMesh(new THREE.CylinderGeometry(PRISM_R, PRISM_R, h, 3, 1, false, Math.PI / 2), glass, turner, 0, y, 0, false).renderOrder = 4;
    addMesh(new THREE.CylinderGeometry(0.02, PRISM_R * 0.98, 0.26, 3, 1, true, Math.PI / 2), glass, turner, 0, y + h / 2 + 0.13, 0, false).renderOrder = 4;
    // Glowing edges keep the triangle legible against bright grass.
    const edge = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 1.02, 1.5), transparent: true, opacity: 0.75 }));
    const rod = (a: THREE.Vector3, b: THREE.Vector3) => addMesh(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.013, 5), edge, turner, 0, 0, 0, false);
    const at = (k: number, yy: number, r = PRISM_R) => new THREE.Vector3(Math.cos((k / 3) * TAU) * r, yy, Math.sin((k / 3) * TAU) * r);
    const top = y + h / 2;
    for (let k = 0; k < 3; k++) {
      rod(at(k, 0.55), at(k, top));
      rod(at(k, top), at(k + 1, top));
      rod(at(k, top), new THREE.Vector3(0, top + 0.26, 0));
    }
  }
  levelGroup.add(group);
  return { piece, group, turner, goal: piece.angle, raw: piece.angle, held: false };
}

export function buildTarget(ctx: PropContext, target: Target): TargetView {
  const { mats, glowTex, rng, trash, levelGroup } = ctx;
  const g = new THREE.Group();
  g.position.set(target.x, 0, target.z);
  levelGroup.add(g);
  const white = target.mask === WHITE;
  const color = white ? new THREE.Color(1, target.focus ? 0.38 : 0.5, target.focus ? 0.06 : 0.09) : bandColor(target.mask);
  const awake = color.clone().lerp(new THREE.Color("#ffffff"), 0.12);
  // Coloured lanterns keep a trace of hue in the smoke, so the match can be read before they wake.
  const dormant = new THREE.Color("#15132c").lerp(color, white ? 0 : 0.1);
  const crystalMat = new THREE.MeshStandardMaterial({ color: dormant, emissive: color, emissiveIntensity: 0, roughness: 0.15, metalness: 0.1, flatShading: !white, envMapIntensity: 0.7 });
  trash.push(crystalMat);
  let geo: THREE.BufferGeometry;
  // One silhouette per colour, so the match never depends on hue alone.
  if (target.focus) geo = stoneGeometry(5, 2, 0.1).scale(0.27, 0.32, 0.27);
  else if (target.mask === RED) geo = new THREE.OctahedronGeometry(0.29).scale(0.9, 1.15, 0.9);
  else if (target.mask === GREEN) geo = new THREE.CylinderGeometry(0.21, 0.21, 0.44, 6);
  else if (target.mask === BLUE) geo = lathe([[0.001, -0.24], [0.17, -0.17], [0.23, -0.03], [0.15, 0.14], [0.05, 0.28], [0.001, 0.36]], 9);
  else geo = new THREE.SphereGeometry(0.25, 26, 20);

  const bowl = target.focus ? 1.25 : 1;
  buildPedestal(g, 0.34 * bowl, 0.5, mats, rng);
  addMesh(lathe([[0.08, 0.5], [0.1, 0.62], [0.24 * bowl, 0.74], [0.32 * bowl, 0.86], [0.28 * bowl, 0.87], [0.14, 0.78], [0.001, 0.76]], 20), target.focus ? mats.stone : mats.brass, g);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    const r = 0.31 * bowl;
    const pts = [new THREE.Vector3(r * 0.9, 0.84, 0), new THREE.Vector3(r * 1.32, 1.12, 0), new THREE.Vector3(r * 1.1, 1.4, 0), new THREE.Vector3(r * 0.45, 1.56, 0)];
    addMesh(taperedTube(pts, 0.03, 0.012, 6, 10), mats.brass, g).rotation.y = a;
  }
  addMesh(new THREE.TorusGeometry(0.13 * bowl, 0.02, 6, 20).rotateX(Math.PI / 2), mats.brass, g, 0, 1.56, 0);
  const crystal = addMesh(geo, crystalMat, g, 0, BEAM_Y, 0);
  const glow = createGlowSprite(glowTex, color, 1, 0);
  glow.position.y = BEAM_Y;
  glow.renderOrder = 6;
  g.add(glow);
  const flatMat = () => {
    const m = new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    trash.push(m);
    return m;
  };
  trash.push(glow.material);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2), flatMat());
  pool.position.y = 0.2;
  pool.renderOrder = 2;
  const waveMat = flatMat();
  waveMat.map = null;
  const wave = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2), waveMat);
  wave.position.y = 0.36;
  wave.renderOrder = 3;
  const inviteMat = flatMat();
  inviteMat.map = null;
  if (white) inviteMat.color = new THREE.Color("#8fa6ff");
  const invite = new THREE.Mesh(new THREE.RingGeometry(0.8, 0.835, 72).rotateX(-Math.PI / 2), inviteMat);
  invite.position.y = MEADOW_Y + 0.04;
  invite.renderOrder = 3;
  g.add(pool, wave, invite);
  return { target, crystal, crystalMat, glow, pool, wave, invite, color, dormant, awake, wake: 0, charge: 0, lit: false, litAt: -99 };
}

export function buildEmitter(ctx: PropContext, x: number, z: number, angle: number): void {
  const { mats, glowTex, u, trash, levelGroup, emitterOrbs } = ctx;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  levelGroup.add(g);
  addContactShadow(g, mats, 2);
  addMesh(new THREE.CylinderGeometry(0.95, 1.05, 0.16, 8), mats.stone, g, 0, 0.08, 0);
  addMesh(new THREE.CylinderGeometry(0.7, 0.8, 0.18, 8), mats.stone, g, 0, 0.25, 0);
  addMesh(lathe([[0.42, 0.33], [0.3, 0.42], [0.25, 0.62], [0.36, 0.76], [0.42, 0.8], [0.001, 0.8]], 18), mats.stone, g);
  const turner = new THREE.Group();
  turner.rotation.y = -angle;
  g.add(turner);
  // Crescent cradle, open toward the beam.
  const crescent = new THREE.TorusGeometry(0.47, 0.06, 10, 36, Math.PI * 1.45).rotateZ(Math.PI * 0.275);
  addMesh(crescent, mats.brass, turner, 0, BEAM_Y, 0).rotation.y = 0;
  const orb = addMesh(new THREE.SphereGeometry(0.29, 32, 24), mats.orb, g, 0, BEAM_Y, 0, false);
  emitterOrbs.push(orb);
  const halo = createGlowSprite(glowTex, "#ffb070", 1.9, 0.3);
  halo.position.y = BEAM_Y;
  g.add(halo);
  trash.push(halo.material);
  const coneMat = createMoonConeMaterial(u);
  trash.push(coneMat);
  const cone = addMesh(new THREE.CylinderGeometry(1.15, 0.34, 8, 40, 1, true).translate(0, 4, 0), coneMat, g, 0, 0.7, 0, false);
  cone.rotation.set(-0.16, 0, 0.2);
  cone.renderOrder = 3;
  const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, color: "#ffa060", transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending });
  trash.push(poolMat);
  addMesh(new THREE.PlaneGeometry(4.6, 4.6).rotateX(-Math.PI / 2), poolMat, g, 0, 0.36, 0, false).renderOrder = 2;
}

export function buildMonolith(ctx: PropContext, x: number, z: number, r: number, i: number): void {
  const { mats, levelGroup } = ctx;
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  g.rotation.y = i * 1.3 + x;
  levelGroup.add(g);
  addContactShadow(g, mats, r * 2.3);
  // Three leaning slabs, stacked wide to narrow.
  [[1.62, 0.86, 0.4], [1.42, 0.78, 1.16], [1.14, 0.52, 1.76]].forEach(([w, h, y], k) => {
    const slab = addMesh(new RoundedBoxGeometry(w * r, h, w * r * 0.86, 4, 0.13), mats.stone, g, (k - 1) * 0.04, y, 0);
    slab.rotation.set((k - 1) * 0.03, k * 0.24, 0.035 * (k % 2 ? -1 : 1));
  });
  const moss = addMesh(stoneGeometry(i + 5, 2, 0.13), mats.moss, g, 0.05, 2.02, 0);
  moss.scale.set(r * 0.56, 0.12, r * 0.48);
  const side = addMesh(stoneGeometry(i + 2.2, 2, 0.14), mats.stone, g, r * 0.72, 0.18, r * 0.5);
  side.scale.setScalar(0.32);
}

/** Rotation ring lying on the grass around the piece in hand. */
export function buildRing(ringMat: THREE.MeshBasicMaterial): THREE.Group {
  const g = new THREE.Group();
  const mesh = (geo: THREE.BufferGeometry, x = 0, z = 0) => {
    const m = new THREE.Mesh(geo, ringMat);
    m.position.set(x, 0, z);
    m.renderOrder = 4;
    g.add(m);
    return m;
  };
  mesh(new THREE.RingGeometry(RING_R - 0.022, RING_R + 0.022, 96).rotateX(-Math.PI / 2));
  for (const s of [-1, 1]) mesh(new THREE.SphereGeometry(0.085, 16, 12), s * RING_R);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU;
    const tick = mesh(new THREE.PlaneGeometry(k % 6 ? 0.06 : 0.12, 0.016).rotateX(-Math.PI / 2), Math.cos(a) * (RING_R - 0.11), Math.sin(a) * (RING_R - 0.11));
    tick.rotation.y = -a;
  }
  g.visible = false;
  return g;
}

/** Follows the selected piece, or whispers around a hovered one. */
export function poseRing(ring: THREE.Group, mat: THREE.MeshBasicMaterial, view: PieceView | null, selected: boolean, time: number): void {
  ring.visible = view !== null;
  if (!view) return;
  ring.position.set(view.piece.x, RING_Y, view.piece.z);
  ring.rotation.y = -view.piece.angle;
  const s = 1 + Math.sin(time * 3) * 0.012;
  ring.scale.set(s, 1, s);
  mat.color.set(view.held ? "#ffe9a8" : "#ffb765").multiplyScalar(view.held ? 1.9 : 1.05);
  mat.opacity = selected ? 1 : 0.4;
}

/** Smoked glass while dormant, radiant once lit. */
export function animateTarget(t: TargetView, i: number, time: number, light: THREE.PointLight | undefined): void {
  const since = time - t.litAt;
  const burst = t.lit ? Math.exp(-since * 2.4) : 0;
  const pulse = 1 + Math.sin(time * 3 + i * 2) * 0.07;
  const glow = t.lit ? 1 : t.charge * 0.22;
  t.wake += ((t.lit ? 1 : t.charge * 0.25) - t.wake) * 0.14;
  t.crystalMat.color.copy(t.dormant).lerp(t.awake, t.wake);
  t.crystalMat.envMapIntensity = 0.7 + t.wake * 1.3;
  t.crystalMat.emissiveIntensity = (t.lit ? 1.05 * pulse : t.charge * 0.25) + burst * 3;
  t.glow.material.opacity = Math.min(1, glow * 0.34 * pulse + burst * 0.45);
  t.glow.scale.setScalar(1.3 + glow * 1.7 + burst * 3);
  t.pool.material.opacity = glow * 0.34 * pulse + burst * 0.25;
  t.crystal.rotation.y = time * (t.lit ? 0.9 : 0.25) + i;
  t.crystal.position.y = BEAM_Y + (t.lit ? Math.sin(time * 2 + i) * 0.03 : 0);
  // One slow breath on the ground says "bring light here", then leaves once the lantern wakes.
  const breath = 0.5 + 0.5 * Math.sin(time * 1.8 + i * 1.3);
  t.invite.visible = !t.lit;
  t.invite.scale.setScalar(0.94 + breath * 0.1);
  t.invite.material.opacity = 0.22 + breath * 0.4;
  t.wave.visible = t.lit && since < 1.4;
  t.wave.scale.setScalar(0.4 + since * 3.4);
  t.wave.material.opacity = Math.max(0, 1 - since / 1.4) * 0.8;
  if (light) light.intensity = glow * 3.4 * pulse + burst * 5;
}
