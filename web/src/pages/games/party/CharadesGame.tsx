// Charades / Mímica (`/games/charades`) — Fast-paced Christmas & Family Team Party Game for iPad.
// Giant readable prompt card, 60-second timer, huge left-Pass / right-Got-It touch zones,
// team scoreboard, and bilingual EN / PT-BR word packs.

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, Pause, Play, RotateCcw, SkipForward, Trophy, X } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { sinucaAudio } from "../sinuca/audio";
import { buildWordDeck, isPortugueseLocale, packLabel, type DrawnWord, type WordPackId } from "./word-packs";
import "./party.css";

type Stage = "setup" | "ready" | "playing" | "recap";

interface RoundEntry {
  word: string;
  correct: boolean;
}

export function CharadesGame() {
  const { t, locale, fmtNumber } = useI18n();
  const [packId, setPackId] = useState<WordPackId>("christmas");
  const [cardLangPt, setCardLangPt] = useState<boolean>(() => isPortugueseLocale(locale));
  const [roundSecs, setRoundSecs] = useState<number>(60);
  const [teamCount, setTeamCount] = useState<number>(2);
  const [scores, setScores] = useState<number[]>([0, 0, 0, 0]);
  const [activeTeam, setActiveTeam] = useState<number>(0);
  const [stage, setStage] = useState<Stage>("setup");

  const [deck, setDeck] = useState<DrawnWord[]>([]);
  const [cardIdx, setCardIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [paused, setPaused] = useState(false);
  const [roundLog, setRoundLog] = useState<RoundEntry[]>([]);
  const [flash, setFlash] = useState<"good" | "skip" | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const teamName = useCallback(
    (idx: number) => t("games.charades.teamN", { n: fmtNumber(idx + 1) }),
    [t, fmtNumber],
  );

  const finishRound = useCallback(
    (log: RoundEntry[]) => {
      const gained = log.filter((e) => e.correct).length;
      setScores((prev) => {
        const next = [...prev];
        next[activeTeam] = (next[activeTeam] ?? 0) + gained;
        return next;
      });
      sinucaAudio.playWinChime();
      haptic("medium");
      setStage("recap");
    },
    [activeTeam],
  );

  const logRef = useRef<RoundEntry[]>(roundLog);
  logRef.current = roundLog;

  useEffect(() => {
    if (stage !== "playing" || paused) return;
    if (secondsLeft <= 0) {
      finishRound(logRef.current);
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((s) => {
        const next = Math.max(0, s - 1);
        if (next > 0 && next <= 5) {
          sinucaAudio.playPhysicsEvents([{ kind: "rail", ballA: 0, intensity: 0.45 }]);
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage, paused, secondsLeft, finishRound]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  const triggerFlash = (kind: "good" | "skip") => {
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    setFlash(kind);
    flashTimerRef.current = window.setTimeout(() => setFlash(null), 220);
  };

  const prepareGame = () => {
    sinucaAudio.unlock();
    haptic("light");
    setScores([0, 0, 0, 0]);
    setActiveTeam(0);
    setDeck(buildWordDeck(packId, cardLangPt));
    setCardIdx(0);
    setRoundLog([]);
    setStage("ready");
  };

  const beginTurn = () => {
    sinucaAudio.unlock();
    haptic("medium");
    if (cardIdx >= deck.length - 5) {
      setDeck(buildWordDeck(packId, cardLangPt));
      setCardIdx(0);
    }
    setRoundLog([]);
    setSecondsLeft(roundSecs);
    setPaused(false);
    setStage("playing");
  };

  const answerCard = useCallback(
    (correct: boolean) => {
      if (stage !== "playing") return;
      const cur = deck[cardIdx];
      if (!cur) return;
      haptic(correct ? "medium" : "light");
      triggerFlash(correct ? "good" : "skip");
      if (correct) {
        sinucaAudio.playPhysicsEvents([{ kind: "ball", ballA: 1, intensity: 0.7 }]);
      } else {
        sinucaAudio.playPhysicsEvents([{ kind: "rail", ballA: 0, intensity: 0.4 }]);
      }
      setRoundLog((prev) => [...prev, { word: cur.word, correct }]);
      if (cardIdx + 1 >= deck.length) {
        setDeck(buildWordDeck(packId, cardLangPt));
        setCardIdx(0);
      } else {
        setCardIdx((i) => i + 1);
      }
    },
    [stage, deck, cardIdx, packId, cardLangPt],
  );

  // Keyboard shortcuts during play: ArrowLeft / Backspace = Pass, ArrowRight / Space / Enter = Got it.
  useEffect(() => {
    if (stage !== "playing") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || e.key === " " || e.key === "Enter") {
        e.preventDefault();
        answerCard(true);
      } else if (e.key === "ArrowLeft" || e.key === "Backspace") {
        e.preventDefault();
        answerCard(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stage, answerCard]);

  const nextTeamTurn = () => {
    haptic("light");
    setActiveTeam((tIdx) => (tIdx + 1) % teamCount);
    setStage("ready");
  };

  const currentCard = deck[cardIdx];
  const roundScore = roundLog.filter((e) => e.correct).length;

  return (
    <section className="party-room" data-charades-room>
      <header className="party-hud">
        <button type="button" className="sinuca-back-btn" onClick={() => navigate("/games", { top: true })}>
          <ChevronLeft className="size-4 shrink-0" strokeWidth={2} />
          <span className="sinuca-back-label">{t("shell.nav.games")}</span>
        </button>

        <div className="party-teams-strip">
          {Array.from({ length: teamCount }, (_, i) => (
            <div key={i} className={cn("party-team-chip", i === activeTeam && stage !== "setup" && "is-active")}>
              <span>{teamName(i)}</span>
              <strong className="tabular-nums">{fmtNumber(scores[i] ?? 0)}</strong>
            </div>
          ))}
        </div>

        <div className="party-hud-right">
          {stage === "playing" && (
            <button
              type="button"
              className="sinuca-icon-btn"
              onClick={() => setPaused((p) => !p)}
              aria-label={paused ? t("games.party.resume") : t("games.party.pause")}
              title={paused ? t("games.party.resume") : t("games.party.pause")}
            >
              {paused ? <Play className="size-4 fill-current" /> : <Pause className="size-4" />}
            </button>
          )}
          {stage !== "setup" && (
            <button type="button" className="sinuca-icon-btn" onClick={() => setStage("setup")} aria-label={t("games.party.newRound")}>
              <RotateCcw className="size-4" />
            </button>
          )}
        </div>
      </header>

      <div className="party-body">
        {stage === "setup" && (
          <div className="party-setup-card" data-charades-setup>
            <div className="party-setup-head">
              <h1>{t("games.charades.title")}</h1>
              <p>{t("games.charades.setupHint")}</p>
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
                <span className="party-label">{t("games.charades.teamsLabel")}</span>
                <div className="party-seg">
                  {[2, 3, 4].map((n) => (
                    <button key={n} type="button" className={cn(teamCount === n && "is-on")} onClick={() => setTeamCount(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="party-field">
                <span className="party-label">{t("games.charades.timerLabel")}</span>
                <div className="party-seg">
                  {[45, 60, 90].map((s) => (
                    <button key={s} type="button" className={cn(roundSecs === s && "is-on")} onClick={() => setRoundSecs(s)}>
                      {s}s
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="party-field">
              <span className="party-label">{t("games.party.category")}</span>
              <div className="party-pack-grid">
                {(["christmas", "pop", "actions", "movies", "animals", "food", "places", "all"] as WordPackId[]).map((id) => (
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

            <button type="button" className="party-cta-primary" data-charades-start onClick={prepareGame}>
              <Play className="size-4 fill-current" />
              <span>{t("games.charades.startMatch")}</span>
            </button>
          </div>
        )}

        {stage === "ready" && (
          <div className="party-center-card" data-charades-ready>
            <span className="party-step-pill">{packLabel(packId, cardLangPt)}</span>
            <h2 className="party-big-name">{teamName(activeTeam)}</h2>
            <p className="party-muted">{t("games.charades.readyHint", { seconds: fmtNumber(roundSecs) })}</p>
            <button type="button" className="party-cta-primary" data-charades-go onClick={beginTurn}>
              <Play className="size-4 fill-current" />
              <span>{t("games.charades.go")}</span>
            </button>
          </div>
        )}

        {stage === "playing" && currentCard && (
          <div className={cn("charades-stage", flash === "good" && "is-good", flash === "skip" && "is-skip")} data-charades-playing>
            <div className="charades-progress-track" aria-hidden="true">
              <div
                className={cn("charades-progress-fill", secondsLeft <= 10 && "is-urgent")}
                style={{ width: `${Math.max(0, Math.min(100, (secondsLeft / Math.max(1, roundSecs)) * 100))}%` }}
              />
            </div>
            <div className="charades-top-meta">
              <span className="party-step-pill">{teamName(activeTeam)} · {currentCard.category}</span>
              <strong className={cn("charades-clock tabular-nums", secondsLeft <= 10 && "is-urgent")}>
                {paused ? t("games.party.pause") : `${secondsLeft}s`}
              </strong>
              <span className="party-step-pill tabular-nums">+{fmtNumber(roundScore)}</span>
            </div>

            <div className="charades-word-display">
              <h2>{currentCard.word}</h2>
            </div>

            <div className="charades-action-zones">
              <button
                type="button"
                className="charades-zone is-skip"
                data-charades-skip
                onClick={() => answerCard(false)}
              >
                <SkipForward className="size-6" strokeWidth={1.85} />
                <span>{t("games.charades.pass")}</span>
              </button>
              <button
                type="button"
                className="charades-zone is-correct"
                data-charades-correct
                onClick={() => answerCard(true)}
              >
                <Check className="size-6" strokeWidth={2.2} />
                <span>{t("games.charades.gotIt")}</span>
              </button>
            </div>
          </div>
        )}

        {stage === "recap" && (
          <div className="party-center-card party-recap-card" data-charades-recap>
            <div className="sinuca-win-icon">
              <Trophy className="size-6" strokeWidth={1.75} />
            </div>
            <h2 className="party-big-name">
              {t("games.charades.roundScore", { team: teamName(activeTeam), n: fmtNumber(roundScore) })}
            </h2>

            {roundLog.length > 0 && (
              <ul className="charades-recap-list">
                {roundLog.map((entry, idx) => (
                  <li key={idx} className={cn(entry.correct ? "is-hit" : "is-miss")}>
                    {entry.correct ? <Check className="size-4 shrink-0" /> : <X className="size-4 shrink-0" />}
                    <span>{entry.word}</span>
                  </li>
                ))}
              </ul>
            )}

            <div className="party-result-actions">
              <button type="button" className="party-cta-primary" onClick={nextTeamTurn}>
                {t("games.charades.nextTeam", { team: teamName((activeTeam + 1) % teamCount) })}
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
