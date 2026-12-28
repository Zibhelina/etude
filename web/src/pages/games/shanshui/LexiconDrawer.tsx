// The Ink Lexicon (墨典): every character of the curriculum by chapter, with its strokes, parts, origin and sound.

import { useEffect, useRef, useState } from "react";
import { PenLine, RotateCcw, Volume2, X } from "lucide-react";
import { StrokePreview } from "./CalligraphyPad";
import { KIND_HANZI, fill, gloss, type Copy } from "./copy";
import { CHAPTERS, CURRICULUM, entriesForChapter } from "./engine";
import type { HanziEntry, ShanshuiProgress } from "./types";

type Status = "unseen" | "learning" | "known";

function statusOf(entry: HanziEntry, progress: ShanshuiProgress): Status {
  const record = progress.mastery[entry.id];
  if (!record) return "unseen";
  return record.mastered > 0 ? "known" : "learning";
}

interface DetailProps {
  copy: Copy;
  entry: HanziEntry;
  onHear: (entry: HanziEntry, text: string) => void;
  onPractice?: (entry: HanziEntry) => void;
}

function CharacterDetail({ copy, entry, onHear, onPractice }: DetailProps) {
  const [take, setTake] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const portuguese = gloss({ en: "", pt: "pt" }, copy) === "pt";
  const sandhi = portuguese ? entry.word.sandhiNotePt : entry.word.sandhiNoteEn;
  const count = entry.strokes.length;

  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div ref={ref} className="shanshui-detail" data-testid="shanshui-lexicon-detail">
      <div className="shanshui-detail-top">
        <div className="shanshui-detail-strokes">
          <StrokePreview key={take} entry={entry} label={`${entry.char}, ${count === 1 ? copy.oneStroke : fill(copy.strokes, { n: count })}`} />
          <button type="button" className="shanshui-icon" aria-label={copy.replayStrokes} title={copy.replayStrokes} onClick={() => setTake((n) => n + 1)}>
            <RotateCcw size={15} aria-hidden />
          </button>
        </div>
        <div className="shanshui-detail-main">
          <p className="shanshui-detail-pinyin" lang="zh-Latn-pinyin">{entry.pinyin}</p>
          <p className="shanshui-detail-gloss">{gloss(entry, copy)}</p>
          <p className="shanshui-detail-kind">
            <span lang="zh-CN">{KIND_HANZI[entry.kind]}</span> {copy.kinds[entry.kind]} · {count === 1 ? copy.oneStroke : fill(copy.strokes, { n: count })}
          </p>
          <button type="button" className="shanshui-chip-button" onClick={() => onHear(entry, entry.char)}>
            <Volume2 size={16} aria-hidden />
            {copy.hear}
          </button>
        </div>
      </div>

      {entry.components && (
        <div className="shanshui-detail-row">
          <h4>{copy.parts}</h4>
          <ul className="shanshui-parts">
            {entry.components.map((part, i) => (
              <li key={`${part.char}${i}`} data-role={part.role}>
                <b lang="zh-CN">{part.char}</b>
                <span>
                  {part.pinyin} · {gloss(part, copy)}
                  <small>{copy.roles[part.role]}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="shanshui-detail-row">
        <h4>{copy.origin}</h4>
        <p>{portuguese ? entry.originPt : entry.originEn}</p>
      </div>
      <div className="shanshui-detail-row">
        <h4>{copy.example}</h4>
        <button type="button" className="shanshui-word" onClick={() => onHear(entry, entry.word.hanzi)}>
          <b lang="zh-CN">{entry.word.hanzi}</b>
          <span>
            {entry.word.pinyin} · {gloss(entry.word, copy)}
          </span>
          <Volume2 size={15} aria-hidden />
        </button>
        {sandhi && (
          <p className="shanshui-callout">
            <strong>{copy.sandhi}.</strong> {sandhi}
          </p>
        )}
        {entry.lookAlike && (
          <p className="shanshui-callout">
            {fill(copy.lookAlike, { char: entry.lookAlike.char, pinyin: entry.lookAlike.pinyin, gloss: gloss(entry.lookAlike, copy) })}
          </p>
        )}
      </div>
      {onPractice && (
        <button type="button" className="s3d-btn-primary shanshui-primary shanshui-practice" data-testid="shanshui-practice" onClick={() => onPractice(entry)}>
          <PenLine size={16} aria-hidden />
          {copy.practice}
        </button>
      )}
    </div>
  );
}

interface LexiconDrawerProps {
  copy: Copy;
  progress: ShanshuiProgress;
  initial: string | null;
  onHear: (entry: HanziEntry, text: string) => void;
  /** Left out while a chapter is in progress, which practicing would abandon. */
  onPractice?: (entry: HanziEntry) => void;
  onClose: () => void;
}

export function LexiconDrawer({ copy, progress, initial, onHear, onPractice, onClose }: LexiconDrawerProps) {
  const [openId, setOpenId] = useState(initial);
  const drawerRef = useRef<HTMLElement>(null);
  const known = CURRICULUM.filter((e) => statusOf(e, progress) === "known").length;

  useEffect(() => {
    const before = document.activeElement;
    drawerRef.current?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);

  return (
    <div className="shanshui-lexicon-layer">
      <button type="button" className="shanshui-scrim" tabIndex={-1} aria-hidden onClick={onClose} />
      <section ref={drawerRef} className="shanshui-lexicon" role="dialog" aria-label={copy.lexicon} tabIndex={-1} data-testid="shanshui-lexicon">
        <header>
          <h2>
            {copy.lexicon} <span lang="zh-CN" aria-hidden>墨典</span>
          </h2>
          <span className="shanshui-num">{fill(copy.mastered, { n: known, total: CURRICULUM.length })}</span>
          <button type="button" className="shanshui-icon" aria-label={copy.close} title={copy.close} onClick={onClose}>
            <X size={18} aria-hidden />
          </button>
        </header>
        <div className="shanshui-lexicon-scroll">
          {CHAPTERS.map((chapter) => {
            const entries = entriesForChapter(chapter.id);
            const open = entries.find((e) => e.id === openId);
            return (
              <div key={chapter.id} className="shanshui-lexicon-chapter">
                <h3>
                  <span lang="zh-CN">{chapter.hanziTitle}</span> {gloss(chapter, copy)}
                </h3>
                <ul className="shanshui-glyphs">
                  {entries.map((entry) => {
                    const status = statusOf(entry, progress);
                    return (
                      <li key={entry.id}>
                        <button
                          type="button"
                          className="shanshui-glyph"
                          aria-expanded={openId === entry.id}
                          aria-label={`${entry.char} ${entry.pinyin}, ${gloss(entry, copy)}, ${copy[status]}`}
                          title={copy[status]}
                          data-status={status}
                          data-lexicon-char={entry.char}
                          onClick={() => setOpenId(openId === entry.id ? null : entry.id)}
                        >
                          <i aria-hidden />
                          <b lang="zh-CN">{entry.char}</b>
                          <small>{entry.pinyin}</small>
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {open && <CharacterDetail key={open.id} copy={copy} entry={open} onHear={onHear} onPractice={onPractice} />}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
