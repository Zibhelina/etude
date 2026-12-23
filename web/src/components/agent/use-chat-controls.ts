import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { folderBase } from "@/components/agent-controls";
import { agentApi, permissionStore, useAgentReadiness, type ChatControls, type ContextUse, type Conversation, type Message, type ModelGroup } from "@/lib/agent";
import { profileFrom, useAgentProfiles } from "@/lib/agent-profiles";
import { t } from "@/lib/i18n";
import { WITH_KEY, type Live } from "./helpers";

const RECENT_FOLDERS_KEY = "etude:agent-recent-folders";
const EMPTY_CONTROLS: ChatControls["controls"] = [];
const EMPTY_COMMANDS: NonNullable<ChatControls["commands"]> = [];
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

type OpenChat = (Conversation & { messages: Message[] }) | null;
export function useChatControls({ conv, convRef, setConv, convs, setConvs, opening, lastWith, mounted, openSeq, liveRef }: {
  conv: OpenChat;
  convRef: React.RefObject<OpenChat>;
  setConv: React.Dispatch<React.SetStateAction<OpenChat>>;
  convs: Conversation[];
  setConvs: React.Dispatch<React.SetStateAction<Conversation[]>>;
  opening: boolean;
  lastWith: boolean;
  mounted: React.RefObject<boolean>;
  openSeq: React.RefObject<number>;
  liveRef: React.RefObject<Live | null>;
}) {
  const [models, setModels] = useState<{ configured: boolean; default: string | null; groups: ModelGroup[] } | null>(null);
  // A model picked by hand, or the open chat's own; null follows the profile's model, then the default.
  const [model, setModel] = useState<string | null>(null);
  const profiles = useAgentProfiles();
  // Who a chat that isn't saved yet will be with; null is the default profile.
  const [nextProfile, setNextProfile] = useState<string | null>(() => (lastWith ? localStorage.getItem(WITH_KEY) : null));
  const profile = profileFrom(profiles, conv ? conv.profile : nextProfile);
  const profileRef = useRef(profile.id);
  profileRef.current = profile.id;
  const profileBrainKindRef = useRef(profile.brain.kind);
  profileBrainKindRef.current = profile.brain.kind;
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
  const previousProfile = useRef<string | null>(null);
  useEffect(() => {
    if (!connected) return;
    const profileChanged = previousProfile.current !== null && previousProfile.current !== profile.id;
    previousProfile.current = profile.id;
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
    const t = !convId && profileChanged ? window.setTimeout(run, 650) : null;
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

  const cwdSeq = useRef(0);
  const cwdWrites = useRef(new Map<string, { seq: number; result: Promise<Conversation> }>());
  const resetFolder = useCallback(() => {
    cwdSeq.current++;
    pendingCwdRef.current = null;
    setPendingCwd(null);
  }, []);

  const applyFolder = (updated: Conversation) => {
    const { id, cwd, acpSession } = updated;
    setConv((c) => c?.id === id ? { ...c, cwd, acpSession } : c);
    setConvs((cs) => cs.map((c) => c.id === id ? { ...c, cwd, acpSession } : c));
  };

  // An open can read the old folder before a previous visit's PATCH commits.
  // Recheck only the folder and session, without replaying picker feedback.
  const reconcileFolder = async (id: string, result?: Promise<Conversation>) => {
    const request = cwdSeq.current;
    const current = () => mounted.current && request === cwdSeq.current;
    const saved = await result?.catch(() => null);
    if (!current()) return;
    const latest = await agentApi.get(id, true).catch(() => saved);
    if (current() && latest?.id === id) applyFolder(latest);
  };

  /** Sets or clears the working folder for this chat (validated on the server). */
  const pickCwd = useCallback(async (raw: string | null) => {
    const clean = raw?.trim() ? raw.trim() : null;
    const curConv = convRef.current;
    const seq = openSeq.current;
    const request = ++cwdSeq.current;
    const owner = curConv?.id;
    const current = () => mounted.current && seq === openSeq.current && request === cwdSeq.current && owner === convRef.current?.id;
    try {
      if (curConv) {
        const hadMessages = curConv.messages.length > 0;
        const prev = curConv.cwd ?? null;
        const id = curConv.id;
        const previous = cwdWrites.current.get(id);
        const save = () => agentApi.setCwd(id, clean);
        // A new picker can open while the previous visit's write is still on the wire.
        const result = previous && previous.seq !== seq ? previous.result.then(save, save) : save();
        cwdWrites.current.set(id, { seq, result });
        const updated = await result.finally(() => {
          if (cwdWrites.current.get(id)?.result === result) cwdWrites.current.delete(id);
        });
        if (!current() || updated.id !== owner) return;
        applyFolder(updated);
        if (updated.cwd) setSavedFolders(rememberRecentFolder(updated.cwd));
        if (hadMessages && prev !== (updated.cwd ?? null)) {
          const dest = updated.cwd ? folderBase(updated.cwd) : t("agent.folder.default");
          toast(t("agent.folder.switchedToast", { name: dest }));
        }
        return;
      }
      if (!clean) {
        resetFolder();
        return;
      }
      const { path } = await agentApi.checkCwd(clean);
      if (!current()) return;
      pendingCwdRef.current = path;
      setPendingCwd(path);
      setSavedFolders(rememberRecentFolder(path));
    } catch (error) {
      // The picker displays rejections inline. A superseded validation no longer owns that UI.
      if (!current()) return;
      // A failed replacement can leave a previous visit's write in effect.
      if (curConv) void reconcileFolder(curConv.id);
      throw error;
    }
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
        if (id === "model" || id === "harness") setPicks({});
        else
          setPicks((p) => {
            if (p[id] !== value) return p;
            const next = { ...p };
            delete next[id];
            return next;
          });
      }
    } catch (e) {
      if (!mounted.current || seq !== controlsSeq.current) return;
      setPicks((p) => {
        if (p[id] !== value) return p;
        const next = { ...p };
        delete next[id];
        return next;
      });
      // The agent asks before a costly switch (a large context re-read at the new model's price): its words, and a yes.
      if ((e as { code?: string }).code === "confirm_pick" && !confirmed) {
        toast.warning((e as Error).message, { duration: 20_000, action: { label: t("agent.control.switchAnyway"), onClick: () => { if (mounted.current && seq === controlsSeq.current) void pickControl(id, value, true); } } });
        return;
      }
      toast.error((e as Error).message);
    }
  }, []);

  /** Asks again what can be picked: the providers' model lists, and an agent's choices (it restarts to read them). */
  const reloadModels = useCallback(async () => setModels(await agentApi.models(true)), []);
  const reloadControls = useCallback(async () => {
    const seq = ++controlsSeq.current;
    const forConv = convRef.current?.id ?? null;
    const c = await agentApi.refreshControls(forConv, profileRef.current, !forConv ? picksRef.current.harness : undefined);
    if (seq !== controlsSeq.current) return;
    setOffered(c);
    if (c.usage) setUsage(c.usage);
  }, []);
  const controls = useMemo(
    () => (offered?.controls?.length ? offered.controls.map((c) => (picks[c.id] && c.options.some((o) => o.value === picks[c.id]) ? { ...c, currentValue: picks[c.id] } : c)) : EMPTY_CONTROLS),
    [offered, picks],
  );
  const commands = offered?.commands ?? EMPTY_COMMANDS;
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

  // An external agent needs no AI provider; a profile whose agent isn't on this device can't answer here.
  const notConfigured = !connected;
  const unavailable = !profile.available;
  const showModel = profile.brain.kind === "model";
  const fallback = models?.default?.startsWith("agent:") ? null : (models?.default ?? null);
  const shownModel = model ?? (profile.brain.kind === "model" ? profile.brain.model : null) ?? fallback;
  const cwd = conv ? (conv.cwd ?? null) : (profile.brain.kind === "external" ? pendingCwd : null);

  const receiveControls = (next: ChatControls) => {
    controlsSeq.current++;
    setOffered(next);
    setPicks({});
  };
  const refreshRemote = useCallback(() => {
    if (!connectedRef.current) return;
    agentApi
      .models()
      .then((m) => mounted.current && setModels(m))
      .catch(() => mounted.current && setModels({ configured: false, default: null, groups: [] }));
    permissionStore.refresh();
    const seq = ++controlsSeq.current;
    const cid = convRef.current?.id ?? null;
    const harness = !cid ? picksRef.current.harness : undefined;
    agentApi
      .controls(cid, profileRef.current, true, harness)
      .then((c) => {
        if (!mounted.current || seq !== controlsSeq.current) return;
        setOffered(c);
        setUsage(c.usage ?? null);
      })
      .catch(() => {});
  }, []);
  return {
    connected, connectedRef, model, setModel, setNextProfile, picks, picksRef, setPicks, setOffered, setUsage,
    controlsSeq, skipControlsFor, pendingCwdRef, resetFolder, cwdWrites, reconcileFolder, receiveControls, refreshRemote,
    view: {
      readiness, models, model: shownModel, profile, profiles, showModel, unavailable, notConfigured,
      pickModel, cwd, pickCwd, recentFolders, controls, commands, askCommands, pickControl, usage, reloadModels, reloadControls,
    },
  };
}
