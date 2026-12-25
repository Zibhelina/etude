// Glider 3D model, animated control surfaces, Verlet scarf, and wingtip vortex trails for Aether Drift.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { clamp, type GliderState } from "./flight";
import { applyWingFlex } from "./shaders-fx";
import { PALETTE, Pieces, TAU, color, damp, mixColor, noise3, place } from "./world-geometry";

export interface FrameInput {
  pitch: number;
  bank: number;
}

const SCARF_NODES = 16;
const SCARF_STEP = 1 / 60;
const TRAIL_NODES = 84;
const WING_TIP = new THREE.Vector3(5.7, 0.62, 1.5);

/** Strip whose vertices are rewritten every frame. */
class LiveRibbon {
  readonly geometry = new THREE.BufferGeometry();
  readonly position: THREE.BufferAttribute;
  readonly strength: THREE.BufferAttribute;

  constructor(readonly nodes: number) {
    this.position = new THREE.BufferAttribute(new Float32Array(nodes * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.strength = new THREE.BufferAttribute(new Float32Array(nodes * 2), 1).setUsage(THREE.DynamicDrawUsage);
    const uv = new Float32Array(nodes * 4);
    const index: number[] = [];
    for (let i = 0; i < nodes; i++) {
      uv.set([i / (nodes - 1), 0, i / (nodes - 1), 1], i * 4);
      if (i < nodes - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geometry.setAttribute("position", this.position);
    this.geometry.setAttribute("aStrength", this.strength);
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    this.geometry.setIndex(index);
  }

  set(i: number, p: THREE.Vector3, half: THREE.Vector3, strength: number): void {
    this.position.setXYZ(i * 2, p.x - half.x, p.y - half.y, p.z - half.z);
    this.position.setXYZ(i * 2 + 1, p.x + half.x, p.y + half.y, p.z + half.z);
    this.strength.setX(i * 2, strength);
    this.strength.setX(i * 2 + 1, strength);
  }

  commit(): void {
    this.position.needsUpdate = true;
    this.strength.needsUpdate = true;
  }
}

interface Trail {
  ribbon: LiveRibbon;
  points: THREE.Vector3[];
  strengths: number[];
}

export interface GliderMaterials {
  linen: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  wingBrass: THREE.MeshStandardMaterial;
  scarf: THREE.MeshStandardMaterial;
}

const leadingEdge = (u: number) => new THREE.Vector3(0.35 + u * 5.3, 0.18 + 0.62 * u - 0.28 * u * u, -1.15 + 0.35 * u + 1.55 * u * u);
const chordAt = (u: number) => 2.15 * (1 - 0.66 * u ** 1.4);

function wingSurface(from: number, to: number, v0: number, v1: number, segU: number, segV: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, segU, segV);
  const pos = g.getAttribute("position");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < pos.count; i++) {
    const u = from + (pos.getX(i) + 0.5) * (to - from);
    const v = v0 + (0.5 - pos.getY(i)) * (v1 - v0);
    const edge = leadingEdge(u);
    const chord = chordAt(u) * (1 - 0.055 * Math.abs(Math.sin(u * Math.PI * 9)) * v);
    const camber = Math.sin(Math.PI * v ** 0.62) * 0.2 * (1 - 0.45 * u) + 0.03 * Math.abs(Math.sin(u * Math.PI * 9)) * Math.sin(v * Math.PI);
    pos.setXYZ(i, edge.x, edge.y + camber, edge.z + chord * v);
    uv.setXY(i, u, 1 - v);
  }
  g.computeVertexNormals();
  return g;
}

const curveTube = (points: THREE.Vector3[], radius: number, segments = 24) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, radius, 7);

export class GliderModel {
  /** Follows the flight attitude. */
  readonly root = new THREE.Group();
  /** World-space ribbons: scarf and wingtip trails. */
  readonly loose = new THREE.Group();
  private readonly wings: THREE.Group[] = [];
  private readonly ailerons: { group: THREE.Group; axis: THREE.Vector3; angle: number }[] = [];
  private readonly elevator = new THREE.Group();
  private readonly rudder = new THREE.Group();
  private readonly prop = new THREE.Group();
  private readonly flex = { value: 0 };
  private readonly scarf = new LiveRibbon(SCARF_NODES);
  private readonly scarfAt: THREE.Vector3[] = [];
  private readonly scarfWas: THREE.Vector3[] = [];
  private readonly trails: Trail[] = [];
  private scarfTime = 0;
  private scarfPhase = 0;
  private shed = 0;
  private time = 0;

