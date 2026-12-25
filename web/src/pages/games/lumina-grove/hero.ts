// Procedural mage character rig, movement, collision, and lantern animation for Lumina Grove.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { angleDelta, type Level, type Piece } from "./optics";
import { TAU, addMesh, createGlowSprite, lathe, mapleLeafGeometry, starGeometry, taperedTube, type GroveMaterials } from "./geometry";
import type { PieceView, TargetView } from "./props";

const HERO_SPEED = 3.1;

export type HeroRig = ReturnType<typeof buildHeroRig>;

export interface HeroUpdateContext {
  dt: number;
  time: number;
  azimuth: number;
  keys: ReadonlySet<string>;
  heroMode: boolean;
  selectedPiece: Piece | null;
  pieces: readonly PieceView[];
  targets: readonly TargetView[];
  level: Level | null;
  heroLight: THREE.PointLight;
  playerPosUniform: THREE.Vector3;
  onStep: () => void;
}

function buildHeroRig(mats: GroveMaterials, glowTex: THREE.Texture) {
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const root = new THREE.Group();
  root.scale.setScalar(1.22);
  const body = new THREE.Group();
  root.add(body);

  addMesh(lathe([[0.001, 0.12], [0.34, 0.09], [0.39, 0.12], [0.375, 0.22], [0.31, 0.4], [0.24, 0.56], [0.15, 0.7], [0.001, 0.74]], 28), mats.cloak, body);
  const hem = addMesh(new THREE.TorusGeometry(0.385, 0.028, 8, 32).rotateX(Math.PI / 2), mats.gold, body, 0, 0.12, 0);
  addMesh(new THREE.TorusGeometry(0.3, 0.026, 8, 28).rotateX(Math.PI / 2), mats.leather, body, 0, 0.42, 0);
  addMesh(new RoundedBoxGeometry(0.09, 0.075, 0.03, 2, 0.012), mats.gold, body, 0, 0.42, 0.315);
  addMesh(new RoundedBoxGeometry(0.13, 0.13, 0.07, 2, 0.02), mats.leather, body, -0.27, 0.36, 0.13);
  const feet = [-1, 1].map((s) => {
    const f = addMesh(new THREE.SphereGeometry(0.1, 14, 10), mats.leather, root, s * 0.13, 0.06, 0.05);
    f.scale.set(0.8, 0.62, 1.3);
    return f;
  });

  const head = new THREE.Group();
  head.position.y = 0.82;
  body.add(head);
  addMesh(new THREE.SphereGeometry(0.2, 22, 16), mats.shadowFace, head);
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.75, 0.85) });
  const eyes = [-1, 1].map((s) => {
    const e = addMesh(new THREE.SphereGeometry(0.036, 12, 10), eyeMat, head, s * 0.072, 0.0, 0.185, false);
    e.scale.set(0.85, 1.3, 0.5);
    return e;
  });

  const hat = new THREE.Group();
  hat.position.y = 0.1;
  hat.rotation.x = -0.27;
  head.add(hat);
  const wave = (a: number) => Math.sin(a * 2 + 0.6) * 0.045 + Math.sin(a * 3) * 0.022;
  const brimPos: number[] = [];
  const brimIdx: number[] = [];
  const R = 40;
  const rows = 6;
  for (const side of [1, -1]) {
    const base = brimPos.length / 3;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      const r = 0.16 + t * 0.46;
      for (let j = 0; j <= R; j++) {
        const a = (j / R) * TAU;
        brimPos.push(Math.cos(a) * r, 0.05 * (1 - t) * (1 - t) - t * t * 0.05 + wave(a) * t * t + side * 0.012 * (1 - t * 0.6), Math.sin(a) * r);
        if (i < rows && j < R) {
          const k = base + i * (R + 1) + j;
          if (side > 0) brimIdx.push(k, k + 1, k + R + 1, k + 1, k + R + 2, k + R + 1);
          else brimIdx.push(k, k + R + 1, k + 1, k + 1, k + R + 1, k + R + 2);
        }
      }
    }
  }
  const brim = new THREE.BufferGeometry();
  brim.setAttribute("position", new THREE.Float32BufferAttribute(brimPos, 3));
  brim.setIndex(brimIdx);
  brim.computeVertexNormals();
  addMesh(brim, mats.hat, hat);
  const rimLine = new THREE.CatmullRomCurve3(Array.from({ length: 28 }, (_, i) => {
    const a = (i / 28) * TAU;
    return V(Math.cos(a) * 0.62, -0.05 + wave(a), Math.sin(a) * 0.62);
  }), true);
  addMesh(new THREE.TubeGeometry(rimLine, 64, 0.022, 7, true), mats.gold, hat);
  const cone = new THREE.Group();
  hat.add(cone);
  addMesh(taperedTube([V(0, 0, 0), V(0, 0.2, 0), V(0, 0.42, -0.04), V(0.02, 0.64, -0.16), V(0.05, 0.74, -0.36), V(0.06, 0.7, -0.5)], 0.265, 0.018, 18, 22, 0.025), mats.hat, cone);
  addMesh(new THREE.CylinderGeometry(0.248, 0.275, 0.085, 26, 1, true), mats.teal, hat, 0, 0.07, 0);
  addMesh(new THREE.TorusGeometry(0.252, 0.012, 6, 28).rotateX(Math.PI / 2), mats.gold, hat, 0, 0.116, 0);
  const tipStar = addMesh(starGeometry(0.06), mats.starGlow, cone, 0.06, 0.66, -0.52, false);
  const pinned = addMesh(mapleLeafGeometry(), new THREE.MeshStandardMaterial({ color: "#ff5a26", emissive: "#7a1a08", side: THREE.DoubleSide, roughness: 0.8 }), hat, 0.17, 0.13, 0.21);
  pinned.scale.setScalar(0.17);
  pinned.rotation.set(-0.3, 0.6, 0.5);

  addMesh(new THREE.TorusGeometry(0.165, 0.06, 10, 24).rotateX(Math.PI / 2), mats.teal, body, 0, 0.69, 0);
  const scarfRows = 10;
  const scarfGeo = new THREE.BufferGeometry();
  scarfGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(scarfRows * 2 * 3), 3));
  const si: number[] = [];
  for (let i = 0; i < scarfRows - 1; i++) si.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  scarfGeo.setIndex(si);
  const scarf = addMesh(scarfGeo, mats.teal, body, 0.08, 0.7, -0.15);
  scarf.frustumCulled = false;

  const arm = (s: number) => {
    const g = new THREE.Group();
    g.position.set(s * 0.17, 0.62, 0.02);
    addMesh(taperedTube([V(0, 0, 0), V(s * 0.09, -0.1, 0.03), V(s * 0.13, -0.22, 0.07)], 0.075, 0.1, 10, 7), mats.cloak, g);
    addMesh(new THREE.TorusGeometry(0.095, 0.016, 6, 16).rotateX(Math.PI / 2), mats.gold, g, s * 0.13, -0.225, 0.07);
    addMesh(new THREE.SphereGeometry(0.055, 12, 10), mats.shadowFace, g, s * 0.135, -0.26, 0.08);
    body.add(g);
    return g;
  };
  const armL = arm(1);
  const armR = arm(-1);

  // Brass hand-lantern, swinging from the raised right hand.
  const lamp = new THREE.Group();
  lamp.position.set(-0.135, -0.27, 0.09);
  armR.add(lamp);
  addMesh(new THREE.TorusGeometry(0.055, 0.009, 6, 16), mats.brass, lamp, 0, -0.045, 0, false);
  addMesh(new THREE.ConeGeometry(0.095, 0.08, 6), mats.brass, lamp, 0, -0.13, 0);
  addMesh(new THREE.SphereGeometry(0.062, 14, 10), mats.lampGlass, lamp, 0, -0.235, 0, false);
  for (let k = 0; k < 6; k++) addMesh(new THREE.CylinderGeometry(0.007, 0.007, 0.15, 4), mats.brass, lamp, Math.cos((k / 6) * TAU) * 0.078, -0.235, Math.sin((k / 6) * TAU) * 0.078, false);
  addMesh(new THREE.CylinderGeometry(0.085, 0.095, 0.03, 6), mats.brass, lamp, 0, -0.315, 0);
  const lampGlow = createGlowSprite(glowTex, "#ff9a3c", 1.05, 0.55);
  lampGlow.position.y = -0.235;
  lamp.add(lampGlow);

  const poolMat = new THREE.MeshBasicMaterial({ map: glowTex, color: "#ff8a3a", transparent: true, opacity: 0.26, depthWrite: false, blending: THREE.AdditiveBlending });
  const pool = addMesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), poolMat, root, 0, 0.09, 0.1, false);
  pool.renderOrder = 2;
  return { root, body, head, hat, cone, feet, eyes, scarf, armL, armR, lamp, lampGlow, hem, tipStar };
}

