// EXOTHERM: drop reagents into a live flask, set off real reactions, and ride the chain.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CloudFog, Droplets, Gauge, Snowflake, Sun, Zap, type LucideIcon,
} from "lucide-react";
import backdropUrl from "@/assets/games/exotherm/backdrop.webp";
import capsuleUrl from "@/assets/games/exotherm/capsule.webp";
import relicCryo from "@/assets/games/exotherm/relic-cryo.webp";
import relicPlatinum from "@/assets/games/exotherm/relic-platinum.webp";
import relicPressure from "@/assets/games/exotherm/relic-pressure.webp";
import relicSpark from "@/assets/games/exotherm/relic-spark.webp";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { createRandomSeed, getDailyChallengeInfo, type DailyChallengeInfo } from "../shared/daily.ts";
import { GameHud, GameResultModal, GameStageShell } from "../shared/GameHud.tsx";
import { prefersReducedMotion } from "../shared/juice.ts";
import { loadGameProgress, recordGameRun } from "../shared/scores.ts";
import type { RunSharePayload } from "../shared/share-card.ts";
import { gameAudio, type ImpactMaterial } from "../shared/sound.ts";
import { RELIC_BY_ID, createDailyPlan, createRunPlan, type RelicArt } from "./catalysts.ts";
import { REACTIONS, REACTION_BY_ID } from "./chemistry.ts";
import { ExothermSim, chainGlyphRows, gradeRun } from "./physics.ts";
import { FlaskRenderer, NEXT_SPOT } from "./renderer.ts";
import {
  FINAL_ANTE,
  type EndReason, type OrbMaterial, type RelicId, type SimEvent, type SimPhase, type WeatherId,
} from "./types.ts";
import "./exotherm.css";

const TEXT = {
  title: "Exotherm",
  stage: "Reaction flask. Arrow keys aim, Space drops, X swaps.",
  score: "Energy released",
  ante: "Ante {n}",
  drops: "{n} drops",
  swap: "Swap with next reagent",
  rack: "Catalysts",
  chain: "Chain",
  draftTitle: "Choose a catalyst",
  draftSub: "Ante {n} cleared",
  anteCleared: "Ante cleared!",
  overflow: "Overflow",
  overheat: "Overheating",
  modeLabel: "Mode",
  modeDaily: "Daily",
  modeEndless: "Endless",
  how1: "Drop reagents so partners touch and react.",
  how2: "Feed methane two O₂, or it chokes into soot.",
  how3: "Hit the kJ target before your drops run out.",
  controls: "Drag or arrows to aim. Tap or Space to drop. X swaps.",
  endMeltdown: "Meltdown",
  endBreach: "Containment breach",
  endSpent: "Out of reagents",
  subMeltdown: "The flask overheated and shattered.",
  subBreach: "Orbs stayed above the rim line too long.",
  subSpent: "{n} kJ short of the target.",
  statAnte: "Ante reached",
  statPeak: "Peak chain kJ",
  statFound: "Reactions found",
  statChain: "Longest chain",
  "weather.uv-flash": "UV Flash",
  "weather.high-pressure": "High Pressure",
  "weather.cryo-bath": "Cryo-Bath",
  "weather.catalyst-storm": "Catalyst Storm",
  "weather.oxygen-starvation": "Oxygen Starvation",
  "weatherFx.uv-flash": "Combustion and chlorine ×2",
  "weatherFx.high-pressure": "Gas reactions ×2",
  "weatherFx.cryo-bath": "Slower heat, all ×1.5",
  "weatherFx.catalyst-storm": "Fast ignition, all ×1.5",
  "weatherFx.oxygen-starvation": "Scarce O₂, combustion ×2",
  "relic.pressure-valve": "Pressure Valve",
  "relic.platinum-mesh": "Platinum Mesh",
  "relic.cryo-condenser": "Cryo Condenser",
  "relic.tesla-coil": "Tesla Coil",
  "relic.stoich-purifier": "Stoich Purifier",
  "relic.alkali-crown": "Alkali Crown",
  "relic.davy-lamp": "Davy Lamp",
  "relic.vent-stack": "Vent Stack",
  "relicFx.pressure-valve": "Gas reactions score ×2.5",
  "relicFx.platinum-mesh": "Faster ignition, +50% kJ",
  "relicFx.cryo-condenser": "First cooling: +3 drops. Blocks one meltdown.",
  "relicFx.tesla-coil": "Hard hits ignite fuses and extend chains",
  "relicFx.stoich-purifier": "Soot + 2H₂ makes CH₄. Carbon ×3",
  "relicFx.alkali-crown": "Sodium reactions score ×3",
  "relicFx.davy-lamp": "Long chains multiply faster",
  "relicFx.vent-stack": "Vents 4 gases each ante. +2s overflow",
} as const;
type TextKey = keyof typeof TEXT;
type Params = Record<string, string | number>;
type TranslateFn = (key: string, params?: Params) => string;

