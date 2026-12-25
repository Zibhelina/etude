// Quantum Country-style Inline FSRS-6 Mnemonic Card (`type: "mnemonic"`).
// Supports basic, cloze (`{{hidden|hint}}` and `{{c1::hidden::hint}}`), and choice cards.
// Space reveals answer; 1/2/3/4 rates Again/Hard/Good/Easy via api.reviewCourseMnemonic.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCircle2, Diamond, Eye, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type {
  CourseMnemonicBlock,
  CourseMnemonicFsrsCardStatus,
  CourseMnemonicReviewResult,
} from "@/lib/api/types/courses";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "../widgets/math-label";
import "./v3-blocks.css";

export interface MnemonicBlockProps {
  courseId: string;
  block: CourseMnemonicBlock;
  fsrsCard?: CourseMnemonicFsrsCardStatus;
  savedState?: { cardId: string; lastRatedAt: string; lastRating: 1 | 2 | 3 | 4 };
  /** Enables Space / 1-4 keyboard shortcuts when focused inside Guided Flow. */
  isActive?: boolean;
  /** True when re-prompted in the Same-Session Memory Retry wrap-up beat. */
  isRetry?: boolean;
  onRated?: (
    mnemonicId: string,
    rating: 1 | 2 | 3 | 4,
    result: CourseMnemonicReviewResult,
    skillIds?: string[],
  ) => void;
}

interface ClozePart {
  kind: "text" | "cloze";
  text: string;
  hint?: string;
}

/** Parses both `{{c1::hidden::hint}}` and `{{hidden|hint}}` cloze syntax. */
export function parseClozePrompt(raw: string): ClozePart[] {
  const parts: ClozePart[] = [];
  const regex = /\{\{(?:c\d+::)?([^}]+?)\}\}/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ kind: "text", text: raw.slice(lastIndex, match.index) });
    }
    const inner = match[1];
    let answer = inner;
    let hint: string | undefined;
    if (inner.includes("::")) {
      const idx = inner.indexOf("::");
      answer = inner.slice(0, idx).trim();
      hint = inner.slice(idx + 2).trim() || undefined;
    } else if (inner.includes("|")) {
      const idx = inner.indexOf("|");
      answer = inner.slice(0, idx).trim();
      hint = inner.slice(idx + 1).trim() || undefined;
    }
    parts.push({ kind: "cloze", text: answer.trim(), hint });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < raw.length) {
    parts.push({ kind: "text", text: raw.slice(lastIndex) });
  }
  return parts;
}

export function formatFsrsInterval(intervalDays: number): string {
  if (!Number.isFinite(intervalDays) || intervalDays <= 0) return "10m";
  if (intervalDays < 1 / 24) {
    const mins = Math.max(1, Math.round(intervalDays * 24 * 60));
    return `${mins}m`;
  }
  if (intervalDays < 1) {
    const hrs = Math.max(1, Math.round(intervalDays * 24));
    return `${hrs}h`;
  }
  if (intervalDays < 30) {
    return `${Math.max(1, Math.round(intervalDays))}d`;
  }
  if (intervalDays < 365) {
    return `${Math.max(1, Math.round(intervalDays / 30))}mo`;
  }
  return `${(intervalDays / 365).toFixed(1).replace(/\.0$/, "")}y`;
}

const RATINGS: ReadonlyArray<{ value: 1 | 2 | 3 | 4; label: string; preview: string }> = [
  { value: 1, label: "Again", preview: "10m" },
  { value: 2, label: "Hard", preview: "1d" },
  { value: 3, label: "Good", preview: "4d" },
  { value: 4, label: "Easy", preview: "9d" },
];

