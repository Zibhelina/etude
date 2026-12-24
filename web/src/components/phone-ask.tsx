// Full-screen mobile Ask experience (Liquid Glass, fully theme-driven):
// - Floating circular glass chrome (= menu, controls/effort or ... overflow)
// - Centered greeting on active theme canvas when empty (or agent banner when set)
// - Morphing floating glass composer: collapsed pill at rest -> 2-row card with attachments,
//   Agent/Model/Effort pill, PermissionPicker, ContextRing, Mic, and Send / Stop / Steer
// - Frosted Effort, Harness, Model & Agent overlay with tactile detent slider
// - Borderless assistant replies with Copy / Read aloud / Undo / More & theme-tinted user bubbles
// - Pull-up-at-bottom radial progress ring that snaps into a solid accent New Chat disc
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, CornerUpRight, Cpu, History, KeyRound, Layers, Loader2, Maximize2, Mic, Minimize2, MoreHorizontal, Network, Pencil, Plus, RotateCcw, RotateCw, Search, Settings2, Shield, ShieldOff, ShieldQuestion, SlidersHorizontal, Square, Star, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { useAgentChat } from "@/components/agent-panel";
import { openAiSettings } from "@/components/agent/helpers";
import { ComposerEditor, type ComposerEditorHandle } from "@/components/agent/composer-editor";
import { fmtFixedPercent, fmtNumber, t, useI18n } from "@/lib/i18n";
import { asksAiConsent, consentProvider, useAiConsent } from "@/components/ai-consent";
import { aiProviderId } from "@/components/settings-model";
import {
  AttachmentChip,
  BackgroundTasksBar,
  LiveView,
  MessageView,
  ProfileContext,
  useReadableOn,
  YouContext,
} from "@/components/agent/message-list";
import { AgentAvatar, displayProfileName, openAgentSettings } from "@/components/agent-avatar";
import { RichContext } from "@/components/agent-rich";
import { ActionSheet, PhoneGlassButton, PhoneMenuButton, useSheetDetent, type SheetAction } from "@/components/phone-shell";
import { Logo } from "@/components/logo";
import { PhoneAskStarters, shortModelName, takePhoneAskTool } from "./phone-ask-starters";
import { PhoneAskAttach } from "@/components/phone-ask-attach";
import { askOriginLines, clearAskOrigin, useAskOrigin } from "@/components/phone-ask-context";
import { PhoneAskHistory } from "@/components/phone-ask-history";
import { askBlock, PhoneAskBlocked, PhoneAskOriginChip, PhoneAskRetry, useOnline } from "@/components/phone-ask-states";
import { PhoneVoiceDeck } from "@/components/phone-ask-voice";
import { PhoneComposeIcon } from "@/components/phone-icons";
import { api } from "@/lib/api";
import { launchAsks } from "@/lib/consent-launch";
import { useScreenLines } from "@/lib/screen";
import { usePhoneViewport } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { saveApiKey, serverless } from "@/lib/native";
import { PHONE_ASK_EVENT, takePendingPhoneChat } from "@/lib/phone-nav";
import { isNativeApp } from "@/lib/platform";
import { probeRemoteAgent, REMOTE_AGENT_EVENT, remoteAgentNow, useRemoteAgent, type RemoteAgentState } from "@/lib/remote-agent";
import { navigate } from "@/lib/router";
import { EtudeImg } from "@/lib/local-url";
import { mediaUrl, profilesApi, type ProfileView } from "@/lib/agent-profiles";
import {
  DEVICE_TTS_ID,
  fetchSttCatalog,
  fetchTtsCatalog,
  getSavedLocalSttUrl,
  getSavedSttModel,
  getSavedTtsModel,
  getSavedTtsVoice,
  isDirectSttModel,
  isLocalSttModel,
  RECOMMENDED_STT_IDS,
  RECOMMENDED_TTS_IDS,
  saveSttModel,
  saveTtsModel,
  saveTtsVoice,
  startVoiceRecording,
  sttProviderId,
  synthesizeSpeech,
  transcribeAudio,
  type ActiveRecording,
  type SttCatalog,
  type TtsCatalog,
} from "@/lib/voice-dictation";
import { permissionStore, type AssistantContent, type ChatControl, type ContextUse, type Message, type ModelGroup, type Permission, type UserContent } from "@/lib/agent";
import { cn } from "@/lib/utils";
import "./phone-notebook-ask-rework.css";
import "./phone-etudex-parity.css";

const NATIVE_ATTACH = isNativeApp() ? "image/*,application/pdf,text/*,.md,.csv,.json,.apkg" : undefined;
const PINNED_MODELS_KEY = "etude.phone.pinnedModels";

function isGenericModelName(raw: string | null | undefined): boolean {
  const s = (raw ?? "").trim().toLowerCase();
  return !s || s === "auto" || s === "default";
}

function loadPinnedModels(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function savePinnedModels(ids: string[]) {
  try {
    localStorage.setItem(PINNED_MODELS_KEY, JSON.stringify(ids));
  } catch {}
}

function messagePlainText(m: Message): string {
  if (m.role !== "assistant") return "";
  const c = m.content as AssistantContent;
  return c.items
    .filter((i) => i.type === "text")
    .map((i) => i.text)
    .join("\n\n")
    .trim();
}

/** Monochrome Copy / Regenerate / Read aloud row under each finished assistant reply. */
function ReplyActions({
  m,
  onUndo,
  onRegenerate,
  ttsModel,
  ttsVoice,
  onConfigureTts,
  onConfirmAi,
}: {
  m: Message;
  onUndo?: () => void;
  onRegenerate?: () => void;
  ttsModel: string | null;
  ttsVoice: string | null;
  onConfigureTts: (playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void) => void;
  onConfirmAi: (providers: (string | null | undefined)[], action: () => void, ask?: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [speakState, setSpeakState] = useState<"idle" | "loading" | "playing">("idle");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const plain = useMemo(() => messagePlainText(m), [m]);
  const c = m.content as AssistantContent;
  const canUndo = !!c.changed && !m.undone && !!m.canUndo && !!onUndo;
  const wasUndone = !!c.changed && !!m.undone;

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    setSpeakState("idle");
  }, []);

  useEffect(() => stopAudio, [stopAudio]);

  if (!plain && !canUndo && !wasUndone) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plain);
      haptic("success");
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      haptic("error");
      toast.error("Couldn't copy message");
    }
  };

  const runSpeak = async (model: string, voice: string | null) => {
    stopAudio();
    if (model === DEVICE_TTS_ID) {
      if (typeof speechSynthesis === "undefined") {
        toast("Device speech isn't available here");
        return;
      }
      const u = new SpeechSynthesisUtterance(plain);
      u.onend = () => setSpeakState("idle");
      u.onerror = () => setSpeakState("idle");
      setSpeakState("playing");
      speechSynthesis.speak(u);
      return;
    }
    setSpeakState("loading");
    try {
      const blob = await synthesizeSpeech({ text: plain, model, voice });
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        toast.error("Couldn't play audio");
      };
      setSpeakState("playing");
      await audio.play();
    } catch (e) {
      stopAudio();
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) {
        onConfirmAi([provider], () => void runSpeak(model, voice), true);
        return;
      }
      haptic("error");
      const err = e as Error & { needsKey?: boolean };
      if (err.needsKey) {
        toast.error("Add your OpenRouter API key for AI voices");
        onConfigureTts((nextModel, nextVoice, confirmed) => speakWith(nextModel, nextVoice, confirmed));
      } else {
        toast.error("Read aloud failed", { description: err.message });
      }
    }
  };

  const speakWith = (model: string, voice: string | null, confirmed = false) => {
    if (model !== DEVICE_TTS_ID && !confirmed) {
      onConfirmAi(["openrouter.ai"], () => void runSpeak(model, voice));
      return;
    }
    void runSpeak(model, voice);
  };

  const toggleSpeak = () => {
    if (speakState !== "idle") {
      haptic("light");
      stopAudio();
      return;
    }
    if (!ttsModel) {
      haptic("light");
      onConfigureTts((nextModel, nextVoice, confirmed) => speakWith(nextModel, nextVoice, confirmed));
      return;
    }
    haptic("light");
    speakWith(ttsModel, ttsVoice);
  };

  return (
    <>
      <div className="-ml-2 mt-0.5 flex flex-wrap items-center gap-1 text-foreground/65">
        {plain && (
          <button
            type="button"
            aria-label="Copy reply"
            onClick={() => void copy()}
            className="grid size-9 place-items-center rounded-full transition-colors active:bg-foreground/10 active:text-foreground"
          >
            {copied ? <Check className="size-[17px] text-primary" /> : <Copy className="size-[17px]" strokeWidth={1.8} />}
          </button>
        )}
        {onRegenerate && (
          <button
            type="button"
            aria-label={t("agent.phone.reply.regenerate")}
            data-ask-regenerate
            onClick={() => {
              haptic("light");
              onRegenerate();
            }}
            className="grid size-9 place-items-center rounded-full transition-colors active:bg-foreground/10 active:text-foreground"
          >
            <RotateCw className="size-[17px]" strokeWidth={1.8} />
          </button>
        )}
        {plain && (
          <button
            type="button"
            aria-label={speakState !== "idle" ? "Stop reading" : "Read aloud"}
            onClick={toggleSpeak}
            className={cn(
              "grid size-9 place-items-center rounded-full transition-colors active:bg-foreground/10 active:text-foreground",
              speakState !== "idle" && "text-primary",
            )}
          >
            {speakState === "loading" ? (
              <Loader2 className="size-[17px] animate-spin" strokeWidth={2} />
            ) : speakState === "playing" ? (
              <VolumeX className="size-[18px]" strokeWidth={1.8} />
            ) : (
              <Volume2 className="size-[18px]" strokeWidth={1.8} />
            )}
          </button>
        )}
        {canUndo ? (
          <button
            type="button"
            aria-label="Undo changes"
            onClick={() => onUndo?.()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--et-r-sm)] px-2.5 text-[13px] font-medium text-foreground/75 active:bg-foreground/10 active:text-foreground"
          >
            <RotateCcw className="size-3.5" />
            <span>Undo</span>
          </button>
        ) : wasUndone ? (
          <span className="px-2 text-[12.5px] text-muted-foreground">
            {c.changes?.length ? t("agent.undo.undoneWithList", { list: c.changes.join(", ") }) : t("agent.undo.undone")}
          </span>
        ) : null}
      </div>
    </>
  );
}

function openRemoteHostSettings() {
  navigate("/settings#ai-remote-host");
}

function formatHarnessOptions(options: { value: string; name: string }[]): { value: string; name: string; tag?: string }[] {
  const counts = new Map<string, number>();
  for (const o of options) {
    const k = o.name.trim().toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return options.map((o) => {
    if ((counts.get(o.name.trim().toLowerCase()) ?? 0) <= 1) return { value: o.value, name: o.name };
    const parts = o.value.split(/[-_]/).filter(Boolean);
    const tag = parts.length > 1 ? parts[parts.length - 1] : o.value;
    return { value: o.value, name: o.name, tag };
  });
}

function profileSubtitle(p: ProfileView, remote?: RemoteAgentState, activeHarnessLabel?: string | null): string {
  if (!p.available) {
    if (remote?.url && remote.status === "offline") return "Remote host offline";
    if (remote?.url && remote.status === "checking") return "Connecting to host…";
    return p.note || "Runs on desktop";
  }
  if (p.brain.kind === "external") {
    const name = displayProfileName(p);
    if (activeHarnessLabel) return `${name} (${activeHarnessLabel})`;
    const label = p.agentName?.trim();
    if (label && label.toLowerCase() !== name.toLowerCase()) return label;
    return "External agent";
  }
  return "Default workspace companion";
}

const PHONE_PERMISSIONS: { value: Permission; short: string; nameKey: string; saysKey: string; Icon: typeof Shield }[] = [
  { value: "ask", short: "Ask", nameKey: "agent.permission.ask.name", saysKey: "agent.permission.ask.desc", Icon: ShieldQuestion },
  { value: "dangerous", short: "Dangerous", nameKey: "agent.permission.dangerous.name", saysKey: "agent.permission.dangerous.desc", Icon: Shield },
  { value: "allow", short: "Allow", nameKey: "agent.permission.allow.name", saysKey: "agent.permission.allow.desc", Icon: ShieldOff },
];

function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return fmtNumber(n);
}

