import type { Rating, Grade, Counts, WatchEntry, StudyCard, Scope, OptimizeResult } from "./types/study";
import { call, qs } from "./client";

export const studyApi = {
  counts: (s: Scope) => s.allowedCardIds !== undefined
    ? call<Counts>("POST", "/api/study/counts", s)
    : call<Counts>(
      "GET",
      `/api/study/counts${qs({
        deck: s.deck,
        q: s.q,
        ahead: s.ahead ? 1 : undefined,
        mode: s.warmup ? "warmup" : undefined,
        limit: s.limit,
        noNew: s.noNew ? 1 : undefined,
        order: s.order,
      })}`,
    ),
  next: (s: Scope, exclude?: number) => s.allowedCardIds !== undefined
    ? call<{ card: StudyCard | null; counts: Counts }>("POST", "/api/study/next", { ...s, exclude })
    : call<{ card: StudyCard | null; counts: Counts }>(
      "GET",
      `/api/study/next${qs({
        deck: s.deck,
        q: s.q,
        ahead: s.ahead ? 1 : undefined,
        placement: s.placement || undefined,
        mode: s.warmup ? "warmup" : undefined,
        limit: s.limit,
        noNew: s.noNew ? 1 : undefined,
        order: s.order,
        exclude,
      })}`,
    ),
  card: (cardId: number, seed?: number) => call<StudyCard>("GET", `/api/study/card/${cardId}${qs({ seed })}`),
  submit: (card: Pick<StudyCard, "cardId" | "seed" | "asOf" | "placement">, answer: unknown, practice = false, noAi = false) =>
    call<{ attemptId: number | null; grade: Grade; key: Record<string, unknown>; wantsFeedback: boolean; retry: { hint: string; view: Record<string, unknown> } | null }>("POST", "/api/study/submit", {
      cardId: card.cardId,
      seed: card.seed,
      answer,
      practice,
      noAi,
      asOf: card.asOf,
      placement: card.placement,
    }),
  recordRun: (cardId: number, seed: number, answer: unknown, opts: { durationMs?: number; practice?: boolean; asOf?: string; noAi?: boolean } = {}) =>
    call<{ attemptId: number | null; reviewId: number | null; grade: Grade; key?: Record<string, unknown>; progress: unknown; due: string; state: number }>("POST", "/api/study/record", {
      cardId,
      seed,
      answer,
      noAi: opts.noAi,
      durationMs: opts.durationMs,
      practice: !!opts.practice,
      asOf: opts.asOf,
    }),
  feedback: (attemptId: number) => call<{ feedback: string; model?: string; ms?: number }>("POST", "/api/study/feedback", { attemptId }),
  rate: (cardId: number, rating: Rating | 0, opts: { attemptId?: number; durationMs?: number; practice?: boolean } = {}) =>
    call<{ reviewId: number; due: string; state: number; leech?: { action: "tag" | "suspend"; lapses: number } }>("POST", "/api/study/rate", { cardId, rating, ...opts }),
  watchList: (s: Scope) => call<{ cards: WatchEntry[] }>("GET", `/api/watch/list${qs({ deck: s.deck, q: s.q })}`),
  watchCard: (cardId: number, seed?: number) => call<{ card: StudyCard; demo: { answer: unknown; grade: Grade | null } }>("GET", `/api/watch/card/${cardId}${qs({ seed })}`),
  watchGrade: (cardId: number, seed: number, answer: unknown) => call<{ grade: Grade; key: Record<string, unknown> }>("POST", "/api/watch/grade", { cardId, seed, answer }),
  undo: (expectedReviewId?: number) => call<{ cardId: number; itemId: string } | null>("POST", "/api/study/undo", { expectedReviewId }),
  reschedule: (s: { deck?: string; query?: string }) => call<{ rescheduled: number }>("POST", "/api/reschedule", s),
  optimizeWeights: (deck: string) => call<OptimizeResult>("POST", "/api/optimize", { deck }),
};
