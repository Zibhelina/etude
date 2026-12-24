import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { fmtFixedPercent, t } from "@/lib/i18n";
import { useAiConsent } from "@/components/ai-consent";
import { aiProviderId } from "@/components/settings-model";
import { useSheetDetent } from "@/components/phone-shell";
import { shortModelName } from "../phone-ask-starters";
import { haptic } from "@/lib/haptics";
import { serverless } from "@/lib/native";
import { probeRemoteAgent, useRemoteAgent } from "@/lib/remote-agent";
import { profilesApi, type ProfileView } from "@/lib/agent-profiles";
import { permissionStore, type ChatControl, type ContextUse, type ModelGroup } from "@/lib/agent";
import { cn } from "@/lib/utils";
import { PHONE_PERMISSIONS, formatCompactTokens, formatHarnessOptions, loadPinnedModels, savePinnedModels } from "./model";
import { HarnessPanel, PermissionsPanel, ProfilePanel, RootPanel } from "./controls-panels";
import { ModelPanel } from "./model-panel";

/** Clean 2-level Agent & controls sheet (zero nested scroll box) with full-height searchable model picker. */
export function ControlsOverlay({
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
              <RootPanel
                modelLabel={modelLabel}
                harnessControl={harnessControl}
                effortControl={effortControl}
                extraControls={extraControls}
                currentProfile={currentProfile}
                usage={usage}
                canCompact={canCompact}
                onCompactThread={onCompactThread}
                busy={busy}
                remote={remote}
                permission={permission}
                currentPerm={currentPerm}
                setLevel={setLevel}
                pendingKey={pendingKey}
                activeHarnessOption={activeHarnessOption}
                effortOpts={effortOpts}
                hasEffort={hasEffort}
                commitControl={commitControl}
                pct={pct}
                ctxSummary={ctxSummary}
                activeModelMeta={activeModelMeta}
              />
            )}

            {level === "model" && (
              <ModelPanel
                onClose={onClose}
                modelControl={modelControl}
                busy={busy}
                setLevel={setLevel}
                modelFilter={modelFilter}
                setModelFilter={setModelFilter}
                providerFilter={providerFilter}
                setProviderFilter={setProviderFilter}
                reloading={reloading}
                pendingKey={pendingKey}
                filterInputRef={filterInputRef}
                pinnedSet={pinnedSet}
                modelChoices={modelChoices}
                providerTabs={providerTabs}
                filteredModels={filteredModels}
                togglePinModel={togglePinModel}
                commitControl={commitControl}
                commitBuiltinModel={commitBuiltinModel}
                handleReload={handleReload}
                noProviderConfigured={noProviderConfigured}
              />
            )}

            {level === "profile" && (
              <ProfilePanel
                onClose={onClose}
                profiles={profiles}
                currentProfile={currentProfile}
                onPickProfile={onPickProfile}
                busy={busy}
                remote={remote}
                setLevel={setLevel}
                retryingHost={retryingHost}
                activeHarnessOption={activeHarnessOption}
                retryHost={retryHost}
                remoteOffline={remoteOffline}
                canConnectHost={canConnectHost}
              />
            )}

            {level === "harness" && (
              <HarnessPanel
                harnessControl={harnessControl}
                busy={busy}
                setLevel={setLevel}
                setModelFilter={setModelFilter}
                pendingKey={pendingKey}
                harnessOptions={harnessOptions}
                commitControl={commitControl}
              />
            )}

            {level === "permissions" && (
              <PermissionsPanel external={external} permission={permission} setLevel={setLevel} />
            )}
          </div>
        </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}