/** Clean 2-level Agent & controls sheet (zero nested scroll box) with full-height searchable model picker. */
function ControlsOverlay({
  open,
  onClose,
  vp,
  modelLabel,
  modelProviderLabel,
  harnessControl,
  effortControl,
  modelControl,
  extraControls,
  showBuiltinModels,
  builtinModels,
  builtinModelValue,
  onPickBuiltinModel,
  onPickControl,
  onReloadModels,
  onReloadControls,
  profiles,
  currentProfile,
  onPickProfile,
  usage,
  canCompact,
  onCompactThread,
  external,
  notConfigured,
  busy,
}: {
  open: boolean;
  onClose(): void;
  vp: { height: number; top: number; keyboardOpen: boolean };
  modelLabel: string;
  modelProviderLabel: string;
  harnessControl?: ChatControl;
  effortControl?: ChatControl;
  modelControl?: ChatControl;
  extraControls: ChatControl[];
  showBuiltinModels: boolean;
  builtinModels: { configured: boolean; default: string | null; groups: ModelGroup[] } | null;
  builtinModelValue: string | null;
  onPickBuiltinModel(v: string): void | Promise<unknown>;
  onPickControl(id: string, value: string): void | Promise<unknown>;
  onReloadModels(): Promise<unknown>;
  onReloadControls(): Promise<unknown>;
  profiles: ProfileView[];
  currentProfile: ProfileView;
  onPickProfile(id: string): void;
  usage: ContextUse | null;
  canCompact: boolean;
  onCompactThread(): void;
  external?: string;
  notConfigured: boolean;
  busy: boolean;
}) {
  const remote = useRemoteAgent();
  const consent = useAiConsent();
  const permission = useSyncExternalStore(permissionStore.subscribe, permissionStore.get);
  const currentPerm = PHONE_PERMISSIONS.find((p) => p.value === permission) ?? PHONE_PERMISSIONS[1];
  const [level, setLevel] = useState<"root" | "model" | "profile" | "harness" | "permissions">("root");
  const [modelFilter, setModelFilter] = useState("");
  const [providerFilter, setProviderFilter] = useState("All");
  const [pinnedModels, setPinnedModels] = useState<string[]>(() => loadPinnedModels());
  const [reloading, setReloading] = useState(false);
  const [retryingHost, setRetryingHost] = useState(false);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const filterInputRef = useRef<HTMLInputElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const controlsSheet = useSheetDetent({ open, onClose });
  const harnessOptions = useMemo(() => formatHarnessOptions(harnessControl?.options ?? []), [harnessControl]);
  const activeHarnessOption = useMemo(
    () => (harnessControl ? harnessOptions.find((o) => o.value === harnessControl.currentValue) ?? null : null),
    [harnessControl, harnessOptions],
  );

  useEffect(() => {
    if (open) {
      permissionStore.refresh();
      const active = document.activeElement;
      if (active instanceof HTMLElement && !overlayRef.current?.contains(active)) {
        active.blur();
      }
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setShown(true));
      });
      const esc = (e: KeyboardEvent) => {
        if (e.key === "Escape") onCloseRef.current();
      };
      window.addEventListener("keydown", esc);
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
        window.removeEventListener("keydown", esc);
      };
    }
    setShown(false);
    setLevel("root");
    setModelFilter("");
    setProviderFilter("All");
    const timer = window.setTimeout(() => setMounted(false), 240);
    return () => window.clearTimeout(timer);
  }, [open]);

  const effortOpts = effortControl?.options ?? [];
  const hasEffort = effortOpts.length >= 2;
  const pinnedSet = useMemo(() => new Set(pinnedModels), [pinnedModels]);

  // Unified model choices from either external agent control or built-in model list.
  const modelChoices = useMemo(() => {
    if (modelControl) {
      return modelControl.options.map((o) => {
        const sep = o.name.indexOf(" · ");
        const group = sep >= 0 ? o.name.slice(0, sep) : activeHarnessOption?.name || "Models";
        const full = sep >= 0 ? o.name.slice(sep + 3) : o.name;
        return {
          value: o.value,
          label: full.split("/").pop() || full,
          shortLabel: shortModelName(o.name),
          group,
          detail: o.value !== full ? o.value : "",
          active: o.value === modelControl.currentValue,
        };
      });
    }
    if (showBuiltinModels && builtinModels) {
      const currentRef = builtinModelValue ?? builtinModels.default;
      const out: { value: string; label: string; shortLabel: string; group: string; detail: string; active: boolean }[] = [];
      for (const g of builtinModels.groups) {
        for (const m of g.models) {
          out.push({
            value: m.ref,
            label: m.name || shortModelName(m.ref),
            shortLabel: shortModelName(m.name || m.ref),
            group: g.label,
            detail: m.vision ? "Vision" : "",
            active: currentRef === m.ref,
          });
        }
      }
      return out;
    }
    return [];
  }, [modelControl, activeHarnessOption?.name, showBuiltinModels, builtinModels, builtinModelValue]);

  const providerTabs = useMemo(() => {
    const unique: string[] = [];
    const seen = new Set<string>();
    for (const m of modelChoices) {
      if (m.group && !seen.has(m.group)) {
        seen.add(m.group);
        unique.push(m.group);
      }
    }
    return ["All", "Pinned", ...unique];
  }, [modelChoices]);

  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    return modelChoices.filter((m) => {
      if (providerFilter === "Pinned" && !pinnedSet.has(m.value)) return false;
      if (providerFilter !== "All" && providerFilter !== "Pinned" && m.group !== providerFilter) return false;
      if (q) {
        const hay = `${m.label} ${m.shortLabel} ${m.group} ${m.value} ${m.detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [modelChoices, modelFilter, providerFilter, pinnedSet]);

  const togglePinModel = (value: string) => {
    haptic("light");
    setPinnedModels((cur) => {
      const next = cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value];
      savePinnedModels(next);
      return next;
    });
  };

  const commitControl = async (id: string, value: string, kind: "selection" | "medium" = "selection") => {
    haptic(kind);
    const key = `${id}:${value}`;
    setPendingKey(key);
    try {
      await onPickControl(id, value);
    } finally {
      setPendingKey((cur) => (cur === key ? null : cur));
    }
  };

  const commitBuiltinModel = async (ref: string) => {
    haptic("selection");
    const key = `builtin:${ref}`;
    setPendingKey(key);
    try {
      await onPickBuiltinModel(ref);
    } finally {
      setPendingKey((cur) => (cur === key ? null : cur));
    }
  };

  const handleReload = async () => {
    haptic("light");
    setReloading(true);
    try {
      if (modelControl) await onReloadControls();
      else await onReloadModels();
      haptic("success");
    } catch (e) {
      haptic("error");
      toast.error("Couldn't reload models", { description: (e as Error).message });
    } finally {
      setReloading(false);
    }
  };

  const doRetryHost = async () => {
    if (retryingHost) return;
    haptic("light");
    setRetryingHost(true);
    try {
      const res = await probeRemoteAgent();
      if (res.ok) {
        if (res.profilesData) profilesApi.apply(res.profilesData);
        await profilesApi.load().catch(() => {});
        haptic("success");
      } else {
        haptic("error");
        toast.error("Remote host offline", { description: res.error });
      }
    } finally {
      setRetryingHost(false);
    }
  };

  const retryHost = () => {
    if (retryingHost) return;
    const provider = remote.url ? aiProviderId({ kind: "openai-chat", url: remote.url }) : null;
    consent.confirm([provider], () => void doRetryHost());
  };

  if (!mounted || typeof document === "undefined") return null;

  const isTall = level !== "root";
  const sheetTitle =
    level === "model"
      ? "Select model"
      : level === "profile"
        ? "Profile"
        : level === "harness"
          ? "Harness"
          : level === "permissions"
            ? t("agent.permission.groupAria")
            : "Agent & controls";
  const noProviderConfigured = notConfigured || (!modelControl && (!builtinModels || !builtinModels.configured));

  const pct = usage && usage.size ? Math.min(100, Math.round((usage.used / usage.size) * 100)) : null;
  const ctxSummary =
    pct != null
      ? `${fmtFixedPercent(pct / 100, 0)} used`
      : usage
        ? `${formatCompactTokens(usage.used)} tokens used`
        : `${fmtFixedPercent(0, 0)} used`;
  const activeModelMeta =
    usage?.size
      ? `${modelProviderLabel} · ${formatCompactTokens(usage.size)}`
      : modelProviderLabel;
  const remoteOffline = !!remote.url && (remote.status === "offline" || remote.status === "checking");
  const canConnectHost = !remote.url && serverless();

  return (
    <>
      {createPortal(
        <div
          ref={overlayRef}
          role="dialog"
          aria-modal="true"
          aria-label={sheetTitle}
          data-phone-effort-overlay
          data-ac-level={level}
          style={{ top: vp.top, height: vp.keyboardOpen ? vp.height : "100dvh" }}
          className={cn(
            "m-controls-overlay fixed inset-x-0 z-40 flex flex-col justify-end bg-background/80 backdrop-blur-[2px]",
            shown && "is-open",
          )}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              haptic("soft");
              onClose();
            }
          }}
        >
          <div
            ref={controlsSheet.ref}
            style={
              isTall || vp.keyboardOpen
                ? { ...controlsSheet.style, height: undefined, maxHeight: undefined }
                : controlsSheet.style
            }
            {...controlsSheet.handlers}
            className={cn(
              "m-controls-sheet m-ac-sheet mx-auto flex w-full max-w-md flex-col overflow-hidden rounded-t-[var(--et-r-sheet)]",
              isTall ? "is-tall" : vp.keyboardOpen ? "max-h-[94%]" : "max-h-[82%]",
              shown && "is-open",
            )}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Grab handle + 3-column sheet header */}
            <div data-grab className="shrink-0 cursor-grab touch-none pt-3 pb-1 active:cursor-grabbing">
              <div className="mb-2 flex justify-center">
                <span className="h-1 w-9 rounded-full bg-foreground/22" />
              </div>
              <header className="m-ac-bar">
                <span />
                <h2>{sheetTitle}</h2>
                <button
                  type="button"
                  data-controls-done
                  onClick={() => {
                    haptic("light");
                    onClose();
                  }}
                  className="m-ac-done"
                >
                  Done
                </button>
              </header>
            </div>

            {level === "root" && (
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-1 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                {/* Crisp disclosure rows for Profile, Harness, Model, Permissions */}
                <div className="m-ac-group">
                  <button
                    type="button"
                    data-ac-open="profile"
                    onClick={() => {
                      haptic("light");
                      setLevel("profile");
                    }}
                    className="m-ac-row"
                  >
                    <span className="m-ac-row-ic">
                      <AgentAvatar profile={currentProfile} size={19} />
                    </span>
                    <span className="m-ac-row-body">
                      <strong>Profile</strong>
                      <small>{profileSubtitle(currentProfile, remote, activeHarnessOption?.name ?? null)}</small>
                    </span>
                    <span className="m-ac-choice">{displayProfileName(currentProfile)}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>

                  <button
                    type="button"
                    data-ac-open="harness"
                    onClick={() => {
                      haptic("light");
                      setLevel("harness");
                    }}
                    className="m-ac-row"
                  >
                    <span className="m-ac-row-ic">
                      <Layers className="size-[18px]" strokeWidth={1.75} />
                    </span>
                    <span className="m-ac-row-body">
                      <strong>Harness</strong>
                      <small>{harnessControl ? "Active agent runtime" : "Native Etude mobile runtime"}</small>
                    </span>
                    <span className="m-ac-choice">
                      {activeHarnessOption ? activeHarnessOption.name : "Built-in"}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>

                  <button
                    type="button"
                    data-ac-open="model"
                    onClick={() => {
                      haptic("light");
                      setLevel("model");
                    }}
                    className="m-ac-row"
                  >
                    <span className="m-ac-row-ic">
                      <Cpu className="size-[18px]" strokeWidth={1.75} />
                    </span>
                    <span className="m-ac-row-body">
                      <strong>Model</strong>
                      <small>{activeModelMeta}</small>
                    </span>
                    <span className="m-ac-choice">{modelLabel}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>

                  <button
                    type="button"
                    data-ac-open="permissions"
                    data-agent-permission-pick={permission}
                    onClick={() => {
                      haptic("light");
                      permissionStore.refresh();
                      setLevel("permissions");
                    }}
                    className="m-ac-row"
                  >
                    <span className="m-ac-row-ic">
                      <currentPerm.Icon className="size-[18px]" strokeWidth={1.75} />
                    </span>
                    <span className="m-ac-row-body">
                      <strong>{t("agent.permission.groupAria")}</strong>
                      <small>{t(currentPerm.saysKey)}</small>
                    </span>
                    <span className="m-ac-choice">{currentPerm.short}</span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </div>

                {/* Flat monochrome Reasoning effort pills (zero heavy grey segmented box) */}
                {hasEffort && (
                  <div>
                    <h3 className="m-ac-sec-lbl">{effortControl!.name || "Reasoning effort"}</h3>
                    <div className="m-ac-effort-row" role="group" aria-label={effortControl!.name || "Reasoning effort"}>
                      {effortOpts.map((opt) => {
                        const on = opt.value === effortControl!.currentValue;
                        const switching = pendingKey === `${effortControl!.id}:${opt.value}`;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={on}
                            disabled={busy || !!pendingKey}
                            onClick={() => {
                              if (!on) void commitControl(effortControl!.id, opt.value, "selection");
                            }}
                            className={cn("m-ac-effort-btn", switching && "opacity-60")}
                          >
                            {opt.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Extra controls (e.g. speed) in the same flat monochrome pill row */}
                {extraControls.map((c) => (
                  <div key={c.id}>
                    <h3 className="m-ac-sec-lbl">{c.name}</h3>
                    <div className="m-ac-effort-row" role="group" aria-label={c.name}>
                      {c.options.map((o) => {
                        const on = o.value === c.currentValue;
                        return (
                          <button
                            key={o.value}
                            type="button"
                            aria-pressed={on}
                            disabled={busy || !!pendingKey}
                            onClick={() => !on && void commitControl(c.id, o.value, "selection")}
                            className="m-ac-effort-btn"
                          >
                            {o.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* Context usage + Compact thread */}
                <div>
                  <h3 className="m-ac-sec-lbl">Context</h3>
                  <div className="m-ac-row">
                    <span className="m-ac-row-ic">
                      <svg className="size-[22px] -rotate-90 text-foreground" viewBox="0 0 22 22" fill="none" strokeWidth="2.5" aria-hidden="true">
                        <circle cx="11" cy="11" r="8.2" stroke="currentColor" opacity="0.22" />
                        <circle
                          cx="11"
                          cy="11"
                          r="8.2"
                          stroke="currentColor"
                          strokeLinecap="round"
                          pathLength={100}
                          strokeDasharray={`${Math.max(pct ?? 0, usage ? 4 : 0)} 100`}
                        />
                      </svg>
                    </span>
                    <span className="m-ac-row-body">
                      <strong>{ctxSummary}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={!canCompact}
                      onClick={() => {
                        haptic("medium");
                        onCompactThread();
                      }}
                      className="m-ac-ctx-action"
                    >
                      Compact thread
                    </button>
                  </div>
                </div>
              </div>
            )}

            {level === "model" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="m-ac-subhead shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setLevel("root");
                    }}
                    className="m-ac-back"
                  >
                    <ChevronLeft className="size-[18px]" strokeWidth={2} />
                    <span>Agent &amp; controls</span>
                  </button>
                  <button
                    type="button"
                    disabled={reloading}
                    onClick={() => void handleReload()}
                    className="inline-flex items-center gap-1 text-[13px] font-medium text-muted-foreground active:text-foreground disabled:opacity-50"
                  >
                    <RotateCw className={cn("size-3.5", reloading && "animate-spin")} />
                    Reload
                  </button>
                </div>

                {/* Search bar filtering models & providers live */}
                <div className="m-ac-search-wrap shrink-0">
                  <div className="m-ac-search">
                    <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <input
                      ref={filterInputRef}
                      type="search"
                      data-model-filter
                      value={modelFilter}
                      onChange={(e) => setModelFilter(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      placeholder="Search models, providers…"
                      aria-label="Search models"
                      enterKeyHint="search"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                    />
                    {modelFilter && (
                      <button
                        type="button"
                        aria-label="Clear model filter"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setModelFilter("");
                          filterInputRef.current?.focus();
                        }}
                        className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground active:bg-foreground/10 active:text-foreground"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Horizontal scrollable provider filter chips (All | Pinned | ...providers) */}
                {providerTabs.length > 2 && (
                  <div className="m-ac-prov-rail shrink-0" role="group" aria-label="Filter by provider">
                    {providerTabs.map((prov) => (
                      <button
                        key={prov}
                        type="button"
                        aria-pressed={providerFilter === prov}
                        onClick={() => {
                          haptic("selection");
                          setProviderFilter(prov);
                        }}
                        className="m-ac-prov-chip"
                      >
                        {prov}
                      </button>
                    ))}
                  </div>
                )}

                {/* Full-height unclipped scrollable model list */}
                <div className="m-ac-model-list" data-ac-model-list>
                  {modelChoices.length === 0 ? (
                    noProviderConfigured ? (
                      <div className="flex flex-col items-center px-4 py-10 text-center">
                        <p className="max-w-[18rem] text-[14.5px] leading-relaxed text-muted-foreground">
                          Connect an AI provider in Settings to choose a model.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            haptic("light");
                            onClose();
                            openAiSettings();
                          }}
                          className="mt-4 inline-flex h-10 items-center justify-center rounded-[var(--et-r-control)] bg-foreground px-5 text-[14px] font-semibold text-background transition-transform active:scale-95"
                        >
                          Open AI settings
                        </button>
                      </div>
                    ) : (
                      <p className="py-8 text-center text-[14px] text-muted-foreground">
                        No models loaded yet. Tap Reload to refresh.
                      </p>
                    )
                  ) : filteredModels.length === 0 ? (
                    <p className="py-8 text-center text-[14px] text-muted-foreground">
                      {providerFilter === "Pinned" && !modelFilter.trim()
                        ? "Tap the star next to any model to pin it here."
                        : `No models match “${modelFilter.trim() || providerFilter}”.`}
                    </p>
                  ) : (
                    filteredModels.map((m) => {
                      const switching =
                        pendingKey === (modelControl ? `${modelControl.id}:${m.value}` : `builtin:${m.value}`);
                      const isPinned = pinnedSet.has(m.value);
                      return (
                        <div key={m.value} className="m-ac-model-item">
                          <button
                            type="button"
                            disabled={busy}
                            aria-pressed={m.active}
                            onClick={() => {
                              if (!m.active) {
                                if (modelControl) void commitControl(modelControl.id, m.value, "selection");
                                else void commitBuiltinModel(m.value);
                              }
                              setLevel("root");
                            }}
                            className="m-ac-model-btn"
                          >
                            <span className="m-ac-model-main">
                              <strong>{m.label}</strong>
                              <small>{[m.group, m.detail].filter(Boolean).join(" · ")}</small>
                            </span>
                            {switching ? (
                              <RotateCw className="size-4 shrink-0 animate-spin text-foreground" />
                            ) : m.active ? (
                              <Check className="size-[18px] shrink-0 text-foreground" strokeWidth={2.2} />
                            ) : null}
                          </button>
                          <button
                            type="button"
                            aria-label={isPinned ? `Unpin ${m.label}` : `Pin ${m.label}`}
                            aria-pressed={isPinned}
                            onClick={() => togglePinModel(m.value)}
                            className={cn("m-ac-pin", isPinned && "is-pinned")}
                          >
                            <Star className="size-4" fill={isPinned ? "currentColor" : "none"} strokeWidth={1.8} />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {level === "profile" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="m-ac-subhead shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setLevel("root");
                    }}
                    className="m-ac-back"
                  >
                    <ChevronLeft className="size-[18px]" strokeWidth={2} />
                    <span>Agent &amp; controls</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      onClose();
                      openAgentSettings();
                    }}
                    className="text-[13.5px] font-medium text-muted-foreground active:text-foreground"
                  >
                    Edit agents
                  </button>
                </div>

                <div className="m-ac-model-list">
                  {profiles.map((p) => {
                    const active = p.id === currentProfile.id;
                    return (
                      <div key={p.id} className="m-ac-model-item">
                        <button
                          type="button"
                          disabled={busy || !p.available}
                          aria-pressed={active}
                          onClick={() => {
                            if (!p.available) return;
                            if (!active) {
                              haptic("medium");
                              onPickProfile(p.id);
                            }
                            setLevel("root");
                          }}
                          className={cn("m-ac-model-btn", !p.available && "opacity-65")}
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <AgentAvatar profile={p} size={34} />
                            <span className="m-ac-model-main">
                              <strong>{displayProfileName(p)}</strong>
                              <small>{profileSubtitle(p, remote, active ? activeHarnessOption?.name ?? null : null)}</small>
                            </span>
                          </span>
                          {active && <Check className="size-[18px] shrink-0 text-foreground" strokeWidth={2.2} />}
                        </button>
                        {!p.available && remoteOffline && (
                          <button
                            type="button"
                            disabled={retryingHost || remote.status === "checking"}
                            onClick={retryHost}
                            data-retry-remote-host
                            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--et-r-sm)] border border-border bg-foreground/[0.06] px-3 text-[12.5px] font-semibold text-foreground active:scale-95 disabled:opacity-60"
                          >
                            <RotateCw className={cn("size-3", (retryingHost || remote.status === "checking") && "animate-spin")} />
                            Retry
                          </button>
                        )}
                        {!p.available && canConnectHost && (
                          <button
                            type="button"
                            onClick={() => {
                              haptic("light");
                              onClose();
                              openRemoteHostSettings();
                            }}
                            data-connect-remote-host
                            className="inline-flex h-8 shrink-0 items-center rounded-[var(--et-r-sm)] border border-border bg-foreground/[0.06] px-3 text-[12.5px] font-semibold text-foreground active:scale-95"
                          >
                            Connect
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {level === "harness" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="m-ac-subhead shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setLevel("root");
                    }}
                    className="m-ac-back"
                  >
                    <ChevronLeft className="size-[18px]" strokeWidth={2} />
                    <span>Agent &amp; controls</span>
                  </button>
                </div>

                <div className="m-ac-model-list" data-phone-harness-picker>
                  {harnessControl && harnessOptions.length > 0 ? (
                    harnessOptions.map((o) => {
                      const on = o.value === harnessControl.currentValue;
                      const switching = pendingKey === `${harnessControl.id}:${o.value}`;
                      return (
                        <div key={o.value} className="m-ac-model-item">
                          <button
                            type="button"
                            data-harness-option={o.value}
                            aria-pressed={on}
                            disabled={busy || !!pendingKey}
                            onClick={() => {
                              if (!on) {
                                setModelFilter("");
                                void commitControl(harnessControl.id, o.value, "selection");
                              }
                              setLevel("root");
                            }}
                            className="m-ac-model-btn"
                          >
                            <span className="m-ac-model-main">
                              <strong>{o.name}</strong>
                              {o.tag && <small>{o.tag}</small>}
                            </span>
                            {switching ? (
                              <RotateCw className="size-4 shrink-0 animate-spin text-foreground" />
                            ) : on ? (
                              <Check className="size-[18px] shrink-0 text-foreground" strokeWidth={2.2} />
                            ) : null}
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <div className="m-ac-model-item">
                      <button
                        type="button"
                        aria-pressed="true"
                        onClick={() => setLevel("root")}
                        className="m-ac-model-btn"
                      >
                        <span className="m-ac-model-main">
                          <strong>Built-in</strong>
                          <small>Native Etude mobile runtime</small>
                        </span>
                        <Check className="size-[18px] shrink-0 text-foreground" strokeWidth={2.2} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {level === "permissions" && (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="m-ac-subhead shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setLevel("root");
                    }}
                    className="m-ac-back"
                  >
                    <ChevronLeft className="size-[18px]" strokeWidth={2} />
                    <span>Agent &amp; controls</span>
                  </button>
                </div>

                <div className="m-ac-model-list" role="radiogroup" aria-label={t("agent.permission.groupAria")} data-agent-permission-list>
                  {PHONE_PERMISSIONS.map((p) => {
                    const on = p.value === permission;
                    return (
                      <div key={p.value} className="m-ac-model-item">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={on}
                          data-permission={p.value}
                          onClick={() => {
                            haptic("selection");
                            if (!on) {
                              permissionStore.set(p.value).catch((e) =>
                                toast.error(t("agent.permission.changeFailed"), { description: (e as Error).message }),
                              );
                            }
                            setLevel("root");
                          }}
                          className="m-ac-model-btn"
                        >
                          <span className="flex min-w-0 items-center gap-3">
                            <span className="m-ac-row-ic">
                              <p.Icon className="size-[18px]" strokeWidth={1.8} />
                            </span>
                            <span className="m-ac-model-main">
                              <strong>{t(p.nameKey)}</strong>
                              <small>{t(p.saysKey)}</small>
                            </span>
                          </span>
                          {on && <Check className="size-[18px] shrink-0 text-foreground" strokeWidth={2.2} />}
                        </button>
                      </div>
                    );
                  })}
                  {external && (
                    <p className="pt-3 text-[12.5px] leading-snug text-muted-foreground">
                      {t("agent.permission.externalNote", { name: external })}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}

const RECOMMENDED_STT_SET = new Set(RECOMMENDED_STT_IDS);
const RECOMMENDED_TTS_SET = new Set(RECOMMENDED_TTS_IDS);
const VOICE_BAR_COUNT = 36;
const EMPTY_VOICE_BARS: number[] = Array.from({ length: VOICE_BAR_COUNT }, () => 0);

/** Liquid Glass sheet for configuring OpenRouter Speech-to-Text model & API key. */
function VoiceDictationSheet({
  open,
  onClose,
  selectedModel,
  onSelectModel,
  onStartDictation,
  startPrompt,
}: {
  open: boolean;
  onClose(): void;
  selectedModel: string | null;
  onSelectModel(id: string): void;
  onStartDictation(modelId: string): void;
  startPrompt: boolean;
}) {
  const consent = useAiConsent();
  const [catalog, setCatalog] = useState<SttCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const sheet = useSheetDetent({ open, onClose });
  const btnInk = useReadableOn("--primary");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSttCatalog();
      setCatalog(res);
      if (!res.hasKey) setEditingKey(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setFilter("");
      setKeyDraft("");
      setEditingKey(false);
      return;
    }
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onCloseRef.current();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, load]);

  const availableModels = useMemo(
    () => (catalog?.models ?? []).filter((m) => !isLocalSttModel(m.id) && !isDirectSttModel(m.id)),
    [catalog?.models],
  );
  const validSelectedModel =
    selectedModel && !isLocalSttModel(selectedModel) && !isDirectSttModel(selectedModel) ? selectedModel : null;
  const effectiveModel = validSelectedModel || availableModels[0]?.id || RECOMMENDED_STT_IDS[0];

  const visibleModels = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
  }, [availableModels, filter]);

  const saveKey = async () => {
    const v = keyDraft.trim();
    if (!v) return;
    setSavingKey(true);
    try {
      await saveApiKey("OPENROUTER_API_KEY", v);
      haptic("success");
      toast.success("OpenRouter API key saved");
      setKeyDraft("");
      setEditingKey(false);
      setCatalog((cur) => (cur ? { ...cur, hasKey: true } : cur));
      void load();
    } catch (e) {
      haptic("error");
      toast.error("Couldn't save API key", { description: (e as Error).message });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKey = () => {
    if (!keyDraft.trim()) return;
    consent.confirm(["openrouter.ai"], () => void saveKey());
  };

  if (!open || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;

  const startDictating = () => {
    consent.confirm(["openrouter.ai"], () => {
      haptic("medium");
      onSelectModel(effectiveModel);
      onClose();
      onStartDictation(effectiveModel);
    });
  };

  const commitModel = () => {
    consent.confirm(["openrouter.ai"], () => {
      haptic("light");
      onSelectModel(effectiveModel);
      onClose();
    });
  };

  return (
    <>
      {createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Voice dictation" data-voice-sheet>
      <div className="m-scrim-in score-scrim absolute inset-0" onClick={onClose} />
      <div
        ref={sheet.ref}
        style={sheet.style}
        {...sheet.handlers}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t"
        onClick={(e) => e.stopPropagation()}
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-2.5 active:cursor-grabbing">
          <span className="h-1 w-10 rounded-full bg-foreground/22" />
        </div>

        <div data-grab className="flex shrink-0 touch-none items-center justify-between gap-2 px-5 pb-3">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">Voice dictation</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Speech-to-text powered by OpenRouter</p>
          </div>
          <button
            type="button"
            aria-label="Close voice dictation settings"
            onClick={() => {
              haptic("light");
              onClose();
            }}
            className="grid size-8 place-items-center rounded-full bg-foreground/10 text-foreground/80 active:scale-90"
          >
            <X className="size-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3">
          {/* OpenRouter API key card */}
          <div className="mb-4 rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className={cn("size-4 shrink-0", hasKey ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate text-[14px] font-medium text-foreground">
                  {hasKey ? "OpenRouter connected" : "OpenRouter API key needed"}
                </span>
              </div>
              {hasKey && (
                <button
                  type="button"
                  onClick={() => setEditingKey((v) => !v)}
                  className="shrink-0 text-[12.5px] font-medium text-muted-foreground active:text-foreground"
                >
                  {editingKey ? "Cancel" : "Change"}
                </button>
              )}
            </div>
            {(!hasKey || editingKey) && (
              <div className="mt-2.5">
                <p className="mb-2 text-[12.5px] leading-snug text-muted-foreground">
                  Paste your OpenRouter key (<code className="font-mono text-[11.5px]">sk-or-…</code>) to transcribe speech directly from Ask.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && keyDraft.trim()) void handleSaveKey();
                    }}
                    placeholder="sk-or-v1-…"
                    aria-label="OpenRouter API key"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="h-10 min-w-0 flex-1 rounded-[var(--et-r-control)] border border-border bg-background/75 px-3.5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                  />
                  <button
                    type="button"
                    disabled={!keyDraft.trim() || savingKey}
                    onClick={() => void handleSaveKey()}
                    style={keyDraft.trim() && btnInk ? { color: btnInk } : undefined}
                    className={cn(
                      "h-10 shrink-0 rounded-[var(--et-r-control)] px-4 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-45",
                      keyDraft.trim() ? "bg-primary" : "bg-foreground/12 text-muted-foreground",
                    )}
                  >
                    {savingKey ? <Loader2 className="size-4 animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Voice model catalog */}
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-[12.5px] font-medium text-muted-foreground">Voice model</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                haptic("light");
                void load();
              }}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground active:text-foreground disabled:opacity-50"
            >
              <RotateCw className={cn("size-3", loading && "animate-spin")} />
              Refresh
            </button>
          </div>

          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter voice models…"
            aria-label="Filter voice models"
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="mb-2.5 h-10 w-full rounded-[var(--et-r-control)] border border-border bg-background/70 px-4 text-[15.5px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
          />

          <div className="overflow-hidden rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035]">
            {loading && !catalog ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[14px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>Loading OpenRouter voice models…</span>
              </div>
            ) : visibleModels.length === 0 ? (
              <p className="px-4 py-4 text-[14px] text-muted-foreground">No voice models matching “{filter.trim()}”.</p>
            ) : (
              visibleModels.map((m, i) => {
                const active = m.id === effectiveModel;
                const rec = RECOMMENDED_STT_SET.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      onSelectModel(m.id);
                    }}
                    className={cn(
                      "flex min-h-[50px] w-full items-center gap-2.5 px-4 py-2 text-left transition-colors active:bg-foreground/10",
                      i > 0 && "border-t border-border/50",
                      active && "bg-primary/[0.09]",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("truncate text-[14.5px]", active ? "font-semibold text-primary" : "font-medium text-foreground")}>
                          {m.name}
                        </span>
                        {rec && (
                          <span className="shrink-0 rounded-full bg-foreground/8 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Top
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11.5px] text-muted-foreground">{m.id}</div>
                    </div>
                    {active && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 px-5 pt-2.5 pb-[max(1.1rem,env(safe-area-inset-bottom))]">
          {hasKey ? (
            <>
              <button
                type="button"
                onClick={startDictating}
                style={btnInk ? { color: btnInk } : undefined}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-[var(--et-r-md)] bg-primary text-primary-foreground px-5 text-[15px] font-semibold transition-transform active:scale-[0.97]"
              >
                <Mic className="size-4" strokeWidth={2.2} />
                <span>{startPrompt ? "Start dictating" : "Dictate now"}</span>
              </button>
              {!startPrompt && (
                <button
                  type="button"
                  onClick={commitModel}
                  className="m-glass-pill flex h-11 shrink-0 items-center justify-center rounded-[var(--et-r-control)] px-5 text-[15px] font-semibold text-foreground active:scale-[0.97]"
                >
                  Done
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic("light");
                onClose();
              }}
              className="m-glass-pill flex h-11 w-full items-center justify-center rounded-[var(--et-r-control)] text-[15px] font-semibold text-foreground active:scale-[0.97]"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}

/** Liquid Glass sheet for configuring Read Aloud (Text-to-Speech) model, voice & OpenRouter API key. */
function ReadAloudSheet({
  open,
  onClose,
  selectedModel,
  selectedVoice,
  onSave,
  playOnConfirm,
}: {
  open: boolean;
  onClose(): void;
  selectedModel: string | null;
  selectedVoice: string | null;
  onSave(model: string, voice: string | null, playNow: boolean): void;
  playOnConfirm: boolean;
}) {
  const consent = useAiConsent();
  const [catalog, setCatalog] = useState<TtsCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [draftModel, setDraftModel] = useState<string>(selectedModel || RECOMMENDED_TTS_IDS[0]);
  const [draftVoice, setDraftVoice] = useState<string | null>(selectedVoice);
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const sheet = useSheetDetent({ open, onClose });
  const btnInk = useReadableOn("--primary");

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const draftModelRef = useRef(draftModel);
  draftModelRef.current = draftModel;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTtsCatalog();
      setCatalog(res);
      if (!res.hasKey && draftModelRef.current !== DEVICE_TTS_ID) setEditingKey(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setFilter("");
      setKeyDraft("");
      setEditingKey(false);
      return;
    }
    setDraftModel(selectedModel || RECOMMENDED_TTS_IDS[0]);
    setDraftVoice(selectedVoice);
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onCloseRef.current();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, selectedModel, selectedVoice, load]);

  const activeEntry = useMemo(
    () => catalog?.models.find((m) => m.id === draftModel) ?? null,
    [catalog?.models, draftModel],
  );
  const voices = activeEntry?.voices ?? [];
  const effectiveVoice =
    draftModel === DEVICE_TTS_ID
      ? null
      : voices.length > 0
        ? voices.includes(draftVoice || "")
          ? draftVoice
          : voices[0]
        : null;

  const visibleModels = useMemo(() => {
    const list = catalog?.models ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
  }, [catalog?.models, filter]);

  const saveKey = async () => {
    const v = keyDraft.trim();
    if (!v) return;
    setSavingKey(true);
    try {
      await saveApiKey("OPENROUTER_API_KEY", v);
      haptic("success");
      toast.success("OpenRouter API key saved");
      setKeyDraft("");
      setEditingKey(false);
      setCatalog((cur) => (cur ? { ...cur, hasKey: true } : cur));
      void load();
    } catch (e) {
      haptic("error");
      toast.error("Couldn't save API key", { description: (e as Error).message });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKey = () => {
    if (!keyDraft.trim()) return;
    consent.confirm(["openrouter.ai"], () => void saveKey());
  };

  if (!open || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;
  const readyToSpeak = draftModel === DEVICE_TTS_ID || hasKey;

  const finishSave = () => {
    haptic("medium");
    onSave(draftModel, effectiveVoice, playOnConfirm);
    onClose();
  };

  const commit = () => {
    if (draftModel === DEVICE_TTS_ID) finishSave();
    else consent.confirm(["openrouter.ai"], finishSave);
  };

  return (
    <>
      {createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Read aloud voice" data-tts-sheet>
      <div className="m-scrim-in score-scrim absolute inset-0" onClick={onClose} />
      <div
        ref={sheet.ref}
        style={sheet.style}
        {...sheet.handlers}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[84dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t"
        onClick={(e) => e.stopPropagation()}
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-2.5 active:cursor-grabbing">
          <span className="h-1 w-10 rounded-full bg-foreground/22" />
        </div>

        <div data-grab className="flex shrink-0 touch-none items-center justify-between gap-2 px-5 pb-3">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">Read aloud</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Text-to-speech via OpenRouter or device voice</p>
          </div>
          <button
            type="button"
            aria-label="Close read aloud settings"
            onClick={() => {
              haptic("light");
              onClose();
            }}
            className="grid size-8 place-items-center rounded-full bg-foreground/10 text-foreground/80 active:scale-90"
          >
            <X className="size-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3">
          {/* OpenRouter API key card */}
          <div className="mb-4 rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className={cn("size-4 shrink-0", hasKey ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate text-[14px] font-medium text-foreground">
                  {hasKey ? "OpenRouter connected" : "OpenRouter key for AI voices"}
                </span>
              </div>
              {hasKey && (
                <button
                  type="button"
                  onClick={() => setEditingKey((v) => !v)}
                  className="shrink-0 text-[12.5px] font-medium text-muted-foreground active:text-foreground"
                >
                  {editingKey ? "Cancel" : "Change"}
                </button>
              )}
            </div>
            {(!hasKey || editingKey) && (
              <div className="mt-2.5">
                <p className="mb-2 text-[12.5px] leading-snug text-muted-foreground">
                  Add your OpenRouter key (<code className="font-mono text-[11.5px]">sk-or-…</code>) for natural AI voices, or pick Device voice below.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="password"
                    value={keyDraft}
                    onChange={(e) => setKeyDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && keyDraft.trim()) void handleSaveKey();
                    }}
                    placeholder="sk-or-v1-…"
                    aria-label="OpenRouter API key"
                    autoCapitalize="off"
                    autoCorrect="off"
                    spellCheck={false}
                    className="h-10 min-w-0 flex-1 rounded-[var(--et-r-control)] border border-border bg-background/75 px-3.5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                  />
                  <button
                    type="button"
                    disabled={!keyDraft.trim() || savingKey}
                    onClick={() => void handleSaveKey()}
                    style={keyDraft.trim() && btnInk ? { color: btnInk } : undefined}
                    className={cn(
                      "h-10 shrink-0 rounded-[var(--et-r-control)] px-4 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-45",
                      keyDraft.trim() ? "bg-primary" : "bg-foreground/12 text-muted-foreground",
                    )}
                  >
                    {savingKey ? <Loader2 className="size-4 animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Voice picker chips when selected OpenRouter model exposes voices */}
          {voices.length > 0 && draftModel !== DEVICE_TTS_ID && (
            <div className="mb-4">
              <div className="mb-1.5 px-1 text-[12.5px] font-medium text-muted-foreground">Voice</div>
              <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {voices.map((v) => {
                  const active = v === effectiveVoice;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        haptic("selection");
                        setDraftVoice(v);
                      }}
                      className={cn(
                        "h-8 shrink-0 rounded-full border px-3 text-[13px] font-medium transition-[transform,background-color,border-color,color] active:scale-95",
                        active
                          ? "border-transparent bg-primary font-semibold text-primary-foreground"
                          : "border-border bg-foreground/[0.04] text-foreground/85",
                      )}
                    >
                      {v}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TTS Model list */}
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-[12.5px] font-medium text-muted-foreground">Speech model</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                haptic("light");
                void load();
              }}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground active:text-foreground disabled:opacity-50"
            >
              <RotateCw className={cn("size-3", loading && "animate-spin")} />
              Refresh
            </button>
          </div>

          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter speech models…"
            aria-label="Filter speech models"
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="mb-2.5 h-10 w-full rounded-[var(--et-r-control)] border border-border bg-background/70 px-4 text-[15.5px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
          />

          <div className="overflow-hidden rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035]">
            {!filter.trim() && (
              <button
                type="button"
                onClick={() => {
                  haptic("selection");
                  setDraftModel(DEVICE_TTS_ID);
                  setDraftVoice(null);
                }}
                className={cn(
                  "flex min-h-[50px] w-full items-center gap-2.5 px-4 py-2 text-left transition-colors active:bg-foreground/10",
                  draftModel === DEVICE_TTS_ID && "bg-primary/[0.09]",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className={cn("truncate text-[14.5px]", draftModel === DEVICE_TTS_ID ? "font-semibold text-primary" : "font-medium text-foreground")}>
                    Device voice
                  </div>
                  <div className="truncate text-[12px] text-muted-foreground">Built-in iOS / browser speech · free, offline</div>
                </div>
                {draftModel === DEVICE_TTS_ID && <Check className="size-4 shrink-0 text-primary" />}
              </button>
            )}

            {loading && !catalog ? (
              <div className="flex items-center justify-center gap-2 border-t border-border/50 py-8 text-[14px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>Loading OpenRouter speech models…</span>
              </div>
            ) : visibleModels.length === 0 ? (
              <p className="border-t border-border/50 px-4 py-4 text-[14px] text-muted-foreground">
                No speech models matching “{filter.trim()}”.
              </p>
            ) : (
              visibleModels.map((m, i) => {
                const active = m.id === draftModel;
                const rec = RECOMMENDED_TTS_SET.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      setDraftModel(m.id);
                      setDraftVoice(m.voices[0] ?? null);
                    }}
                    className={cn(
                      "flex min-h-[50px] w-full items-center gap-2.5 border-t border-border/50 px-4 py-2 text-left transition-colors active:bg-foreground/10",
                      i === 0 && filter.trim() && "border-t-0",
                      active && "bg-primary/[0.09]",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("truncate text-[14.5px]", active ? "font-semibold text-primary" : "font-medium text-foreground")}>
                          {m.name}
                        </span>
                        {rec && (
                          <span className="shrink-0 rounded-full bg-foreground/8 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Top
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11.5px] text-muted-foreground">
                        {m.id}
                        {m.voices.length > 0 ? ` · ${m.voices.length} voices` : ""}
                      </div>
                    </div>
                    {active && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 px-5 pt-2.5 pb-[max(1.1rem,env(safe-area-inset-bottom))]">
          {readyToSpeak ? (
            <button
              type="button"
              onClick={commit}
              style={btnInk ? { color: btnInk } : undefined}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-[var(--et-r-md)] bg-primary text-primary-foreground px-5 text-[15px] font-semibold transition-transform active:scale-[0.97]"
            >
              <Volume2 className="size-4" strokeWidth={2.2} />
              <span>{playOnConfirm ? "Save & read aloud" : "Save voice"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic("light");
                onClose();
              }}
              className="m-glass-pill flex h-11 w-full items-center justify-center rounded-[var(--et-r-control)] text-[15px] font-semibold text-foreground active:scale-[0.97]"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}

const PULL_RING_R = 19;
const PULL_RING_C = 2 * Math.PI * PULL_RING_R;

/**
 * Pull-up-to-start-new-chat radial indicator: completely hidden at rest, revealed ONLY while
 * actively overscrolling up past the bottom of the chat via rAF-coalesced DOM transforms (zero layout thrash).
 */
function PullNewChatCue({
  ready,
  wrapRef,
  ringRef,
}: {
  ready: boolean;
  wrapRef: React.RefObject<HTMLDivElement | null>;
  ringRef: React.RefObject<SVGCircleElement | null>;
}) {
  const iconInk = useReadableOn("--primary");
  return (
    <div
      ref={wrapRef}
      aria-hidden={!ready}
      data-pull-new-chat
      className="pointer-events-none absolute inset-x-0 bottom-full z-10 mb-3 flex flex-col items-center justify-center gap-2 select-none"
      style={{
        opacity: 0,
        transform: "translate3d(0, 22px, 0) scale(0.76)",
        transition: "transform 240ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease",
      }}
    >
      <span
        className={cn(
          "relative grid size-[46px] place-items-center rounded-full transition-[background-color,transform,box-shadow] duration-180 ease-[cubic-bezier(0.32,0.72,0,1)]",
          ready
            ? "scale-108 bg-primary shadow-[0_0_24px_color-mix(in_oklab,var(--primary)_45%,transparent)]"
            : "bg-background/85",
        )}
        style={ready && iconInk ? { color: iconInk } : undefined}
      >
        {ready ? (
          <PhoneComposeIcon className="size-[21px]" />
        ) : (
          <svg viewBox="0 0 46 46" className="size-[46px] -rotate-90" aria-hidden="true">
            <circle cx="23" cy="23" r={PULL_RING_R} fill="none" stroke="currentColor" className="text-foreground/18" strokeWidth="2.8" />
            <circle
              ref={ringRef}
              cx="23"
              cy="23"
              r={PULL_RING_R}
              fill="none"
              stroke="var(--primary)"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeDasharray={`${PULL_RING_C} ${PULL_RING_C}`}
              strokeDashoffset={PULL_RING_C}
            />
          </svg>
        )}
      </span>
      <span className={cn("text-[13.5px] font-medium transition-colors", ready ? "text-foreground" : "text-muted-foreground")}>
        {ready ? "Release for new chat" : "New chat"}
      </span>
    </div>
  );
}

/** Memoized message stream so typing, focusing the composer, or keyboard viewport changes stay 120Hz. */
const PhoneMessageLog = memo(function PhoneMessageLog({
  messages,
  convId,
  hasLive,
  groups,
  onUndo,
  onRegenerate,
  ttsModel,
  ttsVoice,
  onConfigureTts,
  onConfirmAi,
}: {
  messages: Message[];
  convId: string;
  hasLive: boolean;
  groups?: ModelGroup[];
  onUndo(m: Message): void;
  /** Asks the last question again; undefined while that can't be done. */
  onRegenerate?(): void;
  ttsModel: string | null;
  ttsVoice: string | null;
  onConfigureTts(playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void): void;
  onConfirmAi(providers: (string | null | undefined)[], action: () => void, ask?: boolean): void;
}) {
  return (
    <>
      {messages.map((m, i) => {
        const last = i === messages.length - 1 && !hasLive;
        const c = m.role === "assistant" ? (m.content as AssistantContent) : null;
        const failed = !!c && (!!c.error || !!c.cut || (!!c.stopped && !messagePlainText(m)));
        // A reply that changed the collection is undone first, so asking again can't do the work twice.
        const again = last && !(c?.changed && !m.undone) ? onRegenerate : undefined;
        return (
        <div key={m.id} className="flex flex-col">
          <MessageView
            m={m}
            conv={convId}
            last={last}
            groups={groups}
            onUndo={() => onUndo(m)}
            hideReplyActions
          />
          {m.role === "assistant" && (
            <ReplyActions
              m={m}
              onUndo={m.canUndo ? () => onUndo(m) : undefined}
              onRegenerate={failed ? undefined : again}
              ttsModel={ttsModel}
              ttsVoice={ttsVoice}
              onConfigureTts={onConfigureTts}
              onConfirmAi={onConfirmAi}
            />
          )}
          {failed && again && <PhoneAskRetry onRetry={again} />}
        </div>
        );
      })}
    </>
  );
});

export function PhoneAskPage({
  onChanged,
  onProfile,
}: {
  onChanged(final: boolean): void;
  onProfile?(id: string | null): void;
}) {
  const chat = useAgentChat({
    onClose: () => {},
    onChanged,
    takeAsk: true,
    active: true,
    lastWith: true,
  });
  const {
    conv,
    convLoading,
    models,
    model,
    showModel,
    profile,
    profiles,
    text,
    setText,
    atts,
    setAtts,
    busy,
    live,
    scroller,
    fileInput,
    stick,
    openConv,
    pickModel,
    addFiles,
    send,
    stop,
    steer,
    canSteer,
    canSend,
    answer,
    answerQuestion,
    undo,
    edit,
    rename,
    removeConv,
    touchConv,
    readiness,
    pickProfile,
    unavailable,
    notConfigured,
    messages,
    empty,
    suggest,
    controls,
    pickControl,
    usage,
    reloadModels,
    reloadControls,
  } = chat;

  useI18n();
  const origin = useAskOrigin();
  useScreenLines("phone-ask-origin", useMemo(() => askOriginLines(origin), [origin]));
  const block = askBlock(readiness, useOnline());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const newChat = useCallback(() => {
    clearAskOrigin();
    void openConv(null);
  }, [openConv]);
  const nativeApp = isNativeApp();
  const remote = useRemoteAgent();
  const consent = useAiConsent();
  const confirmAiRef = useRef(consent.confirm);
  confirmAiRef.current = consent.confirm;
  const confirmAi = useCallback(
    (providers: (string | null | undefined)[], action: () => void, ask = false) => {
      confirmAiRef.current(providers, action, ask);
    },
    [],
  );
  const [retryingHost, setRetryingHost] = useState(false);
  const vp = usePhoneViewport(!nativeApp);
  const [focused, setFocused] = useState(false);
  const [composerOverride, setComposerOverride] = useState<"open" | "closed" | null>(null);
  const [canExpand, setCanExpand] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenHost, setFullscreenHost] = useState<HTMLDivElement | null>(null);
  const fullscreenRef = useRef(false);
  fullscreenRef.current = fullscreen;
  const attsRef = useRef(atts);
  attsRef.current = atts;
  const editorRef = useRef<ComposerEditorHandle>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const composerDrag = useRef<{ x: number; y: number; active: boolean; dir: "up" | "down" | null; fired: boolean; dragY: number; raf: number } | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bgTasksOpen, setBgTasksOpen] = useState(false);
  const bgSheet = useSheetDetent({ open: bgTasksOpen, onClose: () => setBgTasksOpen(false) });
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [sttModel, setSttModel] = useState<string | null>(() => {
    const saved = getSavedSttModel();
    return saved && !isLocalSttModel(saved) && !isDirectSttModel(saved) ? saved : null;
  });
  const [ttsModel, setTtsModel] = useState<string | null>(() => getSavedTtsModel());
  const [ttsVoice, setTtsVoice] = useState<string | null>(() => getSavedTtsVoice());
  const [ttsSheetOpen, setTtsSheetOpen] = useState(false);
  const pendingTtsPlayRef = useRef<((model: string, voice: string | null, confirmed?: boolean) => void) | null>(null);
  const openTtsSheet = useCallback((playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void) => {
    pendingTtsPlayRef.current = playAfter ?? null;
    setTtsSheetOpen(true);
  }, []);
  const handleSaveTts = useCallback((model: string, voice: string | null, playNow: boolean) => {
    saveTtsModel(model);
    saveTtsVoice(voice);
    setTtsModel(model);
    setTtsVoice(voice);
    const cb = pendingTtsPlayRef.current;
    pendingTtsPlayRef.current = null;
    if (playNow && cb) cb(model, voice, true);
  }, []);
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [voiceAction, setVoiceAction] = useState<"stop" | "send">("stop");
  const [voiceStartedAt, setVoiceStartedAt] = useState(0);
  const [voiceBars, setVoiceBars] = useState<number[]>(EMPTY_VOICE_BARS);
  const lastBarTickRef = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [voiceStartPrompt, setVoiceStartPrompt] = useState(false);

  // Consume the Home sheet action once, after the full composer has mounted.
  const attachRequested = useRef(false);
  useEffect(() => {
    const tool = takePhoneAskTool();
    if (tool === "model") setControlsOpen(true);
    if (tool === "history") setHistoryOpen(true);
    if (tool === "voice") {
      setVoiceStartPrompt(true);
      setVoiceSheetOpen(true);
    }
    if (tool === "attach") attachRequested.current = true;
  }, []);
  useEffect(() => {
    if (!attachRequested.current || notConfigured || unavailable) return;
    attachRequested.current = false;
    setAttachOpen(true);
  }, [notConfigured, unavailable]);

  const activeRecRef = useRef<ActiveRecording | null>(null);
  const [pullReady, setPullReady] = useState(false);
  const pullStart = useRef<number | null>(null);
  const pullVibrated = useRef(false);
  const pullProgressRef = useRef(0);
  const pullReadyRef = useRef(false);
  const pullRafRef = useRef(0);
  const pullWrapRef = useRef<HTMLDivElement>(null);
  const pullRingRef = useRef<SVGCircleElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const userTouchingRef = useRef(false);
  const settlingUntilRef = useRef(0);
  const sendInk = useReadableOn("--primary");

  useEffect(() => {
    onProfile?.(profile.id);
  }, [profile.id, onProfile]);

  // Keep profiles in sync when remote agent host state changes.
  useEffect(() => {
    const onRemote = () => {
      if (remoteAgentNow().status === "checking") return;
      void profilesApi.load().catch(() => {});
    };
    window.addEventListener(REMOTE_AGENT_EVENT, onRemote);
    return () => window.removeEventListener(REMOTE_AGENT_EVENT, onRemote);
  }, []);

  const doRetryRemoteHost = useCallback(async () => {
    if (retryingHost) return;
    haptic("light");
    setRetryingHost(true);
    try {
      const res = await probeRemoteAgent();
      if (res.ok) {
        if (res.profilesData) profilesApi.apply(res.profilesData);
        await profilesApi.load().catch(() => {});
        haptic("success");
      } else {
        haptic("error");
        toast.error("Remote host offline", { description: res.error });
      }
    } finally {
      setRetryingHost(false);
    }
  }, [retryingHost]);

  const retryRemoteHost = useCallback(() => {
    if (retryingHost) return;
    const provider = remote.url ? aiProviderId({ kind: "openai-chat", url: remote.url }) : null;
    confirmAi([provider], () => void doRetryRemoteHost());
  }, [retryingHost, remote.url, confirmAi, doRetryRemoteHost]);

  // Honor conversation switches from the drawer (existing chat or "+ New").
  useEffect(() => {
    const initial = takePendingPhoneChat();
    if (initial) {
      clearAskOrigin();
      void openConv(initial.conv);
    }
    const h = (e: Event) => {
      takePendingPhoneChat();
      const detail = (e as CustomEvent<{ conv: string | null; fresh?: boolean }>).detail;
      if (detail) {
        clearAskOrigin();
        void openConv(detail.conv);
      }
    };
    window.addEventListener(PHONE_ASK_EVENT, h);
    return () => window.removeEventListener(PHONE_ASK_EVENT, h);
  }, [openConv]);

  // Real controls offered by the active agent/harness
  const external = profile.brain.kind === "external";
  const harnessControl = controls.find((c) => c.category === "harness");
  const modelControl = controls.find((c) => c.category === "model");
  const effortControl = controls.find((c) => c.category === "thought_level");
  const isMainControl = (c: ChatControl) => c.category === "harness" || c.category === "model" || c.category === "thought_level";
  const extraControls = useMemo(() => (external ? controls.filter((c) => !isMainControl(c)) : []), [external, controls]);

  const activeHarnessLabel = useMemo(() => {
    if (!harnessControl) return null;
    const cur = harnessControl.options.find((o) => o.value === harnessControl.currentValue);
    return cur?.name || harnessControl.currentValue || null;
  }, [harnessControl]);

  const profileName = displayProfileName(profile);

  // Last served model name (fallback when model control doesn't expose a concrete label)
  const lastServedModel = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role === "assistant") {
        const served = (m.content as AssistantContent).model;
        if (served) return served;
      }
    }
    return "";
  }, [messages]);

  const activeModelInfo = useMemo(() => {
    if (modelControl) {
      const cur = modelControl.options.find((o) => o.value === modelControl.currentValue);
      const rawName = cur?.name || modelControl.currentValue;
      if (!isGenericModelName(rawName)) {
        const sep = rawName.indexOf(" · ");
        return {
          label: shortModelName(rawName),
          provider: sep >= 0 ? rawName.slice(0, sep) : activeHarnessLabel || profileName,
        };
      }
      if (!isGenericModelName(lastServedModel)) {
        return { label: shortModelName(lastServedModel), provider: activeHarnessLabel || profileName };
      }
      const firstReal = modelControl.options.find((o) => !isGenericModelName(o.name) && !isGenericModelName(o.value));
      if (firstReal) {
        const sep = firstReal.name.indexOf(" · ");
        return {
          label: shortModelName(firstReal.name),
          provider: sep >= 0 ? firstReal.name.slice(0, sep) : activeHarnessLabel || profileName,
        };
      }
    }
    const target = model ?? models?.default;
    if (target && models) {
      for (const g of models.groups) {
        const hit = g.models.find((m) => m.ref === target);
        if (hit && !isGenericModelName(hit.name || hit.ref)) {
          return { label: shortModelName(hit.name || hit.ref), provider: g.label };
        }
      }
    }
    if (!isGenericModelName(target)) return { label: shortModelName(target), provider: profileName };
    if (!isGenericModelName(lastServedModel)) return { label: shortModelName(lastServedModel), provider: activeHarnessLabel || profileName };
    const firstGroup = models?.groups.find((g) => g.models.length > 0);
    if (firstGroup) {
      const first = firstGroup.models[0];
      return { label: shortModelName(first.name || first.ref), provider: firstGroup.label };
    }
    return {
      label: "Select model",
      provider: external ? activeHarnessLabel || "External agent" : models?.configured ? "Built-in" : "No provider connected",
    };
  }, [modelControl, external, activeHarnessLabel, model, models, profileName, lastServedModel]);
  const activeModelLabel = activeModelInfo.label;

  const activeEffortLabel = useMemo(() => {
    if (!effortControl) return null;
    const cur = effortControl.options.find((o) => o.value === effortControl.currentValue);
    return cur?.name || effortControl.currentValue || null;
  }, [effortControl]);

  const resetPullCue = useCallback(() => {
    if (pullRafRef.current) {
      cancelAnimationFrame(pullRafRef.current);
      pullRafRef.current = 0;
    }
    pullProgressRef.current = 0;
    if (pullReadyRef.current) {
      pullReadyRef.current = false;
      setPullReady(false);
    }
    const wrap = pullWrapRef.current;
    if (wrap) {
      wrap.style.transition = "transform 240ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms ease";
      wrap.style.opacity = "0";
      wrap.style.transform = "translate3d(0, 22px, 0) scale(0.76)";
    }
    const ring = pullRingRef.current;
    if (ring) ring.style.strokeDashoffset = String(PULL_RING_C);
  }, []);

  // Pull-up overscroll gesture at the bottom of an active chat -> New chat.
  // Only engages once already at the very bottom and actively pulling up; updates cue via rAF DOM transforms.
  const onTouchStartScroll = (e: React.TouchEvent<HTMLDivElement>) => {
    userTouchingRef.current = true;
    settlingUntilRef.current = 0;
    if (empty || busy) return;
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 6;
    if (atBottom && e.touches[0]) {
      pullStart.current = e.touches[0].clientY;
      pullVibrated.current = false;
    } else {
      pullStart.current = null;
    }
  };

  const onTouchMoveScroll = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStart.current === null || !e.touches[0]) return;
    const el = scroller.current;
    if (!el) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 10;
    const dy = pullStart.current - e.touches[0].clientY; // positive when forcing downward/pulling content UP
    if (atBottom && dy > 14) {
      const p = Math.min(1, (dy - 14) / 92);
      pullProgressRef.current = p;
      const isReady = p >= 1;
      if (isReady !== pullReadyRef.current) {
        pullReadyRef.current = isReady;
        setPullReady(isReady);
      }
      if (isReady && !pullVibrated.current) {
        pullVibrated.current = true;
        haptic("rigid");
      }
      if (!pullRafRef.current) {
        pullRafRef.current = requestAnimationFrame(() => {
          pullRafRef.current = 0;
          const curP = pullProgressRef.current;
          const wrap = pullWrapRef.current;
          if (wrap) {
            wrap.style.transition = "none";
            wrap.style.opacity = Math.min(1, curP * 1.45).toFixed(3);
            wrap.style.transform = `translate3d(0, ${((1 - curP) * 22).toFixed(1)}px, 0) scale(${(0.76 + curP * 0.24).toFixed(3)})`;
          }
          const ring = pullRingRef.current;
          if (ring) {
            ring.style.strokeDashoffset = (PULL_RING_C * (1 - Math.max(0.02, curP))).toFixed(2);
          }
        });
      }
    } else if (pullProgressRef.current > 0) {
      resetPullCue();
    }
  };

  const onTouchEndScroll = () => {
    if (pullReadyRef.current) {
      haptic("success");
      newChat();
    }
    pullStart.current = null;
    pullVibrated.current = false;
    resetPullCue();
  };

  // Real OpenRouter speech-to-text dictation lifecycle.
  useEffect(() => {
    return () => {
      activeRecRef.current?.cancel();
      activeRecRef.current = null;
    };
  }, []);

  const handleSelectSttModel = useCallback((id: string) => {
    saveSttModel(id);
    setSttModel(id);
  }, []);

  const cancelDictation = useCallback(() => {
    haptic("soft");
    activeRecRef.current?.cancel();
    activeRecRef.current = null;
    setVoiceBars(EMPTY_VOICE_BARS);
    setVoiceState("idle");
  }, []);

  const beginRecording = useCallback(async () => {
    if (voiceState !== "idle") return;
    try {
      lastBarTickRef.current = 0;
      setVoiceBars(EMPTY_VOICE_BARS);
      const rec = await startVoiceRecording((lvl) => {
        const now = performance.now();
        if (now - lastBarTickRef.current < 58) return;
        lastBarTickRef.current = now;
        setVoiceBars((prev) => [...prev.slice(1), lvl]);
      });
      activeRecRef.current = rec;
      haptic("medium");
      if (!fullscreenRef.current) setFocused(false);
      editorRef.current?.blur();
      setVoiceStartedAt(Date.now());
      setVoiceState("recording");
    } catch (e) {
      haptic("error");
      const msg = (e as Error).message || "Microphone access was denied.";
      toast.error("Couldn't start dictation", { description: msg });
    }
  }, [voiceState]);

  const startDictation = useCallback((modelOverride?: string, confirmed = false) => {
    const raw = modelOverride || sttModel;
    const chosen = raw && !isLocalSttModel(raw) && !isDirectSttModel(raw) ? raw : null;
    if (!chosen) {
      setVoiceStartPrompt(true);
      setVoiceSheetOpen(true);
      return;
    }
    if (voiceState !== "idle") return;
    const provider = confirmed ? null : sttProviderId(chosen, getSavedLocalSttUrl());
    if (provider) {
      confirmAi([provider], () => void beginRecording());
      return;
    }
    void beginRecording();
  }, [sttModel, voiceState, confirmAi, beginRecording]);

  const transcribePayload = useCallback(async (payload: { data: string; format: string }, chosen: string, autoSend: boolean) => {
    setVoiceState("transcribing");
    try {
      const transcript = await transcribeAudio({ ...payload, model: chosen });
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      if (transcript) {
        haptic("success");
        const combined = textRef.current.trim() ? `${textRef.current.trimEnd()} ${transcript}` : transcript;
        if (autoSend && !busy) {
          setFullscreen(false);
          setComposerOverride(null);
          setFocused(false);
          editorRef.current?.blur();
          suggest(combined);
        } else {
          setText(combined);
          setComposerOverride("open");
          setFocused(true);
          requestAnimationFrame(() => editorRef.current?.focusEnd());
        }
      } else {
        toast("No speech detected");
      }
    } catch (e) {
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) {
        confirmAi([provider], () => void transcribePayload(payload, chosen, autoSend), true);
        return;
      }
      haptic("error");
      const err = e as Error & { needsKey?: boolean };
      if (err.needsKey) {
        toast.error("Add your OpenRouter API key to dictate");
        setVoiceStartPrompt(true);
        setVoiceSheetOpen(true);
      } else {
        toast.error("Transcription failed", { description: err.message });
      }
    }
  }, [setText, busy, suggest, confirmAi]);

  const finishDictation = useCallback(async (autoSend = false) => {
    const rec = activeRecRef.current;
    if (!rec) return;
    activeRecRef.current = null;
    haptic(autoSend ? "medium" : "light");
    setVoiceAction(autoSend ? "send" : "stop");
    setVoiceState("transcribing");
    const payload = await rec.stop().catch(() => null);
    if (!payload) {
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      toast("Didn't catch any audio");
      return;
    }
    const chosen =
      sttModel && !isLocalSttModel(sttModel) && !isDirectSttModel(sttModel) ? sttModel : RECOMMENDED_STT_IDS[0];
    await transcribePayload(payload, chosen, autoSend);
  }, [sttModel, transcribePayload]);

  const toggleMic = () => {
    if (voiceState === "recording") {
      void finishDictation(false);
      return;
    }
    if (voiceState === "transcribing") return;
    const chosen = sttModel && !isLocalSttModel(sttModel) && !isDirectSttModel(sttModel) ? sttModel : null;
    if (!chosen) {
      setVoiceStartPrompt(true);
      setVoiceSheetOpen(true);
      return;
    }
    startDictation(chosen);
  };

  // Keep the 2-row composer open at rest so the real active model pill stays visible and 1-tap reachable; fold during voice dictation or explicit swipe-down.
  const expanded =
    voiceState === "idle" &&
    (composerOverride !== "closed" || focused || text.length > 0 || atts.length > 0);

  const clearComposerDragDom = () => {
    const el = composerRef.current;
    if (!el) return;
    el.style.transform = "";
    el.style.transition = "";
  };

  const onComposerTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    if (composerDrag.current?.raf) cancelAnimationFrame(composerDrag.current.raf);
    composerDrag.current = { x: t.clientX, y: t.clientY, active: false, dir: null, fired: false, dragY: 0, raf: 0 };
  };

  const onComposerTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const d = composerDrag.current;
    const t = e.touches[0];
    if (!d || !t || d.fired) return;
    const dx = t.clientX - d.x;
    const dy = t.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dy) < 10 || Math.abs(dy) <= Math.abs(dx) * 1.15) return;
      if (dy < 0 && !expanded) {
        d.active = true;
        d.dir = "up";
      } else if (dy > 0 && expanded) {
        // Don't hijack scrolling inside a multi-line live Markdown composer.
        const sc = editorRef.current?.getScrollElement();
        if (sc && sc.scrollTop > 2) return;
        d.active = true;
        d.dir = "down";
      } else {
        return;
      }
    }
    if (d.dir === "up") {
      d.dragY = Math.max(-12, dy * 0.28);
      if (dy <= -24) {
        d.fired = true;
        if (d.raf) {
          cancelAnimationFrame(d.raf);
          d.raf = 0;
        }
        clearComposerDragDom();
        haptic("medium");
        setComposerOverride("open");
        return;
      }
    } else if (d.dir === "down") {
      d.dragY = Math.min(14, dy * 0.28);
      if (dy >= 24) {
        d.fired = true;
        if (d.raf) {
          cancelAnimationFrame(d.raf);
          d.raf = 0;
        }
        clearComposerDragDom();
        haptic("soft");
        setComposerOverride("closed");
        setFocused(false);
        editorRef.current?.blur();
        return;
      }
    }
    if (!d.raf) {
      d.raf = requestAnimationFrame(() => {
        d.raf = 0;
        if (composerDrag.current !== d || d.fired) return;
        const el = composerRef.current;
        if (!el) return;
        el.style.transition = "border-radius 360ms cubic-bezier(0.22, 1, 0.36, 1), padding 360ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = `translate3d(0, ${d.dragY.toFixed(1)}px, 0)`;
      });
    }
  };

  // Lock page rubber-band / scroll on iOS WKWebView & Safari while dragging inside the composer,
  // without cancelling tiny (<8 px) touchmove jitters during button taps (which would suppress iOS click).
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const onMove = (e: TouchEvent) => {
      const d = composerDrag.current;
      const touch = e.touches[0];
      const moved = !!d && !!touch && Math.hypot(touch.clientX - d.x, touch.clientY - d.y) >= 8;
      if (!d?.active && !moved) return;
      const sc = editorRef.current?.getScrollElement() ?? null;
      const scScrollable = !!sc && sc.scrollHeight > sc.clientHeight + 2 && sc.contains(e.target as Node);
      if (!scScrollable || d?.active) {
        if (e.cancelable) e.preventDefault();
      }
    };
    el.addEventListener("touchmove", onMove, { passive: false });
    return () => {
      el.removeEventListener("touchmove", onMove);
      if (composerDrag.current?.raf) cancelAnimationFrame(composerDrag.current.raf);
      if (pullRafRef.current) cancelAnimationFrame(pullRafRef.current);
    };
  }, []);

  const onComposerTouchEnd = () => {
    const d = composerDrag.current;
    if (d?.raf) cancelAnimationFrame(d.raf);
    composerDrag.current = null;
    clearComposerDragDom();
    // Focus directly inside synchronous touchend so iOS opens the native keyboard on swipe-up!
    if (d?.dir === "up" && d.fired) {
      setFocused(true);
      editorRef.current?.focus();
    }
  };
  // Ask the last question again: the chat goes back to it and a new reply takes the old one's place.
  const lastAsked = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return messages[i];
    return null;
  }, [messages]);
  const canRegenerate = !busy && readiness.status === "ready" && !!(lastAsked?.content as UserContent | undefined)?.text.trim();
  const regenerate = useCallback(() => {
    if (!lastAsked) return;
    stick.current = true;
    edit(lastAsked, (lastAsked.content as UserContent).text);
  }, [lastAsked, edit, stick]);

  const reviewConsent = useCallback(() => {
    void api.aiConsent().then(
      (status) => confirmAi(launchAsks(status, []), readiness.retry, true),
      (e: Error) => toast.error(e.message),
    );
  }, [confirmAi, readiness.retry]);

  const host = useMemo(() => ({ conv: conv?.id ?? "", send: suggest }), [conv?.id, suggest]);

  const chatMenuGroups: SheetAction[][] = [
    [
      { label: "New chat", icon: PhoneComposeIcon, onClick: newChat },
      {
        label: "Model, agent & effort",
        icon: SlidersHorizontal,
        hint: activeEffortLabel ? `${activeModelLabel} · ${activeEffortLabel}` : activeModelLabel,
        onClick: () => setControlsOpen(true),
      },
      {
        label: "Voice dictation",
        icon: Mic,
        hint: sttModel ? shortModelName(sttModel) : "Set up",
        onClick: () => {
          setVoiceStartPrompt(false);
          setVoiceSheetOpen(true);
        },
      },
      {
        label: "Read aloud voice",
        icon: Volume2,
        hint: !ttsModel
          ? "Set up"
          : ttsModel === DEVICE_TTS_ID
            ? "Device voice"
            : ttsVoice
              ? `${shortModelName(ttsModel)} · ${ttsVoice}`
              : shortModelName(ttsModel),
        onClick: () => openTtsSheet(),
      },
      ...(chat.bgTasks.length > 0
        ? [
            {
              label: "Running in background",
              icon: Loader2,
              hint: `${chat.bgTasks.length} active`,
              onClick: () => setBgTasksOpen(true),
            },
          ]
        : []),
      {
        label: "Agent clusters graph",
        icon: Network,
        onClick: () => navigate("/agents/graph", { top: true }),
      },
      ...(conv
        ? [
            {
              label: "Rename chat",
              icon: Pencil,
              onClick: () => {
                setRenameDraft(conv.title || "");
                setRenaming(true);
              },
            },
          ]
        : []),
      { label: "AI settings", icon: Settings2, onClick: openAiSettings },
    ],
    ...(conv
      ? [
          [
            {
              label: "Delete chat",
              icon: Trash2,
              tone: "danger" as const,
              onClick: () => void removeConv(conv.id),
            },
          ],
        ]
      : []),
  ];

  // Keep chat reliably pinned to the bottom when switching conversations, loading media/KaTeX,
  // or shrinking for the iOS keyboard (preventing skeleton height clamping from stranding scrollTop at 0).
  useLayoutEffect(() => {
    if (convLoading) {
      stick.current = true;
      settlingUntilRef.current = performance.now() + 1200;
      return;
    }
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    settlingUntilRef.current = performance.now() + 750;
    el.scrollTop = el.scrollHeight;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      raf2 = requestAnimationFrame(() => {
        if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [conv?.id, convLoading, scroller, stick]);

  useEffect(() => {
    const el = scroller.current;
    const log = logRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    if (log) ro.observe(log);
    return () => ro.disconnect();
  }, [conv?.id, convLoading, scroller, stick]);

  const lastSubmitAtRef = useRef(0);
  const handlePrimarySubmit = useCallback(() => {
    const now = Date.now();
    if (now - lastSubmitAtRef.current < 150) return;
    if (canSteer) {
      lastSubmitAtRef.current = now;
      haptic("medium");
      setFullscreen(false);
      steer();
      setComposerOverride(null);
      setFocused(false);
      editorRef.current?.blur();
    } else if (canSend) {
      lastSubmitAtRef.current = now;
      haptic("light");
      setFullscreen(false);
      send();
      setComposerOverride(null);
      setFocused(false);
      editorRef.current?.blur();
    }
  }, [canSteer, canSend, steer, send]);

  // A deck or note fills in its own name when it opens Ask; until the person adds to it, the suggestions still help.
  const draft = text.trim();
  const untouched = !draft || (!!origin?.title && (draft === `${origin.title}:` || draft === `Help me outline "${origin.title}"`));

  const showExpandBtn = expanded && canExpand && !fullscreen && voiceState === "idle" && !notConfigured && !unavailable;
  const composerPlaceholder = unavailable
    ? remote.url && remote.status === "offline"
      ? "Remote host offline"
      : !remote.url && serverless()
        ? "Connect host to chat"
        : "Desktop only"
    : busy
      ? `Steer ${profileName}…`
      : empty
        ? "Ask Etudex anything…"
        : "Send a message";

  const handleSubmitTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLButtonElement>) => {
      const d = composerDrag.current;
      const touch = e.changedTouches[0];
      if (d?.active || (d && touch && Math.hypot(touch.clientX - d.x, touch.clientY - d.y) >= 14)) return;
      if (e.cancelable) e.preventDefault();
      handlePrimarySubmit();
    },
    [handlePrimarySubmit],
  );

  const voiceDeck = (
    <PhoneVoiceDeck
      transcribing={voiceState === "transcribing"}
      action={voiceAction}
      startedAt={voiceStartedAt}
      bars={voiceBars}
      sendInk={sendInk}
      onCancel={cancelDictation}
      onFinish={(send) => void finishDictation(send)}
    />
  );

  return (
    <ProfileContext.Provider value={profile}>
      {chat.consentDialog}
      {consent.dialog}
      <div
        data-phone-ask
        data-empty={empty ? "true" : "false"}
        className="m-ask-chat fixed inset-x-0 flex flex-col overflow-hidden bg-background text-foreground overscroll-none"
        style={
          nativeApp
            ? { top: 0, bottom: 0 }
            : {
                top: vp.top,
                height: vp.keyboardOpen ? vp.height : "100dvh",
              }
        }
      >
        {/* Top frameless 3-column chrome over tight safe-area cap */}
        <div className="m-top-scrim pointer-events-none absolute inset-x-0 top-0 z-20 px-4 pt-[calc(0.85rem+env(safe-area-inset-top))] pb-2">
          <div className="m-ask-bar pointer-events-auto">
            <div className="m-ask-bar-side">
              <PhoneMenuButton />
              <PhoneGlassButton label={t("shell.phone.chatHistoryAria")} data-phone-ask-history onClick={() => setHistoryOpen(true)}>
                <History strokeWidth={1.85} />
              </PhoneGlassButton>
            </div>

            <button
              type="button"
              data-phone-ask-agent
              aria-haspopup="dialog"
              aria-label={t("agent.phone.header.modelAria", { model: activeModelLabel })}
              onClick={() => {
                haptic("light");
                setControlsOpen(true);
              }}
              className="m-ask-nav-agent min-w-0 max-w-full justify-self-center"
            >
              <span className="truncate">{activeModelLabel}</span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>

            <div className="m-ask-bar-side is-end">
              <PhoneGlassButton label="Chat options" data-phone-ask-more onClick={() => setMenuOpen(true)}>
                <MoreHorizontal />
              </PhoneGlassButton>
              <PhoneGlassButton label={t("agent.newChat")} data-phone-ask-new onClick={newChat}>
                <PhoneComposeIcon />
              </PhoneGlassButton>
            </div>
          </div>
          {chat.bgTasks.length > 0 && (
            <div className="pointer-events-none -mr-4 flex justify-end pt-1.5">
              <button
                type="button"
                data-phone-bg-pill
                aria-label={`${chat.bgTasks.length} running in background`}
                onClick={() => {
                  haptic("light");
                  setBgTasksOpen(true);
                }}
                className="pointer-events-auto m-glass-pill m-glass-pop-in inline-flex h-[32px] items-center gap-1.5 rounded-l-[var(--et-r-sm)] rounded-r-none border-r-0 pl-3 pr-2.5 text-[12.5px] font-semibold tabular-nums text-foreground transition-transform duration-200 ease-[var(--m-liquid-jelly)] active:scale-95"
              >
                <Loader2 className="size-3.5 animate-spin text-primary" strokeWidth={2.3} />
                <span>{chat.bgTasks.length}</span>
              </button>
            </div>
          )}
        </div>

        {/* Main conversation scroll area */}
        <div
          ref={scroller}
          data-agent-scroll
          onClick={() => {
            if (composerOverride === "open") setComposerOverride(null);
          }}
          onTouchStart={onTouchStartScroll}
          onTouchMove={onTouchMoveScroll}
          onTouchEnd={() => {
            userTouchingRef.current = false;
            onTouchEndScroll();
          }}
          onTouchCancel={() => {
            userTouchingRef.current = false;
            onTouchEndScroll();
          }}
          onWheel={() => {
            settlingUntilRef.current = 0;
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            if (performance.now() < settlingUntilRef.current && !userTouchingRef.current) {
              if (!atBottom) el.scrollTop = el.scrollHeight;
              stick.current = true;
              return;
            }
            stick.current = atBottom;
            // If the user scrolls upward away from the bottom, dismiss any pull-up cue immediately.
            if (!atBottom && pullProgressRef.current > 0) {
              resetPullCue();
            }
          }}
          className="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-x-none overscroll-y-contain px-4 pt-[calc(5.2rem+env(safe-area-inset-top))] pb-2"
        >
          {convLoading ? (
            <div className="m-reveal mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-6 pt-2" data-agent-loading aria-label="Loading conversation">
              {/* Simulated user bubble */}
              <div className="flex justify-end">
                <div className="m-shimmer h-10 w-[58%] rounded-[var(--et-r-lg)]" />
              </div>
              {/* Simulated assistant reply */}
              <div className="flex flex-col gap-2.5 pr-6">
                <div className="m-shimmer h-4 w-[92%] rounded-full" />
                <div className="m-shimmer h-4 w-[84%] rounded-full" />
                <div className="m-shimmer h-4 w-[66%] rounded-full" />
              </div>
              {/* Second user bubble */}
              <div className="flex justify-end pt-2">
                <div className="m-shimmer h-10 w-[44%] rounded-[var(--et-r-lg)]" />
              </div>
              {/* Second assistant reply */}
              <div className="flex flex-col gap-2.5 pr-4">
                <div className="m-shimmer h-4 w-[88%] rounded-full" />
                <div className="m-shimmer h-4 w-[95%] rounded-full" />
                <div className="m-shimmer h-4 w-[76%] rounded-full" />
                <div className="m-shimmer h-4 w-[52%] rounded-full" />
              </div>
            </div>
          ) : empty ? (
            block && block !== "agent" && !(unavailable && remote.url) ? (
              <PhoneAskBlocked kind={block} onSettings={openAiSettings} onRetry={readiness.retry} onConsent={reviewConsent} />
            ) : unavailable || block === "agent" ? (
              <div className="m-reveal my-auto flex flex-col items-center px-4 pb-8 text-center" data-agent-empty>
                <AgentAvatar profile={profile} size={56} className="mb-3 opacity-70" />
                <h1 className="text-[22px] leading-tight font-medium tracking-[-0.02em] text-foreground">
                  {profileName}
                </h1>
                <p className="mt-2 max-w-[18rem] text-[15px] leading-relaxed text-muted-foreground">
                  {remote.url && remote.status === "offline"
                    ? remote.error || "Remote host offline."
                    : profile.note || "Runs on the computer where it's set up."}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  {remote.url && (remote.status === "offline" || remote.status === "checking") ? (
                    <button
                      type="button"
                      disabled={retryingHost || remote.status === "checking"}
                      onClick={retryRemoteHost}
                      className="inline-flex h-10 items-center gap-1.5 rounded-[var(--et-r-control)] border border-border bg-foreground/[0.06] px-5 text-[14.5px] font-semibold text-foreground active:scale-95 disabled:opacity-60"
                    >
                      <RotateCw className={cn("size-4", (retryingHost || remote.status === "checking") && "animate-spin")} />
                      Retry host
                    </button>
                  ) : !remote.url && serverless() ? (
                    <button
                      type="button"
                      onClick={() => {
                        haptic("light");
                        openRemoteHostSettings();
                      }}
                      className="inline-flex h-10 items-center gap-1.5 rounded-[var(--et-r-control)] border border-primary/35 bg-primary/14 px-5 text-[14.5px] font-semibold text-primary active:scale-95"
                    >
                      Connect host
                    </button>
                  ) : null}
                  {(() => {
                    const fallbackProfile = profiles.profiles.find((p) => p.available);
                    return fallbackProfile ? (
                      <button
                        type="button"
                        onClick={() => {
                          haptic("medium");
                          pickProfile(fallbackProfile.id);
                        }}
                        style={sendInk ? { color: sendInk } : undefined}
                        className="h-10 rounded-[var(--et-r-control)] bg-primary px-5 text-[14.5px] font-semibold active:scale-95"
                      >
                        Talk to {displayProfileName(fallbackProfile)}
                      </button>
                    ) : null;
                  })()}
                </div>
              </div>
            ) : profile.banner && profile.available ? (
              <div className="agent-rise my-auto w-full py-3" data-agent-empty>
                <EtudeImg src={mediaUrl(profile.banner)} alt={profileName} draggable={false} className="agent-banner" />
              </div>
            ) : (
              <div className="m-reveal mx-auto mt-auto flex w-full max-w-[608px] flex-col px-0.5 pb-1.5 text-left" data-agent-empty data-ask-welcome="etudex">
                <div className="mb-3.5 ml-1 text-muted-foreground/85" aria-hidden="true">
                  <Logo className="size-11 text-current" />
                </div>
                <h1 className="mb-2 px-1.5 text-[20px] leading-[1.3] font-[580] tracking-[-0.028em] text-foreground">
                  How can I help today?
                </h1>
                {!convLoading && voiceState === "idle" && untouched && (
                  <div data-ask-starters data-no-swipe className="flex flex-col">
                    <PhoneAskStarters
                      origin={origin}
                      onPick={(prompt) => {
                        haptic("light");
                        setText(prompt);
                        setComposerOverride("open");
                        requestAnimationFrame(() => editorRef.current?.focus());
                      }}
                    />
                  </div>
                )}
              </div>
            )
          ) : (
            <RichContext.Provider value={host}>
              <YouContext.Provider value>
                <div ref={logRef} key={conv?.id ?? "live"} className="m-reveal mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-5" data-agent-log>
                  <PhoneMessageLog
                    messages={messages}
                    convId={conv!.id}
                    hasLive={!!live}
                    groups={models?.groups}
                    onUndo={undo}
                    onRegenerate={canRegenerate ? regenerate : undefined}
                    ttsModel={ttsModel}
                    ttsVoice={ttsVoice}
                    onConfigureTts={openTtsSheet}
                    onConfirmAi={confirmAi}
                  />
                  {live && (
                    <>
                      {live.user && <MessageView m={live.user} conv={conv?.id ?? ""} />}
                      <LiveView live={live} onAnswer={answer} onAnswerQuestion={answerQuestion} />
                      {live.error && !busy && canRegenerate && <PhoneAskRetry onRetry={regenerate} />}
                    </>
                  )}
                </div>
              </YouContext.Provider>
            </RichContext.Provider>
          )}
        </div>

        {/* Floating morphing glass composer: ONE persistent, unmoving textarea so iOS opens the keyboard on tap #1 */}
        <div
          className={cn(
            "relative shrink-0 touch-none overscroll-none px-3.5 pt-1",
            !nativeApp && vp.keyboardOpen ? "pb-2" : "pb-[max(32px,env(safe-area-inset-bottom))]",
          )}
          data-agent-composer-wrap
          data-above-keyboard
        >
          {!empty && !busy && (
            <PullNewChatCue
              ready={pullReady}
              wrapRef={pullWrapRef}
              ringRef={pullRingRef}
            />
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept={NATIVE_ATTACH}
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <input
            ref={photoInput}
            type="file"
            multiple
            hidden
            accept="image/*"
            onChange={(e) => {
              addFiles([...(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          {!empty && block && (
            <PhoneAskBlocked kind={block} compact onSettings={openAiSettings} onRetry={readiness.retry} onConsent={reviewConsent} />
          )}
          {origin && !block && voiceState === "idle" && <PhoneAskOriginChip origin={origin} onClear={clearAskOrigin} />}

          <div
            ref={composerRef}
            data-agent-composer
            className={cn(
              "m-composer mx-auto max-w-md touch-none overscroll-none",
              expanded ? "is-expanded" : "is-collapsed",
              showExpandBtn && "has-expand",
              voiceState !== "idle" && "is-voice",
            )}
            onTouchStart={onComposerTouchStart}
            onTouchMove={onComposerTouchMove}
            onTouchEnd={onComposerTouchEnd}
            onTouchCancel={onComposerTouchEnd}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setComposerOverride(null);
                editorRef.current?.focus();
              }
            }}
          >
            {showExpandBtn && (
              <button
                type="button"
                data-agent-composer-expand
                aria-label={t("agent.composer.expandAria")}
                title={t("agent.composer.expandAria")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  haptic("light");
                  setFullscreen(true);
                }}
                className="achat-expand-btn m-composer-expand-btn"
              >
                <Maximize2 className="size-[14px]" strokeWidth={2.1} />
              </button>
            )}

            {atts.length > 0 && (
              <div data-agent-atts className={cn("mb-2 flex flex-wrap items-center gap-2", showExpandBtn && "pr-10")}>
                {atts.map((a) => (
                  <AttachmentChip
                    key={"key" in a ? a.key : a.id}
                    a={a}
                    conv={conv?.id}
                    onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined}
                  />
                ))}
              </div>
            )}

            {/* Main input row: persistent live-Markdown CodeMirror editor so iOS opens the keyboard on tap #1 */}
            <div className={cn("m-composer-row relative flex items-center", expanded ? "min-h-[26px]" : "min-h-[38px]")}>
              <ComposerEditor
                ref={editorRef}
                value={text}
                onChange={(next) => {
                  if (composerOverride === "closed") setComposerOverride(null);
                  setText(next);
                }}
                onFocusChange={(f) => {
                  if (f) {
                    setComposerOverride(null);
                    setFocused(true);
                  } else if (!fullscreenRef.current && !textRef.current.trim() && attsRef.current.length === 0) {
                    setFocused(false);
                    setComposerOverride(null);
                  }
                }}
                onSubmit={handlePrimarySubmit}
                onPasteFiles={addFiles}
                onEscape={() => {
                  if (fullscreenRef.current) {
                    setFullscreen(false);
                    return true;
                  }
                  return false;
                }}
                onToggleExpand={() => {
                  if (fullscreenRef.current || canExpand) setFullscreen((v) => !v);
                }}
                onCanExpandChange={setCanExpand}
                expanded={fullscreen}
                phone
                fullscreenHost={fullscreenHost}
                hasExpandBtn={showExpandBtn && atts.length === 0}
                placeholder={composerPlaceholder}
                ariaLabel="Message"
                disabled={!!notConfigured || unavailable}
                hidden={voiceState !== "idle" && !fullscreen}
                compactStyle={expanded ? "phone-expanded" : "phone-pill"}
                className={cn(
                  "m-composer-input min-w-0 flex-1",
                  text.includes("\n") || text.length > 80 || canExpand ? "touch-pan-y" : "touch-none",
                )}
              />

              <button
                type="button"
                aria-label="Attach files"
                aria-hidden={expanded || voiceState !== "idle"}
                tabIndex={expanded || voiceState !== "idle" ? -1 : 0}
                disabled={!!notConfigured || unavailable}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  haptic("light");
                  setAttachOpen(true);
                }}
                className={cn(
                  "absolute left-0 grid size-9 place-items-center rounded-full text-foreground/85 transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 active:bg-foreground/12",
                  expanded || voiceState !== "idle"
                    ? "pointer-events-none translate-y-4 scale-75 opacity-0 disabled:opacity-0"
                    : "translate-y-0 scale-100 opacity-100 disabled:opacity-40",
                )}
              >
                <Plus className="size-[21px]" strokeWidth={2} />
              </button>

              {busy ? (
                <button
                  type="button"
                  aria-label="Stop"
                  aria-hidden={expanded || voiceState !== "idle"}
                  tabIndex={expanded || voiceState !== "idle" ? -1 : 0}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic("rigid");
                    stop();
                  }}
                  style={sendInk ? { color: sendInk } : undefined}
                  className={cn(
                    "absolute right-0 grid size-9 place-items-center rounded-full bg-primary transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90",
                    expanded || voiceState !== "idle"
                      ? "pointer-events-none translate-y-4 scale-75 opacity-0"
                      : "translate-y-0 scale-100 opacity-100",
                  )}
                >
                  <Square className="size-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Voice input"
                  aria-hidden={expanded || voiceState !== "idle"}
                  tabIndex={expanded || voiceState !== "idle" ? -1 : 0}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic("light");
                    toggleMic();
                  }}
                  className={cn(
                    "absolute right-0 grid size-9 place-items-center rounded-full text-foreground/85 transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 active:bg-foreground/12",
                    expanded || voiceState !== "idle"
                      ? "pointer-events-none translate-y-4 scale-75 opacity-0"
                      : "translate-y-0 scale-100 opacity-100",
                  )}
                >
                  <Mic className="size-[20px]" strokeWidth={1.9} />
                </button>
              )}

            </div>

            {voiceState !== "idle" && !fullscreen && voiceDeck}

            {/* Smooth 120Hz grid-row morph tray */}
            <div className={cn("m-composer-tray", expanded && "is-open")} aria-hidden={!expanded}>
              <div className="m-composer-tray-inner">
              <div className="flex items-center justify-between gap-1.5 pt-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1">
                    <button
                      type="button"
                      aria-label="Attach files"
                      disabled={!!notConfigured || unavailable}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        haptic("light");
                        setAttachOpen(true);
                      }}
                      className="grid size-9 shrink-0 place-items-center rounded-full text-foreground/75 transition-transform active:scale-90 disabled:opacity-40"
                    >
                      <Plus className="size-[20px]" strokeWidth={2} />
                    </button>
                  </div>

                  {/* Clean right actions: Mic + Send / Stop / Steer (Permissions & Context live in Agent & controls) */}
                  <div className="flex shrink-0 items-center gap-0.5">
                    {!busy && (
                      <button
                        type="button"
                        aria-label={voiceState === "recording" ? "Stop dictation" : "Voice input"}
                        disabled={voiceState === "transcribing" || !!notConfigured || unavailable}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={toggleMic}
                        className={cn(
                          "grid size-9 place-items-center rounded-full text-foreground/75 transition-colors disabled:opacity-45",
                          voiceState === "recording" && "text-primary",
                        )}
                      >
                        {voiceState === "transcribing" ? (
                          <Loader2 className="size-[17px] animate-spin text-primary" />
                        ) : (
                          <Mic className="size-[18px]" strokeWidth={1.9} />
                        )}
                      </button>
                    )}

                    {canSteer ? (
                      <button
                        type="button"
                        aria-label="Steer"
                        data-agent-steer-send
                        onMouseDown={(e) => e.preventDefault()}
                        onTouchEnd={handleSubmitTouchEnd}
                        onClick={handlePrimarySubmit}
                        style={sendInk ? { color: sendInk } : undefined}
                        className="ml-1 grid size-9 place-items-center rounded-full bg-primary transition-transform active:scale-90"
                      >
                        <CornerUpRight className="size-[18px]" strokeWidth={2.2} />
                      </button>
                    ) : busy ? (
                      <button
                        type="button"
                        aria-label="Stop"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          haptic("medium");
                          stop();
                        }}
                        disabled={!!chat.live?.lost}
                        style={sendInk ? { color: sendInk } : undefined}
                        className="ml-1 grid size-9 place-items-center rounded-full bg-primary transition-transform active:scale-90 disabled:opacity-40"
                      >
                        <Square className="size-[13px] fill-current" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label="Send"
                        disabled={!canSend}
                        onMouseDown={(e) => e.preventDefault()}
                        onTouchEnd={handleSubmitTouchEnd}
                        onClick={handlePrimarySubmit}
                        style={canSend && sendInk ? { color: sendInk } : undefined}
                        className="ml-1 grid size-9 place-items-center rounded-full m-ask-send bg-primary text-primary-foreground transition-transform active:scale-90"
                      >
                        <ArrowUp className="size-[19px]" strokeWidth={2.3} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              </div>
          </div>
        </div>

        {/* Distraction-free fullscreen live-Markdown composer portal (Liquid Glass floating controls) */}
        {fullscreen &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("agent.composer.expandAria")}
              data-agent-composer-fullscreen
              data-phone-fullscreen
              data-kb-open={!nativeApp && vp.keyboardOpen ? "true" : undefined}
              className={cn("achat-fs-overlay m-fs-overlay", atts.length > 0 && "has-meta")}
              style={
                nativeApp
                  ? { top: 0, bottom: 0 }
                  : {
                      top: vp.top,
                      height: vp.keyboardOpen ? vp.height : "100dvh",
                    }
              }
            >
              <button
                type="button"
                data-agent-composer-collapse
                aria-label={t("agent.composer.collapseAria")}
                title={t("agent.composer.collapseAria")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  haptic("light");
                  setFullscreen(false);
                  requestAnimationFrame(() => editorRef.current?.focus());
                }}
                className="m-glass-btn achat-fs-collapse m-fs-collapse"
              >
                <Minimize2 className="size-[16px]" strokeWidth={2.1} />
              </button>

              <div
                className="achat-fs-body"
                onClick={(e) => {
                  if (e.target === e.currentTarget) editorRef.current?.focusEnd();
                }}
              >
                {atts.length > 0 && (
                  <div className="achat-fs-meta m-fs-meta">
                    <div data-agent-atts className="flex flex-wrap items-center gap-2 pr-14">
                      {atts.map((a) => (
                        <AttachmentChip
                          key={"key" in a ? a.key : a.id}
                          a={a}
                          conv={conv?.id}
                          onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined}
                        />
                      ))}
                    </div>
                  </div>
                )}
                <div ref={setFullscreenHost} className="achat-fs-editor note-md-editor" />
              </div>

              <div className="achat-fs-bottom-fade" aria-hidden="true" />

              <div className={cn("achat-fs-dock m-fs-dock", voiceState !== "idle" && "is-voice")}>
                {voiceState !== "idle" ? (
                  voiceDeck
                ) : (
                  <>
                    <button
                      type="button"
                      aria-label="Attach files"
                      disabled={!!notConfigured || unavailable}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        haptic("light");
                        setAttachOpen(true);
                      }}
                      className="grid size-9 shrink-0 place-items-center rounded-full text-foreground/85 transition-transform active:scale-90 active:bg-foreground/12 disabled:opacity-40"
                    >
                      <Plus className="size-[20px]" strokeWidth={2} />
                    </button>

                    {!busy && (
                      <button
                        type="button"
                        aria-label="Voice input"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={toggleMic}
                        className="grid size-9 shrink-0 place-items-center rounded-full text-foreground/85 transition-transform active:scale-90 active:bg-foreground/12"
                      >
                        <Mic className="size-[18px]" strokeWidth={1.9} />
                      </button>
                    )}

                    {canSteer ? (
                      <button
                        type="button"
                        aria-label="Steer"
                        data-agent-steer-send
                        onMouseDown={(e) => e.preventDefault()}
                        onTouchEnd={handleSubmitTouchEnd}
                        onClick={handlePrimarySubmit}
                        style={sendInk ? { color: sendInk } : undefined}
                        className="grid size-9 shrink-0 place-items-center rounded-full bg-primary transition-transform active:scale-90"
                      >
                        <CornerUpRight className="size-[18px]" strokeWidth={2.2} />
                      </button>
                    ) : busy ? (
                      <button
                        type="button"
                        aria-label="Stop"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          haptic("medium");
                          stop();
                        }}
                        disabled={!!chat.live?.lost}
                        style={sendInk ? { color: sendInk } : undefined}
                        className="grid size-9 shrink-0 place-items-center rounded-full bg-primary transition-transform active:scale-90 disabled:opacity-40"
                      >
                        <Square className="size-[13px] fill-current" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label="Send"
                        disabled={!canSend}
                        onMouseDown={(e) => e.preventDefault()}
                        onTouchEnd={handleSubmitTouchEnd}
                        onClick={handlePrimarySubmit}
                        style={canSend && sendInk ? { color: sendInk } : undefined}
                        className={cn(
                          "grid size-9 shrink-0 place-items-center rounded-full transition-[transform,background-color,color,opacity] active:scale-90",
                          canSend ? "bg-primary" : "bg-foreground/12 text-muted-foreground",
                        )}
                      >
                        <ArrowUp className="size-[19px]" strokeWidth={2.3} />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>,
            document.body,
          )}

        {/* Clean 2-Level Agent & Controls Sheet + Full-Height Searchable Model Picker */}
        <ControlsOverlay
          open={controlsOpen}
          onClose={() => setControlsOpen(false)}
          vp={vp}
          modelLabel={activeModelLabel}
          modelProviderLabel={activeModelInfo.provider}
          harnessControl={harnessControl}
          effortControl={effortControl}
          modelControl={modelControl}
          extraControls={extraControls}
          showBuiltinModels={showModel}
          builtinModels={models}
          builtinModelValue={model}
          onPickBuiltinModel={pickModel}
          onPickControl={pickControl}
          onReloadModels={reloadModels}
          onReloadControls={reloadControls}
          profiles={profiles.profiles}
          currentProfile={profile}
          onPickProfile={(id) => pickProfile(id)}
          usage={usage}
          canCompact={!empty && !busy && !unavailable && !notConfigured}
          onCompactThread={() => {
            setControlsOpen(false);
            suggest("/compact");
          }}
          external={external ? profileName : undefined}
          notConfigured={!!notConfigured}
          busy={busy}
        />

        {/* Voice dictation model & OpenRouter key sheet */}
        <VoiceDictationSheet
          open={voiceSheetOpen}
          onClose={() => setVoiceSheetOpen(false)}
          selectedModel={sttModel}
          onSelectModel={handleSelectSttModel}
          onStartDictation={(modelId) => startDictation(modelId, true)}
          startPrompt={voiceStartPrompt}
        />

        {/* Read aloud (TTS) model, voice & OpenRouter key sheet */}
        <ReadAloudSheet
          open={ttsSheetOpen}
          onClose={() => {
            pendingTtsPlayRef.current = null;
            setTtsSheetOpen(false);
          }}
          selectedModel={ttsModel}
          selectedVoice={ttsVoice}
          onSave={handleSaveTts}
          playOnConfirm={!!pendingTtsPlayRef.current}
        />

        <PhoneAskHistory
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          vp={vp}
          activeId={conv?.id ?? null}
          onPick={(id) => {
            haptic("light");
            setHistoryOpen(false);
            clearAskOrigin();
            void openConv(id);
          }}
          onChanged={touchConv}
          onRemove={removeConv}
        />

        <PhoneAskAttach
          open={attachOpen}
          onClose={() => setAttachOpen(false)}
          vp={vp}
          onPhotos={() => photoInput.current?.click()}
          onFiles={() => fileInput.current?.click()}
          onAdd={addFiles}
        />

        {/* Chat options ActionSheet */}
        <ActionSheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={conv?.title || "Chat"}
          description={activeEffortLabel ? `${activeModelLabel} · ${activeEffortLabel}` : activeModelLabel}
          groups={chatMenuGroups}
        />

        {/* Background tasks sheet (moved out of composer area into top-right ... menu) */}
        {bgTasksOpen && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Running in background">
            <div className="m-scrim-in score-scrim absolute inset-0" onClick={() => setBgTasksOpen(false)} />
            <div
              ref={bgSheet.ref}
              style={bgSheet.style}
              {...bgSheet.handlers}
              className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[75dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
            >
              <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-3 active:cursor-grabbing">
                <span className="h-1 w-10 rounded-full bg-foreground/22" />
              </div>
              <div data-grab className="flex shrink-0 touch-none items-center justify-between px-2 pb-3">
                <div>
                  <h2 className="text-[18px] font-semibold tracking-[-0.02em]">Running in background</h2>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {chat.bgTasks.length === 0
                      ? "No background tasks running."
                      : `${chat.bgTasks.length} active ${chat.bgTasks.length === 1 ? "process" : "processes"}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setBgTasksOpen(false);
                      navigate("/agents/graph", { top: true });
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[var(--et-r-control)] bg-primary px-3.5 text-[14px] font-semibold text-primary-foreground active:scale-95"
                  >
                    <Network className="size-4" strokeWidth={1.9} />
                    <span>Graph</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBgTasksOpen(false)}
                    className="h-9 rounded-[var(--et-r-control)] bg-foreground/10 px-4 text-[14px] font-semibold text-foreground active:scale-95"
                  >
                    Done
                  </button>
                </div>
              </div>
              {chat.bgTasks.length > 0 && (
                <div className="max-h-[55dvh] overflow-y-auto px-1">
                  <BackgroundTasksBar tasks={chat.bgTasks} />
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}

        {/* Inline rename dialog (portaled so overflow-hidden never clips it) */}
        {renaming && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-50 grid place-items-center px-6" role="dialog" aria-modal="true" aria-label="Rename chat">
            <div className="m-scrim-in score-scrim absolute inset-0" onClick={() => setRenaming(false)} />
            <div className="m-glass-pill m-glass-pop-in relative z-10 w-full max-w-sm rounded-[var(--et-r-lg)] p-5">
              <h2 className="text-[17px] font-semibold">Rename chat</h2>
              <input
                autoFocus
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    haptic("success");
                    rename(renameDraft);
                    setRenaming(false);
                  } else if (e.key === "Escape") {
                    setRenaming(false);
                  }
                }}
                placeholder="Chat title"
                className="mt-3 h-11 w-full rounded-[var(--et-r-control)] border border-border bg-background/80 px-3.5 text-[16px] outline-none"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRenaming(false)}
                  className="h-9 rounded-[var(--et-r-control)] px-4 text-[14px] font-medium text-muted-foreground"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic("success");
                    rename(renameDraft);
                    setRenaming(false);
                  }}
                  style={sendInk ? { color: sendInk } : undefined}
                  className="h-9 rounded-[var(--et-r-md)] bg-primary text-primary-foreground px-5 text-[14px] font-semibold"
                >
                  Save
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      </div>
    </ProfileContext.Provider>
  );
}
