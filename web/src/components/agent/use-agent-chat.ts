import { suppressScrollbar } from "@/lib/scrollbar";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { formatQuotedMessage } from "@/lib/selection-text";
import { agentApi, agentKeptSession, btwQuestion, type Attachment, type Conversation, type Message, type UserContent } from "@/lib/agent";
import { setActivePhoneConvId, setLocalRunningConv } from "@/lib/phone-nav";
import { REMOTE_AGENT_EVENT, remoteAgentNow } from "@/lib/remote-agent";
import { appPath } from "@/lib/router";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import { holdReload } from "@/lib/live-reload";
import { refreshTheme } from "@/lib/theme";
import { isPhone, usePhone } from "@/lib/device";
import { currentView } from "@/lib/screen";
import { asksAiConsent, consentProvider, useAiConsent } from "@/components/ai-consent";
import { useChatControls } from "./use-chat-controls";
import { useChatDraft, type Draft } from "./use-chat-draft";
import { isMissing, useTurnStream } from "./use-turn-stream";
import type { DictationOwner } from "@/lib/use-dictation";
import { announceChat } from "@/lib/agent-dock";
import {
  ASK_EVENT,
  ASK_PREFILL_EVENT,
  chatToPanel,
  peekAsked,
  peekAskedPrefill,
  takeAsked,
  takeAskedPrefill,
} from "@/lib/agent-events";
import { t } from "@/lib/i18n";
import { CONV_KEY, refreshPage, tabKey, type Live } from "./helpers";

/** Where a chat remembers which conversation it has open: one place for the mini chat, one per tab in the panel. */
export interface ConvStore {
  get(): string | null;
  set(id: string | null): void;
}
const LAST_CONV: ConvStore = { get: () => localStorage.getItem(CONV_KEY), set: (id) => (id ? localStorage.setItem(CONV_KEY, id) : localStorage.removeItem(CONV_KEY)) };
const EMPTY_MESSAGES: Message[] = [];

