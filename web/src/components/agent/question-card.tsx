// Inline interactive question card for ACP form elicitations and the built-in ask_question tool.
import { useEffect, useRef, useState } from "react";
import { Check, PencilLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { QuestionField, QuestionPrompt, QuestionResponse, QuestionValue, ToolItem } from "@/lib/agent";

export type AnswerQuestion = (item: ToolItem, response: QuestionResponse) => Promise<boolean>;

interface FormState {
  single: Record<string, string>;
  multi: Record<string, string[]>;
  other: Record<string, string>;
  otherOpen: Record<string, boolean>;
  text: Record<string, string>;
  number: Record<string, string>;
  bool: Record<string, boolean | undefined>;
}

const CHAT_ROOT = "[data-agent-tab], [data-minimi-chat]";

const OVERLAY_SELECTOR =
  'dialog[open], [role="dialog"][data-state="open"]:not([data-minimi-chat]), [data-slot="popover-content"], [role="menu"][data-state="open"]';

function initialState(prompt?: QuestionPrompt): FormState {
  const state: FormState = { single: {}, multi: {}, other: {}, otherOpen: {}, text: {}, number: {}, bool: {} };
  if (!prompt) return state;
  for (const field of prompt.fields) {
    if (field.kind === "single" && field.defaultValue !== undefined) state.single[field.key] = field.defaultValue;
    else if (field.kind === "multi" && field.defaultValue !== undefined) state.multi[field.key] = [...field.defaultValue];
    else if (field.kind === "text" && field.defaultValue !== undefined) state.text[field.key] = field.defaultValue;
    else if (field.kind === "number" && field.defaultValue !== undefined) state.number[field.key] = String(field.defaultValue);
    else if (field.kind === "boolean" && field.defaultValue !== undefined) state.bool[field.key] = field.defaultValue;
  }
  return state;
}

function isFieldAnswered(field: QuestionField, state: FormState): boolean {
  if (field.kind === "single") {
    return Boolean(state.single[field.key]) || Boolean(field.otherKey && state.other[field.otherKey]?.trim());
  }
  if (field.kind === "multi") {
    return (state.multi[field.key]?.length ?? 0) > 0 || Boolean(field.otherKey && state.other[field.otherKey]?.trim());
  }
  if (field.kind === "text") {
    return (state.text[field.key]?.length ?? 0) > 0;
  }
  if (field.kind === "number") {
    const raw = (state.number[field.key] ?? "").trim();
    if (!raw) return false;
    const n = Number(raw);
    return Number.isFinite(n) && (!field.integer || Number.isInteger(n));
  }
  return typeof state.bool[field.key] === "boolean";
}

function isFieldValid(field: QuestionField, state: FormState): boolean {
  if (field.kind === "single") {
    return !field.required || isFieldAnswered(field, state);
  }
  if (field.kind === "multi") {
    const selected = state.multi[field.key]?.length ?? 0;
    const hasOther = Boolean(field.otherKey && state.other[field.otherKey]?.trim());
    const total = selected + (hasOther ? 1 : 0);
    if (field.maxItems !== undefined && selected > field.maxItems) return false;
    if (total > 0 && field.minItems !== undefined && total < field.minItems) return false;
    return !field.required || total > 0;
  }
  if (field.kind === "text") {
    const val = state.text[field.key] ?? "";
    if (!val.length) return !field.required;
    if (field.minLength !== undefined && val.length < field.minLength) return false;
    if (field.maxLength !== undefined && val.length > field.maxLength) return false;
    return true;
  }
  if (field.kind === "number") {
    const raw = (state.number[field.key] ?? "").trim();
    if (!raw) return !field.required;
    const n = Number(raw);
    if (!Number.isFinite(n)) return false;
    if (field.integer && !Number.isInteger(n)) return false;
    if (field.minimum !== undefined && n < field.minimum) return false;
    if (field.maximum !== undefined && n > field.maximum) return false;
    return true;
  }
  return !field.required || typeof state.bool[field.key] === "boolean";
}

function buildContent(prompt: QuestionPrompt, state: FormState): Record<string, QuestionValue> {
  const content: Record<string, QuestionValue> = {};
  for (const field of prompt.fields) {
    if (field.kind === "single") {
      const other = field.otherKey ? (state.other[field.otherKey] ?? "").trim() : "";
      if (other && field.otherKey) {
        content[field.otherKey] = other;
      } else if (state.single[field.key]) {
        content[field.key] = state.single[field.key];
      }
    } else if (field.kind === "multi") {
      const selected = state.multi[field.key] ?? [];
      const other = field.otherKey ? (state.other[field.otherKey] ?? "").trim() : "";
      if (selected.length > 0) content[field.key] = selected;
      if (other && field.otherKey) content[field.otherKey] = other;
    } else if (field.kind === "text") {
      const val = state.text[field.key] ?? "";
      if (val.length > 0) content[field.key] = val;
    } else if (field.kind === "number") {
      const raw = (state.number[field.key] ?? "").trim();
      if (raw) {
        const n = Number(raw);
        if (Number.isFinite(n)) content[field.key] = n;
      }
    } else if (field.kind === "boolean") {
      const b = state.bool[field.key];
      if (typeof b === "boolean") content[field.key] = b;
    }
  }
  return content;
}

function isEditableTarget(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if ((el as HTMLElement).isContentEditable === true) return true;
  return el.closest("input, textarea, select, [contenteditable], .cm-editor") !== null;
}

/** What the user has typed in a field, ignoring an editor's placeholder. */
function typedText(el: Element): string {
  const cm = el.closest(".cm-editor");
  if (cm) return cm.querySelector(".cm-placeholder") ? "" : (cm.querySelector(".cm-content")?.textContent ?? "");
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value;
  return el.textContent ?? "";
}

/** Whether keys pressed with `active` focused belong to this card's chat. With nothing focused, only a chat that is the page (not the side panel or minimi beside another page) claims them. */
function ownsFocus(cardEl: HTMLElement, active: Element | null): boolean {
  if (!active || active === document.body || active === document.documentElement) return !cardEl.closest("[data-agent-panel], [data-minimi-chat]");
  return (cardEl.closest(CHAT_ROOT) ?? cardEl).contains(active);
}

function tabShortLabel(field: QuestionField): string | undefined {
  if ((field.kind === "single" || field.kind === "multi") && field.header) return field.header;
  if (field.title && field.title.length <= 24) return field.title;
  return undefined;
}

const inputCls =
  "h-9 w-full min-w-0 rounded-[10px] border border-[var(--et-tile-border)] bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground/70 outline-ring focus-visible:outline-2 pointer-coarse:h-11";

export function QuestionCard({
  item,
  onAnswer,
  bubble = false,
}: {
  item: ToolItem;
  onAnswer: AnswerQuestion;
  bubble?: boolean;
}) {
  const { t, fmtNumber } = useI18n();
  const prompt = item.question;
  const fields = prompt?.fields ?? [];
  const multiStep = fields.length > 1;

  const [state, setState] = useState<FormState>(() => initialState(prompt));
  const [step, setStep] = useState(0);
  const [sent, setSent] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const sendingRef = useRef(false);
  const otherInputRef = useRef<HTMLInputElement>(null);

  const activeIndex = fields.length > 0 ? Math.min(step, fields.length - 1) : 0;
  const activeField = fields[activeIndex];
  const isLoneSingle = !multiStep && activeField?.kind === "single";
  const isLoneBool = !multiStep && activeField?.kind === "boolean";
  const activeOtherKey = activeField && (activeField.kind === "single" || activeField.kind === "multi") ? activeField.otherKey : undefined;
  const activeOtherText = activeOtherKey ? (state.other[activeOtherKey] ?? "") : "";
  const isOtherExpanded = Boolean(activeField && activeOtherKey && (state.otherOpen[activeField.key] || activeOtherText.length > 0));
  const formValid = fields.length > 0 && fields.every((f) => isFieldValid(f, state));
  const canSubmit = formValid && !(isLoneSingle && isOtherExpanded && !activeOtherText.trim());

  const submit = async (response: QuestionResponse) => {
    if (sendingRef.current || sent) return;
    sendingRef.current = true;
    setSent(true);
    try {
      const ok = await onAnswer(item, response);
      if (!ok) {
        sendingRef.current = false;
        setSent(false);
      }
    } catch {
      sendingRef.current = false;
      setSent(false);
    }
  };

  const submitCurrentForm = () => {
    if (!prompt || !canSubmit || sendingRef.current || sent) return;
    void submit({ action: "accept", content: buildContent(prompt, state) });
  };

  const advanceAfterAnswer = (nextState: FormState) => {
    if (!multiStep) return;
    const nextUnanswered = fields.findIndex((f, i) => i > activeIndex && !isFieldAnswered(f, nextState));
    if (nextUnanswered >= 0) setStep(nextUnanswered);
  };

  const pickSingle = (field: Extract<QuestionField, { kind: "single" }>, value: string) => {
    if (sendingRef.current || sent) return;
    if (isLoneSingle) {
      setState((prev) => ({
        ...prev,
        single: { ...prev.single, [field.key]: value },
        ...(field.otherKey ? { other: { ...prev.other, [field.otherKey]: "" } } : {}),
        otherOpen: { ...prev.otherOpen, [field.key]: false },
      }));
      void submit({ action: "accept", content: { [field.key]: value } });
      return;
    }
    const nextState: FormState = {
      ...state,
      single: { ...state.single, [field.key]: value },
      ...(field.otherKey ? { other: { ...state.other, [field.otherKey]: "" } } : {}),
      otherOpen: { ...state.otherOpen, [field.key]: false },
    };
    setState(nextState);
    advanceAfterAnswer(nextState);
  };

  const toggleMulti = (field: Extract<QuestionField, { kind: "multi" }>, value: string) => {
    if (sendingRef.current || sent) return;
    setState((prev) => {
      const cur = prev.multi[field.key] ?? [];
      const exists = cur.includes(value);
      if (!exists && field.maxItems !== undefined && cur.length >= field.maxItems) return prev;
      const next = exists ? cur.filter((v) => v !== value) : [...cur, value];
      return { ...prev, multi: { ...prev.multi, [field.key]: next } };
    });
  };

  const pickBool = (field: Extract<QuestionField, { kind: "boolean" }>, value: boolean) => {
    if (sendingRef.current || sent) return;
    if (isLoneBool) {
      setState((prev) => ({ ...prev, bool: { ...prev.bool, [field.key]: value } }));
      void submit({ action: "accept", content: { [field.key]: value } });
      return;
    }
    const nextState: FormState = { ...state, bool: { ...state.bool, [field.key]: value } };
    setState(nextState);
    advanceAfterAnswer(nextState);
  };

  const openOther = (fieldKey: string) => {
    setState((prev) => ({
      ...prev,
      otherOpen: { ...prev.otherOpen, [fieldKey]: true },
    }));
    requestAnimationFrame(() => otherInputRef.current?.focus());
  };

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (sent || sendingRef.current || e.defaultPrevented || e.isComposing || e.repeat || !activeField) return;
    const cardEl = cardRef.current;
    if (!cardEl?.isConnected || cardEl.closest("[inert], [aria-hidden='true']") || cardEl.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
    if (document.querySelector(OVERLAY_SELECTOR)) return;

    // Only the chat that shows the card takes its keys: focus elsewhere (Study, a note) keeps its own shortcuts.
    const active = document.activeElement;
    if (!ownsFocus(cardEl, active)) return;
    // Concurrent questions in one chat must not answer each other.
    const cards = cardEl.closest(CHAT_ROOT)?.querySelectorAll("[data-agent-question]");
    if (cards && cards.length > 1 && !cardEl.contains(active)) return;
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      if ((!isEditableTarget(active) || cardEl.contains(active)) && canSubmit) {
        e.preventDefault();
        submitCurrentForm();
      }
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    if (isEditableTarget(active)) return;
    if (e.key >= "1" && e.key <= "9") {
      const idx = Number(e.key) - 1;
      if (activeField.kind === "single" && idx < activeField.options.length) {
        e.preventDefault();
        pickSingle(activeField, activeField.options[idx].value);
      } else if (activeField.kind === "multi" && idx < activeField.options.length) {
        e.preventDefault();
        toggleMulti(activeField, activeField.options[idx].value);
      } else if (activeField.kind === "boolean" && idx < 2) {
        e.preventDefault();
        pickBool(activeField, idx === 0);
      }
    }
  };

  // Take focus when it already sits in this chat with nothing typed, so the number keys work right away; hand it back once answered.
  const shown = fields.length > 0;
  useEffect(() => {
    const cardEl = cardRef.current;
    const active = document.activeElement;
    const root = cardEl?.closest(CHAT_ROOT);
    if (!shown || !cardEl || !root || !(active instanceof HTMLElement) || !root.contains(active) || cardEl.contains(active)) return;
    if (active.closest("[data-agent-question]") || (isEditableTarget(active) && typedText(active).trim())) return;
    cardEl.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (!active.isConnected || (now && now !== document.body && !cardEl.contains(now))) return;
      active.focus({ preventScroll: true });
    };
  }, [shown]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!prompt || !fields.length || !activeField) return null;

  const fieldHeading = activeField.title || (!multiStep ? prompt.message : activeField.key);
  const fieldHeader =
    (activeField.kind === "single" || activeField.kind === "multi") && activeField.header && activeField.header !== fieldHeading
      ? activeField.header
      : !multiStep && prompt.title && prompt.title !== fieldHeading
        ? prompt.title
        : undefined;
  const introMessage =
    prompt.message &&
    prompt.message !== fieldHeading &&
    prompt.message !== activeField.description &&
    prompt.message !== fieldHeader
      ? prompt.message
      : undefined;

  const otherLabel =
    (activeField.kind === "single" || activeField.kind === "multi") &&
    activeField.otherTitle &&
    activeField.otherTitle.trim().toLowerCase() !== "other"
      ? activeField.otherTitle
      : t("agent.question.other");
  const showSubmit = !isLoneBool && (!isLoneSingle || isOtherExpanded);

  const stepBody = (
    <>
      {fieldHeader && (
        <div className="mb-1 text-[12px] font-medium text-muted-foreground [overflow-wrap:anywhere]">{fieldHeader}</div>
      )}
      <p id={`q-${item.id}`} className="text-sm leading-snug font-medium text-pretty text-foreground [overflow-wrap:anywhere]">
        {fieldHeading}
      </p>
      {activeField.description && activeField.description !== fieldHeading && (
        <p className="mt-1 text-[13px] leading-snug text-muted-foreground text-pretty [overflow-wrap:anywhere]">
          {activeField.description}
        </p>
      )}
      {activeField.kind === "multi" && (
        <p className="mt-1 text-[12px] text-muted-foreground">{t("agent.question.multiHint")}</p>
      )}

      {(activeField.kind === "single" || activeField.kind === "multi") && (
        <div className="mt-3 flex flex-col gap-1.5">
          {activeField.options.map((opt, idx) => {
            const selected =
              activeField.kind === "single"
                ? state.single[activeField.key] === opt.value && !activeOtherText.trim()
                : (state.multi[activeField.key] ?? []).includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                disabled={sent}
                aria-pressed={selected}
                aria-keyshortcuts={idx < 9 ? String(idx + 1) : undefined}
                data-question-option={opt.value}
                onClick={() =>
                  activeField.kind === "single"
                    ? pickSingle(activeField, opt.value)
                    : toggleMulti(activeField, opt.value)
                }
                className={cn(
                  "flex min-h-[40px] w-full max-w-full items-start gap-2.5 rounded-[12px] border px-3 py-2 text-left transition-colors outline-ring focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-55 pointer-coarse:min-h-[44px]",
                  selected
                    ? "border-primary/60 bg-primary/[0.08]"
                    : "border-[var(--et-tile-border)] bg-background/60 hover:border-foreground/25 hover:bg-accent/55",
                )}
              >
                {activeField.kind === "multi" ? (
                  <span
                    aria-hidden
                    className={cn(
                      "mt-[3px] flex size-[15px] shrink-0 items-center justify-center rounded-[4px] border transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-foreground/30 bg-background",
                    )}
                  >
                    {selected && <Check className="size-3" strokeWidth={2.6} />}
                  </span>
                ) : (
                  <span
                    aria-hidden
                    className={cn(
                      "mt-[1px] flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-medium tabular-nums transition-colors",
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-[var(--et-tile-border)] bg-background text-muted-foreground",
                    )}
                  >
                    {selected ? <Check className="size-3" strokeWidth={2.5} /> : fmtNumber(idx + 1)}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[13.5px] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
                      {opt.label}
                    </span>
                    {opt.recommended && (
                      <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] leading-tight font-medium text-foreground">
                        {t("agent.question.recommended")}
                      </span>
                    )}
                  </span>
                  {opt.description && (
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">
                      {opt.description}
                    </span>
                  )}
                  {opt.preview && (
                    <pre className="mt-1.5 max-h-28 overflow-auto rounded-lg bg-muted/80 px-2 py-1 font-mono text-[11px] break-words whitespace-pre-wrap text-foreground/80">
                      {opt.preview}
                    </pre>
                  )}
                </span>
              </button>
            );
          })}

          {activeOtherKey && (
            isOtherExpanded ? (
              <div className="mt-0.5 flex flex-col gap-1.5 rounded-[12px] border border-primary/50 bg-background/80 px-3 py-2">
                <label className="text-[12px] font-medium text-muted-foreground" htmlFor={`q-other-${item.id}-${activeField.key}`}>
                  {otherLabel}
                </label>
                <input
                  ref={otherInputRef}
                  id={`q-other-${item.id}-${activeField.key}`}
                  type="text"
                  disabled={sent}
                  value={activeOtherText}
                  placeholder={activeField.otherPlaceholder || t("agent.question.otherPlaceholder")}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setState((prev) => ({
                      ...prev,
                      ...(activeField.kind === "single" && nextVal.trim() ? { single: { ...prev.single, [activeField.key]: "" } } : {}),
                      other: { ...prev.other, [activeOtherKey]: nextVal },
                    }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      e.stopPropagation();
                      setState((prev) => ({
                        ...prev,
                        other: { ...prev.other, [activeOtherKey]: "" },
                        otherOpen: { ...prev.otherOpen, [activeField.key]: false },
                      }));
                    } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (isLoneSingle && activeOtherText.trim()) {
                        void submit({ action: "accept", content: { [activeOtherKey]: activeOtherText.trim() } });
                      } else if (multiStep && activeIndex < fields.length - 1 && isFieldValid(activeField, state)) {
                        setStep(activeIndex + 1);
                      } else if (canSubmit) {
                        submitCurrentForm();
                      }
                    }
                  }}
                  className={inputCls}
                />
              </div>
            ) : (
              <button
                type="button"
                disabled={sent}
                data-question-other
                onClick={() => openOther(activeField.key)}
                className="flex min-h-[40px] w-full max-w-full items-center gap-2.5 rounded-[12px] border border-dashed border-[var(--et-tile-border)] bg-background/40 px-3 py-2 text-left text-[13.5px] text-muted-foreground transition-colors outline-ring hover:border-foreground/25 hover:bg-accent/45 hover:text-foreground focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-55 pointer-coarse:min-h-[44px]"
              >
                <PencilLine className="size-3.5 shrink-0 opacity-75" aria-hidden />
                <span className="min-w-0 truncate">{otherLabel}</span>
              </button>
            )
          )}
        </div>
      )}

      {activeField.kind === "text" && (
        <div className="mt-3">
          <input
            type={
              activeField.format === "email"
                ? "email"
                : activeField.format === "uri"
                  ? "url"
                  : activeField.format === "date"
                    ? "date"
                    : "text"
            }
            disabled={sent}
            value={state.text[activeField.key] ?? ""}
            minLength={activeField.minLength}
            maxLength={activeField.maxLength}
            placeholder={t("agent.question.otherPlaceholder")}
            aria-label={fieldHeading}
            onChange={(e) => setState((prev) => ({ ...prev, text: { ...prev.text, [activeField.key]: e.target.value } }))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (multiStep && activeIndex < fields.length - 1 && isFieldValid(activeField, state)) setStep(activeIndex + 1);
                else if (canSubmit) submitCurrentForm();
              }
            }}
            className={inputCls}
          />
        </div>
      )}

      {activeField.kind === "number" && (
        <div className="mt-3">
          <input
            type="number"
            disabled={sent}
            step={activeField.integer ? 1 : "any"}
            min={activeField.minimum}
            max={activeField.maximum}
            value={state.number[activeField.key] ?? ""}
            aria-label={fieldHeading}
            onChange={(e) => setState((prev) => ({ ...prev, number: { ...prev.number, [activeField.key]: e.target.value } }))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                if (multiStep && activeIndex < fields.length - 1 && isFieldValid(activeField, state)) setStep(activeIndex + 1);
                else if (canSubmit) submitCurrentForm();
              }
            }}
            className={inputCls}
          />
        </div>
      )}

      {activeField.kind === "boolean" && (
        <div className="mt-3 flex flex-wrap gap-2">
          {([true, false] as const).map((val, idx) => {
            const selected = state.bool[activeField.key] === val;
            return (
              <button
                key={String(val)}
                type="button"
                disabled={sent}
                aria-pressed={selected}
                aria-keyshortcuts={String(idx + 1)}
                data-question-bool={String(val)}
                onClick={() => pickBool(activeField, val)}
                className={cn(
                  "flex min-h-[40px] flex-1 basis-[7rem] items-center justify-center gap-2 rounded-[12px] border px-3 py-2 text-[13.5px] font-medium transition-colors outline-ring focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-55 pointer-coarse:min-h-[44px]",
                  selected
                    ? "border-primary/60 bg-primary/[0.08] text-foreground"
                    : "border-[var(--et-tile-border)] bg-background/60 text-foreground hover:border-foreground/25 hover:bg-accent/55",
                )}
              >
                {selected && <Check className="size-3.5 text-primary" strokeWidth={2.4} aria-hidden />}
                <span>{val ? t("agent.question.yes") : t("agent.question.no")}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );

  return (
    <div
      ref={cardRef}
      className={cn("p-4 outline-none", !bubble && "rounded-[20px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]")}
      role="alertdialog"
      tabIndex={-1}
      aria-label={t("agent.question.cardAria")}
      aria-describedby={`q-${item.id}`}
      data-agent-question
    >
      {introMessage && (
        <p className="mb-2 text-[13px] leading-snug text-muted-foreground [overflow-wrap:anywhere]">{introMessage}</p>
      )}

      {multiStep && (
        <div
          className="mb-3 flex flex-wrap items-center gap-1"
          role="tablist"
          aria-label={t("agent.question.stepOf", { current: fmtNumber(activeIndex + 1), total: fmtNumber(fields.length) })}
        >
          {fields.map((f, idx) => {
            const answered = isFieldAnswered(f, state);
            const active = idx === activeIndex;
            const short = tabShortLabel(f);
            return (
              <button
                key={f.key}
                id={`q-tab-${item.id}-${idx}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={`q-panel-${item.id}`}
                data-question-step={idx}
                onClick={() => setStep(idx)}
                className={cn(
                  "inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] leading-none font-medium transition-colors outline-ring focus-visible:outline-2 pointer-coarse:min-h-9",
                  active
                    ? "border-primary/55 bg-primary/10 text-foreground"
                    : "border-[var(--et-tile-border)] bg-background/50 text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                )}
              >
                <span className="tabular-nums">{fmtNumber(idx + 1)}</span>
                {short && <span className="max-w-[11rem] truncate">{short}</span>}
                {answered && <Check className="size-3 shrink-0 text-primary" strokeWidth={2.4} aria-hidden />}
              </button>
            );
          })}
        </div>
      )}

      {multiStep ? (
        <div id={`q-panel-${item.id}`} role="tabpanel" aria-labelledby={`q-tab-${item.id}-${activeIndex}`}>
          {stepBody}
        </div>
      ) : (
        stepBody
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {multiStep && activeIndex > 0 && (
            <Button type="button" size="sm" variant="ghost" disabled={sent} onClick={() => setStep((s) => Math.max(0, s - 1))}>
              {t("agent.question.back")}
            </Button>
          )}
          {multiStep && activeIndex < fields.length - 1 && (
            <Button type="button" size="sm" variant="outline" disabled={sent} onClick={() => setStep((s) => Math.min(fields.length - 1, s + 1))}>
              {t("agent.question.next")}
            </Button>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" disabled={sent} data-question-skip onClick={() => void submit({ action: "decline" })}>
            {t("agent.question.skip")}
          </Button>
          {showSubmit && (
            <Button type="button" size="sm" variant="default" disabled={sent || !canSubmit} data-question-submit onClick={submitCurrentForm}>
              {t("agent.question.submit")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
