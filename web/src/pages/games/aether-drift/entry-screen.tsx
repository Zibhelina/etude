// The frameless title, pause and course selection layer of Aether Drift, set over the live flight.

import { useEffect, useRef } from "react";
import { ChevronDown, Star } from "lucide-react";
import { fill, formatClock, type Copy } from "./copy";
import { COURSES, courseById, starsFor, type CourseId } from "./flight";

export type Selection = CourseId | "free";

const SELECTIONS: readonly Selection[] = [...COURSES.map((c) => c.id), "free"];

export function Stars({ count, label, size = 15 }: { count: number; label: string; size?: number }) {
  return (
    <span className="aether-stars" role="img" aria-label={label}>
      {[1, 2, 3].map((k) => (
        <Star key={k} size={size} className={k <= count ? "on" : undefined} aria-hidden />
      ))}
    </span>
  );
}

interface EntryScreenProps {
  copy: Copy;
  paused: boolean;
  /** The flight in progress can be resumed as long as its course is still the chosen one. */
  resumable: boolean;
  coarse: boolean;
  picking: boolean;
  selected: Selection;
  best: Partial<Record<CourseId, number>>;
  inverted: boolean;
  onPicking: (open: boolean) => void;
  onSelect: (which: Selection) => void;
  onInvert: () => void;
  onFly: () => void;
}

export function EntryScreen({ copy, paused, resumable, coarse, picking, selected, best, inverted, onPicking, onSelect, onInvert, onFly }: EntryScreenProps) {
  const flyRef = useRef<HTMLButtonElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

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

  return (
    <div className="s3d-overlay-center aether-overlay">
      <section className="aether-entry" aria-label="Aether Drift" data-picking={picking}>
        <h1 className="aether-title">{paused ? copy.paused : "Aether Drift"}</h1>
        {!paused && <p className="aether-lead">{copy.lead}</p>}
        <div className="aether-actions">
          {picking && (
            <div ref={pickerRef} id="aether-courses" className="aether-picker" role="group" aria-label={copy.courses}>
              <ul>
                {SELECTIONS.map((id) => {
                  const time = id === "free" ? undefined : best[id];
                  const stars = id === "free" || time === undefined ? 0 : starsFor(courseById(id), time);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="aether-course"
                        aria-pressed={selected === id}
                        onClick={() => {
                          onSelect(id);
                          onPicking(false);
                          flyRef.current?.focus();
                        }}
                      >
                        <span>{copy[id]}</span>
                        <time className="aether-num">{time === undefined ? "" : formatClock(time)}</time>
                        {id !== "free" && <Stars count={stars} label={fill(copy.starsLabel, stars)} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="aether-switch" role="switch" aria-checked={inverted} onClick={onInvert}>
                <span>{copy.invert}</span>
                <i aria-hidden />
              </button>
            </div>
          )}
          <button ref={flyRef} type="button" className="s3d-btn-primary aether-primary" onClick={onFly}>
            {resumable ? copy.resume : copy.fly}
          </button>
          <button ref={toggleRef} type="button" className="s3d-btn-ghost aether-ghost" aria-expanded={picking} aria-controls="aether-courses" onClick={() => onPicking(!picking)}>
            {copy.courses}
            <span className="aether-chosen">{copy[selected]}</span>
            <ChevronDown size={15} aria-hidden />
          </button>
        </div>
        <p className="aether-keys">{coarse ? copy.touch : copy.keys}</p>
      </section>
    </div>
  );
}
