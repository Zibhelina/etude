// SLIPSTREAM (`/games/slipstream`): sculpt f(x) in limestone, then ride it.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, ChevronsUpDown, CircleDashed, Mountain, Pencil, Play, Spline, Timer, Waypoints } from "lucide-react";
import backdropUrl from "@/assets/games/slipstream/backdrop.webp";
import ringUrl from "@/assets/games/slipstream/boost-ring.webp";
import capsuleUrl from "@/assets/games/slipstream/capsule.webp";
import monolithUrl from "@/assets/games/slipstream/monolith-start.webp";
import sledUrl from "@/assets/games/slipstream/sled-chassis.webp";
import trophyUrl from "@/assets/games/slipstream/trophy-medallion.webp";
import { haptic } from "@/lib/haptics";
import { fmtFixed, fmtFixedPercent, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { getDailyChallengeInfo } from "../shared/daily.ts";
import { GameHud, GameResultModal, GameStageShell } from "../shared/GameHud.tsx";
import { FloatingTextPool, HitstopController, ParticlePool, TraumaShake, prefersReducedMotion } from "../shared/juice.ts";
import type { RunSharePayload } from "../shared/share-card.ts";
import { gameAudio } from "../shared/sound.ts";
import { SledAudio } from "./audio.ts";
import { courseForStage, dailyCanyon } from "./courses.ts";
import {
  FIXED_DT, chaseView, clayLeft, createDebris, createRun, easeView, fitView, simulate, solveCycloid,
  stepDebris, stepRun, trackStress,
} from "./physics.ts";
import { firstOpenStage, ghostVerdict, gradeFor, settleRun, shouldShowClayHint, type RunResult } from "./records.ts";
import { SlipstreamRenderer, loadArt } from "./renderer.ts";
import { buildSpline } from "./spline.ts";
import {
  CANYON_NAMES, COPY, HANDLE_MAX_Y, HANDLE_MIN_Y, PALETTE, RIDE_HEIGHT, SLUG,
  type CopyId, type Course, type RunEvent, type Scene, type TrackNode, type View,
} from "./types.ts";
import "./slipstream.css";

type Mode = "daily" | "endless";
type Phase = "edit" | "run" | "crash" | "done";
type ClayTrend = "idle" | "gain" | "spend";
type Say = (id: CopyId, params?: Record<string, string | number>) => string;

const STRESS_BINS = 180;
const CRASH_HOLD = 2.1;
const STALL_HOLD = 1.1;
const STALL_TOAST_MS = 2200;
const CLAY_TREND_MS = 700;
/** Silo headroom above the starting budget, so digging below the baseline visibly overfills it. */
const SILO_TOP = 1.25;

function useCopy(): Say {
  const { t } = useI18n();
  return useCallback<Say>((id, params) => {
    const key = `games.slipstream.${id}`;
    const out = t(key, params);
    if (out !== key) return out;
    return COPY[id].replace(/\{(\w+)\}/g, (whole, name: string) => (params && Object.hasOwn(params, name) ? String(params[name]) : whole));
  }, [t]);
}

// ── Session ─────────────────────────────────────────────────────────────────

interface Session {
  readonly course: Course;
  readonly scene: Scene;
  readonly audio: SledAudio;
  readonly shake: TraumaShake;
  readonly hitstop: HitstopController;
  readonly cycloid: ReturnType<typeof solveCycloid>;
  nodes: TrackNode[];
  fit: View;
  size: { w: number; h: number };
  phase: Phase;
  /** Unsimulated time carried between frames, then real seconds since a crash or finish. */
  carry: number;
  since: number;
  steps: number;
  attempts: number;
}

/** Rebuilds everything derived from the stones: curve, predicted ride, stress, and ring alignment. */
function resculpt(s: Session): void {
  const spline = buildSpline(s.nodes);
  const sim = simulate(s.course, spline);
  s.scene.spline = spline;
  s.scene.stress = trackStress(s.course, sim, STRESS_BINS);
  s.scene.rings = sim.run.rings;
}

function createSession(course: Course): Session {
  const nodes = course.initial.map((n) => ({ ...n }));
  const spline = buildSpline(nodes);
  const cycloid = solveCycloid(course.length, course.startY, course.finishY);
  const session: Session = {
    course, nodes, cycloid, audio: new SledAudio(), shake: new TraumaShake({ maxOffsetPx: 9 }), hitstop: new HitstopController(),
    fit: { ox: 0, oy: 0, scale: 1 }, size: { w: 0, h: 0 }, phase: "edit", carry: 0, since: 0, steps: 0, attempts: 0,
    scene: {
      course, spline, stress: new Float32Array(STRESS_BINS + 1), rings: [], view: { ox: 0, oy: 0, scale: 1 }, editing: true,
      activeHandle: 1, run: null, trail: [], previousTrail: [], ghost: cycloid, debris: [], cones: [],
      particles: new ParticlePool(220), texts: new FloatingTextPool(12), clock: 0, shakeX: 0, shakeY: 0,
    },
  };
  resculpt(session);
  return session;
}

const clayNow = (s: Session): number => clayLeft(s.course, s.scene.spline);

/** Moves a stone, stopping exactly where the silo runs dry. Returns true when the clay ran out. */
function moveStone(s: Session, index: number, wanted: number): boolean {
  const from = s.nodes[index].y;
  const target = Math.max(HANDLE_MIN_Y, Math.min(HANDLE_MAX_Y, wanted));
  const clayAt = (y: number) => clayLeft(s.course, buildSpline(s.nodes.map((n, i) => (i === index ? { ...n, y } : n))));
  let y = target;
  const dry = target > from && clayAt(target) < 0;
  if (dry) {
    let lo = from;
    let hi = target;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (clayAt(mid) >= 0) lo = mid;
      else hi = mid;
    }
    y = lo;
  }
  s.nodes[index] = { ...s.nodes[index], y };
  resculpt(s);
  return dry;
}

