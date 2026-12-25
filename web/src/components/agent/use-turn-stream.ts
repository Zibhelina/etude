import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { agentApi, type AgentEvent, type BackgroundTask, type Conversation, type Item, type Message, type QuestionResponse, type ToolItem } from "@/lib/agent";
import { setLocalRunningConv } from "@/lib/phone-nav";
import { isRemoteAgentConnected, remoteAgentNow } from "@/lib/remote-agent";
import { navigate } from "@/lib/router";
import { autoSync } from "@/lib/sync";
import { isLocal } from "@/lib/transport";
import { notifyEtudeAiQuotaExhausted } from "@/lib/ai-quota-toast";
import { refreshTheme } from "@/lib/theme";
import { look } from "@/lib/screen";
import { t } from "@/lib/i18n";
import { pageLabel, refreshPage, type Live } from "./helpers";
import { finishTurn, reduceTurn } from "./turn-reducer";
import type { useChatControls } from "./use-chat-controls";

interface LiveSnapshot {
  turnId: string;
  conv: string;
  items: Item[];
  changed: boolean;
  error: string | null;
  at: number;
}

const LIVE_CACHE_KEY = "etude.agent.live.v1";
const liveSnapshots = new Map<string, LiveSnapshot>();
let livePersistTimer: ReturnType<typeof setTimeout> | null = null;

function hydrateLiveSnapshots() {
  if (liveSnapshots.size > 0 || typeof sessionStorage === "undefined") return;
  try {
    const raw = sessionStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return;
    const cutoff = Date.now() - 60 * 60_000;
    for (const entry of arr) {
      if (entry && typeof entry.turnId === "string" && typeof entry.conv === "string" && Array.isArray(entry.items) && (!entry.at || entry.at > cutoff)) {
        liveSnapshots.set(entry.turnId, entry as LiveSnapshot);
      }
    }
  } catch {}
}

const SNAPSHOT_TEXT = 1200;
function trimToolItem(it: Item): Item {
  if (it.type !== "tool") return it;
  const longOutput = !!it.output && it.output.length > SNAPSHOT_TEXT;
  const longDiff = it.diffs?.some((d) => d.newText.length > SNAPSHOT_TEXT || (d.oldText?.length ?? 0) > SNAPSHOT_TEXT);
  if (!longOutput && !longDiff) return it;
  return {
    ...it,
    ...(longOutput ? { output: it.output!.slice(0, SNAPSHOT_TEXT) + "…" } : {}),
    ...(longDiff
      ? { diffs: it.diffs!.map((d) => ({ ...d, oldText: d.oldText?.slice(0, SNAPSHOT_TEXT) ?? null, newText: d.newText.slice(0, SNAPSHOT_TEXT), cut: true })) }
      : {}),
  };
}

function flushLiveSnapshotsToStorage() {
  if (livePersistTimer) {
    clearTimeout(livePersistTimer);
    livePersistTimer = null;
  }
  if (typeof sessionStorage === "undefined") return;
  try {
    const recent = [...liveSnapshots.values()]
      .sort((a, b) => b.at - a.at)
      .slice(0, 3)
      .map((s) => ({
        ...s,
        // Keep full thoughts & text, trim bulky tool outputs and diffs in sessionStorage so quota is never hit.
        items: s.items.map(trimToolItem),
      }));
    sessionStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(recent));
  } catch {}
}

function readLiveSnapshot(turnId: string): LiveSnapshot | null {
  hydrateLiveSnapshots();
  const s = liveSnapshots.get(turnId);
  if (!s) return null;
  return { ...s, items: s.items.map((it) => ({ ...it })) };
}

