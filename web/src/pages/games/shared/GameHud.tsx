// Unified full-viewport stage shell, 52px editorial HUD, and matte GameResultModal
// shared across all Etude Viral Educational Games (Obsidian, Snow, Paper, OLED).

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Check, ChevronLeft, Copy, Download, HelpCircle, RotateCcw,
  SlidersHorizontal, Sparkles, Trophy, Volume2, VolumeX,
} from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import {
  buildShareText, copyShareText, downloadOrShareCard,
  type RunSharePayload, type ShareRunMode, type ShareStatItem,
} from "./share-card.ts";
import { GAME_AUDIO_EVENT, gameAudio } from "./sound.ts";
import "./game-hud.css";

const K = {
  backToGames: "games.shared.backToGames", dailyBadge: "games.shared.dailyBadge",
  dailyMode: "games.shared.dailyMode", endlessMode: "games.shared.endlessMode",
  stageMode: "games.shared.stageMode", newBest: "games.shared.newBest",
  mute: "games.shared.mute", unmute: "games.shared.unmute",
  ambientSound: "games.shared.ambientSound", restart: "games.shared.restart",
  restartConfirmTitle: "games.shared.restartConfirmTitle",
  restartConfirmAction: "games.shared.restartConfirmAction", cancel: "games.shared.cancel",
  howToPlay: "games.shared.howToPlay", settings: "games.shared.settings",
  copyResult: "games.shared.copyResult", copied: "games.shared.copied",
  downloadCard: "games.shared.downloadCard", playAgain: "games.shared.playAgain",
} as const;

type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

function sharedText(t: TranslateFn, key: string, fallback: string, params?: Record<string, string | number>): string {
  const out = t(key, params);
  if (out !== key) return out;
  if (!params) return fallback;
  return fallback.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}

export interface GameStageShellProps {
  readonly className?: string; readonly variant?: "matte" | "floating";
  readonly gameSlug?: string; readonly children: ReactNode;
}

/** Edge-to-edge 100dvh game stage shell with safe-area discipline and passive Safari audio unlock. */
export function GameStageShell({ className, variant = "matte", gameSlug, children }: GameStageShellProps) {
  const unlock = useCallback(() => { gameAudio.unlock(); }, []);
  return (
    <section
      className={cn("game-stage-shell", variant === "floating" && "is-floating", className)}
      data-game-room={gameSlug ?? ""}
      onPointerDownCapture={unlock}
      onKeyDownCapture={unlock}
    >
      {children}
    </section>
  );
}

export interface GameHudProps {
  readonly variant?: "matte" | "floating"; readonly mode?: ShareRunMode; readonly dayNumber?: number;
  readonly modeBadge?: string | null; readonly onBack?: () => void; readonly onRestart?: () => void;
  readonly confirmRestart?: boolean; readonly howToPlay?: readonly string[]; readonly controlsHint?: string;
  readonly settingsSlot?: ReactNode; readonly showAmbientToggle?: boolean;
  readonly onPopoverOpenChange?: (open: boolean) => void;
  readonly rightExtra?: ReactNode; readonly className?: string; readonly children?: ReactNode;
}

