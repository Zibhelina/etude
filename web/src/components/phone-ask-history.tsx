// The phone's chat history: search, chats by date, and swipe or menu actions on each row.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, MessageSquare, MoreHorizontal, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PhoneAskSearch, PhoneAskSheet, PhoneAskSkeleton, type AskViewport } from "@/components/phone-ask-sheet";
import { ActionSheet } from "@/components/phone-shell";
import { agentApi, type Conversation } from "@/lib/agent";
import { sidebarChatTitle } from "@/lib/chat-title";
import { haptic } from "@/lib/haptics";
import { fmtDate, fmtTime, useI18n } from "@/lib/i18n";
import { observeBackgroundChats } from "@/lib/notifications";
import { cn } from "@/lib/utils";

const PAGE = 60;
const SWIPE_W = 128;

const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function daysAgo(iso: string, now: Date): number {
  return Math.round((dayOf(now) - dayOf(new Date(iso))) / 86_400_000);
}

const HistoryRow = memo(function HistoryRow({ conv, snippet, active, busy, swiped, editing, onPick, onSwipe, onMenu, onRename, onDelete, onRenamed }: {
  conv: Conversation;
  snippet?: string;
  active: boolean;
  busy: boolean;
  swiped: boolean;
  editing: boolean;
  onPick(id: string): void;
  onSwipe(id: string | null): void;
  onMenu(conv: Conversation): void;
  onRename(id: string): void;
  onDelete(conv: Conversation): void;
  onRenamed(conv: Conversation, title: string | null): void;
}) {
  const { t } = useI18n();
  const title = conv.title || t("agent.newChat");
  const front = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; from: number; dx: number; on: boolean } | null>(null);
  const moved = useRef(false);
  const settled = useRef(false);

  if (editing) {
    const finish = (value: string | null) => {
      if (settled.current) return;
      settled.current = true;
      onRenamed(conv, value);
    };
    return (
      <li className="m-ask-chat-row">
        <input
          autoFocus
          defaultValue={conv.title}
          aria-label={t("agent.session.renameChat")}
          enterKeyHint="done"
          onFocus={(e) => {
            settled.current = false;
            e.currentTarget.select();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") finish(e.currentTarget.value);
            else if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              finish(null);
            }
          }}
          onBlur={(e) => finish(e.currentTarget.value)}
          className="m-ask-chat-rename"
        />
      </li>
    );
  }

  const date = new Date(conv.updated);
  const days = daysAgo(conv.updated, new Date());
  const when = days <= 1 ? fmtTime(date) : days < 7 ? fmtDate(date, { weekday: "long" }) : fmtDate(date, { month: "short", day: "numeric" });
  const place = (x: number, animate: boolean) => {
    const el = front.current;
    if (!el) return;
    el.style.transition = animate ? "" : "none";
    el.style.transform = x ? `translate3d(${x}px, 0, 0)` : "";
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.on) return;
    const open = d.from + d.dx < -SWIPE_W / 2;
    place(open ? -SWIPE_W : 0, true);
    if (open !== swiped) {
      haptic("selection");
      onSwipe(open ? conv.id : null);
    }
  };
  return (
    <li className="m-ask-chat-row" data-chat-row={conv.id} data-swiped={swiped || undefined}>
      <span className="m-ask-chat-under" aria-hidden={!swiped}>
        <button type="button" tabIndex={swiped ? 0 : -1} aria-label={t("agent.sidebar.rename")} onClick={() => onRename(conv.id)}>
          <Pencil className="size-[18px]" strokeWidth={1.9} />
        </button>
        <button type="button" tabIndex={swiped ? 0 : -1} aria-label={t("agent.sidebar.delete")} data-tone="danger" onClick={() => onDelete(conv)}>
          <Trash2 className="size-[18px]" strokeWidth={1.9} />
        </button>
      </span>
      <div
        ref={front}
        className={cn("m-ask-chat-front", active && "is-on")}
        style={swiped ? { transform: `translate3d(${-SWIPE_W}px, 0, 0)` } : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          moved.current = false;
          drag.current = { x: e.clientX, y: e.clientY, from: swiped ? -SWIPE_W : 0, dx: 0, on: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (!d.on) {
            if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - d.y)) return;
            d.on = moved.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
          }
          d.dx = dx;
          place(Math.max(-SWIPE_W - 16, Math.min(0, d.from + dx)), false);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onClickCapture={(e) => {
          if (moved.current) {
            moved.current = false;
            e.preventDefault();
            e.stopPropagation();
          } else if (swiped) {
            e.preventDefault();
            e.stopPropagation();
            onSwipe(null);
          }
        }}
      >
        <button type="button" className="m-ask-chat-main" aria-current={active ? "true" : undefined} onClick={() => onPick(conv.id)}>
          <strong>{sidebarChatTitle(title, !!conv.autoTitle)}</strong>
          <small>{snippet || when}</small>
        </button>
        {busy ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label={t("agent.sidebar.writingReplyAria")} />
        ) : conv.pinned ? (
          <Pin className="size-3.5 shrink-0 text-muted-foreground" aria-label={t("agent.sidebar.group.pinned")} />
        ) : null}
        <button type="button" className="m-ask-chat-more" aria-label={t("agent.sidebar.chatOptionsAria", { title })} onClick={() => onMenu(conv)}>
          <MoreHorizontal className="size-[18px]" strokeWidth={1.9} />
        </button>
      </div>
    </li>
  );
});

