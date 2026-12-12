// Sharing in the Notebook, like Notion or Google Docs: Share in the top bar (or Share… on a row), type an email,
// pick Can edit or Can view, Invite. The people with access are listed right there. Invites to you show as a card
// at the top of the pages. The local server does the encryption and syncing (docs/sharing.md); this is only the UI.
import { Fragment, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Eye, Lock, Users } from "lucide-react";
import { toast } from "sonner";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { EXIT_MS, prefersReducedMotion } from "@/lib/motion-presence";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { useAvatar } from "@/lib/avatar";
import { isPhone } from "@/lib/device";
import { fmtDateTime, fmtNumber, t, useI18n } from "@/lib/i18n";
import { ago, looksLikeEmail, personName, shareApi, shareMessage, ShareError, type LocalSpace, type NoteShare, type ShareActivity, type ShareInvite, type ShareMember, type SharePerson, type ShareRole, type ShareStatus } from "@/lib/share";
import { inkOn, peopleIn, presenceLabel } from "@/lib/presence";
import { AvatarPic } from "@/components/avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import "./note-share.css";

function renderSlots(template: string, slots: Record<string, React.ReactNode>): React.ReactNode {
  return template.split(/(\0[a-z]+\0)/g).map((p, i) =>
    p.startsWith("\0") && p.endsWith("\0") ? <Fragment key={i}>{slots[p.slice(1, -1)]}</Fragment> : p,
  );
}

export const roleLabel = (role: ShareRole): string =>
  role === "owner" ? t("notes.share.role.owner") : role === "edit" ? t("notes.share.role.edit") : t("notes.share.role.view");

export const ROLE_LABEL: Record<ShareRole, string> = {
  get owner() {
    return t("notes.share.role.owner");
  },
  get edit() {
    return t("notes.share.role.edit");
  },
  get view() {
    return t("notes.share.role.view");
  },
};

// ---------------------------------------------------------------- keeping up with the server

/** What changed since the last look: spaces (and their last sync) and invites. lastSync moves only when a sync did something. */
function signature(s: ShareStatus): string {
  return JSON.stringify([s.signedIn, s.spaces.map((x) => [x.id, x.status, x.role, x.rootId, x.name, x.lastSync]), s.invites.map((i) => i.memberId)]);
}

/**
 * Asks the local server to sync shares (POST /api/share/auto) every 3 s while Notes is on screen and you're signed
 * in, every 30 s otherwise. `onArrived` runs when something came in, so the tree can read itself again.
 * A server without sharing (404) is left alone: `available` turns false and the Share buttons hide.
 */
export function useShareStatus(onArrived: () => void, together = false) {
  const fast = useRef(together);
  fast.current = together;
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [available, setAvailable] = useState(true);
  const arrived = useRef(onArrived);
  arrived.current = onArrived;
  const kick = useRef<() => void>(() => {});
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let sig: string | null = null;
    let uiSig: string | null = null;
    let signedIn = false;
    let running = false;
    const schedule = () => {
      clearTimeout(timer);
      // Someone else on the page open here: every second, so their typing shows up as it happens.
      if (live) timer = setTimeout(() => void tick(), document.visibilityState === "visible" && signedIn ? (fast.current ? 1000 : 3000) : 30000);
    };
    const tick = async () => {
      if (!live || running) return;
      running = true;
      try {
        const s = await shareApi.auto();
        if (!live) return;
        signedIn = !!s.signedIn;
        const nextUi = JSON.stringify(s);
        if (nextUi !== uiSig) {
          uiSig = nextUi;
          setStatus(s);
        }
        const next = signature(s);
        if (sig !== null && next !== sig) arrived.current();
        sig = next;
      } catch (e) {
        if (e instanceof ShareError && e.status === 404) {
          // This server has no sharing: stop asking.
          if (live) setAvailable(false);
          return;
        }
        // Offline or a hiccup: the next look tries again.
      } finally {
        running = false;
      }
      schedule();
    };
    kick.current = () => {
      clearTimeout(timer);
      void tick();
    };
    const seen = () => document.visibilityState === "visible" && kick.current();
    void tick();
    document.addEventListener("visibilitychange", seen);
    return () => {
      live = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, []);
  const refresh = useCallback(() => kick.current(), []);
  return { status, available, refresh };
}

