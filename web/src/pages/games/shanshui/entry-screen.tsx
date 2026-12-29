// The frameless title, pause and chapter selection layer of Shanshui, set over the living valley.

import { useEffect, useRef, useState } from "react";
import { BookOpen, ChevronDown, RotateCcw, Star } from "lucide-react";
import { navigate } from "@/lib/router";
import { DAILY_HANZI, MODE_HANZI, fill, gloss, type Copy } from "./copy";
import { PathStrip, TierBar } from "./daily-path";
import type { DailyView } from "./daily-progress";
import { CHAPTERS, CURRICULUM, chapterById, entriesForChapter } from "./engine";
import type { GameMode } from "./modes";
import type { DifficultyTier } from "./srs";
import type { AwakeningKey, ChapterId, Selection, ShanshuiProgress } from "./types";

const SELECTIONS: readonly Selection[] = [...CHAPTERS.map((c) => c.id), "free"];

/** What the menu offers: the guided daily path, or any mode by itself. */
export type Choice = GameMode | "daily";

const MODES: readonly GameMode[] = ["journey", "demons", "listen", "lanterns"];

/** "free" is the open valley in Journey and the whole curriculum in the action modes. */
export function selectionName(which: Selection, copy: Copy, mode: GameMode = "journey"): string {
  if (which !== "free") return gloss(chapterById(which), copy);
  return mode === "journey" ? copy.free : copy.all;
}

export function ModeBar({ copy, mode, onMode, onDaily }: {
  copy: Copy;
  mode: Choice;
  onMode: (mode: GameMode) => void;
  /** Offers the daily path as well. */
  onDaily?: () => void;
}) {
  return (
    <div className="shanshui-modes" role="group" aria-label={copy.mode} data-testid="shanshui-modes">
      {onDaily && (
        <button type="button" className="is-daily" data-mode-pick="daily" aria-pressed={mode === "daily"} onClick={onDaily}>
          <span lang="zh-CN" aria-hidden>{DAILY_HANZI}</span>
          {copy.daily}
        </button>
      )}
      {MODES.map((id) => (
        <button key={id} type="button" data-mode-pick={id} aria-pressed={mode === id} onClick={() => onMode(id)}>
          <span lang="zh-CN" aria-hidden>{MODE_HANZI[id]}</span>
          {copy.modes[id].name}
        </button>
      ))}
    </div>
  );
}

export function Stars({ count, label, size = 14 }: { count: number; label: string; size?: number }) {
  return (
    <span className="shanshui-stars" role="img" aria-label={label}>
      {[1, 2, 3].map((k) => (
        <Star key={k} size={size} className={k <= count ? "on" : undefined} aria-hidden />
      ))}
    </span>
  );
}

interface EntryScreenProps {
  copy: Copy;
  choice: Choice;
  daily: DailyView;
  /** The tier "Auto" stands for in the chosen mode. */
  recommended: DifficultyTier;
  paused: boolean;
  /** The session in progress can be resumed as long as its chapter is still the chosen one. */
  resumable: boolean;
  coarse: boolean;
  picking: boolean;
  selected: Selection;
  progress: ShanshuiProgress;
  onChoice: (choice: Choice) => void;
  onTier: (tier: DifficultyTier | undefined) => void;
  onPicking: (open: boolean) => void;
  onSelect: (which: Selection) => void;
  onSpeech: () => void;
  onLexicon: () => void;
  onReset?: () => void;
  onPlay: () => void;
}

