// The controls in Ask's message box: the pickers an agent or model offers (model, reasoning effort, speed), the
// ring that shows how full the context window is and opens the chat's details, and the row a reply's thinking
// folds into. Nothing here is on screen until asked for, except the pills and the ring.
import { memo, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Folder, FolderOpen, Pencil, RotateCw, Settings2, Shield, ShieldOff, ShieldQuestion, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { currentLocale, fmtDate, fmtFixedPercent, fmtNumber, fmtTime, t, useI18n } from "@/lib/i18n";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, type LocalFolder } from "@/lib/api";
import { agentApi, permissionStore, type ChatControl, type ContextUse, type LocalProgress, type Permission } from "@/lib/agent";
import { isPhone } from "@/lib/device";
import { haptic } from "@/lib/haptics";
import { useSheetDetent } from "@/components/phone-shell";
import { cn } from "@/lib/utils";

/** The pills in the message box share one shape. */
export const PILL = "achat-pill outline-ring focus-visible:outline-2";

/** "OpenRouter · anthropic/claude-opus-5.5" → the provider and the model's own name. */
function split(name: string): { group: string; label: string } {
  const i = name.indexOf(" · ");
  return i < 0 ? { group: "", label: name } : { group: name.slice(0, i), label: name.slice(i + 3) };
}
/** What fits in a pill: the model's own name, without its vendor folder. */
const short = (name: string) => split(name).label.split("/").pop() || name;

/** The search row of a long picker, with a button that asks for the list again (new models show up without a restart). */
export function PickerSearch({ placeholder, onReload }: { placeholder: string; onReload?: () => Promise<unknown> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative">
      <CommandInput placeholder={placeholder} className={onReload ? "pr-8" : undefined} />
      {onReload && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={t("agent.picker.reloadAria")}
              data-picker-reload
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await onReload();
                } catch (e) {
                  toast.error(t("agent.picker.reloadFailed"), { description: (e as Error).message });
                } finally {
                  setBusy(false);
                }
              }}
              className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition-colors outline-ring hover:bg-accent hover:text-foreground focus-visible:outline-2 disabled:opacity-60"
            >
              <RotateCw className={cn("size-3.5", busy && "animate-spin")} />
            </button>
          </TooltipTrigger>
          <TooltipContent>{t("agent.picker.reloadAria")}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

