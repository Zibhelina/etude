// PRISM OBSERVATORY — Antique Brass & Slate Optics Puzzle (Reflection & Crystal Beam-Splitters)
// Self-contained ES module: export function mountGame(container, { pt, assetBase }) -> cleanup()

const STYLE_ID = "gm-opt-style";

const CSS = `
.gm-opt-root {
  --slate-bg: #141920;
  --slate-hi: #1b222c;
  --slate-card: #1d2530;
  --brass: #d8b36a;
  --brass-dim: rgba(216, 179, 106, 0.34);
  --brass-soft: rgba(216, 179, 106, 0.14);
  --ink: #f4efe3;
  --ink-muted: #a69d8b;
  --emerald: #5fd1a5;
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border-radius: 16px;
  overflow: hidden;
  background: var(--slate-bg);
  border: 1.5px solid rgba(216, 179, 106, 0.45);
  box-shadow:
    0 16px 38px rgba(6, 10, 16, 0.42),
    inset 0 1px 0 rgba(244, 224, 178, 0.22);
  font-family: "Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  color: var(--ink);
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
}

.gm-opt-root *, .gm-opt-root *::before, .gm-opt-root *::after {
  box-sizing: border-box;
}

/* --- Top Charcoal & Antique Brass Instrument Bar --- */
.gm-opt-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 8px;
  padding: 9px 12px;
  background: linear-gradient(180deg, #1b222c 0%, #141920 100%);
  border-bottom: 1px solid var(--brass-dim);
  position: relative;
  z-index: 3;
}

.gm-opt-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}

.gm-opt-crest {
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  border-radius: 9px;
  background: linear-gradient(155deg, rgba(216, 179, 106, 0.22), rgba(216, 179, 106, 0.06));
  border: 1px solid rgba(216, 179, 106, 0.5);
  display: grid;
  place-items: center;
  color: var(--brass);
}

.gm-opt-title-group {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.gm-opt-kicker {
  font-size: 9.5px;
  font-weight: 650;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--brass);
  opacity: 0.85;
  line-height: 1.1;
}

.gm-opt-level-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.gm-opt-level-title {
  margin: 0;
  font-family: "Fraunces", "Palatino Linotype", Georgia, serif;
  font-size: 15.5px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--ink);
  line-height: 1.15;
  white-space: nowrap;
}

.gm-opt-dots {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.gm-opt-dot {
  appearance: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  min-width: 32px;
  min-height: 32px;
  padding: 0;
  border-radius: 50%;
  border: 1px solid var(--brass-dim);
  background: rgba(255, 250, 238, 0.04);
  color: var(--ink-muted);
  font-family: "Fraunces", Georgia, serif;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  touch-action: manipulation;
  transition: background 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.12s ease;
}

.gm-opt-dot:hover {
  border-color: var(--brass);
  color: var(--ink);
  transform: translateY(-1px);
}

.gm-opt-dot[data-active="true"] {
  background: linear-gradient(180deg, rgba(216, 179, 106, 0.28), rgba(180, 138, 62, 0.22));
  border-color: var(--brass);
  color: #fff6df;
}

.gm-opt-dot[data-solved="true"]::after {
  content: "★";
  position: absolute;
  top: -2px;
  right: -2px;
  color: #ffd67a;
  font-size: 9px;
  line-height: 1;
}

/* --- Telemetry & Controls --- */
.gm-opt-hud {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  gap: 5px;
}

.gm-opt-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 7px;
  border-radius: 8px;
  background: rgba(255, 248, 232, 0.045);
  border: 1px solid rgba(216, 179, 106, 0.28);
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  font-weight: 550;
  font-variant-numeric: tabular-nums;
  color: #e9dec5;
  white-space: nowrap;
}

.gm-opt-pill-accent {
  color: #ffd67a;
  font-weight: 650;
}

.gm-opt-pill[data-state="lit"] {
  background: rgba(255, 214, 122, 0.14);
  border-color: rgba(255, 214, 122, 0.62);
  color: #fff3d1;
}

.gm-opt-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--brass-dim);
  background: rgba(255, 248, 232, 0.055);
  color: var(--ink);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  touch-action: manipulation;
  transition: background 0.15s ease, border-color 0.15s ease, transform 0.12s ease;
}

.gm-opt-btn:hover {
  background: rgba(216, 179, 106, 0.16);
  border-color: var(--brass);
  transform: translateY(-1px);
}

.gm-opt-btn-icon {
  min-width: 32px;
  padding: 0;
}

.gm-opt-btn[data-muted="true"] {
  color: var(--ink-muted);
  opacity: 0.72;
}

/* --- Optical Bench Canvas Stage --- */
.gm-opt-stage {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9.4;
  background: #141920;
  overflow: hidden;
  line-height: 0;
}

.gm-opt-canvas {
  display: block;
  width: 100%;
  height: 100%;
  cursor: default;
  touch-action: manipulation;
}

/* --- Solved Overlay Bar --- */
.gm-opt-victory {
  position: absolute;
  left: 50%;
  bottom: 12px;
  transform: translate(-50%, 16px) scale(0.96);
  width: min(460px, calc(100% - 22px));
  padding: 10px 14px;
  border-radius: 12px;
  background: linear-gradient(180deg, rgba(28, 35, 45, 0.96) 0%, rgba(18, 23, 30, 0.97) 100%);
  border: 1.5px solid rgba(255, 214, 122, 0.72);
  box-shadow: 0 14px 36px rgba(4, 7, 12, 0.62), 0 0 24px rgba(255, 214, 122, 0.16);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.28s ease, transform 0.3s cubic-bezier(0.2, 0.95, 0.28, 1.05);
  z-index: 5;
  line-height: 1.3;
}

.gm-opt-victory[data-visible="true"] {
  opacity: 1;
  transform: translate(-50%, 0) scale(1);
  pointer-events: auto;
}

.gm-opt-vic-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.gm-opt-vic-title {
  font-family: "Fraunces", Georgia, serif;
  font-size: 13.5px;
  font-weight: 700;
  color: #ffd67a;
  letter-spacing: 0.03em;
}

.gm-opt-vic-sub {
  font-size: 11.5px;
  color: #cfc6b4;
}

.gm-opt-next {
  appearance: none;
  flex: 0 0 auto;
  min-height: 38px;
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid #f0cf88;
  background: linear-gradient(180deg, #dfb867 0%, #b48636 100%);
  color: #171208;
  font-weight: 700;
  font-size: 12.5px;
  cursor: pointer;
  touch-action: manipulation;
  white-space: nowrap;
  transition: filter 0.14s ease, transform 0.12s ease;
}

.gm-opt-next:hover {
  filter: brightness(1.08);
  transform: translateY(-1px);
}

/* --- Footer --- */
.gm-opt-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px;
  background: #11161d;
  border-top: 1px solid rgba(216, 179, 106, 0.22);
  font-size: 11.5px;
  color: var(--ink-muted);
}

.gm-opt-hint {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  line-height: 1.35;
}

.gm-opt-hint-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #ffd67a;
  box-shadow: 0 0 8px rgba(255, 214, 122, 0.7);
  flex: 0 0 auto;
}

.gm-opt-law {
  font-family: "JetBrains Mono", ui-monospace, monospace;
  font-size: 11px;
  color: var(--brass);
  white-space: nowrap;
}

@media (max-width: 560px) {
  .gm-opt-bar {
    padding: 8px 10px;
    gap: 6px;
  }
  .gm-opt-brand {
    width: 100%;
    gap: 7px;
  }
  .gm-opt-crest {
    width: 26px;
    height: 26px;
  }
  .gm-opt-kicker {
    display: none;
  }
  .gm-opt-title-group {
    flex: 1 1 auto;
  }
  .gm-opt-level-row {
    width: 100%;
    justify-content: space-between;
  }
  .gm-opt-level-title {
    font-size: 14.5px;
  }
  .gm-opt-dot {
    width: 32px;
    height: 32px;
    min-width: 32px;
    min-height: 32px;
    font-size: 11px;
  }
  .gm-opt-hud {
    width: 100%;
    flex-wrap: nowrap;
    justify-content: space-between;
    gap: 5px;
  }
  .gm-opt-pill {
    padding: 5px 7px;
    font-size: 10.5px;
  }
  .gm-opt-btn {
    min-height: 36px;
    min-width: 36px;
    padding: 0 9px;
  }
  .gm-opt-btn-label {
    display: none;
  }
  .gm-opt-stage {
    aspect-ratio: 4 / 3.9;
    min-height: 360px;
  }
  .gm-opt-victory {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    bottom: 8px;
  }
  .gm-opt-next {
    min-height: 44px;
    text-align: center;
  }
  .gm-opt-footer {
    padding: 7px 10px;
    font-size: 11px;
  }
  .gm-opt-law {
    display: none;
  }
}
`;

