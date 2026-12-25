// Aether Drift (`/games/aether-drift`): glide a brass and linen sailplane through a visible 3D wind field.
// This file owns input, run state and the HUD; flight.ts owns the physics and world.ts the picture.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Camera, ChevronLeft, Menu, RotateCcw, Volume2, VolumeX } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { fmtFixed, useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { isHeroCaptureMode, loadGameProgress, saveGameProgress } from "../shared3d/studio3d";
import "../shared3d/studio3d.css";
import { AetherAudio } from "./audio";
import { EN, PT, fill, formatClock, type Copy } from "./copy";
import { EntryScreen, Stars, type Selection } from "./entry-screen";
import {
  COURSES,
  MISS_PENALTY,
  PHYSICS_STEP,
  autopilot,
  clamp,
  courseById,
  createRun,
  runTime,
  starsFor,
  stepRun,
  type CourseId,
  type FlightInput,
  type Run,
  type RunEvent,
} from "./flight";
import { AetherWorld } from "./world";
import "./aether-drift.css";

type Phase = "menu" | "flying" | "paused" | "finished";
type Air = "glide" | "thermal" | "curl" | "shear" | "mist" | "stall";

interface Progress {
  best: Partial<Record<CourseId, number>>;
  last: Selection;
  muted: boolean;
  inverted: boolean;
}

interface Result {
  course: CourseId;
  time: number;
  missed: number;
  stars: number;
  record: boolean;
}

const PROGRESS_KEY = "etude.games.aether-drift.v1";
const NO_PROGRESS: Progress = { best: {}, last: "crossing", muted: false, inverted: false };

/** Drag distance, in CSS pixels, for full deflection. */
const STICK_REACH = 78;
const KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]);

function readAir(run: Run): Air {
  const { sample, stall } = run.glider;
  if (stall > 0.35) return "stall";
  if (sample.curl > 0.25) return "curl";
  if (sample.thermal > 0.18) return "thermal";
  if (sample.mist > 0.3) return "mist";
  if (sample.shear > 0.3) return "shear";
  return "glide";
}