function gameText(t: TranslateFn, key: TextKey, params?: Params): string {
  const id = `games.exotherm.${key}`;
  const out = t(id, params);
  if (out !== id) return out;
  return TEXT[key].replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => (params && Object.hasOwn(params, name) ? String(params[name]) : whole));
}

const RELIC_ART: Record<RelicArt, string> = { pressure: relicPressure, platinum: relicPlatinum, cryo: relicCryo, spark: relicSpark };
const WEATHER_ICON: Record<WeatherId, LucideIcon> = {
  "uv-flash": Sun, "high-pressure": Gauge, "cryo-bath": Snowflake, "catalyst-storm": Zap, "oxygen-starvation": CloudFog,
};
const END_TITLE: Record<EndReason, TextKey> = { meltdown: "endMeltdown", breach: "endBreach", spent: "endSpent" };
const END_SUB: Record<EndReason, TextKey> = { meltdown: "subMeltdown", breach: "subBreach", spent: "subSpent" };
const IMPACT: Record<OrbMaterial, ImpactMaterial> = { gas: "organic", liquid: "organic", metal: "metal", crystal: "glass", soot: "stone" };
const ACCENT = "#e89a5c";
const OVERLAY_GUARD = 0.35;
/** Must match the stacked-layout media query in exotherm.css. */
const STACKED_QUERY = "(max-width: 899px) and (max-aspect-ratio: 1/1)";

type Mode = "daily" | "endless";

interface HudSnap {
  readonly phase: SimPhase; readonly ante: number; readonly score: number; readonly anteScore: number;
  readonly target: number; readonly drops: number; readonly chain: number; readonly weather: WeatherId;
  readonly relics: readonly RelicId[]; readonly offers: readonly RelicId[]; readonly alert: "heat" | "overflow" | null;
}
interface TickerLine { readonly id: number; readonly equation: string; readonly kJ: number; readonly fresh: boolean; }
interface RunResult { readonly reason: EndReason; readonly isBest: boolean; readonly short: number; readonly payload: RunSharePayload; }

export interface ExothermDebug {
  readonly snapshot: () => HudSnap & {
    heat: number; overflow: number; aimX: number; current: string | null; webgl: boolean;
    cues: string[]; bodies: { species: string; x: number; y: number; r: number }[];
  };
}
declare global { interface Window { __etudeExotherm?: ExothermDebug; } }

function snap(sim: ExothermSim): HudSnap {
  return {
    phase: sim.phase, ante: sim.ante, score: sim.score, anteScore: sim.anteScore, target: sim.target,
    drops: sim.dropsLeft, chain: sim.chain, weather: sim.weather, relics: sim.relics, offers: sim.offers,
    alert: sim.phase !== "play" ? null : sim.overflow > 0.3 ? "overflow" : sim.heat > 78 ? "heat" : null,
  };
}
const sameSnap = (a: HudSnap, b: HudSnap): boolean => (Object.keys(a) as (keyof HudSnap)[]).every((k) => a[k] === b[k]);

function createSim(mode: Mode, daily: DailyChallengeInfo): ExothermSim {
  return new ExothermSim(mode === "daily" ? createDailyPlan(daily.dateIso) : createRunPlan(createRandomSeed()));
}