  constructor(m: GliderMaterials, trailMaterial: THREE.ShaderMaterial) {
    applyWingFlex(m.linen, this.flex);
    applyWingFlex(m.wingBrass, this.flex);

    // Hull: laid wooden body with brass bands, a nose cone and a long tail boom.
    const wood = new Pieces();
    const brass = new Pieces();
    const hull = [[0.02, -2.65], [0.2, -2.5], [0.36, -2.05], [0.5, -1.3], [0.55, -0.4], [0.47, 0.6], [0.29, 1.7], [0.17, 3], [0.1, 4.25], [0.02, 4.32]].map(
      ([r, y]) => new THREE.Vector2(r, y),
    );
    const planks = (p: THREE.Vector3) => mixColor(color("#8a5227"), color("#c58646"), 0.5 + 0.5 * Math.sin(Math.atan2(p.y, p.x) * 9) + noise3(p.x * 5, p.y * 5, p.z * 1.2) * 0.4);
    wood.add(new THREE.LatheGeometry(hull, 22), place(0, 0, 0, 0, Math.PI / 2, 0, 1, 1, 1.12), planks);
    for (const [z, r] of [[-1.95, 0.4], [-1.05, 0.555], [0.45, 0.505], [1.55, 0.33], [2.8, 0.205]]) brass.add(new THREE.TorusGeometry(r, 0.035, 7, 24), place(0, 0, z, 0, 0, 0, 1, 1.12, 1), PALETTE.brass);
    brass.add(new THREE.ConeGeometry(0.21, 0.5, 16), place(0, 0, -2.62, 0, -Math.PI / 2), PALETTE.brass);
    // Cockpit coaming and windscreen hoop.
    brass.add(new THREE.TorusGeometry(0.4, 0.05, 7, 22), place(0, 0.5, -0.15, 0, Math.PI / 2, 0, 0.9, 1.35, 1), PALETTE.brass);
    brass.add(new THREE.TorusGeometry(0.3, 0.025, 6, 18, Math.PI), place(0, 0.55, -0.85, 0, -0.45), PALETTE.brass);
    // Keel skid.
    wood.add(curveTube([new THREE.Vector3(0, -0.45, -1.7), new THREE.Vector3(0, -0.86, -1), new THREE.Vector3(0, -0.9, 0.3), new THREE.Vector3(0, -0.4, 1.3)], 0.05), null, PALETTE.timber);
    for (const s of [-1, 1]) {
      for (const [x, y, z, x2, y2, z2] of [[0.32, -0.38, -0.7, 2.5, 0.42, -0.3], [0.32, -0.38, 0.5, 2.5, 0.4, 0.7]]) {
        brass.add(curveTube([new THREE.Vector3(s * x, y, z), new THREE.Vector3(s * x2, y2, z2)], 0.035, 2), null, PALETTE.brass);
      }
    }

    // Pilot, leaning into the wind.
    wood.add(new THREE.CapsuleGeometry(0.25, 0.42, 5, 12), place(0, 0.72, -0.08, 0, -0.35), color("#2d6f78"));
    wood.add(new THREE.SphereGeometry(0.235, 16, 12), place(0, 1.2, -0.26), color("#f0c39c"));
    wood.add(new THREE.SphereGeometry(0.265, 16, 12, 0, TAU, 0, Math.PI * 0.56), place(0, 1.23, -0.22, 0, 0.35), color("#6b3f22"));
    for (const s of [-1, 1]) {
      brass.add(new THREE.TorusGeometry(0.075, 0.022, 6, 14), place(s * 0.09, 1.24, -0.475), PALETTE.brass);
      wood.add(new THREE.SphereGeometry(0.066, 10, 8), place(s * 0.09, 1.24, -0.46, 0, 0, 0, 1, 1, 0.5), color("#173a48"));
      wood.add(curveTube([new THREE.Vector3(s * 0.24, 0.92, -0.15), new THREE.Vector3(s * 0.36, 0.72, -0.42), new THREE.Vector3(s * 0.16, 0.66, -0.75)], 0.075, 8), null, color("#2d6f78"));
    }
    wood.add(new THREE.TorusGeometry(0.2, 0.09, 8, 16), place(0, 0.99, -0.17, 0, Math.PI / 2 - 0.25), color("#c3202f"));

    const mesh = (g: THREE.BufferGeometry, mat: THREE.Material, to: THREE.Object3D) => {
      const o = new THREE.Mesh(g, mat);
      o.castShadow = true;
      o.receiveShadow = true;
      to.add(o);
      return o;
    };

    for (const s of [-1, 1]) {
      const wing = new THREE.Group();
      // Mirrored by scale so both wings share one shape; materials are double sided.
      wing.scale.x = s;
      const cloth = mergeGeometries([wingSurface(0, 0.52, 0, 1, 12, 8), wingSurface(0.52, 0.94, 0, 0.74, 12, 6), wingSurface(0.94, 1, 0, 1, 3, 8)], false);
      if (cloth) mesh(cloth, m.linen, wing);
      const frame = new Pieces();
      const edge = Array.from({ length: 9 }, (_, k) => leadingEdge(k / 8));
      frame.add(curveTube(edge, 0.065, 30), null, PALETTE.brass);
      frame.add(curveTube(edge.map((p, k) => new THREE.Vector3(p.x, p.y + 0.12 * (1 - k / 11), p.z + chordAt(k / 8) * 0.42)), 0.04, 24), null, PALETTE.brass);
      frame.add(new THREE.SphereGeometry(0.1, 10, 8), place(5.65, 0.52, 0.75), PALETTE.brass);
      frame.add(curveTube([new THREE.Vector3(5.65, 0.52, 0.75), new THREE.Vector3(5.86, 0.78, 1.12), new THREE.Vector3(5.7, 0.62, 1.5)], 0.045, 10), null, PALETTE.brass);
      mesh(frame.merge(), m.wingBrass, wing);

      const aileron = new THREE.Group();
      const hingeAt = (u: number) => leadingEdge(u).add(new THREE.Vector3(0, 0.1, chordAt(u) * 0.76));
      const hinge = hingeAt(0.73);
      aileron.position.copy(hinge);
      // The mesh keeps wing coordinates so the flex shader bends it together with the wing.
      mesh(wingSurface(0.53, 0.93, 0.755, 1.02, 10, 3), m.linen, aileron).position.copy(hinge).negate();
      wing.add(aileron);
      this.wings.push(wing);
      this.ailerons.push({ group: aileron, axis: hingeAt(0.93).sub(hingeAt(0.53)).normalize(), angle: 0 });
      this.root.add(wing);
    }

    // Swallow tail.
    const tailShape = (points: [number, number][]) => {
      const g = new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
      const uv = g.getAttribute("uv");
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 0.22 + 0.3, uv.getY(k) * 0.3);
      return g;
    };
    mesh(tailShape([[0, 0], [1.5, -0.55], [1.7, -0.95], [0, -0.95], [-1.7, -0.95], [-1.5, -0.55]]).rotateX(-Math.PI / 2).translate(0, 0.08, 3.05), m.linen, this.root);
    mesh(tailShape([[-1.68, 0], [1.68, 0], [1.95, -0.75], [0.35, -0.42], [-0.35, -0.42], [-1.95, -0.75]]).rotateX(-Math.PI / 2), m.linen, this.elevator);
    this.elevator.position.set(0, 0.08, 4.03);
    const fin = tailShape([[0, 0], [0, 1.35], [-0.3, 1.45], [-1.15, 0]]);
    mesh(fin.rotateY(-Math.PI / 2).translate(0, 0.08, 4), m.linen, this.root);
    mesh(tailShape([[0, 0], [0, 1.35], [0.55, 1.05], [0.42, 0]]).rotateY(-Math.PI / 2), m.linen, this.rudder);
    this.rudder.position.set(0, 0.08, 4.03);
    this.root.add(this.elevator, this.rudder);