// ---------------------------------------------------------------- what the rest of Notes sees

export interface ShareCtxValue {
  available: boolean;
  status: ShareStatus | null;
  /** The share of a note in the tree, if it's in one. */
  shareOf(id: string): NoteShare | undefined;
  open(noteId: string): void;
  /** Everyone else in the open note's space right now (presence), and who's on which note. */
  people?: SharePerson[];
}
export const ShareCtx = createContext<ShareCtxValue | null>(null);

/** View only (or access removed), from the note itself or its row in the tree. */
export function useReadOnly(note: { id: string; share?: NoteShare } | null | undefined): boolean {
  const ctx = useContext(ShareCtx);
  if (!note) return false;
  return !!(ctx?.shareOf(note.id) ?? note.share)?.readonly;
}

/** The right end of a page's top bar: a "View only" pill when it's read-only, and Share (with people when shared). */
export function ShareBits({ note }: { note: { id: string; share?: NoteShare } }) {
  const { t } = useI18n();
  const ctx = useContext(ShareCtx);
  // A file in a folder on this computer isn't a note of the collection: there's nothing to share it through.
  if (!ctx || note.id.startsWith("fs:")) return null;
  const share = ctx.shareOf(note.id) ?? note.share;
  const space = share ? ctx.status?.spaces.find((s) => s.id === share.space) : undefined;
  const removed = space?.status === "removed";
  return (
    <>
      {share?.readonly && (
        <span className="share-pill" aria-label={removed ? t("notes.share.noAccess") : t("notes.share.viewOnly")} title={removed ? t("notes.share.noAccessTooltip") : t("notes.share.viewOnlyTooltip")}>
          <Eye className="size-3.5" /> <span className="share-pill-text">{removed ? t("notes.share.noAccess") : t("notes.share.viewOnly")}</span>
        </span>
      )}
      {share && !removed && <PresenceStack note={note.id} space={share.space} onOpen={() => ctx.open(note.id)} />}
      {ctx.available && !removed && (
        <button type="button" className={cn("share-btn", share && "is-shared")} onClick={() => ctx.open(note.id)} title={share ? t("notes.share.sharedTooltip") : t("notes.share.shareTooltip")} aria-label={share ? t("notes.share.sharedTooltip") : t("notes.share.share")}>
          {/* Like Notion: a lock while it's only yours, people once someone else has it. */}
          {share ? <Users className="size-3.5" /> : <Lock className="size-3.5" />}
          <span>{t("notes.share.share")}</span>
        </button>
      )}
    </>
  );
}

// ---------------------------------------------------------------- who's here

/** "editing Agora", "in Tarefas": where someone is, from the note they have open. */
const where = (p: SharePerson, here: boolean) =>
  here
    ? t(p.typing ? "notes.share.presence.editing" : "notes.share.presence.onPage", { title: p.title?.trim() || t("notes.share.presence.thisPage") })
    : p.title != null
      ? t("notes.share.presence.inPage", { title: p.title.trim() || t("notes.untitled.page") })
      : t("notes.share.presence.inFolder");

