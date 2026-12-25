// Deterministic fixed-step simulation. Same seed + same inputs = same run. No DOM, no wall clock, no Math.random.

import { hashSeed, mulberry32 } from "../shared/daily.ts";
import {
  SpatialHash, addHeat, advanceFission, antibioticOutcome, canEngulf, clamp, coolBody, createTissue, divide,
  epitopeMatches, feverBand, feverEffects, hexIndexAt, isSusceptible, mutateEpitope, pickAntibodyTarget,
  pickPhageTarget, stormDrain, tryConjugate,
} from "./biology.ts";
import {
  ANTIBIOTIC_COOLDOWN, BASE_CELL_CAP, BASE_TEMP, DIGESTS_PER_HARVEST, EPITOPES, MAX_ANTIBODIES, MAX_BACTERIA,
  MAX_EVOLUTION_LEVEL, MAX_PATHOGENS, MAX_PHAGES, MAX_VIRIONS, STORM_EXIT_TEMP, STORM_TEMP, SUPERBUG_AGE, WORLD_H, WORLD_W,
  type Epitope, type EvolutionId, type HexCell, type LysisState, type MoveInput, type Pathogen, type PathogenKind,
  type RunMode, type SimEventType, type SpawnEvent,
} from "./types.ts";
import { buildWave, emptyEvolutions, rollDraft } from "./waves.ts";

export const PLAYER_R = 40;
export const DIGEST_TIME = 0.75;
export const STOMACH = 4;
const PLAYER_SPEED = 315;
const ANTIBODY_SPEED = 470;
const ANTIBODY_RANGE = 460;
const TAG_LIFE = 6;
const CHAIN_WINDOW = 0.6;
const WAVE_GRACE = 11;
const MAX_EVENTS = 160;

const hash = new SpatialHash(MAX_PATHOGENS);

function blankPathogen(): Pathogen {
  return {
    active: false, id: 0, kind: "bacterium", epitope: 0, x: 0, y: 0, vx: 0, vy: 0, angle: 0, r: 16, hp: 1, maxHp: 1,
    tags: 0, tagClock: 0, plasmid: false, plasmidAge: 0, superbug: false, generation: 0, fission: 0, fissionAt: 9,
    conjugateCd: 0, targetHex: -1, latchDelay: 0, detonateAt: -1, engulf: -1, flash: 0, seed: 0,
    mutateClock: 0, mutations: 0, spawnClock: 0,
  };
}

export function createRun(mode: RunMode, seed: number): LysisState {
  return {
    mode, seed, rng: mulberry32(hashSeed(`lysis:${seed}:runtime`)),
    phase: "play", time: 0, waveTime: 0, wave: 1, plan: buildWave(seed, 1), spawnCursor: 0, nextId: 1,
    score: 0, integrity: 100, temp: BASE_TEMP, storming: false, stormClock: 0,
    player: { x: WORLD_W / 2, y: WORLD_H / 2, vx: 0, vy: 0, hurt: 0, held: 0 },
    pathogens: Array.from({ length: MAX_PATHOGENS }, blankPathogen),
    antibodies: Array.from({ length: MAX_ANTIBODIES }, () => ({ active: false, epitope: 0 as Epitope, x: 0, y: 0, vx: 0, vy: 0, life: 0, targetId: 0 })),
    phages: Array.from({ length: MAX_PHAGES }, (_, slot) => ({ active: false, x: 0, y: 0, vx: 0, vy: 0, angle: 0, targetId: 0, inject: 0, life: 0, slot })),
    hexes: createTissue(),
    digests: [0, 0, 0], cellLevels: [0, 0, 0], fireClock: [0, 0, 0], haloAngle: 0,
    evolutions: emptyEvolutions(), draft: [], antibioticCd: 0, chain: 0, chainClock: 0, bossId: 0, events: [],
    stats: {
      kills: 0, digested: 0, maxChain: 0, cellsSaved: 0, cellsLost: 0, superbugs: 0, antibioticUses: 0,
      peakTemp: BASE_TEMP, storms: 0, waveIntegrity: [],
    },
  };
}

function emit(s: LysisState, type: SimEventType, x: number, y: number, value = 0, epitope: Epitope = 0, x2 = x, y2 = y): void {
  if (s.events.length < MAX_EVENTS) s.events.push({ type, x, y, value, epitope, x2, y2 });
}

