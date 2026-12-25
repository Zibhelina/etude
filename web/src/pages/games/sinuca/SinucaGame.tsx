// Full-viewport Sinuca game room (`/games/sinuca`) for iPad, Desktop, and Phone.
// Combines the 480Hz physics canvas, iPad pull-back power rail, interactive spin pad,
// animated Bot turns, live scoreboard with miniature remaining balls, and instant match setup.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  RotateCcw,
  SlidersHorizontal,
  Trophy,
  Users,
  Bot,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { recordSinucaMatch } from "../registry";
import { chooseBotShot } from "./ai";
import { sinucaAudio } from "./audio";
import { strikeCueBall } from "./physics";
import { createMatchState, getLegalTargetIds, getPlayerRemainingBalls, resolveCompletedShot } from "./rules";
import { SinucaCanvas } from "./SinucaCanvas";
import { SinucaPowerRail, SinucaSpinPad } from "./SinucaControls";
import {
  BALL_STYLES,
  type AimGuideMode,
  type BotDifficulty,
  type FeltTheme,
  type MatchState,
  type PlayMode,
  type PlayerId,
  type Ruleset,
} from "./types";
import "./sinuca.css";

const PREFS_KEY = "etude.games.sinuca.prefs.v1";

interface SinucaPrefs {
  felt: FeltTheme;
  aimGuide: AimGuideMode;
  railSide: "left" | "right";
  muted: boolean;
}

function loadPrefs(): SinucaPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SinucaPrefs>;
      return {
        felt: p.felt === "slate" || p.felt === "navy" ? p.felt : "emerald",
        aimGuide: p.aimGuide === "pro" ? "pro" : "standard",
        railSide: p.railSide === "left" ? "left" : "right",
        muted: Boolean(p.muted),
      };
    }
  } catch {
    /* ignore */
  }
  return { felt: "emerald", aimGuide: "standard", railSide: "right", muted: false };
}

