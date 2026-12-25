// Impostor / Palavra Secreta (`/games/impostor`) — Pass-and-Play Social Deduction for 3–10 players.
// Designed for family gatherings on iPad: hold-to-peek secret role card, bilingual EN / PT-BR word packs
// (including Christmas / Natal), discussion timer, and tap-to-vote Impostor reveal.

import { useEffect, useMemo, useState } from "react";
import { Check, ChevronLeft, Eye, EyeOff, Minus, Plus, RotateCcw, ShieldAlert, Timer, Trophy, Users } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { sinucaAudio } from "../sinuca/audio";
import { WORD_PACKS, buildWordDeck, isPortugueseLocale, packLabel, type DrawnWord, type WordPackId } from "./word-packs";
import "./party.css";

type Stage = "setup" | "pass" | "discuss" | "result";

interface PlayerSlot {
  id: number;
  name: string;
}

const DEFAULT_NAMES_EN = ["Player 1", "Player 2", "Player 3", "Player 4", "Player 5", "Player 6", "Player 7", "Player 8", "Player 9", "Player 10"];
const DEFAULT_NAMES_PT = ["Jogador 1", "Jogador 2", "Jogador 3", "Jogador 4", "Jogador 5", "Jogador 6", "Jogador 7", "Jogador 8", "Jogador 9", "Jogador 10"];

