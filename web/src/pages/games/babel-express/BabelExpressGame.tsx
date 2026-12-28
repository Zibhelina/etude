// Babel Express (`/games/babel-express`): deduce a language from what passengers show, then announce trains in
// its real word order. Pure rules live in shift-gen.ts, lexicons in languages.ts, and the canvas in stage.ts.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { BookOpen, ChevronDown, Megaphone, Star, X } from "lucide-react";
import capsuleUrl from "@/assets/games/babel-express/capsule.webp";
import stampUrl from "@/assets/games/babel-express/stamp-vermilion.webp";
import engineUrl from "@/assets/games/babel-express/train-engine.webp";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { createDailyRng, createRandomSeed, getDailyChallengeInfo, mulberry32 } from "../shared/daily.ts";
import { GameHud, GameResultModal, GameStageShell } from "../shared/GameHud.tsx";
import { prefersReducedMotion } from "../shared/juice.ts";
import { loadGameProgress, recordGameRun } from "../shared/scores.ts";
import { gameAudio } from "../shared/sound.ts";
import { ART, CIPHER_GLYPHS, PLAIN_TINT, TINT, buildTrack, classOf, lexemeOf, wordForm } from "./languages.ts";
import {
  TrainDispatcher, advanceTrain, buildShift, compoundOf, crashTrain, currentTrain, erasePencil, gradeShift, judgeDispatch,
  manifestRows, pencilWord, routeTrain, stampTriplet, starBonus, startRun, toggleTray, trainClosed,
} from "./shift-gen.ts";
import { BabelStage, passengerAnchors, playFlaps, playStamp, tintOf } from "./stage.ts";
import {
  ACCENT_HEX, MAX_STARS, SLUG, TRACK_IDS, TRIPLET, copyText,
  type ArtId, type ConceptId, type CopyKey, type RunMode, type RunState, type Track, type TrackId, type Utterance, type WordForm,
} from "./types.ts";
import "./babel-express.css";

type Copy = (key: CopyKey, params?: Record<string, string | number>) => string;
interface Config { readonly trackId: TrackId; readonly mode: RunMode; readonly nonce: number; }
interface Caption { readonly text: string; readonly tone: "hint" | "good" | "bad"; }

const EMBLEM: Record<TrackId, string> = { japanese: "赤", spanish: "Ñ", mandarin: "中", german: "ß", roots: "Θ", cipher: "" };
const FLAP_POOL: Record<TrackId, string> = {
  japanese: "駅時刻表東西南北口番線上下発着行先特快", spanish: "ABCDEFGHILMNOPRSTUVZ",
  mandarin: "站台时刻东西南北发车到达特快普快入口出口", german: "ABCDEFGHIJKLMNOPRSTUVWZÄÖÜ",
  roots: "ABCDEGHIKLMNOPRSTUXY", cipher: "",
};
const LANG: Record<TrackId, string | undefined> = {
  japanese: "ja", spanish: "es", mandarin: "zh-Hans", german: "de", roots: undefined, cipher: undefined,
};
const vars = (v: Record<string, string | number>): CSSProperties => v as CSSProperties;
const isTrack = (v: unknown): v is TrackId => TRACK_IDS.some((id) => id === v);

function useCopy(): Copy {
  const { t } = useI18n();
  return useCallback((key, params) => copyText(t, key, params), [t]);
}

// ── Pictures and words ──────────────────────────────────────────────────────

function Art({ art, tint, label }: { art: ArtId; tint?: string; label?: string }) {
  const fill = tint ?? TINT[art] ?? PLAIN_TINT;
  return (
    <svg viewBox="-1 -1 26 26" className="bx-art" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {ART[art].map(([kind, d], i) => (
        <path key={i} d={d} fill={kind === "t" ? fill : kind === "w" ? "#fffaf0" : kind === "k" ? "#2c221b" : "none"} stroke={kind === "k" ? "none" : "#2c221b"} strokeWidth={1.4} strokeLinejoin="round" strokeLinecap="round" />
      ))}
    </svg>
  );
}

const pictureParts = (track: Track, scene: Utterance) => {
  const of = (cls: string): ConceptId[] => scene.concepts.filter((c) => classOf(track, c) === cls);
  return { modifiers: of("modifier"), thing: of("thing")[0], action: of("action")[0], negated: of("negation").length > 0 };
};

