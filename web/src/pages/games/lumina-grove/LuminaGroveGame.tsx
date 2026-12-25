// Lumina Grove (`/games/lumina-grove`): guide moonlight through a twilight forest with mirrors, prisms and lenses.

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Check, ChevronLeft, ChevronRight, Flame, LayoutGrid, Lock, RefreshCw, RotateCcw, RotateCw, Trash2, Volume2, VolumeX } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { isHeroCaptureMode, loadGameProgress, saveGameProgress } from "../shared3d/studio3d";
import "../shared3d/studio3d.css";
import { GroveAudio } from "./audio";
import { BANDS, BLUE, GREEN, LEVELS, RED, SANDBOX, SANDBOX_LIMIT, angleDelta, type Piece, type PieceKind, type TraceResult } from "./optics";
import { LuminaWorld } from "./world";
import "./lumina-grove.css";

const SAVE_KEY = "etude.games.lumina-grove.v1";
const SANDBOX_INDEX = LEVELS.length;
const HERO_LEVEL = 2;

interface Progress {
  /** Highest shrine index the player may enter. */
  unlocked: number;
  solved: string[];
  muted: boolean;
}

const EMPTY: Progress = { unlocked: 0, solved: [], muted: false };

const EN = {
  lead: "Bend the moonlight. Wake the lanterns.",
  begin: "Begin",
  resume: "Continue",
  sandbox: "Sandbox",
  shrines: "Shrines",
  close: "Close",
  back: "Back to games",
  reset: "Reset shrine",
  mute: "Mute",
  unmute: "Unmute",
  left: "Turn left",
  right: "Turn right",
  remove: "Remove",
  next: "Next shrine",
  play: "Open sandbox",
  finished: "The whole grove is awake",
  hintMouse: "Drag a mirror or crystal to turn it · WASD to walk · Q / E to turn",
  hintTouch: "Drag to walk · Drag the ring to turn",
  hintSandbox: "Drag to move · Drag the ring to turn",
  reflection: "Reflection",
  dispersion: "Dispersion",
  snell: "Snell's Law",
  total: "Total internal reflection",
  lens: "Convex lens",
  gate: "Dichroic gate",
  dark: "No light here yet",
  mirror: "Mirror",
  prism: "Prism",
  gateName: "Gate",
  lensName: "Lens",
  lit: (a: number, b: number) => `${a} of ${b} lanterns lit`,
  names: ["Moonlit Path", "Twin Hearths", "The First Prism", "Focus of Amber", "Autumn Crossroads", "Chromatic Choir", "Twilight Cathedral", "Solstice Crown"],
};

const PT: typeof EN = {
  lead: "Conduza o luar. Desperte as lanternas.",
  begin: "Começar",
  resume: "Continuar",
  sandbox: "Modo livre",
  shrines: "Santuários",
  close: "Fechar",
  back: "Voltar aos jogos",
  reset: "Reiniciar santuário",
  mute: "Silenciar",
  unmute: "Ativar som",
  left: "Girar para a esquerda",
  right: "Girar para a direita",
  remove: "Remover",
  next: "Próximo santuário",
  play: "Abrir modo livre",
  finished: "O bosque inteiro despertou",
  hintMouse: "Arraste um espelho ou cristal para girar · WASD para andar · Q / E para girar",
  hintTouch: "Arraste para andar · Arraste o anel para girar",
  hintSandbox: "Arraste para mover · Arraste o anel para girar",
  reflection: "Reflexão",
  dispersion: "Dispersão",
  snell: "Lei de Snell",
  total: "Reflexão interna total",
  lens: "Lente convexa",
  gate: "Portal dicroico",
  dark: "Ainda sem luz aqui",
  mirror: "Espelho",
  prism: "Prisma",
  gateName: "Portal",
  lensName: "Lente",
  lit: (a, b) => `${a} de ${b} lanternas acesas`,
  names: ["Trilha ao Luar", "Lareiras Gêmeas", "O Primeiro Prisma", "Foco de Âmbar", "Encruzilhada de Outono", "Coro Cromático", "Catedral do Crepúsculo", "Coroa do Solstício"],
};

