// SONORA (`/games/sonora`): tune crystal bells in a sunken cathedral until their waves stand still.
// React owns the quiet HUD and progress; world.ts owns the sanctuary and the play session.

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { ArrowRight, Check, ChevronLeft, ListMusic, Lock, Minus, Music, Plus, Volume2, VolumeX, Waves } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { navigate } from "@/lib/router";
import { isHeroCaptureMode, loadGameProgress, saveGameProgress } from "../shared3d/studio3d";
import "../shared3d/studio3d.css";
import { CHAMBERS, COMPOSER_PRESETS } from "./acoustics";
import { SonoraAudio } from "./audio";
import { distanceText } from "./guidance";
import { SonoraWorld, type HudState } from "./world";
import "./sonora.css";

interface Progress {
  done: string[];
  muted: boolean;
}

type Phase = "title" | "play" | "complete" | "composer";

const PROGRESS_KEY = "etude.games.sonora.v1";
const HERO_CHAMBER = 2;
const EMPTY_HUD: HudState = { stage: 0, guidance: null, active: null };

function readProgress(): Progress {
  const raw = loadGameProgress<Progress>(PROGRESS_KEY, { done: [], muted: false });
  const ids = new Set(CHAMBERS.map((c) => c.id));
  return { done: Array.isArray(raw.done) ? raw.done.filter((id) => ids.has(id)) : [], muted: raw.muted === true };
}

/** The first chamber still unsolved, or the first one when all are done. */
function resumeIndex(done: readonly string[]): number {
  const i = CHAMBERS.findIndex((c) => !done.includes(c.id));
  return i < 0 ? 0 : i;
}

/** A clicked button must not take focus, or the next Space would press it again instead of ringing the bell. */
const keepKeys = (e: ReactMouseEvent) => e.preventDefault();

