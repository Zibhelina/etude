// "Ask Etude": the assistant's launcher and side panel. The panel pushes the page on desktop and is a full-screen sheet on phones.
import { Fragment, lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { api, type TypeSummary } from "@/lib/api";
import { createPortal } from "react-dom";
import { ControlPicker, ContextRing, folderBase, FolderPicker, PermissionPicker, PILL, useLocalProgress, type SessionFacts } from "@/components/agent-controls";
import { VoiceDictationDialog } from "@/components/voice-dictation-dialog";
import {
  getSavedLocalSttUrl,
  getSavedSttModel,
  RECOMMENDED_STT_IDS,
  saveSttModel,
  startVoiceRecording,
  sttProviderId,
  transcribeAudio,
  type ActiveRecording,
} from "@/lib/voice-dictation";
import { localizedModelControl } from "@/lib/agent-control-labels";
import { ArrowUp, ChevronLeft, ChevronsRight, CornerDownRight, CornerUpRight, Loader2, Maximize2, Mic, Minimize2, Plus, Square, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { RichContext } from "@/components/agent-rich";
import { Markdown } from "@/components/markdown";
import { extractRangeText, formatQuotedMessage, rangeHasKatex } from "@/lib/selection-text";
import { Logo } from "@/components/logo";
import { agentApi, agentKeptSession, btwQuestion, permissionStore, useAgentReadiness, type AgentEvent, type AssistantContent, type Attachment, type BackgroundTask, type ChatControls, type ContextUse, type Conversation, type Message, type ModelGroup, type ToolItem, type UserContent } from "@/lib/agent";
import { appPath, navigate } from "@/lib/router";
import { isWorkbenchPath } from "@/lib/workbench-nav";
import { holdReload } from "@/lib/live-reload";
import { notifyEtudeAiQuotaExhausted } from "@/lib/ai-quota-toast";
import { inAskPanel, tabShortcut } from "@/lib/tab-keys";
import { refreshTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { EXIT_MS, prefersReducedMotion, usePresence, useRetainedValue, type PresenceProps } from "@/lib/motion-presence";
import { startDragResize } from "@/lib/drag-resize";
import { isShellMoving, onShellMotion, pulseShellMotion } from "@/lib/shell-motion";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { isNativeApp } from "@/lib/platform";
import { useNarrow, usePhone } from "@/lib/device";
import { track, trackEvent } from "@/lib/telemetry";
import { useFunMode } from "@/lib/fun";
import { MINIMI_PROFILE_ID, profileFrom, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { AgentAvatar, AgentSwitcher, openAgentSettings } from "@/components/agent-avatar";
import { currentView, look } from "@/lib/screen";
import { LaunchpadAgents } from "@/components/local-agents";
import { asksAiConsent, consentProvider, useAiConsent } from "@/components/ai-consent";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { PointMenu } from "@/components/point-menu";
import { ChatSidebar } from "@/components/chat-sidebar";
import { SidebarIcon } from "@/components/sidebar-icon";
import { QueryRail } from "@/components/agent/query-rail";
import { buildQueryRailEntries } from "@/components/agent/query-rail-model";
import { type ComposerSpellFieldHandle, type SpellAcceptFlash } from "@/components/agent/spell-suggest";
import { ComposerEditor, type ComposerEditorHandle } from "@/components/agent/composer-editor";
import { applyComposerCorrection } from "@/lib/composer-spellcheck";
import { useComposerSpellcheck } from "@/lib/spell-client";
import { useSpellPrefs } from "@/lib/spell-prefs";
import { SHOW_CHATS_EVENT } from "@/lib/sidebar-slot";
import { announceChat, CHAT_CHANGED_EVENT, CHAT_REQUEST_EVENT, takeChatRequest, type ChatChange, dock, dockNode, etudexSide, registerPanel, useDock, type DockedChat } from "@/lib/agent-dock";
import {
  announceDataChange,
  ASK_EVENT,
  ASK_PREFILL_EVENT,
  chatToPanel,
  clearAsked,
  clearAskedPrefill,
  peekAsked,
  peekAskedPrefill,
  TAB_PREFILL_EVENT,
  takeAsked,
  takeAskedPrefill,
} from "@/lib/agent-events";
import { t, useI18n } from "@/lib/i18n";
import {
  askName,
  CONV_KEY,
  MAX_TABS,
  openAiSettings,
  pageLabel,
  panelWidth,
  refreshPage,
  savedTabs,
  tabKey,
  TABS_KEY,
  WITH_KEY,
  type Live,
  type PanelTab,
  type TabMeta,
} from "./agent/helpers";
import {
  AttachmentChip,
  BackgroundTasksBar,
  EmptyState,
  LiveView,
  MessageView,
  ModelPicker,
  PlanBar,
  ProfileContext,
  useAgentToday,
  useReadableOn,
  YouContext,
} from "./agent/message-list";
import { useSlashMenu } from "./agent/slash-menu";

export { AGENT_SHORTCUT, announceDataChange, askEtude, chatToPanel, prefillAskEtude, WITH_KEY } from "@/lib/agent-events";
export { AgentLauncher, useAgentPanel } from "@/components/agent-launcher";
export { askName, openAiSettings } from "./agent/helpers";
export { AttachmentChip, BubbleContext, LiveView, MessageView, ModelPicker, YouContext } from "./agent/message-list";

// In the iOS app a file input with no accept list offers "Take Video", which needs the microphone; the
// app only takes images, PDFs, text and .apkg, so it asks for those and iOS offers photos, camera and files.
const NATIVE_ATTACH = isNativeApp() ? "image/*,application/pdf,text/*,.md,.csv,.json,.apkg" : undefined;

/** The room the panel shares with the page beside it, including main & secondary sidebars.
 *  Updates React state only when the effective clamped panel width actually changes so sidebar animations don't re-render Ask on every pixel. */
function usePanelRoom(panel: React.RefObject<HTMLElement | null>, desiredWidth: number): { room: number; roomRef: React.MutableRefObject<number> } {
  const [room, setRoom] = useState(() => window.innerWidth);
  const roomRef = useRef(room);
  const desiredRef = useRef(desiredWidth);
  desiredRef.current = desiredWidth;

  useLayoutEffect(() => {
    const host = panel.current?.parentElement;
    if (!host) return;
    let raf = 0;
    let committedRoom = roomRef.current;

    const sideChildren = () =>
      [...host.children].filter(
        (c): c is HTMLElement =>
          c !== panel.current &&
          (c.tagName === "ASIDE" || c.hasAttribute("data-sidebar-dock")),
      );

    const measureNow = (forceCommit = false) => {
      const side = sideChildren().reduce((n, c) => n + c.offsetWidth, 0);
      const next = Math.max(320, host.clientWidth - side);
      roomRef.current = next;
      const curClamped = panelWidth(desiredRef.current, committedRoom);
      const nextClamped = panelWidth(desiredRef.current, next);
      if (nextClamped !== curClamped || (forceCommit && !isShellMoving() && next !== committedRoom)) {
        committedRoom = next;
        setRoom(next);
      }
    };

    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        measureNow(false);
      });
    };

    measureNow(true);
    const observed = new Set<Element>();
    const ro = new ResizeObserver(schedule);
    ro.observe(host);
    const syncObserved = () => {
      for (const c of sideChildren()) {
        if (!observed.has(c)) {
          observed.add(c);
          ro.observe(c);
        }
      }
    };
    syncObserved();
    const mo = new MutationObserver(() => {
      syncObserved();
      schedule();
    });
    mo.observe(host, { childList: true });
    const offMotion = onShellMotion((moving) => {
      if (!moving) measureNow(true);
    });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      offMotion();
    };
  }, [panel]);
  return { room, roomRef };
}

/** Phones: the sheet follows the visual viewport, so the composer stays above the on-screen keyboard. */
function useVisualViewport(enabled: boolean) {
  const [vv, setVv] = useState<{ h: number; top: number } | null>(null);
  useEffect(() => {
    const v = window.visualViewport;
    if (!enabled || !v) return setVv(null);
    const h = () => setVv({ h: v.height, top: v.offsetTop });
    h();
    v.addEventListener("resize", h);
    v.addEventListener("scroll", h);
    return () => {
      v.removeEventListener("resize", h);
      v.removeEventListener("scroll", h);
    };
  }, [enabled]);
  return vv;
}

/** Round 36 px header button, the same as the mini chat's. */
function RoundButton({ label, tip, onClick, disabled, children }: { label: string; tip?: React.ReactNode; onClick?(): void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-[17px]">
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent>{tip ?? label}</TooltipContent>
    </Tooltip>
  );
}

/** One Ask Etude conversation: history, model, composer, attachments and the live turn. The side panel and Minimi's mini chat share it. */
/** Where a chat remembers which conversation it has open: one place for the mini chat, one per tab in the panel. */
const EMPTY_CONTROLS: ChatControls["controls"] = [];

function sameBgTasks(a: BackgroundTask[], b: BackgroundTask[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].title !== b[i].title || a[i].startedAt !== b[i].startedAt || a[i].kind !== b[i].kind) return false;
  }
  return true;
}

export interface ConvStore {
  get(): string | null;
  set(id: string | null): void;
}
const LAST_CONV: ConvStore = { get: () => localStorage.getItem(CONV_KEY), set: (id) => (id ? localStorage.setItem(CONV_KEY, id) : localStorage.removeItem(CONV_KEY)) };

const RECENT_FOLDERS_KEY = "etude:agent-recent-folders";
function readRecentFolders(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_FOLDERS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 8) : [];
  } catch {
    return [];
  }
}
function rememberRecentFolder(path: string): string[] {
  const next = [path, ...readRecentFolders().filter((p) => p !== path)].slice(0, 8);
  try {
    localStorage.setItem(RECENT_FOLDERS_KEY, JSON.stringify(next));
  } catch {}
  return next;
}