function savePrefs(prefs: SinucaPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

function MiniBall({ id }: { id: number }) {
  const style = BALL_STYLES[id] ?? BALL_STYLES[1];
  return (
    <span
      className={cn("sinuca-mini-ball", style.stripe && "is-stripe")}
      style={{ ["--ball-c" as string]: style.color }}
      title={String(id)}
    >
      <span>{id}</span>
    </span>
  );
}

export function SinucaGame({
  initialMode,
  initialRuleset,
}: {
  initialMode?: PlayMode;
  initialRuleset?: Ruleset;
}) {
  const { t, fmtNumber } = useI18n();
  const [prefs, setPrefs] = useState<SinucaPrefs>(loadPrefs);
  const [mode, setMode] = useState<PlayMode>(initialMode ?? "2p");
  const [ruleset, setRuleset] = useState<Ruleset>(initialRuleset ?? "8ball");
  const [difficulty, setDifficulty] = useState<BotDifficulty>("club");
  const [fineAim, setFineAim] = useState(false);
  const [spin, setSpin] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragPower, setDragPower] = useState(0);
  const [match, setMatch] = useState<MatchState>(() =>
    createMatchState({
      mode: initialMode ?? "2p",
      ruleset: initialRuleset ?? "8ball",
      difficulty: "club",
    }),
  );

  const matchRef = useRef<MatchState>(match);
  matchRef.current = match;
  const aimAngleRef = useRef<number>(0);
  const pullbackRef = useRef<number>(0);
  const spinRef = useRef<{ x: number; y: number }>(spin);
  spinRef.current = spin;
  const strikeFlashRef = useRef<number>(0);
  const botTimerRef = useRef<number | null>(null);

  useEffect(() => {
    sinucaAudio.setMuted(prefs.muted);
    savePrefs(prefs);
  }, [prefs]);

  const clearBotTimers = useCallback(() => {
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearBotTimers(), [clearBotTimers]);

  /** Points the cue automatically toward a sensible legal target ball at the start of a turn. */
  const aimTowardLegalTarget = useCallback((state: MatchState) => {
    const cue = state.balls.find((b) => b.id === 0 && !b.potted);
    if (!cue) return;
    if (state.isBreakShot) {
      aimAngleRef.current = 0;
      return;
    }
    const targets = getLegalTargetIds(state);
    let nearestDist = Infinity;
    let bestAngle = aimAngleRef.current;
    for (const id of targets) {
      const b = state.balls.find((x) => x.id === id && !x.potted);
      if (!b) continue;
      const d = Math.hypot(b.x - cue.x, b.y - cue.y);
      if (d < nearestDist) {
        nearestDist = d;
        bestAngle = Math.atan2(b.y - cue.y, b.x - cue.x);
      }
    }
    aimAngleRef.current = bestAngle;
  }, []);

  const startNewMatch = useCallback(
    (nextMode: PlayMode, nextRuleset: Ruleset, nextDiff: BotDifficulty) => {
      clearBotTimers();
      const fresh = createMatchState({ mode: nextMode, ruleset: nextRuleset, difficulty: nextDiff });
      matchRef.current = fresh;
      aimAngleRef.current = 0;
      pullbackRef.current = 0;
      strikeFlashRef.current = 0;
      setSpin({ x: 0, y: 0 });
      setDragPower(0);
      setMode(nextMode);
      setRuleset(nextRuleset);
      setDifficulty(nextDiff);
      setMatch(fresh);
    },
    [clearBotTimers],
  );

  const commitShot = useCallback((power: number) => {
    const cur = matchRef.current;
    if (cur.phase !== "aiming" && cur.phase !== "ball-in-hand" && cur.phase !== "bot-thinking") return;
    const struck = strikeCueBall(cur.balls, aimAngleRef.current, power, spinRef.current.x, spinRef.current.y);
    if (!struck) return;
    sinucaAudio.playCueStrike(power);
    pullbackRef.current = 0;
    strikeFlashRef.current = 1;
    setDragPower(0);
    setSpin({ x: 0, y: 0 });

    const next: MatchState = {
      ...cur,
      phase: "shooting",
      bannerKey: null,
    };
    matchRef.current = next;
    setMatch(next);
  }, []);

  const handleShotComplete = useCallback(() => {
    const prev = matchRef.current;
    if (prev.phase !== "shooting") return;
    const resolved = resolveCompletedShot(prev);
    matchRef.current = resolved;
    aimTowardLegalTarget(resolved);
    setMatch(resolved);

    if (resolved.phase === "game-over" && resolved.winner) {
      sinucaAudio.playWinChime();
      haptic("medium");
      recordSinucaMatch({
        mode: resolved.mode,
        winner: resolved.winner,
        ballsPotted: resolved.totalPotted,
        maxRun: resolved.maxRun,
      });
    } else if (resolved.bannerTone === "foul") {
      haptic("soft");
    }
  }, [aimTowardLegalTarget]);

  // Smooth animated Bot turn execution.
  useEffect(() => {
    if (match.phase !== "bot-thinking") return;
    clearBotTimers();
    const plan = chooseBotShot(matchRef.current);

    if (plan.cuePlacement) {
      const cue = matchRef.current.balls.find((b) => b.id === 0);
      if (cue) {
        cue.x = plan.cuePlacement.x;
        cue.y = plan.cuePlacement.y;
        cue.potted = false;
      }
    }

    // Animate cue aiming smoothly toward the planned shot angle, then pull back & fire.
    const startAngle = aimAngleRef.current;
    let delta = plan.angle - startAngle;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;

    const animStart = performance.now();
    const aimDur = 520;
    const pullDur = 360;
    let raf = 0;

    const tick = (now: number) => {
      if (matchRef.current.phase !== "bot-thinking") return;
      const elapsed = now - animStart;
      if (elapsed < aimDur) {
        const k = 1 - Math.pow(1 - elapsed / aimDur, 3);
        aimAngleRef.current = startAngle + delta * k;
        pullbackRef.current = 0;
        raf = requestAnimationFrame(tick);
      } else if (elapsed < aimDur + pullDur) {
        aimAngleRef.current = plan.angle;
        const k = (elapsed - aimDur) / pullDur;
        pullbackRef.current = plan.power * (1 - Math.pow(1 - k, 2));
        raf = requestAnimationFrame(tick);
      } else {
        aimAngleRef.current = plan.angle;
        spinRef.current = { x: plan.spinX, y: plan.spinY };
        commitShot(plan.power);
      }
    };

    botTimerRef.current = window.setTimeout(() => {
      raf = requestAnimationFrame(tick);
    }, 280);

    return () => {
      clearBotTimers();
      cancelAnimationFrame(raf);
    };
  }, [match.phase, match.turnCount, clearBotTimers, commitShot]);

  // Desktop keyboard shortcuts (Arrow fine aim, R to re-rack).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const cur = matchRef.current;
      if (cur.phase !== "aiming" && cur.phase !== "ball-in-hand") return;
      const step = e.shiftKey ? 0.004 : fineAim ? 0.008 : 0.025;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        aimAngleRef.current -= step;
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        aimAngleRef.current += step;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fineAim]);

  const p1Balls = useMemo(() => getPlayerRemainingBalls(match, 1), [match]);
  const p2Balls = useMemo(() => getPlayerRemainingBalls(match, 2), [match]);

  const playerLabel = (p: PlayerId) => {
    if (match.mode === "free") return t("games.sinuca.modeFree");
    if (match.mode === "bot") return p === 1 ? t("games.sinuca.you") : t("games.sinuca.bot");
    return p === 1 ? t("games.sinuca.player1") : t("games.sinuca.player2");
  };

  const groupLabel = (p: PlayerId) => {
    if (match.ruleset === "sinuca7") return t("games.sinuca.pointsCount", { n: fmtNumber(match.scores[p]) });
    if (match.ruleset === "9ball") return t("games.sinuca.nextBall", { n: String(getLegalTargetIds(match)[0] ?? 9) });
    const g = match.groups[p];
    if (!g) return t("games.sinuca.openTable");
    return g === "solids" ? t("games.sinuca.solids") : t("games.sinuca.stripes");
  };

  const canShoot = match.phase === "aiming" || match.phase === "ball-in-hand";
  const hasSpin = Math.abs(spin.x) > 0.05 || Math.abs(spin.y) > 0.05;

  return (
    <section className="sinuca-room" data-sinuca-room>
      {/* Slim editorial top HUD */}
      <header className="sinuca-hud">
        <div className="sinuca-hud-left">
          <button
            type="button"
            className="sinuca-back-btn"
            onClick={() => navigate("/games", { top: true })}
            aria-label={t("games.sinuca.backToGames")}
          >
            <ChevronLeft className="size-4 shrink-0" strokeWidth={2} />
            <span className="sinuca-back-label">{t("shell.nav.games")}</span>
          </button>
          <span className="sinuca-ruleset-tag">
            {match.ruleset === "8ball"
              ? t("games.sinuca.rules8Ball")
              : match.ruleset === "sinuca7"
                ? t("games.sinuca.rulesSinuca7")
                : t("games.sinuca.rules9Ball")}
          </span>
          {(match.ruleset === "sinuca7" || match.ruleset === "9ball") && (
            <span className="sinuca-ruleset-tag gap-1.5">
              <span>{t("games.sinuca.nextShort")}</span>
              <MiniBall id={getLegalTargetIds(match)[0] ?? 1} />
            </span>
          )}
        </div>

        {/* Center Scoreboard */}
        <div className="sinuca-scoreboard" role="status" aria-live="polite">
          {match.mode === "free" ? (
            <div className="sinuca-free-pill">
              <Sparkles className="size-3.5" />
              <span>{t("games.sinuca.modeFree")}</span>
              <span className="sinuca-free-sep">·</span>
              <span className="tabular-nums">{t("games.sinuca.pottedCount", { n: fmtNumber(match.totalPotted) })}</span>
            </div>
          ) : (
            <>
              <div className={cn("sinuca-player-chip", match.currentPlayer === 1 && match.phase !== "game-over" && "is-active")}>
                <span className="sinuca-turn-dot" aria-hidden="true" />
                <div className="sinuca-player-meta">
                  <span className="sinuca-player-name">{playerLabel(1)}</span>
                  <span className="sinuca-player-sub">{groupLabel(1)}</span>
                </div>
                {match.ruleset === "8ball" && p1Balls.length > 0 && (
                  <div className="sinuca-ball-tray" aria-hidden="true">
                    {p1Balls.slice(0, 7).map((id) => <MiniBall key={id} id={id} />)}
                  </div>
                )}
              </div>

              <span className="sinuca-vs" aria-hidden="true">vs</span>

              <div className={cn("sinuca-player-chip is-right", match.currentPlayer === 2 && match.phase !== "game-over" && "is-active")}>
                {match.ruleset === "8ball" && p2Balls.length > 0 && (
                  <div className="sinuca-ball-tray" aria-hidden="true">
                    {p2Balls.slice(0, 7).map((id) => <MiniBall key={id} id={id} />)}
                  </div>
                )}
                <div className="sinuca-player-meta is-right">
                  <span className="sinuca-player-name">{playerLabel(2)}</span>
                  <span className="sinuca-player-sub">{groupLabel(2)}</span>
                </div>
                <span className="sinuca-turn-dot" aria-hidden="true" />
              </div>
            </>
          )}
        </div>

        {/* Right Quick Tools */}
        <div className="sinuca-hud-right">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn("sinuca-icon-btn", hasSpin && "is-active")}
                title={t("games.sinuca.spinTitle")}
                aria-label={t("games.sinuca.spinTitle")}
                data-sinuca-spin-trigger
              >
                <span className="sinuca-cue-icon" aria-hidden="true">
                  <span
                    className="sinuca-cue-icon-dot"
                    style={{
                      transform: `translate(${spin.x * 4.5}px, ${-spin.y * 4.5}px)`,
                    }}
                  />
                </span>
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="w-[216px] p-3">
              <SinucaSpinPad spinX={spin.x} spinY={spin.y} onChange={(x, y) => setSpin({ x, y })} />
            </ToolPopover>
          </Popover>

          <button
            type="button"
            className="sinuca-icon-btn sinuca-hide-phone"
            onClick={() => setPrefs((p) => ({ ...p, muted: !p.muted }))}
            title={prefs.muted ? t("games.sinuca.unmute") : t("games.sinuca.mute")}
            aria-label={prefs.muted ? t("games.sinuca.unmute") : t("games.sinuca.mute")}
          >
            {prefs.muted ? <VolumeX className="size-4" strokeWidth={1.85} /> : <Volume2 className="size-4" strokeWidth={1.85} />}
          </button>

          <button
            type="button"
            className="sinuca-icon-btn sinuca-hide-phone"
            onClick={() => startNewMatch(mode, ruleset, difficulty)}
            title={t("games.sinuca.rerack")}
            aria-label={t("games.sinuca.rerack")}
          >
            <RotateCcw className="size-4" strokeWidth={1.85} />
          </button>

          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="sinuca-icon-btn"
                title={t("games.sinuca.tableSettings")}
                aria-label={t("games.sinuca.tableSettings")}
                data-sinuca-settings-trigger
              >
                <SlidersHorizontal className="size-4" strokeWidth={1.85} />
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="sinuca-settings-pop">
              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.sinuca.settingMode")}</div>
                <div className="sinuca-seg-row">
                  {(["2p", "bot", "free"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={cn("sinuca-seg-btn", mode === m && "is-on")}
                      onClick={() => startNewMatch(m, ruleset, difficulty)}
                    >
                      {m === "2p" ? <Users className="size-3.5" /> : m === "bot" ? <Bot className="size-3.5" /> : <Sparkles className="size-3.5" />}
                      <span>{m === "2p" ? t("games.sinuca.mode2PShort") : m === "bot" ? t("games.sinuca.modeBotShort") : t("games.sinuca.modeFreeShort")}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.sinuca.settingRules")}</div>
                <div className="sinuca-seg-row">
                  {(["8ball", "sinuca7", "9ball"] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      className={cn("sinuca-seg-btn", ruleset === r && "is-on")}
                      onClick={() => startNewMatch(mode, r, difficulty)}
                    >
                      {r === "8ball"
                        ? t("games.sinuca.rules8Ball")
                        : r === "sinuca7"
                          ? t("games.sinuca.rulesSinuca7")
                          : t("games.sinuca.rules9Ball")}
                    </button>
                  ))}
                </div>
              </div>

              {mode === "bot" && (
                <div className="sinuca-pop-section">
                  <div className="sinuca-pop-label">{t("games.sinuca.settingDifficulty")}</div>
                  <div className="sinuca-seg-row">
                    {(["casual", "club", "shark"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={cn("sinuca-seg-btn", difficulty === d && "is-on")}
                        onClick={() => startNewMatch(mode, ruleset, d)}
                      >
                        {d === "casual"
                          ? t("games.sinuca.diffCasual")
                          : d === "club"
                            ? t("games.sinuca.diffClub")
                            : t("games.sinuca.diffShark")}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.sinuca.settingFelt")}</div>
                <div className="sinuca-seg-row">
                  {(["emerald", "slate", "navy"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={cn("sinuca-seg-btn", prefs.felt === f && "is-on")}
                      onClick={() => setPrefs((p) => ({ ...p, felt: f }))}
                    >
                      <span className={cn("sinuca-felt-dot", `is-${f}`)} aria-hidden="true" />
                      <span>
                        {f === "emerald"
                          ? t("games.sinuca.feltEmerald")
                          : f === "slate"
                            ? t("games.sinuca.feltSlate")
                            : t("games.sinuca.feltNavy")}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="sinuca-pop-section">
                <div className="sinuca-pop-label">{t("games.sinuca.settingAimGuide")}</div>
                <div className="sinuca-seg-row">
                  {(["standard", "pro"] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      className={cn("sinuca-seg-btn", prefs.aimGuide === a && "is-on")}
                      onClick={() => setPrefs((p) => ({ ...p, aimGuide: a }))}
                    >
                      {a === "standard" ? t("games.sinuca.aimStandard") : t("games.sinuca.aimPro")}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sinuca-pop-actions">
                <button
                  type="button"
                  className="sinuca-seg-btn"
                  onClick={() => setPrefs((p) => ({ ...p, muted: !p.muted }))}
                >
                  {prefs.muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
                  <span>{prefs.muted ? t("games.sinuca.unmute") : t("games.sinuca.mute")}</span>
                </button>
                <button
                  type="button"
                  className="sinuca-seg-btn"
                  onClick={() => startNewMatch(mode, ruleset, difficulty)}
                >
                  <RotateCcw className="size-3.5" />
                  <span>{t("games.sinuca.rerack")}</span>
                </button>
              </div>
            </ToolPopover>
          </Popover>
        </div>
      </header>

      {/* Main Play Stage: Table + Touch Power Rail */}
      <div className={cn("sinuca-stage", prefs.railSide === "left" && "is-rail-left")}>
        <div className="sinuca-table-area">
          <SinucaCanvas
            matchRef={matchRef}
            aimAngleRef={aimAngleRef}
            pullbackRef={pullbackRef}
            spinRef={spinRef}
            strikeFlashRef={strikeFlashRef}
            felt={prefs.felt}
            aimGuide={prefs.aimGuide}
            fineAim={fineAim}
            onShotComplete={handleShotComplete}
            onCueDragPower={(p) => setDragPower(p)}
            onCommitShot={commitShot}
            onBallPlaced={() => {
              // Keep ball-in-hand active until shot so player can adjust again, just update subtle cue aim.
              aimTowardLegalTarget(matchRef.current);
            }}
          />

          {/* Non-intrusive live status pill */}
          {(match.bannerKey || match.phase === "ball-in-hand" || match.phase === "bot-thinking") && match.phase !== "game-over" && (
            <div
              className={cn(
                "sinuca-status-pill",
                match.bannerTone === "foul" && "is-foul",
                match.bannerTone === "good" && "is-good",
              )}
              data-sinuca-status
            >
              {match.phase === "bot-thinking"
                ? t("games.sinuca.banner.botThinking")
                : match.phase === "ball-in-hand"
                  ? `${playerLabel(match.currentPlayer)} · ${t("games.sinuca.banner.ballInHand")}`
                  : match.bannerKey
                    ? t(match.bannerKey, { player: playerLabel(match.currentPlayer) })
                    : null}
            </div>
          )}

          {/* Victory Overlay */}
          {match.phase === "game-over" && match.winner && (
            <div className="sinuca-win-overlay" role="dialog" aria-modal="true" data-sinuca-win>
              <div className="sinuca-win-card">
                <div className="sinuca-win-icon">
                  <Trophy className="size-6" strokeWidth={1.75} />
                </div>
                <h2 className="sinuca-win-title">
                  {t("games.sinuca.win.headline", { player: playerLabel(match.winner) })}
                </h2>
                {match.winReasonKey && (
                  <p className="sinuca-win-sub">{t(match.winReasonKey)}</p>
                )}
                <div className="sinuca-win-stats">
                  <div>
                    <strong className="tabular-nums">{fmtNumber(match.totalPotted)}</strong>
                    <span>{t("games.sinuca.statBalls")}</span>
                  </div>
                  <div>
                    <strong className="tabular-nums">{fmtNumber(match.maxRun)}</strong>
                    <span>{t("games.sinuca.statBestRun")}</span>
                  </div>
                  {match.ruleset === "sinuca7" && (
                    <div>
                      <strong className="tabular-nums">{match.scores[1]}–{match.scores[2]}</strong>
                      <span>{t("games.sinuca.statScore")}</span>
                    </div>
                  )}
                </div>
                <div className="sinuca-win-actions">
                  <button
                    type="button"
                    className="sinuca-btn-primary"
                    onClick={() => startNewMatch(mode, ruleset, difficulty)}
                  >
                    {t("games.sinuca.playAgain")}
                  </button>
                  <button
                    type="button"
                    className="sinuca-btn-secondary"
                    onClick={() => navigate("/games", { top: true })}
                  >
                    {t("games.sinuca.backToGames")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <SinucaPowerRail
          disabled={!canShoot}
          externalPower={dragPower}
          side={prefs.railSide}
          fineAim={fineAim}
          onToggleFineAim={() => setFineAim((v) => !v)}
          onToggleSide={() => setPrefs((p) => ({ ...p, railSide: p.railSide === "right" ? "left" : "right" }))}
          onPowerChange={(pwr) => {
            pullbackRef.current = pwr;
            setDragPower(pwr);
          }}
          onShoot={commitShot}
          onNudgeAim={(d) => {
            aimAngleRef.current += d;
          }}
        />
      </div>
    </section>
  );
}