    // Anemometer: three brass cups on the nose.
    const cups = new Pieces();
    cups.add(new THREE.CylinderGeometry(0.03, 0.03, 0.35, 8), place(0, 0, 0.1, 0, Math.PI / 2), PALETTE.brass);
    cups.add(new THREE.SphereGeometry(0.07, 10, 8), null, PALETTE.brass);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU;
      cups.add(new THREE.CylinderGeometry(0.016, 0.016, 0.55, 6), place(Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0, 0, 0, a - Math.PI / 2), PALETTE.brass);
      cups.add(new THREE.SphereGeometry(0.115, 12, 8, 0, Math.PI), place(Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0, 0, 0, a), PALETTE.brass);
    }
    mesh(cups.merge(), m.brass, this.prop);
    this.prop.position.set(0, 0, -3);
    this.root.add(this.prop);

    mesh(wood.merge(), m.wood, this.root);
    mesh(brass.merge(), m.brass, this.root);

    const scarf = new THREE.Mesh(this.scarf.geometry, m.scarf);
    scarf.frustumCulled = false;
    scarf.castShadow = true;
    this.scarf.geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(SCARF_NODES * 6), 3));
    this.loose.add(scarf);
    for (let k = 0; k < 2; k++) {
      const ribbonStrip = new LiveRibbon(TRAIL_NODES);
      const o = new THREE.Mesh(ribbonStrip.geometry, trailMaterial);
      o.frustumCulled = false;
      o.renderOrder = 6;
      this.loose.add(o);
      this.trails.push({ ribbon: ribbonStrip, points: [], strengths: [] });
    }
  }

  private neck(): THREE.Vector3 {
    return this.root.localToWorld(new THREE.Vector3(0, 1.02, 0.02));
  }

  private tip(side: number): THREE.Vector3 {
    const wing = this.wings[side];
    return wing.localToWorld(new THREE.Vector3(WING_TIP.x, WING_TIP.y + this.flex.value, WING_TIP.z));
  }

  pose(g: GliderState): void {
    this.root.position.set(g.position.x, g.position.y, g.position.z);
    this.root.rotation.set(g.pitch, -g.yaw, -g.roll, "YXZ");
    this.root.updateMatrixWorld(true);
  }

  /** Drops the ribbons at the current pose, so a restart doesn't drag them across the sky. */
  reset(g: GliderState): void {
    this.pose(g);
    const back = new THREE.Vector3(-g.velocity.x, -g.velocity.y, -g.velocity.z).normalize();
    const neck = this.neck();
    this.scarfAt.length = 0;
    this.scarfWas.length = 0;
    for (let i = 0; i < SCARF_NODES; i++) {
      this.scarfAt.push(neck.clone().addScaledVector(back, i * 0.2));
      this.scarfWas.push(this.scarfAt[i].clone());
    }
    for (const t of this.trails) {
      t.points.length = 0;
      t.strengths.length = 0;
    }
  }

  /** Seeds trails along a curved past, for the still hero frame. */
  seedTrails(g: GliderState, turnRate: number, spacing: number): void {
    const speed = Math.hypot(g.velocity.x, g.velocity.y, g.velocity.z);
    const pose = { yaw: this.root.rotation.y, position: this.root.position.clone() };
    this.trails.forEach((t, k) => {
      t.points.length = 0;
      t.strengths.length = 0;
      this.root.position.copy(pose.position);
      let heading = g.yaw;
      for (let i = 0; i < TRAIL_NODES - 1; i++) {
        this.root.rotation.y = -heading;
        this.root.updateMatrixWorld(true);
        t.points.push(this.tip(k));
        t.strengths.push(1);
        const step = spacing / speed;
        this.root.position.x -= Math.sin(heading) * spacing;
        this.root.position.z += Math.cos(heading) * spacing;
        this.root.position.y -= (g.velocity.y / speed) * spacing;
        heading -= turnRate * step;
      }
    });
    this.root.position.copy(pose.position);
    this.root.rotation.y = pose.yaw;
    this.root.updateMatrixWorld(true);
  }

  update(g: GliderState, input: FrameInput, camera: THREE.Vector3, dt: number, emit: boolean): void {
    this.time += dt;
    this.pose(g);
    const k = damp(9, dt);
    const flutter = Math.sin(this.time * 17) * 0.012 * clamp(g.airspeed / 40, 0, 1.4);
    this.flex.value += (clamp((g.load - 0.6) * 0.17, -0.18, 0.72) + flutter - this.flex.value) * k;
    this.wings.forEach((w, i) => {
      const s = i === 0 ? -1 : 1;
      w.rotation.y = -s * g.tuck * 0.62;
      w.rotation.z = s * g.tuck * 0.16;
      const flap = this.ailerons[i];
      flap.angle += (s * input.bank * 0.36 - g.flare * 0.6 - flap.angle) * k;
      flap.group.quaternion.setFromAxisAngle(flap.axis, flap.angle);
    });
    this.elevator.rotation.x += (-input.pitch * 0.45 - this.elevator.rotation.x) * k;
    this.rudder.rotation.y += (-input.bank * 0.35 - this.rudder.rotation.y) * k;
    this.prop.rotation.z += dt * (3 + g.airspeed * 0.75);

    this.updateScarf(g, dt);
    this.updateTrails(g, camera, dt, emit);
  }

  private updateScarf(g: GliderState, dt: number): void {
    const neck = this.neck();
    const speed = Math.max(4, g.airspeed);
    const back = new THREE.Vector3(-g.velocity.x, -g.velocity.y, -g.velocity.z).normalize();
    const side = new THREE.Vector3(Math.cos(g.yaw), 0, Math.sin(g.yaw));
    const up = new THREE.Vector3(0, 1, 0);
    const move = new THREE.Vector3().subVectors(neck, this.scarfAt[0]);
    // Carry the cloth along with the pilot and simulate only its motion relative to the glider, in fixed steps.
    for (let i = 0; i < SCARF_NODES; i++) {
      this.scarfAt[i].add(move);
      this.scarfWas[i].add(move);
    }
    this.scarfTime = Math.min(this.scarfTime + dt, 4 * SCARF_STEP);
    for (; this.scarfTime >= SCARF_STEP; this.scarfTime -= SCARF_STEP) {
      this.scarfPhase += SCARF_STEP * (7 + speed * 0.16);
      for (let i = 1; i < SCARF_NODES; i++) {
        const p = this.scarfAt[i];
        const was = this.scarfWas[i];
        move.subVectors(p, was).multiplyScalar(0.88);
        was.copy(p);
        const wave = this.scarfPhase - i * 0.85;
        const whip = (0.6 + speed * 0.05) * (i / SCARF_NODES) * SCARF_STEP;
        p.add(move)
          .addScaledVector(back, speed * 16 * SCARF_STEP * SCARF_STEP)
          .addScaledVector(side, Math.sin(wave) * whip * 1.9)
          .addScaledVector(up, Math.cos(wave * 0.8 + 1) * whip * 1.5 - 5 * SCARF_STEP * SCARF_STEP);
      }
      for (let pass = 0; pass < 6; pass++) {
        for (let i = 1; i < SCARF_NODES; i++) {
          const a = this.scarfAt[i - 1];
          const b = this.scarfAt[i];
          move.subVectors(b, a);
          const d = move.length() || 1;
          const fix = ((d - 0.175) / d) * (i === 1 ? 1 : 0.5);
          if (i > 1) a.addScaledVector(move, fix);
          b.addScaledVector(move, -fix);
        }
      }
    }
    const normal = this.scarf.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const along = new THREE.Vector3();
    const half = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < SCARF_NODES; i++) {
      along.subVectors(this.scarfAt[Math.min(i + 1, SCARF_NODES - 1)], this.scarfAt[Math.max(i - 1, 0)]).normalize();
      const roll = Math.sin(this.time * 4 - i * 0.5) * 0.7;
      half.copy(side).multiplyScalar(Math.cos(roll)).addScaledVector(up, Math.sin(roll) + 0.5);
      half.addScaledVector(along, -half.dot(along)).normalize();
      n.crossVectors(along, half).normalize();
      if (n.y < 0) n.negate();
      half.multiplyScalar(0.1 + 0.1 * Math.min(1, i / 5));
      this.scarf.set(i, this.scarfAt[i], half, 1);
      normal.setXYZ(i * 2, n.x, n.y, n.z);
      normal.setXYZ(i * 2 + 1, n.x, n.y, n.z);
    }
    normal.needsUpdate = true;
    this.scarf.commit();
  }

  private updateTrails(g: GliderState, camera: THREE.Vector3, dt: number, emit: boolean): void {
    this.shed += dt;
    const strength = clamp(0.16 + Math.max(0, Math.abs(g.load) - 0.8) * 0.3 + Math.max(0, g.airspeed - 26) * 0.024 + g.sample.curl * 0.3, 0.1, 1.15);
    const shed = emit && this.shed > 0.018;
    if (shed) this.shed = 0;
    const along = new THREE.Vector3();
    const view = new THREE.Vector3();
    const half = new THREE.Vector3();
    this.trails.forEach((t, k) => {
      const tip = this.tip(k);
      if (shed) {
        t.points.unshift(tip.clone());
        t.strengths.unshift(strength);
        if (t.points.length > TRAIL_NODES - 1) {
          t.points.pop();
          t.strengths.pop();
        }
      }
      for (let i = 0; i < TRAIL_NODES; i++) {
        const p = i === 0 ? tip : (t.points[Math.min(i - 1, t.points.length - 1)] ?? tip);
        const q = t.points[Math.min(i, t.points.length - 1)] ?? tip;
        along.subVectors(p, q);
        if (along.lengthSq() < 1e-6) along.set(g.velocity.x, g.velocity.y, g.velocity.z);
        view.subVectors(camera, p);
        half.crossVectors(along, view).normalize().multiplyScalar(0.15 + 0.5 * (i / TRAIL_NODES));
        t.ribbon.set(i, p, half, i > t.points.length ? 0 : (t.strengths[Math.max(0, i - 1)] ?? 0));
      }
      t.ribbon.commit();
    });
  }
}
