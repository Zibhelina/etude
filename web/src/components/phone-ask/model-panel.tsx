import { Check, ChevronLeft, RotateCw, Search, Star, X } from "lucide-react";
import { openAiSettings } from "@/components/agent/helpers";
import { haptic } from "@/lib/haptics";
import type { ChatControl } from "@/lib/agent";
import { cn } from "@/lib/utils";
import type { Dispatch, RefObject, SetStateAction } from "react";

interface ModelPanelProps {
  onClose: () => void;
  modelControl: ChatControl | undefined;
  busy: boolean;
  setLevel: Dispatch<SetStateAction<"root" | "model" | "profile" | "harness" | "permissions">>;
  modelFilter: string;
  setModelFilter: Dispatch<SetStateAction<string>>;
  providerFilter: string;
  setProviderFilter: Dispatch<SetStateAction<string>>;
  reloading: boolean;
  pendingKey: string | null;
  filterInputRef: RefObject<HTMLInputElement | null>;
  pinnedSet: Set<string>;
  modelChoices: { value: string; label: string; shortLabel: string; group: string; detail: string; active: boolean; }[];
  providerTabs: string[];
  filteredModels: { value: string; label: string; shortLabel: string; group: string; detail: string; active: boolean; }[];
  togglePinModel: (value: string) => void;
  commitControl: (id: string, value: string, kind?: "selection" | "medium") => Promise<void>;
  commitBuiltinModel: (ref: string) => Promise<void>;
  handleReload: () => Promise<void>;
  noProviderConfigured: boolean;
}

export function ModelPanel({ onClose, modelControl, busy, setLevel, modelFilter, setModelFilter, providerFilter, setProviderFilter, reloading, pendingKey, filterInputRef, pinnedSet, modelChoices, providerTabs, filteredModels, togglePinModel, commitControl, commitBuiltinModel, handleReload, noProviderConfigured }: ModelPanelProps) {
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
  );
}
