// Dedicated Games Hub (`/games`) and active game host (`/games/:id`) across Desktop, iPad, Phone, and Web Edition.
// Pure achromatic matte editorial cards aligned with `design-system-current.md`.

import { useEffect, useRef, useState } from "react";
import { Bot, Eye, Mic, Play, Sparkles, Swords, Users } from "lucide-react";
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
import { loadSinucaStats } from "./games/registry";
import { SinucaGame } from "./games/sinuca/SinucaGame";
import { computeTableLayout, renderSinucaFrame } from "./games/sinuca/renderer";
import { buildRack } from "./games/sinuca/rules";
import type { PlayMode, Ruleset } from "./games/sinuca/types";
import "./games.css";

function parseMode(raw: string | null | undefined): PlayMode {
  return raw === "bot" || raw === "free" ? raw : "2p";
}

function parseRuleset(raw: string | null | undefined): Ruleset {
  return raw === "sinuca7" || raw === "9ball" ? raw : "8ball";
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
        balls,
        felt: "emerald",
        portrait: false,
        phase: "aiming",
        kitchenOnly: false,
        aim: null,
        cueAngle: -0.05,
        pullback: 0.14,
        legalTargetIds: [],
        showCue: true,
        offsetX: fit.offsetX,
        offsetY: fit.offsetY,
        scale: fit.scale,
        strikeFlash: 0,
        cueLength: 175,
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

export function GamesPage({
  game,
  mode: initialModeParam,
  rules: initialRulesParam,
}: {
  game?: string | null;
  mode?: string | null;
  rules?: string | null;
}) {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  const [selectedRuleset, setSelectedRuleset] = useState<Ruleset>(() => parseRuleset(initialRulesParam));
  const stats = loadSinucaStats();
  const returnTarget = phone ? getPhoneReturnTarget("/games") : null;

  if (game === "sinuca") {
    return (
      <SinucaGame
        initialMode={parseMode(initialModeParam)}
        initialRuleset={parseRuleset(initialRulesParam)}
      />
    );
  }

  if (game === "air-hockey") {
    return <AirHockeyGame initialMode={initialModeParam === "bot" ? "bot" : "2p"} />;
  }

  if (game === "impostor") {
    return <ImpostorGame />;
  }

  if (game === "charades") {
    return <CharadesGame />;
  }

  const openGame = (route: string) => {
    haptic("light");
    if (phone) setPhoneNavDir("push");
    navigate(route, { top: true });
  };

  const launchSinuca = (mode: PlayMode) => {
    openGame(`/games/sinuca?mode=${mode}&rules=${selectedRuleset}`);
  };

  const rulesetDesc =
    selectedRuleset === "8ball"
      ? t("games.sinuca.desc8Ball")
      : selectedRuleset === "sinuca7"
        ? t("games.sinuca.descSinuca7")
        : t("games.sinuca.desc9Ball");

  const content = (
    <div className="games-hub-body">
      {/* Featured Flagship: Sinuca */}
      <article className="games-hero-card" data-game-card="sinuca">
        <div className="games-hero-media">
          <SinucaPreviewCanvas ruleset={selectedRuleset} />
        </div>

        <div className="games-hero-content">
          <div className="games-hero-meta">
            <span className="games-chip">{t("games.sinuca.badge")}</span>
            <span className="games-chip-muted">{t("games.sinuca.playersTag")}</span>
          </div>

          <h2 className="games-hero-title">{t("games.sinuca.title")}</h2>
          <p className="games-hero-desc">{t("games.sinuca.subtitle")}</p>

          <div className="games-ruleset-bar" role="radiogroup" aria-label={t("games.sinuca.settingRules")}>
            {(["8ball", "sinuca7", "9ball"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={selectedRuleset === r}
                className={cn("games-ruleset-pill", selectedRuleset === r && "is-active")}
                onClick={() => {
                  haptic("selection");
                  setSelectedRuleset(r);
                }}
              >
                {r === "8ball"
                  ? t("games.sinuca.rules8Ball")
                  : r === "sinuca7"
                    ? t("games.sinuca.rulesSinuca7")
                    : t("games.sinuca.rules9Ball")}
              </button>
            ))}
          </div>
          <p className="games-ruleset-hint">{rulesetDesc}</p>

          <div className="games-launch-row">
            <button
              type="button"
              className="games-cta-primary"
              data-sinuca-launch="2p"
              onClick={() => launchSinuca("2p")}
            >
              <Play className="size-4 fill-current" />
              <span>{t("games.sinuca.play2P")}</span>
            </button>
            <button
              type="button"
              className="games-cta-secondary"
              data-sinuca-launch="bot"
              onClick={() => launchSinuca("bot")}
            >
              <Bot className="size-4" strokeWidth={1.85} />
              <span>{t("games.sinuca.playBot")}</span>
            </button>
            <button
              type="button"
              className="games-cta-secondary"
              data-sinuca-launch="free"
              onClick={() => launchSinuca("free")}
            >
              <Sparkles className="size-4" strokeWidth={1.85} />
              <span>{t("games.sinuca.modeFree")}</span>
            </button>
          </div>
        </div>
      </article>

      {/* Family & Holiday Tabletop Collection */}
      <section className="games-section">
        <div className="games-section-head">
          <h2>{t("games.family.heading")}</h2>
          <p>{t("games.family.subtitle")}</p>
        </div>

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
              <button type="button" className="games-cta-primary" data-hockey-launch="2p" onClick={() => openGame("/games/air-hockey?mode=2p")}>
                <Play className="size-4 fill-current" />
                <span>{t("games.sinuca.play2P")}</span>
              </button>
              <button type="button" className="games-cta-secondary" data-hockey-launch="bot" onClick={() => openGame("/games/air-hockey?mode=bot")}>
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
              <button type="button" className="games-cta-primary" data-impostor-launch onClick={() => openGame("/games/impostor")}>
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
              <button type="button" className="games-cta-primary" data-charades-launch onClick={() => openGame("/games/charades")}>
                <Play className="size-4 fill-current" />
                <span>{t("games.party.play")}</span>
              </button>
            </div>
          </article>
        </div>
      </section>

      {/* Subtle tactile hints + local match stats */}
      <div className="games-footer-grid">
        <div className="games-info-panel">
          <h3>{t("games.sinuca.howToPlayTitle")}</h3>
          <ul className="games-tips-list">
            <li>
              <Users className="size-4 shrink-0" strokeWidth={1.8} />
              <span>{t("games.sinuca.tipAim")}</span>
            </li>
            <li>
              <Play className="size-4 shrink-0" strokeWidth={1.8} />
              <span>{t("games.sinuca.tipPower")}</span>
            </li>
            <li>
              <Sparkles className="size-4 shrink-0" strokeWidth={1.8} />
              <span>{t("games.sinuca.tipSpin")}</span>
            </li>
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
    </div>
  );

  if (phone) {
    return (
      <section className="min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom))]" data-games-page>
        <PhoneTitle
          title={t("shell.nav.games")}
          back={
            returnTarget
              ? {
                  label: t("shell.more.title"),
                  onClick: () => {
                    setPhoneNavDir("pop");
                    navigate(returnTarget);
                  },
                }
              : undefined
          }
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
          <p className="games-subtitle">{t("games.hub.subtitle")}</p>
        </header>
        {content}
      </div>
    </Page>
  );
}
