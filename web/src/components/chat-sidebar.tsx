// The chats' sidebar: new chat, search through what was said, who you talk to, pinned chats, then the rest by when.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DrawerHeader, DrawerSearch, DrawerSection } from "@/components/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Check, ChevronsLeft, ListFilter, Loader2, MessageSquare, MoreHorizontal, Users, Pencil, Pin, PinOff, Plus, Search, Settings2, SlidersHorizontal, SquarePen, SquareArrowOutUpRight, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SidebarIcon } from "@/components/sidebar-icon";
import { AgentAvatar } from "@/components/agent-avatar";
import { observeBackgroundChats } from "@/lib/notifications";
import { threads } from "@/lib/workbench-status";
import { agentApi, agentKeptSession, DATA_EVENT, type Conversation } from "@/lib/agent";
import { announceChat, CHAT_CHANGED_EVENT, dock, etudexSide, frontDockedChat, requestChat, useDock } from "@/lib/agent-dock";
import { openScreen } from "@/lib/screen-tabs";
import { appPath, navigate } from "@/lib/router";
import { isEtudexPath } from "@/lib/workbench-nav";
import { tabKey } from "@/components/agent/helpers";
import { sidebarChatTitle } from "@/lib/chat-title";
import { buildDrawerChatGroups } from "@/lib/chat-groups";
import { MINIMI_PROFILE_ID, profileFrom, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { cn } from "@/lib/utils";
import { fmtDate, fmtTime, t, useI18n } from "@/lib/i18n";

const CHAT_WINDOW_STEP = 80;

const agentLabel = (p: Pick<ProfileView, "id" | "name">) => (p.id === MINIMI_PROFILE_ID && p.name === "Minimi" ? "Etude" : p.name);

type Hit = { id: string; snippet: string; role: "title" | "user" | "assistant" };

function sameRunning(a: string[], b: string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameConvs(a: Conversation[], b: Conversation[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.title !== y.title ||
      x.autoTitle !== y.autoTitle ||
      x.model !== y.model ||
      x.created !== y.created ||
      x.updated !== y.updated ||
      x.acpSession !== y.acpSession ||
      !!x.pinned !== !!y.pinned ||
      x.profile !== y.profile
    ) {
      return false;
    }
  }
  return true;
}

const ChatRow = memo(function ChatRow({
  conv,
  drawer,
  profile,
  showFace,
  timestamp,
  isActive,
  isBusy,
  isPinned,
  isEditing,
  searchQuery,
  snippet,
  onPick,
  onStartEdit,
  onFinishRename,
  onTogglePin,
  onOpenNew,
  onDelete,
}: {
  conv: Conversation;
  drawer: boolean;
  profile: ProfileView;
  showFace: boolean;
  timestamp?: string;
  isActive: boolean;
  isBusy: boolean;
  isPinned: boolean;
  isEditing: boolean;
  searchQuery?: string;
  snippet?: React.ReactNode;
  onPick(id: string): void;
  onStartEdit(id: string): void;
  onFinishRename(conv: Conversation, title: string | null): void;
  onTogglePin(conv: Conversation, nextPinned: boolean): void;
  onOpenNew?: (id: string) => void;
  onDelete(id: string): void;
}) {
  const { t } = useI18n();
  const [sure, setSure] = useState(false);
  const chatTitle = conv.title || t("agent.newChat");
  const shortTitle = sidebarChatTitle(chatTitle, !!conv.autoTitle);
  const displayTitle = searchQuery && !shortTitle.toLowerCase().includes(searchQuery.trim().toLowerCase()) ? chatTitle : shortTitle;
  if (isEditing) return <RenameField title={chatTitle} onDone={(title) => onFinishRename(conv, title)} />;
  return (
    <li className={cn("csb-row group/row", drawer ? isActive && "is-on" : "!rounded-[12px] transition-colors", !drawer && (isActive ? "!bg-foreground/[0.075]" : "hover:!bg-foreground/[0.045]"))} data-chat-row={conv.id}>
      <button type="button" className={cn("csb-row-main outline-ring focus-visible:outline-2", !drawer && "!min-h-[34px] !rounded-[12px] !py-1.5 !pl-2.5 pr-2.5")} aria-current={isActive ? "true" : undefined} onClick={() => onPick(conv.id)} onDoubleClick={() => onStartEdit(conv.id)} title={drawer ? `${agentLabel(profile)} · ${chatTitle} · ${timestamp}` : chatTitle}>
        {drawer ? (
          <span className="csb-glyph">
            {isBusy ? <Loader2 className="size-3.5 animate-spin text-primary" aria-label={t("agent.sidebar.writingReplyAria")} />
              : isPinned ? <Pin size={14} />
              : showFace ? <AgentAvatar profile={profile} size={16} className="csb-row-face" />
              : <MessageSquare size={14} strokeWidth={1.7} />}
          </span>
        ) : showFace && <AgentAvatar profile={profile} size={18} className="csb-row-face" />}
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[13.5px]", !drawer && (isActive ? "font-semibold text-foreground" : "text-foreground/85"))} data-chat-title>
            {snippet ?? (searchQuery ? <Marked text={displayTitle} q={searchQuery} /> : displayTitle)}
          </span>
        </span>
        {!drawer && (isBusy || isPinned) && (
          <span className="csb-count shrink-0">
            {isBusy ? <Loader2 className="size-3.5 animate-spin text-primary" aria-label={t("agent.sidebar.writingReplyAria")} />
              : isPinned ? <Pin className="size-3 text-primary" /> : null}
          </span>
        )}
      </button>
      <DropdownMenu onOpenChange={(o) => !o && setSure(false)}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={t("agent.sidebar.chatOptionsAria", { title: chatTitle })} className="csb-row-more outline-ring focus-visible:outline-2">
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="right" className="w-48" onCloseAutoFocus={(e) => e.preventDefault()}>
          <DropdownMenuItem onSelect={() => onTogglePin(conv, !isPinned)}>
            {isPinned ? <PinOff /> : <Pin />} {isPinned ? t("agent.sidebar.unpin") : t("agent.sidebar.pin")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onStartEdit(conv.id)}>
            <Pencil /> {t("agent.sidebar.rename")}
          </DropdownMenuItem>
          {onOpenNew && (
            <DropdownMenuItem onSelect={() => onOpenNew(conv.id)}>
              <SquareArrowOutUpRight /> {t("shell.sidebar.menu.openNewTab")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="text-destructive focus:text-destructive [&_svg]:text-destructive"
            onSelect={(e) => {
              if (!sure) {
                e.preventDefault();
                setSure(true);
                return;
              }
              onDelete(conv.id);
            }}
          >
            <Trash2 /> {sure ? t("agent.sidebar.deleteConfirm") : t("agent.sidebar.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
});

function AgentRoster({ people, counts, who, onSelect, onNewWith, onSettings }: {
  people: ProfileView[]; counts: Record<string, number>; who: string | null;
  onSelect(id: string | null): void; onNewWith(id: string): void; onSettings(): void;
}) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const select = (id: string | null) => {
    onSelect(id === who ? null : id);
    setOpen(false);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button className="drawer-icon csb-all-agents" type="button" title={t("settings.agents.title")} aria-label={t("settings.agents.title")}>
          <ListFilter size={16} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[min(65vh,420px)] w-64 overflow-y-auto p-1.5" aria-label={t("settings.agents.title")}>
        <button type="button" className="drawer-person flex w-full items-center gap-2 rounded-lg p-2 text-left text-[13px]" aria-pressed={!who} onClick={() => select(null)}>
          <Users size={20} />{t("decks.common.all")}
        </button>
        {people.map((p) => {
          const name = agentLabel(p);
          const create = t("agent.sidebar.newChatWith", { name });
          return (
            <div className="flex items-center" key={p.id}>
              <button type="button" className="drawer-person flex min-w-0 flex-1 items-center gap-2 rounded-lg p-2 text-left text-[13px]" aria-pressed={who === p.id} onClick={() => select(p.id)}>
                <AgentAvatar profile={p} size={20} /><span className="flex-1 truncate">{name}</span>
                <span className="text-xs tabular-nums">{fmtNumber(counts[p.id] ?? 0)}</span>
              </button>
              {p.available && <button className="drawer-icon" type="button" aria-label={create} title={create} onClick={() => { setOpen(false); onNewWith(p.id); }}><Plus size={15} /></button>}
            </div>
          );
        })}
        <div className="mt-1 border-t pt-1">
          <button type="button" className="drawer-person flex w-full items-center gap-2 rounded-lg p-2 text-left text-[13px]" onClick={() => { setOpen(false); onSettings(); }}>
            <SlidersHorizontal size={15} />{t("agent.sidebar.agentsAndModels")}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function chatTime(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 1) return fmtTime(d, { hour: "numeric", minute: "2-digit", hourCycle: "h23" });
  return days < 7 ? fmtDate(d, { weekday: "short" }) : fmtDate(d, { month: "short", day: "numeric" });
}

/** Today, Yesterday, Previous 7 days, Previous 30 days, then one group per month. */
function when(iso: string, now: Date, drawer: boolean): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86_400_000);
  if (days <= 0) return t("agent.sidebar.group.today");
  if (days === 1) return t("agent.sidebar.group.yesterday");
  if (days < 7) return t("agent.sidebar.group.prev7Days");
  if (drawer) return t("agent.sidebar.group.older");
  if (days < 30) return t("agent.sidebar.group.prev30Days");
  return fmtDate(d, { month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}

/** The words that matched, in the foreground; the rest stays quiet. */
function Marked({ text, q }: { text: string; q: string }) {
  const parts = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return [text];
    const out: React.ReactNode[] = [];
    let i = 0;
    const low = text.toLowerCase();
    for (let at = low.indexOf(n); at >= 0; at = low.indexOf(n, i)) {
      out.push(text.slice(i, at), <b key={at}>{text.slice(at, at + n.length)}</b>);
      i = at + n.length;
    }
    out.push(text.slice(i));
    return out;
  }, [text, q]);
  return <>{parts}</>;
}

export function ChatSidebar({ convs, profiles, active, current, overlay, embedded = false, inFlyout = false, standalone = false, headerIcon, headerActionLabel, noPeople = false, running: runningProp, openChatIds, onClose, onPick, onNew, onNewWith, onDelete, onRenamed, onOpenNew, onSettings }: {
  convs: Conversation[];
  profiles: ProfileView[];
  /** The chat open beside it. */
  active: string | null;
  /** Who that chat is with. */
  current: ProfileView;
  /** Drawn over the chat (a narrow pane), with a scrim; else beside it. */
  overlay: boolean;
  /** Inside the app sidebar (Notes' Chats): no head or foot of its own, and it scrolls with the sidebar. */
  embedded?: boolean;
  /** Inside the floating/docked sidebar drawer: fills its host seamlessly without double borders. */
  inFlyout?: boolean;
  /** Reuse the Etudex drawer inside a chat pane, retaining its own outer shell. */
  standalone?: boolean;
  /** Optional custom icon for the header's leading button (e.g., Pin while peeking vs SidebarIcon while docked). */
  headerIcon?: React.ReactNode;
  headerActionLabel?: string;
  /** No list of agents above the chats (the Agents screen shows them as cards of its own). */
  noPeople?: boolean;
  /** Chats writing a reply now, when the caller already knows; else it asks every few seconds. */
  running?: string[];
  /** Chats currently open in Etudex tabs (grouped into Active alongside running chats in the drawer). */
  openChatIds?: string[];
  onClose(): void;
  onPick(id: string): void;
  onNew(): void;
  onNewWith(profile: string): void;
  onDelete(id: string): Promise<void> | void;
  /** A chat renamed or pinned here: the chat and the list catch up. */
  onRenamed(c: Conversation): void;
  /** Opens a chat in a tab of its own (the side panel only). */
  onOpenNew?(id: string): void;
  onSettings(): void;
}) {
  const { t, locale, fmtNumber } = useI18n();
  const [polled, setRunning] = useState<string[]>([]);
  const running = runningProp ?? polled;
  const [pins, setPins] = useState<Record<string, boolean>>({});
  const [who, setWho] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [search, setSearch] = useState<{ query: string; hits: Hit[] } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [showAllPeople, setShowAllPeople] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(CHAT_WINDOW_STEP);
  const field = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setVisibleLimit(CHAT_WINDOW_STEP);
  }, [who, inFlyout]);
  useEffect(() => {
    if (inFlyout && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [q, who, inFlyout]);
  useEffect(() => {
    if (inFlyout && who && !convs.some((c) => c.profile === who) && !profiles.some((p) => p.id === who && p.available)) setWho(null);
  }, [inFlyout, who, profiles, convs]);

  // Which chats are writing a reply right now, kept fresh while the sidebar is open and visible.
  useEffect(() => {
    if (runningProp) return;
    let on = true;
    let busy = false;
    const tick = () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      void agentApi
        .list()
        .then((r) => {
          if (!on) return;
          observeBackgroundChats(r);
          setRunning((prev) => (sameRunning(prev, r.running) ? prev : r.running));
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    tick();
    const timer = window.setInterval(tick, 4000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      on = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [!!runningProp]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search: titles at once, then the words said in every chat.
  useEffect(() => {
    const s = q.trim();
    if (!s) return setSearch(null);
    let on = true;
    const t = setTimeout(() => agentApi.search(s).then((r) => on && setSearch({ query: s, hits: r.results })).catch(() => {}), 140);
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [q]);
  useEffect(() => {
    if (searching) requestAnimationFrame(() => field.current?.focus());
    else setQ("");
  }, [searching]);

  const pinned = (c: Conversation) => pins[c.id] ?? !!c.pinned;
  const byId = useMemo(() => new Map(convs.map((c) => [c.id, c])), [convs]);
  const hits = useMemo<Hit[] | null>(() => {
    const query = q.trim();
    if (!query) return null;
    // The full-text index has original titles, not drawer aliases such as #123.
    const remote = search?.query === query ? search.hits : null;
    if (remote && !query.includes("#")) return remote;
    const lower = query.toLowerCase();
    const seen = new Set(remote?.map((h) => h.id));
    const local: Hit[] = [];
    for (const c of convs) {
      if (seen.has(c.id)) continue;
      const title = sidebarChatTitle(c.title, !!c.autoTitle);
      if ((!remote && c.title.toLowerCase().includes(lower)) || (title !== c.title && title.toLowerCase().includes(lower))) {
        local.push({ id: c.id, role: "title", snippet: title });
      }
    }
    return remote ? [...local, ...remote] : local;
  }, [q, search, convs]);
  const runningSet = useMemo(() => new Set(running), [running]);
  const openSet = useMemo(() => {
    const s = new Set<string>(openChatIds);
    if (active) s.add(active);
    return s;
  }, [openChatIds, active]);
  const profilesById = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);
  const fallbackProfile = useMemo(() => profileFrom({ default: "", profiles }, null), [profiles]);
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of convs) m[c.profile] = (m[c.profile] ?? 0) + 1;
    return m;
  }, [convs]);
  // Everyone you can talk to here, then anyone who only has old chats.
  const people = useMemo(() => profiles.filter((p) => p.available || counts[p.id]), [profiles, counts]);
  // When there are many agents, tuck zero-chat ones behind a toggle so recent chats stay above the fold.
  const quietIds = useMemo(() => {
    if (people.length <= 4) return new Set<string>();
    const quiet = people.filter((p) => (counts[p.id] ?? 0) === 0 && p.id !== who && p.id !== current.id);
    if (quiet.length === 0 || quiet.length >= people.length) return new Set<string>();
    return new Set(quiet.map((p) => p.id));
  }, [people, counts, who, current.id]);
  const visiblePeople = useMemo(
    () => (showAllPeople || quietIds.size === 0 ? people : people.filter((p) => !quietIds.has(p.id))),
    [people, showAllPeople, quietIds],
  );
  const shown = useMemo(() => convs.filter((c) => !who || c.profile === who), [convs, who]);
  // A quiet drawer may have no list changes at all when the local date rolls over.
  const [today, setToday] = useState(() => new Date().toDateString());
  useEffect(() => {
    const next = new Date();
    next.setHours(24, 0, 0, 0);
    const check = () => setToday(new Date().toDateString());
    const timer = window.setTimeout(check, next.getTime() - Date.now());
    window.addEventListener("focus", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", check);
    };
  }, [today]);
  const { groups, hasMoreChats, remainingChats } = useMemo(() => {
    const now = new Date();
    if (inFlyout) {
      const { groups: built, remaining } = buildDrawerChatGroups({
        items: shown,
        now,
        activeIds: openSet,
        runningIds: runningSet,
        isPinned: pinned,
        visibleLimit,
        labels: {
          active: t("agent.sidebar.group.active"),
          pinned: t("agent.sidebar.group.pinned"),
          today: t("agent.sidebar.group.today"),
          yesterday: t("agent.sidebar.group.yesterday"),
          prev7Days: t("agent.sidebar.group.prev7Days"),
          older: t("agent.sidebar.group.older"),
        },
        fmt: {
          weekday: (d) => fmtDate(d, { weekday: "short" }),
          monthDay: (d) => fmtDate(d, { month: "short", day: "numeric" }),
          month: (d, includeYear) => fmtDate(d, { month: "long", ...(includeYear ? { year: "numeric" } : {}) }),
        },
      });
      return { groups: built, hasMoreChats: remaining > 0, remainingChats: remaining };
    }
    const top: Conversation[] = [];
    const rest: Conversation[] = [];
    for (const c of shown) {
      if (pinned(c)) top.push(c);
      else rest.push(c);
    }
    const ordered = top.length ? [...top, ...rest] : rest;
    const windowed = ordered.length > visibleLimit ? ordered.slice(0, visibleLimit) : ordered;
    const out: { key: string; label: string; items: Conversation[] }[] = [];
    const winPinned = windowed.filter(pinned);
    if (winPinned.length) out.push({ key: "pinned", label: t("agent.sidebar.group.pinned"), items: winPinned });
    for (const c of windowed) {
      if (pinned(c)) continue;
      const label = when(c.updated, now, false);
      const g = out[out.length - 1];
      if (g && g.label === label) g.items.push(c);
      else out.push({ key: label, label, items: [c] });
    }
    const remaining = Math.max(0, ordered.length - windowed.length);
    return { groups: out, hasMoreChats: remaining > 0, remainingChats: remaining };
  }, [shown, pins, locale, visibleLimit, inFlyout, openSet, runningSet, today]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onRenamedRef = useRef(onRenamed);
  onRenamedRef.current = onRenamed;
  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;
  const onOpenNewRef = useRef(onOpenNew);
  onOpenNewRef.current = onOpenNew;
  const hasOpenNew = !!onOpenNew;

  const pin = useCallback(async (c: Conversation, next: boolean) => {
    setPins((p) => ({ ...p, [c.id]: next }));
    try {
      onRenamedRef.current(await agentApi.pin(c.id, next));
    } catch (e) {
      toast.error(t("agent.sidebar.pinFailed"), { description: (e as Error).message });
    } finally {
      // Once the request settles, the list owns the pin again, including changes in other tabs.
      setPins((p) => {
        if (p[c.id] !== next) return p;
        const updated = { ...p };
        delete updated[c.id];
        return updated;
      });
    }
  }, [t]);
  const rename = useCallback(async (c: Conversation, title: string | null) => {
    setEditing(null);
    if (!title?.trim() || title.trim() === c.title) return;
    try {
      onRenamedRef.current(await agentApi.rename(c.id, title.trim()));
    } catch (e) {
      toast.error(t("agent.rename.failed"), { description: (e as Error).message });
    }
  }, [t]);
  const pick = useCallback((id: string) => {
    onPickRef.current(id);
    if (overlay) onCloseRef.current();
  }, [overlay]);
  const handleDelete = useCallback((id: string) => {
    void onDeleteRef.current(id);
  }, []);
  const handleOpenNew = useMemo(
    () => (hasOpenNew ? (id: string) => onOpenNewRef.current?.(id) : undefined),
    [hasOpenNew],
  );
  const showFace = people.length > 1 && !(inFlyout && who);

  const row = (c: Conversation, snippet?: React.ReactNode, groupFace = false) => (
    <ChatRow
      key={c.id}
      conv={c}
      drawer={inFlyout}
      profile={profilesById.get(c.profile) ?? fallbackProfile}
      showFace={showFace && !groupFace}
      timestamp={inFlyout ? chatTime(c.updated) : undefined}
      isActive={c.id === active}
      isBusy={runningSet.has(c.id)}
      isPinned={pinned(c)}
      isEditing={editing === c.id}
      searchQuery={q.trim() || undefined}
      snippet={snippet}
      onPick={pick}
      onStartEdit={setEditing}
      onFinishRename={rename}
      onTogglePin={pin}
      onOpenNew={handleOpenNew}
      onDelete={handleDelete}
    />
  );

  const searchBox = (
    <div className="flex h-10 w-full shrink-0 items-center gap-2.5 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3.5 transition-colors focus-within:border-foreground/22">
      <Search className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.9} />
      <input
        ref={field}
        value={q}
        placeholder={t("agent.sidebar.searchPlaceholder")}
        aria-label={t("agent.sidebar.searchChats")}
        className="min-w-0 flex-1 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground/75"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            setQ("");
            setSearching(false);
          } else if (e.key === "Enter" && hits?.[0] && byId.has(hits[0].id)) pick(hits[0].id);
        }}
      />
      {(q || embedded) && (
        <button type="button" aria-label={t("agent.sidebar.stopSearchingAria")} className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground" onClick={() => (setQ(""), setSearching(false))}>
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );

  const showPeople = people.length > 0 && !noPeople;
  const roster = showPeople && people.length > 1;
  const filteredAgent = who ? profilesById.get(who) : undefined;
  const results = hits?.filter((hit) => {
    const conv = byId.get(hit.id);
    return conv && (!inFlyout || !who || conv.profile === who);
  });
  const settings = (
    <button type="button" className="drawer-icon" onClick={onSettings} aria-label={t("agent.sidebar.agentsAndModels")} title={t("agent.sidebar.agentsAndModels")}>
      <SlidersHorizontal size={15} />
    </button>
  );

  return (
    <aside
      className={cn(
        "csb",
        inFlyout && "in-drawer",
        inFlyout && !standalone && "!m-0 !h-full !w-full !rounded-none !border-0 !bg-transparent !pr-0",
        (!inFlyout || standalone) && !embedded && !overlay && "!m-0 !h-full !w-full overflow-hidden rounded-none border-r border-[var(--et-tile-border)] !bg-[var(--et-tile-bg)] !pr-0",
        (!inFlyout || standalone) && overlay && "is-overlay !w-full rounded-none border-r border-[var(--et-glass-border)] !bg-[var(--et-glass-bg-strong)]",
        embedded && "is-embedded",
      )}
      data-chat-sidebar
      aria-label={t("agent.chats")}
    >
      {inFlyout && (
        <>
          <DrawerHeader title={t("shell.nav.agents")} label={headerActionLabel ?? t("agent.sidebar.closeSidebarAria")} icon={headerIcon ?? <ChevronsLeft size={17} />} onToggle={onClose}>
            {roster ? (
              <AgentRoster people={people} counts={counts} who={who} onSelect={setWho} onNewWith={(profile) => { onNewWith(profile); if (overlay) onClose(); }} onSettings={onSettings} />
            ) : settings}
            <button type="button" className="drawer-icon" aria-label={t("agent.newChat")} title={t("agent.newChat")} onClick={() => { onNew(); if (overlay) onClose(); }}><Plus size={17} /></button>
          </DrawerHeader>
          <DrawerSearch room="agents" label={t("agent.sidebar.searchChats")} value={q} onChange={setQ} onEnter={() => results?.[0] && pick(results[0].id)} />
          {roster && filteredAgent && (
            <button type="button" className="mx-3 mt-1 flex max-w-full items-center gap-2 self-start rounded-md px-2 py-1 text-xs hover:bg-foreground/5" title={t("agent.sidebar.showEveryoneChats")} onClick={() => setWho(null)}>
              <span className="truncate">{agentLabel(filteredAgent)}</span><X size={13} />
            </button>
          )}
        </>
      )}
      {!inFlyout && !embedded && (
        <div className="flex shrink-0 flex-col gap-3 px-3.5 pt-3.5 pb-2.5">
          <div className="flex items-center gap-2">
            <button type="button" aria-label={headerActionLabel ?? t("agent.sidebar.closeSidebarAria")} title={headerActionLabel ?? t("agent.sidebar.closeSidebarTitle", { shortcut: "Ctrl+Shift+S" })} className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground outline-ring focus-visible:outline-2" onClick={onClose}>
              {headerIcon ?? <SidebarIcon className="size-[19px]" />}
            </button>
            <span className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.015em] text-foreground">{t("agent.chats")}</span>
            <button type="button" aria-label={t("agent.newChat")} title={t("agent.newChat")} className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground outline-ring focus-visible:outline-2" onClick={() => (onNew(), overlay && onClose())}>
              <SquarePen className="size-[18px]" strokeWidth={1.85} />
            </button>
            {!showPeople && (
              <button type="button" aria-label={t("agent.sidebar.agentsAndModels")} title={t("agent.sidebar.agentsAndModels")} className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground outline-ring focus-visible:outline-2" onClick={onSettings}>
                <Settings2 className="size-[18px]" strokeWidth={1.85} />
              </button>
            )}
          </div>
          {searchBox}
        </div>
      )}

      <div
        ref={scrollRef}
        className={cn("csb-scroll [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", !embedded && !inFlyout && "!px-2.5 !pt-1 !pb-6")}
        onScroll={
          hasMoreChats && hits === null
            ? (e) => {
                const el = e.currentTarget;
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 240) {
                  setVisibleLimit((n) => n + CHAT_WINDOW_STEP);
                }
              }
            : undefined
        }
      >
        {embedded && searching && searchBox}
        {results ? (
          <ul className="csb-list" data-chat-search>
            {results.length === 0 ? (
              <li className="csb-empty">{t("agent.sidebar.searchEmpty", { query: q.trim() })}</li>
            ) : (
              results.map((h) => row(byId.get(h.id)!, h.role === "title" ? undefined : <><span className="csb-who">{h.role === "user" ? t("agent.sidebar.hitYou") : agentLabel(profileFrom({ default: "", profiles }, byId.get(h.id)!.profile))}:</span> <Marked text={h.snippet.split(" · ").pop()!} q={q} /></>))
            )}
          </ul>
        ) : (
          <>
            {embedded && (
              <nav className="csb-nav">
                <button type="button" className="csb-nav-row" onClick={() => (onNew(), overlay && onClose())}>
                  <SquarePen className="size-[17px]" /> <span className="flex-1">{t("agent.newChat")}</span>
                </button>
                <button type="button" className="csb-nav-row" onClick={() => setSearching(true)}>
                  <Search className="size-[17px]" /> <span className="flex-1">{t("agent.sidebar.searchChats")}</span>
                </button>
              </nav>
            )}

            {!inFlyout && showPeople && (
              <section className="pt-2">
                <div className="flex items-center justify-between px-2.5 pb-1.5">
                  <h3 className="text-[11px] font-semibold tracking-[0.09em] text-muted-foreground/75 uppercase">{t("settings.agents.title")}</h3>
                  {!embedded && (
                    <button type="button" aria-label={t("agent.sidebar.agentsAndModels")} title={t("agent.sidebar.agentsAndModels")} className="grid size-7 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground outline-ring focus-visible:outline-2" onClick={onSettings}>
                      <SlidersHorizontal className="size-3.5" strokeWidth={1.9} />
                    </button>
                  )}
                </div>
                <ul className="flex flex-col gap-0.5">
                  {visiblePeople.map((p) => {
                    const name = agentLabel(p);
                    const picked = who === p.id;
                    return (
                      <li key={p.id} className={cn("csb-row group/row !rounded-[12px] transition-colors", picked ? "!bg-primary/14 ring-1 ring-primary/30" : "hover:!bg-foreground/[0.045]")}>
                        <button type="button" className="csb-row-main !min-h-[34px] !rounded-[12px] !py-1.5 !pl-2.5 pr-2.5 outline-ring focus-visible:outline-2" aria-pressed={picked} title={picked ? t("agent.sidebar.showEveryoneChats") : t("agent.sidebar.onlyChatsWith", { name })} onClick={() => setWho((w) => (w === p.id ? null : p.id))}>
                          <AgentAvatar profile={p} size={20} />
                          <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", picked ? "font-semibold text-foreground" : "text-foreground/88")}>{name}</span>
                          {picked ? (
                            <Check className={cn("size-3.5 shrink-0 text-primary", p.available && "csb-count !text-primary")} />
                          ) : (
                            <span className={cn("text-[11.5px] tabular-nums text-muted-foreground", p.available && "csb-count")}>
                              {fmtNumber(counts[p.id] ?? 0)}
                            </span>
                          )}
                        </button>
                        <button type="button" aria-label={t("agent.sidebar.newChatWith", { name })} title={t("agent.sidebar.newChatWith", { name })} disabled={!p.available} className="csb-row-more !rounded-full outline-ring focus-visible:outline-2" onClick={() => (onNewWith(p.id), overlay && onClose())}>
                          <Plus className="size-3.5" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {quietIds.size > 0 && (
                  <button type="button" className="mt-1 inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground outline-ring focus-visible:outline-2" onClick={() => setShowAllPeople((v) => !v)}>
                    {showAllPeople ? t("agent.sidebar.showFewer") : t("agent.sidebar.morePeople", { count: quietIds.size, n: fmtNumber(quietIds.size) })}
                  </button>
                )}
              </section>
            )}

            {groups.length === 0 ? (
              <p className="csb-empty">{who ? t("agent.sidebar.emptyFiltered") : t("agent.sidebar.empty")}</p>
            ) : (
              <>
                {groups.map((g) => {
                  if (inFlyout) {
                    const sameAgent = g.items.every((c) => c.profile === g.items[0].profile);
                    return (
                      <DrawerSection key={g.key} label={g.label} count={g.items.length}>
                        <ul className="csb-list">
                          {g.items.map((c) => row(c, undefined, sameAgent))}
                        </ul>
                      </DrawerSection>
                    );
                  }
                  return (
                    <section key={g.key} className="pt-4">
                      <h3 className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-[0.09em] text-muted-foreground/75 uppercase">{g.label}</h3>
                      <ul className="flex flex-col gap-0.5">{g.items.map((c) => row(c))}</ul>
                    </section>
                  );
                })}
                {hasMoreChats && (
                  <div className="pt-3 text-center">
                    <button
                      type="button"
                      className="inline-flex items-center rounded-full px-3 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground outline-ring focus-visible:outline-2"
                      onClick={() => setVisibleLimit((n) => n + CHAT_WINDOW_STEP)}
                    >
                      {t("editor.common.more")} ({fmtNumber(remainingChats)})
                    </button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
      {!inFlyout && !embedded && <div className="csb-tile-fade" aria-hidden="true" />}
    </aside>
  );
}

function RenameField({ title, onDone }: { title: string; onDone(t: string | null): void }) {
  const { t } = useI18n();
  const [v, setV] = useState(title);
  const done = useRef(false);
  const finish = (t: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(t);
  };
  return (
    <li className="csb-row is-editing">
      <input
        autoFocus
        value={v}
        aria-label={t("agent.chatNameAria")}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => finish(v)}
        onKeyDown={(e) => {
          if (e.key === "Enter") finish(v);
          else if (e.key === "Escape") {
            e.stopPropagation();
            finish(null);
          }
        }}
      />
    </li>
  );
}

/**
 * Standalone Chats panel for the main sidebar's Agents hover/click flyout: loads conversations live and opens
 * picked or new chats directly in Notebook tabs from any screen.
 */
export function SidebarChatsPanel({
  onClose,
  onHeaderAction,
  headerIcon,
  headerActionLabel,
  closeOnPick = false,
  visible = true,
}: {
  onClose(): void;
  onHeaderAction?(): void;
  headerIcon?: React.ReactNode;
  headerActionLabel?: string;
  /** True in hover-peek mode so picking a chat folds the peek immediately; false while docked side-by-side. */
  closeOnPick?: boolean;
  /** False while pre-mounted in the inactive layer of the morphing sidebar drawer (skips background polling). */
  visible?: boolean;
}) {
  const isShown = visible;
  const profiles = useAgentProfiles();
  const docked = useDock();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [running, setRunning] = useState<string[]>([]);

  useEffect(() => {
    if (!isShown) return;
    let alive = true;
    let busy = false;
    const load = () => {
      if (busy) return;
      busy = true;
      void agentApi
        .list()
        .then((r) => {
          if (!alive) return;
          observeBackgroundChats(r);
          setConvs((prev) => (sameConvs(prev, r.conversations) ? prev : r.conversations));
          setRunning((prev) => (sameRunning(prev, r.running) ? prev : r.running));
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    const poll = () => {
      if (document.visibilityState === "visible") void load();
    };
    if (document.visibilityState === "visible") void load();
    const timer = window.setInterval(poll, 4000);
    window.addEventListener(CHAT_CHANGED_EVENT, load);
    window.addEventListener(DATA_EVENT, load);
    document.addEventListener("visibilitychange", poll);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener(CHAT_CHANGED_EVENT, load);
      window.removeEventListener(DATA_EVENT, load);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [isShown]);

  const frontChat = frontDockedChat(docked);
  const openChatIds = useMemo(
    () => docked.chats.map((c) => c.conv).filter((id): id is string => typeof id === "string" && id.length > 0),
    [docked.chats],
  );
  const active = frontChat?.conv ?? null;
  const current = profileFrom(profiles, convs.find((c) => c.id === active)?.profile ?? null);

  const ensureEtudex = () => {
    if (!isEtudexPath(appPath())) navigate("/agents", { top: true });
  };

  const maybeClose = () => {
    if (closeOnPick) onClose();
  };

  const openConvInTab = (convId: string, forceNew = false) => {
    const c = convs.find((x) => x.id === convId);
    const meta = c ? { title: c.title, profile: c.profile, busy: running.includes(c.id) } : undefined;
    if (!forceNew) {
      const already = docked.chats.find((ch) => ch.conv === convId);
      if (already) {
        const ex = etudexSide();
        if (ex) ex.open(already, docked.metas[already.key]);
        else ensureEtudex();
        maybeClose();
        return;
      }
      if (frontChat && (isEtudexPath(appPath()) || frontChat.conv === null)) {
        requestChat(frontChat.key, { open: convId });
        const ex = etudexSide();
        if (ex) ex.open(frontChat, meta ?? docked.metas[frontChat.key]);
        else ensureEtudex();
        maybeClose();
        return;
      }
    }
    const key = tabKey();
    const ex = etudexSide();
    if (ex) {
      ex.open({ key, conv: convId }, meta);
    } else {
      dock.addWaiting({ key, conv: convId }, meta);
      navigate("/agents", { top: true });
    }
    maybeClose();
  };

  const openNewBlank = () => {
    if (!openScreen("/agents", "new")) {
      const key = tabKey();
      dock.addWaiting({ key, conv: null });
      navigate("/agents", { top: true });
    }
    maybeClose();
  };

  const openNewWithProfile = (profileId: string) => {
    const key = tabKey();
    requestChat(key, { with: profileId });
    const ex = etudexSide();
    if (ex) {
      ex.open({ key, conv: null }, { title: "", profile: profileId, busy: false });
    } else {
      dock.addWaiting({ key, conv: null }, { title: "", profile: profileId, busy: false });
      navigate("/agents", { top: true });
    }
    maybeClose();
  };

  return (
    <ChatSidebar
      inFlyout
      headerIcon={headerIcon}
      headerActionLabel={headerActionLabel}
      convs={convs}
      running={running}
      openChatIds={openChatIds}
      profiles={profiles.profiles}
      active={active}
      current={current}
      overlay={false}
      onClose={onHeaderAction ?? onClose}
      onPick={(id) => openConvInTab(id, false)}
      onNew={openNewBlank}
      onNewWith={openNewWithProfile}
      onDelete={async (id) => {
        try {
          const kept = agentKeptSession(await agentApi.remove(id));
          if (kept) toast.warning(kept);
          setConvs((cs) => cs.filter((c) => c.id !== id));
          threads.forget(id);
          announceChat({ deleted: id });
        } catch (e) {
          toast.error((e as Error).message);
        }
      }}
      onRenamed={(c) => {
        setConvs((cs) => cs.map((x) => (x.id === c.id ? c : x)));
        announceChat({ conv: c });
      }}
      onOpenNew={(id) => openConvInTab(id, true)}
      onSettings={() => {
        navigate("/settings#ai-agents", { top: true });
        onClose();
      }}
    />
  );
}

/**
 * The chats as Notes shows them in the app sidebar: the same list, with no head or foot, loading its own data.
 * `active` is the chat in the front tab of the focused pane; opening one goes through the Notebook (`onOpen`).
 */
export function NotesChats({ active, onOpen, onNewWith, onOpenNew, noPeople = false }: { active: string | null; onOpen(conv: string | null): void; onNewWith(profile: string): void; onOpenNew(conv: string): void; noPeople?: boolean }) {
  const profiles = useAgentProfiles();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [running, setRunning] = useState<string[]>([]);
  useEffect(() => {
    let on = true;
    let busy = false;
    const load = () => {
      if (busy) return;
      busy = true;
      void agentApi
        .list()
        .then((r) => {
          if (!on) return;
          observeBackgroundChats(r);
          setConvs((prev) => (sameConvs(prev, r.conversations) ? prev : r.conversations));
          setRunning((prev) => (sameRunning(prev, r.running) ? prev : r.running));
        })
        .catch(() => {})
        .finally(() => {
          busy = false;
        });
    };
    const poll = () => {
      if (document.visibilityState === "visible") void load();
    };
    void load();
    const timer = window.setInterval(poll, 4000);
    window.addEventListener(CHAT_CHANGED_EVENT, load);
    window.addEventListener(DATA_EVENT, load);
    document.addEventListener("visibilitychange", poll);
    return () => {
      on = false;
      window.clearInterval(timer);
      window.removeEventListener(CHAT_CHANGED_EVENT, load);
      window.removeEventListener(DATA_EVENT, load);
      document.removeEventListener("visibilitychange", poll);
    };
  }, []);
  // A chat that just became the active one may be new: fetch so it shows at once.
  useEffect(() => {
    if (active && !convs.some((c) => c.id === active)) {
      void agentApi
        .list()
        .then((r) => setConvs((prev) => (sameConvs(prev, r.conversations) ? prev : r.conversations)))
        .catch(() => {});
    }
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const current = profileFrom(profiles, convs.find((c) => c.id === active)?.profile ?? null);
  return (
    <ChatSidebar
      embedded
      noPeople={noPeople}
      convs={convs}
      running={running}
      profiles={profiles.profiles}
      active={active}
      current={current}
      overlay={false}
      onClose={() => {}}
      onPick={(id) => onOpen(id)}
      onNew={() => onOpen(null)}
      onNewWith={onNewWith}
      onDelete={async (id) => {
        try {
          const kept = agentKeptSession(await agentApi.remove(id));
          if (kept) toast.warning(kept);
          setConvs((cs) => cs.filter((c) => c.id !== id));
          threads.forget(id);
          announceChat({ deleted: id });
        } catch (e) {
          toast.error((e as Error).message);
        }
      }}
      onRenamed={(c) => {
        setConvs((cs) => cs.map((x) => (x.id === c.id ? c : x)));
        announceChat({ conv: c });
      }}
      onOpenNew={onOpenNew}
      onSettings={() => {}}
    />
  );
}