export function AetherDriftGame() {
  const { locale } = useI18n();
  const copy: Copy = locale.startsWith("pt") ? PT : EN;
  const [hero] = useState(isHeroCaptureMode);
  const [progress, setProgress] = useState<Progress>(() => loadGameProgress(PROGRESS_KEY, NO_PROGRESS));
  const [selected, setSelected] = useState<Selection>(() => (COURSES.some((c) => c.id === progress.last) || progress.last === "free" ? progress.last : "crossing"));
  const [phase, setPhase] = useState<Phase>("menu");
  const [picking, setPicking] = useState(false);
  const [flown, setFlown] = useState<Selection>("free");
  const [result, setResult] = useState<Result | null>(null);
  const [failed, setFailed] = useState(false);
  /** Bumped when the browser hands back a lost WebGL context, to rebuild the world. */
  const [generation, setGeneration] = useState(0);
  const [coarse] = useState(() => window.matchMedia("(pointer: coarse)").matches);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<AetherWorld | null>(null);
  const audioRef = useRef<AetherAudio | null>(null);
  const runRef = useRef<Run>(createRun(null));
  const phaseRef = useRef<Phase>("menu");
  const keysRef = useRef(new Set<string>());
  const stickRef = useRef({ pointer: -1, x0: 0, y0: 0, bank: 0, pitch: 0 });
  const tuckRef = useRef(false);
  const progressRef = useRef(progress);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const clockRef = useRef<HTMLSpanElement>(null);
  const ringsRef = useRef<HTMLSpanElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const climbRef = useRef<HTMLSpanElement>(null);
  const airRef = useRef<HTMLSpanElement>(null);
  const pointerRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLDivElement>(null);
  const stickViewRef = useRef<HTMLDivElement>(null);
  const knobRef = useRef<HTMLElement>(null);
  const noteTimer = useRef(0);

  const enter = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
    setPicking(false);
    keysRef.current.clear();
    tuckRef.current = false;
    if (next !== "flying") audioRef.current?.hush();
  }, []);

  const save = useCallback((patch: Partial<Progress>) => {
    const next = { ...progressRef.current, ...patch };
    progressRef.current = next;
    setProgress(next);
    saveGameProgress(PROGRESS_KEY, next);
  }, []);

  const note = useCallback((text: string, hold = 1400) => {
    const el = noteRef.current;
    if (!el) return;
    el.textContent = text;
    el.dataset.on = "true";
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => {
      el.dataset.on = "false";
    }, hold);
  }, []);

  const start = useCallback(
    (which: Selection) => {
      const world = worldRef.current;
      if (!world) return;
      const course = which === "free" ? null : courseById(which);
      runRef.current = createRun(course);
      world.setCourse(course);
      world.setNextRing(0);
      world.cameraMode = "chase";
      world.snap(runRef.current.glider);
      stickRef.current = { pointer: -1, x0: 0, y0: 0, bank: 0, pitch: 0 };
      audioRef.current?.unlock();
      setSelected(which);
      setFlown(which);
      save({ last: which });
      enter("flying");
      canvasRef.current?.focus();
      if (coarse && !Object.keys(progressRef.current.best).length) note(copyRef.current.drag, 3600);
    },
    [coarse, enter, note, save],
  );

  const handleEvents = useCallback(
    (events: RunEvent[]) => {
      const run = runRef.current;
      const world = worldRef.current;
      const audio = audioRef.current;
      for (const e of events) {
        if (e.type === "ring") {
          world?.ringHit(e.index, run.glider.velocity);
          world?.setNextRing(run.next);
          audio?.ring(e.combo);
          haptic("medium");
          if (e.missed) note(fill(copyRef.current.missed, e.missed * MISS_PENALTY));
        } else if (e.type === "miss") {
          world?.setNextRing(run.next);
          audio?.miss();
          note(fill(copyRef.current.missed, MISS_PENALTY));
        } else if (e.type === "bump") {
          world?.kick(0.35);
          audio?.bump();
          haptic("soft");
        } else if (run.course) {
          const id = run.course.id;
          const before = progressRef.current.best[id];
          const record = before === undefined || e.time < before;
          if (record) save({ best: { ...progressRef.current.best, [id]: e.time } });
          setResult({ course: id, time: e.time, missed: run.missed, stars: starsFor(run.course, e.time), record });
          enter("finished");
          audio?.finish();
          haptic("success");
          if (world) world.cameraMode = "title";
        }
      }
    },
    [enter, note, save],
  );

  // World, frame loop and teardown.
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    let world: AetherWorld;
    try {
      world = new AetherWorld(canvas, {
        width: stage.clientWidth,
        height: stage.clientHeight,
        light: window.matchMedia("(pointer: coarse)").matches && !hero,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      });
    } catch (error) {
      console.error("Aether Drift could not start WebGL", error);
      setFailed(true);
      return;
    }
    worldRef.current = world;
    const audio = new AetherAudio();
    audio.setMuted(progressRef.current.muted);
    audioRef.current = audio;

    if (hero) {
      world.enterHero();
    } else {
      // After a lost context the run in progress carries on in the rebuilt world.
      const run = runRef.current;
      const cruising = phaseRef.current === "flying" || phaseRef.current === "paused";
      world.setCourse(run.course);
      world.setNextRing(run.next);
      world.cameraMode = cruising ? "chase" : "title";
      world.snap(run.glider);
      world.update(run.glider, { pitch: 0, bank: 0 }, 0, false);
      if (phaseRef.current === "flying") enter("paused");
    }
    const lost = (e: Event) => {
      e.preventDefault();
      teardown();
    };
    const restored = () => setGeneration((n) => n + 1);
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);

    const input: FlightInput = { pitch: 0, bank: 0, tuck: false };
    const readInput = (): FlightInput => {
      const keys = keysRef.current;
      const held = (a: string, b: string) => (keys.has(a) || keys.has(b) ? 1 : 0);
      const flip = progressRef.current.inverted ? -1 : 1;
      const stick = stickRef.current;
      input.bank = clamp(held("KeyD", "ArrowRight") - held("KeyA", "ArrowLeft") + stick.bank, -1, 1);
      input.pitch = clamp((held("KeyS", "ArrowDown") - held("KeyW", "ArrowUp")) * flip + stick.pitch * flip, -1, 1);
      input.tuck = keys.has("Space") || tuckRef.current;
      return input;
    };

    const events: RunEvent[] = [];
    let hudAt = 0;
    const drawHud = (now: number) => {
      const run = runRef.current;
      const g = run.glider;
      if (clockRef.current) clockRef.current.textContent = formatClock(run.course ? runTime(run) : run.clock);
      if (ringsRef.current && run.course) ringsRef.current.textContent = `${run.next}/${run.course.rings.length}`;
      if (now - hudAt < 90) return;
      hudAt = now;
      const climb = g.velocity.y;
      if (speedRef.current) speedRef.current.textContent = fmtFixed(g.airspeed, 0);
      if (climbRef.current) climbRef.current.textContent = `${climb >= 0.5 ? "↑ " : climb <= -0.5 ? "↓ " : ""}${fmtFixed(Math.abs(climb), 0)}`;
      const air = readAir(run);
      if (airRef.current && airRef.current.dataset.air !== air) {
        airRef.current.dataset.air = air;
        airRef.current.textContent = copyRef.current[air];
      }
    };
    const drawPointer = () => {
      const el = pointerRef.current;
      if (!el) return;
      const run = runRef.current;
      const ring = run.course?.rings[run.next];
      if (!ring || phaseRef.current !== "flying") {
        el.style.opacity = "0";
        return;
      }
      const at = world.project(ring.center);
      const seen = !at.behind && at.x > 0.04 && at.x < 0.96 && at.y > 0.06 && at.y < 0.94;
      el.style.opacity = seen ? "0" : "1";
      if (seen) return;
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      const flip = at.behind ? -1 : 1;
      const dx = (at.x - 0.5) * w * flip;
      const dy = (at.y - 0.5) * h * flip;
      const scale = Math.min((w / 2 - 38) / Math.max(1, Math.abs(dx)), (h / 2 - 84) / Math.max(1, Math.abs(dy)));
      el.style.transform = `translate(${w / 2 + dx * scale}px, ${h / 2 + dy * scale}px) rotate(${Math.atan2(dy, dx)}rad)`;
    };

    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now: number) {
      frame = requestAnimationFrame(tick);
      // The first frame can be stamped before `last` was read, so never let time run backwards.
      const elapsed = Math.max(0, (now - last) / 1000);
      last = now;
      const dt = Math.min(elapsed, 0.05);
      if (hero) {
        world.updateHero(dt);
        world.render();
        stage.dataset.ready = "true";
        return;
      }
      const state = phaseRef.current;
      if (state === "paused") {
        world.render();
        return;
      }
      const run = runRef.current;
      const control = state === "flying" ? readInput() : autopilot(run);
      const steps = Math.max(1, Math.ceil(dt / PHYSICS_STEP));
      events.length = 0;
      for (let k = 0; k < steps; k++) stepRun(run, control, dt / steps, events);
      if (!run.course && state === "flying") run.clock += dt;
      if (events.length && state === "flying") handleEvents(events);
      world.update(run.glider, control, dt, true);
      world.render();
      world.adapt(elapsed);
      if (state === "flying") {
        const { sample, airspeed, tuck } = run.glider;
        audio.update({ airspeed, tuck, thermal: sample.thermal, curl: sample.curl, mist: sample.mist });
        drawHud(now);
      }
      drawPointer();
    });

    const observer = new ResizeObserver(() => world.resize(stage.clientWidth, stage.clientHeight));
    observer.observe(stage);
    // Runs as soon as the context goes: its objects can't be freed once a new context has taken its place.
    let live = true;
    function teardown() {
      if (!live) return;
      live = false;
      cancelAnimationFrame(frame);
      window.clearTimeout(noteTimer.current);
      observer.disconnect();
      audio.dispose();
      world.dispose();
      worldRef.current = null;
      audioRef.current = null;
    }
    return () => {
      teardown();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
    };
  }, [enter, generation, handleEvents, hero]);

  useEffect(() => {
    if (hero) return;
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
    const down = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || typing(e)) return;
      const state = phaseRef.current;
      if (e.code === "Escape" && (state === "flying" || state === "paused")) {
        e.preventDefault();
        enter(state === "flying" ? "paused" : "flying");
        return;
      }
      if (e.code === "KeyR" && !e.repeat && state !== "menu") {
        const course = runRef.current.course;
        start(course ? course.id : "free");
        return;
      }
      if (state === "menu" && e.code === "Enter" && !(e.target instanceof HTMLButtonElement)) {
        start(selectedRef.current);
        return;
      }
      if (state !== "flying") return;
      if (e.code === "KeyC" && !e.repeat && worldRef.current) {
        worldRef.current.cameraMode = worldRef.current.cameraMode === "chase" ? "cinematic" : "chase";
      } else if (KEYS.has(e.code)) {
        e.preventDefault();
        keysRef.current.add(e.code);
      }
    };
    const up = (e: KeyboardEvent) => keysRef.current.delete(e.code);
    const away = () => {
      keysRef.current.clear();
      tuckRef.current = false;
    };
    const visibility = () => {
      if (document.hidden) {
        away();
        if (phaseRef.current === "flying") enter("paused");
        audioRef.current?.suspend();
      } else {
        audioRef.current?.resume();
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enter, hero, start]);

  const drawStick = (on: boolean) => {
    const view = stickViewRef.current;
    const stick = stickRef.current;
    if (!view) return;
    view.dataset.on = String(on);
    if (!on) return;
    view.style.left = `${stick.x0}px`;
    view.style.top = `${stick.y0}px`;
    if (knobRef.current) knobRef.current.style.transform = `translate(${stick.bank * 46}px, ${-stick.pitch * 46}px)`;
  };
  const stickDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (phaseRef.current !== "flying" || stickRef.current.pointer !== -1 || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const box = e.currentTarget.getBoundingClientRect();
    stickRef.current = { pointer: e.pointerId, x0: e.clientX - box.left, y0: e.clientY - box.top, bank: 0, pitch: 0 };
    drawStick(true);
  };
  const stickMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const stick = stickRef.current;
    if (stick.pointer !== e.pointerId) return;
    const box = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - box.left - stick.x0) / STICK_REACH;
    const dy = (stick.y0 - (e.clientY - box.top)) / STICK_REACH;
    // Pull the anchor along once the thumb outruns it, so reversing always responds at once.
    const d = Math.hypot(dx, dy);
    if (d > 1.15) {
      stick.x0 += dx * STICK_REACH * (1 - 1.15 / d);
      stick.y0 -= dy * STICK_REACH * (1 - 1.15 / d);
    }
    const shape = (v: number) => Math.sign(v) * Math.min(1, Math.abs(v)) ** 1.35;
    stick.bank = shape(d > 1.15 ? (dx * 1.15) / d : dx);
    stick.pitch = shape(d > 1.15 ? (dy * 1.15) / d : dy);
    drawStick(true);
  };
  const stickUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (stickRef.current.pointer !== e.pointerId) return;
    stickRef.current = { pointer: -1, x0: 0, y0: 0, bank: 0, pitch: 0 };
    drawStick(false);
  };

  const toggleMute = () => {
    const muted = !progressRef.current.muted;
    audioRef.current?.unlock();
    audioRef.current?.setMuted(muted);
    save({ muted });
  };
  const holdTuck = (e: ReactPointerEvent<HTMLButtonElement>, held: boolean) => {
    if (held) e.currentTarget.setPointerCapture(e.pointerId);
    tuckRef.current = held;
    e.currentTarget.dataset.held = String(held);
  };

  if (failed) {
    return (
      <div className="s3d-stage aether-stage">
        <div className="s3d-overlay-center aether-overlay">
          <div className="aether-entry">
            <h1 className="aether-title">Aether Drift</h1>
            <p className="aether-lead">{copy.unsupported}</p>
            <button type="button" className="s3d-btn-primary aether-primary" onClick={() => navigate("/games")}>
              {copy.back}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const resumable = phase === "paused" && selected === flown;
  const nextCourse = result ? COURSES[COURSES.findIndex((c) => c.id === result.course) + 1] : undefined;
  return (
    <div ref={stageRef} className="s3d-stage aether-stage">
      <canvas
        ref={canvasRef}
        className="s3d-canvas"
        tabIndex={-1}
        aria-label="Aether Drift"
        onPointerDown={stickDown}
        onPointerMove={stickMove}
        onPointerUp={stickUp}
        onPointerCancel={stickUp}
        onLostPointerCapture={stickUp}
      />
      {!hero && (
        <>
          <div className="s3d-hud-top">
            <div className="s3d-hud-group">
              <button type="button" className="s3d-pill s3d-pill-icon" aria-label={copy.back} title={copy.back} onClick={() => navigate("/games")}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              {phase === "flying" && (
                <div className="s3d-pill s3d-pill-static aether-status">
                  <span className="aether-hide-narrow">{copy[flown]}</span>
                  <span className="aether-dot aether-hide-narrow" aria-hidden>·</span>
                  {flown !== "free" && (
                    <>
                      <span ref={ringsRef} className="aether-num" title={copy.rings} />
                      <span className="aether-dot" aria-hidden>·</span>
                    </>
                  )}
                  <span ref={clockRef} className="aether-num" />
                </div>
              )}
            </div>
            <div className="s3d-hud-group">
              {phase === "flying" && (
                <>
                  <button type="button" className="s3d-pill s3d-pill-icon" aria-label={copy.restart} title={copy.restart} onClick={() => start(flown)}>
                    <RotateCcw size={16} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="s3d-pill s3d-pill-icon"
                    aria-label={copy.camera}
                    title={copy.camera}
                    onClick={() => {
                      if (worldRef.current) worldRef.current.cameraMode = worldRef.current.cameraMode === "chase" ? "cinematic" : "chase";
                      canvasRef.current?.focus();
                    }}
                  >
                    <Camera size={16} aria-hidden />
                  </button>
                  <button type="button" className="s3d-pill s3d-pill-icon" aria-label={copy.menu} title={copy.menu} onClick={() => enter("paused")}>
                    <Menu size={16} aria-hidden />
                  </button>
                </>
              )}
              <button type="button" className="s3d-pill s3d-pill-icon" aria-label={progress.muted ? copy.unmute : copy.mute} title={progress.muted ? copy.unmute : copy.mute} onClick={toggleMute}>
                {progress.muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
              </button>
            </div>
          </div>

          <div ref={pointerRef} className="aether-pointer" aria-hidden>
            <svg width="36" height="36" viewBox="0 0 36 36">
              <path d="M12 7 L25 18 L12 29" fill="none" stroke="#5c3206" strokeOpacity="0.45" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M12 7 L25 18 L12 29" fill="none" stroke="#ffc35c" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div ref={noteRef} className="aether-note" role="status" />
          <div ref={stickViewRef} className="aether-stick" aria-hidden>
            <i ref={knobRef} />
          </div>

          {phase === "flying" && (
            <>
              <div className="s3d-hud-bottom aether-bottom">
                <div className="aether-vario">
                  <span className="aether-read">
                    <span ref={speedRef} className="aether-num" /> m/s
                  </span>
                  <span className="aether-dot" aria-hidden>·</span>
                  <span className="aether-read">
                    <span ref={climbRef} className="aether-num" /> m/s
                  </span>
                  <span className="aether-dot" aria-hidden>·</span>
                  <span ref={airRef} className="aether-air" data-air="">
                    {copy.glide}
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="aether-tuck"
                onPointerDown={(e) => holdTuck(e, true)}
                onPointerUp={(e) => holdTuck(e, false)}
                onPointerCancel={(e) => holdTuck(e, false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                {copy.tuck}
              </button>
            </>
          )}

          {(phase === "menu" || phase === "paused") && (
            <EntryScreen
              copy={copy}
              paused={phase === "paused"}
              resumable={resumable}
              coarse={coarse}
              picking={picking}
              selected={selected}
              best={progress.best}
              inverted={progress.inverted}
              onPicking={setPicking}
              onSelect={setSelected}
              onInvert={() => save({ inverted: !progress.inverted })}
              onFly={() => {
                if (!resumable) return start(selected);
                audioRef.current?.unlock();
                enter("flying");
                canvasRef.current?.focus();
              }}
            />
          )}

          {phase === "finished" && result && (
            <div className="s3d-overlay-center aether-overlay">
              <section className="aether-entry" aria-label={copy.finished}>
                <h1 className="aether-title aether-title-small">{copy[result.course]}</h1>
                <p className={cn("aether-result", "aether-num")}>
                  {formatClock(result.time)}
                  <small>{result.record ? copy.record : `${copy.best} ${formatClock(progress.best[result.course] ?? result.time)}`}</small>
                </p>
                <p className="aether-lead">
                  <Stars count={result.stars} label={fill(copy.starsLabel, result.stars)} size={24} />
                  {result.missed > 0 && <span> {fill(copy.missedCount, result.missed)}</span>}
                </p>
                <div className="aether-actions">
                  {nextCourse && (
                    <button type="button" className="s3d-btn-primary aether-primary" onClick={() => start(nextCourse.id)}>
                      {copy.next}
                    </button>
                  )}
                  <button type="button" className={nextCourse ? "s3d-btn-ghost aether-ghost" : "s3d-btn-primary aether-primary"} onClick={() => start(result.course)}>
                    {copy.again}
                  </button>
                  <button type="button" className="s3d-btn-ghost aether-ghost" onClick={() => { enter("menu"); setPicking(true); }}>
                    {copy.courses}
                  </button>
                </div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default AetherDriftGame;