// Grid Directions: 0 = E (+1,0), 1 = S (0,+1), 2 = W (-1,0), 3 = N (0,-1)
const DIRS = [
  { dc: 1, dr: 0 },
  { dc: 0, dr: 1 },
  { dc: -1, dr: 0 },
  { dc: 0, dr: -1 },
];

// Exact 2D mirror reflection table for rot in {0:'-', 1:'\\', 2:'|', 3:'/'}
// Returns { outDir, angleDeg } or null if beam strikes mirror edge-on.
export function reflectRay(inDir, rot) {
  const r = ((rot % 4) + 4) % 4;
  if (r === 1) {
    // '\' (45° CW from horizontal): E<->S, W<->N
    const map = [1, 0, 3, 2];
    return { outDir: map[inDir], angleDeg: 45 };
  }
  if (r === 3) {
    // '/' (135° CW from horizontal): E<->N, W<->S
    const map = [3, 2, 1, 0];
    return { outDir: map[inDir], angleDeg: 45 };
  }
  if (r === 0) {
    // '-' (0° horizontal): S<->N bounce 180°, E/W edge-on absorbed
    if (inDir === 1) return { outDir: 3, angleDeg: 0 };
    if (inDir === 3) return { outDir: 1, angleDeg: 0 };
    return null;
  }
  // r === 2: '|' (90° vertical): E<->W bounce 180°, N/S edge-on absorbed
  if (inDir === 0) return { outDir: 2, angleDeg: 0 };
  if (inDir === 2) return { outDir: 0, angleDeg: 0 };
  return null;
}

// 3 Mathematically Verified Solvable Optical Levels (7x5 grid)
export const OPTICS_LEVELS = [
  {
    id: 0,
    numeral: "I",
    titleEn: "I · First Reflection",
    titlePt: "I · Primeira Reflexão",
    cols: 7,
    rows: 5,
    emitter: { c: 0, r: 2, dir: 0 },
    pillars: [{ c: 3, r: 2 }],
    splitters: [],
    mirrors: [
      { c: 2, r: 2, startRot: 1 }, // '\' initially sends beam South; 2 taps -> '/' (3) sends North
      { c: 2, r: 0, startRot: 2 }, // '|' initially blocks; 1 tap -> '/' (3) sends East to lantern
    ],
    lanterns: [{ c: 5, r: 0 }],
  },
  {
    id: 1,
    numeral: "II",
    titleEn: "II · Obsidian Vault",
    titlePt: "II · Cofre de Obsidiana",
    cols: 7,
    rows: 5,
    emitter: { c: 0, r: 1, dir: 0 },
    pillars: [
      { c: 3, r: 1 },
      { c: 3, r: 2 },
      { c: 4, r: 3 },
    ],
    splitters: [],
    mirrors: [
      { c: 2, r: 1, startRot: 3 }, // '/' -> 2 taps -> '\' (1) sends South
      { c: 2, r: 4, startRot: 0 }, // '-' -> 1 tap -> '\' (1) sends East
      { c: 5, r: 4, startRot: 2 }, // '|' -> 1 tap -> '/' (3) sends North
      { c: 5, r: 3, startRot: 1 }, // '\' -> 2 taps -> '/' (3) sends East to lantern
    ],
    lanterns: [{ c: 6, r: 3 }],
  },
  {
    id: 2,
    numeral: "III",
    titleEn: "III · Twin Prism",
    titlePt: "III · Prisma Gêmeo",
    cols: 7,
    rows: 5,
    emitter: { c: 0, r: 2, dir: 0 },
    pillars: [
      { c: 3, r: 2 },
      { c: 5, r: 2 },
    ],
    splitters: [{ c: 2, r: 2 }],
    mirrors: [
      { c: 2, r: 0, startRot: 2 }, // 1 tap -> '/' (3): N -> E
      { c: 5, r: 0, startRot: 0 }, // 1 tap -> '\' (1): E -> S -> Lantern (5,1)
      { c: 2, r: 4, startRot: 0 }, // 1 tap -> '\' (1): S -> E
      { c: 5, r: 4, startRot: 2 }, // 1 tap -> '/' (3): E -> N -> Lantern (5,3)
    ],
    lanterns: [
      { c: 5, r: 1 },
      { c: 5, r: 3 },
    ],
  },
];

