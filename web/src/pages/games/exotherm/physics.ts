// Deterministic fixed-step flask simulation: circle bodies, phase buoyancy, reaction fuses,
// heat and overflow pressure, and the ante/draft run loop.

import {
  anteDrops, anteTarget, fuseSeconds, scoreReaction, type RunPlan,
} from "./catalysts.ts";
import {
  SPECIES, arePartners, countEntries, findPartialMatches, matchReactions, type ClusterNode, type ReactionMatch,
} from "./chemistry.ts";
import {
  BASE_Y, CHAIN_WINDOW, CX, DANGER_Y, FINAL_ANTE, LEFT_WALL, MAX_BODIES, NECK_HALF, OVERFLOW_LIMIT, RAIL_Y,
  SURFACE_Y, WORLD_H, halfWidthAt,
  type Body, type EndReason, type Reaction, type ReactionId, type RelicId, type SimEvent, type SimPhase,
  type SpeciesId, type Tether, type WeatherId,
} from "./types.ts";

const H = 1 / 120;
const GRAVITY = 1500;
const MAX_SPEED = 1050;
const BOND_GAP = 11;
const PARTIAL_GAP = 46;
const PULL_GAP = 46;
const DROP_COOLDOWN = 0.36;
const LIQUID_LEVEL = 560;
const REACT_EVERY = 3;
const FUSE_GRACE = 0.14;
const HOT_SECONDS = 1.6;
const SETTLE_MIN = 0.85;
const SETTLE_QUIET = 0.85;
const SETTLE_MAX = 1.6;
const SETTLE_HARD_CAP = 2.0;
const FIZZ_INTERVAL = 0.68;

interface WallSeg { ax: number; ay: number; bx: number; by: number; nx: number; ny: number; }

function buildWalls(): WallSeg[] {
  const right = LEFT_WALL.map(([x, y]) => [2 * CX - x, y] as const).reverse();
  const pts = [...LEFT_WALL, ...right];
  const segs: WallSeg[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    // Walking down the left wall, along the base, and up the right wall keeps the interior on the left hand.
    segs.push({ ax, ay, bx, by, nx: (by - ay) / len, ny: -(bx - ax) / len });
  }
  return segs;
}
const WALLS = buildWalls();

interface Fuse { t: number; need: number; seen: number; }

export interface AnteLog { ante: number; chains: number[]; }

export class ExothermSim {
  readonly plan: RunPlan;
  readonly bodies: Body[] = [];
  tethers: Tether[] = [];
  phase: SimPhase = "play";
  endReason: EndReason | null = null;
  time = 0;
  ante = 1;
  score = 0;
  anteScore = 0;
  target = anteTarget(1);
  dropsLeft = anteDrops(1);
  dropsUsed = 0;
  heat = 16;
  overflow = 0;
  weather: WeatherId;
  relics: RelicId[] = [];
  offers: readonly RelicId[] = [];
  chain = 0;
  chainPoints = 0;
  bestChain = 0;
  peakChainKj = 0;
  readonly discovered = new Set<ReactionId>();
  readonly log: AnteLog[] = [{ ante: 1, chains: [] }];
  aimX = CX;
  cooldown = 0;
  phaseTime = 0;

  private queue: SpeciesId[];
  private queueAt = 0;
  private nextId = 1;
  private acc = 0;
  private ticks = 0;
  private sinceReaction = 99;
  private sinceDrop = 99;
  private uvClock = 0;
  private fizzClock = 0;
  private bonusUsed = false;
  private saveUsed = false;
  /** Set by a Tesla arc: the next reaction links to the current chain. */
  private armed = false;
  private readonly fuses = new Map<string, Fuse>();
  private events: SimEvent[] = [];

  constructor(plan: RunPlan) {
    this.plan = plan;
    this.weather = plan.weather(1);
    this.queue = [...plan.queue(1)];
    this.events.push({ type: "ante-start", ante: 1, weather: this.weather });
  }

  get overflowLimit(): number { return OVERFLOW_LIMIT + (this.relics.includes("vent-stack") ? 2 : 0); }
  get current(): SpeciesId | null { return this.dropsLeft > 0 ? this.queue[this.queueAt % this.queue.length] : null; }
  get canDrop(): boolean { return this.phase === "play" && this.dropsLeft > 0 && this.cooldown <= 0 && this.bodies.length < MAX_BODIES; }