function countKind(s: LysisState, kind: PathogenKind): number {
  let n = 0;
  for (const p of s.pathogens) if (p.active && p.kind === kind) n++;
  return n;
}

export function spawnPathogen(s: LysisState, ev: Omit<SpawnEvent, "t">): Pathogen | null {
  const cap = ev.kind === "bacterium" ? MAX_BACTERIA : ev.kind === "virion" ? MAX_VIRIONS : 1;
  if (countKind(s, ev.kind) >= cap) return null;
  const slot = s.pathogens.find((p) => !p.active);
  if (!slot) return null;
  Object.assign(slot, blankPathogen());
  slot.active = true;
  slot.id = s.nextId++;
  slot.kind = ev.kind;
  slot.epitope = ev.epitope;
  slot.plasmid = ev.plasmid;
  slot.x = clamp(ev.x, 6, WORLD_W - 6);
  slot.y = clamp(ev.y, 6, WORLD_H - 6);
  slot.seed = s.rng();
  slot.angle = s.rng() * Math.PI * 2;
  const bonus = s.plan.hpBonus;
  if (ev.kind === "bacterium") { slot.r = 17; slot.maxHp = 3 + bonus; slot.fissionAt = 7 + slot.seed * 4; }
  else if (ev.kind === "virion") { slot.r = 14; slot.maxHp = 2 + Math.floor(bonus / 2); }
  else { slot.r = 74; slot.maxHp = 85 + Math.max(0, s.wave - 6) * 9; slot.spawnClock = 2; }
  slot.hp = slot.maxHp;
  return slot;
}

/** Shared bookkeeping for every way a pathogen can die. */
function kill(s: LysisState, p: Pathogen, points: number, heat: number): void {
  p.active = false;
  s.score += points;
  s.stats.kills++;
  s.temp = addHeat(s.temp, heat, s.storming);
  if (p.kind !== "boss") return;
  s.bossId = 0;
  s.score += 2500;
  emit(s, "boss-dead", p.x, p.y, 0, p.epitope);
  for (const q of s.pathogens) {
    if (!q.active) continue;
    q.active = false;
    s.score += 10;
    s.stats.kills++;
    emit(s, "pop", q.x, q.y, 1, q.epitope);
  }
  for (const h of s.hexes) if (h.state === "infected") clearHex(h);
}

function clearHex(h: HexCell): void {
  h.state = "cleared";
  h.clock = 0;
  h.duration = 6;
  h.beam = 0;
}

function hurtHost(s: LysisState, amount: number): void {
  s.integrity = Math.max(0, s.integrity - amount);
}

// ── Complement cascade ──────────────────────────────────────────────────────

/** Applies damage; at zero the complement system perforates the cell and it detonates a beat later. */
export function damage(s: LysisState, p: Pathogen, amount: number, delay = 0): void {
  if (!p.active || p.detonateAt >= 0 || p.engulf >= 0) return;
  p.hp -= amount;
  p.flash = 1;
  if (p.hp <= 0) p.detonateAt = s.time + delay;
}

export const complementRadius = (s: LysisState): number => 84 * (1 + 0.24 * s.evolutions.complement);

function detonate(s: LysisState, p: Pathogen): void {
  s.chain = s.chainClock > 0 ? s.chain + 1 : 1;
  s.chainClock = CHAIN_WINDOW;
  s.stats.maxChain = Math.max(s.stats.maxChain, s.chain);
  const { x, y, epitope } = p;
  const radius = complementRadius(s) * (p.kind === "boss" ? 3 : 1);
  kill(s, p, 12 * Math.min(12, s.chain), 0.042);
  emit(s, "pop", x, y, s.chain, epitope);
  hash.query(x, y, radius + 20, (i) => {
    const q = s.pathogens[i];
    if (!q.active || q.detonateAt >= 0 || q.engulf >= 0) return;
    const d = Math.hypot(q.x - x, q.y - y);
    if (d > radius + q.r) return;
    if (q.tags > 0) {
      // Bound antibodies carry the cascade onward; tough targets absorb several links.
      damage(s, q, q.kind === "boss" ? 1 : q.superbug ? 3 : q.maxHp, 0.055 + d * 0.0006);
      emit(s, "tag", x, y, 1, q.epitope, q.x, q.y);
    } else if (s.evolutions.complement > 0) damage(s, q, s.evolutions.complement, 0.07);
  });
}

