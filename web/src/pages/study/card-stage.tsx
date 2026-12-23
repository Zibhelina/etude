import type { StudyBatch } from "@/lib/study-batch";
import { useEffect, useLayoutEffect, type ReactNode } from "react";
import { Loader2, MessageSquareText, RotateCcw } from "lucide-react";
import type { CardFrameHandle, CardPrompt, CardResult } from "@/components/card-frame";
import { ChatGptReauthNotice, isChatGptReauthError } from "@/components/settings-chatgpt";
import type { StudyCard } from "@/lib/api";
import { cn } from "@/lib/utils";
import { KEYBOARD_LIFT_EVENT } from "@/lib/device";
import { studyScroller, Feedback, Thread, Verdict } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import type { StudyChat } from "./use-study-chat";

interface LayoutOptions {
  rootRef: React.RefObject<HTMLDivElement | null>;
  slotRef: React.RefObject<HTMLDivElement | null>;
  frame: React.RefObject<CardFrameHandle | null>;
  cardEls: React.RefObject<Map<string, HTMLDivElement>>;
  showRatings: boolean;
  stickyPrompt: CardPrompt | null;
  setStuck: React.Dispatch<React.SetStateAction<boolean>>;
  currentKey: string | null;
  staged: boolean;
}

export function useStageLayout({ rootRef, slotRef, frame, cardEls, showRatings, stickyPrompt, setStuck, currentKey, staged }: LayoutOptions) {
  const scroller = () => studyScroller(rootRef.current);
  const headerH = () => rootRef.current?.querySelector<HTMLElement>(".st-top")?.offsetHeight ?? 64;
  const scrollY = () => scroller()?.scrollTop ?? window.scrollY;
  const viewTop = () => scroller()?.getBoundingClientRect().top ?? 0;
  // Reserve the measured strip: two rows and translated captions have no fixed height.
  useLayoutEffect(() => {
    const root = rootRef.current, slot = slotRef.current;
    if (!root || !slot || !showRatings) return;
    const measure = () => root.style.setProperty("--guide-height", `${slot.offsetHeight + 16}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    return () => { observer.disconnect(); root.style.removeProperty("--guide-height"); };
  }, [showRatings]);
  useEffect(() => {
    if (!stickyPrompt) {
      setStuck(false);
      return;
    }
    const check = () => {
      const iframe = frame.current?.frameElement();
      if (!iframe) return setStuck(false);
      if (scrollY() <= 4) return setStuck(false);
      const headerBottom = viewTop() + headerH();
      const promptBottom = iframe.getBoundingClientRect().top + stickyPrompt.bottom;
      setStuck((was) => (was ? promptBottom <= headerBottom + 10 : promptBottom <= headerBottom + 2));
    };
    check();
    const target: EventTarget = scroller() ?? window;
    target.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => {
      target.removeEventListener("scroll", check);
      window.removeEventListener("resize", check);
    };
  }, [stickyPrompt, currentKey]);
  // The picture takes the height from under the pinned question to the field: measured again as the keyboard
  // comes up (the field rides up with it before the page shrinks, see native-shell.ts) and as the page resizes.
  useEffect(() => {
    const handle = frame.current;
    if (!staged || !currentKey) return;
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const cardEl = cardEls.current.get(currentKey);
        const iframe = handle?.frameElement();
        const slot = slotRef.current;
        if (!cardEl || !iframe || !slot) return;
        const keyboardTop = parseFloat(document.documentElement.style.getPropertyValue("--keyboard-top")) || window.innerHeight;
        const fieldTop = Math.min(window.innerHeight, keyboardTop) - slot.offsetHeight;
        const top = iframe.getBoundingClientRect().top;
        const under = cardEl.getBoundingClientRect().bottom - iframe.getBoundingClientRect().bottom;
        handle?.stage(Math.floor(fieldTop - top - under));
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(slotRef.current ?? document.body);
    window.addEventListener("resize", fit);
    window.addEventListener(KEYBOARD_LIFT_EVENT, fit);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", fit);
      window.removeEventListener(KEYBOARD_LIFT_EVENT, fit);
      handle?.stage(null);
    };
  }, [staged, currentKey]);
}

export function CardFeedback({
  card, result, paper, verdictShown, exiting, feedback, fun, followUp, hasAsk,
  feedbackReady, attemptId, batch, askFeedback, anotherVariant, canvas = false, reference,
}: {
  card: StudyCard;
  result: CardResult;
  paper: boolean;
  verdictShown: string | null;
  exiting: boolean;
  feedback: { text?: string; loading?: boolean; error?: string } | null;
  fun: boolean;
  followUp: StudyChat;
  hasAsk: boolean;
  feedbackReady: boolean;
  attemptId: number | null;
  batch?: StudyBatch;
  askFeedback(id: number): void;
  anotherVariant(): void;
  /** A long answer on a phone: the verdict sits under what was written, with who gave it across from it. */
  canvas?: boolean;
  /** The written-out answer to compare with, kept above whatever is asked about it next. */
  reference?: ReactNode;
}) {
  const { t } = useI18n();
  const { fbRef, padRef, chat } = followUp;
  const gradedBy = verdictShown && result.grade.grader.kind === "ai" && result.grade.grader.model ? t("study.result.gradedBy", { model: result.grade.grader.model.split("/").pop() ?? "" }) : null;
  return (
    <section className={cn("flex flex-col gap-4", canvas && "st-canvas-verdict", exiting && "st-fade-out")}>
      {canvas && verdictShown && (
        <div className="flex flex-wrap items-center gap-2.5">
          <Verdict verdict={verdictShown} score={result.grade.score} />
          {gradedBy && <span className="ml-auto min-w-0 truncate text-[12.5px] text-muted-foreground">{gradedBy}</span>}
        </div>
      )}
      {paper && verdictShown && <div><Verdict verdict={verdictShown} score={result.grade.score} /></div>}
      {(result.grade.adaptive?.reason || (gradedBy && !canvas)) && (
        <div className="st-rise flex flex-wrap gap-x-3 text-xs text-muted-foreground">
          {result.grade.adaptive?.reason && <span>{t("study.result.pickedForYou", { reason: result.grade.adaptive.reason })}</span>}
          {gradedBy && !canvas && <span className="truncate">{gradedBy}</span>}
        </div>
      )}
      {result.grade.selfReview && result.grade.grader.error && (
        <details className="text-sm text-muted-foreground">
          <summary className="cursor-pointer">{t("agent.confirm.details")}</summary>
          <p className="break-words">{result.grade.grader.error.slice(0, 300)}</p>
        </details>
      )}
      {feedback?.loading && (
        <div className="st-rise flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {fun ? t("study.feedback.writingFun") : t("study.feedback.writing")}</div>
      )}
      {feedback?.text && <Feedback ref={fbRef} text={feedback.text} fun={fun} />}
      {feedback?.error &&
        (isChatGptReauthError(feedback.error) ? (
          <ChatGptReauthNotice message={feedback.error} />
        ) : (
          <div className="text-sm text-danger">{t("study.feedback.failed", { error: feedback.error })}</div>
        ))}
      {reference}
      {hasAsk && <Thread msgs={chat} fun={fun} />}
      {(feedbackReady && !result.grade.selfReview && !feedback && attemptId && card.showVerdict !== false) || (card.generated && !batch) || card.source ? (
        <div className="st-rise flex flex-wrap items-center gap-2">
          {feedbackReady && !result.grade.selfReview && !feedback && attemptId && card.showVerdict !== false && (
            <button className="st-chip inline-flex items-center gap-1.5" onClick={() => askFeedback(attemptId)}>
              <MessageSquareText className="size-4" /> {card.grader === "self" ? t("study.feedback.explainCard") : t("study.feedback.explainAnswer")}
            </button>
          )}
          {card.generated && !batch && (
            <button className="st-chip inline-flex items-center gap-1.5" onClick={anotherVariant}>
              <RotateCcw className="size-4" /> {t("study.action.tryAnotherVariant")}
            </button>
          )}
          {card.source && <span className="w-full text-xs text-muted-foreground sm:ml-auto sm:w-auto">{t("study.result.source", { source: card.source })}</span>}
        </div>
      ) : null}
      {hasAsk && <div ref={padRef} aria-hidden />}
    </section>
  );
}
