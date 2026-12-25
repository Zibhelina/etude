// Sculpted geometry for SONORA: masonry, coral, kelp, creatures and crystal. Every builder is deterministic.

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Rng = () => number;

const FLOOR_Y = -0.95;

export function noise3(x: number, y: number, z: number): number {
  return (Math.sin(x * 1.7 + y * 1.1) + Math.sin(y * 2.3 - z * 1.3) + Math.sin(z * 1.9 + x * 0.7) + 0.5 * Math.sin(x * 4.1 + z * 3.7 + y * 2.9)) / 3.5;
}

export function terrain(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const out = THREE.MathUtils.smoothstep(r, 9, 34);
  const dunes = noise3(x * 0.16, 0.4, z * 0.16) * 0.9 + noise3(x * 0.05 + 3, 1.7, z * 0.05) * 1.8;
  return FLOOR_Y + dunes * (0.12 + out * 0.88) + Math.max(0, r - 30) * 0.07;
}

export function displace(geometry: THREE.BufferGeometry, fn: (p: THREE.Vector3) => void): THREE.BufferGeometry {
  const pos = geometry.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    fn(v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  pos.needsUpdate = true;
  return geometry;
}

export const weather = (amount: number, scale = 1.4) => (p: THREE.Vector3) => {
  const n = noise3(p.x * scale, p.y * scale, p.z * scale) * amount;
  p.x += n;
  p.y += n * 0.4;
  p.z += noise3(p.z * scale + 5, p.x * scale, p.y * scale) * amount;
};

/** Merge parts of any origin into one draw call, keeping only the attributes every shader shares. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    for (const name of Object.keys(out.attributes)) if (!["position", "normal", "uv"].includes(name)) out.deleteAttribute(name);
    return out;
  });
  const merged = mergeGeometries(flat, false);
  for (const g of flat) g.dispose();
  return merged ?? new THREE.BufferGeometry();
}

/** Surface of revolution whose radius may also vary with angle: fluted shafts, crystal lobes, sponges. */
export function revolve(
  rows: number,
  cols: number,
  shape: (v: number, angle: number) => { r: number; y: number; twist?: number },
): THREE.BufferGeometry {
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j <= cols; j++) {
      const angle = (j / cols) * Math.PI * 2;
      const { r, y, twist = 0 } = shape(i / rows, angle);
      position.push(Math.cos(angle + twist) * r, y, Math.sin(angle + twist) * r);
      uv.push(j / cols, i / rows);
      if (i < rows && j < cols) {
        const a = i * (cols + 1) + j;
        const b = a + cols + 1;
        index.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Weld the shading seam where the surface closes on itself.
  const n = g.getAttribute("normal");
  for (let i = 0; i <= rows; i++) {
    const a = i * (cols + 1);
    const b = a + cols;
    const v = new THREE.Vector3(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
    n.setXYZ(a, v.x, v.y, v.z);
    n.setXYZ(b, v.x, v.y, v.z);
  }
  return g;
}

const smooth = THREE.MathUtils.smoothstep;

/** Classical shaft with entasis, 14 flutes, a torus base and a flared, petalled capital. */
export function flutedColumn(height: number, radius: number, broken = false): THREE.BufferGeometry {
  const g = revolve(34, 56, (v, a) => {
    const y = v * height;
    const base = Math.max(0, 1 - y / (radius * 0.9));
    const top = broken ? 0 : Math.max(0, 1 - (height - y) / (radius * 1.5));
    const shaft = Math.min(1, Math.min(y / (radius * 1.1), broken ? 1 : (height - y) / (radius * 1.7)));
    let r = radius * (1 - 0.13 * v + 0.05 * Math.sin(v * Math.PI));
    r += radius * (0.42 * smooth(base, 0.45, 0.55) + 0.2 * Math.sin(base * Math.PI * 2) ** 2 * (base > 0 ? 1 : 0));
    r += radius * (0.62 * top * top + 0.13 * Math.cos(a * 7) * Math.sin(top * Math.PI));
    r -= radius * 0.2 * Math.max(0, shaft) * Math.abs(Math.cos(a * 7)) ** 0.8;
    const crumble = broken && v > 0.86 ? (0.5 + 0.5 * Math.sin(a * 3 + 1)) * radius * 1.3 * ((v - 0.86) / 0.14) : 0;
    return { r: v >= 1 ? 0.001 : r, y: v >= 1 ? height - radius * 0.35 : y - crumble };
  });
  return displace(g, weather(radius * 0.035, 1.1));
}

export class ArchCurve extends THREE.Curve<THREE.Vector3> {
  readonly half: number;
  readonly offset: number;
  readonly depth: number;
  readonly from: number;
  readonly to: number;
  constructor(half: number, offset: number, depth: number, from = 0, to = 1) {
    super();
    this.half = half;
    this.offset = offset;
    this.depth = depth;
    this.from = from;
    this.to = to;
  }
  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const s = this.from + (this.to - this.from) * t;
    const r = this.half * 2 + this.offset;
    const end = Math.acos(-this.half / r);
    const left = s < 0.5;
    const k = left ? s * 2 : (1 - s) * 2;
    const a = Math.PI + (end - Math.PI) * k;
    const x = this.half + r * Math.cos(a);
    return target.set(left ? x : -x, r * Math.sin(a), this.depth);
  }
}

/** Pointed equilateral arch head, extruded with a bevel. The curve starts at the springing line, y = 0. */
export function archHead(half: number, thick: number, depth: number, broken = false): THREE.BufferGeometry {
  const end = broken ? 0.4 : 1;
  const shape = new THREE.Shape();
  const outer = new ArchCurve(half, thick * 0.5, 0, 0, end);
  const inner = new ArchCurve(half, -thick * 0.5, 0, 0, end);
  const n = 44;
  const p = new THREE.Vector3();
  outer.getPoint(0, p);
  shape.moveTo(p.x, p.y);
  for (let i = 1; i <= n; i++) {
    outer.getPoint(i / n, p);
    shape.lineTo(p.x, p.y);
  }
  for (let i = n; i >= 0; i--) {
    inner.getPoint(i / n, p);
    shape.lineTo(p.x, p.y);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: thick * 0.12, bevelThickness: thick * 0.12, bevelSegments: 3, steps: 2 });
  g.translate(0, 0, -depth / 2);
  return displace(g, weather(thick * 0.05, 1.2));
}

/** A slab cut from a ring, used for the dais, terraces and spiral steps. */
export function ringBlock(inner: number, outer: number, from: number, to: number, height: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, from, to, false);
  shape.absarc(0, 0, inner, to, from, true);
  const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 2, curveSegments: 14 });
  g.rotateX(-Math.PI / 2);
  return displace(g, weather(0.035, 1.6));
}

