import { board } from "./board.js";

// ---- Exact C² Natural Cubic Spline Solver ----
// Given sorted knots [{x, y}, ...], computes segment polynomials S_i(t) = a + b*t + c*t^2 + d*t^3
export function buildNaturalSpline(knots) {
  const n = knots.length - 1;
  const h = new Array(n);
  for (let i = 0; i < n; i++) h[i] = knots[i + 1].x - knots[i].x;

  const alpha = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    alpha[i] = (3 / h[i]) * (knots[i + 1].y - knots[i].y) - (3 / h[i - 1]) * (knots[i].y - knots[i - 1].y);
  }

  const l = new Array(n + 1).fill(1);
  const mu = new Array(n + 1).fill(0);
  const z = new Array(n + 1).fill(0);
  for (let i = 1; i < n; i++) {
    l[i] = 2 * (knots[i + 1].x - knots[i - 1].x) - h[i - 1] * mu[i - 1];
    mu[i] = h[i] / l[i];
    z[i] = (alpha[i] - h[i - 1] * z[i - 1]) / l[i];
  }

  const c = new Array(n + 1).fill(0);
  const b = new Array(n).fill(0);
  const d = new Array(n).fill(0);
  for (let j = n - 1; j >= 0; j--) {
    c[j] = z[j] - mu[j] * c[j + 1];
    b[j] = (knots[j + 1].y - knots[j].y) / h[j] - (h[j] * (c[j + 1] + 2 * c[j])) / 3;
    d[j] = (c[j + 1] - c[j]) / (3 * h[j]);
  }

  const segs = [];
  for (let i = 0; i < n; i++) {
    segs.push({ x0: knots[i].x, x1: knots[i + 1].x, a: knots[i].y, b: b[i], c: c[i], d: d[i] });
  }

  function evalAt(x) {
    let seg = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i++) {
      if (x <= segs[i].x1 || i === segs.length - 1) {
        seg = segs[i];
        break;
      }
    }
    const t = Math.max(0, Math.min(seg.x1 - seg.x0, x - seg.x0));
    const y = seg.a + seg.b * t + seg.c * t * t + seg.d * t * t * t;
    const dy = seg.b + 2 * seg.c * t + 3 * seg.d * t * t;
    const d2y = 2 * seg.c + 6 * seg.d * t;
    return { y, dy, d2y };
  }

  return { segs, evalAt };
}

export function ridgeHeight(level, x) {
  let h = level.ridgeBase;
  for (const pk of level.ridgePeaks) {
    const z = (x - pk.x) / pk.sig;
    h += pk.amp * Math.exp(-z * z);
  }
  return h;
}

// 3 Mathematically Verified Calculus Levels
export const GLIDER_LEVELS = [
  {
    id: 0,
    numeral: "I",
    titleEn: "I · Tangent Launch",
    titlePt: "I · Decolagem Tangente",
    start: { x: 0.07, y: 0.32 },
    end: { x: 0.93, y: 0.72 },
    anchors: [
      { x: 0.36, startY: 0.28 },
      { x: 0.65, startY: 0.34 },
    ],
    rings: [
      { x: 0.26, y: 0.44, tol: 0.068 },
      { x: 0.5, y: 0.61, tol: 0.068 },
      { x: 0.74, y: 0.69, tol: 0.068 },
    ],
    ridgeBase: 0.14,
    ridgePeaks: [
      { x: 0.5, amp: 0.3, sig: 0.11 },
      { x: 0.8, amp: 0.16, sig: 0.1 },
    ],
    hintEn: "Raise both anchors so the positive slope f'(x) > 0 clears the ridge and threads all 3 rings.",
    hintPt: "Eleve os pontos para que a inclinação f'(x) > 0 supere a montanha e atravesse os 3 anéis.",
  },
  {
    id: 1,
    numeral: "II",
    titleEn: "II · Critical Peak",
    titlePt: "II · Pico Crítico",
    start: { x: 0.07, y: 0.28 },
    end: { x: 0.93, y: 0.36 },
    anchors: [
      { x: 0.29, startY: 0.34 },
      { x: 0.5, startY: 0.42 },
      { x: 0.71, startY: 0.36 },
    ],
    rings: [
      { x: 0.29, y: 0.58, tol: 0.068 },
      { x: 0.5, y: 0.76, tol: 0.068, critical: true },
      { x: 0.71, y: 0.58, tol: 0.068 },
    ],
    ridgeBase: 0.13,
    ridgePeaks: [
      { x: 0.5, amp: 0.44, sig: 0.085 },
      { x: 0.2, amp: 0.12, sig: 0.08 },
    ],
    hintEn: "Raise the crest so the flat tangent f′(x) ≈ 0 passes cleanly through the summit ring.",
    hintPt: "Eleve a crista para que a tangente horizontal f′(x) ≈ 0 passe pelo anel do cume.",
  },
  {
    id: 2,
    numeral: "III",
    titleEn: "III · Inflection Canyon",
    titlePt: "III · Cânion de Inflexão",
    start: { x: 0.07, y: 0.68 },
    end: { x: 0.93, y: 0.76 },
    anchors: [
      { x: 0.29, startY: 0.58 },
      { x: 0.5, startY: 0.48 },
      { x: 0.71, startY: 0.46 },
    ],
    rings: [
      { x: 0.29, y: 0.34, tol: 0.068 },
      { x: 0.46, y: 0.45, tol: 0.068 },
      { x: 0.62, y: 0.66, tol: 0.068 },
      { x: 0.77, y: 0.77, tol: 0.068 },
    ],
    ridgeBase: 0.12,
    ridgePeaks: [
      { x: 0.16, amp: 0.16, sig: 0.08 },
      { x: 0.66, amp: 0.38, sig: 0.09 },
    ],
    hintEn: "Sculpt an S-curve: dip into the valley, then inflect upward over the canyon peak.",
    hintPt: "Molde uma curva em S: mergulhe no vale e faça a inflexão subindo sobre o pico do cânion.",
  },
];

// Pure evaluation helper (used both live and in Node verification!)
export function evaluateGliderCurve(level, anchorYs) {
  const knots = [level.start, ...level.anchors.map((a, i) => ({ x: a.x, y: anchorYs[i] })), level.end];
  const spline = buildNaturalSpline(knots);

  const ringHits = level.rings.map((r) => {
    const ev = spline.evalAt(r.x);
    // Allow small pointer errors when aiming for a horizontal tangent.
    return Math.abs(ev.y - r.y) <= r.tol && (!r.critical || Math.abs(ev.dy) <= 0.08);
  });

  // Sample ridge clearance & critical points along domain
  const samples = 96;
  const clearance = 0.025;
  let clippedAt = null;
  const criticalXs = [];
  let prevDy = null;
  let prevX = null;

  for (let i = 0; i <= samples; i++) {
    const x = level.start.x + (level.end.x - level.start.x) * (i / samples);
    const ev = spline.evalAt(x);
    const rh = ridgeHeight(level, x);
    if (clippedAt === null && ev.y < rh + clearance) {
      clippedAt = { x, y: ev.y };
    }
    if (prevDy !== null && prevDy * ev.dy <= 0 && Math.abs(ev.dy - prevDy) > 1e-5) {
      const frac = Math.abs(prevDy) / (Math.abs(prevDy) + Math.abs(ev.dy));
      criticalXs.push(prevX + (x - prevX) * frac);
    }
    prevDy = ev.dy;
    prevX = x;
  }

  const allRingsHit = ringHits.every(Boolean);
  const clearOfRidge = clippedAt === null;

  return {
    knots,
    spline,
    ringHits,
    hitCount: ringHits.filter(Boolean).length,
    allRingsHit,
    clearOfRidge,
    clippedAt,
    criticalXs,
    canSucceed: allRingsHit && clearOfRidge,
  };
}