// ── Player-triggered actions ────────────────────────────────────────────────

/** Vaporizes 85% of susceptible bacteria. Whatever survives carries resistance. Viruses do not care. */
export function fireAntibiotic(s: LysisState): boolean {
  if (s.phase !== "play" || s.antibioticCd > 0) return false;
  s.antibioticCd = ANTIBIOTIC_COOLDOWN;
  s.stats.antibioticUses++;
  const pool = s.pathogens.filter((p) => isSusceptible(p) && p.engulf < 0 && p.detonateAt < 0);
  const { killed } = antibioticOutcome(pool.length);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(s.rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  emit(s, "antibiotic", s.player.x, s.player.y, killed);
  pool.forEach((p, i) => {
    if (i < killed) {
      emit(s, "digest", p.x, p.y, 0, p.epitope);
      kill(s, p, 6, 0.018);
    } else {
      p.plasmid = true;
      p.plasmidAge = 0;
      p.conjugateCd = 0.8;
      emit(s, "transfer", s.player.x, s.player.y, 0, p.epitope, p.x, p.y);
    }
  });
  return true;
}

export function chooseEvolution(s: LysisState, id: EvolutionId): boolean {
  if (s.phase !== "draft" || !s.draft.includes(id)) return false;
  s.evolutions[id] = Math.min(MAX_EVOLUTION_LEVEL, s.evolutions[id] + 1);
  if (id === "phage") for (let i = 0; i < 3; i++) releasePhage(s, s.player.x, s.player.y, Infinity);
  beginWave(s, s.wave + 1);
  return true;
}

export function beginWave(s: LysisState, wave: number): void {
  s.wave = wave;
  s.plan = buildWave(s.seed, wave);
  s.spawnCursor = 0;
  s.waveTime = 0;
  s.draft = [];
  s.phase = "play";
  emit(s, "wave", s.player.x, s.player.y, wave);
}

function endWave(s: LysisState): void {
  s.score += 200 + Math.round(s.integrity) * 4;
  s.stats.waveIntegrity.push(Math.round(s.integrity));
  s.integrity = Math.min(100, s.integrity + 8);
  emit(s, "wave-clear", s.player.x, s.player.y, s.wave);
  if (s.mode === "daily" && s.plan.boss) {
    s.score += Math.round(s.integrity) * 20;
    s.phase = "won";
    return;
  }
  s.draft = rollDraft(s.seed, s.wave, s.evolutions);
  if (s.draft.length > 0) s.phase = "draft";
  else beginWave(s, s.wave + 1);
}

// ── Step ────────────────────────────────────────────────────────────────────

export function stepRun(s: LysisState, dt: number, input: MoveInput): void {
  if (s.phase !== "play") return;
  s.time += dt;
  s.waveTime += dt;
  s.antibioticCd = Math.max(0, s.antibioticCd - dt);
  s.chainClock = Math.max(0, s.chainClock - dt);
  if (s.chainClock === 0) s.chain = 0;

  while (s.spawnCursor < s.plan.spawns.length && s.plan.spawns[s.spawnCursor].t <= s.waveTime) {
    const spawned = spawnPathogen(s, s.plan.spawns[s.spawnCursor++]);
    if (spawned?.kind === "boss") { s.bossId = spawned.id; emit(s, "boss", spawned.x, spawned.y, 0, spawned.epitope); }
  }

  const fx = feverEffects(feverBand(s.temp, s.storming));
  movePlayer(s, dt, input);
  hash.rebuild(s.pathogens);
  stepPathogens(s, dt, fx.pathogenSpeed * s.plan.speed);
  stepContacts(s);
  stepEngulf(s, dt);
  stepAntibodies(s, dt, fx.fireRate);
  hash.rebuild(s.pathogens);
  for (const p of s.pathogens) if (p.active && p.detonateAt >= 0 && p.detonateAt <= s.time) detonate(s, p);
  stepPhages(s, dt);
  stepTissue(s, dt);
  stepFever(s, dt);

  if (s.integrity <= 0) {
    s.phase = "lost";
    s.stats.waveIntegrity.push(0);
    return;
  }
  const scriptDone = s.spawnCursor >= s.plan.spawns.length;
  if (!scriptDone) return;
  if (s.plan.boss) { if (s.bossId === 0) endWave(s); return; }
  const threat = s.pathogens.some((p) => p.active) || s.hexes.some((h) => h.state === "infected");
  if (!threat || s.waveTime > s.plan.lastSpawnAt + WAVE_GRACE) endWave(s);
}

function movePlayer(s: LysisState, dt: number, input: MoveInput): void {
  const pl = s.player;
  const len = Math.hypot(input.x, input.y);
  const k = len > 1 ? 1 / len : 1;
  const load = 1 - pl.held * 0.035;
  const ease = 1 - Math.exp(-11 * dt);
  pl.vx += (input.x * k * PLAYER_SPEED * load - pl.vx) * ease;
  pl.vy += (input.y * k * PLAYER_SPEED * load - pl.vy) * ease;
  pl.x = clamp(pl.x + pl.vx * dt, PLAYER_R, WORLD_W - PLAYER_R);
  pl.y = clamp(pl.y + pl.vy * dt, PLAYER_R, WORLD_H - PLAYER_R);
  pl.hurt = Math.max(0, pl.hurt - dt);
}

function steer(p: Pathogen, tx: number, ty: number, speed: number, grip: number, dt: number): void {
  const d = Math.hypot(tx - p.x, ty - p.y) || 1;
  const ease = 1 - Math.exp(-grip * dt);
  p.vx += (((tx - p.x) / d) * speed - p.vx) * ease;
  p.vy += (((ty - p.y) / d) * speed - p.vy) * ease;
}

function pickHostCell(s: LysisState, p: Pathogen): number {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < 5; i++) {
    const h = s.hexes[Math.floor(s.rng() * s.hexes.length)];
    if (h.state !== "healthy" || h.x < 90 || h.y < 90 || h.x > WORLD_W - 90 || h.y > WORLD_H - 90) continue;
    const d = (h.x - p.x) ** 2 + (h.y - p.y) ** 2;
    if (d < bestD) { bestD = d; best = h.index; }
  }
  return best;
}