/** Cohesive 52px editorial top bar with unified `< Games` back target and centered 34x34 icon tools. */
export function GameHud({
  variant = "matte", mode, dayNumber, modeBadge, onBack, onRestart, confirmRestart = false,
  howToPlay, controlsHint, settingsSlot, showAmbientToggle = false, onPopoverOpenChange, rightExtra, className, children,
}: GameHudProps) {
  const { t } = useI18n();
  const [muted, setMuted] = useState<boolean>(() => gameAudio.isMuted());
  const [ambientOn, setAmbientOn] = useState<boolean>(() => gameAudio.isAmbientOn());
  const [pops, setPops] = useState({ restart: false, help: false, settings: false });
  const popRef = useRef({ restart: false, help: false, settings: false, open: false });
  const onPopRef = useRef(onPopoverOpenChange);
  onPopRef.current = onPopoverOpenChange;
  const rules = howToPlay ? howToPlay.slice(0, 3) : [];
  const hasRestart = Boolean(onRestart && confirmRestart), hasHelp = rules.length > 0, hasSettings = Boolean(settingsSlot || showAmbientToggle);
  const setPop = (which: "restart" | "help" | "settings", next: boolean) => {
    const p = popRef.current;
    p[which] = next;
    setPops((prev) => (prev[which] === next ? prev : { ...prev, [which]: next }));
    const open = (hasRestart && p.restart) || (hasHelp && p.help) || (hasSettings && p.settings);
    if (p.open !== open) { p.open = open; onPopRef.current?.(open); }
  };
  useEffect(() => {
    const p = popRef.current;
    p.restart &&= hasRestart; p.help &&= hasHelp; p.settings &&= hasSettings;
    setPops((prev) => (prev.restart === p.restart && prev.help === p.help && prev.settings === p.settings ? prev : { restart: p.restart, help: p.help, settings: p.settings }));
    const open = p.restart || p.help || p.settings;
    if (p.open !== open) { p.open = open; onPopRef.current?.(open); }
  }, [hasRestart, hasHelp, hasSettings]);
  useEffect(() => () => { if (popRef.current.open) { popRef.current.open = false; onPopRef.current?.(false); } }, []);

  useEffect(() => {
    const sync = () => { setMuted(gameAudio.isMuted()); setAmbientOn(gameAudio.isAmbientOn()); };
    window.addEventListener(GAME_AUDIO_EVENT, sync);
    return () => window.removeEventListener(GAME_AUDIO_EVENT, sync);
  }, []);

  const handleBack = () => {
    gameAudio.unlock(); gameAudio.playUiTick("tap"); haptic("light");
    if (onBack) onBack();
    else navigate("/games", { top: true });
  };
  const handleToggleMute = () => {
    gameAudio.unlock();
    const nextMuted = gameAudio.toggleMute();
    setMuted(nextMuted);
    if (!nextMuted) gameAudio.playUiTick("toggle");
    haptic("selection");
  };
  const handleToggleAmbient = () => {
    gameAudio.unlock();
    const next = !ambientOn;
    gameAudio.setAmbientOn(next);
    setAmbientOn(next);
    gameAudio.playUiTick("toggle");
    haptic("selection");
  };
  const handleRestart = () => {
    gameAudio.unlock(); gameAudio.playUiTick("tap"); haptic("light");
    setPop("restart", false);
    onRestart?.();
  };

  const resolvedBadge = modeBadge !== undefined ? modeBadge
    : mode === "daily"
      ? (typeof dayNumber === "number" && dayNumber > 0
        ? sharedText(t, K.dailyBadge, "Daily #{n}", { n: Math.floor(dayNumber) })
        : sharedText(t, K.dailyMode, "Daily"))
      : mode === "endless" ? sharedText(t, K.endlessMode, "Endless")
        : mode === "stage" ? sharedText(t, K.stageMode, "Stage") : null;

  const muteLabel = muted ? sharedText(t, K.unmute, "Unmute audio") : sharedText(t, K.mute, "Mute audio");
  const restartLabel = sharedText(t, K.restart, "Restart run");
  const howLabel = sharedText(t, K.howToPlay, "How to play");
  const settingsLabel = sharedText(t, K.settings, "Game settings");

  return (
    <header className={cn("game-hud", variant === "floating" ? "is-floating" : "is-matte", className)} data-game-hud={variant}>
      <div className="game-hud-left">
        <button type="button" className="game-hud-back" onClick={handleBack} aria-label={sharedText(t, K.backToGames, "Back to Games")} data-game-back>
          <ChevronLeft className="size-4 shrink-0" strokeWidth={2} />
          <span className="game-hud-back-label">{t("shell.nav.games")}</span>
        </button>
        {resolvedBadge && (
          <span className={cn("game-hud-pill", mode === "daily" && "is-daily")} data-game-mode-pill>{resolvedBadge}</span>
        )}
      </div>

      <div className="game-hud-center" role="status" aria-live="polite">{children}</div>

      <div className="game-hud-right">
        {rightExtra}
        <button type="button" className={cn("game-hud-icon-btn", muted && "is-muted")} onClick={handleToggleMute} title={muteLabel} aria-label={muteLabel} aria-pressed={muted} data-game-mute>
          {muted ? <VolumeX className="size-4" strokeWidth={1.85} /> : <Volume2 className="size-4" strokeWidth={1.85} />}
        </button>

        {onRestart && (confirmRestart ? (
          <Popover open={pops.restart} onOpenChange={(open) => setPop("restart", open)}>
            <PopoverTrigger asChild>
              <button type="button" className="game-hud-icon-btn" title={restartLabel} aria-label={restartLabel} data-game-restart>
                <RotateCcw className="size-4" strokeWidth={1.85} />
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="game-hud-pop game-hud-confirm-pop">
              <p className="game-hud-pop-title">{sharedText(t, K.restartConfirmTitle, "Restart current run?")}</p>
              <div className="game-hud-confirm-actions">
                <button type="button" className="game-hud-btn-secondary" onClick={() => setPop("restart", false)}>{sharedText(t, K.cancel, "Cancel")}</button>
                <button type="button" className="game-hud-btn-primary" onClick={handleRestart}>{sharedText(t, K.restartConfirmAction, "Restart")}</button>
              </div>
            </ToolPopover>
          </Popover>
        ) : (
          <button type="button" className="game-hud-icon-btn" onClick={handleRestart} title={restartLabel} aria-label={restartLabel} data-game-restart>
            <RotateCcw className="size-4" strokeWidth={1.85} />
          </button>
        ))}

        {hasHelp && (
          <Popover open={pops.help} onOpenChange={(open) => setPop("help", open)}>
            <PopoverTrigger asChild>
              <button type="button" className="game-hud-icon-btn" title={howLabel} aria-label={howLabel} data-game-help>
                <HelpCircle className="size-4" strokeWidth={1.85} />
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="game-hud-pop">
              <div className="game-hud-pop-head">{howLabel}</div>
              <ol className="game-hud-rules">
                {rules.map((rule, idx) => (
                  <li key={idx}><span className="game-hud-rule-num">{idx + 1}</span><span>{rule}</span></li>
                ))}
              </ol>
              {controlsHint && <p className="game-hud-controls-hint">{controlsHint}</p>}
            </ToolPopover>
          </Popover>
        )}

        {hasSettings && (
          <Popover open={pops.settings} onOpenChange={(open) => setPop("settings", open)}>
            <PopoverTrigger asChild>
              <button type="button" className="game-hud-icon-btn" title={settingsLabel} aria-label={settingsLabel} data-game-settings>
                <SlidersHorizontal className="size-4" strokeWidth={1.85} />
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="game-hud-pop">
              {showAmbientToggle && (
                <div className="game-hud-setting-row">
                  <span className="game-hud-setting-label">{sharedText(t, K.ambientSound, "Ambient sound")}</span>
                  <button type="button" role="switch" aria-checked={ambientOn} className={cn("game-hud-switch", ambientOn && "is-on")} onClick={handleToggleAmbient}>
                    <span className="game-hud-switch-thumb" />
                  </button>
                </div>
              )}
              {settingsSlot}
            </ToolPopover>
          </Popover>
        )}
      </div>
    </header>
  );
}

