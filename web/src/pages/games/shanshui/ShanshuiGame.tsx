// Shanshui (`/games/shanshui`): wake a valley inside an ink painting by building, writing and speaking Chinese characters.
// This file owns the Journey session, input and layout. use-action-mode.ts runs the other three modes, use-daily-path.ts the
// daily plan that strings them together, and use-stage.ts the canvas. engine.ts, modes.ts and srs.ts own the rules.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { toLocalDateIso } from "../shared/daily";
import { isHeroCaptureMode } from "../shared3d/studio3d";
import "../shared3d/studio3d.css";
import { ambientGap, ambientLife, sceneFor } from "./atmosphere";
import type { PadFeedback } from "./CalligraphyPad";
import { EN, PT, fill, gloss, type Copy } from "./copy";
import { DailyCard } from "./daily-cards";
import { dailyView, nextStepOf, stepOf } from "./daily-progress";
import {
  CHAPTERS, buildForgeChoices, calculateStars, chapterById, computeAwakening, createSession, currentEntry, entriesForChapter, entryById,
  isPartPlaced, requestStrokeHint, selectFreeChar, submitForgePick, submitStroke, submitToneGesture, submitToneKey,
  type ActionOutcome, type ShanshuiSession,
} from "./engine";
import { FreeRibbon, JourneyDock } from "./encounter";
import { CompleteScreen, EntryScreen, Unsupported, selectionName, type Choice, type Result } from "./entry-screen";
import { HudBar } from "./hud";
import { LexiconDrawer } from "./LexiconDrawer";
import { BiomeBar, DemonDock, LanternDock, ListenDock, ModeCompleteCard, type ActionResult } from "./mode-panels";
import type { BiomeId, GameMode } from "./modes";
import { NO_MASTERY, freshProgress, hasProgress, loadProgress, masteredIds, storeProgress, type SavedGame } from "./progress";
import { buildDailyPlan, recommendedDifficulty, DIFFICULTY_TUNING, type DailyStep, type DifficultyTier } from "./srs";
import { TransitionCurtain } from "./TransitionCurtain";
import { toneLabel } from "./tones";
import type { CharacterMastery, HanziEntry, Point2D, Selection, ToneId } from "./types";
import { useActionMode, type Message } from "./use-action-mode";
import { useCurtain } from "./use-curtain";
import { useDailyPath } from "./use-daily-path";
import { useStage, useStageView } from "./use-stage";
import type { CameraPreset } from "./world";
import "./shanshui.css";
import "./dock.css";
import "./modes.css";
import "./daily.css";
import "./lexicon.css";

type UiPhase = "menu" | "playing" | "paused" | "complete";

/** How long the finished character holds the stage while the valley answers. */
const REVEAL_MS = 2600;
const VIEWS = ["auto", "hero", "panorama", "calligraphy", "tone"] as const satisfies readonly (CameraPreset | "auto")[];
type View = (typeof VIEWS)[number];