const degrees = (rad: number) => `${((rad * 180) / Math.PI).toFixed(1)}°`;

/** One quiet line of real optics about the selected piece. */
function readout(trace: TraceResult, piece: Piece, s: typeof EN): string {
  const mine = trace.interactions.filter((i) => i.pieceId === piece.id && i.sub === 0);
  if (mine.length === 0) return s.dark;
  if (piece.kind === "prism") {
    const out = mine.filter((i) => i.kind === "refract-out");
    const entry = mine.find((i) => i.kind === "refract-in");
    if (new Set(out.map((i) => i.mask)).size === 3) return `${s.dispersion} · ${BANDS.map((b) => `${b.wavelengthNm}`).join(" / ")} nm`;
    if (out.length > 0 && entry) {
      const band = BANDS.find((b) => b.mask === out[0].mask) ?? BANDS[1];
      return `${s.snell} · n = ${band.n.toFixed(2)} · Δθ = ${degrees(Math.abs(angleDelta(out[0].dirOut, entry.dirIn)))}`;
    }
    return `${s.total} · θ > ${degrees(Math.asin(1 / BANDS[1].n))}`;
  }
  if (piece.kind === "lens") {
    const f = piece.focal ?? 3;
    return `${s.lens} · f = ${f.toFixed(1)} m · 1/f = ${(1 / f).toFixed(2)} D`;
  }
  const bounce = mine.find((i) => i.kind === "reflect");
  if (piece.kind === "gate") {
    const band = BANDS.find((b) => b.mask === piece.mask) ?? BANDS[0];
    return `${s.gate} · λ = ${band.wavelengthNm} nm`;
  }
  return bounce ? `${s.reflection} · θᵢ = θᵣ = ${degrees(bounce.thetaIn)}` : s.dark;
}

const KEY_MAP: Readonly<Record<string, string>> = {
  KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down", KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right", KeyQ: "ccw", KeyE: "cw",
};

function readProgress(): Progress {
  const p = loadGameProgress<Progress>(SAVE_KEY, EMPTY);
  return {
    unlocked: Number.isInteger(p.unlocked) ? Math.max(0, Math.min(LEVELS.length - 1, p.unlocked)) : 0,
    solved: Array.isArray(p.solved) ? p.solved.filter((id) => LEVELS.some((l) => l.id === id)) : [],
    muted: p.muted === true,
  };
}

const SPAWNS: readonly { kind: PieceKind; key: "mirror" | "prism" | "lensName" | "gateName"; mask?: number; swatch: string }[] = [
  { kind: "mirror", key: "mirror", swatch: "#e9e6ff" },
  { kind: "prism", key: "prism", swatch: "linear-gradient(90deg,#ff4a55,#3df08a,#4a9bff)" },
  { kind: "lens", key: "lensName", swatch: "#9fe4ff" },
  { kind: "gate", key: "gateName", mask: RED, swatch: "#ff4a55" },
  { kind: "gate", key: "gateName", mask: GREEN, swatch: "#3df08a" },
  { kind: "gate", key: "gateName", mask: BLUE, swatch: "#4a9bff" },
];

