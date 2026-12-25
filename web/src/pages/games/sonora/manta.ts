// The hero: a pearl manta that banks into turns, breathes through its wings and wakes plankton as it passes.

import * as THREE from "three";
import type { Bell } from "./bells";
import { advance, deflect, keepClear, type Flat } from "./clearance";
import { mantaGeometry } from "./geometry";
import type { Reef } from "./reef";
import type { WaterUniforms } from "./shaders";
import { createMantaMaterial } from "./shaders-life";

const damp = THREE.MathUtils.damp;

export class Manta {
  readonly pos = new THREE.Vector3(0, 2.5, 2.4);
  readonly vel = new THREE.Vector3();
  /** Glow after ringing a bell, fading on its own. */
  charge = 0;
  private readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private heading = Math.PI;
  private bank = 0;
  private swim = 0;
  private flap = 0.6;
  private sparkLane = 0;
  private sparkDebt = 0;
  private readonly v1 = new THREE.Vector3();
  private readonly heed: Flat = { x: 0, z: 0 };

  constructor(scene: THREE.Scene, water: WaterUniforms) {
    this.material = createMantaMaterial(water);
    const mesh = new THREE.Mesh(mantaGeometry(), this.material);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    this.group.add(mesh);
    this.group.scale.setScalar(0.6);
    scene.add(this.group);
  }

  reset(bells: readonly Bell[]): void {
    this.pos.set(0, 2.5, 2.4);
    keepClear(this.pos, bells.map((b) => b.group.position));
    this.vel.set(0, 0, 0);
    this.heading = Math.PI;
  }

  /** The capture pose, banking across the front of frame. */
  poseHero(time: number): void {
    const t = time * 0.25;
    this.pos.set(2.15 + Math.sin(t) * 0.2, 4.5 + Math.sin(t * 1.7) * 0.1, 5.4 + Math.cos(t) * 0.2);
    this.heading = -2.25 + Math.sin(t) * 0.06;
    this.bank = 0.5;
    this.vel.set(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(2.2);
  }

  /** Ease toward a wished velocity, curve around bells, stay on the dais, and bank into the turn. */
  steer(dt: number, wish: THREE.Vector3, level: number, bells: readonly Bell[], facing: Bell | undefined): void {
    const posts = bells.map((b) => b.group.position);
    this.heed.x = wish.x;
    this.heed.z = wish.z;
    deflect(this.pos, this.heed, posts);
    this.vel.x = damp(this.vel.x, this.heed.x, 3.2, dt);
    this.vel.z = damp(this.vel.z, this.heed.z, 3.2, dt);
    deflect(this.pos, this.vel, posts);
    this.vel.y = damp(this.vel.y, (level - this.pos.y) * 1.6, 3, dt);
    this.pos.y += this.vel.y * dt;

    advance(this.pos, this.vel, dt, posts);

    const speed = Math.hypot(this.vel.x, this.vel.z);
    let turn = 0;
    if (speed > 0.35) {
      const target = Math.atan2(this.vel.x, this.vel.z);
      turn = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading));
    } else if (facing) {
      const target = Math.atan2(facing.group.position.x - this.pos.x, facing.group.position.z - this.pos.z);
      turn = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading)) * 0.6;
    }
    this.heading += turn * (1 - Math.exp(-4.2 * dt));
    this.bank = damp(this.bank, THREE.MathUtils.clamp(turn, -1, 1) * -0.62, 4, dt);
  }

  animate(dt: number, time: number, calm: boolean, reef: Reef): void {
    const speed = this.vel.length();
    this.swim += dt * (1.7 + speed * 0.75);
    this.flap = damp(this.flap, 0.42 + Math.min(speed, 5) * 0.11, 3, dt);
    this.charge = damp(this.charge, 0, 1.2, dt);

    const bob = calm ? 0 : Math.sin(time * 0.9) * 0.09;
    this.group.position.copy(this.pos);
    this.group.position.y += bob;
    this.group.rotation.set(THREE.MathUtils.clamp(-this.vel.y * 0.16, -0.4, 0.4), this.heading, -this.bank, "YXZ");
    const u = this.material.uniforms;
    if (u["uSwim"]) u["uSwim"].value = this.swim;
    if (u["uFlap"]) u["uFlap"].value = this.flap;
    if (u["uTurn"]) u["uTurn"].value = this.bank;
    if (u["uCharge"]) u["uCharge"].value = this.charge;

    // Plankton stirred awake along both wingtips and the tail.
    this.sparkDebt += dt * (3 + speed * 13);
    while (this.sparkDebt > 1) {
      this.sparkDebt -= 1;
      const lane = this.sparkLane++ % 3;
      const side = lane === 0 ? 1.32 : lane === 1 ? -1.32 : 0;
      this.v1.set(side, 0, lane === 2 ? -1.15 : -0.3).applyEuler(this.group.rotation).add(this.group.position);
      reef.spark(this.v1.x, this.v1.y, this.v1.z, this.vel.x * 0.12 + (Math.random() - 0.5) * 0.3, (Math.random() - 0.4) * 0.3, this.vel.z * 0.12 + (Math.random() - 0.5) * 0.3, 1.5 + Math.random() * 1.9, 0.045 + Math.random() * 0.075, Math.random() * 0.68);
    }
  }
}