function beginRun(s: Session): void {
  s.phase = "run";
  s.carry = 0;
  s.since = 0;
  s.steps = 0;
  s.attempts += 1;
  s.scene.editing = false;
  s.scene.run = createRun(s.course, s.scene.spline);
  s.scene.rings = s.scene.run.rings;
  s.scene.trail = [];
  s.scene.debris = [];
}

function backToEdit(s: Session): void {
  s.phase = "edit";
  s.scene.editing = true;
  if (s.scene.trail.length > 1) s.scene.previousTrail = s.scene.trail;
  s.scene.trail = [];
  s.scene.run = null;
  s.scene.debris = [];
  s.shake.reset();
  s.hitstop.reset();
  s.audio.update(0, false);
  resculpt(s);
}

function playEvent(s: Session, e: RunEvent, say: Say, onStall: () => void): void {
  const { scene } = s;
  const { run } = scene;
  if (!run) return;
  const at = { x: run.x, y: run.y + RIDE_HEIGHT };
  if (e.kind === "ring" && e.outcome !== "missed") {
    const perfect = e.outcome === "perfect";
    gameAudio.playComboStep(perfect ? e.chain * 2 : e.index, "lydian");
    haptic(perfect ? "medium" : "light");
    scene.texts.spawn({ ...at, y: at.y + 7, vy: 6, text: say(perfect ? "ring.perfect" : "ring.hit"), color: perfect ? "#8a5a0c" : PALETTE.ink, maxLife: 1 });
    scene.particles.burst({ ...at, count: perfect ? 26 : 10, colors: [PALETTE.gold, "#fff3cf", PALETTE.brass], speedMin: 8, speedMax: perfect ? 34 : 18, shape: "spark", lifeMax: 0.7 });
    if (!perfect) return;
    window.setTimeout(() => gameAudio.playComboStep(e.chain * 2 + 2, "lydian"), 85);
    scene.cones.push({ x: run.x, y: run.y, angle: run.angle, life: 0 });
    s.hitstop.trigger(0.045);
    s.shake.add(0.35, 0.22, -Math.cos(run.angle), 0);
  } else if (e.kind === "land" && e.airTime > 0.12) {
    gameAudio.playImpact(Math.min(1, 0.25 + e.g / 6), "stone");
    scene.particles.burst({ x: run.x, y: run.y, count: 12, colors: ["#f7ecd6", "#e4d2b2"], speedMin: 3, speedMax: 14, gravity: -12, sizeMax: 5 });
    if (e.g > 2) s.shake.add(e.g / 10, 0.24, 0, 1);
  } else if (e.kind === "crash") {
    s.phase = "crash";
    s.since = 0;
    s.audio.update(0, false);
    const stalled = e.reason === "stalled";
    scene.texts.spawn({ ...at, y: at.y + 6, vy: 2, scale: 1.25, maxLife: 2, text: say(`crash.${e.reason}`, { g: fmtFixed(e.g, 1) }), color: stalled ? PALETTE.slate : PALETTE.crimson });
    if (stalled) {
      gameAudio.playError();
      haptic("warning");
      onStall();
      return;
    }
    scene.debris = createDebris(run, Math.random);
    scene.particles.burst({ ...at, count: 34, colors: ["#fffaf0", "#eadcc2", PALETTE.brass], speedMin: 6, speedMax: 40, gravity: -14, sizeMax: 6, lifeMax: 1 });
    gameAudio.playImpact(1, "stone");
    gameAudio.playShatter();
    for (const [i, ms] of [140, 260, 420, 640].entries()) window.setTimeout(() => gameAudio.playImpact(0.7 - i * 0.14, i % 2 ? "metal" : "glass"), ms);
    s.hitstop.trigger(0.07);
    s.shake.add(1, 0.5, Math.cos(run.angle), Math.sin(run.angle));
    haptic("error");
  } else if (e.kind === "finish") {
    s.phase = "done";
    s.since = 0;
    s.audio.update(0, false);
    gameAudio.playFanfare("stage");
    haptic("success");
    scene.particles.burst({ x: s.course.length + 6, y: s.course.finishY + 10, count: 60, colors: [PALETTE.gold, "#fff3cf", PALETTE.terracotta], speedMin: 8, speedMax: 34, gravity: -16, shape: "square", lifeMax: 1.4, drag: 1.6 });
  }
}