/** One announcement as a single drawing: what it is, what colour or kind, and what should happen to it. */
function Scene({ track, scene, copy, announce }: { track: Track; scene: Utterance; copy: Copy; announce?: boolean }) {
  const { modifiers, thing, action, negated } = pictureParts(track, scene);
  const painted = track.id !== "roots";
  const label = [...modifiers, thing, ...(negated ? (["not"] as const) : []), action].map((c) => copy(`concept.${c}`)).join(", ");
  return (
    <span className={cn("bx-scene", !painted && "is-roots", negated && "is-not")} role="img" aria-label={announce ? copy("gantry.request", { scene: label }) : label}>
      {!painted && <span className="bx-scene-mods">{modifiers.map((m) => <Art key={m} art={m} />)}</span>}
      {painted && modifiers[0] && <span className="bx-scene-swatch"><Art art={modifiers[0]} /></span>}
      <span className={cn("bx-scene-main", !negated && `is-${action}`)}><Art art={thing} tint={painted ? tintOf(thing, modifiers[0] ?? null) : undefined} /></span>
      <span className={cn("bx-scene-act", negated && "is-not")}>
        <Art art={action} />
        {negated && <span className="bx-scene-no" aria-hidden="true"><svg viewBox="0 0 12 12" className="bx-no-x"><path d="M3 3l6 6M9 3l-6 6" /></svg></span>}
      </span>
    </span>
  );
}

function Glyph({ index }: { index: number }) {
  return <svg viewBox="0 0 24 24" className="bx-glyph" aria-hidden="true"><path d={CIPHER_GLYPHS[index]} /></svg>;
}

function WordText({ form, lang }: { form: WordForm; lang?: string }) {
  return form.glyphs
    ? <span className="bx-text is-glyphs" style={vars({ "--len": form.glyphs.length })} role="img" aria-label={form.text}>{form.glyphs.map((g, i) => <Glyph key={i} index={g} />)}</span>
    : <span className="bx-text" style={vars({ "--len": [...form.text].length })} lang={lang}>{form.text}</span>;
}

/** What the player currently believes about a word: a printed subtitle, an amber pencil mark, or nothing. */
function Belief({ run, word, copy }: { run: RunState; word: ConceptId; copy: Copy }) {
  const guess = run.pencil[word];
  if (run.verified.includes(word)) return <span className="bx-belief is-verified">{copy(`concept.${word}`)}</span>;
  if (guess) return <span className="bx-belief is-pencil"><Art art={guess} label={copy(`concept.${guess}`)} /></span>;
  return <span className="bx-belief" aria-hidden="true" />;
}

// ── Solari board ────────────────────────────────────────────────────────────

const FLAP_TICKS = 16;
const cellsOf = (form: WordForm): readonly (string | number)[] => form.glyphs ?? [...form.text];

function useFlapTick(key: string): number {
  const [state, setState] = useState({ key: "", tick: 0 });
  useEffect(() => {
    if (prefersReducedMotion()) { setState({ key, tick: FLAP_TICKS }); return; }
    let tick = 0;
    setState({ key, tick });
    playFlaps();
    const id = window.setInterval(() => {
      tick += 1;
      setState({ key, tick });
      if (tick >= FLAP_TICKS) window.clearInterval(id);
    }, 48);
    return () => window.clearInterval(id);
  }, [key]);
  return state.key === key ? state.tick : 0;
}