function branch(parts: THREE.BufferGeometry[], from: THREE.Vector3, dir: THREE.Vector3, length: number, radius: number, depth: number, flat: boolean, rng: Rng): void {
  const to = from.clone().addScaledVector(dir, length);
  const g = new THREE.CylinderGeometry(radius * 0.72, radius, length * 1.06, flat ? 3 : 5, 1, true);
  g.translate(0, length / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(from.x, from.y, from.z);
  parts.push(g);
  if (depth === 0) {
    if (!flat) {
      const tip = new THREE.SphereGeometry(radius * 1.15, 5, 4);
      tip.translate(to.x, to.y, to.z);
      parts.push(tip);
    }
    return;
  }
  const kids = flat ? 2 + (rng() > 0.62 ? 1 : 0) : 2 + Math.floor(rng() * 2);
  for (let i = 0; i < kids; i++) {
    const spread = ((i / Math.max(1, kids - 1)) * 2 - 1) * (flat ? 0.5 : 0.62) + (rng() - 0.5) * 0.35;
    const next = dir.clone();
    if (flat) next.applyAxisAngle(new THREE.Vector3(0, 0, 1), spread);
    else next.applyAxisAngle(new THREE.Vector3(Math.cos(i * 2.1 + rng()), 0, Math.sin(i * 2.1 + rng())).normalize(), Math.abs(spread) + 0.28);
    next.y += flat ? 0.06 : 0.16;
    next.normalize();
    branch(parts, to, next, length * (flat ? 0.8 : 0.76) * (0.86 + rng() * 0.28), radius * 0.72, depth - 1, flat, rng);
  }
}

export function seaFan(rng: Rng): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  branch(parts, new THREE.Vector3(), new THREE.Vector3(0, 1, 0), 0.52, 0.075, 6, true, rng);
  // A shallow cup keeps the fan from reading as a cut-out.
  return displace(merge(parts), (p) => {
    p.z += p.x * p.x * 0.13 + noise3(p.x * 2, p.y * 2, 0) * 0.06;
  });
}