const tokens = (n: number) => currentLocale() !== "en" && currentLocale() !== "en-XA"
  ? fmtNumber(n, { notation: "compact", maximumFractionDigits: 1 })
  : n >= 1e6 ? `${+(n / 1e6).toFixed(n % 1e6 ? 1 : 0)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

const LOCAL_MODEL_HINT = /^(local|ollama|llamacpp|lmstudio):|(^custom:.*local|\blocal\b|localhost|127\.0\.0\.1|ollama|llama\.?cpp|lmstudio|vllm)/i;

/** Returns the active model id when the current chat targets a local model server, else null. */
function activeLocalModel(model: string | null, controls: ChatControl[]): string | null {
  if (model && model.startsWith("local:")) return model;
  const mc = controls.find((c) => c.category === "model");
  if (!mc?.currentValue) return null;
  const opt = mc.options.find((o) => o.value === mc.currentValue);
  const hay = `${mc.currentValue} ${opt?.name ?? ""}`;
  return LOCAL_MODEL_HINT.test(hay) ? mc.currentValue : null;
}

function subscribeVisibility(notify: () => void) {
  document.addEventListener("visibilitychange", notify);
  return () => document.removeEventListener("visibilitychange", notify);
}
const visible = () => document.visibilityState === "visible";
const inactive = () => false;

/** Polls local llama.cpp preload / prefill progress while a local model turn is busy, with smooth client-side ticking. */
export function useLocalProgress(busy: boolean, model: string | null, controls: ChatControl[]): LocalProgress | null {
  const target = useMemo(() => activeLocalModel(model, controls), [model, controls]);
  const enabled = useSyncExternalStore(subscribeVisibility, busy && target ? visible : inactive, inactive);
  const [snap, setSnap] = useState<{ data: LocalProgress; at: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled || !target) {
      setSnap(null);
      return;
    }
    let dead = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      try {
        const data = await agentApi.localProgress(target);
        if (dead) return;
        const tNow = Date.now();
        setSnap({ data, at: tNow });
        setNow(tNow);
      } catch {
        // Ignore transient probe failures; keep retrying while busy.
      }
      if (!dead) timer = setTimeout(poll, 700);
    };
    void poll();
    return () => {
      dead = true;
      if (timer) clearTimeout(timer);
    };
  }, [enabled, target]);

  const activePhase = snap?.data.phase === "queued" || snap?.data.phase === "loading" || snap?.data.phase === "prefill";
  useEffect(() => {
    if (!enabled || !activePhase) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [enabled, activePhase]);

  if (!enabled || !snap) return null;
  const d = snap.data;
  if (d.phase !== "queued" && d.phase !== "loading" && d.phase !== "prefill") return null;

  const dt = Math.max(0, Math.min(2.5, (now - snap.at) / 1000));
  const elapsedSec = d.elapsedSec != null ? d.elapsedSec + dt : null;
  const etaSec = d.etaSec != null ? Math.max(0, d.etaSec - dt) : null;
  let progress = d.progress;
  if (progress != null && dt > 0) {
    if (d.phase === "prefill" && d.totalTokens && d.tokensPerSec) {
      progress = Math.min(0.995, progress + (dt * d.tokensPerSec) / d.totalTokens);
    } else if (d.phase === "loading" && d.elapsedSec != null && d.etaSec != null && d.elapsedSec + d.etaSec > 0) {
      progress = Math.min(0.95, progress + dt / (d.elapsedSec + d.etaSec));
    }
  }
  const processedTokens = d.processedTokens != null && d.phase === "prefill" && d.tokensPerSec
    ? Math.min(d.totalTokens ? Math.max(0, d.totalTokens - (d.cachedTokens ?? 0)) : Infinity, Math.round(d.processedTokens + dt * d.tokensPerSec))
    : d.processedTokens;

  if (d.phase === "prefill") {
    const substantial = (etaSec != null && etaSec >= 1.2)
      || (progress != null && progress < 0.92)
      || (elapsedSec != null && elapsedSec >= 0.85);
    if (!substantial) return null;
  }

  return { ...d, progress, etaSec, elapsedSec, processedTokens };
}

function fmtEta(sec: number, approx = false): string {
  const s = Math.max(0, sec);
  if (s < 1) return "<1s";
  const prefix = approx ? "~" : "";
  if (s < 60) return `${prefix}${Math.ceil(s)}s`;
  const total = Math.round(s);
  const m = Math.floor(total / 60);
  const r = total % 60;
  return `${prefix}${m}m ${String(r).padStart(2, "0")}s`;
}

function fmtElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
}

/** One picker as a pill: its current value, and a menu of the rest (searchable and grouped when it's long). */
export const ControlPicker = memo(function ControlPicker({ control, onPick, disabled, label, onReload, className }: { control: ChatControl; onPick(value: string): void; disabled?: boolean; label?: string; /** Asks the agent for its choices again (the model list). */ onReload?: () => Promise<unknown>; className?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const current = control.options.find((o) => o.value === control.currentValue);
  const groups = useMemo(() => {
    const by = new Map<string, { value: string; label: string; description?: string }[]>();
    for (const o of control.options) {
      const s = split(o.name);
      let arr = by.get(s.group);
      if (!arr) by.set(s.group, (arr = []));
      arr.push({ value: o.value, label: s.label, description: o.description });
    }
    // The group in use comes first.
    const mine = current ? split(current.name).group : "";
    return [...by.entries()].sort((a, b) => Number(b[0] === mine) - Number(a[0] === mine));
  }, [control.options, current]);
  const long = control.options.length > 8;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" disabled={disabled} aria-label={t("agent.control.pickerAria", { name: control.name, value: current ? short(current.name) : control.currentValue })} data-agent-control={control.id} className={className ?? PILL}>
          <span className="truncate">{label ?? (current ? short(current.name) : control.currentValue || control.name)}</span>
          <ChevronDown className="achat-pill-chev" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" sideOffset={10} className={cn("et-liquid-morph-popover overflow-hidden rounded-[18px] p-0", long ? "w-[min(21rem,calc(100vw-1.5rem))]" : "w-52")} data-agent-control-list={control.id}>
        <Command filter={(v, s) => (v.toLowerCase().includes(s.toLowerCase()) ? 1 : 0)}>
          {(long || onReload) && <PickerSearch placeholder={t("agent.control.searchPlaceholder", { name: control.name.toLowerCase() })} onReload={onReload} />}
          <CommandList className="max-h-80">
            <CommandEmpty>{t("agent.control.empty")}</CommandEmpty>
            {groups.map(([group, rows], gi) => (
              <CommandGroup key={group || gi} heading={group || (gi === 0 ? control.name : undefined)}>
                {rows.map((o) => {
                  const on = o.value === control.currentValue;
                  return (
                    <CommandItem
                      key={o.value}
                      value={`${group} ${o.label} ${o.value}`}
                      onSelect={() => {
                        setOpen(false);
                        if (!on) onPick(o.value);
                      }}
                    >
                      <span className={cn("min-w-0 flex-1 truncate", on && "font-semibold text-highlight")}>{o.label}</span>
                      {on && <Check className="size-3.5 text-highlight" />}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
});

const PERMISSIONS: { value: Permission; nameKey: string; saysKey: string; hintKey: string; Icon: typeof Shield }[] = [
  { value: "ask", nameKey: "agent.permission.ask.name", saysKey: "agent.permission.ask.desc", hintKey: "agent.permission.ask.hint", Icon: ShieldQuestion },
  { value: "dangerous", nameKey: "agent.permission.dangerous.name", saysKey: "agent.permission.dangerous.desc", hintKey: "agent.permission.dangerous.hint", Icon: Shield },
  { value: "allow", nameKey: "agent.permission.allow.name", saysKey: "agent.permission.allow.desc", hintKey: "agent.permission.allow.hint", Icon: ShieldOff },
];

/** How much Ask asks before it acts, as a shield in the message box. One pick for every chat; it can change mid-reply. */
export const PermissionPicker = memo(function PermissionPicker({ external }: { /** The name of the external agent the chat is with, which decides for itself what needs a yes. */ external?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const permSheet = useSheetDetent({ open, onClose: () => setOpen(false) });
  const value = useSyncExternalStore(permissionStore.subscribe, permissionStore.get);
  const current = PERMISSIONS.find((p) => p.value === value) ?? PERMISSIONS[1];
  const hint = t(current.hintKey);

  if (isPhone()) {
    return (
      <>
        <button
          type="button"
          aria-label={hint}
          data-agent-permission-pick={value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            haptic("light");
            (document.activeElement as HTMLElement | null)?.blur?.();
            permissionStore.refresh();
            setOpen(true);
          }}
          className={cn(
            "achat-ring outline-ring focus-visible:outline-2 active:scale-90 transition-transform",
            value === "allow" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <current.Icon className="size-[17px]" strokeWidth={2} />
        </button>
        {open && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={t("agent.permission.groupAria")}>
            <div className="m-scrim-in score-scrim absolute inset-0" onClick={() => setOpen(false)} />
            <div
              ref={permSheet.ref}
              style={permSheet.style}
              {...permSheet.handlers}
              data-agent-permission-list
              className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-4 pb-[calc(1.15rem+env(safe-area-inset-bottom))]"
            >
              <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-3 active:cursor-grabbing">
                <span className="h-1 w-10 rounded-full bg-foreground/22" />
              </div>
              <div data-grab className="shrink-0 touch-none px-2 pb-3.5">
                <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">{t("agent.permission.groupAria")}</h2>
                {external && (
                  <p className="mt-1 text-[13.5px] leading-snug text-muted-foreground">
                    {t("agent.permission.externalNote", { name: external })}
                  </p>
                )}
              </div>
              <div role="radiogroup" aria-label={t("agent.permission.groupAria")} className="overflow-hidden rounded-[var(--et-r-lg)] border border-[var(--m-tile-border)] bg-[var(--m-tile-bg)]">
                {PERMISSIONS.map((p, i) => {
                  const on = p.value === value;
                  return (
                    <button
                      key={p.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      data-permission={p.value}
                      onClick={() => {
                        haptic("selection");
                        setOpen(false);
                        if (!on) permissionStore.set(p.value).catch((e) => toast.error(t("agent.permission.changeFailed"), { description: (e as Error).message }));
                      }}
                      className={cn(
                        "flex min-h-[62px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-foreground/10",
                        i > 0 && "border-t border-border/60",
                        on && "bg-primary/[0.08]",
                      )}
                    >
                      <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", on ? "bg-primary/15 text-primary" : "bg-foreground/[0.06] text-muted-foreground")}>
                        <p.Icon className="size-[18px]" strokeWidth={2} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-[15.5px] font-medium", on ? "font-semibold text-primary" : "text-foreground")}>{t(p.nameKey)}</span>
                        <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{t(p.saysKey)}</span>
                      </span>
                      {on && <Check className="size-4 shrink-0 text-primary" strokeWidth={2.4} />}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => {
                  haptic("light");
                  setOpen(false);
                }}
                className="m-glass-pill mt-3 flex h-11 w-full items-center justify-center rounded-full text-[15px] font-semibold text-foreground transition-transform active:scale-[0.97]"
              >
                {t("decks.common.done")}
              </button>
            </div>
          </div>,
          document.body,
        )}
      </>
    );
  }
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), o && permissionStore.refresh())}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button type="button" aria-label={hint} data-agent-permission-pick={value} className={cn("achat-ring outline-ring focus-visible:outline-2", value === "allow" ? "text-warning" : "text-muted-foreground")}>
              <current.Icon className="size-[17px]" strokeWidth={2} />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" side="top" sideOffset={10} className="et-liquid-morph-popover w-[min(18.5rem,calc(100vw-1.5rem))] rounded-[18px] p-2" data-agent-permission-list>
        <div role="radiogroup" aria-label={t("agent.permission.groupAria")} className="flex flex-col">
          {PERMISSIONS.map((p) => {
            const on = p.value === value;
            return (
              <button
                key={p.value}
                type="button"
                role="radio"
                aria-checked={on}
                data-permission={p.value}
                onClick={() => {
                  setOpen(false);
                  if (!on) permissionStore.set(p.value).catch((e) => toast.error(t("agent.permission.changeFailed"), { description: (e as Error).message }));
                }}
                className="flex items-start gap-2.5 rounded-[10px] px-2.5 py-2 text-left transition-colors outline-ring hover:bg-accent focus-visible:outline-2"
              >
                <p.Icon className={cn("mt-0.5 size-4 shrink-0", on ? "text-highlight" : "text-muted-foreground")} strokeWidth={2} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[13px] font-medium", on && "font-semibold text-highlight")}>{t(p.nameKey)}</span>
                  <span className="block text-[12px] leading-snug text-muted-foreground">{t(p.saysKey)}</span>
                </span>
                {on && <Check className="mt-0.5 size-3.5 shrink-0 text-highlight" />}
              </button>
            );
          })}
        </div>
        {external && <p className="px-2.5 pt-1.5 pb-1 text-[11.5px] leading-snug text-muted-foreground">{t("agent.permission.externalNote", { name: external })}</p>}
      </PopoverContent>
    </Popover>
  );
});

/** Last path segment for compact display ("/home/u/Projects/etude" -> "etude", "/" -> "/"). */
export function folderBase(path: string): string {
  const clean = path.trim().replace(/[\\/]+$/, "");
  if (!clean) return "/";
  if (clean === "~") return "~";
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || clean;
}

type DesktopFolderApi = { pickFolder?: () => Promise<string | null> };
const desktopPickFolder = (): (() => Promise<string | null>) | undefined => (globalThis as { etudeDesktop?: DesktopFolderApi }).etudeDesktop?.pickFolder;

/** Per-chat working directory picker for external agents: native OS folder dialog, path input, recent and Notebook folders. */
export const FolderPicker = memo(function FolderPicker({
  value,
  defaultCwd,
  recent,
  onPick,
  disabled,
  className,
}: {
  value: string | null;
  defaultCwd: string | null;
  recent: string[];
  onPick(path: string | null): Promise<void>;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notebook, setNotebook] = useState<LocalFolder[]>([]);

  useEffect(() => {
    if (!open) return;
    setDraft(value ?? "");
    setError(null);
    let alive = true;
    api
      .folders()
      .then((r) => {
        if (!alive) return;
        setNotebook(r.available && Array.isArray(r.folders) ? r.folders.filter((f) => !f.missing && !f.elsewhere) : []);
      })
      .catch(() => {
        if (alive) setNotebook([]);
      });
    return () => {
      alive = false;
    };
  }, [open, value]);

  const browse = desktopPickFolder();
  const apply = async (next: string | null) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await onPick(next);
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const recentSet = useMemo(() => new Set(recent), [recent]);
  const notebookUnique = useMemo(() => notebook.filter((f) => !recentSet.has(f.path)), [notebook, recentSet]);
  const effectiveLabel = value ? folderBase(value) : defaultCwd ? folderBase(defaultCwd) : t("agent.folder.button");
  const fullDisplay = value ?? defaultCwd ?? "~";
  const tip = t("agent.folder.pickerAria", { folder: fullDisplay });
  const Icon = value ? FolderOpen : Folder;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              disabled={disabled}
              aria-label={tip}
              data-agent-folder-pick
              data-folder-custom={value ? "true" : undefined}
              className={cn(className ?? PILL, "max-w-[11rem]", value && "text-foreground")}
            >
              <Icon className="size-[14px] shrink-0 opacity-80" strokeWidth={2} />
              <span className="truncate">{effectiveLabel}</span>
              <ChevronDown className="achat-pill-chev" />
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{tip}</TooltipContent>
      </Tooltip>
      <PopoverContent align="start" side="top" sideOffset={10} className="et-liquid-morph-popover w-[min(21rem,calc(100vw-1.5rem))] rounded-[18px] p-2.5" data-agent-folder-popover>
        <div className="mb-2 flex items-center justify-between gap-2 px-1">
          <span className="text-[12px] font-semibold text-muted-foreground">{t("settings.agents.harness.cwdLabel")}</span>
          {browse && (
            <button
              type="button"
              disabled={saving}
              data-agent-folder-browse
              onClick={async () => {
                const picked = await browse().catch(() => null);
                if (picked) await apply(picked);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[color-mix(in_oklab,var(--foreground)_8%,transparent)] px-2.5 py-1 text-[12px] font-medium text-foreground transition-colors outline-ring hover:bg-[color-mix(in_oklab,var(--foreground)_14%,transparent)] focus-visible:outline-2 disabled:opacity-50"
            >
              <FolderOpen className="size-3.5" strokeWidth={2} />
              {t("agent.folder.choose")}
            </button>
          )}
        </div>

        <form
          className="flex items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = draft.trim();
            void apply(trimmed ? trimmed : null);
          }}
        >
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
            placeholder="~/Projects/my-project"
            aria-label={t("notes.local.folderPathAria")}
            spellCheck={false}
            autoComplete="off"
            disabled={saving}
            data-agent-folder-input
            className="h-8 min-w-0 flex-1 rounded-[10px] bg-[color-mix(in_oklab,var(--muted-foreground)_14%,transparent)] px-2.5 font-mono text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground/70 focus:ring-1 focus:ring-ring"
          />
          <button
            type="submit"
            disabled={saving}
            data-agent-folder-submit
            className="h-8 shrink-0 rounded-[10px] bg-[color-mix(in_oklab,var(--foreground)_10%,transparent)] px-2.5 text-[12.5px] font-medium text-foreground transition-colors outline-ring hover:bg-[color-mix(in_oklab,var(--foreground)_16%,transparent)] focus-visible:outline-2 disabled:opacity-50"
          >
            {t("agent.folder.open")}
          </button>
        </form>

        {error && (
          <p className="mt-1.5 px-1 text-[12px] leading-snug text-destructive" role="alert" data-agent-folder-error>
            {error}
          </p>
        )}

        <div className="mt-2 max-h-60 overflow-y-auto">
          <button
            type="button"
            disabled={saving}
            data-agent-folder-default
            onClick={() => void apply(null)}
            className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors outline-ring hover:bg-accent focus-visible:outline-2 disabled:opacity-50"
          >
            <Folder className={cn("size-3.5 shrink-0", !value ? "text-highlight" : "text-muted-foreground")} strokeWidth={2} />
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate text-[12.5px]", !value ? "font-semibold text-highlight" : "font-medium text-foreground")}>{t("agent.folder.default")}</span>
              <span className="block truncate font-mono text-[11px] text-muted-foreground">{defaultCwd || "~"}</span>
            </span>
            {!value && <Check className="size-3.5 shrink-0 text-highlight" />}
          </button>

          {recent.length > 0 && (
            <div className="mt-2">
              <div className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">{t("agent.folder.recent")}</div>
              {recent.map((p) => {
                const on = value === p;
                return (
                  <button
                    key={p}
                    type="button"
                    disabled={saving}
                    onClick={() => void apply(p)}
                    className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors outline-ring hover:bg-accent focus-visible:outline-2 disabled:opacity-50"
                  >
                    <FolderOpen className={cn("size-3.5 shrink-0", on ? "text-highlight" : "text-muted-foreground")} strokeWidth={2} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[12.5px]", on ? "font-semibold text-highlight" : "font-medium text-foreground")}>{folderBase(p)}</span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">{p}</span>
                    </span>
                    {on && <Check className="size-3.5 shrink-0 text-highlight" />}
                  </button>
                );
              })}
            </div>
          )}

          {notebookUnique.length > 0 && (
            <div className="mt-2">
              <div className="px-2 pb-1 text-[11px] font-medium text-muted-foreground">{t("agent.folder.notebook")}</div>
              {notebookUnique.map((f) => {
                const on = value === f.path;
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={saving}
                    onClick={() => void apply(f.path)}
                    className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1.5 text-left transition-colors outline-ring hover:bg-accent focus-visible:outline-2 disabled:opacity-50"
                  >
                    <FolderOpen className={cn("size-3.5 shrink-0", on ? "text-highlight" : "text-muted-foreground")} strokeWidth={2} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[12.5px]", on ? "font-semibold text-highlight" : "font-medium text-foreground")}>{f.name}</span>
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">{f.path}</span>
                    </span>
                    {on && <Check className="size-3.5 shrink-0 text-highlight" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
});

export interface SessionFacts {
  title: string;
  started: string | null;
  /** Time the replies took, added up. */
  workedMs: number;
  turns: number;
  tools: number;
  /** The model the last reply came from, as the provider named it. */
  served: string;
  /** Working folder for an external agent chat. */
  folder?: string;
}

const clock = (iso: string) => fmtTime(iso, { hour: "2-digit", minute: "2-digit" });
function span(ms: number): string {
  const m = Math.round(ms / 60000);
  if (ms < 60000) {
    const s = Math.max(1, Math.round(ms / 1000));
    return t("agent.time.seconds", { count: s, n: fmtNumber(s) });
  }
  return m < 60
    ? t("agent.time.minutes", { count: m, n: fmtNumber(m) })
    : t("agent.time.hoursMinutes", { hours: fmtNumber(Math.floor(m / 60)), minutes: fmtNumber(m % 60) });
}
function since(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86400000);
  return days < 1 && d.getDate() === new Date().getDate()
    ? t("agent.time.todayAgo", { time: clock(iso), elapsed: span(Date.now() - d.getTime()) })
    : fmtDate(d, { month: "short", day: "numeric" }) + `, ${clock(iso)}`;
}

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-[3px] text-[13px]">
      <span className="min-w-0 text-muted-foreground">{k}</span>
      <span className="min-w-0 max-w-[55%] shrink-0 truncate text-right font-medium tabular-nums">{children}</span>
    </div>
  );
}

/** How full the context window is, as a ring; transforms into a live preload/prefill ETA for local models. */
export const ContextRing = memo(function ContextRing({ usage, facts, extra, onPick, onRename, onDelete, onSettings, busy, localProgress }: {
  usage: ContextUse | null;
  facts: SessionFacts;
  /** Pickers that have no pill of their own (the speed). */
  extra: ChatControl[];
  onPick(id: string, value: string): void;
  onRename?(title: string): void;
  onDelete?(): void;
  onSettings(): void;
  busy: boolean;
  localProgress?: LocalProgress | null;
}) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const ctxSheet = useSheetDetent({ open, onClose: () => setOpen(false) });
  const [naming, setNaming] = useState<string | null>(null);
  const frac = usage?.size ? Math.min(1, usage.used / usage.size) : null;
  const pct = frac == null ? null : Math.round(frac * 100);
  const phone = isPhone();
  // Primary/accent while there's room, amber when it's filling, red near the end.
  const tone = frac == null ? "var(--muted-foreground)" : frac >= 0.9 ? "var(--danger, #d44c47)" : frac >= 0.7 ? "var(--nc-orange)" : phone ? "var(--primary)" : "var(--highlight)";
  const R = 8;
  const C = 2 * Math.PI * R;
  const lp = localProgress ?? null;
  const lpPct = lp?.progress != null ? Math.round(lp.progress * 100) : null;
  const lpTone = lp ? (lp.phase === "loading" || lp.phase === "queued" ? "var(--nc-orange)" : "var(--highlight)") : tone;
  const lpLabel = lp
    ? lp.phase === "queued"
      ? "Queued"
      : lp.etaSec != null
        ? fmtEta(lp.etaSec, !!lp.estimated)
        : lp.phase === "loading"
          ? (lp.elapsedSec != null && lp.elapsedSec >= 1 ? `Load · ${fmtElapsed(lp.elapsedSec)}` : "Load")
          : lp.processedTokens != null && lp.processedTokens > 0
            ? `${tokens(lp.processedTokens)} tok`
            : lp.elapsedSec != null && lp.elapsedSec >= 1
              ? fmtElapsed(lp.elapsedSec)
              : "Prefill"
    : null;

  const hint = lp
    ? lp.phase === "queued"
      ? `Waiting for GPU${lp.model ? ` · ${lp.model}` : ""}`
      : lp.phase === "loading"
        ? `Loading ${lp.model || "local model"}${lp.etaSec != null ? ` · ${fmtEta(lp.etaSec, !!lp.estimated)} left` : lp.elapsedSec != null ? ` · ${fmtElapsed(lp.elapsedSec)}` : ""}`
        : `Prefilling${lpPct != null ? ` ${lpPct}%` : ""}${lp.etaSec != null ? ` · ${fmtEta(lp.etaSec)} left` : ""}${lp.tokensPerSec ? ` · ${fmtNumber(Math.round(lp.tokensPerSec))} tok/s` : ""}`
    : usage
      ? pct != null
        ? t("agent.context.pctHint", { pct: fmtFixedPercent(pct / 100, 0) })
        : t("agent.context.tokensHint", { count: usage.used, tokens: tokens(usage.used) })
      : t("agent.context.thisChat");

  const ringFrac = lp ? lp.progress : frac;
  const ringIndeterminate = !!lp && ringFrac == null;
  const lpDoneTokens = lp?.processedTokens != null ? lp.processedTokens + (lp.cachedTokens ?? 0) : null;

  if (phone) {
    const sheetTitle = `${t("agent.context.heading")} · ${t("agent.session.heading")}`;
    return (
      <>
        <button
          type="button"
          aria-label={hint}
          data-agent-ring
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            haptic("light");
            (document.activeElement as HTMLElement | null)?.blur?.();
            setNaming(null);
            setOpen(true);
          }}
          className="achat-ring outline-ring focus-visible:outline-2 active:scale-90 transition-transform"
        >
          <svg viewBox="0 0 22 22" className="size-[22px] -rotate-90">
            <circle cx="11" cy="11" r={R} fill="none" strokeWidth="2.6" className="stroke-[color-mix(in_oklab,var(--muted-foreground)_28%,transparent)]" />
            {frac != null && <circle cx="11" cy="11" r={R} fill="none" strokeWidth="2.6" strokeLinecap="round" stroke={tone} strokeDasharray={`${Math.max(0.02, frac) * C} ${C}`} />}
          </svg>
        </button>
        {open && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={sheetTitle}>
            <div className="m-scrim-in score-scrim absolute inset-0" onClick={() => setOpen(false)} />
            <div
              ref={ctxSheet.ref}
              style={ctxSheet.style}
              {...ctxSheet.handlers}
              data-agent-session
              className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[76%] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t"
            >
              <div data-grab className="shrink-0 cursor-grab touch-none px-5 pt-3 pb-3 active:cursor-grabbing">
                <div className="mb-3 flex justify-center">
                  <span className="h-1 w-10 rounded-full bg-foreground/22" />
                </div>
                <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">{sheetTitle}</h2>
              </div>

              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-2">
                {/* Context window card */}
                <div className="rounded-[var(--et-r-lg)] border border-[var(--m-tile-border)] bg-[var(--m-tile-bg)] p-4">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[13px] font-medium text-muted-foreground">{t("agent.context.heading")}</span>
                    {usage && (
                      <span className="text-[15px] font-semibold tabular-nums text-foreground">
                        {pct != null ? fmtFixedPercent(pct / 100, 0) : t("agent.context.tokensCount", { count: usage.used, tokens: tokens(usage.used) })}
                      </span>
                    )}
                  </div>
                  {usage ? (
                    <>
                      <p className="mt-1 text-[13.5px] text-muted-foreground tabular-nums">
                        {usage.size
                          ? t("agent.context.usedOfTotal", { used: tokens(usage.used), total: tokens(usage.size) })
                          : t("agent.context.tokensHint", { count: usage.used, tokens: tokens(usage.used) })}
                      </p>
                      {frac != null && (
                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-foreground/[0.09]">
                          <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${Math.max(2, frac * 100)}%`, background: tone }} />
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="mt-1.5 text-[14px] text-muted-foreground">{t("agent.context.afterFirstReply")}</p>
                  )}
                </div>

                {/* Session details card */}
                <div className="rounded-[var(--et-r-lg)] border border-[var(--m-tile-border)] bg-[var(--m-tile-bg)] px-4 py-3.5">
                  <div className="mb-2 text-[13px] font-medium text-muted-foreground">{t("agent.session.heading")}</div>
                  {facts.started ? (
                    <div className="space-y-1.5 text-[14.5px]">
                      <Row k={t("agent.session.started")}>{since(facts.started)}</Row>
                      <Row k={t("agent.session.workingTime")}>{facts.workedMs ? span(facts.workedMs) : "–"}</Row>
                      <Row k={t("agent.session.repliesTools")}>{fmtNumber(facts.turns)} · {fmtNumber(facts.tools)}</Row>
                      {facts.served && <Row k={t("agent.session.answeredBy")}>{facts.served}</Row>}
                    </div>
                  ) : (
                    <p className="text-[14px] text-muted-foreground">{t("agent.session.nothingSent")}</p>
                  )}
                </div>

                {extra.map((c) => (
                  <div key={c.id} className="rounded-[var(--et-r-lg)] border border-[var(--m-tile-border)] bg-[var(--m-tile-bg)] p-4">
                    <div className="mb-2.5 text-[13px] font-medium text-muted-foreground">{c.name}</div>
                    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={c.name}>
                      {c.options.map((o) => {
                        const on = o.value === c.currentValue;
                        return (
                          <button
                            key={o.value}
                            type="button"
                            role="radio"
                            aria-checked={on}
                            disabled={busy}
                            onClick={() => {
                              if (!on) {
                                haptic("selection");
                                onPick(c.id, o.value);
                              }
                            }}
                            className={cn(
                              "h-9 rounded-full border px-3.5 text-[14px] font-medium transition-transform active:scale-95",
                              on ? "border-transparent bg-primary font-semibold text-primary-foreground" : "border-border bg-foreground/[0.04] text-muted-foreground",
                            )}
                          >
                            {o.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {/* Actions card */}
                <div className="overflow-hidden rounded-[var(--et-r-lg)] border border-[var(--m-tile-border)] bg-[var(--m-tile-bg)]">
                  {naming != null ? (
                    <div className="flex items-center gap-2 p-3">
                      <input
                        autoFocus
                        value={naming}
                        aria-label={t("agent.chatNameAria")}
                        onChange={(e) => setNaming(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") (onRename?.(naming), setNaming(null));
                          if (e.key === "Escape") (e.stopPropagation(), setNaming(null));
                        }}
                        className="h-10 min-w-0 flex-1 rounded-full border border-border bg-background/80 px-4 text-[16px] text-foreground outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          haptic("success");
                          onRename?.(naming);
                          setNaming(null);
                        }}
                        className="h-10 rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground active:scale-95"
                      >
                        {t("settings.common.save")}
                      </button>
                    </div>
                  ) : (
                    onRename && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          haptic("light");
                          setNaming(facts.title);
                        }}
                        className="flex min-h-[52px] w-full items-center gap-3.5 px-4 text-left text-[15.5px] font-medium text-foreground active:bg-foreground/10 disabled:opacity-40"
                      >
                        <Pencil className="size-[18px] text-muted-foreground" /> {t("agent.session.renameChat")}
                      </button>
                    )
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setOpen(false);
                      onSettings();
                    }}
                    className={cn(
                      "flex min-h-[52px] w-full items-center gap-3.5 px-4 text-left text-[15.5px] font-medium text-foreground active:bg-foreground/10",
                      (onRename || naming != null) && "border-t border-border/60",
                    )}
                  >
                    <Settings2 className="size-[18px] text-muted-foreground" /> {t("agent.session.aiSettings")}
                  </button>
                  {onDelete && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        haptic("warning");
                        setOpen(false);
                        onDelete();
                      }}
                      className="flex min-h-[52px] w-full items-center gap-3.5 border-t border-border/60 px-4 text-left text-[15.5px] font-medium text-destructive active:bg-foreground/10 disabled:opacity-40"
                    >
                      <Trash2 className="size-[18px]" /> {t("agent.session.deleteChat")}
                    </button>
                  )}
                </div>
              </div>

              <div className="shrink-0 px-4 pt-2.5 pb-[max(1.1rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => {
                    haptic("light");
                    setOpen(false);
                  }}
                  className="m-glass-pill flex h-11 w-full items-center justify-center rounded-full text-[15px] font-semibold text-foreground transition-transform active:scale-[0.97]"
                >
                  {t("decks.common.done")}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
      </>
    );
  }
  return (
    <Popover open={open} onOpenChange={(o) => (setOpen(o), setNaming(null))}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={hint}
              data-agent-ring
              data-local-phase={lp?.phase}
              className={cn("achat-ring outline-ring focus-visible:outline-2", lp && "is-local-eta")}
            >
              <svg viewBox="0 0 22 22" className={cn("size-[22px] shrink-0", ringIndeterminate ? "achat-ring-spin" : "-rotate-90")}>
                <circle cx="11" cy="11" r={R} fill="none" strokeWidth="2.6" className="stroke-[color-mix(in_oklab,var(--muted-foreground)_28%,transparent)]" />
                {ringIndeterminate ? (
                  <circle cx="11" cy="11" r={R} fill="none" strokeWidth="2.6" strokeLinecap="round" stroke={lpTone} strokeDasharray={`${0.28 * C} ${C}`} />
                ) : ringFrac != null ? (
                  <circle
                    cx="11"
                    cy="11"
                    r={R}
                    fill="none"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    stroke={lpTone}
                    strokeDasharray={`${Math.max(0.03, ringFrac) * C} ${C}`}
                    style={lp ? { transition: "stroke-dasharray 0.25s linear" } : undefined}
                  />
                ) : null}
              </svg>
              {lpLabel && <span className="achat-ring-eta">{lpLabel}</span>}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>{hint}</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" side="top" sideOffset={10} className="et-liquid-morph-popover w-[min(19rem,calc(100vw-1.5rem))] rounded-[20px] p-4 [--morph-r:20px]" data-agent-session>
        {lp && (
          <div className="mb-4" data-local-progress-card>
            <h4 className="achat-h">{lp.phase === "prefill" ? "Prompt prefill" : lp.phase === "queued" ? "GPU queue" : "Model preload"}</h4>
            <Row
              k={
                lp.phase === "prefill"
                  ? lp.totalTokens && lpDoneTokens != null
                    ? `${tokens(lpDoneTokens)} of ${tokens(lp.totalTokens)} tokens`
                    : lp.processedTokens != null
                      ? `${tokens(lp.processedTokens)} tokens read`
                      : "Reading prompt"
                  : lp.phase === "queued"
                    ? "Waiting for local GPU"
                    : "Loading weights into GPU"
              }
            >
              {lpPct != null && lp.etaSec != null
                ? `${lpPct}% · ${fmtEta(lp.etaSec, !!lp.estimated)}`
                : lp.etaSec != null
                  ? fmtEta(lp.etaSec, !!lp.estimated)
                  : lp.elapsedSec != null
                    ? fmtElapsed(lp.elapsedSec)
                    : "…"}
            </Row>
            <div className="mt-1.5 mb-1.5 h-2 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--muted-foreground)_22%,transparent)]">
              {lp.progress != null ? (
                <div className="h-full rounded-full transition-[width] duration-250 ease-linear" style={{ width: `${Math.max(2, lp.progress * 100)}%`, background: lpTone }} />
              ) : (
                <div className="achat-bar-indet h-full w-2/5 rounded-full" style={{ background: lpTone }} />
              )}
            </div>
            {lp.cachedTokens != null && lp.cachedTokens > 0 && <Row k="KV cache hit">{tokens(lp.cachedTokens)} tokens</Row>}
            {lp.tokensPerSec != null && lp.tokensPerSec > 0 && <Row k="Prefill speed">{fmtNumber(Math.round(lp.tokensPerSec))} tok/s</Row>}
            {lp.model && <Row k="Model">{lp.model}</Row>}
          </div>
        )}

        <h4 className="achat-h">{t("agent.context.heading")}</h4>
        {usage ? (
          <>
            <Row k={usage.size ? t("agent.context.usedOfTotal", { used: tokens(usage.used), total: tokens(usage.size) }) : t("agent.context.inWindow")}>{pct != null ? fmtFixedPercent(pct / 100, 0) : t("agent.context.tokensCount", { count: usage.used, tokens: tokens(usage.used) })}</Row>
            {frac != null && (
              <div className="mt-1.5 mb-1 h-2 overflow-hidden rounded-full bg-[color-mix(in_oklab,var(--muted-foreground)_22%,transparent)]">
                <div className="h-full rounded-full" style={{ width: `${Math.max(1.5, frac * 100)}%`, background: tone }} />
              </div>
            )}
          </>
        ) : (
          <p className="text-[13px] text-muted-foreground">{t("agent.context.afterFirstReply")}</p>
        )}

        <h4 className="achat-h mt-4">{t("agent.session.heading")}</h4>
        {facts.started ? (
          <>
            <Row k={t("agent.session.started")}>{since(facts.started)}</Row>
            <Row k={t("agent.session.workingTime")}>{facts.workedMs ? span(facts.workedMs) : "–"}</Row>
            <Row k={t("agent.session.repliesTools")}>{fmtNumber(facts.turns)} · {fmtNumber(facts.tools)}</Row>
            {facts.served && <Row k={t("agent.session.answeredBy")}>{facts.served}</Row>}
            {facts.folder && <Row k={t("agent.session.folder")}><span title={facts.folder} className="font-mono text-[12px]">{folderBase(facts.folder)}</span></Row>}
          </>
        ) : (
          <>
            <p className="text-[13px] text-muted-foreground">{t("agent.session.nothingSent")}</p>
            {facts.folder && <Row k={t("agent.session.folder")}><span title={facts.folder} className="font-mono text-[12px]">{folderBase(facts.folder)}</span></Row>}
          </>
        )}

        {extra.map((c) => (
          <div key={c.id} className="mt-4">
            <h4 className="achat-h">{c.name}</h4>
            <div className="achat-seg" role="radiogroup" aria-label={c.name}>
              {c.options.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={o.value === c.currentValue} disabled={busy} onClick={() => o.value !== c.currentValue && onPick(c.id, o.value)} className={cn(o.value === c.currentValue && "is-on")}>
                  {o.name}
                </button>
              ))}
            </div>
          </div>
        ))}

        <div className="mt-3.5 -mx-1.5 flex flex-col">
          {naming != null ? (
            <input
              autoFocus
              value={naming}
              aria-label={t("agent.chatNameAria")}
              onChange={(e) => setNaming(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") (onRename?.(naming), setNaming(null));
                if (e.key === "Escape") (e.stopPropagation(), setNaming(null));
              }}
              onBlur={() => (onRename?.(naming), setNaming(null))}
              className="mx-1.5 mb-1 h-8 rounded-[10px] bg-[color-mix(in_oklab,var(--muted-foreground)_14%,transparent)] px-2.5 text-[13px] outline-none"
            />
          ) : (
            <button type="button" disabled={!onRename || busy} onClick={() => setNaming(facts.title)} className="achat-act">
              <Pencil /> {t("agent.session.renameChat")}
            </button>
          )}
          <button type="button" disabled={!onDelete || busy} onClick={() => (setOpen(false), onDelete?.())} className="achat-act">
            <Trash2 /> {t("agent.session.deleteChat")}
          </button>
          <button type="button" onClick={() => (setOpen(false), onSettings())} className="achat-act">
            <Settings2 /> {t("agent.session.aiSettings")}
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
});

