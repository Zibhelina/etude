// Riddle lanterns rising up the middle of the night canal, fireworks between its roofs, and the small moments that keep
// every scenario alive.

import * as THREE from "three";
import { CINNABAR, CYAN, GOLD, JADE, Plaque, WHITE, centred, curve, paintBoard, vec, type ActorKit } from "./world-actor-kit";
import { Pieces, SITE, TAU, damp, place, taperedTube } from "./world-architecture";

const { lerp, smoothstep, clamp } = THREE.MathUtils;

export interface LanternVisual {
  readonly id: number;
  /** -1..1 across the canal. */
  readonly x: number;
  /** 0 on the water, 1 high in the sky. */
  readonly height: number;
  readonly word: string;
  readonly highlightChar: string;
  readonly urgent: boolean;
}

export type AmbientMoment = "koi-leap" | "petal-gust" | "lantern-wave" | "lightning";

export interface ShanshuiLanterns {
  /** The riddle lanterns and their labels, apart from the shared effects. */
  readonly cast: THREE.Group;
  syncLanterns(lanterns: readonly LanternVisual[], activeId: number | null): void;
  triggerFireworks(count?: number): void;
  /** `around` is what a gust of petals swirls about; the pavilion unless given. */
  triggerAmbientLife(kind: AmbientMoment, around?: THREE.Vector3): void;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

/** Six paper panels swelling between lacquer ribs, lit from below. */
function sculptLantern(): { paper: THREE.BufferGeometry; trim: THREE.BufferGeometry } {
  const outline = [[0.4, -0.72], [0.56, -0.5], [0.66, -0.08], [0.64, 0.34], [0.5, 0.62], [0.26, 0.78]] as const;
  const shell = new THREE.LatheGeometry(outline.map(([r, y]) => new THREE.Vector2(r, y)), 6).toNonIndexed();
  shell.computeVertexNormals();
  const paper = new Pieces().add(shell, null, (p) => new THREE.Color(1.75, 0.6, 0.13).lerp(new THREE.Color(0.8, 0.09, 0.035), smoothstep(p.y, -0.7, 0.6)));
  const trim = new Pieces();
  const [lacquer, gilt] = [new THREE.Color("#8e1a12"), new THREE.Color("#e8b85c")];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU;
    trim.add(taperedTube(outline.map(([r, y]) => vec(Math.sin(a) * r * 1.015, y, Math.cos(a) * r * 1.015)), () => 0.026, 6), null, lacquer);
    trim.add(new THREE.SphereGeometry(0.05, 8, 6), place(Math.sin(a) * 0.68, -0.02, Math.cos(a) * 0.68), gilt);
  }
  for (const [y, r] of [[-0.72, 0.41], [0.78, 0.27]]) trim.add(new THREE.TorusGeometry(r, 0.04, 6, 6), place(0, y, 0, Math.PI / 6, Math.PI / 2), gilt);
  trim.add(new THREE.SphereGeometry(0.085, 10, 8), place(0, 0.86, 0), gilt);
  trim.add(new THREE.CylinderGeometry(0.03, 0.1, 0.5, 8), place(0, -1.06, 0), lacquer);
  trim.add(new THREE.SphereGeometry(0.06, 8, 6), place(0, -0.82, 0), gilt);
  return { paper: paper.merge(), trim: trim.merge() };
}

function sculptKoi(): THREE.BufferGeometry {
  const parts = new Pieces();
  const [gold, pale, red] = ["#ffb02e", "#fff0c4", "#ff6a1c"].map((h) => new THREE.Color(h));
  parts.add(taperedTube(curve([[0.75, 0, 0], [0.3, 0.05, 0], [-0.3, 0.03, 0], [-0.75, -0.04, 0]], 18), (t) => 0.01 + 0.2 * Math.sin(Math.PI * Math.min(1, t * 0.88 + 0.08)) ** 0.8, 12), null, (p) => gold.clone().lerp(red, smoothstep(Math.sin(p.x * 7), 0.3, 0.8)).lerp(pale, smoothstep(-p.y, 0.02, 0.15)));
  const fin = (at: THREE.Matrix4): Pieces => parts.add(new THREE.CircleGeometry(0.42, 10, -0.6, 1.2), at, red);
  for (const lift of [-0.42, 0.42]) fin(place(-0.62, -0.03, 0, Math.PI, 0, lift));
  for (const side of [-1, 1]) fin(place(0.22, -0.06, side * 0.1, side * 2.1, 0.3, 0, 0.75));
  fin(place(0.1, 0.12, 0, Math.PI, 0, -0.7, 0.8));
  return parts.merge();
}

