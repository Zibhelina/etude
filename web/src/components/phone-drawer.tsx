// Phone navigation, Quick Create, chat history and full-screen search.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, History, Loader2, Pin, PinOff, Plus, Search, Settings, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { api, type DeckNode, type NoteSummary, type TypeSummary } from "@/lib/api";
import { account, ACCOUNT_EVENT, peekAccountStatus, type AccountStatus } from "@/lib/account";
import { t } from "@/lib/i18n";
import { syncProblem } from "@/lib/shell-navigation";
import { agentApi, type Conversation } from "@/lib/agent";
import { announceDataChange } from "@/lib/agent-events";
import { REMOTE_AGENT_EVENT, remoteAgentNow } from "@/lib/remote-agent";
import { STATUS_EVENT, STATUS_REFRESH_EVENT, SYNC_RECEIVED_EVENT, syncStatus, type SyncSeen } from "@/lib/sync";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useLongPress, usePhoneViewport } from "@/lib/phone";
import { isAndroidApp, isNativeApp } from "@/lib/platform";
import { haptic } from "@/lib/haptics";
import { Logo } from "@/components/logo";
import { PhoneAskPopupHost } from "@/components/phone-ask-popup";
import { ActionSheet, type SheetAction } from "@/components/phone-shell";
import { leafOf } from "@/components/move-deck";
import {
  clearOpenedFromMore,
  getActivePhoneConvId,
  getLocalRunningConvs,
  settleLocalRunningConvs,
  HUB_ITEMS,
  LAST_NOTES_KEY,
  markOpenedFromHub,
  openPhoneChat,
  PHONE_CHAT_STATE_EVENT,
  PHONE_DRAWER_EVENT,
  setPhoneNavDir,
  type PhoneDrawerDetail,
} from "@/lib/phone-nav";
import {
  HubTabIcon,
  PhoneAgendaIcon,
  PhoneCardGlyph,
  PhoneCompanionIcon,
  PhoneFlashcardsIcon,
  PhoneHomeIcon,
  PhoneMarketIcon,
  PhoneNotebookIcon,
  PhonePenIcon,
  PhonePinIcon,
} from "@/components/phone-icons";
import type { ProfileView } from "@/lib/agent-profiles";

const LazyNewCard = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));

const work = (d: DeckNode) => (d.mode === "watch" ? 0 : d.new + d.learning + d.review);
type SearchTab = "all" | "chats" | "pages" | "decks" | "tools";
/** Filter pills; every label but "All" also heads its group of results. */
const SEARCH_TABS: { id: SearchTab; label: string }[] = [
  { id: "all", label: "decks.common.all" },
  { id: "chats", label: "agent.chats" },
  { id: "pages", label: "notes.pagesAria" },
  { id: "decks", label: "shell.nav.library" },
  { id: "tools", label: "shell.phone.searchTabTools" },
];

function Highlight({ text, q }: { text: string; q: string }) {
  const trimmed = q.trim();
  if (!trimmed) return <>{text}</>;
  const i = text.toLowerCase().indexOf(trimmed.toLowerCase());
  if (i < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + trimmed.length)}</mark>
      {text.slice(i + trimmed.length)}
    </>
  );
}

function SearchGroup({ id, children }: { id: SearchTab; children: ReactNode }) {
  return (
    <section aria-labelledby={`search-${id}`}>
      <h3 id={`search-${id}`}>{t(SEARCH_TABS.find((tab) => tab.id === id)!.label)}</h3>
      {children}
    </section>
  );
}

function SearchRow({ icon, title, sub, q, active, onClick }: {
  icon: ReactNode;
  title: string;
  sub?: string;
  q: string;
  active?: boolean;
  onClick(): void;
}) {
  return (
    <button type="button" className="m-search-row" aria-current={active ? "page" : undefined} onClick={onClick}>
      <span className="m-search-row-ic" aria-hidden="true">{icon}</span>
      <span className="m-search-row-text">
        <strong><Highlight text={title} q={q} /></strong>
        {sub && <small><Highlight text={sub} q={q} /></small>}
      </span>
      <ChevronRight className="size-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

/** True when a touch target owns horizontal gestures (sliders, inputs, carousels, code/table scrollers, canvas). */
function shouldIgnoreFullScreenSwipe(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="slider"], [data-slot="slider"], [role="dialog"], canvas, iframe, .excalidraw, [data-agent-composer], [data-agent-carousel], [data-no-swipe], [data-grab]',
    )
  ) {
    return true;
  }
  let el: Element | null = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === "auto" || ox === "scroll") return true;
    }
    el = el.parentElement;
  }
  return false;
}

/** Returns the currently visible mobile Back button on screen (when on a nested page), else null. */
function findVisiblePhoneBackButton(): HTMLButtonElement | null {
  if (typeof document === "undefined") return null;
  const candidates = document.querySelectorAll<HTMLButtonElement>("button[data-phone-back], button.note-back");
  for (const btn of candidates) {
    if (btn.disabled) continue;
    const style = getComputedStyle(btn);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
    const rect = btn.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return btn;
  }
  return null;
}

function EtudexNavIcon({ fallback: Fallback }: { fallback: typeof PhoneCompanionIcon }) {
  return typeof Logo === "function" ? (
    <Logo className="size-[19px] shrink-0 text-current" />
  ) : (
    <Fallback active={false} className="size-[19px] shrink-0" />
  );
}

