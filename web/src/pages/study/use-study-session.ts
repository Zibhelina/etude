import { STATUS_EVENT, type SyncSeen } from "@/lib/sync";
import { homeApi } from "@/lib/home";
import { batchEligible, batchNext, guideReviews, reviewed, type StudyBatch } from "@/lib/study-batch";
import { useEffect, useRef } from "react";
import type { CardResult } from "@/components/card-frame";
import type { Counts, Rating, Scope, StudyCard } from "@/lib/api";
import { studyRemainingCounts } from "@/lib/study-counts";
import { track, trackEvent } from "@/lib/telemetry";
import { useScreenLines } from "@/lib/screen";
import { clip, type Phase } from "./session";

interface SessionOptions {
  batch?: StudyBatch;
  card: StudyCard | null;
  phase: Phase;
  title: string;
  result: CardResult | null;
  counts: Counts | null;
  failed: boolean;
  busy: React.RefObject<boolean>;
  shownAt: React.RefObject<number>;
  showTimer: boolean;
  retries?: number;
  setElapsedSec(seconds: number): void;
  setGuideActive(active: boolean): void;
  load(): Promise<void>;
  applyNextResult(next: { card: StudyCard | null; counts: Counts | null }): void;
}

/** Keep session observers separate from the actions that advance the queue. */
export function useStudySession({
  batch, card, phase, title, result, counts, failed, busy, shownAt, showTimer, retries,
  setElapsedSec, setGuideActive, load, applyNextResult,
}: SessionOptions) {
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("study.session"), []);
  useEffect(() => {
    if (guideReviews() || batch?.firstReview) return;
    let live = true;
    // Direct Study (including imported decks) has no composer hint. Don't reset returning users.
    void homeApi.activity().then(({ hasReviews }) => {
      if (live && !guideReviews() && hasReviews === false) setGuideActive(true);
    }).catch(() => {});
    return () => { live = false; };
  }, [batch]);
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

  // Tick the card timer once per second while on the question side, stopping when flipped/answered.
  useEffect(() => {
    if (!showTimer || phase !== "answer" || !card) return;
    const sync = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - shownAt.current) / 1000)));
    sync();
    const id = window.setInterval(sync, 500);
    return () => window.clearInterval(id);
  }, [showTimer, phase, card?.cardId, card?.seed, retries]);
}

/** Report session progress only after the queue advances or a review has been saved. */
export function useStudyActivity(scope: Scope, shownAt: React.RefObject<number>, batch?: StudyBatch) {
  const studyRef = useRef({
    started: false,
    completed: false,
    startedAt: 0,
    deckName: scope.deck ?? "",
    cardsShown: 0,
    cardsDone: 0,
    cardsRemaining: 0,
    lastRating: 0,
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

  function advance(card: StudyCard | null, counts: Counts | null) {
    if (card) return recordShown(card, counts);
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

  function answered(card: StudyCard, rating: Rating | 0, dur: number, usage: {
    used_hint: boolean;
    used_ai_grade: boolean;
    used_ai_feedback: boolean;
  }) {
    const st = studyRef.current;
    st.cardsDone = batch ? reviewed(batch).size : st.cardsDone + 1;
    st.lastRating = rating;
    if (rating === 1) st.againCount++;
    trackEvent("card.answered", {
      screen: "study",
      deckName: card.deck,
      props: {
        card_index: Math.max(0, st.cardsShown - 1),
        rating,
        answer_ms: dur,
        ...usage,
      },
    });
  }

  function undo() {
    if (batch) studyRef.current.cardsDone = reviewed(batch).size;
  }

  return { advance, answered, undo };
}
