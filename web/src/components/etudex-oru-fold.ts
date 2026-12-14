// Absolute timestamps keep the pose independent of refresh rate, including after a suspended tab.
const UNFOLD = 510,
  HOLD = 620,
  REFOLD = 720;
const clamp = (x: number) => Math.max(0, Math.min(1, x));
function ease(x: number, start: number, end: number) {
  const u = clamp((x - start) / (end - start));
  return u * u * (3 - 2 * u);
}

type Tap = { at: number; x: number; y: number };
export type FoldState = {
  start: number;
  from: number;
  arrival: number;
  release: number;
  reduced: boolean;
  impulses: number;
  taps: Tap[];
};

export function foldAt(state: FoldState | null, now: number) {
  if (state) {
    if (now < state.arrival) {
      const fraction = clamp((now - state.start) / (state.arrival - state.start));
      return { phase: "unfolding", t: state.from * (1 - fraction) } as const;
    }
    if (now < state.release) return { phase: "paper", t: 0 } as const;
    const duration = state.reduced ? 120 : REFOLD;
    if (now < state.release + duration) return { phase: "refolding", t: (now - state.release) / duration } as const;
  }
  return { phase: "crane", t: 1 } as const;
}

// x and y are signed distances from the sheet center, normalized to its half width.
export function clickFold(state: FoldState | null, now: number, reduced: boolean, x = 0, y = 0): FoldState {
  const { phase, t } = foldAt(state, now);
  const duration = reduced ? 100 : phase === "unfolding" ? 390 : UNFOLD;
  const arrival = now + t * duration;
  const impulses = (phase === "crane" ? 0 : state?.impulses ?? 0) + Number(phase === "paper" && !reduced);
  const taps = reduced ? [] : (state?.taps ?? []).filter((tap) => now - tap.at < 480).slice(-7);
  if (phase === "paper" && !reduced) {
    const side = impulses % 2 ? 1 : -1;
    taps.push({ at: now, x: Math.abs(x) < 0.2 ? side * 0.7 : x, y: Math.abs(y) < 0.2 ? -0.6 : y });
  }
  return { start: now, from: t, arrival, release: arrival + HOLD, reduced, impulses, taps };
}

const pulse = (t: number, a: number, b: number) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * ease(t, a, b)));
export function hatPose(t: number) {
  const lift = 1 - ease(t, 0.69, 0.926);
  const rebound = pulse(t, 0.926, 0.966) - 0.42 * pulse(t, 0.966, 1);
  return {
    x: -46 * lift + 21 * Math.sin(Math.PI * lift),
    y: -163 * lift + 12 * rebound,
    angle: -24 * lift + 3 * rebound,
    opacity: ease(t, 0.694, 0.824),
  };
}

// Canonical Oru paint order, in the 848 × 650 logo viewBox.
export const oruFaces = [
  { name: "back-wing", points: "385,571 600,180 622,525 420,612" },
  { name: "tail", points: "598,774 670,664 854,547 652,798" },
  { name: "chest", points: "284,663 292,650 385,571 426,598 314,798" },
  { name: "front-wing", points: "420,594 919,363 600,773 414,610" },
  { name: "neck", points: "226,360 289,387 385,571 284,663 238,426 226,422" },
  { name: "beak", points: "104,466 226,360 238,426" },
  { name: "body", points: "314,798 420,594 652,798" },
] as const;

type Point = [number, number, number];
const pt = (x: number, y: number, z = 0): Point => [x, y, z];
const add = (a: Point, b: Point) => pt(a[0] + b[0], a[1] + b[1], a[2] + b[2]);
const sub = (a: Point, b: Point) => pt(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mul = (a: Point, k: number) => pt(a[0] * k, a[1] * k, a[2] * k);
const mix = (a: Point, b: Point, t: number) => add(a, mul(sub(b, a), t));
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point) => pt(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
const unit = (a: Point) => mul(a, 1 / (Math.hypot(...a) || 1));
const center = pt(512, 489);
const eye = pt(512, 489, 2120);
const sun = unit(pt(-0.54, -0.72, 1));
const { PI } = Math;
const master = oruFaces.map((face) =>
  face.points.split(" ").map((pair) => {
    const [x, y] = pair.split(",").map(Number);
    return pt(x, y);
  })
);

// Rodrigues rotation about a crease in the parent flap's coordinate system.
function hinge(a: Point, b: Point, angle: number) {
  const axis = unit(sub(b, a));
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return (point: Point) => {
    const v = sub(point, a);
    return add(a, add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c))));
  };
}

