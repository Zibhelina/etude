// The drowned cathedral: arches, colonnades and terraces, arranged differently for each chamber.

import * as THREE from "three";
import type { ArchitectureKind } from "./acoustics";
import { ArchCurve, archHead, displace, flutedColumn, noise3, revolve, ringBlock, terrain, weather, type Rng } from "./geometry";

interface Palette {
  readonly deep: string;
  readonly mid: string;
  readonly light: string;
  readonly caustic: number;
  readonly sun: number;
}

export const PALETTES: Readonly<Record<ArchitectureKind, Palette>> = {
  portal: { deep: "#062033", mid: "#0c6078", light: "#62dcd6", caustic: 1, sun: 1 },
  pillars: { deep: "#052234", mid: "#0b5c70", light: "#58d3c4", caustic: 1, sun: 1 },
  rotunda: { deep: "#07283a", mid: "#0b5f7c", light: "#58d8cc", caustic: 1.15, sun: 1.2 },
  abyss: { deep: "#070f2b", mid: "#1c3670", light: "#6d8fe0", caustic: 0.62, sun: 0.62 },
  tide: { deep: "#062436", mid: "#0f6a72", light: "#74e0c0", caustic: 1.1, sun: 1.05 },
  spiral: { deep: "#08203a", mid: "#17527f", light: "#74c8ec", caustic: 1, sun: 1 },
  arcade: { deep: "#0b1b34", mid: "#29507e", light: "#8fbfe6", caustic: 0.85, sun: 0.9 },
  symphony: { deep: "#062436", mid: "#0f6b84", light: "#7ce6dc", caustic: 1.2, sun: 1.15 },
};

export interface Build {
  readonly marble: THREE.BufferGeometry[];
  readonly coral: THREE.BufferGeometry[];
  readonly seam: THREE.BufferGeometry[];
  readonly glass: THREE.BufferGeometry[];
  readonly feet: { x: number; z: number; r: number }[];
  readonly rng: Rng;
}

function place(g: THREE.BufferGeometry, x: number, y: number, z: number, rot: number): THREE.BufferGeometry {
  return g.applyMatrix4(new THREE.Matrix4().makeRotationY(rot).setPosition(x, y, z));
}

function addColumn(b: Build, x: number, z: number, height: number, radius: number, broken = false, y = terrain(x, z) - 0.3): void {
  b.marble.push(place(flutedColumn(height - y, radius, broken), x, y, z, b.rng() * 6));
  b.feet.push({ x, z, r: radius });
}

interface ArchOptions {
  readonly thick?: number;
  readonly depth?: number;
  readonly columns?: "both" | "left" | "none";
  readonly broken?: boolean;
  readonly rose?: boolean;
  readonly y?: number;
}

