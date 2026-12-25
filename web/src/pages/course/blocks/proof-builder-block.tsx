// Proof Builder Block (`type: "proof-builder"`).
// Supports `mode: "order"` (drag-and-drop + keyboard ↑/↓ + phone tap-to-place/remove +
// partial-order DAG validation honoring `dependsOn[]` & detecting `distractor: true` traps)
// and `mode: "fill-gaps"` (inline selectable theorem proof blanks).
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  GripVertical,
  Lightbulb,
  Plus,
  RotateCcw,
  Scale,
  X,
  XCircle,
} from "lucide-react";
import type { CourseProofBuilderBlock, ProofStepItem } from "@/lib/api/types/courses";
import { hashSeed, mulberry32 } from "../../../../../src/shared/math-expr.ts";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "../widgets/math-label";
import "./v3-blocks.css";

export interface ProofBuilderBlockProps {
  block: CourseProofBuilderBlock;
  savedProgress?: { solved: boolean; attempts: number };
  hintSignal?: number;
  onResult?: (blockId: string, solved: boolean, attempts: number, skillIds?: string[]) => void;
}

export interface ProofOrderValidation {
  valid: boolean;
  tone: "correct" | "warn" | "wrong";
  message: string;
  errorStepId?: string;
}

/** Validates an assembled proof order against partial-order `dependsOn[]` DAG and distractors. */
export function validateProofOrder(
  orderedIds: readonly string[],
  steps: readonly ProofStepItem[],
): ProofOrderValidation {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const required = steps.filter((s) => !s.distractor);
  const requiredIds = new Set(required.map((s) => s.id));

  for (const id of orderedIds) {
    const step = byId.get(id);
    if (step?.distractor) {
      return {
        valid: false,
        tone: "warn",
        errorStepId: step.id,
        message: step.feedback || "One selected step is a logical trap and does not belong in this proof.",
      };
    }
  }

  const placedSet = new Set(orderedIds);
  const missing = required.filter((s) => !placedSet.has(s.id));
  if (missing.length > 0) {
    return {
      valid: false,
      tone: "wrong",
      message: missing.length === 1 ? "Your proof is missing 1 required step." : `Your proof is missing ${missing.length} required steps.`,
    };
  }
  if (orderedIds.length !== required.length || placedSet.size !== orderedIds.length) {
    return {
      valid: false,
      tone: "wrong",
      message: "Your proof contains duplicate or unrecognized steps.",
    };
  }

  const hasExplicitDag = required.some((s) => Array.isArray(s.dependsOn) && s.dependsOn.length > 0);
  const position = new Map(orderedIds.map((id, idx) => [id, idx]));

  if (hasExplicitDag) {
    for (const id of orderedIds) {
      const step = byId.get(id);
      if (!step) continue;
      const pos = position.get(id) ?? 0;
      for (const depId of step.dependsOn ?? []) {
        if (!requiredIds.has(depId)) continue;
        const depPos = position.get(depId);
        if (depPos === undefined || depPos >= pos) {
          return {
            valid: false,
            tone: "wrong",
            errorStepId: step.id,
            message: step.feedback || `Step ${pos + 1} relies on an earlier step that hasn’t been established yet.`,
          };
        }
      }
    }
    return { valid: true, tone: "correct", message: "Valid proof order — every logical dependency holds." };
  }

  for (let i = 0; i < required.length; i++) {
    if (orderedIds[i] !== required[i].id) {
      return {
        valid: false,
        tone: "wrong",
        errorStepId: orderedIds[i],
        message: `Check the logical flow around step ${i + 1} — one step is out of sequence.`,
      };
    }
  }
  return { valid: true, tone: "correct", message: "Valid proof — every step follows cleanly." };
}

function deterministicShuffle<T extends { id: string }>(items: readonly T[], seedKey: string): T[] {
  if (items.length <= 1) return [...items];
  const rng = mulberry32(hashSeed(seedKey));
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.every((item, idx) => item.id === items[idx].id)) [arr[0], arr[1]] = [arr[1], arr[0]];
  return arr;
}

