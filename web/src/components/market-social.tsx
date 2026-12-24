// Likes, dislikes, downloads and comments on Market entries (lib/market-social.ts talks to the account server).
// Votes and comments need an Etude account; counts are public. Every comment can be reported, and its author blocked:
// three reports hide a comment until an admin looks at it.
// The iPhone app shows no comments (neither the list nor the count): App Review guideline 1.2 asks apps with posts
// from other people for a content filter, prompt action on reports and accepted terms, which comments don't have yet.
import { useCallback, useEffect, useRef, useState } from "react";
import { Flag, Loader2, MoreHorizontal, Pencil, ThumbsDown, ThumbsUp, Trash2, UserX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { fmtDateTime, fmtFixed, fmtFixedPercent, t, useI18n } from "@/lib/i18n";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ago, compact, social, type EntryCounts, type EntryStats, type MarketComment } from "@/lib/market-social";
import { account } from "@/lib/account";
import { Input } from "@/components/ui/input";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { isIOSApp } from "@/lib/platform";
import { useRetainedValue } from "@/lib/motion-presence";
import { copy } from "@/components/market-detail";

/** Whether comments show here: everywhere but the iPhone app (see the top of this file). */
export const showComments = () => !isIOSApp();

const msg = (e: unknown) => (e instanceof Error ? e.message : t("market.error.requestFailed"));
const signIn = () => navigate("/settings#account");
const EMPTY: EntryStats = { likes: 0, dislikes: 0, downloads: 0, comments: 0, myVote: 0 };

/** An entry's live numbers, for its page. `null` until the first answer; zeros when the server can't be reached. */
export function useEntryStats(k: string) {
  const [stats, show] = useState<EntryStats | null>(null);
  const changes = useRef(0);
  useEffect(() => {
    let live = true;
    const from = changes.current;
    // A vote made while this loads is newer than its answer.
    const take = (s: EntryStats) => {
      if (live && from === changes.current) show(s);
    };
    social.entry(k).then(take, () => take(EMPTY));
    return () => void (live = false);
  }, [k]);
  const setStats = useCallback((s: EntryStats) => {
    changes.current++;
    show(s);
  }, []);
  return [stats, setStats] as const;
}

/** Share of likes among votes, as the App Store shows a rating: "92%" over "1.2k votes". */
export function approval(s: EntryCounts | null | undefined): string | null {
  const n = (s?.likes ?? 0) + (s?.dislikes ?? 0);
  return n ? fmtFixedPercent(s!.likes / n, 0) : null;
}