function paintLanternPlaque(ctx: CanvasRenderingContext2D, v: LanternVisual, active: boolean): void {
  paintBoard(ctx, 96, active, v.urgent);
  const chars = [...v.word];
  const size = Math.min(168, 400 / Math.max(1, chars.length));
  chars.forEach((char, k) => {
    ctx.fillStyle = char === v.highlightChar ? "#ffb23e" : "#fff3d6";
    centred(ctx, char, 256 + (k - (chars.length - 1) / 2) * size * 1.04, 211, size);
  });
}

/** One shell: rays from a point, each a string of sparks that lag behind its head and fall with it. */
function createShellMaterial(map: THREE.Texture, origin: THREE.Vector3, tint: THREE.Color, reach: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uMap: { value: map }, uViewport: { value: 800 }, uOrigin: { value: origin }, uTint: { value: tint }, uReach: { value: reach }, uAge: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aLag;
      uniform vec3 uOrigin, uTint;
      uniform float uViewport, uReach, uAge;
      varying vec3 vColor;
      void main() {
        float t = max(0.0, uAge * 2.4 - aLag * 0.34);
        vec3 p = uOrigin + position * uReach * (1.0 - exp(-2.1 * t));
        p.y -= 0.62 * t * t;
        float fade = 1.0 - smoothstep(0.5, 1.0, uAge);
        float twinkle = 0.7 + 0.3 * sin(uAge * 70.0 + dot(position, vec3(31.0, 57.0, 91.0)));
        vColor = mix(uTint, vec3(1.0, 0.93, 0.78), (1.0 - aLag) * exp(-6.0 * t) * 0.7) * (1.5 - 0.9 * aLag) * fade * twinkle;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_PointSize = (0.52 - 0.34 * aLag) * (0.4 + 0.6 * fade) * projectionMatrix[1][1] * uViewport / max(-mv.z, 0.1);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      void main() {
        float g = texture2D(uMap, gl_PointCoord).a;
        gl_FragColor = vec4(vColor * g * (0.3 + 1.6 * g * g), 1.0);
      }
    `,
  });
}

function shellGeometry(rng: () => number, rays: number): THREE.BufferGeometry {
  const LINKS = 11;
  const [at, lag] = [new Float32Array(rays * LINKS * 3), new Float32Array(rays * LINKS)];
  for (let i = 0; i < rays; i++) {
    // Fibonacci sphere, slightly uneven so the shell keeps a full silhouette without looking stamped.
    const y = 1 - (2 * (i + 0.5)) / rays;
    const [r, a] = [Math.sqrt(1 - y * y), i * 2.39996 + rng() * 0.25];
    const dir = vec(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(0.82 + rng() * 0.28);
    for (let k = 0; k < LINKS; k++) {
      dir.toArray(at, (i * LINKS + k) * 3);
      lag[i * LINKS + k] = k / (LINKS - 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(at, 3));
  g.setAttribute("aLag", new THREE.BufferAttribute(lag, 1));
  return g;
}

/** They leave the open water between the moored boats and spread as they climb, neighbours in time at different depths. */
const lanternPoint = (v: LanternVisual, out: THREE.Vector3): THREE.Vector3 => out.set(v.x * lerp(2.6, 4.8, smoothstep(v.height, 0.08, 0.35)), lerp(1.6, 13.5, v.height), lerp(-3, -10, (v.id * 0.618) % 1));

interface LanternActor {
  view: LanternVisual;
  readonly root: THREE.Group;
  readonly paper: THREE.MeshBasicMaterial;
  readonly halo: THREE.SpriteMaterial;
  readonly rim: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  readonly plaque: Plaque;
  readonly phase: number;
  height: number;
  shown: number;
  gone: number;
}

export function buildShanshuiLanterns(kit: ActorKit): ShanshuiLanterns {
  const { group, software, calm, rng, glow, embers, eye, own, play, sized, burst, flash, shockwave, strike } = kit;
  const lanternForm = sculptLantern();
  own(lanternForm.paper);
  own(lanternForm.trim);
  const trimMaterial = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35, emissive: "#ff7a2a", emissiveIntensity: 0.18 }));
  const rimForm = own(new THREE.TorusGeometry(0.86, 0.035, 8, 6));
  const shellForm = own(shellGeometry(rng, software ? 40 : 96));
  const koiForm = own(sculptKoi());
  const koiMaterial = own(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.3, metalness: 0.2, emissive: "#ff9a2a", emissiveIntensity: 0.7 }));

  const PETALS = software ? 40 : 130;
  const petalForm = own(new THREE.CircleGeometry(0.15, 7));
  petalForm.scale(1, 0.66, 1);
  const petals = own(new THREE.InstancedMesh(petalForm, own(new THREE.MeshStandardMaterial({ color: "#ff9fb8", emissive: "#ff7f9f", emissiveIntensity: 0.4, side: THREE.DoubleSide, roughness: 0.8 })), PETALS));
  petals.frustumCulled = petals.visible = false;
  group.add(petals);

  const cast = new THREE.Group();
  group.add(cast);
  const lanterns = new Map<number, LanternActor>();
  /** Already off the field, still playing their exit. */
  const drifting: LanternActor[] = [];
  let activeId: number | null = null;
  /** Gusts still blowing, which share one set of petals. */
  let gusts = 0;
  const [at, pose, turn, scale] = [vec(0, 0, 0), new THREE.Matrix4(), new THREE.Quaternion(), vec(1, 1, 1)];

  const hatchLantern = (view: LanternVisual): LanternActor => {
    const root = new THREE.Group();
    const paper = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false });
    const halo = new THREE.SpriteMaterial({ map: glow, color: "#ff8a34", transparent: true, opacity: 0, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
    const rim = new THREE.Mesh(rimForm, new THREE.MeshBasicMaterial({ color: CINNABAR.clone(), transparent: true, fog: false }));
    rim.rotation.x = Math.PI / 2;
    const aura = new THREE.Sprite(halo);
    aura.renderOrder = 4;
    root.add(aura, new THREE.Mesh(lanternForm.paper, paper), new THREE.Mesh(lanternForm.trim, trimMaterial), rim);
    const plaque = new Plaque();
    cast.add(root, plaque.sprite);
    lanternPoint(view, at);
    shockwave(at.clone().setY(0.25), 2.6, GOLD, true);
    return { view, root, paper, halo, rim, plaque, phase: rng() * TAU, height: view.height, shown: 0, gone: 0 };
  };

  const dropLantern = (a: LanternActor): void => {
    a.root.removeFromParent();
    for (const m of [a.paper, a.halo, a.rim.material, a.plaque]) m.dispose();
  };

  const poseLantern = (a: LanternActor, dt: number, elapsed: number): void => {
    const { view, root, phase } = a;
    const active = view.id === activeId && a.gone === 0;
    const fade = smoothstep(a.gone, 0.15, 1.1);
    a.shown = Math.min(1, a.shown + dt * 1.6);
    a.height += (view.height - a.height) * damp(5, dt);
    lanternPoint({ ...view, height: a.height }, root.position);
    root.position.x += 0.25 * Math.sin(elapsed * 0.6 + phase);
    root.position.y += 0.12 * Math.sin(elapsed * 1.3 + phase) + a.gone * a.gone * 3.2;
    root.rotation.set(0.05 * Math.sin(elapsed * 0.9 + phase), elapsed * 0.22 + phase, 0.06 * Math.sin(elapsed * 0.8 + phase));
    root.scale.setScalar(Math.max(0.001, 1.25 * smoothstep(a.shown, 0, 1) * (1 - fade) * (active ? 1.14 : 1)));
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * (calm ? 2.4 : 6.5));
    a.paper.color.setScalar((active ? 1.05 : 0.78) + 0.06 * Math.sin(elapsed * 9 + phase) + 0.7 * Math.min(1, a.gone * 3));
    a.halo.color.copy(active ? GOLD : CINNABAR);
    a.halo.opacity = (active ? 0.62 + 0.14 * Math.sin(elapsed * 3) : 0.34) * (1 - fade);
    root.children[0].scale.setScalar(active ? 5.4 : 4);
    a.rim.visible = active || view.urgent;
    if (view.urgent) a.rim.material.color.copy(CINNABAR).multiplyScalar(1 + 2.4 * pulse);
    else a.rim.material.color.copy(GOLD).multiplyScalar(1.9);
    a.rim.scale.setScalar(view.urgent ? 1 + 0.14 * pulse : 1);
    a.plaque.paint(JSON.stringify([view.word, view.highlightChar, view.urgent, active]), (ctx) => paintLanternPlaque(ctx, view, active));
    a.plaque.material.opacity = smoothstep(a.shown, 0.4, 1) * (1 - smoothstep(a.gone, 0, 0.3));
    a.plaque.pose(root.position.x, root.position.y + 1.2, root.position.z, eye, active ? 2.3 : 1.9, 20 + a.height + (active ? 2 : 0));
  };

  const syncLanterns = (views: readonly LanternVisual[], active: number | null): void => {
    activeId = active;
    const seen = new Set<number>();
    for (const view of views) {
      seen.add(view.id);
      const known = lanterns.get(view.id);
      if (known) known.view = view;
      else lanterns.set(view.id, hatchLantern(view));
    }
    for (const [id, a] of lanterns) {
      if (seen.has(id)) continue;
      lanterns.delete(id);
      drifting.push(a);
      // One that never reached the sky was answered: send it off in sparks.
      if (a.view.height < 0.97) burst(a.root.position, 36, 4.6, GOLD, 0.46, 1.3, 0.6);
    }
  };

  // Celebrations and ambient life ----------------------------------------------
  const burstShell = (origin: THREE.Vector3, tint: THREE.Color, reach: number): void => {
    const material = createShellMaterial(glow, origin, tint, reach);
    const points = new THREE.Points(shellForm, material);
    points.frustumCulled = false;
    points.renderOrder = 9;
    sized(points);
    group.add(points);
    flash(0.05);
    play({
      age: 0,
      span: 2.4,
      step: (u) => {
        material.uniforms.uAge.value = u;
      },
      free: () => {
        points.removeFromParent();
        material.dispose();
      },
    });
  };

  const triggerFireworks = (count = 3): void => {
    const tints = [GOLD, CINNABAR, JADE];
    for (let k = 0; k < clamp(Math.round(count), 0, 9); k++) {
      const peak = vec(-6 + ((k * 5.1 + rng() * 2) % 12), 11 + rng() * 7, -16 - rng() * 8);
      const base = vec(peak.x + (rng() - 0.5) * 3, 1, peak.z);
      play({
        age: -k * 0.34,
        span: 0.75,
        step: (u) => {
          const p = base.clone().lerp(peak, 1 - (1 - u) ** 2);
          for (let s = 0; s < 2; s++) embers.spawn(p, vec((rng() - 0.5) * 0.5, -1.4, 0), GOLD, 0.44, 0.55, 0.8);
        },
        done: () => {
          burstShell(peak, tints[k % 3], 6 + rng() * 2);
          burstShell(peak, tints[(k + 1) % 3], 3.2);
        },
      });
    }
  };

  const leapKoi = (): void => {
    const [from, way] = [vec(-4.6 + rng() * 2, -0.3, 8.6), rng() > 0.5 ? 1 : -1];
    if (way < 0) from.x += 4.4;
    const fish = new THREE.Mesh(koiForm, koiMaterial);
    group.add(fish);
    const splash = (x: number): void => {
      const p = vec(x, 0.15, from.z);
      for (let k = 0; k < 24; k++) embers.spawn(p, vec((rng() - 0.5) * 3, 2 + rng() * 3.4, (rng() - 0.5) * 3), k % 3 ? WHITE : JADE, 0.3, 0.9, 7);
      shockwave(p.setY(0.2), 2.4, JADE, true);
    };
    splash(from.x);
    play({
      age: 0,
      span: 1.15,
      step: (u) => {
        fish.position.set(from.x + way * 4.4 * u, from.y + 13.2 * u * (1 - u), from.z);
        fish.rotation.set(0.25 * Math.sin(u * 20), way > 0 ? 0 : Math.PI, Math.atan2(13.2 * (1 - 2 * u), 4.4));
        fish.scale.setScalar(1.25);
        if (rng() > 0.4) embers.spawn(fish.position, vec(0, -0.6, 0), GOLD, 0.28, 0.6, 1.5);
      },
      done: () => splash(from.x + way * 4.4),
      free: () => fish.removeFromParent(),
    });
  };

  const gustPetals = (around: THREE.Vector3): void => {
    const seeds = Array.from({ length: PETALS }, () => [rng(), rng(), rng(), rng()]);
    petals.visible = true;
    gusts++;
    play({
      age: 0,
      span: 4.2,
      step: (u) => {
        seeds.forEach(([a, b, c, d], k) => {
          const life = clamp(u * 1.35 - d * 0.35, 0, 1);
          const angle = a * TAU + life * (4.5 + 3 * b);
          const r = 2.4 + 5.2 * b * life + 1.6 * Math.sin(life * 5 + c * 6);
          at.set(around.x + Math.cos(angle) * r - 3 * life, 1.8 + c * 5.5 + 5 * life * (1 - 0.4 * c), around.z + 2 + Math.sin(angle) * r);
          turn.setFromEuler(new THREE.Euler(life * 11 + a * 6, life * 7 + b * 6, life * 9));
          petals.setMatrixAt(k, pose.compose(at, turn, scale.setScalar(Math.max(0.0001, Math.sin(life * Math.PI) ** 0.5))));
        });
        petals.instanceMatrix.needsUpdate = true;
      },
      done: () => {
        petals.visible = --gusts > 0;
      },
    });
  };

  const sweepShimmer = (): void => {
    play({
      age: 0,
      span: 2.6,
      step: (u) => {
        const x = lerp(-17, 17, u);
        for (let k = 0; k < (software ? 2 : 4); k++) {
          const z = lerp(-12, 9, rng());
          embers.spawn(vec(x + (rng() - 0.5) * 1.6, 0.5 + 3 * rng() + 2.4 * Math.sin(u * 9 + z * 0.4), z), vec(1.6, 0.9 + rng(), 0), rng() > 0.25 ? GOLD : CINNABAR, 0.36, 1.5, -0.2);
        }
      },
    });
    for (let k = 0; k < 3; k++) play({ age: -k * 0.7, span: 0.01, done: () => shockwave(vec(-8 + k * 5, 0.25, 6 - k * 5), 5.5, GOLD, true) });
  };

  const triggerAmbientLife = (kind: AmbientMoment, around: THREE.Vector3 = SITE.pavilion): void => {
    if (kind === "koi-leap") leapKoi();
    else if (kind === "petal-gust") gustPetals(around);
    else if (kind === "lantern-wave") sweepShimmer();
    else {
      const x = -14 + rng() * 26;
      strike(vec(x + 3, 34, -48), vec(x, 12, -48), CYAN, 0, 2);
    }
  };

  const update = (dt: number, elapsed: number): void => {
    for (const a of lanterns.values()) poseLantern(a, dt, elapsed);
    for (let i = drifting.length - 1; i >= 0; i--) {
      drifting[i].gone += dt;
      poseLantern(drifting[i], dt, elapsed);
      if (drifting[i].gone > 1.15) dropLantern(drifting.splice(i, 1)[0]);
    }
  };

  const dispose = (): void => {
    for (const a of [...lanterns.values(), ...drifting.splice(0)]) dropLantern(a);
    lanterns.clear();
  };

  return { cast, syncLanterns, triggerFireworks, triggerAmbientLife, update, dispose };
}