/** Lazy-mounted animated fold: keeps zero DOM mounted while collapsed (critical for long chats with hundreds of tool steps)
 *  and smoothly animates height + opacity on both expand and collapse. */
export function SmoothFold({ open, children }: { open: boolean; children: () => React.ReactNode }) {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    setShown(false);
    const tm = window.setTimeout(() => setMounted(false), 300);
    return () => window.clearTimeout(tm);
  }, [open]);

  if (!mounted) return null;
  return (
    <div className={cn("achat-fold", shown && "is-open")} aria-hidden={!shown || undefined}>
      <div className="achat-fold-inner">{children()}</div>
    </div>
  );
}

const OPEN_THOUGHTS_KEY = "etude.agent.openThoughts";
const openThoughtKeys: Set<string> = (() => {
  const s = new Set<string>();
  try {
    const raw = sessionStorage.getItem(OPEN_THOUGHTS_KEY);
    if (raw) for (const k of JSON.parse(raw)) if (typeof k === "string") s.add(k);
  } catch {}
  return s;
})();

function rememberThoughtOpen(key: string, open: boolean) {
  if (open) {
    openThoughtKeys.delete(key);
    openThoughtKeys.add(key);
    while (openThoughtKeys.size > 120) {
      const oldest = openThoughtKeys.values().next().value;
      if (oldest === undefined) break;
      openThoughtKeys.delete(oldest);
    }
  } else {
    openThoughtKeys.delete(key);
  }
  try {
    sessionStorage.setItem(OPEN_THOUGHTS_KEY, JSON.stringify([...openThoughtKeys]));
  } catch {}
}

