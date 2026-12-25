// Swimming room around the bells: the manta curves past them and never cuts through crystal. Pure, no Three.js.

/** Closest the manta's body centre may come to a bell's axis: half a wingspan plus the widest crystal. */
export const MIN_CLEARANCE = 2.95;
/** Distance at which the current starts turning the manta aside. */
const FEEL = 4.1;
/** Where the manta rests after gliding to a bell. */
const PERCH = 3.35;
/** The manta's own limit on the dais. */
export const SWIM_RADIUS = 8.8;

export interface Flat {
  x: number;
  z: number;
}

/** Turn the part of a velocity that heads into a bell sideways, so the path bends into an orbit. */
export function deflect(pos: Readonly<Flat>, vel: Flat, bells: readonly Readonly<Flat>[]): void {
  const speed = Math.hypot(vel.x, vel.z);
  for (const b of bells) {
    const dx = pos.x - b.x;
    const dz = pos.z - b.z;
    const d = Math.hypot(dx, dz) || 0.001;
    if (d >= FEEL) continue;
    const nx = dx / d;
    const nz = dz / d;
    const inward = -(vel.x * nx + vel.z * nz);
    if (inward <= 0) continue;
    const t = Math.min(1, (FEEL - d) / (FEEL - MIN_CLEARANCE));
    const k = t * t * (3 - 2 * t);
    const side = vel.x * -nz + vel.z * nx >= 0 ? 1 : -1;
    vel.x += (nx - nz * side * 0.85) * inward * k;
    vel.z += (nz + nx * side * 0.85) * inward * k;
  }
  // Several bells can each add a sideways push; steering must never add speed.
  const after = Math.hypot(vel.x, vel.z);
  if (after > speed) {
    vel.x *= speed / after;
    vel.z *= speed / after;
  }
}

/** Push a position out of every bell's clearance and back onto the dais. */
export function keepClear(pos: Flat, bells: readonly Readonly<Flat>[]): void {
  // Neighbouring clearances overlap, so leaving one can enter the next; a few passes settle it.
  for (let pass = 0; pass < 12; pass++) {
    let moved = false;
    for (const b of bells) {
      let dx = pos.x - b.x;
      let dz = pos.z - b.z;
      let d = Math.hypot(dx, dz);
      if (d >= MIN_CLEARANCE - 1e-4) continue;
      if (d < 0.001) {
        dx = 0;
        dz = 1;
        d = 1;
      }
      pos.x = b.x + (dx / d) * MIN_CLEARANCE;
      pos.z = b.z + (dz / d) * MIN_CLEARANCE;
      moved = true;
    }
    const r = Math.hypot(pos.x, pos.z);
    if (r > SWIM_RADIUS) {
      pos.x *= SWIM_RADIUS / r;
      pos.z *= SWIM_RADIUS / r;
      moved = true;
    }
    if (!moved) return;
  }
}

/** Move one frame, sliding along clearances. Where two of them pinch, stop instead of jumping to the far side. */
export function advance(pos: Flat, vel: Flat, dt: number, bells: readonly Readonly<Flat>[]): void {
  const { x, z } = pos;
  pos.x += vel.x * dt;
  pos.z += vel.z * dt;
  keepClear(pos, bells);
  const clear = bells.every((b) => Math.hypot(pos.x - b.x, pos.z - b.z) >= MIN_CLEARANCE - 0.002);
  const leap = Math.hypot(pos.x - x, pos.z - z);
  const allowed = Math.hypot(vel.x, vel.z) * dt * 2 + 0.02;
  if (clear && leap <= allowed) return;
  pos.x = x;
  pos.z = z;
  // A resize can move a bell onto the manta; then the only way is out, a little at a time.
  if (bells.every((b) => Math.hypot(x - b.x, z - b.z) >= MIN_CLEARANCE - 0.01)) {
    vel.x *= 0.5;
    vel.z *= 0.5;
    return;
  }
  const out = { x, z };
  keepClear(out, bells);
  const ease = Math.min(1, dt * 6);
  pos.x += (out.x - x) * ease;
  pos.z += (out.z - z) * ease;
}

/** A resting place beside a bell: clear of its neighbours, and to one side on screen so the bell stays visible. */
export function perchBeside(target: number, from: Readonly<Flat>, bells: readonly Readonly<Flat>[]): Flat {
  const at = bells[target] ?? { x: 0, z: 0 };
  let best: Flat = { x: at.x, z: at.z + PERCH };
  let bestScore = -Infinity;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const x = at.x + Math.sin(a) * PERCH;
    const z = at.z + Math.cos(a) * PERCH;
    if (Math.hypot(x, z) > SWIM_RADIUS - 0.4) continue;
    const room = Math.min(...bells.map((b, j) => (j === target ? Infinity : Math.hypot(x - b.x, z - b.z))), 9);
    const crowded = Math.max(0, MIN_CLEARANCE + 0.15 - room) * 20;
    const score = Math.abs(Math.sin(a)) * 2.4 + Math.cos(a) * 0.9 - Math.hypot(x - from.x, z - from.z) * 0.45 - crowded;
    if (score > bestScore) {
      bestScore = score;
      best = { x, z };
    }
  }
  return best;
}