/** 👍 / 👎 with their counts. Pressing your vote again takes it back. */
export function Votes({ k, stats, setStats, signedIn }: { k: string; stats: EntryStats | null; setStats(s: EntryStats): void; signedIn: boolean }) {
  const { t, fmtNumber } = useI18n();
  const [busy, setBusy] = useState(false);
  const s = stats ?? EMPTY;
  const vote = async (v: 1 | -1) => {
    if (!signedIn) {
      toast(t("market.social.signInToVote"), { description: t("market.social.oneVotePerAccount"), action: { label: t("market.action.signIn"), onClick: signIn } });
      return;
    }
    const value = (s.myVote === v ? 0 : v) as -1 | 0 | 1;
    // Show it at once; the server's answer replaces it.
    const prev = s;
    const next = { ...s, myVote: value, likes: s.likes - (s.myVote === 1 ? 1 : 0) + (value === 1 ? 1 : 0), dislikes: s.dislikes - (s.myVote === -1 ? 1 : 0) + (value === -1 ? 1 : 0) };
    setStats(next);
    setBusy(true);
    try {
      setStats(await social.vote(k, value));
    } catch (e) {
      // Voted before the numbers arrived: they were passed over, so ask again.
      setStats(stats ? prev : await social.entry(k).catch(() => prev));
      toast.error(t("market.social.voteFailed"), { description: msg(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mk-votes" role="group" aria-label={t("market.social.voteGroup")} data-votes>
      <button type="button" aria-pressed={s.myVote === 1} disabled={busy} onClick={() => void vote(1)} aria-label={t("market.social.likeAria", { n: fmtNumber(s.likes) })} data-like>
        <ThumbsUp className="size-4" strokeWidth={2.1} />
        <span>{compact(s.likes)}</span>
      </button>
      <button type="button" aria-pressed={s.myVote === -1} disabled={busy} onClick={() => void vote(-1)} aria-label={t("market.social.dislikeAria", { n: fmtNumber(s.dislikes) })} data-dislike>
        <ThumbsDown className="size-4" strokeWidth={2.1} />
        <span>{compact(s.dislikes)}</span>
      </button>
    </div>
  );
}

/** The cells the detail page puts in its numbers row (likes share, downloads, comments). */
export function socialCells(s: EntryStats | null) {
  const share = approval(s);
  const votes = (s?.likes ?? 0) + (s?.dislikes ?? 0);
  const cells = [
    { key: "likes", label: votes ? t("market.social.votes", { count: votes, n: compact(votes) }) : t("market.social.noVotesYet"), value: share ? <><ThumbsUp className="size-3.5" strokeWidth={2.3} />{share}</> : "–" },
    { key: "downloads", label: t("market.social.downloads"), value: s ? compact(s.downloads) : "–" },
    { key: "comments", label: t("market.social.comments"), value: s ? <a href="#market-comments" className="hover:underline" onClick={(e) => (e.preventDefault(), document.getElementById("market-comments")?.scrollIntoView({ behavior: "smooth", block: "start" }))}>{compact(s.comments)}</a> : "–" },
  ];
  return showComments() ? cells : cells.filter((c) => c.key !== "comments");
}

// ------------------------------------------------------------------ ratings & reviews

type ReviewsProps = { k: string; stats: EntryStats | null; setStats(s: EntryStats): void; signedIn: boolean };

/** Comments list for surfaces (e.g. phone Market) that render ratings separately. */
export function Comments(props: ReviewsProps) {
  return showComments() ? <CommentList {...props} bare /> : null;
}

/** Votes summed up as a score, then the comments. The iPhone app gets the score alone. */
export function Reviews(props: ReviewsProps) {
  useI18n();
  if (showComments()) return <CommentList {...props} />;
  return (
    <section className="mk-section" data-ratings>
      <div className="mk-sec-head"><h2>{copy("market.reviews.ratings", "market.social.voteGroup")}</h2></div>
      <Score stats={props.stats} />
    </section>
  );
}

/** Entries are voted up or down, not starred: the score is the share of likes on a scale of 5, over the real counts. */
function Score({ stats }: { stats: EntryStats | null }) {
  const { t, fmtNumber } = useI18n();
  const s = stats ?? EMPTY;
  const votes = s.likes + s.dislikes;
  const share = approval(s);
  const rows = [
    { key: "likes", icon: ThumbsUp, n: s.likes, label: t("market.social.likeAria", { n: fmtNumber(s.likes) }) },
    { key: "dislikes", icon: ThumbsDown, n: s.dislikes, label: t("market.social.dislikeAria", { n: fmtNumber(s.dislikes) }) },
  ];
  return (
    <div className="mk-score-row" data-score>
      <div className="mk-score-big">
        <strong>{votes ? fmtFixed((5 * s.likes) / votes, 1) : "–"}</strong>
        <small>{copy("market.reviews.outOf5")}</small>
      </div>
      <div className="mk-bars">
        {rows.map(({ key, icon: Icon, n, label }) => (
          <div key={key} className="mk-bar-row" role="img" aria-label={label}>
            <Icon className="size-3.5" strokeWidth={2.2} />
            <span className="mk-bar-track"><i style={{ width: `${votes ? (100 * n) / votes : 0}%` }} /></span>
            <span>{compact(n)}</span>
          </div>
        ))}
        <div className="mk-bar-total">{share ? `${share} · ${t("market.social.votes", { count: votes, n: compact(votes) })}` : t("market.social.noVotesYet")}</div>
      </div>
    </div>
  );
}

function CommentList({ k, stats, setStats, signedIn, bare = false }: ReviewsProps & { /** Without the score. */ bare?: boolean }) {
  const { t, fmtNumber } = useI18n();
  const [list, setList] = useState<MarketComment[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [reporting, setReporting] = useState<MarketComment | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  // The name beside your comments: asked for once, right before your first post, if the account has none.
  const named = useRef<boolean | null>(null);
  const [askName, setAskName] = useState(false);
  const [name, setName] = useState("");

  const latest = useRef(stats);
  latest.current = stats;
  const onCount = (d: number) => {
    const now = latest.current;
    if (now) setStats({ ...now, comments: Math.max(0, now.comments + d) });
  };

  const reading = useRef<object | null>(null);
  const load = useCallback(async (before?: string): Promise<void> => {
    // One page at a time; starting over replaces whatever is on its way.
    if (before && reading.current) return;
    const mine = {};
    reading.current = mine;
    try {
      const r = await social.comments(k, before);
      if (reading.current !== mine) return;
      setList((l) => {
        if (!before || !l) return r.comments;
        const seen = new Set(l.map((c: MarketComment) => c.id));
        return [...l, ...r.comments.filter((c: MarketComment) => !seen.has(c.id))];
      });
      setNext(r.next);
      setError(false);
    } catch {
      if (reading.current !== mine) return;
      setError(true);
      setList((l) => l ?? []);
    } finally {
      if (reading.current === mine) reading.current = null;
    }
  }, [k]);
  useEffect(() => {
    void load();
    return () => void (reading.current = null);
  }, [load]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try {
      if (named.current === null) named.current = !!(await account.status().catch(() => null))?.me?.displayName?.trim();
      if (!named.current) {
        if (!askName) return setAskName(true);
        const n = name.trim();
        if (!n) return;
        await account.setName(n);
        named.current = true;
        setAskName(false);
      }
      const c = await social.comment(k, body);
      setList((l) => [c, ...(l ?? [])]);
      setText("");
      setWriting(false);
      onCount(1);
    } catch (e) {
      toast.error(t("market.social.postFailed"), { description: msg(e) });
    } finally {
      setSending(false);
    }
  };
  const remove = async (c: MarketComment) => {
    try {
      await social.remove(c.id);
      setList((l) => l?.filter((x) => x.id !== c.id) ?? null);
      onCount(-1);
    } catch (e) {
      toast.error(t("market.social.deleteFailed"), { description: msg(e) });
    }
  };
  const block = async (c: MarketComment) => {
    try {
      await social.block(c.authorId);
      const gone = list?.filter((x) => x.authorId === c.authorId).length ?? 0;
      setList((l) => l?.filter((x) => x.authorId !== c.authorId) ?? null);
      toast(t("market.social.blockedToast", { author: c.author }), {
        action: {
          label: t("market.action.undo"),
          onClick: () => void social.unblock(c.authorId).then(() => load()).catch((e) => toast.error(t("market.social.undoFailed"), { description: msg(e) })),
        },
      });
      if (gone) onCount(-gone);
    } catch (e) {
      toast.error(t("market.social.blockFailed"), { description: msg(e) });
    }
  };

  return (
    <section id="market-comments" className={bare ? "mt-4" : "mk-section"} data-comments>
      <div className="mk-sec-head">
        <h2>{bare ? t("market.social.comments") : copy("market.reviews.title", "market.social.comments")}</h2>
        <button type="button" className="mk-pill is-sm is-tonal" aria-expanded={writing} onClick={() => (setWriting(!writing), setAskName(false))} data-write-review>
          {writing ? t("market.action.cancel") : copy("market.reviews.write", "market.social.writeCommentAria")}
        </button>
      </div>
      {!bare && <Score stats={stats} />}
      {writing && (signedIn ? (
        <div className="mk-compose mk-review-form">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && !sending && void send()}
            placeholder={t("market.social.commentPlaceholder")}
            rows={3}
            maxLength={2000}
            autoFocus
            aria-label={t("market.social.writeCommentAria")}
          />
          {askName && (
            <div className="mk-compose-field" data-name-step>
              <label htmlFor="mk-name">{t("market.social.displayNameLabel")}</label>
              <Input id="mk-name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !sending && void send()} maxLength={80} autoFocus placeholder={t("market.social.displayNamePlaceholder")} />
              <span>{t("market.social.displayNameHint")}</span>
            </div>
          )}
          <div className="mk-compose-bar">
            {!bare && <Votes k={k} stats={stats} setStats={setStats} signedIn={signedIn} />}
            <span>{text.length > 1800 ? t("market.social.charsLeft", { count: 2000 - text.length, n: fmtNumber(2000 - text.length) }) : t("market.social.shortcutToPost")}</span>
            <button type="button" className="mk-pill is-primary" disabled={sending || !text.trim() || (askName && !name.trim())} onClick={() => void send()} data-post>{sending && <Loader2 className="size-3.5 animate-spin" />}{askName ? t("market.social.saveNameAndPost") : t("market.social.post")}</button>
          </div>
        </div>
      ) : (
        <div className="mk-review-form mk-compose-bar" data-review-signed-out>
          <span>{t("market.social.signInToComment")}</span>
          <button type="button" className="mk-pill is-primary" onClick={signIn}>{t("market.action.signIn")}</button>
        </div>
      ))}
      {!list ? (
        <div className="mk-trio" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="et-shimmer h-28 rounded-[18px]" />)}</div>
      ) : error && !list.length ? (
        <div className="mk-c-empty">{t("market.social.commentsLoadFailed")} <button type="button" className="mk-link" onClick={() => void load()}>{t("market.action.tryAgain")}</button></div>
      ) : !list.length ? (
        <div className="mk-c-empty">{signedIn ? t("market.social.noCommentsSignedIn") : t("market.social.noComments")}</div>
      ) : (
        <ul className="mk-trio">
          {list.map((c) => (
            <li key={c.id} className="mk-card mk-rev" data-comment={c.id}>
              <div className="mk-rev-top">
                <strong>{c.author}{c.mine && <em> · {t("market.social.you")}</em>}</strong>
                <CommentMenu c={c} signedIn={signedIn} onEdit={() => setEditing(c.id)} onDelete={() => void remove(c)} onReport={() => (signedIn ? setReporting(c) : signIn())} onBlock={() => (signedIn ? void block(c) : signIn())} />
              </div>
              <time dateTime={c.created} title={fmtDateTime(c.created)}>{ago(c.created)}{c.edited && ` · ${t("market.social.edited")}`}</time>
              {editing === c.id ? (
                <EditBox c={c} onDone={(n) => (setEditing(null), n && setList((l) => l?.map((x) => (x.id === n.id ? n : x)) ?? null))} />
              ) : (
                <p>{c.body}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {next && <button type="button" className="mk-pill is-sm mt-4" onClick={() => void load(next)}>{t("market.social.showOlder")}</button>}
      <ReportDialog
        c={reporting}
        onClose={() => setReporting(null)}
        onReported={() => {
          if (reporting) setList((l) => l?.filter((x) => x.id !== reporting.id) ?? null);
          setReporting(null);
        }}
      />
    </section>
  );
}

function CommentMenu({ c, signedIn, onEdit, onDelete, onReport, onBlock }: { c: MarketComment; signedIn: boolean; onEdit(): void; onDelete(): void; onReport(): void; onBlock(): void }) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="mk-orb" aria-label={t("market.social.commentOptions")}><MoreHorizontal className="size-4" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {c.mine ? (
          <>
            <DropdownMenuItem onSelect={onEdit}><Pencil className="size-4" />{t("market.action.edit")}</DropdownMenuItem>
            <DropdownMenuItem onSelect={onDelete} className="text-destructive focus:text-destructive"><Trash2 className="size-4" />{t("market.action.delete")}</DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem onSelect={onReport} data-report><Flag className="size-4" />{signedIn ? t("market.social.report") : t("market.menu.report")}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onBlock} data-block><UserX className="size-4" />{t("market.social.blockAuthor", { author: c.author })}</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function EditBox({ c, onDone }: { c: MarketComment; onDone(n: MarketComment | null): void }) {
  const { t } = useI18n();
  const [text, setText] = useState(c.body);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onDone(await social.edit(c.id, text.trim()));
    } catch (e) {
      toast.error(t("market.social.saveFailed"), { description: msg(e) });
      setBusy(false);
    }
  };
  return (
    <div className="mk-compose">
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={2000} autoFocus aria-label={t("market.social.editCommentAria")} />
      <div className="mk-compose-bar">
        <Button variant="ghost" size="sm" className="ml-auto" onClick={() => onDone(null)}>{t("market.action.cancel")}</Button>
        <Button size="sm" disabled={busy || !text.trim() || text.trim() === c.body} onClick={() => void save()}>{t("market.action.save")}</Button>
      </div>
    </div>
  );
}

const REASONS = [
  { value: "Spam or ads", key: "market.social.reportReason.spam" },
  { value: "Rude or hateful", key: "market.social.reportReason.rude" },
  { value: "Sexual or violent", key: "market.social.reportReason.sexualOrViolent" },
  { value: "Something else", key: "market.social.reportReason.other" },
] as const;

function ReportDialog({ c, onClose, onReported }: { c: MarketComment | null; onClose(): void; onReported(): void }) {
  const { t } = useI18n();
  const shown = useRetainedValue(c);
  const [reason, setReason] = useState<string>(REASONS[0].value);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!c) return;
    setReason(REASONS[0].value);
    setBusy(false);
  }, [c]);
  const send = async () => {
    if (!c) return;
    setBusy(true);
    try {
      await social.report(c.id, reason);
      toast.success(t("market.social.reportSuccess"), { description: t("market.social.reportSuccessDesc") });
      onReported();
    } catch (e) {
      toast.error(t("market.social.reportFailed"), { description: msg(e) });
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(c)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="mk-dialog sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("market.social.reportTitle")}</DialogTitle>
          <DialogDescription>{t("market.social.reportDesc", { author: shown?.author ?? "" })}</DialogDescription>
        </DialogHeader>
        <div className="mk-reasons" role="radiogroup" aria-label={t("market.social.reportReasonAria")}>
          {REASONS.map((r) => (
            <button key={r.value} type="button" role="radio" aria-checked={reason === r.value} className={cn(reason === r.value && "on")} onClick={() => setReason(r.value)}>{t(r.key)}</button>
          ))}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Button>
          <Button disabled={busy} onClick={() => void send()} data-send-report>{busy && <Loader2 className="size-4 animate-spin" />}{t("market.social.report")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