function addArch(b: Build, x: number, z: number, rot: number, span: number, spring: number, opts: ArchOptions = {}): void {
  const { thick = 0.72, depth = 1.05, columns = "both", broken = false, rose = false, y = 0 } = opts;
  const half = span / 2;
  const at = (g: THREE.BufferGeometry) => place(g, x, spring + y, z, rot);
  b.marble.push(at(archHead(half, thick, depth, broken)));
  const end = broken ? 0.38 : 1;
  for (const d of [depth * 0.55, -depth * 0.55]) {
    b.marble.push(at(new THREE.TubeGeometry(new ArchCurve(half, thick * 0.42, d, 0, end), 56, 0.12, 7, false)));
    b.seam.push(at(new THREE.TubeGeometry(new ArchCurve(half, -thick * 0.05, d * 1.04, 0.01, end * 0.99), 70, 0.034, 6, false)));
  }
  // Coral has grown over the crown of the arch, thicker and knobblier in places.
  const crust = new THREE.TubeGeometry(new ArchCurve(half, thick * 0.6, 0, 0.05, end * 0.95), 90, 0.17, 11, false);
  displace(crust, (p) => {
    const k = 0.6 + 0.75 * noise3(p.x * 2.2 + x, p.y * 2.2, p.z * 2.6 + z);
    p.z *= 1 + k * 0.8;
    p.y += Math.max(0, k) * 0.17;
  });
  b.coral.push(at(crust));
  const curve = new ArchCurve(half, thick * 0.78, 0, 0.06, end * 0.94);
  for (let i = 0; i < span * 7; i++) {
    const t = (i + b.rng() * 0.8) / (span * 7);
    if (t > 1) continue;
    const p = curve.getPoint(t);
    const s = 0.06 + b.rng() ** 2 * 0.2;
    const bud = new THREE.SphereGeometry(s, 7, 6);
    displace(bud, weather(s * 0.3, 7));
    bud.scale(1, 1.2 + b.rng() * 1.1, 1);
    bud.translate(p.x, p.y - s * 0.2, (b.rng() - 0.5) * depth * 1.05);
    b.coral.push(at(bud));
  }
  if (!broken) {
    const finial = revolve(18, 12, (v, a) => ({ r: Math.max(0.001, (0.24 * (1 - v) + 0.17 * Math.sin(v * 9) ** 2 * (1 - v)) * (1 + 0.14 * Math.cos(a * 4))), y: v * 1.5 }));
    finial.translate(0, half * Math.sqrt(3) + thick * 0.55, 0);
    b.marble.push(at(finial));
  }
  if (rose) {
    const r = half * 0.62;
    const cy = half * 0.55;
    const ring = (rad: number, tube: number, px = 0, py = 0) => {
      const g = new THREE.TorusGeometry(rad, tube, 9, 56);
      g.translate(px, cy + py, 0);
      b.marble.push(at(g));
    };
    ring(r, 0.2);
    ring(r * 0.5, 0.1);
    ring(r * 0.17, 0.08);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ring(r * 0.135, 0.05, Math.cos(a) * r * 0.79, Math.sin(a) * r * 0.79);
      if (i % 2) continue;
      const spoke = new THREE.CylinderGeometry(0.055, 0.07, r * 0.86, 7);
      spoke.translate(0, r * 0.55, 0);
      spoke.rotateZ(a);
      spoke.translate(0, cy, 0);
      b.marble.push(at(spoke));
    }
    const lintel = new THREE.BoxGeometry(span * 0.98, 0.36, depth * 0.62, 24, 2, 3);
    displace(lintel, weather(0.05, 2));
    lintel.translate(0, -0.1, 0);
    b.marble.push(at(lintel));
    for (const px of [-half * 0.34, half * 0.34]) {
      const mullion = flutedColumn(spring + 1.1, 0.24);
      mullion.translate(px, -spring - 1.2, 0);
      b.marble.push(at(mullion));
    }
    const pane = new THREE.CircleGeometry(r, 56);
    pane.translate(0, cy, 0);
    b.glass.push(at(pane));
  }
  if (columns === "none") return;
  const radius = Math.min(0.72, 0.32 + span * 0.035);
  for (const s of columns === "both" ? [-1, 1] : [-1]) {
    addColumn(b, x + Math.cos(rot) * half * s, z - Math.sin(rot) * half * s, spring + y + 0.12, radius);
  }
}

/** Arches set around a circle, sharing columns. Angles are measured from straight behind the dais. */
function addArcade(b: Build, count: number, radius: number, sweep: number, spring: (i: number) => number, opts: (i: number) => ArchOptions = () => ({})): void {
  const point = (i: number) => {
    const a = -sweep + (i / count) * sweep * 2;
    return { x: Math.sin(a) * radius, z: -Math.cos(a) * radius + 1 };
  };
  for (let i = 0; i < count; i++) {
    const p = point(i);
    const q = point(i + 1);
    const o = opts(i);
    addArch(b, (p.x + q.x) / 2, (p.z + q.z) / 2, -Math.atan2(q.z - p.z, q.x - p.x), Math.hypot(q.x - p.x, q.z - p.z), spring(i), { columns: i === count - 1 ? "both" : "left", ...o });
  }
}

function addTerraces(b: Build, rows: number, from = 13, sweep = 1.15): void {
  for (let row = 0; row < rows; row++) {
    const inner = from + row * 1.75;
    const top = -0.35 + row * 0.62;
    const blocks = 9 + row;
    for (let i = 0; i < blocks; i++) {
      if (b.rng() < 0.1) continue;
      const a0 = Math.PI / 2 - sweep + (i / blocks) * sweep * 2;
      const a1 = a0 + (sweep * 2) / blocks - 0.012;
      const sink = b.rng() * 0.14;
      const g = ringBlock(inner, inner + 1.95, a0, a1, 2.6);
      g.translate(0, top - 2.6 - sink, 0);
      b.marble.push(g);
    }
  }
}

