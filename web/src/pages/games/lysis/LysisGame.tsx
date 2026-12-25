// LYSIS (`/games/lysis`): bioluminescent immunology survival roguelite. Shell, input, audio, and run lifecycle.

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Crosshair, Pause, Play, Shield, Snowflake, Thermometer, Zap } from "lucide-react";
import antibodyUrl from "@/assets/games/lysis/cell-antibody.webp";
import macrophageUrl from "@/assets/games/lysis/cell-macrophage.webp";
import phageUrl from "@/assets/games/lysis/cell-phage.webp";
import virionUrl from "@/assets/games/lysis/cell-virion.webp";
import backdropUrl from "@/assets/games/lysis/backdrop.webp";
import capsuleUrl from "@/assets/games/lysis/capsule.webp";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { getDailyChallengeInfo } from "../shared/daily.ts";
import { GameHud, GameResultModal, GameStageShell } from "../shared/GameHud.tsx";
import { HitstopController } from "../shared/juice.ts";
import { loadGameProgress, recordGameRun } from "../shared/scores.ts";
import type { RunSharePayload } from "../shared/share-card.ts";
import { gameAudio } from "../shared/sound.ts";
import { clamp, feverBand } from "./biology.ts";
import { createSuspensionState, isSimulationSuspended, setManualPause, setPopoverPause } from "./pause.ts";
import { LysisRenderer, POINTER_DEAD_ZONE, type Joystick, type LysisImages } from "./renderer.ts";
import { cellCap, chooseEvolution, createRun, fireAntibiotic, stepRun } from "./sim.ts";
import {
  ANTIBIOTIC_COOLDOWN, DIGESTS_PER_HARVEST, EPITOPES, MAX_EVOLUTION_LEVEL, SIM_DT,
  type Epitope, type EvolutionId, type FeverBand, type LysisState, type Phase, type RunMode, type SimEvent,
} from "./types.ts";
import { runSeedFor, strainCode } from "./waves.ts";
import "./lysis.css";

type Say = (key: string, fallback: string, params?: Record<string, string | number>) => string;

interface Telemetry {
  phase: Phase; wave: number; boss: boolean; score: number; integrity: number; temp: number; band: FeverBand;
  digests: readonly number[]; levels: readonly number[]; cap: number; cooldown: number;
}
type HintId = "engulf" | "virus" | "plasmid" | "storm" | "boss";

const HINTS: Readonly<Record<HintId, readonly [string, string]>> = {
  engulf: ["games.lysis.hint.engulf", "Engulf 3 of one shape to arm matching antibodies"],
  virus: ["games.lysis.hint.virus", "Infected cell! Move close so your T-cell strikes it"],
  plasmid: ["games.lysis.hint.plasmid", "Gold ring: antibiotic-proof, and it spreads on contact"],
  storm: ["games.lysis.hint.storm", "Cytokine storm! Huge shockwaves, but your tissue burns"],
  boss: ["games.lysis.hint.boss", "Its crest mutates. Match the new shape"],
};
const EVOLUTIONS: Readonly<Record<EvolutionId, { name: readonly [string, string]; line: readonly [string, string] }>> = {
  memory: { name: ["games.lysis.evo.memory", "Memory B-Cell Vault"], line: ["games.lysis.evo.memoryLine", "Faster antibodies, one more cell per shape"] },
  phage: { name: ["games.lysis.evo.phage", "T4 Bacteriophage Swarm"], line: ["games.lysis.evo.phageLine", "Three hunters that shred gold-ringed bacteria"] },
  complement: { name: ["games.lysis.evo.complement", "Complement Amplifier"], line: ["games.lysis.evo.complementLine", "Wider chain pops that also hit untagged germs"] },
  interferon: { name: ["games.lysis.evo.interferon", "Interferon Tissue Shield"], line: ["games.lysis.evo.interferonLine", "Tissue blocks viruses and bursts later"] },
  cryo: { name: ["games.lysis.evo.cryo", "Cryo-Fever Sink"], line: ["games.lysis.evo.cryoLine", "Storms hit wider and burn half as much"] },
  laser: { name: ["games.lysis.evo.laser", "Cytotoxic Laser"], line: ["games.lysis.evo.laserLine", "Longer, faster T-cell beams, one extra target"] },
};
const NAMES: Readonly<Record<Epitope, readonly [string, string]>> = {
  0: ["games.lysis.shape.triangle", "Triangle-Barb"],
  1: ["games.lysis.shape.crescent", "Crescent-Hook"],
  2: ["games.lysis.shape.hex", "Hex-Crown"],
};
const HEX_POINTS = "12,2 20.7,7 20.7,17 12,22 3.3,17 3.3,7";
const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