function stepPathogens(s: LysisState, dt: number, speedMul: number): void {
  const pl = s.player;
  for (const p of s.pathogens) {
    if (!p.active) continue;
    p.flash = Math.max(0, p.flash - dt * 6);
    p.conjugateCd = Math.max(0, p.conjugateCd - dt);
    p.latchDelay = Math.max(0, p.latchDelay - dt);
    if (p.tags > 0) { p.tagClock -= dt; if (p.tagClock <= 0) p.tags = 0; }
    if (p.engulf >= 0 || p.detonateAt >= 0) continue;

    if (p.kind === "bacterium") {
      if (p.plasmid) {
        p.plasmidAge += dt;
        if (!p.superbug && p.plasmidAge >= SUPERBUG_AGE) {
          p.superbug = true;
          p.r = 22;
          p.maxHp += 4;
          p.hp += 4;
          s.stats.superbugs++;
          emit(s, "superbug", p.x, p.y, 0, p.epitope);
        }
      }
      // Run-and-tumble swimming biased toward the macrophage.
      const wander = p.seed * 40 + s.time * (0.5 + p.seed * 0.5);
      const near = Math.hypot(pl.x - p.x, pl.y - p.y);
      const pull = near < 420 ? 0.62 : 0.4;
      const a = Math.atan2(pl.y - p.y, pl.x - p.x);
      const hx = Math.cos(a) * pull + Math.cos(wander * 1.7) * 0.6;
      const hy = Math.sin(a) * pull + Math.sin(wander * 1.3 + p.seed * 9) * 0.6;
      steer(p, p.x + hx * 100, p.y + hy * 100, (p.superbug ? 62 : 74) * speedMul, 2.2, dt);
      const want = Math.atan2(p.vy, p.vx);
      p.angle += Math.atan2(Math.sin(want - p.angle), Math.cos(want - p.angle)) * Math.min(1, dt * 3);
      if (advanceFission(p, dt)) splitCell(s, p);
    } else if (p.kind === "virion") {
      p.angle += dt * (0.5 + p.seed);
      const target = p.targetHex >= 0 ? s.hexes[p.targetHex] : undefined;
      if (!target || target.state !== "healthy") p.targetHex = pickHostCell(s, p);
      else {
        steer(p, target.x, target.y, 88 * speedMul, 2.6, dt);
        if (p.latchDelay <= 0 && Math.hypot(target.x - p.x, target.y - p.y) < 14) latch(s, p, target);
      }
    } else stepBoss(s, p, dt, speedMul);

    p.x = clamp(p.x + p.vx * dt, 6, WORLD_W - 6);
    p.y = clamp(p.y + p.vy * dt, 6, WORLD_H - 6);
  }
}