export function buildArchitecture(kind: ArchitectureKind, b: Build): void {
  const rose = (z: number, span: number, spring: number) => addArch(b, 0, z, 0, span, spring, { rose: true, thick: 1, depth: 1.3 });
  switch (kind) {
    case "portal":
      addArch(b, 0, -7.6, 0, 8.6, 5, { thick: 0.95, depth: 1.3 });
      addArch(b, 0, -14.5, 0, 10.5, 5.6, { thick: 0.95 });
      rose(-23, 14, 6.4);
      addColumn(b, -8.6, -2.6, 4.1, 0.55, true);
      addColumn(b, 8.8, -3.4, 5.6, 0.55, true);
      addArch(b, -11.8, -8.6, 0.65, 5, 4.2);
      addArch(b, 12, -9, -0.65, 5, 4.2, { broken: true });
      addTerraces(b, 2, 15);
      break;
    case "pillars":
      addColumn(b, -7, -5.4, 13, 1.25);
      addColumn(b, 7, -5.4, 13, 1.25);
      addArch(b, 0, -5.4, 0, 14, 12.9, { thick: 1.15, depth: 1.6, columns: "none" });
      for (let i = 0; i < 4; i++) {
        addColumn(b, -10.4 - i * 0.7, -9 - i * 5, 9.6 - i * 0.7, 0.72, i === 2);
        addColumn(b, 10.4 + i * 0.7, -9 - i * 5, 9.6 - i * 0.7, 0.72, i === 1);
      }
      addArch(b, 0, -13.5, 0, 9, 5.2, { thick: 0.85 });
      addTerraces(b, 3, 16, 0.95);
      break;
    case "rotunda":
      addArcade(b, 7, 11.4, 1.75, () => 4.7, () => ({ thick: 0.72 }));
      rose(-18.5, 13.5, 6.8);
      addTerraces(b, 2, 13.4);
      break;
    case "abyss":
      addArcade(b, 5, 12, 1.5, (i) => [4, 5.4, 6.4, 5, 3.6][i] ?? 5, (i) => ({ broken: i === 1 || i === 4, thick: 0.8 }));
      addArch(b, -3.5, -21, 0.22, 11, 7.6, { thick: 1.05, broken: true });
      addArch(b, 11, -20, -0.35, 9, 7);
      addColumn(b, 8.6, -5, 3, 0.62, true);
      break;
    case "tide":
      for (let i = 0; i < 6; i++) {
        const t = i / 5;
        addArch(b, -10.5 + t * 20, -4.6 - Math.sin(t * Math.PI) * 6.6, 0.75 - t * 1.5, 4.9 - t * 1.2, 7.4 - t * 4.6, { thick: 0.7 });
      }
      rose(-20, 12, 5.6);
      addTerraces(b, 3, 14.6);
      break;
    case "spiral":
      for (let i = 0; i < 8; i++) {
        const a = -1.95 + i * 0.5;
        const r = 11.6 - i * 0.12;
        addArch(b, Math.sin(a) * r, -Math.cos(a) * r + 1, -a, 4.7, 2.8 + i * 1.1, { thick: 0.66 });
      }
      for (let i = 0; i < 26; i++) {
        const a = Math.PI - 0.15 - i * 0.115;
        const g = ringBlock(7.2, 9.4, a - 0.105, a, 0.34 + i * 0.11);
        g.translate(0, -0.55, 0);
        b.marble.push(g);
      }
      break;
    case "arcade":
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * 4.9;
        const z = -9.4 - Math.abs(i - 2) * -0.9;
        const rot = (i - 2) * -0.17;
        addArch(b, x, z, rot, 4.7, 4.1, { columns: i === 4 ? "both" : "left", thick: 0.62 });
        if (i > 0 && i < 4) addArch(b, x, z, rot, 4.2, 10.6, { columns: "none", thick: 0.55 });
        if (i > 0 && i < 4) for (const s of [-1, 1]) {
          const c = flutedColumn(2.9, 0.3);
          b.marble.push(place(c, x + Math.cos(rot) * 2.1 * s, 7.8, z - Math.sin(rot) * 2.1 * s, 0));
        }
      }
      for (let i = 0; i < 3; i++) {
        const slab = new THREE.BoxGeometry(5.1, 0.42, 1.7, 14, 2, 5);
        displace(slab, weather(0.06, 1.7));
        b.marble.push(place(slab, (i - 1) * 4.9, 7.95, -9.4 + Math.abs(i - 1) * 0.9, (i - 1) * -0.17));
      }
      rose(-19, 13, 7.4);
      addTerraces(b, 2, 12.6, 0.8);
      break;
    case "symphony": {
      addArcade(b, 8, 12.4, 1.95, (i) => 4.6 + Math.sin(((i + 0.5) / 8) * Math.PI) * 1.1);
      rose(-19.5, 15, 7.2);
      for (let i = 1; i < 8; i++) {
        const a = -1.95 + (i / 8) * 3.9;
        const foot = new THREE.Vector3(Math.sin(a) * 12.4, 6.4, -Math.cos(a) * 12.4 + 1);
        const crown = new THREE.Vector3(Math.sin(a) * 1.4, 16.6, -Math.cos(a) * 1.4 - 3);
        const curve = new THREE.QuadraticBezierCurve3(foot, new THREE.Vector3(foot.x * 0.92, 15.2, foot.z * 0.92 - 0.3), crown);
        b.marble.push(displace(new THREE.TubeGeometry(curve, 48, 0.25, 9, false), weather(0.06)));
        const inner = new THREE.QuadraticBezierCurve3(foot.clone().multiplyScalar(0.975), new THREE.Vector3(foot.x * 0.895, 14.85, foot.z * 0.895 - 0.3), crown.clone().add(new THREE.Vector3(0, -0.3, 0)));
        b.seam.push(new THREE.TubeGeometry(inner, 48, 0.04, 6, false));
      }
      const crownRing = new THREE.TorusGeometry(1.5, 0.3, 10, 40);
      crownRing.rotateX(Math.PI / 2);
      crownRing.translate(0, 16.6, -3);
      b.marble.push(crownRing);
      addTerraces(b, 3, 14.2);
      break;
    }
  }
}