// Pure ray-tracing solver for a level and array of mirror rotations
export function traceOptics(level, mirrorRots) {
  const { cols, rows, emitter, pillars, splitters, mirrors, lanterns } = level;
  const key = (c, r) => `${c},${r}`;

  const pillarSet = new Set(pillars.map((p) => key(p.c, p.r)));
  const splitterSet = new Set(splitters.map((s) => key(s.c, s.r)));
  const mirrorMap = new Map();
  mirrors.forEach((m, idx) => mirrorMap.set(key(m.c, m.r), { idx, rot: mirrorRots[idx] }));
  const lanternMap = new Map();
  lanterns.forEach((l, idx) => lanternMap.set(key(l.c, l.r), idx));

  const segments = []; // { c1, r1, c2, r2, tint, dir }
  const bounces = []; // { c, r, inDir, outDir, angleDeg, rot }
  const hitMirrors = new Set();
  const hitSplitters = new Set();
  const litLanterns = new Set();
  const visited = new Set();

  const queue = [{ c: emitter.c, r: emitter.r, dir: emitter.dir, tint: "gold", depth: 0 }];
  let guard = 0;

  while (queue.length && guard < 64) {
    guard++;
    const ray = queue.shift();
    const stateKey = `${ray.c},${ray.r},${ray.dir}`;
    if (visited.has(stateKey) || ray.depth > 28) continue;
    visited.add(stateKey);

    const { dc, dr } = DIRS[ray.dir];
    let c = ray.c;
    let r = ray.r;

    while (true) {
      const nc = c + dc;
      const nr = r + dr;

      // Exited optical bench bounds
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) {
        segments.push({
          c1: ray.c,
          r1: ray.r,
          c2: c + dc * 0.55,
          r2: r + dr * 0.55,
          tint: ray.tint,
          dir: ray.dir,
          ended: "edge",
        });
        break;
      }

      const k = key(nc, nr);

      // Hit emitter back
      if (nc === emitter.c && nr === emitter.r) {
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "emitter" });
        break;
      }

      // Hit obsidian pillar
      if (pillarSet.has(k)) {
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "pillar" });
        break;
      }

      // Hit celestial lantern
      if (lanternMap.has(k)) {
        litLanterns.add(lanternMap.get(k));
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "lantern" });
        break;
      }

      // Hit crystal beam-splitter prism
      if (splitterSet.has(k)) {
        hitSplitters.add(k);
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "splitter" });
        const dLeft = (ray.dir + 3) % 4;
        const dRight = (ray.dir + 1) % 4;
        queue.push({ c: nc, r: nr, dir: dLeft, tint: "prismA", depth: ray.depth + 1 });
        queue.push({ c: nc, r: nr, dir: dRight, tint: "prismB", depth: ray.depth + 1 });
        break;
      }

      // Hit rotatable brass mirror
      if (mirrorMap.has(k)) {
        const m = mirrorMap.get(k);
        hitMirrors.add(m.idx);
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "mirror" });
        const res = reflectRay(ray.dir, m.rot);
        if (res) {
          bounces.push({ c: nc, r: nr, inDir: ray.dir, outDir: res.outDir, angleDeg: res.angleDeg, rot: m.rot });
          queue.push({ c: nc, r: nr, dir: res.outDir, tint: ray.tint, depth: ray.depth + 1 });
        }
        break;
      }

      c = nc;
      r = nr;
    }
  }

  return {
    segments,
    bounces,
    hitMirrors,
    hitSplitters,
    litLanterns,
    solved: litLanterns.size === lanterns.length,
  };
}

// ---- Subtle Crystal & Brass WebAudio Engine ----
function createOpticsAudio() {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function playGlass(freq, when, dur = 0.34, vol = 0.065) {
    const ac = ensure();
    if (!ac) return;
    const t = when ?? ac.currentTime;
    const osc = ac.createOscillator();
    const harm = ac.createOscillator();
    const gain = ac.createGain();
    const hGain = ac.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    harm.type = "sine";
    harm.frequency.setValueAtTime(freq * 2.756, t); // bell/glass overtone

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0006, t + dur);

    hGain.gain.setValueAtTime(0.0001, t);
    hGain.gain.linearRampToValueAtTime(vol * 0.25, t + 0.004);
    hGain.gain.exponentialRampToValueAtTime(0.0004, t + dur * 0.45);

    osc.connect(gain);
    harm.connect(hGain);
    hGain.connect(gain);
    gain.connect(ac.destination);

    osc.start(t);
    harm.start(t);
    osc.stop(t + dur + 0.02);
    harm.stop(t + dur * 0.5 + 0.02);
  }

  return {
    get muted() {
      return muted;
    },
    setMuted(v) {
      muted = !!v;
    },
    playRotate(rotIdx) {
      const ac = ensure();
      if (!ac) return;
      const notes = [440, 493.88, 554.37, 587.33];
      playGlass(notes[rotIdx % notes.length], ac.currentTime, 0.16, 0.048);
    },
    playLantern(count) {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      const base = count > 1 ? 783.99 : 659.25;
      playGlass(base, now, 0.48, 0.075);
      playGlass(base * 1.5, now + 0.055, 0.42, 0.045);
    },
    playSolved() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => {
        playGlass(f, now + i * 0.07, 0.62, 0.068);
      });
    },
    close() {
      if (ctx) {
        ctx.close().catch(() => {});
        ctx = null;
      }
    },
  };
}

function drawCover(ctx, img, w, h) {
  const iw = img.naturalWidth || 1440;
  const ih = img.naturalHeight || 810;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
}