/** Advances simulation and FX by one display frame. */
function advance(s: Session, dt: number, say: Say, onStall: () => void): void {
  const { scene } = s;
  const { run } = scene;
  scene.clock += dt;
  s.since += dt;
  const slow = s.phase === "crash" && run?.crash !== "stalled" ? (s.since < 0.9 ? 0.2 : 0.75) : 1;
  const step = s.hitstop.step(dt) * slow;

  if (run && s.phase === "run") {
    s.carry += step;
    while (s.carry >= FIXED_DT && s.phase === "run") {
      s.carry -= FIXED_DT;
      stepRun(run);
      if (++s.steps % 4 === 0) scene.trail.push({ x: run.x, y: run.y, v: run.v });
      for (const e of run.events.splice(0)) playEvent(s, e, say, onStall);
    }
    if (s.phase === "run") {
      s.audio.update(run.v, run.phase === "track");
      if (run.phase === "track" && Math.random() < run.v / 60) {
        scene.particles.spawn({ x: run.x - 3, y: run.y + 0.3, vx: -run.v * 0.12, vy: 2 + Math.random() * 5, gravity: -14, size: 1 + Math.random() * 2, color: "#fff8e8", maxLife: 0.45 });
      }
    }
  } else if (run && s.phase === "done") {
    // Coast onto the finish terrace.
    run.x = Math.min(s.course.length + 3, run.x + run.v * step);
    run.y += (s.course.finishY - run.y) * Math.min(1, step * 14);
    run.angle *= Math.exp(-9 * step);
    run.v *= Math.exp(-2.5 * step);
  }
  stepDebris(scene.debris, scene.spline, step);
  scene.particles.step(step);
  scene.texts.step(dt);
  for (const c of scene.cones) c.life += step / 0.55;
  if (scene.cones.length > 0) scene.cones = scene.cones.filter((c) => c.life < 1);
  const shake = s.shake.step(dt);
  scene.shakeX = shake.x;
  scene.shakeY = shake.y;

  const chasing = run !== null && s.phase !== "done" && run.crash !== "stalled" && !prefersReducedMotion();
  const { w, h } = s.size;
  easeView(scene.view, chasing ? chaseView(s.fit, w, h, run) : s.fit, dt, chasing ? 6 : 13);
}