export function SonoraGame() {
  const [hero] = useState(isHeroCaptureMode);
  const [progress, setProgress] = useState(readProgress);
  const [phase, setPhase] = useState<Phase>("title");
  const [index, setIndex] = useState(() => (hero ? HERO_CHAMBER : resumeIndex(progress.done)));
  const [preset, setPreset] = useState(0);
  const [hud, setHud] = useState<HudState>(EMPTY_HUD);
  const [menu, setMenu] = useState(false);
  const [failed, setFailed] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const petalsRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const worldRef = useRef<SonoraWorld | null>(null);
  const audioRef = useRef<SonoraAudio | null>(null);
  // Bumped when the browser hands back a lost WebGL context, which rebuilds the world from scratch.
  const [epoch, setEpoch] = useState(0);
  const sceneRef = useRef({ index, preset, composing: false });
  const [startMuted] = useState(progress.muted);

  useEffect(() => saveGameProgress(PROGRESS_KEY, progress), [progress]);

  useEffect(() => {
    sceneRef.current = { index, preset, composing: phase === "composer" };
  }, [index, preset, phase]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const audio = new SonoraAudio(startMuted || hero);
    let world: SonoraWorld;
    try {
      world = new SonoraWorld({
        canvas,
        audio,
        hero,
        width: stage.clientWidth,
        height: stage.clientHeight,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        onHud: setHud,
        onStage: () => haptic("medium"),
        onComplete: (done) => {
          haptic("success");
          const id = CHAMBERS[done]?.id;
          if (id) setProgress((p) => (p.done.includes(id) ? p : { ...p, done: [...p.done, id] }));
          setPhase("complete");
        },
        onPetals: (at) => {
          const el = petalsRef.current;
          if (!el) return;
          el.dataset.show = at ? "true" : "false";
          if (!at) return;
          const half = el.offsetWidth / 2 + 10;
          const x = Math.min(stage.clientWidth - half, Math.max(half, at.x));
          const tall = el.offsetHeight;
          const floor = stage.clientHeight - (footRef.current?.offsetHeight ?? 0) - tall - 34;
          const y = Math.min(floor, Math.max(68, at.y - tall - 8));
          el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translateX(-50%)`;
        },
      });
    } catch (error) {
      console.error("SONORA could not start WebGL", error);
      audio.dispose();
      setFailed(true);
      return;
    }
    worldRef.current = world;
    audioRef.current = audio;
    const scene = sceneRef.current;
    const garden = COMPOSER_PRESETS[scene.preset];
    if (scene.composing && garden) world.loadComposer(garden);
    else world.loadChamber(scene.index);
    const restored = () => {
      setHud(EMPTY_HUD);
      setPhase((p) => (p === "complete" ? "play" : p));
      setEpoch((n) => n + 1);
    };
    canvas.addEventListener("webglcontextrestored", restored);
    world.start();
    const observer = new ResizeObserver(() => world.resize(stage.clientWidth, stage.clientHeight));
    observer.observe(stage);
    return () => {
      observer.disconnect();
      canvas.removeEventListener("webglcontextrestored", restored);
      world.dispose();
      audio.dispose();
      worldRef.current = null;
      audioRef.current = null;
    };
  }, [hero, startMuted, epoch]);

  useEffect(() => {
    worldRef.current?.setEnabled(phase !== "title" && !menu && !hero);
  }, [phase, menu, hero, epoch]);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("[aria-current='true']")?.focus();
    const close = (e: PointerEvent) => {
      const at = e.target instanceof Node ? e.target : null;
      if (!menuRef.current?.contains(at) && !menuButtonRef.current?.contains(at)) setMenu(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setMenu(false);
      menuButtonRef.current?.focus();
    };
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [menu]);

  const enter = useCallback((next: number) => {
    audioRef.current?.unlock();
    worldRef.current?.loadChamber(next);
    setIndex(next);
    setHud(EMPTY_HUD);
    setPhase("play");
    setMenu(false);
  }, []);

  const begin = () => {
    // The opening chamber is already on screen behind the title, so just hand over control.
    audioRef.current?.unlock();
    setPhase("play");
  };

  const compose = (which: number) => {
    const next = COMPOSER_PRESETS[which];
    if (!next) return;
    audioRef.current?.unlock();
    worldRef.current?.loadComposer(next);
    setPreset(which);
    setHud(EMPTY_HUD);
    setPhase("composer");
    setMenu(false);
  };

  const toggleSound = () => {
    const muted = !progress.muted;
    audioRef.current?.unlock();
    audioRef.current?.setMuted(muted);
    setProgress((p) => ({ ...p, muted }));
  };

  const tune = (dir: 1 | -1) => {
    haptic("selection");
    audioRef.current?.unlock();
    worldRef.current?.tuneActive(dir);
  };

  const chamber = CHAMBERS[index] ?? CHAMBERS[0]!;
  const composing = phase === "composer";
  const stage = chamber.stages[Math.min(hud.stage, chamber.stages.length - 1)];
  const reached = resumeIndex(progress.done);
  const allDone = progress.done.length === CHAMBERS.length;
  const guidance = hud.guidance;
  const harmony = guidance?.harmony;
  // A lone note says nothing about the goal, so the bar names it and gives the hint until an interval sounds.
  const interval = harmony !== undefined && harmony !== null && harmony.ratio !== "1:1";
  const mood = !interval ? "quiet" : guidance?.matched ? "still" : guidance?.rough ? "rough" : "near";
  const active = hud.active;
  const shown = phase !== "title";

  if (failed) {
    return (
      <div className="s3d-stage sonora">
        <div className="s3d-overlay-center">
          <div className="s3d-title-card">
            <h1 className="s3d-title">SONORA</h1>
            <p className="s3d-lead">This world needs WebGL 2, which isn't available here. Turn on hardware acceleration and try again.</p>
            <div className="s3d-btn-row">
              <button type="button" className="s3d-btn-primary" onClick={() => location.reload()}>Try again</button>
              <button type="button" className="s3d-btn-ghost" onClick={() => navigate("/games")}>Back to games</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={stageRef} className="s3d-stage sonora" data-phase={phase}>
      <canvas ref={canvasRef} className="s3d-canvas" aria-label="An underwater coral cathedral with crystal bells" />
      {!hero && (
        <>
          <div className="s3d-hud-top">
            <div className="s3d-hud-group">
              <button type="button" className="s3d-pill s3d-pill-icon" aria-label="Back to games" onClick={() => navigate("/games")}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              {shown && (
                <button ref={menuButtonRef} type="button" className="s3d-pill sonora-chamber" aria-expanded={menu} aria-controls="sonora-chambers" onClick={() => setMenu((m) => !m)}>
                  <ListMusic size={15} aria-hidden />
                  <span>{composing ? "Free Reef Composer" : `${index + 1}. ${chamber.title}`}</span>
                </button>
              )}
            </div>
            <div className="s3d-hud-group">
              {shown && (
                <button type="button" className="s3d-pill" aria-label={composing ? "Play every bell" : "Hear the target harmony"} onMouseDown={keepKeys} onClick={() => { audioRef.current?.unlock(); worldRef.current?.playReference(); }}>
                  <Music size={15} aria-hidden />
                  <span>{composing ? "Play all" : "Target"}</span>
                </button>
              )}
              <button type="button" className="s3d-pill s3d-pill-icon" aria-label={progress.muted ? "Turn sound on" : "Turn sound off"} aria-pressed={progress.muted} onMouseDown={keepKeys} onClick={toggleSound}>
                {progress.muted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
              </button>
            </div>
          </div>

          {menu && (
            <div ref={menuRef} id="sonora-chambers" className="sonora-menu">
              {CHAMBERS.map((c, i) => {
                const done = progress.done.includes(c.id);
                const locked = !done && !allDone && i > reached;
                return (
                  <button key={c.id} type="button" disabled={locked} aria-current={!composing && i === index} onClick={() => enter(i)}>
                    <span className="sonora-menu-n">{i + 1}</span>
                    <span>{c.title}</span>
                    {done ? <Check size={15} aria-label="Solved" /> : locked ? <Lock size={13} aria-label="Locked" /> : null}
                  </button>
                );
              })}
              <button type="button" aria-current={composing} onClick={() => compose(preset)}>
                <span className="sonora-menu-n"><Waves size={14} aria-hidden /></span>
                <span>Free Reef Composer</span>
              </button>
            </div>
          )}

          <div ref={petalsRef} className="sonora-petals" data-show="false" role="group" aria-label="Tune this bell" onMouseDown={keepKeys}>
            <button type="button" aria-label="Lower the pitch" disabled={!active?.canLower} onClick={() => tune(-1)}>
              <Minus size={19} aria-hidden />
            </button>
            <span className="sonora-note">
              <strong>{active?.note ?? ""}</strong>
              <small>{active ? `${active.hz.toFixed(1)} Hz` : ""}</small>
            </span>
            <button type="button" aria-label="Raise the pitch" disabled={!active?.canRaise} onClick={() => tune(1)}>
              <Plus size={19} aria-hidden />
            </button>
          </div>

          {shown && (
            <div ref={footRef} className="sonora-foot">
              {(phase === "play" || composing) && (
                <div className="sonora-bar" data-mood={mood} data-empty={composing && !harmony ? "true" : "false"}>
                  <p className="sonora-now" role="status">
                    {harmony && (interval || composing) ? (
                      <>
                        <span>{harmony.notes}</span>
                        <strong>{harmony.name}</strong>
                        {interval && <span>({harmony.ratio})</span>}
                        {mood === "rough" && <span className="sonora-beat">{harmony.beatHz.toFixed(1)} Hz beat</span>}
                      </>
                    ) : stage && !composing ? (
                      <>
                        <strong>{stage.label}</strong>
                        <span>{stage.ratio}</span>
                      </>
                    ) : null}
                  </p>
                  {phase === "play" && stage && (
                    <p className="sonora-aim">
                      {guidance?.matched && interval ? (
                        <span>{guidance.rough ? "That is the harmony" : "The wave stands still"}</span>
                      ) : !interval ? (
                        <span>{stage.hint} Tap any bell to tune.</span>
                      ) : (
                        <>
                          <span>Keep tuning to <b>{stage.label}</b> <em>{stage.ratio}</em></span>
                          {distanceText(guidance?.semitones ?? null) && <span className="sonora-far">{distanceText(guidance?.semitones ?? null)}</span>}
                        </>
                      )}
                      {chamber.stages.length > 1 && <span className="sonora-step">{Math.min(hud.stage + 1, chamber.stages.length)} of {chamber.stages.length}</span>}
                    </p>
                  )}
                  {composing && (
                    <div className="sonora-presets" role="group" aria-label="Scale">
                      {COMPOSER_PRESETS.map((p, i) => (
                        <button key={p.id} type="button" aria-pressed={i === preset} onClick={() => compose(i)}>{p.title}</button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {phase === "complete" && (
                <div className="sonora-goal sonora-done">
                  <div className="sonora-goal-head"><strong>{index === CHAMBERS.length - 1 ? "The whole reef is singing" : chamber.title}</strong></div>
                  <p>{chamber.lesson}</p>
                  <div className="sonora-done-row">
                    <button type="button" className="s3d-btn-ghost" onClick={() => enter(index)}>Play again</button>
                    {index < CHAMBERS.length - 1 ? (
                      <button type="button" className="s3d-btn-primary" onClick={() => enter(index + 1)}>Next chamber <ArrowRight size={16} aria-hidden /></button>
                    ) : (
                      <button type="button" className="s3d-btn-primary" onClick={() => compose(preset)}>Compose freely <ArrowRight size={16} aria-hidden /></button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {phase === "title" && (
            <div className="s3d-overlay-center sonora-title">
              <div className="sonora-title-inner">
                <h1>SONORA</h1>
                <p>A drowned cathedral has forgotten its music. Swim between the crystal bells and tune them until the light between them stands still.</p>
                <div className="s3d-btn-row">
                  <button type="button" className="s3d-btn-primary" onClick={begin}>{progress.done.length && !allDone ? `Continue to chamber ${index + 1}` : "Dive in"}</button>
                  <button type="button" className="s3d-btn-ghost" onClick={() => compose(preset)}>Free Reef Composer</button>
                </div>
                <p className="sonora-keys">
                  <span className="sonora-fine">WASD to swim, Q and E to tune, Space to ring, R to hear the target. Or click any bell.</span>
                  <span className="sonora-touch">Tap a bell to swim to it and ring it. Drag to look around.</span>
                </p>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default SonoraGame;
