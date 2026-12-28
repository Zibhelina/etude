// The Journey dock with its header strip, Radical Forge and tone marks, and the Free Valley ribbon.

import { useEffect, useRef, type RefObject } from "react";
import { Eraser, Lightbulb, Volume2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { CalligraphyPad, type BrushLive, type PadFeedback } from "./CalligraphyPad";
import { KIND_HANZI, fill, gloss, maskWord, withoutTones, type Copy } from "./copy";
import { CURRICULUM, isPartPlaced, type ShanshuiSession } from "./engine";
import { toneLabel } from "./tones";
import type { HanziEntry, Point2D, RadicalPart, ToneId } from "./types";
import type { Message } from "./use-action-mode";

function EncounterHeader({ copy, entry, review, hidden, revisit, listenLabel, onListen, onWord }: {
  copy: Copy;
  entry: HanziEntry;
  /** Already mastered: tone marks stay hidden until the tone is answered. */
  review: boolean;
  /** Recall pass: the character itself is what the player has to produce. */
  hidden: boolean;
  revisit: boolean;
  listenLabel: string;
  onListen: () => void;
  onWord: () => void;
}) {
  const pinyin = (text: string) => (review ? withoutTones(text) : text);
  return (
    <header className="shanshui-encounter">
      <span className="shanshui-encounter-char" lang="zh-CN">{hidden ? "？" : entry.char}</span>
      <div className="shanshui-encounter-text">
        <p className="shanshui-encounter-gloss">
          <strong>{gloss(entry, copy)}</strong> <span>{pinyin(entry.pinyin)}</span>
        </p>
        <p className="shanshui-encounter-word">
          <button type="button" className="shanshui-word" title={copy.hearWord} onClick={onWord}>
            <b lang="zh-CN">{hidden ? maskWord(entry.word.hanzi, entry.char, "＿") : entry.word.hanzi}</b>
            <Volume2 size={13} aria-hidden />
          </button>{" "}
          {pinyin(entry.word.pinyin)} · {gloss(entry.word, copy)}
        </p>
        <p className="shanshui-tags">
          <span>
            <span lang="zh-CN">{KIND_HANZI[entry.kind]}</span> {copy.kinds[entry.kind]}
          </span>
          {revisit && <span className="is-revisit">{copy.revisit}</span>}
        </p>
      </div>
      <button type="button" className="shanshui-icon" aria-label={listenLabel} title={listenLabel} onClick={onListen}>
        <Volume2 size={18} aria-hidden />
      </button>
    </header>
  );
}

function ForgePanel({ copy, entry, choices, forged, missed, onPick }: {
  copy: Copy;
  entry: HanziEntry;
  choices: readonly RadicalPart[];
  forged: readonly string[];
  /** The last wrong tablet, and a counter that restarts its shake. */
  missed: { char: string; n: number } | null;
  onPick: (char: string) => void;
}) {
  const components = entry.components ?? [];
  const loose = [...forged];
  const slots = components.map((part) => {
    const at = loose.indexOf(part.char);
    if (at >= 0) loose.splice(at, 1);
    return { part, filled: at >= 0 };
  });
  return (
    <div className="shanshui-forge" data-testid="shanshui-forge">
      <div className="shanshui-equation">
        {slots.map(({ part, filled }, i) => (
          <span key={i} className="shanshui-slot-group">
            {i > 0 && <span aria-hidden>+</span>}
            <span className="shanshui-slot" data-filled={filled} data-role={part.role}>
              <b lang="zh-CN">{filled ? part.char : "?"}</b>
              <small>{copy.roles[part.role]}</small>
            </span>
          </span>
        ))}
        <span aria-hidden>=</span>
        <b className="shanshui-equation-result" lang="zh-CN">{entry.char}</b>
      </div>
      <p className="shanshui-origin">{gloss({ en: entry.originEn, pt: entry.originPt }, copy)}</p>
      <div className="shanshui-tablets">
        {choices.map((part, i) => {
          const role = components.find((c) => c.char === part.char)?.role;
          const placed = forged.includes(part.char);
          const wrong = missed?.char === part.char;
          return (
            <button
              key={wrong ? `${part.char}${missed.n}` : part.char}
              type="button"
              className={cn("shanshui-tablet", wrong && "is-wrong")}
              data-part={part.char}
              data-role={placed ? role : undefined}
              disabled={isPartPlaced(entry, forged, part.char)}
              onClick={() => onPick(part.char)}
            >
              <kbd aria-hidden>{i + 1}</kbd>
              <b lang="zh-CN">{part.char}</b>
              <span>{part.pinyin}</span>
              <small>{gloss(part, copy)}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The pitch shape of each tone, drawn high to low like the staff above the buttons. */
const TONE_SHAPES: Record<ToneId, string> = {
  1: "M4 6H26",
  2: "M4 17 26 4",
  3: "M4 7 12 17 26 4",
  4: "M4 4 26 17",
  5: "M15 11h.01",
};

export function ToneMark({ tone }: { tone: ToneId }) {
  return (
    <svg className="shanshui-tone-mark" viewBox="0 0 30 21" aria-hidden>
      <path d={TONE_SHAPES[tone]} />
    </svg>
  );
}

interface JourneyDockProps {
  copy: Copy;
  session: ShanshuiSession;
  entry: HanziEntry;
  review: boolean;
  revisit: boolean;
  coarse: boolean;
  dockRef: RefObject<HTMLElement | null>;
  choices: readonly RadicalPart[];
  missed: { char: string; n: number } | null;
  message: Message | null;
  feedback: PadFeedback | null;
  clearToken: number;
  strokeGuide: boolean;
  onListen: () => void;
  onWord: () => void;
  onPick: (char: string) => void;
  onStroke: (points: readonly Point2D[]) => boolean;
  onTone: (answer: ToneId | readonly Point2D[]) => boolean;
  onHint: () => void;
  onClear: () => void;
  onBrushLive: (state: BrushLive | null) => void;
}

/** One character of a Journey, step by step: forge it, write it, say its tone. */
export function JourneyDock({
  copy, session, entry, review, revisit, coarse, dockRef, choices, missed, message, feedback, clearToken, strokeGuide,
  onListen, onWord, onPick, onStroke, onTone, onHint, onClear, onBrushLive,
}: JourneyDockProps) {
  const prompt = session.phase === "forge" ? copy.forge
    : session.phase === "tone" ? (coarse ? copy.toneTouch : copy.tone)
    : revisit && session.strokeIndex === 0 && !strokeGuide ? copy.recall
    : fill(copy.write, { n: session.strokeIndex + 1, total: entry.strokes.length });
  const sandhi = gloss({ en: entry.word.sandhiNoteEn ?? "", pt: entry.word.sandhiNotePt ?? "" }, copy);
  return (
    <section ref={dockRef} className={cn("shanshui-dock", session.selection === "free" && "is-free")} aria-label={prompt} data-testid="shanshui-dock">
      <EncounterHeader
        copy={copy}
        entry={entry}
        review={review}
        hidden={revisit && session.phase === "write" && !strokeGuide}
        revisit={revisit}
        listenLabel={session.phase === "tone" ? copy.listenAgain : copy.listen}
        onListen={onListen}
        onWord={onWord}
      />
      <div className="shanshui-work" data-step={session.phase}>
        <p className="shanshui-prompt" role="status" data-miss={message?.miss ?? false}>{message?.text ?? prompt}</p>
        {session.phase === "forge" ? (
          <ForgePanel copy={copy} entry={entry} choices={choices} forged={session.forged} missed={missed} onPick={onPick} />
        ) : (
          <CalligraphyPad
            mode={session.phase}
            entry={entry}
            strokeIndex={session.strokeIndex}
            guide={session.phase === "write" ? strokeGuide : !review}
            feedback={feedback}
            clearToken={clearToken}
            pitch={copy.pitch}
            label={session.phase === "write" ? copy.padWrite : copy.padTone}
            onBrushLive={onBrushLive}
            onGesture={session.phase === "write" ? onStroke : onTone}
          />
        )}
        {session.phase === "write" && (
          <div className="shanshui-tools">
            <button type="button" onClick={onHint} aria-pressed={strokeGuide} aria-disabled={strokeGuide} title={`${copy.hint} (H)`}>
              <Lightbulb size={16} aria-hidden />
              {copy.hint} <span lang="zh-CN" aria-hidden>描红</span>
            </button>
            <button type="button" onClick={onListen} title={`${copy.listen} (Space)`}>
              <Volume2 size={16} aria-hidden />
              {copy.listen}
            </button>
            <button type="button" onClick={onClear} title={`${copy.clear} (R)`}>
              <Eraser size={16} aria-hidden />
              {copy.clear}
            </button>
          </div>
        )}
        {session.phase === "tone" && (
          <div className="shanshui-tones">
            {([1, 2, 3, 4, 5] as const).filter((n) => n < 5 || entry.tone === 5).map((n) => (
              <button key={n} type="button" data-tone={n} aria-label={fill(copy.toneName, { n, shape: gloss(toneLabel(n), copy) })} title={gloss(toneLabel(n), copy)} onClick={() => onTone(n)}>
                {n} <ToneMark tone={n} />
              </button>
            ))}
          </div>
        )}
        {session.phase === "tone" && sandhi && (
          <p className="shanshui-callout"><strong>{copy.sandhi}.</strong> {sandhi}</p>
        )}
        {session.phase === "write" && entry.lookAlike && !revisit && (
          <p className="shanshui-callout">
            {fill(copy.lookAlike, { char: entry.lookAlike.char, pinyin: entry.lookAlike.pinyin, gloss: gloss(entry.lookAlike, copy) })}
          </p>
        )}
      </div>
    </section>
  );
}

export function FreeRibbon({ copy, current, mastered, onSummon }: {
  copy: Copy;
  /** Character in play, or null while a finished one is on stage. */
  current: string | null;
  mastered: ReadonlySet<string>;
  onSummon: (id: string) => void;
}) {
  const ref = useRef<HTMLUListElement>(null);
  /** Marks the sides that have more to scroll to, which the stylesheet fades. */
  const markEdges = () => {
    const strip = ref.current;
    if (!strip) return;
    strip.dataset.before = String(strip.scrollLeft > 2);
    strip.dataset.after = String(strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2);
  };
  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const observer = new ResizeObserver(markEdges);
    observer.observe(strip);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    ref.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current]);
  return (
    <ul ref={ref} className="shanshui-ribbon" aria-label={copy.free} onScroll={markEdges}>
      {CURRICULUM.map((e) => (
        <li key={e.id}>
          <button
            type="button"
            lang="zh-CN"
            aria-current={current === e.id}
            data-known={mastered.has(e.id)}
            title={`${e.pinyin} · ${gloss(e, copy)}`}
            onClick={() => onSummon(e.id)}
          >
            {e.char}
          </button>
        </li>
      ))}
    </ul>
  );
}