function playEvent(ev: SimEvent): void {
  switch (ev.type) {
    case "drop": gameAudio.playUiTick("brass"); haptic("light"); break;
    case "splash": gameAudio.playImpact(Math.min(0.5, ev.speed / 1600), "organic"); break;
    case "impact": if (ev.speed > 170) gameAudio.playImpact(Math.min(0.7, ev.speed / 1100), IMPACT[ev.material]); break;
    case "reaction": {
      if (ev.reaction.tags.includes("incomplete")) { gameAudio.playError(); break; }
      if (ev.reaction.tags.includes("dissolve") && !ev.reaction.tags.includes("cooling")) break;
      gameAudio.playComboStep(ev.chain - 1);
      if (ev.reaction.kJ < 0) gameAudio.playImpact(0.6, "glass");
      else if (ev.reaction.kJ > 300) gameAudio.playImpact(Math.min(1, ev.reaction.kJ / 900), "stone");
      haptic(ev.chain >= 3 ? "medium" : "light");
      break;
    }
    case "arc": gameAudio.playImpact(0.5, "metal"); break;
    case "fizz": gameAudio.playImpact(0.14, "glass"); break;
    case "saved": gameAudio.playImpact(1, "glass"); break;
    case "bonus-drops": gameAudio.playCorrect(3); break;
    case "ante-clear": gameAudio.playFanfare("stage"); haptic("success"); break;
    case "shatter": gameAudio.playShatter(); gameAudio.playImpact(1, "stone"); haptic("heavy"); break;
    default: break;
  }
}

export interface ExothermGameProps { readonly initialMode?: Mode; }