/** Groups digits with a thin space, independent of the browser locale. */
const groupDigits = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

function CrestMark({ e }: { e: Epitope }) {
  return (
    <svg viewBox="0 0 24 24" className="lysis-crest" data-epitope={e} aria-hidden="true">
      {e === 0 && <path d="M12 2.5 21.6 19.6 12 15.4 2.4 19.6Z" />}
      {e === 1 && <path d="M18.6 5.2A9.4 9.4 0 1 0 18.6 18.8Q8.4 12 18.6 5.2Z" />}
      {e === 2 && <polygon points={HEX_POINTS} />}
    </svg>
  );
}

/** Two-tone pharmaceutical capsule so the antibiotic button reads unmistakably as medicine. */
function AntibioticCapsuleMark() {
  return (
    <svg viewBox="0 0 24 24" className="lysis-capsule-icon" aria-hidden="true" data-lysis-capsule-icon>
      <g transform="rotate(-45 12 12)">
        <path d="M12 7.2H7.8A4.8 4.8 0 0 0 7.8 16.8H12Z" fill="currentColor" />
        <path d="M12 7.2H16.2A4.8 4.8 0 0 1 16.2 16.8H12Z" fill="#fff9ea" />
        <rect x="3" y="7.2" width="18" height="9.6" rx="4.8" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <line x1="12" y1="7.2" x2="12" y2="16.8" stroke="currentColor" strokeWidth="1.6" />
        <path d="M6.4 9.7H10.2" stroke="#fff9ea" strokeOpacity="0.65" strokeWidth="1.35" strokeLinecap="round" />
      </g>
    </svg>
  );
}

function EvolutionMark({ id }: { id: EvolutionId }) {
  const p = { className: "size-7", strokeWidth: 1.6 } as const;
  if (id === "phage") return <img src={phageUrl} alt="" className="lysis-evo-sprite" draggable={false} />;
  if (id === "memory") return <img src={antibodyUrl} alt="" className="lysis-evo-sprite" draggable={false} />;
  if (id === "complement") return <Zap {...p} />;
  if (id === "interferon") return <Shield {...p} />;
  if (id === "cryo") return <Snowflake {...p} />;
  return <Crosshair {...p} />;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { img.decode().then(() => resolve(img), () => resolve(img)); };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/** One synthesized voice on the shared effects bus, so mute and the limiter always apply. */
function voice(from: number, to: number, seconds: number, gain: number, delay = 0, type: OscillatorType = "sine"): void {
  const ctx = gameAudio.getContext(), bus = gameAudio.getSfxBus();
  if (!ctx || !bus || ctx.state !== "running" || gameAudio.isMuted()) return;
  const at = ctx.currentTime + delay, osc = ctx.createOscillator(), amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + seconds);
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.linearRampToValueAtTime(gain, at + Math.min(0.03, seconds * 0.2));
  amp.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
  osc.connect(amp).connect(bus);
  osc.start(at);
  osc.stop(at + seconds + 0.02);
}