export function ShanshuiGame() {
  const { locale } = useI18n();
  const copy: Copy = locale.startsWith("pt") ? PT : EN;
  const [hero] = useState(isHeroCaptureMode);
  const [coarse] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const [progress, setProgress] = useState(loadProgress);
  const [selected, setSelected] = useState<Selection>(progress.last);
  /** Chosen in the menu. Every visit opens on the daily path. */
  const [choice, setChoice] = useState<Choice>("daily");
  /** The world on show; while playing it is also the mode in play. */
  const [mode, setMode] = useState<GameMode>("journey");
  /** Difficulty of the run in play or just finished, and the setting it was started with. */
  const [pace, setPace] = useState<{ tier: DifficultyTier; setting?: DifficultyTier }>({ tier: "calm" });
  const [freeBiome, setFreeBiome] = useState<BiomeId>("dawn");
  const [session, setSession] = useState<ShanshuiSession>(() => createSession(progress.last, masteredIds(progress)));
  const [seed, setSeed] = useState(1);
  /** The session is mutated in place by the engine; this counter re-renders after each action. */
  const [turn, setTurn] = useState(0);
  const [phase, setPhase] = useState<UiPhase>("menu");
  const [picking, setPicking] = useState(false);
  const [lexicon, setLexicon] = useState(false);
  const [view, setView] = useState<View>("auto");
  const [reveal, setReveal] = useState<HanziEntry | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<PadFeedback | null>(null);
  const [misses, setMisses] = useState(0);
  const [missedPart, setMissedPart] = useState<{ char: string; n: number } | null>(null);
  const [clearToken, setClearToken] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [actionResult, setActionResult] = useState<ActionResult | null>(null);
  const progressRef = useRef(progress);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const revealTimer = useRef(0);
  /** The next character arrived while pausing, so it is introduced on resume. */
  const needsGreetRef = useRef(false);
  const noteTimer = useRef(0);
  const stage = useStage(hero, progressRef);
  const { canvasRef, dockRef, worldRef, audioRef, generation, clearDock } = stage;
  const { curtain, busyRef, change } = useCurtain();

  const entry = currentEntry(session);
  const item = session.queue[session.queueIndex];
  const revisit = item?.revisit ?? false;
  const review = entry !== null && (revisit || session.mastered.has(entry.id));
  const earned = useMemo(
    () => computeAwakening(session.mastered, session.selection === "free" ? null : session.selection),
    // `turn` stands in for the session's in-place changes.
    [session, turn],
  );
  const choices = useMemo(() => (entry ? buildForgeChoices(entry, seed + session.queueIndex) : []), [entry, seed, session.queueIndex]);
  const save = useCallback((patch: Partial<SavedGame>) => {
    const next = { ...progressRef.current, ...patch };
    progressRef.current = next;
    setProgress(next);
    storeProgress(next);
  }, []);
  const daily = useDailyPath({ progressRef, save });
  const remember = (id: string, change: (before: CharacterMastery) => Partial<CharacterMastery>) => {
    const before = progressRef.current.mastery[id] ?? NO_MASTERY;
    save({ mastery: { ...progressRef.current.mastery, [id]: { ...before, ...change(before) } } });
  };

  const enter = (next: UiPhase) => {
    phaseRef.current = next;
    setPhase(next);
    setPicking(false);
    if (next !== "playing") audioRef.current?.hush();
    else canvasRef.current?.focus({ preventScroll: true });
  };

  const toast = (text: string) => {
    setNote(text);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(""), 1600);
  };

  /** Resets everything that belongs to one stroke, tone or tablet row. */
  const freshStep = () => {
    setMessage(null);
    setMisses(0);
    setMissedPart(null);
  };

  const speak = (text: string, tone: ToneId) => {
    if (progressRef.current.muted) return toast(copy.mutedNote);
    audioRef.current?.unlock();
    audioRef.current?.speakMandarin(text, tone);
  };
  const action = useActionMode({
    copy, worldRef, audioRef, speak, toast,
    onGrade: daily.grade,
    onScored: (run, bestCombo) => {
      haptic(run.session.won ? "success" : "soft");
      if (daily.runRef.current) {
        // A daily step is shorter than a full run, so its score does not compare.
        setActionResult({ run, bestCombo, best: run.session.score, record: false });
        if (run.session.won) daily.settle();
        return;
      }
      const before = progressRef.current.modeBest[run.mode];
      const { score } = run.session;
      const best = Math.max(before ?? 0, score);
      setActionResult({ run, bestCombo, best, record: score > (before ?? 0) });
      save({ modeBest: { ...progressRef.current.modeBest, [run.mode]: best } });
    },
    onFinish: () => {
      action.leave();
      enter("complete");
    },
  });
  const { run } = action;
  /** The mode in play, which a paused run keeps while the menu previews the world of another. */
  const stageMode: GameMode = phase === "paused" ? run?.mode ?? "journey" : mode;
  /** Words are the whole point of Listening, so there they are spoken even with the voice switched off. */
  stage.speechRef.current = progress.speechEnabled || stageMode === "listen";
  const scene = useMemo(
    () => sceneFor(mode, phase === "menu" ? selected : session.selection, freeBiome, earned, session.mastered),
    [earned, freeBiome, mode, phase, selected, session],
  );
  // The title keeps the bridge, the pavilion and the peaks in one shot.
  const biome = phase === "menu" ? null : scene.biome;
  const workPreset: CameraPreset = stageMode === "journey" ? (session.phase === "tone" ? "tone" : "calligraphy") : "hero";
  const autoPreset: CameraPreset = phase !== "playing" || reveal ? "hero" : workPreset;
  const preset = view === "auto" ? autoPreset : view;

  /** Says the character alone: its example word can carry another tone (你好 is ní hǎo), and the citation tone is what gets graded. */
  const listen = (of: ShanshuiSession = session) => {
    const now = currentEntry(of);
    if (now) speak(now.char, now.tone);
  };

  const greet = (of: ShanshuiSession) => {
    needsGreetRef.current = false;
    worldRef.current?.clearAirInk();
    const next = currentEntry(of);
    if (!next) return;
    freshStep();
    setFeedback(null);
    remember(next.id, (m) => ({ seen: m.seen + 1 }));
    if (!progressRef.current.muted) audioRef.current?.speakMandarin(next.char, next.tone);
  };

  const allowSpeech = (of: GameMode) => audioRef.current?.setSpeechEnabled(progressRef.current.speechEnabled || of === "listen");
  /** Clears the stage for a new run of any kind. `step` is the part of today's plan it plays, if any. */
  const open = (next: GameMode, which: Selection, tier: DifficultyTier, step?: DailyStep) => {
    window.clearTimeout(revealTimer.current);
    needsGreetRef.current = false;
    setMode(next);
    setChoice(step ? "daily" : next);
    setPace({ tier, setting: progressRef.current.difficulty });
    setReveal(null);
    setResult(null);
    setActionResult(null);
    setLexicon(false);
    if (!step) {
      daily.quit();
      setSelected(which);
      save({ last: which });
    }
    audioRef.current?.unlock();
    allowSpeech(next);
    enter("playing");
  };

  const startAction = (next: Exclude<GameMode, "journey">, which: Selection, step?: DailyStep) => {
    if (!worldRef.current) return;
    const difficulty = step?.difficulty ?? recommendedDifficulty(progressRef.current, next);
    open(next, which, difficulty, step);
    const entries = step?.entryIds.flatMap((id) => entryById(id) ?? []);
    action.start(next, which === "free" ? "all" : which, { difficulty, entries, targetTotal: step?.targetCount, coarse });
  };

  const start = (which: Selection, entryId?: string, step?: DailyStep) => {
    if (!worldRef.current) return;
    action.leave();
    const tier = step?.difficulty ?? recommendedDifficulty(progressRef.current, "journey");
    const next = createSession(which, masteredIds(progressRef.current), {
      customEntries: step?.entryIds.flatMap((id) => entryById(id) ?? []), strictStrokes: DIFFICULTY_TUNING[tier].strictStrokes, coarse,
    });
    if (entryId) selectFreeChar(next, entryId);
    setSession(next);
    setSeed(Math.floor(Math.random() * 2 ** 31));
    open("journey", which, tier, step);
    greet(next);
  };

  /** Goes to a mode's world, behind the curtain unless it is already on show, and runs `arrive` there. */
  const travel = (to: GameMode, arrive: () => void, step?: { of: DailyStep; n: number; total: number }) => {
    if (busyRef.current) return;
    if (to === mode && !step) return arrive();
    // The tap that started the journey is what lets the sound play at its end.
    audioRef.current?.unlock();
    change(
      { mode: to, step: step && { n: step.n, total: step.total, reasonEn: step.of.reasonEn, reasonPt: step.of.reasonPt } },
      () => {
        worldRef.current?.setScenario(to);
        setMode(to);
      },
      // Without a world there is nowhere to arrive: the player stays on the screen they left.
      () => worldRef.current && arrive(),
    );
  };
  const begin = (next: GameMode, which: Selection) => travel(next, () => (next === "journey" ? start(which) : startAction(next, which)));

  /** A lesson opens in the part of the valley its first character belongs to. */
  const startStep = (step: DailyStep) => {
    if (step.mode === "journey") start(entryById(step.entryIds[0])?.chapter ?? "dawn", undefined, step);
    else startAction(step.mode, "free", step);
  };
  const today = toLocalDateIso();
  const plan = useMemo(() => buildDailyPlan(progress, today), [progress, today]);
  const startDaily = () => {
    const [first] = plan.steps;
    // A day finished without learning anything leaves nothing to review, so the valley itself is next.
    if (!first) return begin("journey", "dawn");
    const step = { of: first, n: 1, total: plan.steps.length };
    travel(first.mode, () => startStep(daily.begin(plan)), first.mode === mode ? undefined : step);
  };
  const nextDaily = () => {
    const upcoming = daily.run && nextStepOf(daily.run);
    if (!daily.run || !upcoming) return;
    travel(upcoming.mode, () => {
      const step = daily.advance();
      if (step) startStep(step);
    }, { of: upcoming, n: daily.run.stepIndex + 2, total: daily.run.plan.steps.length });
  };
  const skipDaily = () => {
    if (busyRef.current) return;
    daily.settle();
    nextDaily();
  };
  const retryDaily = (ease: boolean) => {
    const step = daily.retry(ease);
    if (step) startStep(step);
  };
  const toMenu = (next: Choice) => {
    if (busyRef.current) return;
    daily.quit();
    setChoice(next);
    if (next === "daily" || next === "journey") setMode("journey");
    enter("menu");
  };
  const resetAll = () => {
    if (busyRef.current) return;
    window.clearTimeout(revealTimer.current);
    action.leave();
    daily.quit();
    const clean = freshProgress(progressRef.current);
    progressRef.current = clean;
    setProgress(clean);
    storeProgress(clean);
    setSelected("dawn");
    setChoice("daily");
    setMode("journey");
    setReveal(null);
    setResult(null);
    setActionResult(null);
    setSession(createSession("dawn", []));
    enter("menu");
    toast(copy.resetDone);
  };
  /** Shows the world of the chosen mode behind the menu. A paused daily step keeps its own. */
  const choose = (next: Choice) => {
    if (busyRef.current) return;
    const to = next !== "daily" ? next : phase === "paused" && daily.run ? stageMode : "journey";
    if (worldRef.current && !worldRef.current.hasScenario(to)) travel(to, () => undefined);
    else setMode(to);
    setChoice(next);
  };

  /** Free Valley: moves to any character and keeps the running session. */
  const summon = (id: string) => {
    window.clearTimeout(revealTimer.current);
    setReveal(null);
    selectFreeChar(session, id);
    audioRef.current?.playEvent({ kind: "ui-tap" });
    setTurn((n) => n + 1);
    greet(session);
  };

  const finishChapter = () => {
    if (daily.run) return enter("complete");
    if (session.selection === "free") return;
    const id = session.selection;
    const stars = calculateStars(session);
    const before = progressRef.current.bestScore[id];
    const best = Math.max(before ?? 0, session.score);
    setResult({
      chapter: id,
      stars,
      score: session.score,
      best,
      record: before === undefined || session.score > before,
      elements: [...new Set(entriesForChapter(id).map((e) => e.awaken))],
    });
    save({
      stars: { ...progressRef.current.stars, [id]: Math.max(stars, progressRef.current.stars[id] ?? 0) },
      bestScore: { ...progressRef.current.bestScore, [id]: best },
    });
    haptic("success");
    enter("complete");
  };

  const endReveal = () => {
    window.clearTimeout(revealTimer.current);
    setReveal(null);
    if (session.finished) finishChapter();
    else greet(session);
  };
  const endRevealRef = useRef(endReveal);
  endRevealRef.current = endReveal;

  /** Plays and shows what the engine returned, and records what the player did with this character. */
  const settle = (outcome: ActionOutcome, played: HanziEntry) => {
    for (const ev of outcome.audio) audioRef.current?.playEvent(ev);
    for (const ev of outcome.world) worldRef.current?.triggerEvent(ev);
    haptic(outcome.completedChar ? "success" : outcome.ok ? "light" : "soft");
    setTurn((n) => n + 1);
    if (outcome.completedChar) {
      worldRef.current?.ascendAirInk();
      const accuracy = session.stats[played.id]?.bestStrokeAccuracy ?? 0;
      remember(played.id, (m) => ({
        mastered: m.mastered + 1,
        toneStreak: m.toneStreak + 1,
        bestStrokeAccuracy: Math.max(m.bestStrokeAccuracy, accuracy),
      }));
      if (daily.run) {
        const { mistakes = 0, hints = 0 } = session.stats[played.id] ?? {};
        daily.learned(played.id, mistakes + hints > 0 ? "slip" : "clean");
        if (session.finished) daily.settle();
      }
      freshStep();
      setReveal(played);
      revealTimer.current = window.setTimeout(() => endRevealRef.current(), REVEAL_MS);
    } else if (outcome.ok) {
      freshStep();
    } else if (outcome.strokeResult?.reason !== "too-short") {
      const toneMissed = outcome.toneResult !== undefined;
      remember(played.id, (m) => ({ mistakes: m.mistakes + 1, toneStreak: toneMissed ? 0 : m.toneStreak }));
    }
  };

  const ready = phase === "playing" && !run && !reveal && entry !== null;

  const pickPart = (char: string) => {
    if (!ready || session.phase !== "forge" || isPartPlaced(entry, session.forged, char)) return;
    const outcome = submitForgePick(session, char);
    settle(outcome, entry);
    if (outcome.ok) return;
    setMissedPart((was) => ({ char, n: (was?.n ?? 0) + 1 }));
    setMessage({ text: fill(copy.forgeMiss, { part: char }), miss: true });
  };

  const drawStroke = (points: readonly Point2D[]): boolean => {
    if (!ready || session.phase !== "write") return false;
    const outcome = submitStroke(session, points);
    if (outcome.ok) worldRef.current?.commitAirStroke(points);
    else worldRef.current?.rejectAirStroke();
    setFeedback({ ok: outcome.ok, at: performance.now() });
    settle(outcome, entry);
    const reason = outcome.strokeResult?.reason;
    if (reason && reason !== "ok") {
      if (reason !== "too-short") setMisses((n) => n + 1);
      setMessage({ text: copy.strokeMiss[reason], miss: true });
    }
    // The last stroke opens the tone step, which starts by saying the character.
    if (outcome.ok && (session.phase as string) === "tone") listen();
    return outcome.ok;
  };

  const answerTone = (answer: ToneId | readonly Point2D[]): boolean => {
    if (!ready || session.phase !== "tone") return false;
    const outcome = typeof answer === "number" ? submitToneKey(session, answer) : submitToneGesture(session, answer);
    if (!outcome.toneResult) return false;
    if (outcome.forgiven) {
      setMessage({ text: copy.toneTap, miss: true });
      return false;
    }
    settle(outcome, entry);
    setFeedback({ ok: outcome.ok, at: performance.now(), ideal: outcome.ok ? undefined : entry.tone });
    if (!outcome.ok) {
      const heard = outcome.toneResult.detected;
      const shape = (tone: ToneId) => gloss(toneLabel(tone), copy).toLowerCase();
      setMisses((n) => n + 1);
      setMessage({
        text: heard === entry.tone ? copy.toneUnclear : fill(copy.toneMiss, { n: heard, shape: shape(heard), target: entry.tone, targetShape: shape(entry.tone) }),
        miss: true,
      });
    }
    return outcome.ok;
  };

  const strokeGuide = session.hintStroke === session.strokeIndex || misses > 0 || (!review && session.strokeIndex === 0);
  const askHint = () => {
    // The guide is already on screen, so asking again shouldn't cost a star.
    if (!ready || session.phase !== "write" || strokeGuide) return;
    settle(requestStrokeHint(session), entry);
    setMessage(null);
  };
  const clearInk = () => {
    setClearToken((n) => n + 1);
    setMessage(null);
    worldRef.current?.clearAirInk();
  };
  const journeyGhost = ready && session.phase === "write" && strokeGuide ? entry.strokes[session.strokeIndex] ?? null : null;
  const ghostStroke = run && phase === "playing" ? action.ghost : journeyGhost;

  const cycleView = () => {
    const next = VIEWS[(VIEWS.indexOf(view) + 1) % VIEWS.length];
    setView(next);
    toast(copy.views[next]);
  };
  const toggleMute = () => {
    const muted = !progressRef.current.muted;
    audioRef.current?.unlock();
    audioRef.current?.setMuted(muted);
    save({ muted });
  };
  const toggleSpeech = () => {
    const speechEnabled = !progressRef.current.speechEnabled;
    save({ speechEnabled });
    allowSpeech(stageMode);
  };
  const hear = (of: HanziEntry, text: string) => {
    if (progressRef.current.muted) toggleMute();
    speak(text, of.tone);
  };
  const listenAction = () => {
    // Without sound there is nothing to write here, so asking for the word turns it on.
    if (run?.mode === "listen" && progressRef.current.muted) toggleMute();
    action.listen();
  };
  const openLexicon = () => {
    // A finished character waits on stage until the lexicon closes.
    window.clearTimeout(revealTimer.current);
    setLexicon(true);
  };
  const closeLexicon = () => {
    setLexicon(false);
    if (reveal) endReveal();
  };
  const pause = () => {
    window.clearTimeout(revealTimer.current);
    if (run) return enter("paused");
    if (session.finished) return lexicon ? audioRef.current?.hush() : endReveal();
    if (reveal) {
      setReveal(null);
      needsGreetRef.current = true;
    }
    enter("paused");
  };
  const playing = run ? run.session.scope : session.selection;
  const samePlace = daily.run ? choice === "daily" : choice === stageMode && selected === (playing === "all" ? "free" : playing);
  // Another difficulty means another run.
  const resumable = phase === "paused" && mode === stageMode && samePlace && pace.setting === progress.difficulty;
  const play = () => {
    if (busyRef.current) return;
    if (!resumable) return choice === "daily" ? startDaily() : begin(choice, selected);
    audioRef.current?.unlock();
    enter("playing");
    if (run) return action.resume();
    if (needsGreetRef.current) greet(session);
  };

  const ambient = useRef({ meterAt: 0, lifeIn: ambientGap(0) });
  /** Everything that only moves while the game is being played, called once per frame. */
  const playFrame = (dt: number) => {
    if (phaseRef.current !== "playing" || lexicon) return;
    const a = ambient.current;
    a.meterAt -= dt;
    if (a.meterAt <= 0) {
      a.meterAt = 0.4;
      audioRef.current?.updateAmbience(scene.awakening.elements.wind, scene.awakening.elements.rain);
    }
    a.lifeIn -= dt;
    if (a.lifeIn <= 0) {
      a.lifeIn = ambientGap(Math.random());
      worldRef.current?.triggerAmbientLife(ambientLife(stageMode, scene.biome, Math.random()));
    }
    if (!reveal) action.step(dt);
  };
  stage.frameRef.current = playFrame;

  useStageView(stage, { mode, scene, biome, preset, ghost: ghostStroke });
  useEffect(clearDock, [clearDock, entry, generation, phase, ready, run, session.phase]);
  useEffect(
    () => () => {
      window.clearTimeout(revealTimer.current);
      window.clearTimeout(noteTimer.current);
    },
    [],
  );

  const onKey = (e: KeyboardEvent) => {
    if (busyRef.current) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (lexicon) {
      if (e.code === "Escape") {
        e.preventDefault();
        closeLexicon();
      }
      return;
    }
    if (e.code === "KeyM") return toggleMute();
    if (e.code === "Escape" && (phase === "playing" || phase === "paused")) {
      e.preventDefault();
      if (phase === "playing") pause();
      else if (resumable) play();
      return;
    }
    if (phase === "menu" && e.code === "Enter" && target?.tagName !== "BUTTON") return play();
    if (phase !== "playing") return;
    if (e.code === "KeyC") return cycleView();
    if (e.code === "Space") {
      // A button reached with Tab keeps its own Space; one that was merely clicked doesn't.
      if (target?.matches("button:focus-visible")) return;
      e.preventDefault();
      target?.blur();
      if (run) listenAction();
      else if (reveal) endReveal();
      else listen();
      return;
    }
    if (run) {
      if (e.code === "KeyQ") action.thunder();
      else if (e.code === "KeyH") action.hint();
      else if (e.code === "KeyR") action.clearInk();
      else if (/^(?:Digit|Numpad)[1-3]$/.test(e.code)) action.answer(Number(e.code.slice(-1)) - 1);
      return;
    }
    if (e.code === "KeyH") return askHint();
    if (e.code === "KeyR") return clearInk();
    const digit = /^(?:Digit|Numpad)([1-5])$/.exec(e.code)?.[1];
    if (!digit || !ready) return;
    const n = Number(digit) as ToneId;
    if (session.phase === "forge" && choices[n - 1]) pickPart(choices[n - 1].char);
    else if (session.phase === "tone" && (n < 5 || entry.tone === 5)) answerTone(n);
  };
  const onHide = () => {
    if (document.hidden && phase === "playing") pause();
  };
  const listeners = useRef({ onKey, onHide });
  listeners.current = { onKey, onHide };
  useEffect(() => {
    if (hero) return;
    const key = (e: KeyboardEvent) => listeners.current.onKey(e);
    const hide = () => listeners.current.onHide();
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", hide);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", hide);
    };
  }, [hero]);

  if (stage.failed) return <Unsupported copy={copy} />;

  const free = session.selection === "free";
  const nextChapter = result ? CHAPTERS[chapterById(result.chapter).index + 1] : undefined;
  const recommended = recommendedDifficulty(progress, choice === "daily" ? plan.steps[0]?.mode ?? "journey" : choice);
  const dock = { copy, control: { ...action, listen: listenAction }, dockRef };

  return (
    <div
      ref={stage.stageRef}
      className="s3d-stage shanshui-stage"
      data-testid="shanshui"
      data-phase={phase}
      data-mode={mode}
      data-scenario={mode}
      data-daily={daily.run ? "true" : "false"}
      data-difficulty={phase === "menu" ? recommended : pace.tier}
      data-encounter={run ? "" : session.phase}
      data-char={(run ? action.entry : entry)?.char ?? ""}
      data-chapter={playing}
      data-biome={biome ?? ""}
      data-reveal={reveal !== null}
      data-lexicon={lexicon}
    >
      <canvas
        ref={canvasRef}
        className="s3d-canvas"
        tabIndex={-1}
        aria-label="Shanshui"
        {...stage.orbit}
      />
      {!hero && (
        <div className="shanshui-ui" inert={lexicon}>
          <HudBar
            copy={copy}
            playing={phase === "playing"}
            run={run}
            daily={daily.run}
            session={session}
            awakened={earned.overall}
            muted={progress.muted}
            onLexicon={openLexicon}
            onCamera={cycleView}
            onMute={toggleMute}
            onPause={pause}
          />
          <div className="shanshui-note" role="status" data-on={note !== ""}>{note}</div>

          {phase === "playing" && reveal && (
            <button type="button" className="shanshui-reveal" onClick={endReveal}>
              <b lang="zh-CN">{reveal.char}</b>
              <strong>{reveal.pinyin} · {gloss(reveal, copy)}</strong>
              <span>{copy.awakened} · {copy.elements[reveal.awaken]}</span>
            </button>
          )}

          {ready && (
            <JourneyDock
              copy={copy}
              session={session}
              entry={entry}
              review={review}
              revisit={revisit}
              coarse={coarse}
              dockRef={dockRef}
              choices={choices}
              missed={missedPart}
              message={message}
              feedback={feedback}
              clearToken={clearToken}
              strokeGuide={strokeGuide}
              onListen={() => listen()}
              onWord={() => speak(entry.word.hanzi, entry.tone)}
              onPick={pickPart}
              onStroke={drawStroke}
              onTone={answerTone}
              onHint={askHint}
              onClear={clearInk}
              onBrushLive={action.followBrush}
            />
          )}
          {phase === "playing" && run?.mode === "demons" && <DemonDock {...dock} session={run.session} />}
          {phase === "playing" && run?.mode === "listen" && <ListenDock {...dock} session={run.session} muted={progress.muted} />}
          {phase === "playing" && run?.mode === "lanterns" && <LanternDock {...dock} session={run.session} />}

          {phase === "playing" && free && !run && (
            <>
              <BiomeBar copy={copy} current={freeBiome} onChange={setFreeBiome} />
              <FreeRibbon copy={copy} current={reveal ? null : entry?.id ?? null} mastered={session.mastered} onSummon={summon} />
            </>
          )}

          {(phase === "menu" || phase === "paused") && (
            <EntryScreen
              copy={copy}
              choice={choice}
              daily={dailyView(progress, plan, daily.run)}
              recommended={recommended}
              paused={phase === "paused"}
              resumable={resumable}
              coarse={coarse}
              picking={picking}
              selected={selected}
              progress={progress}
              onChoice={choose}
              onTier={(difficulty) => save({ difficulty })}
              onPicking={setPicking}
              onSelect={setSelected}
              onSpeech={toggleSpeech}
              onLexicon={openLexicon}
              onReset={hasProgress(progress) ? resetAll : undefined}
              onPlay={play}
            />
          )}

          {phase === "complete" && daily.run && (
            <DailyCard
              copy={copy}
              run={daily.run}
              result={stepOf(daily.run).mode === "journey" ? null : actionResult}
              lesson={session}
              progress={progress}
              onNext={nextDaily}
              onRetry={retryDaily}
              onSkip={skipDaily}
              onBonus={startDaily}
              onMenu={toMenu}
            />
          )}
          {phase === "complete" && !daily.run && actionResult && (
            <ModeCompleteCard
              copy={copy}
              result={actionResult}
              scope={selectionName(selected, copy, actionResult.run.mode)}
              onAgain={() => begin(actionResult.run.mode, selected)}
              onSwitch={(next) => begin(next, selected)}
              onMenu={() => enter("menu")}
            />
          )}
          {phase === "complete" && result && (
            <CompleteScreen
              copy={copy}
              result={result}
              mastered={session.mastered.size}
              awakened={earned.overall}
              onNext={nextChapter && (() => start(nextChapter.id))}
              onAgain={() => start(result.chapter)}
              onLexicon={openLexicon}
              onChapters={() => {
                enter("menu");
                setPicking(true);
              }}
            />
          )}
        </div>
      )}
      {!hero && curtain && <TransitionCurtain copy={copy} {...curtain} />}
      {!hero && lexicon && (
        <LexiconDrawer
          copy={copy}
          progress={progress}
          initial={phase === "playing" && !run && !revisit ? entry?.id ?? null : null}
          onHear={hear}
          onPractice={phase === "menu" || phase === "complete" || (free && !run) ? (e) => start("free", e.id) : undefined}
          onClose={closeLexicon}
        />
      )}
    </div>
  );
}

export default ShanshuiGame;