function project(p: Point) {
  const [x, y] = mix(center, p, eye[2] / (eye[2] - p[2]));
  return [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as const;
}

type Paint = (typeof oruFaces)[number]["name"] | "paper" | "lining";
type Panel = {
  path: string;
  paint: Paint;
  shade: number;
  specular: number;
  contact?: { x1: number; y1: number; x2: number; y2: number; strength: number };
};
type Crease = { path: string; opacity: number };
export type FoldInput = { now: number; x: number; y: number; taps: Tap[] };

// Each shadow is a short perpendicular gradient clipped by the receiving panel.
export function foldGeometry(t: number, input: FoldInput = { now: 0, x: 0, y: 0, taps: [] }) {
  const panels: Panel[] = [];
  const creases: Crease[] = [];
  const detail = 1 - ease(t, 0.84, 0.99);
  const path = (points: Point[]) => "M" + points.map(project).join("L");
  const halfVector = unit(pt(0.36 + input.x * 0.13, -0.36 + input.y * 0.13, 1));
  function panel(points: Point[], paint: Paint, edge?: [Point, Point, number]) {
    const [a, b] = points;
    const normal = unit(cross(sub(b, a), sub(points.at(-1)!, a)));
    const light = dot(normal, sun) * Math.sign(dot(normal, sub(eye, a)));
    // A narrow reflection catches each moving facet as it turns through the light.
    const specular = Math.pow(Math.abs(dot(normal, halfVector)), 26) * (1 - Math.abs(normal[2]) ** 8);
    const face: Panel = { path: path(points) + "Z", paint, shade: (light - sun[2]) * detail, specular: specular * detail };
    if (edge && edge[2] * detail > 0.001) {
      const [x1, y1] = project(edge[0]),
        [x, y] = project(edge[1]);
      const reach = (34 + 53 * edge[2]) / (Math.hypot(x - x1, y - y1) || 1);
      face.contact = { x1, y1, x2: x1 - (y - y1) * reach, y2: y1 + (x - x1) * reach, strength: edge[2] * detail };
    }
    panels.push(face);
  }
  function crease(a: Point, b: Point, opacity: number) {
    if (opacity > 0.001) creases.push({ path: path([a, b]), opacity });
  }

  const glints: { opacity: number; sweep: number }[] = [];
  if (t < 0.23) {
    // Four triangles share the diagonal and center vertex. A tap bends the
    // nearest corner first, then travels through the two adjacent creases.
    const fold = ease(t, 0, 0.23);
    const free = 1 - fold;
    let pitch = -0.105 + 0.13 * input.y + 0.022 * Math.sin(input.now / 370);
    let yaw = 0.095 + 0.16 * input.x;
    const corners = [pt(-390, 0), pt(0, -390), pt(390, 0), pt(0, 390)];
    for (const tap of input.taps) {
      const age = input.now - tap.at;
      if (age < 0 || age >= 480) continue;
      const wave = (ms: number) => (ms < 0 ? 0 : Math.sin(ms / 33) * Math.exp(-ms / 105));
      pitch -= 0.24 * tap.y * wave(age);
      yaw += 0.28 * tap.x * wave(age);
      for (const p of corners) {
        const distance = Math.hypot((p[0] + p[1]) / 550 - tap.x, (p[1] - p[0]) / 550 - tap.y);
        p[2] -= (156 * wave(age - 43 * distance)) / (1 + distance * 1.8);
      }
      if (age < 300)
        glints.push({
          opacity: pulse(age, 0, 300),
          sweep: Math.sign(tap.x) * (ease(age, 0, 300) - 0.5),
        });
    }
    pitch = 0.46 * Math.tanh(pitch / 0.46);
    yaw = 0.5 * Math.tanh(yaw / 0.5);
    for (const corner of corners) corner[2] = 144 * Math.tanh(corner[2] / 144);
    const [l, top, r, bottom] = corners;
    const turn = hinge(pt(0, 0), pt(0, 0, 1), free * (-PI / 4 + 0.055));
    const tilt = hinge(pt(0, 0), pt(1, 0), free * pitch - 0.14 * Math.sin(PI * fold));
    const swivel = hinge(pt(0, 0), pt(0, 1), free * yaw);
    const offset = pt(512, 489 + 186 * fold + 6 * free * Math.sin(input.now / 315));
    const pose = (p: Point) => add(offset, turn(tilt(swivel(p))));
    const [a, b, c, d, m] = [l, top, r, hinge(l, r, PI * fold)(bottom), pt(0, 0)].map(pose);
    const valley = 0.57 * Math.sin(PI * fold);
    panel([a, b, m], "paper", [c, a, valley]);
    panel([m, b, c], "paper", [c, a, valley]);
    const surface = visible(a, c, d) ? "paper" : "lining";
    panel([a, m, d], surface);
    panel([m, c, d], surface);
    crease(a, c, 0.34 + valley);
    crease(b, m, 0.32);
    crease(m, d, 0.32);
    for (const tip of [b, d]) {
      crease(m, mix(a, tip, 0.5), 0.19 * free);
      crease(m, mix(c, tip, 0.5), 0.19 * free);
    }
  } else if (t < 0.445) {
    // The two corners of the closed triangle wrap in opposite directions.
    const left = ease(t, 0.23, 0.414),
      right = ease(t, 0.255, 0.445);
    const zoom = ease(t, 0.23, 0.445);
    const radius = 195 + 71 * zoom;
    const mid = pt(512, 480 + 9 * zoom);
    const a = add(mid, pt(-radius, 0)),
      b = add(mid, pt(radius, 0));
    const q = add(mid, pt(0, -radius)),
      c = add(mid, pt(0, radius));
    const l = hinge(c, a, PI * left)(add(c, pt(-2 * radius, 0)));
    const r = hinge(c, b, PI * right)(add(c, pt(2 * radius, 0)));
    panel([a, c, l], "lining");
    panel([a, q, b, c], "lining", [b, c, 0.52 * Math.sin(PI * right)]);
    panel([c, b, r], visible(c, b, r) ? "lining" : "paper");
    crease(c, a, 0.65 * Math.sin(PI * left));
    crease(c, b, 0.65 * Math.sin(PI * right));
    crease(c, q, 0.32 + 0.31 * right);
  } else {
    // The diamond squashes into the body. Its moving seams carry the wings,
    // reverse-folded neck and tail. The bill rotates locally before the neck.
    const lock = ease(t, 0.445, 0.619);
    const spread = ease(t, 0.565, 0.814);
    const head = ease(t, 0.686, 0.91);
    const crimp = ease(t, 0.804, 0.962);
    const recoil = lock * (1 - spread);
    const spin = hinge(center, add(center, pt(0, 0, 1)), -0.16 * recoil + 0.033 * pulse(t, 0.735, 0.95));
    const pose = (p: Point) => add(spin(p), pt(18 * recoil, -67 * recoil - 12 * pulse(t, 0.78, 0.94)));
    const [back, tail, chest, wing, neck, beak, body] = master;
    const A = mix(pt(379, 356), back[0], lock);
    const B = mix(center, body[1], lock);
    const C = mix(pt(512, 755), body[0], lock);
    const D = mix(pt(778, 489), body[2], lock);
    const F = mix(pt(246, 489), chest[0], lock);
    const E = mix(mix(B, D, 0.84), wing[2], lock);
    const [a, b, c, d, e, f] = [A, B, C, D, E, F].map(pose);
    const far = hinge(A, B, 1.29 * (1 - ease(t, 0.528, 0.756)) - 0.115 * pulse(t, 0.74, 0.848));
    const apex = pose(mix(pt(512, 223), far(back[1]), lock));
    const elbow = pose(mix(pt(512, 356), far(back[2]), lock));
    const tuck = ease(t, 0.445, 0.584);
    const side = unit(sub(D, B));
    const flap = pose(hinge(B, D, PI * tuck)(add(B, pt(266 * side[1], -266 * side[0]))));
    if (visible(b, flap, d)) panel([b, flap, d], "paper");
    // Keep the tiny print overlaps relative to their shared seam during the squash.
    const overlap = (joint: Point, end: Point, origin: Point) => pose(add(joint, mul(sub(end, origin), lock)));
    const near = hinge(B, E, 1.72 * (1 - spread) - 0.135 * pulse(t, 0.794, 0.891));
    const tip = pose(near(wing[1]));
    panel([a, apex, elbow, overlap(B, back[3], body[1])], "back-wing", [tip, b, 0.46 * spread]);
    const train = ease(t, 0.601, 0.799);
    const trail = hinge(E, D, 1.7 * (1 - train) - 0.1 * pulse(t, 0.79, 0.875));
    const tailTip = pose(trail(tail[2]));
    if (train > 0 && visible(e, tailTip, d)) {
      panel([pose(trail(tail[0])), pose(trail(tail[1])), tailTip, d], "tail", [e, tip, 0.46]);
    }
    const notch = mix(mix(f, a, 0.09), overlap(F, chest[1], chest[0]), lock);
    panel([f, notch, a, overlap(B, chest[3], body[1]), c], "chest", [b, c, 0.54 * lock]);
    if (spread > 0 && visible(b, tip, e)) {
      panel([b, tip, e, pose(near(wing[3]))], "front-wing", [d, b, 0.52]);
      crease(b, tip, 0.85);
    }
    const lift = hinge(F, A, 1.83 * (1 - head) - 0.13 * pulse(t, 0.898, 0.966));
    const bill = hinge(neck[0], neck[4], -1.82 * (1 - crimp) + 0.2 * pulse(t, 0.95, 1));
    const [h, i, j, k, n] = [neck[0], neck[1], neck[4], neck[5], bill(beak[0])].map(lift).map(pose);
    if (head > 0 && visible(h, a, f)) {
      panel([h, i, a, f, j, k], "neck", [a, f, 0.35]);
      crease(i, a, 0.77);
      if (crimp > 0 && visible(n, h, j)) {
        panel([n, h, j], "beak");
        crease(h, j, 0.65 * detail);
      }
    }
    panel([c, b, d], "body");
    crease(c, b, 0.42 + 0.45 * lock);
    crease(b, d, 0.87 * lock);
  }
  return { panels, creases, glints, detail, squash: ease(t, 0.445, 0.55) };
}

function visible(a: Point, b: Point, c: Point) {
  return dot(cross(sub(b, a), sub(c, a)), sub(eye, a)) > 0;
}
