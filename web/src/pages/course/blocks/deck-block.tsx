import { useMemo, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  FolderOpen,
  Layers,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { CourseBundledDeck, CourseDeckBlock, CourseDeckStatus } from "@/lib/api/types/courses";
import { navigate } from "@/lib/router";
import { Markdown } from "@/components/markdown";
import { InlineMathText } from "../widgets/math-label";
import "./blocks.css";

export interface CourseDeckBlockViewProps {
  courseId: string;
  block: CourseDeckBlock;
  deck: CourseBundledDeck | undefined;
  status: CourseDeckStatus | undefined;
  onDeckInstalled(): void;
}

type PackItem = CourseBundledDeck["pack"]["items"][number];

interface NormalizedChoiceOption {
  letter: string;
  label: string;
  isCorrect: boolean;
  why: string | null;
}

function formatClozeText(text: string, revealed: boolean): string {
  return text.replace(/\{\{([^}]+)\}\}/g, (_match, inner: string) => {
    const primary = inner.split("|")[0]?.trim() ?? "";
    if (!revealed) return "`[ ··· ]`";
    return `**${primary}**`;
  });
}

function stripClozeForPreview(text: string): string {
  return text.replace(/\{\{([^}]+)\}\}/g, "`[ ___ ]`");
}

function extractItemFront(item: PackItem): string {
  const f = item.fields ?? {};
  if (item.type === "cloze" && typeof f.text === "string") return stripClozeForPreview(f.text);
  if (typeof f.front === "string") return f.front;
  if (typeof f.prompt === "string") return f.prompt;
  if (typeof f.question === "string") return f.question;
  if (typeof f.text === "string") return f.text;
  return "";
}

function selectQuickQuizItems(items: PackItem[], maxCount = 4): PackItem[] {
  if (items.length <= maxCount) return items;
  const picked: PackItem[] = [];
  const usedIds = new Set<string>();

  // Prefer one of each card type first (basic, cloze, mcq/choice) for rich variety
  for (const preferred of ["basic", "mcq", "choice", "cloze"]) {
    if (picked.length >= maxCount) break;
    const match = items.find((it) => it.type === preferred && !usedIds.has(it.id));
    if (match) {
      picked.push(match);
      usedIds.add(match.id);
    }
  }
  for (const it of items) {
    if (picked.length >= maxCount) break;
    if (!usedIds.has(it.id)) {
      picked.push(it);
      usedIds.add(it.id);
    }
  }
  return picked;
}

function normalizeChoiceOptions(fields: Record<string, unknown>): NormalizedChoiceOption[] {
  const raw = Array.isArray(fields.options) ? fields.options : [];
  const rawAnswer = fields.answer;
  return raw.map((opt, idx) => {
    const letter = String.fromCharCode(65 + idx);
    if (typeof opt === "string") {
      const isCorrect =
        rawAnswer === idx ||
        rawAnswer === String(idx) ||
        rawAnswer === opt ||
        (typeof rawAnswer === "string" && rawAnswer.toLowerCase() === letter.toLowerCase());
      return { letter, label: opt, isCorrect, why: null };
    }
    const rec = (opt && typeof opt === "object" ? opt : {}) as Record<string, unknown>;
    const label =
      (typeof rec.text === "string" && rec.text) ||
      (typeof rec.label === "string" && rec.label) ||
      "";
    const why =
      (typeof rec.why === "string" && rec.why.trim()) ||
      (typeof rec.feedback === "string" && rec.feedback.trim()) ||
      (typeof rec.explanation === "string" && rec.explanation.trim()) ||
      null;
    const isCorrect =
      rec.correct === true ||
      rawAnswer === idx ||
      (typeof rec.id === "string" && rawAnswer === rec.id) ||
      (typeof rawAnswer === "string" && rawAnswer === label);
    return { letter, label, isCorrect, why };
  });
}

function cardTypeLabel(type: string): string {
  if (type === "mcq" || type === "choice") return "Choice";
  if (type === "cloze") return "Cloze";
  return "Basic";
}

