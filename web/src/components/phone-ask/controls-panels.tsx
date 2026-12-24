import { Check, ChevronLeft, ChevronRight, Cpu, Layers, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { t } from "@/lib/i18n";
import { AgentAvatar, displayProfileName, openAgentSettings } from "@/components/agent-avatar";
import { haptic } from "@/lib/haptics";
import type { ProfileView } from "@/lib/agent-profiles";
import { permissionStore, type ChatControl, type ContextUse } from "@/lib/agent";
import { cn } from "@/lib/utils";
import { PHONE_PERMISSIONS, openRemoteHostSettings, profileSubtitle } from "./model";
import type { Dispatch, SetStateAction } from "react";
import type { LucideIcon } from "lucide-react";
import type { Permission } from "@/lib/agent";
import type { RemoteAgentState } from "@/lib/remote-agent";

interface RootPanelProps {
  modelLabel: string;
  harnessControl: ChatControl | undefined;
  effortControl: ChatControl | undefined;
  extraControls: ChatControl[];
  currentProfile: ProfileView;
  usage: ContextUse | null;
  canCompact: boolean;
  onCompactThread: () => void;
  busy: boolean;
  remote: RemoteAgentState;
  permission: Permission;
  currentPerm: { value: Permission; short: string; nameKey: string; saysKey: string; Icon: LucideIcon; };
  setLevel: Dispatch<SetStateAction<"root" | "model" | "profile" | "harness" | "permissions">>;
  pendingKey: string | null;
  activeHarnessOption: { value: string; name: string; tag?: string; } | null;
  effortOpts: { value: string; name: string; description?: string; }[];
  hasEffort: boolean;
  commitControl: (id: string, value: string, kind?: "selection" | "medium") => Promise<void>;
  pct: number | null;
  ctxSummary: string;
  activeModelMeta: string;
}

export function RootPanel({ modelLabel, harnessControl, effortControl, extraControls, currentProfile, usage, canCompact, onCompactThread, busy, remote, permission, currentPerm, setLevel, pendingKey, activeHarnessOption, effortOpts, hasEffort, commitControl, pct, ctxSummary, activeModelMeta }: RootPanelProps) {
  return (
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
  );
}

interface ProfilePanelProps {
  onClose: () => void;
  profiles: ProfileView[];
  currentProfile: ProfileView;
  onPickProfile: (id: string) => void;
  busy: boolean;
  remote: RemoteAgentState;
  setLevel: Dispatch<SetStateAction<"root" | "model" | "profile" | "harness" | "permissions">>;
  retryingHost: boolean;
  activeHarnessOption: { value: string; name: string; tag?: string; } | null;
  retryHost: () => void;
  remoteOffline: boolean;
  canConnectHost: boolean;
}

export function ProfilePanel({ onClose, profiles, currentProfile, onPickProfile, busy, remote, setLevel, retryingHost, activeHarnessOption, retryHost, remoteOffline, canConnectHost }: ProfilePanelProps) {
  return (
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
  );
}

interface HarnessPanelProps {
  harnessControl: ChatControl | undefined;
  busy: boolean;
  setLevel: Dispatch<SetStateAction<"root" | "model" | "profile" | "harness" | "permissions">>;
  setModelFilter: Dispatch<SetStateAction<string>>;
  pendingKey: string | null;
  harnessOptions: { value: string; name: string; tag?: string; }[];
  commitControl: (id: string, value: string, kind?: "selection" | "medium") => Promise<void>;
}

export function HarnessPanel({ harnessControl, busy, setLevel, setModelFilter, pendingKey, harnessOptions, commitControl }: HarnessPanelProps) {
  return (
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
  );
}

interface PermissionsPanelProps {
  external: string | undefined;
  permission: Permission;
  setLevel: Dispatch<SetStateAction<"root" | "model" | "profile" | "harness" | "permissions">>;
}

export function PermissionsPanel({ external, permission, setLevel }: PermissionsPanelProps) {
  return (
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
  );
}