export function MnemonicBlockView({
  courseId,
  block,
  fsrsCard,
  savedState,
  isActive = false,
  isRetry = false,
  onRated,
}: MnemonicBlockProps) {
  const [revealed, setRevealed] = useState(false);
  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<CourseMnemonicReviewResult | null>(null);
  const shownAtRef = useRef<number>(Date.now());
  const submittingRef = useRef(false);

  const clozeParts = useMemo(
    () => (block.cardType === "cloze" ? parseClozePrompt(block.prompt) : []),
    [block.cardType, block.prompt],
  );
  const hasCloze = block.cardType === "cloze" && clozeParts.some((p) => p.kind === "cloze");

  useEffect(() => {
    setRevealed(false);
    setSelectedChoiceId(null);
    setSubmitting(false);
    submittingRef.current = false;
    setLastResult(null);
    shownAtRef.current = Date.now();
  }, [block.id, isRetry]);

  const handleRate = useCallback(
    async (rating: 1 | 2 | 3 | 4) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      const elapsedMs = Math.max(0, Date.now() - shownAtRef.current);
      try {
        const res = await api.reviewCourseMnemonic(courseId, block.id, rating, elapsedMs);
        setLastResult(res);
        onRated?.(block.id, rating, res, block.skillIds);
      } catch (err) {
        toast.error("Couldn’t save FSRS review", {
          description: err instanceof Error ? err.message : String(err),
        });
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [block.id, block.skillIds, courseId, onRated],
  );

  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      if (e.code === "Space" && !revealed && !lastResult) {
        e.preventDefault();
        setRevealed(true);
        return;
      }
      if (revealed && !lastResult && !submitting && (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4")) {
        e.preventDefault();
        void handleRate(Number(e.key) as 1 | 2 | 3 | 4);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRate, isActive, lastResult, revealed, submitting]);

  const handleChoiceSelect = (optionId: string) => {
    setSelectedChoiceId(optionId);
    setRevealed(true);
  };

  const handlePracticeAgain = () => {
    setRevealed(false);
    setSelectedChoiceId(null);
    setLastResult(null);
    shownAtRef.current = Date.now();
  };

  const statusBadge = useMemo(() => {
    if (lastResult) {
      return {
        tone: lastResult.rating <= 2 ? "is-warn" : "is-success",
        label: `Scheduled · Next in ${formatFsrsInterval(lastResult.intervalDays)}`,
      };
    }
    if (isRetry) {
      return { tone: "is-warn", label: "Same-session retry" };
    }
    if (fsrsCard?.isDue) {
      return { tone: "is-warn", label: "Due: Now" };
    }
    if (fsrsCard) {
      return {
        tone: "is-success",
        label: `FSRS-6 · Next in ${formatFsrsInterval(fsrsCard.intervalDays)}`,
      };
    }
    if (savedState) {
      return { tone: "", label: "FSRS-6 active" };
    }
    return { tone: "", label: "Quick recall" };
  }, [fsrsCard, isRetry, lastResult, savedState]);

  const selectedChoice = block.options?.find((o) => o.id === selectedChoiceId) ?? null;

  return (
    <section
      className="cv3-block cv3-mn-card"
      aria-label="Inline memory check"
      data-mnemonic-id={block.id}
    >
      <header className="cv3-mn-top">
        <span className="cv3-mn-eyebrow">
          <Diamond size={13} aria-hidden="true" />
          <span>{isRetry ? "Memory retry · Reinforcing before wrap-up" : "Memory check · Spaced review"}</span>
        </span>
        <span className={`cv3-badge cv3-tabular ${statusBadge.tone}`}>
          {statusBadge.tone === "is-success" && <Check size={11} strokeWidth={2.5} aria-hidden="true" />}
          <span>{statusBadge.label}</span>
        </span>
      </header>

      <div className="cv3-mn-prompt">
        {hasCloze ? (
          <p style={{ margin: 0 }}>
            {clozeParts.map((part, idx) =>
              part.kind === "text" ? (
                <InlineMathText key={idx} text={part.text} />
              ) : revealed ? (
                <span key={idx} className="cv3-mn-cloze-revealed">
                  <InlineMathText text={part.text} />
                </span>
              ) : (
                <span key={idx} className="cv3-mn-cloze-blank">
                  {part.hint ? part.hint : "…"}
                </span>
              ),
            )}
          </p>
        ) : (
          <Markdown>{block.prompt}</Markdown>
        )}
      </div>

      {block.cardType === "choice" && block.options && block.options.length > 0 && (
        <div className="cv3-options" role="group" aria-label="Memory check choices" style={{ marginTop: 14 }}>
          {block.options.map((opt, idx) => {
            const isSelected = selectedChoiceId === opt.id;
            const letter = String.fromCharCode(65 + idx);
            let optState: "idle" | "selected" | "correct" | "wrong" = "idle";
            if (revealed) {
              if (opt.correct) optState = "correct";
              else if (isSelected) optState = "wrong";
            } else if (isSelected) {
              optState = "selected";
            }
            return (
              <button
                key={opt.id}
                type="button"
                className="cv3-option"
                data-state={optState}
                disabled={Boolean(lastResult)}
                onClick={() => handleChoiceSelect(opt.id)}
              >
                <span className="cv3-option-key" aria-hidden="true">{letter}</span>
                <span className="cv3-option-body">
                  <Markdown>{opt.label}</Markdown>
                </span>
                {optState === "correct" && <CheckCircle2 size={16} style={{ color: "var(--success)", flex: "none" }} aria-hidden="true" />}
                {optState === "wrong" && <XCircle size={16} style={{ color: "var(--danger)", flex: "none" }} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}

      {!revealed && block.cardType !== "choice" && (
        <div className="cv3-toolbar">
          <button
            type="button"
            className="cv3-btn is-primary"
            onClick={() => setRevealed(true)}
            aria-keyshortcuts="Space"
          >
            <Eye size={15} aria-hidden="true" />
            <span>Show answer</span>
          </button>
        </div>
      )}

      {revealed && (
        <div className="cv3-mn-answer">
          {selectedChoice?.feedback && (
            <div
              className="cv3-feedback"
              data-tone={selectedChoice.correct ? "correct" : "wrong"}
              style={{ marginTop: 0, marginBottom: 12 }}
            >
              <div className="cv3-feedback-body">
                <Markdown>{selectedChoice.feedback}</Markdown>
              </div>
            </div>
          )}
          {block.answer && !hasCloze && <Markdown>{block.answer}</Markdown>}
          {block.extra && (
            <div className="cv3-mn-extra">
              <Markdown>{block.extra}</Markdown>
            </div>
          )}

          {!lastResult ? (
            <>
              <div className="cv3-mn-rate-label">How cleanly did you recall this?</div>
              <div className="cv3-mn-ratings" role="group" aria-label="FSRS recall rating">
                {RATINGS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    className="cv3-mn-rate-btn"
                    data-rating={r.value}
                    disabled={submitting}
                    aria-keyshortcuts={String(r.value)}
                    onClick={() => void handleRate(r.value)}
                  >
                    <span className="cv3-mn-rate-name">{r.label}</span>
                    <span className="cv3-mn-rate-hint cv3-tabular">{r.preview}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="cv3-mn-rated-foot">
              <span className="cv3-tabular">
                {lastResult.rating <= 2 && !isRetry && isActive
                  ? `Queued for same-session retry · Next review in ${formatFsrsInterval(lastResult.intervalDays)}`
                  : `Saved to ${lastResult.deckName} · Next review in ${formatFsrsInterval(lastResult.intervalDays)}`}
              </span>
              <button type="button" className="cv3-btn is-ghost is-sm" onClick={handlePracticeAgain}>
                <RotateCcw size={13} aria-hidden="true" />
                <span>Review again</span>
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