export function PhoneAskHistory({ open, onClose, vp, activeId, onPick, onChanged, onRemove }: {
  open: boolean;
  onClose(): void;
  vp: AskViewport;
  activeId: string | null;
  onPick(id: string): void;
  /** A chat renamed or pinned here: the open chat catches up. */
  onChanged(conv: Conversation): void;
  onRemove(id: string): Promise<boolean>;
}) {
  const { t } = useI18n();
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [running, setRunning] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{ q: string; found: Map<string, string> } | null>(null);
  const [swiped, setSwiped] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [menu, setMenu] = useState<Conversation | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [doomed, setDoomed] = useState<Conversation | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(() => {
    setFailed(false);
    return agentApi.list().then(
      (r) => {
        if (!alive.current) return;
        observeBackgroundChats(r);
        setConvs(r.conversations);
        setRunning(r.running);
      },
      () => {
        if (alive.current) setFailed(true);
      },
    );
  }, []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSwiped(null);
    setEditing(null);
    setLimit(PAGE);
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [open, load]);

  const q = query.trim();
  useEffect(() => {
    if (!open || q.length < 2) return;
    let on = true;
    const timer = window.setTimeout(() => {
      agentApi.search(q).then(
        (r) => {
          if (on) setHits({ q, found: new Map(r.results.map((x) => [x.id, x.role === "title" ? "" : x.snippet])) });
        },
        () => {
          if (on) setHits({ q, found: new Map() });
        },
      );
    }, 180);
    return () => {
      on = false;
      window.clearTimeout(timer);
    };
  }, [open, q]);

  const searching = q.length >= 2 && hits?.q !== q;
  const groups = useMemo(() => {
    const now = new Date();
    const low = q.toLowerCase();
    const found = q.length >= 2 && hits?.q === q ? hits.found : null;
    const list = [...(convs ?? [])]
      .filter((c) => !q || c.title.toLowerCase().includes(low) || !!found?.has(c.id))
      .sort((a, b) => b.updated.localeCompare(a.updated));
    const out = new Map<string, Conversation[]>();
    const label = (c: Conversation) => {
      if (c.pinned) return t("agent.sidebar.group.pinned");
      const days = daysAgo(c.updated, now);
      if (days <= 0) return t("agent.sidebar.group.today");
      if (days === 1) return t("agent.sidebar.group.yesterday");
      if (days < 7) return t("agent.sidebar.group.prev7Days");
      if (days < 30) return t("agent.sidebar.group.prev30Days");
      const d = new Date(c.updated);
      return fmtDate(d, { month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
    };
    for (const c of [...list.filter((x) => x.pinned), ...list.filter((x) => !x.pinned)].slice(0, limit)) {
      const key = label(c);
      const items = out.get(key);
      if (items) items.push(c);
      else out.set(key, [c]);
    }
    return { entries: [...out], total: list.length };
  }, [convs, hits, q, limit, t]);

  const patch = useCallback((c: Conversation) => {
    setConvs((cur) => cur?.map((x) => (x.id === c.id ? c : x)) ?? null);
    onChanged(c);
  }, [onChanged]);

  const pin = (c: Conversation) => {
    agentApi.pin(c.id, !c.pinned).then(patch, (e: Error) => toast.error(t("agent.sidebar.pinFailed"), { description: e.message }));
  };
  const finishRename = useCallback((c: Conversation, title: string | null) => {
    setEditing(null);
    const next = title?.trim();
    if (!next || next === c.title) return;
    agentApi.rename(c.id, next).then(patch, (e: Error) => toast.error(t("agent.rename.failed"), { description: e.message }));
  }, [patch, t]);
  const startRename = useCallback((id: string) => {
    setSwiped(null);
    setEditing(id);
  }, []);
  const askDelete = useCallback((c: Conversation) => {
    haptic("warning");
    setDoomed(c);
    setConfirming(true);
  }, []);
  const openMenu = useCallback((c: Conversation) => {
    haptic("light");
    setSwiped(null);
    setMenu(c);
    setMenuOpen(true);
  }, []);
  const remove = async (c: Conversation) => {
    setSwiped(null);
    if (await onRemove(c.id) && alive.current) setConvs((cur) => cur?.filter((x) => x.id !== c.id) ?? null);
  };

  const found = q.length >= 2 && hits?.q === q ? hits.found : null;
  return (
    <>
      <PhoneAskSheet open={open} onClose={onClose} vp={vp} tall title={t("shell.phone.chatHistoryAria")} data-phone-ask-history-sheet="">
        {(convs === null || convs.length > 0) && (
          <PhoneAskSearch value={query} onChange={(v) => { setQuery(v); setLimit(PAGE); }} label={t("agent.sidebar.searchChats")} placeholder={t("agent.sidebar.searchPlaceholder")} />
        )}
        <div
          className="m-ask-sheet-scroll"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (swiped) setSwiped(null);
            if (groups.total > limit && el.scrollHeight - el.scrollTop - el.clientHeight < 600) setLimit((n) => n + PAGE);
          }}
        >
          {convs === null ? (
            failed ? (
              <div className="m-ask-sheet-empty" role="alert">
                <p>{t("agent.phone.history.loadFailed")}</p>
                <button type="button" className="m-ask-btn" onClick={() => void load()}>{t("compose.retry")}</button>
              </div>
            ) : (
              <PhoneAskSkeleton rows={7} label={t("decks.common.loading")} />
            )
          ) : !convs.length ? (
            <div className="m-ask-sheet-empty">
              <MessageSquare className="size-6" strokeWidth={1.6} aria-hidden="true" />
              <h3>{t("agent.sidebar.empty")}</h3>
              <p>{t("agent.phone.history.emptyBody")}</p>
            </div>
          ) : !groups.total ? (
            searching ? (
              <PhoneAskSkeleton rows={3} label={t("decks.common.loading")} />
            ) : (
              <div className="m-ask-sheet-empty"><p>{t("agent.sidebar.searchEmpty", { query: q })}</p></div>
            )
          ) : (
            groups.entries.map(([label, items]) => (
              <section key={label}>
                <h3 className="m-ask-sheet-group">{label}</h3>
                <ul>
                  {items.map((c) => (
                    <HistoryRow
                      key={c.id}
                      conv={c}
                      snippet={found?.get(c.id)}
                      active={c.id === activeId}
                      busy={running.includes(c.id)}
                      swiped={swiped === c.id}
                      editing={editing === c.id}
                      onPick={onPick}
                      onSwipe={setSwiped}
                      onMenu={openMenu}
                      onRename={startRename}
                      onDelete={askDelete}
                      onRenamed={finishRename}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </div>
      </PhoneAskSheet>
      <ActionSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={menu?.title || t("agent.newChat")}
        groups={menu ? [
          [
            { label: t(menu.pinned ? "agent.sidebar.unpin" : "agent.sidebar.pin"), icon: menu.pinned ? PinOff : Pin, onClick: () => pin(menu) },
            { label: t("agent.sidebar.rename"), icon: Pencil, onClick: () => startRename(menu.id) },
          ],
          [{ label: t("agent.sidebar.delete"), icon: Trash2, tone: "danger", onClick: () => askDelete(menu) }],
        ] : []}
      />
      <ActionSheet
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("agent.sidebar.deleteConfirm")}
        description={doomed?.title || t("agent.newChat")}
        groups={doomed ? [[{ label: t("agent.session.deleteChat"), icon: Trash2, tone: "danger", onClick: () => void remove(doomed) }]] : []}
      />
    </>
  );
}
