// A compact study session for embedding in other apps (chat clients, notes, dashboards).
// No app chrome, transparent background, sizes itself to its content, and speaks the
// widget protocol of hosts like Lotus: resize, theme and an optional summary sent back to the chat.
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, MessageSquareText, RotateCcw, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CardFrame, type CardFrameHandle, type CardResult } from "@/components/card-frame";
import { AnswerRetry } from "@/components/answer-retry";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { Markdown } from "@/components/markdown";
import { api, ApiError, humanInterval, type Counts, type Rating, type Scope, type StudyCard } from "@/lib/api";
import { studyRemainingCounts } from "@/lib/study-counts";
import { ratingLabel } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import { THEME_EVENT } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Phase = "loading" | "answer" | "grading" | "result" | "done" | "error";
interface Done {
  cardId: number;
  itemId: string;
  title: string;
  rating: Rating | 0;
  verdict?: string;
}

const RATING_STYLE: Record<Rating, string> = {
  1: "text-again border-again/30 hover:bg-again/10",
  2: "text-hard border-hard/30 hover:bg-hard/10",
  3: "text-good border-good/30 hover:bg-good/10",
  4: "text-easy border-easy/30 hover:bg-easy/10",
};
const VERDICT: Record<string, { labelKey: string; cls: string }> = {
  correct: { labelKey: "study.verdict.correct", cls: "text-good" },
  partial: { labelKey: "study.verdict.partial", cls: "text-hard" },
  incorrect: { labelKey: "study.verdict.incorrect", cls: "text-again" },
};

const host = window.parent !== window ? window.parent : null;
const toHost = (msg: Record<string, unknown>) => host?.postMessage({ lotus: 1, ...msg }, "*");

/** What a host posts as its theme. Nothing checks it on arrival, so every field may be missing. */
interface HostTheme {
  mode?: string;
  colors?: { text?: unknown; textMuted?: unknown; border?: unknown; surface?: unknown; surfaceRaised?: unknown };
  typography?: { fontSans?: string };
}

/** Maps a host's palette onto Etude's tokens so the widget matches the app around it. */
function applyHostTheme(theme?: HostTheme) {
  // A frame whose color-scheme differs from its host's gets an opaque canvas, so follow the host.
  if (theme?.mode === "light" || theme?.mode === "dark") document.documentElement.style.colorScheme = theme.mode;
  const c = theme?.colors ?? {};
  const root = document.documentElement.style;
  const set = (k: string, v: unknown) => typeof v === "string" && v && root.setProperty(k, v);
  set("--foreground", c.text);
  set("--card-foreground", c.text);
  set("--muted-foreground", c.textMuted);
  set("--border", c.border);
  set("--card", c.surface);
  set("--popover", c.surfaceRaised);
  if (theme?.typography?.fontSans) root.setProperty("--font-sans", theme.typography.fontSans);
  // Refresh the inner card frame without resetting the current answer.
  window.dispatchEvent(new Event(THEME_EVENT));
}

function useHostBridge() {
  useEffect(() => {
    // A standalone link has no host surface behind the question.
    if (!host) return;
    document.documentElement.classList.add("embed");
    if (new URLSearchParams(location.search).get("host") === "note") document.documentElement.classList.add("embed-note");
    let lastHeight = -1;
    const report = (force = false) => {
      const height = Math.ceil(document.body.getBoundingClientRect().height);
      if (!force && height === lastHeight) return;
      lastHeight = height;
      toHost({ type: "resize", height });
    };
    const ro = new ResizeObserver(() => report());
    ro.observe(document.body);
    const mo = new MutationObserver((records) => {
      if (records.every((r) => r.target instanceof SVGElement)) return;
      report();
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true });
    const onMsg = (e: MessageEvent) => {
      if (e.source !== host || e.data?.lotus !== 1) return;
      if (e.data.type === "resize-request") report(true);
      if (e.data.type === "theme") applyHostTheme(e.data.theme);
    };
    window.addEventListener("message", onMsg);
    toHost({ type: "theme-request" });
    report(true);
    return () => {
      document.documentElement.classList.remove("embed", "embed-note");
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("message", onMsg);
    };
  }, []);
}