export function stagCoral(rng: Rng): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng();
    branch(parts, new THREE.Vector3(Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12), new THREE.Vector3(Math.cos(a) * 0.55, 1, Math.sin(a) * 0.55).normalize(), 0.42 + rng() * 0.16, 0.085, 3, false, rng);
  }
  return merge(parts);
}

export function tubeSponge(rng: Rng): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const h = 0.55 + rng() * 0.95;
    const r = 0.13 + rng() * 0.08;
    const g = revolve(14, 14, (v, a) => {
      const wall = v < 0.75;
      const t = wall ? v / 0.75 : 1 - (v - 0.75) / 0.25;
      return { r: (wall ? r * (0.72 + 0.4 * t + 0.07 * Math.sin(a * 5 + t * 9)) : r * (0.78 + 0.3 * t)) * (v >= 1 ? 0.2 : 1), y: wall ? t * h : h * (0.55 + 0.45 * t) };
    });
    const a = (i / 6) * Math.PI * 2;
    g.rotateZ((rng() - 0.5) * 0.4);
    g.translate(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
    parts.push(g);
  }
  return merge(parts);
}

export function brainCoral(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 40, 22);
  displace(g, (p) => {
    const groove = Math.sin(p.x * 11 + Math.sin(p.z * 7) * 2.2 + Math.sin(p.y * 9) * 1.6);
    p.multiplyScalar(1 + groove * 0.045);
    p.y = p.y * 0.72 + 0.2;
  });
  g.computeVertexNormals();
  return g;
}

export function rockSpire(): THREE.BufferGeometry {
  const g = revolve(30, 26, (v, a) => {
    const knob = 1 + (0.06 + 0.24 * v) * Math.sin(a * 3 + v * 7) + 0.1 * Math.sin(a * 5 - v * 13);
    return { r: Math.max(0.001, (1.25 * (1 - v) ** 0.62 + 0.12 * Math.sin(v * 19)) * knob * (v >= 1 ? 0 : 1)), y: v * 10 - 2.6 };
  });
  return g;
}

export function kelpFrond(): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const rows = 14;
  for (let plane = 0; plane < 2; plane++) {
    const c = plane ? 0 : 1;
    const s = plane ? 1 : 0;
    const start = position.length / 3;
    for (let i = 0; i <= rows; i++) {
      const h = i / rows;
      const w = (0.035 + 0.1 * Math.sin(Math.PI * Math.min(1, h * 0.94 + 0.06))) * (1 + 0.24 * Math.sin(h * 26 + plane * 2)) * (1 - h ** 6);
      for (const k of [-1, 0, 1]) {
        const fold = k === 0 ? 0 : 0.03;
        position.push(k * w * c + fold * s, h, k * w * s + fold * c);
        normal.push(s + k * c * 0.4, 0.1, c + k * s * 0.4);
        uv.push(k * 0.5 + 0.5, h);
      }
      if (i < rows) for (let k = 0; k < 2; k++) {
        const a = start + i * 3 + k;
        index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
      }
    }
  }
  for (let i = 0; i < 9; i++) {
    const h = 0.12 + i * 0.092;
    const a = i * 2.4;
    const len = 0.34 * (1 - h * 0.45);
    const start = position.length / 3;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const quad: [number, number, number, number][] = [[0, 0, 0, 0.5], [len * 0.45, 0.018, 0.045, 0], [len * 0.45, 0.018, -0.045, 1], [len, 0.052, 0, 0.5]];
    for (const [along, rise, side, u] of quad) {
      position.push(dx * along - dz * side, h + rise, dz * along + dx * side);
      normal.push(-dx * 0.3, 0.9, -dz * 0.3);
      uv.push(u, Math.min(1, h + rise));
    }
    index.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  return g;
}

