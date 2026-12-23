// Phone only: the lecture recorder as a full screen. It draws the state it is given; recording itself lives in lecture.tsx.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, Mic, Pause, Play, Star } from "lucide-react";
import { t } from "@/lib/i18n";

export type LectureMark = { at: number; kind: "bookmark" | "card" };
export type RecorderPhase = "idle" | "starting" | "recording" | "paused" | "saving";

export function lectureClock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
}

// The capture code gives no audio level, so these bars only say whether it is recording. They stop when it does.
const BARS = Array.from({ length: 64 }, (_, i) => {
  const envelope = 0.22 + 0.78 * Math.abs(Math.sin(0.19 * i) * Math.cos(0.065 * i));
  return { height: `${(6 + envelope * (42 + 48 * Math.sin(19 * i) ** 2)).toFixed(1)}%`, animationDelay: `-${i * 163}ms`, animationDuration: `${670 + (i % 7) * 103}ms` };
});

/** The running time, on its own clock so the rest of the screen doesn't redraw ten times a second. */
function Timer({ running, elapsed }: { running: boolean; elapsed(): number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => { if (!document.hidden) tick(n => n + 1); }, 100);
    return () => window.clearInterval(timer);
  }, [running]);
  const ms = elapsed();
  return <div className="lr-timer" role="timer">{lectureClock(ms / 1000)}<span>.{Math.floor(ms / 100) % 10}</span></div>;
}

export function PhoneRecorder({ phase, title, message, marks, elapsed, onHide, onMain, onMark, onFinish, children }: {
  phase: RecorderPhase;
  title: string;
  message?: string;
  marks: LectureMark[];
  /** Recorded time in milliseconds, without the pauses. */
  elapsed(): number;
  /** Idle: leave. Recording: back to the page, still recording. */
  onHide(): void;
  /** The big button: start, pause or resume. */
  onMain(): void;
  onMark?(kind: LectureMark["kind"]): void;
  onFinish?(): void;
  children?: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const live = phase === "recording" || phase === "paused";
  const busy = phase === "starting" || phase === "saving";
  useEffect(() => {
    const before = document.activeElement;
    if (before instanceof HTMLElement) before.blur();
    root.current?.focus({ preventScroll: true });
    return () => { if (before instanceof HTMLElement && before.isConnected && !before.matches("input, textarea, [contenteditable]")) before.focus({ preventScroll: true }); };
  }, []);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [marks.length]);
  const bars = useMemo(() => BARS.map((style, i) => <i key={i} style={style} />), []);
  const status = phase === "paused" ? t("sync.reason.nativePastDue") : phase === "recording" ? t("notes.lecture.recording") : phase === "saving" ? message : null;
  const main = phase === "idle" ? t("notes.lecture.start") : phase === "paused" ? t("notes.lecture.resume") : t("notes.lecture.pause");
  return createPortal(
    <div ref={root} tabIndex={-1} className="lr" data-phase={phase} role="dialog" aria-modal="true" aria-label={t("notes.lecture.dock")}
      onKeyDown={e => {
        if (e.target instanceof Node && !e.currentTarget.contains(e.target)) return;
        if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); onHide(); }
        if (e.key !== "Tab") return;
        const all = e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled");
        const first = all[0], last = all[all.length - 1];
        if (!first || e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first)?.focus();
        }
      }}>
      <header className="lr-nav">
        <button type="button" onClick={onHide}>{phase === "idle" ? t("notes.common.cancel") : t("home.discovery.hide")}</button>
        {live ? <span className="lr-status"><i />{status}</span> : <span />}
        {live ? <button type="button" className="is-strong" onClick={onFinish}>{t("decks.common.done")}</button> : <span />}
      </header>
      <h1>{title.trim() || t("notes.untitled.page")}</h1>
      <div className="lr-wave" aria-hidden="true">{bars}</div>
      <Timer running={phase === "recording"} elapsed={elapsed} />
      <div ref={log} className="lr-panel">
        {busy ? <div className="lr-busy" role="status">
          <p>{message}</p>
          {phase === "saving" && [92, 78, 86, 54].map(w => <div key={w} className="m-shimmer" style={{ width: `${w}%` }} />)}
        </div> : children}
        {live && marks.map((m, i) => <div key={i} className="lr-line">
          <time>{lectureClock(m.at)}</time>
          <span>{m.kind === "card" ? <Star size={14} aria-hidden /> : <Bookmark size={14} aria-hidden />}{t(m.kind === "card" ? "notes.lecture.markCard" : "notes.lecture.bookmark")}</span>
        </div>)}
      </div>
      {live && <div className="lr-marks">
        <button type="button" onClick={() => onMark?.("bookmark")}><Bookmark size={15} aria-hidden />{t("notes.lecture.bookmarkMoment")}</button>
        <button type="button" onClick={() => onMark?.("card")}><Star size={15} aria-hidden />{t("notes.lecture.markCard")}</button>
      </div>}
      {!busy && <div className="lr-dock">
        {live ? <button type="button" className="lr-side" onClick={() => onMark?.("bookmark")}><Bookmark size={23} aria-hidden />{t("notes.lecture.bookmark")}</button> : <span />}
        <button type="button" className="lr-main" onClick={onMain} aria-label={main}>
          {phase === "idle" ? <Mic size={28} /> : phase === "paused" ? <Play size={28} fill="currentColor" /> : <Pause size={28} fill="currentColor" />}
        </button>
        {live ? <button type="button" className="lr-side" onClick={onFinish}><Check size={25} aria-hidden />{t("compose.finish")}</button> : <span />}
      </div>}
    </div>,
    document.body,
  );
}