// ---- Main ES Module Export ----
export function mountGame(container, { pt = false, assetBase = "assets/games/" } = {}) {
  if (!container) return () => {};

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.dataset.gm = "optics";
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const T = pt
    ? {
        kicker: "Observatório · Óptica",
        bounces: "Reflexões",
        lanterns: "Lanternas",
        reset: "Limpar",
        mute: "Silenciar",
        unmute: "Ativar som",
        hint: "Toque em qualquer espelho de latão para girar 45° e guiar o feixe até as lanternas.",
        law: "Lei da Reflexão: θᵢ = θᵣ",
        solvedTitle: "FEIXE ALINHADO ★",
        solvedSub: (b) => `Todas as lanternas acesas com ${b} reflexões perfeitas.`,
        next: "Próximo Prisma →",
        replay: "Recomeçar ↻",
      }
    : {
        kicker: "Observatory · Optics",
        bounces: "Bounces",
        lanterns: "Lanterns",
        reset: "Reset",
        mute: "Mute",
        unmute: "Unmute",
        hint: "Tap any brass mirror to rotate it 45° and guide the golden beam into the lanterns.",
        law: "Law of Reflection: θᵢ = θᵣ",
        solvedTitle: "BEAM ALIGNED ★",
        solvedSub: (b) => `All celestial lanterns ignited in ${b} crisp reflections.`,
        next: "Next Puzzle →",
        replay: "Play Again ↻",
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  container.innerHTML = `
    <div class="gm-opt-root" data-gm-opt>
      <header class="gm-opt-bar">
        <div class="gm-opt-brand">
          <div class="gm-opt-crest" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round">
              <polygon points="12,3 21,19 3,19"/>
              <line x1="2" y1="13" x2="9" y2="11" stroke="#ffd67a"/>
              <line x1="15" y1="11" x2="22" y2="14" stroke="#9be3d8"/>
            </svg>
          </div>
          <div class="gm-opt-title-group">
            <span class="gm-opt-kicker">${T.kicker}</span>
            <div class="gm-opt-level-row">
              <h3 class="gm-opt-level-title" data-el="title"></h3>
              <div class="gm-opt-dots" role="tablist">
                ${OPTICS_LEVELS.map(
                  (lv, i) =>
                    `<button type="button" class="gm-opt-dot" data-lv="${i}" aria-label="${pt ? lv.titlePt : lv.titleEn}">${lv.numeral}</button>`
                ).join("")}
              </div>
            </div>
          </div>
        </div>

        <div class="gm-opt-hud">
          <div class="gm-opt-pill" data-el="bounce-pill">${T.bounces}: <span class="gm-opt-pill-accent" data-el="bounces">0</span></div>
          <div class="gm-opt-pill" data-el="lantern-pill">${T.lanterns}: <span class="gm-opt-pill-accent" data-el="lanterns">0/1</span></div>

          <button type="button" class="gm-opt-btn" data-action="reset" aria-label="${T.reset}" title="${T.reset}">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>
            </svg>
            <span class="gm-opt-btn-label">${T.reset}</span>
          </button>

          <button type="button" class="gm-opt-btn gm-opt-btn-icon" data-action="mute" aria-label="${T.mute}" title="${T.mute}">
            <svg data-el="vol-on" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.8 5.5a9 9 0 0 1 0 13"/>
            </svg>
            <svg data-el="vol-off" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:none">
              <path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>
            </svg>
          </button>
        </div>
      </header>

      <div class="gm-opt-stage" data-el="stage">
        <canvas class="gm-opt-canvas"></canvas>

        <div class="gm-opt-victory" data-el="victory" role="status" aria-live="polite">
          <div class="gm-opt-vic-copy">
            <div class="gm-opt-vic-title" data-el="vic-title">${T.solvedTitle}</div>
            <div class="gm-opt-vic-sub" data-el="vic-sub"></div>
          </div>
          <button type="button" class="gm-opt-next" data-action="next"></button>
        </div>
      </div>

      <footer class="gm-opt-footer">
        <span class="gm-opt-hint">
          <span class="gm-opt-hint-dot"></span>
          <span>${T.hint}</span>
        </span>
        <span class="gm-opt-law" data-el="angle-pill">θᵢ = θᵣ = 45°</span>
      </footer>
    </div>
  `;

  const root = container.querySelector("[data-gm-opt]");
  const stageEl = root.querySelector('[data-el="stage"]');
  const canvas = root.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const titleEl = root.querySelector('[data-el="title"]');
  const anglePillEl = root.querySelector('[data-el="angle-pill"]');
  const bouncesEl = root.querySelector('[data-el="bounces"]');
  const lanternPillEl = root.querySelector('[data-el="lantern-pill"]');
  const lanternsEl = root.querySelector('[data-el="lanterns"]');
  const victoryEl = root.querySelector('[data-el="victory"]');
  const vicSubEl = root.querySelector('[data-el="vic-sub"]');
  const nextBtn = root.querySelector('[data-action="next"]');
  const resetBtn = root.querySelector('[data-action="reset"]');
  const muteBtn = root.querySelector('[data-action="mute"]');
  const volOnIcon = root.querySelector('[data-el="vol-on"]');
  const volOffIcon = root.querySelector('[data-el="vol-off"]');
  const dotBtns = [...root.querySelectorAll(".gm-opt-dot")];

  const audio = createOpticsAudio();

  // ---- Load Antique Slate & Gold Astrolabe Table Backdrop ----
  const tableImg = new Image();
  let tableReady = false;
  tableImg.onload = () => {
    tableReady = true;
    renderFrame(performance.now() * 0.001);
  };
  tableImg.src = `${base}optics-table.webp`;

  // ---- Layout Metrics ----
  let cw = 840;
  let ch = 494;
  let dpr = 1;
  let gridOriginX = 0;
  let gridOriginY = 0;
  let cellSize = 80;

  // ---- Game State ----
  let levelIdx = 0;
  const solvedLevels = new Set();
  let mirrorRots = [];
  let mirrorVisualAng = []; // animated smooth angle in radians
  let hoverMirror = -1;
  let trace = null;
  let solved = false;
  let pulseWave = 0; // celebratory golden light pulse on solve
  let sparks = [];
  let shockwaves = []; // expanding golden rings on lantern ignition & solve
  let sparkAccum = 0;

  function currentLevel() {
    return OPTICS_LEVELS[levelIdx];
  }

  function recomputeGrid() {
    const lv = currentLevel();
    const padX = cw < 520 ? 14 : 36;
    const padY = cw < 520 ? 22 : 28;
    const availW = Math.max(180, cw - padX * 2);
    const availH = Math.max(180, ch - padY * 2);
    cellSize = Math.min(availW / lv.cols, availH / lv.rows);
    const totalW = cellSize * lv.cols;
    const totalH = cellSize * lv.rows;
    gridOriginX = (cw - totalW) * 0.5;
    gridOriginY = (ch - totalH) * 0.5;
  }

  function cellCenter(c, r) {
    return {
      x: gridOriginX + (c + 0.5) * cellSize,
      y: gridOriginY + (r + 0.5) * cellSize,
    };
  }

  function resizeCanvas() {
    const rect = stageEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    cw = rect.width;
    ch = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    recomputeGrid();
    renderFrame(performance.now() * 0.001);
  }

  function spawnSparks(x, y, color = "#ffd67a", count = 10) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 28 + Math.random() * 68;
      sparks.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 1.5 + Math.random() * 2.0,
        color,
        life: 0.45 + Math.random() * 0.3,
        maxLife: 0.75,
      });
    }
  }

  function spawnShockwave(x, y, color = "rgba(255, 214, 122, 0.85)", maxR = 68) {
    if (reducedMotion) return;
    shockwaves.push({ x, y, r: 8, maxR, color, life: 0.72, maxLife: 0.72 });
  }

  function updateDots() {
    dotBtns.forEach((btn) => {
      const idx = Number(btn.dataset.lv);
      btn.dataset.active = String(idx === levelIdx);
      btn.dataset.solved = String(solvedLevels.has(idx));
    });
  }

  function recomputeTrace(playAudio = false) {
    const lv = currentLevel();
    const prevLit = trace ? trace.litLanterns.size : 0;
    trace = traceOptics(lv, mirrorRots);

    // Update telemetry HUD
    const has45 = trace.bounces.some((b) => b.angleDeg === 45);
    const has0 = trace.bounces.some((b) => b.angleDeg === 0);
    anglePillEl.textContent = has45
      ? "θᵢ = θᵣ = 45°"
      : has0
      ? "θᵢ = θᵣ = 0°"
      : trace.hitSplitters.size > 0
      ? "Δθ = ±90°"
      : "θᵢ = θᵣ";

    bouncesEl.textContent = String(trace.bounces.length);
    lanternsEl.textContent = `${trace.litLanterns.size}/${lv.lanterns.length}`;
    lanternPillEl.dataset.state = trace.litLanterns.size > 0 ? "lit" : "";

    if (playAudio && trace.litLanterns.size > prevLit && !trace.solved) {
      audio.playLantern(trace.litLanterns.size);
      lv.lanterns.forEach((l, idx) => {
        if (trace.litLanterns.has(idx)) {
          const p = cellCenter(l.c, l.r);
          spawnSparks(p.x, p.y, "#ffe596", 14);
          spawnShockwave(p.x, p.y, "rgba(255, 224, 140, 0.85)", Math.max(58, cellSize * 0.95));
        }
      });
    }

    if (trace.solved) {
      if (!solved) {
        solved = true;
        solvedLevels.add(levelIdx);
        pulseWave = 1;
        updateDots();
        vicSubEl.textContent = T.solvedSub(trace.bounces.length);
        nextBtn.textContent = levelIdx < OPTICS_LEVELS.length - 1 ? T.next : T.replay;
        victoryEl.dataset.visible = "true";
        lv.lanterns.forEach((l) => {
          const p = cellCenter(l.c, l.r);
          spawnSparks(p.x, p.y, "#ffd67a", 20);
          spawnShockwave(p.x, p.y, "rgba(255, 228, 148, 0.9)", Math.max(82, cellSize * 1.35));
        });
        if (playAudio) audio.playSolved();
      }
    } else {
      solved = false;
      victoryEl.dataset.visible = "false";
    }
  }

  function loadLevel(idx) {
    levelIdx = ((idx % OPTICS_LEVELS.length) + OPTICS_LEVELS.length) % OPTICS_LEVELS.length;
    const lv = currentLevel();
    mirrorRots = lv.mirrors.map((m) => m.startRot);
    mirrorVisualAng = lv.mirrors.map((m) => m.startRot * (Math.PI / 4));
    hoverMirror = -1;
    solved = false;
    pulseWave = 0;
    sparks = [];
    shockwaves = [];
    titleEl.textContent = pt ? lv.titlePt : lv.titleEn;
    victoryEl.dataset.visible = "false";
    updateDots();
    recomputeGrid();
    recomputeTrace(false);
    renderFrame(performance.now() * 0.001);
  }

  function rotateMirror(idx) {
    const lv = currentLevel();
    mirrorRots[idx] = (mirrorRots[idx] + 1) % 4;
    // Advance target visual angle monotonically clockwise (+45°)
    if (reducedMotion) {
      mirrorVisualAng[idx] = mirrorRots[idx] * (Math.PI / 4);
    }
    const m = lv.mirrors[idx];
    const p = cellCenter(m.c, m.r);
    spawnSparks(p.x, p.y, "#e8cb86", 7);
    audio.playRotate(mirrorRots[idx]);
    recomputeTrace(true);
    renderFrame(performance.now() * 0.001);
  }

  function resetLevel() {
    loadLevel(levelIdx);
  }

  function toggleMute() {
    const next = !audio.muted;
    audio.setMuted(next);
    muteBtn.dataset.muted = String(next);
    muteBtn.setAttribute("aria-label", next ? T.unmute : T.mute);
    muteBtn.setAttribute("title", next ? T.unmute : T.mute);
    volOnIcon.style.display = next ? "none" : "";
    volOffIcon.style.display = next ? "" : "none";
  }

  // ---- Pointer Hit-Testing (Guaranteed >= 48px touch radius around every mirror) ----
  function pickMirror(px, py, isTouch = false) {
    const lv = currentLevel();
    const hitR = Math.max(cellSize * (isTouch ? 0.56 : 0.48), isTouch ? 26 : 22);
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < lv.mirrors.length; i++) {
      const m = lv.mirrors[i];
      const p = cellCenter(m.c, m.r);
      const d = Math.hypot(px - p.x, py - p.y);
      if (d <= hitR && d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  function onPointerMove(ev) {
    if (ev.pointerType === "touch") return;
    const rect = canvas.getBoundingClientRect();
    const hit = pickMirror(ev.clientX - rect.left, ev.clientY - rect.top, false);
    hoverMirror = hit;
    canvas.style.cursor = hit >= 0 ? "pointer" : "default";
  }

  function onPointerLeave() {
    hoverMirror = -1;
    canvas.style.cursor = "default";
  }

  function onPointerDown(ev) {
    if (ev.button !== undefined && ev.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    const hit = pickMirror(ev.clientX - rect.left, ev.clientY - rect.top, ev.pointerType === "touch");
    if (hit >= 0) {
      rotateMirror(hit);
    }
  }

  const onResetClick = () => resetLevel();
  const onMuteClick = () => toggleMute();
  const onNextClick = () => loadLevel(levelIdx + 1);
  const dotListeners = dotBtns.map((btn) => {
    const fn = () => loadLevel(Number(btn.dataset.lv));
    btn.addEventListener("click", fn);
    return { btn, fn };
  });

  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);
  canvas.addEventListener("pointerdown", onPointerDown);
  resetBtn.addEventListener("click", onResetClick);
  muteBtn.addEventListener("click", onMuteClick);
  nextBtn.addEventListener("click", onNextClick);

  // ---- Drawing Routines ----
  function drawTableBackdrop() {
    if (tableReady) {
      drawCover(ctx, tableImg, cw, ch);
      // Soft dark wash so gold beams pop effortlessly over the etched slate
      ctx.fillStyle = "rgba(13, 18, 25, 0.28)";
      ctx.fillRect(0, 0, cw, ch);
    } else {
      const g = ctx.createRadialGradient(cw * 0.5, ch * 0.5, 30, cw * 0.5, ch * 0.5, Math.max(cw, ch) * 0.65);
      g.addColorStop(0, "#232a34");
      g.addColorStop(1, "#12171e");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }

    // Subtle brass inlaid grid crosshairs at cell centers
    const lv = currentLevel();
    ctx.save();
    ctx.strokeStyle = "rgba(216, 179, 106, 0.14)";
    ctx.lineWidth = 1;
    for (let c = 0; c < lv.cols; c++) {
      for (let r = 0; r < lv.rows; r++) {
        const p = cellCenter(c, r);
        ctx.beginPath();
        ctx.moveTo(p.x - 4, p.y);
        ctx.lineTo(p.x + 4, p.y);
        ctx.moveTo(p.x, p.y - 4);
        ctx.lineTo(p.x, p.y + 4);
        ctx.stroke();
      }
    }

    // Fine perimeter brass bench frame around the grid
    ctx.strokeStyle = "rgba(216, 179, 106, 0.22)";
    ctx.lineWidth = 1;
    ctx.strokeRect(
      gridOriginX + 0.5,
      gridOriginY + 0.5,
      cellSize * lv.cols - 1,
      cellSize * lv.rows - 1
    );
    ctx.restore();
  }

  function drawBeams(time) {
    if (!trace) return;
    ctx.save();
    ctx.lineCap = "round";

    for (const seg of trace.segments) {
      const p1 = cellCenter(seg.c1, seg.r1);
      const p2 = cellCenter(seg.c2, seg.r2);

      const outerGlow =
        seg.tint === "prismA"
          ? "rgba(148, 224, 206, 0.22)"
          : seg.tint === "prismB"
          ? "rgba(255, 212, 128, 0.24)"
          : "rgba(255, 206, 102, 0.24)";
      const midGlow =
        seg.tint === "prismA"
          ? "rgba(212, 246, 232, 0.55)"
          : "rgba(255, 218, 128, 0.62)";
      const coreColor = "#fff6d6";

      // Wide ambient golden glow
      ctx.strokeStyle = outerGlow;
      ctx.lineWidth = Math.max(12, cellSize * 0.20) + (pulseWave * 8);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Focused beam halo
      ctx.strokeStyle = midGlow;
      ctx.lineWidth = Math.max(5.5, cellSize * 0.085);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Crisp incandescent core
      ctx.strokeStyle = coreColor;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();

      // Subtle animated photons gliding along the ray
      if (!reducedMotion) {
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const count = Math.max(1, Math.floor(len / 68));
        for (let i = 0; i < count; i++) {
          const t = ((time * 0.95 + i / count) % 1);
          const px = p1.x + (p2.x - p1.x) * t;
          const py = p1.y + (p2.y - p1.y) * t;
          ctx.fillStyle = "#fffdf2";
          ctx.beginPath();
          ctx.arc(px, py, 2.3, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Delicate 45° Law of Reflection geometric angle marks + luminous specular bounce star-flares!
    let labeled45 = false;
    for (const b of trace.bounces) {
      const p = cellCenter(b.c, b.r);
      const flare = reducedMotion ? 1 : 0.82 + 0.28 * Math.sin(time * 9 + b.c * 2.1 + b.r);

      // Luminous specular 4-point star glint at every active bounce
      ctx.save();
      ctx.translate(p.x, p.y);
      const g = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 14 * flare);
      g.addColorStop(0, "rgba(255, 253, 236, 0.92)");
      g.addColorStop(0.42, "rgba(255, 214, 122, 0.45)");
      g.addColorStop(1, "rgba(255, 200, 90, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 14 * flare, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = "rgba(255, 250, 224, 0.72)";
      ctx.lineWidth = 1.1;
      const arm = 8.5 * flare;
      ctx.beginPath();
      ctx.moveTo(-arm, 0);
      ctx.lineTo(arm, 0);
      ctx.moveTo(0, -arm);
      ctx.lineTo(0, arm);
      ctx.stroke();

      if (b.angleDeg === 45) {
        const normAng = b.rot === 1 ? -Math.PI / 4 : Math.PI / 4;
        const nl = cellSize * 0.36;
        ctx.strokeStyle = "rgba(255, 224, 146, 0.36)";
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(-Math.cos(normAng) * nl, -Math.sin(normAng) * nl);
        ctx.lineTo(Math.cos(normAng) * nl, Math.sin(normAng) * nl);
        ctx.stroke();
        ctx.setLineDash([]);

        if (!labeled45 && cellSize >= 56) {
          labeled45 = true;
          ctx.font = '600 9.5px "JetBrains Mono", ui-monospace, monospace';
          ctx.fillStyle = "rgba(255, 224, 146, 0.78)";
          ctx.textAlign = "center";
          ctx.fillText("45°", 0, -cellSize * 0.44);
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }

  function drawEmitter(em, time) {
    const p = cellCenter(em.c, em.r);
    const r = Math.min(26, cellSize * 0.34);
    const ang = em.dir * (Math.PI / 2);
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 3.2);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Warm sun-lamp halo
    const glow = ctx.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.85);
    glow.addColorStop(0, "rgba(255, 224, 130, 0.52)");
    glow.addColorStop(1, "rgba(255, 200, 90, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.85, 0, Math.PI * 2);
    ctx.fill();

    ctx.rotate(ang);

    // Brass housing barrel pointing toward emission dir
    const bGrad = ctx.createLinearGradient(-r, -r, r, r);
    bGrad.addColorStop(0, "#ebd091");
    bGrad.addColorStop(0.55, "#b78a3d");
    bGrad.addColorStop(1, "#6f4e18");
    ctx.fillStyle = bGrad;
    ctx.strokeStyle = "#3a2709";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(r * 0.15, -r * 0.36, r * 0.95, r * 0.72, 3);
    ctx.fill();
    ctx.stroke();

    // Circular sun astrolabe base
    ctx.fillStyle = "#222933";
    ctx.strokeStyle = "#d8b36a";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Luminous sun core
    const core = ctx.createRadialGradient(-2, -2, 1, 0, 0, r * 0.56);
    core.addColorStop(0, "#fffdf0");
    core.addColorStop(0.55, "#ffd67a");
    core.addColorStop(1, "#c98b2e");
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.48 + pulse * 0.05), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  function drawPillar(pl) {
    const p = cellCenter(pl.c, pl.r);
    const r = Math.min(25, cellSize * 0.33);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Cast shadow
    ctx.fillStyle = "rgba(4, 7, 11, 0.55)";
    ctx.beginPath();
    ctx.arc(0, 4, r * 1.04, 0, Math.PI * 2);
    ctx.fill();

    // Faceted octagonal obsidian stone
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const vx = Math.cos(a) * r;
      const vy = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    const og = ctx.createLinearGradient(-r, -r, r, r);
    og.addColorStop(0, "#313946");
    og.addColorStop(0.5, "#191e26");
    og.addColorStop(1, "#0d1116");
    ctx.fillStyle = og;
    ctx.strokeStyle = "rgba(216, 179, 106, 0.38)";
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();

    // Inner beveled stone top
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const vx = Math.cos(a) * r * 0.56;
      const vy = Math.sin(a) * r * 0.56;
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();
    ctx.fillStyle = "#222934";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  function drawSplitter(sp, isHit, time) {
    const p = cellCenter(sp.c, sp.r);
    const r = Math.min(27, cellSize * 0.36);
    const shimmer = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 3.5);

    ctx.save();
    ctx.translate(p.x, p.y);

    // Subtle prismatic glow when active
    const haloR = r * (isHit ? 1.85 : 1.25);
    const hg = ctx.createRadialGradient(0, 0, 2, 0, 0, haloR);
    hg.addColorStop(0, isHit ? "rgba(176, 240, 224, 0.45)" : "rgba(176, 220, 214, 0.16)");
    hg.addColorStop(0.55, isHit ? "rgba(255, 218, 134, 0.22)" : "rgba(216, 179, 106, 0.06)");
    hg.addColorStop(1, "rgba(176, 240, 224, 0)");
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(0, 0, haloR, 0, Math.PI * 2);
    ctx.fill();

    // Brass compass ring seat
    ctx.strokeStyle = "rgba(216, 179, 106, 0.42)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

    // Translucent crystal diamond
    const cg = ctx.createLinearGradient(-r, -r, r, r);
    cg.addColorStop(0, isHit ? "#f4fffb" : "#cde8e4");
    cg.addColorStop(0.45, isHit ? "#9de2d5" : "#6ea8a6");
    cg.addColorStop(1, isHit ? "#f5d488" : "#44646c");
    ctx.fillStyle = cg;
    ctx.strokeStyle = "#fff5dc";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.96);
    ctx.lineTo(r * 0.96, 0);
    ctx.lineTo(0, r * 0.96);
    ctx.lineTo(-r * 0.96, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner prism facets
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.45 + shimmer * 0.25).toFixed(2)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.96);
    ctx.lineTo(0, r * 0.96);
    ctx.moveTo(-r * 0.96, 0);
    ctx.lineTo(r * 0.96, 0);
    ctx.stroke();

    ctx.restore();
  }

  function drawMirror(m, idx, isHit, time) {
    const p = cellCenter(m.c, m.r);
    const r = Math.min(28, cellSize * 0.38);
    const isHover = hoverMirror === idx;
    const ang = mirrorVisualAng[idx];

    ctx.save();
    ctx.translate(p.x, p.y);

    // Subtle interactive gimbal ring (always tappable)
    ctx.fillStyle = isHover ? "rgba(216, 179, 106, 0.16)" : "rgba(20, 26, 34, 0.72)";
    ctx.strokeStyle = isHover
      ? "#ffe196"
      : isHit
      ? "rgba(255, 214, 122, 0.78)"
      : "rgba(216, 179, 106, 0.44)";
    ctx.lineWidth = isHover ? 2.2 : 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 8 delicate 45° calibration ticks around the brass gimbal
    ctx.strokeStyle = "rgba(216, 179, 106, 0.42)";
    ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (r - 4.5), Math.sin(a) * (r - 4.5));
      ctx.lineTo(Math.cos(a) * (r - 1.2), Math.sin(a) * (r - 1.2));
      ctx.stroke();
    }

    // Active pulse ring if struck by light
    if (isHit && !reducedMotion) {
      const pr = r + 3 + Math.sin(time * 4 + idx) * 1.8;
      ctx.strokeStyle = "rgba(255, 214, 122, 0.28)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, pr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Rotatable double-sided silvered brass mirror blade
    ctx.rotate(ang);
    const bladeLen = r * 1.46;
    const bladeThk = Math.max(5.5, r * 0.24);

    // Warm brass housing frame
    const brGrad = ctx.createLinearGradient(-bladeLen * 0.5, -bladeThk, bladeLen * 0.5, bladeThk);
    brGrad.addColorStop(0, "#b88a3c");
    brGrad.addColorStop(0.5, "#f0d394");
    brGrad.addColorStop(1, "#8d6420");
    ctx.fillStyle = brGrad;
    ctx.strokeStyle = "#312008";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(-bladeLen * 0.5, -bladeThk * 0.5, bladeLen, bladeThk, 3);
    ctx.fill();
    ctx.stroke();

    // Mirror reflective silvered edges (both faces)
    ctx.fillStyle = isHit ? "#fffef4" : "#dde7ee";
    ctx.fillRect(-bladeLen * 0.44, -bladeThk * 0.5 + 0.8, bladeLen * 0.88, 1.8);
    ctx.fillRect(-bladeLen * 0.44, bladeThk * 0.5 - 2.6, bladeLen * 0.88, 1.8);

    // Central brass pivot rivet
    ctx.fillStyle = "#f2d692";
    ctx.strokeStyle = "#5b3d11";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  function drawLantern(l, isLit, time) {
    const p = cellCenter(l.c, l.r);
    const r = Math.min(26, cellSize * 0.35);
    const pulse = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.2);

    ctx.save();
    ctx.translate(p.x, p.y);

    if (isLit) {
      const glowR = r * (2.15 + pulse * 0.25 + pulseWave * 0.6);
      const gg = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, glowR);
      gg.addColorStop(0, "rgba(255, 248, 210, 0.92)");
      gg.addColorStop(0.4, "rgba(255, 210, 102, 0.46)");
      gg.addColorStop(1, "rgba(255, 196, 80, 0)");
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ornate outer astrolabe lantern ring
    ctx.strokeStyle = isLit ? "#ffe39a" : "rgba(216, 179, 106, 0.55)";
    ctx.lineWidth = isLit ? 2.4 : 1.7;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2);
    ctx.stroke();

    // 4 cardinal brass finials
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      ctx.fillStyle = isLit ? "#ffe6a6" : "#b89048";
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.92, Math.sin(a) * r * 0.92, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glass lantern bulb
    const bg = ctx.createRadialGradient(-2, -2, 1, 0, 0, r * 0.65);
    if (isLit) {
      bg.addColorStop(0, "#ffffff");
      bg.addColorStop(0.5, "#ffe08a");
      bg.addColorStop(1, "#d59632");
    } else {
      bg.addColorStop(0, "#3d4652");
      bg.addColorStop(1, "#1b212a");
    }
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.fill();

    // Inner star sigil
    ctx.strokeStyle = isLit ? "rgba(120, 74, 12, 0.42)" : "rgba(216, 179, 106, 0.32)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.36);
    ctx.lineTo(0, r * 0.36);
    ctx.moveTo(-r * 0.36, 0);
    ctx.lineTo(r * 0.36, 0);
    ctx.stroke();

    ctx.restore();
  }

  function drawSparks() {
    if (shockwaves.length) {
      ctx.save();
      for (const w of shockwaves) {
        const f = Math.max(0, w.life / w.maxLife);
        ctx.strokeStyle = w.color;
        ctx.globalAlpha = f * 0.85;
        ctx.lineWidth = 2.4 * f + 0.6;
        ctx.beginPath();
        ctx.arc(w.x, w.y, w.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (!sparks.length) return;
    ctx.save();
    for (const s of sparks) {
      const f = Math.max(0, s.life / s.maxLife);
      ctx.globalAlpha = f;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r * (0.4 + 0.6 * f), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function renderFrame(time) {
    if (!cw || !ch) return;
    const lv = currentLevel();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    drawTableBackdrop();
    drawBeams(time);

    for (const pl of lv.pillars) drawPillar(pl);
    for (const sp of lv.splitters) {
      drawSplitter(sp, trace?.hitSplitters.has(`${sp.c},${sp.r}`), time);
    }
    lv.mirrors.forEach((m, idx) => {
      drawMirror(m, idx, trace?.hitMirrors.has(idx), time);
    });
    lv.lanterns.forEach((l, idx) => {
      drawLantern(l, trace?.litLanterns.has(idx), time);
    });
    drawEmitter(lv.emitter, time);
    drawSparks();
  }

  // ---- IntersectionObserver + Visibility-Gated Loop ----
  let rafId = 0;
  let lastTs = performance.now();
  let inView = true;
  let destroyed = false;

  function tick(now) {
    rafId = 0;
    if (destroyed || !inView || document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    const time = now * 0.001;

    // Smooth shortest-arc / clockwise spring animation for mirrors
    for (let i = 0; i < mirrorRots.length; i++) {
      const target = mirrorRots[i] * (Math.PI / 4);
      let diff = target - mirrorVisualAng[i];
      // Normalize diff into [-PI/2, PI/2] or positive clockwise step
      while (diff < -Math.PI * 0.5) diff += Math.PI;
      while (diff > Math.PI * 0.5) diff -= Math.PI;
      mirrorVisualAng[i] += diff * Math.min(1, dt * 18);
    }

    if (pulseWave > 0.005) {
      pulseWave *= Math.pow(0.04, dt);
    } else {
      pulseWave = 0;
    }

    // Gentle specular bounce sparks on active mirrors & prisms
    if (!reducedMotion && trace && (trace.bounces.length || trace.hitSplitters.size)) {
      sparkAccum += dt;
      if (sparkAccum > 0.24 && sparks.length < 36) {
        sparkAccum = 0;
        const pts = trace.bounces.map((b) => ({ c: b.c, r: b.r, color: "#ffe5a0" }));
        const lv = currentLevel();
        lv.splitters.forEach((sp) => {
          if (trace.hitSplitters.has(`${sp.c},${sp.r}`)) {
            pts.push({ c: sp.c, r: sp.r, color: "#aef2e5" });
          }
        });
        if (pts.length) {
          const pick = pts[Math.floor(Math.random() * pts.length)];
          const p = cellCenter(pick.c, pick.r);
          const ang = Math.random() * Math.PI * 2;
          const spd = 16 + Math.random() * 28;
          sparks.push({
            x: p.x,
            y: p.y,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            r: 1.2 + Math.random() * 1.4,
            color: pick.color,
            life: 0.4 + Math.random() * 0.25,
            maxLife: 0.65,
          });
        }
      }
    }

    for (let i = shockwaves.length - 1; i >= 0; i--) {
      const w = shockwaves[i];
      w.life -= dt;
      const t = 1 - Math.max(0, w.life / w.maxLife);
      w.r = 8 + (w.maxR - 8) * (1 - Math.pow(1 - t, 2.5));
      if (w.life <= 0) shockwaves.splice(i, 1);
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vx *= Math.pow(0.08, dt);
      s.vy *= Math.pow(0.08, dt);
      s.life -= dt;
      if (s.life <= 0) sparks.splice(i, 1);
    }

    renderFrame(time);
    rafId = requestAnimationFrame(tick);
  }

  function startLoop() {
    if (destroyed || rafId || !inView || document.hidden) return;
    lastTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resizeCanvas()) : null;
  if (ro) ro.observe(stageEl);

  const io =
    typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver(
          (entries) => {
            inView = entries.some((e) => e.isIntersecting);
            if (inView) startLoop();
            else stopLoop();
          },
          { threshold: 0.02 }
        )
      : null;
  if (io) io.observe(root);

  const onVisChange = () => {
    if (document.hidden) stopLoop();
    else if (inView) startLoop();
  };
  document.addEventListener("visibilitychange", onVisChange);

  loadLevel(0);
  resizeCanvas();
  startLoop();

  return function cleanup() {
    destroyed = true;
    stopLoop();
    if (ro) ro.disconnect();
    if (io) io.disconnect();
    document.removeEventListener("visibilitychange", onVisChange);
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    canvas.removeEventListener("pointerdown", onPointerDown);
    resetBtn.removeEventListener("click", onResetClick);
    muteBtn.removeEventListener("click", onMuteClick);
    nextBtn.removeEventListener("click", onNextClick);
    dotListeners.forEach(({ btn, fn }) => btn.removeEventListener("click", fn));
    audio.close();
    container.innerHTML = "";
  };
}