// ---- Wind-Chime & Paper-Flutter WebAudio Engine ----
function createGliderAudio() {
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

  function playChime(freq, when, dur = 0.42, vol = 0.062) {
    const ac = ensure();
    if (!ac) return;
    const t = when ?? ac.currentTime;
    const osc = ac.createOscillator();
    const osc2 = ac.createOscillator();
    const gain = ac.createGain();
    const g2 = ac.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, t);
    osc2.type = "triangle";
    osc2.frequency.setValueAtTime(freq * 2, t);

    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0006, t + dur);

    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.linearRampToValueAtTime(vol * 0.16, t + 0.008);
    g2.gain.exponentialRampToValueAtTime(0.0005, t + dur * 0.5);

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ac.destination);

    osc.start(t);
    osc2.start(t);
    osc.stop(t + dur + 0.02);
    osc2.stop(t + dur * 0.52 + 0.02);
  }

  const RING_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0];

  return {
    get muted() {
      return muted;
    },
    setMuted(v) {
      muted = !!v;
    },
    playLock() {
      const ac = ensure();
      if (!ac) return;
      playChime(659.25, ac.currentTime, 0.18, 0.036);
    },
    playLaunch() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      playChime(392.0, now, 0.28, 0.045);
      playChime(523.25, now + 0.06, 0.34, 0.048);
    },
    playRing(i) {
      const ac = ensure();
      if (!ac) return;
      playChime(RING_NOTES[i % RING_NOTES.length], ac.currentTime, 0.45, 0.068);
    },
    playMiss() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      playChime(293.66, now, 0.22, 0.05);
      playChime(246.94, now + 0.09, 0.3, 0.045);
    },
    playLand() {
      const ac = ensure();
      if (!ac) return;
      const now = ac.currentTime;
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        playChime(f, now + i * 0.075, 0.65, 0.064);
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
        rings: "Anéis",
        launch: "Voar",
        flying: "Voando…",
        reset: "Limpar",
        mute: "Silenciar",
        unmute: "Ativar som",
        hint: "Arraste os pontos brilhantes na curva f(x) para atravessar os anéis e toque em Voar.",
        solvedTitle: "SANTUÁRIO ALCANÇADO ★",
        solvedSub: (n) => `Você passou pelos ${n} anéis.`,
        next: "Próximo pico →",
        replay: "Voar de novo ↻",
        clipMsg: "O tsuru tocou a montanha! Eleve a curva acima da crista.",
        anchorLabel: (i) => `Ponto de controle ${i + 1}`,
      }
    : {
        rings: "Rings",
        launch: "Launch",
        flying: "Gliding…",
        reset: "Reset",
        mute: "Mute",
        unmute: "Unmute",
        hint: "Drag the glowing anchors to sculpt f(x) through every wind-ring, then tap Launch.",
        solvedTitle: "PEAK SANCTUARY REACHED ★",
        solvedSub: (n) => `Your curve cleared all ${n} rings.`,
        next: "Next Peak →",
        replay: "Glide Again ↻",
        clipMsg: "Clipped the mountain ridge! Raise the anchor above the silhouette.",
        anchorLabel: (i) => `Curve control anchor ${i + 1}`,
      };

  const base = assetBase.endsWith("/") ? assetBase : `${assetBase}/`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  const root = board(
    container,
    "gl",
    GLIDER_LEVELS,
    pt,
    T,
    `<span data-el="slope-pill">f′(x) = <b data-el="slope-val"></b></span>
    <span data-el="ring-pill">${T.rings} <b data-el="ring-val"></b></span>
    <button type="button" data-action="launch"><span data-el="launch-label"></span> ↗</button>`,
    `<span>${T.hint}</span><div class="game-spark">f′(x)<canvas data-el="spark-canvas"></canvas></div>`
  );
  const stageEl = root.querySelector('[data-el="stage"]');
  const canvas = root.querySelector('[data-el="main-canvas"]');
  const ctx = canvas.getContext("2d");
  const sparkCanvas = root.querySelector('[data-el="spark-canvas"]');
  const sCtx = sparkCanvas.getContext("2d");
  const handlesEl = root.querySelector('[data-el="handles"]');
  const titleEl = root.querySelector('[data-el="title"]');
  const slopePillEl = root.querySelector('[data-el="slope-pill"]');
  const slopeValEl = root.querySelector('[data-el="slope-val"]');
  const ringPillEl = root.querySelector('[data-el="ring-pill"]');
  const ringValEl = root.querySelector('[data-el="ring-val"]');
  const launchBtn = root.querySelector('[data-action="launch"]');
  const launchLabelEl = root.querySelector('[data-el="launch-label"]');
  const resetBtn = root.querySelector('[data-action="reset"]');
  const muteBtn = root.querySelector('[data-action="mute"]');
  const volOnIcon = root.querySelector('[data-el="vol-on"]');
  const volOffIcon = root.querySelector('[data-el="vol-off"]');
  const toastEl = root.querySelector('[data-el="toast"]');
  const victoryEl = root.querySelector('[data-el="victory"]');
  const vicSubEl = root.querySelector('[data-el="vic-sub"]');
  const nextBtn = root.querySelector('[data-action="next"]');
  const dotBtns = [...root.querySelectorAll("[data-lv]")];

  const audio = createGliderAudio();

  // ---- Load Twilight Mountain Sky Backdrop ----
  const skyImg = new Image();
  let skyReady = false;
  skyImg.onload = () => {
    skyReady = true;
    renderFrame(performance.now() * 0.001);
  };
  skyImg.src = `${base}glider-sky.webp`;

  // ---- Layout Metrics ----
  let cw = 840;
  let ch = 494;
  let dpr = 1;
  let padX = 28;
  let padTop = 26;
  let padBot = 24;

  function toScreen(mx, my) {
    const w = cw - padX * 2;
    const h = ch - padTop - padBot;
    return {
      x: padX + mx * w,
      y: padTop + (1 - my) * h,
    };
  }

  function screenYToMath(sy) {
    const h = Math.max(80, ch - padTop - padBot);
    return Math.max(0.16, Math.min(0.88, 1 - (sy - padTop) / h));
  }

  // ---- Game State ----
  let levelIdx = 0;
  const solvedLevels = new Set();
  let anchorYs = [];
  let activeAnchor = 0;
  let draggingIdx = -1;
  let hasInteracted = false;
  let evalState = null;
  let prevHitCount = 0;

  // Flight state
  let flight = null; // { t, duration, stopX, trail, collectedRings: Set, outcome: 'win'|'clip'|'miss' }
  let solved = false;
  let toastTimer = 0;
  let bank = 0,
    bankSpeed = 0,
    combo = 0;
  const layers = [];
  // Fixed scenery is painted at display resolution only when the field resizes.
  function buildRange(layer) {
    const ridge = document.createElement("canvas");
    ridge.width = Math.ceil(cw * 1.3 * dpr);
    ridge.height = Math.ceil(ch * dpr);
    const g = ridge.getContext("2d");
    g.scale(dpr, dpr);
    const width = cw * 1.3;
    const high = layer === 0 ? 0.53 : 0.68;
    const points = Array.from({ length: 161 }, (_, i) => {
      const x = i / 160;
      const height =
        high +
        0.076 * Math.sin(x * 17 + layer * 3) +
        0.047 * Math.sin(x * 34.2) +
        0.024 * Math.sin(x * 87 + layer) +
        0.012 * Math.sin(i * 7.67);
      return [x * width, ch * height];
    });
    g.beginPath();
    g.moveTo(0, ch);
    for (const [x, y] of points) g.lineTo(x, y);
    g.lineTo(width, ch);
    g.closePath();
    const wash = g.createLinearGradient(0, ch * 0.34, 0, ch);
    wash.addColorStop(0, layer ? "#424968" : "#777a93");
    wash.addColorStop(0.52, layer ? "#343b59" : "#ab8991");
    wash.addColorStop(1, "#1b243b");
    g.fillStyle = wash;
    g.fill();
    g.save();
    g.clip();
    for (let i = 0; i < points.length - 1; i++) {
      const [x, y] = points[i],
        [x2, y2] = points[i + 1];
      g.fillStyle = y2 > y ? "#ffe5c02a" : "#18274221";
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x2, y2);
      g.lineTo(x - 20, y + 45 + 23 * Math.sin(i));
      g.lineTo(x - 36, y + 88);
      g.fill();
    }
    g.restore();
    if (layer) {
      g.fillStyle = "#39415b";
      for (let i = 0; i < 320; i++) {
        const [x, y] = points[Math.floor(i / 2)];
        const tree = 5 + Math.cos(i * 11) * 4;
        g.beginPath();
        g.moveTo(x - 2, y + 8);
        g.lineTo(x, y - tree);
        g.lineTo(x + 3, y + 8);
        g.fill();
      }
    }
    return ridge;
  }
  let motes = [];
  let ringBursts = [];
  let handleBtns = [];

  // Twilight wind
  const windWisps = Array.from({ length: 7 }, (_, i) => ({
    nx: ((i * 197) % 1000) / 1000,
    ny: 0.14 + ((i * 131) % 620) / 1000,
    len: 36 + (i % 3) * 18,
    spd: 0.035 + (i % 4) * 0.012,
    alpha: 0.08 + (i % 3) * 0.04,
  }));

  function currentLevel() {
    return GLIDER_LEVELS[levelIdx];
  }

  function showToast(msg, dur = 3.8) {
    toastEl.textContent = msg;
    toastEl.dataset.visible = "true";
    toastTimer = dur;
  }

  function hideToast() {
    toastEl.dataset.visible = "false";
    toastTimer = 0;
  }

  function spawnMotes(x, y, color = "#ffe4a8", count = 12) {
    if (reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 22 + Math.random() * 54;
      motes.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 10,
        r: 1.6 + Math.random() * 2.1,
        color,
        life: 0.5 + Math.random() * 0.35,
        maxLife: 0.85,
      });
    }
  }

  function spawnRingBurst(x, y, color = "rgba(111, 227, 207, 0.85)") {
    if (reducedMotion) return;
    ringBursts.push({ x, y, r: 10, maxR: 44, color, life: 0.56, maxLife: 0.56 });
  }

  function updateDots() {
    dotBtns.forEach((btn) => {
      const idx = Number(btn.dataset.lv);
      btn.dataset.active = String(idx === levelIdx);
      btn.setAttribute("aria-pressed", btn.dataset.active);
      btn.dataset.solved = String(solvedLevels.has(idx));
    });
  }

  function syncHandlePositions() {
    const lv = currentLevel();
    handleBtns.forEach((btn, i) => {
      const p = toScreen(lv.anchors[i].x, anchorYs[i]);
      btn.style.left = `${p.x}px`;
      btn.style.top = `${p.y}px`;
      btn.setAttribute("aria-valuenow", anchorYs[i].toFixed(2));
    });
  }

  function rebuildHandles() {
    const lv = currentLevel();
    handlesEl.innerHTML = "";
    handleBtns = lv.anchors.map((a, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gm-gl-handle";
      btn.setAttribute("role", "slider");
      btn.setAttribute("aria-orientation", "vertical");
      btn.setAttribute("aria-label", T.anchorLabel(i));
      btn.setAttribute("aria-valuemin", "0.16");
      btn.setAttribute("aria-valuemax", "0.88");
      btn.setAttribute("aria-valuenow", anchorYs[i].toFixed(2));

      btn.addEventListener("pointerdown", (ev) => {
        if (flight) return;
        ev.preventDefault();
        ev.stopPropagation();
        btn.setPointerCapture?.(ev.pointerId);
        draggingIdx = i;
        activeAnchor = i;
        hasInteracted = true;
        solved = false;
        victoryEl.dataset.visible = "false";
        hideToast();
        updateFromPointer(ev.clientY);
      });

      btn.addEventListener("pointermove", (ev) => {
        if (draggingIdx !== i) return;
        ev.preventDefault();
        updateFromPointer(ev.clientY);
      });

      const endDrag = () => {
        if (draggingIdx === i) draggingIdx = -1;
      };
      btn.addEventListener("pointerup", endDrag);
      btn.addEventListener("pointercancel", endDrag);

      btn.addEventListener("keydown", (ev) => {
        if (flight) return;
        if (ev.key === "ArrowUp" || ev.key === "ArrowRight") {
          ev.preventDefault();
          activeAnchor = i;
          hasInteracted = true;
          anchorYs[i] = Math.min(0.88, anchorYs[i] + 0.03);
          recomputeCurve(true);
        } else if (ev.key === "ArrowDown" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          activeAnchor = i;
          hasInteracted = true;
          anchorYs[i] = Math.max(0.16, anchorYs[i] - 0.03);
          recomputeCurve(true);
        }
      });

      handlesEl.appendChild(btn);
      return btn;
    });
    syncHandlePositions();
  }

  function updateFromPointer(clientY) {
    if (draggingIdx < 0) return;
    const rect = canvas.getBoundingClientRect();
    const sy = clientY - rect.top;
    anchorYs[draggingIdx] = screenYToMath(sy);
    recomputeCurve(true);
  }

  function updateSlopeReadout(dy) {
    const sign = dy >= 0 ? "+" : "−";
    slopeValEl.textContent = `${sign}${Math.abs(dy).toFixed(2)}`;
    slopePillEl.dataset.state = Math.abs(dy) < 0.08 ? "crit" : "";
  }

  function recomputeCurve(playLockSound = false) {
    const lv = currentLevel();
    evalState = evaluateGliderCurve(lv, anchorYs);

    if (playLockSound) {
      solved = false;
      hideToast();
      victoryEl.dataset.visible = "false";
    }
    if (playLockSound && evalState.hitCount > prevHitCount) {
      audio.playLock();
    }
    prevHitCount = evalState.hitCount;

    const focusX = lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    const evFocus = evalState.spline.evalAt(focusX);
    updateSlopeReadout(evFocus.dy);

    ringValEl.textContent = `${evalState.hitCount}/${lv.rings.length}`;
    ringPillEl.dataset.state = evalState.canSucceed ? "ready" : "";
    launchBtn.dataset.ready = String(evalState.canSucceed);

    syncHandlePositions();
    renderSparkline(null);
    renderFrame(performance.now() * 0.001);
  }

  function loadLevel(idx) {
    levelIdx = ((idx % GLIDER_LEVELS.length) + GLIDER_LEVELS.length) % GLIDER_LEVELS.length;
    const lv = currentLevel();
    anchorYs = lv.anchors.map((a) => a.startY);
    activeAnchor = Math.floor(lv.anchors.length / 2);
    draggingIdx = -1;
    flight = null;
    combo = bank = bankSpeed = 0;
    solved = false;
    motes = [];
    ringBursts = [];
    prevHitCount = 0;
    titleEl.textContent = (pt ? lv.titlePt : lv.titleEn).split(" · ").at(-1);
    launchLabelEl.textContent = T.launch;
    launchBtn.disabled = false;
    victoryEl.dataset.visible = "false";
    hideToast();
    updateDots();
    rebuildHandles();
    recomputeCurve(false);
  }

  function launchGlider() {
    if (flight) return;
    const lv = currentLevel();
    hideToast();
    victoryEl.dataset.visible = "false";
    solved = false;

    const outcome = !evalState.clearOfRidge ? "clip" : evalState.allRingsHit ? "win" : "miss";
    const stopX = outcome === "clip" ? evalState.clippedAt.x : lv.end.x;
    const fracSpan = (stopX - lv.start.x) / (lv.end.x - lv.start.x);
    const duration = reducedMotion ? 0.35 : Math.max(0.7, 3.1 * fracSpan);

    combo = bankSpeed = 0;
    bank = Math.atan2(-evalState.spline.evalAt(lv.start.x).dy * (ch - padTop - padBot), cw - padX * 2);
    flight = {
      t: 0,
      duration,
      stopX,
      trail: [],
      collectedRings: new Set(),
      outcome,
    };
    launchBtn.disabled = true;
    launchLabelEl.textContent = T.flying;
    audio.playLaunch();
  }

  function finishFlight() {
    const lv = currentLevel();
    const outcome = flight.outcome;
    flight = null;
    launchBtn.disabled = false;
    launchLabelEl.textContent = T.launch;

    if (outcome === "win") {
      solved = true;
      solvedLevels.add(levelIdx);
      updateDots();
      const endPt = toScreen(lv.end.x, lv.end.y);
      spawnMotes(endPt.x, endPt.y, "#6fe3cf", 22);
      vicSubEl.textContent = T.solvedSub(lv.rings.length);
      nextBtn.textContent = levelIdx < GLIDER_LEVELS.length - 1 ? T.next : T.replay;
      victoryEl.dataset.visible = "true";
      audio.playLand();
    } else if (outcome === "clip") {
      const cp = toScreen(evalState.clippedAt.x, evalState.clippedAt.y);
      spawnMotes(cp.x, cp.y, "#f07b6b", 14);
      audio.playMiss();
      showToast(T.clipMsg, 4.0);
    } else {
      audio.playMiss();
      showToast(pt ? lv.hintPt : lv.hintEn, 4.4);
    }

    const focusX = lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    updateSlopeReadout(evalState.spline.evalAt(focusX).dy);
    renderSparkline(null);
  }

  function resizeCanvas() {
    const rect = { width: stageEl.clientWidth, height: stageEl.clientHeight };
    if (!rect.width || !rect.height) return;
    cw = rect.width;
    ch = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    padX = cw < 520 ? 18 : 30;
    padTop = cw < 520 ? 26 : 28;
    padBot = cw < 520 ? 22 : 24;

    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);

    layers[0] = buildRange(0);
    layers[1] = buildRange(1);
    const sRect = sparkCanvas.getBoundingClientRect();
    if (sRect.width && sRect.height) {
      sparkCanvas.width = Math.round(sRect.width * dpr);
      sparkCanvas.height = Math.round(sRect.height * dpr);
    }

    syncHandlePositions();
    renderSparkline(null);
    renderFrame(performance.now() * 0.001);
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

  // Mouse-only fallback drag directly on canvas near an anchor (touch uses handles to preserve page scroll!)
  function onCanvasPointerDown(ev) {
    if (ev.pointerType === "touch" || flight) return;
    const rect = canvas.getBoundingClientRect();
    const px = ev.clientX - rect.left;
    const py = ev.clientY - rect.top;
    const lv = currentLevel();
    let best = -1;
    let bestD = 32;
    for (let i = 0; i < lv.anchors.length; i++) {
      const p = toScreen(lv.anchors[i].x, anchorYs[i]);
      const d = Math.hypot(px - p.x, py - p.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best >= 0) {
      draggingIdx = best;
      activeAnchor = best;
      hasInteracted = true;
      canvas.setPointerCapture?.(ev.pointerId);
      updateFromPointer(ev.clientY);
    }
  }

  function onCanvasPointerMove(ev) {
    if (draggingIdx >= 0 && ev.pointerType !== "touch") {
      updateFromPointer(ev.clientY);
    }
  }

  function onCanvasPointerUp() {
    draggingIdx = -1;
  }

  const onLaunchClick = () => launchGlider();
  const onResetClick = () => loadLevel(levelIdx);
  const onMuteClick = () => toggleMute();
  const onNextClick = () => loadLevel(levelIdx + 1);
  const dotListeners = dotBtns.map((btn) => {
    const fn = () => loadLevel(Number(btn.dataset.lv));
    btn.addEventListener("click", fn);
    return { btn, fn };
  });

  canvas.addEventListener("pointerdown", onCanvasPointerDown);
  canvas.addEventListener("pointermove", onCanvasPointerMove);
  canvas.addEventListener("pointerup", onCanvasPointerUp);
  canvas.addEventListener("pointercancel", onCanvasPointerUp);
  launchBtn.addEventListener("click", onLaunchClick);
  resetBtn.addEventListener("click", onResetClick);
  muteBtn.addEventListener("click", onMuteClick);
  nextBtn.addEventListener("click", onNextClick);

  // ---- Drawing Routines ----
  function drawSkyBackdrop(time, pan) {
    if (skyReady) {
      drawCover(ctx, skyImg, cw, ch);
      // Subtle upper indigo veil for crisp cream curve legibility
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, "rgba(13, 19, 34, 0.24)");
      g.addColorStop(0.55, "rgba(16, 22, 36, 0.06)");
      g.addColorStop(1, "rgba(12, 17, 29, 0.28)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    } else {
      const g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, "#15233a");
      g.addColorStop(0.65, "#4d677b");
      g.addColorStop(1, "#d9a37b");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, cw, ch);
    }

    ctx.save();
    const mx = cw * 0.19 - pan * 6,
      my = ch * 0.18;
    const light = ctx.createRadialGradient(mx, my, 3, mx, my, 75);
    light.addColorStop(0, "#ffdfac88");
    light.addColorStop(1, "#ffdfaa00");
    ctx.fillStyle = light;
    ctx.fillRect(mx - 75, my - 75, 150, 150);
    ctx.fillStyle = "#fff3d6";
    ctx.beginPath();
    ctx.arc(mx, my, cw < 500 ? 11 : 16, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 96; i++) {
      const x = (i * 83.33) % cw;
      const y = (i * 33.49) % (ch * 0.42);
      ctx.globalAlpha = 0.46 + 0.35 * Math.cos(i + time * 2.25);
      ctx.fillRect(x, y, 1 + (i % 3) * 0.25, 1 + (i % 3) * 0.25);
      if (i % 16 === 0) {
        ctx.fillRect(x - 2, y, 6, 1);
        ctx.fillRect(x, y - 2, 1, 6);
      }
    }
    ctx.globalAlpha = 1;
    layers.forEach((range, i) => {
      ctx.drawImage(range, -cw * (0.12 + pan * (i + 0.5) * 0.054) + Math.sin(time * 0.15 + i) * 3, 0, cw * 1.3, ch);
      const mistY = ch * (0.59 + 0.15 * i);
      const fog = ctx.createLinearGradient(0, mistY - 40, 0, mistY + 32);
      fog.addColorStop(0, "#ffe1ca00");
      fog.addColorStop(0.55, "#ffd2ad38");
      fog.addColorStop(1, "#f0c1a000");
      ctx.fillStyle = fog;
      ctx.fillRect(0, mistY - 40, cw, 72);
      for (let n = 0; n < 4; n++) {
        const dx = ((time * (4 + i * 3) + n * cw * 0.42) % (cw + 180)) - 90;
        const dy = mistY + 14 * Math.sin(n * 9 + time * 0.4);
        ctx.beginPath();
        ctx.ellipse(dx, dy, 80, 6, 0, 0, Math.PI * 2);
        ctx.fillStyle = "#fff9f00d";
        ctx.fill();
      }
    });
    if (!reducedMotion) {
      for (const w of windWisps) {
        const wx = w.nx * cw;
        const wy = w.ny * ch;
        const grad = ctx.createLinearGradient(wx - w.len, wy, wx, wy);
        grad.addColorStop(0, "rgba(255, 244, 226, 0)");
        grad.addColorStop(0.5, `rgba(255, 244, 226, ${w.alpha})`);
        grad.addColorStop(1, "rgba(255, 244, 226, 0)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(wx - w.len, wy);
        ctx.quadraticCurveTo(wx - w.len * 0.5, wy - 3, wx, wy);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawMountainRidge() {
    const lv = currentLevel();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, ch);
    const steps = 72;
    for (let i = 0; i <= steps; i++) {
      const mx = i / steps;
      const my = ridgeHeight(lv, mx);
      const p = toScreen(mx, my);
      ctx.lineTo(p.x, p.y);
    }
    ctx.lineTo(cw, ch);
    ctx.closePath();

    const rg = ctx.createLinearGradient(0, ch * 0.35, 0, ch);
    rg.addColorStop(0, "rgba(24, 34, 54, 0.86)");
    rg.addColorStop(0.55, "rgba(17, 25, 42, 0.94)");
    rg.addColorStop(1, "rgba(12, 18, 30, 0.98)");
    ctx.fillStyle = rg;
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = "#0e1628ad";
    ctx.beginPath();
    for (let i = 0; i < 100; i++) {
      const x = (i * cw) / 100;
      const y = ch * (0.96 + 0.038 * Math.sin(i * 0.13));
      const height = 5 + 14 * (1 + Math.sin(i * 47)) * (0.7 + 0.3 * Math.cos(i * 0.5));
      ctx.moveTo(x - 6, ch);
      ctx.lineTo(x, y - height);
      ctx.lineTo(x + 6, ch);
    }
    ctx.fill();
    ctx.restore();
    // Subtle moonlit apricot-cream rim highlight on the ridge silhouette
    ctx.strokeStyle = evalState?.clearOfRidge ? "rgba(242, 194, 148, 0.38)" : "rgba(240, 123, 107, 0.65)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const mx = i / steps;
      const my = ridgeHeight(lv, mx);
      const p = toScreen(mx, my);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function crag(p, sign) {
    ctx.save();
    ctx.translate(p.x, p.y + 8);
    ctx.scale(sign, 1);
    const h = ch - p.y;
    const face = (color, points) => {
      ctx.beginPath();
      for (const [x, y] of points) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    face("#111a30", [
      [-110, 6],
      [-55, -3],
      [-19, 1],
      [13, 0],
      [10, 17],
      [3, 21],
      [6, 46],
      [-1, 50],
      [8, h * 0.68],
      [17, h],
      [-110, h],
    ]);
    face("#243451", [
      [-24, 0],
      [13, 0],
      [9, 16],
      [-6, 22],
      [-15, h * 0.7],
    ]);
    face("#192841", [
      [-6, 22],
      [3, 21],
      [6, 46],
      [-1, 50],
      [8, h * 0.68],
      [-14, h],
    ]);
    face("#384564", [
      [13, 0],
      [9, 16],
      [-2, 18],
      [2, 2],
    ]);
    face("#c1a296", [
      [-50, -2],
      [-20, -1],
      [14, -2],
      [12, 1],
      [-8, 3],
    ]);
    for (const [x, y] of [
      [-47, 40],
      [-37, 27],
      [-28, 16],
    ]) {
      for (let j = 0; j < 3; j++)
        face("#101d32", [
          [x, -y + j * y * 0.24],
          [x - y * 0.19, -y * 0.5 + j * y * 0.24],
          [x + y * 0.19, -y * 0.5 + j * y * 0.24],
        ]);
    }
    ctx.restore();
  }

  function drawLaunchAndSanctuary(time) {
    const lv = currentLevel();
    const startP = toScreen(lv.start.x, lv.start.y);
    const endP = toScreen(lv.end.x, lv.end.y);

    crag(startP, 1);
    crag(endP, -1);
    ctx.save();

    // Right Peak Sanctuary glowing shrine lantern
    const glowR = 26 + (reducedMotion ? 0 : Math.sin(time * 2.5) * 4);
    const sg = ctx.createRadialGradient(endP.x, endP.y - 4, 2, endP.x, endP.y - 4, glowR);
    sg.addColorStop(0, solved ? "rgba(111, 227, 207, 0.78)" : "rgba(255, 220, 152, 0.62)");
    sg.addColorStop(1, "rgba(255, 214, 140, 0)");
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(endP.x, endP.y - 4, glowR, 0, Math.PI * 2);
    ctx.fill();

    // Delicate torii gate silhouette
    ctx.strokeStyle = solved ? "#8cf0de" : "#f7cfa0";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(endP.x - 8, endP.y + 7);
    ctx.lineTo(endP.x - 8, endP.y - 12);
    ctx.moveTo(endP.x + 8, endP.y + 7);
    ctx.lineTo(endP.x + 8, endP.y - 12);
    ctx.moveTo(endP.x - 10, endP.y - 6);
    ctx.lineTo(endP.x + 10, endP.y - 6);
    ctx.moveTo(endP.x - 13, endP.y - 13);
    ctx.quadraticCurveTo(endP.x, endP.y - 10, endP.x + 13, endP.y - 13);
    ctx.stroke();

    ctx.restore();
  }

  function drawWindRings(time) {
    const lv = currentLevel();
    ctx.save();
    lv.rings.forEach((ring, i) => {
      const p = toScreen(ring.x, ring.y);
      const aligned = evalState.ringHits[i];
      const collected = flight?.collectedRings.has(i);
      const rOuter = (ch - padTop - padBot) * ring.tol;
      const pulse = reducedMotion ? 0 : Math.sin(time * 3 + i * 1.1) * 1.6;

      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = aligned ? "#62fbd6" : "#ffc161";
      for (let k = 0; k < 14; k++) {
        const a = time * (1.5 + i * 0.17) + k * 2.4;
        const dist = 1 + (k % 5) * 0.11;
        ctx.globalAlpha = (1 - k / 15) * 0.78;
        ctx.fillRect(p.x + Math.cos(a) * rOuter * 0.56 * dist, p.y + Math.sin(a) * rOuter * dist, 2, 2);
      }
      ctx.restore();
      {
        const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, rOuter * 1.9);
        g.addColorStop(0, aligned ? "rgba(111, 227, 207, 0.66)" : "rgba(255, 197, 96, 0.38)");
        g.addColorStop(1, "rgba(255, 218, 134, 0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, rOuter * 1.9, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vertical elliptical wind-ring (side-view brass hoop)
      ctx.strokeStyle = collected ? "#6fe3cf" : aligned ? "#9effdf" : "#ffda94";
      ctx.lineWidth = aligned || collected ? 2.6 : 1.9;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, rOuter * 0.48, rOuter + pulse * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Inner center bullseye dot
      ctx.fillStyle = collected ? "#aef7ea" : aligned ? "#fff4d2" : "rgba(242, 184, 128, 0.45)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // If this ring marks a Critical Peak (Level II), draw delicate f'(x)=0 horizontal hint ticks
      if (ring.critical) {
        ctx.strokeStyle = aligned ? "rgba(111, 227, 207, 0.85)" : "rgba(242, 184, 128, 0.45)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(p.x - 24, p.y - rOuter - 7);
        ctx.lineTo(p.x + 24, p.y - rOuter - 7);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = 'italic 600 11px "Times New Roman", Georgia, serif';
        ctx.textAlign = "center";
        ctx.fillStyle = aligned ? "#9cf2e2" : "rgba(247, 239, 226, 0.72)";
        ctx.fillText("f′(x) ≈ 0", p.x, p.y - rOuter - 12);
      }
    });
    ctx.restore();
  }

  function drawSplineAndTangent(time) {
    const lv = currentLevel();
    const steps = 96;
    const x0 = lv.start.x;
    const x1 = lv.end.x;

    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Soft glow under curve
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const mx = x0 + (x1 - x0) * (i / steps);
      const ev = evalState.spline.evalAt(mx);
      const p = toScreen(mx, ev.y);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = evalState.canSucceed ? "rgba(111, 227, 207, 0.25)" : "rgba(242, 184, 128, 0.20)";
    ctx.lineWidth = 9;
    ctx.stroke();

    if (!reducedMotion) {
      for (let i = 0; i < 16; i++) {
        const x = x0 + (x1 - x0) * ((i / 16 + time * 0.065) % 1);
        const p = toScreen(x, evalState.spline.evalAt(x).y);
        ctx.fillStyle = "#fffdec";
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Main sculpted curve f(x), coloring any ridge-clipping segment coral!
    for (let i = 0; i < steps; i++) {
      const mxA = x0 + (x1 - x0) * (i / steps);
      const mxB = x0 + (x1 - x0) * ((i + 1) / steps);
      const evA = evalState.spline.evalAt(mxA);
      const evB = evalState.spline.evalAt(mxB);
      const pA = toScreen(mxA, evA.y);
      const pB = toScreen(mxB, evB.y);
      const clip = evA.y < ridgeHeight(lv, mxA) + 0.025 || evB.y < ridgeHeight(lv, mxB) + 0.025;

      ctx.strokeStyle = clip ? "#f07b6b" : evalState.canSucceed ? "#9ef3e4" : "#f7e7cc";
      ctx.lineWidth = clip ? 3.0 : 2.6;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }

    // Highlight critical points (f′(x) ≈ 0) directly on curve
    for (const cx of evalState.criticalXs) {
      const ev = evalState.spline.evalAt(cx);
      const p = toScreen(cx, ev.y);
      ctx.fillStyle = "#6fe3cf";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Live Dashed Tangent Line at active anchor (or under gliding Tsuru)
    const tx = flight
      ? lv.start.x + (flight.stopX - lv.start.x) * (flight.t / flight.duration)
      : lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    const evT = evalState.spline.evalAt(tx);
    const pT = toScreen(tx, evT.y);
    const dxMath = cw < 520 ? 0.12 : 0.105;
    const pLeft = toScreen(tx - dxMath, evT.y - evT.dy * dxMath);
    const pRight = toScreen(tx + dxMath, evT.y + evT.dy * dxMath);
    const isZeroSlope = Math.abs(evT.dy) < 0.08;

    ctx.fillStyle = "#9aefe525";
    ctx.beginPath();
    ctx.moveTo(pT.x, pT.y);
    ctx.lineTo(pRight.x, pT.y);
    ctx.lineTo(pRight.x, pRight.y);
    ctx.fill();
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "#9aefe59c";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.strokeStyle = isZeroSlope ? "#6fe3cf" : "#ffe09c";
    ctx.lineWidth = 1.75;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(pLeft.x, pLeft.y);
    ctx.lineTo(pRight.x, pRight.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Forward tangent velocity arrowhead at right tip
    const tAng = Math.atan2(pRight.y - pLeft.y, pRight.x - pLeft.x);
    ctx.fillStyle = isZeroSlope ? "#6fe3cf" : "#ffe09a";
    ctx.beginPath();
    ctx.moveTo(pRight.x, pRight.y);
    ctx.lineTo(pRight.x - Math.cos(tAng - 0.45) * 7.5, pRight.y - Math.sin(tAng - 0.45) * 7.5);
    ctx.lineTo(pRight.x - Math.cos(tAng + 0.45) * 7.5, pRight.y - Math.sin(tAng + 0.45) * 7.5);
    ctx.closePath();
    ctx.fill();

    // Floating compact slope pill right beside the tangent line while dragging or idle
    if (!flight) {
      const sign = evT.dy >= 0 ? "+" : "−";
      const label = `f' = ${sign}${Math.abs(evT.dy).toFixed(2)}`;
      const lx = Math.max(54, Math.min(cw - 54, pT.x));
      const ly = Math.max(24, pT.y - 32);
      ctx.font = '600 11px "JetBrains Mono", ui-monospace, monospace';
      const tw = ctx.measureText(label).width + 14;
      ctx.fillStyle = "rgba(16, 22, 34, 0.86)";
      ctx.strokeStyle = isZeroSlope ? "rgba(111, 227, 207, 0.72)" : "rgba(242, 184, 128, 0.55)";
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(lx - tw * 0.5, ly - 10, tw, 20, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isZeroSlope ? "#8ef2e0" : "#ffebc4";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, lx, ly + 0.5);
    }

    if (flight) {
      ctx.restore();
      return;
    }
    // Draw glowing brass-and-cream draggable control anchors
    lv.anchors.forEach((a, i) => {
      const p = toScreen(a.x, anchorYs[i]);
      const isActive = i === draggingIdx || i === activeAnchor;
      const r = isActive ? 12 : 10.5;

      // Subtle vertical guide rail
      ctx.strokeStyle = isActive ? "rgba(255, 222, 160, 0.25)" : "rgba(255, 248, 232, 0.09)";
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      ctx.beginPath();
      ctx.moveTo(p.x, padTop + 10);
      ctx.lineTo(p.x, ch - padBot - 10);
      ctx.stroke();
      ctx.setLineDash([]);

      // Soft pulsing halo
      const pulse = reducedMotion ? 0 : Math.sin(time * 3.4 + i) * 2;
      ctx.fillStyle = isActive ? "rgba(255, 218, 138, 0.26)" : "rgba(242, 184, 128, 0.16)";
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 6 + pulse, 0, Math.PI * 2);
      ctx.fill();

      // Anchor brass ring + cream core
      ctx.fillStyle = "#192234";
      ctx.strokeStyle = isActive ? "#ffe3a2" : "#e6b478";
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#fff8eb";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2);
      ctx.fill();

      // Subtle up/down drag chevrons on frame 1 until player touches an anchor!
      if (!hasInteracted && !flight) {
        const bob = reducedMotion ? 0 : Math.sin(time * 4 + i) * 2.5;
        ctx.strokeStyle = "rgba(255, 236, 198, 0.85)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        // Up chevron
        ctx.moveTo(p.x - 4.5, p.y - r - 5 - bob);
        ctx.lineTo(p.x, p.y - r - 9.5 - bob);
        ctx.lineTo(p.x + 4.5, p.y - r - 5 - bob);
        // Down chevron
        ctx.moveTo(p.x - 4.5, p.y + r + 5 + bob);
        ctx.lineTo(p.x, p.y + r + 9.5 + bob);
        ctx.lineTo(p.x + 4.5, p.y + r + 5 + bob);
        ctx.stroke();
      }
    });

    ctx.restore();
  }

  // Crisp Folded Origami Tsuru (Etude signature teal, mint & warm paper white!)
  function drawOrigamiTsuru(x, y, angleRad, time, flying) {
    const flap = reducedMotion ? 0 : Math.sin(time * (flying ? 14 : 4)) * (flying ? 5.5 : 2.2);
    const sc = cw < 520 ? 1.08 : 1.52;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleRad);
    ctx.scale(sc, sc);

    // Subtle luminous wind halo around Tsuru
    const hg = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
    hg.addColorStop(0, "rgba(111, 227, 207, 0.34)");
    hg.addColorStop(1, "rgba(111, 227, 207, 0)");
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.fill();

    // Far wing (mint shaded)
    ctx.fillStyle = "#48c7b5";
    ctx.beginPath();
    ctx.moveTo(-2, -1);
    ctx.lineTo(-10, -14 + flap * 0.6);
    ctx.lineTo(5, -3);
    ctx.closePath();
    ctx.fill();

    // Tail feather (deep origami teal)
    ctx.fillStyle = "#229587";
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(-18, -8);
    ctx.lineTo(-11, 3);
    ctx.closePath();
    ctx.fill();

    // Main folded paper body (warm paper white)
    ctx.fillStyle = "#f8f4ea";
    ctx.strokeStyle = "rgba(26, 52, 56, 0.32)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-11, 3);
    ctx.lineTo(13, -1);
    ctx.lineTo(4, 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Neck & crisp beak
    ctx.fillStyle = "#6fe3cf";
    ctx.beginPath();
    ctx.moveTo(8, -1);
    ctx.lineTo(17, -12);
    ctx.lineTo(23, -6);
    ctx.lineTo(17, -8);
    ctx.lineTo(12, 1.5);
    ctx.closePath();
    ctx.fill();

    // Near wing (bright mint-white crease)
    ctx.fillStyle = "#dffaf3";
    ctx.beginPath();
    ctx.moveTo(-4, 1);
    ctx.lineTo(-12, -19 + flap);
    ctx.lineTo(7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#8bd6cd";
    ctx.beginPath();
    ctx.moveTo(-12, -19 + flap);
    ctx.lineTo(0, 1);
    ctx.lineTo(-5, 1);
    ctx.fill();
    ctx.fillStyle = "#4d9698";
    ctx.beginPath();
    ctx.moveTo(-11, 3);
    ctx.lineTo(5, 6);
    ctx.lineTo(1, 2);
    ctx.fill();

    ctx.restore();
  }

  function drawFlightAndTsuru(time) {
    const lv = currentLevel();
    const wScale = cw - padX * 2;
    const hScale = ch - padTop - padBot;

    if (flight) {
      // Wingtip ribbons
      if (flight.trail.length > 2) {
        ctx.save();
        ctx.lineCap = "round";
        for (const offset of [-4.5, 4.5]) {
          for (let i = 1; i < flight.trail.length; i++) {
            const frac = i / flight.trail.length;
            const a = flight.trail[i - 1];
            const b = flight.trail[i];
            const waveA = Math.sin(time * 9 + i * 0.45 + offset) * (1 - frac) * 3.2;
            const waveB = Math.sin(time * 9 + (i + 1) * 0.45 + offset) * (1 - frac) * 3.2;
            ctx.strokeStyle =
              offset < 0 ? `rgba(176, 246, 236, ${(frac * 0.62).toFixed(3)})` : `rgba(255, 236, 196, ${(frac * 0.56).toFixed(3)})`;
            ctx.lineWidth = 0.9 + frac * 2.1;
            ctx.beginPath();
            ctx.moveTo(a.x + a.nx * (offset + waveA), a.y + a.ny * (offset + waveA));
            ctx.lineTo(b.x + b.nx * (offset + waveB), b.y + b.ny * (offset + waveB));
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      const progress = Math.min(1, flight.t / flight.duration);
      const curX = lv.start.x + (flight.stopX - lv.start.x) * progress;
      const ev = evalState.spline.evalAt(curX);
      const p = toScreen(curX, ev.y);
      // Screen-space angle: note screen Y is inverted (-dy)
      drawOrigamiTsuru(p.x, p.y, bank, time, true);
      if (combo > 0) {
        ctx.save();
        ctx.font = '600 14px "JetBrains Mono", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#dcfff4";
        ctx.globalAlpha = Math.min(1, combo * 4);
        ctx.fillText("×" + flight.collectedRings.size, p.x, p.y - 35 - 14 * (1 - combo));
        ctx.restore();
      }
    } else {
      // Perched at launch cliff (or resting peacefully at Sanctuary if solved!)
      const mx = solved ? lv.end.x : lv.start.x;
      const ev = evalState.spline.evalAt(mx);
      const p = toScreen(mx, ev.y);
      const angle = solved ? 0 : Math.atan2(-ev.dy * hScale, wScale);
      drawOrigamiTsuru(p.x, p.y - 3, angle, time, false);
    }
  }

  function drawMotes() {
    if (ringBursts.length) {
      ctx.save();
      for (const b of ringBursts) {
        const f = Math.max(0, b.life / b.maxLife);
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = f * 0.85;
        ctx.lineWidth = 2.4 * f + 0.5;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.r * 0.52, b.r, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (!motes.length) return;
    ctx.save();
    for (const m of motes) {
      const f = Math.max(0, m.life / m.maxLife);
      ctx.globalAlpha = f;
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r * (0.4 + 0.6 * f), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // ---- Synchronized Derivative Sparkline f'(x) ----
  function renderSparkline(playheadX) {
    const sw = sparkCanvas.width / dpr;
    const sh = sparkCanvas.height / dpr;
    if (!sw || !sh || !evalState) return;
    const lv = currentLevel();
    const x0 = lv.start.x;
    const x1 = lv.end.x;

    sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sCtx.clearRect(0, 0, sw, sh);

    const midY = sh * 0.5;
    // Dashed zero line f′(x) ≈ 0
    sCtx.strokeStyle = "rgba(247, 239, 226, 0.22)";
    sCtx.lineWidth = 1;
    sCtx.setLineDash([2, 3]);
    sCtx.beginPath();
    sCtx.moveTo(2, midY);
    sCtx.lineTo(sw - 2, midY);
    sCtx.stroke();
    sCtx.setLineDash([]);

    // Derivative curve f'(x)
    const maxSlope = 2.2;
    sCtx.strokeStyle = "#f2b880";
    sCtx.lineWidth = 1.6;
    sCtx.beginPath();
    const steps = 48;
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const mx = x0 + (x1 - x0) * frac;
      const dy = evalState.spline.evalAt(mx).dy;
      const clamped = Math.max(-maxSlope, Math.min(maxSlope, dy));
      const sx = 3 + frac * (sw - 6);
      const sy = midY - (clamped / maxSlope) * (sh * 0.42);
      if (i === 0) sCtx.moveTo(sx, sy);
      else sCtx.lineTo(sx, sy);
    }
    sCtx.stroke();

    // Critical zero-crossing emerald dots
    for (const cx of evalState.criticalXs) {
      const frac = (cx - x0) / (x1 - x0);
      const sx = 3 + frac * (sw - 6);
      sCtx.fillStyle = "#6fe3cf";
      sCtx.beginPath();
      sCtx.arc(sx, midY, 2.7, 0, Math.PI * 2);
      sCtx.fill();
    }

    // Active playhead or anchor marker
    const markerX = playheadX ?? lv.anchors[Math.min(activeAnchor, lv.anchors.length - 1)].x;
    const mFrac = (markerX - x0) / (x1 - x0);
    const mSx = 3 + mFrac * (sw - 6);
    sCtx.strokeStyle = "rgba(111, 227, 207, 0.7)";
    sCtx.lineWidth = 1.1;
    sCtx.beginPath();
    sCtx.moveTo(mSx, 2);
    sCtx.lineTo(mSx, sh - 2);
    sCtx.stroke();
  }

  function renderFrame(time) {
    if (!cw || !ch || !evalState) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (reducedMotion) time = 0;
    const progress = flight && !reducedMotion ? flight.t / flight.duration : 0;
    const lift = Math.sin(progress * Math.PI);
    drawSkyBackdrop(time, (progress - 0.5) * 2 * lift);
    ctx.save();
    if (lift) {
      const zoom = 1 + 0.17 * lift;
      const focus = cw * (0.22 + 0.56 * progress);
      ctx.translate(focus, ch * 0.5);
      ctx.scale(zoom, zoom);
      ctx.translate(-focus, -ch * 0.5);
    }
    drawMountainRidge();
    drawLaunchAndSanctuary(time);
    drawWindRings(time);
    drawSplineAndTangent(time);
    drawFlightAndTsuru(time);
    drawMotes();
    ctx.restore();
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
    const lv = currentLevel();

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) hideToast();
    }

    if (!reducedMotion) {
      for (const w of windWisps) {
        w.nx += w.spd * dt;
        if (w.nx > 1.15) w.nx = -0.05;
      }
    }

    if (flight) {
      flight.t += dt;
      const progress = Math.min(1, flight.t / flight.duration);
      const curX = lv.start.x + (flight.stopX - lv.start.x) * progress;
      const ev = evalState.spline.evalAt(curX);
      const p = toScreen(curX, ev.y);
      const wScale = cw - padX * 2;
      const hScale = ch - padTop - padBot;
      const ang = Math.atan2(-ev.dy * hScale, wScale);
      // Critically damped pitch follows the screen-space tangent.
      bankSpeed += ((ang - bank) * 196 - 28 * bankSpeed) * dt;
      bank = reducedMotion ? ang : bank + bankSpeed * dt;
      combo = Math.max(0, combo - dt * 1.75);
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);

      flight.trail.push({ x: p.x, y: p.y, nx, ny });
      if (flight.trail.length > 28) flight.trail.shift();

      updateSlopeReadout(ev.dy);
      renderSparkline(curX);

      // Check ring collection as Tsuru passes each ring
      lv.rings.forEach((ring, idx) => {
        if (!flight.collectedRings.has(idx) && evalState.ringHits[idx] && curX >= ring.x) {
          flight.collectedRings.add(idx);
          combo = 1;
          const rp = toScreen(ring.x, ring.y);
          spawnMotes(rp.x, rp.y, "#ffe09a", 14);
          spawnRingBurst(rp.x, rp.y, "rgba(111, 227, 207, 0.9)");
          audio.playRing(idx);
        }
      });

      if (flight.t >= flight.duration) {
        finishFlight();
      }
    }

    for (let i = ringBursts.length - 1; i >= 0; i--) {
      const b = ringBursts[i];
      b.life -= dt;
      const t = 1 - Math.max(0, b.life / b.maxLife);
      b.r = 10 + (b.maxR - 10) * (1 - Math.pow(1 - t, 2.5));
      if (b.life <= 0) ringBursts.splice(i, 1);
    }

    for (let i = motes.length - 1; i >= 0; i--) {
      const m = motes[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.vx *= Math.pow(0.12, dt);
      m.vy *= Math.pow(0.12, dt);
      m.life -= dt;
      if (m.life <= 0) motes.splice(i, 1);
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
  if (ro) {
    ro.observe(stageEl);
    ro.observe(sparkCanvas);
  }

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
    canvas.removeEventListener("pointerdown", onCanvasPointerDown);
    canvas.removeEventListener("pointermove", onCanvasPointerMove);
    canvas.removeEventListener("pointerup", onCanvasPointerUp);
    canvas.removeEventListener("pointercancel", onCanvasPointerUp);
    launchBtn.removeEventListener("click", onLaunchClick);
    resetBtn.removeEventListener("click", onResetClick);
    muteBtn.removeEventListener("click", onMuteClick);
    nextBtn.removeEventListener("click", onNextClick);
    dotListeners.forEach(({ btn, fn }) => btn.removeEventListener("click", fn));
    audio.close();
    container.innerHTML = "";
  };
}
