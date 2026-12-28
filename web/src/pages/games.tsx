// Dedicated Games Hub (`/games`) and active game host (`/games/:id`) across Desktop, iPad, Phone, and Web Edition.
// Unifies 3D Living Worlds (Three.js + GLSL), Educational Originals (16:9 key-art capsules), and Tabletop & Party classics.

import { Component, Fragment, Suspense, lazy, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Bot, Check, Eye, Mic, Play, RotateCcw, Sparkles, Swords, Users } from "lucide-react";
import aetherDriftCover from "@/assets/games/aether-drift.webp";
import babelExpressCapsule from "@/assets/games/babel-express/capsule.webp";
import exothermCapsule from "@/assets/games/exotherm/capsule.webp";
import luminaGroveCover from "@/assets/games/lumina-grove.webp";
import lysisCapsule from "@/assets/games/lysis/capsule.webp";
import overclockCapsule from "@/assets/games/overclock/capsule.webp";
import slipstreamCapsule from "@/assets/games/slipstream/capsule.webp";
import shanshuiCover from "@/assets/games/shanshui.webp";
import sonoraCover from "@/assets/games/sonora.webp";
import { reportMountError } from "@/components/lazy-boundary";
import { Page } from "@/components/page";
import { PhoneAskButton, PhoneMenuButton, PhoneTitle } from "@/components/phone-shell";
import { PageTitle } from "@/components/ui/workspace";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { getPhoneReturnTarget, setPhoneNavDir } from "@/lib/phone-nav";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { AirHockeyGame } from "./games/air-hockey/AirHockeyGame";
import { CharadesGame } from "./games/party/CharadesGame";
import { ImpostorGame } from "./games/party/ImpostorGame";
import {
  GAME_CATEGORIES, HUB_KEYS, LIVING_WORLDS_CATALOG, filterEducationalGames, hubText,
  isEducationalGameId, isLivingWorldGameId, loadSinucaStats,
  type EducationalGameEntry, type EducationalGameId, type GameCategory, type LivingWorldGameId,
} from "./games/registry";
import { dayNumberForDate, toLocalDateIso } from "./games/shared/daily";
import { GAMES_SCORES_EVENT, hasCompletedToday, loadAllGameProgress, type GameProgressRecord } from "./games/shared/scores";
import { SinucaGame } from "./games/sinuca/SinucaGame";
import { computeTableLayout, renderSinucaFrame } from "./games/sinuca/renderer";
import { buildRack } from "./games/sinuca/rules";
import type { PlayMode, Ruleset } from "./games/sinuca/types";
import "./games.css";

// Per-game dynamic chunks so visiting `/games` never downloads Three.js, shaders, game engines, or stage art.
const LazyLuminaGroveGame = lazy(() => import("./games/lumina-grove/LuminaGroveGame"));
const LazyAetherDriftGame = lazy(() => import("./games/aether-drift/AetherDriftGame"));
const LazySonoraGame = lazy(() => import("./games/sonora/SonoraGame"));
const LazyShanshuiGame = lazy(() => import("./games/shanshui/ShanshuiGame"));
const LazyExothermGame = lazy(() => import("./games/exotherm/ExothermGame").then((m) => ({ default: m.ExothermGame })));
const LazySlipstreamGame = lazy(() => import("./games/slipstream/SlipstreamGame").then((m) => ({ default: m.SlipstreamGame })));
const LazyLysisGame = lazy(() => import("./games/lysis/LysisGame").then((m) => ({ default: m.LysisGame })));
const LazyOverclockGame = lazy(() => import("./games/overclock/OverclockGame").then((m) => ({ default: m.OverclockGame })));
const LazyBabelExpressGame = lazy(() => import("./games/babel-express/BabelExpressGame").then((m) => ({ default: m.BabelExpressGame })));

const WORLD_COVER_ART: Readonly<Record<LivingWorldGameId, string>> = {
  "lumina-grove": luminaGroveCover,
  "aether-drift": aetherDriftCover,
  sonora: sonoraCover,
  shanshui: shanshuiCover,
};

