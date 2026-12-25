// Simultaneous Multi-Touch Air Hockey (`/games/air-hockey`) for iPad tabletop duels & solo vs Bot.
// Supports true 2-player simultaneous touch (each player drags their mallet on their half of the rink).

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Bot, ChevronLeft, RotateCcw, SlidersHorizontal, Trophy, Users, Volume2, VolumeX } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { sinucaAudio } from "../sinuca/audio";
import { createSinucaFx, drawSinucaFx, spawnImpactSparks, spawnPocketBurst, stepSinucaFx, type SinucaFxState } from "../sinuca/fx";
import {
  GOAL_HALF_H,
  PUCK_R,
  RINK_H,
  RINK_W,
  clampMalletTarget,
  createHockeyState,
  malletRadiusFor,
  stepHockey,
  type HockeyDifficulty,
  type HockeyMode,
  type HockeyPuck,
  type HockeyState,
} from "./physics";
import "./air-hockey.css";

interface RinkLayout {
  portrait: boolean;
  scale: number;
  offsetX: number;
  offsetY: number;
  cssW: number;
  cssH: number;
  dpr: number;
}

function computeRinkLayout(cssW: number, cssH: number): Omit<RinkLayout, "cssW" | "cssH" | "dpr"> {
  const pad = 16;
  const availW = Math.max(120, cssW - pad * 2);
  const availH = Math.max(120, cssH - pad * 2);
  const portrait = cssH > cssW * 1.05;
  if (portrait) {
    const scale = Math.min(availW / RINK_H, availH / RINK_W);
    return {
      portrait: true,
      scale,
      offsetX: (cssW - RINK_H * scale) * 0.5,
      offsetY: (cssH - RINK_W * scale) * 0.5,
    };
  }
  const scale = Math.min(availW / RINK_W, availH / RINK_H);
  return {
    portrait: false,
    scale,
    offsetX: (cssW - RINK_W * scale) * 0.5,
    offsetY: (cssH - RINK_H * scale) * 0.5,
  };
}

function screenToRink(clientX: number, clientY: number, rect: DOMRect, l: RinkLayout): { x: number; y: number } {
  const lx = clientX - rect.left;
  const ly = clientY - rect.top;
  if (l.portrait) {
    const cx = l.offsetX + (RINK_H * l.scale) * 0.5;
    const cy = l.offsetY + (RINK_W * l.scale) * 0.5;
    const dx = (lx - cx) / l.scale;
    const dy = (ly - cy) / l.scale;
    return { x: dy + RINK_W * 0.5, y: -dx + RINK_H * 0.5 };
  }
  return {
    x: (lx - l.offsetX) / l.scale,
    y: (ly - l.offsetY) / l.scale,
  };
}