  upcoming(n: number): SpeciesId[] {
    const out: SpeciesId[] = [];
    for (let i = 1; i <= n && i < this.dropsLeft; i++) out.push(this.queue[(this.queueAt + i) % this.queue.length]);
    return out;
  }

  drainEvents(): SimEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  aim(x: number): void {
    const r = this.current ? SPECIES[this.current].radius : 34;
    const lim = NECK_HALF - r - 2;
    if (Number.isFinite(x)) this.aimX = Math.max(CX - lim, Math.min(CX + lim, x));
  }

  drop(): boolean {
    const id = this.current;
    if (!id || !this.canDrop) return false;
    this.aim(this.aimX);
    const b = this.addBody(id, this.aimX, RAIL_Y);
    b.grow = 1;
    b.r = SPECIES[id].radius;
    b.vy = 260;
    b.falling = true;
    this.dropsLeft--;
    this.dropsUsed++;
    this.queueAt++;
    this.cooldown = DROP_COOLDOWN;
    this.sinceDrop = 0;
    this.aim(this.aimX);
    this.events.push({ type: "drop", x: b.x });
    return true;
  }

  /** Trades the hovering orb with the next one, so a reagent can be held back to set up a chain. */
  swap(): boolean {
    if (this.phase !== "play" || this.dropsLeft < 2) return false;
    const n = this.queue.length;
    const i = this.queueAt % n, j = (this.queueAt + 1) % n;
    [this.queue[i], this.queue[j]] = [this.queue[j], this.queue[i]];
    this.aim(this.aimX);
    return true;
  }

  addBody(species: SpeciesId, x: number, y: number): Body {
    const b: Body = {
      id: this.nextId++, species, x, y, vx: 0, vy: 0, r: SPECIES[species].radius * 0.35, grow: 0.35,
      age: 0, angle: ((this.nextId * 2.399) % 6.283) - 3.14, hot: 0, falling: false, over: 0,
    };
    this.bodies.push(b);
    return b;
  }

  /** Locks in a drafted relic (or skips with null) and opens the next ante. */
  draft(id: RelicId | null): boolean {
    if (this.phase !== "draft" || (id !== null && !this.offers.includes(id))) return false;
    if (id) this.relics = [...this.relics, id];
    this.offers = [];
    this.ante++;
    this.anteScore = 0;
    this.target = anteTarget(this.ante);
    this.dropsLeft = anteDrops(this.ante);
    this.weather = this.plan.weather(this.ante);
    this.queue = [...this.plan.queue(this.ante)];
    this.queueAt = 0;
    this.heat = Math.min(this.heat, this.restHeat());
    this.overflow = 0;
    this.bonusUsed = false;
    this.saveUsed = false;
    this.uvClock = 0;
    this.fizzClock = 0;
    this.sinceDrop = 0;
    this.log.push({ ante: this.ante, chains: [] });
    if (this.relics.includes("vent-stack")) this.vent(4, true);
    this.setPhase("play");
    this.events.push({ type: "ante-start", ante: this.ante, weather: this.weather });
    return true;
  }

  step(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.acc = Math.min(0.1, this.acc + dt);
    while (this.acc >= H) {
      this.acc -= H;
      this.tick();
    }
  }

  private restHeat(): number { return Math.min(38, 15 + this.ante * 3) - (this.weather === "cryo-bath" ? 8 : 0); }

  private setPhase(phase: SimPhase): void { this.phase = phase; this.phaseTime = 0; }

  private tick(): void {
    this.time += H;
    this.phaseTime += H;
    this.ticks++;
    if (this.phase === "draft" || this.phase === "over") return;
    if (this.phase === "shatter") {
      this.tickShatter();
      return;
    }
    this.cooldown = Math.max(0, this.cooldown - H);
    this.sinceReaction += H;
    this.sinceDrop += H;
    if (this.sinceReaction > CHAIN_WINDOW && this.chain > 0) this.closeChain();

    this.integrate();
    for (let k = 0; k < 4; k++) this.solve(k === 0);
    if (this.ticks % REACT_EVERY === 0) this.react(H * REACT_EVERY);
    // A reaction may have ended the run inside react().
    if (this.phase !== "play" && this.phase !== "settle") return;
    this.tickPressure();
    this.tickRun();
  }