function splitCell(s: LysisState, p: Pathogen): void {
  const daughter = spawnPathogen(s, { kind: "bacterium", epitope: p.epitope, plasmid: p.plasmid, x: p.x, y: p.y });
  if (!daughter) { p.fission = p.fissionAt * 0.6; return; }
  divide(p, daughter);
  emit(s, "fission", p.x, p.y, p.generation, p.epitope, daughter.x, daughter.y);
}

function latch(s: LysisState, p: Pathogen, h: HexCell): void {
  p.active = false;
  if (s.rng() < s.evolutions.interferon * 0.2) { emit(s, "blocked", h.x, h.y, 0, p.epitope); return; }
  h.state = "infected";
  h.clock = 0;
  h.duration = 9 * (1 + 0.35 * s.evolutions.interferon);
  h.beam = 0;
  h.epitope = p.epitope;
  emit(s, "infect", h.x, h.y, 0, p.epitope);
}

function stepBoss(s: LysisState, p: Pathogen, dt: number, speedMul: number): void {
  const a = s.time * 0.22;
  steer(p, WORLD_W / 2 + Math.cos(a) * 330, WORLD_H / 2 + Math.sin(a * 1.6) * 210, 70 * speedMul, 1.4, dt);
  p.angle += dt * 0.25;
  p.mutateClock += dt;
  const threshold = p.hp < p.maxHp * (0.75 - p.mutations * 0.25);
  if ((threshold && p.mutations < 3 && p.mutateClock > 4) || p.mutateClock > 15) {
    if (threshold) p.mutations++;
    p.mutateClock = 0;
    p.epitope = mutateEpitope(p.epitope, s.rng);
    p.tags = 0;
    emit(s, "mutate", p.x, p.y, p.mutations, p.epitope);
  }
  p.spawnClock -= dt;
  if (p.spawnClock <= 0) {
    p.spawnClock = 3.4;
    // Shed cells wear the boss's current crest, so a missing antibody can always be harvested mid-fight.
    for (let i = 0; i < 4; i++) {
      const b = p.angle + (i / 4) * Math.PI * 2;
      const child = spawnPathogen(s, { kind: i === 3 ? "virion" : "bacterium", epitope: p.epitope, plasmid: false, x: p.x + Math.cos(b) * 80, y: p.y + Math.sin(b) * 80 });
      if (child) { child.vx = Math.cos(b) * 260; child.vy = Math.sin(b) * 260; child.latchDelay = 1; child.generation = 1; }
    }
  }
}

function stepContacts(s: LysisState): void {
  for (let i = 0; i < s.pathogens.length; i++) {
    const a = s.pathogens[i];
    if (!a.active || a.engulf >= 0) continue;
    hash.query(a.x, a.y, a.r + 24, (j) => {
      if (j <= i) return;
      const b = s.pathogens[j];
      if (!b.active || b.engulf >= 0) return;
      if (tryConjugate(a, b)) {
        const donor = a.plasmidAge > b.plasmidAge ? a : b;
        const got = donor === a ? b : a;
        emit(s, "transfer", donor.x, donor.y, 1, got.epitope, got.x, got.y);
      }
      const dx = b.x - a.x, dy = b.y - a.y;
      const reach = (a.r + b.r) * 0.92;
      const d2 = dx * dx + dy * dy;
      if (d2 >= reach * reach || d2 < 0.0001) return;
      const d = Math.sqrt(d2);
      const push = ((reach - d) / d) * 0.25;
      const share = a.kind === "boss" ? 0 : b.kind === "boss" ? 1 : 0.5;
      a.x -= dx * push * share * 2;
      a.y -= dy * push * share * 2;
      b.x += dx * push * (1 - share) * 2;
      b.y += dy * push * (1 - share) * 2;
    });
  }
}

