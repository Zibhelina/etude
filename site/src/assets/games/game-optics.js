import { board } from "./board.js";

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
    pillars: [],
    splitters: [{ c: 2, r: 2 }],
    mirrors: [
      { c: 2, r: 0, startRot: 3 },
      { c: 2, r: 4, startRot: 1 },
      { c: 5, r: 4, startRot: 1 },
    ],
    lanterns: [
      { c: 6, r: 0, tint: "red" },
      { c: 4, r: 2, tint: "green" },
      { c: 5, r: 2, tint: "blue" },
    ],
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
export function traceOptics(level, mirrorRots, prismTurn = 0) {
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
    const stateKey = `${ray.c},${ray.r},${ray.dir},${ray.tint}`;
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
        const target = lanternMap.get(k);
        if (!lanterns[target].tint || lanterns[target].tint === ray.tint) litLanterns.add(target);
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "lantern" });
        break;
      }

      // Hit crystal beam-splitter prism
      if (splitterSet.has(k)) {
        hitSplitters.add(k);
        segments.push({ c1: ray.c, r1: ray.r, c2: nc, r2: nr, tint: ray.tint, dir: ray.dir, ended: "splitter" });
        // A three-way dichroic splitter. Turning the mount swaps the exit ports.
        if (ray.tint === "gold") {
          for (const [i, tint] of ["red", "green", "blue"].entries()) {
            const dir = (ray.dir + 3 + (((i + prismTurn) % 3 + 3) % 3)) % 4;
            queue.push({ c: nc, r: nr, dir, tint, depth: ray.depth + 1 });
          }
        }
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

  const T = pt
    ? {
        bounces: "Reflexões",
        reset: "Limpar",
        mute: "Silenciar",
        unmute: "Ativar som",
        hint: "Toque ou arraste os espelhos para iluminar os cristais.",
        solvedTitle: "FEIXE ALINHADO ★",
        solvedSub: (b) => `Todos os cristais acesos · ${b} reflexões`,
        next: "Próximo nível →",
        replay: "Recomeçar ↻",
      }
    : {
        bounces: "Bounces",
        reset: "Reset",
        mute: "Mute",
        unmute: "Unmute",
        hint: "Tap or drag the mirrors to light every crystal.",
        solvedTitle: "BEAM ALIGNED ★",
        solvedSub: (b) => `All crystals lit · ${b} reflections`,
        next: "Next Puzzle →",
        replay: "Play Again ↻",
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  const root = board(
    container,
    "opt",
    OPTICS_LEVELS,
    pt,
    T,
    `<span>${T.bounces} <b data-el="bounces"></b></span>
    <span data-el="lantern-pill">${pt ? "Cristais" : "Crystals"} <b data-el="lanterns"></b></span>`,
    `<span>${T.hint}</span><span data-el="angle-pill"></span>`
  );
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
  const dotBtns = [...root.querySelectorAll("[data-lv]")];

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
  let prismTurn = 0,
    prismAngle = 0,
    drag = null,
    charge = [];
  const colors = { gold: "#ffcb64", red: "#ff4056", green: "#3bffc1", blue: "#428eff" };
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
    const rect = { width: stageEl.clientWidth, height: stageEl.clientHeight };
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
      btn.setAttribute("aria-pressed", btn.dataset.active);
      btn.dataset.solved = String(solvedLevels.has(idx));
    });
  }

  function recomputeTrace(playAudio = false) {
    const lv = currentLevel();
    const prevLit = trace ? trace.litLanterns.size : 0;
    trace = traceOptics(lv, mirrorRots, prismTurn);

    // Update telemetry HUD
    const has45 = trace.bounces.some((b) => b.angleDeg === 45);
    const has0 = trace.bounces.some((b) => b.angleDeg === 0);
    anglePillEl.textContent = has45 ? "θᵢ = θᵣ = 45°" : has0 ? "θᵢ = θᵣ = 0°" : trace.hitSplitters.size > 0 ? "Δθ = ±90°" : "θᵢ = θᵣ";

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
    prismTurn = prismAngle = 0;
    charge = lv.lanterns.map(() => 0);
    drag = null;
    root.querySelector("footer span").textContent = lv.splitters.length
      ? pt
        ? "Gire os espelhos e o prisma para acender os cristais."
        : "Turn mirrors and the prism to light the crystals."
      : T.hint;
    mirrorRots = lv.mirrors.map((m) => m.startRot);
    mirrorVisualAng = lv.mirrors.map((m) => m.startRot * (Math.PI / 4));
    hoverMirror = -1;
    solved = false;
    pulseWave = 0;
    sparks = [];
    shockwaves = [];
    titleEl.textContent = (pt ? lv.titlePt : lv.titleEn).split(" · ").at(-1);
    victoryEl.dataset.visible = "false";
    updateDots();
    recomputeGrid();
    recomputeTrace(false);
    renderFrame(performance.now() * 0.001);
  }

  function rotateMirror(idx, delta = 1) {
    const lv = currentLevel();
    if (idx === lv.mirrors.length) {
      prismTurn += delta;
      audio.playRotate(((prismTurn % 3) + 3) % 3);
      recomputeTrace(true);
      return;
    }
    mirrorRots[idx] = (((mirrorRots[idx] + delta) % 4) + 4) % 4;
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
    const optics = [...lv.mirrors, ...lv.splitters];
    for (let i = 0; i < optics.length; i++) {
      const m = optics[i];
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
    if (drag && drag.id === ev.pointerId) {
      const { x, y, hit } = drag;
      if (Math.hypot(ev.clientX - x, ev.clientY - y) < 7 && !drag.moved) return;
      drag.moved = true;
      const delta = Math.round((ev.clientX - x - (ev.clientY - y)) / Math.min(35, cellSize * 0.52));
      if (delta !== drag.step) {
        rotateMirror(hit, delta - drag.step);
        drag.step = delta;
      }
      return;
    }
    const rect = canvas.getBoundingClientRect();
    hoverMirror = pickMirror(ev.clientX - rect.left, ev.clientY - rect.top, ev.pointerType === "touch");
    canvas.style.cursor = hoverMirror >= 0 ? "grab" : "default";
  }
  function onPointerLeave() {
    hoverMirror = -1;
    canvas.style.cursor = "default";
  }
  function onPointerDown(ev) {
    if (ev.button !== 0 || drag) return;
    onPointerMove(ev);
    if (hoverMirror < 0) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, hit: hoverMirror, step: 0 };
    canvas.setPointerCapture(ev.pointerId);
    canvas.style.cursor = "grabbing";
  }
  function release(ev) {
    if (ev.pointerId !== drag?.id) return;
    if (ev.type === "pointerup" && !drag.moved) rotateMirror(drag.hit);
    drag = null;
    onPointerLeave();
  }
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);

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
    ctx.strokeRect(gridOriginX + 0.5, gridOriginY + 0.5, cellSize * lv.cols - 1, cellSize * lv.rows - 1);
    ctx.restore();
  }

  function drawBeams(time) {
    if (!trace) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const segment of trace.segments) {
      const a = cellCenter(segment.c1, segment.r1);
      const b = cellCenter(segment.c2, segment.r2);
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const tint = colors[segment.tint];
      ctx.save();
      ctx.translate(a.x, a.y);
      ctx.rotate((segment.dir * Math.PI) / 2);
      // Transverse irradiance profile, with a cool white core.
      const scatter = ctx.createLinearGradient(0, -38, 0, 38);
      for (const [at, alpha] of [
        [0, "00"],
        [0.28, "16"],
        [0.43, "48"],
        [0.48, "b0"],
        [0.5, "ff"],
        [0.52, "b0"],
        [0.57, "48"],
        [0.72, "16"],
        [1, "00"],
      ]) {
        scatter.addColorStop(at, tint + alpha);
      }
      ctx.fillStyle = scatter;
      ctx.fillRect(0, -38, length, 76);
      ctx.fillStyle = "#fff9";
      ctx.fillRect(0, -0.85, length, 1.7);
      for (let i = 0; i < 12; i++) {
        const x = (time * 0.35 + i * 0.382) % 1;
        ctx.fillStyle = tint + "ce";
        ctx.fillRect(length * x, Math.sin(time * 3 + i * 10) * 5, 1.7, 1.3);
      }
      ctx.restore();
    }
    for (let i = 0; i < 90; i++) {
      const x = ((i * 0.618 + time * 0.004) % 1) * cw;
      const y = ((i * 0.271 + 0.024 * Math.sin(time * 0.45 + i) + 1) % 1) * ch;
      ctx.globalAlpha = 0.27 + 0.2 * Math.sin(time * 1.4 + i * 3);
      ctx.fillStyle = i % 2 ? "#d3edff" : "#ffcf85";
      ctx.fillRect(x, y, 1 + (i % 3) * 0.38, 1 + (i % 3) * 0.38);
    }
    ctx.restore();
  }

  function reflectionGuide() {
    for (const b of trace.bounces) {
      if (!b.angleDeg) continue;
      const p = cellCenter(b.c, b.r);
      const incoming = DIRS[(b.inDir + 2) % 4],
        outgoing = DIRS[b.outDir];
      const normal = Math.atan2(incoming.dr + outgoing.dr, incoming.dc + outgoing.dc);
      const radius = cellSize * 0.52;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(normal);
      ctx.strokeStyle = "#ffe4a8bc";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(radius * 1.5, 0);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(0, 0, radius, side * 0.05, side * 0.74, side < 0);
        ctx.stroke();
      }
      ctx.restore();
    }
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
    const r = cellSize * 0.47;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(prismAngle);
    const active = hoverMirror === currentLevel().mirrors.length;
    ctx.fillStyle = active ? "#f7d99738" : "#1c2c454d";
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = active ? "#fff8d4" : "#ffde9e";
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 30; i++) {
      ctx.rotate(Math.PI / 15);
      ctx.fillStyle = i % 10 ? "#f7d997aa" : "#fff1c6";
      ctx.fillRect(-0.65, r, 1.3, i % 10 ? 2.5 : 5);
    }
    ctx.rotate(-Math.PI / 2);
    for (const color of ["#ff6280", "#97ffe5", "#739fff"]) {
      const glass = ctx.createLinearGradient(0, 0, r * 0.25, r * 0.43);
      glass.addColorStop(0, "#ffffff");
      glass.addColorStop(0.36, color);
      glass.addColorStop(0.71, isHit ? color + "a6" : "#63768b");
      glass.addColorStop(1, "#e8fbff");
      ctx.fillStyle = glass;
      ctx.strokeStyle = "#ffffffe0";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r * 0.95, 0);
      ctx.lineTo(-r * 0.475, r * 0.823);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r * 0.95, 0);
      ctx.lineTo(r * 0.2375, r * 0.4115);
      ctx.fillStyle = "#fff5";
      ctx.fill();
      ctx.rotate((2 * Math.PI) / 3);
    }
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
    ctx.strokeStyle = isHover ? "#ffe196" : isHit ? "rgba(255, 214, 122, 0.78)" : "rgba(216, 179, 106, 0.44)";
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

    for (let i = 0; i < 32; i++) {
      ctx.rotate(Math.PI / 16);
      ctx.fillStyle = i % 4 ? "#efd79a7a" : "#ffe997";
      ctx.fillRect(r + 2, -0.6, i % 4 ? 2 : 5, 1.2);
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

  function drawLantern(l, index, time) {
    const p = cellCenter(l.c, l.r);
    const q = charge[index];
    const tone = colors[l.tint ?? "gold"];
    const r = Math.min(24, cellSize * 0.3);
    ctx.save();
    ctx.translate(p.x, p.y);
    const bloom = ctx.createRadialGradient(0, 0, 1, 0, 0, r * (2 + q + 2 * pulseWave));
    bloom.addColorStop(0, tone);
    bloom.addColorStop(0.45, tone + "55");
    bloom.addColorStop(1, tone + "00");
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.26 + 0.74 * q;
    ctx.fillStyle = bloom;
    ctx.fillRect(-5 * r, -5 * r, 10 * r, 10 * r);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
    ctx.strokeStyle = tone;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.31, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.31, -Math.PI / 2, Math.PI * (2 * q - 0.5));
    ctx.strokeStyle = "#fff6dd";
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.translate(0, Math.sin(time * 2 + index) * 1.5);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(-0.16 * r, 0.1 * r);
      for (const v of [a, a + Math.PI / 3]) ctx.lineTo(Math.sin(v) * r * 0.8, Math.cos(v) * r);
      ctx.closePath();
      ctx.fillStyle = i % 2 ? tone : "#eefaff";
      ctx.globalAlpha = 0.32 + q * 0.58;
      ctx.fill();
      ctx.strokeStyle = "#ffffffb8";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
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

    if (reducedMotion) time = 0;
    drawTableBackdrop();
    drawBeams(time);
    reflectionGuide();

    for (const pl of lv.pillars) drawPillar(pl);
    for (const sp of lv.splitters) {
      drawSplitter(sp, trace?.hitSplitters.has(`${sp.c},${sp.r}`), time);
    }
    lv.mirrors.forEach((m, idx) => {
      drawMirror(m, idx, trace?.hitMirrors.has(idx), time);
    });
    lv.lanterns.forEach((l, idx) => {
      drawLantern(l, idx, time);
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

    prismAngle += ((prismTurn * Math.PI * 2) / 3 - prismAngle) * (reducedMotion ? 1 : Math.min(1, dt * 16));
    charge.forEach((q, i) => {
      const target = trace.litLanterns.has(i) ? 1 : 0;
      charge[i] += (target - q) * (reducedMotion ? 1 : Math.min(1, dt * 5));
    });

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