/** What the model thought before a step: one quiet word until asked for, then its text under it. */
export const ThoughtRow = memo(function ThoughtRow({ text, ms, live, persistKey, pending }: { text: string; ms: number; live: boolean; persistKey?: string; pending?: React.ReactNode }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(() => (persistKey ? openThoughtKeys.has(persistKey) : false));
  const secs = Math.max(1, Math.round(ms / 1000));
  const toggle = () => {
    setOpen((o) => {
      const next = !o;
      if (persistKey) rememberThoughtOpen(persistKey, next);
      return next;
    });
  };
  const thoughtTitle = live
    ? undefined
    : secs < 60
      ? t("agent.thought.forSeconds", { count: secs, seconds: fmtNumber(secs) })
      : t("agent.thought.forMinutesSeconds", { minutes: fmtNumber(Math.floor(secs / 60)), seconds: fmtNumber(secs % 60) });
  return (
    <div data-agent-thought className="achat-thought-row">
      <button type="button" aria-expanded={open} title={thoughtTitle} onClick={toggle} className={cn("achat-thought-toggle outline-ring focus-visible:outline-2", live && "animate-pulse")}>
        {live ? t("agent.thought.thinking") : t("agent.thought.thought")}
        <ChevronRight className={cn("size-3 transition-transform duration-200 ease-[var(--et-liquid-spring)]", open && "rotate-90")} />
      </button>
      <SmoothFold open={open}>
        {() => pending ?? <div className="achat-thought">{text.trim()}</div>}
      </SmoothFold>
    </div>
  );
});