export function EntryScreen({
  copy, choice, daily, recommended, paused, resumable, coarse, picking, selected, progress,
  onChoice, onTier, onPicking, onSelect, onSpeech, onLexicon, onReset, onPlay,
}: EntryScreenProps) {
  const playRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);
  const [armReset, setArmReset] = useState(false);

  useEffect(() => setArmReset(false), [choice, onReset]);

  useEffect(() => {
    if (!picking) return;
    pickerRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
    const outside = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || pickerRef.current?.contains(e.target) || toggleRef.current?.contains(e.target)) return;
      onPicking(false);
    };
    // Capture, so Escape closes the list before the game reads it as resume.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onPicking(false);
      toggleRef.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("keydown", key, true);
    };
  }, [onPicking, picking]);

  const masteredIn = (which: Selection) =>
    (which === "free" ? CURRICULUM : entriesForChapter(which)).filter((e) => (progress.mastery[e.id]?.mastered ?? 0) > 0).length;

  const guided = choice === "daily";
  const mode: GameMode = guided ? "journey" : choice;
  const dailyLabel = daily.complete ? copy.bonus : daily.started ? copy.continueDaily : copy.startDaily;
  const keys = mode === "journey" ? copy.keys : copy.modeKeys[mode];
  const touch = mode === "lanterns" ? copy.touchRead : copy.touch;

  return (
    <div className="s3d-overlay-center shanshui-overlay">
      <section className="shanshui-entry" aria-label="Shanshui" data-picking={picking}>
        <div className="shanshui-heading">
          <span className="shanshui-seal" lang="zh-CN" aria-hidden>
            山水
          </span>
          <h1 className="shanshui-title">{paused ? copy.paused : "Shanshui"}</h1>
        </div>
        {!guided && <p className="shanshui-lead">{copy.modes[mode].lead}</p>}
        <ModeBar copy={copy} mode={choice} onMode={onChoice} onDaily={() => onChoice("daily")} />
        {guided && <PathStrip copy={copy} stops={daily.stops} complete={daily.complete} streak={daily.streak} />}
        <TierBar copy={copy} chosen={progress.difficulty} recommended={recommended} onTier={onTier} />
        <div className="shanshui-actions">
          {picking && (
            <div ref={pickerRef} id="shanshui-chapters" className="shanshui-picker" role="group" aria-label={copy.chapters}>
              <ul>
                {SELECTIONS.map((id) => {
                  const total = id === "free" ? CURRICULUM.length : entriesForChapter(id).length;
                  const done = masteredIn(id);
                  const stars = id === "free" ? 0 : progress.stars[id] ?? 0;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="shanshui-chapter"
                        aria-pressed={selected === id}
                        onClick={() => {
                          onSelect(id);
                          onPicking(false);
                          playRef.current?.focus();
                        }}
                      >
                        <span className="shanshui-hanzi" lang="zh-CN">
                          {id !== "free" ? chapterById(id).hanziTitle : mode === "journey" ? "自在" : "全部"}
                        </span>
                        <span className="shanshui-chapter-name">
                          {selectionName(id, copy, mode)}
                          {id === "free" && <small>{mode === "journey" ? copy.freeHint : copy.allHint}</small>}
                        </span>
                        <span className="shanshui-num" aria-label={fill(copy.mastered, { n: done, total })}>
                          {done}/{total}
                        </span>
                        {id === "free" ? <span /> : <Stars count={stars} label={fill(copy.starsLabel, { n: stars })} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="shanshui-switch" role="switch" aria-checked={progress.speechEnabled} onClick={onSpeech}>
                <span>{copy.speech}</span>
                <i aria-hidden />
              </button>
            </div>
          )}
          <button ref={playRef} type="button" className="s3d-btn-primary shanshui-primary" data-testid="shanshui-play" onClick={onPlay}>
            {resumable ? copy.resume : guided ? dailyLabel : copy.begin}
          </button>
          {!guided && (
            <button
              ref={toggleRef}
              type="button"
              className="s3d-btn-ghost shanshui-ghost"
              aria-expanded={picking}
              aria-controls="shanshui-chapters"
              onClick={() => onPicking(!picking)}
            >
              {copy.chapters}
              <span className="shanshui-chosen">{selectionName(selected, copy, mode)}</span>
              <ChevronDown size={15} aria-hidden />
            </button>
          )}
          <button type="button" className="s3d-btn-ghost shanshui-ghost shanshui-quiet" onClick={onLexicon}>
            <BookOpen size={16} aria-hidden />
            {copy.lexicon}
            <span lang="zh-CN" className="shanshui-chosen" aria-hidden>
              墨典
            </span>
          </button>
          {onReset && (
            <button
              type="button"
              className="s3d-btn-ghost shanshui-ghost shanshui-quiet"
              data-testid="shanshui-reset"
              onClick={() => {
                if (!armReset) return setArmReset(true);
                setArmReset(false);
                onReset();
              }}
            >
              <RotateCcw size={15} aria-hidden />
              {armReset ? copy.resetConfirm : copy.reset}
            </button>
          )}
        </div>
        {!guided && <p className="shanshui-keys">{coarse ? touch : keys}</p>}
      </section>
    </div>
  );
}

/** Shown when the browser cannot draw the valley at all. */
export function Unsupported({ copy }: { copy: Copy }) {
  return (
    <div className="s3d-stage shanshui-stage" data-testid="shanshui">
      <div className="s3d-overlay-center shanshui-overlay">
        <div className="shanshui-entry">
          <h1 className="shanshui-title">Shanshui</h1>
          <p className="shanshui-lead">{copy.unsupported}</p>
          <button type="button" className="s3d-btn-primary shanshui-primary" onClick={() => navigate("/games")}>
            {copy.back}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface Result {
  chapter: ChapterId;
  stars: number;
  score: number;
  best: number;
  record: boolean;
  elements: AwakeningKey[];
}

interface CompleteScreenProps {
  copy: Copy;
  result: Result;
  mastered: number;
  /** Aggregate valley awakening in [0, 1]. */
  awakened: number;
  onNext?: () => void;
  onAgain: () => void;
  onLexicon: () => void;
  onChapters: () => void;
}

export function CompleteScreen({ copy, result, mastered, awakened, onNext, onAgain, onLexicon, onChapters }: CompleteScreenProps) {
  return (
    <div className="s3d-overlay-center shanshui-overlay">
      <section className="shanshui-complete" aria-label={copy.complete} data-testid="shanshui-complete">
        <span className="shanshui-seal" lang="zh-CN" aria-hidden>
          {chapterById(result.chapter).hanziTitle}
        </span>
        <h1>{selectionName(result.chapter, copy)}</h1>
        <Stars count={result.stars} label={fill(copy.starsLabel, { n: result.stars })} size={30} />
        <p className="shanshui-score shanshui-num">
          {result.score} <small>{result.record ? copy.record : `${copy.best} ${result.best}`}</small>
        </p>
        <p>
          {fill(copy.mastered, { n: mastered, total: CURRICULUM.length })} · {copy.awakening}: {Math.round(awakened * 100)}%
        </p>
        <p>{result.elements.map((key) => copy.elements[key]).join(" · ")}</p>
        <div className="shanshui-actions">
          {onNext && (
            <button type="button" className="s3d-btn-primary shanshui-primary" onClick={onNext}>
              {copy.next}
            </button>
          )}
          <button type="button" className={onNext ? "s3d-btn-ghost shanshui-ghost" : "s3d-btn-primary shanshui-primary"} onClick={onAgain}>
            {copy.again}
          </button>
          <button type="button" className="s3d-btn-ghost shanshui-ghost" onClick={onChapters}>
            {copy.chapters}
          </button>
          <button type="button" className="s3d-btn-ghost shanshui-ghost shanshui-quiet" onClick={onLexicon}>
            <BookOpen size={16} aria-hidden />
            {copy.lexicon}
          </button>
        </div>
      </section>
    </div>
  );
}