const CAPSULE_ART: Readonly<Record<EducationalGameId, string>> = {
  exotherm: exothermCapsule,
  slipstream: slipstreamCapsule,
  lysis: lysisCapsule,
  overclock: overclockCapsule,
  "babel-express": babelExpressCapsule,
};

type EduLaunchMode = "daily" | "endless";
const parseMode = (raw: string | null | undefined): PlayMode => (raw === "bot" || raw === "free" ? raw : "2p");
const parseRuleset = (raw: string | null | undefined): Ruleset => (raw === "sinuca7" || raw === "9ball" ? raw : "8ball");
const parseEduMode = (raw: string | null | undefined): EduLaunchMode | undefined =>
  raw === "daily" || raw === "endless" ? raw : undefined;

function WorldLoadingFallback({ label }: { readonly label: string }) {
  return (
    <div className="games-world-loading" role="status" aria-live="polite">
      <div className="games-world-loading-dot" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

interface GameLaunchBoundaryProps {
  readonly gameKey: string;
  readonly title: string;
  readonly body: string;
  readonly retryLabel: string;
  readonly backLabel: string;
  readonly onBack: () => void;
  readonly children: ReactNode;
}
interface GameLaunchBoundaryState { readonly failed: boolean; readonly gameKey: string; readonly attempt: number; }

/** Isolates chunk or runtime failures inside an active lazy-loaded game without breaking the shell. */
class GameLaunchBoundary extends Component<GameLaunchBoundaryProps, GameLaunchBoundaryState> {
  state: GameLaunchBoundaryState = { failed: false, gameKey: this.props.gameKey, attempt: 0 };

  static getDerivedStateFromError(): Partial<GameLaunchBoundaryState> {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: GameLaunchBoundaryProps, state: GameLaunchBoundaryState): Partial<GameLaunchBoundaryState> | null {
    return props.gameKey === state.gameKey ? null : { failed: false, gameKey: props.gameKey };
  }

  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    reportMountError(error, info?.componentStack);
  }

  private handleRetry = () => {
    this.setState((prev) => ({ failed: false, attempt: prev.attempt + 1 }));
  };

  render() {
    if (!this.state.failed) return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
    return (
      <div className="games-launch-error" role="alert" data-game-launch-error>
        <div className="games-launch-error-card">
          <h2>{this.props.title}</h2>
          <p>{this.props.body}</p>
          <div className="games-capsule-actions">
            <button type="button" className="games-cta-primary" onClick={this.handleRetry}>
              <RotateCcw className="size-3.5 shrink-0" strokeWidth={1.9} />
              <span>{this.props.retryLabel}</span>
            </button>
            <button type="button" className="games-cta-secondary" onClick={this.props.onBack}>
              <span>{this.props.backLabel}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}

/** Crisp live HDPI miniature preview of the Sinuca table rendered directly from the real table renderer. */
function SinucaPreviewCanvas({ ruleset }: { ruleset: Ruleset }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const draw = () => {
      const rect = wrap.getBoundingClientRect();
      const cssW = Math.max(240, Math.floor(rect.width));
      const cssH = Math.max(140, Math.floor(rect.height));
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const balls = buildRack(ruleset);
      const fit = computeTableLayout(cssW, cssH);
      renderSinucaFrame(ctx, cssW, cssH, dpr, {
        balls, felt: "emerald", portrait: false, phase: "aiming", kitchenOnly: false, aim: null,
        cueAngle: -0.05, pullback: 0.14, legalTargetIds: [], showCue: true,
        offsetX: fit.offsetX, offsetY: fit.offsetY, scale: fit.scale, strikeFlash: 0, cueLength: 175,
      });
    };

    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, [ruleset]);

  return (
    <div ref={wrapRef} className="games-sinuca-preview" aria-hidden="true">
      <canvas ref={canvasRef} className="games-sinuca-preview-canvas" />
    </div>
  );
}

interface HubProgressSnapshot {
  readonly dayNumber: number;
  readonly progress: Record<string, GameProgressRecord>;
  readonly completed: Readonly<Record<EducationalGameId, boolean>>;
}

function readHubProgress(): HubProgressSnapshot {
  const dateIso = toLocalDateIso();
  return {
    dayNumber: dayNumberForDate(dateIso),
    progress: loadAllGameProgress(),
    completed: {
      exotherm: hasCompletedToday("exotherm", dateIso),
      slipstream: hasCompletedToday("slipstream", dateIso),
      lysis: hasCompletedToday("lysis", dateIso),
      overclock: hasCompletedToday("overclock", dateIso),
      "babel-express": hasCompletedToday("babel-express", dateIso),
    },
  };
}

function CapsuleCard({
  entry, dayNumber, bestScore, completedToday, onPlay, onDaily,
}: {
  readonly entry: EducationalGameEntry;
  readonly dayNumber: number;
  readonly bestScore: number;
  readonly completedToday: boolean;
  readonly onPlay: () => void;
  readonly onDaily: () => void;
}) {
  const { t, fmtNumber } = useI18n();
  const title = hubText(t, entry.titleKey, entry.titleFallback);
  const subtitle = hubText(t, entry.subtitleKey, entry.subtitleFallback);
  const genre = hubText(t, entry.badgeKey, entry.badgeFallback);
  const subject = hubText(t, entry.subjectKey, entry.subjectFallback);
  const players = hubText(t, entry.playersKey, entry.playersFallback);
  const dailyLabel = hubText(t, HUB_KEYS.dailyBadge, "Daily #{n}", { n: dayNumber });
  const playLabel = hubText(t, HUB_KEYS.play, "Play");
  const openAria = hubText(t, HUB_KEYS.openGameAria, "Open {title}", { title });
  const dailyDoneAria = hubText(t, HUB_KEYS.dailyDoneAria, "Daily #{n} completed", { n: dayNumber });

  return (
    <article className="games-capsule-card" data-game-card={entry.id}>
      <div className="games-capsule-media">
        <button type="button" className="games-capsule-cover-hit" onClick={onPlay} aria-label={openAria}>
          <img
            src={CAPSULE_ART[entry.id]} alt="" width={1280} height={720}
            loading="eager" decoding="async"
            className="games-capsule-img" draggable={false}
          />
        </button>

        {completedToday && (
          <span
            className="games-capsule-badge is-left"
            data-daily-completed="true"
            aria-label={dailyDoneAria}
          >
            <span className="games-capsule-done-dot" aria-hidden="true" />
            <span>{dailyLabel}</span>
            <Check className="size-3 shrink-0" strokeWidth={2.4} aria-hidden="true" />
          </span>
        )}

        {bestScore > 0 && (
          <span className="games-capsule-badge is-right" data-best-badge>
            {hubText(t, HUB_KEYS.bestScore, "Best {score}", { score: fmtNumber(Math.round(bestScore)) })}
          </span>
        )}
      </div>

      <div className="games-capsule-body">
        <div className="games-capsule-meta">
          <span className="games-chip">{genre}</span>
          <span className="games-chip-muted">{subject}</span>
          <span className="games-capsule-duration">{players}</span>
        </div>

        <h3 className="games-capsule-title">{title}</h3>
        <p className="games-capsule-desc">{subtitle}</p>

        <div className="games-capsule-actions">
          <button type="button" className="games-cta-primary" data-game-launch={`${entry.id}:endless`} onClick={onPlay}>
            <Play className="size-3.5 fill-current shrink-0" />
            <span>{playLabel}</span>
          </button>
          <button type="button" className="games-cta-secondary" data-game-launch={`${entry.id}:daily`} onClick={onDaily}>
            <Sparkles className="size-3.5 shrink-0" strokeWidth={1.85} />
            <span>{dailyLabel}</span>
          </button>
        </div>
      </div>
    </article>
  );
}

function renderLivingWorldStage(slug: LivingWorldGameId): ReactNode {
  switch (slug) {
    case "lumina-grove": return <LazyLuminaGroveGame />;
    case "aether-drift": return <LazyAetherDriftGame />;
    case "sonora": return <LazySonoraGame />;
    case "shanshui": return <LazyShanshuiGame />;
  }
}

function renderEducationalStage(slug: EducationalGameId, mode: EduLaunchMode | undefined): ReactNode {
  const key = `${slug}:${mode ?? "default"}`;
  switch (slug) {
    case "exotherm": return <LazyExothermGame key={key} initialMode={mode} />;
    case "slipstream": return <LazySlipstreamGame key={key} initialMode={mode} />;
    case "lysis": return <LazyLysisGame key={key} initialMode={mode} />;
    case "overclock": return <LazyOverclockGame key={key} initialMode={mode} />;
    case "babel-express": return <LazyBabelExpressGame key={key} initialMode={mode} />;
  }
}

function GamesHub({
  category, onCategory, selectedRuleset, onRuleset, onOpenGame,
}: {
  readonly category: GameCategory;
  readonly onCategory: (next: GameCategory) => void;
  readonly selectedRuleset: Ruleset;
  readonly onRuleset: (next: Ruleset) => void;
  readonly onOpenGame: (route: string) => void;
}) {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  const [hubProgress, setHubProgress] = useState<HubProgressSnapshot>(() => readHubProgress());
  const stats = loadSinucaStats();
  const returnTarget = phone ? getPhoneReturnTarget("/games") : null;

  useEffect(() => {
    const sync = () => setHubProgress(readHubProgress());
    window.addEventListener(GAMES_SCORES_EVENT, sync);
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener(GAMES_SCORES_EVENT, sync);
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  const visibleOriginals = useMemo(() => filterEducationalGames(category), [category]);
  const showWorlds = category === "all" || category === "worlds";
  const showOriginals = visibleOriginals.length > 0;
  const showTabletop = category === "all" || category === "tabletop";
  const launchSinuca = (mode: PlayMode) => onOpenGame(`/games/sinuca?mode=${mode}&rules=${selectedRuleset}`);
  const dailyStamp = hubText(t, HUB_KEYS.dailyStamp, "Daily #{n} · Resets at midnight", { n: hubProgress.dayNumber });

  const rulesetDesc =
    selectedRuleset === "8ball"
      ? t("games.sinuca.desc8Ball")
      : selectedRuleset === "sinuca7"
        ? t("games.sinuca.descSinuca7")
        : t("games.sinuca.desc9Ball");

  const content = (
    <div className="games-hub-body">
      <div className="games-filter-bar" role="group" aria-label={hubText(t, HUB_KEYS.filterAria, "Filter games by category")}>
        {GAME_CATEGORIES.map((cat) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              aria-pressed={active}
              data-games-filter={cat.id}
              className={cn("games-filter-chip", active && "is-active")}
              onClick={() => { haptic("selection"); onCategory(cat.id); }}
            >
              {hubText(t, cat.labelKey, cat.labelFallback)}
            </button>
          );
        })}
      </div>

      {/* Section 1 — Flagship 3D Living Worlds (Three.js + Custom GLSL) */}
      {showWorlds && (
        <section className="games-section games-worlds-section" data-games-section="worlds">
          <div className="games-section-head">
            <div className="games-section-head-copy">
              <h2>{t("games.worlds.heading")}</h2>
              <p>{t("games.worlds.subtitle")}</p>
            </div>
          </div>

          <div className="games-worlds-grid">
            {LIVING_WORLDS_CATALOG.map((w) => (
              <article key={w.id} className="games-world-card" data-game-card={w.id}>
                <button
                  type="button"
                  className="games-world-cover-btn"
                  onClick={() => onOpenGame(w.route)}
                  aria-label={t(w.titleKey)}
                >
                  <img
                    src={WORLD_COVER_ART[w.id]}
                    alt={t(w.titleKey)}
                    className="games-world-cover"
                    loading="eager"
                    decoding="async"
                    draggable={false}
                  />
                </button>
                <div className="games-world-body">
                  <div className="games-hero-meta">
                    <span className="games-chip">{t(w.badgeKey)}</span>
                    <span className="games-chip-muted">{t(w.genreKey)}</span>
                  </div>
                  <h3>{t(w.titleKey)}</h3>
                  <p>{t(w.subtitleKey)}</p>
                  <div className="games-tile-actions">
                    <button
                      type="button"
                      className="games-cta-primary"
                      data-world-launch={w.id}
                      onClick={() => onOpenGame(w.route)}
                    >
                      <Play className="size-4 fill-current" />
                      <span>{t("games.worlds.play")}</span>
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Section 2 — Educational Originals (Steam 16:9 Key-Art Capsule Grid) */}
      {showOriginals && (
        <section className="games-section" data-games-section="originals">
          <div className="games-section-head">
            <div className="games-section-head-copy">
              <h2>{hubText(t, HUB_KEYS.originalsHeading, "Educational Originals")}</h2>
              <p>{hubText(t, HUB_KEYS.originalsSubtitle, "One daily seed shared worldwide, plus endless runs that build real intuition.")}</p>
            </div>
            <span className="games-daily-stamp" data-games-daily-stamp>
              <Sparkles className="size-3.5 shrink-0" strokeWidth={1.85} />
              <span>{dailyStamp}</span>
            </span>
          </div>

          <div className="games-capsule-grid" data-count={visibleOriginals.length}>
            {visibleOriginals.map((entry) => (
              <CapsuleCard
                key={entry.id}
                entry={entry}
                dayNumber={hubProgress.dayNumber}
                bestScore={hubProgress.progress[entry.id]?.bestScore ?? 0}
                completedToday={hubProgress.completed[entry.id]}
                onPlay={() => onOpenGame(`${entry.route}?mode=endless`)}
                onDaily={() => onOpenGame(`${entry.route}?mode=daily`)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Section 3 — Tabletop & Party */}
      {showTabletop && (
        <section className="games-section games-tabletop-section" data-games-section="tabletop">
          <div className="games-section-head">
            <div className="games-section-head-copy">
              <h2>{hubText(t, HUB_KEYS.tabletopHeading, "Tabletop & Party")}</h2>
              <p>{hubText(t, HUB_KEYS.tabletopSubtitle, t("games.family.subtitle"))}</p>
            </div>
          </div>

          <article className="games-hero-card" data-game-card="sinuca">
            <div className="games-hero-media">
              <SinucaPreviewCanvas ruleset={selectedRuleset} />
            </div>

            <div className="games-hero-content">
              <div className="games-hero-meta">
                <span className="games-chip">{t("games.sinuca.badge")}</span>
                <span className="games-chip-muted">{t("games.sinuca.playersTag")}</span>
              </div>

              <h3 className="games-hero-title">{t("games.sinuca.title")}</h3>
              <p className="games-hero-desc">{t("games.sinuca.subtitle")}</p>

              <div className="games-ruleset-bar" role="radiogroup" aria-label={t("games.sinuca.settingRules")}>
                {(["8ball", "sinuca7", "9ball"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="radio"
                    aria-checked={selectedRuleset === r}
                    className={cn("games-ruleset-pill", selectedRuleset === r && "is-active")}
                    onClick={() => { haptic("selection"); onRuleset(r); }}
                  >
                    {r === "8ball" ? t("games.sinuca.rules8Ball") : r === "sinuca7" ? t("games.sinuca.rulesSinuca7") : t("games.sinuca.rules9Ball")}
                  </button>
                ))}
              </div>
              <p className="games-ruleset-hint">{rulesetDesc}</p>

              <div className="games-launch-row">
                <button type="button" className="games-cta-primary" data-sinuca-launch="2p" onClick={() => launchSinuca("2p")}>
                  <Play className="size-4 fill-current" />
                  <span>{t("games.sinuca.play2P")}</span>
                </button>
                <button type="button" className="games-cta-secondary" data-sinuca-launch="bot" onClick={() => launchSinuca("bot")}>
                  <Bot className="size-4" strokeWidth={1.85} />
                  <span>{t("games.sinuca.playBot")}</span>
                </button>
                <button type="button" className="games-cta-secondary" data-sinuca-launch="free" onClick={() => launchSinuca("free")}>
                  <Sparkles className="size-4" strokeWidth={1.85} />
                  <span>{t("games.sinuca.modeFree")}</span>
                </button>
              </div>
            </div>
          </article>

          <div className="games-grid">
            <article className="games-tile" data-game-card="air-hockey">
              <div className="games-tile-top">
                <div className="games-tile-icon"><Swords className="size-5" strokeWidth={1.75} /></div>
                <div className="games-hero-meta">
                  <span className="games-chip">{t("games.hockey.badge")}</span>
                  <span className="games-chip-muted">{t("games.hockey.playersTag")}</span>
                </div>
              </div>
              <h3>{t("games.hockey.title")}</h3>
              <p>{t("games.hockey.subtitle")}</p>
              <div className="games-tile-actions">
                <button type="button" className="games-cta-primary" data-hockey-launch="2p" onClick={() => onOpenGame("/games/air-hockey?mode=2p")}>
                  <Play className="size-4 fill-current" />
                  <span>{t("games.sinuca.play2P")}</span>
                </button>
                <button type="button" className="games-cta-secondary" data-hockey-launch="bot" onClick={() => onOpenGame("/games/air-hockey?mode=bot")}>
                  <Bot className="size-4" strokeWidth={1.85} />
                  <span>{t("games.sinuca.playBot")}</span>
                </button>
              </div>
            </article>

            <article className="games-tile" data-game-card="impostor">
              <div className="games-tile-top">
                <div className="games-tile-icon"><Eye className="size-5" strokeWidth={1.75} /></div>
                <div className="games-hero-meta">
                  <span className="games-chip">{t("games.impostor.badge")}</span>
                  <span className="games-chip-muted">{t("games.impostor.playersTag")}</span>
                </div>
              </div>
              <h3>{t("games.impostor.title")}</h3>
              <p>{t("games.impostor.subtitle")}</p>
              <div className="games-tile-actions">
                <button type="button" className="games-cta-primary" data-impostor-launch onClick={() => onOpenGame("/games/impostor")}>
                  <Users className="size-4" strokeWidth={1.85} />
                  <span>{t("games.party.play")}</span>
                </button>
              </div>
            </article>

            <article className="games-tile" data-game-card="charades">
              <div className="games-tile-top">
                <div className="games-tile-icon"><Mic className="size-5" strokeWidth={1.75} /></div>
                <div className="games-hero-meta">
                  <span className="games-chip">{t("games.charades.badge")}</span>
                  <span className="games-chip-muted">{t("games.charades.playersTag")}</span>
                </div>
              </div>
              <h3>{t("games.charades.title")}</h3>
              <p>{t("games.charades.subtitle")}</p>
              <div className="games-tile-actions">
                <button type="button" className="games-cta-primary" data-charades-launch onClick={() => onOpenGame("/games/charades")}>
                  <Play className="size-4 fill-current" />
                  <span>{t("games.party.play")}</span>
                </button>
              </div>
            </article>
          </div>

          <div className="games-footer-grid">
            <div className="games-info-panel">
              <h3>{t("games.sinuca.howToPlayTitle")}</h3>
              <ul className="games-tips-list">
                <li><Users className="size-4 shrink-0" strokeWidth={1.8} /><span>{t("games.sinuca.tipAim")}</span></li>
                <li><Play className="size-4 shrink-0" strokeWidth={1.8} /><span>{t("games.sinuca.tipPower")}</span></li>
                <li><Sparkles className="size-4 shrink-0" strokeWidth={1.8} /><span>{t("games.sinuca.tipSpin")}</span></li>
              </ul>
            </div>

            <div className="games-stats-panel">
              <h3>{t("games.sinuca.statsTitle")}</h3>
              <div className="games-stats-grid">
                <div className="games-stat-cell">
                  <strong className="tabular-nums">{fmtNumber(stats.matchesPlayed)}</strong>
                  <span>{t("games.sinuca.statMatches")}</span>
                </div>
                <div className="games-stat-cell">
                  <strong className="tabular-nums">{fmtNumber(stats.ballsPotted)}</strong>
                  <span>{t("games.sinuca.statBalls")}</span>
                </div>
                <div className="games-stat-cell">
                  <strong className="tabular-nums">{fmtNumber(stats.bestStreak)}</strong>
                  <span>{t("games.sinuca.statBestRun")}</span>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );

  if (phone) {
    return (
      <section className="min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom))]" data-games-page>
        <PhoneTitle
          title={t("shell.nav.games")}
          back={returnTarget ? { label: t("shell.more.title"), onClick: () => { setPhoneNavDir("pop"); navigate(returnTarget); } } : undefined}
          menu={returnTarget ? undefined : <PhoneMenuButton className="-ml-2" />}
          actions={<PhoneAskButton />}
        />
        <div className="px-4 pt-2">{content}</div>
      </section>
    );
  }

  return (
    <Page wide className="games-page">
      <div data-games-page>
        <header className="games-header">
          <PageTitle>{t("shell.nav.games")}</PageTitle>
          <p className="games-subtitle">
            {hubText(t, HUB_KEYS.storeSubtitle, "Handcrafted educational originals and touch-first tabletop classics.")}
          </p>
        </header>
        {content}
      </div>
    </Page>
  );
}

export function GamesPage({
  game, mode: initialModeParam, rules: initialRulesParam,
}: {
  game?: string | null;
  mode?: string | null;
  rules?: string | null;
}) {
  const { t } = useI18n();
  const phone = usePhone();
  const [category, setCategory] = useState<GameCategory>("all");
  const [selectedRuleset, setSelectedRuleset] = useState<Ruleset>(() => parseRuleset(initialRulesParam));

  const openGame = (route: string) => {
    haptic("light");
    if (phone) setPhoneNavDir("push");
    navigate(route, { top: true });
  };

  if (isLivingWorldGameId(game)) {
    return (
      <GameLaunchBoundary
        gameKey={game}
        title={hubText(t, HUB_KEYS.loadErrorTitle, "Couldn't load this game")}
        body={hubText(t, HUB_KEYS.loadErrorBody, "Something interrupted loading. Try again or return to the games hub.")}
        retryLabel={hubText(t, HUB_KEYS.retry, "Try again")}
        backLabel={hubText(t, HUB_KEYS.backToGames, "Back to Games")}
        onBack={() => navigate("/games", { top: true })}
      >
        <Suspense fallback={<WorldLoadingFallback label={t("games.worlds.loading")} />}>
          {renderLivingWorldStage(game)}
        </Suspense>
      </GameLaunchBoundary>
    );
  }

  if (isEducationalGameId(game)) {
    const eduMode = parseEduMode(initialModeParam);
    const gameKey = `${game}:${eduMode ?? "default"}`;
    return (
      <GameLaunchBoundary
        gameKey={gameKey}
        title={hubText(t, HUB_KEYS.loadErrorTitle, "Couldn't load this game")}
        body={hubText(t, HUB_KEYS.loadErrorBody, "Something interrupted loading. Try again or return to the games hub.")}
        retryLabel={hubText(t, HUB_KEYS.retry, "Try again")}
        backLabel={hubText(t, HUB_KEYS.backToGames, "Back to Games")}
        onBack={() => navigate("/games", { top: true })}
      >
        <Suspense fallback={<div className="games-launch-curtain" aria-busy="true" />}>
          {renderEducationalStage(game, eduMode)}
        </Suspense>
      </GameLaunchBoundary>
    );
  }

  if (game === "sinuca") return <SinucaGame initialMode={parseMode(initialModeParam)} initialRuleset={parseRuleset(initialRulesParam)} />;
  if (game === "air-hockey") return <AirHockeyGame initialMode={initialModeParam === "bot" ? "bot" : "2p"} />;
  if (game === "impostor") return <ImpostorGame />;
  if (game === "charades") return <CharadesGame />;

  return (
    <GamesHub
      category={category}
      onCategory={setCategory}
      selectedRuleset={selectedRuleset}
      onRuleset={setSelectedRuleset}
      onOpenGame={openGame}
    />
  );
}