  // ── Motion ────────────────────────────────────────────────────────────────

  private integrate(): void {
    const squeeze = this.weather === "high-pressure" ? 0.9 : 1;
    for (const b of this.bodies) {
      const s = SPECIES[b.species];
      b.age += H;
      b.hot = Math.max(0, b.hot - H);
      if (b.grow < 1) b.grow = Math.min(1, b.grow + H * 4.2);
      const full = s.radius * (s.phase === "gas" ? squeeze : 1) * b.grow;
      b.r += (full - b.r) * Math.min(1, H * 14);

      const wasAbove = b.y < SURFACE_Y;
      const sub = Math.max(0, Math.min(1, (b.y + b.r - SURFACE_Y) / (2 * b.r)));
      let lift: number;
      if (s.phase === "gas") {
        // Chlorine is about 2.5 times denser than air, so it hangs low instead of rising.
        lift = b.species === "Cl2" ? Math.max(-240, Math.min(240, (610 - b.y) * 2.4)) : -520;
      } else if (s.phase === "liquid") {
        lift = Math.max(-260, Math.min(300, (LIQUID_LEVEL - b.y) * 2.2));
      } else {
        lift = 760;
      }
      b.vy += (GRAVITY * (1 - sub) + lift * sub) * H;
      // Slow convection from the burner keeps settled layers alive.
      const stir = (2 + this.heat * 0.12) * sub;
      b.vx += Math.sin(this.time * 0.9 + b.id * 1.7 + b.y * 0.012) * stir * H * 4;
      const drag = Math.exp(-(0.15 + 3.1 * sub) * H);
      b.vx *= drag * Math.exp(-2.4 * sub * H);
      b.vy *= drag;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > MAX_SPEED) { b.vx *= MAX_SPEED / sp; b.vy *= MAX_SPEED / sp; }
      b.x += b.vx * H;
      b.y += b.vy * H;
      b.angle += (b.vx / Math.max(20, b.r)) * H;
      // Clear falling once liquid drag and buoyancy arrest a drop that never struck a wall or orb.
      if (b.falling && sub >= 0.5 && b.vy < 140) b.falling = false;
      if (wasAbove && b.y >= SURFACE_Y && b.vy > 240) this.events.push({ type: "splash", x: b.x, y: SURFACE_Y, speed: b.vy });
    }
    this.pullPartners();
  }

  private pullPartners(): void {
    const n = this.bodies.length;
    for (let i = 0; i < n; i++) {
      const a = this.bodies[i];
      for (let j = i + 1; j < n; j++) {
        const b = this.bodies[j];
        if (!arePartners(a.species, b.species)) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        const gap = d - a.r - b.r;
        if (gap <= 0 || gap > PULL_GAP) continue;
        const f = (360 * (1 - gap / PULL_GAP) + 80) * H / d;
        a.vx += dx * f; a.vy += dy * f;
        b.vx -= dx * f; b.vy -= dy * f;
      }
    }
  }

  private solve(withEvents: boolean): void {
    const bodies = this.bodies;
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const min = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2);
        const nx = d > 0.001 ? dx / d : (a.id % 2 ? 1 : -1), ny = d > 0.001 ? dy / d : 0;
        const ma = 1 / (a.r * a.r), mb = 1 / (b.r * b.r), inv = 1 / (ma + mb);
        const push = (min - d) * 0.42 * inv;
        a.x -= nx * push * ma; a.y -= ny * push * ma;
        b.x += nx * push * mb; b.y += ny * push * mb;
        const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn < 0) {
          const jn = -vn * (vn < -160 ? 1.22 : 1) * inv;
          a.vx -= nx * jn * ma; a.vy -= ny * jn * ma;
          b.vx += nx * jn * mb; b.vy += ny * jn * mb;
          if (withEvents) this.touch(a, b, -vn);
        }
      }
    }
    for (const b of bodies) this.collideWalls(b, withEvents);
  }

  private collideWalls(b: Body, withEvents: boolean): void {
    for (const w of WALLS) {
      const ex = w.bx - w.ax, ey = w.by - w.ay;
      const t = Math.max(0, Math.min(1, ((b.x - w.ax) * ex + (b.y - w.ay) * ey) / (ex * ex + ey * ey)));
      const px = b.x - (w.ax + ex * t), py = b.y - (w.ay + ey * t);
      const side = px * w.nx + py * w.ny;
      const d = Math.hypot(px, py);
      if (d >= b.r) continue;
      let nx = w.nx, ny = w.ny, depth = b.r - side;
      if (side > 0 && d > 0.001) { nx = px / d; ny = py / d; depth = b.r - d; }
      b.x += nx * depth;
      b.y += ny * depth;
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) {
        const bounce = vn < -160 ? 1.25 : 1;
        b.vx -= nx * vn * bounce;
        b.vy -= ny * vn * bounce;
        if (withEvents && -vn > 90) this.events.push({ type: "impact", x: b.x - nx * b.r, y: b.y - ny * b.r, speed: -vn, material: SPECIES[b.species].material });
        if (b.falling) b.falling = false;
      }
    }
    // Backstop for bodies squeezed through a wall by a pile-up.
    const lim = Math.max(4, halfWidthAt(b.y) - b.r * 0.6);
    if (Math.abs(b.x - CX) > lim) { b.x = CX + Math.sign(b.x - CX) * lim; b.vx *= -0.2; }
    if (b.y > BASE_Y - b.r * 0.6) { b.y = BASE_Y - b.r * 0.6; b.vy = Math.min(0, b.vy); }
    if (b.y < 20) { b.y = 20; b.vy = Math.max(0, b.vy); }
  }

  private touch(a: Body, b: Body, speed: number): void {
    const faller = a.falling ? a : b.falling ? b : null;
    if (speed > 90) {
      this.events.push({ type: "impact", x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, speed, material: SPECIES[(faller ?? a).species].material });
    }
    if (!faller) return;
    faller.falling = false;
    if (speed > 220 && this.relics.includes("tesla-coil")) this.teslaArc(faller);
  }

  /** Fast drops finish the nearest running fuse, adding one chain link. */
  private teslaArc(from: Body): void {
    let best: Tether | null = null;
    let bestD = 320;
    for (const t of this.tethers) {
      if (t.fuse <= 0 || t.starved) continue;
      const d = Math.hypot(t.a.x - from.x, t.a.y - from.y);
      if (d < bestD) { bestD = d; best = t; }
    }
    if (best) {
      for (const f of this.fuses.values()) f.t = Math.max(f.t, f.need * 0.95);
      this.events.push({ type: "arc", x1: from.x, y1: from.y, x2: best.a.x, y2: best.a.y });
    }
    this.armed = true;
    this.chain = Math.max(1, this.chain);
    this.sinceReaction = Math.min(this.sinceReaction, 0.4);
  }

  // ── Chemistry ─────────────────────────────────────────────────────────────

  private react(dt: number): void {
    const bodies = this.bodies;
    const links: number[][] = bodies.map(() => []);
    const nearLinks: number[][] = bodies.map(() => []);
    const tethers: Tether[] = [];
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (a.grow < 0.9 || a.falling) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (b.grow < 0.9 || b.falling) continue;
        const gap = Math.hypot(b.x - a.x, b.y - a.y) - a.r - b.r;
        if (gap > PULL_GAP) continue;
        if (gap <= BOND_GAP) { links[i].push(j); links[j].push(i); }
        if (gap <= PARTIAL_GAP) { nearLinks[i].push(j); nearLinks[j].push(i); }
        if (arePartners(a.species, b.species)) {
          tethers.push({ a, b, strength: 1 - Math.max(0, gap) / PULL_GAP, fuse: 0, starved: false });
        }
      }
    }
    const ctx = { heat: this.heat, hasRelic: (id: RelicId) => this.relics.includes(id) };
    const nodes: ClusterNode[] = bodies.map((b, i) => ({ species: b.species, links: links[i] }));
    const matches = matchReactions(nodes, ctx);
    // Passive dissolves (e.g. water-boil at heat >= 62, salt-dissolve) must not hide partial pills on H2O.
    const partialBlocked = new Set<number>();

    const ready: ReactionMatch[] = [];
    for (const m of matches) {
      if (!m.reaction.tags.includes("dissolve")) {
        for (const idx of m.members) partialBlocked.add(idx);
      }
      const key = `${m.reaction.id}:${bodies[m.seed].id}`;
      const need = fuseSeconds(m.reaction, this.heat, this.weather, this.relics);
      const f = this.fuses.get(key) ?? { t: 0, need, seen: 0 };
      f.t += dt;
      f.need = need;
      f.seen = this.time;
      this.fuses.set(key, f);
      const frac = Math.min(1, f.t / need);
      const members = new Set(m.members.map((i) => bodies[i]));
      const starved = m.reaction.tags.includes("incomplete");
      let best: Tether | null = null;
      for (const t of tethers) {
        if (!members.has(t.a) || !members.has(t.b)) continue;
        t.fuse = Math.max(t.fuse, frac);
        t.starved ||= starved;
        if (!best || t.strength > best.strength) best = t;
      }
      if (starved && best) { best.need = "+O₂"; best.needSpecies = "O2"; }
      if (f.t >= need) ready.push(m);
    }

    const nearNodes: ClusterNode[] = bodies.map((b, i) => ({ species: b.species, links: nearLinks[i] }));
    // Match tight contacts first so nearby orbs at 12..46px never bridge two partials into a phantom complete set.
    const tightPartials = findPartialMatches(nodes, ctx, partialBlocked);
    for (const p of tightPartials) for (const idx of p.members) partialBlocked.add(idx);
    const partials = [...tightPartials, ...findPartialMatches(nearNodes, ctx, partialBlocked)];
    let fizzSpot: { x: number; y: number } | null = null;
    for (const p of partials) {
      const members = new Set(p.members.map((i) => bodies[i]));
      const fizz = p.reaction.tags.includes("sodium") && (p.reaction.reactants.H2O !== undefined || p.reaction.reactants.HCl !== undefined);
      let best: Tether | null = null;
      for (const t of tethers) {
        if (!members.has(t.a) || !members.has(t.b)) continue;
        t.partial = true;
        if (fizz) t.fizz = true;
        if (!best || t.strength > best.strength) best = t;
      }
      if (best) {
        best.need = p.label;
        best.needSpecies = p.primaryMissing;
        if (fizz && !fizzSpot) fizzSpot = { x: (best.a.x + best.b.x) / 2, y: (best.a.y + best.b.y) / 2 };
      }
    }
    this.fizzClock = Math.max(0, this.fizzClock - dt);
    if (fizzSpot && this.fizzClock <= 0) {
      this.fizzClock = FIZZ_INTERVAL;
      this.events.push({ type: "fizz", x: fizzSpot.x, y: fizzSpot.y });
    }
    for (const [key, f] of this.fuses) if (this.time - f.seen > FUSE_GRACE) this.fuses.delete(key);
    this.tethers = tethers;

    const fired = ready.map((m) => ({ reaction: m.reaction, members: m.members.map((i) => bodies[i]) }));
    for (const f of fired) {
      if (this.phase !== "play" && this.phase !== "settle") break;
      this.fire(f.reaction, f.members);
    }
  }

  private fire(reaction: Reaction, members: readonly Body[]): void {
    const cx = members.reduce((n, b) => n + b.x, 0) / members.length;
    const cy = members.reduce((n, b) => n + b.y, 0) / members.length;
    const gone = new Set(members);
    for (let i = this.bodies.length - 1; i >= 0; i--) if (gone.has(this.bodies[i])) this.bodies.splice(i, 1);
    this.tethers = this.tethers.filter((t) => !gone.has(t.a) && !gone.has(t.b));

    const passive = reaction.tags.includes("dissolve");
    if (!passive) {
      // A link only counts when it was caused by the last blast or its products, not by a fresh drop.
      const linked = this.sinceReaction <= CHAIN_WINDOW && (this.armed || members.some((b) => b.hot > 0));
      if (linked) this.chain++;
      else {
        this.closeChain();
        this.chain = 1;
      }
      this.armed = false;
      this.sinceReaction = 0;
      this.bestChain = Math.max(this.bestChain, this.chain);
    }
    const chain = passive ? 1 : this.chain;
    const s = scoreReaction(reaction, { chain, relics: this.relics, weather: this.weather });
    this.score += s.points;
    this.anteScore += s.points;
    if (!passive) {
      this.chainPoints += s.points;
      this.peakChainKj = Math.max(this.peakChainKj, this.chainPoints);
    }

    let slot = 0;
    const spread = countEntries(reaction.products).reduce((n, [, k]) => n + k, 0);
    for (const [id, n] of countEntries(reaction.products)) {
      for (let k = 0; k < n; k++, slot++) {
        const a = (slot / Math.max(1, spread)) * Math.PI * 2 + cx * 0.01;
        const off = spread > 1 ? 15 : 0;
        const b = this.addBody(id, cx + Math.cos(a) * off, cy + Math.sin(a) * off);
        b.hot = passive ? 0 : HOT_SECONDS;
      }
    }
    this.blast(cx, cy, reaction.blast * (1 + 0.08 * Math.min(6, chain)), reaction.tags.includes("sodium"));

    const isNew = !this.discovered.has(reaction.id);
    this.discovered.add(reaction.id);
    this.events.push({ type: "reaction", reaction, x: cx, y: cy, kJ: s.kJ, mult: s.mult, points: s.points, chain, isNew });

    if (reaction.tags.includes("cooling") && this.relics.includes("cryo-condenser") && !this.bonusUsed) {
      this.bonusUsed = true;
      this.dropsLeft += 3;
      this.events.push({ type: "bonus-drops", count: 3 });
    }
    this.applyHeat(s.heat > 0 ? s.heat * (1 + 0.07 * (Math.min(9, this.ante) - 1)) : s.heat);
  }

  private blast(x: number, y: number, power: number, upward: boolean): void {
    if (power <= 0) return;
    const reach = 130 + 150 * power;
    for (const b of this.bodies) {
      const dx = b.x - x, dy = b.y - y;
      const d = Math.hypot(dx, dy);
      if (d > reach || d < 0.01) continue;
      const k = (1 - d / reach) * power * 620;
      if (k > 150) b.hot = HOT_SECONDS;
      b.vx += (dx / d) * k;
      b.vy += (dy / d) * k - (upward ? k * 0.75 : 0);
    }
  }

  private applyHeat(delta: number): void {
    this.heat = Math.max(4, this.heat + delta);
    if (this.heat < 100) return;
    if (this.relics.includes("cryo-condenser") && !this.saveUsed) {
      this.saveUsed = true;
      this.heat = 42;
      this.events.push({ type: "saved" });
      return;
    }
    this.heat = 100;
    this.shatter("meltdown");
  }

  // ── Run pressure and progression ──────────────────────────────────────────

  private tickPressure(): void {
    const rest = this.restHeat();
    this.heat += (rest - this.heat) * (this.heat > rest ? 0.055 : 0.4) * H - (this.heat > rest ? 0.7 * H : 0);

    if (this.phase === "play") {
      let crowded = false;
      for (const b of this.bodies) {
        const above = b.y - b.r * 0.55 < DANGER_Y && !b.falling && b.age > 0.9 && b.vy > -140;
        b.over = above ? b.over + H : Math.max(0, b.over - H * 3);
        if (b.over > 0.35) crowded = true;
      }
      this.overflow = crowded ? this.overflow + H : Math.max(0, this.overflow - H * 2);
      if (this.overflow >= this.overflowLimit) {
        this.shatter("breach");
        return;
      }
    } else {
      this.overflow = Math.max(0, this.overflow - H * 3);
    }

    if (this.weather === "uv-flash" && this.phase === "play") {
      this.uvClock += H;
      if (this.uvClock >= 7) {
        this.uvClock = 0;
        for (const f of this.fuses.values()) f.t = Math.max(f.t, f.need * 0.9);
        this.events.push({ type: "uv-pulse" });
      }
    }
  }

  private tickRun(): void {
    const quiet = this.sinceReaction > CHAIN_WINDOW;
    if (this.phase === "play") {
      if (this.anteScore >= this.target) {
        this.setPhase("settle");
        this.events.push({ type: "ante-clear", ante: this.ante });
        return;
      }
      // Pending fuses may still rescue the final drop, so wait for the flask to go quiet.
      if (this.dropsLeft <= 0 && quiet && this.sinceDrop > 3.4 && !this.hasLiveFuse()) this.finish("spent");
      else if (this.dropsLeft <= 0 && this.sinceDrop > 14) this.finish("spent");
      return;
    }
    const settled = this.phaseTime >= SETTLE_MIN && this.sinceReaction >= SETTLE_QUIET;
    const capped = this.phaseTime >= SETTLE_MAX && this.sinceReaction > 0.05;
    if (settled || capped || this.phaseTime >= SETTLE_HARD_CAP) {
      this.closeChain();
      if (this.dropsLeft > 0) this.vent(this.dropsLeft, false);
      this.overflow = 0;
      this.offers = this.plan.offer(this.ante, this.relics);
      this.setPhase("draft");
    }
  }

  private hasLiveFuse(): boolean {
    for (const key of this.fuses.keys()) if (!key.startsWith("salt") && !key.startsWith("water-boil")) return true;
    return false;
  }

  private closeChain(): void {
    if (this.chain > 0) this.log[this.log.length - 1].chains.push(this.chain);
    this.chain = 0;
    this.chainPoints = 0;
  }

  /** Unused drops purge clutter: soot and spent gas first, then the oldest orbs. */
  private vent(count: number, gasOnly: boolean): void {
    const rank = (b: Body) => (b.species === "C" ? 0 : SPECIES[b.species].valence === 0 ? 1 : 2);
    const doomed = this.bodies
      .filter((b) => !gasOnly || SPECIES[b.species].phase === "gas")
      .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .slice(0, count);
    for (const b of doomed) {
      this.bodies.splice(this.bodies.indexOf(b), 1);
      this.events.push({ type: "vent", x: b.x, y: b.y, species: b.species });
    }
    this.tethers = [];
  }

  private shatter(reason: EndReason): void {
    if (this.phase === "shatter" || this.phase === "over") return;
    this.closeChain();
    this.endReason = reason;
    this.tethers = [];
    this.setPhase("shatter");
    this.events.push({ type: "shatter", reason });
    for (const b of this.bodies) {
      const dx = b.x - CX, dy = b.y - 560;
      const d = Math.hypot(dx, dy) || 1;
      b.vx += (dx / d) * 430;
      b.vy += (dy / d) * 260 - 300;
    }
  }

  private tickShatter(): void {
    for (const b of this.bodies) {
      b.vy += GRAVITY * H;
      b.x += b.vx * H;
      b.y += b.vy * H;
      b.angle += b.vx * 0.02 * H;
      if (b.y > WORLD_H - b.r && b.vy > 0) { b.y = WORLD_H - b.r; b.vy *= -0.42; b.vx *= 0.8; }
    }
    if (this.phaseTime > 1.15 && this.endReason) this.finish(this.endReason);
  }

  private finish(reason: EndReason): void {
    this.closeChain();
    this.endReason = reason;
    this.setPhase("over");
    this.events.push({ type: "over", reason });
  }
}

export type Grade = "S" | "A" | "B" | "C" | "D";

export function gradeRun(ante: number): Grade {
  if (ante > FINAL_ANTE) return "S";
  if (ante >= 5) return "A";
  if (ante >= 4) return "B";
  return ante >= 2 ? "C" : "D";
}

/** Spoiler-free share grid: one row per ante, one cell per chain, brighter for longer chains. */
export function chainGlyphRows(log: readonly AnteLog[]): string[] {
  return log.slice(-8).map(({ chains }) => {
    if (chains.length === 0) return "□";
    const size = Math.max(1, Math.ceil(chains.length / 8));
    let row = "";
    for (let i = 0; i < chains.length; i += size) {
      const best = Math.max(...chains.slice(i, i + size));
      row += best >= 4 ? "◆" : best >= 2 ? "▣" : "■";
    }
    return row;
  });
}