export interface GameResultModalProps {
  readonly open: boolean; readonly title: string; readonly subtitle?: string;
  readonly scoreLabel: string; readonly scoreText: string; readonly grade?: string;
  readonly isNewBest?: boolean; readonly stats?: readonly ShareStatItem[];
  readonly sharePayload?: RunSharePayload; readonly extraContent?: ReactNode;
  readonly onPlayAgain: () => void; readonly onBackToGames?: () => void;
  readonly playAgainLabel?: string; readonly backToGamesLabel?: string;
}

/** Matte 20px-radius victory/run-complete dialog with viral Share Card actions and symmetric buttons. */
export function GameResultModal({
  open, title, subtitle, scoreLabel, scoreText, grade, isNewBest = false,
  stats = [], sharePayload, extraContent, onPlayAgain, onBackToGames, playAgainLabel, backToGamesLabel,
}: GameResultModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(id);
  }, [copied]);

  if (!open) return null;

  const handleCopy = async () => {
    if (!sharePayload) return;
    gameAudio.playUiTick("tap");
    if (await copyShareText(buildShareText(sharePayload))) { setCopied(true); haptic("success"); }
  };
  const handleDownload = async () => {
    if (!sharePayload || exporting) return;
    gameAudio.playUiTick("tap");
    setExporting(true);
    try { if ((await downloadOrShareCard(sharePayload)) !== "failed") haptic("success"); }
    finally { setExporting(false); }
  };
  const handleBack = () => {
    gameAudio.playUiTick("tap"); haptic("light");
    if (onBackToGames) onBackToGames();
    else navigate("/games", { top: true });
  };
  const handleReplay = () => { gameAudio.playUiTick("tap"); haptic("light"); onPlayAgain(); };

  return (
    <div className="game-result-overlay" role="dialog" aria-modal="true" aria-label={title} data-game-result-modal>
      <div className="game-result-card">
        <div className="game-result-top">
          <div className="game-result-emblem" aria-hidden="true">
            {grade ? <span className="game-result-grade">{grade}</span> : <Trophy className="size-5" strokeWidth={1.8} />}
          </div>
          {isNewBest && (
            <span className="game-result-best-pill">
              <Sparkles className="size-3" strokeWidth={2} />
              <span>{sharedText(t, K.newBest, "New Best")}</span>
            </span>
          )}
        </div>
        <h2 className="game-result-title">{title}</h2>
        {subtitle && <p className="game-result-sub">{subtitle}</p>}
        <div className="game-result-hero">
          <span className="game-result-score-label">{scoreLabel}</span>
          <strong className="game-result-score">{scoreText}</strong>
        </div>

        {stats.length > 0 && (
          <div className="game-result-stats" data-cols={Math.min(3, stats.length)}>
            {stats.slice(0, 6).map((s, idx) => (
              <div key={`${s.label}-${idx}`} className="game-result-stat">
                <strong>{s.value}</strong><span>{s.label}</span>
              </div>
            ))}
          </div>
        )}
        {extraContent && <div className="game-result-extra">{extraContent}</div>}

        {sharePayload && (
          <div className="game-result-share-row">
            <button type="button" className="game-result-share-btn" onClick={() => void handleCopy()} data-game-copy-result>
              {copied ? <Check className="size-4" strokeWidth={2} /> : <Copy className="size-4" strokeWidth={1.85} />}
              <span>{copied ? sharedText(t, K.copied, "Copied!") : sharedText(t, K.copyResult, "Copy result")}</span>
            </button>
            <button type="button" className="game-result-share-btn" onClick={() => void handleDownload()} disabled={exporting} data-game-download-card>
              <Download className="size-4" strokeWidth={1.85} />
              <span>{sharedText(t, K.downloadCard, "Download card")}</span>
            </button>
          </div>
        )}

        <div className="game-result-actions">
          <button type="button" className="game-result-btn-primary" onClick={handleReplay} data-game-play-again>
            {playAgainLabel ?? sharedText(t, K.playAgain, "Play again")}
          </button>
          <button type="button" className="game-result-btn-secondary" onClick={handleBack} data-game-back-modal>
            {backToGamesLabel ?? sharedText(t, K.backToGames, "Back to Games")}
          </button>
        </div>
      </div>
    </div>
  );
}
