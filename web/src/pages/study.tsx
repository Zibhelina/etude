import { autoSync, STATUS_EVENT, type SyncSeen } from "@/lib/sync";
import { homeApi, refreshSidebarDueBadge } from "@/lib/home";
import { batchDeckUrl, batchEligible, batchNext, forgetReview, guideReviews, lastReviewId, readBatch, rememberReview, reviewed, saveBatch, type StudyBatch } from "@/lib/study-batch";
import { DISCORD_INVITE, GoldenTicket, hasSeenGoldenTicket, markGoldenTicketSeen } from "@/components/golden-ticket";
import { openOutside } from "@/lib/account";
import { canShowPurchases } from "@/lib/platform";
import "./study-batch.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { ArrowLeftToLine, EyeOff, FastForward, Flag, Loader2, Maximize2, MessageSquareText, Minimize2, MoreHorizontal, Pause, Pencil, Plus, RotateCcw, Undo2, X as XIcon } from "lucide-react";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CardFrame, type CardFrameHandle, type CardPrompt, type CardResult, type DockField } from "@/components/card-frame";
import { AnswerRetry } from "@/components/answer-retry";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { ChatGptReauthNotice, isChatGptReauthError } from "@/components/settings-chatgpt";
import { notifyEtudeAiQuotaExhausted } from "@/lib/ai-quota-toast";
import { api, ApiError, peekSettings, relative, type Counts, type LearnerSummary, type Rating, type Scope, type StudyCard } from "@/lib/api";
import { studyRemainingCounts } from "@/lib/study-counts";
import { agentApi, useAgentReadiness } from "@/lib/agent";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { appPath, navigate, useLocation } from "@/lib/router";
import { usePhone } from "@/lib/phone";
import { KEYBOARD_LIFT_EVENT } from "@/lib/device";
import { useFunMode } from "@/lib/fun";
import { ActionSheet, Tally } from "@/components/phone-shell";
import { SketchBar, SketchLayer, sketchTransform, useSketch } from "@/components/sketch-pad";
import { track, trackEvent } from "@/lib/telemetry";
import { emitPluginReview } from "@/lib/plugins";
import { currentView, useScreenLines } from "@/lib/screen";
import {
  AnswerField, AskTab, CardStage, cardEyebrow, fixedRect, flyOff, studyScroller, turnOver, useGlide, useStudyTypeLabel, Composer, crumbPath, shownVerdict, Eyebrow, Feedback, IconButton, modKey, PinnedPrompt, RatingHelp, Ratings, reducedMotion, Slot, splitSlot, StickyPrompt, StudyTop, Suggestion, Thread, Track, useSwapIn, Verdict,
  type ChatMsg, type FlipSide,
} from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import { openFeedback } from "@/components/feedback-dialog";

type Phase = "loading" | "answer" | "grading" | "result" | "done";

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