export function EmbedStudy({ scope, limit, cardId, title }: { scope: Scope; limit: number; cardId?: number; title: string }) {
  useHostBridge();
  const { t, fmtNumber, fmtPercent } = useI18n();
  const [card, setCard] = useState<StudyCard | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CardResult | null>(null);
  const [pendingSubmission, setPendingSubmission] = useState<{ answer: unknown } | null>(null);
  const [retry, setRetry] = useState<{ hint: string; count: number } | null>(null);
  const [attemptId, setAttemptId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ text?: string; loading?: boolean; error?: string } | null>(null);
  const [ready, setReady] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [done, setDone] = useState<Done[]>([]);
  const [sent, setSent] = useState(false);
  const [round, setRound] = useState(0);
  const frame = useRef<CardFrameHandle>(null);
  const shownAt = useRef(Date.now());
  const busy = useRef(false);
  const titleRef = useRef("");
  /** Cards finished before the current round ("N more" starts a new round). */
  const doneBefore = useRef(0);
  const scopeKey = JSON.stringify([scope.deck ?? "", scope.q ?? "", !!scope.ahead, scope.placement ?? ""]);
  const prevScopeKey = useRef(scopeKey);
  const cardGenRef = useRef(0);
  useEffect(() => {
    return () => {
      cardGenRef.current += 1;
    };
  }, []);

  const reset = () => {
    cardGenRef.current += 1;
    setResult(null);
    setPendingSubmission(null);
    setRetry(null);
    setAttemptId(null);
    setFeedback(null);
    setReady(true);
    setMounted(false);
    setError(null);
  };

  const load = useCallback(async (exclude?: number, count = 0) => {
    setPhase("loading");
    reset();
    setCard(null);
    const gen = cardGenRef.current;
    try {
      if (count >= limit) {
        const counts = await api.counts(scope);
        if (gen !== cardGenRef.current) return;
        setCounts(counts);
        setPhase("done");
        return;
      }
      const r = await api.next(scope, exclude);
      if (gen !== cardGenRef.current) return;
      setCounts(r.counts);
      setCard(r.card);
      setPhase(r.card ? "answer" : "done");
      shownAt.current = Date.now();
    } catch (e) {
      if (gen !== cardGenRef.current) return;
      setError((e as Error).message || t("study.embed.loadCardsError"));
      setPhase("error");
    }
  }, [scope.deck, scope.q, scope.ahead, scope.placement, limit]);

  useEffect(() => {
    let live = true;
    const scopeChanged = prevScopeKey.current !== scopeKey;
    if (scopeChanged) {
      prevScopeKey.current = scopeKey;
      doneBefore.current = 0;
      setDone([]);
      setSent(false);
    }
    if (cardId) {
      setPhase("loading");
      reset();
      Promise.all([api.card(cardId), api.counts(scope)])
        .then(([c, cnt]) => {
          if (!live) return;
          setCard(c);
          setCounts(cnt);
          setPhase("answer");
          shownAt.current = Date.now();
        })
        .catch((e) => {
          if (!live) return;
          setError((e as Error).message || t("study.embed.loadCardError"));
          setPhase("error");
        });
    } else {
      const count = scopeChanged ? 0 : done.length - doneBefore.current;
      void load(count ? done.at(-1)?.cardId : undefined, count);
    }
    return () => {
      live = false;
    };
  }, [round, cardId, scopeKey, load]);

  useEffect(() => {
    if (card) {
      const t = card.title || card.itemId;
      titleRef.current = t.length > 90 ? t.slice(0, 88) + "…" : t;
    }
  }, [card?.itemId]);

  const askFeedback = useCallback(async (id: number) => {
    const gen = cardGenRef.current;
    setFeedback({ loading: true });
    try {
      const res = await api.feedback(id);
      if (gen !== cardGenRef.current) return;
      setFeedback({ text: res.feedback });
    } catch (e) {
      if (gen !== cardGenRef.current) return;
      setFeedback({ error: (e as Error).message });
    }
  }, []);

  const gen = cardGenRef.current;
  const onSubmit = useCallback(async (answer: unknown) => {
    if (!card || gen !== cardGenRef.current || phase !== "answer" || busy.current) return;
    busy.current = true;
    setError(null);
    setPhase("grading");
    try {
      const r = await api.submit(card, answer);
      if (gen !== cardGenRef.current) return;
      setPendingSubmission(null);
      if (r.retry) {
        setCard({ ...card, view: r.retry.view });
        setRetry((previous) => ({ hint: r.retry!.hint, count: (previous?.count ?? 0) + 1 }));
        setReady(true);
        setMounted(false);
        setPhase("answer");
        return;
      }
      const res: CardResult = { grade: r.grade, key: r.key, answer };
      setResult(res);
      setAttemptId(r.attemptId);
      frame.current?.showResult(res);
      setPhase("result");
      if (r.grade.feedback && card.showVerdict !== false) setFeedback({ text: r.grade.feedback });
      else if (r.wantsFeedback && r.attemptId !== null) askFeedback(r.attemptId);
    } catch (e) {
      if (gen !== cardGenRef.current) return;
      setError((e as Error).message || t("study.embed.gradeError"));
      if (e instanceof ApiError && e.status === 409) {
        setPhase("error");
        return;
      }
      setPendingSubmission({ answer });
      setPhase("answer");
    } finally {
      busy.current = false;
    }
  }, [card, askFeedback, gen, phase]);

  const check = useCallback(() => {
    if (!card || phase !== "answer") return;
    if (pendingSubmission) return void onSubmit(pendingSubmission.answer);
    if (!mounted || (!ready && card.grader !== "self")) return;
    frame.current?.collect();
  }, [card, phase, ready, mounted, pendingSubmission, onSubmit]);

  const rate = useCallback(async (rating: Rating | 0) => {
    if (!card || gen !== cardGenRef.current || phase !== "result" || busy.current) return;
    busy.current = true;
    setError(null);
    try {
      await api.rate(card.cardId, rating, { attemptId: attemptId ?? undefined, durationMs: Date.now() - shownAt.current });
      if (gen !== cardGenRef.current) return;
      const next = [...done, { cardId: card.cardId, itemId: card.itemId, title: titleRef.current || card.itemId, rating, verdict: result?.grade.verdict }];
      setDone(next);
      if (cardId) {
        setPhase("done");
        setCounts(await api.counts(scope));
      } else await load(card.cardId, next.length - doneBefore.current);
    } catch (e) {
      setError((e as Error).message || t("study.embed.saveRatingError"));
    } finally {
      busy.current = false;
    }
  }, [gen, card, phase, attemptId, done, result, load, cardId, scope]);

  const onKey = useCallback((key: string) => {
    if (phase === "answer" && (key === "Mod+Enter" || ((key === " " || key === "Enter") && card?.grader === "self"))) check();
    else if (phase === "result") {
      if (card && !card.scheduler.ratings) {
        if (key === " " || key === "Enter" || key === "Mod+Enter") rate(0);
      } else if (["1", "2", "3", "4"].includes(key)) rate(Number(key) as Rating);
      else if (key === " " || key === "Enter" || key === "Mod+Enter") rate(result?.grade.suggested ?? 3);
    }
  }, [phase, card, check, rate, result]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.repeat || e.altKey) return;
      const target = e.target instanceof Element ? e.target : document.activeElement;
      if (target?.closest("input, textarea, select, [contenteditable], [role=dialog], [role=menu]")) return;
      if ((e.key === "Enter" || e.key === " ") && target?.closest("button, a[href]")) return;
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") onKey("Mod+Enter");
      else if (!e.ctrlKey && !e.metaKey && !e.altKey) onKey(e.key);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onKey]);

  const sendSummary = () => {
    const n = done.length;
    const tally = ([1, 2, 3, 4] as Rating[]).map((r) => [ratingLabel(r), done.filter((d) => d.rating === r).length] as const).filter(([, c]) => c);
    const missed = done.filter((d) => d.rating === 1 || d.verdict === "incorrect" || d.verdict === "partial");
    const lines = [
      t("study.embed.summaryFinished", {
        count: n,
        n: fmtNumber(n),
        title,
        tally: tally.map(([l, c]) => t("study.embed.ratingCount", { n: fmtNumber(c), rating: l.toLowerCase() })).join(", "),
      }),
      ...(missed.length ? [t("study.embed.summaryStruggled", { items: missed.map((d) => `${d.title.trim()} (${d.itemId})`).join("; ") })] : []),
      counts ? t("study.embed.summaryDue", { newCount: fmtNumber(remaining.new), learningCount: fmtNumber(remaining.learning), reviewCount: fmtNumber(remaining.review) }) : "",
    ].filter(Boolean);
    toHost({ type: "submit", text: lines.join("\n") });
    setSent(true);
  };

  const suggested = result?.grade.suggested ?? null;
  const remaining = studyRemainingCounts(counts);
  const verdict = card?.showVerdict !== false && result?.grade.verdict && VERDICT[result.grade.verdict];
  const progress = cardId ? null : `${fmtNumber(Math.min(done.length - doneBefore.current + (phase === "done" ? 0 : 1), limit))} / ${fmtNumber(limit)}`;

  return (
    <div className="flex flex-col gap-4 p-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{title}</span>
        {progress && phase !== "done" && <span className="tabular">· {progress}</span>}
        <div className="flex-1" />
        {counts && (
          <span className="flex gap-2 tabular">
            <span className="text-new">{fmtNumber(remaining.new)}</span>
            <span className="text-learn">{fmtNumber(remaining.learning)}</span>
            <span className="text-review">{fmtNumber(remaining.review)}</span>
          </span>
        )}
      </div>

      {phase === "loading" && !card && <EtudeLoadingScreen size={72} className="py-12" />}

      {phase === "error" ? (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-destructive/40 p-4 text-sm">
          <div className="text-destructive">{error ?? t("study.embed.genericError")}</div>
          <div>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setRound((r) => r + 1)}>
              <RotateCcw className="size-4" /> {t("study.embed.tryAgain")}
            </Button>
          </div>
        </div>
      ) : phase === "done" ? (
        <div className="flex flex-col gap-3 rounded-xl border p-4">
          <div className="font-medium">{done.length ? t("study.embed.doneCount", { count: done.length, n: fmtNumber(done.length) }) : t("study.embed.nothingDue")}</div>
          {done.length > 0 && (
            <div className="flex flex-wrap gap-3 text-sm">
              {([1, 2, 3, 4] as Rating[]).map((r) => {
                const c = done.filter((d) => d.rating === r).length;
                return c ? <span key={r} className={cn("tabular", RATING_STYLE[r].split(" ")[0])}>{t("study.embed.ratingCount", { n: fmtNumber(c), rating: ratingLabel(r).toLowerCase() })}</span> : null;
              })}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {done.length > 0 && host && (
              <Button size="sm" variant="outline" className="gap-1.5" disabled={sent} onClick={sendSummary}>
                <Send className="size-4" /> {sent ? t("study.embed.sent") : t("study.embed.sendResults")}
              </Button>
            )}
            {!cardId && counts && remaining.total > 0 && (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { doneBefore.current = done.length; setSent(false); setRound((r) => r + 1); }}>
                <RotateCcw className="size-4" /> {t("study.embed.moreCards", { n: fmtNumber(limit) })}
              </Button>
            )}
          </div>
        </div>
      ) : card ? (
        <>
          {retry && phase === "answer" && <AnswerRetry hint={retry.hint} />}
          <div inert={!!pendingSubmission} className="contents">
            <CardFrame
              ref={frame}
              src={`/frame/${encodeURIComponent(card.type)}?v=${encodeURIComponent(card.typeVersion)}`}
              frameKey={`${card.cardId}:${card.seed}:${card.typeVersion}:${retry?.count ?? 0}`}
              view={card.view}
              autoFocus={done.length > 0}
              onSubmit={onSubmit}
              onMounted={() => setMounted(true)}
              onReady={setReady}
              onKey={onKey}
            />
          </div>
          {phase === "result" && result && (
            <div className="flex flex-col gap-2.5">
              {verdict && (
                <div className="flex items-center gap-2 text-sm">
                  <span className={cn("font-medium", verdict.cls)}>{t(verdict.labelKey)}</span>
                  {result.grade.verdict === "partial" && result.grade.score != null && <span className="tabular text-muted-foreground">{fmtPercent(result.grade.score, { maximumFractionDigits: 0 })}</span>}
                </div>
              )}
              {result.grade.adaptive?.reason && <div className="text-xs text-muted-foreground">{t("study.result.pickedForYou", { reason: result.grade.adaptive.reason })}</div>}
              {feedback?.loading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> {t("study.feedback.writing")}</div>}
              {feedback?.text && (
                <div className="rounded-lg border px-3.5 py-2.5">
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">{t("study.feedback.label")}</div>
                  <Markdown className="text-[0.93rem]">{feedback.text}</Markdown>
                </div>
              )}
              {!feedback && attemptId && card.showVerdict !== false && (
                <Button variant="ghost" size="sm" className="self-start gap-1.5 text-muted-foreground" onClick={() => askFeedback(attemptId)}>
                  <MessageSquareText className="size-4" /> {t("study.feedback.explainAnswer")}
                </Button>
              )}
            </div>
          )}
          {error && <div role="alert" className="rounded-lg border border-destructive/40 px-3 py-2 text-xs text-destructive">{error}</div>}
          <div className="flex gap-2">
            {phase !== "result" ? (
              <Button className="h-10 w-full sm:w-auto sm:min-w-40" disabled={phase === "grading" || (!pendingSubmission && (!mounted || (!ready && card.grader !== "self")))} onClick={check}>
                {phase === "grading" ? <><Loader2 className="size-4 animate-spin" /> {t("study.embed.grading")}</> : pendingSubmission ? t("study.embed.tryAgain") : card.grader === "self" ? t("study.showAnswer") : t("study.check")}
              </Button>
            ) : !card.scheduler.ratings ? (
              <Button className="h-10 w-full sm:w-auto sm:min-w-40" onClick={() => rate(0)}>{t("study.next")}</Button>
            ) : (
              ([1, 2, 3, 4] as Rating[]).map((r) => (
                <button
                  key={r}
                  onClick={() => rate(r)}
                  className={cn("flex min-w-0 flex-1 flex-col items-center rounded-lg border px-2 py-1.5 text-sm font-medium sm:max-w-32", RATING_STYLE[r], suggested === r && "ring-2 ring-current/60")}
                >
                  <span>{ratingLabel(r)}</span>
                  <span className="tabular text-xs font-normal opacity-70">{humanInterval(card.intervals[r])}</span>
                </button>
              ))
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