export function useAgentChat({ onClose, onChanged, takeAsk = true, store = LAST_CONV, active = true, lastWith = true, onSide }: {
  /** Shows a side chat (/btw) asked beside `from`; without it, the side chat opens in the side panel. */
  onSide?(side: Conversation, from: string): void;
  /** A new chat starts with whoever you talked to last (Minimi's mini chat, beside that one in the corner); false starts it with the default profile (a new tab). */
  lastWith?: boolean;
  onClose(): void;
  onChanged(final: boolean): void;
  /** Takes what another screen asked (askEtude): always, never, or only what was waiting when it opened ("mount", a tab made for it). */
  takeAsk?: boolean | "mount";
  store?: ConvStore;
  /** False for a tab that's open behind another: it keeps working but leaves the keyboard alone. */
  active?: boolean;
}) {
  const kept = useRef(store);
  kept.current = store;
  const activeRef = useRef(active);
  activeRef.current = active;
  const phone = usePhone();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [conv, setConv] = useState<(Conversation & { messages: Message[] }) | null>(null);
  const [models, setModels] = useState<{ configured: boolean; default: string | null; groups: ModelGroup[] } | null>(null);
  // A model picked by hand, or the open chat's own; null follows the profile's model, then the default.
  const [model, setModel] = useState<string | null>(null);
  const profiles = useAgentProfiles();
  // The iPhone app asks before a message goes to a provider the person hasn't agreed to (render `consentDialog`).
  const consent = useAiConsent();
  // Who a chat that isn't saved yet will be with; null is the default profile.
  const [nextProfile, setNextProfile] = useState<string | null>(() => (lastWith ? localStorage.getItem(WITH_KEY) : null));
  const profile = profileFrom(profiles, conv ? conv.profile : nextProfile);
  const profileRef = useRef(profile.id);
  profileRef.current = profile.id;
  const profileBrainKindRef = useRef(profile.brain.kind);
  profileBrainKindRef.current = profile.brain.kind;
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const convRef = useRef(conv);
  convRef.current = conv;
  const [text, setText] = useState("");
  const [quote, setQuote] = useState<string | null>(null);
  const [atts, setAtts] = useState<(Attachment | { uploading: string; key: string })[]>([]);
  const nextUploadKey = useRef(0);
  const [live, setLive] = useState<Live | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  const mounted = useRef(true);
  /** Abort controller for the currently streaming `deliver()` SSE request. */
  const sendCtl = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sendCtl.current?.abort();
      sendCtl.current = null;
    };
  }, []);
  // A turn that went on without this window (it reloaded, or lost the stream): followed from its start.
  const [resume, setResume] = useState<{ conv: string; turn: string } | null>(null);
  // The chat's pickers (model, effort, speed) as its agent offers them, and what was picked before the chat exists.
  const [offered, setOffered] = useState<ChatControls | null>(null);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const picksRef = useRef(picks);
  picksRef.current = picks;
  // Working folder picked on an empty chat before the conversation row exists.
  const [pendingCwd, setPendingCwd] = useState<string | null>(null);
  const pendingCwdRef = useRef(pendingCwd);
  pendingCwdRef.current = pendingCwd;
  const [savedFolders, setSavedFolders] = useState<string[]>(() => readRecentFolders());
  // Monotonic counter so an older GET /controls can never overwrite a newer pick, refresh, or live turn event.
  const controlsSeq = useRef(0);
  // Set when deliver() creates a brand-new conversation so the [convId] effect doesn't flash or race against send().
  const skipControlsFor = useRef<string | null>(null);
  const [usage, setUsage] = useState<ContextUse | null>(null);
  // Scoped to the conversation that owns them, so tasks from one chat can never leak into a new or switched chat.
  const [bgState, setBgState] = useState<{ convId: string; tasks: BackgroundTask[] }>({ convId: "", tasks: [] });
  const openSeq = useRef(0);
  const creating = useRef<Promise<Conversation> | null>(null);
  const starting = useRef(false);
  const afterReply = useRef<{ text: string; quote: string | null; files: Attachment[] } | null>(null);
  const [opening, setOpening] = useState(() => !!store.get());
  const openingRef = useRef(opening);
  const scroller = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const input = useRef<ComposerEditorHandle>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const stick = useRef(true);
  const lastScrollTop = useRef(0);

  const scrollToBottom = useCallback(() => {
    const el = scroller.current;
    if (!el || el.clientHeight === 0) return;
    el.scrollTop = el.scrollHeight;
    lastScrollTop.current = el.scrollTop;
  }, []);

  const loadList = useCallback(() => agentApi.list().then((r) => setConvs(r.conversations)).catch(() => {}), []);

  /** The reply this window is sending, while its stream is open. */
  const sending = useRef<Live | null>(null);
  /**
   * Opening another chat (or a new one) while a reply is being written: the reply goes on on the server and shows
   * in its own chat when you go back (picked up like after a reload); this window lets go of it.
   */
  const leaveReply = () => {
    if (sending.current) sending.current.detached = true;
    sending.current = null;
    sendCtl.current?.abort();
    sendCtl.current = null;
    setLive(null);
    setResume(null);
    creating.current = null;
    starting.current = false;
    afterReply.current = null;
    autoSend.current = false;
    pendingSend.current = null;
    setAtts([]);
    setQuote(null);
  };

  const openConv = useCallback(async (id: string | null) => {
    if (id && id === convRef.current?.id && !openingRef.current) return;
    const seq = ++openSeq.current;
    openingRef.current = !!id;
    setOpening(!!id);
    setPicks({});
    leaveReply();
    if (!id) {
      // A new chat stays with whoever you were talking to.
      if (convRef.current) setNextProfile(convRef.current.profile);
      setConv(null);
      setModel(null);
      setPendingCwd(null);
      setBgState({ convId: "", tasks: [] });
      kept.current.set(null);
      return;
    }
    try {
      const c = await agentApi.get(id, true);
      if (seq !== openSeq.current) return;
      setConv(c);
      setModel(c.model);
      setPendingCwd(null);
      setBgState({ convId: c.id, tasks: c.tasks ?? [] });
      kept.current.set(id);
      stick.current = true;
      if (c.running) setResume({ conv: c.id, turn: c.running });
    } catch {
      if (seq !== openSeq.current) return;
      leaveReply();
      setConv(null);
      setBgState({ convId: "", tasks: [] });
      kept.current.set(null);
    } finally {
      if (seq === openSeq.current) {
        openingRef.current = false;
        setOpening(false);
      }
    }
  }, []);

  useEffect(() => {
    loadList();
    openConv((peekAsked() || peekAskedPrefill()) && takeAsk ? null : kept.current.get());
  }, []);

  const convId = conv?.id ?? null;
  // Keep the actual ID even if a profile was removed: never warm a fallback on its behalf.
  const harness = !convId ? picks.harness : undefined;
  const readiness = useAgentReadiness(opening ? null : { conversation: convId, profile: conv?.profile || nextProfile || profile.id, model, harness });
  const connected = readiness.status === "ready";
  const connectedRef = useRef(connected);
  connectedRef.current = connected;
  useEffect(() => {
    if (!connected || profile.brain.kind !== "model") {
      setModels(null);
      return;
    }
    let current = true;
    void agentApi.models().then((m) => { if (current) setModels(m); }, () => { if (current) setModels(null); });
    return () => { current = false; };
  }, [connected, profile.brain.kind]);

  // Reading controls can start an external agent. Wait for this exact target to be ready.
  const controlsMounted = useRef(false);
  useEffect(() => {
    if (!connected) return;
    const first = !controlsMounted.current;
    controlsMounted.current = true;
    if (convId && skipControlsFor.current === convId) {
      skipControlsFor.current = null;
      return;
    }
    let on = true;
    const ac = new AbortController();
    const seq = ++controlsSeq.current;
    setOffered(null);
    setUsage(null);
    const run = () => {
      agentApi
        .controls(convId, profile.id, true, harness, ac.signal)
        .then((c) => {
          if (!on || seq !== controlsSeq.current) return;
          setOffered(c);
          setUsage(c.usage ?? null);
        })
        .catch(() => {});
    };
    // Debounce empty-chat profile switches longer than a ~467ms coin flip so spinning through agents on the coin only warms the one you land on.
    const t = !convId && !first ? window.setTimeout(run, 650) : null;
    if (t == null) run();
    return () => {
      on = false;
      ac.abort();
      if (t != null) window.clearTimeout(t);
    };
  }, [connected, convId, profile.id, harness]);

  // Refresh an external agent's pickers when Ask's permission level changes (modes that skip asking appear/disappear).
  const permission = useSyncExternalStore(permissionStore.subscribe, permissionStore.get);
  const prevPermission = useRef(permission);
  useEffect(() => {
    if (prevPermission.current === permission) return;
    prevPermission.current = permission;
    if (!connected || profileBrainKindRef.current !== "external") return;
    const seq = ++controlsSeq.current;
    const forConv = convRef.current?.id ?? null;
    const forProfile = profileRef.current;
    agentApi
      .controls(forConv, forProfile, false, picksRef.current.harness)
      .then((c) => {
        if (seq === controlsSeq.current && (convRef.current?.id ?? null) === forConv && profileRef.current === forProfile) setOffered(c);
      })
      .catch(() => {});
  }, [permission]);

  // Watch live background tasks (ACP background tool calls, Hermes subagents & shell jobs, Claude Code background commands & monitors) for any open external chat.
  const isExternalChat = profile.brain.kind === "external";
  const bgTasks = convId && isExternalChat && bgState.convId === convId ? bgState.tasks : [];
  useEffect(() => {
    if (!connected || !convId || !isExternalChat) {
      setBgState((prev) => (prev.convId === "" && prev.tasks.length === 0 ? prev : { convId: "", tasks: [] }));
      return;
    }
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const loop = async () => {
      while (!ctl.signal.aborted) {
        try {
          await agentApi.watchTasks(
            convId,
            (next) => {
              if (!ctl.signal.aborted) {
                setBgState((prev) => (prev.convId === convId && sameBgTasks(prev.tasks, next) ? prev : { convId, tasks: next }));
              }
            },
            ctl.signal,
          );
        } catch {}
        if (ctl.signal.aborted) return;
        await new Promise<void>((r) => {
          timer = setTimeout(r, 3000);
        });
      }
    };
    void loop();
    return () => {
      ctl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [connected, convId, isExternalChat]);

  // Following a turn that went on without this window: what it did so far, then the rest live, with stop and steer.
  useEffect(() => {
    if (!connected || !resume) return;
    const ctl = new AbortController();
    const state: Live = { turnId: resume.turn, user: null, items: [], changed: false, error: null, conv: resume.conv };
    setLive({ ...state });
    stick.current = true;
    const { onEvent: handle, cancelRefresh } = turnEvents(state, true);
    let ended = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    void (async () => {
      let found = false;
      try {
        found = await agentApi.follow(
          resume.turn,
          (e, replay) => {
            if (ctl.signal.aborted) return;
            if (e.type === "done") {
              ended = true;
              setResume((r) => r === resume ? null : r);
            }
            handle(e, replay);
          },
          ctl.signal,
        );
      } catch {} finally {
        cancelRefresh();
      }
      if (ctl.signal.aborted || ended || !mounted.current) return;
      // Over before it could be followed, or the stream broke: read what's saved, and follow again if it's still going.
      const c = await savedAfterBreak(resume.conv, state, ctl.signal);
      if (ctl.signal.aborted || !mounted.current) return;
      if (c?.running) {
        const turn = c.running;
        retryTimer = setTimeout(() => !ctl.signal.aborted && mounted.current && setResume({ conv: resume.conv, turn }), found ? 300 : 1500);
        return;
      }
      ended = true;
      setResume((r) => r === resume ? null : r);
      setLive((l) => (l?.turnId === state.turnId && !l.user ? null : l));
      if (c) setConv((cur) => (cur?.id === c.id ? c : cur));
      if (state.changed) refreshPage(onChanged, true);
    })();
    return () => {
      ctl.abort();
      if (retryTimer) clearTimeout(retryTimer);
      cancelRefresh();
      if (!ended && mounted.current) setLive((l) => (l?.turnId === state.turnId && !l.user ? null : l));
    };
  }, [connected, resume]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (active && stick.current) scrollToBottom();
  }, [active, conv?.id, conv?.messages, live, atts.length, scrollToBottom]);

  // Opening a conversation lands at the bottom; returning to the same tab keeps where you scrolled
  // (or stays pinned to the bottom if you were already there).
  const scrolledConv = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!active) return;
    const nextId = conv?.id ?? null;
    const changed = scrolledConv.current !== nextId;
    scrolledConv.current = nextId;
    if (changed) stick.current = true;
    if (!stick.current) return;
    scrollToBottom();
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      if (stick.current) scrollToBottom();
      raf2 = requestAnimationFrame(() => {
        if (stick.current) scrollToBottom();
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [active, conv?.id, scrollToBottom]);

  // Hold auto live-reload while this Ask tab has an unsent draft or an active streaming turn.
  const reloadBusyRef = useRef(false);
  reloadBusyRef.current = Boolean(text.trim() || quote || atts.length > 0 || live || resume);
  useEffect(() => holdReload(() => reloadBusyRef.current), []);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || !activeRef.current) return;
      if (document.querySelector("[role=dialog][data-state=open]:not([data-minimi-chat]), [role=alertdialog][data-state=open], [data-slot=popover-content], [role=listbox], [data-voice-bar]")) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const ensureConv = async (forSend = false): Promise<string | null> => {
    if (conv) return conv.id;
    const chatCwd = profile.brain.kind === "external" ? pendingCwdRef.current : null;
    // Pasting several files before the first upload starts must create just one chat.
    const request = creating.current ??= agentApi.create(profile.brain.kind === "model" ? model : null, profile.id, chatCwd);
    const c = await request.catch((e) => {
      if (creating.current === request) creating.current = null;
      throw e;
    });
    if (!mounted.current || creating.current !== request) return null;
    const full = { ...c, messages: [] };
    if (forSend) skipControlsFor.current = c.id;
    setConv(full);
    setPendingCwd(null);
    kept.current.set(c.id);
    loadList();
    return c.id;
  };

  /** Sets or clears the working folder for this chat (validated on the server). */
  const pickCwd = useCallback(async (raw: string | null) => {
    const clean = raw?.trim() ? raw.trim() : null;
    const curConv = convRef.current;
    if (curConv) {
      const hadMessages = curConv.messages.length > 0;
      const prev = curConv.cwd ?? null;
      const updated = await agentApi.setCwd(curConv.id, clean);
      setConv((c) => (c && c.id === updated.id ? { ...c, cwd: updated.cwd, acpSession: updated.acpSession } : c));
      setConvs((cs) => cs.map((x) => (x.id === updated.id ? { ...x, cwd: updated.cwd } : x)));
      if (updated.cwd) setSavedFolders(rememberRecentFolder(updated.cwd));
      if (hadMessages && prev !== (updated.cwd ?? null)) {
        const dest = updated.cwd ? folderBase(updated.cwd) : t("agent.folder.default");
        toast(t("agent.folder.switchedToast", { name: dest }));
      }
      return;
    }
    if (!clean) {
      setPendingCwd(null);
      return;
    }
    const { path } = await agentApi.checkCwd(clean);
    setPendingCwd(path);
    setSavedFolders(rememberRecentFolder(path));
  }, []);

  const recentFolders = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of savedFolders) {
      if (!seen.has(p)) (seen.add(p), out.push(p));
    }
    for (const c of convs) {
      if (c.cwd && !seen.has(c.cwd)) (seen.add(c.cwd), out.push(c.cwd));
    }
    return out.slice(0, 8);
  }, [savedFolders, convs]);

  /** Talk to someone else: a new chat with that profile. The old one stays in the history. */
  const pickProfile = useCallback((id: string) => {
    openSeq.current++;
    openingRef.current = false;
    setOpening(false);
    setPicks({});
    setNextProfile(id);
    leaveReply();
    setConv(null);
    setModel(null);
    setPendingCwd(null);
    setBgState((prev) => (prev.convId === "" && prev.tasks.length === 0 ? prev : { convId: "", tasks: [] }));
    kept.current.set(null);
  }, []);

  /** Picks a value in one of the chat's pickers. Before the chat exists (and for a model's effort) it waits for the next message. */
  const pickControl = useCallback(async (id: string, value: string, confirmed = false) => {
    if (!connectedRef.current) return;
    const curConv = convRef.current;
    // Another harness before the chat's first message: its own pickers (model, effort) replace the last one's.
    if (id === "harness" && !curConv) {
      setPicks({ harness: value });
      return;
    }
    if (!curConv || profileBrainKindRef.current !== "external" || liveRef.current) return setPicks((p) => ({ ...p, [id]: value }));
    const seq = ++controlsSeq.current;
    setPicks((p) => ({ ...p, [id]: value }));
    try {
      const c = await agentApi.setControl(curConv.id, id, value, confirmed);
      if (seq === controlsSeq.current) {
        setOffered(c);
        setPicks((p) => {
          if (p[id] !== value) return p;
          const next = { ...p };
          delete next[id];
          return next;
        });
      }
    } catch (e) {
      setPicks((p) => {
        if (p[id] !== value) return p;
        const next = { ...p };
        delete next[id];
        return next;
      });
      // The agent asks before a costly switch (a large context re-read at the new model's price): its words, and a yes.
      if ((e as { code?: string }).code === "confirm_pick" && !confirmed) {
        toast.warning((e as Error).message, { duration: 20_000, action: { label: t("agent.control.switchAnyway"), onClick: () => void pickControl(id, value, true) } });
        return;
      }
      toast.error((e as Error).message);
    }
  }, []);

  // Flush effort/control picks queued while a reply was streaming once the turn finishes.
  useEffect(() => {
    if (!connected || live || !conv?.id || profile.brain.kind !== "external") return;
    const entries = Object.entries(picksRef.current);
    if (!entries.length) return;
    const targetId = conv.id;
    let cancelled = false;
    void (async () => {
      for (const [id, value] of entries) {
        if (cancelled || liveRef.current || convRef.current?.id !== targetId) return;
        const seq = ++controlsSeq.current;
        try {
          const c = await agentApi.setControl(targetId, id, value);
          if (!cancelled && seq === controlsSeq.current) {
            setOffered(c);
            setPicks((p) => {
              if (p[id] !== value) return p;
              const next = { ...p };
              delete next[id];
              return next;
            });
          }
        } catch (e) {
          setPicks((p) => {
            if (p[id] !== value) return p;
            const next = { ...p };
            delete next[id];
            return next;
          });
          if (!cancelled) toast.error((e as Error).message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [connected, live, conv?.id, profile.brain.kind]);
  /** Asks again what can be picked: the providers' model lists, and an agent's choices (it restarts to read them). */
  const reloadModels = useCallback(async () => setModels(await agentApi.models(true)), []);
  const reloadControls = useCallback(async () => {
    const seq = ++controlsSeq.current;
    const c = await agentApi.refreshControls(convRef.current?.id ?? null, profileRef.current);
    if (seq !== controlsSeq.current) return;
    setOffered(c);
    if (c.usage) setUsage(c.usage);
  }, []);
  const controls = useMemo(() => (offered?.controls ?? []).map((c) => (picks[c.id] && c.options.some((o) => o.value === picks[c.id]) ? { ...c, currentValue: picks[c.id] } : c)), [offered, picks]);
  const commands = offered?.commands ?? [];
  // An agent lists its commands a moment after its session opens, maybe after the pickers were read: typing "/" with
  // none known asks again (at most every few seconds), and only the commands are taken from the answer.
  const commandsAsked = useRef(0);
  const askCommands = () => {
    if (!connectedRef.current || profile.brain.kind !== "external" || commands.some((c) => !c.builtin) || !offered || Date.now() - commandsAsked.current < 3000) return;
    commandsAsked.current = Date.now();
    const forConv = convId;
    const forProfile = profile.id;
    agentApi
      .controls(forConv, forProfile, false, picksRef.current.harness)
      .then((c) => {
        if (!c.commands?.length || (convRef.current?.id ?? null) !== forConv || profileRef.current !== forProfile) return;
        setOffered((o) => (o ? { ...o, commands: c.commands } : o));
      })
      .catch(() => {});
  };

  const pickModel = useCallback(async (ref: string) => {
    setModel(ref);
    const curConv = convRef.current;
    if (curConv) {
      try {
        await agentApi.setModel(curConv.id, ref);
      } catch (e) {
        toast.error((e as Error).message);
      }
    }
  }, []);

  const addFiles = async (files: File[]) => {
    if (!connected || !files.length) return;
    const seq = openSeq.current;
    const batch = files.filter((f) => {
      if (f.size <= 50 * 1024 * 1024) return true;
      toast.error(t("agent.attach.tooLarge", { name: f.name }));
      return false;
    }).map((file) => ({ file, key: `upload-${nextUploadKey.current++}` }));
    if (!batch.length) return;
    setAtts((a) => [...a, ...batch.map(({ file, key }) => ({ uploading: file.name || t("agent.attach.pastedImage"), key }))]);
    let id: string | null;
    try {
      id = await ensureConv();
    } catch (e) {
      if (!mounted.current || seq !== openSeq.current) return;
      setAtts((a) => a.filter((x) => !("key" in x && batch.some((f) => f.key === x.key))));
      toast.error((e as Error).message);
      return;
    }
    for (const { file: f, key } of batch) {
      if (!id || !mounted.current || seq !== openSeq.current) return;
      try {
        const meta = await agentApi.upload(id, f);
        setAtts((a) => a.map((x) => ("key" in x && x.key === key ? meta : x)));
      } catch (e) {
        if (!mounted.current || seq !== openSeq.current) return;
        setAtts((a) => a.filter((x) => !("key" in x && x.key === key)));
        toast.error(t("agent.attach.failed", { name: f.name }), { description: (e as Error).message });
      }
    }
  };

  const busy = !!live;
  const ready = atts.every((a) => !("uploading" in a));

  // A request handed over by another screen (askEtude): a fresh conversation, sent once a model is known.
  // A prefill handover (prefillAskEtude): opens the target conversation (or a blank chat) and fills the composer WITHOUT auto-sending.
  const autoSend = useRef(false);
  useEffect(() => {
    if (!takeAsk) return;
    const take = () => {
      const pendingAsk = takeAsked();
      if (pendingAsk != null) {
        void openConv(null);
        setText(pendingAsk);
        autoSend.current = true;
        requestAnimationFrame(() => input.current?.focus());
        return;
      }
      const req = takeAskedPrefill();
      if (req != null) {
        autoSend.current = false;
        void openConv(req.convId ?? null);
        if (req.text) setText(req.text);
        requestAnimationFrame(() => input.current?.focus());
      }
    };
    take();
    if (takeAsk === "mount") return;
    window.addEventListener(ASK_EVENT, take);
    window.addEventListener(ASK_PREFILL_EVENT, take);
    return () => {
      window.removeEventListener(ASK_EVENT, take);
      window.removeEventListener(ASK_PREFILL_EVENT, take);
    };
  }, []);
  useEffect(() => {
    if (!autoSend.current || readiness.status === "loading") return;
    // An Ask handed off while disconnected remains a draft, even if the user enables AI later.
    autoSend.current = false;
    if (connected && text.trim() && !busy) void send();
  }, [text, readiness.status, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  // Steer: words typed while the reply is being written go to the model after the step it's on.
  const steerAtts = atts.filter((a): a is Attachment => !("uploading" in a));
  // `/btw <question>` goes to a side chat instead, even while a reply is being written.
  const sideQuestion = btwQuestion(text);
  const onSideRef = useRef(onSide);
  onSideRef.current = onSide;
  const askSide = async () => {
    const q = btwQuestion(text) ?? "";
    const parent = convRef.current;
    if (!q) return void toast(t("agent.btw.empty"));
    if (!parent) return void toast(t("agent.btw.noChat"));
    const raw = text;
    setText("");
    try {
      const r = await agentApi.btw(parent.id, {
        text: q,
        ...(profile.brain.kind === "model" ? { model, ...(picks.effort ? { effort: picks.effort } : {}) } : {}),
        page: appPath() + location.search,
        view: currentView(),
      });
      announceChat({ conv: r.conversation });
      if (onSideRef.current) onSideRef.current(r.conversation, parent.id);
      else chatToPanel({ key: tabKey(), conv: r.conversation.id });
    } catch (e) {
      if (!mounted.current) return;
      setText(raw);
      toast.error(t("agent.btw.failed"), { description: (e as Error).message });
    }
  };
  const canSteer = sideQuestion === null && busy && (!!text.trim() || steerAtts.length > 0) && !atts.some((a) => "uploading" in a) && !!live?.turnId && !live.lost;
  // Words an agent couldn't take mid-reply: they go as the next message, unless the box changed meanwhile.
  const steer = async () => {
    if (!connectedRef.current) return;
    if (sideQuestion !== null) return askSide();
    const raw = text.trim();
    const quoted = quote;
    const msg = quoted ? formatQuotedMessage(quoted, raw) : raw;
    const turnId = live?.turnId;
    const files = steerAtts;
    if ((!msg && !files.length) || !turnId || atts.some((a) => "uploading" in a)) return;
    const seq = openSeq.current;
    setText("");
    setQuote(null);
    setAtts([]);
    stick.current = true;
    const ok = await agentApi.steer(turnId, msg, files.map((a) => a.id)).then((r) => r.steered, () => false);
    if (ok || !mounted.current || seq !== openSeq.current) return;
    setText((current) => current && raw ? `${raw}\n${current}` : current || raw);
    if (quoted) setQuote((current) => current ?? quoted);
    setAtts((x) => [...files, ...x]);
    afterReply.current = { text: raw, quote: quoted, files };
    toast(t("agent.steer.unsupported", { name: profile.name }), { description: t("agent.steer.unsupportedDesc") });
  };
  useEffect(() => {
    const kept = afterReply.current;
    if (kept == null) return;
    if (text.trim() !== kept.text || quote !== kept.quote || atts.length !== kept.files.length || atts.some((a, i) => a !== kept.files[i])) afterReply.current = null;
    else if (!busy) {
      afterReply.current = null;
      send();
    }
  }, [busy, text, quote, atts]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * What a turn's events do to the chat, kept in `state`. A replayed event (picking a turn up after a reload) only
   * redraws: it doesn't navigate or refresh the page again.
   */
  const turnEvents = (state: Live, resumed = false) => {
    let rafId = 0;
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    // O(1) index of tool items by ID so rapid tool bursts never linearly scan `state.items`.
    const toolIndex = new Map<string, number>();
    for (let i = 0; i < state.items.length; i++) {
      const it = state.items[i];
      if (it.type === "tool") toolIndex.set(it.id, i);
    }
    const cancelBump = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (hiddenTimer) {
        clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    };
    const flushBump = () => {
      cancelBump();
      if (mounted.current && !state.detached) setLive({ ...state, items: [...state.items] });
    };
    // Coalesce high-frequency streamed text/thought/tool deltas to one commit per display frame (or 150ms when backgrounded).
    const scheduleBump = () => {
      if (!mounted.current || state.detached || rafId || hiddenTimer) return;
      if (document.visibilityState === "visible" && activeRef.current) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (mounted.current && !state.detached) setLive({ ...state, items: [...state.items] });
        });
      } else {
        hiddenTimer = setTimeout(() => {
          hiddenTimer = null;
          if (mounted.current && !state.detached) setLive({ ...state, items: [...state.items] });
        }, 150);
      }
    };
    const mine = (c: Conversation | null) => !!c && !state.detached && (!state.conv || c.id === state.conv);
    // Writes mid-turn refresh the page shortly after, unless the agent navigates first.
    let pendingRefresh: ReturnType<typeof setTimeout> | null = null;
    const cancelRefresh = () => {
      cancelBump();
      if (pendingRefresh) clearTimeout(pendingRefresh);
      pendingRefresh = null;
    };
    const onEvent = (e: AgentEvent, replay = false) => {
      if (!mounted.current) return;
      let coalesce = false;
      switch (e.type) {
        case "start":
          state.turnId = e.turnId;
          // A picked-up turn's question is already in the chat's saved messages.
          if (!resumed) state.user = e.userMessage;
          setConvs((cs) => [e.conversation, ...cs.filter((c) => c.id !== e.conversation.id)]);
          setConv((c) => (c && mine(c) ? { ...c, title: e.conversation.title, autoTitle: e.conversation.autoTitle } : c));
          break;
        case "text": {
          const last = state.items[state.items.length - 1];
          if (last?.type === "text") state.items[state.items.length - 1] = { type: "text", text: last.text + e.delta };
          else state.items.push({ type: "text", text: e.delta });
          coalesce = true;
          break;
        }
        case "tool_start":
        case "tool_end":
        case "confirm": {
          const idx = toolIndex.get(e.item.id);
          if (idx !== undefined && state.items[idx]?.type === "tool") {
            state.items[idx] = e.item;
          } else {
            toolIndex.set(e.item.id, state.items.length);
            state.items.push(e.item);
          }
          // Batch ordinary tool progress updates on rAF alongside text deltas; approvals (`confirm`/`waiting`) flush immediately.
          if (e.type !== "confirm" && e.item.status !== "waiting") coalesce = true;
          break;
        }
        case "ui":
          state.items.push({ type: "ui", action: e.action, path: e.path });
          if (replay || state.detached) break;
          if (e.action === "navigate" && e.path) {
            cancelRefresh();
            navigate(e.path, { top: true });
            if (phone) toast(t("agent.nav.openedToast", { name: pageLabel(e.path).name }), { action: { label: t("agent.nav.closeChat"), onClick: onClose } });
          } else {
            cancelRefresh();
            refreshPage(onChanged, true);
          }
          break;
        case "title":
          setConvs((cs) => cs.map((c) => (c.id === e.conversation.id ? e.conversation : c)));
          setConv((c) => (c && c.id === e.conversation.id ? { ...c, title: e.conversation.title, autoTitle: e.conversation.autoTitle } : c));
          return;
        case "changed":
          state.changed = true;
          if (replay) break;
          refreshTheme();
          if (pendingRefresh) clearTimeout(pendingRefresh);
          pendingRefresh = setTimeout(() => {
            pendingRefresh = null;
            if (mounted.current && !state.detached) void refreshPage(onChanged, false);
          }, 700);
          break;
        case "error":
          state.error = e.error;
          if (!replay) notifyEtudeAiQuotaExhausted(e.error);
          break;
        case "thought": {
          const last = state.items[state.items.length - 1];
          if (last?.type === "thought") state.items[state.items.length - 1] = { type: "thought", text: last.text + e.delta, ms: e.ms };
          else state.items.push({ type: "thought", text: e.delta, ms: e.ms });
          coalesce = true;
          break;
        }
        case "steer":
          state.items.push({ type: "steer", text: e.text, ...(e.attachments?.length ? { attachments: e.attachments } : {}) });
          break;
        case "plan": {
          const i = state.items.findIndex((x) => x.type === "plan");
          if (i >= 0) state.items[i] = { type: "plan", entries: e.entries };
          else state.items.push({ type: "plan", entries: e.entries });
          break;
        }
        case "usage":
          if (!state.detached) setUsage(e.usage);
          return;
        case "controls":
          if (state.detached) return;
          controlsSeq.current++;
          setOffered(e.controls);
          setPicks({});
          return;
        case "tasks":
          if (!state.detached && state.conv) {
            const cid = state.conv;
            setBgState((prev) => (prev.convId === cid && sameBgTasks(prev.tasks, e.tasks) ? prev : { convId: cid, tasks: e.tasks }));
          }
          return;
        case "look":
          // The model asked to see the screen: answer from this window, not part of the chat.
          if (state.turnId) {
            const turnId = state.turnId;
            void look(e.mode).then((r) => agentApi.look(turnId, e.id, r)).catch(() => {});
          }
          return;
        case "done":
          cancelRefresh();
          if (state.detached) {
            if (state.changed) refreshPage(onChanged, true);
            loadList();
            return;
          }
          setConv((c) => (c && mine(c) ? { ...c, messages: [...c.messages.filter((m) => m.id !== e.message.id && m.id !== state.user?.id), ...(state.user ? [state.user] : []), e.message] } : c));
          setLive(null);
          if (state.changed) {
            refreshTheme();
            refreshPage(onChanged, true);
          }
          loadList();
          return;
      }
      if (coalesce) scheduleBump();
      else flushBump();
    };
    return { onEvent, cancelRefresh };
  };

  const send = async () => {
    if (!connectedRef.current) return;
    if (sideQuestion !== null) return askSide();
    if (busy) return steer();
    const raw = text.trim();
    const quoted = quote;
    const msg = quoted ? formatQuotedMessage(quoted, raw) : raw;
    const done = atts.filter((a): a is Attachment => !("uploading" in a));
    if ((!raw && !done.length) || !ready) return;
    await deliver(msg, done, { raw, quoted });
  };

  /** An edit of one of the user's messages: the chat goes back to just before it and the new words go in its place. The composer keeps its draft. */
  const deliver = async (msg: string, done: Attachment[], draft?: { raw: string; quoted: string | null }, replace?: number) => {
    if (!connectedRef.current || starting.current || sending.current) return;
    const seq = openSeq.current;
    const uploadsAtSend = nextUploadKey.current;
    starting.current = true;
    let id: string | null;
    try {
      id = await ensureConv(true);
    } catch (e) {
      if (mounted.current && seq === openSeq.current) toast.error((e as Error).message);
      return;
    } finally {
      if (seq === openSeq.current) starting.current = false;
    }
    if (!id || !mounted.current || seq !== openSeq.current) return;
    if (replace === undefined) {
      // A slow first-chat creation can finish after the user has started the next draft.
      setText((current) => current.trim() === (draft?.raw ?? msg) ? "" : current);
      setQuote((current) => current === draft?.quoted ? null : current);
      setAtts((current) => current.filter((a) => "uploading" in a || !done.includes(a)));
    }
    stick.current = true;
    const state: Live = { turnId: null, user: null, items: [], changed: false, error: null, conv: id };
    setLive({ ...state });
    sending.current = state;
    sendCtl.current?.abort();
    const ctl = new AbortController();
    sendCtl.current = ctl;
    const { onEvent: handle, cancelRefresh } = turnEvents(state);
    let ended = false;
    const onEvent = (e: AgentEvent) => {
      if (ctl.signal.aborted || state.detached) return;
      if (e.type === "done") {
        ended = true;
        if (sending.current === state) sending.current = null;
      }
      if (e.type === "start" && replace !== undefined) setConv((c) => (c && c.id === id ? { ...c, messages: c.messages.filter((m) => m.id < replace) } : c));
      handle(e);
    };
    const sentPicks = profile.brain.kind === "external" && Object.keys(picksRef.current).length ? { ...picksRef.current } : null;
    if (sentPicks) setPicks({});
    try {
      await agentApi.send(
        id,
        {
          text: msg,
          attachments: done.map((a) => a.id),
          model: profile.brain.kind === "model" ? model : null,
          ...(profile.brain.kind === "model" ? (picks.effort ? { effort: picks.effort } : {}) : sentPicks ? { controls: sentPicks } : {}),
          page: appPath() + location.search,
          view: currentView(),
          ...(replace !== undefined ? { replace } : {}),
        },
        onEvent,
        ctl.signal,
      );
    } catch (e) {
      if (ctl.signal.aborted || !mounted.current) return;
      // Before the turn began, the message never went. After that, the stream broke under a turn that had started.
      if (!state.turnId && state.detached) {
        toast.error(t("agent.error.couldNotStart"), { description: (e as Error).message });
        return;
      }
      if (!state.turnId) {
        ended = true;
        if (sending.current === state) sending.current = null;
        setLive(null);
        if (replace === undefined) {
          const unsent = draft?.raw ?? msg;
          setText((current) => current && unsent && current.trim() !== unsent ? `${unsent}\n${current}` : current || unsent);
          if (draft?.quoted) setQuote((current) => current ?? draft.quoted);
          if (nextUploadKey.current !== uploadsAtSend) setAtts((current) => [...done, ...current]);
          else if (done.length) setAtts(done);
        }
        // The iPhone app: its provider wasn't agreed to, so nothing went. Ask; I agree sends it, Not now keeps the draft.
        const provider = asksAiConsent() ? consentProvider(e) : null;
        if (provider) {
          consent.confirm([provider], () => {
            if (seq === openSeq.current) void deliver(msg, done, draft, replace);
          }, true);
          return;
        }
        toast.error(t("agent.error.couldNotStart"), { description: (e as Error).message });
        return;
      }
    } finally {
      cancelRefresh();
      // Retain the controller through recovery so switching chats can still detach this turn.
      if (!ended && !state.detached && !ctl.signal.aborted && mounted.current) {
        const c = await savedAfterBreak(id, state, ctl.signal);
        if (mounted.current && !state.detached && !ctl.signal.aborted) {
          setLive(null);
          if (c) setConv(c);
          if (c?.running) setResume({ conv: id, turn: c.running });
        }
      }
      if (sendCtl.current === ctl) sendCtl.current = null;
      if (sending.current === state) sending.current = null;
    }
  };

  /**
   * A reply's stream broke. What it wrote stays on screen until the server answers again (it may be restarting), then
   * the chat as the server has it comes back: the reply saved as far as it got, or still running. Null when the
   * server stayed away, or `signal` gave up.
   */
  const savedAfterBreak = async (id: string, state: Live, signal?: AbortSignal) => {
    for (let i = 0; i < 200 && mounted.current && !signal?.aborted; i++) {
      const c = await agentApi.get(id, true).catch(() => null);
      if (c || signal?.aborted || !mounted.current) return c;
      if (i === 1) {
        state.lost = true;
        setLive((l) => (l && l.turnId === state.turnId ? { ...l, lost: true } : l));
      }
      await new Promise((r) => setTimeout(r, i < 30 ? 500 : 3000));
    }
    return null;
  };

  const editRef = useRef<(m: Message, msg: string) => boolean>(() => false);
  editRef.current = (m, msg) => {
    if (!connected || busy || !ready || m.role !== "user" || !msg.trim()) return false;
    void deliver(msg.trim(), (m.content as UserContent).attachments ?? [], undefined, m.id);
    return true;
  };
  /** Sends an edited message in place of `m`. False when it can't go now (a reply is still running). */
  const edit = useCallback((m: Message, msg: string) => editRef.current(m, msg), []);

  const stop = useCallback(async () => {
    const turnId = liveRef.current?.turnId;
    if (turnId) await agentApi.stop(turnId).catch(() => {});
  }, []);

  const answer = useCallback(async (item: ToolItem, allow: boolean, optionId?: string) => {
    const turnId = liveRef.current?.turnId;
    if (!connectedRef.current || !turnId) return false;
    try {
      await agentApi.confirm(turnId, item.id, allow, optionId);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }, []);

  const undo = useCallback(async (m: Message) => {
    const cur = convRef.current;
    if (!cur) return;
    try {
      const r = await agentApi.undo(cur.id, m.id);
      setConv((c) => (c && c.id === cur.id ? { ...c, messages: c.messages.map((x) => (r.undone.includes(x.id) ? { ...x, undone: true, canUndo: false } : x)) } : c));
      await refreshTheme();
      await refreshPage(onChangedRef.current, true);
      toast.success(t("agent.undo.done"));
    } catch (e) {
      toast.error(t("agent.undo.failed"), { description: (e as Error).message });
    }
  }, []);

  const rename = useCallback(async (title: string) => {
    const cur = convRef.current;
    if (!cur || !title.trim() || title.trim() === cur.title) return;
    try {
      const c = await agentApi.rename(cur.id, title.trim());
      setConv((prev) => (prev && prev.id === c.id ? { ...prev, title: c.title, autoTitle: c.autoTitle } : prev));
      setConvs((cs) => cs.map((x) => (x.id === c.id ? c : x)));
    } catch (e) {
      toast.error(t("agent.rename.failed"), { description: (e as Error).message });
    }
  }, []);

  /** A chat renamed or pinned somewhere else (the sidebar): this chat and the list catch up. */
  const touchConv = (c: Conversation) => {
    setConv((cur) => (cur && cur.id === c.id ? { ...cur, title: c.title, autoTitle: c.autoTitle, pinned: c.pinned } : cur));
    setConvs((cs) => cs.map((x) => (x.id === c.id ? c : x)));
  };

  const removeConv = async (id: string) => {
    try {
      const kept = agentKeptSession(await agentApi.remove(id));
      if (kept) toast.warning(kept);
      if (convRef.current?.id === id) void openConv(null);
      loadList();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  // An external agent needs no AI provider; a profile whose agent isn't on this device can't answer here.
  const notConfigured = !connected;
  const unavailable = !profile.available;
  const showModel = profile.brain.kind === "model";
  const fallback = models?.default?.startsWith("agent:") ? null : (models?.default ?? null);
  const shownModel = model ?? (profile.brain.kind === "model" ? profile.brain.model : null) ?? fallback;
  const messages = conv?.messages ?? [];
  const empty = !messages.length && !live;
  const canSend = (!!text.trim() || atts.length > 0) && ready && !notConfigured && !unavailable;

  // A suggestion fills the composer, then sends on the next render (used by slash commands, voice, and rich actions).
  const pendingSend = useRef<string | null>(null);
  const [sendSeq, setSendSeq] = useState(0);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const suggest = useCallback((t: string) => {
    if (!connectedRef.current || busyRef.current) return;
    setText(t);
    pendingSend.current = t;
    setSendSeq((n) => n + 1);
  }, []);
  // Starter chips prefill the composer ONLY with zero auto-send.
  const prefill = useCallback((prompt: string) => {
    if (!connectedRef.current || busyRef.current) return;
    setText(prompt);
    requestAnimationFrame(() => input.current?.focus());
  }, []);
  useEffect(() => {
    if (pendingSend.current !== null && text === pendingSend.current) {
      pendingSend.current = null;
      send();
    }
  }, [text, sendSeq]);
  // Keep pinned to the bottom as lazy images, embeds, fonts, or composer resizes settle after paint.
  useEffect(() => {
    if (!active) return;
    const el = scroller.current;
    const log = logRef.current;
    if (!el) return;
    const keepBottom = () => {
      if (stick.current && el.clientHeight > 0) scrollToBottom();
    };
    const ro = new ResizeObserver(keepBottom);
    ro.observe(el);
    if (log) ro.observe(log);
    const onLoad = () => keepBottom();
    const onVisible = () => {
      if (document.visibilityState === "visible") keepBottom();
    };
    el.addEventListener("load", onLoad, true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      ro.disconnect();
      el.removeEventListener("load", onLoad, true);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, conv?.id, empty, scrollToBottom]);

  const replyTo = useCallback((excerpt: string) => {
    const clean = excerpt.trim();
    if (!clean) return;
    setQuote(clean);
    requestAnimationFrame(() => input.current?.focus());
  }, []);

  const cwd = conv ? (conv.cwd ?? null) : (profile.brain.kind === "external" ? pendingCwd : null);
  // A side chat (/btw): where it was asked.
  const sideOf = (conv?.messages[0]?.content as UserContent | undefined)?.btw ?? (live?.user?.content as UserContent | undefined)?.btw ?? null;
  return { readiness, sideQuestion, sideOf, phone, convs, conv, models, model: shownModel, profile, profiles, pickProfile, showModel, unavailable, text, setText, quote, setQuote, replyTo, atts, setAtts, live, busy, bgTasks, ready, scroller, logRef, input, fileInput, stick, lastScrollTop, scrollToBottom, openConv, pickModel, cwd, pickCwd, recentFolders, addFiles, send, stop, steer, canSteer, answer, undo, edit, rename, removeConv, touchConv, notConfigured, messages, empty, canSend, suggest, prefill, loadList, controls, commands, askCommands, pickControl, usage, reloadModels, reloadControls, consentDialog: connected ? consent.dialog : null };
}

const noop = () => {};
const never = () => false;
/** The chats that are open in the Notebook. They're drawn here, above the pages, each in a box of its own that its
 *  pane takes in: a chat keeps working (and keeps what's typed) when its tab moves, hides or the page reloads its data. */
export function DockHost({ onChanged }: { onChanged(final: boolean): void }) {
  const d = useDock();
  const phone = usePhone();
  const onConv = useCallback((key: string, conv: string | null) => dock.setConv(key, conv), []);
  const onOpenNew = useCallback((conv: string) => etudexSide()?.open({ key: tabKey(), conv }, undefined), []);
  // Mount docked chats lazily when first shown or actively running, avoiding eager CodeMirror + API loads for hidden restored tabs.
  const [mountedKeys, setMountedKeys] = useState<Set<string>>(() => {
    const init = new Set<string>();
    for (const c of d.chats) if (d.shown[c.key] || d.metas[c.key]?.busy) init.add(c.key);
    return init;
  });
  useEffect(() => {
    setMountedKeys((prev) => {
      let next: Set<string> | null = null;
      const alive = new Set(d.chats.map((c) => c.key));
      for (const k of prev) {
        if (!alive.has(k)) {
          next ??= new Set(prev);
          next.delete(k);
        }
      }
      for (const c of d.chats) {
        if ((d.shown[c.key] || d.metas[c.key]?.busy) && !(next ?? prev).has(c.key)) {
          next ??= new Set(prev);
          next.add(c.key);
        }
      }
      return next ?? prev;
    });
  }, [d.chats, d.shown, d.metas]);
  // Hydrate tab titles/profiles and auto-mount any server-running restored docked tabs from one shared list fetch.
  const hydratedConvsRef = useRef(new Set<string>());
  useEffect(() => {
    if (phone) return;
    const unmountedWithConv = d.chats.filter((c) => c.conv && !mountedKeys.has(c.key) && !hydratedConvsRef.current.has(c.conv));
    if (!unmountedWithConv.length) return;
    let alive = true;
    void agentApi.list().then((res) => {
      if (!alive) return;
      const byId = new Map(res.conversations.map((c) => [c.id, c]));
      const runningSet = new Set(res.running);
      const runningKeys: string[] = [];
      for (const tab of unmountedWithConv) {
        if (!tab.conv) continue;
        hydratedConvsRef.current.add(tab.conv);
        const info = byId.get(tab.conv);
        if (!info) continue;
        const isRunning = runningSet.has(info.id);
        dock.setMeta(tab.key, { title: info.title || "", profile: info.profile || "", busy: isRunning });
        if (isRunning) runningKeys.push(tab.key);
      }
      if (runningKeys.length) {
        setMountedKeys((prev) => {
          const next = new Set(prev);
          for (const k of runningKeys) next.add(k);
          return next;
        });
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [phone, d.chats, mountedKeys]);
  if (phone) return null;
  return (
    <>
      {d.chats.filter((c) => mountedKeys.has(c.key)).map((c) =>
        createPortal(
          <ChatTab tab={c} active={!!d.shown[c.key]} ask={false} phone={false} docked onClose={noop} onChanged={onChanged} onMeta={dock.setMeta} onConv={onConv} onPick={never} onDeleted={noop} onOpenNew={onOpenNew} />,
          dockNode(c.key),
          c.key,
        ),
      )}
    </>
  );
}

/** The side panel: chats in tabs. Each tab is a chat of its own, and they can all be working at once. */
export function AgentPanel({ width, setWidth, onClose, onChanged, onProfile, closing = false, animateOpen = true, presenceProps }: { width: number; setWidth(w: number): void; onClose(): void; onChanged(final: boolean): void; /** Who the tab in front is with. */ onProfile?(id: string): void; closing?: boolean; animateOpen?: boolean; presenceProps?: PresenceProps }) {
  const { t } = useI18n();
  const phone = usePhone();
  const closingRef = useRef(closing);
  closingRef.current = closing;
  // The tab made for what another screen asked (askEtude).
  const askTab = useRef<string | null>(null);
  const [state, setState] = useState(() => {
    const s = savedTabs();
    const pendingAsk = peekAsked();
    const pendingPrefill = peekAskedPrefill();
    if (pendingAsk != null || pendingPrefill != null) {
      const targetConv = pendingPrefill?.convId ?? null;
      const cur = s.tabs.find((tab) => tab.key === s.active)!;
      if (targetConv) {
        const existing = s.tabs.find((tab) => tab.conv === targetConv);
        if (existing) {
          s.active = existing.key;
          askTab.current = s.active;
        } else if (!cur.conv) {
          cur.conv = targetConv;
          s.active = cur.key;
          askTab.current = s.active;
        } else if (s.tabs.length >= MAX_TABS) {
          clearAsked();
          clearAskedPrefill();
          queueMicrotask(() => toast(t("agent.tabs.limitToast")));
        } else {
          s.tabs.push({ key: tabKey(), conv: targetConv });
          s.active = s.tabs[s.tabs.length - 1].key;
          askTab.current = s.active;
        }
      } else if (cur.conv) {
        if (s.tabs.length >= MAX_TABS) {
          clearAsked();
          clearAskedPrefill();
          queueMicrotask(() => toast(t("agent.tabs.limitToast")));
        } else {
          s.tabs.push({ key: tabKey(), conv: null });
          s.active = s.tabs[s.tabs.length - 1].key;
          askTab.current = s.active;
        }
      } else {
        askTab.current = s.active;
      }
    }
    return s;
  });
  const { tabs, active } = state;
  const [metas, setMetas] = useState<Record<string, TabMeta>>({});
  const [unread, setUnread] = useState<Record<string, boolean>>({});
  // Lazy-mount restored tabs: mount active tab immediately, and mount inactive tabs only on first visit or if actively streaming on server.
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(() => new Set([state.active]));
  useEffect(() => {
    setMountedTabs((prev) => {
      const alive = new Set(tabs.map((t) => t.key));
      let next: Set<string> | null = null;
      if (!prev.has(active)) {
        next = new Set(prev);
        next.add(active);
      }
      for (const k of prev) {
        if (!alive.has(k)) {
          next ??= new Set(prev);
          next.delete(k);
        }
      }
      return next ?? prev;
    });
  }, [active, tabs]);
  const mountedTabsRef = useRef(mountedTabs);
  mountedTabsRef.current = mountedTabs;
  // Hydrate tab strip titles/icons for unmounted restored tabs via one shared list call, auto-mounting any actively running turn.
  const hydratedTabConvs = useRef(new Set<string>());
  useEffect(() => {
    const pending = tabs.filter((t) => t.conv && !mountedTabs.has(t.key) && !hydratedTabConvs.current.has(t.conv));
    if (!pending.length) return;
    let alive = true;
    void agentApi.list().then((res) => {
      if (!alive) return;
      const byId = new Map(res.conversations.map((c) => [c.id, c]));
      const runningSet = new Set(res.running);
      const runningKeys: string[] = [];
      const metaPatch: Record<string, TabMeta> = {};
      for (const tab of pending) {
        if (!tab.conv) continue;
        hydratedTabConvs.current.add(tab.conv);
        const info = byId.get(tab.conv);
        if (!info) continue;
        const isRunning = runningSet.has(info.id);
        metaPatch[tab.key] = { title: info.title || "", profile: info.profile || "", busy: isRunning };
        if (isRunning) runningKeys.push(tab.key);
      }
      if (Object.keys(metaPatch).length) {
        setMetas((m) => ({ ...metaPatch, ...m }));
      }
      if (runningKeys.length) {
        setMountedTabs((prev) => {
          const next = new Set(prev);
          for (const k of runningKeys) next.add(k);
          return next;
        });
      }
    }).catch(() => {});
    return () => { alive = false; };
  }, [tabs, mountedTabs]);
  const profiles = useAgentProfiles();
  const strip = useRef<HTMLDivElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const pendingResetRef = useRef<string | null>(null);

  useEffect(() => {
    if (pendingResetRef.current) return;
    localStorage.setItem(TABS_KEY, JSON.stringify(state));
    const conv = tabs.find((t) => t.key === active)?.conv;
    if (conv) localStorage.setItem(CONV_KEY, conv);
    else localStorage.removeItem(CONV_KEY);
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const withNow = metas[active]?.profile;
  useEffect(() => {
    if (withNow) onProfile?.(withNow);
  }, [withNow]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = useCallback((key: string) => {
    setState((s) => (s.active === key ? s : { ...s, active: key }));
    setUnread((u) => (u[key] ? { ...u, [key]: false } : u));
  }, []);
  const add = useCallback((ask = false) => {
    const curTabs = tabsRef.current;
    const cur = curTabs.find((tab) => tab.key === activeRef.current);
    if (!(cur && !cur.conv && ask) && curTabs.length >= MAX_TABS) {
      if (ask) {
        clearAsked();
        clearAskedPrefill();
      }
      toast(t("agent.tabs.limitToast"));
      return;
    }
    setState((s) => {
      // An empty tab that's already there is the new chat.
      const c = s.tabs.find((tab) => tab.key === s.active);
      const key = tabKey();
      if (c && !c.conv && ask) {
        askTab.current = key;
        return { tabs: s.tabs.map((tab) => (tab === c ? { key, conv: null } : tab)), active: key };
      }
      if (s.tabs.length >= MAX_TABS) {
        if (ask) {
          clearAsked();
          clearAskedPrefill();
        }
        return s;
      }
      if (ask) askTab.current = key;
      return { tabs: [...s.tabs, { key, conv: null }], active: key };
    });
  }, [t]);
  const close = useCallback((key: string) => {
    setState((s) => {
      const i = s.tabs.findIndex((t) => t.key === key);
      if (i < 0) return s;
      const left = s.tabs.filter((t) => t.key !== key);
      if (!left.length) {
        const fresh = { key: tabKey(), conv: null };
        return { tabs: [fresh], active: fresh.key };
      }
      return { tabs: left, active: s.active === key ? left[Math.min(i, left.length - 1)].key : s.active };
    });
    setMetas(({ [key]: _, ...m }) => m);
  }, []);
  // Closed by hand (×, middle click, the menu, Alt+W): the only tab left takes the panel with it, like a window's
  // last tab. The panel opens again on a blank chat. A chat that leaves for the Notebook keeps the panel open.
  const closeByHand = (key: string) => {
    if (closingRef.current) return;
    const last = tabsRef.current.length <= 1 && tabsRef.current[0]?.key === key;
    if (last) {
      // Keep the closing tab intact while the panel slides out instead of flashing a fresh blank greeting mid-exit.
      pendingResetRef.current = key;
      const fresh = { key: tabKey(), conv: null };
      localStorage.setItem(TABS_KEY, JSON.stringify({ tabs: [fresh], active: fresh.key }));
      localStorage.removeItem(CONV_KEY);
      onClose();
      return;
    }
    close(key);
  };
  // If the user reopens the panel before the slide-out finishes unmounting it, complete the deferred reset now.
  useEffect(() => {
    if (!closing && pendingResetRef.current) {
      const key = pendingResetRef.current;
      pendingResetRef.current = null;
      close(key);
    }
  }, [closing, close]);
  const byHand = useRef(closeByHand);
  byHand.current = closeByHand;
  const onConv = useCallback((key: string, conv: string | null) => setState((s) => (s.tabs.some((t) => t.key === key && t.conv !== conv) ? { ...s, tabs: s.tabs.map((t) => (t.key === key ? { ...t, conv } : t)) } : s)), []);
  const onMeta = useCallback((key: string, meta: TabMeta) => {
    setMetas((m) => {
      // A reply that finished behind another tab leaves a dot on its tab.
      if (m[key]?.busy && !meta.busy && activeRef.current !== key) setUnread((u) => ({ ...u, [key]: true }));
      return { ...m, [key]: meta };
    });
  }, []);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const onPick = useCallback((conv: string) => {
    const has = tabsRef.current.find((t) => t.conv === conv);
    if (has) show(has.key);
    return !!has;
  }, [show]);
  /** A chat from the sidebar in a tab of its own (the one that has it already comes forward). */
  const openInTab = useCallback((conv: string) => {
    if (onPick(conv)) return;
    setState((s) => {
      if (s.tabs.length >= MAX_TABS) {
        toast(t("agent.tabs.limitToast"));
        return s;
      }
      const key = tabKey();
      return { tabs: [...s.tabs, { key, conv }], active: key };
    });
  }, [onPick]);
  // A chat deleted in one tab closes in the others.
  const onDeleted = useCallback((conv: string) => setState((s) => (s.tabs.some((t) => t.conv === conv) ? { ...s, tabs: s.tabs.map((t) => (t.conv === conv ? { key: tabKey(), conv: null } : t)) } : s)), []);

  // A chat coming back from the Notebook is a tab here again.
  useEffect(() => {
    registerPanel({
      take: (chat) =>
        setState((s) => {
          if (s.tabs.some((t) => t.key === chat.key)) return { ...s, active: chat.key };
          const blank = s.tabs.length === 1 && !s.tabs[0].conv;
          return { tabs: [...(blank ? [] : s.tabs), { key: chat.key, conv: chat.conv }], active: chat.key };
        }),
    });
    return () => registerPanel(null);
  }, []);
  /** A tab leaves for the Notebook: dragged onto a pane there, or opened as a page from its menu. */
  const metasRef = useRef(metas);
  metasRef.current = metas;
  const startDrag = (t: PanelTab, e: React.PointerEvent) => {
    if (phone || e.button !== 0) return;
    etudexSide()?.dragIn({ key: t.key, conv: t.conv }, metasRef.current[t.key], e, () => close(t.key));
  };
  const openAsPage = (t: PanelTab) => {
    const chat = { key: t.key, conv: t.conv };
    const ex = etudexSide();
    if (ex) ex.open(chat, metasRef.current[t.key]);
    else {
      dock.addWaiting(chat, metasRef.current[t.key]);
      navigate("/agents", { top: true });
    }
    close(t.key);
  };

  // Something asked or prefilled from another screen while the panel is open: a tab of its own (or focus existing chat).
  useEffect(() => {
    const h = () => peekAsked() != null && add(true);
    const hp = () => {
      const pendingPrefill = peekAskedPrefill();
      if (!pendingPrefill) return;
      if (pendingPrefill.convId) {
        const target = pendingPrefill.convId;
        const existing = tabsRef.current.find((tab) => tab.conv === target);
        if (existing) {
          const prefillText = pendingPrefill.text;
          clearAskedPrefill();
          if (mountedTabsRef.current.has(existing.key)) {
            show(existing.key);
            window.dispatchEvent(new CustomEvent(TAB_PREFILL_EVENT, { detail: { key: existing.key, text: prefillText } }));
          } else {
            pendingTabPrefills.set(existing.key, prefillText);
            show(existing.key);
          }
          return;
        }
      }
      add(true);
    };
    window.addEventListener(ASK_EVENT, h);
    window.addEventListener(ASK_PREFILL_EVENT, hp);
    return () => {
      window.removeEventListener(ASK_EVENT, h);
      window.removeEventListener(ASK_PREFILL_EVENT, hp);
    };
  }, [add, show]);

  // Alt+1…9 picks a tab, Alt+T opens one, Alt+W closes the one in front. Ctrl+T / Ctrl+W do the same when you're in
  // the panel, or on a screen with no tabs of its own (everything but the Notebook).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (closingRef.current) return;
      const k = tabShortcut(e);
      if (k && (inAskPanel() || !isWorkbenchPath(appPath()))) {
        e.preventDefault();
        if (k === "new") add();
        else if (k === "close") byHand.current(activeRef.current);
        else {
          const list = tabsRef.current;
          const target = k.pick === 9 ? list[list.length - 1] : list[k.pick - 1];
          if (target) show(target.key);
        }
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const n = /^Digit([1-9])$/.exec(e.code)?.[1];
      if (n && tabsRef.current[Number(n) - 1]) show(tabsRef.current[Number(n) - 1].key);
      else if (e.code === "KeyT") add();
      else if (e.code === "KeyW") byHand.current(activeRef.current);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [show, add, close]);

  useEffect(() => {
    strip.current?.querySelector<HTMLElement>("[aria-selected=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active, tabs.length]);

  // Desktop resize from the left edge, rAF-coalesced directly on DOM with zero App re-renders or localStorage writes during drag.
  const [resizing, setResizing] = useState(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const panelBodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => () => resizeCleanupRef.current?.(), []);

  const vv = useVisualViewport(phone);
  // A desktop window too narrow for the page and the panel side by side: the panel lies over the page.
  const cramped = useNarrow(720);
  const dockedDesktop = !phone && !cramped;
  // A window made smaller since the width was set still leaves the page its share.
  const panel = useRef<HTMLDivElement>(null);
  const { room, roomRef } = usePanelRoom(panel, width);
  const shown = panelWidth(width, room);
  useEffect(() => {
    if (!phone && !cramped && !resizing && shown !== width) setWidth(shown);
  }, [phone, cramped, resizing, shown, width, setWidth]);

  const applyLivePanelWidth = useCallback(
    (w: number) => {
      if (dockedDesktop && panel.current) {
        panel.current.style.setProperty("--ap-w", `${w}px`);
        const shellRoot = panel.current.closest<HTMLElement>("[data-shell-root]");
        if (shellRoot) shellRoot.style.setProperty("--agent-offset", `${w}px`);
      } else if (cramped && panelBodyRef.current) {
        panelBodyRef.current.style.width = `${w}px`;
      }
    },
    [dockedDesktop, cramped],
  );

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    resizeCleanupRef.current?.();
    setResizing(true);
    const stop = startDragResize({
      startCoord: e.clientX,
      startSize: shown,
      direction: -1,
      clamp: (raw) => panelWidth(raw, roomRef.current),
      cursor: "col-resize",
      onFrame: applyLivePanelWidth,
      onCommit: (finalSize) => {
        if (resizeCleanupRef.current === stop) resizeCleanupRef.current = null;
        setResizing(false);
        setWidth(finalSize);
      },
      onCancel: (startSize) => {
        if (resizeCleanupRef.current === stop) resizeCleanupRef.current = null;
        applyLivePanelWidth(startSize);
        setResizing(false);
      },
    });
    resizeCleanupRef.current = stop;
  };

  // Mount at width 0 so heavy CodeMirror/chat mount completes before frame 1 of the dock slide (no forced sync layout read).
  const skipIntro = !animateOpen || prefersReducedMotion();
  const [entered, setEntered] = useState(skipIntro);
  const [settled, setSettled] = useState(skipIntro);
  useEffect(() => {
    if (entered) return;
    pulseShellMotion(300);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [entered]);
  useEffect(() => {
    if (closing) pulseShellMotion(240);
  }, [closing]);

  const isDockOpen = entered && !closing;
  const isDockSettled = settled && isDockOpen;
  useEffect(() => {
    if (!dockedDesktop || !isDockOpen) {
      if (settled && !isDockOpen) setSettled(false);
      return;
    }
    if (settled) return;
    const id = setTimeout(() => setSettled(true), 340);
    return () => clearTimeout(id);
  }, [dockedDesktop, isDockOpen, settled]);

  return (
    <div
      ref={panel}
      className={dockedDesktop ? "agent-panel-slot" : "contents"}
      style={dockedDesktop ? ({ "--ap-w": `${shown}px` } as CSSProperties) : undefined}
      data-open={dockedDesktop && isDockOpen ? "" : undefined}
      data-settled={dockedDesktop && isDockSettled ? "" : undefined}
      data-resizing={dockedDesktop && resizing ? "" : undefined}
      aria-hidden={dockedDesktop ? presenceProps?.["aria-hidden"] : undefined}
      inert={dockedDesktop ? presenceProps?.inert : undefined}
      onTransitionEnd={
        dockedDesktop
          ? (e) => {
              if (e.target === e.currentTarget && e.propertyName === "width" && isDockOpen) setSettled(true);
            }
          : undefined
      }
    >
      <div
        ref={panelBodyRef}
        role="complementary"
        aria-label={t("agent.panel.ariaLabel")}
        data-agent-panel
        className={cn(
          "achat flex flex-col text-foreground",
          phone
            ? "agent-sheet-in fixed inset-x-0 top-0 z-50 h-dvh pt-[env(safe-area-inset-top)]"
            : cramped
              ? "agent-panel-in fixed top-0 right-0 z-40 h-dvh max-w-full bg-background shadow-[-1px_0_0_var(--et-hairline),-4px_0_12px_-2px_rgb(0_0_0/0.22),-10px_0_20px_-8px_rgb(0_0_0/0.18)]"
              : "relative",
        )}
        style={phone ? (vv ? { height: vv.h, top: vv.top } : undefined) : cramped ? { width: shown } : undefined}
        {...(dockedDesktop ? undefined : presenceProps)}
      >
      {!phone && <div onPointerDown={startResize} onDoubleClick={() => setWidth(428)} data-agent-resize className="absolute inset-y-0 -left-1 z-10 w-2 cursor-col-resize" aria-hidden />}
      <div className="mt-2 flex h-10 shrink-0 items-center gap-1 px-3 phone:mt-1" data-agent-tabs>
        {phone && (
          <RoundButton label={t("agent.close")} onClick={onClose}>
            <ChevronLeft />
          </RoundButton>
        )}
        <div ref={strip} role="tablist" aria-label={t("agent.chats")} className="achat-tabs flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.map((tab, i) => {
            const meta = metas[tab.key];
            const on = tab.key === active;
            const name = meta?.title || t("agent.newChat");
            return (
              <ContextMenu key={tab.key}>
              <ContextMenuTrigger asChild>
              <div className={cn("achat-tab group/tab", on && "is-on")} data-chat-tab={tab.key}>
                <button type="button" role="tab" aria-selected={on} title={i < 9 ? `${name} (Alt+${i + 1})` : name} onPointerDown={(e) => startDrag(tab, e)} onClick={() => show(tab.key)} onAuxClick={(e) => e.button === 1 && closeByHand(tab.key)} className="achat-tab-main outline-ring focus-visible:outline-2">
                  {meta?.busy ? <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" aria-label={t("agent.tabs.workingAria")} /> : <AgentAvatar profile={profileFrom(profiles, meta?.profile ?? null)} size={18} />}
                  <span className="truncate">{name}</span>
                  {unread[tab.key] && !on && <i className="achat-tab-dot" aria-label={t("agent.tabs.newReplyAria")} />}
                </button>
                <button type="button" aria-label={t("agent.tabs.closeTabAria", { name })} onClick={() => closeByHand(tab.key)} className="achat-tab-x outline-ring focus-visible:outline-2">
                  <X className="size-3" />
                </button>
              </div>
              </ContextMenuTrigger>
              {!phone && (
                <ContextMenuContent className="w-52" onCloseAutoFocus={(e) => e.preventDefault()}>
                  <ContextMenuItem onSelect={() => openAsPage(tab)}>{t("agent.tabs.openAsPage")}</ContextMenuItem>
                  <ContextMenuItem onSelect={() => closeByHand(tab.key)}>{t("agent.close")}</ContextMenuItem>
                </ContextMenuContent>
              )}
              </ContextMenu>
            );
          })}
          {/* Right after the last tab, where a browser has it; it stays in reach when the tabs fill the row. */}
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={t("agent.newChat")} onClick={() => add()} className="achat-tab-add outline-ring focus-visible:outline-2">
                <Plus className="size-4" strokeWidth={2.2} />
              </button>
            </TooltipTrigger>
            <TooltipContent>{t("agent.tabs.newTabTip")} <span className="opacity-60">Alt+T</span></TooltipContent>
          </Tooltip>
        </div>
        {!phone && (
          <RoundButton label={t("agent.close")} tip={<>{t("agent.close")} <span className="opacity-60">Esc</span></>} onClick={onClose}>
            <ChevronsRight />
          </RoundButton>
        )}
      </div>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {tabs.filter((t) => mountedTabs.has(t.key)).map((t) => (
          <ChatTab key={t.key} tab={t} active={t.key === active} closing={closing} ask={askTab.current === t.key} phone={phone} onClose={onClose} onChanged={onChanged} onMeta={onMeta} onConv={onConv} onPick={onPick} onDeleted={onDeleted} onOpenNew={openInTab} />
        ))}
      </div>
      </div>
    </div>
  );
}

const SIDEBAR_KEY = "etude.agent.sidebar";
const SIDEBAR_EVENT = "etude:chat-sidebar";
/** Prefill text queued for an existing restored tab that has not lazily mounted its ChatTab yet. */
const pendingTabPrefills = new Map<string, string>();
/** Whether the chats' sidebar is open: one answer for every chat on this device, remembered across reloads.
 *  Subscribes ONLY when `enabled` is true so docked desktop chats don't react to floating-panel sidebar toggles. */
function useChatSidebar(enabled: boolean): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => (enabled ? localStorage.getItem(SIDEBAR_KEY) === "1" : false));
  useEffect(() => {
    if (!enabled) return;
    setOpen(localStorage.getItem(SIDEBAR_KEY) === "1");
    const h = () => setOpen(localStorage.getItem(SIDEBAR_KEY) === "1");
    window.addEventListener(SIDEBAR_EVENT, h);
    return () => window.removeEventListener(SIDEBAR_EVENT, h);
  }, [enabled]);
  const set = useCallback((v: boolean) => {
    localStorage.setItem(SIDEBAR_KEY, v ? "1" : "0");
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }, []);
  return [open, set];
}

/** Isolates static conversation history from streaming tail updates and composer draft keystrokes. */
const StaticMessageHistory = memo(function StaticMessageHistory({
  messages,
  convId,
  hasLive,
  busy,
  onUndo,
  onEdit,
}: {
  messages: Message[];
  convId: string;
  hasLive: boolean;
  busy: boolean;
  onUndo(m: Message): void;
  onEdit(m: Message, text: string): boolean;
}) {
  return (
    <>
      {messages.map((m, i) => (
        <MessageView key={m.id} m={m} conv={convId} last={i === messages.length - 1 && !hasLive} onUndo={onUndo} onEdit={busy ? undefined : onEdit} />
      ))}
    </>
  );
});

/** One tab of the panel: a chat of its own, which keeps working while another tab is in front. */
const ChatTab = memo(function ChatTab({ tab, active, closing = false, ask, phone, docked = false, onClose, onChanged, onMeta, onConv, onPick, onDeleted, onOpenNew }: {
  tab: PanelTab;
  active: boolean;
  /** The host Ask panel is playing its slide-out exit animation: keep visual layout intact, disable hotkeys/input. */
  closing?: boolean;
  /** Open among the Notebook's pages instead of in the panel: it's always drawn, its pane decides if it's seen. */
  docked?: boolean;
  /** Made for something another screen asked: it takes that as its first message. */
  ask: boolean;
  phone: boolean;
  onClose(): void;
  onChanged(final: boolean): void;
  onMeta(key: string, meta: TabMeta): void;
  onConv(key: string, conv: string | null): void;
  /** A chat picked from the history: true when another tab already has it (that tab comes forward). */
  onPick(conv: string): boolean;
  onDeleted(conv: string): void;
  /** Opens a chat in a tab of its own (the side panel). */
  onOpenNew?(conv: string): void;
}) {
  const { t } = useI18n();
  const interactive = active && !closing;
  const store = useMemo<ConvStore>(() => ({ get: () => tab.conv, set: (id) => onConv(tab.key, id) }), [tab.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // A side chat (/btw): in Etudex, a tab beside this chat (a new pane on its right when it's alone); in the panel, a tab of its own.
  const onSide = useCallback(
    (side: Conversation, from: string) => {
      if (docked) {
        const key = tabKey();
        const chat = { key, conv: side.id };
        const meta = { title: side.title, profile: side.profile, busy: true };
        const ex = etudexSide();
        if (ex?.openBeside) {
          ex.openBeside(chat, meta, from);
          return;
        }
        if (ex) {
          ex.open(chat, meta);
          return;
        }
      }
      if (onOpenNew) onOpenNew(side.id);
      else chatToPanel({ key: tabKey(), conv: side.id });
    },
    [docked, onOpenNew],
  );
  const chat = useAgentChat({ onClose, onChanged, takeAsk: ask ? "mount" : false, store, active: interactive, lastWith: false, onSide });
  const { convs, conv, profile, profiles, busy, live, scroller, logRef, fileInput, stick, lastScrollTop, openConv, addFiles, answer, undo, edit, removeConv, touchConv, pickProfile, notConfigured, messages, empty, suggest, prefill, loadList } = chat;
  const queryItems = useMemo(() => buildQueryRailEntries(messages, live?.user), [messages, live?.user]);
  const stopStick = useCallback(() => {
    stick.current = false;
  }, [stick]);
  const richSend = notConfigured || busy || !chat.ready ? undefined : suggest;
  const host = useMemo(() => ({ conv: conv?.id ?? "", send: richSend, docked: !!docked }), [conv?.id, richSend, docked]);
  const title = conv?.title || "";
  useEffect(() => onMeta(tab.key, { title, profile: profile.id, busy: busy || chat.bgTasks.length > 0 }), [tab.key, title, profile.id, busy, chat.bgTasks.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Coming to the front: its history catches up with the other tabs (composer stays passive unless it has a draft).
  useEffect(() => {
    if (!active) return;
    loadList();
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  // Prefill routed to this already-open conversation tab from another screen (e.g. Home -> Ask card).
  useEffect(() => {
    const queued = pendingTabPrefills.get(tab.key);
    if (queued !== undefined) {
      pendingTabPrefills.delete(tab.key);
      if (queued) chat.setText(queued);
      requestAnimationFrame(() => chat.input.current?.focus());
    }
    const onTabPrefill = (e: Event) => {
      const d = (e as CustomEvent<{ key: string; text: string }>).detail;
      if (!d || d.key !== tab.key) return;
      if (d.text) chat.setText(d.text);
      requestAnimationFrame(() => chat.input.current?.focus());
    };
    window.addEventListener(TAB_PREFILL_EVENT, onTabPrefill);
    return () => window.removeEventListener(TAB_PREFILL_EVENT, onTabPrefill);
  }, [tab.key, chat.setText, chat.input]);
  const remove = async (id: string) => {
    if (!(await removeConv(id))) return;
    onDeleted(id);
    announceChat({ deleted: id });
  };
  // A chat renamed, pinned or deleted elsewhere (the Notebook's list, another tab): this one catches up.
  useEffect(() => {
    const h = (e: Event) => {
      const c = (e as CustomEvent<ChatChange>).detail;
      if ("deleted" in c) {
        if (conv?.id === c.deleted) openConv(null);
      } else if (c.conv.id === conv?.id) touchConv(c.conv as Conversation);
      loadList();
    };
    window.addEventListener(CHAT_CHANGED_EVENT, h);
    return () => window.removeEventListener(CHAT_CHANGED_EVENT, h);
  }, [conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // In the Notebook, the app sidebar's list of chats asks this tab to show a chat or start one.
  useEffect(() => {
    if (!docked) return;
    const take = () => {
      const r = takeChatRequest(tab.key);
      if (!r) return;
      if ("with" in r) pickProfile(r.with);
      else openConv(r.open);
    };
    take();
    const h = (e: Event) => (e as CustomEvent<string>).detail === tab.key && take();
    window.addEventListener(CHAT_REQUEST_EVENT, h);
    return () => window.removeEventListener(CHAT_REQUEST_EVENT, h);
  }, [docked, tab.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dragging, setDragging] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  // Docked chats on desktop use the main sidebar's Agents hover/click flyout; only the floating right-side Ask panel keeps its own inline chat sidebar.
  const useInlineSidebar = !docked || phone;
  const [side, setSide] = useChatSidebar(useInlineSidebar);
  const [roomy, setRoomy] = useState(true);
  useEffect(() => {
    if (!useInlineSidebar) return;
    const el = panel.current;
    if (!el || phone) return void setRoomy(false);
    const apply = (w: number) => {
      const next = w >= 720;
      setRoomy((prev) => (prev === next ? prev : next));
    };
    apply(el.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentBoxSize?.[0]?.inlineSize ?? el.clientWidth;
      apply(w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [phone, useInlineSidebar]);
  const sideOpen = useInlineSidebar && side && (active || docked);
  // Keep the sidebar mounted briefly while closing so it slides shut smoothly instead of vanishing on one frame.
  const [sideMounted, setSideMounted] = useState(sideOpen);
  const [sideVisible, setSideVisible] = useState(sideOpen);
  useEffect(() => {
    if (sideOpen) {
      setSideMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setSideVisible(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setSideVisible(false);
    const timer = window.setTimeout(() => setSideMounted(false), 185);
    return () => window.clearTimeout(timer);
  }, [sideOpen]);
  useEffect(() => {
    if (sideOpen) loadList();
  }, [sideOpen, conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ctrl+Shift+S opens and closes it from inside this chat.
  useEffect(() => {
    if (!interactive && !docked) return;
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.altKey || e.code !== "KeyS") return;
      const a = document.activeElement;
      if (!panel.current || !(a && panel.current.contains(a))) return;
      e.preventDefault();
      if (docked && !phone) {
        window.dispatchEvent(new Event(SHOW_CHATS_EVENT));
        return;
      }
      setSide(!side);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [interactive, side, docked]); // eslint-disable-line react-hooks/exhaustive-deps

  const bgPresence = usePresence(chat.bgTasks.length > 0, EXIT_MS.bar);
  const shownBgTasks = useRetainedValue(chat.bgTasks.length > 0 ? chat.bgTasks : null, bgPresence.mounted) ?? [];

  const [coinFlipping, setCoinFlipping] = useState(false);
  const quietEmpty = !notConfigured && empty && (!(profile?.banner && profile.available) || coinFlipping);
  const emptyToday = useAgentToday(quietEmpty);
  useLayoutEffect(() => {
    if (panel.current) panel.current.inert = !interactive && !docked;
  }, [interactive, docked]);

  return (
    <ProfileContext.Provider value={profile}>
    {chat.consentDialog}
    <div
      ref={panel}
      role="tabpanel"
      data-agent-tab={active ? "on" : "off"}
      data-chat={conv?.id ?? ""}
      aria-hidden={(!active && !docked) || undefined}
      className={cn(
        "flex min-h-0 flex-1",
        active || docked ? "relative" : "pointer-events-none invisible absolute inset-0 -z-10",
        dragging && "outline-2 -outline-offset-2 outline-ring/60",
      )}
      onDragOver={(e) => {
        if (!notConfigured && e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!panel.current?.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        addFiles([...e.dataTransfer.files]);
      }}
    >
      {sideMounted && !roomy && (
        <div
          className={cn("csb-scrim", sideVisible && "is-open")}
          aria-hidden
          onClick={() => setSide(false)}
        />
      )}
      {sideMounted && (
        <div className={cn("csb-shell", !roomy && "is-overlay", sideVisible && "is-open")} aria-hidden={!sideVisible || undefined}>
          <ChatSidebar
            convs={convs}
            profiles={profiles.profiles}
            active={conv?.id ?? null}
            current={profile}
            overlay={!roomy}
            onClose={() => setSide(false)}
            onPick={(id) => void (!onPick(id) && openConv(id))}
            onNew={() => openConv(null)}
            onNewWith={pickProfile}
            onDelete={remove}
            onRenamed={(c) => {
              touchConv(c);
              announceChat({ conv: c });
            }}
            onOpenNew={onOpenNew}
            onSettings={openAgentSettings}
          />
        </div>
      )}

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      {useInlineSidebar ? (
        <div className="achat-bar" data-chat-bar>
          <Tooltip disabled={sideOpen && roomy}>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("agent.chats")}
                aria-pressed={side}
                aria-hidden={(sideOpen && roomy) || undefined}
                tabIndex={sideOpen && roomy ? -1 : 0}
                onClick={() => setSide(!side)}
                className={cn("csb-icon csb-toggle outline-ring focus-visible:outline-2", sideOpen && roomy && "is-hidden")}
                data-chat-sidebar-toggle
              >
                <SidebarIcon className="size-[19px]" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{t("agent.chats")} <span className="opacity-60">Ctrl+Shift+S</span></TooltipContent>
          </Tooltip>
          <div className="min-w-0 flex-1" />
          {bgPresence.mounted && shownBgTasks.length > 0 && (
            <div className="et-bar" style={{ "--et-bar-y": "6px" } as CSSProperties} {...bgPresence.props}>
              <BackgroundTasksBar tasks={shownBgTasks} />
            </div>
          )}
        </div>
      ) : (
        bgPresence.mounted && shownBgTasks.length > 0 && (
          <div className="achat-bg-float et-bar" style={{ "--et-bar-y": "6px" } as CSSProperties} data-chat-bar {...bgPresence.props}>
            <BackgroundTasksBar tasks={shownBgTasks} />
          </div>
        )
      )}
      <div className="relative flex min-h-0 flex-1 flex-col" data-agent-empty={quietEmpty ? "" : undefined}>
      <div className={cn("relative min-h-0", quietEmpty ? "flex-[1_1_auto]" : "flex-1")}>
        <div aria-hidden data-agent-fade className={cn("achat-top-fade pointer-events-none absolute inset-x-0 top-0 z-[4] h-7 transition-opacity duration-200", scrolled ? "opacity-100" : "opacity-0")} />
        <div
          ref={scroller}
          data-agent-scroll
          className={cn("flex h-full flex-col overflow-y-auto px-4 pt-3 phone:px-3.5", queryItems.length >= 2 && "pr-7 phone:pr-3.5", quietEmpty ? "pb-0" : "pb-14")}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (el.clientHeight === 0) return;
            const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
            if (gap < 40) stick.current = true;
            else if (el.scrollTop < lastScrollTop.current) stick.current = false;
            lastScrollTop.current = el.scrollTop;
            setScrolled(el.scrollTop > 4);
          }}
        >
          {empty && !notConfigured && (
            <div className="mx-auto flex w-full max-w-[608px] flex-1 flex-col">
              <EmptyState onPick={prefill} onFile={() => fileInput.current?.click()} today={emptyToday} seedKey={conv?.id ?? "new"} onPickProfile={pickProfile} flipping={coinFlipping} onFlipChange={setCoinFlipping} />
            </div>
          )}
          {!empty && (
            <RichContext.Provider value={host}>
            <YouContext.Provider value>
                <div
                  ref={logRef}
                  className="mx-auto flex w-full max-w-[608px] flex-col gap-3"
                  data-agent-log
                  onCopy={(e) => {
                    const sel = window.getSelection();
                    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
                    const range = sel.getRangeAt(0);
                    if (!rangeHasKatex(range)) return;
                    const clean = extractRangeText(range);
                    if (!clean) return;
                    e.preventDefault();
                    e.clipboardData.setData("text/plain", clean);
                  }}
                >
                  {conv && <StaticMessageHistory messages={messages} convId={conv.id} hasLive={!!live} busy={busy || notConfigured} onUndo={undo} onEdit={edit} />}
                  {live && (
                    <>
                      {live.user && <MessageView m={live.user} conv={conv?.id ?? ""} launch />}
                      <LiveView live={live} onAnswer={answer} />
                    </>
                  )}
                </div>
            </YouContext.Provider>
            </RichContext.Provider>
          )}
          <AgentLaunchpad chat={chat} onSetup={() => { if (phone) onClose(); openAiSettings(); }} />
        </div>
        {!notConfigured && !empty && active && (
          <SelectionReplyPill logRef={logRef} scrollerRef={scroller} onReply={chat.replyTo} />
        )}
        {!empty && active && queryItems.length >= 2 && (
          <QueryRail items={queryItems} scrollerRef={scroller} onBeforeJump={stopStick} />
        )}
      </div>

      {!notConfigured && <div
        data-agent-composer-wrap
        className={cn(
          "mx-auto w-full shrink-0 px-4 phone:px-3.5",
          quietEmpty
            ? "max-w-[608px] py-0"
            : "max-w-[640px] pt-1 pb-[max(0.65rem,env(safe-area-inset-bottom))] phone:pb-[max(0.5rem,env(safe-area-inset-bottom))]",
        )}
      >
        <Composer chat={chat} phone={phone} active={active} onDelete={conv ? () => remove(conv.id) : undefined} />
      </div>}
      {quietEmpty && (
        <div
          data-ask-starter-chips
          className="agent-empty-links mx-auto flex w-full max-w-[608px] flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pt-7 phone:gap-x-2.5 phone:px-3.5 phone:pt-6"
        >
          {([
            ["agent.starter.notesToCardsShort", "agent.starter.notesToCards"],
            ["agent.starter.quizWeakShort", "agent.starter.quizWeak"],
            ["agent.starter.explainVisualShort", "agent.starter.explainVisual"],
          ] as const).map(([labelKey, promptKey], i) => (
            <Fragment key={promptKey}>
              {i > 0 && <span aria-hidden className="agent-empty-dot size-[3px] shrink-0 rounded-full bg-muted-foreground/75" />}
              <button
                type="button"
                data-suggestion
                onClick={() => prefill(t(promptKey))}
                className="inline-flex min-h-[30px] max-w-full cursor-pointer items-center rounded-[5px] px-0.5 text-[13px] font-[475] tracking-[-0.008em] text-[color-mix(in_oklab,var(--foreground)_68%,transparent)] transition-colors outline-ring hover:text-foreground focus-visible:outline-2 pointer-coarse:min-h-[38px] phone:text-[12.5px]"
              >
                <span className="truncate">{t(labelKey)}</span>
              </button>
            </Fragment>
          ))}
        </div>
      )}
      {quietEmpty && <div className="mt-2.5 min-h-0 flex-[1.15_1_auto] shrink-0" />}
      </div>
      </div>
    </div>
    </ProfileContext.Provider>
  );
});

const LazyNewItemDialog = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));

/** Keep history and the unsent chat draft in place. Opening the manual editor never creates a chat. */
function AgentLaunchpad({ chat, onSetup }: { chat: ReturnType<typeof useAgentChat>; onSetup(): void }) {
  const { t } = useI18n();
  const { readiness, empty, profiles, profile, pickProfile } = chat;
  const [loading, setLoading] = useState(false);
  const [editor, setEditor] = useState<{ decks: string[]; types: TypeSummary[] } | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const makeCard = async () => {
    setLoading(true);
    try {
      const [decks, types] = await Promise.all([api.decks(), api.types()]);
      setEditor({ decks: decks.filter((d) => !d.archived).map((d) => d.name), types });
      setEditorOpen(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  const { status } = readiness;
  const retryable = status === "error" || status === "unavailable";
  const button = "h-auto min-h-11 max-w-full rounded-full px-4 py-2 whitespace-normal";
  return (
    <>
      {status !== "ready" && (
        <div data-agent-readiness={status} className={cn("mx-auto flex w-full shrink-0 flex-col items-center text-center", empty ? "my-auto max-w-sm gap-4 py-6" : "mt-6 max-w-[608px] gap-2 border-t pt-4")}>
          {status === "loading" ? (
            <span role="status" className="text-sm text-muted-foreground">{t("decks.common.loading")}</span>
          ) : (
            <>
              {empty && <Logo className="size-11" />}
              <p role="status" className={cn("text-pretty", empty ? "text-base leading-6" : "text-sm text-muted-foreground")}>{t("wave1.optionalAi")}</p>
              <div className="flex w-full flex-wrap items-center justify-center gap-2">
                {retryable && <Button className={button} onClick={readiness.retry}>{t(status === "error" ? "settings.spelling.retry" : "wave1.reconnect")}</Button>}
                <Button variant={retryable ? "ghost" : "default"} className={button} onClick={onSetup}>{t("wave1.setupAi")}</Button>
                <Button variant="outline" className={button} disabled={loading} onClick={makeCard}>{t("wave1.makeCard")}</Button>
              </div>
              {(status === "off" || status === "unconfigured") && <LaunchpadAgents profile={profile} onConnected={() => pickProfile(profile.id)} />}
              {status !== "off" && profiles.profiles.length > 1 && <AgentSwitcher current={profile} onPick={pickProfile} className="min-h-11" />}
            </>
          )}
        </div>
      )}
      {editor && (
        <Suspense fallback={null}>
          <LazyNewItemDialog open={editorOpen} {...editor} onOpenChange={setEditorOpen} onCreated={announceDataChange} />
        </Suspense>
      )}
    </>
  );
}

const EMPTY_VOICE_BARS = new Array<number>(96).fill(0);

/** Floating "Reply" pill over selected text in a chat reply: captures clean text (preserving KaTeX as $...$) and
 *  attaches it as a quoted excerpt in the composer so the user can immediately write their follow-up query. */
function SelectionReplyPill({
  logRef,
  scrollerRef,
  onReply,
}: {
  logRef: React.RefObject<HTMLDivElement | null>;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  onReply(text: string): void;
}) {
  const [pop, setPop] = useState<{ x: number; y: number; flip: boolean; text: string } | null>(null);
  const replyRef = useRef(onReply);
  replyRef.current = onReply;

  useEffect(() => {
    let raf = 0;
    let dragging = false;
    const hide = () => setPop(null);
    const insideAllowed = (node: Node | null, log: HTMLElement): boolean => {
      if (!node || !log.contains(node)) return false;
      const el = node instanceof Element ? node : node.parentElement;
      if (!el) return false;
      if (el.closest("input, textarea, button, [contenteditable='true']")) return false;
      return !!el.closest("[data-agent-reply], [data-agent-user]");
    };
    const compute = () => {
      raf = 0;
      if (dragging) return hide();
      const log = logRef.current;
      if (!log || !log.isConnected) return hide();
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return hide();
      if (!insideAllowed(sel.anchorNode, log) || !insideAllowed(sel.focusNode, log)) return hide();
      const range = sel.getRangeAt(0);
      const text = extractRangeText(range);
      if (!text) return hide();
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      const box = rects[0] ?? range.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) return hide();
      // Keep the pill within the visible scroll box vertically.
      const scRect = scrollerRef.current?.getBoundingClientRect();
      if (scRect && (box.bottom < scRect.top || box.top > scRect.bottom)) return hide();
      const midX = Math.max(52, Math.min(window.innerWidth - 52, box.left + box.width / 2));
      const flip = box.top < 52;
      const y = flip ? box.bottom + 8 : box.top - 8;
      setPop({ x: Math.round(midX), y: Math.round(y), flip, text });
    };
    const schedule = () => {
      if (dragging) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(compute);
    };
    const onSelectionChange = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) hide();
      else if (!dragging) schedule();
    };
    const onPointerDown = (e: Event) => {
      if ((e.target as Element | null)?.closest?.("[data-agent-sel-reply]")) return;
      dragging = true;
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      hide();
    };
    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      schedule();
    };
    const onBlur = () => {
      dragging = false;
      hide();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    const sc = scrollerRef.current;
    window.addEventListener("mouseup", onPointerUp);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("keyup", schedule);
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    sc?.addEventListener("scroll", hide, { passive: true });
    window.addEventListener("resize", hide, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("mouseup", onPointerUp);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("keyup", schedule);
      document.removeEventListener("selectionchange", onSelectionChange);
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
      sc?.removeEventListener("scroll", hide);
      window.removeEventListener("resize", hide);
    };
  }, [logRef, scrollerRef]);

  const selPresence = usePresence(Boolean(pop), EXIT_MS.pop);
  const shownPop = useRetainedValue(pop, selPresence.mounted);

  if (!selPresence.mounted || !shownPop) return null;
  return createPortal(
    <div
      data-agent-sel-reply
      className={cn("achat-sel-reply", shownPop.flip && "is-below")}
      style={{ left: shownPop.x, top: shownPop.y }}
      onMouseDown={(e) => e.preventDefault()}
      {...selPresence.props}
    >
      <button
        type="button"
        className="achat-sel-reply-btn"
        onClick={() => {
          const picked = shownPop.text;
          setPop(null);
          window.getSelection()?.removeAllRanges();
          replyRef.current(picked);
        }}
      >
        <CornerDownRight className="size-3.5 shrink-0" strokeWidth={2} />
        <span>Reply</span>
      </button>
    </div>,
    document.body,
  );
}

/** Horizontally scrollable session status rail below the composer, with edge fade when overflowing. */
function ComposerControlsBar({
  left,
  right,
  hasLeft,
  onBlankClick,
  dimmed,
}: {
  left: React.ReactNode;
  right: React.ReactNode;
  hasLeft: boolean;
  onBlankClick: (e: React.MouseEvent) => void;
  dimmed?: boolean;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<{ l: boolean; r: boolean }>({ l: false, r: false });

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => {
      const realOverflow = el.scrollWidth - el.clientWidth > 4;
      const l = realOverflow && el.scrollLeft > 3;
      const r = realOverflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 3;
      setOver((prev) => (prev.l === l && prev.r === r ? prev : { l, r }));
    };
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 4) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        el.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const c of el.children) ro.observe(c);
    const mo = new MutationObserver(() => {
      ro.disconnect();
      ro.observe(el);
      for (const c of el.children) ro.observe(c);
      measure();
    });
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      el.removeEventListener("scroll", measure);
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  return (
    <div className={cn("achat-ctl is-below", dimmed && "pointer-events-none opacity-45")} onClick={onBlankClick}>
      <div
        ref={stripRef}
        data-agent-ctl-scroll
        className={cn("achat-ctl-scroll", over.l && "fade-l", over.r && "fade-r")}
        onClick={onBlankClick}
      >
        {left}
      </div>
      {hasLeft && <span aria-hidden className="achat-ctl-sep" />}
      <div className="achat-ctl-meta">{right}</div>
    </div>
  );
}

/** The message box: clean input pill with attachments, mic and send inside, and a scrollable faded control strip below. */
export function Composer(props: React.ComponentProps<typeof ReadyComposer>) {
  return props.chat.notConfigured ? null : <ReadyComposer {...props} />;
}

function ReadyComposer({ chat, phone, compact = false, below = false, active: _active = true, onDelete }: { chat: ReturnType<typeof useAgentChat>; phone: boolean; /** Narrow (the mini chat): the pills shrink to their icons when there are several. */ compact?: boolean; /** Compact mini-chat variant (no mic button, send hides when empty). */ below?: boolean; /** Whether this chat tab is currently in front. */ active?: boolean; onDelete?(): void }) {
  const { t } = useI18n();
  const { conv, models, model, profile, pickProfile, showModel, text, setText, quote, setQuote, atts, setAtts, busy, input, fileInput, pickModel, cwd, pickCwd, recentFolders, addFiles, send, stop, steer, canSteer, suggest, rename, notConfigured, messages, canSend, controls, commands, askCommands, pickControl, usage, reloadModels, reloadControls, live } = chat;
  useEffect(() => {
    if (text.startsWith("/") && !/\s/.test(text)) askCommands();
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const slash = useSlashMenu({ commands, text, setText, run: busy ? null : suggest, focus: () => input.current?.focus() });
  const planItem = live?.items.find((i) => i.type === "plan");
  const planBar = planItem?.type === "plan" && planItem.entries.length > 0 ? <PlanBar entries={planItem.entries} /> : null;
  const sendText = useReadableOn("--highlight");
  const fun = useFunMode();
  const [sttModel, setSttModel] = useState<string | null>(() => getSavedSttModel());
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const [fsHost, setFsHost] = useState<HTMLDivElement | null>(null);
  const [fsDragging, setFsDragging] = useState(false);
  const fsVv = useVisualViewport(phone && expanded);
  const fsKbOpen = Boolean(phone && fsVv && typeof window !== "undefined" && fsVv.h < window.innerHeight - 100);
  const [caret, setCaret] = useState(0);
  const [composerFocused, setComposerFocused] = useState(false);
  const [hasSelection, setHasSelection] = useState(false);
  const [composing, setComposing] = useState(false);
  const [dismissedSpell, setDismissedSpell] = useState<Set<string>>(() => new Set());
  const [acceptFlash, setAcceptFlash] = useState<SpellAcceptFlash | null>(null);
  const spellStageRef = useRef<ComposerSpellFieldHandle>(null);
  const lastAcceptedRef = useRef<{ original: string; suggestion: string; start: number; end: number } | null>(null);
  const applyingSpellRef = useRef(false);
  const flashIdRef = useRef(0);
  useEffect(() => {
    if (!_active) setExpanded(false);
  }, [_active]);
  useEffect(() => {
    if (!text) {
      setDismissedSpell((prev) => (prev.size ? new Set() : prev));
      setAcceptFlash(null);
      lastAcceptedRef.current = null;
    }
  }, [text]);
  useEffect(() => {
    if (!acceptFlash) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const timer = setTimeout(() => setAcceptFlash(null), reduced ? 220 : 420);
    return () => clearTimeout(timer);
  }, [acceptFlash]);
  const spellPrefs = useSpellPrefs();
  const spellSuppressed = !composerFocused || !!notConfigured || voiceState !== "idle" || slash.open || hasSelection || composing || !spellPrefs.enabled;
  const spellCorrection = useComposerSpellcheck({
    text,
    caret,
    active: !spellSuppressed,
    dismissed: dismissedSpell,
  });
  const acceptSpell = useCallback(() => {
    if (!spellCorrection) return;
    const { text: nextText, caret: nextCaret } = applyComposerCorrection(text, caret, spellCorrection);
    const nextEnd = spellCorrection.start + spellCorrection.suggestion.length;
    spellStageRef.current?.captureGhost("accept");
    lastAcceptedRef.current = {
      original: spellCorrection.original.toLowerCase(),
      suggestion: spellCorrection.suggestion,
      start: spellCorrection.start,
      end: nextEnd,
    };
    flashIdRef.current += 1;
    setAcceptFlash({ start: spellCorrection.start, end: nextEnd, id: flashIdRef.current });

    const el = input.current;
    if (el) {
      applyingSpellRef.current = true;
      try {
        el.replaceRange(spellCorrection.start, spellCorrection.end, spellCorrection.suggestion, nextCaret);
      } finally {
        applyingSpellRef.current = false;
      }
    } else {
      setText(nextText);
    }
    setCaret(nextCaret);
    setHasSelection(false);
  }, [spellCorrection, text, caret, setText, input]);
  const dismissSpell = useCallback(() => {
    if (!spellCorrection) return;
    spellStageRef.current?.captureGhost("dismiss");
    const key = spellCorrection.original.toLowerCase();
    setDismissedSpell((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, [spellCorrection]);
  const [voiceAction, setVoiceAction] = useState<"stop" | "send">("stop");
  const [voiceBars, setVoiceBars] = useState<number[]>(EMPTY_VOICE_BARS);
  const [voiceDialogOpen, setVoiceDialogOpen] = useState(false);
  const [voiceStartOnPick, setVoiceStartOnPick] = useState(false);
  const voiceConsent = useAiConsent();
  const activeRecRef = useRef<ActiveRecording | null>(null);
  const startingRecRef = useRef(false);
  const recMountedRef = useRef(true);
  const recGenRef = useRef(0);
  const lastBarTickRef = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;

  const handleSelectSttModel = useCallback((id: string) => {
    saveSttModel(id);
    setSttModel(id);
  }, []);

  const cancelDictation = useCallback(() => {
    recGenRef.current += 1;
    startingRecRef.current = false;
    activeRecRef.current?.cancel();
    activeRecRef.current = null;
    setVoiceBars(EMPTY_VOICE_BARS);
    setVoiceState("idle");
  }, []);

  useEffect(() => {
    recMountedRef.current = true;
    return () => {
      recMountedRef.current = false;
      recGenRef.current += 1;
      startingRecRef.current = false;
      activeRecRef.current?.cancel();
      activeRecRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (voiceState !== "recording") return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        cancelDictation();
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [voiceState, cancelDictation]);

  const beginRecording = useCallback(async () => {
    if (voiceState !== "idle" || startingRecRef.current || activeRecRef.current) return;
    startingRecRef.current = true;
    const gen = ++recGenRef.current;
    try {
      lastBarTickRef.current = 0;
      setVoiceBars(EMPTY_VOICE_BARS);
      const rec = await startVoiceRecording((lvl) => {
        if (!recMountedRef.current || recGenRef.current !== gen) return;
        const now = performance.now();
        if (now - lastBarTickRef.current < 58) return;
        lastBarTickRef.current = now;
        setVoiceBars((prev) => [...prev.slice(1), lvl]);
      });
      if (!recMountedRef.current || recGenRef.current !== gen) {
        rec.cancel();
        return;
      }
      activeRecRef.current = rec;
      input.current?.blur();
      setVoiceState("recording");
    } catch (e) {
      if (recMountedRef.current && recGenRef.current === gen) {
        toast.error("Couldn't start dictation", { description: (e as Error).message || "Microphone access was denied." });
      }
    } finally {
      if (recGenRef.current === gen) {
        startingRecRef.current = false;
      }
    }
  }, [voiceState, input]);

  const startDictation = useCallback((modelOverride?: string, confirmed = false) => {
    const chosen = modelOverride || sttModel;
    if (!chosen) {
      setVoiceStartOnPick(true);
      setVoiceDialogOpen(true);
      return;
    }
    if (voiceState !== "idle") return;
    const provider = confirmed ? null : sttProviderId(chosen, getSavedLocalSttUrl());
    if (provider) {
      voiceConsent.confirm([provider], () => void beginRecording());
      return;
    }
    void beginRecording();
  }, [sttModel, voiceState, voiceConsent, beginRecording]);

  const transcribePayload = useCallback(async (payload: { data: string; format: string }, chosen: string, autoSend: boolean) => {
    setVoiceState("transcribing");
    try {
      const transcript = await transcribeAudio({ ...payload, model: chosen });
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      if (transcript) {
        const combined = textRef.current.trim() ? `${textRef.current.trimEnd()} ${transcript}` : transcript;
        if (autoSend && !busy) {
          setExpanded(false);
          suggest(combined);
        } else {
          setText(combined);
          requestAnimationFrame(() => input.current?.focus());
        }
      } else {
        toast("No speech detected");
      }
    } catch (e) {
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) {
        voiceConsent.confirm([provider], () => void transcribePayload(payload, chosen, autoSend), true);
        return;
      }
      const err = e as Error & { needsKey?: boolean };
      if (err.needsKey) {
        toast.error("Add your OpenRouter API key to dictate");
        setVoiceStartOnPick(true);
        setVoiceDialogOpen(true);
      } else {
        toast.error("Transcription failed", {
          description: err.message,
          action: {
            label: "Switch model",
            onClick: () => {
              setVoiceStartOnPick(false);
              setVoiceDialogOpen(true);
            },
          },
        });
      }
    }
  }, [setText, input, busy, suggest, voiceConsent]);

  const finishDictation = useCallback(async (autoSend = false) => {
    const rec = activeRecRef.current;
    if (!rec) return;
    activeRecRef.current = null;
    setVoiceAction(autoSend ? "send" : "stop");
    setVoiceState("transcribing");
    const payload = await rec.stop().catch(() => null);
    if (!payload) {
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      toast("Didn't catch any audio");
      return;
    }
    const chosen = sttModel || RECOMMENDED_STT_IDS[0];
    await transcribePayload(payload, chosen, autoSend);
  }, [sttModel, transcribePayload]);

  const toggleDictation = useCallback(() => {
    if (voiceState === "recording") {
      void finishDictation(false);
      return;
    }
    if (voiceState === "transcribing") return;
    if (!sttModel) {
      setVoiceStartOnPick(true);
      setVoiceDialogOpen(true);
      return;
    }
    void startDictation(sttModel);
  }, [voiceState, finishDictation, sttModel, startDictation]);

  const handlePrimarySubmit = useCallback(() => {
    if (voiceState === "recording") cancelDictation();
    if (canSteer) {
      setExpanded(false);
      void steer();
    } else if (canSend) {
      setExpanded(false);
      void send();
    }
  }, [canSteer, canSend, voiceState, cancelDictation, steer, send]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        if (
          voiceDialogOpen ||
          voiceState === "recording" ||
          document.querySelector("[data-voice-dialog], [role=dialog][data-state=open]:not([data-agent-composer-fullscreen]):not([data-minimi-chat]), [role=alertdialog][data-state=open]")
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setExpanded(false);
        return;
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handlePrimarySubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, voiceDialogOpen, voiceState, handlePrimarySubmit]);

  // What the ring's card says about this chat.
  const external = profile.brain.kind === "external";
  const facts = useMemo<SessionFacts>(() => {
    const replies = messages.filter((m) => m.role === "assistant").map((m) => m.content as AssistantContent);
    return {
      title: conv?.title ?? "",
      started: conv?.created ?? null,
      workedMs: replies.reduce((a, c) => a + (c.ms || 0), 0),
      turns: replies.length,
      tools: replies.reduce((a, c) => a + c.items.filter((i) => i.type === "tool" && !i.lookup).length, 0),
      served: replies[replies.length - 1]?.model ?? "",
      folder: external && profile.available ? (cwd ?? profile.setup?.cwd ?? "~") : undefined,
    };
  }, [messages, conv?.title, conv?.created, external, profile.available, profile.setup?.cwd, cwd]);
  const pillControls = useMemo(
    () =>
      controls
        .filter((c) => c.category === "harness" || c.category === "model" || c.category === "thought_level" || c.category === "mode")
        .map((c) => ({ id: c.id, category: c.category, control: localizedModelControl(c, external, t) })),
    [controls, external, t],
  );
  const pillPickers = useMemo(() => {
    const map = new Map<string, (v: string) => void>();
    for (const item of pillControls) map.set(item.id, (v: string) => pickControl(item.id, v));
    return map;
  }, [pillControls, pickControl]);
  const extraControls = useMemo(
    () => (external ? controls.filter((c) => c.category !== "harness" && c.category !== "model" && c.category !== "thought_level" && c.category !== "mode") : EMPTY_CONTROLS),
    [controls, external],
  );
  const filePicker = <input ref={fileInput} type="file" multiple hidden accept={NATIVE_ATTACH} onChange={(e) => (addFiles([...(e.target.files ?? [])]), (e.target.value = ""))} />;
  const actionMode: "steer" | "stop" | "send" = canSteer ? "steer" : busy && chat.sideQuestion === null ? "stop" : "send";
  const showPrimary = canSteer || busy || canSend;
  const primaryAria =
    actionMode === "steer"
      ? t("agent.composer.steerAria")
      : actionMode === "stop"
        ? t("agent.composer.stopAria")
        : t("agent.composer.sendAria");
  const primaryDisabled = !showPrimary || (actionMode === "stop" && !!chat.live?.lost);

  const attachButton = (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t("agent.composer.attachAria")}
                  tabIndex={0}
                  disabled={!!notConfigured}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInput.current?.click();
                  }}
                  className="achat-ring grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-ring hover:text-foreground focus-visible:outline-2 disabled:opacity-40 pointer-coarse:size-9"
                >
                  <Plus className="size-[18px]" strokeWidth={2.2} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("agent.composer.attachTip")}</TooltipContent>
            </Tooltip>
  );
  const primaryModelItem = useMemo(() => pillControls.find((c) => c.category === "model") ?? null, [pillControls]);
  const sessionControls = useMemo(() => pillControls.filter((c) => c.category !== "model"), [pillControls]);
  const hasFolderControl = external && profile.available;
  const hasSessionLeft = sessionControls.length > 0 || hasFolderControl;

  const miniLeftOptions = (
    <>
            <AgentSwitcher current={profile} onPick={pickProfile} disabled={busy} avatar={false} compact={compact && pillControls.length > 1} className={PILL} />
            {showModel && <ModelPicker models={models} value={model} onPick={pickModel} className={PILL} onReload={reloadModels} />}
            {pillControls.map((item) => (
              <ControlPicker key={item.id} control={item.control} onPick={pillPickers.get(item.id)!} disabled={busy && item.category !== "thought_level"} onReload={item.category === "model" ? reloadControls : undefined} />
            ))}
            {hasFolderControl && (
              <FolderPicker value={cwd} defaultCwd={profile.setup?.cwd ?? null} recent={recentFolders} onPick={pickCwd} disabled={busy} />
            )}
    </>
  );
  const sessionLeftOptions = (
    <>
            {sessionControls.map((item) => (
              <ControlPicker key={item.id} control={item.control} onPick={pillPickers.get(item.id)!} disabled={busy && item.category !== "thought_level"} />
            ))}
            {hasFolderControl && (
              <FolderPicker value={cwd} defaultCwd={profile.setup?.cwd ?? null} recent={recentFolders} onPick={pickCwd} disabled={busy} />
            )}
    </>
  );
  const localProgress = useLocalProgress(busy, model, controls);
  const rightMetaOptions = (
    <>
            <PermissionPicker external={external ? profile.name : undefined} />
            <ContextRing usage={usage} facts={facts} extra={extraControls} onPick={pickControl} onRename={conv ? rename : undefined} onDelete={onDelete} onSettings={openAiSettings} busy={busy} localProgress={localProgress} />
    </>
  );
  const micButton = (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Voice dictation"
                  disabled={!!notConfigured}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleDictation();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setVoiceStartOnPick(false);
                    setVoiceDialogOpen(true);
                  }}
                  className="achat-ring grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-ring transition-colors hover:text-foreground focus-visible:outline-2 disabled:opacity-40 pointer-coarse:size-9"
                >
                  <Mic className="size-[16.5px]" strokeWidth={1.95} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{sttModel ? "Dictate (right-click to change voice model)" : "Set up voice dictation"}</TooltipContent>
            </Tooltip>
  );
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const expandShortcut = isMac ? "⌘⇧E" : "Ctrl+Shift+E";
  const sendShortcut = isMac ? "⌘↵" : "Ctrl+↵";
  // One persistent circular primary action button across Send / Stop / Steer.
  const sendButton = (
            <Tooltip disabled={!canSteer && !expanded}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={primaryAria}
                  tabIndex={showPrimary ? 0 : -1}
                  disabled={primaryDisabled}
                  data-agent-steer-send={actionMode === "steer" ? "" : undefined}
                  data-action-mode={actionMode}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (actionMode === "stop") stop();
                    else handlePrimarySubmit();
                  }}
                  style={showPrimary ? { color: sendText } : undefined}
                  className={cn(
                    "achat-send grid size-8 shrink-0 place-items-center rounded-full outline-ring focus-visible:outline-2 pointer-coarse:size-9",
                    showPrimary ? "bg-highlight" : below ? "is-below-hidden pointer-events-none bg-highlight" : "is-idle",
                    showPrimary && actionMode === "stop" && !!chat.live?.lost && "opacity-35",
                  )}
                >
                  <span className="achat-send-glyphs" aria-hidden="true">
                    <span className={cn("achat-send-glyph", actionMode === "send" && "is-on")}>
                      <ArrowUp className="size-[18px]" strokeWidth={2.2} />
                    </span>
                    <span className={cn("achat-send-glyph", actionMode === "steer" && "is-on")}>
                      <CornerUpRight className="size-[17px]" strokeWidth={2.2} />
                    </span>
                    <span className={cn("achat-send-glyph", actionMode === "stop" && "is-on")}>
                      <Square className="size-[13px] fill-current" />
                    </span>
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {canSteer ? t("agent.composer.steerTip", { name: profile.name }) : <>{primaryAria} <span className="opacity-60">{sendShortcut}</span></>}
              </TooltipContent>
            </Tooltip>
  );
  const focusOnBlank = (e: React.MouseEvent) => e.target === e.currentTarget && input.current?.focus();
  const labelName = askName(profile, fun);
  const showExpandButton = canExpand && voiceState === "idle" && !expanded;
  const hasTopMeta = Boolean(quote) || atts.length > 0;

  const handleEditorChange = useCallback(
    (nextVal: string, meta: { from: number; to: number; isUndo: boolean }) => {
      setComposerFocused(true);
      if (!applyingSpellRef.current) {
        if (meta.isUndo && lastAcceptedRef.current) {
          const last = lastAcceptedRef.current;
          const restored = nextVal.slice(last.start, last.start + last.original.length).toLowerCase();
          if (restored === last.original) {
            setDismissedSpell((prev) => {
              if (prev.has(last.original)) return prev;
              const next = new Set(prev);
              next.add(last.original);
              return next;
            });
            lastAcceptedRef.current = null;
            setAcceptFlash(null);
          }
        }
        if (acceptFlash) {
          if (meta.from < acceptFlash.end || nextVal.slice(0, acceptFlash.end) !== textRef.current.slice(0, acceptFlash.end)) {
            setAcceptFlash(null);
          }
        }
      }
      setText(nextVal);
      if (!applyingSpellRef.current) {
        setCaret(meta.from);
        setHasSelection(meta.from !== meta.to);
      }
    },
    [acceptFlash, setText],
  );

  const handleEditorSelection = useCallback((sel: { from: number; to: number }) => {
    if (applyingSpellRef.current) return;
    setCaret(sel.from);
    setHasSelection(sel.from !== sel.to);
  }, []);

  const handleEditorFocus = useCallback((focused: boolean) => {
    setComposerFocused(focused);
    if (!focused) {
      setHasSelection(false);
      setComposing(false);
    }
  }, []);

  const handleEditorEscape = useCallback(() => {
    if (expanded) {
      if (
        voiceDialogOpen ||
        voiceState === "recording" ||
        document.querySelector("[data-voice-dialog], [role=dialog][data-state=open]:not([data-agent-composer-fullscreen]):not([data-minimi-chat]), [role=alertdialog][data-state=open]")
      ) {
        return false;
      }
      setExpanded(false);
      return true;
    }
    if (quote && !textRef.current.trim()) {
      setQuote(null);
      return true;
    }
    return false;
  }, [expanded, voiceDialogOpen, voiceState, quote, setQuote]);

  const toggleExpand = useCallback(() => {
    setExpanded((v) => !v);
  }, []);

  const expandButton = showExpandButton ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t("agent.composer.expandAria")}
          data-agent-composer-expand
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
          }}
          className={cn("achat-expand-btn outline-ring focus-visible:outline-2", below && "is-below")}
        >
          <Maximize2 className="size-[13.5px]" strokeWidth={2} />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {t("agent.composer.expandAria")} <span className="opacity-60">{expandShortcut}</span>
      </TooltipContent>
    </Tooltip>
  ) : null;

  const editorEl = (
    <ComposerEditor
      ref={input}
      value={text}
      onChange={handleEditorChange}
      onSelectionChange={handleEditorSelection}
      onFocusChange={handleEditorFocus}
      onCompositionChange={setComposing}
      onSubmit={handlePrimarySubmit}
      onPasteFiles={addFiles}
      onSlashKeyDown={slash.onKeyDown}
      onEscape={handleEditorEscape}
      onToggleExpand={toggleExpand}
      onCanExpandChange={setCanExpand}
      expanded={expanded}
      phone={phone}
      fullscreenHost={fsHost}
      hasExpandBtn={showExpandButton && !hasTopMeta}
      placeholder={busy ? `Steer ${labelName}…` : chat.sideOf ? t("agent.btw.placeholder") : t("agent.composer.placeholder", { name: labelName })}
      ariaLabel={t("agent.composer.messageAria")}
      disabled={!!notConfigured}
      hidden={voiceState !== "idle"}
      compactStyle={below ? "below" : "card"}
      spellCorrection={spellCorrection}
      acceptFlash={acceptFlash}
      spellSuppressed={spellSuppressed}
      onAcceptSpell={acceptSpell}
      onDismissSpell={dismissSpell}
      spellStageRef={spellStageRef}
    />
  );

  const shownQuote = useRetainedValue(quote);
  const quoteBar = (
    <SmoothFold open={Boolean(quote)} unmountWhenClosed>
      {shownQuote && (
        <div data-agent-quote className="achat-quote-wrap">
          <div className="achat-quote-bar">
            <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.9} aria-hidden="true" />
            <Markdown className="achat-quote-md min-w-0 flex-1 line-clamp-2">{shownQuote}</Markdown>
            <button
              type="button"
              aria-label="Clear quote"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuote(null);
                input.current?.focus();
              }}
              className="achat-quote-x"
            >
              <X className="size-3.5" strokeWidth={2} />
            </button>
          </div>
        </div>
      )}
    </SmoothFold>
  );

  const voiceBarEl = voiceState !== "idle" ? (
    <div
      data-voice-bar
      className={cn(
        "z-10 flex items-center gap-2.5 rounded-2xl",
        expanded ? "flex-1" : "absolute inset-x-2.5 inset-y-2",
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Cancel dictation"
        disabled={voiceState === "transcribing"}
        onClick={(e) => {
          e.stopPropagation();
          cancelDictation();
        }}
        className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/[0.11] text-foreground transition-colors hover:bg-foreground/[0.18] disabled:opacity-40"
      >
        <X className="size-[16px]" strokeWidth={2.1} />
      </button>
      <div
        className="flex h-6 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden px-1"
        style={{
          WebkitMaskImage: "linear-gradient(90deg, transparent 0%, rgb(0 0 0 / 0.25) 2.5%, rgb(0 0 0 / 0.72) 5%, #000 8%, #000 92%, rgb(0 0 0 / 0.72) 95%, rgb(0 0 0 / 0.25) 97.5%, transparent 100%)",
          maskImage: "linear-gradient(90deg, transparent 0%, rgb(0 0 0 / 0.25) 2.5%, rgb(0 0 0 / 0.72) 5%, #000 8%, #000 92%, rgb(0 0 0 / 0.72) 95%, rgb(0 0 0 / 0.25) 97.5%, transparent 100%)",
        }}
        aria-hidden="true"
      >
        {voiceBars.map((lvl, idx) => {
          const h =
            voiceState === "transcribing"
              ? 4 + Math.round((Math.sin(idx * 0.6) + 1) * 2.5)
              : Math.max(4, Math.min(20, Math.round(4 + lvl * 18)));
          return (
            <span
              key={idx}
              className={cn(
                "w-[2.5px] shrink-0 rounded-full transition-[height,opacity] duration-75",
                voiceState === "transcribing"
                  ? "animate-pulse bg-foreground/55"
                  : lvl > 0.08
                    ? "bg-foreground/90"
                    : "bg-foreground/45",
              )}
              style={{ height: h }}
            />
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label="Stop and transcribe to composer"
          disabled={voiceState === "transcribing"}
          onClick={(e) => {
            e.stopPropagation();
            void finishDictation(false);
          }}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/[0.11] text-foreground transition-colors hover:bg-foreground/[0.18] disabled:opacity-50"
        >
          {voiceState === "transcribing" && voiceAction === "stop" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Square className="size-3 fill-current" />
          )}
        </button>
        <button
          type="button"
          aria-label="Transcribe and send"
          disabled={voiceState === "transcribing"}
          onClick={(e) => {
            e.stopPropagation();
            void finishDictation(true);
          }}
          style={{ color: sendText }}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-highlight transition-opacity hover:brightness-105 disabled:opacity-50"
        >
          {voiceState === "transcribing" && voiceAction === "send" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowUp className="size-[17px]" strokeWidth={2.2} />
          )}
        </button>
      </div>
    </div>
  ) : null;

  const fullscreenModal = expanded && typeof document !== "undefined"
    ? createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("agent.composer.messageAria")}
          data-state="open"
          data-agent-composer-fullscreen
          data-kb-open={fsKbOpen ? "" : undefined}
          style={phone && fsVv ? { height: fsVv.h, top: fsVv.top, bottom: "auto" } : undefined}
          className={cn("achat-fs-overlay", hasTopMeta && "has-meta", fsDragging && "outline-2 -outline-offset-2 outline-ring/60")}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setFsDragging(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setFsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setFsDragging(false);
            if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
          }}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("agent.composer.collapseAria")}
                data-agent-composer-collapse
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setExpanded(false)}
                className="achat-fs-collapse outline-ring focus-visible:outline-2"
              >
                <Minimize2 className="size-[15px]" strokeWidth={2} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">
              {t("agent.composer.collapseAria")} <span className="opacity-60">Esc</span>
            </TooltipContent>
          </Tooltip>

          <div
            className="achat-fs-body"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                e.preventDefault();
                input.current?.focusEnd();
              }
            }}
          >
            {hasTopMeta && (
              <div className="achat-fs-meta">
                {quoteBar}
                {atts.length > 0 && (
                  <div data-agent-atts className="achat-atts px-0 pt-2">
                    {atts.map((a) => (
                      <AttachmentChip key={"key" in a ? a.key : a.id} a={a} conv={conv?.id} onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined} />
                    ))}
                  </div>
                )}
              </div>
            )}
            <div
              ref={setFsHost}
              data-agent-composer-fs-host
              className="achat-fs-editor achat-cm-stage note-md-editor"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  e.preventDefault();
                  input.current?.focusEnd();
                }
              }}
            />
          </div>

          <div className={cn("achat-fs-dock", voiceState !== "idle" && "is-voice")}>
            {slash.menu}
            {voiceState !== "idle" ? (
              voiceBarEl
            ) : (
              <>
                {attachButton}
                {!below && micButton}
                {sendButton}
              </>
            )}
          </div>
        </div>,
        document.body,
      )
    : null;

  if (below) {
    return (
      <div className="achat-composer-below">
        {planBar}
        <div
          data-agent-composer
          className="mchat-pill achat-composer is-below relative"
          onClick={(e) => {
            if (e.target === e.currentTarget) input.current?.focus();
          }}
        >
          {filePicker}
          {!expanded && slash.menu}
          {!expanded && quoteBar}
          {!expanded && atts.length > 0 && (
            <div data-agent-atts className="achat-atts">
              {atts.map((a) => (
                <AttachmentChip key={"key" in a ? a.key : a.id} a={a} conv={conv?.id} onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined} />
              ))}
            </div>
          )}
          <div className="relative flex items-end gap-0.5 px-1.5 py-1.5" onClick={focusOnBlank}>
            {attachButton}
            {editorEl}
            {expandButton}
            {sendButton}
          </div>
        </div>
        <ComposerControlsBar left={miniLeftOptions} right={rightMetaOptions} hasLeft onBlankClick={focusOnBlank} />
        {fullscreenModal}
      </div>
    );
  }

  return (
    <div className="achat-composer-below">
      {planBar}
      <div
        data-agent-composer
        className={cn("mchat-pill achat-composer is-card relative", showExpandButton && "has-expand-btn")}
        onClick={(e) => {
          if (e.target === e.currentTarget) input.current?.focus();
        }}
      >
        {filePicker}
        {!expanded && slash.menu}
        {expandButton}
        {!expanded && quoteBar}
        {!expanded && atts.length > 0 && (
          <div data-agent-atts className="achat-atts">
            {atts.map((a) => (
              <AttachmentChip key={"key" in a ? a.key : a.id} a={a} conv={conv?.id} onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined} />
            ))}
          </div>
        )}
        <div className="relative" onClick={focusOnBlank}>
          {editorEl}
          <div className={cn("achat-card-bar", voiceState !== "idle" && "pointer-events-none opacity-0")} onClick={focusOnBlank}>
            <div className="achat-card-primary" onClick={focusOnBlank}>
              {attachButton}
              <AgentSwitcher current={profile} onPick={pickProfile} disabled={busy} avatar={false} className={PILL} />
              {showModel && <ModelPicker models={models} value={model} onPick={pickModel} className={PILL} onReload={reloadModels} />}
              {primaryModelItem && (
                <ControlPicker
                  control={primaryModelItem.control}
                  onPick={pillPickers.get(primaryModelItem.id)!}
                  disabled={busy}
                  onReload={reloadControls}
                />
              )}
            </div>
            <div className="achat-card-actions">
              {micButton}
              {sendButton}
            </div>
          </div>
          {!expanded && voiceBarEl}
        </div>
      </div>
      <ComposerControlsBar left={sessionLeftOptions} right={rightMetaOptions} hasLeft={hasSessionLeft} onBlankClick={focusOnBlank} dimmed={voiceState !== "idle"} />
      {fullscreenModal}
      <VoiceDictationDialog
        open={voiceDialogOpen}
        selectedModel={sttModel}
        startOnPick={voiceStartOnPick}
        onSelectModel={handleSelectSttModel}
        onStart={(id) => startDictation(id, true)}
        onClose={() => setVoiceDialogOpen(false)}
      />
      {voiceConsent.dialog}
    </div>
  );
}
