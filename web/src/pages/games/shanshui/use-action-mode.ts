// Runs Demon Seal, Listening Scribe and Lantern Riddles: steps their sessions with the frame loop, mirrors them into the
// 3D world, and turns input into actions. modes.ts owns the rules; the docks in mode-panels.tsx draw what this returns.

import { useCallback, useRef, useState, type RefObject } from "react";
import { haptic } from "@/lib/haptics";
import type { ShanshuiAudio } from "./audio";
import type { BrushLive, PadFeedback } from "./CalligraphyPad";
import { fill, gloss, maskWord, type Copy } from "./copy";
import {
  activeDemonPrompt, activeLantern, answerLantern, castQiThunder, createDemonSession, createLanternSession, createListenSession,
  currentListenEntry, requestDemonHint, requestLanternHint, requestListenHint, selectDemon, stepDemonSession, stepLanternSession,
  stepListenSession, submitDemonStroke, submitListenStroke,
  type DemonSession, type DemonUnit, type GameMode, type LanternSession, type LanternUnit, type ListenSession, type ModeOptions,
} from "./modes";
import { DIFFICULTY_TUNING, type ReviewGrade } from "./srs";
import { checkStroke } from "./strokes";
import type { AudioEvent, ChapterId, HanziEntry, Point2D, StrokeTemplate, ToneId, WorldTriggerEvent } from "./types";
import type { ShanshuiWorld } from "./world";

export type ActionMode = Exclude<GameMode, "journey">;
export type ActionRun =
  | { readonly mode: "demons"; readonly session: DemonSession }
  | { readonly mode: "listen"; readonly session: ListenSession }
  | { readonly mode: "lanterns"; readonly session: LanternSession };

export interface Message {
  readonly text: string;
  readonly miss: boolean;
}

/** Seconds between interface updates while the bars move. The 3D side follows every frame. */
const SYNC_EVERY = 1 / 12;
/** Lets the last blow or firework play out before the result card. */
const SETTLE_SECONDS = 1.9;
/** Wrong strokes on one stroke before its guide appears unasked. */
const MISSES_TO_GUIDE = 2;
/** Height at which a lantern starts to signal that it is leaving. */
const URGENT_HEIGHT = 0.7;

function createRun(mode: ActionMode, scope: ChapterId | "all", opts: ModeOptions): ActionRun {
  const seed = Math.floor(Math.random() * 2 ** 31);
  if (mode === "demons") return { mode, session: createDemonSession(scope, seed, opts) };
  if (mode === "listen") return { mode, session: createListenSession(scope, seed, opts) };
  return { mode, session: createLanternSession(scope, seed, opts) };
}

interface Stage {
  copy: Copy;
  worldRef: RefObject<ShanshuiWorld | null>;
  audioRef: RefObject<ShanshuiAudio | null>;
  /** Says a word, or notes that the sound is off. */
  speak: (text: string, tone: ToneId) => void;
  toast: (text: string) => void;
  /** How a character went, each time it was asked. */
  onGrade: (entryId: string, grade: ReviewGrade) => void;
  /** The run has just ended: record it now, since the player may leave before the card. */
  onScored: (run: ActionRun, bestCombo: number) => void;
  /** The last blow has played out. */
  onFinish: () => void;
}