export class HeroController {
  readonly rig: HeroRig;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  walkGoal: THREE.Vector3 | null = null;
  private yaw = 0;
  private walkPhase = 0;
  private blink = 0;
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();

  constructor(mats: GroveMaterials, glowTex: THREE.Texture) {
    this.rig = buildHeroRig(mats, glowTex);
  }

  reset(x: number, z: number): void {
    this.pos.set(x, 0, z);
    this.vel.set(0, 0, 0);
    this.walkGoal = null;
  }

  approach(p: Piece): void {
    const dx = this.pos.x - p.x;
    const dz = this.pos.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d > 1.9) this.walkGoal = new THREE.Vector3(p.x + (dx / d) * 1.35, 0, p.z + (dz / d) * 1.35);
  }

  update(ctx: HeroUpdateContext): void {
    const { dt, time, azimuth, keys, heroMode, selectedPiece, pieces, targets, level, heroLight, playerPosUniform, onStep } = ctx;
    const wish = this.v1.set(0, 0, 0);
    const ix = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
    const iy = (keys.has("down") ? 1 : 0) - (keys.has("up") ? 1 : 0);
    if (ix || iy) {
      this.walkGoal = null;
      // Screen-relative, whatever way the camera faces.
      const c = Math.cos(azimuth);
      const s = Math.sin(azimuth);
      wish.set(ix * c + iy * s, 0, -ix * s + iy * c).normalize();
    } else if (this.walkGoal) {
      wish.copy(this.walkGoal).sub(this.pos).setY(0);
      const d = wish.length();
      if (d < 0.08) {
        this.walkGoal = null;
        wish.set(0, 0, 0);
      } else wish.multiplyScalar(Math.min(1, d / 0.5) / d);
    }
    this.vel.lerp(wish.multiplyScalar(HERO_SPEED), 1 - Math.exp(-dt * 10));
    const before = this.v2.copy(this.pos);
    this.pos.addScaledVector(this.vel, dt);
    this.collide(pieces, targets, level);
    const speed = dt > 0 ? before.distanceTo(this.pos) / dt : 0;
    if (this.walkGoal && speed < 0.12 && this.vel.length() > 1) this.walkGoal = null;

    const pace = Math.min(1, speed / HERO_SPEED);
    if (speed > 0.15) {
      const yaw = Math.atan2(this.vel.x, this.vel.z);
      this.yaw += angleDelta(yaw, this.yaw) * (1 - Math.exp(-dt * 12));
    } else if (selectedPiece && !heroMode) {
      if (Math.hypot(selectedPiece.x - this.pos.x, selectedPiece.z - this.pos.z) < 2.2) {
        this.yaw += angleDelta(Math.atan2(selectedPiece.x - this.pos.x, selectedPiece.z - this.pos.z), this.yaw) * (1 - Math.exp(-dt * 5));
      }
    }

    const phase0 = Math.floor(this.walkPhase / Math.PI);
    this.walkPhase += dt * speed * 4.1;
    if (pace > 0.2 && Math.floor(this.walkPhase / Math.PI) !== phase0) onStep();
    const s = Math.sin(this.walkPhase);
    const breath = Math.sin(time * 2.1);
    const rig = this.rig;
    const hop = Math.abs(s) * 0.075 * pace;
    rig.root.position.set(this.pos.x, 0.05, this.pos.z);
    rig.root.rotation.y = this.yaw;
    rig.body.position.y = hop + breath * 0.008;
    const squash = 1 + (Math.abs(s) - 0.5) * 0.09 * pace + breath * 0.012;
    rig.body.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
    rig.body.rotation.set(0.16 * pace, 0, s * 0.075 * pace);
    rig.head.rotation.set(-0.1 * pace + breath * 0.02, Math.sin(time * 0.6) * 0.16 * (1 - pace), -s * 0.05 * pace);
    rig.cone.rotation.set(-0.16 * pace + Math.sin(time * 1.7) * 0.04, 0, Math.sin(time * 1.3) * 0.045 + s * 0.09 * pace);
    rig.feet.forEach((f, i) => {
      const q = s * (i ? 1 : -1);
      f.position.z = 0.05 + q * 0.17 * pace;
      f.position.y = 0.06 + Math.max(0, Math.cos(this.walkPhase) * (i ? 1 : -1)) * 0.1 * pace;
    });
    rig.armL.rotation.x = -s * 0.65 * pace;
    rig.armR.rotation.x = -0.85 + Math.sin(time * 1.9) * 0.05 + s * 0.12 * pace;
    rig.lamp.rotation.x = 0.85 + Math.sin(time * 2.6) * 0.09 - s * 0.24 * pace;
    rig.lamp.rotation.z = Math.sin(time * 2.1) * 0.08 + Math.cos(this.walkPhase) * 0.16 * pace;
    this.blink = (this.blink + dt) % 3.8;
    const lid = this.blink > 3.66 ? 0.12 : 1;
    for (const e of rig.eyes) e.scale.y = 1.3 * lid;

    const sp = rig.scarf.geometry.getAttribute("position");
    for (let i = 0; i < sp.count / 2; i++) {
      const t = i / (sp.count / 2 - 1);
      const lift = -0.3 + 0.36 * pace;
      const f = Math.sin(time * (4 + pace * 5) - t * 5) * 0.07 * t;
      const y = t * lift + f * 0.6;
      const z = -t * (0.2 + 0.36 * pace);
      const w = 0.055 + t * 0.03;
      sp.setXYZ(i * 2, f - w * 0.5, y + w, z);
      sp.setXYZ(i * 2 + 1, f + w * 0.5, y - w, z);
    }
    sp.needsUpdate = true;
    rig.scarf.geometry.computeVertexNormals();

    const flicker = 1 + Math.sin(time * 11) * 0.04 + Math.sin(time * 17.3) * 0.03;
    rig.lamp.getWorldPosition(heroLight.position);
    heroLight.position.y -= 0.12;
    heroLight.intensity = 5.2 * flicker;
    rig.lampGlow.material.opacity = 0.5 * flicker;
    playerPosUniform.copy(this.pos);
  }

  private collide(pieces: readonly PieceView[], targets: readonly TargetView[], level: Level | null): void {
    const push = (x: number, z: number, r: number) => {
      const dx = this.pos.x - x;
      const dz = this.pos.z - z;
      const d = Math.hypot(dx, dz);
      if (d >= r || d < 1e-5) return;
      this.pos.x = x + (dx / d) * r;
      this.pos.z = z + (dz / d) * r;
      // Slide around instead of sticking when aiming straight at a prop.
      if (this.walkGoal) {
        const side = Math.sign(dx * (this.walkGoal.z - z) - dz * (this.walkGoal.x - x)) || 1;
        this.pos.x += (-dz / d) * side * 0.022;
        this.pos.z += (dx / d) * side * 0.022;
      }
    };
    for (const v of pieces) push(v.piece.x, v.piece.z, 0.86);
    for (const t of targets) push(t.target.x, t.target.z, 0.72);
    for (const b of level?.blockers ?? []) push(b.x, b.z, b.r + 0.4);
    for (const e of level?.emitters ?? []) push(e.x, e.z, 1.05);
    const e = Math.hypot(this.pos.x / 8, this.pos.z / 5.3);
    if (e > 1) {
      this.pos.x /= e;
      this.pos.z /= e;
    }
  }
}