function playEvents(events: readonly SimEvent[]): void {
  for (const e of events) {
    if (e.type === "pop") gameAudio.playComboStep(e.value - 1);
    else if (e.type === "engulf") gameAudio.playImpact(0.4, "organic");
    else if (e.type === "harvest") { voice(1180, 1160, 0.7, 0.13); voice(1770, 1750, 0.55, 0.05, 0.16); haptic("success"); }
    else if (e.type === "antibiotic") { voice(70, 230, 0.9, 0.24); voice(140, 460, 0.8, 0.08, 0.05, "triangle"); haptic("heavy"); }
    else if (e.type === "phage") { voice(420, 840, 0.22, 0.09, 0, "triangle"); voice(110, 180, 0.3, 0.12); }
    else if (e.type === "beam-clear") { voice(1500, 620, 0.2, 0.08); haptic("light"); }
    else if (e.type === "infect") voice(300, 190, 0.24, 0.1, 0, "triangle");
    else if (e.type === "rupture") { gameAudio.playShatter(); haptic("warning"); }
    else if (e.type === "hurt") { gameAudio.playError(); haptic("medium"); }
    else if (e.type === "transfer") voice(660, 990, 0.16, 0.05, 0, "triangle");
    else if (e.type === "storm-start") { voice(52, 150, 1.3, 0.26); haptic("heavy"); }
    else if (e.type === "storm-wave") voice(130, 44, 0.6, 0.22);
    else if (e.type === "mutate") { voice(240, 480, 0.4, 0.1, 0, "triangle"); voice(360, 170, 0.5, 0.1, 0.1, "triangle"); }
    else if (e.type === "boss") voice(98, 58, 1.1, 0.24, 0, "triangle");
    else if (e.type === "boss-dead") gameAudio.playFanfare("win");
    else if (e.type === "wave-clear") gameAudio.playFanfare("stage");
  }
}

function hintFor(e: SimEvent): HintId | null {
  if (e.type === "infect") return "virus";
  if (e.type === "transfer") return "plasmid";
  if (e.type === "storm-start") return "storm";
  return e.type === "boss" ? "boss" : null;
}

function readTelemetry(s: LysisState): Telemetry {
  return {
    phase: s.phase, wave: s.wave, boss: s.bossId !== 0, score: s.score, integrity: Math.ceil(s.integrity),
    temp: Math.round(s.temp * 10) / 10, band: feverBand(s.temp, s.storming),
    digests: [...s.digests], levels: [...s.cellLevels], cap: cellCap(s), cooldown: Math.ceil(s.antibioticCd),
  };
}

function gradeRun(s: LysisState): string {
  if (s.phase === "won") return s.integrity >= 80 ? "S" : s.integrity >= 45 ? "A" : "B";
  return s.wave > 10 ? "S" : s.wave > 6 ? "A" : s.wave > 4 ? "B" : s.wave > 2 ? "C" : "D";
}

/** One row of five cells per wave, filled by the host integrity left standing. */
function autopsyMatrix(s: LysisState): string[] {
  return s.stats.waveIntegrity.slice(-8).map((v) => {
    const full = Math.floor(v / 20);
    return ("■".repeat(full) + (full < 5 && v % 20 >= 8 ? "▣" : "")).padEnd(5, "□");
  });
}