export function CourseDeckBlockView({
  courseId,
  block,
  deck,
  status,
  onDeckInstalled,
}: CourseDeckBlockViewProps) {
  const [installing, setInstalling] = useState(false);
  const [quizOpen, setQuizOpen] = useState(false);
  const [quizIndex, setQuizIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [selectedChoiceIdx, setSelectedChoiceIdx] = useState<number | null>(null);
  const [correctCount, setCorrectCount] = useState(0);
  const [quizDone, setQuizDone] = useState(false);

  const title = block.title || deck?.title || status?.title || "Course Quiz Deck";
  const description = block.description || deck?.description || status?.description || "";
  const deckPath = status?.deckName || deck?.deckName || "";
  const deckBreadcrumb = deckPath
    ? deckPath
        .split("::")
        .map((part) => part.trim())
        .filter(Boolean)
        .join(" › ")
    : "";
  const allItems = deck?.pack?.items ?? [];
  const cardCount = status?.itemCount ?? allItems.length;
  const installed = Boolean(status?.installed);

  const quizItems = useMemo(() => selectQuickQuizItems(allItems, 4), [allItems]);

  const samplePreviews = useMemo(() => {
    if (status?.sampleCards && status.sampleCards.length > 0) {
      return status.sampleCards.slice(0, 3).map((s) => ({
        front: s.type === "cloze" ? stripClozeForPreview(s.front) : s.front,
        type: s.type,
      }));
    }
    return allItems.slice(0, 3).map((item) => ({
      front: extractItemFront(item),
      type: item.type,
    }));
  }, [status?.sampleCards, allItems]);

  const handleInstall = async () => {
    if (installing) return;
    setInstalling(true);
    try {
      const res = await api.installCourseDeck(courseId, block.deckId);
      toast.success(`Added "${title}" (${res.totalCards} cards) to your Decks`);
      onDeckInstalled();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add deck to your collection");
    } finally {
      setInstalling(false);
    }
  };

  const resetQuiz = () => {
    setQuizIndex(0);
    setRevealed(false);
    setSelectedChoiceIdx(null);
    setCorrectCount(0);
    setQuizDone(false);
  };

  const handleToggleQuiz = () => {
    setQuizOpen((open) => {
      if (!open) resetQuiz();
      return !open;
    });
  };

  const advanceQuiz = (scoredPoint: boolean) => {
    if (scoredPoint) setCorrectCount((c) => c + 1);
    if (quizIndex + 1 >= quizItems.length) {
      setQuizDone(true);
    } else {
      setQuizIndex((i) => i + 1);
      setRevealed(false);
      setSelectedChoiceIdx(null);
    }
  };

  const currentItem = quizItems[quizIndex];
  const currentFields = (currentItem?.fields ?? {}) as Record<string, unknown>;
  const isChoiceCard = currentItem?.type === "mcq" || currentItem?.type === "choice";
  const choiceOptions = useMemo(
    () => (isChoiceCard ? normalizeChoiceOptions(currentFields) : []),
    [isChoiceCard, currentFields],
  );

  return (
    <section className="cb-block cb-deck-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker">
            <Layers size={13} aria-hidden />
            <span>Course Quiz Deck</span>
          </div>
          <h3 className="cb-title">
            <InlineMathText text={title} />
          </h3>
          {deckBreadcrumb && <div className="cb-deck-path">{deckBreadcrumb}</div>}
          {description && (
            <p className="cb-subtitle">
              <InlineMathText text={description} />
            </p>
          )}
        </div>

        <div className="cb-head-meta">
          <span className="cb-pill cb-tabular">
            {cardCount} {cardCount === 1 ? "card" : "cards"}
          </span>
          {installed ? (
            <span className="cb-pill cb-pill-success">
              <Check size={12} aria-hidden />
              <span>In your Decks</span>
            </span>
          ) : (
            <span className="cb-pill">Not added</span>
          )}
        </div>
      </header>

      {/* Live FSRS breakdown when installed */}
      {installed && status && (
        <div className="cb-deck-fsrs" aria-label="Deck study queue counts">
          <span className="cb-fsrs-stat">
            <span className="cb-fsrs-mark cb-fsrs-mark-new" aria-hidden />
            <span>{status.newCount} new</span>
          </span>
          <span className="cb-fsrs-stat">
            <span className="cb-fsrs-mark cb-fsrs-mark-learn" aria-hidden />
            <span>{status.learningCount} learning</span>
          </span>
          <span className="cb-fsrs-stat">
            <span className="cb-fsrs-mark cb-fsrs-mark-due" aria-hidden />
            <span>{status.dueCount} due</span>
          </span>
        </div>
      )}

      {/* Primary actions */}
      <div className="cb-deck-actions">
        {installed && status ? (
          <>
            <button
              type="button"
              className="cb-btn cb-btn-primary"
              onClick={() => navigate(`/study?deck=${encodeURIComponent(status.deckName)}`)}
            >
              <Play size={14} fill="currentColor" aria-hidden />
              <span>Study Now</span>
            </button>
            <button
              type="button"
              className="cb-btn"
              onClick={() => navigate(`/deck?name=${encodeURIComponent(status.deckName)}`)}
            >
              <FolderOpen size={14} aria-hidden />
              <span>Open Deck</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            className="cb-btn cb-btn-primary"
            disabled={installing}
            onClick={() => void handleInstall()}
          >
            {installing ? (
              <Loader2 size={14} className="animate-spin" aria-hidden />
            ) : (
              <Plus size={14} aria-hidden />
            )}
            <span>{installing ? "Adding…" : "Add to Decks"}</span>
          </button>
        )}

        {quizItems.length > 0 && (
          <button
            type="button"
            className="cb-btn"
            aria-expanded={quizOpen}
            onClick={handleToggleQuiz}
          >
            <Sparkles size={14} aria-hidden />
            <span>
              {quizOpen
                ? "Close Quick Quiz"
                : `Quick Quiz (${quizItems.length} ${quizItems.length === 1 ? "card" : "cards"})`}
            </span>
          </button>
        )}
      </div>

      {/* Sample cards preview (shown when Quick Quiz is collapsed) */}
      {!quizOpen && samplePreviews.length > 0 && (
        <div className="cb-deck-samples">
          <div className="cb-deck-samples-label">Sample cards inside this deck</div>
          {samplePreviews.map((sample, idx) => (
            <div key={idx} className="cb-deck-sample-row">
              <div style={{ minWidth: 0, flex: "1 1 auto" }}>
                <Markdown className="cb-md cb-md-inline">{sample.front}</Markdown>
              </div>
              <span className="cb-deck-sample-type">{cardTypeLabel(sample.type)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Inline Quick Quiz mini-drill */}
      {quizOpen && quizItems.length > 0 && (
        <div className="cb-quiz-panel" aria-label="Inline quick quiz">
          {quizDone ? (
            <div className="cb-quiz-summary">
              <div className="cb-kicker">
                <BookOpen size={13} aria-hidden />
                <span>Quick Quiz Complete</span>
              </div>
              <div className="cb-game-complete-score">
                {correctCount} / {quizItems.length}
              </div>
              <p className="cb-subtitle" style={{ marginTop: 0 }}>
                {installed
                  ? "This deck is already in your spaced-repetition queue whenever you want the full set."
                  : `Ready to lock all ${cardCount} cards into long-term FSRS memory?`}
              </p>
              <div className="cb-deck-actions" style={{ marginTop: 4 }}>
                <button type="button" className="cb-btn" onClick={resetQuiz}>
                  <RotateCcw size={14} aria-hidden />
                  <span>Try Again</span>
                </button>
                {!installed && (
                  <button
                    type="button"
                    className="cb-btn cb-btn-primary"
                    disabled={installing}
                    onClick={() => void handleInstall()}
                  >
                    {installing ? (
                      <Loader2 size={14} className="animate-spin" aria-hidden />
                    ) : (
                      <Plus size={14} aria-hidden />
                    )}
                    <span>Add Full Deck to Decks</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            currentItem && (
              <>
                <div className="cb-quiz-top">
                  <span>
                    Quick preview · Card {quizIndex + 1} of {quizItems.length}
                  </span>
                  <span>{correctCount} correct</span>
                </div>
                <div className="cb-quiz-bar" aria-hidden>
                  <div
                    className="cb-quiz-bar-fill"
                    style={{ width: `${((quizIndex + 1) / quizItems.length) * 100}%` }}
                  />
                </div>

                {/* Card body by type */}
                {isChoiceCard ? (
                  <>
                    <div className="cb-ex-prompt">
                      <Markdown className="cb-md">
                        {String(currentFields.prompt ?? currentFields.question ?? "")}
                      </Markdown>
                    </div>
                    <div className="cb-ex-options">
                      {choiceOptions.map((opt, idx) => {
                        const isPicked = selectedChoiceIdx === idx;
                        let state: "idle" | "correct" | "wrong" = "idle";
                        if (selectedChoiceIdx !== null) {
                          if (opt.isCorrect) state = "correct";
                          else if (isPicked) state = "wrong";
                        }
                        return (
                          <button
                            key={idx}
                            type="button"
                            className="cb-ex-option"
                            data-state={state}
                            disabled={selectedChoiceIdx !== null}
                            onClick={() => setSelectedChoiceIdx(idx)}
                          >
                            <span className="cb-ex-key" aria-hidden>
                              {opt.letter}
                            </span>
                            <span className="cb-ex-option-body">
                              <Markdown className="cb-md cb-md-inline">{opt.label}</Markdown>
                            </span>
                            {state === "correct" && (
                              <CheckCircle2
                                size={16}
                                className="cb-ex-option-icon"
                                style={{ color: "var(--cb-sage)" }}
                                aria-hidden
                              />
                            )}
                            {state === "wrong" && (
                              <XCircle
                                size={16}
                                className="cb-ex-option-icon"
                                style={{ color: "var(--cb-rose)" }}
                                aria-hidden
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {selectedChoiceIdx !== null && (
                      <>
                        {(() => {
                          const chosen = choiceOptions[selectedChoiceIdx];
                          const isCorrect = Boolean(chosen?.isCorrect);
                          const detail =
                            chosen?.why ??
                            (typeof currentFields.explanation === "string" ? currentFields.explanation : null) ??
                            (isCorrect ? "Correct!" : "Check the highlighted answer above.");
                          return (
                            <>
                              <div className="cb-feedback" data-tone={isCorrect ? "correct" : "wrong"}>
                                {isCorrect ? (
                                  <CheckCircle2 size={16} className="cb-feedback-icon" aria-hidden />
                                ) : (
                                  <XCircle size={16} className="cb-feedback-icon" aria-hidden />
                                )}
                                <div className="cb-feedback-body">
                                  <Markdown className="cb-md cb-md-inline">{detail}</Markdown>
                                </div>
                              </div>
                              <div className="cb-deck-actions">
                                <button
                                  type="button"
                                  className="cb-btn cb-btn-primary"
                                  onClick={() => advanceQuiz(isCorrect)}
                                >
                                  <span>{quizIndex + 1 >= quizItems.length ? "Finish Quiz" : "Next Card"}</span>
                                  <ArrowRight size={14} aria-hidden />
                                </button>
                              </div>
                            </>
                          );
                        })()}
                      </>
                    )}
                  </>
                ) : currentItem.type === "cloze" ? (
                  <>
                    <div className="cb-ex-prompt">
                      <Markdown className="cb-md">
                        {formatClozeText(String(currentFields.text ?? ""), revealed)}
                      </Markdown>
                    </div>
                    {!revealed ? (
                      <div className="cb-deck-actions">
                        <button
                          type="button"
                          className="cb-btn cb-btn-primary"
                          onClick={() => setRevealed(true)}
                        >
                          <Eye size={14} aria-hidden />
                          <span>Reveal Blanks</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        {typeof currentFields.explanation === "string" && currentFields.explanation.trim() && (
                          <div className="cb-quiz-answer-well">
                            <Markdown className="cb-md">{currentFields.explanation}</Markdown>
                          </div>
                        )}
                        <div className="cb-deck-actions">
                          <button
                            type="button"
                            className="cb-btn"
                            onClick={() => advanceQuiz(false)}
                          >
                            <span>Need Review</span>
                          </button>
                          <button
                            type="button"
                            className="cb-btn cb-btn-primary"
                            onClick={() => advanceQuiz(true)}
                          >
                            <Check size={14} aria-hidden />
                            <span>Got It</span>
                          </button>
                        </div>
                      </>
                    )}
                  </>
                ) : (
                  /* Basic flip card */
                  <>
                    <div className="cb-ex-prompt">
                      <Markdown className="cb-md">{String(currentFields.front ?? "")}</Markdown>
                    </div>
                    {!revealed ? (
                      <div className="cb-deck-actions">
                        <button
                          type="button"
                          className="cb-btn cb-btn-primary"
                          onClick={() => setRevealed(true)}
                        >
                          <Eye size={14} aria-hidden />
                          <span>Show Answer</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="cb-quiz-answer-well">
                          <Markdown className="cb-md">{String(currentFields.back ?? "")}</Markdown>
                          {typeof currentFields.extra === "string" && currentFields.extra.trim() && (
                            <div
                              style={{
                                marginTop: 10,
                                paddingTop: 8,
                                borderTop: "1px solid var(--et-hairline)",
                                color: "var(--muted-foreground)",
                              }}
                            >
                              <Markdown className="cb-md">{currentFields.extra}</Markdown>
                            </div>
                          )}
                        </div>
                        <div className="cb-deck-actions">
                          <button
                            type="button"
                            className="cb-btn"
                            onClick={() => advanceQuiz(false)}
                          >
                            <span>Need Review</span>
                          </button>
                          <button
                            type="button"
                            className="cb-btn cb-btn-primary"
                            onClick={() => advanceQuiz(true)}
                          >
                            <Check size={14} aria-hidden />
                            <span>Got It</span>
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </>
            )
          )}
        </div>
      )}
    </section>
  );
}