// ── Macrophage ──────────────────────────────────────────────────────────────

function stepEngulf(s: LysisState, dt: number): void {
  const pl = s.player;
  let held = 0;
  for (const p of s.pathogens) {
    if (!p.active || p.engulf < 0) continue;
    held++;
    p.engulf += dt / DIGEST_TIME;
    const a = p.seed * Math.PI * 2 + s.time * 1.3;
    const pull = 1 - Math.exp(-14 * dt);
    p.x += (pl.x + Math.cos(a) * 17 - p.x) * pull + pl.vx * dt * (1 - pull);
    p.y += (pl.y + Math.sin(a) * 17 - p.y) * pull + pl.vy * dt * (1 - pull);
    if (p.engulf >= 1) { digest(s, p); held--; }
  }
  hash.query(pl.x, pl.y, PLAYER_R + 80, (i) => {
    const p = s.pathogens[i];
    if (!p.active || p.engulf >= 0) return;
    const d = Math.hypot(p.x - pl.x, p.y - pl.y);
    if (d > PLAYER_R + p.r * 0.7) return;
    if (held < STOMACH && canEngulf(p)) {
      p.engulf = 0;
      held++;
      emit(s, "engulf", p.x, p.y, held, p.epitope);
      return;
    }
    if (p.kind === "virion" || p.detonateAt >= 0) return;
    // Overfull, capsule-coated, or facing the boss: the membrane tears instead.
    const nx = (p.x - pl.x) / (d || 1), ny = (p.y - pl.y) / (d || 1);
    if (p.kind !== "boss") { p.vx = nx * 150; p.vy = ny * 150; }
    else { pl.vx -= nx * 90; pl.vy -= ny * 90; }
    if (pl.hurt > 0) return;
    pl.hurt = 0.7;
    hurtHost(s, p.kind === "boss" ? 5 : p.superbug ? 3 : 1.5);
    emit(s, "hurt", p.x, p.y, 0, p.epitope);
  });
  pl.held = held;
}

export const cellCap = (s: LysisState): number => BASE_CELL_CAP + s.evolutions.memory;

function digest(s: LysisState, p: Pathogen): void {
  const e = p.epitope;
  s.stats.digested++;
  s.digests[e]++;
  emit(s, "digest", p.x, p.y, 1, e);
  kill(s, p, 10, 0.05);
  if (s.digests[e] % DIGESTS_PER_HARVEST !== 0) return;
  if (s.cellLevels[e] < cellCap(s)) {
    s.cellLevels[e]++;
    s.score += 100;
    emit(s, "harvest", s.player.x, s.player.y, s.cellLevels[e], e);
  } else {
    s.score += 40;
    emit(s, "capped", s.player.x, s.player.y, 40, e);
  }
}

// ── Adaptive arm: B-cells and antibodies ────────────────────────────────────

export function haloPosition(s: LysisState, e: Epitope): { x: number; y: number } {
  const a = s.haloAngle + (e * Math.PI * 2) / 3;
  return { x: s.player.x + Math.cos(a) * 74, y: s.player.y + Math.sin(a) * 74 };
}