export function anemone(rng: Rng): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 26; i++) {
    const ringT = Math.sqrt((i + 0.5) / 26);
    const a = i * 2.39996;
    const lean = ringT * 0.95;
    const len = 0.42 + rng() * 0.16;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(Math.cos(a) * ringT * 0.17, 0, Math.sin(a) * ringT * 0.17),
      new THREE.Vector3(Math.cos(a) * (ringT * 0.2 + lean * 0.14), len * 0.65, Math.sin(a) * (ringT * 0.2 + lean * 0.14)),
      new THREE.Vector3(Math.cos(a) * (ringT * 0.2 + lean * 0.4), len, Math.sin(a) * (ringT * 0.2 + lean * 0.4)),
    );
    const g = new THREE.TubeGeometry(curve, 5, 0.02, 4, false);
    const uv = g.getAttribute("uv");
    const pos = g.getAttribute("position");
    // Swell the last segment into a bulb and store height in uv.y for sway and glow.
    for (let k = 0; k < uv.count; k++) {
      const t = uv.getX(k);
      const c = curve.getPoint(t);
      const swell = t > 0.8 ? 1.9 : 1.15 - t * 0.35;
      pos.setXYZ(k, c.x + (pos.getX(k) - c.x) * swell, c.y + (pos.getY(k) - c.y) * swell, c.z + (pos.getZ(k) - c.z) * swell);
      uv.setXY(k, uv.getY(k), t);
    }
    parts.push(g);
    const bulb = new THREE.SphereGeometry(0.036, 6, 4);
    const buv = bulb.getAttribute("uv");
    for (let k = 0; k < buv.count; k++) buv.setY(k, 1);
    const tip = curve.getPoint(1);
    bulb.translate(tip.x, tip.y, tip.z);
    parts.push(bulb);
  }
  return merge(parts);
}