function DrawerChatRow({
  c,
  idx,
  active,
  running,
  onOpen,
  onHold,
}: {
  c: Conversation;
  idx: number;
  active: boolean;
  running: boolean;
  onOpen(): void;
  onHold(): void;
}) {
  const { handlers, held } = useLongPress(onHold, 420);
  return (
    <button
      type="button"
      data-drawer-chat={c.id}
      data-active={active ? "true" : undefined}
      data-running={running ? "true" : undefined}
      aria-current={active ? "page" : undefined}
      {...handlers}
      onClick={() => {
        if (!held()) {
          haptic("light");
          onOpen();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onHold();
      }}
      style={{ "--m-stagger": Math.min(idx, 10) } as React.CSSProperties}
      className={cn(
        "m-drawer-item flex min-h-[36px] w-full min-w-0 items-center gap-2.5 rounded-[var(--et-r-control)] px-3 text-left text-[14.5px] font-[480] leading-snug transition-colors active:opacity-65 select-none [-webkit-touch-callout:none]",
        active
          ? "bg-[color-mix(in_oklab,var(--foreground)_9%,transparent)] font-[580] text-foreground"
          : "text-[var(--phone-sub)] active:bg-foreground/[0.05] active:text-foreground",
      )}
    >
      {c.pinned ? (
        <PhonePinIcon className="size-[15px] shrink-0 text-muted-foreground" />
      ) : (
        <History className="size-[15px] shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
      )}
      <span className="min-w-0 flex-1 truncate">{c.title || t("shell.dock.newChat")}</span>
      {running ? (
        <Loader2
          data-drawer-chat-spinner
          aria-label={t("shell.phone.chatGenerating")}
          className="size-[15px] shrink-0 animate-spin text-foreground/80"
          strokeWidth={2.1}
        />
      ) : active ? (
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-foreground" />
      ) : null}
    </button>
  );
}

function drawerSyncState(acct: AccountStatus | null | undefined, info: SyncSeen | null | undefined) {
  if (info?.error || info?.media?.error) return { dot: "is-error", label: t("shell.sync.error") };
  if (acct === null || acct?.offline) return { dot: "is-muted", label: t("settings.agents.remote.offline") };
  if (info?.busy || info?.media?.active) return { dot: "is-syncing", label: t("sync.state.syncing") };
  if (acct === undefined) return { dot: "is-muted", label: t("decks.common.loading") };
  if (!acct.signedIn) return { dot: "is-muted", label: t("settings.profile.signInToSync") };
  if (!acct.me?.sync?.active || info?.configured === false) return { dot: "is-muted", label: t("shell.sync.off") };
  if (info === undefined) return { dot: "is-muted", label: t("decks.common.loading") };
  if (!info) return { dot: "is-muted", label: t("shell.sync.needsLook") };
  const problem = syncProblem(info);
  if (problem) return { dot: "is-muted", label: t(problem) };
  if (info.lastSync === null) return { dot: "is-muted", label: t("sync.state.notSyncedYet") };
  return { dot: "", label: t("sync.state.upToDate") };
}

export function PhoneDrawerHost({
  path,
  updateDot,
}: {
  path: string;
  updateDot: boolean;
  lead?: ProfileView;
  fun?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [drawerDragging, setDrawerDragging] = useState(false);
  const [backDrag, setBackDrag] = useState<{ y: number; ready: boolean } | null>(null);
  const [due, setDue] = useState<number | null>(null);
  const [decks, setDecks] = useState<DeckNode[]>([]);
  const [pinnedNotes, setPinnedNotes] = useState<NoteSummary[]>([]);
  const [acct, setAcct] = useState<AccountStatus | null | undefined>(() => peekAccountStatus() ?? undefined);
  const [syncInfo, setSyncInfo] = useState<SyncSeen | null>();
  const [chats, setChats] = useState<Conversation[] | null>(null);
  const [serverRunningIds, setServerRunningIds] = useState<string[]>([]);
  const [localRunningIds, setLocalRunningIds] = useState<string[]>(() => getLocalRunningConvs());
  const [activeConvId, setActiveConvId] = useState<string | null>(() => getActivePhoneConvId());
  const [searching, setSearching] = useState(false);
  const [searchTab, setSearchTab] = useState<SearchTab>("all");
  const [query, setQuery] = useState("");
  const [noteHits, setNoteHits] = useState<(NoteSummary & { snippet?: string })[] | null>(null);
  const [noteFailed, setNoteFailed] = useState(false);
  const [noteAttempt, setNoteAttempt] = useState(0);
  const [hiddenChats, setHiddenChats] = useState<ReadonlySet<string>>(new Set());
  const [heldChat, setHeldChat] = useState<Conversation | null>(null);
  const [quickBusy, setQuickBusy] = useState<"card" | "note" | null>(null);
  const [newCardOpen, setNewCardOpen] = useState(false);
  const [cardDecks, setCardDecks] = useState<string[]>([]);
  const [cardTypes, setCardTypes] = useState<TypeSummary[]>([]);
  const openedInSearchRef = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const backPillRef = useRef<HTMLDivElement>(null);
  const backProgressRef = useRef(0);
  const swipeTicked = useRef(false);
  const nativeApp = isNativeApp();
  const vp = usePhoneViewport(open && searching && !nativeApp);

  useEffect(() => {
    const h = (e: Event) => {
      const detail = (e as CustomEvent<PhoneDrawerDetail>).detail;
      if (typeof detail === "boolean") {
        if (detail) {
          openedInSearchRef.current = false;
          setSearching(false);
        }
        setOpen(detail);
        return;
      }
      if (detail && typeof detail === "object") {
        if (detail.open) {
          const wantSearch = detail.mode === "search";
          openedInSearchRef.current = wantSearch;
          setSearching(wantSearch);
          setOpen(true);
          if (wantSearch) {
            requestAnimationFrame(() => searchInput.current?.focus());
          }
        } else {
          setOpen(false);
        }
        return;
      }
      setOpen((cur) => !cur);
    };
    const onChatState = () => {
      setActiveConvId(getActivePhoneConvId());
      setLocalRunningIds(getLocalRunningConvs());
    };
    window.addEventListener(PHONE_DRAWER_EVENT, h);
    window.addEventListener(PHONE_CHAT_STATE_EVENT, onChatState);
    return () => {
      window.removeEventListener(PHONE_DRAWER_EVENT, h);
      window.removeEventListener(PHONE_CHAT_STATE_EVENT, onChatState);
    };
  }, []);

  // Sync html[data-phone-drawer] without per-frame root style invalidation.
  useEffect(() => {
    const html = document.documentElement;
    if (drawerDragging) {
      html.dataset.phoneDrawer = "dragging";
    } else if (open && !searching) {
      html.dataset.phoneDrawer = "open";
    } else if (open && searching) {
      html.dataset.phoneDrawer = "search";
    } else {
      delete html.dataset.phoneDrawer;
    }
    return () => {
      delete html.dataset.phoneDrawer;
    };
  }, [open, searching, drawerDragging]);

  // A hardware keyboard must not activate controls behind the full-screen drawer.
  useLayoutEffect(() => {
    if (!open) return;
    const shell = document.querySelector<HTMLElement>("[data-shell-root]");
    if (!shell || shell.inert) return;
    const trigger = document.activeElement;
    const route = location.href;
    shell.inert = true;
    return () => {
      shell.inert = false;
      if (route === location.href && trigger instanceof HTMLButtonElement && shell.contains(trigger)) trigger.focus({ preventScroll: true });
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open && !searching) {
      const drawer = drawerRef.current;
      const item = drawer?.querySelector<HTMLElement>('[aria-current="page"]') ?? drawer?.querySelector<HTMLElement>("[data-drawer-nav]");
      item?.focus({ preventScroll: true });
    }
  }, [open, searching]);

  // Close drawer on route change.
  useEffect(() => {
    setOpen(false);
    setDrawerDragging(false);
  }, [path]);

  // Interactive finger-tracking swipe (works from the bezel in native/TestFlight AND anywhere outside
  // horizontal scrollers/sliders/canvas in Safari/PWA so iOS Safari's 24px bezel hijack never gets in the way):
  // - On any nested screen with a visible Back button: swipe right to go back (iOS-style edge pill).
  // - On top-level screens: swipe right to open the sidebar drawer; swipe left anywhere to close it.
  // Touchmove updates are rAF-coalesced directly onto DOM refs (zero per-pixel React re-renders).
  useEffect(() => {
    let start: {
      x: number;
      y: number;
      t: number;
      edge: boolean;
      mode: "drawer-open" | "drawer-close" | "back";
      backBtn: HTMLButtonElement | null;
      locked: boolean | null;
      started: boolean;
      lastReady: boolean;
      pendingP: number;
      raf: number;
    } | null = null;
    const getDrawerW = () =>
      panelRef.current?.offsetWidth || Math.min(302, typeof window !== "undefined" ? Math.round(window.innerWidth * 0.8) : 302);
    const backSpan = 96;
    const studyScreen = path === "/study" || path === "/watch";
    const clearDrawerDragStyle = () => {
      const el = drawerRef.current;
      if (el) {
        el.style.transition = "";
        el.style.opacity = "";
        el.style.transform = "";
        el.style.backgroundColor = "";
      }
      const panel = panelRef.current;
      if (panel) {
        panel.style.transition = "";
        panel.style.transform = "";
      }
      const stage = document.querySelector<HTMLElement>(".m-stage");
      if (stage) {
        stage.style.transition = "";
        stage.style.transform = "";
      }
    };
    const down = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        if (start?.raf) cancelAnimationFrame(start.raf);
        start = null;
        return;
      }
      const t = e.touches[0];
      if (!t || document.querySelector("[role=dialog]")) return;
      if (open && !searching) {
        start = { x: t.clientX, y: t.clientY, t: performance.now(), edge: false, mode: "drawer-close", backBtn: null, locked: null, started: false, lastReady: false, pendingP: 1, raf: 0 };
        swipeTicked.current = false;
        return;
      }
      if (open) return;
      const edge = t.clientX < 32;
      if (!edge && (studyScreen || shouldIgnoreFullScreenSwipe(e.target))) return;
      const backBtn = findVisiblePhoneBackButton();
      start = {
        x: t.clientX,
        y: t.clientY,
        t: performance.now(),
        edge,
        mode: backBtn ? "back" : "drawer-open",
        backBtn,
        locked: null,
        started: false,
        lastReady: false,
        pendingP: 0,
        raf: 0,
      };
      swipeTicked.current = false;
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      const s = start;
      if (!s || !t) return;
      const dx = t.clientX - s.x;
      const dy = Math.abs(t.clientY - s.y);
      if (s.locked === null) {
        const minDelta = s.edge || s.mode === "drawer-close" ? 8 : 12;
        if (Math.abs(dx) < minDelta && dy < minDelta) return;
        const right = s.mode === "drawer-open" || s.mode === "back";
        const ratio = s.edge || s.mode === "drawer-close" ? 1.15 : 1.45;
        s.locked = Math.abs(dx) > dy * ratio && (right ? dx > 0 : dx < 0);
        if (!s.locked) {
          start = null;
          return;
        }
      }
      if (s.mode === "back") {
        const p = Math.min(1, Math.max(0, dx / backSpan));
        const ready = dx >= 72;
        if (ready && !swipeTicked.current) {
          swipeTicked.current = true;
          haptic("selection");
        } else if (!ready && swipeTicked.current) {
          swipeTicked.current = false;
        }
        backProgressRef.current = p;
        s.pendingP = p;
        if (!s.started || ready !== s.lastReady) {
          s.started = true;
          s.lastReady = ready;
          setBackDrag({ y: s.y, ready });
        }
        if (!s.raf) {
          s.raf = requestAnimationFrame(() => {
            s.raf = 0;
            if (start !== s) return;
            const pill = backPillRef.current;
            if (!pill) return;
            const curP = s.pendingP;
            pill.style.transform = `translate3d(${Math.round(-20 + curP * 34)}px, 0, 0) scale(${(0.84 + curP * 0.2).toFixed(3)})`;
            pill.style.opacity = String(Math.min(1, curP * 1.45));
          });
        }
        return;
      }
      const drawerW = getDrawerW();
      const p =
        s.mode === "drawer-open"
          ? Math.min(1, Math.max(0, dx / drawerW))
          : Math.min(1, Math.max(0, 1 + dx / drawerW));
      const crossed = s.mode === "drawer-open" ? p > 0.28 : p < 0.72;
      if (crossed && !swipeTicked.current) {
        swipeTicked.current = true;
        haptic("selection");
      } else if (!crossed && swipeTicked.current) {
        swipeTicked.current = false;
      }
      s.pendingP = p;
      if (!s.started) {
        s.started = true;
        document.documentElement.dataset.phoneDrawer = "dragging";
        setDrawerDragging(true);
      }
      if (!s.raf) {
        s.raf = requestAnimationFrame(() => {
          s.raf = 0;
          if (start !== s) return;
          const el = drawerRef.current;
          if (!el) return;
          const curP = s.pendingP;
          const w = getDrawerW();
          const shift = Math.round(curP * w);
          el.style.transition = "none";
          el.style.opacity = "1";
          const maxAlpha = document.documentElement.classList.contains("dark") ? 0.22 : 0.055;
          el.style.backgroundColor = `rgba(0, 0, 0, ${(curP * maxAlpha).toFixed(3)})`;
          const panel = panelRef.current;
          if (panel) {
            panel.style.transition = "none";
            panel.style.transform = `translate3d(${shift - w}px, 0, 0)`;
          }
          const stage = document.querySelector<HTMLElement>(".m-stage");
          if (stage) {
            stage.style.transition = "none";
            stage.style.transform = `translate3d(${shift}px, 0, 0)`;
          }
        });
      }
    };
    const end = (e: TouchEvent) => {
      const s = start;
      const t = e.changedTouches[0];
      if (s?.raf) cancelAnimationFrame(s.raf);
      if (!s || !t) {
        clearDrawerDragStyle();
        start = null;
        setDrawerDragging(false);
        setBackDrag(null);
        return;
      }
      if (s.locked) {
        const dx = t.clientX - s.x;
        const dt = performance.now() - s.t;
        if (s.mode === "back") {
          clearDrawerDragStyle();
          const shouldBack = dx >= 72 || (dx >= 44 && dt < 240);
          const btn = s.backBtn;
          setBackDrag(null);
          if (shouldBack && btn && btn.isConnected) {
            haptic("soft");
            setPhoneNavDir("pop");
            btn.click();
          }
          start = null;
          swipeTicked.current = false;
          return;
        }
        const drawerW = getDrawerW();
        const nextOpen =
          s.mode === "drawer-open"
            ? dx > drawerW * 0.28 || (dx > 44 && dt < 240)
            : dx > -drawerW * 0.28 && !(dx < -44 && dt < 240);
        // Re-enable CSS transitions before clearing inline transform so panel & page ease smoothly from finger position.
        const el = drawerRef.current;
        const panel = panelRef.current;
        const stage = document.querySelector<HTMLElement>(".m-stage");
        if (el) el.style.transition = "";
        if (panel) panel.style.transition = "";
        if (stage) stage.style.transition = "";
        if (stage) void stage.offsetWidth;
        if (nextOpen) {
          document.documentElement.dataset.phoneDrawer = "open";
        } else {
          delete document.documentElement.dataset.phoneDrawer;
        }
        clearDrawerDragStyle();
        if (nextOpen !== open) haptic("soft");
        setOpen(nextOpen);
      } else {
        clearDrawerDragStyle();
      }
      start = null;
      swipeTicked.current = false;
      setDrawerDragging(false);
      setBackDrag(null);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end, { passive: true });
    window.addEventListener("touchcancel", end, { passive: true });
    return () => {
      if (start?.raf) cancelAnimationFrame(start.raf);
      clearDrawerDragStyle();
      window.removeEventListener("touchstart", down);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, [open, searching, path]);

  // Load chats and due count whenever the drawer opens; keep fresh on sync/chat-state events without idle polling.
  // Defer background fetches slightly past the opening frames so the drawer reveal stays 60/120fps.
  useEffect(() => {
    if (!open) {
      setSearching(false);
      setSearchTab("all");
      setQuery("");
      setNoteHits(null);
      return;
    }
    let live = true;
    const nextActive = getActivePhoneConvId();
    setActiveConvId((cur) => (cur === nextActive ? cur : nextActive));
    const nextRunning = getLocalRunningConvs();
    setLocalRunningIds((cur) =>
      cur.length === nextRunning.length && cur.every((id, i) => id === nextRunning[i]) ? cur : nextRunning,
    );
    const loadChats = () => {
      const askedAt = Date.now();
      void agentApi.list().then(
        (r) => {
          if (!live) return;
          setChats([...r.conversations].sort((a, b) => b.updated.localeCompare(a.updated)));
          const running = Array.isArray(r.running) ? r.running : [];
          setServerRunningIds(running);
          settleLocalRunningConvs(running, askedAt);
        },
        () => live && setChats((prev) => prev ?? []),
      );
    };
    let accountRevision = 0;
    let syncRevision = 0;
    const loadSync = (fresh = false) => {
      const accountRead = ++accountRevision;
      const syncRead = ++syncRevision;
      void account.status({ fresh }).then(
        (st) => live && accountRead === accountRevision && setAcct(st),
        () => live && accountRead === accountRevision && setAcct(null),
      );
      void syncStatus(fresh).then((st) => {
        if (live && syncRead === syncRevision) setSyncInfo(st);
      });
    };
    const loadPinned = () =>
      void api.pinnedNotes().then(
        (list) => live && setPinnedNotes(list.filter((n) => n.pinned && n.kind !== "folder")),
        () => {},
      );
    const onRemoteAgent = () => {
      if (remoteAgentNow().status === "checking") return;
      loadChats();
    };
    const onAccountChange = () => loadSync(true);
    const onSyncStatus = (e: Event) => {
      const detail = (e as CustomEvent<SyncSeen>).detail;
      if (detail) {
        syncRevision++;
        setSyncInfo(detail);
      }
    };
    const onSyncReceived = () => {
      loadChats();
      loadPinned();
      loadSync(false);
    };
    const fetchTimer = window.setTimeout(() => {
      if (!live) return;
      void api.decks().then(
        (all) => {
          if (!live) return;
          const active = all.filter((d) => !d.archived);
          setDecks(active);
          const names = new Set(active.map((d) => d.name));
          setDue(active.filter((d) => !names.has(d.name.split("::").slice(0, -1).join("::"))).reduce((a, d) => a + work(d), 0));
        },
        () => {},
      );
      loadChats();
      loadPinned();
      loadSync(false);
    }, 80);
    window.addEventListener(SYNC_RECEIVED_EVENT, onSyncReceived);
    window.addEventListener(PHONE_CHAT_STATE_EVENT, loadChats);
    window.addEventListener(REMOTE_AGENT_EVENT, onRemoteAgent);
    window.addEventListener(ACCOUNT_EVENT, onAccountChange);
    window.addEventListener(STATUS_EVENT, onSyncStatus);
    window.addEventListener(STATUS_REFRESH_EVENT, onSyncStatus);
    return () => {
      live = false;
      window.clearTimeout(fetchTimer);
      window.removeEventListener(SYNC_RECEIVED_EVENT, onSyncReceived);
      window.removeEventListener(PHONE_CHAT_STATE_EVENT, loadChats);
      window.removeEventListener(REMOTE_AGENT_EVENT, onRemoteAgent);
      window.removeEventListener(ACCOUNT_EVENT, onAccountChange);
      window.removeEventListener(STATUS_EVENT, onSyncStatus);
      window.removeEventListener(STATUS_REFRESH_EVENT, onSyncStatus);
    };
  }, [open]);

  // Only poll while the drawer is open AND at least one chat is actively running.
  const hasRunningChats = serverRunningIds.length > 0 || localRunningIds.length > 0;
  useEffect(() => {
    if (!open || !hasRunningChats) return;
    let live = true;
    const poll = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      const askedAt = Date.now();
      void agentApi.list().then(
        (r) => {
          if (!live) return;
          setChats([...r.conversations].sort((a, b) => b.updated.localeCompare(a.updated)));
          const running = Array.isArray(r.running) ? r.running : [];
          setServerRunningIds(running);
          settleLocalRunningConvs(running, askedAt);
        },
        () => {},
      );
    }, 2500);
    return () => {
      live = false;
      window.clearInterval(poll);
    };
  }, [open, hasRunningChats]);

  // Escape closes search first (or the whole drawer if opened directly in search mode), then the drawer.
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (searching && !openedInSearchRef.current) {
          setSearching(false);
          setQuery("");
        } else {
          setOpen(false);
        }
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, searching]);

  // Live Notebook page search when searching in the full-screen drawer search view.
  const q = query.trim();
  useEffect(() => {
    if (!searching || !q) {
      setNoteHits(null);
      return;
    }
    let live = true;
    setNoteHits(null);
    setNoteFailed(false);
    const timer = window.setTimeout(() => {
      void api.searchNotes(q, 20).then(
        (res) => live && setNoteHits(res),
        () => {
          if (!live) return;
          setNoteHits([]);
          setNoteFailed(true);
        },
      );
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [searching, q, noteAttempt]);

  const sortedChats = useMemo(() => {
    if (!chats) return [];
    return chats.filter((c) => !hiddenChats.has(c.id)).sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated.localeCompare(a.updated));
  }, [chats, hiddenChats]);

  const chatHits = useMemo(() => {
    if (!q) return sortedChats.slice(0, 12);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return sortedChats.filter((c) => words.every((w) => (c.title || t("shell.dock.newChat")).toLowerCase().includes(w))).slice(0, 20);
  }, [sortedChats, q]);

  const deckHits = useMemo(() => {
    if (!q) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return decks.filter((d) => words.every((w) => d.name.toLowerCase().includes(w))).slice(0, 15);
  }, [decks, q]);

  const toolHits = useMemo(() => {
    if (!q) return searchTab === "tools" ? HUB_ITEMS : [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return HUB_ITEMS.filter((item) => {
      const hay = `${t(item.labelKey)} ${t(item.subKey)} ${item.keywords}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [q, searchTab]);

  // Deletion waits for the toast, so Undo is instant. Leaving the app commits it right away.
  const deleteChat = (id: string) => {
    const show = (hidden: boolean) =>
      setHiddenChats((prev) => {
        const next = new Set(prev);
        if (hidden) next.add(id);
        else next.delete(id);
        return next;
      });
    let settled = false;
    const settle = () => {
      if (settled) return false;
      settled = true;
      document.removeEventListener("visibilitychange", onHide);
      return true;
    };
    const commit = () => {
      if (!settle()) return;
      void agentApi.remove(id).then(
        () => setChats((list) => (list ? list.filter((x) => x.id !== id) : list)),
        (e) => {
          show(false);
          toast.error(t("shell.phone.chatDeleteFailed"), { description: (e as Error).message });
        },
      );
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") commit();
    };
    document.addEventListener("visibilitychange", onHide);
    show(true);
    toast(t("shell.phone.chatDeleted"), {
      icon: <History className="size-[15px] text-[var(--phone-sub)]" strokeWidth={1.75} />,
      action: { label: t("decks.common.undo"), onClick: () => { if (settle()) show(false); } },
      onAutoClose: commit,
      onDismiss: commit,
    });
  };

  const heldActions: SheetAction[][] = heldChat
    ? [
        [
          {
            label: t(heldChat.pinned ? "shell.phone.unpinChat" : "shell.phone.pinChat"),
            icon: heldChat.pinned ? PinOff : Pin,
            onClick: () => {
              const target = heldChat;
              void agentApi.pin(target.id, !target.pinned).then(
                (updated) => setChats((list) => (list ? list.map((x) => (x.id === updated.id ? updated : x)) : list)),
                (e) => toast.error(t("shell.phone.chatUpdateFailed"), { description: (e as Error).message }),
              );
            },
          },
        ],
        [
          {
            label: t("agent.session.deleteChat"),
            icon: Trash2,
            tone: "danger",
            onClick: () => deleteChat(heldChat.id),
          },
        ],
      ]
    : [];

  const go = (to: string, fromHub?: string) => {
    haptic("light");
    if (fromHub) {
      markOpenedFromHub(fromHub);
      setPhoneNavDir("push");
    } else {
      clearOpenedFromMore();
    }
    setOpen(false);
    navigate(to);
  };

  const openNotebook = () => {
    haptic("light");
    clearOpenedFromMore();
    setOpen(false);
    if (path === "/notes") {
      navigate("/notes");
      return;
    }
    const saved = sessionStorage.getItem(LAST_NOTES_KEY);
    navigate(saved && saved.startsWith("/notes") ? saved : "/notes");
  };

  const openConversation = (id: string | null, fresh = false) => {
    haptic(fresh ? "medium" : "light");
    clearOpenedFromMore();
    setOpen(false);
    openPhoneChat(id, { fresh });
    if (path !== "/ask") navigate("/ask");
  };

  const quickCreateCard = async () => {
    if (quickBusy) return;
    haptic("light");
    setQuickBusy("card");
    try {
      const [allDecks, types] = await Promise.all([api.decks(), api.types()]);
      setCardDecks(allDecks.filter((d) => !d.archived).map((d) => d.name));
      setCardTypes(types);
      setOpen(false);
      setNewCardOpen(true);
    } catch (e) {
      toast.error(t("shell.phone.cardEditorFailed"), { description: (e as Error).message });
    } finally {
      setQuickBusy(null);
    }
  };

  const quickCreateNote = async () => {
    if (quickBusy) return;
    haptic("light");
    setQuickBusy("note");
    try {
      const note = await api.createNote({ title: "" });
      announceDataChange();
      clearOpenedFromMore();
      setOpen(false);
      setPhoneNavDir("push");
      navigate(`/notes?id=${encodeURIComponent(note.id)}`);
    } catch (e) {
      toast.error(t("shell.phone.pageCreateFailed"), { description: (e as Error).message });
    } finally {
      setQuickBusy(null);
    }
  };

  const homeOn = path === "/start";
  const flashcardsOn = path === "/" || path === "/decks" || path === "/deck" || path === "/home" || path === "/browse" || path === "/stats";
  const coursesOn = path === "/courses" || path === "/course";
  const notebookOn = path === "/notes";
  const agendaOn = path === "/agenda" || path === "/calendar";
  const agentOn = path === "/ask" || path === "/agents";
  const gamesOn = path === "/games" || path.startsWith("/games/");
  const marketOn = path === "/market";

  const navItems = [
    { id: "home", label: t("shell.nav.home"), active: homeOn, badge: null, dot: false, icon: <PhoneHomeIcon active={false} className="size-[19px] shrink-0" />, onClick: () => go("/start") },
    { id: "flashcards", label: t("shell.nav.library"), active: flashcardsOn, badge: due ? (due > 999 ? "999+" : String(due)) : null, dot: false, icon: <PhoneFlashcardsIcon active={false} className="size-[19px] shrink-0" />, onClick: () => go("/") },
    { id: "courses", label: t("shell.nav.courses"), active: coursesOn, badge: null, dot: false, icon: <HubTabIcon id="courses" className="size-[19px] shrink-0" />, onClick: () => go("/courses") },
    { id: "notebook", label: t("notes.notebook"), active: notebookOn, badge: null, dot: false, icon: <PhoneNotebookIcon active={false} className="size-[19px] shrink-0" />, onClick: openNotebook },
    { id: "agenda", label: t("shell.nav.agenda"), active: agendaOn, badge: null, dot: false, icon: <PhoneAgendaIcon />, onClick: () => go("/calendar") },
    { id: "agent", label: t("shell.nav.agents"), active: agentOn, badge: null, dot: false, icon: <EtudexNavIcon fallback={PhoneCompanionIcon} />, onClick: () => go("/ask") },
    { id: "games", label: t("shell.nav.games"), active: gamesOn, badge: null, dot: false, icon: <HubTabIcon id="games" className="size-[19px] shrink-0" />, onClick: () => go("/games") },
    { id: "market", label: t("shell.nav.market"), active: marketOn, badge: null, dot: false, icon: <PhoneMarketIcon />, onClick: () => go("/market") },
  ];
  const primaryNavItems = navItems;
  const sync = drawerSyncState(acct, syncInfo);

  const drawerStyle: React.CSSProperties = {
    ...(isAndroidApp() && searching && { backgroundColor: "var(--background)", backdropFilter: "none", WebkitBackdropFilter: "none" }),
    ...(!drawerDragging && searching && vp.keyboardOpen && { top: vp.top, height: vp.height }),
  };

  const runningSet = useMemo(() => new Set([...serverRunningIds, ...localRunningIds]), [serverRunningIds, localRunningIds]);
  const showChats = searchTab === "all" || searchTab === "chats";
  const showPages = searchTab === "all" || searchTab === "pages";
  const showDecks = searchTab === "all" || searchTab === "decks";
  const showTools = searchTab === "all" || searchTab === "tools";
  const searchLoading = !!q && showPages && noteHits === null;
  const pagesFailed = !!q && showPages && noteFailed;
  const hasAnySearchHit =
    (showChats && chatHits.length > 0) ||
    (showPages && (noteHits?.length ?? 0) > 0) ||
    (showDecks && deckHits.length > 0) ||
    (showTools && toolHits.length > 0);

  return (
    <>
    {backDrag && (
      <div
        ref={backPillRef}
        aria-hidden="true"
        data-phone-edge-back
        style={{
          top: Math.max(88, Math.min(typeof window !== "undefined" ? window.innerHeight - 108 : 500, backDrag.y - 22)),
          transform: `translate3d(${Math.round(-20 + backProgressRef.current * 34)}px, 0, 0) scale(${(0.84 + backProgressRef.current * 0.2).toFixed(3)})`,
          opacity: Math.min(1, backProgressRef.current * 1.45),
        }}
        className={cn(
          "pointer-events-none fixed left-0 z-[70] grid size-11 place-items-center rounded-full transition-colors duration-150 desktop:hidden",
          backDrag.ready
            ? "bg-primary text-primary-foreground shadow-[0_8px_24px_rgb(0_0_0/0.35)]"
            : "m-glass-btn text-foreground",
        )}
      >
        <ChevronLeft className="size-[22px]" strokeWidth={2.3} />
      </div>
    )}
    <nav
      ref={drawerRef}
      aria-label={t("shell.phone.navAria")}
      aria-hidden={!open && !drawerDragging}
      inert={!open && !drawerDragging}
      data-phone-drawer
      data-phone-drawer-mode={searching ? "search" : "nav"}
      className={cn("m-drawer desktop:hidden", open && "is-open")}
      style={drawerStyle}
      onClick={(e) => {
        if (e.target === e.currentTarget && !searching) {
          haptic("soft");
          setOpen(false);
        }
      }}
    >
      {searching ? (
        /* Full-screen bottom-anchored Search overlay: top filter pills, live skeleton/results, bottom search field and close button */
        <div className="relative z-10 flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-x-hidden pt-[calc(0.9rem+env(safe-area-inset-top))]">
          {/* Filter chips */}
          <div className="flex w-full max-w-full shrink-0 items-center gap-2 overflow-x-auto px-5 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {SEARCH_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                className="m-search-tab"
                aria-pressed={searchTab === tab.id}
                onClick={(e) => {
                  haptic("selection");
                  setSearchTab(tab.id);
                  e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
                }}
              >
                {t(tab.label)}
              </button>
            ))}
          </div>

          {/* Search results or empty prompt */}
          <div className="m-search-results min-h-0 w-full min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-x-none px-5 pb-4">
            {!q && searchTab !== "tools" ? (
              <div className="m-search-prompt">
                <Search className="size-7" strokeWidth={1.75} aria-hidden="true" />
                <p>{t("shell.phone.searchPrompt")}</p>
              </div>
            ) : searchLoading && !hasAnySearchHit ? (
              <div role="status" aria-label={t("decks.common.loading")}>
                {[172, 146, 188, 134, 162].map((w) => (
                  <div key={w} className="m-search-row">
                    <span className="m-shimmer size-10 shrink-0 rounded-[12px]" />
                    <span className="flex flex-1 flex-col gap-2">
                      <span className="m-shimmer h-[15px] rounded-[5px]" style={{ width: w }} />
                      <span className="m-shimmer h-3 rounded-[4px]" style={{ width: Math.round(w * 0.62) }} />
                    </span>
                  </div>
                ))}
              </div>
            ) : !hasAnySearchHit && !pagesFailed ? (
              <div className="m-search-prompt" role="status">
                <p>{t("shell.phone.searchEmpty", { query: q })}</p>
              </div>
            ) : (
              <>
                {showChats && chatHits.length > 0 && (
                  <SearchGroup id="chats">
                    {chatHits.map((c) => (
                      <SearchRow
                        key={c.id}
                        icon={runningSet.has(c.id) ? <Loader2 className="animate-spin" strokeWidth={2} /> : <History strokeWidth={1.75} />}
                        title={c.title || t("shell.dock.newChat")}
                        q={q}
                        active={agentOn && activeConvId === c.id}
                        onClick={() => openConversation(c.id)}
                      />
                    ))}
                  </SearchGroup>
                )}
                {showPages && (pagesFailed || (noteHits?.length ?? 0) > 0) && (
                  <SearchGroup id="pages">
                    {pagesFailed && (
                      <div className="flex min-h-14 items-center justify-between gap-3 text-[14px] text-muted-foreground" role="alert">
                        <span>{t("shell.phone.searchFailed")}</span>
                        <button type="button" className="min-h-11 shrink-0 font-semibold text-foreground" onClick={() => setNoteAttempt((n) => n + 1)}>
                          {t("home.error.tryAgain")}
                        </button>
                      </div>
                    )}
                    {(noteHits ?? []).map((n) => (
                      <SearchRow
                        key={n.id}
                        icon={<PhoneNotebookIcon />}
                        title={n.title || t("notes.untitled.page")}
                        sub={n.snippet}
                        q={q}
                        onClick={() => go(`/notes?id=${encodeURIComponent(n.id)}`)}
                      />
                    ))}
                  </SearchGroup>
                )}
                {showDecks && deckHits.length > 0 && (
                  <SearchGroup id="decks">
                    {deckHits.map((d) => (
                      <SearchRow
                        key={d.id}
                        icon={<PhoneFlashcardsIcon />}
                        title={leafOf(d.name)}
                        sub={d.name.split("::").slice(0, -1).join(" · ")}
                        q={q}
                        onClick={() => go(`/deck?name=${encodeURIComponent(d.name)}`)}
                      />
                    ))}
                  </SearchGroup>
                )}
                {showTools && toolHits.length > 0 && (
                  <SearchGroup id="tools">
                    {toolHits.map((tool) => (
                      <SearchRow
                        key={tool.id}
                        icon={<HubTabIcon id={tool.id} />}
                        title={t(tool.labelKey)}
                        q={q}
                        onClick={() => go(tool.to, path === "/more" ? "/more" : "/start")}
                      />
                    ))}
                  </SearchGroup>
                )}
              </>
            )}
          </div>

          {/* Bottom floating Search field + circular glass close X button */}
          <div
            data-drawer-search-bar
            data-above-keyboard
            className={cn("flex shrink-0 items-center gap-2.5 px-4 pt-2", !nativeApp && vp.keyboardOpen ? "pb-2.5" : "pb-[max(1rem,env(safe-area-inset-bottom))]")}
          >
            <div className="flex h-[48px] min-w-0 flex-1 items-center gap-2.5 rounded-[var(--et-r-pill)] border-0 bg-[var(--muted)] pr-2.5 pl-4">
              <Search className="size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.9} />
              <input
                ref={searchInput}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("shell.phone.searchAria")}
                aria-label={t("shell.phone.searchPrompt")}
                enterKeyHint="search"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-[var(--et-r-pill)] border-0 bg-transparent text-[16px] text-foreground outline-none placeholder:text-muted-foreground"
              />
              {query && (
                <button
                  type="button"
                  aria-label={t("editor.common.clearSearch")}
                  onClick={() => {
                    haptic("light");
                    setQuery("");
                    searchInput.current?.focus();
                  }}
                  className="-mr-1 grid size-9 shrink-0 place-items-center rounded-full text-foreground active:opacity-70"
                >
                  <X className="size-4" strokeWidth={1.75} />
                </button>
              )}
            </div>
            <button
              type="button"
              aria-label={t("shell.phone.closeSearchAria")}
              onClick={() => {
                haptic("light");
                setQuery("");
                if (openedInSearchRef.current) {
                  setOpen(false);
                } else {
                  setSearching(false);
                }
              }}
              className="inline-flex size-[48px] shrink-0 items-center justify-center rounded-[var(--et-r-pill)] border-0 bg-[var(--muted)] text-foreground transition-transform active:scale-95"
            >
              <X className="size-[20px]" strokeWidth={2} />
            </button>
          </div>
        </div>
      ) : (
        <div ref={panelRef} className="m-drawer-panel" onClick={(e) => e.stopPropagation()}>
          {/* Drawer search */}
          <button
            type="button"
            className="m-drawer-search-pill"
            aria-label={t("shell.phone.searchPlaceholder")}
            data-phone-drawer-search
            onClick={() => {
              haptic("light");
              setSearching(true);
              requestAnimationFrame(() => searchInput.current?.focus());
            }}
          >
            <Search className="size-[16px] shrink-0" strokeWidth={1.9} aria-hidden="true" />
            <span className="truncate">{t("shell.phone.searchPlaceholder")}</span>
          </button>

          <div className="m-drawer-scroll">
            {/* Primary 6 destinations: Today, Decks, Notebook, Agenda, Etudex, Market */}
            <div className="m-drawer-nav-group">
              {primaryNavItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-drawer-nav={item.id}
                  aria-current={item.active ? "page" : undefined}
                  onClick={item.onClick}
                  className={cn("m-drawer-navrow", item.active && "is-on")}
                >
                  {item.icon}
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.badge && <span className="m-drawer-badge">{item.badge}</span>}
                  {item.dot && (
                    <span data-update-dot aria-label={t("shell.update.availableAria")} className="size-2 rounded-full bg-primary" />
                  )}
                </button>
              ))}
            </div>

            {/* Pinned notes (when any notes are pinned) */}
            {pinnedNotes.length > 0 && (
              <>
                <div className="m-drawer-sep" aria-hidden="true" />
                <div className="m-drawer-label">
                  <span>{t("shell.phone.pinned")}</span>
                </div>
                <div className="flex flex-col gap-0.5">
                  {pinnedNotes.slice(0, 6).map((note) => (
                    <button
                      key={note.id}
                      type="button"
                      className="m-drawer-pinrow"
                      onClick={() => go(`/notes?id=${encodeURIComponent(note.id)}`)}
                    >
                      <PhonePinIcon className="shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{note.title.trim() || t("notes.untitled.page")}</span>
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Borderless tonal Quick Create tiles */}
            <div className="m-drawer-sep" aria-hidden="true" />
            <div className="m-drawer-label">
              <span>{t("shell.phone.quickCreate")}</span>
            </div>
            <div className="m-drawer-quick" data-phone-drawer-quick>
              <button
                type="button"
                className="m-drawer-quick-tile"
                disabled={quickBusy !== null}
                aria-busy={quickBusy === "card"}
                onClick={() => void quickCreateCard()}
              >
                {quickBusy === "card" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PhoneCardGlyph />}
                <span>{t("home.actions.card")}</span>
              </button>
              <button
                type="button"
                className="m-drawer-quick-tile"
                disabled={quickBusy !== null}
                aria-busy={quickBusy === "note"}
                onClick={() => void quickCreateNote()}
              >
                {quickBusy === "note" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <PhonePenIcon />}
                <span>{t("home.actions.note")}</span>
              </button>
              <button
                type="button"
                className="m-drawer-quick-tile"
                disabled={quickBusy !== null}
                onClick={() => go("/calendar", "/start")}
              >
                <PhoneAgendaIcon />
                <span>{t("shell.nav.agenda")}</span>
              </button>
            </div>

            {/* Recent Etudex chats */}
            <div className="m-drawer-sep" aria-hidden="true" />
            <div className="m-drawer-label">
              <span>{t("agent.chats")}</span>
              <button
                type="button"
                data-phone-drawer-new
                onClick={() => openConversation(null, true)}
                className="inline-flex items-center gap-1 min-h-6 text-[12px] font-[540] text-[var(--phone-sub)] active:opacity-70"
              >
                <Plus className="size-3.5" strokeWidth={2.1} aria-hidden="true" />
                <span>{t("shell.phone.newChatShort")}</span>
              </button>
            </div>
            {chats === null ? (
              <div className="flex flex-col gap-0.5 pt-0.5" aria-hidden="true">
                {[152, 118, 164].map((w, i) => (
                  <div key={i} className="flex h-10 items-center gap-2.5 px-3">
                    <span className="m-shimmer size-4 shrink-0 rounded-[4px]" />
                    <span className="m-shimmer h-[14px] rounded-[5px]" style={{ width: `${w}px` }} />
                  </div>
                ))}
              </div>
            ) : sortedChats.length === 0 ? (
              <p className="px-3 py-1.5 text-[13.5px] text-muted-foreground">{t("agent.sidebar.empty")}</p>
            ) : (
              <div className="flex flex-col gap-0.5">
                {sortedChats.slice(0, 30).map((c, idx) => (
                  <DrawerChatRow
                    key={c.id}
                    c={c}
                    idx={idx + navItems.length}
                    active={agentOn && activeConvId === c.id}
                    running={runningSet.has(c.id)}
                    onOpen={() => openConversation(c.id)}
                    onHold={() => setHeldChat(c)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Hairline footer: Cloud Sync status pill on left + frameless symmetric Settings gear on right */}
          <div className="m-drawer-foot">
            <button
              type="button"
              className="m-drawer-sync-pill"
              onClick={() => go("/settings#account")}
            >
              <span
                className={cn("m-drawer-sync-dot", sync.dot)}
                aria-hidden="true"
              />
              <span className="m-drawer-sync-text">
                <strong>{t("shell.phone.cloudSync")}</strong>
                <small aria-live="polite">{sync.label}</small>
              </span>
            </button>
            <button
              type="button"
              aria-label={t("shell.nav.settings")}
              data-tab-you
              onClick={() => go("/settings")}
              className="m-drawer-foot-icon"
            >
              <Settings className="size-[19px]" strokeWidth={1.85} />
              {!nativeApp && updateDot && (
                <span
                  data-update-dot
                  aria-label={t("shell.update.availableAria")}
                  className="absolute top-2.5 right-2.5 size-2 rounded-full bg-primary"
                />
              )}
            </button>
          </div>
        </div>
      )}
      <ActionSheet
        open={!!heldChat}
        onClose={() => setHeldChat(null)}
        title={heldChat?.title || t("shell.dock.newChat")}
        groups={heldActions}
      />
    </nav>
    {newCardOpen && (
      <Suspense fallback={null}>
        <LazyNewCard
          open={newCardOpen}
          onOpenChange={setNewCardOpen}
          decks={cardDecks}
          types={cardTypes}
          defaultDeck={cardDecks[0]}
          onCreated={() => {
            announceDataChange();
          }}
        />
      </Suspense>
    )}
    <PhoneAskPopupHost path={path} />
    </>
  );
}