export function useActionMode({ copy, worldRef, audioRef, speak, toast, onGrade, onScored, onFinish }: Stage) {
  /** Sessions change in place, so `refresh` re-renders after each change. */
  const runRef = useRef<ActionRun | null>(null);
  const [, setTurn] = useState(0);
  const refresh = () => setTurn((n) => n + 1);
  const [message, setMessage] = useState<Message | null>(null);
  const [feedback, setFeedback] = useState<PadFeedback | null>(null);
  const [misses, setMisses] = useState(0);
  const [clearToken, setClearToken] = useState(0);
  /** Reading pointed out by a hint. */
  const [hinted, setHinted] = useState(-1);
  const clock = useRef({ sync: 0, settle: 0, speakIn: 0, done: false });
  const bestCombo = useRef(0);
  const promptKey = useRef("");
  const lastLit = useRef<HanziEntry | null>(null);
  /** Demon on the pad. It holds while the brush is down, even when another one overtakes it. */
  const shownId = useRef<number | null>(null);
  const penDown = useRef(false);
  /** Prompts that needed a hint or a second try, by `keyOf`. A demon keeps its slip while the player turns to another. */
  const slipped = useRef(new Set<string>());

  const run = runRef.current;

  /** Straight from the pad's pointer events to the 3D brush, without a render in between. */
  const followBrush = useCallback((state: BrushLive | null) => {
    penDown.current = state?.down ?? false;
    if (state) worldRef.current?.setBrushInput(state.x, state.y, state.down, state.points);
    else worldRef.current?.releaseBrush();
  }, [worldRef]);

  const targetDemon = (s: DemonSession): DemonUnit | null => {
    const held = penDown.current && s.lockedDemonId === null ? s.demons.find((d) => d.id === shownId.current) : undefined;
    const demon = s.finished ? null : held ?? activeDemonPrompt(s)?.demon ?? null;
    shownId.current = demon?.id ?? null;
    return demon;
  };
  const entryOf = (of: ActionRun): HanziEntry | null => {
    if (of.mode === "listen") return currentListenEntry(of.session);
    if (of.mode === "lanterns") return activeLantern(of.session)?.entry ?? null;
    const demon = targetDemon(of.session);
    return demon ? demon.prompts[demon.promptIndex] : null;
  };
  const keyOf = (of: ActionRun): string => {
    if (of.mode === "listen") return String(of.session.index);
    if (of.mode === "lanterns") return String(activeLantern(of.session)?.id);
    const demon = targetDemon(of.session);
    return `${demon?.id}:${demon?.promptIndex}`;
  };

  /** Clears what belonged to the last character once another one is asked. `rising` leaves its finished ink to float away. */
  const followPrompt = (of: ActionRun, rising = false) => {
    const key = keyOf(of);
    if (key === promptKey.current) return;
    promptKey.current = key;
    setMisses(0);
    setHinted(-1);
    setMessage((m) => (m?.miss ? null : m));
    if (!rising) worldRef.current?.clearAirInk();
  };

  const gradeAs = (key: string, entry: HanziEntry) => onGrade(entry.id, slipped.current.has(key) ? "slip" : "clean");

  const perform = (outcome: { ok: boolean; audio: readonly AudioEvent[]; world?: readonly WorldTriggerEvent[] }) => {
    for (const ev of outcome.audio) audioRef.current?.playEvent(ev);
    for (const ev of outcome.world ?? []) worldRef.current?.triggerEvent(ev);
    haptic(outcome.ok ? "light" : "soft");
  };
  const hurt = (text: string) => {
    perform({ ok: false, audio: [{ kind: "forge-miss" }], world: [{ kind: "mist-ripple" }] });
    setMessage({ text, miss: true });
  };

  const sayPrompt = (of: ListenSession) => {
    const entry = currentListenEntry(of);
    if (entry) speak(entry.word.hanzi, entry.tone);
  };

  /** Mirrors the session and its drama into the scene, every frame. */
  const syncWorld = (of: ActionRun) => {
    const world = worldRef.current;
    if (of.mode === "demons") {
      const { bossSpawned, sealed, targetTotal, difficulty } = of.session;
      const { showPinyin, showMeaning } = DIFFICULTY_TUNING[difficulty].demons;
      world?.setStageProgress(bossSpawned ? 1 : sealed / Math.max(1, targetTotal - 1));
      const target = targetDemon(of.session);
      world?.syncDemons(of.session.demons.map((d) => {
        const { char, word } = d.prompts[d.promptIndex];
        return {
          id: d.id, kind: d.kind, lane: d.lane, progress: d.progress, stunned: d.stunned > 0, flinch: d.flinch,
          remainingSeals: d.prompts.length - d.promptIndex, maxSeals: d.prompts.length,
          charLabel: maskWord(word.hanzi, char), pinyin: showPinyin ? word.pinyin : "", meaning: showMeaning ? gloss(word, copy) : "",
        };
      }), target?.id ?? null);
    } else if (of.mode === "listen") {
      world?.setStageProgress(of.session.patience / of.session.maxPatience);
    } else {
      world?.setStageProgress(1, of.session.lampsLit);
      world?.syncLanterns(of.session.lanterns.map((l) => ({
        id: l.id, x: l.x, height: l.height, word: l.entry.word.hanzi, highlightChar: l.entry.char, urgent: l.height > URGENT_HEIGHT,
      })), activeLantern(of.session)?.id ?? null);
    }
  };

  const stepDemons = (of: ActionRun & { mode: "demons" }, dt: number) => {
    const { hits, spawned } = stepDemonSession(of.session, dt);
    followPrompt(of);
    for (const demon of hits) onGrade(demon.prompts[demon.promptIndex].id, "miss");
    const [hit] = hits;
    if (hit) hurt(fill(copy.breached, { word: hit.prompts[hit.promptIndex].word.hanzi }));
    if (spawned.some((d) => d.kind === "boss")) {
      toast(copy.bossArrives);
      perform({ ok: true, audio: [{ kind: "world-awaken", element: "mountains" }], world: [{ kind: "mist-ripple" }] });
    }
    return hits.length + spawned.length > 0;
  };
  const stepListening = (of: ActionRun & { mode: "listen" }, dt: number) => {
    const entry = currentListenEntry(of.session);
    const c = clock.current;
    if (c.speakIn > 0) {
      c.speakIn -= dt;
      if (c.speakIn <= 0) sayPrompt(of.session);
    }
    if (!stepListenSession(of.session, dt).timedOut || !entry) return false;
    onGrade(entry.id, "miss");
    followPrompt(of);
    hurt(fill(copy.tooLate, { word: entry.word.hanzi, pinyin: entry.word.pinyin, gloss: gloss(entry.word, copy) }));
    c.speakIn = 2;
    return true;
  };
  const stepLanterns = (of: ActionRun & { mode: "lanterns" }, dt: number) => {
    const { escaped, spawned } = stepLanternSession(of.session, dt);
    followPrompt(of);
    for (const lantern of escaped) onGrade(lantern.entry.id, "miss");
    const [gone] = escaped;
    if (gone) hurt(fill(copy.escaped, { word: gone.entry.word.hanzi, char: gone.entry.char, pinyin: gone.entry.pinyin }));
    return escaped.length + spawned.length > 0;
  };

  /** Advances the run by one frame. Call it only while the game is really being played. */
  const step = (dt: number) => {
    const of = runRef.current;
    if (!of) return;
    const c = clock.current;
    if (of.session.finished) {
      syncWorld(of);
      if (c.settle === 0) onScored(of, bestCombo.current);
      c.settle += dt;
      if (c.settle < SETTLE_SECONDS || c.done) return;
      c.done = true;
      onFinish();
      return;
    }
    const changed = of.mode === "demons" ? stepDemons(of, dt) : of.mode === "listen" ? stepListening(of, dt) : stepLanterns(of, dt);
    syncWorld(of);
    c.sync += dt;
    if (!changed && c.sync < SYNC_EVERY) return;
    c.sync = 0;
    refresh();
  };

  /** Takes the run off the stage. */
  const leave = () => {
    runRef.current = null;
    worldRef.current?.syncDemons([], null);
    worldRef.current?.syncLanterns([], null);
    worldRef.current?.clearAirInk();
    refresh();
  };
  const start = (mode: ActionMode, scope: ChapterId | "all", opts: ModeOptions) => {
    leave();
    runRef.current = createRun(mode, scope, opts);
    slipped.current.clear();
    clock.current = { sync: 0, settle: 0, speakIn: mode === "listen" ? 0.5 : 0, done: false };
    bestCombo.current = 0;
    promptKey.current = "";
    lastLit.current = null;
    penDown.current = false;
    setMessage(null);
    setFeedback(null);
    setMisses(0);
    setHinted(-1);
  };
  /** After a pause the word is said again, since the pause cut it off. */
  const resume = () => {
    if (runRef.current?.mode === "listen") clock.current.speakIn = 0.4;
  };

  const strokes = run && run.mode !== "lanterns" ? run.session : null;
  const entry = run ? entryOf(run) : null;
  const guide = strokes !== null && (strokes.hintStroke === strokes.strokeIndex || misses >= MISSES_TO_GUIDE);
  const ghost: StrokeTemplate | null = strokes && guide && entry ? entry.strokes[strokes.strokeIndex] ?? null : null;

  const draw = (points: readonly Point2D[]): boolean => {
    if (!run || run.mode === "lanterns" || !entry) return false;
    const world = worldRef.current;
    const first = run.session.strokeIndex === 0;
    // A stroke that fits the demon on the pad belongs to it, even if another one has just overtaken it.
    const strict = DIFFICULTY_TUNING[run.session.difficulty].strictStrokes;
    if (run.mode === "demons" && run.session.lockedDemonId === null && shownId.current !== null && checkStroke(points, entry.strokes[0], { strict, coarse: run.session.coarse }).accepted) {
      selectDemon(run.session, shownId.current);
    }
    const asked = keyOf(run);
    const outcome = run.mode === "demons" ? submitDemonStroke(run.session, points) : submitListenStroke(run.session, points);
    const reason = outcome.strokeResult?.reason;
    if (!reason) return false;
    // The demon gets the character itself, so it doesn't also rise into the sky.
    perform(run.mode === "demons" ? { ...outcome, world: outcome.world.filter((ev) => ev.kind !== "talisman-launch") } : outcome);
    setFeedback({ ok: outcome.ok, at: performance.now() });
    refresh();
    if (reason !== "ok") {
      world?.rejectAirStroke();
      if (reason !== "too-short") {
        slipped.current.add(asked);
        setMisses((n) => n + 1);
      }
      setMessage({ text: copy.strokeMiss[reason], miss: true });
      return false;
    }

    // The first stroke may have picked another demon, and never continues older ink.
    if (first) world?.clearAirInk();
    followPrompt(run, true);
    world?.commitAirStroke(points);
    setMisses(0);
    setMessage(null);
    bestCombo.current = Math.max(bestCombo.current, run.session.combo);
    const struck = "struckDemon" in outcome ? outcome.struckDemon : undefined;
    const written = "completedChar" in outcome ? outcome.completedChar : undefined;
    if (struck || written) {
      haptic("success");
      world?.ascendAirInk();
    }
    if (struck) {
      const done = struck.prompts[struck.promptIndex - 1];
      const sealed = struck.promptIndex >= struck.prompts.length;
      gradeAs(`${struck.id}:${struck.promptIndex - 1}`, done);
      world?.fireDemonProjectile(struck.id, done.char, sealed);
      speak(sealed ? done.word.hanzi : done.char, done.tone);
      if (outcome.finished) world?.triggerFireworks(6);
    }
    if (written) {
      gradeAs(asked, written);
      setMessage({ text: fill(copy.heard, { word: written.word.hanzi, pinyin: written.word.pinyin, gloss: gloss(written.word, copy) }), miss: false });
      clock.current.speakIn = 1.4;
      if ("completedLetter" in outcome && outcome.completedLetter && run.mode === "listen") toast(fill(copy.letterDone, { n: run.session.lettersDone }));
      if (outcome.finished) world?.triggerFireworks(6);
    }
    return true;
  };

  const answer = (index: number) => {
    if (run?.mode !== "lanterns") return;
    const outcome = answerLantern(run.session, index);
    const { lit, wrongChoice } = outcome;
    if (!lit && !wrongChoice) return;
    perform(outcome);
    refresh();
    bestCombo.current = Math.max(bestCombo.current, run.session.streak);
    if (wrongChoice) {
      const { trapChar, pinyin, tone } = wrongChoice;
      setMessage({ text: trapChar ? fill(copy.trapChar, { pinyin, char: trapChar }) : fill(copy.trapTone, { pinyin, n: tone }), miss: true });
    }
    if (!lit) return;
    const { word, tone } = lit.entry;
    onGrade(lit.entry.id, lit.hadMistake ? "slip" : "clean");
    haptic("success");
    lastLit.current = lit.entry;
    followPrompt(run);
    setMessage({ text: fill(copy.heard, { word: word.hanzi, pinyin: word.pinyin, gloss: gloss(word, copy) }), miss: false });
    speak(word.hanzi, tone);
    if (outcome.fireworks) worldRef.current?.triggerFireworks(outcome.finished ? 7 : 3);
  };

  const target = (demonId: number) => {
    if (run?.mode !== "demons" || run.session.lockedDemonId === demonId) return;
    selectDemon(run.session, demonId);
    followPrompt(run);
    perform({ ok: true, audio: [{ kind: "ui-tap" }] });
    refresh();
  };

  const hint = () => {
    if (!run || !entry || guide || hinted >= 0) return;
    slipped.current.add(keyOf(run));
    if (run.mode === "lanterns") {
      const { correctIndex, audio } = requestLanternHint(run.session);
      perform({ ok: true, audio });
      setHinted(correctIndex);
    } else if (run.mode === "listen") {
      perform(requestListenHint(run.session));
    } else {
      if (shownId.current !== null) selectDemon(run.session, shownId.current);
      perform(requestDemonHint(run.session));
    }
    setMessage(null);
    refresh();
  };

  const clearInk = () => {
    if (!strokes) return;
    setClearToken((n) => n + 1);
    setMessage(null);
    worldRef.current?.clearAirInk();
  };

  /** Lanterns ask for the reading, so there only a word already lit can be heard again. */
  const listen = () => {
    if (!run) return;
    if (run.mode === "listen") {
      clock.current.speakIn = 0;
      sayPrompt(run.session);
    } else if (run.mode === "demons") {
      if (entry) speak(entry.char, entry.tone);
    } else if (lastLit.current) {
      speak(lastLit.current.word.hanzi, lastLit.current.tone);
    } else {
      toast(copy.replayFirst);
    }
  };

  const thunder = () => {
    if (run?.mode !== "demons" || run.session.finished) return;
    const missing = run.session.maxQi - run.session.qi;
    if (missing > 0) return toast(fill(copy.qiLow, { n: missing }));
    const outcome = castQiThunder(run.session);
    if (!outcome.thunderCast) return;
    perform(outcome);
    worldRef.current?.triggerQiThunder();
    refresh();
  };

  const lantern: LanternUnit | null = run?.mode === "lanterns" ? activeLantern(run.session) : null;
  const demon = run?.mode === "demons" ? targetDemon(run.session) : null;

  return {
    run, entry, demon, lantern, guide, ghost, message, feedback, clearToken, hinted,
    start, leave, resume, step, draw, answer, target, hint, clearInk, listen, thunder, followBrush,
  };
}

export type ActionControls = ReturnType<typeof useActionMode>;