function saveLiveSnapshot(state: Live, flushNow = false) {
  if (!state.turnId || !state.conv) return;
  hydrateLiveSnapshots();
  liveSnapshots.set(state.turnId, {
    turnId: state.turnId,
    conv: state.conv,
    items: state.items.map((it) => ({ ...it })),
    changed: state.changed,
    error: state.error,
    at: Date.now(),
  });
  while (liveSnapshots.size > 6) {
    const oldest = [...liveSnapshots.values()].sort((a, b) => a.at - b.at)[0];
    if (!oldest) break;
    liveSnapshots.delete(oldest.turnId);
  }
  if (flushNow) flushLiveSnapshotsToStorage();
  else if (!livePersistTimer) {
    livePersistTimer = setTimeout(flushLiveSnapshotsToStorage, 300);
  }
}

function clearLiveSnapshot(turnId: string | null) {
  if (!turnId) return;
  liveSnapshots.delete(turnId);
  flushLiveSnapshotsToStorage();
}

/** The server answered that the chat is gone, as opposed to not answering. */
export const isMissing = (e: unknown) => !!e && typeof e === "object" && (e as { status?: number }).status === 404;

function retryDelay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

function sameBgTasks(a: BackgroundTask[], b: BackgroundTask[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].title !== b[i].title || a[i].startedAt !== b[i].startedAt || a[i].kind !== b[i].kind) return false;
  }
  return true;
}