export function fishGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  const rows = 14;
  const cols = 10;
  for (let i = 0; i <= rows; i++) {
    const s = i / rows;
    const z = 0.62 - s * 1.3;
    const tall = 0.215 * Math.sin(Math.PI * s ** 0.62) ** 0.9 * (1 - s * 0.18) + 0.028 * s;
    for (let j = 0; j < cols; j++) {
      const a = (j / cols) * Math.PI * 2;
      const wide = tall * 0.46;
      position.push(Math.cos(a) * wide, Math.sin(a) * tall * (Math.sin(a) < 0 ? 0.88 : 1), z);
      if (i < rows) {
        const p = i * cols + j;
        const q = i * cols + ((j + 1) % cols);
        index.push(p, q, p + cols, q, q + cols, p + cols);
      }
    }
  }
  const fin = (points: [number, number, number][]) => {
    const start = position.length / 3;
    for (const p of points) position.push(...p);
    for (let i = 1; i < points.length - 1; i++) index.push(start, start + i, start + i + 1);
  };
  fin([[0, 0, -0.62], [0, 0.1, -0.76], [0, 0.31, -1.05], [0, 0.17, -0.98], [0, 0, -0.84], [0, -0.17, -0.98], [0, -0.29, -1.03], [0, -0.1, -0.76]]);
  fin([[0, 0.17, 0.22], [0, 0.34, -0.08], [0, 0.26, -0.24], [0, 0.12, -0.34]]);
  fin([[0, -0.14, -0.1], [0, -0.26, -0.3], [0, -0.09, -0.36]]);
  fin([[0.08, -0.03, 0.2], [0.27, -0.13, -0.05], [0.09, -0.07, 0.04]]);
  fin([[-0.08, -0.03, 0.2], [-0.27, -0.13, -0.05], [-0.09, -0.07, 0.04]]);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function jellyGeometry(rng: Rng): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const partIds: number[] = [];
  const add = (g: THREE.BufferGeometry, part: number) => {
    const flat = g.index ? g.toNonIndexed() : g;
    for (let i = 0; i < flat.getAttribute("position").count; i++) partIds.push(part);
    parts.push(flat);
  };
  add(
    revolve(22, 48, (v, a) => {
      const phi = v * Math.PI * 0.56;
      const frill = v > 0.86 ? ((v - 0.86) / 0.14) * 0.05 * Math.sin(a * 24) : 0;
      return { r: Math.max(0.001, Math.sin(phi) * (1 + frill)), y: Math.cos(phi) * 0.86 + frill };
    }),
    0,
  );
  add(revolve(10, 24, (v) => ({ r: Math.max(0.001, Math.sin(v * Math.PI * 0.5) * 0.52), y: 0.12 + Math.cos(v * Math.PI * 0.5) * 0.5 })), 0);
  const ribbon = (radius: number, a: number, len: number, width: number, waves: number) => {
    const g = new THREE.PlaneGeometry(1, 1, 1, 20);
    const pos = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    for (let i = 0; i < pos.count; i++) {
      const d = 0.5 - pos.getY(i);
      const side = pos.getX(i) * width * (1 - d * 0.7);
      const r = radius * (1 - d * 0.35) + Math.sin(d * waves) * width * 0.8;
      pos.setXYZ(i, Math.cos(a) * r - Math.sin(a) * side, -0.12 - d * len, Math.sin(a) * r + Math.cos(a) * side);
      uv.setY(i, d);
    }
    g.computeVertexNormals();
    add(g, 1);
  };
  for (let i = 0; i < 18; i++) ribbon(0.9, (i / 18) * Math.PI * 2, 2.1 + rng() * 1.7, 0.035, 5);
  for (let i = 0; i < 5; i++) ribbon(0.2, (i / 5) * Math.PI * 2, 1.7 + rng() * 0.5, 0.24, 22);
  const g = merge(parts);
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(partIds, 1));
  return g;
}