function stepAntibodies(s: LysisState, dt: number, fireRate: number): void {
  s.haloAngle += dt * 1.1;
  for (const e of EPITOPES) {
    const level = s.cellLevels[e];
    if (level === 0) continue;
    s.fireClock[e] -= dt * fireRate * (1 + 0.2 * s.evolutions.memory);
    if (s.fireClock[e] > 0) continue;
    const from = haloPosition(s, e);
    const target = pickAntibodyTarget(e, from.x, from.y, ANTIBODY_RANGE, s.pathogens);
    if (!target) { s.fireClock[e] = 0.08; continue; }
    s.fireClock[e] = 0.62 / (0.55 + level * 0.45);
    const slot = s.antibodies.find((b) => !b.active);
    if (!slot) continue;
    const a = Math.atan2(target.y - from.y, target.x - from.x) + (s.rng() - 0.5) * 1.5;
    slot.active = true;
    slot.epitope = e;
    slot.x = from.x;
    slot.y = from.y;
    slot.vx = Math.cos(a) * ANTIBODY_SPEED * 0.7;
    slot.vy = Math.sin(a) * ANTIBODY_SPEED * 0.7;
    slot.life = 1.8;
    slot.targetId = target.id;
  }
  for (const b of s.antibodies) {
    if (!b.active) continue;
    b.life -= dt;
    if (b.life <= 0) { b.active = false; continue; }
    let target: Pathogen | null = null;
    for (const p of s.pathogens) if (p.active && p.id === b.targetId) { target = p; break; }
    if (!target || target.engulf >= 0 || target.detonateAt >= 0 || !epitopeMatches(b.epitope, target.epitope)) {
      target = pickAntibodyTarget(b.epitope, b.x, b.y, 320, s.pathogens);
      b.targetId = target?.id ?? 0;
    }
    if (target) {
      const d = Math.hypot(target.x - b.x, target.y - b.y) || 1;
      const ease = 1 - Math.exp(-9 * dt);
      b.vx += (((target.x - b.x) / d) * ANTIBODY_SPEED - b.vx) * ease;
      b.vy += (((target.y - b.y) / d) * ANTIBODY_SPEED - b.vy) * ease;
      if (d < target.r + 9) {
        b.active = false;
        target.tags = Math.min(8, target.tags + 1);
        target.tagClock = TAG_LIFE;
        emit(s, "tag", b.x, b.y, 0, b.epitope, target.x, target.y);
        damage(s, target, 1);
        continue;
      }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
  }
}

// ── Bacteriophages ──────────────────────────────────────────────────────────

function releasePhage(s: LysisState, x: number, y: number, life: number): void {
  const slot = s.phages.find((p) => !p.active);
  if (!slot) return;
  Object.assign(slot, { active: true, x, y, vx: (s.rng() - 0.5) * 240, vy: (s.rng() - 0.5) * 240, targetId: 0, inject: 0, life });
}

function stepPhages(s: LysisState, dt: number): void {
  const claimed = new Set<number>();
  for (const f of s.phages) if (f.active && f.targetId) claimed.add(f.targetId);
  for (const f of s.phages) {
    if (!f.active) continue;
    f.life -= dt;
    if (f.life <= 0) { f.active = false; continue; }
    let target = f.targetId ? s.pathogens.find((p) => p.active && p.id === f.targetId) ?? null : null;
    if (!target || !target.plasmid || target.engulf >= 0 || target.detonateAt >= 0) {
      target = pickPhageTarget(f.x, f.y, s.pathogens, claimed);
      f.targetId = target?.id ?? 0;
      f.inject = 0;
      if (target) claimed.add(target.id);
    }
    const home = s.haloAngle * 0.6 + f.slot * 2.4;
    const tx = target ? target.x : s.player.x + Math.cos(home) * 112;
    const ty = target ? target.y : s.player.y + Math.sin(home) * 112;
    const d = Math.hypot(tx - f.x, ty - f.y) || 1;
    if (target && d < target.r + 12) {
      f.vx = target.vx;
      f.vy = target.vy;
      f.x += target.vx * dt;
      f.y += target.vy * dt;
      f.inject += dt / 0.55;
      target.flash = 0.6;
      if (f.inject >= 1) {
        emit(s, "phage", target.x, target.y, target.superbug ? 1 : 0, target.epitope);
        kill(s, target, target.superbug ? 60 : 30, 0.05);
        f.targetId = 0;
        f.inject = 0;
        // Lytic cycle: every second kill bursts out a short-lived daughter phage.
        if (s.rng() < 0.5) releasePhage(s, f.x, f.y, 9);
      }
      continue;
    }
    const speed = target ? 330 : Math.min(300, d * 4);
    const ease = 1 - Math.exp(-6 * dt);
    f.vx += (((tx - f.x) / d) * speed - f.vx) * ease;
    f.vy += (((ty - f.y) / d) * speed - f.vy) * ease;
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    const want = Math.atan2(f.vy, f.vx);
    f.angle += Math.atan2(Math.sin(want - f.angle), Math.cos(want - f.angle)) * Math.min(1, dt * 7);
  }
}

// ── Host tissue and cytotoxic T-cell strike ─────────────────────────────────

export const beamRange = (s: LysisState): number => 150 + 45 * s.evolutions.laser;

function stepTissue(s: LysisState, dt: number): void {
  const pl = s.player;
  for (const p of s.pathogens) {
    if (!p.active || p.kind !== "bacterium" || p.engulf >= 0) continue;
    const h = s.hexes[hexIndexAt(p.x, p.y)];
    if (h.state === "healthy") h.hp -= dt * (p.superbug ? 0.11 : 0.04) / (1 + 0.5 * s.evolutions.interferon);
  }

  let beams = 1 + s.evolutions.laser;
  const range = beamRange(s);
  const near = s.hexes
    .filter((h) => h.state === "infected" && (h.x - pl.x) ** 2 + (h.y - pl.y) ** 2 < range * range)
    // The cell closest to bursting is always struck first.
    .sort((a, b) => (a.duration - a.clock) - (b.duration - b.clock));
  const struck = new Set<HexCell>(near.slice(0, beams));
  beams -= struck.size;
  if (beams > 0 && s.evolutions.laser > 0 && s.bossId) {
    const boss = s.pathogens.find((p) => p.active && p.id === s.bossId);
    if (boss && Math.hypot(boss.x - pl.x, boss.y - pl.y) < range + boss.r) damage(s, boss, dt * 1.6 * s.evolutions.laser);
  }

  for (const h of s.hexes) {
    if (h.state === "healthy") {
      if (h.hp <= 0) {
        h.state = "dead";
        h.clock = 0;
        h.duration = 20;
        hurtHost(s, 1.5);
        emit(s, "hex-dead", h.x, h.y);
      } else if (h.hp < 1) h.hp = Math.min(1, h.hp + dt * 0.02);
      continue;
    }
    h.clock += dt;
    if (h.state === "infected") {
      if (struck.has(h)) {
        h.clock -= dt * 0.8;
        h.beam += dt / (0.85 * Math.pow(0.72, s.evolutions.laser));
        if (h.beam >= 1) {
          clearHex(h);
          s.score += 50;
          s.stats.cellsSaved++;
          s.temp = addHeat(s.temp, 0.08, s.storming);
          emit(s, "beam-clear", h.x, h.y, 50, h.epitope);
          continue;
        }
      } else h.beam = Math.max(0, h.beam - dt * 0.7);
      if (h.clock >= h.duration) rupture(s, h);
    } else if (h.clock >= h.duration) {
      h.state = "healthy";
      h.hp = 1;
      h.clock = 0;
    }
  }
}

function rupture(s: LysisState, h: HexCell): void {
  h.state = "dead";
  h.clock = 0;
  h.duration = 20;
  h.beam = 0;
  s.stats.cellsLost++;
  hurtHost(s, 4);
  emit(s, "rupture", h.x, h.y, 6, h.epitope);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const v = spawnPathogen(s, { kind: "virion", epitope: h.epitope, plasmid: false, x: h.x + Math.cos(a) * 22, y: h.y + Math.sin(a) * 22 });
    if (v) { v.vx = Math.cos(a) * 230; v.vy = Math.sin(a) * 230; v.latchDelay = 1.4; }
  }
}