const studyPrefsOf = (s: any): StudyPrefs => ({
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

const formatTimer = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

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

// Once per session the page dips toward the follow-up chat, to show there's more below the feedback.
let nudged = false;

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
// After a rating: a beat for the ring on the chosen key, then the next card rises 230 ms into the fly-off.
const RATE_BEAT_MS = 50;
const NEXT_AFTER_MS = 230;

const frameKeyOf = (c: StudyCard, retries: number) => `${c.cardId}:${c.seed}:${c.typeVersion}:${retries}`;
const clip = (v: unknown, n: number) => {
  const s = typeof v === "string" ? v : JSON.stringify(v ?? null);
  return s.length > n ? s.slice(0, n) + "…" : s;
};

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
  if (!batch || batch.deck !== deck) return (
    <main className="st-batch-end min-h-dvh">
      <h2 role="alert">{t("reviewGuide.expired")}</h2>
      <button className="st-pri" onClick={() => navigate(batchDeckUrl(deck ?? ""), { replace: true })}>{deck ? t("reviewGuide.openDeck") : t("study.backToLibrary")}</button>
    </main>
  );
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
  useEffect(() => {
    if (guideReviews() || batch?.firstReview) return;
    let live = true;
    // Direct Study (including imported decks) has no composer hint. Don't reset returning users.
    void homeApi.activity().then(({ hasReviews }) => {
      if (live && !guideReviews() && hasReviews === false) setGuideActive(true);
    }).catch(() => {});
    return () => { live = false; };
  }, [batch]);
  const exit = useCallback(() => navigate(batch ? batchDeckUrl(batch.deck) : "/?library=1", { replace: !!batch }), [batch]);
  const typeLabel = useStudyTypeLabel();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("study.session"), []);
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
  const phoneMenuOpen = phone && (plus || tools);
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
  const [elapsedSec, setElapsedSec] = useState(0);
  const autoplayedFrontKeyRef = useRef<string | null>(null);
  const frontAudioSrcsRef = useRef<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const scroller = () => studyScroller(rootRef.current);
  const scrollPage = (top: number, behavior?: ScrollBehavior) => (scroller() ?? window).scrollTo({ top, behavior });
  const frame = useRef<CardFrameHandle>(null);
  const shownAt = useRef(Date.now());
  const lastCard = useRef<number | undefined>(undefined);
  // Tracks distinct review cards started in a warm-up session so the session completes cleanly at `scope.limit`.
  const warmupReviewedIds = useRef<Set<number>>(new Set());
  const busy = useRef(false);
  const studyRef = useRef({
    started: false,
    completed: false,
    startedAt: 0,
    deckName: scope.deck ?? "",
    cardsShown: 0,
    cardsDone: 0,
    cardsRemaining: 0,
    lastRating: 0,
    lastCardMs: 0,
    againCount: 0,
  });
  const cardStateName = (s: number) => (s === 0 ? "new" : s === 1 ? "learning" : s === 2 ? "review" : "relearning");
  const recordShown = (c: StudyCard, cnt: Counts | null) => {
    const st = studyRef.current;
    const rem = cnt ? cnt.new + cnt.learning + cnt.review : 0;
    st.deckName = c.deck || st.deckName;
    st.cardsRemaining = rem;
    if (!st.started) {
      st.started = true;
      st.startedAt = Date.now();
      trackEvent("study.start", {
        screen: "study",
        deckName: st.deckName,
        props: { queue_size: rem, mode: scope.placement ? "placement" : scope.ahead ? "ahead" : "review" },
      });
    }
    const idx = st.cardsShown++;
    trackEvent("card.shown", {
      screen: "study",
      deckName: st.deckName,
      props: { card_index: idx, card_state: cardStateName(c.state) },
    });
  };
  useEffect(() => {
    return () => {
      const st = studyRef.current;
      if (st.started && !st.completed && st.cardsShown > 0) {
        trackEvent("study.abandon", {
          screen: "study",
          deckName: st.deckName,
          props: {
            card_index: Math.max(0, st.cardsShown - 1),
            cards_done: st.cardsDone,
            cards_remaining: st.cardsRemaining,
            ...(st.lastRating ? { last_rating: st.lastRating } : {}),
            last_card_ms: Math.max(0, Date.now() - shownAt.current),
          },
        });
      }
    };
  }, []);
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

  // The follow-up chat under AI feedback.
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatting, setChatting] = useState(false);
  const [sawChat, setSawChat] = useState(false);
  const [asking, setAsking] = useState(false);
  const [attached, setAttached] = useState<{ id: string; name: string } | null>(null);
  const conv = useRef<{ id: string; model: string | null; primed: boolean } | null>(null);
  const fbRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const askInput = useRef<HTMLInputElement>(null);
  const quiet = useRef(0);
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
  const [typing, setTyping] = useState(false);
  const [cardPrompt, setCardPrompt] = useState<CardPrompt | null>(null);
  const [stuck, setStuck] = useState(false);
  const dockInput = useRef<HTMLInputElement>(null);
  const onDock = useCallback((f: DockField | null) => {
    // The same field again (its question changed): what's being typed stays as it is.
    setDock((was) => {
      if (!f || f.id !== was?.id) setDockText(f?.value ?? "");
      return f;
    });
  }, []);

  const resetCard = () => {
    cardGenRef.current += 1;
    askAbortRef.current?.abort();
    askAbortRef.current = null;
    setAsking(false);
    setResult(null);
    setPendingSubmission(null);
    setRetry(null);
    setAttemptId(null);
    setFeedback(null);
    setChat([]);
    setChatting(false);
    setSawChat(false);
    setAttached(null);
    setExiting(false);
    setFlip(null);
    setFlipping(false);
    setLateVerdict(false);
    setElapsedSec(0);
    setCardPrompt(null);
    setStuck(false);
    flipPending.current = false;
    frontAudioSrcsRef.current = [];
    conv.current = null;
  };

  const applyNextResult = useCallback((r: { card: StudyCard | null; counts: Counts | null }) => {
    setFailure(null);
    const guide = guideReviews();
    if (guide) setGuideActive(guide.length < 2);
    setCounts(r.counts);
    setCard(r.card);
    setPractice(false);
    setPhase(r.card ? "answer" : "done");
    shownAt.current = Date.now();
    if (r.card) {
      recordShown(r.card, r.counts);
    } else {
      const st = studyRef.current;
      if (st.started && !st.completed && st.cardsDone > 0) {
        st.completed = true;
        trackEvent("study.complete", {
          screen: "study",
          deckName: st.deckName,
          props: {
            cards_done: st.cardsDone,
            duration_ms: Math.max(0, Date.now() - st.startedAt),
            again_count: st.againCount,
          },
        });
      }
    }
    scrollPage(0);
  }, []);

  const fetchNext = useCallback(async (exclude?: number, cardId?: number) => {
    if (batch) return batchNext(batch, exclude);
    const effectiveScope = scope.warmup && scope.limit != null
      ? { ...scope, limit: Math.max(0, scope.limit - warmupReviewedIds.current.size) }
      : scope;
    if (cardId !== undefined) {
      const [card, counts] = await Promise.all([api.card(cardId), api.counts(effectiveScope)]);
      return { card, counts };
    }
    return api.next(effectiveScope, exclude);
  }, [batch, scope.deck, scope.q, scope.ahead, scope.placement, scope.warmup, scope.limit, scope.noNew, scope.order]);

  const loadFailed = useCallback((e: unknown, cardId?: number) => {
    resetCard();
    setCard(null);
    setCounts(null);
    setPhase("loading");
    setFailure({ cardId });
    if (!batch) toast.error((e as Error).message);
  }, [batch]);
  const load = useCallback(async (exclude?: number, cardId?: number) => {
    setFailure(null);
    setPhase("loading");
    resetCard();
    setCard(null);
    setReady(true);
    const gen = cardGenRef.current;
    try {
      const next = await fetchNext(exclude ?? (batch ? batch.history.at(-1)?.cardId : undefined), cardId);
      if (gen === cardGenRef.current) applyNextResult(next);
    } catch (e) {
      if (gen === cardGenRef.current) loadFailed(e, cardId);
    }
  }, [batch, fetchNext, applyNextResult, loadFailed]);

  // Recheck a live card without discarding its typed answer or revealing a new variant on focus.
  useEffect(() => {
    if (!batch || failed || phase === "loading" || phase === "grading") return;
    let live = true;
    const refresh = async () => {
      if (busy.current) return;
      if (!card) {
        const next = await batchNext(batch);
        if (live && !busy.current) applyNextResult(next);
      } else if (!await batchEligible(batch, card.cardId) && live && !busy.current) {
        await load();
      }
    };
    const check = () => {
      const rows = guideReviews();
      if (rows) setGuideActive(rows.length < 2);
      void refresh().catch(() => {});
    };
    const synced = (e: Event) => { if ((e as CustomEvent<SyncSeen>).detail?.received) check(); };
    window.addEventListener("focus", check);
    window.addEventListener(STATUS_EVENT, synced);
    return () => {
      live = false;
      window.removeEventListener("focus", check);
      window.removeEventListener(STATUS_EVENT, synced);
    };
  }, [batch, phase, failed, card, load, applyNextResult]);

  useEffect(() => {
    void load(undefined, startCard || undefined);
  }, [load, startCard]);

  // Ask Etude hears which card is up. Its answer stays out while it's being answered.
  useScreenLines(
    "study",
    card
      ? [
          `Practising ${title}: card ${card.cardId} (item ${card.itemId}, ${card.type}, deck "${card.deck}")${counts ? `, ${studyRemainingCounts(counts).total} left` : ""}`,
          phase === "result" && result
            ? `The card was answered${result.grade?.verdict ? ` (${result.grade.verdict})` : ""}; its answer is showing`
            : "The user is answering it now: don't look up or give away its answer",
          `Card on screen: ${clip(card.view, 600)}`,
        ]
      : null,
  );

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

  // Tick the card timer once per second while on the question side, stopping when flipped/answered.
  useEffect(() => {
    if (!studyPrefs.showCardTimer || phase !== "answer" || !card) return;
    const sync = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - shownAt.current) / 1000)));
    sync();
    const id = window.setInterval(sync, 500);
    return () => window.clearInterval(id);
  }, [studyPrefs.showCardTimer, phase, card?.cardId, card?.seed, retry?.count]);

  // resetCard invalidates the outgoing frame immediately. Its messages and shortcuts
  // can still arrive after busy clears but before React commits the replacement.
  const cardGen = cardGenRef.current;
  const onSubmit = useCallback(async (answer: unknown) => {
    if (cardGen !== cardGenRef.current || !card || busy.current || phase !== "answer") return;
    busy.current = true;
    setElapsedSec(Math.max(0, Math.floor((Date.now() - shownAt.current) / 1000)));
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
      if (e instanceof ApiError && e.status === 409) return loadFailed(e, card.cardId);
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

  const focused = focus || (!!card?.fitScreen && fitFocus);
  const bare = focused && !!card && phase !== "done" && phase !== "loading";
  const fitsScreen = !!card?.fitScreen;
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
  useEffect(() => {
    setDock(null);
    setDockText("");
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
  }, [card, phase, ready, twoFaced, currentKey, flipping, pendingSubmission, onSubmit, waitingForFrame]);

  const recordReview = useCallback((c: StudyCard, receipt: { reviewId: number; due: string }, rated: boolean) => {
    const review = { cardId: c.cardId, reviewId: receipt.reviewId };
    rememberReview(review, rated && guideActive);
    if (batch) {
      batch.history.push({ ...review, continuing: batch.continuing, due: receipt.due ?? null });
      saveBatch(batch);
    }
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
    const st = studyRef.current;
    try {
      if (batch && !await batchEligible(batch, card.cardId)) {
        await load();
        return;
      }
      // Never detach the live answer frame until persistence succeeds. A retry after
      // this point loads the next queue only; it must not submit the rating twice.
      const rateRes = await api.rate(card.cardId, rating, { attemptId: attemptId ?? undefined, durationMs: dur, practice });
      recordReview(card, rateRes, !!rating && !practice);
      st.cardsDone = batch ? reviewed(batch).size : st.cardsDone + 1;
      st.lastRating = rating;
      st.lastCardMs = dur;
      if (rating === 1) st.againCount++;
      trackEvent("card.answered", {
        screen: "study",
        deckName: card.deck,
        props: {
          card_index: Math.max(0, st.cardsShown - 1),
          rating,
          answer_ms: dur,
          used_hint: !!retry,
          used_ai_grade: result?.grade?.grader?.kind === "ai",
          used_ai_feedback: !!feedback?.text,
        },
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
      lastCard.current = card.cardId;
      // Fetch during the fly-off, keeping a failed load distinct from a failed rating.
      const next = fetchNext(card.cardId).then((value) => ({ value }), (error) => ({ error }));
      if (motion) {
        await sleep(RATE_BEAT_MS);
        setLeaving({ key: currentKey, card, rect: fixedRect(el), paper, done: false });
      }
      setExiting(true);
      const [res] = await Promise.all([next, motion ? sleep(NEXT_AFTER_MS) : null]);
      if ("error" in res) return loadFailed(res.error);
      resetCard();
      setReady(true);
      applyNextResult(res.value);
    } catch (e) {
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
    if (studyPrefsRef.current.audioInterruptOnAnswer) {
      frame.current?.stopAudio();
      backFrame.current?.stopAudio();
    }
    try {
      const previous = batch?.history.at(-1);
      const last = lastReviewId();
      if (batch && !previous) return;
      // The server's Undo targets the device's most recent review. Don't undo a
      // known intervening review from another pane or an earlier session.
      if (previous && last !== previous.reviewId) return toast(t("reviewGuide.undoChanged"));
      const r = await api.undo(previous?.reviewId);
      if (!r) return toast(t("study.toast.nothingToUndo"));
      if (batch && previous) {
        if (previous.cardId !== r.cardId) return toast(t("reviewGuide.undoChanged"));
        batch.history.pop();
        batch.continuing = previous.continuing;
        saveBatch(batch);
        studyRef.current.cardsDone = reviewed(batch).size;
      }
      forgetReview(r.cardId, last, batch?.history.at(-1)?.reviewId);
      const rows = guideReviews();
      if (rows) setGuideActive(rows.length < 2);
      if (batch) {
        toast(t("study.toast.undidRating"));
        await load();
        return;
      }
      warmupReviewedIds.current.delete(r.cardId);
      toast(t("study.toast.undidRating"));
      await load(undefined, r.cardId);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [batch, load, t]);

  /** A drill: record this result, then go straight into another run of the same card. */
  const again = useCallback(async () => {
    if (cardGen !== cardGenRef.current || !card || phase !== "result" || busy.current) return;
    busy.current = true;
    if (studyPrefsRef.current.audioInterruptOnAnswer) {
      frame.current?.stopAudio();
      backFrame.current?.stopAudio();
    }
    try {
      const receipt = await api.rate(card.cardId, 0, { attemptId: attemptId ?? undefined, durationMs: Date.now() - shownAt.current, practice });
      recordReview(card, receipt, false);
      await load(undefined, card.cardId);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [cardGen, load, recordReview, card, phase, attemptId, practice]);

  /** Same card, a new random variant, as practice: logged but doesn't move the schedule. */
  const anotherVariant = useCallback(async () => {
    if (!card || busy.current) return;
    busy.current = true;
    try {
      const c = await api.card(card.cardId);
      setCard(c);
      resetCard();
      setReady(true);
      setPractice(true);
      setPhase("answer");
      shownAt.current = Date.now();
    } catch (e) {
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

  // ---------------------------------------------------------------- the follow-up chat
  const hasAsk = assistant.status === "ready" && phase === "result" && !!feedback?.text && !bare && !exiting;
  const headerH = () => rootRef.current?.querySelector<HTMLElement>(".st-top")?.offsetHeight ?? 64;
  const scrollY = () => scroller()?.scrollTop ?? window.scrollY;
  const viewTop = () => scroller()?.getBoundingClientRect().top ?? 0;
  const viewH = () => scroller()?.clientHeight ?? window.innerHeight;
  const maxScroll = () => {
    const sc = scroller();
    return Math.max(0, sc ? sc.scrollHeight - sc.clientHeight : document.documentElement.scrollHeight - window.innerHeight);
  };
  const chatPos = () => {
    const el = fbRef.current;
    return el ? Math.max(0, el.getBoundingClientRect().top - viewTop() + scrollY() - headerH() - 14) : 0;
  };
  const chatTop = () => Math.min(chatPos(), maxScroll());
  // The page ends where the chat starts: scrolled to the bottom, the feedback sits under the header.
  const sizePad = useCallback(() => {
    const pad = padRef.current;
    if (!pad) return;
    let h = 0;
    // Resizing the pad can clamp the scroll position; that isn't the reader scrolling back up.
    quiet.current = Math.max(quiet.current, Date.now() + 250);
    pad.style.height = "0px";
    for (let i = 0; i < 8; i++) {
      const need = chatPos() - maxScroll();
      if (Math.abs(need) < 1) break;
      h = Math.max(0, h + need);
      pad.style.height = `${h}px`;
    }
  }, []);
  const glide = (top: number) => {
    quiet.current = Date.now() + 700;
    scrollPage(top, reducedMotion() ? "auto" : "smooth");
  };
  const openChat = useCallback(() => {
    setChatting(true);
    setSawChat(true);
    requestAnimationFrame(() => {
      sizePad();
      glide(chatTop());
      if (!phone) askInput.current?.focus({ preventScroll: true });
    });
  }, [phone, sizePad]);
  const backToRating = useCallback(() => {
    setChatting(false);
    askInput.current?.blur();
    glide(0);
  }, []);

  useLayoutEffect(() => {
    if (hasAsk) sizePad();
  }, [hasAsk, chat.length, feedback?.text, sizePad]);
  useEffect(() => {
    if (!hasAsk) return;
    const onScroll = () => {
      if (Date.now() < quiet.current) return;
      const fb = fbRef.current;
      if (!fb) return;
      const slotH = slotRef.current?.offsetHeight ?? 96;
      const bottom = fb.getBoundingClientRect().bottom - viewTop() + scrollY();
      const T = Math.min(chatTop(), Math.max(30, bottom - (viewH() - slotH) + 30));
      const y = scrollY();
      setChatting((on) => {
        if (!on && y >= T) {
          setSawChat(true);
          return true;
        }
        if (on && y < Math.max(8, T - 80)) return false;
        return on;
      });
    };
    const onResize = () => sizePad();
    const target: EventTarget = scroller() ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    if (!nudged && !reducedMotion()) {
      nudged = true;
      let t2: number | undefined;
      const t1 = window.setTimeout(() => {
        quiet.current = Date.now() + 1600;
        scrollPage(Math.min(120, chatTop()), "smooth");
        t2 = window.setTimeout(() => scrollPage(0, "smooth"), 650);
      }, 700);
      return () => {
        window.clearTimeout(t1);
        if (t2 !== undefined) window.clearTimeout(t2);
        target.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", onResize);
      };
    }
    return () => {
      target.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, [hasAsk, sizePad]);

  const ensureConv = async () => {
    if (conv.current) return conv.current;
    const gen = cardGenRef.current;
    const m = await agentApi.models();
    if (gen !== cardGenRef.current) throw new Error("cancelled");
    if (!m.configured || !m.default) throw new Error(t("study.chat.aiNotConfigured"));
    const c = await agentApi.create(m.default);
    if (gen !== cardGenRef.current) throw new Error("cancelled");
    conv.current = { id: c.id, model: m.default, primed: false };
    return conv.current;
  };

  const askSend = useCallback(async (q: string) => {
    if (!card || asking) return;
    const gen = cardGenRef.current;
    askAbortRef.current?.abort();
    const ctl = new AbortController();
    askAbortRef.current = ctl;
    setAsking(true);
    quiet.current = Date.now() + 900;
    setChat((m) => [...m, { me: true, text: q }, { text: "", typing: true }]);
    requestAnimationFrame(() => {
      if (gen !== cardGenRef.current) return;
      sizePad();
      glide(maxScroll());
    });
    const setLast = (f: (m: ChatMsg) => ChatMsg) => {
      if (gen !== cardGenRef.current) return;
      setChat((all) => (all.length ? [...all.slice(0, -1), f(all[all.length - 1])] : all));
    };
    try {
      const c = await ensureConv();
      if (gen !== cardGenRef.current || ctl.signal.aborted) return;
      let text = q;
      if (!c.primed) {
        // The first question carries the card, so the assistant knows what's being asked about.
        text = [
          "I'm in a study session and just answered this card. Answer my question about it briefly and plainly.",
          `Deck: ${card.deck}. Card type: ${card.type}.`,
          `Card: ${clip(card.view, 1500)}`,
          result ? `Answer key: ${clip(result.key, 1500)}` : "",
          result ? `My answer: ${clip(result.answer, 800)}` : "",
          result?.grade.verdict ? `Verdict: ${result.grade.verdict}.` : "",
          feedback?.text ? `Feedback I got: ${feedback.text}` : "",
          "",
          `My question: ${q}`,
        ].filter(Boolean).join("\n");
      }
      let acc = "";
      let failed = "";
      await agentApi.send(
        c.id,
        { text, attachments: attached ? [attached.id] : [], model: c.model, page: appPath() + location.search, view: currentView() },
        (e) => {
          if (gen !== cardGenRef.current || ctl.signal.aborted) return;
          if (e.type === "text") {
            acc += e.delta;
            setLast((m) => ({ ...m, text: acc }));
          } else if (e.type === "error") failed = e.error;
          else if (e.type === "done") {
            const content = e.message.content as { text?: string; error?: string };
            if (content.text) acc = content.text;
            if (content.error && !acc) failed = content.error;
          }
        },
        ctl.signal,
      );
      if (gen !== cardGenRef.current || ctl.signal.aborted) return;
      c.primed = true;
      setAttached(null);
      if (failed && !acc) notifyEtudeAiQuotaExhausted(failed);
      setLast(() => (failed && !acc ? { text: t("study.chat.answerError", { error: failed }), rawError: failed, error: true } : { text: acc || "…" }));
    } catch (e) {
      if (gen !== cardGenRef.current || ctl.signal.aborted) return;
      const msg = (e as Error).message;
      notifyEtudeAiQuotaExhausted(msg);
      setLast(() => ({ text: msg, error: true }));
    } finally {
      if (askAbortRef.current === ctl) askAbortRef.current = null;
      if (gen === cardGenRef.current) {
        setAsking(false);
        requestAnimationFrame(() => {
          if (gen !== cardGenRef.current) return;
          sizePad();
          glide(maxScroll());
        });
      }
    }
  }, [card, asking, attached, result, feedback?.text, sizePad]);

  const askAttach = useCallback(async (f: File) => {
    const gen = cardGenRef.current;
    try {
      const c = await ensureConv();
      const meta = await agentApi.upload(c.id, f);
      if (gen !== cardGenRef.current) return;
      setAttached({ id: meta.id, name: meta.name });
    } catch (e) {
      if (gen !== cardGenRef.current) return;
      toast.error((e as Error).message);
    }
  }, []);

  const usedChips = new Set(chat.filter((m) => m.me).map((m) => m.text));
  const chips = (result?.grade.verdict === "correct"
    ? [t("study.chat.chipSimpler"), t("study.chat.chipExample")]
    : [t("study.chat.chipMissed"), t("study.chat.chipSimpler"), t("study.chat.chipExample")]
  ).filter((c) => !usedChips.has(c));

  // ---------------------------------------------------------------- keys
  const onKey = useCallback((key: string) => {
    if (cardGen !== cardGenRef.current) return;
    if (phoneMenuOpen) {
      if (key === "Escape") { setPlus(false); setTools(false); }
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

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (rootRef.current?.closest("[inert]")) return;
      if (rootRef.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      if (document.querySelector('[role="dialog"]:not([data-state="closed"]), [role="alertdialog"]:not([data-state="closed"]), [role="menu"]:not([data-state="closed"])')) return;
      const t = e.target instanceof Element ? e.target : document.activeElement;
      if (t?.closest("input, textarea, select, [contenteditable], [data-agent-panel], [data-minimi-chat], .cm-editor, .excalidraw")) return;
      if ((e.key === " " || e.key === "Enter") && t?.closest("button, a[href]")) return;
      if (e.repeat) {
        if (e.key === " ") e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (phoneMenuOpen) onKey("Escape");
        else if (chatting) backToRating();
        else if (focused) leaveFocus();
        else exit();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") return onKey("Mod+Enter");
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return onKey("Undo");
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.key === " ") e.preventDefault();
        onKey(e.key);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onKey, phoneMenuOpen, focused, leaveFocus, chatting, backToRating, exit]);

  const suggested = result?.grade.suggested ?? null;
  const remaining = studyRemainingCounts(counts);
  const total = remaining.total;
  const done = batch ? reviewed(batch).size : (counts?.doneToday ?? 0);
  const guide = guideActive && !practice && !!card?.scheduler.ratings;
  const showRatings = phase === "result" && !!card?.scheduler.ratings && !chatting && !(phone && sk.on);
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
  // In focus mode the header and the card's badges go, and the bottom bar only shows when it has
  // something to press: not while grading, nor while a card that submits by itself keeps Check disabled.
  // A card whose field is down there keeps the bar: the field is in it.
  const docked = phone && !!dock && !pendingSubmission && (phase === "answer" || phase === "grading");
  const idleBar = phase === "grading" || (phase === "answer" && !ready && !pendingSubmission && card?.grader !== "self" && !docked);
  // Self-submitting games use the whole stage even with the study header visible.
  const game = fitsScreen && phase === "answer";
  const fitStage = bare || (game && idleBar);
  const showBar = !fitStage || !idleBar;
  // A game on a phone gets the whole screen while it's played, with no button over it: it offers its own way
  // out (etude.leaveFocus()).
  const fullBleed = bare && phone && fitsScreen && !showBar;
  // Typing in it, the header steps aside. A card with a picture has its question pinned at the top instead and
  // shows only the picture, down to the field; a card without one shows whole, from its top.
  const hideTop = docked && typing;
  const pin = hideTop && dock?.picture && dock.question ? dock : null;
  const stickyPrompt = !pin && !bare && !hideTop && phase !== "done" && !exiting && cardPrompt && (cardPrompt.kicker || cardPrompt.question) ? cardPrompt : null;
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
  const onTyping = (on: boolean) => {
    setTyping(on);
    if (on) requestAnimationFrame(() => scrollPage(0));
  };
  const checkDocked = () => {
    // The keyboard goes away so the result shows whole. Empty is an answer too: "I don't know".
    dockInput.current?.blur();
    reveal(true);
  };
  // The picture takes the height from under the pinned question to the field: measured again as the keyboard
  // comes up (the field rides up with it before the page shrinks, see native-shell.ts) and as the page resizes.
  const staged = !!pin;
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
        const lift = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--keyboard-lift")) || 0;
        const fieldTop = window.innerHeight - lift - slot.offsetHeight;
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
  const verdictShown = card?.showVerdict !== false ? shownVerdict(result?.grade.verdict) : null;
  const slotSwap = useSwapIn(`${currentKey}:${phase === "result" ? "r" : "a"}`);
  const deckPath = crumbPath(card?.deck, scope.deck);
  const canAct = !!card && (phase === "answer" || phase === "result");

  const src = (c: StudyCard) => `/frame/${encodeURIComponent(c.type)}?v=${encodeURIComponent(c.typeVersion)}`;
  const renderCard = (c: StudyCard, key: string, live: boolean, isPaper: boolean, style?: React.CSSProperties) => (
    <CardStage
      key={key}
      ref={(el) => { if (el) cardEls.current.set(key, el); else cardEls.current.delete(key); }}
      paper={isPaper}
      style={style}
      className={cn(!live && "st-leaving")}
      eyebrow={!fitStage && !(live && staged) && <Eyebrow items={cardEyebrow(c, { ahead: scope.ahead, practice, typeLabel: typeLabel(c.type) })} />}
      aside={live && !isPaper && phase === "result" && verdictShown ? <Verdict verdict={verdictShown} score={result?.grade.score} late={lateVerdict} /> : undefined}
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
          const r = await api.recordRun(c.cardId, c.seed, answer, { durationMs: durationMs ?? Date.now() - shownAt.current, practice, asOf: c.asOf, noAi });
          if (cardGen !== cardGenRef.current) return r;
          if (r.grade.selfReview && r.key) {
            const res = { grade: r.grade, key: r.key, answer };
            setAttemptId(r.attemptId);
            setResult(res);
            frame.current?.showResult(res);
            setPhase("result");
          }
          if (r.reviewId !== null) {
            recordReview(c, { reviewId: r.reviewId, due: r.due }, c.scheduler.ratings && !practice);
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
        dock={live && phone && !c.fitScreen && c.grader !== "self"}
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

  const tallyTip = counts && (
    <span className="flex items-center gap-2.5 tabular">
      <Tooltip><TooltipTrigger asChild><span className="text-new">{fmtNumber(remaining.new)}</span></TooltipTrigger><TooltipContent>{t("study.counts.new")}</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><span className="text-learn">{fmtNumber(remaining.learning)}</span></TooltipTrigger><TooltipContent>{t("study.counts.learning")}</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><span className="text-review">{fmtNumber(remaining.review)}</span></TooltipTrigger><TooltipContent>{t("study.counts.review")}</TooltipContent></Tooltip>
    </span>
  );

  return (
    <div
      ref={rootRef}
      className={cn("flex min-h-dvh w-full flex-col", showRatings ? "st-guide-host" : showBar && !(phase === "loading" && !card) && !(batch && phase === "done") ? "pb-[calc(9.5rem+env(safe-area-inset-bottom))]" : "pb-6", (bare || hideTop) && "pt-[env(safe-area-inset-top)]", bare && phone && !showBar && "pb-0", pin && "min-h-0 pb-0 pt-[calc(env(safe-area-inset-top)+64px)]", sk.on && "overflow-x-clip")}
    >
      {pin && <PinnedPrompt kicker={pin.kicker} kickerColor={pin.kickerColor} question={pin.question} onHide={() => dockInput.current?.blur()} />}
      {!bare && !hideTop && (
        <StudyTop title={title} crumb={deckPath} onBack={exit} backLabel={batch ? t("reviewGuide.openDeck") : undefined}>
          {card && phase !== "done" && <span className="st-tag max-md:hidden">{typeLabel(card.type)}</span>}
          {studyPrefs.showCardTimer && card && phase !== "done" && phase !== "loading" && (
            <span className="tabular text-[13px] font-medium text-muted-foreground" aria-label={t("study.timer.aria")}>
              {formatTimer(card.maxAnswerSeconds > 0 ? Math.min(elapsedSec, card.maxAnswerSeconds) : elapsedSec)}
            </span>
          )}
          {counts && batch && phase !== "done" && studyPrefs.showRemainingCount && (
            <div className="st-prog">
              {batch.continuing ? <Tally n={remaining.new} l={remaining.learning} r={remaining.review} /> : <>
                <span aria-label={t("reviewGuide.progress", { done: fmtNumber(done), total: fmtNumber(done + total) })}>{fmtNumber(done)} / {fmtNumber(done + total)}</span>
                <Track value={done / Math.max(1, done + total)} />
              </>}
            </div>
          )}
          {counts && !batch && (
            <div className="st-prog">
              {studyPrefs.showRemainingCount && total > 0 && (phone ? <Tally n={remaining.new} l={remaining.learning} r={remaining.review} className="text-[12px]" /> : tallyTip)}
              <Track value={done + total ? done / (done + total) : 0} />
            </div>
          )}
          {!(batch && !card) && <div className="flex items-center gap-0.5">
            <IconButton label={t("study.action.undoRating")} title={t("study.action.undoRatingTitle", { shortcut: `${modKey()} Z` })} disabled={phase === "loading" || phase === "grading" || (!!batch && !batch.history.length)} onClick={undo}>
              <Undo2 className="size-5" strokeWidth={1.8} />
            </IconButton>
            {card && !phone && (
              <IconButton label={t("study.action.editCard")} className="phone:hidden" disabled={!canAct} onClick={() => navigate(`/browse?item=${encodeURIComponent(card.itemId)}`)}>
                <Pencil className="size-5" strokeWidth={1.8} />
              </IconButton>
            )}
            {reportCard && !phone && (
              <IconButton label={t("feedback.reportCard")} disabled={!canAct} onClick={reportCard}>
                <Flag className="size-[18px]" strokeWidth={1.8} />
              </IconButton>
            )}
            {phone ? (
              <IconButton label={t("study.action.cardActions")} disabled={!canAct} onClick={() => setTools(true)}>
                <MoreHorizontal className="size-5" strokeWidth={1.8} />
              </IconButton>
            ) : (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="st-ib" aria-label={t("study.action.more")} title={t("study.action.more")} disabled={!canAct}>
                    <MoreHorizontal className="size-5" strokeWidth={1.8} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem onClick={() => setAside("bury", false)}><EyeOff />{t("study.action.buryCard")}<kbd className="ml-auto pl-4 text-xs opacity-60">-</kbd></DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAside("bury", true)}><EyeOff />{t("study.action.buryNote")}<kbd className="ml-auto pl-4 text-xs opacity-60">=</kbd></DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAside("suspend", false)}><Pause />{t("study.action.suspendCard")}<kbd className="ml-auto pl-4 text-xs opacity-60">@</kbd></DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setAside("suspend", true)}><Pause />{t("study.action.suspendNote")}<kbd className="ml-auto pl-4 text-xs opacity-60">!</kbd></DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={enterFocus}><Maximize2 />{t("study.action.focusCard")}<kbd className="ml-auto pl-4 text-xs opacity-60">{t("study.action.escLeaves", { key: "Esc" })}</kbd></DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>}
        </StudyTop>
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

      {batch && (failed || phase === "done") && (
        <BatchEnd batch={batch} counts={counts} failed={failed} onExit={exit} onUndo={undo} onLoad={() => {
          if (busy.current) return;
          if (!failed) {
            batch.continuing = true;
            saveBatch(batch);
          }
          void load(batch.history.at(-1)?.cardId);
        }} />
      )}
      {!batch && failure && <div className="st-batch-end"><button className="st-pri" onClick={() => load(undefined, failure.cardId)}>{t("reviewGuide.retry")}</button></div>}
      {!batch && phase === "done" && (scope.placement ? <PlacementDone deck={scope.deck ?? ""} /> : <Done counts={counts} scope={scope} />)}

      {(stageCards.length > 0 || (card && phase !== "done")) && (
        <main ref={mainRef} inert={!!pendingSubmission} style={phone ? sketchTransform(sk.view, mainRef.current) : undefined} className={cn("st-stage", bare && "st-bare", game && "st-game")}>
          <div className={cn("st-col", bare && !game && "w-full max-w-3xl")}>
            {guide && card?.grader === "self" && phase === "answer" && <p className="st-guide-recall" role="status">{t("reviewGuide.recall")}</p>}
            {retry && phase === "answer" && <AnswerRetry hint={retry.hint} />}
            {phase === "result" && result?.grade.selfReview && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold" role="status">{t("wave1.compare")}</h2>
                <button
                  type="button"
                  className="text-xs font-medium text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
                  onClick={() => navigate("/settings#ai")}
                >
                  {t("wave1.setupAi")}
                </button>
              </div>
            )}
            {stageCards}

            {card && phase === "result" && result && currentKey !== leaving?.key && (
              <section className={cn("flex flex-col gap-4", exiting && "st-fade-out")}>
                {paper && verdictShown && <div><Verdict verdict={verdictShown} score={result.grade.score} /></div>}
                {(result.grade.adaptive?.reason || (verdictShown && result.grade.grader.kind === "ai" && result.grade.grader.model)) && (
                  <div className="st-rise flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {result.grade.adaptive?.reason && <span>{t("study.result.pickedForYou", { reason: result.grade.adaptive.reason })}</span>}
                    {verdictShown && result.grade.grader.kind === "ai" && result.grade.grader.model && <span className="truncate">{t("study.result.gradedBy", { model: result.grade.grader.model.split("/").pop() ?? "" })}</span>}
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
            "et-glass-pill fixed right-[max(1rem,env(safe-area-inset-right))] z-30 flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground",
            showRatings ? "st-guide-leave" : showBar ? "bottom-[calc(6.5rem+env(safe-area-inset-bottom))] sm:bottom-[calc(7.5rem+env(safe-area-inset-bottom))]" : phone ? "bottom-[max(0.5rem,env(safe-area-inset-bottom))]" : "bottom-[max(1rem,env(safe-area-inset-bottom))]",
          )}
        >
          <Minimize2 className="size-4" />
        </button>
      )}
      {card && showBar && (phase === "answer" || phase === "grading" || phase === "result" || (phase === "loading" && exiting)) && (
        <Slot ref={(el) => { slotRef.current = el; (slotSwap as React.MutableRefObject<HTMLDivElement | null>).current = el; }} className={cn(exiting && "leaving")}>
          {hasAsk && !sawChat && !chatting && <AskTab fun={fun} onClick={openChat} />}
          {phone && sk.on ? (
            <div className="st-row"><SketchBar sk={sk} /></div>
          ) : hasAsk && chatting ? (
            <Composer fun={fun} chips={chips} busy={asking} onSend={askSend} onAttach={askAttach} attached={attached?.name} onBack={backToRating} inputRef={askInput} />
          ) : phase !== "result" ? (
            <div className="st-row">
              {phone && !hideTop && (
                <div className="relative shrink-0">
                  {plusPresence.mounted && (
                    <div
                      className="et-pop et-glass-popover absolute bottom-[calc(100%+0.6rem)] left-0 z-20 w-60 rounded-[22px] p-1.5"
                      style={{ "--et-pop-y": "6px", "--et-exit-y": "6px" } as CSSProperties}
                      {...plusPresence.props}
                    >
                      {[
                        { id: "scratchpad", label: t("study.action.scratchpad"), icon: Pencil, hl: true, onClick: () => { setPlus(false); sk.setOn(true); } },
                        ...(!batch || batch.history.length ? [{ id: "prev", label: t("study.action.previousCard"), icon: ArrowLeftToLine, onClick: () => { setPlus(false); undo(); } }] : []),
                        { id: "suspend", label: t("study.action.suspend"), icon: Pause, onClick: () => { setPlus(false); setAside("suspend", false); } },
                        { id: "more", label: t("study.action.moreActions"), icon: MoreHorizontal, onClick: () => { setPlus(false); setTools(true); } },
                      ].map((a) => (
                        <button key={a.id} onClick={a.onClick} className={cn("flex h-[2.9rem] w-full items-center gap-3 rounded-full px-4 text-[15px] active:bg-accent", a.hl ? "bg-highlight/10 text-highlight" : "text-foreground/85")}>
                          <a.icon className="size-5" />{a.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <button onClick={() => setPlus((v) => !v)} disabled={phase === "grading"} aria-label={plus ? t("study.action.close") : t("study.action.more")} aria-expanded={plus} className="st-round disabled:opacity-40">
                    {plus ? <XIcon className="size-5" /> : <Plus className="size-5" />}
                  </button>
                </div>
              )}
              {pendingSubmission && phase === "answer" ? (
                <button className="st-pri" id="study-main" onClick={() => reveal()}>{t("compose.retry")}</button>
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
                  inputRef={dockInput}
                />
              ) : (
                <button className="st-pri" id="study-main" disabled={(phase === "grading" && !flipping) || phase === "loading" || waitingForFrame || (!ready && card.grader !== "self")} onClick={() => reveal()}>
                  {phase === "grading" && !flipping ? <><Loader2 className="size-4 animate-spin" /> {t("study.checking")}</> : card.grader === "self" ? t("study.showAnswer") : t("study.check")}
                </button>
              )}
            </div>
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
              <div className="st-guide-line">
                {result?.grade.selfReview ? <div className="st-sugg">{t("wave1.closeness")}</div>
                  : guide ? <div className="st-sugg" role="status">{t("reviewGuide.prompt")}</div>
                  : <Suggestion suggested={suggested} showSpaceHint={studyPrefs.spaceAnswersCard} />}
                {!guide && <RatingHelp />}
              </div>
              <Ratings card={card} guide={guide} selected={guide || result?.grade.selfReview ? null : (suggested ?? 3) as Rating} practice={practice} showIntervals={studyPrefs.showButtonIntervals} onRate={rate} />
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
        <ActionSheet
          open={tools}
          onClose={() => setTools(false)}
          title={card.deck.split("::").pop()}
          description={card.generated ? t("study.sheet.typeVariant", { type: typeLabel(card.type) }) : typeLabel(card.type)}
          groups={[
            ...(!batch || batch.history.length ? [[{ label: t("study.action.undoRating"), icon: Undo2, onClick: undo }]] : []),
            [
              { label: t("study.action.buryCardShort"), icon: EyeOff, hint: t("study.action.untilTomorrow"), onClick: () => setAside("bury", false) },
              { label: t("study.action.buryNote"), icon: EyeOff, onClick: () => setAside("bury", true) },
              { label: t("study.action.suspendCard"), icon: Pause, onClick: () => setAside("suspend", false) },
              { label: t("study.action.suspendNote"), icon: Pause, onClick: () => setAside("suspend", true) },
            ],
            [
              { label: t("study.action.focusCard"), icon: Maximize2, hint: t("study.action.hideEverythingElse"), onClick: enterFocus },
              { label: t("study.action.editCard"), icon: Pencil, onClick: () => navigate(`/browse?item=${encodeURIComponent(card.itemId)}`) },
            ],
            ...(reportCard ? [[{ label: t("feedback.reportCard"), icon: Flag, onClick: reportCard }]] : []),
          ]}
        />
      )}
      {phase === "loading" && !card && !failed && (
        <EtudeLoadingScreen size={96} className={cn("flex-1", !bare && !hideTop && "pb-[54px]")} />
      )}
    </div>
  );
}

function BatchEnd({ batch, counts, failed, onExit, onUndo, onLoad }: {
  batch: StudyBatch; counts: Counts | null; failed: boolean; onExit(): void; onUndo(): void; onLoad(): void;
}) {
  const { t, fmtNumber, fmtDateTime } = useI18n();
  const n = reviewed(batch).size;
  const single = batch.cardIds.length === 1;
  const due = single && n ? batch.history.at(-1)?.due : null;
  const again = !failed && n > 0 && !single && studyRemainingCounts(counts).total > 0;
  const [showTicket] = useState(() => !!batch.firstReview && !failed && n > 0 && canShowPurchases() && !hasSeenGoldenTicket());
  useEffect(() => {
    refreshSidebarDueBadge();
    if (n) void autoSync();
  }, [n]);
  useEffect(() => {
    if (showTicket) markGoldenTicketSeen();
  }, [showTicket]);
  return (
    <main className="st-batch-end">
      <h2 role="status">{!n ? t("reviewGuide.saved", { count: batch.cardIds.length })
        : single ? t("reviewGuide.reviewed", { deck: batch.deck })
        : t("reviewGuide.studied", { count: n, n: fmtNumber(n), deck: batch.deck })}</h2>
      {failed ? <p role="alert">{t("reviewGuide.failed")}</p> : !n ? <>
        <p>{t("reviewGuide.ready", { saved: fmtNumber(batch.cardIds.length), ready: fmtNumber(0) })}</p>
        <p>{t("reviewGuide.none")}</p>
      </> : again ? <p>{t("reviewGuide.againReady")}</p> : null}
      {due && Number.isFinite(Date.parse(due)) && <p><time dateTime={due}>{t("reviewGuide.nextDue", { when: fmtDateTime(due, { dateStyle: "medium", timeStyle: "short" }) })}</time></p>}
      <div className="st-batch-actions">
        {failed || again ? <button className="st-pri" onClick={onLoad}>{t(failed ? "reviewGuide.retry" : "reviewGuide.continue")}</button>
          : single && n > 0 ? <button className="st-pri" onClick={() => navigate(batchDeckUrl(batch.deck, true), { replace: true })}>{t("reviewGuide.add")}</button> : null}
        <button className={failed || again || (single && n) ? "st-sec" : "st-pri"} onClick={onExit}>{t(failed || !n ? "reviewGuide.openDeck" : "reviewGuide.done")}</button>
      </div>
      {n > 0 && <button className="st-batch-undo" onClick={onUndo}><Undo2 className="size-4" />{t("study.toast.undo")}</button>}
      {showTicket && (
        <div className="mt-8 w-full max-w-[520px]">
          <GoldenTicket onOpen={() => openOutside(DISCORD_INVITE)} />
        </div>
      )}
    </main>
  );
}

function PlacementDone({ deck }: { deck: string }) {
  const { t } = useI18n();
  const [summary, setSummary] = useState<LearnerSummary | null>(null);
  useEffect(() => {
    api.skills(deck).then(setSummary, () => setSummary(null));
  }, [deck]);
  const skills = summary?.adaptive ? summary.skills.filter((s) => s.placement) : [];
  return (
    <div className="st-rise flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h2 className="st-serif text-4xl font-semibold tracking-tight sm:text-[2.6rem]">{t("study.placement.doneTitle")}</h2>
      {skills.length > 0 ? (
        <ul className="flex flex-col gap-1 text-muted-foreground">
          {skills.map((s) => (
            <li key={s.skill}>
              {splitSlot(
                t("study.placement.skillStart", { skill: "\0", frontier: s.placement!.frontier }),
                <span className="font-medium text-foreground">{s.skill}</span>,
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="max-w-sm text-muted-foreground">{t("study.placement.nothingToPlace")}</p>
      )}
      <p className="max-w-sm text-sm text-muted-foreground">{t("study.placement.quickChecksHint")}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <button className="st-sec" onClick={() => navigate(`/deck?${new URLSearchParams({ name: deck })}`)}>{t("study.placement.backToDeck")}</button>
        <button className="st-pri" onClick={() => navigate(`/study?${new URLSearchParams({ deck })}`)}>{t("study.placement.startStudying")}</button>
      </div>
    </div>
  );
}

/** A concept path as people read it: the last segment, dashes as spaces. */
const conceptName = (path: string) => (path.split("::").pop() ?? path).replace(/[-_]+/g, " ");

function Done({ counts, scope }: { counts: Counts | null; scope: Scope }) {
  const { t, fmtNumber, fmtList } = useI18n();
  useEffect(() => { void autoSync(); }, []);
  const aheadUrl = () => {
    const p = new URLSearchParams();
    if (scope.deck) p.set("deck", scope.deck);
    if (scope.q) p.set("q", scope.q);
    p.set("ahead", "1");
    return `/study?${p}`;
  };
  const unlockConcepts = counts?.unlockWith ?? [];
  const unlockText = counts?.locked
    ? t("study.done.unlockLocked", {
        count: counts.locked,
        n: fmtNumber(counts.locked),
        concepts: fmtList(unlockConcepts.map((_, i) => `\u0001${i}\u0001`)),
      })
    : "";
  return (
    <div className="st-rise flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h2 className="st-serif text-4xl font-semibold tracking-tight sm:text-[2.9rem]">{scope.ahead ? t("study.done.aheadTitle") : t("study.done.title")}</h2>
      <p className="max-w-sm text-muted-foreground">
        {counts?.doneToday ? `${t("study.done.reviewsToday", { count: counts.doneToday, n: fmtNumber(counts.doneToday) })} ` : ""}
        {scope.ahead ? t("study.done.noCardsInDeck") : counts?.nextDue ? t("study.done.nextCardBack", { when: relative(counts.nextDue) }) : t("study.done.nothingScheduled")}
      </p>
      {!!counts?.locked && (
        <p className="max-w-sm text-sm text-muted-foreground [text-wrap:balance]">
          {unlockText.split(/(\u0001\d+\u0001)/g).map((part, idx) => {
            const m = /^\u0001(\d+)\u0001$/.exec(part);
            if (!m) return part;
            const c = unlockConcepts[Number(m[1])];
            return <span key={c ?? idx} className="whitespace-nowrap text-foreground">{conceptName(c)}</span>;
          })}
        </p>
      )}
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <button className="st-sec" onClick={() => navigate("/?library=1")}>{t("study.backToLibrary")}</button>
        {!scope.ahead && counts?.nextDue && (
          <button className="st-pri" onClick={() => navigate(aheadUrl())} title={t("study.done.practiceAheadTitle")}>
            <FastForward className="size-4" />{t("study.done.practiceAhead")}
          </button>
        )}
      </div>
    </div>
  );
}