export function LuminaGroveGame() {
  const { locale } = useI18n();
  const s = locale.toLowerCase().startsWith("pt") ? PT : EN;
  const capture = useMemo(() => isHeroCaptureMode(), []);
  const [progress, setProgress] = useState<Progress>(readProgress);
  const [screen, setScreen] = useState<"title" | "play" | "picker">(capture ? "play" : "title");
  const [index, setIndex] = useState(() => (capture ? HERO_LEVEL : readProgress().unlocked));
  const [selected, setSelected] = useState<Piece | null>(null);
  const [trace, setTrace] = useState<TraceResult | null>(null);
  const [held, setHeld] = useState(false);
  const [won, setWon] = useState(false);
  const [touched, setTouched] = useState(false);
  const [veil, setVeil] = useState(false);
  const [failed, setFailed] = useState(false);
  // Bumped after a lost GPU context: a new canvas gets a fresh world on the same shrine.
  const [epoch, setEpoch] = useState(0);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const worldRef = useRef<LuminaWorld | null>(null);
  const audioRef = useRef<GroveAudio | null>(null);
  const indexRef = useRef(index);
  const screenRef = useRef(screen);
  const veilTimer = useRef(0);
  const spawnId = useRef(0);
  const coarse = useMemo(() => window.matchMedia("(pointer: coarse)").matches, []);

  const update = useCallback((change: (p: Progress) => Progress) => {
    setProgress((p) => {
      const next = change(p);
      saveGameProgress(SAVE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const audio = new GroveAudio(readProgress().muted);
    audioRef.current = audio;
    let world: LuminaWorld;
    let pending = 0;
    try {
      world = new LuminaWorld(canvas, {
        width: stage.clientWidth,
        height: stage.clientHeight,
        hero: capture,
        phone: Math.min(stage.clientWidth, stage.clientHeight) < 600,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        callbacks: {
          // The tracer can run every frame while a piece turns; React only needs the latest result once per frame.
          onOptics: (t, piece, isHeld) => {
            cancelAnimationFrame(pending);
            pending = requestAnimationFrame(() => {
              setTrace(t);
              setSelected(piece ? { ...piece } : null);
              setHeld(isHeld);
            });
          },
          onTurn: (angle, aligned) => {
            audio.turn(angle, aligned);
            setTouched(true);
          },
          onIgnite: (i) => audio.ignite(i),
          onStep: () => audio.step(),
          onSolved: () => {
            audio.fanfare();
            setWon(true);
            const at = indexRef.current;
            update((p) => ({ ...p, unlocked: Math.max(p.unlocked, Math.min(LEVELS.length - 1, at + 1)), solved: [...new Set([...p.solved, LEVELS[at].id])] }));
          },
        },
      });
    } catch (err) {
      console.error("Lumina Grove could not start WebGL", err);
      setFailed(true);
      audio.dispose();
      return;
    }
    worldRef.current = world;
    const first = indexRef.current;
    const level = LEVELS[first] ?? SANDBOX;
    world.setAttract(screenRef.current === "title");
    world.loadLevel(level, capture ? level.solution : undefined);
    world.setPaused(screenRef.current !== "play");
    world.start();

    const ro = new ResizeObserver(() => world.resize(stage.clientWidth, stage.clientHeight));
    ro.observe(stage);
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      world.zoomBy(Math.exp(e.deltaY * 0.0012));
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    const restored = () => setEpoch((n) => n + 1);
    canvas.addEventListener("webglcontextrestored", restored);
    return () => {
      cancelAnimationFrame(pending);
      window.clearTimeout(veilTimer.current);
      ro.disconnect();
      canvas.removeEventListener("wheel", wheel);
      canvas.removeEventListener("webglcontextrestored", restored);
      world.dispose();
      audio.dispose();
      worldRef.current = null;
      audioRef.current = null;
    };
  }, [capture, epoch, update]);

  useEffect(() => {
    screenRef.current = screen;
    worldRef.current?.setPaused(screen !== "play");
    worldRef.current?.setAttract(screen === "title");
  }, [screen]);

  useEffect(() => {
    if (capture) return;
    const onKey = (e: KeyboardEvent) => {
      const world = worldRef.current;
      const down = e.type === "keydown";
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (down && e.code === "Escape") {
        setScreen((v) => (v === "picker" ? "play" : v));
        return;
      }
      const name = KEY_MAP[e.code];
      if (!name || !world || screen !== "play") return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      e.preventDefault();
      audioRef.current?.unlock();
      world.setKey(name, down);
    };
    const release = () => worldRef.current?.clearKeys();
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", release);
    };
  }, [capture, screen]);

  const enter = useCallback((next: number) => {
    audioRef.current?.unlock();
    setScreen("play");
    setWon(false);
    setVeil(true);
    window.clearTimeout(veilTimer.current);
    veilTimer.current = window.setTimeout(() => {
      indexRef.current = next;
      setIndex(next);
      worldRef.current?.loadLevel(LEVELS[next] ?? SANDBOX);
      setVeil(false);
    }, 330);
  }, []);

  const begin = () => {
    audioRef.current?.unlock();
    setScreen("play");
  };

  const toggleMute = () => {
    const muted = !progress.muted;
    audioRef.current?.unlock();
    audioRef.current?.setMuted(muted);
    update((p) => ({ ...p, muted }));
  };

  const local = (e: ReactPointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const hold = (key: "ccw" | "cw") => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      audioRef.current?.unlock();
      worldRef.current?.setKey(key, true);
    },
    onPointerUp: () => worldRef.current?.setKey(key, false),
    onPointerCancel: () => worldRef.current?.setKey(key, false),
    onLostPointerCapture: () => worldRef.current?.setKey(key, false),
    // Keyboard activation has no pointer: turn by one small step.
    onClick: (e: { detail: number }) => {
      if (e.detail === 0) worldRef.current?.nudge(key === "ccw" ? -0.05 : 0.05);
    },
  });

  const sandbox = index === SANDBOX_INDEX;
  const hint = coarse ? s.hintTouch : s.hintMouse;
  const lit = trace?.targets.filter((t) => t.lit).length ?? 0;
  const total = trace?.targets.length ?? 0;
  const name = sandbox ? s.sandbox : s.names[index];
  const last = index === LEVELS.length - 1;

  return (
    <div ref={stageRef} className="s3d-stage lg-stage" data-testid="lumina-grove" data-screen={screen} data-shrine={sandbox ? "sandbox" : LEVELS[index].id} data-won={won}>
      <canvas
        key={epoch}
        ref={canvasRef}
        className="s3d-canvas lg-canvas"
        aria-label={name}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (capture) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          audioRef.current?.unlock();
          worldRef.current?.pointerDown(e.pointerId, ...local(e));
        }}
        onPointerMove={(e) => worldRef.current?.pointerMove(e.pointerId, ...local(e))}
        onPointerUp={(e) => worldRef.current?.pointerUp(e.pointerId)}
        onPointerCancel={(e) => worldRef.current?.pointerUp(e.pointerId)}
      />
      <div className="lg-veil" data-on={veil} />

      {failed && (
        <div className="s3d-overlay-center">
          <button type="button" className="s3d-btn-primary" onClick={() => navigate("/games")}>{s.back}</button>
        </div>
      )}

      {!capture && !failed && (
        <div className="s3d-hud-top">
          <div className="s3d-hud-group">
            <button type="button" className="s3d-pill s3d-pill-icon" aria-label={s.back} title={s.back} onClick={() => navigate("/games")}>
              <ChevronLeft size={18} />
            </button>
            {screen === "play" && (
              <button type="button" className="s3d-pill" aria-label={`${s.shrines}: ${name}`} onClick={() => setScreen("picker")}>
                <LayoutGrid size={14} />
                {name}
              </button>
            )}
          </div>
          <div className="s3d-hud-group">
            {screen === "play" && total > 0 && (
              <span className="s3d-pill s3d-pill-static lg-count" role="status" aria-label={s.lit(lit, total)} data-lit={lit > 0}>
                <Flame size={15} aria-hidden />
                <span aria-hidden>{lit}/{total}</span>
              </span>
            )}
            {screen === "play" && (
              <button type="button" className="s3d-pill s3d-pill-icon" aria-label={s.reset} title={s.reset} onClick={() => enter(index)}>
                <RefreshCw size={15} />
              </button>
            )}
            <button type="button" className="s3d-pill s3d-pill-icon" aria-label={progress.muted ? s.unmute : s.mute} aria-pressed={progress.muted} onClick={toggleMute}>
              {progress.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </div>
        </div>
      )}

      {screen === "title" && !failed && (
        <div className="s3d-overlay-center lg-title">
          <div className="lg-title-inner">
            <h1>Lumina Grove</h1>
            <p>{s.lead}</p>
            <div className="s3d-btn-row">
              <button type="button" className="s3d-btn-primary" autoFocus onClick={begin}>{progress.solved.length ? s.resume : s.begin}</button>
              <button type="button" className="s3d-btn-ghost" onClick={() => enter(SANDBOX_INDEX)}>{s.sandbox}</button>
            </div>
            <p className="lg-keys">{hint}</p>
          </div>
        </div>
      )}

      {screen === "picker" && (
        <div className="s3d-overlay-center" onClick={(e) => e.target === e.currentTarget && setScreen("play")}>
          <div className="s3d-title-card" role="dialog" aria-modal="true" aria-label={s.shrines}>
            <div className="lg-picker">
              {LEVELS.map((l, i) => {
                const locked = i > progress.unlocked;
                return (
                  <button key={l.id} type="button" className="lg-shrine" disabled={locked} aria-current={i === index} autoFocus={i === index} onClick={() => enter(i)}>
                    <span className="lg-shrine-n">{i + 1}</span>
                    {s.names[i]}
                    {locked ? <Lock size={14} /> : progress.solved.includes(l.id) ? <Check size={15} /> : null}
                  </button>
                );
              })}
              <button type="button" className="lg-shrine" aria-current={sandbox} autoFocus={sandbox} onClick={() => enter(SANDBOX_INDEX)}>
                <span className="lg-shrine-n">∞</span>
                {s.sandbox}
              </button>
            </div>
            <button type="button" className="s3d-btn-ghost" onClick={() => setScreen("play")}>{s.close}</button>
          </div>
        </div>
      )}

      {!capture && screen === "play" && (
        <div className="s3d-hud-bottom lg-bottom">
          {won ? (
            <div className="lg-won" role="status">
              {last ? s.finished : name}
              <button type="button" className="s3d-btn-primary" onClick={() => enter(index + 1)}>
                {last ? s.play : s.next}
                <ChevronRight size={16} />
              </button>
            </div>
          ) : (
            <div className="lg-dock">
              {sandbox && (
                <div className="lg-row">
                  {SPAWNS.map((sp) => (
                    <button
                      key={`${sp.kind}${sp.mask ?? ""}`}
                      type="button"
                      className="s3d-pill"
                      aria-label={sp.mask ? `${s[sp.key]} ${BANDS.find((b) => b.mask === sp.mask)?.wavelengthNm} nm` : s[sp.key]}
                      onClick={() => {
                        const world = worldRef.current;
                        if (world && world.pieceCount < SANDBOX_LIMIT) world.addPiece(sp.kind, `s${++spawnId.current}`, sp.mask);
                      }}
                    >
                      <span className="lg-swatch" style={{ background: sp.swatch }} />
                      {!sp.mask && <span className="lg-label">{s[sp.key]}</span>}
                    </button>
                  ))}
                </div>
              )}
              <div className="lg-row">
                {selected && (
                  <button type="button" className="s3d-pill s3d-pill-icon lg-turn" aria-label={s.left} {...hold("ccw")}>
                    <RotateCcw size={16} />
                  </button>
                )}
                {(selected || !touched || sandbox) && (
                  <span className="s3d-hint-chip lg-readout">
                    {selected && trace && (touched || sandbox) ? (
                      <>
                        <span className="lg-dot" data-on={held} />
                        {readout(trace, selected, s)}
                      </>
                    ) : sandbox ? s.hintSandbox : hint}
                  </span>
                )}
                {selected && (
                  <button type="button" className="s3d-pill s3d-pill-icon lg-turn" aria-label={s.right} {...hold("cw")}>
                    <RotateCw size={16} />
                  </button>
                )}
                {selected && sandbox && (
                  <button type="button" className="s3d-pill s3d-pill-icon lg-turn" aria-label={s.remove} onClick={() => worldRef.current?.removeSelected()}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default LuminaGroveGame;