// ── Canyon ──────────────────────────────────────────────────────────────────

interface CanyonProps {
  readonly course: Course; readonly mode: Mode; readonly stage: number;
  readonly renderer: SlipstreamRenderer | null; readonly onStage: (mode: Mode, stage: number) => void;
}

function Canyon({ course, mode, stage, renderer, onStage }: CanyonProps) {
  const say = useCopy();
  const { fmtNumber } = useI18n();
  const [session] = useState(() => createSession(course));
  const daily = useMemo(() => getDailyChallengeInfo(SLUG), []);
  const [phase, setPhase] = useState<Phase>("edit");
  const [selected, setSelected] = useState(1);
  const [ghostOn, setGhostOn] = useState(true);
  const [touched, setTouched] = useState(false);
  const [stallToast, setStallToast] = useState(false);
  const [clayTrend, setClayTrend] = useState<ClayTrend>("idle");
  const [result, setResult] = useState<RunResult | null>(null);
  const [, redraw] = useState(0);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const handleRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const grab = useRef<{ index: number; dy: number } | null>(null);
  const stallTimer = useRef<number | null>(null);
  const trendTimer = useRef<number | null>(null);

  const clearStallToast = useCallback(() => {
    if (stallTimer.current !== null) {
      window.clearTimeout(stallTimer.current);
      stallTimer.current = null;
    }
    setStallToast(false);
  }, []);

  const showStallToast = useCallback(() => {
    setStallToast(true);
    if (stallTimer.current !== null) window.clearTimeout(stallTimer.current);
    stallTimer.current = window.setTimeout(() => {
      stallTimer.current = null;
      setStallToast(false);
    }, STALL_TOAST_MS);
  }, []);

  const flashClayTrend = useCallback((delta: number) => {
    if (Math.abs(delta) < 0.0005) return;
    setClayTrend(delta > 0 ? "gain" : "spend");
    if (trendTimer.current !== null) window.clearTimeout(trendTimer.current);
    trendTimer.current = window.setTimeout(() => {
      trendTimer.current = null;
      setClayTrend("idle");
    }, CLAY_TREND_MS);
  }, []);

  const name = course.nameIndex >= 0 ? say(`canyon.${CANYON_NAMES[course.nameIndex]}`)
    : mode === "daily" ? say("canyon.daily") : say("canyon.wild", { n: stage + 1 });

  useEffect(() => {
    const host = stageRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!host || !canvas || !ctx || !renderer) return;
    let dpr = 1;
    const measure = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const narrow = w < 640;
      const first = session.size.w === 0;
      session.size = { w, h };
      session.fit = fitView(course, w, h, { left: h > w ? 0 : 84, right: narrow ? 0 : 20, top: narrow ? 58 : 52, bottom: narrow ? 100 : 88 });
      if (first || session.phase === "edit") Object.assign(session.scene.view, session.fit);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    let shown: Phase = session.phase;
    let ringsPassed = 0;
    let last = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min(1 / 20, Math.max(0, (now - last) / 1000));
      last = now;
      advance(session, dt, say, showStallToast);
      const hold = session.scene.run?.crash === "stalled" ? STALL_HOLD : CRASH_HOLD;
      if (session.phase === "crash" && session.since > hold) backToEdit(session);
      if (session.phase === "done" && session.since > 0.85 && shown !== "done") {
        shown = "done";
        setResult(settleRun(session.course, session.scene.run, session.scene.trail, session.attempts, mode, daily.dateIso));
      }
      if (session.phase !== "done" && session.phase !== shown) {
        shown = session.phase;
        setPhase(shown);
      }
      const { scene } = session;
      const passed = scene.run ? scene.rings.filter((r) => r !== "pending").length : 0;
      if (passed !== ringsPassed) {
        ringsPassed = passed;
        redraw((n) => n + 1);
      }
      renderer.draw(ctx, session.size.w, session.size.h, dpr, scene);
      for (let i = 1; i < session.nodes.length - 1; i++) {
        const el = handleRefs.current[i];
        const n = session.nodes[i];
        if (el) el.style.transform = `translate(${scene.view.ox + n.x * scene.view.scale}px, ${scene.view.oy - n.y * scene.view.scale + 24}px) translate(-50%, -50%)`;
      }
      if (timeRef.current && scene.run) timeRef.current.textContent = fmtFixed(scene.run.t, 2);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [course, daily, mode, renderer, say, session, showStallToast]);

  useEffect(() => {
    session.scene.activeHandle = selected;
  }, [selected, session]);

  useEffect(() => () => {
    session.audio.dispose();
    if (stallTimer.current !== null) window.clearTimeout(stallTimer.current);
    if (trendTimer.current !== null) window.clearTimeout(trendTimer.current);
  }, [session]);

  const toggleRun = useCallback(() => {
    gameAudio.unlock();
    if (session.phase === "done") return;
    if (session.phase === "edit") {
      clearStallToast();
      gameAudio.playImpact(0.5, "metal");
      haptic("rigid");
      beginRun(session);
      setTouched(true);
    } else {
      gameAudio.playUiTick("tap");
      backToEdit(session);
    }
    setPhase(session.phase);
  }, [clearStallToast, session]);

  const refine = () => {
    setResult(null);
    backToEdit(session);
    setPhase("edit");
  };

  const reset = () => {
    clearStallToast();
    session.nodes = course.initial.map((n) => ({ ...n }));
    session.scene.previousTrail = [];
    refine();
  };

  const sculpt = (index: number, y: number) => {
    const before = clayNow(session);
    const dry = moveStone(session, index, y);
    flashClayTrend(clayNow(session) - before);
    if (dry) gameAudio.playError();
    setTouched(true);
    redraw((n) => n + 1);
  };

  const toggleCorner = useCallback((index: number) => {
    if (session.phase !== "edit") return;
    const beforeClay = clayNow(session);
    const before = session.nodes[index];
    session.nodes[index] = { ...before, kink: !before.kink };
    resculpt(session);
    if (clayNow(session) < 0) {
      session.nodes[index] = before;
      resculpt(session);
      gameAudio.playError();
    } else {
      flashClayTrend(clayNow(session) - beforeClay);
      gameAudio.playUiTick("brass");
    }
    haptic("selection");
    redraw((n) => n + 1);
  }, [flashClayTrend, session]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (result || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target instanceof HTMLElement ? e.target.closest("button, input, [role=dialog]") : null;
      // Focused buttons keep their native Space; the track stones do not need it.
      if (el && el.getAttribute("role") !== "slider") return;
      if (e.code === "Space") { e.preventDefault(); toggleRun(); }
      else if (e.key.toLowerCase() === "c") toggleCorner(selected);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [result, selected, toggleCorner, toggleRun]);

  const onHandleDown = (index: number, e: ReactPointerEvent<HTMLButtonElement>) => {
    if (session.phase !== "edit") return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { index, dy: e.clientY + session.nodes[index].y * session.scene.view.scale };
    setSelected(index);
    gameAudio.playUiTick("tap");
    haptic("selection");
  };
  const onHandleMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const g = grab.current;
    if (g && session.phase === "edit") sculpt(g.index, (g.dy - e.clientY) / session.scene.view.scale);
  };
  const onHandleUp = () => {
    if (grab.current) gameAudio.playImpact(0.3, "stone");
    grab.current = null;
  };
  const onHandleKey = (index: number, e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const step = e.shiftKey ? 4 : 1;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") sculpt(index, session.nodes[index].y + (e.key === "ArrowUp" ? step : -step));
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") handleRefs.current[index + (e.key === "ArrowRight" ? 1 : -1)]?.focus();
    else return;
    e.preventDefault();
  };

  const toggleGhost = () => {
    session.scene.ghost = ghostOn ? null : session.cycloid;
    setGhostOn(!ghostOn);
    gameAudio.playUiTick("toggle");
  };

  const clay = clayNow(session);
  const editing = phase === "edit";
  const seconds = (v: number) => say("seconds", { s: fmtFixed(v, 2) });
  const aligned = session.scene.rings.filter((r) => r === "perfect").length;
  const goals = [
    { id: "speed", Icon: Timer, label: say("medal.speed"), text: `≤ ${seconds(course.parTime)}`, met: false },
    { id: "clay", Icon: Mountain, label: say("medal.clay"), text: `≥ ${fmtFixedPercent(course.parClay, 0)}`, met: clay >= course.parClay },
    { id: "chain", Icon: CircleDashed, label: say("medal.chain"), text: `${aligned}/${course.rings.length}`, met: aligned === course.rings.length },
  ] as const;

  const share: RunSharePayload | undefined = result ? {
    slug: SLUG, title: `${say("title")} · ${name}`, mode, ...(mode === "daily" ? { dayNumber: daily.dayNumber, dateIso: daily.dateIso } : {}),
    primaryScoreLabel: say("result.time"), primaryScoreText: seconds(result.time), grade: gradeFor(result.count), capsuleUrl,
    stats: [
      { label: say("clayLeft"), value: fmtFixedPercent(result.clay, 0) },
      { label: say("result.streak"), value: `×${result.streak}` },
      { label: say("result.peakG"), value: `${fmtFixed(result.peakG, 1)} G` },
      { label: say("result.score"), value: fmtNumber(result.score) },
    ],
    matrixRows: result.rows, accentHex: PALETTE.gold,
  } : undefined;
  const ghostGap = result ? session.cycloid.time - result.time : 0;
  const ghostKey = ghostVerdict(ghostGap);
  const gold = result?.count === 3;
  const kinked = session.nodes[selected]?.kink === true;

  return (
    <>
      <GameHud
        className="slip-hud" mode={mode} dayNumber={daily.dayNumber} modeBadge={mode === "daily" ? undefined : null}
        onRestart={reset} confirmRestart howToPlay={[say("how.1"), say("how.2"), say("how.3")]} controlsHint={say("how.keys")} showAmbientToggle
      >
        <span className="slip-name">{name}</span>
        {!editing && <span className="slip-time" ref={timeRef} aria-hidden="true">0.00</span>}
      </GameHud>
      <div className="slip-stage" ref={stageRef} data-slip-phase={phase}>
        <canvas ref={canvasRef} className="slip-canvas" role="img" aria-label={say("stage")} />

        <ul className="slip-goals">
          {goals.map(({ id, Icon, label, text, met }) => (
            <li key={id} className={cn("slip-goal", met && "is-met")} title={label} aria-label={`${label} ${text}`}>
              <Icon className="size-3.5" strokeWidth={2.2} aria-hidden="true" /><span>{text}</span>
            </li>
          ))}
        </ul>

        <div className="slip-silo-wrap">
          <div
            className={cn("slip-silo", clayTrend === "gain" && "is-gain", clayTrend === "spend" && "is-spend")}
            role="meter" aria-label={say("clayLeft")} aria-valuemin={0} aria-valuemax={125} aria-valuenow={Math.round(clay * 100)}
            data-slip-silo data-clay-trend={clayTrend}
          >
            <em className={cn("slip-silo-delta", clayTrend !== "idle" && "is-live")} aria-hidden="true">
              {clayTrend === "gain" ? "+" : clayTrend === "spend" ? "−" : ""}
            </em>
            <div className={cn("slip-silo-tube", clay < 0.06 && "is-dry")} style={{ "--fill": Math.max(0.015, Math.min(1, clay / SILO_TOP)), "--par": Math.min(1, course.parClay / SILO_TOP) } as CSSProperties}>
              <div className="slip-silo-clay" />
              <div className="slip-silo-par" />
            </div>
            <strong>{fmtFixedPercent(clay, 0)}</strong>
            <span>{say("clay")}</span>
          </div>
          {shouldShowClayHint(editing, session.attempts, clay, course.parClay) && (
            <p className="slip-silo-hint" data-slip-clay-hint>{say("clayHint")}</p>
          )}
        </div>

        {editing && session.nodes.slice(1, -1).map((n, i) => (
          <button
            key={n.x} type="button" role="slider" ref={(el) => { handleRefs.current[i + 1] = el; }}
            className={cn("slip-handle", selected === i + 1 && "is-selected", n.kink && "is-corner", !touched && "is-inviting")}
            aria-label={say("handle", { n: i + 1 })} aria-orientation="vertical" aria-valuemin={HANDLE_MIN_Y} aria-valuemax={HANDLE_MAX_Y} aria-valuenow={Math.round(n.y)}
            onPointerDown={(e) => onHandleDown(i + 1, e)} onPointerMove={onHandleMove} onPointerUp={onHandleUp} onPointerCancel={onHandleUp}
            onDoubleClick={() => toggleCorner(i + 1)} onFocus={() => setSelected(i + 1)} onKeyDown={(e) => onHandleKey(i + 1, e)} data-slip-handle={i + 1}
          >
            <span><ChevronsUpDown className="size-5" strokeWidth={2.4} aria-hidden="true" /></span>
          </button>
        ))}

        {stallToast && (
          <p className="slip-stall-toast" role="status" aria-live="polite" data-slip-stall-toast>
            <AlertTriangle className="size-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
            <span>{say("stallToast")}</span>
          </p>
        )}
        {editing && !touched && !stallToast && <p className="slip-hint">{say("hint")}</p>}

        <div className="slip-dock">
          <div className="slip-dock-side">
            <button type="button" className={cn("slip-tool", kinked && "is-on")} aria-pressed={kinked} aria-label={say("corner")} disabled={!editing} onClick={() => toggleCorner(selected)} data-slip-corner>
              {kinked ? <Waypoints className="size-4.5" strokeWidth={2} /> : <Spline className="size-4.5" strokeWidth={2} />}
              <span>{kinked ? say("corner") : say("smooth")}</span>
            </button>
            <button type="button" className={cn("slip-tool", ghostOn && "is-on")} aria-pressed={ghostOn} aria-label={say("ghost")} onClick={toggleGhost} data-slip-ghost>
              <i className="slip-ghost-mark" aria-hidden="true" /><span>{say("ghost")}</span>
            </button>
          </div>
          <button type="button" className="slip-launch" onClick={toggleRun} data-slip-launch>
            {editing ? <Play className="size-5" fill="currentColor" strokeWidth={1.5} /> : <Pencil className="size-5" strokeWidth={2} />}
            <span>{editing ? say("launch") : say("edit")}</span>
          </button>
          <div className="slip-dock-side is-right">
            <button type="button" className={cn("slip-tool", mode === "daily" && "is-on")} aria-pressed={mode === "daily"} aria-label={say("canyon.daily")} title={say("canyon.daily")} onClick={() => onStage(mode === "daily" ? "endless" : "daily", mode === "daily" ? firstOpenStage() : stage)} data-slip-daily>
              <CalendarDays className="size-4.5" strokeWidth={2} />
            </button>
            {mode === "endless" && (
              <div className="slip-stages">
                <button type="button" className="slip-tool" aria-label={say("prev")} disabled={stage === 0} onClick={() => onStage(mode, stage - 1)}><ChevronLeft className="size-4.5" strokeWidth={2.2} /></button>
                <span>{stage + 1}</span>
                <button type="button" className="slip-tool" aria-label={say("next")} onClick={() => onStage(mode, stage + 1)} data-slip-next><ChevronRight className="size-4.5" strokeWidth={2.2} /></button>
              </div>
            )}
          </div>
        </div>
      </div>

      {result && (
        <GameResultModal
          open title={say(result.count === 3 ? "result.gold" : "result.clear")} subtitle={name} scoreLabel={say("result.score")} scoreText={fmtNumber(result.score)}
          grade={gradeFor(result.count)} isNewBest={result.best} sharePayload={share} onPlayAgain={refine} playAgainLabel={say("result.refine")}
          stats={[
            { label: say("result.time"), value: seconds(result.time) },
            { label: say("clay"), value: fmtFixedPercent(result.clay, 0) },
            { label: say("result.peakG"), value: fmtFixed(result.peakG, 1) },
          ]}
          extraContent={(
            <div className={cn("slip-result", !gold && "is-no-gold")}>
              {gold && <img src={trophyUrl} alt="" className="slip-trophy" />}
              <ul>
                {goals.map(({ id, Icon, label, text }) => (
                  <li key={id} className={cn(result.medals[id] && "is-won")}>
                    <Icon className="size-4" strokeWidth={2.2} aria-hidden="true" /><b>{label}</b><span>{id === "chain" ? `×${result.streak}` : text}</span>
                  </li>
                ))}
              </ul>
              <p>{ghostKey === "result.ghostTie" ? say(ghostKey) : say(ghostKey, { s: fmtFixed(Math.abs(ghostGap), 2) })}</p>
              <button type="button" className="slip-next" onClick={() => onStage("endless", mode === "daily" ? firstOpenStage() : stage + 1)} data-slip-result-next>
                <span>{say("next")}</span><ChevronRight className="size-4" strokeWidth={2.2} />
              </button>
            </div>
          )}
        />
      )}
    </>
  );
}

export function SlipstreamGame({ initialMode = "endless" }: { initialMode?: Mode }) {
  const [at, setAt] = useState<{ mode: Mode; stage: number }>(() => ({ mode: initialMode, stage: firstOpenStage() }));
  const [renderer, setRenderer] = useState<SlipstreamRenderer | null>(null);
  const course = useMemo(() => (at.mode === "daily" ? dailyCanyon() : courseForStage(at.stage)), [at]);

  useEffect(() => {
    let live = true;
    void loadArt({ backdrop: backdropUrl, sled: sledUrl, ring: ringUrl, monolith: monolithUrl }).then((art) => {
      if (live) setRenderer(new SlipstreamRenderer(art));
    });
    gameAudio.startAmbient("observatory");
    return () => {
      live = false;
      gameAudio.stopAmbient();
    };
  }, []);

  return (
    <GameStageShell className="slip-shell" gameSlug={SLUG}>
      <Canyon key={`${at.mode}-${course.id}`} course={course} mode={at.mode} stage={at.stage} renderer={renderer} onStage={(mode, stage) => { gameAudio.playUiTick("card"); setAt({ mode, stage }); }} />
    </GameStageShell>
  );
}