function renderRink(ctx: CanvasRenderingContext2D, state: HockeyState, l: RinkLayout, goalFlash: number, fx: SinucaFxState): void {
  ctx.save();
  ctx.setTransform(l.dpr, 0, 0, l.dpr, 0, 0);
  ctx.clearRect(0, 0, l.cssW, l.cssH);

  const sx = fx.shake > 0.1 ? (Math.random() - 0.5) * fx.shake * 2 : 0;
  const sy = fx.shake > 0.1 ? (Math.random() - 0.5) * fx.shake * 2 : 0;
  ctx.save();
  ctx.translate(sx, sy);
  if (l.portrait) {
    ctx.translate(l.offsetX + (RINK_H * l.scale) * 0.5, l.offsetY + (RINK_W * l.scale) * 0.5);
    ctx.rotate(Math.PI / 2);
    ctx.scale(l.scale, l.scale);
    ctx.translate(-RINK_W * 0.5, -RINK_H * 0.5);
  } else {
    ctx.translate(l.offsetX, l.offsetY);
    ctx.scale(l.scale, l.scale);
  }

  // Frosted backlit acrylic ice deck with overhead arena lighting & realistic subtle ice micro-scuffs.
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, RINK_W, RINK_H, 28);
  const ice = ctx.createRadialGradient(RINK_W * 0.5, RINK_H * 0.48, 30, RINK_W * 0.5, RINK_H * 0.5, RINK_W * 0.68);
  ice.addColorStop(0, "#242b31");
  ice.addColorStop(0.55, "#191e23");
  ice.addColorStop(1, "#101316");
  ctx.fillStyle = ice;
  ctx.fill();
  ctx.clip();

  // Twin overhead arena spotlights on ice
  for (const lx of [RINK_W * 0.28, RINK_W * 0.72]) {
    const spot = ctx.createRadialGradient(lx, RINK_H * 0.5, 10, lx, RINK_H * 0.5, 290);
    spot.addColorStop(0, "rgba(215, 236, 248, 0.08)");
    spot.addColorStop(1, "rgba(215, 236, 248, 0)");
    ctx.fillStyle = spot;
    ctx.fillRect(0, 0, RINK_W, RINK_H);
  }

  // Subtle machined air-table perforation dot grid
  ctx.fillStyle = "rgba(255, 255, 255, 0.032)";
  for (let gx = 48; gx < RINK_W; gx += 44) {
    for (let gy = 40; gy < RINK_H; gy += 44) {
      ctx.fillRect(gx, gy, 1.5, 1.5);
    }
  }

  // Crisp rink markings (center line, blue zones, faceoff circles, creases)
  ctx.strokeStyle = "rgba(125, 176, 179, 0.14)";
  ctx.lineWidth = 2;
  for (const bx of [RINK_W * 0.30, RINK_W * 0.70]) {
    ctx.beginPath();
    ctx.moveTo(bx, 0);
    ctx.lineTo(bx, RINK_H);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(255, 255, 255, 0.13)";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(RINK_W * 0.5, 0);
  ctx.lineTo(RINK_W * 0.5, RINK_H);
  ctx.stroke();

  // Center faceoff circle + inner dashed ring
  ctx.beginPath();
  ctx.arc(RINK_W * 0.5, RINK_H * 0.5, 86, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(RINK_W * 0.5, RINK_H * 0.5, 8, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.2)";
  ctx.fill();

  // Goal creases with soft inner glow
  ctx.fillStyle = "rgba(125, 176, 179, 0.06)";
  ctx.strokeStyle = "rgba(125, 176, 179, 0.42)";
  ctx.beginPath();
  ctx.arc(0, RINK_H * 0.5, GOAL_HALF_H, -Math.PI * 0.5, Math.PI * 0.5);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "rgba(239, 107, 92, 0.06)";
  ctx.strokeStyle = "rgba(239, 107, 92, 0.42)";
  ctx.beginPath();
  ctx.arc(RINK_W, RINK_H * 0.5, GOAL_HALF_H, Math.PI * 0.5, Math.PI * 1.5);
  ctx.fill();
  ctx.stroke();

  // Goal flash overlay.
  if (goalFlash > 0.02 && state.lastScorer !== null) {
    ctx.fillStyle =
      state.lastScorer === 1
        ? `rgba(125, 176, 179, ${goalFlash * 0.18})`
        : `rgba(239, 107, 92, ${goalFlash * 0.18})`;
    ctx.fillRect(0, 0, RINK_W, RINK_H);
  }
  ctx.restore();

  // Machined brushed-aluminum outer rail frame
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(0, 0, RINK_W, RINK_H, 28);
  const railGrad = ctx.createLinearGradient(0, 0, 0, RINK_H);
  railGrad.addColorStop(0, "rgba(255, 255, 255, 0.28)");
  railGrad.addColorStop(0.5, "rgba(180, 190, 200, 0.14)");
  railGrad.addColorStop(1, "rgba(255, 255, 255, 0.22)");
  ctx.strokeStyle = railGrad;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Symmetric recessed goal slots on left & right ends.
  ctx.fillStyle = "#08090b";
  ctx.beginPath();
  ctx.roundRect(-2, RINK_H * 0.5 - GOAL_HALF_H, 10, GOAL_HALF_H * 2, [0, 5, 5, 0]);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(RINK_W - 8, RINK_H * 0.5 - GOAL_HALF_H, 10, GOAL_HALF_H * 2, [5, 0, 0, 5]);
  ctx.fill();

  // Matching outer goal-mouth accent bars (strictly symmetric).
  ctx.fillStyle = "#7db0b3";
  ctx.fillRect(-3, RINK_H * 0.5 - GOAL_HALF_H, 4, GOAL_HALF_H * 2);
  ctx.fillStyle = "#ef6b5c";
  ctx.fillRect(RINK_W - 1, RINK_H * 0.5 - GOAL_HALF_H, 4, GOAL_HALF_H * 2);

  // Arcade Power-Up Orb.
  if (state.powerUp) {
    const pu = state.powerUp;
    const puColor = pu.kind === "giant" ? "#7db0b3" : pu.kind === "turbo" ? "#e7a455" : "#cba6f7";
    const puLabel = pu.kind === "giant" ? "BIG" : pu.kind === "turbo" ? "FAST" : "×2";
    ctx.save();
    ctx.beginPath();
    ctx.arc(pu.x, pu.y, 24, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(20, 22, 26, 0.85)";
    ctx.fill();
    ctx.strokeStyle = puColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.translate(pu.x, pu.y);
    if (l.portrait) ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = puColor;
    ctx.font = "700 12px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(puLabel, 0, 0.5);
    ctx.restore();
  }

  // Pucks (main + arcade multi-puck) with smooth speed comet trails!
  const drawPuck = (p: HockeyPuck, isExtra: boolean) => {
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 260 && p.trail.length > 2) {
      for (let i = 0; i < p.trail.length - 1; i++) {
        const pt = p.trail[i];
        const ratio = (i + 1) / p.trail.length;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, PUCK_R * (0.45 + 0.45 * ratio), 0, Math.PI * 2);
        ctx.fillStyle = isExtra
          ? `rgba(203, 166, 247, ${ratio * 0.24})`
          : `rgba(240, 244, 246, ${ratio * 0.2})`;
        ctx.fill();
      }
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x + 2, p.y + 4, PUCK_R, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(p.x, p.y, PUCK_R, 0, Math.PI * 2);
    const pg = ctx.createRadialGradient(p.x - 6, p.y - 6, 2, p.x, p.y, PUCK_R);
    pg.addColorStop(0, isExtra ? "#f3e8ff" : "#ffffff");
    pg.addColorStop(0.7, isExtra ? "#cba6f7" : "#e4e4e4");
    pg.addColorStop(1, isExtra ? "#8b63ba" : "#a9a9ad");
    ctx.fillStyle = pg;
    ctx.fill();
    ctx.strokeStyle = "rgba(0, 0, 0, 0.3)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  };

  if (state.goalPause <= 0.1) {
    drawPuck(state.puck, false);
    for (const ep of state.extraPucks) drawPuck(ep, true);
  }

  // Player 1 & Player 2 Mallets (3D machined acrylic with glossy bevel highlights).
  const drawMallet = (x: number, y: number, r: number, color: string, ring: string) => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + 3, y + 7, r * 1.03, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.52)";
    ctx.fill();

    const bodyGrad = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
    bodyGrad.addColorStop(0, ring);
    bodyGrad.addColorStop(0.55, color);
    bodyGrad.addColorStop(1, "#181a1d");
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.strokeStyle = ring;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Machined recessed inner lip + raised center handle knob
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
    ctx.fill();

    const knobGrad = ctx.createRadialGradient(x - r * 0.14, y - r * 0.14, 1, x, y, r * 0.42);
    knobGrad.addColorStop(0, "#ffffff");
    knobGrad.addColorStop(0.25, ring);
    knobGrad.addColorStop(1, color);
    ctx.beginPath();
    ctx.arc(x, y, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = knobGrad;
    ctx.fill();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  };

  drawMallet(state.mallets[1].x, state.mallets[1].y, malletRadiusFor(state, 1), "#559195", "#a4d4d7");
  drawMallet(state.mallets[2].x, state.mallets[2].y, malletRadiusFor(state, 2), "#cf5a4d", "#f4a49a");

  drawSinucaFx(ctx, fx, l.portrait);

  ctx.restore();
  ctx.restore();
}

export function AirHockeyGame({ initialMode }: { initialMode?: HockeyMode }) {
  const { t, fmtNumber } = useI18n();
  const [mode, setMode] = useState<HockeyMode>(initialMode ?? "2p");
  const [difficulty, setDifficulty] = useState<HockeyDifficulty>("club");
  const [arcadeMode, setArcadeMode] = useState<boolean>(true);
  const [targetScore, setTargetScore] = useState<number>(7);
  const [muted, setMuted] = useState(false);
  const [scores, setScores] = useState<{ 1: number; 2: number }>({ 1: 0, 2: 0 });
  const [winner, setWinner] = useState<1 | 2 | null>(null);
  const [hasPlayed, setHasPlayed] = useState(false);

  const stateRef = useRef<HockeyState>(createHockeyState({ mode: initialMode ?? "2p", difficulty: "club", targetScore: 7, arcadeMode: true }));
  const fxRef = useRef<SinucaFxState>(createSinucaFx());
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const layoutRef = useRef<RinkLayout>({ portrait: false, scale: 1, offsetX: 0, offsetY: 0, cssW: 800, cssH: 480, dpr: 1 });
  const pointersRef = useRef<Map<number, 1 | 2>>(new Map());
  const goalFlashRef = useRef(0);

  useEffect(() => {
    sinucaAudio.setMuted(muted);
  }, [muted]);

  const restart = useCallback((nextMode: HockeyMode, nextDiff: HockeyDifficulty, nextTarget: number, nextArcade = arcadeMode) => {
    const fresh = createHockeyState({ mode: nextMode, difficulty: nextDiff, targetScore: nextTarget, arcadeMode: nextArcade });
    stateRef.current = fresh;
    fxRef.current = createSinucaFx();
    pointersRef.current.clear();
    goalFlashRef.current = 0;
    setMode(nextMode);
    setDifficulty(nextDiff);
    setTargetScore(nextTarget);
    setArcadeMode(nextArcade);
    setScores({ 1: 0, 2: 0 });
    setWinner(null);
    setHasPlayed(false);
  }, [arcadeMode]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const update = () => {
      const r = wrap.getBoundingClientRect();
      const cssW = Math.max(200, Math.floor(r.width));
      const cssH = Math.max(200, Math.floor(r.height));
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      layoutRef.current = { ...computeRinkLayout(cssW, cssH), cssW, cssH, dpr };
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();
    const loop = (ts: number) => {
      const dt = Math.min(0.04, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;
      const st = stateRef.current;
      const events = stepHockey(st, dt);
      stepSinucaFx(fxRef.current, dt);

      if (goalFlashRef.current > 0) {
        goalFlashRef.current = Math.max(0, goalFlashRef.current - dt * 1.4);
      }

      for (const ev of events) {
        if (ev.kind === "hit") {
          sinucaAudio.playPhysicsEvents([{ kind: "ball", ballA: 0, intensity: ev.intensity }]);
          spawnImpactSparks(fxRef.current, ev.x, ev.y, ev.intensity);
        } else if (ev.kind === "wall") {
          sinucaAudio.playPhysicsEvents([{ kind: "rail", ballA: 0, intensity: ev.intensity }]);
          spawnImpactSparks(fxRef.current, ev.x, ev.y, ev.intensity * 0.7);
        } else if (ev.kind === "powerup") {
          sinucaAudio.playWinChime();
          const label = ev.powerKind === "giant" ? "GIANT!" : ev.powerKind === "turbo" ? "TURBO!" : "×2 PUCK!";
          spawnPocketBurst(fxRef.current, ev.x, ev.y, "#cba6f7", label);
        } else if (ev.kind === "goal") {
          goalFlashRef.current = 1;
          fxRef.current.shake = 6;
          spawnPocketBurst(fxRef.current, ev.x === 0 ? 48 : RINK_W - 48, RINK_H * 0.5, ev.scorer === 1 ? "#7db0b3" : "#ef6b5c", "GOAL!");
          haptic("medium");
          setScores({ 1: st.scores[1], 2: st.scores[2] });
          if (st.winner !== null) {
            sinucaAudio.playWinChime();
            setWinner(st.winner);
          } else {
            sinucaAudio.playPhysicsEvents([{ kind: "pocket", ballA: 0, intensity: 0.9 }]);
          }
        }
      }

      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) renderRink(ctx, st, layoutRef.current, goalFlashRef.current, fxRef.current);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    sinucaAudio.unlock();
    if (!hasPlayed) setHasPlayed(true);
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const pt = screenToRink(e.clientX, e.clientY, canvas.getBoundingClientRect(), layoutRef.current);
    const st = stateRef.current;
    const owner: 1 | 2 = st.mode === "bot" ? 1 : pt.x < RINK_W * 0.5 ? 1 : 2;
    pointersRef.current.set(e.pointerId, owner);
    const clamped = clampMalletTarget(owner, pt.x, pt.y);
    st.mallets[owner].targetX = clamped.x;
    st.mallets[owner].targetY = clamped.y;
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const owner = pointersRef.current.get(e.pointerId);
    if (!owner || !canvasRef.current) return;
    const pt = screenToRink(e.clientX, e.clientY, canvasRef.current.getBoundingClientRect(), layoutRef.current);
    const clamped = clampMalletTarget(owner, pt.x, pt.y);
    stateRef.current.mallets[owner].targetX = clamped.x;
    stateRef.current.mallets[owner].targetY = clamped.y;
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
  };

  const p1Name = mode === "bot" ? t("games.sinuca.you") : t("games.sinuca.player1");
  const p2Name = mode === "bot" ? t("games.sinuca.bot") : t("games.sinuca.player2");

  return (
    <section className="hockey-room" data-hockey-room>
      <header className="hockey-hud">
        <div className="hockey-hud-left">
          <button type="button" className="sinuca-back-btn" onClick={() => navigate("/games", { top: true })}>
            <ChevronLeft className="size-4 shrink-0" strokeWidth={2} />
            <span className="sinuca-back-label">{t("shell.nav.games")}</span>
          </button>
          <span className="sinuca-ruleset-tag">
            {arcadeMode ? t("games.hockey.arcadeOn") : t("games.hockey.classicOff")}
          </span>
        </div>

        <div className="hockey-scorebar" role="status" aria-live="polite">
          <div className="hockey-score-side is-p1">
            <span className="hockey-dot is-p1" aria-hidden="true" />
            <span className="hockey-name">{p1Name}</span>
            <strong className="hockey-num tabular-nums">{fmtNumber(scores[1])}</strong>
          </div>
          <span className="hockey-first-to tabular-nums">{t("games.hockey.firstTo", { n: fmtNumber(targetScore) })}</span>
          <div className="hockey-score-side is-p2">
            <strong className="hockey-num tabular-nums">{fmtNumber(scores[2])}</strong>
            <span className="hockey-name">{p2Name}</span>
            <span className="hockey-dot is-p2" aria-hidden="true" />
          </div>
        </div>

        <div className="hockey-hud-right">
          <button
            type="button"
            className="sinuca-icon-btn"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? t("games.sinuca.unmute") : t("games.sinuca.mute")}
          >
            {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
          </button>
          <button
            type="button"
            className="sinuca-icon-btn"
            onClick={() => restart(mode, difficulty, targetScore)}
            aria-label={t("games.hockey.reset")}
          >
            <RotateCcw className="size-4" />
          </button>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="sinuca-icon-btn" aria-label={t("games.sinuca.tableSettings")}>
                <SlidersHorizontal className="size-4" />
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="sinuca-settings-pop">
              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.sinuca.settingMode")}</div>
                <div className="sinuca-seg-row">
                  <button type="button" className={cn("sinuca-seg-btn", mode === "2p" && "is-on")} onClick={() => restart("2p", difficulty, targetScore)}>
                    <Users className="size-3.5" /><span>{t("games.sinuca.mode2PShort")}</span>
                  </button>
                  <button type="button" className={cn("sinuca-seg-btn", mode === "bot" && "is-on")} onClick={() => restart("bot", difficulty, targetScore)}>
                    <Bot className="size-3.5" /><span>{t("games.sinuca.modeBotShort")}</span>
                  </button>
                </div>
              </div>
              {mode === "bot" && (
                <div className="sinuca-pop-section">
                  <div className="sinuca-pop-label">{t("games.sinuca.settingDifficulty")}</div>
                  <div className="sinuca-seg-row">
                    {(["casual", "club", "pro"] as const).map((d) => (
                      <button key={d} type="button" className={cn("sinuca-seg-btn", difficulty === d && "is-on")} onClick={() => restart(mode, d, targetScore)}>
                        {d === "casual" ? t("games.sinuca.diffCasual") : d === "club" ? t("games.sinuca.diffClub") : t("games.sinuca.diffShark")}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.hockey.goalsToWin")}</div>
                <div className="sinuca-seg-row">
                  {[5, 7, 11].map((n) => (
                    <button key={n} type="button" className={cn("sinuca-seg-btn", targetScore === n && "is-on")} onClick={() => restart(mode, difficulty, n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.hockey.powerUps")}</div>
                <div className="sinuca-seg-row">
                  <button type="button" className={cn("sinuca-seg-btn", arcadeMode && "is-on")} onClick={() => restart(mode, difficulty, targetScore, true)}>
                    {t("games.hockey.arcadeOn")}
                  </button>
                  <button type="button" className={cn("sinuca-seg-btn", !arcadeMode && "is-on")} onClick={() => restart(mode, difficulty, targetScore, false)}>
                    {t("games.hockey.classicOff")}
                  </button>
                </div>
              </div>
            </ToolPopover>
          </Popover>
        </div>
      </header>

      <div ref={wrapRef} className="hockey-stage">
        <canvas
          ref={canvasRef}
          data-hockey-canvas
          className="hockey-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        />

        {!hasPlayed && winner === null && (
          <div className="sinuca-status-pill" data-hockey-hint>
            {mode === "2p" ? t("games.hockey.hint2P") : t("games.hockey.hintBot")}
          </div>
        )}

        {winner !== null && (
          <div className="sinuca-win-overlay" role="dialog" aria-modal="true">
            <div className="sinuca-win-card">
              <div className="sinuca-win-icon">
                <Trophy className="size-6" strokeWidth={1.75} />
              </div>
              <h2 className="sinuca-win-title">
                {t("games.sinuca.win.headline", { player: winner === 1 ? p1Name : p2Name })}
              </h2>
              <p className="sinuca-win-sub tabular-nums">
                {scores[1]} – {scores[2]}
              </p>
              <div className="sinuca-win-actions">
                <button type="button" className="sinuca-btn-primary" onClick={() => restart(mode, difficulty, targetScore)}>
                  {t("games.sinuca.playAgain")}
                </button>
                <button type="button" className="sinuca-btn-secondary" onClick={() => navigate("/games", { top: true })}>
                  {t("games.sinuca.backToGames")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