export function ExothermGame({ initialMode = "daily" }: ExothermGameProps) {
  const { t, fmtNumber } = useI18n();
  const tx = useCallback((key: TextKey, params?: Params) => gameText(t, key, params), [t]);
  const [mode, setMode] = useState<Mode>(initialMode);
  const [daily, setDaily] = useState<DailyChallengeInfo>(() => getDailyChallengeInfo("exotherm"));
  const [firstSim] = useState(() => createSim(initialMode, daily));
  const simRef = useRef(firstSim);
  const [hud, setHud] = useState<HudSnap>(() => snap(firstSim));
  const [ticker, setTicker] = useState<TickerLine | null>(null);
  const [banner, setBanner] = useState<{ ante: number; weather: WeatherId } | null>(null);
  const [result, setResult] = useState<RunResult | null>(null);
  const [nextSpot, setNextSpot] = useState<{ x: number; y: number; r: number } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const footRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<FlaskRenderer | null>(null);
  const keysRef = useRef({ left: false, right: false });
  const hoverRef = useRef(false);
  const startedAt = useRef(0);

  // The loop outlives renders, so it reads the latest finish handler through a ref.
  const finishRef = useRef<(reason: EndReason) => void>(() => {});
  useEffect(() => {
    finishRef.current = (reason) => {
      const sim = simRef.current;
      const before = loadGameProgress("exotherm");
      const known = Array.isArray(before.meta?.reactions) ? before.meta.reactions.filter((v): v is string => typeof v === "string" && Object.hasOwn(REACTION_BY_ID, v)) : [];
      const grade = gradeRun(sim.ante);
      recordGameRun("exotherm", {
        score: sim.score, streak: sim.bestChain, mode, grade, moves: sim.dropsUsed,
        durationMs: Math.max(0, Math.round(performance.now() - startedAt.current)),
        dateIso: mode === "daily" ? daily.dateIso : undefined,
        metaPatch: { reactions: [...new Set([...known, ...sim.discovered])], bestAnte: Math.max(sim.ante, typeof before.meta?.bestAnte === "number" ? before.meta.bestAnte : 0) },
      });
      const isBest = sim.score > before.bestScore && sim.score > 0;
      if (isBest) gameAudio.playFanfare("highscore");
      setResult({
        reason, isBest, short: Math.max(0, sim.target - sim.anteScore),
        payload: {
          slug: "exotherm", title: tx("title"), mode, grade, accentHex: ACCENT, capsuleUrl,
          ...(mode === "daily" ? { dayNumber: daily.dayNumber, dateIso: daily.dateIso } : {}),
          primaryScoreLabel: tx("score"), primaryScoreText: `${fmtNumber(sim.score)} kJ`,
          stats: [
            { label: tx("statPeak"), value: fmtNumber(sim.peakChainKj) },
            { label: tx("statAnte"), value: String(sim.ante) },
            { label: tx("statFound"), value: `${sim.discovered.size}/${REACTIONS.length}` },
            { label: tx("statChain"), value: `×${sim.bestChain}` },
          ],
          matrixRows: chainGlyphRows(sim.log),
        },
      });
    };
  }, [mode, daily, tx, fmtNumber]);

  const start = useCallback((next: Mode) => {
    // Crossing midnight should deal the new day's flask on restart.
    const info = getDailyChallengeInfo("exotherm");
    setDaily(info);
    setMode(next);
    simRef.current = createSim(next, info);
    rendererRef.current?.reset();
    startedAt.current = performance.now();
    setHud(snap(simRef.current));
    setResult(null);
    setTicker(null);
  }, []);

  const replay = useCallback(() => {
    if (simRef.current.phaseTime >= OVERLAY_GUARD) start(mode);
  }, [start, mode]);

  const swap = useCallback(() => {
    if (!simRef.current.swap()) return;
    gameAudio.playUiTick("card");
    haptic("selection");
  }, []);

  const choose = useCallback((id: RelicId | null) => {
    // Overlays open mid-spam, so the first moments ignore input meant for the drop rail.
    if (simRef.current.phaseTime < OVERLAY_GUARD || !simRef.current.draft(id)) return;
    gameAudio.playUiTick("brass");
    gameAudio.playCorrect(2);
    haptic("medium");
    setHud(snap(simRef.current));
    canvasRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current, stage = stageRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !stage || !ctx) return;
    const renderer = new FlaskRenderer(canvas, ctx);
    rendererRef.current = renderer;
    startedAt.current = performance.now();
    gameAudio.startAmbient("lab");

    let lastBox: readonly number[] = [];
    const measure = () => {
      const w = stage.clientWidth, h = stage.clientHeight;
      if (w < 2 || h < 2) return;
      // On wide stages the panels sit beside the flask; on narrow ones they stack above and below it.
      const stacked = window.matchMedia(STACKED_QUERY).matches;
      const box = [
        w, h, Math.min(2, window.devicePixelRatio || 1),
        stacked ? (boardRef.current?.offsetHeight ?? 0) + 12 : 14, stacked ? (footRef.current?.offsetHeight ?? 0) + 8 : 20,
      ] as const;
      if (box.every((v, i) => v === lastBox[i])) return;
      lastBox = box;
      renderer.resize(...box);
      // Resizing clears the canvas after this frame's draw, so repaint before the browser shows it.
      renderer.frame(simRef.current, 0, hoverRef.current);
      const { scale, ox, oy } = renderer.layout;
      setNextSpot({ x: ox + NEXT_SPOT.x * scale, y: oy + NEXT_SPOT.y * scale, r: Math.max(22, 38 * scale) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    if (boardRef.current) ro.observe(boardRef.current);
    if (footRef.current) ro.observe(footRef.current);

    let raf = 0, last = performance.now(), shown = snap(simRef.current), hudClock = 0, tickId = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const sim = simRef.current;
      const dir = (keysRef.current.right ? 1 : 0) - (keysRef.current.left ? 1 : 0);
      if (dir !== 0) sim.aim(sim.aimX + dir * 430 * dt);
      const slow = sim.phase === "shatter" && sim.phaseTime < 0.22 && !prefersReducedMotion() ? 0.24 : 1;
      const live = renderer.hitstop.step(dt) * slow;
      sim.step(live);
      for (const ev of sim.drainEvents()) {
        renderer.consume(ev);
        playEvent(ev);
        if (ev.type === "reaction") setTicker({ id: ++tickId, equation: ev.reaction.equation, kJ: ev.reaction.kJ, fresh: ev.isNew });
        else if (ev.type === "ante-start") setBanner({ ante: ev.ante, weather: ev.weather });
        else if (ev.type === "over") finishRef.current(ev.reason);
      }
      if (sim.phase === "draft" && sim.offers.length === 0) sim.draft(null);
      renderer.frame(sim, live, hoverRef.current);
      hudClock += dt;
      if (hudClock > 0.07 || sim.phase !== shown.phase) {
        hudClock = 0;
        const next = snap(sim);
        if (!sameSnap(shown, next)) { shown = next; setHud(next); }
      }
    };
    raf = requestAnimationFrame(loop);

    window.__etudeExotherm = {
      snapshot: () => {
        const sim = simRef.current;
        return {
          ...snap(sim), heat: sim.heat, overflow: sim.overflow, aimX: sim.aimX, current: sim.current, webgl: renderer.usesWebGL,
          cues: sim.tethers.flatMap((t) => (t.need ? [t.need] : [])),
          bodies: sim.bodies.map(({ species, x, y, r }) => ({ species, x, y, r })),
        };
      },
    };
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      rendererRef.current = null;
      gameAudio.stopAmbient();
      delete window.__etudeExotherm;
    };
  }, []);

  useEffect(() => {
    if (!banner) return;
    const id = window.setTimeout(() => setBanner(null), 1900);
    return () => window.clearTimeout(id);
  }, [banner]);
  useEffect(() => {
    if (!ticker) return;
    const id = window.setTimeout(() => setTicker(null), 3200);
    return () => window.clearTimeout(id);
  }, [ticker]);

  useEffect(() => {
    const keys = keysRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target instanceof Element ? e.target : null;
      const onControl = Boolean(el?.closest("button, a, input, textarea, select, [role='switch'], [data-radix-popper-content-wrapper]"));
      const sim = simRef.current;
      if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = true;
      else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = true;
      else if (e.code === "KeyX" && !e.repeat) swap();
      else if (e.code === "KeyR" && !e.repeat) start(mode);
      else if (sim.phase === "draft" && /^Digit[1-3]$/.test(e.code)) {
        const id = sim.offers[Number(e.code.slice(5)) - 1];
        if (id) choose(id);
      } else if ((e.code === "Space" || e.code === "Enter" || e.code === "ArrowDown") && !onControl) {
        if (sim.phase === "over") { if (!e.repeat) replay(); } else sim.drop();
      } else return;
      gameAudio.unlock();
      e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
      else if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
    };
    const clear = () => { keys.left = false; keys.right = false; };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", clear);
    };
  }, [swap, start, replay, choose, mode]);

  const aimAt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const layout = rendererRef.current?.layout;
    if (!layout) return;
    simRef.current.aim((e.clientX - e.currentTarget.getBoundingClientRect().left - layout.ox) / layout.scale);
  };

  const progress = Math.min(1, hud.anteScore / hud.target);
  const WeatherIcon = WEATHER_ICON[hud.weather];
  const stats = useMemo(() => result?.payload.stats.slice(0, 3) ?? [], [result]);

  return (
    <GameStageShell variant="floating" gameSlug="exotherm" className="exo-shell">
      <img className="exo-backdrop" src={backdropUrl} alt="" draggable={false} />
      <GameHud
        variant="floating" mode={mode} dayNumber={daily.dayNumber} onRestart={() => start(mode)} confirmRestart={hud.ante > 1 && hud.phase !== "over"}
        howToPlay={[tx("how1"), tx("how2"), tx("how3")]} controlsHint={tx("controls")} showAmbientToggle
        settingsSlot={(
          <div className="exo-mode" role="group" aria-label={tx("modeLabel")}>
            {(["daily", "endless"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => start(m)} data-exo-mode={m}>{tx(m === "daily" ? "modeDaily" : "modeEndless")}</button>
            ))}
          </div>
        )}
      >
        <span className="exo-total" data-exo-score={hud.score}>{fmtNumber(hud.score)}<small>kJ</small></span>
      </GameHud>

      <div ref={stageRef} className={cn("exo-stage", hud.alert && "is-alert")} data-exo-phase={hud.phase} data-exo-weather={hud.weather}>
        <canvas
          ref={canvasRef} className="exo-canvas" tabIndex={0} role="application" aria-label={tx("stage")}
          onPointerEnter={() => { hoverRef.current = true; }}
          onPointerLeave={() => { hoverRef.current = false; }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            hoverRef.current = true;
            aimAt(e);
          }}
          onPointerMove={aimAt}
          onPointerUp={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            aimAt(e);
            simRef.current.drop();
          }}
        />

        {nextSpot && hud.phase === "play" && hud.drops > 1 && (
          <button
            type="button" className="exo-swap" onClick={swap} title={tx("swap")} aria-label={tx("swap")} data-exo-swap
            style={{ left: nextSpot.x - nextSpot.r, top: nextSpot.y - nextSpot.r, width: nextSpot.r * 2, height: nextSpot.r * 2 }}
          />
        )}

        <div ref={boardRef} className={cn("exo-board", hud.phase === "settle" && "is-cleared")}>
          <div className="exo-board-head">
            <span className="exo-ante">{tx("ante", { n: hud.ante })}{hud.ante <= FINAL_ANTE && <small>/{FINAL_ANTE}</small>}</span>
            <span className={cn("exo-drops", hud.drops <= 4 && "is-low")} data-exo-drops={hud.drops}><Droplets aria-hidden="true" />{tx("drops", { n: hud.drops })}</span>
          </div>
          <div className={cn("exo-kj", hud.chain >= 2 && "is-warm", hud.chain >= 4 && "is-blazing")}>
            <strong>{fmtNumber(hud.anteScore)}</strong><span>/ {fmtNumber(hud.target)} kJ</span>
            {hud.chain >= 2 && <b key={hud.chain} className="exo-chain" aria-label={`${tx("chain")} ${hud.chain}`}>×{hud.chain}</b>}
          </div>
          <div className="exo-tube" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}><i style={{ transform: `scaleX(${progress})` }} /></div>
          <div className="exo-weather">
            <WeatherIcon aria-hidden="true" />
            <span><b>{tx(`weather.${hud.weather}`)}</b><em>{tx(`weatherFx.${hud.weather}`)}</em></span>
          </div>
        </div>

        <div ref={footRef} className="exo-rack" aria-label={tx("rack")}>
          {hud.relics.length === 0
            ? <span className="exo-rack-empty">{tx("rack")}</span>
            : hud.relics.map((id) => (
              <div key={id} className="exo-rack-item" title={`${tx(`relic.${id}`)}: ${tx(`relicFx.${id}`)}`} data-exo-relic={id}>
                <span className="exo-medal"><img src={RELIC_ART[RELIC_BY_ID[id].art]} alt="" draggable={false} /><i>{RELIC_BY_ID[id].mark}</i></span>
                <span className="exo-rack-text"><b>{tx(`relic.${id}`)}</b><em>{tx(`relicFx.${id}`)}</em></span>
              </div>
            ))}
        </div>

        {ticker && hud.phase !== "over" && (
          <div key={`ticker-${ticker.id}`} className={cn("exo-ticker", ticker.kJ < 0 && "is-cold", ticker.fresh && "is-fresh")} role="status">
            <span>{ticker.equation}</span><b>{ticker.kJ < 0 ? "−" : "+"}{fmtNumber(Math.abs(ticker.kJ))} kJ</b>
          </div>
        )}
        {hud.alert && <div className="exo-alert" role="alert">{tx(hud.alert === "heat" ? "overheat" : "overflow")}</div>}
        {hud.phase === "settle" && (
          <div className="exo-cleared" role="status" aria-live="polite" data-exo-cleared>
            <strong>{tx("anteCleared")}</strong>
            <span>{tx("ante", { n: hud.ante })}</span>
          </div>
        )}
        {banner && hud.phase === "play" && (
          <div className="exo-banner" key={`banner-${banner.ante}`} aria-hidden="true">
            <strong>{tx("ante", { n: banner.ante })}</strong><span>{tx(`weather.${banner.weather}`)}</span>
          </div>
        )}

        {hud.phase === "draft" && hud.offers.length > 0 && (
          <div className="exo-draft" role="dialog" aria-modal="true" aria-label={tx("draftTitle")} data-exo-draft>
            <p>{tx("draftSub", { n: hud.ante })}</p>
            <h2>{tx("draftTitle")}</h2>
            <div className="exo-draft-row">
              {hud.offers.map((id, i) => (
                <button key={id} type="button" className="exo-card" onClick={() => choose(id)} autoFocus={i === 0} data-exo-offer={id}>
                  <span className="exo-medal"><img src={RELIC_ART[RELIC_BY_ID[id].art]} alt="" draggable={false} /><i>{RELIC_BY_ID[id].mark}</i></span>
                  <span className="exo-card-text"><b>{tx(`relic.${id}`)}</b><em>{tx(`relicFx.${id}`)}</em></span>
                  <kbd aria-hidden="true">{i + 1}</kbd>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {result && (
        <GameResultModal
          open title={tx(END_TITLE[result.reason])} subtitle={tx(END_SUB[result.reason], { n: fmtNumber(result.short) })}
          scoreLabel={result.payload.primaryScoreLabel} scoreText={result.payload.primaryScoreText} grade={result.payload.grade}
          isNewBest={result.isBest} stats={stats} sharePayload={result.payload} onPlayAgain={replay}
        />
      )}
    </GameStageShell>
  );
}