/** A ticking clock for "2 min ago" labels: re-renders every 30 s. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** A round initial on the person's color. */
function Face({ p, size = 24, ring }: { p: { name: string | null; email: string | null; color: string }; size?: number; ring?: boolean }) {
  return (
    <span className={cn("presence-face", ring && "has-ring")} style={{ "--who": p.color, "--who-ink": inkOn(p.color), width: size, height: size, fontSize: Math.round(size * 0.46) } as React.CSSProperties}>
      {presenceLabel(p).charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * Left of Share: up to 3 people in this space right now, the ones on this page first with a ring in their color, and
 * a green dot for online. Hover says where each is; a click opens the Share dialog.
 */
export function PresenceStack({ note, space, onOpen }: { note: string; space: string; onOpen(): void }) {
  const { t, fmtNumber } = useI18n();
  const ctx = useContext(ShareCtx);
  useNow();
  const people = peopleIn((ctx?.people ?? []).filter((p) => p.space === space)).map((p) => ({ ...p, here: p.note === note }));
  if (!people.length) return null;
  const shown = people.slice(0, 3);
  const more = people.length - shown.length;
  const line = (p: SharePerson) => `${presenceLabel(p)} · ${where(p, p.here)} · ${ago(p.at)}`;
  return (
    <button type="button" className="presence-stack" onClick={onOpen} aria-label={t("notes.share.presence.peopleHereAria", { count: people.length, n: fmtNumber(people.length), list: people.map(line).join("; ") })} title={people.map(line).join("\n")}>
      {shown.map((p) => (
        <span key={p.accountId} className="presence-stack-item" data-person={presenceLabel(p)}>
          <Face p={p} ring={p.here} />
          <span className="presence-online" aria-hidden />
        </span>
      ))}
      {more > 0 && <span className="presence-more">+{more}</span>}
    </button>
  );
}

/** A small dot in a person's color on a tree row whose page someone else has open. */
export function PresenceDots({ note }: { note: string }) {
  const { t } = useI18n();
  const ctx = useContext(ShareCtx);
  const on = peopleIn((ctx?.people ?? []).filter((p) => p.note === note));
  if (!on.length) return null;
  return (
    <span className="presence-dots" title={on.map((p) => t("notes.share.presence.isHere", { name: presenceLabel(p) })).join("\n")} aria-label={on.map((p) => t("notes.share.presence.isHere", { name: presenceLabel(p) })).join(", ")}>
      {on.slice(0, 3).map((p) => <span key={p.accountId} className="presence-dot" style={{ "--who": p.color } as React.CSSProperties} />)}
    </span>
  );
}

/** "Edited by Victor · 3 min ago", when the last change to this note came from someone else. */
export function EditedBy({ note }: { note: { id: string; share?: NoteShare } }) {
  const { t } = useI18n();
  const ctx = useContext(ShareCtx);
  const now = useNow();
  const le = (ctx?.shareOf(note.id) ?? note.share)?.lastEdit;
  if (!le || le.you) return null;
  const who = personName({ name: le.name, email: le.email });
  const when = ago(le.at, now, { justNow: true });
  return <span className="note-edited-by" title={fmtDateTime(le.at)}><span className="note-edited-by-lead">{t("notes.share.editedByLead")} </span>{who} · {when}</span>;
}

// ---------------------------------------------------------------- invites to you

/** Waiting for a key on this device: the text the UI shows, with nothing to click. */
export const waitingKeyText = () => t("notes.share.waitingKey");

/**
 * Invites to accept, and shared folders this device can't open yet (joined on another device, or accepted before a key
 * reached this one): those just say they're getting the key.
 */
export function ShareInvites({ invites, waiting = [], onAccept, onDecline }: { invites: ShareInvite[]; waiting?: LocalSpace[]; onAccept(i: ShareInvite): Promise<void>; onDecline(i: ShareInvite): Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Map<string, { invite: ShareInvite; index: number }>>(() => new Map());
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const finishLeave = useCallback((id: string) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setDismissed((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
    setLeaving((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    setDismissed((prev) => {
      if (!prev.size) return prev;
      const present = new Set(invites.map((i) => i.memberId));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (present.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [invites]);

  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const timer of map.values()) clearTimeout(timer);
      map.clear();
    };
  }, []);

  const displayInvites = useMemo(() => {
    const live = invites.filter((i) => !dismissed.has(i.memberId));
    if (!leaving.size) return live;
    const liveIds = new Set(live.map((i) => i.memberId));
    const missing = [...leaving.values()]
      .filter((entry) => !liveIds.has(entry.invite.memberId))
      .sort((a, b) => a.index - b.index);
    if (!missing.length) return live;
    const merged = [...live];
    for (const entry of missing) {
      merged.splice(Math.min(entry.index, merged.length), 0, entry.invite);
    }
    return merged;
  }, [invites, leaving, dismissed]);

  if (!displayInvites.length && !waiting.length) return null;
  const run = async (i: ShareInvite, f: (i: ShareInvite) => Promise<void>) => {
    const index = Math.max(0, displayInvites.findIndex((item) => item.memberId === i.memberId));
    setBusy(i.memberId);
    try {
      await f(i);
      if (prefersReducedMotion()) {
        setDismissed((prev) => (prev.has(i.memberId) ? prev : new Set(prev).add(i.memberId)));
      } else {
        setLeaving((prev) => new Map(prev).set(i.memberId, { invite: i, index }));
        const prevTimer = timers.current.get(i.memberId);
        if (prevTimer !== undefined) clearTimeout(prevTimer);
        timers.current.set(
          i.memberId,
          setTimeout(() => finishLeave(i.memberId), EXIT_MS.pop + 32),
        );
      }
    } catch (e) {
      toast.error(shareMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const waitingLabel = waitingKeyText();
  return (
    <div className="share-invites" role="region" aria-label={t("notes.share.invitesAria")}>
      {displayInvites.map((i) => {
        const closing = leaving.has(i.memberId);
        return (
          <div
            key={i.memberId}
            className="share-invite"
            data-state={closing ? "closed" : "open"}
            data-closing={closing ? "" : undefined}
            aria-hidden={closing || undefined}
            inert={closing || undefined}
            onAnimationEnd={(e) => {
              if (closing && e.target === e.currentTarget) finishLeave(i.memberId);
            }}
          >
            <div className="share-invite-text">
              <Users className="share-invite-icon" aria-hidden />
              <p>
                {renderSlots(t("notes.share.inviteText", { owner: "\0owner\0", name: "\0name\0" }), {
                  owner: <strong>{personName(i.owner)}</strong>,
                  name: <strong>{i.name?.trim() || t("notes.share.aFolder")}</strong>,
                })}
                <span className="share-invite-role"> · {roleLabel(i.role)}</span>
              </p>
            </div>
            <div className="share-invite-acts">
              <button type="button" disabled={busy === i.memberId || closing} onClick={() => void run(i, onDecline)} className="share-quiet">{t("notes.share.decline")}</button>
              <button type="button" disabled={busy === i.memberId || closing} onClick={() => void run(i, onAccept)} className="lib-primary share-accept">{t("notes.share.accept")}</button>
            </div>
          </div>
        );
      })}
      {waiting.map((s) => (
        <div key={s.id} className="share-invite is-waiting" title={waitingLabel}>
          <div className="share-invite-text">
            <Users className="share-invite-icon" aria-hidden />
            <p>
              {renderSlots(t("notes.share.inviteText", { owner: "\0owner\0", name: "\0name\0" }), {
                owner: <strong>{personName(s.owner)}</strong>,
                name: <strong>{s.name?.trim() || t("notes.share.aFolder")}</strong>,
              })}
              <span className="share-invite-role"> · {waitingLabel}</span>
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- the dialog

type SpaceDetail = LocalSpace & { members: ShareMember[] };

function RolePicker({ value, onPick, children, align = "end" }: { value: "edit" | "view"; onPick(r: "edit" | "view"): void; children?: React.ReactNode; align?: "start" | "end" }) {
  useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="share-role">
          {roleLabel(value)} <ChevronDown className="size-3.5 opacity-60" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} className="w-44">
        {(["edit", "view"] as const).map((r) => (
          <DropdownMenuItem key={r} onSelect={() => onPick(r)}>
            <Check className={cn("size-4", value !== r && "opacity-0")} /> {roleLabel(r)}
          </DropdownMenuItem>
        ))}
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type Act = ShareActivity["members"][number];

/** "Online · in Agora", "Last active 5 min ago", "Never"; then "23 edits this week · last edit 2 h ago". */
function presenceLines(m: ShareMember, act: Act | undefined, on: SharePerson | undefined, now: number): { status: React.ReactNode; edits: string | null } {
  const status = on ? (
    <><span className="presence-online is-inline" aria-hidden /> {t("notes.share.presence.onlineIn", { where: where(on, false) })}</>
  ) : act?.lastSeen ? t("notes.share.presence.lastActive", { when: ago(act.lastSeen, now, { justNow: true }) }) : t("notes.share.presence.never");
  if (!act) return { status, edits: null };
  const edits = act.lastEdit
    ? t("notes.share.activity.editsWithLast", { count: act.edits7d, n: fmtNumber(act.edits7d), when: ago(act.lastEdit, now, { justNow: true }) })
    : t("notes.share.activity.editsThisWeek", { count: act.edits7d, n: fmtNumber(act.edits7d) });
  return { status, edits };
}

function Person({ m, me, onRole, onRemove, onLeave, owner, act, on, now }: { m: ShareMember; me: boolean; owner: boolean; onRole(r: "edit" | "view"): void; onRemove(): void; onLeave(): void; act?: Act; on?: SharePerson; now: number }) {
  const { t, fmtNumber } = useI18n();
  const avatar = useAvatar();
  const name = me ? t("notes.share.youSuffix", { name: personName(m) }) : m.status === "invited" ? m.email : personName(m);
  const lines = m.status === "active" && !me ? presenceLines(m, act, on, now) : null;
  return (
    <li className={cn("share-person", m.status === "invited" && "is-invited")}>
      {!me && act && m.status === "active" ? <Face p={{ name: m.name, email: m.email, color: act.color }} size={30} /> : <AvatarPic value={me ? avatar : null} size={30} initial={(m.name?.trim() || m.email).charAt(0).toUpperCase()} />}
      <div className="share-person-text">
        <span className="share-person-name">{name}</span>
        {lines ? (
          <>
            <span className={cn("share-person-sub", on && "is-online")}>{lines.status}</span>
            {lines.edits && <span className="share-person-sub">{lines.edits}</span>}
          </>
        ) : (
          <span className="share-person-sub">{m.status === "invited" ? t("notes.share.invitedPending") : me && act ? t("notes.share.activity.editsThisWeek", { count: act.edits7d, n: fmtNumber(act.edits7d) }) : m.email}</span>
        )}
      </div>
      {m.role === "owner" ? (
        <span className="share-person-role">{t("notes.share.role.owner")}</span>
      ) : owner ? (
        <RolePicker value={m.role} onPick={onRole}>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={onRemove}>{m.status === "invited" ? t("notes.share.cancelInvite") : t("notes.share.remove")}</DropdownMenuItem>
        </RolePicker>
      ) : me ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="share-role">{roleLabel(m.role)} <ChevronDown className="size-3.5 opacity-60" /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem variant="destructive" onSelect={onLeave}>{t("notes.share.leave")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span className="share-person-role">{roleLabel(m.role)}</span>
      )}
    </li>
  );
}

const ORDER: Record<ShareRole, number> = { owner: 0, edit: 1, view: 2 };

/** Activity, collapsed by default: a 14-day bar strip per person in their color, with their total edits. */
function ActivityStrip({ activity, members, myEmail }: { activity: ShareActivity; members: ShareMember[]; myEmail: string | null }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const rows = useMemo(() => activity.members.map((a) => ({ a, m: members.find((m) => m.id === a.memberId), days: activity.days.map((d) => d.edits[a.accountId] ?? 0) })), [activity, members]);
  const top = Math.max(1, ...rows.flatMap((r) => r.days));
  const total = rows.reduce((n, r) => n + r.days.reduce((x, y) => x + y, 0), 0);
  const H = 22;
  const slot = 100 / 14;
  return (
    <div className="share-activity">
      <button type="button" className="share-activity-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronDown className={cn("size-3.5 transition-transform duration-150", !open && "-rotate-90")} />
        {t("notes.share.activity.heading")} <span className="share-activity-sum">{t("notes.share.activity.editsIn14Days", { count: total, n: fmtNumber(total) })}</span>
      </button>
      <SmoothFold open={open} unmountWhenClosed>
        <ul className="share-activity-list">
          {rows.map(({ a, m, days }) => {
            const n = days.reduce((x, y) => x + y, 0);
            const who = m ? (myEmail && m.email.toLowerCase() === myEmail ? t("notes.share.youSuffix", { name: personName(m) }) : personName(m)) : personName(a);
            return (
              <li key={a.memberId} className="share-activity-row">
                <span className="share-activity-name">{who}</span>
                {/* Widths in percent and heights in pixels: the strip fills the row at any width without stretching. */}
                <svg className="share-activity-bars" height={H} role="img" aria-label={t("notes.share.activity.memberAria", { name: who, count: n, n: fmtNumber(n) })}>
                  {days.map((v, i) => {
                    const h = v ? Math.max(8, Math.round((v / top) * H)) : 3;
                    return <rect key={i} x={`${i * slot + slot * 0.12}%`} y={H - h} width={`${slot * 0.76}%`} height={h} rx={2} fill={v ? a.color : undefined} className={v ? undefined : "share-activity-zero"}><title>{t("notes.share.activity.dayTooltip", { day: activity.days[i].day, count: v, n: fmtNumber(v) })}</title></rect>;
                  })}
                </svg>
                <span className="share-activity-n">{fmtNumber(a.editsTotal)}</span>
              </li>
            );
          })}
          <li className="share-activity-axis" aria-hidden><span><span>{t("notes.share.activity.twoWeeksAgo")}</span><span>{t("notes.share.activity.today")}</span></span></li>
        </ul>
      </SmoothFold>
    </div>
  );
}

export function ShareDialog({ noteId, noteTitle, status, onClose, onChanged }: {
  /** The note being shared; null keeps the dialog closed. */
  noteId: string | null;
  noteTitle: string;
  status: ShareStatus | null;
  onClose(): void;
  /** Something about who has access changed: read the tree and the status again. */
  onChanged(): void;
}) {
  const { t } = useI18n();
  const open = noteId !== null;
  const [space, setSpace] = useState<SpaceDetail | null | undefined>(undefined);
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<"edit" | "view">("edit");
  const [busy, setBusy] = useState(false);
  const [error, setErrorState] = useState<string | null>(null);
  // The email itself is wrong (red field), and whether the fix is turning on Sync (a link to it).
  const [badField, setBadField] = useState(false);
  const [needsSync, setNeedsSync] = useState(false);
  const setError = (m: string | null, opts: { field?: boolean; code?: string } = {}) => {
    setErrorState(m);
    setBadField(!!m && !!opts.field);
    setNeedsSync(opts.code === "sync_required");
  };
  const [confirm, setConfirm] = useState<"stop" | "leave" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const signedIn = status?.signedIn ?? true;
  const myEmail = status?.email?.toLowerCase() ?? null;

  const [activity, setActivity] = useState<ShareActivity | null>(null);
  const now = useNow();
  const ctx = useContext(ShareCtx);
  const loadSeq = useRef(0);
  const load = useCallback(async (id: string) => {
    const seq = ++loadSeq.current;
    try {
      const r = await shareApi.forNote(id);
      if (loadSeq.current !== seq) return;
      setSpace(r.space);
      if (r.space && r.space.status === "active") {
        shareApi.activity(r.space.id).then(
          (a) => {
            if (loadSeq.current === seq) setActivity(a);
          },
          () => {
            if (loadSeq.current === seq) setActivity(null);
          },
        );
      } else {
        setActivity(null);
      }
    } catch (e) {
      if (loadSeq.current !== seq) return;
      setSpace(null);
      setError(shareMessage(e));
    }
  }, []);
  useEffect(() => {
    loadSeq.current++;
    if (!noteId) return;
    setSpace(undefined);
    setActivity(null);
    setEmails("");
    setRole("edit");
    setError(null);
    setConfirm(null);
    if (status?.signedIn !== false) void load(noteId);
    return () => {
      loadSeq.current++;
    };
  }, [noteId, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const myRole: ShareRole = space ? space.role : "owner";
  const removed = space?.status === "removed";
  const canInvite = signedIn && !removed && myRole !== "view";
  const isOwner = myRole === "owner";
  const name = space && space.rootId !== noteId ? null : noteTitle;

  const invite = async () => {
    if (!noteId || busy) return;
    const list = emails.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (!list.length) return void input.current?.focus();
    const bad = list.find((x) => !looksLikeEmail(x));
    if (bad) return setError(t("notes.share.error.badEmail", { email: bad }), { field: true });
    if (myEmail && list.includes(myEmail)) return setError(t("notes.share.error.selfInvite"), { field: true });
    setBusy(true);
    setError(null);
    try {
      let sid = space?.id;
      if (!sid) sid = (await shareApi.create(noteId)).space.id;
      for (const email of list) {
        if (space?.members.some((m) => m.email.toLowerCase() === email)) continue;
        await shareApi.invite(sid, email, role);
      }
      setEmails("");
      await load(noteId);
      onChanged();
    } catch (e) {
      setError(shareMessage(e), { code: (e as ShareError).code, field: ["invalid_email", "already_member"].includes((e as ShareError).code ?? "") });
      // A share made just now still counts, even if an invite failed.
      void load(noteId);
      onChanged();
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };
  const act = async (f: () => Promise<unknown>, after?: () => void) => {
    if (!noteId) return;
    setBusy(true);
    setError(null);
    try {
      await f();
      after?.();
      await load(noteId);
      onChanged();
    } catch (e) {
      setError(shareMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const members = [...(space?.members ?? [])].sort((a, b) => ORDER[a.role] - ORDER[b.role] || Number(a.status === "invited") - Number(b.status === "invited"));
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className={cn("share-dialog", !isPhone() && "max-w-[30rem]")}
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          ((e.currentTarget as HTMLElement).querySelector<HTMLElement>(".share-email") ?? (e.currentTarget as HTMLElement).querySelector<HTMLElement>("button"))?.focus();
        }}
      >
        <DialogTitle className="share-title">
          {name
            ? renderSlots(t("notes.share.dialogTitleNamed", { name: "\0name\0" }), {
                name: <span className="share-title-name">{name.trim() || t("notes.untitled.page")}</span>,
              })
            : t("notes.share.share")}
        </DialogTitle>
        {!signedIn ? (
          <div className="share-signin">
            <DialogDescription className="text-[13.5px]">{t("notes.share.signInDesc")}</DialogDescription>
            <button type="button" className="lib-primary share-primary" onClick={() => (onClose(), navigate("/settings#account"))}>{t("notes.share.openSettingsAccount")}</button>
          </div>
        ) : (
          <>
            <DialogDescription className="share-desc">
              {removed
                ? t("notes.share.removedDesc")
                : space && space.rootId !== noteId
                  ? space.role === "owner"
                    ? t("notes.share.insideFolderByYou", { folder: space.name?.trim() || t("notes.share.aSharedFolder") })
                    : t("notes.share.insideFolderByOther", { folder: space.name?.trim() || t("notes.share.aSharedFolder"), owner: personName(space.owner) })
                  : myRole === "view"
                    ? t("notes.share.viewOnlyDesc", { owner: personName(space!.owner) })
                    : t("notes.share.inviteDesc")}
            </DialogDescription>
            {canInvite && (
              <form
                className="share-invite-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  void invite();
                }}
              >
                <input
                  ref={input}
                  className={cn("share-email", badField && "is-bad")}
                  aria-invalid={badField}
                  type="text"
                  inputMode="email"
                  value={emails}
                  onChange={(e) => (setEmails(e.target.value), error && setError(null))}
                  placeholder={t("notes.share.emailPlaceholder")}
                  aria-label={t("notes.share.emailAria")}
                  spellCheck={false}
                  autoComplete="email"
                  autoCapitalize="off"
                  autoCorrect="off"
                />
                <div className="share-invite-ctl">
                  <RolePicker value={role} onPick={setRole} />
                  <button type="submit" disabled={busy || !emails.trim()} className="lib-primary share-primary">{busy && emails.trim() ? t("notes.share.inviting") : t("notes.share.invite")}</button>
                </div>
              </form>
            )}
            {error && (
              <p className="share-error" role="alert">
                {error}
                {needsSync && (
                  <>
                    {" "}
                    <button type="button" className="share-inline-link" onClick={() => (onClose(), navigate("/settings#sync"))}>{t("notes.share.setUpSync")}</button>
                  </>
                )}
              </p>
            )}
            {space?.waitingKey && !error && <p className="share-warn">{waitingKeyText()}</p>}
            {space?.error && !error && <p className="share-warn">{t("notes.share.lastSyncError", { error: space.error })}</p>}
            <div className="share-people">
              <div className="share-label">{t("notes.share.peopleWithAccess")}</div>
              {space === undefined ? (
                <p className="share-empty">{t("notes.share.looking")}</p>
              ) : !space ? (
                <p className="share-empty">{t("notes.share.onlyYou")}</p>
              ) : (
                <ul>
                  {members.map((m) => (
                    <Person
                      key={m.id}
                      m={m}
                      now={now}
                      act={activity?.members.find((a) => a.memberId === m.id)}
                      on={m.accountId ? peopleIn((ctx?.people ?? []).filter((p) => p.space === space.id && p.accountId === m.accountId))[0] : undefined}
                      me={!!myEmail && m.email.toLowerCase() === myEmail}
                      owner={isOwner && !removed}
                      onRole={(r) => r !== m.role && void act(() => shareApi.setRole(space.id, m.id, r))}
                      onRemove={() => void act(() => shareApi.remove(space.id, m.id))}
                      onLeave={() => setConfirm("leave")}
                    />
                  ))}
                </ul>
              )}
            </div>
            {space && activity && activity.days.length > 0 && <ActivityStrip activity={activity} members={members} myEmail={myEmail} />}
            <div className="share-foot">
              {confirm ? (
                <div className="share-confirm" role="alertdialog" aria-label={confirm === "stop" ? t("notes.share.stopSharing") : t("notes.share.leave")}>
                  <p>{confirm === "stop" ? t("notes.share.confirmStopDesc") : t("notes.share.confirmLeaveDesc")}</p>
                  <div className="flex justify-end gap-2">
                    <button type="button" className="share-quiet" onClick={() => setConfirm(null)} autoFocus>{t("notes.common.cancel")}</button>
                    <button
                      type="button"
                      disabled={busy}
                      className="share-danger"
                      onClick={() =>
                        space &&
                        void act(
                          () => (confirm === "stop" ? shareApi.stop(space.id) : shareApi.leave(space.id)),
                          () => (setConfirm(null), toast(confirm === "stop" ? t("notes.share.stoppedToast") : t("notes.share.leftToast"))),
                        )
                      }
                    >
                      {confirm === "stop" ? t("notes.share.stopSharing") : t("notes.share.leave")}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="share-lock">
                    <Lock className="size-3.5 shrink-0" />
                    <span>{t("notes.share.encryptedNote")}</span>
                  </p>
                  {space && !removed && (isOwner ? (
                    <button type="button" className="share-link-danger" onClick={() => setConfirm("stop")}>{t("notes.share.stopSharing")}</button>
                  ) : (
                    <button type="button" className="share-link-danger" onClick={() => setConfirm("leave")}>{t("notes.share.leave")}</button>
                  ))}
                </>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