export function LysisGame({ initialMode = "endless" }: { initialMode?: RunMode }) {
  const { t } = useI18n();
  const say = useCallback<Say>((key, fallback, params) => {
    const out = t(key, params);
    if (out !== key) return out;
    return params ? fallback.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.hasOwn(params, name) ? String(params[name]) : whole)) : fallback;
  }, [t]);

  const daily = useMemo(() => getDailyChallengeInfo("lysis"), []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<LysisRenderer | null>(null);
  const [first] = useState(() => createRun(initialMode, runSeedFor(initialMode, daily.dateIso)));
  const runRef = useRef<LysisState>(first);
  const pauseStateRef = useRef(createSuspensionState());
  const keysRef = useRef(new Set<string>());
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const stickRef = useRef<(Joystick & { id: number }) | null>(null);
  const seenHints = useRef(new Set<HintId>());
  const [run, setRun] = useState(first);
  const [hud, setHud] = useState<Telemetry>(() => readTelemetry(first));
  const [paused, setPaused] = useState(false);
  const [hint, setHint] = useState<HintId | null>(null);
  const [result, setResult] = useState<{ newBest: boolean } | null>(null);

  const setPause = useCallback((next: boolean) => {
    const applied = setManualPause(pauseStateRef.current, runRef.current.phase, next);
    keysRef.current.clear();
    if (applied) stickRef.current = null;
    setPaused(applied);
  }, []);

  const handlePopoverOpenChange = useCallback((open: boolean) => {
    setPopoverPause(pauseStateRef.current, open);
    if (open) {
      keysRef.current.clear();
      pointerRef.current = null;
      stickRef.current = null;
    }
  }, []);

  const restart = useCallback(() => {
    const next = createRun(initialMode, runSeedFor(initialMode, daily.dateIso));
    runRef.current = next;
    pauseStateRef.current.manualPaused = false;
    pointerRef.current = null;
    stickRef.current = null;
    rendererRef.current?.reset();
    setRun(next);
    setHud(readTelemetry(next));
    setResult(null);
    setPaused(false);
  }, [daily.dateIso, initialMode]);

  const antibiotic = useCallback(() => {
    gameAudio.unlock();
    if (!isSimulationSuspended(runRef.current.phase, pauseStateRef.current)) fireAntibiotic(runRef.current);
  }, []);

  const draft = useCallback((id: EvolutionId) => {
    if (!chooseEvolution(runRef.current, id)) return;
    gameAudio.playUiTick("card");
    voice(520, 1040, 0.3, 0.09, 0.03, "triangle");
    haptic("medium");
    setHud(readTelemetry(runRef.current));
  }, []);

  useEffect(() => {
    if (!hint) return;
    const id = window.setTimeout(() => setHint(null), 5200);
    return () => window.clearTimeout(id);
  }, [hint]);

  // Game loop: fixed-step simulation, variable-rate rendering, React telemetry at ~10 Hz.
  useEffect(() => {
    const canvas = canvasRef.current, stage = stageRef.current;
    if (!canvas || !stage) return;
    let raf = 0;
    let live = true;
    let observer: ResizeObserver | null = null;
    const hitstop = new HitstopController();

    const start = (images: LysisImages) => {
      if (!live) return;
      const renderer = new LysisRenderer(canvas, images);
      rendererRef.current = renderer;
      let quality = 1, slow = 0;
      const fit = () => renderer.resize(stage.clientWidth, stage.clientHeight, Math.min(2, window.devicePixelRatio || 1) * quality);
      fit();
      setHint("engulf");
      observer = new ResizeObserver(fit);
      observer.observe(stage);
      let last = performance.now(), bank = 0, hudClock = 0, beat = 0;

      const finish = (s: LysisState) => {
        const newBest = s.score > loadGameProgress("lysis").bestScore;
        recordGameRun("lysis", {
          score: s.score, streak: s.stats.maxChain, mode: s.mode, grade: gradeRun(s), moves: s.stats.kills,
          durationMs: Math.round(s.time * 1000), dateIso: s.mode === "daily" ? daily.dateIso : undefined,
        });
        gameAudio.playFanfare(newBest ? "highscore" : s.phase === "won" ? "win" : "stage");
        setResult({ newBest });
      };

      const frame = (now: number) => {
        raf = requestAnimationFrame(frame);
        const s = runRef.current;
        const real = clamp((now - last) / 1000, 0, 0.05);
        last = now;
        const halted = pauseStateRef.current.manualPaused || pauseStateRef.current.popoverOpen;
        // Sustained frames over 22 ms trade resolution for motion, twice at most.
        slow = real > 0.022 ? slow + real : Math.max(0, slow - real * 2);
        if (slow > 1.5 && quality > 0.6) { quality *= 0.78; slow = 0; fit(); }
        const wasPlaying = s.phase === "play";
        if (!halted && wasPlaying) {
          bank += hitstop.step(real);
          while (bank >= SIM_DT && s.phase === "play") { bank -= SIM_DT; stepRun(s, SIM_DT, readInput(renderer, s)); }
          beat -= real;
          if (beat <= 0) {
            // Lub-dub, quickening with body temperature.
            beat = 1.05 - clamp((s.temp - 37) / 4.5, 0, 1) * 0.6;
            voice(62, 40, 0.13, 0.12);
            voice(50, 34, 0.12, 0.08, 0.17);
          }
        }
        if (s.events.length > 0) {
          renderer.consume(s.events);
          playEvents(s.events);
          for (const e of s.events) {
            if (e.type === "pop" && e.value >= 5 && e.value % 5 === 0) hitstop.trigger(0.035);
            else if (e.type === "boss-dead" || e.type === "storm-start") hitstop.trigger(0.06);
            const tip = hintFor(e);
            if (tip && !seenHints.current.has(tip)) { seenHints.current.add(tip); setHint(tip); }
          }
          s.events.length = 0;
        }
        renderer.draw(s, halted ? 0 : real, stickRef.current);
        hudClock -= real;
        if (hudClock <= 0 || (wasPlaying && s.phase !== "play")) {
          hudClock = 0.1;
          setHud(readTelemetry(s));
        }
        if (wasPlaying && (s.phase === "won" || s.phase === "lost")) finish(s);
      };
      raf = requestAnimationFrame(frame);
    };

    const readInput = (renderer: LysisRenderer, s: LysisState) => {
      let x = 0, y = 0;
      for (const k of keysRef.current) { x += KEYS[k][0]; y += KEYS[k][1]; }
      if (x !== 0 || y !== 0) { pointerRef.current = null; return { x, y }; }
      const stick = stickRef.current;
      if (stick) return { x: (stick.x - stick.ox) / 56, y: (stick.y - stick.oy) / 56 };
      if (!pointerRef.current) return { x: 0, y: 0 };
      const at = renderer.toWorld(pointerRef.current.x, pointerRef.current.y);
      const dx = at.x - s.player.x, dy = at.y - s.player.y, d = Math.hypot(dx, dy);
      if (d < POINTER_DEAD_ZONE) return { x: 0, y: 0 };
      const push = Math.min(1, d / 95);
      return { x: (dx / d) * push, y: (dy / d) * push };
    };

    void Promise.all([backdropUrl, macrophageUrl, antibodyUrl, virionUrl, phageUrl].map(loadImage))
      .then(([backdrop, macrophage, antibody, virion, phage]) => start({ backdrop, macrophage, antibody, virion, phage }));
    gameAudio.startAmbient("microscope");
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      rendererRef.current = null;
      gameAudio.stopAmbient();
    };
  }, [daily.dateIso]);

  useEffect(() => {
    const keys = keysRef.current;
    const down = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || target?.closest("input, textarea, [contenteditable], [role=dialog]")) return;
      if (pauseStateRef.current.popoverOpen) return;
      const s = runRef.current;
      if (s.phase === "draft" && /^Digit[1-3]$/.test(e.code)) {
        const id = s.draft[Number(e.code.slice(5)) - 1];
        if (id) draft(id);
      } else if (s.phase === "play" && Object.hasOwn(KEYS, e.code)) { e.preventDefault(); if (!pauseStateRef.current.manualPaused) keys.add(e.code); }
      else if (s.phase === "play" && e.code === "Space") { e.preventDefault(); if (!e.repeat) antibiotic(); }
      else if (e.code === "KeyP" && !e.repeat) setPause(!pauseStateRef.current.manualPaused);
    };
    const up = (e: KeyboardEvent) => { keys.delete(e.code); };
    const away = () => { keys.clear(); stickRef.current = null; setPause(true); };
    const hidden = () => { if (document.hidden) away(); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", away);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", away);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [antibiotic, draft, setPause]);

  const local = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const onDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pauseStateRef.current.manualPaused || pauseStateRef.current.popoverOpen) return;
    const at = local(e);
    if (e.pointerType === "mouse") { pointerRef.current = at; return; }
    if (stickRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stickRef.current = { id: e.pointerId, ox: at.x, oy: at.y, x: at.x, y: at.y };
  };
  const onMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const at = local(e);
    if (e.pointerType === "mouse") { pointerRef.current = at; return; }
    const stick = stickRef.current;
    if (!stick || stick.id !== e.pointerId) return;
    const dx = at.x - stick.ox, dy = at.y - stick.oy, d = Math.hypot(dx, dy);
    const k = d > 56 ? 56 / d : 1;
    stick.x = stick.ox + dx * k;
    stick.y = stick.oy + dy * k;
  };
  const onUp = (e: ReactPointerEvent<HTMLCanvasElement>) => { if (stickRef.current?.id === e.pointerId) stickRef.current = null; };

  const over = result !== null;
  const won = run.phase === "won";
  const strain = strainCode(run.seed);
  const stats = over ? [
    { label: say("games.lysis.stat.wave", "Wave"), value: String(run.wave) },
    { label: say("games.lysis.stat.chain", "Longest chain"), value: `×${run.stats.maxChain}` },
    { label: say("games.lysis.stat.saved", "Cells saved"), value: String(run.stats.cellsSaved) },
    { label: say("games.lysis.stat.peak", "Peak fever"), value: `${run.stats.peakTemp.toFixed(1)}°C` },
    { label: say("games.lysis.stat.superbugs", "Superbugs bred"), value: String(run.stats.superbugs) },
    { label: say("games.lysis.stat.kills", "Pathogens"), value: groupDigits(run.stats.kills) },
  ] : [];
  const payload: RunSharePayload | undefined = over ? {
    slug: "lysis", title: "LYSIS", mode: run.mode, dayNumber: run.mode === "daily" ? daily.dayNumber : undefined,
    dateIso: run.mode === "daily" ? daily.dateIso : undefined,
    primaryScoreLabel: say("games.lysis.score", "Score"), primaryScoreText: groupDigits(run.score), grade: gradeRun(run),
    stats: stats.slice(0, 4), matrixRows: autopsyMatrix(run), accentHex: "#7fd8de", capsuleUrl,
    footerTag: say("games.lysis.card.footer", "Outbreak autopsy · Strain {strain}", { strain }),
  } : undefined;
  const heat = clamp((hud.temp - 37) / 4.5, 0, 1) * 100;
  const ready = hud.cooldown === 0;

  return (
    <GameStageShell variant="floating" gameSlug="lysis" className="lysis-shell">
      <GameHud
        variant="floating" mode={initialMode} dayNumber={daily.dayNumber} onRestart={restart} confirmRestart={hud.wave > 1 && !over} showAmbientToggle
        onPopoverOpenChange={handlePopoverOpenChange}
        howToPlay={[
          say("games.lysis.how1", "Engulf three pathogens of one shape. Your B-cells then fire antibodies that fit only that shape."),
          say("games.lysis.how2", "Viruses hide inside tissue. Move near a red cell before it bursts."),
          say("games.lysis.how3", "Antibiotics clear bacteria, but survivors turn gold and share resistance. Phages hunt them."),
        ]}
        controlsHint={say("games.lysis.controls", "Mouse, WASD, or one thumb to move. Space for antibiotic. P to pause.")}
        rightExtra={(
          <button type="button" className="game-hud-icon-btn lysis-pause" onClick={() => setPause(!paused)} disabled={hud.phase !== "play"} aria-pressed={paused} title={paused ? say("games.lysis.resume", "Resume") : say("games.lysis.pause", "Pause")} aria-label={paused ? say("games.lysis.resume", "Resume") : say("games.lysis.pause", "Pause")} data-lysis-pause>
            {paused ? <Play className="size-4" strokeWidth={1.85} /> : <Pause className="size-4" strokeWidth={1.85} />}
          </button>
        )}
      >
        <span className="lysis-score" data-lysis-score>{groupDigits(hud.score)}</span>
      </GameHud>

      <div className="lysis-stage" ref={stageRef} data-band={hud.band}>
        <canvas ref={canvasRef} className="lysis-canvas" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} aria-label={say("games.lysis.arena", "Living tissue arena")} data-lysis-canvas />

        <div className="lysis-telemetry" data-lysis-telemetry>
          <div className="lysis-gauge" data-band={hud.band}>
            <Thermometer className="size-4" strokeWidth={1.8} aria-hidden="true" />
            <span className="lysis-num" data-lysis-temp>{hud.temp.toFixed(1)}°C</span>
            <span className="lysis-track is-temp" aria-hidden="true"><i style={{ left: `${heat}%` }} /></span>
          </div>
          <div className="lysis-gauge" data-low={hud.integrity <= 35 || undefined}>
            <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true"><polygon points={HEX_POINTS} fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
            <span className="lysis-num" data-lysis-integrity aria-label={say("games.lysis.integrity", "Host integrity {n}%", { n: hud.integrity })}>{hud.integrity}%</span>
            <span className="lysis-track" aria-hidden="true"><b style={{ width: `${hud.integrity}%` }} /></span>
          </div>
          <div className="lysis-epitopes">
            {EPITOPES.map((e) => {
              const capped = hud.levels[e] >= hud.cap;
              return (
                <span key={e} className={cn("lysis-epitope", hud.levels[e] > 0 && "is-armed")} data-epitope={e} title={say(NAMES[e][0], NAMES[e][1])}>
                  <CrestMark e={e} />
                  <span className="lysis-pips" aria-hidden="true">
                    {Array.from({ length: DIGESTS_PER_HARVEST }, (_, i) => <i key={i} data-on={capped || i < hud.digests[e] % DIGESTS_PER_HARVEST || undefined} />)}
                  </span>
                  <span className="lysis-num">{hud.levels[e]}</span>
                </span>
              );
            })}
          </div>
          <span className={cn("lysis-wave", hud.boss && "is-boss")} data-lysis-wave>
            {hud.boss ? say("games.lysis.boss", "Polymorph") : say("games.lysis.wave", "Wave {n}", { n: hud.wave })}
          </span>
        </div>

        {hint && hud.phase === "play" && !paused && <p className="lysis-hint" key={hint} role="status">{say(HINTS[hint][0], HINTS[hint][1])}</p>}

        {hud.phase === "play" && (
          <button type="button" className={cn("lysis-antibiotic", ready && "is-ready")} onClick={antibiotic} disabled={!ready} title={say("games.lysis.antibiotic", "Broad-spectrum antibiotic")} aria-label={say("games.lysis.antibiotic", "Broad-spectrum antibiotic")} style={{ "--lysis-charge": `${(1 - hud.cooldown / ANTIBIOTIC_COOLDOWN) * 360}deg` } as React.CSSProperties} data-lysis-antibiotic>
            <span className="lysis-antibiotic-face">
              {ready ? <AntibioticCapsuleMark /> : <span className="lysis-num">{hud.cooldown}</span>}
            </span>
            <span className="lysis-antibiotic-label" aria-hidden="true">{say("games.lysis.antibioticLabel", "Antibiotic")}</span>
            <kbd className="lysis-key">{say("games.lysis.space", "Space")}</kbd>
          </button>
        )}

        {paused && hud.phase === "play" && (
          <button type="button" className="lysis-paused" onClick={() => { gameAudio.unlock(); setPause(false); }} data-lysis-resume>
            <Play className="size-6" strokeWidth={1.7} />
            <span>{say("games.lysis.resume", "Resume")}</span>
          </button>
        )}

        {hud.phase === "draft" && (
          <div className="lysis-draft" role="group" aria-label={say("games.lysis.draftTitle", "Choose an evolution")} data-lysis-draft>
            <h2>{say("games.lysis.draftTitle", "Choose an evolution")}</h2>
            <div className="lysis-draft-row">
              {run.draft.map((id, i) => (
                <button key={id} type="button" className="lysis-card" style={{ animationDelay: `${i * 55}ms` }} onClick={() => draft(id)} data-evolution={id}>
                  <span className="lysis-card-mark"><EvolutionMark id={id} /></span>
                  <span className="lysis-card-copy">
                    <strong>{say(EVOLUTIONS[id].name[0], EVOLUTIONS[id].name[1])}</strong>
                    <span>{say(EVOLUTIONS[id].line[0], EVOLUTIONS[id].line[1])}</span>
                  </span>
                  <span className="lysis-levels" aria-hidden="true">
                    {Array.from({ length: MAX_EVOLUTION_LEVEL }, (_, n) => <i key={n} data-on={n < run.evolutions[id] || undefined} data-next={n === run.evolutions[id] || undefined} />)}
                  </span>
                  <kbd className="lysis-key">{i + 1}</kbd>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <GameResultModal
        open={over}
        title={won ? say("games.lysis.wonTitle", "Host saved") : say("games.lysis.lostTitle", "Host lost")}
        subtitle={say("games.lysis.strain", "Strain {strain}", { strain })}
        scoreLabel={say("games.lysis.score", "Score")} scoreText={groupDigits(run.score)} grade={over ? gradeRun(run) : undefined}
        isNewBest={result?.newBest ?? false} stats={stats} sharePayload={payload} onPlayAgain={restart}
      />
    </GameStageShell>
  );
}