export function ProofBuilderBlockView({
  block,
  savedProgress,
  hintSignal = 0,
  onResult,
}: ProofBuilderBlockProps) {
  const steps = useMemo(() => block.steps ?? [], [block.steps]);
  const gaps = useMemo(() => block.gaps ?? [], [block.gaps]);
  const hints = block.hints ?? [];
  const hasDistractors = useMemo(() => steps.some((s) => s.distractor), [steps]);
  const stepById = useMemo(() => new Map(steps.map((s) => [s.id, s])), [steps]);
  const gapById = useMemo(() => new Map(gaps.map((g) => [g.id, g])), [gaps]);
  const initialShuffledIds = useMemo(
    () => deterministicShuffle(steps, `proof:${block.id}`).map((s) => s.id),
    [block.id, steps],
  );

  const [placedIds, setPlacedIds] = useState<string[]>(() => (hasDistractors ? [] : initialShuffledIds));
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [errorStepId, setErrorStepId] = useState<string | null>(null);
  const [gapSelections, setGapSelections] = useState<Record<string, string>>({});
  const [activeGapId, setActiveGapId] = useState<string | null>(() => gaps[0]?.id ?? null);
  const [gapChecked, setGapChecked] = useState(false);
  const [solved, setSolved] = useState(Boolean(savedProgress?.solved));
  const [attempts, setAttempts] = useState(savedProgress?.attempts ?? 0);
  const [feedback, setFeedback] = useState<{ tone: "correct" | "warn" | "wrong"; text: string } | null>(null);
  const [hintsShown, setHintsShown] = useState(0);
  const lastHintSignalRef = useRef(hintSignal);

  useEffect(() => {
    setPlacedIds(hasDistractors ? [] : initialShuffledIds);
    setDraggedId(null);
    setErrorStepId(null);
    setGapSelections({});
    setActiveGapId(gaps[0]?.id ?? null);
    setGapChecked(false);
    setSolved(Boolean(savedProgress?.solved));
    setAttempts(savedProgress?.attempts ?? 0);
    setFeedback(null);
    setHintsShown(0);
    lastHintSignalRef.current = hintSignal;
  }, [block.id]);

  useEffect(() => {
    if (hintSignal > lastHintSignalRef.current && hints.length > 0) {
      lastHintSignalRef.current = hintSignal;
      setHintsShown((p) => Math.min(hints.length, p + 1));
    }
  }, [hintSignal, hints.length]);

  const bankIds = useMemo(() => {
    const placedSet = new Set(placedIds);
    return initialShuffledIds.filter((id) => !placedSet.has(id));
  }, [initialShuffledIds, placedIds]);

  const clearFeedback = () => {
    setErrorStepId(null);
    setFeedback(null);
  };

  const moveStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= placedIds.length) return;
    setPlacedIds((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    clearFeedback();
  };

  const handleDropOnIndex = (targetIndex: number) => {
    if (!draggedId) return;
    setPlacedIds((prev) => {
      const without = prev.filter((id) => id !== draggedId);
      without.splice(Math.max(0, Math.min(without.length, targetIndex)), 0, draggedId);
      return without;
    });
    setDraggedId(null);
    clearFeedback();
  };

  const handleCheckOrder = () => {
    const res = validateProofOrder(placedIds, steps);
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setErrorStepId(res.errorStepId ?? null);
    setFeedback({ tone: res.tone, text: res.message });
    if (res.valid) setSolved(true);
    onResult?.(block.id, res.valid, nextAttempts, block.skillIds);
  };

  const handleCheckGaps = () => {
    if (gaps.some((g) => !gapSelections[g.id])) {
      setFeedback({ tone: "wrong", text: "Fill every blank before checking the proof." });
      return;
    }
    const nextAttempts = attempts + 1;
    setAttempts(nextAttempts);
    setGapChecked(true);
    for (const gap of gaps) {
      const chosen = gap.options.find((o) => o.id === gapSelections[gap.id]);
      if (!chosen?.correct) {
        setActiveGapId(gap.id);
        setFeedback({
          tone: chosen?.feedback ? "warn" : "wrong",
          text: chosen?.feedback || "One of the proof justifications isn’t quite right — check the highlighted blank.",
        });
        onResult?.(block.id, false, nextAttempts, block.skillIds);
        return;
      }
    }
    setSolved(true);
    setFeedback({ tone: "correct", text: "Every gap is justified — proof verified." });
    onResult?.(block.id, true, nextAttempts, block.skillIds);
  };

  const handleReset = () => {
    setPlacedIds(hasDistractors ? [] : initialShuffledIds);
    setGapSelections({});
    setGapChecked(false);
    setActiveGapId(gaps[0]?.id ?? null);
    clearFeedback();
  };

  const templateParts = useMemo(() => {
    if (block.mode !== "fill-gaps" || !block.template) return null;
    const parts: Array<{ kind: "text"; text: string } | { kind: "gap"; gapId: string }> = [];
    const regex = /\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(block.template)) !== null) {
      if (m.index > last) parts.push({ kind: "text", text: block.template.slice(last, m.index) });
      parts.push({ kind: "gap", gapId: m[1] });
      last = m.index + m[0].length;
    }
    if (last < block.template.length) parts.push({ kind: "text", text: block.template.slice(last) });
    return parts;
  }, [block.mode, block.template]);

  const activeGap = activeGapId ? gapById.get(activeGapId) ?? null : null;

  return (
    <section className="cv3-block cv3-surface" aria-label={block.title || "Proof builder"} data-proof-id={block.id}>
      <header className="cv3-head">
        <div className="cv3-head-main">
          <div className="cv3-kicker">
            <Scale size={13} aria-hidden="true" />
            <span>{block.mode === "fill-gaps" ? "Guided proof" : "Proof builder"}</span>
          </div>
          <h3 className="cv3-title"><InlineMathText text={block.title} /></h3>
        </div>
        {solved && (
          <div className="cv3-meta-row">
            <span className="cv3-badge is-success">
              <Check size={12} strokeWidth={2.5} aria-hidden="true" />
              <span>Verified</span>
            </span>
          </div>
        )}
      </header>

      <div className="cv3-pb-theorem"><Markdown>{block.theorem}</Markdown></div>

      {block.mode === "order" ? (
        <div data-swipe-lock="true">
          <div className="cv3-pb-zone-label">
            {hasDistractors ? "Your proof (select only valid steps in order)" : "Arrange the steps in a valid logical order"}
          </div>
          <div
            className={`cv3-pb-list${placedIds.length > 0 ? " is-filled" : ""}`}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); handleDropOnIndex(placedIds.length); }}
          >
            {placedIds.length === 0 ? (
              <p className="cv3-subtitle" style={{ margin: "6px 4px" }}>Tap steps below in order to build the proof.</p>
            ) : (
              placedIds.map((id, idx) => {
                const step = stepById.get(id);
                if (!step) return null;
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={() => setDraggedId(id)}
                    onDragEnd={() => setDraggedId(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => { e.preventDefault(); e.stopPropagation(); handleDropOnIndex(idx); }}
                    className={`cv3-pb-step${draggedId === id ? " is-dragging" : ""}${errorStepId === id ? " is-error" : solved ? " is-valid" : ""}`}
                  >
                    <GripVertical size={15} style={{ color: "var(--muted-foreground)", flex: "none" }} aria-hidden="true" />
                    <div className="cv3-pb-step-content">
                      <Markdown>{step.content}</Markdown>
                      {step.justification && <div className="cv3-pb-step-just"><InlineMathText text={step.justification} /></div>}
                    </div>
                    <div className="cv3-pb-controls">
                      <button type="button" className="cv3-pb-icon-btn" aria-label={`Move step ${idx + 1} up`} disabled={idx === 0} onClick={() => moveStep(idx, -1)}>
                        <ArrowUp size={14} aria-hidden="true" />
                      </button>
                      <button type="button" className="cv3-pb-icon-btn" aria-label={`Move step ${idx + 1} down`} disabled={idx === placedIds.length - 1} onClick={() => moveStep(idx, 1)}>
                        <ArrowDown size={14} aria-hidden="true" />
                      </button>
                      {hasDistractors && (
                        <button type="button" className="cv3-pb-icon-btn" aria-label={`Remove step ${idx + 1}`} onClick={() => { setPlacedIds((p) => p.filter((x) => x !== id)); clearFeedback(); }}>
                          <X size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {bankIds.length > 0 && (
            <>
              <div className="cv3-pb-zone-label">Available steps (tap to add)</div>
              <div className="cv3-pb-bank">
                {bankIds.map((id) => {
                  const step = stepById.get(id);
                  if (!step) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      draggable
                      onDragStart={() => setDraggedId(id)}
                      onDragEnd={() => setDraggedId(null)}
                      className="cv3-pb-bank-item"
                      onClick={() => { setPlacedIds((p) => (p.includes(id) ? p : [...p, id])); clearFeedback(); }}
                    >
                      <div className="cv3-pb-step-content">
                        <Markdown>{step.content}</Markdown>
                        {step.justification && <div className="cv3-pb-step-just"><InlineMathText text={step.justification} /></div>}
                      </div>
                      <Plus size={15} style={{ color: "var(--muted-foreground)", flex: "none" }} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div>
          {templateParts ? (
            <div className="cv3-pb-gap-prose">
              {templateParts.map((part, idx) => {
                if (part.kind === "text") return <InlineMathText key={idx} text={part.text} />;
                const gap = gapById.get(part.gapId);
                if (!gap) return null;
                const selectedOpt = gap.options.find((o) => o.id === gapSelections[gap.id]);
                const statusClass = gapChecked && selectedOpt ? (selectedOpt.correct ? " is-correct" : " is-wrong") : "";
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`cv3-pb-gap-btn${activeGapId === gap.id ? " is-active" : ""}${statusClass}`}
                    onClick={() => setActiveGapId(gap.id)}
                  >
                    {selectedOpt ? <InlineMathText text={selectedOpt.label} /> : gap.prompt || "Select…"}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cv3-toolbar" style={{ marginTop: 0, marginBottom: 12 }}>
              {gaps.map((gap, idx) => {
                const selectedOpt = gap.options.find((o) => o.id === gapSelections[gap.id]);
                const statusClass = gapChecked && selectedOpt ? (selectedOpt.correct ? " is-correct" : " is-wrong") : "";
                return (
                  <button
                    key={gap.id}
                    type="button"
                    className={`cv3-pb-gap-btn${activeGapId === gap.id ? " is-active" : ""}${statusClass}`}
                    onClick={() => setActiveGapId(gap.id)}
                  >
                    <span>{gap.prompt || `Blank ${idx + 1}`}:</span>
                    <span>{selectedOpt ? <InlineMathText text={selectedOpt.label} /> : "…"}</span>
                  </button>
                );
              })}
            </div>
          )}

          {activeGap && (
            <div className="cv3-pb-gap-picker" role="region" aria-label={activeGap.prompt || "Choose proof step"}>
              <div className="cv3-pb-zone-label" style={{ marginTop: 0 }}>
                {activeGap.prompt || "Choose the justification for this blank"}
              </div>
              <div className="cv3-options">
                {activeGap.options.map((opt, idx) => {
                  const isSelected = gapSelections[activeGap.id] === opt.id;
                  const optState = gapChecked && isSelected ? (opt.correct ? "correct" : "wrong") : isSelected ? "selected" : "idle";
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className="cv3-option"
                      data-state={optState}
                      onClick={() => {
                        setGapSelections((prev) => ({ ...prev, [activeGap.id]: opt.id }));
                        setGapChecked(false);
                        setFeedback(null);
                        const nextEmpty = gaps.find((g) => g.id !== activeGap.id && !gapSelections[g.id]);
                        if (nextEmpty) setActiveGapId(nextEmpty.id);
                      }}
                    >
                      <span className="cv3-option-key" aria-hidden="true">{String.fromCharCode(65 + idx)}</span>
                      <span className="cv3-option-body"><Markdown>{opt.label}</Markdown></span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {feedback && (
        <div className="cv3-feedback" data-tone={feedback.tone} role="status" aria-live="polite">
          {feedback.tone === "correct" ? (
            <CheckCircle2 size={16} className="cv3-feedback-icon" aria-hidden="true" />
          ) : feedback.tone === "warn" ? (
            <AlertCircle size={16} className="cv3-feedback-icon" aria-hidden="true" />
          ) : (
            <XCircle size={16} className="cv3-feedback-icon" aria-hidden="true" />
          )}
          <div className="cv3-feedback-body"><Markdown>{feedback.text}</Markdown></div>
        </div>
      )}

      <div className="cv3-toolbar">
        <button
          type="button"
          className="cv3-btn is-primary"
          disabled={block.mode === "order" && placedIds.length === 0}
          onClick={block.mode === "order" ? handleCheckOrder : handleCheckGaps}
        >
          <Check size={15} aria-hidden="true" />
          <span>Check proof</span>
        </button>
        {hints.length > 0 && hintsShown < hints.length && (
          <button type="button" className="cv3-btn is-sm" onClick={() => setHintsShown((p) => Math.min(hints.length, p + 1))}>
            <Lightbulb size={14} aria-hidden="true" />
            <span>Hint ({hintsShown + 1}/{hints.length})</span>
          </button>
        )}
        <button type="button" className="cv3-btn is-ghost is-sm" onClick={handleReset}>
          <RotateCcw size={13} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      {hintsShown > 0 && (
        <div className="cv3-hints" aria-label="Hints">
          {hints.slice(0, hintsShown).map((hint, idx) => (
            <div key={idx} className="cv3-hint-row">
              <span className="cv3-hint-label">Hint {idx + 1}.</span>
              <div className="cv3-feedback-body"><Markdown>{hint}</Markdown></div>
            </div>
          ))}
        </div>
      )}

      {solved && block.explanation && (
        <div className="cv3-explanation">
          <div className="cv3-explanation-head">Proof commentary</div>
          <Markdown>{block.explanation}</Markdown>
        </div>
      )}
    </section>
  );
}