export function ImpostorGame() {
  const { t, locale, fmtNumber } = useI18n();
  const [packId, setPackId] = useState<WordPackId>("christmas");
  const [cardLangPt, setCardLangPt] = useState<boolean>(() => isPortugueseLocale(locale));
  const [playerCount, setPlayerCount] = useState(5);
  const [impostorCount, setImpostorCount] = useState(1);
  const [names, setNames] = useState<string[]>(() => (isPortugueseLocale(locale) ? [...DEFAULT_NAMES_PT] : [...DEFAULT_NAMES_EN]));
  const [stage, setStage] = useState<Stage>("setup");

  // Active round state
  const [secret, setSecret] = useState<DrawnWord>({ word: "", category: "" });
  const [impostorIndices, setImpostorIndices] = useState<number[]>([]);
  const [starterIndex, setStarterIndex] = useState(0);
  const [revealIndex, setRevealIndex] = useState(0);
  const [holding, setHolding] = useState(false);
  const [hasPeeked, setHasPeeked] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [timerPaused, setTimerPaused] = useState(false);
  const [votedOut, setVotedOut] = useState<number | null>(null);

  const players: PlayerSlot[] = useMemo(
    () =>
      Array.from({ length: playerCount }, (_, idx) => ({
        id: idx,
        name: names[idx]?.trim() || (cardLangPt ? DEFAULT_NAMES_PT[idx] : DEFAULT_NAMES_EN[idx]),
      })),
    [playerCount, names, cardLangPt],
  );

  // Keep impostor count sensible for player count.
  useEffect(() => {
    const maxImp = playerCount >= 6 ? 2 : 1;
    if (impostorCount > maxImp) setImpostorCount(maxImp);
  }, [playerCount, impostorCount]);

  // Discussion countdown timer.
  useEffect(() => {
    if (stage !== "discuss" || timerPaused || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage, timerPaused, secondsLeft]);

  const startRound = () => {
    sinucaAudio.unlock();
    haptic("medium");
    const deck = buildWordDeck(packId, cardLangPt);
    const chosen = deck[0] ?? { word: "Panetone", category: "Natal" };
    const indices = Array.from({ length: playerCount }, (_, i) => i);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const maxImp = playerCount >= 6 ? Math.min(2, impostorCount) : 1;
    setSecret(chosen);
    setImpostorIndices(indices.slice(0, maxImp));
    setStarterIndex(Math.floor(Math.random() * playerCount));
    setRevealIndex(0);
    setHolding(false);
    setHasPeeked(false);
    setSecondsLeft(180);
    setTimerPaused(false);
    setVotedOut(null);
    setStage("pass");
  };

  const nextReveal = () => {
    haptic("light");
    setHolding(false);
    setHasPeeked(false);
    if (revealIndex + 1 < playerCount) {
      setRevealIndex((i) => i + 1);
    } else {
      setStage("discuss");
    }
  };

  const castVote = (idx: number) => {
    haptic("medium");
    sinucaAudio.playWinChime();
    setVotedOut(idx);
    setStage("result");
  };

  const currentPlayer = players[revealIndex];
  const currentIsImpostor = impostorIndices.includes(revealIndex);
  const caughtImpostor = votedOut !== null && impostorIndices.includes(votedOut);
  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, "0");

  return (
    <section className="party-room" data-impostor-room>
      <header className="party-hud">
        <button type="button" className="sinuca-back-btn" onClick={() => navigate("/games", { top: true })}>
          <ChevronLeft className="size-4 shrink-0" strokeWidth={2} />
          <span className="sinuca-back-label">{t("shell.nav.games")}</span>
        </button>
        <div className="party-hud-title">{t("games.impostor.title")}</div>
        <div className="party-hud-right">
          {stage !== "setup" && (
            <button type="button" className="sinuca-icon-btn" onClick={() => setStage("setup")} aria-label={t("games.party.newRound")}>
              <RotateCcw className="size-4" />
            </button>
          )}
        </div>
      </header>

      <div className="party-body">
        {stage === "setup" && (
          <div className="party-setup-card" data-impostor-setup>
            <div className="party-setup-head">
              <h1>{t("games.impostor.title")}</h1>
              <p>{t("games.impostor.setupHint")}</p>
            </div>

            <div className="party-control-row">
              <div className="party-field">
                <span className="party-label">{t("games.party.wordLang")}</span>
                <div className="party-seg">
                  <button type="button" className={cn(!cardLangPt && "is-on")} onClick={() => setCardLangPt(false)}>English</button>
                  <button type="button" className={cn(cardLangPt && "is-on")} onClick={() => setCardLangPt(true)}>Português</button>
                </div>
              </div>

              <div className="party-field">
                <span className="party-label">{t("games.impostor.playersLabel")}</span>
                <div className="party-stepper">
                  <button type="button" disabled={playerCount <= 3} onClick={() => setPlayerCount((c) => Math.max(3, c - 1))} aria-label="-">
                    <Minus className="size-4" />
                  </button>
                  <strong className="tabular-nums">{fmtNumber(playerCount)}</strong>
                  <button type="button" disabled={playerCount >= 10} onClick={() => setPlayerCount((c) => Math.min(10, c + 1))} aria-label="+">
                    <Plus className="size-4" />
                  </button>
                </div>
              </div>

              <div className="party-field">
                <span className="party-label">{t("games.impostor.impostorsLabel")}</span>
                <div className="party-seg">
                  <button type="button" className={cn(impostorCount === 1 && "is-on")} onClick={() => setImpostorCount(1)}>1</button>
                  <button
                    type="button"
                    disabled={playerCount < 6}
                    title={playerCount < 6 ? "6+ players" : undefined}
                    className={cn(impostorCount === 2 && "is-on")}
                    onClick={() => setImpostorCount(2)}
                  >
                    {playerCount < 6 ? "2 (6+)" : "2"}
                  </button>
                </div>
              </div>
            </div>

            <div className="party-field">
              <span className="party-label">{t("games.party.category")}</span>
              <div className="party-pack-grid">
                {(["christmas", "pop", "food", "places", "animals", "movies", "actions", "all"] as WordPackId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    className={cn("party-pack-pill", packId === id && "is-active")}
                    onClick={() => {
                      haptic("selection");
                      setPackId(id);
                    }}
                  >
                    {packLabel(id, cardLangPt)}
                  </button>
                ))}
              </div>
            </div>

            <div className="party-field">
              <span className="party-label">{t("games.impostor.namesOptional")}</span>
              <div className="party-names-grid">
                {players.map((p) => (
                  <input
                    key={p.id}
                    type="text"
                    className="party-name-input"
                    value={names[p.id] ?? ""}
                    placeholder={cardLangPt ? DEFAULT_NAMES_PT[p.id] : DEFAULT_NAMES_EN[p.id]}
                    onChange={(e) => {
                      const val = e.target.value;
                      setNames((prev) => {
                        const next = [...prev];
                        next[p.id] = val;
                        return next;
                      });
                    }}
                  />
                ))}
              </div>
            </div>

            <button type="button" className="party-cta-primary" data-impostor-start onClick={startRound}>
              <Users className="size-4" />
              <span>{t("games.impostor.dealCards")}</span>
            </button>
          </div>
        )}

        {stage === "pass" && currentPlayer && (
          <div className="party-center-card" data-impostor-pass>
            <div className="party-step-pill tabular-nums">
              {revealIndex + 1} / {playerCount}
            </div>
            <h2 className="party-big-name">{currentPlayer.name}</h2>
            <p className="party-muted">{t("games.impostor.passInstruction")}</p>

            <button
              type="button"
              className={cn("party-secret-card", holding && "is-revealed", holding && currentIsImpostor && "is-impostor")}
              data-impostor-peek
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                haptic("light");
                setHolding(true);
                setHasPeeked(true);
              }}
              onPointerUp={() => setHolding(false)}
              onPointerCancel={() => setHolding(false)}
              onKeyDown={(e) => {
                if (e.key === " " || e.key === "Enter") {
                  e.preventDefault();
                  setHolding(true);
                  setHasPeeked(true);
                }
              }}
              onKeyUp={() => setHolding(false)}
            >
              {holding ? (
                currentIsImpostor ? (
                  <div className="party-secret-inner">
                    <ShieldAlert className="size-9" strokeWidth={1.7} />
                    <span className="party-secret-role">{t("games.impostor.youAreImpostor")}</span>
                    <span className="party-secret-cat">{t("games.impostor.categoryHint", { cat: secret.category })}</span>
                  </div>
                ) : (
                  <div className="party-secret-inner">
                    <span className="party-secret-cat">{secret.category}</span>
                    <strong className="party-secret-word">{secret.word}</strong>
                  </div>
                )
              ) : (
                <div className="party-secret-inner is-hidden">
                  {hasPeeked ? <EyeOff className="size-8" strokeWidth={1.7} /> : <Eye className="size-8" strokeWidth={1.7} />}
                  <span>{t("games.impostor.holdToPeek")}</span>
                </div>
              )}
            </button>

            <button
              type="button"
              className="party-cta-primary"
              disabled={!hasPeeked}
              data-impostor-next
              onClick={nextReveal}
            >
              <Check className="size-4" />
              <span>
                {revealIndex + 1 < playerCount
                  ? t("games.impostor.passToNext", { name: players[revealIndex + 1]?.name ?? "" })
                  : t("games.impostor.startDiscussion")}
              </span>
            </button>
          </div>
        )}

        {stage === "discuss" && (
          <div className="party-center-card party-discuss-card" data-impostor-discuss>
            <div className="party-timer-row">
              <Timer className="size-5" strokeWidth={1.8} />
              <strong className="party-timer-num tabular-nums">{mins}:{secs}</strong>
              <button
                type="button"
                className="party-mini-btn"
                onClick={() => setTimerPaused((p) => !p)}
              >
                {timerPaused ? t("games.party.resume") : t("games.party.pause")}
              </button>
            </div>

            <div className="party-starter-callout">
              <span>{t("games.impostor.startsFirst", { name: players[starterIndex]?.name ?? "" })}</span>
              <small>{t("games.impostor.discussHint", { cat: secret.category })}</small>
            </div>

            <div className="party-vote-block">
              <h3>{t("games.impostor.voteTitle")}</h3>
              <div className="party-vote-grid">
                {players.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="party-vote-btn"
                    onClick={() => castVote(p.id)}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {stage === "result" && (
          <div className="party-center-card" data-impostor-result>
            <div className="sinuca-win-icon">
              {caughtImpostor ? <Trophy className="size-6" strokeWidth={1.75} /> : <ShieldAlert className="size-6" strokeWidth={1.75} />}
            </div>
            <h2 className="party-big-name">
              {caughtImpostor ? t("games.impostor.groupWins") : t("games.impostor.impostorWins")}
            </h2>
            <p className="party-muted">
              {t("games.impostor.revealSummary", {
                impostors: impostorIndices.map((i) => players[i]?.name ?? "").join(", "),
                word: secret.word,
              })}
            </p>
            <div className="party-result-actions">
              <button type="button" className="party-cta-primary" onClick={startRound}>
                {t("games.impostor.nextRound")}
              </button>
              <button type="button" className="party-cta-secondary" onClick={() => setStage("setup")}>
                {t("games.party.changeSettings")}
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export const IMPOSTOR_PACK_COUNT = WORD_PACKS.length;
