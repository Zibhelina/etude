// Reports to the Etude team, written by the person: a content or translation error on a card from a Market deck (from
// the study screen), or an app bug or idea (Settings → About). `openFeedback()` from anywhere; <FeedbackHost /> in
// App renders the dialog (feedback-form.tsx). The engine builds and sends the report (src/core/feedback.ts); "What is sent" shows it
// exactly, from the same code path with `preview: true`.
import { useEffect, useState } from "react";
import type { FeedbackKind } from "@/lib/api";
import { LazyFeedbackDialog } from "@/lib/lazy-pages";
import { FEEDBACK_EVENT } from "@/lib/feedback-event";

export interface FeedbackCardContext {
  cardId: number;
  /** The Market slug of the deck it came from. */
  market: string;
  deck: string;
  title: string;
  side?: "front" | "back";
}

export interface FeedbackRequest {
  kind?: FeedbackKind;
  card?: FeedbackCardContext;
  screen?: string;
}

/** Opens the feedback dialog: about a card (content, translation, bug) or about the app (bug, idea). */
export function openFeedback(req: FeedbackRequest = {}) {
  window.dispatchEvent(new CustomEvent<FeedbackRequest>(FEEDBACK_EVENT, { detail: req }));
}

export function FeedbackHost() {
  const [req, setReq] = useState<FeedbackRequest | null>(null);
  // The dialog loads the first time it's asked for and then stays, so closing it still animates.
  const [used, setUsed] = useState(false);
  useEffect(() => {
    const h = (e: Event) => {
      setUsed(true);
      setReq((e as CustomEvent<FeedbackRequest>).detail ?? {});
    };
    window.addEventListener(FEEDBACK_EVENT, h);
    return () => window.removeEventListener(FEEDBACK_EVENT, h);
  }, []);
  return used ? <LazyFeedbackDialog open={Boolean(req)} req={req} onClose={() => setReq(null)} /> : null;
}