export function useTurnStream({ controls, convId, setConv, setConvs, liveRef, setLive, mounted, activeRef, stick, phone, onClose, onChanged, loadList }: {
  controls: ReturnType<typeof useChatControls>;
  convId: string | null;
  setConv: React.Dispatch<React.SetStateAction<(Conversation & { messages: Message[] }) | null>>;
  setConvs: React.Dispatch<React.SetStateAction<Conversation[]>>;
  liveRef: React.RefObject<Live | null>;
  setLive: React.Dispatch<React.SetStateAction<Live | null>>;
  mounted: React.RefObject<boolean>;
  activeRef: React.RefObject<boolean>;
  stick: React.RefObject<boolean>;
  phone: boolean;
  onClose(): void;
  onChanged(final: boolean): void;
  loadList(): void;
}) {
  const { connected, connectedRef, setUsage, receiveControls, view: { profile } } = controls;
  /** Owns the active send or replay through stream recovery. */
  const sendCtl = useRef<AbortController | null>(null);
  // A turn that went on without this window (it reloaded, or lost the stream): followed from its start.
  const [resume, setResume] = useState<{ conv: string; turn: string } | null>(null);
  // Scoped to the conversation that owns them, so tasks from one chat can never leak into a new or switched chat.
  const [bgState, setBgState] = useState<{ convId: string; tasks: BackgroundTask[] }>({ convId: "", tasks: [] });
  /** The reply this window is sending, while its stream is open. */
  const sending = useRef<Live | null>(null);
  /**
   * Opening another chat (or a new one) while a reply is being written: the reply goes on on the server and shows
   * in its own chat when you go back (picked up like after a reload); this window lets go of it.
   */
  const leaveReply = () => {
    const curLive = liveRef.current;
    if (curLive?.turnId && curLive.conv) saveLiveSnapshot(curLive, true);
    const s = sending.current;
    if (s) {
      saveLiveSnapshot(s, true);
      s.detached = true;
    }
    sending.current = null;
    sendCtl.current?.abort();
    sendCtl.current = null;
    setLive(null);
    setResume(null);
  };
  useEffect(() => {
    const onHide = () => {
      if (liveRef.current) saveLiveSnapshot(liveRef.current, true);
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      if (liveRef.current) saveLiveSnapshot(liveRef.current, true);
      sendCtl.current?.abort();
    };
  }, []);

  // Watch live background tasks (ACP background tool calls, Hermes subagents & shell jobs, Claude Code background commands & monitors) for any open external chat.
  const isExternalChat = profile.brain.kind === "external";
  const bgTasks = convId && isExternalChat && bgState.convId === convId ? bgState.tasks : [];
  useEffect(() => {
    if (!connected || !convId || !isExternalChat) {
      setBgState((prev) => (prev.convId === "" && prev.tasks.length === 0 ? prev : { convId: "", tasks: [] }));
      return;
    }
    const ctl = new AbortController();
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
        await retryDelay(3000, ctl.signal);
      }
    };
    void loop();
    return () => ctl.abort();
  }, [connected, convId, isExternalChat]);

  // Following a turn that went on without this window: seed immediately from any cached snapshot so
  // switching chats or reloading never wipes initial reasoning traces, then reconcile cleanly with replay.
  useEffect(() => {
    if (!connected || !resume) return;
    const ctl = new AbortController();
    const cached = readLiveSnapshot(resume.turn);
    const state: Live = {
      turnId: resume.turn,
      user: null,
      items: cached ? cached.items : [],
      changed: cached?.changed ?? false,
      error: cached?.error ?? null,
      conv: resume.conv,
    };
    setLive({ ...state, items: [...state.items] });
    setLocalRunningConv(resume.conv, true);
    stick.current = true;
    const { onEvent: handle, cancelRefresh, syncToolIndex } = turnEvents(state, true);
    sendCtl.current = ctl;
    let ended = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    // Stage replay events separately so an in-flight replay never blanks cached traces or fires 400+ renders.
    let replaying = true;
    let replayState: Live = { ...state, items: [] };
    let replayFlushTimer: ReturnType<typeof setTimeout> | null = null;
    const clearReplayTimer = () => {
      if (replayFlushTimer) {
        clearTimeout(replayFlushTimer);
        replayFlushTimer = null;
      }
    };
    const commitReplay = () => {
      clearReplayTimer();
      if (!replaying) return;
      replaying = false;
      if (replayState.items.length > 0 && (replayState.items.length >= state.items.length || state.items.length === 0)) {
        state.items = replayState.items.slice();
        syncToolIndex();
      }
      if (replayState.changed) state.changed = true;
      if (replayState.error) state.error = replayState.error;
      saveLiveSnapshot(state);
      if (mounted.current && !state.detached) setLive({ ...state, items: [...state.items] });
    };
    void (async () => {
      let found = false;
      try {
        found = await agentApi.follow(
          resume.turn,
          (e, replay) => {
            if (ctl.signal.aborted) return;
            if (e.type === "done") {
              commitReplay();
              ended = true;
              setResume((r) => (r === resume ? null : r));
              handle(e, replay);
              return;
            }
            if (replay && replaying) {
              const next = reduceTurn(replayState, e, true);
              if (next !== replayState) {
                replayState = next;
                if (e.type === "changed" || e.type === "error") return;
                clearReplayTimer();
                replayFlushTimer = setTimeout(commitReplay, 45);
                return;
              }
              handle(e, true);
              return;
            }
            if (replaying) commitReplay();
            handle(e, replay);
          },
          ctl.signal,
        );
      } catch {} finally {
        commitReplay();
        cancelRefresh();
      }
      if (ctl.signal.aborted || ended || !mounted.current) return;
      // Over before it could be followed, or the stream broke: read what's saved, and follow again if it's still going.
      const c = await savedAfterBreak(resume.conv, state, ctl.signal);
      if (ctl.signal.aborted || !mounted.current) return;
      if (c?.running) {
        saveLiveSnapshot(state, true);
        const turn = c.running;
        retryTimer = setTimeout(() => !ctl.signal.aborted && mounted.current && setResume({ conv: resume.conv, turn }), found ? 300 : 1500);
        return;
      }
      ended = true;
      clearLiveSnapshot(state.turnId);
      setLocalRunningConv(resume.conv, false);
      setResume((r) => (r === resume ? null : r));
      setLive((l) => (l?.turnId === state.turnId && !l.user ? null : l));
      if (c) setConv((cur) => (cur?.id === c.id ? c : cur));
      if (state.changed) refreshPage(onChanged, true);
      if (isLocal() && isRemoteAgentConnected()) void autoSync();
    })();
    return () => {
      clearReplayTimer();
      if (!ended) saveLiveSnapshot(state, true);
      ctl.abort();
      if (sendCtl.current === ctl) sendCtl.current = null;
      if (retryTimer) clearTimeout(retryTimer);
      cancelRefresh();
      if (!ended && mounted.current) setLive((l) => (l?.turnId === state.turnId && !l.user ? null : l));
    };
  }, [connected, resume]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * What a turn's events do to the chat, kept in `state`. A replayed event (picking a turn up after a reload) only
   * redraws: it doesn't navigate or refresh the page again.
   */
  const turnEvents = (state: Live, resumed = false) => {
    let rafId = 0;
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    // O(1) index of tool items by ID so rapid tool bursts never linearly scan `state.items`.
    const toolIndex = new Map<string, number>();
    const syncToolIndex = () => {
      toolIndex.clear();
      for (let i = 0; i < state.items.length; i++) {
        const it = state.items[i];
        if (it.type === "tool") toolIndex.set(it.id, i);
      }
    };
    syncToolIndex();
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
      saveLiveSnapshot(state);
      if (mounted.current && !state.detached) setLive({ ...state });
    };
    // Coalesce high-frequency streamed text/thought/tool deltas to one commit per display frame (or 150ms when backgrounded).
    const scheduleBump = () => {
      saveLiveSnapshot(state);
      if (!mounted.current || state.detached || rafId || hiddenTimer) return;
      if (document.visibilityState === "visible" && activeRef.current) {
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          if (mounted.current && !state.detached) setLive({ ...state });
        });
      } else {
        hiddenTimer = setTimeout(() => {
          hiddenTimer = null;
          if (mounted.current && !state.detached) setLive({ ...state });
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
      Object.assign(state, reduceTurn(state, e, resumed, toolIndex));
      const tool = e.type === "tool_start" || e.type === "tool_end" || e.type === "confirm";
      if (tool && !toolIndex.has(e.item.id)) toolIndex.set(e.item.id, state.items.length - 1);
      const coalesce = e.type === "text" || e.type === "thought" || (tool && e.type !== "confirm" && e.item.status !== "waiting");
      switch (e.type) {
        case "start":
          state.conv = e.conversation.id;
          setLocalRunningConv(e.conversation.id, true);
          setConvs((cs) => [e.conversation, ...cs.filter((c) => c.id !== e.conversation.id)]);
          setConv((c) => (c && mine(c) ? { ...c, title: e.conversation.title, autoTitle: e.conversation.autoTitle } : c));
          break;
        case "ui":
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
          if (replay) break;
          refreshTheme();
          if (pendingRefresh) clearTimeout(pendingRefresh);
          pendingRefresh = setTimeout(() => {
            pendingRefresh = null;
            if (mounted.current && !state.detached) void refreshPage(onChanged, false);
          }, 700);
          break;
        case "error":
          if (!replay) notifyEtudeAiQuotaExhausted(e.error);
          break;
        case "usage":
          if (!state.detached) setUsage(e.usage);
          return;
        case "controls":
          if (state.detached) return;
          receiveControls(e.controls);
          return;
        case "tasks":
          if (!state.detached && state.conv) {
            const cid = state.conv;
            setBgState((prev) => (prev.convId === cid && sameBgTasks(prev.tasks, e.tasks) ? prev : { convId: cid, tasks: e.tasks }));
          }
          return;
        case "look":
          // The model asked to see the screen: answer from this window, not part of the chat.
          if (!replay && state.turnId) {
            const turnId = state.turnId;
            void look(e.mode).then((r) => agentApi.look(turnId, e.id, r)).catch(() => {});
          }
          return;
        case "done":
          cancelRefresh();
          clearLiveSnapshot(state.turnId);
          setLocalRunningConv(state.conv ?? null, false);
          if (isLocal() && isRemoteAgentConnected()) void autoSync();
          if (state.detached) {
            if (state.changed) refreshPage(onChanged, true);
            loadList();
            return;
          }
          setConv((c) => (c && mine(c) ? { ...c, messages: finishTurn(c.messages, state.user, e.message) } : c));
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
    return { onEvent, cancelRefresh, syncToolIndex };
  };

  /** False when this window let go of the send before the server confirmed it: the message may not have arrived. */
  const runTurn = async (id: string, body: Parameters<typeof agentApi.send>[1] & { replace?: number }): Promise<boolean> => {
    const { replace } = body;
    stick.current = true;
    const state: Live = { turnId: null, user: null, items: [], changed: false, error: null, conv: id };
    setLive({ ...state });
    setLocalRunningConv(id, true);
    sending.current = state;
    sendCtl.current?.abort();
    const ctl = new AbortController();
    sendCtl.current = ctl;
    const { onEvent: handle, cancelRefresh } = turnEvents(state);
    ctl.signal.addEventListener("abort", cancelRefresh, { once: true });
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
    try {
      await agentApi.send(id, body, onEvent, ctl.signal);
    } catch (e) {
      if (ctl.signal.aborted || !mounted.current) return !!state.turnId;
      if (!state.turnId) {
        ended = true;
        setLocalRunningConv(id, false);
        setLive(null);
        throw e;
      }
    } finally {
      cancelRefresh();
      ctl.signal.removeEventListener("abort", cancelRefresh);
      // Retain the controller through recovery so switching chats can still detach this turn.
      if (!ended && !state.detached && !ctl.signal.aborted && mounted.current) {
        const c = await savedAfterBreak(id, state, ctl.signal);
        if (mounted.current && !state.detached && !ctl.signal.aborted) {
          if (c?.running) {
            saveLiveSnapshot(state, true);
            setConv(c);
            setResume({ conv: id, turn: c.running });
          } else {
            setLocalRunningConv(id, false);
            clearLiveSnapshot(state.turnId);
            setLive(null);
            if (c) setConv(c);
          }
        }
      }
      if (sendCtl.current === ctl) sendCtl.current = null;
      if (sending.current === state) sending.current = null;
    }
    return !!state.turnId || !ctl.signal.aborted;
  };

  /**
   * A reply's stream broke. What it wrote stays on screen until the server answers again (it may be restarting), then
   * the chat as the server has it comes back: the reply saved as far as it got, or still running. Null when the
   * server stayed away, the chat was deleted, or `signal` gave up.
   */
  const savedAfterBreak = async (id: string, state: Live, signal: AbortSignal) => {
    for (let i = 0; i < 200 && mounted.current && !signal.aborted; i++) {
      const beforeRemote = remoteAgentNow();
      if (beforeRemote.url && beforeRemote.status !== "connected") {
        if (i === 1) {
          state.lost = true;
          setLive((l) => (l && l.turnId === state.turnId ? { ...l, lost: true } : l));
        }
        await retryDelay(i < 30 ? 500 : 3000, signal);
        continue;
      }
      let gone = false;
      const c = await agentApi.get(id, true).catch((e) => {
        gone = isMissing(e);
        return null;
      });
      const afterRemote = remoteAgentNow();
      if (afterRemote.url && afterRemote.status !== "connected") {
        // Don't mistake a local fallback snapshot for the remote turn finishing while the host is offline.
        if (i === 1) {
          state.lost = true;
          setLive((l) => (l && l.turnId === state.turnId ? { ...l, lost: true } : l));
        }
        await retryDelay(i < 30 ? 500 : 3000, signal);
        continue;
      }
      if (c || gone || signal.aborted || !mounted.current) return c;
      if (i === 1) {
        state.lost = true;
        setLive((l) => (l && l.turnId === state.turnId ? { ...l, lost: true } : l));
      }
      await retryDelay(i < 30 ? 500 : 3000, signal);
    }
    return null;
  };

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

  const answerQuestion = useCallback(async (item: ToolItem, response: QuestionResponse) => {
    const turnId = liveRef.current?.turnId;
    if (!connectedRef.current || !turnId) return false;
    try {
      await agentApi.answerQuestion(turnId, item.id, response);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }, []);

  return { sending, runTurn, leaveReply, setResume, resume, setBgState, bgTasks, stop, answer, answerQuestion };
}