// ── Fever and cytokine storm ────────────────────────────────────────────────

function stepFever(s: LysisState, dt: number): void {
  const before = feverBand(s.temp, s.storming);
  s.temp = coolBody(s.temp, dt, s.storming);
  s.stats.peakTemp = Math.max(s.stats.peakTemp, s.temp);
  if (!s.storming && s.temp >= STORM_TEMP) {
    s.storming = true;
    s.stormClock = 0;
    s.stats.storms++;
    emit(s, "storm-start", s.player.x, s.player.y);
  } else if (s.storming && s.temp <= STORM_EXIT_TEMP) {
    s.storming = false;
    emit(s, "storm-end", s.player.x, s.player.y);
  }
  if (before === "normal" && feverBand(s.temp, s.storming) === "fever") emit(s, "fever", s.player.x, s.player.y);
  if (!s.storming) return;
  hurtHost(s, stormDrain(s.evolutions) * dt);
  s.stormClock -= dt;
  if (s.stormClock > 0) return;
  s.stormClock = 1.15;
  const radius = 330 + 50 * s.evolutions.cryo;
  emit(s, "storm-wave", s.player.x, s.player.y, radius);
  for (const p of s.pathogens) {
    if (!p.active) continue;
    const d = Math.hypot(p.x - s.player.x, p.y - s.player.y);
    if (d < radius + p.r) damage(s, p, 4, d / 900);
  }
}