/** One Ask Etude conversation: history, model, composer, attachments and the live turn. The side panel and Minimi's mini chat share it. */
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
  // The iPhone app asks before a message goes to a provider the person hasn't agreed to (render `consentDialog`).
  const consent = useAiConsent();
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const convRef = useRef(conv);
  convRef.current = conv;
  const [live, setLive] = useState<Live | null>(null);
  const liveRef = useRef(live);
  liveRef.current = live;
  const openSeq = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      openSeq.current++;
    };
  }, []);
  const creating = useRef<Promise<Conversation> | null>(null);
  const starting = useRef(false);
  const afterReply = useRef<{ text: string; quote: string | null; files: Attachment[] } | null>(null);
  const [opening, setOpening] = useState(() => !!store.get());
  const openingRef = useRef(opening);
  const scroller = useRef<HTMLDivElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const lastScrollTop = useRef(0);

  const scrollToBottom = useCallback(() => {
    const el = scroller.current;
    if (!el || el.clientHeight === 0) return;
    suppressScrollbar(el);
    el.scrollTop = el.scrollHeight;
    lastScrollTop.current = el.scrollTop;
  }, []);

  const loadList = useCallback(() => agentApi.list().then((r) => setConvs(r.conversations)).catch(() => {}), []);

  const settings = useChatControls({ conv, convRef, setConv, convs, setConvs, opening, lastWith, mounted, openSeq, liveRef });
  const { connected, connectedRef, model, setModel, setNextProfile, picks, picksRef, setPicks, setOffered,
    controlsSeq, skipControlsFor, pendingCwdRef, resetFolder, cwdWrites, reconcileFolder, refreshRemote, view: { profile, readiness, notConfigured, unavailable } } = settings;
  const stream = useTurnStream({
    controls: settings, convId: conv?.id ?? null, setConv, setConvs, liveRef, setLive, mounted, activeRef, stick, phone, onClose, onChanged, loadList,
  });
  const { sending, setResume, resume, setBgState, bgTasks, stop, answer, answerQuestion } = stream;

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
    resetFolder();
    kept.current.set(c.id);
    setActivePhoneConvId(c.id);
    loadList();
    return c.id;
  };

  const draftState = useChatDraft({ convId: conv?.id ?? null, connected, mounted, openSeq, ensureConv });
  const { switchDraft, stashDraft, clearSideQuestion, nextUploadKey, forgetDraft, hasOtherDrafts, view: { text, setText, quote, setQuote, atts, setAtts, ready, input } } = draftState;
  const busy = !!live;
  const leaveReply = (next: string | null) => {
    if (next || convRef.current) controlsSeq.current++;
    stream.leaveReply();
    switchDraft(openingRef.current ? null : convRef.current?.id ?? null, next);
    resetFolder();
    creating.current = null;
    starting.current = false;
    afterReply.current = null;
    autoSend.current = false;
    pendingSend.current = null;
  };

  const [convLoading, setConvLoading] = useState<boolean>(() => !(peekAsked() && takeAsk) && !!kept.current.get());

  const openConv = useCallback(async (id: string | null) => {
    if (id && id === convRef.current?.id && !openingRef.current) return;
    const seq = ++openSeq.current;
    leaveReply(id);
    openingRef.current = !!id;
    setOpening(!!id);
    setPicks({});
    if (!id) {
      // A new chat stays with whoever you were talking to.
      if (convRef.current) setNextProfile(convRef.current.profile);
      setConvLoading(false);
      setConv(null);
      setModel(null);
      setBgState({ convId: "", tasks: [] });
      kept.current.set(null);
      setActivePhoneConvId(null);
      return;
    }
    const switching = convRef.current?.id !== id;
    if (switching) setConvLoading(true);
    setActivePhoneConvId(id);
    try {
      const pendingFolder = cwdWrites.current.get(id);
      const c = await agentApi.get(id, true);
      if (seq !== openSeq.current) return;
      setConv(c);
      if (pendingFolder) void reconcileFolder(id, pendingFolder.result);
      setModel(c.model);
      setBgState({ convId: c.id, tasks: c.tasks ?? [] });
      kept.current.set(id);
      setActivePhoneConvId(c.id);
      setLocalRunningConv(c.id, !!c.running);
      stick.current = true;
      if (c.running) setResume({ conv: c.id, turn: c.running });
    } catch (e) {
      if (seq !== openSeq.current) return;
      leaveReply(null);
      setConv(null);
      setBgState({ convId: "", tasks: [] });
      // Only a deleted chat is forgotten: after a passing failure the next start opens it again.
      kept.current.set(isMissing(e) ? null : id);
      setActivePhoneConvId(null);
    } finally {
      if (seq === openSeq.current) {
        setConvLoading(false);
        openingRef.current = false;
        setOpening(false);
      }
    }
  }, []);

  useEffect(() => {
    loadList();
    openConv((peekAsked() || peekAskedPrefill()) && takeAsk ? null : kept.current.get());
  }, []);

  // When Sync pulls remote events, refresh the conversation list and quietly sync the open chat if idle.
  useEffect(() => {
    const onSync = () => {
      const remoteState = remoteAgentNow();
      // Keep the open remote chat intact while the remote host is offline/reconnecting instead of
      // letting a local-worker fallback overwrite it with stale local data.
      if (remoteState.url && remoteState.status !== "connected") return;
      void loadList();
      const cur = convRef.current;
      if (!cur || liveRef.current || sending.current) return;
      const id = cur.id;
      void agentApi.get(id).then(
        (next) => {
          if (!mounted.current || convRef.current?.id !== id || liveRef.current || sending.current) return;
          const afterRemote = remoteAgentNow();
          if (afterRemote.url && afterRemote.status !== "connected") return;
          const prev = convRef.current;
          const changed =
            !prev ||
            prev.title !== next.title ||
            prev.updated !== next.updated ||
            !!prev.pinned !== !!next.pinned ||
            prev.profile !== next.profile ||
            prev.messages.length !== next.messages.length ||
            prev.messages.some((m, i) => {
              const n = next.messages[i];
              return !n || m.id !== n.id || m.undone !== n.undone || m.created !== n.created;
            });
          if (changed) setConv(next);
          if (next.running && !liveRef.current && !sending.current) {
            setLocalRunningConv(next.id, true);
            setResume({ conv: next.id, turn: next.running });
          }
        },
        (err) => {
          if (!mounted.current || convRef.current?.id !== id || liveRef.current || sending.current) return;
          const remoteState = remoteAgentNow();
          if (isMissing(err) && !(remoteState.url && remoteState.status !== "connected")) {
            setConv(null);
            setBgState({ convId: "", tasks: [] });
            kept.current.set(null);
            setActivePhoneConvId(null);
          }
        },
      );
    };
    window.addEventListener(SYNC_RECEIVED_EVENT, onSync);
    return () => window.removeEventListener(SYNC_RECEIVED_EVENT, onSync);
  }, [loadList]);

  // When a remote agent host connects, disconnects or reconnects, refresh conversations, models and controls.
  useEffect(() => {
    const onRemote = () => {
      const st = remoteAgentNow();
      if (st.status === "checking") return;
      // While the remote host is offline/reconnecting, keep the open remote chat intact instead of
      // letting a local-worker 404 wipe it off the screen.
      if (st.url && st.status === "offline") return;
      void loadList();
      refreshRemote();
      const cur = convRef.current;
      if (cur && !liveRef.current && !sending.current) {
        const id = cur.id;
        void agentApi.get(id, true).then(
          (next) => {
            if (!mounted.current || convRef.current?.id !== id || liveRef.current || sending.current) return;
            setConv(next);
            setBgState({ convId: next.id, tasks: next.tasks ?? [] });
            setLocalRunningConv(next.id, !!next.running);
            if (next.running) setResume({ conv: next.id, turn: next.running });
          },
          (err) => {
            if (!mounted.current || convRef.current?.id !== id || liveRef.current || sending.current || !isMissing(err)) return;
            const latestRemote = remoteAgentNow();
            if (latestRemote.url && latestRemote.status !== "connected") return;
            setConv(null);
            setBgState({ convId: "", tasks: [] });
            kept.current.set(null);
            setActivePhoneConvId(null);
          },
        );
      } else if (!cur && !openingRef.current && !liveRef.current && !sending.current) {
        const savedId = kept.current.get();
        if (savedId) void openConv(savedId);
      }
    };
    window.addEventListener(REMOTE_AGENT_EVENT, onRemote);
    return () => window.removeEventListener(REMOTE_AGENT_EVENT, onRemote);
  }, [loadList, refreshRemote, openConv]);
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
  reloadBusyRef.current = Boolean(text.trim() || quote || atts.length > 0 || live || resume || hasOtherDrafts);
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

  /** Talk to someone else: a new chat with that profile. The old one stays in the history. */
  const pickProfile = useCallback((id: string) => {
    openSeq.current++;
    if (!convRef.current) controlsSeq.current++;
    leaveReply(null);
    openingRef.current = false;
    setConvLoading(false);
    setOpening(false);
    setPicks({});
    setNextProfile(id);
    setConv(null);
    setModel(null);
    setBgState((prev) => (prev.convId === "" && prev.tasks.length === 0 ? prev : { convId: "", tasks: [] }));
    kept.current.set(null);
    setActivePhoneConvId(null);
    if (!isPhone()) requestAnimationFrame(() => input.current?.focus());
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
            if (cancelled || p[id] !== value) return p;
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
  // A request handed over by another screen (askEtude): a fresh conversation, sent once a model is known.
  // A prefill handover (prefillAskEtude): opens the target conversation (or a blank chat) and fills the composer WITHOUT auto-sending.
  const autoSend = useRef(false);
  const sendRef = useRef<() => Promise<void>>(async () => {});
  useEffect(() => {
    if (!takeAsk) return;
    const take = () => {
      const pendingAsk = takeAsked();
      if (pendingAsk != null) {
        void openConv(null);
        setText(pendingAsk);
        autoSend.current = true;
        if (!phone) requestAnimationFrame(() => input.current?.focus());
        return;
      }
      const req = takeAskedPrefill();
      if (req != null) {
        autoSend.current = false;
        void openConv(req.convId ?? null);
        if (req.text) setText(req.text);
        if (!phone) requestAnimationFrame(() => input.current?.focus());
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
    if (connected && text.trim() && !busy) void sendRef.current();
  }, [text, readiness.status, connected, busy]);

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
    const seq = openSeq.current;
    const current = () => mounted.current && seq === openSeq.current && convRef.current?.id === parent.id;
    const draft = clearSideQuestion();
    try {
      const r = await agentApi.btw(parent.id, {
        text: q,
        ...(profile.brain.kind === "model" ? { model, ...(picks.effort ? { effort: picks.effort } : {}) } : {}),
        page: appPath() + location.search,
        view: currentView(),
      });
      if (!current() || !draft.unchanged()) return;
      announceChat({ conv: r.conversation });
      if (onSideRef.current) onSideRef.current(r.conversation, parent.id);
      else chatToPanel({ key: tabKey(), conv: r.conversation.id });
    } catch (e) {
      if (!current() || !draft.unchanged()) return;
      draft.restore();
      toast.error(t("agent.btw.failed"), { description: (e as Error).message });
    }
  };
  const canSteer = sideQuestion === null && busy && (!!text.trim() || steerAtts.length > 0) && !atts.some((a) => "uploading" in a) && !!live?.turnId && !live.lost;
  // Words an agent couldn't take mid-reply: they go as the next message, unless the box changed meanwhile.
  const steerImpl = async () => {
    if (!connectedRef.current) return;
    if (sideQuestion !== null) return askSide();
    const raw = text.trim();
    const quoted = quote;
    const msg = quoted ? formatQuotedMessage(quoted, raw) : raw;
    const turnId = live?.turnId;
    const files = steerAtts;
    if ((!msg && !files.length) || !turnId || atts.some((a) => "uploading" in a)) return;
    const seq = openSeq.current;
    const id = live?.conv ?? conv?.id;
    setText("");
    setQuote(null);
    setAtts([]);
    stick.current = true;
    const ok = await agentApi.steer(turnId, msg, files.map((a) => a.id)).then((r) => r.steered, () => false);
    if (ok || !mounted.current) return;
    if (seq !== openSeq.current) {
      if (id) stashDraft(id, { text: raw, quote: quoted, files });
      return;
    }
    setText((current) => current && raw ? `${raw}\n${current}` : current || raw);
    if (quoted) setQuote((current) => current ?? quoted);
    setAtts((x) => [...files, ...x]);
    afterReply.current = { text: raw, quote: quoted, files };
    toast(t("agent.steer.unsupported", { name: profile.name }), { description: t("agent.steer.unsupportedDesc") });
  };
  const steerRef = useRef(steerImpl);
  steerRef.current = steerImpl;
  const steer = useCallback(() => steerRef.current(), []);
  useEffect(() => {
    const kept = afterReply.current;
    if (kept == null) return;
    if (text.trim() !== kept.text || quote !== kept.quote || atts.length !== kept.files.length || atts.some((a, i) => a !== kept.files[i])) afterReply.current = null;
    else if (!busy) {
      afterReply.current = null;
      void sendRef.current();
    }
  }, [busy, text, quote, atts]);

  const sendImpl = async () => {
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
  sendRef.current = sendImpl;
  const send = useCallback(() => sendRef.current(), []);

  /** An edit of one of the user's messages: the chat goes back to just before it and the new words go in its place. The composer keeps its draft. */
  const deliver = async (msg: string, done: Attachment[], draft?: { raw: string; quoted: string | null }, replace?: number) => {
    if (!connectedRef.current || starting.current || sending.current) return;
    const seq = openSeq.current;
    const uploadsAtSend = nextUploadKey.current;
    starting.current = true;
    let id: string | null;
    const ensured = ensureConv(true);
    const created = conv ? null : creating.current;
    try {
      id = await ensured;
    } catch (e) {
      if (mounted.current && seq === openSeq.current) toast.error((e as Error).message);
      return;
    } finally {
      if (seq === openSeq.current) starting.current = false;
    }
    if (!mounted.current) return;
    const unsent: Draft = { text: draft?.raw ?? msg, quote: draft?.quoted ?? null, files: done };
    if (!id || seq !== openSeq.current) {
      // Left while the first message was creating its chat: the words wait in that chat.
      const made = await created?.catch(() => null);
      if (made && mounted.current && replace === undefined) stashDraft(made.id, unsent);
      return;
    }
    if (replace === undefined) {
      // A slow first-chat creation can finish after the user has started the next draft.
      setText((current) => current.trim() === (draft?.raw ?? msg) ? "" : current);
      setQuote((current) => current === draft?.quoted ? null : current);
      setAtts((current) => current.filter((a) => "uploading" in a || !done.includes(a)));
    }
    const sentPicks = profile.brain.kind === "external" && Object.keys(picksRef.current).length ? { ...picksRef.current } : null;
    if (sentPicks) setPicks({});
    try {
      const confirmed = await stream.runTurn(id, {
        text: msg,
        attachments: done.map((a) => a.id),
        model: profile.brain.kind === "model" ? model : null,
        ...(profile.brain.kind === "model" ? (picks.effort ? { effort: picks.effort } : {}) : sentPicks ? { controls: sentPicks } : {}),
        page: appPath() + location.search,
        view: currentView(),
        ...(replace !== undefined ? { replace } : {}),
      });
      if (!confirmed && replace === undefined && !(await reached(id, msg, conv?.messages ?? EMPTY_MESSAGES, done)) && mounted.current) stashDraft(id, unsent);
    } catch (e) {
      if (!mounted.current) return;
      if (seq !== openSeq.current) {
        if (replace === undefined) stashDraft(id, unsent);
        return;
      }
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
  };

  /** Whether a message whose send was let go of (another chat opened before the server answered) got there anyway. */
  const reached = async (id: string, msg: string, before: Message[], files: Attachment[]) => {
    const known = before.reduce((max, m) => Math.max(max, m.id), 0);
    // The server may still be taking it in; PDFs are read before the message is saved.
    const tries = files.length ? 6 : 2;
    for (let i = 0; i < tries && mounted.current; i++) {
      if (i) await new Promise((resolve) => setTimeout(resolve, 700));
      try {
        const c = await agentApi.get(id, true);
        const there = c.messages.some((m) => m.id > known && m.role === "user" && (m.content as UserContent).text === msg);
        if (!there && !c.running && i < tries - 1) continue;
        if (convRef.current?.id !== id && !c.running) setLocalRunningConv(id, false);
        if (there) return true;
      } catch (e) {
        // Unknown: keeping the words is safer than losing them.
        if (isMissing(e)) return true;
      }
    }
    return false;
  };

  const editRef = useRef<(m: Message, msg: string) => boolean>(() => false);
  editRef.current = (m, msg) => {
    if (!connected || busy || !ready || m.role !== "user" || !msg.trim()) return false;
    void deliver(msg.trim(), (m.content as UserContent).attachments ?? [], undefined, m.id);
    return true;
  };
  /** Sends an edited message in place of `m`. False when it can't go now (a reply is still running). */
  const edit = useCallback((m: Message, msg: string) => editRef.current(m, msg), []);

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
  const touchConv = useCallback((c: Conversation) => {
    setConv((cur) => (cur && cur.id === c.id ? { ...cur, title: c.title, autoTitle: c.autoTitle, pinned: c.pinned } : cur));
    setConvs((cs) => cs.map((x) => (x.id === c.id ? c : x)));
  }, []);

  const removeConv = async (id: string) => {
    try {
      const kept = agentKeptSession(await agentApi.remove(id));
      if (kept) toast.warning(kept);
      if (convRef.current?.id === id) void openConv(null);
      forgetDraft(id);
      loadList();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };

  const messages = conv?.messages ?? EMPTY_MESSAGES;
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

  const dictationOwner = useMemo<DictationOwner>(() => ({
    seq: openSeq,
    conv: () => convRef.current?.id ?? null,
    stash: (id, words) => {
      if (mounted.current) stashDraft(id, { text: words }, "after");
    },
  }), [stashDraft]);

  // A side chat (/btw): where it was asked.
  const sideOf = (conv?.messages[0]?.content as UserContent | undefined)?.btw ?? (live?.user?.content as UserContent | undefined)?.btw ?? null;
  return {
    ...settings.view, ...draftState.view, sideQuestion, sideOf, phone, convs, conv, convLoading, pickProfile, live, busy, bgTasks,
    scroller, logRef, stick, lastScrollTop, scrollToBottom, openConv, send, stop, steer, canSteer, answer, answerQuestion, undo, edit,
    rename, removeConv, touchConv, dictationOwner, messages, empty, canSend, suggest, prefill, loadList, consentDialog: connected ? consent.dialog : null,
  };
}