export function mantaGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const skin: number[] = [];
  const index: number[] = [];
  const span = 2.4;
  const U = 48;
  const V = 18;
  const lead = (a: number) => 1.02 - 0.32 * a - 1.18 * a ** 2.1 + 0.16 * Math.sin(a * Math.PI) - 0.12 * a ** 8;
  const trail = (a: number) => -0.82 + 0.1 * a + 0.52 * Math.sin(a * Math.PI) ** 1.2 * (0.6 + 0.4 * a) + 0.1 * a ** 3;
  for (const side of [1, -1]) {
    const start = position.length / 3;
    for (let i = 0; i <= U; i++) {
      const u = (i / U) * 2 - 1;
      const a = Math.abs(u);
      const z0 = lead(a);
      const z1 = Math.min(trail(a), z0 - 0.02);
      for (let j = 0; j <= V; j++) {
        const v = j / V;
        const foil = Math.sin(Math.PI * v ** 0.62) ** 0.8;
        const body = Math.exp(-((a * 5.2) ** 2)) * 0.2 + 0.1 * (1 - a) ** 1.4 + 0.006;
        position.push(u * span, side * body * foil * (side > 0 ? 1 : 0.62), z0 + (z1 - z0) * v);
        skin.push(a, v, side);
        if (i < U && j < V) {
          const p = start + i * (V + 1) + j;
          const q = p + V + 1;
          if (side > 0) index.push(p, p + 1, q, q, p + 1, q + 1);
          else index.push(p, q, p + 1, q, q + 1, p + 1);
        }
      }
    }
  }
  const tube = (points: THREE.Vector3[], r0: number, r1: number, flat: number, spanAt: number) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const g = new THREE.TubeGeometry(curve, 22, 1, 8, false);
    const pos = g.getAttribute("position");
    const uv = g.getAttribute("uv");
    const start = position.length / 3;
    for (let i = 0; i < pos.count; i++) {
      const t = uv.getX(i);
      const c = curve.getPointAt(t);
      const r = (r0 + (r1 - r0) * t) * (t >= 0.999 ? 0.1 : 1);
      position.push(c.x + (pos.getX(i) - c.x) * r * flat, c.y + (pos.getY(i) - c.y) * r, c.z + (pos.getZ(i) - c.z) * r);
      skin.push(spanAt, 0.35 + t * 0.6, 1);
    }
    const idx = g.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) index.push(start + idx.getX(i));
    g.dispose();
  };
  tube([new THREE.Vector3(0, 0.03, -0.74), new THREE.Vector3(0, 0.05, -1.5), new THREE.Vector3(0, 0.02, -2.4), new THREE.Vector3(0, 0.05, -3.3)], 0.055, 0.006, 1, 0.18);
  for (const s of [1, -1]) {
    tube([new THREE.Vector3(s * 0.36, 0, 0.82), new THREE.Vector3(s * 0.42, -0.02, 1.12), new THREE.Vector3(s * 0.33, -0.08, 1.38), new THREE.Vector3(s * 0.19, -0.14, 1.46)], 0.085, 0.03, 0.55, 0.12);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("aSkin", new THREE.Float32BufferAttribute(skin, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A crystal conch: seven twisting lobes flaring to a struck lip, with shards at its foot. */
export function crystalBell(anchorShape: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const lobes = anchorShape ? 6 : 7;
  parts.push(
    revolve(36, 84, (v, a) => {
      const flare = anchorShape ? 0.24 + 0.25 * Math.sin(v * 2.6 + 0.2) + 0.32 * v ** 5 : 0.2 + 0.2 * Math.sin(v * 2.5) + 0.42 * v ** 4.4;
      const ridge = 1 + (0.035 + 0.1 * v) * Math.cos(a * lobes) + 0.012 * Math.sin(v * 38);
      return { r: flare * ridge, y: v * 2.4 + 0.09 * v * Math.cos(a * lobes), twist: v * (anchorShape ? 0.5 : 1.25) };
    }),
  );
  for (let i = 0; i < 9; i++) {
    const a = i * 2.39996;
    const h = 0.42 + ((i * 37) % 11) * 0.055;
    const shard = new THREE.CylinderGeometry(0.055, 0.1, h, 6, 1, true);
    const cap = new THREE.ConeGeometry(0.055, 0.15, 6, 1, true);
    cap.translate(0, h / 2 + 0.075, 0);
    for (const g of [shard, cap]) {
      const uv = g.getAttribute("uv");
      for (let k = 0; k < uv.count; k++) uv.setY(k, uv.getY(k) * 0.5);
      g.translate(0, h / 2, 0);
      g.rotateZ(-0.42);
      g.rotateY(-a);
      g.translate(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
      parts.push(g);
    }
  }
  return merge(parts);
}

/** A soft flare of light around an anchor's plinth. uv.y runs from the stone lip (0) to the vanishing edge (1). */
export function collarGlow(): THREE.BufferGeometry {
  const rows = 10;
  const band = (edge: (t: number) => [number, number]) => new THREE.LatheGeometry(Array.from({ length: rows + 1 }, (_, i) => new THREE.Vector2(...edge(i / rows))), 72);
  // One sheet spills outward over the lip, the other rises a little against the crystal.
  return merge([band((t) => [0.78 + t * 0.72, 0.02 - t * t * 0.3]), band((t) => [0.8 + t * 0.1, t * 0.42])]);
}