function SolariBoard({ track, run, config, title, note, boss, selected, lineMenu, copy, onToggleLines, onPickTrack, onPickMode, onWord }: {
  track: Track; run: RunState; config: Config; title: string; note: string; boss: boolean; selected: ConceptId | null;
  lineMenu: boolean; copy: Copy; onToggleLines: () => void; onPickTrack: (id: TrackId) => void; onPickMode: (m: RunMode) => void;
  onWord: (word: ConceptId, row: number) => void;
}) {
  const train = currentTrain(run);
  const tick = useFlapTick(`${track.id}:${train.index}:${run.trains[0].request.concepts.join()}`);
  const rows = train.evidence.map((u) => u.concepts.map((c) => ({ concept: c, cells: cellsOf(wordForm(track, c, u)), form: wordForm(track, c, u) })));
  const widest = Math.max(...rows.map((r) => r.reduce((n, x) => n + x.cells.length, 0) + (r.length - 1) * 0.6));
  const pool = FLAP_POOL[track.id];
  return (
    <section className={cn("bx-board", `is-${track.id}`)} aria-label={copy("board.label")} style={vars({ "--cells": widest })} data-babel-board>
      <span className="bx-rod is-left" aria-hidden="true" /><span className="bx-rod is-right" aria-hidden="true" />
      <header className="bx-board-head">
        <button type="button" className={cn("bx-line-pill", `is-${track.id}`, lineMenu && "is-open")} onClick={onToggleLines} aria-label={copy("strip.label")} aria-haspopup="dialog" aria-expanded={lineMenu} data-babel-line-switcher>
          <span className="bx-line-pill-mark" aria-hidden="true">{EMBLEM[track.id] || <Glyph index={3} />}</span>
          <span className="bx-line-pill-name">{title}</span>
          <ChevronDown className="bx-line-pill-chev size-3.5" strokeWidth={2.2} aria-hidden="true" />
        </button>
        <span className={cn("bx-board-note", boss && "is-boss")}>
          <img src={engineUrl} alt="" className="bx-board-engine" draggable={false} aria-hidden="true" />
          {note}
        </span>
      </header>
      {lineMenu && (
        <div className="bx-line-pop" role="dialog" aria-label={copy("strip.label")} data-babel-line-menu>
          <div className="bx-line-pop-list">
            {TRACK_IDS.map((id) => (
              <button key={id} type="button" className={cn("bx-line", `is-${id}`)} aria-pressed={id === config.trackId} onClick={() => onPickTrack(id)} data-babel-track={id}>
                <span className="bx-line-mark" aria-hidden="true">{EMBLEM[id] || <Glyph index={3} />}</span>
                <span><b>{copy(`track.${id}`)}</b><small>{copy(`track.${id}.line`)}</small></span>
              </button>
            ))}
          </div>
          <span className="bx-modes" role="group">
            {(["daily", "endless"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={config.mode === m} onClick={() => onPickMode(m)} data-babel-mode={m}>{copy(m === "daily" ? "mode.shift" : "mode.endless")}</button>
            ))}
          </span>
        </div>
      )}
      {rows.map((words, row) => {
        let at = row * 2;
        return (
          <div key={row} className="bx-row">
            <span className={cn("bx-tag", `is-p${row}`)} aria-hidden="true">{row + 1}</span>
            <span className="bx-row-scene"><Scene track={track} scene={train.evidence[row]} copy={copy} /></span>
            <div className="bx-words">
              {words.map(({ concept, cells, form }) => (
                <button key={concept} type="button" className={cn("bx-word", selected === concept && "is-selected")} onClick={() => onWord(concept, row)} aria-label={copy("board.word", { word: form.text })} data-babel-word={form.text}>
                  <span className="bx-cells" lang={LANG[track.id]} aria-hidden="true">
                    {cells.map((cell, i) => {
                      at += 1;
                      const spinning = tick < Math.min(FLAP_TICKS, 4 + at * 0.6);
                      const noise = (tick * 7 + at * 13 + row * 5) % (typeof cell === "number" ? CIPHER_GLYPHS.length : pool.length);
                      return (
                        <span key={i} className={cn("bx-cell", spinning && "is-spinning")}>
                          {typeof cell === "number" ? <Glyph index={spinning ? noise : cell} /> : spinning ? pool[noise] : cell}
                        </span>
                      );
                    })}
                  </span>
                  <Belief run={run} word={concept} copy={copy} />
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

// ── Field notebook ──────────────────────────────────────────────────────────

type StampBeat = "drop" | "verified" | "rejected" | null;

function Notebook({ track, run, selected, beat, copy, onSelect, onGuess, onTray, onStamp, onClose }: {
  track: Track; run: RunState; selected: ConceptId | null; beat: StampBeat; copy: Copy;
  onSelect: (w: ConceptId) => void; onGuess: (g: ConceptId) => void; onTray: (w: ConceptId) => void; onStamp: () => void; onClose: () => void;
}) {
  const heard = useMemo(() => [...new Set(run.sightings.flatMap((s) => s.concepts))], [run.sightings]);
  const pictures = track.lexemes.map((l) => l.concept).filter((c) => heard.includes(c) && !run.verified.includes(c));
  const words = [...heard.filter((c) => !run.verified.includes(c)), ...run.verified];
  const seen = selected ? run.sightings.filter((s) => s.concepts.includes(selected)).slice(-6) : [];
  const cue = selected ? lexemeOf(track, selected).cue : undefined;
  const locked = !selected || run.verified.includes(selected);
  return (
    <section className="bx-notebook" role="dialog" aria-label={copy("notebook")} data-babel-notebook>
      <button type="button" className="bx-notebook-close" onClick={onClose} aria-label={copy("notebook.close")} title={copy("notebook.close")}><X className="size-4" strokeWidth={2} aria-hidden="true" /></button>
      <div className="bx-page is-words">
        <h3>{copy("notebook.words")}</h3>
        <div className="bx-wordlist">
          {words.map((c) => (
            <button key={c} type="button" className={cn("bx-entry", selected === c && "is-selected", run.verified.includes(c) && "is-verified")} aria-pressed={selected === c} onClick={() => onSelect(c)} data-babel-entry={lexemeOf(track, c).base.text}>
              <WordText form={lexemeOf(track, c).base} lang={LANG[track.id]} />
              <Belief run={run} word={c} copy={copy} />
            </button>
          ))}
        </div>
      </div>
      <div className="bx-page is-study">
        <h3>{selected ? <>{copy("notebook.seen")} <b><WordText form={lexemeOf(track, selected).base} lang={LANG[track.id]} /></b></> : copy("notebook.pick")}</h3>
        <div className="bx-seen">
          {seen.map((s, i) => <span key={i} className="bx-photo"><Scene track={track} scene={s} copy={copy} /></span>)}
          {cue && <span className="bx-photo is-cue" lang={LANG[track.id]}>{cue.part}<Art art={cue.art} /></span>}
        </div>
        <h3>{copy("notebook.pictures")}</h3>
        <div className="bx-palette">
          {pictures.map((c) => (
            <button key={c} type="button" className={cn("bx-pick", selected && run.pencil[selected] === c && "is-on", Object.values(run.pencil).includes(c) && "is-used")} disabled={locked} onClick={() => onGuess(c)} aria-label={copy(`concept.${c}`)} data-babel-pick={c}><Art art={c} /></button>
          ))}
        </div>
      </div>
      <div className={cn("bx-page is-stamp", beat && `is-${beat}`)}>
        <h3>{copy("notebook.tray")}</h3>
        <div className="bx-tray">
          {Array.from({ length: TRIPLET }, (_, i) => run.tray[i]).map((word, i) => word ? (
            <button key={word} type="button" className="bx-traycard" onClick={() => onTray(word)}>
              <WordText form={lexemeOf(track, word).base} lang={LANG[track.id]} /><Belief run={run} word={word} copy={copy} />
            </button>
          ) : <span key={`empty-${i}`} className="bx-traycard is-empty" aria-hidden="true">{i + 1}</span>)}
          {beat && <img src={stampUrl} alt="" className="bx-slam" draggable={false} />}
          {beat === "verified" && <span className="bx-ink" aria-hidden="true" />}
        </div>
        <button type="button" className="bx-stamp" disabled={run.tray.length < TRIPLET || beat !== null} onClick={onStamp} data-babel-stamp>
          <img src={stampUrl} alt="" draggable={false} /><span>{copy("stamp")}</span>
        </button>
      </div>
    </section>
  );
}

// ── One shift ───────────────────────────────────────────────────────────────

type Phase = "play" | "moving" | "reveal" | "done";
interface Drag { readonly word: ConceptId; readonly from: number | null; readonly startX: number; readonly startY: number; readonly x: number; readonly y: number; readonly live: boolean; }

function Shift({ config, onConfig, onRestart }: { config: Config; onConfig: (patch: Partial<Config>) => void; onRestart: () => void }) {
  const copy = useCopy();
  const { fmtNumber } = useI18n();
  const daily = useMemo(() => getDailyChallengeInfo(SLUG), []);
  const session = useMemo(() => {
    const endless = config.mode === "endless";
    const seed = endless ? createRandomSeed() : daily.seed;
    const track = buildTrack(config.trackId, endless ? mulberry32(seed) : createDailyRng(SLUG, daily.dateIso));
    if (!endless) return { track, supply: undefined, first: startRun("daily", buildShift(track, seed)) };
    const dispatcher = new TrainDispatcher(track, "endless", seed);
    return { track, supply: () => dispatcher.next(), first: startRun("endless", [dispatcher.next()]) };
  }, [config, daily]);
  const { track, supply } = session;

  const [run, setRun] = useState(session.first);
  const train = currentTrain(run);
  const slots = train.request.concepts.length;
  const [placed, setPlaced] = useState<readonly (ConceptId | null)[]>(() => Array<ConceptId | null>(slots).fill(null));
  const [phase, setPhase] = useState<Phase>("play");
  const [touched, setTouched] = useState(false);
  const [notebook, setNotebook] = useState(false);
  const [lineMenu, setLineMenu] = useState(false);
  const [selected, setSelected] = useState<ConceptId | null>(null);
  const [beat, setBeat] = useState<StampBeat>(null);
  const [caption, setCaption] = useState<Caption>(() => ({ text: copy("hint.order"), tone: "hint" }));
  const [gain, setGain] = useState<{ points: number; id: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [compact, setCompact] = useState(false);
  const [newBest, setNewBest] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<BabelStage | null>(null);
  const overheadRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const leftRef = useRef(train.seconds);
  const timers = useRef<number[]>([]);
  const suppressClick = useRef(false);
  const startedAt = useRef(Date.now());
  const latest = useRef({ run, placed, phase, notebook, lineMenu });
  latest.current = { run, placed, phase, notebook, lineMenu };

  const later = useCallback((ms: number, fn: () => void) => { timers.current.push(window.setTimeout(fn, ms)); }, []);
  useEffect(() => () => { for (const id of timers.current) window.clearTimeout(id); timers.current = []; }, []);

  useEffect(() => {
    const canvas = canvasRef.current, host = canvas?.parentElement;
    if (!canvas || !host) return;
    const stage = new BabelStage(canvas);
    stageRef.current = stage;
    const measure = () => {
      const { width, height } = host.getBoundingClientRect();
      if (width < 2 || height < 2) return;
      stage.resize(width, height);
      setSize({ w: width, h: height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    gameAudio.startAmbient("station");
    return () => { observer.disconnect(); stage.dispose(); stageRef.current = null; gameAudio.stopAmbient(); };
  }, []);

  useEffect(() => {
    const scenes = train.evidence.map((u) => {
      const { modifiers, thing } = pictureParts(track, u);
      return { art: thing, tint: tintOf(thing, track.id === "roots" ? null : modifiers[0] ?? null) };
    });
    const { modifiers, thing } = pictureParts(track, train.request);
    stageRef.current?.setScenes(scenes, track.id === "roots" ? TINT[modifiers[0]] ?? PLAIN_TINT : tintOf(thing, modifiers[0] ?? null));
    leftRef.current = train.seconds;
  }, [train, track]);

  const say = useCallback((text: string, tone: Caption["tone"]) => setCaption({ text, tone }), []);

  const finish = useCallback((final: RunState) => {
    const score = final.score + starBonus(final);
    const done = { ...final, score };
    const previous = loadGameProgress(SLUG).bestScore;
    recordGameRun(SLUG, {
      score, streak: final.bestCombo, mode: config.mode, grade: gradeShift(done), moves: final.results.length,
      durationMs: Date.now() - startedAt.current, dateIso: daily.dateIso, metaPatch: { track: config.trackId },
    });
    setNewBest(score > previous && score > 0);
    setRun(done);
    setNotebook(false);
    setLineMenu(false);
    setPhase("done");
    gameAudio.playFanfare(score > previous ? "highscore" : config.mode === "daily" ? "daily" : "win");
  }, [config, daily.dateIso]);

  /** Rolls on to the next train, or closes the shift. Reads live state so notebook work done meanwhile is kept. */
  const rollOn = useCallback(() => {
    const now = latest.current.run;
    if (now.over) { finish(now); return; }
    const next = advanceTrain(now, supply);
    setRun(next);
    setPlaced(Array<ConceptId | null>(currentTrain(next).request.concepts.length).fill(null));
    setPhase("play");
    if (currentTrain(next).boss) { say(copy("hud.boss"), "bad"); gameAudio.playImpact(0.9, "metal"); }
    else say(next.verified.length === 0 && next.index < 4 ? copy("hint.notebook") : copy("hint.first"), "hint");
  }, [copy, finish, say, supply]);

  const fail = useCallback((reason: CopyKey) => {
    latest.current.phase = "moving"; // Closes the gate at once, before the next render.
    const next = crashTrain(latest.current.run);
    setRun(next);
    setPhase("moving");
    say(copy(reason), "bad");
    stageRef.current?.crash();
    haptic("error");
    later(2750, () => {
      if (!trainClosed(next)) {
        setPlaced((p) => p.map(() => null));
        leftRef.current = train.seconds === 0 ? 0 : Math.max(35, leftRef.current);
        setPhase("play");
        return;
      }
      setPlaced(train.request.concepts);
      setPhase("reveal");
      say(copy("result.lost"), "bad");
      later(3200, rollOn);
    });
  }, [copy, later, rollOn, say, train]);

  const dispatch = useCallback(() => {
    const { run: now, placed: tiles, phase: at } = latest.current;
    const line = tiles.filter((c): c is ConceptId => c !== null);
    if (at !== "play" || line.length !== train.request.concepts.length) return;
    gameAudio.playImpact(0.8, "metal");
    haptic("rigid");
    const verdict = judgeDispatch(track, train.request, line);
    if (verdict !== "ok") { fail(verdict === "syntax" ? "result.syntax" : "result.meaning"); return; }
    latest.current.phase = "moving";
    const { run: next, points } = routeTrain(now, train.seconds ? leftRef.current / train.seconds : 1);
    setRun(next);
    setPhase("moving");
    setGain({ points, id: Date.now() });
    const spoken = train.request.concepts.map((c) => wordForm(track, c, train.request).reading).filter(Boolean).join(" ");
    say(compoundOf(track, train.request) ?? (spoken || copy("result.clean")), "good");
    stageRef.current?.pass();
    haptic("success");
    for (let i = 0; i <= Math.min(4, next.combo); i++) later(420 + i * 85, () => gameAudio.playComboStep(next.combo + i));
    later(2300, rollOn);
  }, [copy, fail, later, rollOn, say, track, train]);

  // Departure clock: the approaching locomotive, the brass dial, and the deadline are one number.
  useEffect(() => {
    let last = performance.now(), spoken = -1;
    const id = window.setInterval(() => {
      const now = performance.now(), dt = Math.min(0.5, (now - last) / 1000);
      last = now;
      const state = latest.current;
      if (train.seconds === 0) { stageRef.current?.setApproach(0.45); return; }
      if (state.phase === "play" && !state.notebook && !state.lineMenu && !document.hidden) {
        leftRef.current = Math.max(0, leftRef.current - dt);
        const whole = Math.ceil(leftRef.current);
        if (whole <= 5 && whole !== spoken && whole > 0) { spoken = whole; gameAudio.playUiTick("brass"); }
        if (leftRef.current <= 0) fail("result.late");
      }
      const fraction = leftRef.current / train.seconds;
      stageRef.current?.setApproach(1 - fraction);
      const dial = clockRef.current;
      if (dial) { dial.style.setProperty("--left", String(fraction)); dial.dataset.low = String(fraction < 0.2); dial.textContent = String(Math.ceil(leftRef.current)); }
    }, 100);
    return () => window.clearInterval(id);
  }, [fail, train]);

  const touch = useCallback(() => {
    if (!touched) { setTouched(true); say(copy("hint.first"), "hint"); }
  }, [copy, say, touched]);

  const place = useCallback((word: ConceptId, slot?: number) => {
    if (latest.current.phase !== "play") return;
    touch();
    const before = latest.current.placed, from = before.indexOf(word);
    const next = before.map((c) => (c === word ? null : c));
    const at = slot ?? next.indexOf(null);
    if (at < 0 || at >= next.length) return;
    if (from >= 0) next[from] = before[at] === word ? null : before[at]; // Dropping on a filled slot swaps the two.
    next[at] = word;
    latest.current.placed = next;
    setPlaced(next);
    gameAudio.playImpact(0.35, "metal");
    haptic("selection");
  }, [touch]);

  const lift = useCallback((slot: number) => {
    if (latest.current.phase !== "play" || !latest.current.placed[slot]) return;
    const next = latest.current.placed.map((c, i) => (i === slot ? null : c));
    latest.current.placed = next;
    setPlaced(next);
    gameAudio.playUiTick("card");
  }, []);

  const openNotebook = useCallback((word?: ConceptId) => {
    if (latest.current.phase === "done") return;
    touch();
    if (word) setSelected(word);
    setLineMenu(false);
    setNotebook(true);
    gameAudio.playUiTick("card");
  }, [touch]);

  const toggleLineMenu = useCallback(() => {
    if (latest.current.phase === "done") return;
    gameAudio.playUiTick("tap");
    setNotebook(false);
    setLineMenu((open) => !open);
  }, []);

  useEffect(() => {
    if (!lineMenu) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (!target?.closest("[data-babel-line-menu], [data-babel-line-switcher]")) setLineMenu(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [lineMenu]);

  const stamp = () => {
    if (beat || run.tray.length < TRIPLET) return;
    setBeat("drop");
    later(prefersReducedMotion() ? 60 : 250, () => {
      if (latest.current.phase === "done") return;
      playStamp();
      haptic("heavy");
      const { run: next, verdict } = stampTriplet(latest.current.run);
      setRun(next);
      setBeat(verdict === "verified" ? "verified" : "rejected");
      if (verdict === "verified") {
        say(copy("stamp.verified"), "good");
        setSelected(null);
        for (let i = 0; i < 5; i++) later(90 + i * 80, () => gameAudio.playComboStep(next.triplets * 2 + i, "lydian"));
      } else {
        say(copy("stamp.rejected"), "bad");
        later(110, () => gameAudio.playError());
      }
      later(verdict === "verified" ? 1000 : 620, () => setBeat(null));
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || latest.current.phase === "done") return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (target?.closest("input, textarea, [role='dialog']:not([data-babel-notebook]):not([data-babel-line-menu])")) return;
      const digit = Number(e.key);
      if (e.key === "Escape" && latest.current.lineMenu) setLineMenu(false);
      else if (e.key === "Escape" && latest.current.notebook) setNotebook(false);
      else if (latest.current.lineMenu) return;
      else if (e.key === "n" || e.key === "N") { if (latest.current.notebook) setNotebook(false); else openNotebook(); }
      else if (latest.current.notebook) return;
      else if (digit >= 1 && digit <= train.bank.length) place(train.bank[digit - 1]);
      else if (e.key === "Backspace") lift(latest.current.placed.findLastIndex((c) => c !== null));
      else if (e.key === "Enter" && !target?.closest("button")) dispatch();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dispatch, lift, openNotebook, place, train]);

  const dragProps = (word: ConceptId, from: number | null) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      suppressClick.current = false;
      if (phase !== "play" || e.button !== 0) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDrag({ word, from, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, live: false });
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const { clientX: x, clientY: y } = e;
      setDrag((d) => (d ? { ...d, x, y, live: d.live || Math.hypot(x - d.startX, y - d.startY) > 7 } : d));
    },
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      setDrag(null);
      if (!drag?.live) return;
      suppressClick.current = true;
      const slot = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-babel-slot]");
      if (slot) place(word, Number(slot.dataset.babelSlot));
      else if (from !== null) lift(from);
    },
    onPointerCancel: () => setDrag(null),
  });
  const unlessDragged = (fn: () => void) => () => { if (suppressClick.current) suppressClick.current = false; else fn(); };

  const anchors = size.w > 0 ? passengerAnchors(size.w, size.h) : [];
  // Bubbles and their top-left number badges need >= 14px clear air under the gantry; otherwise print them on the board.
  useLayoutEffect(() => {
    const overhead = overheadRef.current;
    if (!overhead || size.h === 0) return;
    const clearance = size.w <= 640 ? 84 : 98;
    setCompact(passengerAnchors(size.w, size.h)[0].top - clearance < overhead.offsetTop + overhead.offsetHeight);
  }, [size, track, train]);
  const full = placed.every((c) => c !== null);
  const face = (word: ConceptId) => <><WordText form={wordForm(track, word, train.request)} lang={LANG[track.id]} /><Belief run={run} word={word} copy={copy} /></>;
  const lineName = copy(`track.${track.id}.line`), grade = gradeShift(run);
  const routed = run.results.filter((r) => r !== "lost").length;
  const stats = [
    { label: copy("stat.routed"), value: config.mode === "daily" ? `${fmtNumber(routed)}/${fmtNumber(run.trains.length)}` : fmtNumber(routed) },
    { label: copy("stat.triplets"), value: fmtNumber(run.triplets) },
    { label: copy("stat.crashes"), value: fmtNumber(run.crashes) },
  ];
  const endTitle = copy(config.mode === "daily" ? "end.title" : "end.endless");

  return (
    <GameStageShell gameSlug={SLUG} className="bx-shell">
      <GameHud
        mode={config.mode} dayNumber={daily.dayNumber} onRestart={onRestart} confirmRestart={run.index > 1 && phase !== "done"} showAmbientToggle
        howToPlay={[copy("how.1"), copy("how.2"), copy("how.3")]} controlsHint={copy("how.keys")}
      >
        <span className="bx-stars" role="img" aria-label={`${copy("hud.stars")}: ${run.stars}`}>
          {Array.from({ length: MAX_STARS }, (_, i) => <Star key={i} className={cn("size-4", i < run.stars && "is-on")} strokeWidth={1.8} />)}
        </span>
        <strong className="bx-score" aria-label={copy("hud.score")} data-babel-score>{fmtNumber(run.score)}</strong>
        {run.combo > 1 && <span key={run.combo} className="bx-combo">{copy("hud.combo", { n: run.combo })}</span>}
      </GameHud>

      <div className={cn("bx-stage", compact && "is-compact")} data-babel-phase={phase}>
        <canvas ref={canvasRef} className="bx-canvas" aria-hidden="true" />
        <div ref={overheadRef} className="bx-overhead">
          <SolariBoard
            track={track} run={run} config={config} title={lineName} boss={train.boss} selected={selected} lineMenu={lineMenu} copy={copy}
            note={train.boss ? copy("hud.boss") : config.mode === "daily" ? copy("hud.train", { n: train.index + 1, total: run.trains.length }) : copy("hud.trainEndless", { n: train.index + 1 })}
            onToggleLines={toggleLineMenu}
            onPickTrack={(id) => { gameAudio.playUiTick("brass"); setLineMenu(false); onConfig({ trackId: id }); }}
            onPickMode={(m) => { gameAudio.playUiTick("toggle"); setLineMenu(false); onConfig({ mode: m }); }}
            onWord={(word, row) => { stageRef.current?.poke(row); openNotebook(word); }}
          />
          <section className={cn("bx-gantry", phase !== "play" && `is-${caption.tone}`)} aria-label={copy("gantry.label")}>
            <span key={train.index} className={cn("bx-request", pictureParts(track, train.request).negated && "is-not")} data-babel-request><Scene track={track} scene={train.request} copy={copy} announce /><i className="bx-call" aria-hidden="true"><Megaphone className="size-3.5" strokeWidth={2} /></i></span>
            <div className="bx-slots" data-count={slots}>
              {placed.map((word, i) => word ? (
                <button key={i} type="button" className={cn("bx-tile is-placed", drag?.live && drag.word === word && "is-lifted")} data-babel-slot={i} aria-label={copy("gantry.slot", { n: i + 1 })} onClick={unlessDragged(() => lift(i))} {...dragProps(word, i)}>{face(word)}</button>
              ) : <span key={i} className={cn("bx-slot", drag?.live && "is-open")} data-babel-slot={i}>{i + 1}</span>)}
            </div>
            {train.seconds > 0 ? <span ref={clockRef} className="bx-clock" role="timer">{train.seconds}</span> : <span className="bx-clock is-idle" aria-hidden="true" />}
            {gain && <span key={gain.id} className="bx-gain" aria-hidden="true">+{fmtNumber(gain.points)}</span>}
          </section>
        </div>

        {phase === "play" && !compact && anchors.map((a, i) => (
          <button key={`${train.index}-${i}`} type="button" className="bx-bubble" style={vars({ left: `${a.x}px`, bottom: `${size.h - a.top + 4}px`, "--i": i })} onClick={() => stageRef.current?.poke(i)}>
            <span className={cn("bx-tag", `is-p${i}`)} aria-hidden="true">{i + 1}</span>
            <Scene track={track} scene={train.evidence[i]} copy={copy} />
          </button>
        ))}

        {!touched && run.index === 0 && !lineMenu && (
          <nav className="bx-lines" aria-label={copy("strip.label")}>
            {TRACK_IDS.map((id) => (
              <button key={id} type="button" className={cn("bx-line", `is-${id}`)} aria-pressed={id === config.trackId} onClick={() => { gameAudio.playUiTick("brass"); onConfig({ trackId: id }); }} data-babel-track={id}>
                <span className="bx-line-mark" aria-hidden="true">{EMBLEM[id] || <Glyph index={3} />}</span>
                <span><b>{copy(`track.${id}`)}</b><small>{copy(`track.${id}.line`)}</small></span>
              </button>
            ))}
            <span className="bx-modes" role="group">
              {(["daily", "endless"] as const).map((m) => <button key={m} type="button" aria-pressed={config.mode === m} onClick={() => { gameAudio.playUiTick("toggle"); onConfig({ mode: m }); }} data-babel-mode={m}>{copy(m === "daily" ? "mode.shift" : "mode.endless")}</button>)}
            </span>
          </nav>
        )}
      </div>

      <footer className="bx-desk">
        <p className={cn("bx-caption", `is-${caption.tone}`)} role="status">{caption.text}</p>
        <button type="button" className={cn("bx-book", run.verified.length === 0 && run.index > 0 && "is-nudging")} onClick={() => openNotebook()} aria-expanded={notebook} data-babel-book>
          <BookOpen className="size-5" strokeWidth={1.8} /><span>{copy("notebook")}</span>
        </button>
        <div className="bx-bank" role="group" aria-label={copy("tray.label")} data-count={train.bank.length}>
          {train.bank.map((word, i) => (
            <button key={`${train.index}-${word}`} type="button" className={cn("bx-tile", placed.includes(word) && "is-used", drag?.live && drag.word === word && "is-lifted")} style={vars({ "--i": i })} disabled={phase !== "play" || placed.includes(word)} onClick={unlessDragged(() => place(word))} data-babel-tile={wordForm(track, word, train.request).text} {...dragProps(word, null)}>{face(word)}</button>
          ))}
        </div>
        <button type="button" className={cn("bx-lever", phase === "moving" && "is-pulled")} disabled={!full || phase !== "play"} onClick={dispatch} data-babel-dispatch>
          <span className="bx-lever-arm" aria-hidden="true"><i /></span><span>{copy("lever")}</span>
        </button>
      </footer>

      {notebook && (
        <Notebook
          track={track} run={run} selected={selected} beat={beat} copy={copy} onClose={() => { setNotebook(false); setSelected(null); }}
          onSelect={(word) => { setSelected(word); gameAudio.playUiTick("tap"); if (run.pencil[word] && !run.tray.includes(word)) setRun(toggleTray(run, word)); }}
          onGuess={(guess) => {
            if (!selected || beat) return;
            gameAudio.playUiTick("card");
            setRun(run.pencil[selected] === guess ? erasePencil(run, selected) : pencilWord(run, selected, guess));
          }}
          onTray={(word) => { if (!beat) { setRun(toggleTray(run, word)); setSelected(word); } }} onStamp={stamp}
        />
      )}
      {drag?.live && <span className="bx-tile bx-ghost" style={vars({ left: `${drag.x}px`, top: `${drag.y}px` })} aria-hidden="true">{face(drag.word)}</span>}

      <GameResultModal
        open={phase === "done"} title={endTitle} subtitle={copy("end.sub", { track: copy(`track.${track.id}`), line: lineName })}
        scoreLabel={copy("hud.score")} scoreText={fmtNumber(run.score)} grade={grade} isNewBest={newBest} onPlayAgain={onRestart}
        stats={stats}
        sharePayload={{
          slug: SLUG, title: copy("title"), mode: config.mode, dayNumber: daily.dayNumber, dateIso: daily.dateIso, primaryScoreLabel: copy("hud.score"),
          primaryScoreText: fmtNumber(run.score), grade, stats, matrixRows: manifestRows(run), accentHex: ACCENT_HEX, capsuleUrl, footerTag: lineName,
        }}
      />
    </GameStageShell>
  );
}

export function BabelExpressGame({ initialMode = "daily" }: { initialMode?: RunMode }) {
  const [config, setConfig] = useState<Config>(() => {
    const saved = loadGameProgress(SLUG).meta?.track;
    return { trackId: isTrack(saved) ? saved : "japanese", mode: initialMode, nonce: 0 };
  });
  return (
    <Shift
      key={`${config.trackId}:${config.mode}:${config.nonce}`} config={config}
      onConfig={(patch) => setConfig((c) => ({ ...c, ...patch }))} onRestart={() => setConfig((c) => ({ ...c, nonce: c.nonce + 1 }))}
    />
  );
}
