import { autoSync } from "@/lib/sync";
import { batchDeckUrl, batchEligible, batchNext, forgetReview, guideReviews, lastReviewId, readBatch, rememberReview, saveBatch, type StudyBatch } from "@/lib/study-batch";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { ArrowLeftToLine, Loader2, Minimize2, MoreHorizontal, Pause, Pencil, Plus, RotateCcw, X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { CardFrame, type CardFrameHandle, type CardPrompt, type CardResult, type DockField } from "@/components/card-frame";
import { AnswerRetry } from "@/components/answer-retry";
import { isChatGptReauthError } from "@/components/settings-chatgpt";
import { notifyEtudeAiQuotaExhausted } from "@/lib/ai-quota-toast";
import { api, ApiError, peekSettings, relative, type Counts, type Rating, type Scope, type StudyCard } from "@/lib/api";
import { useAgentReadiness } from "@/lib/agent";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { navigate, useLocation } from "@/lib/router";
import { isPhone } from "@/lib/device";
import { usePhone } from "@/lib/phone";
import { useFunMode } from "@/lib/fun";
import { SketchBar, SketchLayer, sketchTransform, useSketch } from "@/components/sketch-pad";
import { emitPluginReview } from "@/lib/plugins";
import { AnswerField, AskTab, CardStage, cardEyebrow, fixedRect, flyOff, modKey, CanvasReference, CanvasReview, OpenCanvasAnswer, OpenCanvasBar, studyScroller, turnOver, useGlide, useStudyTypeLabel, Composer, crumbPath, shownVerdict, Eyebrow, PinnedPrompt, RatingHelp, Ratings, reducedMotion, Slot, StickyPrompt, Suggestion, useSwapIn, Verdict, type FlipSide } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import { openFeedback } from "@/components/feedback-dialog";
import { sessionTotals, warmupLimit, type Phase, type SessionReview } from "./study/session";
import { useStudyActivity, useStudySession } from "./study/use-study-session";
import { useStudyChat } from "./study/use-study-chat";
import { CardFeedback, useStageLayout } from "./study/card-stage";
import { StudyHeader, PhoneActions } from "./study/study-header";
import { CardInfoSheet, RatingGuideSheet, StudyOptionsSheet, type StudySheet } from "./study/phone-sheets";
import { BatchEnd, Done, PlacementDone, StudyFailed } from "./study/session-end";
import { CardSkeleton } from "./study/session-skeleton";
import "./study-batch.css";
import "./phone-decks-rework.css";
import "./study-desktop.css";

const FOCUS_KEY = "etude.study.focus";
// A card type made to fill the screen (`fitScreen`, a game) opens in focus mode, unless the learner left it there.
const FIT_KEY = "etude.study.fitScreen";

interface StudyPrefs {
  showButtonIntervals: boolean;
  showRemainingCount: boolean;
  showCardTimer: boolean;
  spaceAnswersCard: boolean;
  audioInterruptOnAnswer: boolean;
  minimalReviewChrome: boolean;
}

const studyPrefsOf = (s: Partial<StudyPrefs> | null): StudyPrefs => ({
  showButtonIntervals: s?.showButtonIntervals !== false,
  showRemainingCount: s?.showRemainingCount !== false,
  showCardTimer: s?.showCardTimer === true,
  spaceAnswersCard: s?.spaceAnswersCard !== false,
  audioInterruptOnAnswer: s?.audioInterruptOnAnswer !== false,
  minimalReviewChrome: s?.minimalReviewChrome === true,
});

const readStoredFocus = () => {
  try {
    return localStorage.getItem(FOCUS_KEY) === "1";
  } catch {
    return false;
  }
};

// On a phone, focus mode runs the card edge to edge; this strip under it holds the leave-focus button,
// so the button never covers the card.
const PHONE_FOCUS_STRIP = 56;
// The phone's bottom inset (the home indicator's strip), in CSS pixels.
function safeBottom() {
  const el = document.createElement("div");
  el.style.cssText = "position:fixed;bottom:0;height:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none";
  document.body.appendChild(el);
  const h = el.getBoundingClientRect().height;
  el.remove();
  return h;
}
// Elsewhere focus mode keeps this much under the card (the page's bottom padding, pb-6), so it doesn't scroll.
const BARE_BOTTOM = 24;

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// After a rating: a beat for the ring on the chosen key, then the next card rises 230 ms into the fly-off.
const RATE_BEAT_MS = 50;
const NEXT_AFTER_MS = 230;

const frameKeyOf = (c: StudyCard, retries: number) => `${c.cardId}:${c.seed}:${c.typeVersion}:${retries}`;

interface Leaving {
  key: string;
  card: StudyCard;
  rect: { left: number; top: number; width: number };
  paper: boolean;
  done: boolean;
}

type StudyProps = { scope: Scope; title: string; startCard?: number };

export function StudyPage(props: StudyProps) {
  const { path, params } = useLocation();
  // An outgoing Study screen can stay mounted through the room transition.
  if (path !== "/study") return null;
  const token = params.get("batch");
  if (token === null) return <StudySession key="ordinary" {...props} />;
  return <BatchSession key={token} deck={props.scope.deck} title={props.title} token={token} />;
}

function BatchSession({ deck, token, title }: { deck?: string; token: string; title: string }) {
  const { t } = useI18n();
  const [batch] = useState(() => readBatch(token, deck));
  if (!batch || batch.deck !== deck) {
    const leave = <button className="st-pri" onClick={() => navigate(batchDeckUrl(deck ?? ""), { replace: true })}>{deck ? t("reviewGuide.openDeck") : t("study.backToLibrary")}</button>;
    if (isPhone()) return (
      <main className="st-end-phone st-failed-phone min-h-dvh">
        <h2 role="alert">{t("reviewGuide.expired")}</h2>
        <div className="st-end-actions">{leave}</div>
      </main>
    );
    return (
      <main className="sx st-batch-end min-h-dvh">
        <h2 role="alert">{t("reviewGuide.expired")}</h2>
        {leave}
      </main>
    );
  }
  return <StudySession scope={{ deck, allowedCardIds: batch.cardIds }} title={title} batch={batch} />;
}

function StudySession({ scope, title, startCard, batch }: StudyProps & { batch?: StudyBatch }) {
  const { t, fmtNumber } = useI18n();
  const [failure, setFailure] = useState<{ cardId?: number } | null>(null);
  const failed = !!failure;
  const [guideActive, setGuideActive] = useState(() => {
    const rows = guideReviews();
    return rows ? rows.length < 2 : !!batch?.firstReview;
  });
  const exit = useCallback(() => navigate(batch ? batchDeckUrl(batch.deck) : "/?library=1", { replace: !!batch }), [batch]);
  const typeLabel = useStudyTypeLabel();
  const [card, setCard] = useState<StudyCard | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [result, setResult] = useState<CardResult | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<{ answer: unknown } | null>(null);
  const [retry, setRetry] = useState<{ hint: string; count: number } | null>(null);
  const [attemptId, setAttemptId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ text?: string; loading?: boolean; error?: string } | null>(null);
  const [ready, setReady] = useState(true);
  const [mountedKey, setMountedKey] = useState<string | null>(null);
  const [practice, setPractice] = useState(false);
  const phone = usePhone();
  const fun = useFunMode();
  const [tools, setTools] = useState(false);
  const [plus, setPlus] = useState(false);
  const [sheet, setSheet] = useState<StudySheet | null>(null);
  const phoneMenuOpen = phone && (plus || tools || sheet !== null);
  const plusPresence = usePresence(plus, EXIT_MS.pop);
  const assistant = useAgentReadiness();
  const [feedbackReady, setFeedbackReady] = useState(false);
  const [noAi, setNoAi] = useState(false);
  const [studyPrefs, setStudyPrefs] = useState<StudyPrefs>(() => studyPrefsOf(peekSettings()));
  const studyPrefsRef = useRef(studyPrefs);
  studyPrefsRef.current = studyPrefs;
  useEffect(() => {
    let live = true;
    const refresh = () => {
      api
        .settings()
        .then((s) => {
          if (!live) return;
          setStudyPrefs(studyPrefsOf(s));
          setFeedbackReady(s.feedbackReady === true);
          setNoAi(s.ai?.gradingEnabled === false);
        })
        .catch(() => live && setFeedbackReady(false));
    };
    refresh();
    const events = ["focus", "etude:ai-settings-changed", "etude:ai-consent", "etude:ai-keys-changed"];
    for (const event of events) window.addEventListener(event, refresh);
    return () => {
      live = false;
      for (const event of events) window.removeEventListener(event, refresh);
    };
  }, []);
  // Focus mode: only the card, for cards that fill the screen (games) or minimal review chrome.
  const focusManualRef = useRef(false);
  const [focus, setFocus] = useState(() => readStoredFocus() || studyPrefs.minimalReviewChrome);
  useEffect(() => {
    if (!focusManualRef.current) {
      setFocus(readStoredFocus() || studyPrefs.minimalReviewChrome);
    }
  }, [studyPrefs.minimalReviewChrome]);
  const [fitFocus, setFitFocus] = useState(() => { try { return localStorage.getItem(FIT_KEY) !== "0"; } catch { return true; } });
  useEffect(() => { try { localStorage.setItem(FIT_KEY, fitFocus ? "1" : "0"); } catch { /* storage blocked */ } }, [fitFocus]);
  const autoplayedFrontKeyRef = useRef<string | null>(null);
  const frontAudioSrcsRef = useRef<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const scroller = () => studyScroller(rootRef.current);
  const scrollPage = (top: number, behavior?: ScrollBehavior) => (scroller() ?? window).scrollTo({ top, behavior });
  const frame = useRef<CardFrameHandle>(null);
  const shownAt = useRef(Date.now());
  // Tracks distinct review cards started in a warm-up session so the session completes cleanly at `scope.limit`.
  const warmupReviewedIds = useRef<Set<number>>(new Set());
  // What this sitting saved, for the summary and session-scoped Undo.
  const sessionLog = useRef<SessionReview[]>([]);
  const sessionReviews = useRef<{ cardId: number; reviewId: number }[]>([]);
  const busy = useRef(false);
  const loadReqId = useRef(0);
  const activity = useStudyActivity(scope, shownAt, batch);
  const sk = useSketch(card ? `${card.cardId}:${card.seed}` : null);
  const currentKeyRef = useRef<string | null>(null);

  // Motion: the card on the stage, the one flying off after a rating, and a basic card's flip.
  const cardEls = useRef(new Map<string, HTMLDivElement>());
  const [leaving, setLeaving] = useState<Leaving | null>(null);
  const [exiting, setExiting] = useState(false);
  // A self-graded card turns over to a second copy of itself showing the answer (its back face).
  const backFrame = useRef<CardFrameHandle>(null);
  const backSized = useRef<((h: number) => void) | null>(null);
  const flipPending = useRef(false);
  const [flip, setFlip] = useState<{ key: string; side: FlipSide } | null>(null);
  const [flipping, setFlipping] = useState(false);
  const [lateVerdict, setLateVerdict] = useState(false);

  const slotRef = useRef<HTMLDivElement>(null);
  const cardGenRef = useRef(0);
  const askAbortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      cardGenRef.current += 1;
      askAbortRef.current?.abort();
      askAbortRef.current = null;
    };
  }, []);

  // On a phone a card's one text field shows at the bottom of the screen, where Check was (runtime/dock.js).
  // While it's being typed in, the card's question is pinned to the top in place of the header and the card
  // shows only its picture, filling the room down to the field above the keyboard.
  const [dock, setDock] = useState<DockField | null>(null);
  const [dockText, setDockText] = useState("");
  const [openCanvasPreview, setOpenCanvasPreview] = useState(false);
  const [typing, setTyping] = useState(false);
  const [cardPrompt, setCardPrompt] = useState<CardPrompt | null>(null);
  const [stuck, setStuck] = useState(false);
  const dockInput = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  // A long written answer on a phone is written on the screen itself, under the question, and the card shows only
  // that question. Code keeps the card's own editor, and so does a "free" type someone has made their own.
  const [ownFree, setOwnFree] = useState(false);
  const free = phone && card?.type === "free";
  useEffect(() => {
    if (!free) return;
    let live = true;
    api.types().then((types) => { if (live) setOwnFree(types.some((type) => type.id === "free" && type.edited)); }).catch(() => {});
    return () => { live = false; };
  }, [free]);
  const canvasOf = (c: StudyCard) => phone && c.type === "free" && c.grader !== "self" && c.view.input !== "code" && !ownFree;
  const canvas = !!card && canvasOf(card);
  const onDock = useCallback((f: DockField | null) => {
    // The same field again (its question changed): what's being typed stays as it is.
    setDock((was) => {
      if (!f || f.id !== was?.id) {
        setDockText(f?.value ?? "");
        setOpenCanvasPreview(false);
      }
      return f;
    });
  }, []);

  const focused = focus || (!!card?.fitScreen && fitFocus);
  const bare = focused && !!card && phase !== "done" && phase !== "loading";
  const fitsScreen = !!card?.fitScreen;
  const hasAsk = assistant.status === "ready" && phase === "result" && !!feedback?.text && !bare && !exiting;
  const followUp = useStudyChat({ card, result, feedback, hasAsk, phone, cardGenRef, askAbortRef, slotRef, rootRef });
  const chatting = followUp?.chatting;
  const backToRating = followUp?.backToRating;

  const resetCard = () => {
    cardGenRef.current += 1;
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    followUp?.reset();
    setResult(null);
    setPendingSubmission(null);
    setRetry(null);
    setAttemptId(null);
    setFeedback(null);
    setExiting(false);
    setFlip(null);
    setFlipping(false);
    setLateVerdict(false);
    setCardPrompt(null);
    setStuck(false);
    flipPending.current = false;
    frontAudioSrcsRef.current = [];
  };

  // Reset session-scoped undo/summary state and cancel in-flight loads when switching study scope.
  useEffect(() => () => { loadReqId.current++; sessionReviews.current = []; sessionLog.current = []; warmupReviewedIds.current.clear(); }, [scope.deck, scope.q, scope.ahead, scope.placement, scope.warmup, scope.limit, scope.noNew, scope.order]);

  const applyNextResult = useCallback((r: { card: StudyCard | null; counts: Counts | null }) => {
    setFailure(null);
    const guide = guideReviews();
    if (guide) setGuideActive(guide.length < 2);
    setCounts(r.counts);
    setCard(r.card);
    setPractice(false);
    setPhase(r.card ? "answer" : "done");
    shownAt.current = Date.now();
    activity?.advance(r.card, r.counts);
    scrollPage(0);
  }, []);

  const fetchNext = useCallback(async (exclude?: number, cardId?: number) => {
    if (batch) return batchNext(batch, exclude);
    const effectiveScope = scope.warmup && scope.limit != null
      ? { ...scope, limit: warmupLimit(scope.limit, warmupReviewedIds.current) }
      : scope;
    if (cardId !== undefined) {
      const [card, counts] = await Promise.all([api.card(cardId), api.counts(effectiveScope)]);
      return { card, counts };
    }
    return api.next(effectiveScope, exclude);
  }, [batch, scope.deck, scope.q, scope.ahead, scope.placement, scope.warmup, scope.limit, scope.noNew, scope.order]);

  const loadFailed = useCallback((cardId?: number) => {
    resetCard();
    setCard(null);
    setCounts(null);
    setPhase("loading");
    setFailure({ cardId });
  }, []);
  const load = useCallback(async (exclude?: number, cardId?: number) => {
    const req = ++loadReqId.current;
    setFailure(null);
    setPhase("loading");
    resetCard();
    setCard(null);
    setReady(true);
    const gen = cardGenRef.current;
    try {
      const next = await fetchNext(exclude ?? (batch ? batch.history.at(-1)?.cardId : undefined), cardId);
      if (gen === cardGenRef.current && loadReqId.current === req) applyNextResult(next);
    } catch {
      if (gen === cardGenRef.current && loadReqId.current === req) loadFailed(cardId);
    }
  }, [batch, fetchNext, applyNextResult, loadFailed]);

  useStudySession({
    batch, card, phase, title, result, counts, failed, busy,
    setGuideActive, load, applyNextResult,
  });

  useEffect(() => {
    void load(undefined, startCard || undefined);
  }, [load, startCard]);

  const holdCard = useGlide(() => (currentKeyRef.current ? cardEls.current.get(currentKeyRef.current) : null));
  const askFeedback = useCallback(async (id: number) => {
    const gen = cardGenRef.current;
    holdCard();
    setFeedback({ loading: true });
    try {
      const f = await api.feedback(id);
      if (gen !== cardGenRef.current) return;
      holdCard();
      setFeedback({ text: f.feedback });
    } catch (e) {
      if (gen !== cardGenRef.current) return;
      const msg = (e as Error).message;
      notifyEtudeAiQuotaExhausted(msg);
      setFeedback({ error: msg });
    }
  }, []);

  // resetCard invalidates the outgoing frame immediately. Its messages and shortcuts
  // can still arrive after busy clears but before React commits the replacement.
  const cardGen = cardGenRef.current;
  const onSubmit = useCallback(async (answer: unknown) => {
    if (cardGen !== cardGenRef.current || !card || busy.current || phase !== "answer") return;
    busy.current = true;
    setPhase("grading");
    try {
      const r = await api.submit(card, answer, practice, noAi);
      if (cardGen !== cardGenRef.current) return;
      setPendingSubmission(null);
      if (r.retry) {
        flipPending.current = false;
        setFlipping(false);
        setCard({ ...card, view: r.retry.view });
        setRetry((previous) => ({ hint: r.retry!.hint, count: (previous?.count ?? 0) + 1 }));
        setReady(true);
        setPhase("answer");
        return;
      }
      const res: CardResult = { grade: r.grade, key: r.key, answer };
      setResult(res);
      setAttemptId(r.attemptId);
      if (studyPrefsRef.current.audioInterruptOnAnswer) {
        frame.current?.stopAudio();
      }
      const skipSrcs = frontAudioSrcsRef.current;
      if (flipPending.current) {
        flipPending.current = false;
        const turned = await flipOverRef.current(res);
        if (card.audioAutoplay) (turned ? backFrame.current : frame.current)?.playAudio({ scope: "answer", skipSrcs });
      } else {
        frame.current?.showResult(res, { morph: card.showVerdict !== false });
        if (card.audioAutoplay) frame.current?.playAudio({ scope: "answer", skipSrcs });
      }
      holdCard();
      setPhase("result");
      if (r.grade.feedback && card.showVerdict !== false) setFeedback({ text: r.grade.feedback });
      else if (r.wantsFeedback && r.attemptId !== null) askFeedback(r.attemptId);
      if (r.grade.grader.error && !r.grade.selfReview) {
        if (notifyEtudeAiQuotaExhausted(r.grade.grader.error)) {
          // Compact toast with link to Plans already shown.
        } else if (isChatGptReauthError(r.grade.grader.error)) {
          toast.warning(t("study.toast.chatgptExpiredTitle"), {
            description: t("study.toast.chatgptExpiredDescription"),
            action: { label: t("study.toast.signIn"), onClick: () => navigate("/settings#ai") },
          });
        } else {
          toast.warning(t("study.toast.autoGradeFailed"), { description: r.grade.grader.error.slice(0, 200) });
        }
      }
    } catch (e) {
      if (cardGen !== cardGenRef.current) return;
      if (e instanceof ApiError && e.status === 409) return loadFailed(card.cardId);
      // The frame sends an answer only once. Retry the same payload if the request failed.
      setPendingSubmission({ answer });
      toast.error((e as Error).message);
      flipPending.current = false;
      setFlipping(false);
      setFlip(null);
      setPhase("answer");
    } finally {
      busy.current = false;
    }
  }, [cardGen, card, phase, practice, askFeedback, noAi, loadFailed]);

  const leaveFocus = useCallback(() => {
    focusManualRef.current = true;
    setFocus(false);
    try { localStorage.setItem(FOCUS_KEY, "0"); } catch {}
    if (fitsScreen) setFitFocus(false);
  }, [fitsScreen]);
  const enterFocus = () => {
    focusManualRef.current = true;
    setFocus(true);
    try { localStorage.setItem(FOCUS_KEY, "1"); } catch {}
    setFitFocus(true);
  };
  // Where the live card's frame starts once it fills the screen. The column is centred while the card is
  // shorter, so the frame sits lower until then (see CardFrame's fitTop).
  const fitTop = useCallback(() => {
    const main = mainRef.current, col = main?.firstElementChild, el = frame.current?.frameElement();
    if (!main || !col || !el) return null;
    const pad = parseFloat(getComputedStyle(main).paddingTop) || 0;
    return main.getBoundingClientRect().top + pad + (el.getBoundingClientRect().top - col.getBoundingClientRect().top) + (scroller()?.scrollTop ?? window.scrollY);
  }, []);
  const paper = !!card && card.grader === "self" && !bare;
  const currentKey = card ? frameKeyOf(card, retry?.count ?? 0) : null;
  currentKeyRef.current = currentKey;
  // A frame still loading cannot receive collect(), even for self-graded cards.
  const waitingForFrame = currentKey !== mountedKey;
  // A new card, or another try at this one, has no field down there until its frame hands one over.
  // The long answer stays for another try: that's the one to edit.
  const answering = card ? `${card.cardId}:${card.seed}` : null;
  const answered = useRef(answering);
  useEffect(() => {
    setDock(null);
    if (!canvas || answered.current !== answering) setDockText("");
    answered.current = answering;
    setOpenCanvasPreview(false);
    setTyping(false);
    frontAudioSrcsRef.current = [];
  }, [currentKey]);
  // Self-graded cards get a back face to turn over to; with reduced motion the answer just goes on.
  const twoFaced = paper && !reducedMotion();

  /** Puts the result on the back face and turns the card over to it. */
  const flipOver = async (res: CardResult): Promise<boolean> => {
    const key = currentKey;
    const sized = () => new Promise<void>((ok) => {
      backSized.current = () => ok();
      setTimeout(ok, 160);
    });
    const turned = await turnOver(key ? cardEls.current.get(key) : null, backFrame.current, res, sized, (side) => flushSync(() => setFlip(key ? { key, side } : null)));
    backSized.current = null;
    if (!turned) frame.current?.showResult(res);
    setFlipping(false);
    return turned;
  };

  const flipOverRef = useRef(flipOver);
  flipOverRef.current = flipOver;

  // `anyway`: Check in the field the app shows for the card (on a phone) submits even an empty answer.
  const reveal = useCallback((anyway?: boolean) => {
    if (!card || phase !== "answer" || flipping || busy.current) return;
    // Written on the screen, not in the card. Nothing written is an answer too: "I don't know".
    if (canvas) return void onSubmit(dockText);
    if (pendingSubmission) return void onSubmit(pendingSubmission.answer);
    // Cards say when an answer is complete enough to submit (e.g. not an empty box).
    if (waitingForFrame || (!ready && card.grader !== "self" && anyway !== true)) return;
    if (twoFaced && currentKey && cardEls.current.get(currentKey)?.querySelector(".st-backface")) {
      flipPending.current = true;
      setFlipping(true);
      // A card still loading doesn't answer collect(); don't stay stuck waiting to turn it over.
      window.setTimeout(() => {
        if (flipPending.current && !busy.current) {
          flipPending.current = false;
          setFlipping(false);
        }
      }, 1200);
    }
    frame.current?.collect(anyway === true);
  }, [card, phase, ready, twoFaced, currentKey, flipping, pendingSubmission, onSubmit, waitingForFrame, canvas, dockText]);

  const recordReview = useCallback((c: StudyCard, receipt: { reviewId: number; due: string }, rated: boolean, rating: Rating | 0, ms: number) => {
    const review = { cardId: c.cardId, reviewId: receipt.reviewId };
    const cap = c.maxAnswerSeconds > 0 ? c.maxAnswerSeconds * 1000 : Infinity;
    sessionLog.current.push({ cardId: c.cardId, rating, ms: Math.max(0, Math.min(ms, cap)) });
    rememberReview(review, rated && guideActive);
    if (batch) {
      batch.history.push({ ...review, continuing: batch.continuing, due: receipt.due ?? null });
      saveBatch(batch);
    } else sessionReviews.current.push(review);
  }, [batch, guideActive]);

  const rate = useCallback(async (rating: Rating | 0) => {
    if (cardGen !== cardGenRef.current || !card || phase !== "result" || busy.current) return;
    busy.current = true;
    if (studyPrefsRef.current.audioInterruptOnAnswer) {
      frame.current?.stopAudio();
      backFrame.current?.stopAudio();
    }
    // The card flies off to the left while the next one is fetched; the next rises off the deck.
    const el = currentKey ? cardEls.current.get(currentKey) : null;
    const motion = !!el && !!currentKey && !reducedMotion() && !bare;
    const dur = Date.now() - shownAt.current;
    const req = ++loadReqId.current;
    try {
      if (batch && !await batchEligible(batch, card.cardId)) {
        if (loadReqId.current !== req) return;
        await load();
        return;
      }
      // Never detach the live answer frame until persistence succeeds. A retry after
      // this point loads the next queue only; it must not submit the rating twice.
      const rateRes = await api.rate(card.cardId, rating, { attemptId: attemptId ?? undefined, durationMs: dur, practice });
      if (loadReqId.current !== req) return;
      recordReview(card, rateRes, !!rating && !practice, rating, dur);
      activity?.answered(card, rating, dur, {
        used_hint: !!retry,
        used_ai_grade: result?.grade?.grader?.kind === "ai",
        used_ai_feedback: !!feedback?.text,
      });
      if (scope.warmup && card.state === 2) warmupReviewedIds.current.add(card.cardId);
      emitPluginReview({ cardId: card.cardId, rating, deck: card.deck, durationMs: dur });
      if (rateRes.leech) {
        toast.warning(
          t(rateRes.leech.action === "suspend" ? "study.leech.suspended" : "study.leech.tagged", {
            n: fmtNumber(rateRes.leech.lapses),
          }),
        );
      }
      // Fetch during the fly-off, keeping a failed load distinct from a failed rating.
      const next = fetchNext(card.cardId).then((value) => ({ value }), (error) => ({ error }));
      if (motion) {
        await sleep(RATE_BEAT_MS);
        if (loadReqId.current !== req) return;
        setLeaving({ key: currentKey, card, rect: fixedRect(el), paper, done: false });
      }
      setExiting(true);
      const [res] = await Promise.all([next, motion ? sleep(NEXT_AFTER_MS) : null]);
      if (loadReqId.current !== req) return;
      if ("error" in res) return loadFailed();
      resetCard();
      setReady(true);
      applyNextResult(res.value);
    } catch (e) {
      if (loadReqId.current !== req) return;
      toast.error((e as Error).message);
      setLeaving(null);
      setExiting(false);
    } finally {
      busy.current = false;
    }
  }, [cardGen, card, phase, attemptId, practice, applyNextResult, currentKey, paper, bare, scope.warmup, t, fmtNumber, batch, load, fetchNext, loadFailed, recordReview, result, feedback, retry]);

  // Start the fly-off once the leaving card is pinned where it was.
  useLayoutEffect(() => {
    if (!leaving || leaving.done) return;
    const el = cardEls.current.get(leaving.key);
    if (!el) return setLeaving(null);
    const anim = flyOff(el, leaving.paper);
    const k = leaving.key;
    anim.finished.then(() => setLeaving((l) => (l && l.key === k ? { ...l, done: true } : l)), () => {});
  }, [leaving?.key, leaving?.done]);
  useEffect(() => {
    if (leaving?.done && leaving.key !== currentKey) setLeaving(null);
  }, [leaving?.done, leaving?.key, currentKey]);

  const undo = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    const req = ++loadReqId.current;
    if (studyPrefsRef.current.audioInterruptOnAnswer) {
      frame.current?.stopAudio();
      backFrame.current?.stopAudio();
    }
    try {
      const previous = batch ? batch.history.at(-1) : sessionReviews.current.at(-1);
      const last = lastReviewId();
      if (!previous) { if (!batch) toast(t("study.toast.nothingToUndo")); return; }
      // Scope Undo strictly to this session's reviews so switching decks never undoes another deck's card.
      if (last !== null && last !== previous.reviewId) return toast(t("reviewGuide.undoChanged"));
      const r = await api.undo(previous.reviewId);
      if (loadReqId.current !== req) return;
      if (!r) return toast(t("study.toast.nothingToUndo"));
      if (batch) {
        const bPrev = batch.history.at(-1)!;
        if (bPrev.cardId !== r.cardId) return toast(t("reviewGuide.undoChanged"));
        batch.history.pop();
        batch.continuing = bPrev.continuing;
        saveBatch(batch);
      } else sessionReviews.current.pop();
      activity?.undo();
      forgetReview(r.cardId, last, (batch ? batch.history : sessionReviews.current).at(-1)?.reviewId);
      const logged = sessionLog.current.findLastIndex((x) => x.cardId === r.cardId);
      if (logged >= 0) sessionLog.current.splice(logged, 1);
      const rows = guideReviews();
      if (rows) setGuideActive(rows.length < 2);
      if (batch) { toast(t("study.toast.undidRating")); await load(); return; }
      warmupReviewedIds.current.delete(r.cardId);
      toast(t("study.toast.undidRating"));
      await load(undefined, r.cardId);
    } catch (e) {
      if (loadReqId.current !== req) return;
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [batch, load, t]);

  /** A drill: record this result, then go straight into another run of the same card. */
  const again = useCallback(async () => {
    if (cardGen !== cardGenRef.current || !card || phase !== "result" || busy.current) return;
    busy.current = true;
    const req = ++loadReqId.current;
    if (studyPrefsRef.current.audioInterruptOnAnswer) {
      frame.current?.stopAudio();
      backFrame.current?.stopAudio();
    }
    try {
      const dur = Date.now() - shownAt.current;
      const receipt = await api.rate(card.cardId, 0, { attemptId: attemptId ?? undefined, durationMs: dur, practice });
      recordReview(card, receipt, false, 0, dur);
      await load(undefined, card.cardId);
    } catch (e) {
      if (loadReqId.current !== req) return;
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [cardGen, load, recordReview, card, phase, attemptId, practice]);

  /** Same card, a new random variant, as practice: logged but doesn't move the schedule. */
  const anotherVariant = useCallback(async () => {
    if (!card || busy.current) return;
    busy.current = true;
    const req = ++loadReqId.current;
    try {
      const c = await api.card(card.cardId);
      if (loadReqId.current !== req) return;
      setCard(c);
      resetCard();
      setReady(true);
      setPractice(true);
      setPhase("answer");
      shownAt.current = Date.now();
    } catch (e) {
      if (loadReqId.current !== req) return;
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [card]);

  /** Bury or suspend the card or its whole note, then move on without rating. Undo restores only what this changed. */
  const setAside = useCallback(async (how: "bury" | "suspend", note: boolean) => {
    if (!card || busy.current || (phase !== "answer" && phase !== "result")) return;
    busy.current = true;
    if (studyPrefsRef.current.audioInterruptOnAnswer) {
      frame.current?.stopAudio();
      backFrame.current?.stopAudio();
    }
    const shown = card.cardId;
    try {
      const r = how === "bury" ? await api.buryCards([shown], note) : await api.suspendCards([shown], note);
      await load();
      const msgKey = how === "bury"
        ? (note ? "study.toast.buriedNote" : "study.toast.buriedCard")
        : (note ? "study.toast.suspendedNote" : "study.toast.suspendedCard");
      toast(t(msgKey), {
        action: r.cardIds.length ? {
          label: t("study.toast.undo"),
          onClick: async () => {
            if (busy.current) return;
            busy.current = true;
            try {
              await api.bulkCards(how === "bury" ? "unbury" : "unsuspend", r.cardIds);
              await load(undefined, batch ? undefined : shown);
            } catch (e) {
              toast.error((e as Error).message);
            } finally {
              busy.current = false;
            }
          },
        } : undefined,
      });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [card, phase, load, batch, t]);

  // A flag is a tag on the note (the same one Browse filters by), so the card in hand keeps what was just set.
  const [flagSet, setFlagSet] = useState<{ item: string; on: boolean } | null>(null);
  const flagged = !!card && (flagSet?.item === card.itemId ? flagSet.on : card.tags?.includes("flagged"));
  const toggleFlag = async () => {
    if (!card) return;
    const item = card.itemId, on = !flagged;
    setFlagSet({ item, on });
    try {
      await api.bulkItems("tag", [item], on ? { add: ["flagged"], remove: [] } : { add: [], remove: ["flagged"] });
      toast(t(on ? "study.toast.flagged" : "study.toast.unflagged"));
    } catch (e) {
      setFlagSet({ item, on: !on });
      toast.error((e as Error).message);
    }
  };

  // ---------------------------------------------------------------- keys
  const onKey = useCallback((key: string) => {
    if (cardGen !== cardGenRef.current) return;
    if (phoneMenuOpen) {
      if (key === "Escape") { setPlus(false); setTools(false); setSheet(null); }
      return;
    }
    if (chatting) {
      if (key === "Escape") backToRating();
      return;
    }
    if (key === "Escape") return void leaveFocus();
    if (flipping) return;
    if (phase === "answer" || phase === "result") {
      // As in Anki: - and = bury the card or the note, @ and ! suspend them.
      if (key === "-" || key === "=") return void setAside("bury", key === "=");
      if (key === "@" || key === "!") return void setAside("suspend", key === "!");
    }
    if ((key === "Undo" || key.toLowerCase() === "u") && (phase === "answer" || phase === "result" || phase === "done")) return void undo();
    if (key.toLowerCase() === "r" && (phase === "answer" || (phase === "result" && card?.scheduler.ratings !== false))) {
      const target = phase === "result" && flip?.key === currentKey && flip.side === "back" ? backFrame.current : frame.current;
      target?.playAudio({ scope: "all" });
      return;
    }
    if (phase === "answer") {
      if (key === "Mod+Enter" || ((key === " " || key === "Enter") && card?.grader === "self")) reveal();
      return;
    }
    if (phase === "result") {
      if (card && !card.scheduler.ratings) {
        if (key === "Mod+Enter" || ((key === " " || key === "Enter") && studyPrefs.spaceAnswersCard)) rate(0);
        else if (key.toLowerCase() === "r" && !batch) again();
        return;
      }
      if (key === "1" || key === "2" || key === "3" || key === "4") rate(Number(key) as Rating);
      else if (key === "Mod+Enter" || ((key === " " || key === "Enter") && studyPrefs.spaceAnswersCard)) {
        const s = result?.grade.suggested ?? 3;
        rate(s);
      }
    }
  }, [cardGen, phoneMenuOpen, phase, card, reveal, rate, result, undo, setAside, again, chatting, backToRating, flipping, leaveFocus, flip, currentKey, studyPrefs.spaceAnswersCard]);

  const keyStateRef = useRef({ onKey, phoneMenuOpen, focused, leaveFocus, chatting, backToRating, exit });
  keyStateRef.current = { onKey, phoneMenuOpen, focused, leaveFocus, chatting, backToRating, exit };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (rootRef.current?.closest("[inert]")) return;
      if (rootRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      if (document.querySelector('dialog[open], [role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"])')) return;
      const t = e.target instanceof Element ? e.target : document.activeElement;
      if (t?.closest("input, textarea, select, [contenteditable], [data-agent-panel], [data-minimi-chat], .cm-editor, .excalidraw")) return;
      if ((e.key === " " || e.key === "Enter") && t?.closest("button, a[href]")) return;
      if (e.repeat) {
        if (e.key === " ") e.preventDefault();
        return;
      }
      const s = keyStateRef.current;
      if (e.key === "Escape") {
        e.preventDefault();
        if (s.phoneMenuOpen) s.onKey("Escape");
        else if (s.chatting) s.backToRating();
        else if (s.focused) s.leaveFocus();
        else s.exit();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") return s.onKey("Mod+Enter");
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return s.onKey("Undo");
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === " ") e.preventDefault();
        s.onKey(e.key);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const suggested = result?.grade.suggested ?? null;
  const guide = guideActive && !practice && !!card?.scheduler.ratings;
  const showRatings = phase === "result" && !!card?.scheduler.ratings && !chatting && !(phone && sk.on);
  // In focus mode the header and the card's badges go, and the bottom bar only shows when it has
  // something to press: not while grading, nor while a card that submits by itself keeps Check disabled.
  // A card whose field is down there keeps the bar: the field is in it.
  const answerOpen = phase === "answer" || phase === "grading";
  const openCanvas = canvas && answerOpen;
  const docked = openCanvas || (phone && !!dock && !pendingSubmission && answerOpen);
  const idleBar = phase === "grading" || (phase === "answer" && !ready && !pendingSubmission && card?.grader !== "self" && !docked);
  // Self-submitting games use the whole stage even with the study header visible.
  const game = fitsScreen && phase === "answer";
  const fitStage = bare || (game && idleBar);
  const showBar = !fitStage || !idleBar;
  // A game on a phone gets the whole screen while it's played, with no button over it: it offers its own way
  // out (etude.leaveFocus()).
  const fullBleed = bare && phone && fitsScreen && !showBar;
  // Typing in a bottom-docked field hides the header (or pins a picture card's question). Open-canvas free
  // answers live directly on the screen below the question, so the header stays.
  const hideTop = docked && typing && !openCanvas;
  const pin = hideTop && dock?.picture && dock.question ? dock : null;
  // Typing starts or stops: the header steps aside (or back) and the page goes to its top. The card glides
  // there from where it was on screen, instead of jumping by the header's height and the scroll at once.
  const typingFrom = useRef<number | null>(null);
  const stickyPrompt = !pin && !bare && !hideTop && phase !== "done" && !exiting && cardPrompt && (cardPrompt.kicker || cardPrompt.question) ? cardPrompt : null;
  const staged = !!pin;
  useStageLayout({ rootRef, slotRef, frame, cardEls, showRatings, stickyPrompt, setStuck, currentKey, staged });
  const onTyping = (on: boolean) => {
    const el = currentKey ? cardEls.current.get(currentKey) : null;
    typingFrom.current = el && !reducedMotion() && !openCanvas ? el.getBoundingClientRect().top : null;
    setTyping(on);
  };
  useLayoutEffect(() => {
    const from = typingFrom.current;
    typingFrom.current = null;
    if (typing && hideTop) scrollPage(0);
    const el = currentKey ? cardEls.current.get(currentKey) : null;
    if (from === null || !el) return;
    const dy = from - el.getBoundingClientRect().top;
    if (Math.abs(dy) > 1) el.animate([{ translate: `0 ${dy}px` }, { translate: "0 0" }], { duration: 340, easing: "cubic-bezier(.2,.8,.2,1)" });
  }, [typing]);
  const checkDocked = () => {
    // The keyboard goes away so the result shows whole. Empty is an answer too: "I don't know".
    dockInput.current?.blur();
    reveal(true);
  };
  const verdictShown = card?.showVerdict !== false ? shownVerdict(result?.grade.verdict) : null;
  const slotSwap = useSwapIn(`${currentKey}:${phase === "result" ? "r" : "a"}`);
  const deckPath = crumbPath(card?.deck, scope.deck);

  const src = (c: StudyCard) => `/frame/${encodeURIComponent(c.type)}?v=${encodeURIComponent(c.typeVersion)}`;
  const renderCard = (c: StudyCard, key: string, live: boolean, isPaper: boolean, style?: React.CSSProperties) => (
    <CardStage
      key={key}
      ref={(el) => { if (el) cardEls.current.set(key, el); else cardEls.current.delete(key); }}
      paper={isPaper}
      style={style}
      className={cn(!live && "st-leaving")}
      eyebrow={!fitStage && !(live && staged) && <Eyebrow items={cardEyebrow(c, { ahead: scope.ahead, practice, typeLabel: typeLabel(c.type) })} />}
      aside={live && !isPaper && !canvasOf(c) && phase === "result" && verdictShown ? <Verdict verdict={verdictShown} score={result?.grade.score} late={lateVerdict} /> : undefined}
      flip={flip?.key === key ? flip.side : "front"}
      back={isPaper && (twoFaced || flip?.key === key) ? (
        <CardFrame
          ref={live ? backFrame : undefined}
          src={src(c)}
          frameKey={`${key}:back`}
          deckName={c.deck}
          view={c.view}
          mode={live && result ? "result" : "answer"}
          result={live ? result : null}
          answer={live ? result?.answer : undefined}
          autoFocus={false}
          onKey={live ? onKey : undefined}
          onSize={live ? (h) => backSized.current?.(h) : undefined}
          onError={live ? (m) => toast.error(t("study.toast.cardError"), { description: m }) : undefined}
        />
      ) : undefined}
    >
      <CardFrame
        ref={live ? frame : undefined}
        src={src(c)}
        frameKey={key}
        deckName={c.deck}
        view={c.view}
        mode={live && result ? "result" : "answer"}
        result={live ? result : null}
        answer={live ? result?.answer : undefined}
        autoFocus={live && c.type === "free" && !phone ? true : undefined}
        progress={c.progress}
        onRecord={live ? async (answer, durationMs) => {
          if (cardGen !== cardGenRef.current || busy.current) throw new Error(t("study.embed.saveRatingError"));
          const ran = durationMs ?? Date.now() - shownAt.current;
          const r = await api.recordRun(c.cardId, c.seed, answer, { durationMs: ran, practice, asOf: c.asOf, noAi });
          if (cardGen !== cardGenRef.current) return r;
          if (r.grade.selfReview && r.key) {
            const res = { grade: r.grade, key: r.key, answer };
            setAttemptId(r.attemptId);
            setResult(res);
            frame.current?.showResult(res);
            setPhase("result");
          }
          if (r.reviewId !== null) {
            recordReview(c, { reviewId: r.reviewId, due: r.due }, c.scheduler.ratings && !practice, 0, ran);
            if (batch) await load(c.cardId);
          }
          if (!batch || r.reviewId === null) setCard((cur) => (cur && cur.cardId === c.cardId ? { ...cur, progress: r.progress } : cur));
          autoSync();
          return r;
        } : undefined}
        onSubmit={live ? onSubmit : undefined}
        onAudioSrcs={live ? (srcs) => { frontAudioSrcsRef.current = srcs; } : undefined}
        onMounted={live ? () => {
          setMountedKey(key);
          if (!result && c.audioAutoplay && autoplayedFrontKeyRef.current !== key) {
            autoplayedFrontKeyRef.current = key;
            frame.current?.playAudio({ scope: "all" });
          }
        } : undefined}
        onMorph={live ? setLateVerdict : undefined}
        onReady={live ? setReady : undefined}
        dock={live && phone && !c.fitScreen && c.grader !== "self" && !canvasOf(c)}
        questionOnly={canvasOf(c)}
        onDock={live ? onDock : undefined}
        onPrompt={live ? setCardPrompt : undefined}
        onKey={live ? onKey : undefined}
        onError={live ? (m) => toast.error(t("study.toast.cardError"), { description: m }) : undefined}
        allowFullScreen={live && game}
        fitScreen={live && fitStage}
        fitTop={live && fitStage ? fitTop : undefined}
        fitMargin={live && bare && !showBar ? (fullBleed ? safeBottom() : phone ? PHONE_FOCUS_STRIP : BARE_BOTTOM) : undefined}
        onLeaveFocus={live ? leaveFocus : undefined}
        onReportProblem={live && c.market ? (kind) => openFeedback({ kind, card: { cardId: c.cardId, market: c.market!, deck: c.deck, title: c.title, side: phase === "result" ? "back" : "front" }, screen: "study" }) : undefined}
      />
    </CardStage>
  );

  // Cards from Market decks: a wrong word, a bad translation or a broken card goes to the Etude team with the card.
  const reportCard = card?.market
    ? () => openFeedback({ card: { cardId: card.cardId, market: card.market!, deck: card.deck, title: card.title, side: phase === "result" ? "back" : "front" }, screen: "study" })
    : null;

  const stageCards: React.ReactNode[] = [];
  if (leaving) stageCards.push(renderCard(leaving.card, leaving.key, false, leaving.paper, { left: leaving.rect.left, top: leaving.rect.top, width: leaving.rect.width }));
  if (card && currentKey && currentKey !== leaving?.key && phase !== "done") stageCards.push(renderCard(card, currentKey, true, paper));

  const phoneHorizonDone = phone && !batch && !scope.placement && phase === "done";
  const actions = { batch, typeLabel, setTools, undo, setAside, enterFocus, reportCard };
  return (
    <div
      ref={rootRef}
      className={cn("sx flex min-h-dvh w-full flex-col", showRatings ? "st-guide-host" : phoneHorizonDone ? "pb-0" : showBar && !(phase === "loading" && !card) && !(batch && phase === "done") ? "pb-[calc(9.5rem+env(safe-area-inset-bottom))]" : "pb-6", (bare || hideTop) && "pt-[env(safe-area-inset-top)]", bare && phone && !showBar && "pb-0", pin && "min-h-0 pb-0 pt-[calc(env(safe-area-inset-top)+64px)]", sk.on && "overflow-x-clip")}
    >
      {pin && <PinnedPrompt kicker={pin.kicker} kickerColor={pin.kickerColor} question={pin.question} onHide={() => dockInput.current?.blur()} />}
      {!bare && !hideTop && (
        <StudyHeader {...actions} card={card} title={title} phase={phase} deckPath={deckPath} exit={exit}
          studyPrefs={studyPrefs} shownAt={shownAt} timerResetKey={card ? `${card.cardId}:${card.seed}:${cardGen}:${retry?.count ?? 0}` : ""} counts={counts} phone={phone} transparent={phoneHorizonDone} failed={failed} />
      )}
      {stickyPrompt && (
        <StickyPrompt
          kicker={stickyPrompt.kicker}
          kickerColor={stickyPrompt.kickerColor}
          question={stickyPrompt.question}
          visible={stuck}
          onJumpTop={() => scrollPage(0, reducedMotion() ? "auto" : "smooth")}
        />
      )}

      {failed && phone && <StudyFailed onRetry={() => { if (!busy.current) void load(batch?.history.at(-1)?.cardId, batch ? undefined : failure.cardId); }} onExit={exit} batch={!!batch} />}
      {batch && (failed ? !phone : phase === "done") && (
        <BatchEnd totals={sessionTotals(sessionLog.current)} batch={batch} counts={counts} failed={failed} onExit={exit} onUndo={undo} onLoad={() => {
          if (busy.current) return;
          if (!failed) {
            batch.continuing = true;
            saveBatch(batch);
          }
          void load(batch.history.at(-1)?.cardId);
        }} />
      )}
      {!batch && !phone && failure && (
        <div className="st-batch-end">
          <p role="alert">{t("reviewGuide.failed")}</p>
          <button className="st-pri st-retry" onClick={() => load(undefined, failure.cardId)}>{t("reviewGuide.retry")}</button>
        </div>
      )}
      {!batch && phase === "done" && (scope.placement ? <PlacementDone deck={scope.deck ?? ""} /> : <Done counts={counts} scope={scope} totals={sessionTotals(sessionLog.current)} />)}

      {(stageCards.length > 0 || (card && phase !== "done")) && (
        <main ref={mainRef} inert={!!pendingSubmission && !openCanvas} style={phone ? sketchTransform(sk.view, mainRef.current) : undefined} className={cn("st-stage", bare && "st-bare", game && "st-game")}>
          <div className={cn("st-col", bare && !game && "w-full max-w-3xl")}>
            {guide && card?.grader === "self" && phase === "answer" && <p className="st-guide-recall" role="status">{t("reviewGuide.recall")}</p>}
            {retry && phase === "answer" && <AnswerRetry hint={retry.hint} />}
            {phase === "result" && result?.grade.selfReview && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className={phone ? "text-[17px] font-[620] tracking-[-0.02em]" : "text-lg font-semibold"} role="status">{t("wave1.compare")}</h2>
                <button
                  type="button"
                  className={cn("font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground", phone ? "min-h-8 text-[12.5px]" : "text-xs")}
                  onClick={() => navigate("/settings#ai")}
                >
                  {t("wave1.setupAi")}
                </button>
              </div>
            )}
            {stageCards}

            {openCanvas && currentKey !== leaving?.key && (
              <OpenCanvasAnswer
                value={dockText}
                onChange={setDockText}
                onCheck={checkDocked}
                onTyping={onTyping}
                checking={phase === "grading"}
                previewOpen={openCanvasPreview}
                setPreviewOpen={setOpenCanvasPreview}
                inputRef={dockInput}
              />
            )}

            {canvas && phase === "result" && result && currentKey !== leaving?.key && (
              <>
                <CanvasReview answer={typeof result.answer === "string" ? result.answer : dockText} />
                {result.grade.selfReview && <CanvasReference reference={String(result.key.reference ?? "")} explanation={String(result.key.explanation ?? "")} open />}
              </>
            )}
            {card && phase === "result" && result && currentKey !== leaving?.key && (
              <CardFeedback canvas={canvas} card={card} result={result} paper={paper} verdictShown={verdictShown} exiting={exiting}
                feedback={feedback} fun={fun} followUp={followUp} hasAsk={hasAsk} feedbackReady={feedbackReady}
                attemptId={attemptId} batch={batch} askFeedback={askFeedback} anotherVariant={anotherVariant}
                reference={canvas && !result.grade.selfReview && <CanvasReference reference={String(result.key.reference ?? "")} explanation={String(result.key.explanation ?? "")} open={!verdictShown} />} />
            )}
          </div>
        </main>
      )}

      {bare && !fullBleed && (
        <button
          onClick={leaveFocus}
          aria-label={t("study.action.leaveFocus")}
          title={t("study.action.leaveFocusTitle", { key: "Esc" })}
          className={cn(
            "st-leave-focus et-glass-pill fixed right-[max(1rem,env(safe-area-inset-right))] z-30 flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
            showRatings ? "st-guide-leave" : showBar ? "bottom-[calc(6.5rem+env(safe-area-inset-bottom))] sm:bottom-[calc(7.5rem+env(safe-area-inset-bottom))]" : phone ? "bottom-[max(0.5rem,env(safe-area-inset-bottom))]" : "bottom-[max(1rem,env(safe-area-inset-bottom))]",
          )}
        >
          <Minimize2 className="size-4" />
        </button>
      )}
      {card && showBar && (phase === "answer" || phase === "grading" || phase === "result" || (phase === "loading" && exiting)) && (
        <Slot ref={(el) => { slotRef.current = el; (slotSwap as React.MutableRefObject<HTMLDivElement | null>).current = el; }} className={cn(exiting && "leaving", openCanvas && !(phone && sk.on) && "st-slot-canvas")}>
          {hasAsk && !followUp.sawChat && !chatting && <AskTab fun={fun} onClick={followUp.openChat} />}
          {phone && sk.on ? (
            <div className="st-row"><SketchBar sk={sk} /></div>
          ) : hasAsk && chatting ? (
            <Composer fun={fun} chips={followUp.chips} busy={followUp.asking} onSend={followUp.askSend} onAttach={followUp.askAttach}
              attached={followUp.attached?.name} onBack={backToRating} inputRef={followUp.askInput} />
          ) : phase !== "result" ? (
            openCanvas ? (
              <OpenCanvasBar
                value={dockText}
                onChange={setDockText}
                onCheck={checkDocked}
                checking={phase === "grading"}
                inputRef={dockInput}
              />
            ) : (
            <div className="st-row">
              {phone && !hideTop && (
                <div className="relative shrink-0">
                  {plusPresence.mounted && (
                    <div
                      role="menu"
                      aria-label={t("study.action.more")}
                      className="et-pop st-plus-pop absolute bottom-[calc(100%+0.6rem)] left-0 z-20 w-[228px] rounded-[var(--et-r-md)] p-1.5"
                      style={{ "--et-pop-y": "6px", "--et-exit-y": "6px" } as CSSProperties}
                      {...plusPresence.props}
                    >
                      {[
                        { id: "scratchpad", label: t("study.action.scratchpad"), icon: Pencil, onClick: () => { setPlus(false); sk.setOn(true); } },
                        ...(!batch || batch.history.length ? [{ id: "prev", label: t("study.action.previousCard"), icon: ArrowLeftToLine, onClick: () => { setPlus(false); undo(); } }] : []),
                        { id: "suspend", label: t("study.action.suspend"), icon: Pause, onClick: () => { setPlus(false); setAside("suspend", false); } },
                        { id: "more", label: t("study.action.moreActions"), icon: MoreHorizontal, onClick: () => { setPlus(false); setTools(true); } },
                      ].map((a) => (
                        <button key={a.id} type="button" role="menuitem" onClick={a.onClick} className="flex min-h-11 w-full items-center gap-3 rounded-[var(--et-r-control)] px-3.5 text-left text-[14.5px] font-[520] text-foreground active:bg-accent">
                          <a.icon className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.85} />{a.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <button onClick={() => setPlus((v) => !v)} disabled={phase === "grading"} aria-label={plus ? t("study.action.close") : t("study.action.more")} aria-haspopup="menu" aria-expanded={plus} className="st-round disabled:opacity-40">
                    {plus ? <XIcon className="size-5" /> : <Plus className="size-5" />}
                  </button>
                </div>
              )}
              {pendingSubmission && phase === "answer" ? (
                <button className="st-pri st-retry" id="study-main" onClick={() => reveal()}>{t("compose.retry")}</button>
              ) : docked && dock ? (
                <AnswerField
                  field={dock}
                  value={dockText}
                  onChange={(v) => {
                    setDockText(v);
                    frame.current?.dockInput(v);
                  }}
                  onCheck={checkDocked}
                  onTyping={onTyping}
                  checking={phase === "grading"}
                  pinned={pin?.question}
                  mathKeys={card.type === "math"}
                  inputRef={dockInput}
                />
              ) : (
                <button className="st-pri" id="study-main" disabled={(phase === "grading" && !flipping) || phase === "loading" || waitingForFrame || (!ready && card.grader !== "self")} onClick={() => reveal()}>
                  {phase === "grading" && !flipping ? <><Loader2 className="size-4 animate-spin" /> {t("study.checking")}</> : <>
                    <span>{card.grader === "self" ? t("study.showAnswer") : t("study.check")}</span>
                    {!phone && <kbd className="st-kbd" aria-hidden>{card.grader === "self" ? "Space" : `${modKey()} ↵`}</kbd>}
                  </>}
                </button>
              )}
            </div>
            )
          ) : !card.scheduler.ratings ? (
            <div className="st-row">
              {!batch && <button className="st-sec" onClick={again}>
                <RotateCcw className="size-4" /> {t("study.drill.goAgain")}
              </button>}
              <button className="st-pri" onClick={() => rate(0)}>
                {t("study.next")}
                <span className="text-sm font-normal opacity-80">{practice ? t("study.rating.practice") : card.scheduler.next ? (new Date(card.scheduler.next).getTime() <= Date.now() + 60_000 ? t("study.drill.againToday") : t("study.drill.backRelative", { when: relative(card.scheduler.next) })) : ""}</span>
              </button>
            </div>
          ) : (
            <>
              {(!phone || guide || suggested != null || result?.grade.selfReview) && (
                <div className="st-guide-line">
                  {result?.grade.selfReview ? <div className="st-sugg">{t("wave1.closeness")}</div>
                    : guide ? <div className="st-sugg" role="status">{t("reviewGuide.prompt")}</div>
                    : <Suggestion suggested={suggested} showSpaceHint={studyPrefs.spaceAnswersCard} />}
                  <RatingHelp />
                </div>
              )}
              <Ratings card={card} selected={guide || result?.grade.selfReview ? null : (phone ? suggested : (suggested ?? 3)) as Rating | null} practice={practice} showIntervals={studyPrefs.showButtonIntervals} onRate={rate} />
            </>
          )}
          {phase === "result" && !card.scheduler.ratings && !chatting && <div className="st-sugg st-kbd">{t("study.drill.savedNote")}</div>}
        </Slot>
      )}
      {phone && card && <SketchLayer sk={sk} />}
      {phone && plusPresence.mounted && (
        <div
          className="et-modal-scrim fixed inset-0 z-[9] bg-background/60"
          data-state={plusPresence.state}
          data-closing={plusPresence.closing ? "" : undefined}
          onClick={() => setPlus(false)}
          aria-hidden="true"
        />
      )}
      {phone && card && (
        <>
          <PhoneActions {...actions} card={card} tools={tools} flagged={flagged} toggleFlag={() => void toggleFlag()} open={setSheet} scratchpad={canvas && phase === "answer" ? () => sk.setOn(true) : undefined} />
          <CardInfoSheet open={sheet === "info"} onClose={() => setSheet(null)} card={card} typeName={typeLabel(card.type)} />
          <RatingGuideSheet open={sheet === "ratings"} onClose={() => setSheet(null)} />
          <StudyOptionsSheet open={sheet === "options"} onClose={() => setSheet(null)} prefs={studyPrefs} onAll={() => navigate("/settings#study")} />
        </>
      )}
      {phase === "loading" && !card && !failed && (
        phone ? (
          <>
            <div className="m-reveal mx-auto flex w-full max-w-md flex-1 flex-col gap-3.5 px-6 pt-8" role="status" aria-label={t("study.loading")}>
              <div className="m-shimmer h-3 w-[136px] rounded-[6px]" />
              <div className="m-shimmer h-6 w-[88%] rounded-[8px]" />
              <div className="m-shimmer h-6 w-[64%] rounded-[8px]" />
              <div className="m-shimmer mx-auto mt-5 h-7 w-[44%] rounded-[8px]" />
              <div className="m-shimmer mt-5 h-3.5 w-full rounded-[7px]" />
              <div className="m-shimmer h-3.5 w-[78%] rounded-[7px]" />
            </div>
            <footer className="st-slot" aria-hidden="true">
              <div className="st-row">
                <div className="m-shimmer size-[50px] shrink-0 rounded-full" />
                <div className="m-shimmer h-[50px] min-w-0 flex-1 rounded-full" />
              </div>
            </footer>
          </>
        ) : (
          <CardSkeleton />
        )
      )}
    </div>
  );
}