export function buildDais(b: Build): void {
  const profile: [number, number][] = [[0.01, 0], [7.9, 0], [8.02, -0.05], [8.04, -0.3], [8.7, -0.32], [8.84, -0.38], [8.86, -0.62], [9.6, -0.64], [9.74, -0.7], [9.78, -1.6]];
  const g = new THREE.LatheGeometry(profile.reverse().map(([r, y]) => new THREE.Vector2(r, y)), 120);
  // Lathe normals smooth across the treads, which would melt the steps; facet them instead.
  const flat = g.toNonIndexed();
  g.dispose();
  flat.computeVertexNormals();
  b.marble.push(flat);
  const inlay = (r: number, tube: number) => {
    const t = new THREE.TorusGeometry(r, tube, 5, 140);
    t.rotateX(Math.PI / 2);
    t.scale(1, 0.35, 1);
    t.translate(0, 0.012, 0);
    b.seam.push(t);
  };
  inlay(7.45, 0.04);
  inlay(6.95, 0.022);
  inlay(2.5, 0.022);
  // Twelve petals, one per pitch class.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const curve = new THREE.CatmullRomCurve3(
      [[2.5, 0], [4.4, 0.21], [6.95, 0], [4.4, -0.21]].map(([r, off]) => new THREE.Vector3(Math.cos(a + (off ?? 0)) * (r ?? 0), 0.012, Math.sin(a + (off ?? 0)) * (r ?? 0))),
      true,
      "catmullrom",
      0.6,
    );
    const petal = new THREE.TubeGeometry(curve, 50, 0.016, 4, true);
    b.seam.push(petal);
  }
}

/** Coral collars where old columns meet the sand. */
export function growCollars(build: Build): void {
  for (const foot of build.feet) {
    for (let i = 0; i < 7; i++) {
      const a = build.rng() * Math.PI * 2;
      const r = foot.r * 1.35 + build.rng() * 0.5;
      const s = 0.16 + build.rng() * 0.34;
      const lump = new THREE.SphereGeometry(s, 10, 8);
      displace(lump, weather(s * 0.3, 5));
      const x = foot.x + Math.cos(a) * r;
      const z = foot.z + Math.sin(a) * r;
      lump.translate(x, Math.max(terrain(x, z), Math.hypot(x, z) < 7.9 ? 0 : -9) + s * 0.25, z);
      build.coral.push(lump);
    }
  }
}
