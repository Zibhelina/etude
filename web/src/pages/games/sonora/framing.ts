// The sanctuary camera: wide enough to crown the frame with the rose window, close enough to read the bells.

import * as THREE from "three";
import type { Bell } from "./bells";
import type { Controls } from "./controls";

const damp = THREE.MathUtils.damp;

export interface Shot {
  readonly bells: readonly Bell[];
  readonly active: Bell | undefined;
  readonly manta: THREE.Vector3;
  readonly controls: Controls | null;
  readonly time: number;
  readonly solved: boolean;
  /** True behind the title, which keeps its own closer composition. */
  readonly attract: boolean;
  readonly calm: boolean;
}

export class Framing {
  readonly pos = new THREE.Vector3(0, 8, 24);
  private readonly look = new THREE.Vector3(0, 2.6, 0);
  private readonly wantLook = new THREE.Vector3();
  private readonly want = new THREE.Vector3();
  private readonly camera: THREE.PerspectiveCamera;
  /** 0 on the title, 1 in play. */
  private open = 0;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  private setLens(): void {
    const aspect = this.camera.aspect;
    this.camera.fov = aspect < 0.8 ? 56 : 44 + this.open * 4;
    this.camera.updateProjectionMatrix();
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.setLens();
  }

  /** The capture pose. */
  hero(time: number): void {
    const t = time * 0.12;
    this.pos.set(-1.2 + Math.sin(t) * 0.2, 5.2, this.camera.aspect < 1 ? 19 : 12.4);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(0.3, 4.05, -3);
  }

  update(dt: number, snap: boolean, shot: Shot): void {
    const { bells, active, manta, controls, time, solved } = shot;
    const target = shot.attract ? 0 : 1;
    if (this.open !== target) {
      const next = snap ? target : damp(this.open, target, 1.8, dt);
      this.open = Math.abs(next - target) < 0.001 ? target : next;
      this.setLens();
    }
    const { open } = this;
    const { aspect } = this.camera;
    const tall = aspect < 0.8;
    let cx = 0;
    let cz = 0;
    let half = 0;
    for (const bell of bells) {
      cx += bell.group.position.x / bells.length;
      cz += bell.group.position.z / bells.length;
      half = Math.max(half, Math.abs(bell.group.position.x));
    }
    const tanH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * aspect;
    const fit = Math.max(16.2 + open * 0.4, (half + 1.7) / tanH + 2.4);
    const focus = active && !solved ? 1 : 0;
    const dist = fit * (controls?.zoom ?? 1) * (solved ? 1.05 : 1 - focus * 0.03);
    const drift = shot.calm ? 0 : 1;
    const yaw = (controls?.yaw ?? 0) + Math.sin(time * 0.11) * 0.035 * drift;
    // Frame the full gothic arch and rose window cleanly on both title entry and live play.
    const elev = 0.115 - open * 0.013 + (controls?.pitch ?? 0) + Math.sin(time * 0.17) * 0.012 * drift - (solved ? 0.015 : 0);
    const lookY = THREE.MathUtils.lerp(4.35, 5.25, open) + (tall ? 0.5 : 0);
    const look = this.wantLook.set(cx * 0.6 + manta.x * 0.16, lookY, cz * 0.5 + manta.z * 0.08);
    if (active) {
      const pull = tall ? 0.05 : 0.12;
      look.x += (active.mouth.x - look.x) * pull;
      look.z += (active.mouth.z - look.z) * pull;
    }
    const want = this.want.set(look.x + Math.sin(yaw) * Math.cos(elev) * dist, look.y + Math.sin(elev) * dist, look.z + Math.cos(yaw) * Math.cos(elev) * dist);
    want.y = Math.max(want.y + Math.sin(time * 0.43) * 0.06 * drift, 0.9);
    const k = snap ? 1 : 1 - Math.exp(-2.6 * dt);
    this.pos.lerp(want, k);
    this.look.lerp(look, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }
}
