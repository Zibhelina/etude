import { useEffect, useMemo, useState, type ReactNode } from "react";
import { CalendarClock, ChevronDown, Copy, MoreHorizontal, Pencil, Plus, RefreshCw, RotateCcw, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmtDateTime, fmtFixed, fmtList, fmtPercent, t as tr, useI18n } from "@/lib/i18n";
import { useReportTypeLabel } from "@/lib/report-type-label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { StepsInput } from "@/components/deck-steps-input";
import { api, peekSettings, type DeckDetail, type DeckFace, type DeckNode, type OptimizeResult, type PresetConfig, type Preset, type SchedulerSummary } from "@/lib/api";
import { cn } from "@/lib/utils";

export type DeckFull = DeckDetail;
type Key = keyof PresetConfig;

function copyKey<K extends Key>(to: Partial<PresetConfig>, from: Partial<PresetConfig>, k: K) {
  to[k] = from[k];
}

/** FSRS-6 published defaults, shown when a deck doesn't set its own weights. */
const DEFAULT_WEIGHTS = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];

/** Settings whose change moves existing due dates only after a reschedule. */
const RESCHEDULE_KEYS: Key[] = ["desiredRetention", "learningSteps", "relearningSteps", "maximumInterval", "weights", "deadline", "deadlineMargin", "scheduler", "schedulerOptions"];

const labelOf = (k: Key) => tr(`decks.options.label.${k}`);

function rich(template: string, node: ReactNode) {
  const i = template.indexOf("\0");
  if (i < 0) return template;
  return <>{template.slice(0, i)}{node}{template.slice(i + 1)}</>;
}

/** Levels as text: one per line, the level's tag, then optionally the tag of its level check. */
const levelsText = (levels: PresetConfig["levels"]) => levels.map((l) => (l.check ? `${l.tag} ${l.check}` : l.tag)).join("\n");
const parseLevels = (text: string): PresetConfig["levels"] =>
  text
    .split("\n")
    .map((line) => line.trim().split(/\s+/).filter(Boolean))
    .filter((p) => p.length)
    .map(([tag, check]) => (check ? { tag, check } : { tag }));

const norm = (v: unknown) => JSON.stringify(v ?? null);
const same = (a: unknown, b: unknown) => norm(a) === norm(b);
const short = (deck: string) => deck.split("::").pop()!;
const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64);

type Source = { kind: "default" | "parent" | "preset" | "deck"; label: string };

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function localStudyDay(dayStartHour: number): string {
  const now = new Date();
  const d = new Date(now);
  d.setHours(dayStartHour, 0, 0, 0);
  if (d > now) d.setDate(d.getDate() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function formatDeadline(iso: string): string {
  return fmtDateTime(iso, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

// Older collections can contain unvalidated scheduler display values.
function displayScheduler(s: SchedulerSummary): SchedulerSummary {
  const text = (value: unknown) => typeof value === "string" ? value : undefined;
  return {
    ...s,
    name: text(s.name) || s.id,
    description: text(s.description) ?? "",
    options: Array.isArray(s.options) ? s.options.filter(o => text(o?.name)).map(o => ({
      ...o,
      label: text(o.label),
      description: text(o.description),
      suffix: text(o.suffix),
      min: Number.isFinite(o.min) ? o.min : undefined,
      max: Number.isFinite(o.max) ? o.max : undefined,
    })) : [],
  };
}

export function DeckOptions({ deck, decks, presets, onChanged, renderInstructions }: {
  deck: DeckFull;
  decks: DeckNode[];
  presets: Preset[];
  onChanged(): Promise<void> | void;
  renderInstructions(canAdd: boolean): ReactNode;
}) {
  const { t, locale, fmtNumber: fn } = useI18n();
  const typeLabel = useReportTypeLabel();
  const [draft, setDraft] = useState<Partial<PresetConfig>>({});
  const [busy, setBusy] = useState(false);
  const [resched, setResched] = useState<{ decks: string[]; cards: number | null } | null>(null);
  const [presetDialog, setPresetDialog] = useState<null | "create" | "rename">(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmPresetSave, setConfirmPresetSave] = useState(false);
  const [schedulers, setSchedulers] = useState<SchedulerSummary[]>([]);
  useEffect(() => {
    api.schedulers().then(rows => setSchedulers(rows.map(displayScheduler))).catch(() => {});
  }, []);
  const [faces, setFaces] = useState<DeckFace[]>([]);
  useEffect(() => {
    let active = true;
    api.deckFaces(deck.name).then((rows) => { if (active) setFaces(rows); }, () => { if (active) setFaces([]); });
    return () => { active = false; };
  }, [deck]);
  const [dayStartHour, setDayStartHour] = useState<number>(() => {
    const s = peekSettings();
    return typeof s?.dayStartHour === "number" ? s.dayStartHour : 4;
  });
  const [gradingTypes, setGradingTypes] = useState<Set<string>>(new Set());
  useEffect(() => {
    let active = true;
    api.settings({ fresh: true }).then(async (s) => {
      if (!active) return;
      if (typeof s?.dayStartHour === "number") setDayStartHour(s.dayStartHour);
      if (s?.ai?.gradingEnabled !== true) return setGradingTypes(new Set());
      const types = await api.types();
      if (active) setGradingTypes(new Set(types.filter((type) => type.grader === "ai" || type.grader === "hybrid").map((type) => type.id)));
    }).catch(() => {});
    return () => { active = false; };
  }, [deck]);
  const todayKey = localStudyDay(dayStartHour);
  const todayNew = deck.config.todayLimits?.day === todayKey ? deck.config.todayLimits.newPerDay : null;

  const preset = presets.find((p) => p.id === deck.presetId) ?? null;
  const usage = (id: string) => decks.filter((d) => d.presetId === id);
  const presetUsers = preset ? usage(preset.id) : [];

  // Drop draft entries that now match the saved value (after a save or reset elsewhere).
  useEffect(() => {
    setDraft((d) => {
      const next = { ...d };
      for (const k of Object.keys(next) as Key[]) if (same(next[k], deck.resolved[k])) delete next[k];
      return next;
    });
  }, [deck]);

  const value = <K extends Key>(k: K): PresetConfig[K] => (k in draft ? (draft[k] as PresetConfig[K]) : deck.resolved[k]);
  const set = <K extends Key>(k: K, v: PresetConfig[K]) =>
    setDraft((d) => {
      const next = { ...d };
      if (same(v, deck.resolved[k])) delete next[k];
      else next[k] = v;
      return next;
    });

  /** Where a setting's value comes from. `has` narrows it to part of a setting, like one face's limit. */
  const source = (k: Key, has = (c: Partial<PresetConfig>) => c[k] !== undefined): Source => {
    let s: Source = { kind: "default", label: "Default" };
    const parts = deck.name.split("::");
    for (let i = 1; i < parts.length; i++) {
      const name = parts.slice(0, i).join("::");
      const node = decks.find((d) => d.name === name);
      if (!node) continue;
      const p = presets.find((x) => x.id === node.presetId);
      if (p && has(p.config)) s = { kind: "parent", label: `${short(name)} · ${p.name}` };
      if (has(node.config)) s = { kind: "parent", label: short(name) };
    }
    if (preset && has(preset.config)) s = { kind: "preset", label: preset.name };
    if (has(deck.config)) s = { kind: "deck", label: "This deck" };
    return s;
  };

  const changed = Object.keys(draft) as Key[];
  const overridden = Object.keys(deck.config).filter((k): k is Key => k !== "skin" && deck.config[k as Key] !== undefined);

  const afterSave = async (keys: Key[], scopeDecks: string[]) => {
    setDraft({});
    await onChanged();
    if (keys.some((k) => RESCHEDULE_KEYS.includes(k))) {
      // Nested decks are covered by their ancestor's reschedule.
      const roots = scopeDecks.filter((n) => !scopeDecks.some((o) => o !== n && n.startsWith(o + "::")));
      setResched({ decks: roots, cards: null });
      try {
        let n = 0;
        for (const d of roots) n += (await api.search(`deck:"${d.replace(/([\\"])/g, "\\$1")}" -is:new`, { limit: 1 })).total;
        setResched({ decks: roots, cards: n });
      } catch {}
    }
  };

  const saveToDeck = async () => {
    const config: Partial<PresetConfig> = { ...deck.config };
    for (const k of changed) {
      if (same(draft[k], deck.inherited[k])) delete config[k];
      else copyKey(config, draft, k);
    }
    setBusy(true);
    try {
      await api.updateDeck(deck.name, { config });
      toast.success(t("decks.options.savedToDeckToast", { count: changed.length, n: fn(changed.length) }));
      await afterSave(changed, [deck.name]);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const ownCollisions = changed.filter((k) => deck.config[k] !== undefined);
  const saveToPreset = async () => {
    if (!preset) return;
    const config: Partial<PresetConfig> = { ...preset.config };
    for (const k of changed) {
      if (k === "todayLimits") continue;
      if (same(draft[k], deck.presetBase[k])) delete config[k];
      else copyKey(config, draft, k);
    }
    setBusy(true);
    try {
      await api.savePreset(preset.id, preset.name, config);
      // The deck's own override would hide the new preset value; drop it.
      if (ownCollisions.length) {
        const own = { ...deck.config };
        for (const k of ownCollisions) delete own[k];
        await api.updateDeck(deck.name, { config: own });
      }
      toast.success(t("decks.options.savedToPresetToast", { name: preset.name }), {
        description: t("decks.options.affectsDecks", { count: presetUsers.length, n: fn(presetUsers.length) }),
      });
      await afterSave(changed, presetUsers.map((d) => d.name));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setConfirmPresetSave(false);
    }
  };

  const resetKeys = async (keys: Key[]) => {
    const config: Partial<PresetConfig> = { ...deck.config };
    for (const k of keys) delete config[k];
    try {
      await api.updateDeck(deck.name, { config });
      setDraft((d) => {
        const next = { ...d };
        for (const k of keys) delete next[k];
        return next;
      });
      toast.success(
        keys.length === 1
          ? t("decks.options.resetOneToast", { label: labelOf(keys[0]) })
          : t("decks.options.resetManyToast", { count: keys.length, n: fn(keys.length) }),
      );
      await afterSave(keys, [deck.name]);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const setPreset = async (id: string | null) => {
    try {
      await api.updateDeck(deck.name, { presetId: id });
      toast.success(id ? t("decks.options.usingPresetToast", { name: presets.find((p) => p.id === id)?.name ?? id }) : t("decks.options.noPresetToast"));
      await afterSave(RESCHEDULE_KEYS, [deck.name]);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const reschedule = async () => {
    if (!resched) return;
    setBusy(true);
    try {
      let n = 0;
      for (const d of resched.decks) n += (await api.reschedule({ deck: d })).rescheduled;
      toast.success(t("decks.options.rescheduledToast", { count: n, n: fn(n) }));
      setResched(null);
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const row = (k: Key, control: ReactNode, help?: ReactNode, opts: { wide?: boolean; inline?: boolean } = {}) => (
    <SettingRow key={k} k={k} source={source(k)} dirty={k in draft} help={help} wide={opts.wide} inline={opts.inline} onReset={deck.config[k] !== undefined ? () => resetKeys([k]) : undefined}>
      {control}
    </SettingRow>
  );

  const faceLimits = value("newPerFace") ?? {};
  const faceRow = (f: DeckFace) => {
    const own = deck.config.newPerFace?.[f.face] !== undefined;
    const browse = `/browse?q=${encodeURIComponent(`deck:"${deck.name.replace(/([\\"])/g, "\\$1")}" face:${f.face} is:new`)}`;
    const faceLabel = t("decks.options.newFacePerDay", { face: f.face });
    return (
      <SettingRow
        key={`face:${f.face}`}
        k="newPerFace"
        label={faceLabel}
        source={source("newPerFace", (c) => c.newPerFace?.[f.face] !== undefined)}
        dirty={"newPerFace" in draft && !same((draft.newPerFace ?? {})[f.face], deck.resolved.newPerFace?.[f.face])}
        help={rich(
          t("decks.options.faceRowHelp", { types: locale === "en" ? f.types.map((tp) => tp.name).join(", ") : fmtList(f.types.map((tp) => typeLabel(tp.id, tp.name))), n: fn(f.new), view: "\0" }),
          <a href={browse} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">{t("decks.options.viewLink")}</a>,
        )}
        onReset={own ? () => {
          const mine = { ...(deck.config.newPerFace ?? {}) };
          delete mine[f.face];
          const config: Partial<PresetConfig> = { ...deck.config, newPerFace: mine };
          if (!Object.keys(mine).length) delete config.newPerFace;
          api.updateDeck(deck.name, { config }).then(() => afterSave(["newPerFace"], [deck.name])).catch((e) => toast.error((e as Error).message));
        } : undefined}
      >
        <LimitField
          value={faceLimits[f.face] ?? null}
          ariaLabel={faceLabel}
          onChange={(v) => {
            const next = { ...faceLimits };
            // Clearing a limit set further up needs an explicit null to drop it here.
            if (v !== null) next[f.face] = v;
            else if (deck.inherited.newPerFace?.[f.face] != null) next[f.face] = null;
            else delete next[f.face];
            set("newPerFace", next);
          }}
        />
      </SettingRow>
    );
  };

  const schedulerId = value("scheduler") ?? "fsrs";
  const current = schedulers.find((x) => x.id === schedulerId);
  const fsrs = schedulerId === "fsrs";
  const schedOpts = value("schedulerOptions") ?? {};
  const retention = value("desiredRetention");
  const deadline = value("deadline");
  const autoRate = value("autoRate");
  const weights = value("weights");
  const retentionPct = fmtPercent(retention, { maximumFractionDigits: 0 });
  const rescheduleDescription = resched
    ? resched.decks.length > 1
      ? resched.cards != null
        ? t("decks.options.rescheduleBodyDecksCards", { count: resched.cards, decks: fn(resched.decks.length), cards: fn(resched.cards) })
        : t("decks.options.rescheduleBodyDecks", { decks: fn(resched.decks.length) })
      : resched.cards != null
        ? t("decks.options.rescheduleBodyCards", { count: resched.cards, cards: fn(resched.cards) })
        : t("decks.options.rescheduleBody")
    : "";

  const advancedScheduling = (
    <div className="mt-3 flex flex-col gap-6">
      {/* Preset */}
      <div className="rounded-[22px] phone:rounded-[var(--et-r-lg)] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Label htmlFor="preset-select" className="text-sm font-medium">{t("decks.options.presetLabel")}</Label>
            <p className="mt-1 text-sm text-muted-foreground">
              {preset ? (
                <span title={presetUsers.map((d) => d.name).join("\n")}>
                  {t("decks.options.presetSharedBy", { count: presetUsers.length, n: fn(presetUsers.length) })}
                </span>
              ) : (
                t("decks.options.noPresetDescription")
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Select value={deck.presetId ?? "__none"} onValueChange={(v) => setPreset(v === "__none" ? null : v)}>
              <SelectTrigger id="preset-select" className="h-10 w-full min-w-48 sm:w-56"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">{t("decks.common.none")}</SelectItem>
                {presets.length > 0 && <SelectSeparator />}
                {presets.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-10" aria-label={t("decks.options.presetActionsAria")}><MoreHorizontal /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => setPresetDialog("create")}><Plus />{t("decks.options.newPresetFromSettings")}</DropdownMenuItem>
                <DropdownMenuItem disabled={!preset} onClick={() => setPresetDialog("rename")}><Pencil />{t("decks.options.renamePreset")}</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" disabled={!preset} onClick={() => setConfirmDelete(true)}><Trash2 />{t("decks.options.deletePresetEllipsis")}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setResched({ decks: [deck.name], cards: null })}><RefreshCw />{t("decks.options.rescheduleCardsEllipsis")}</DropdownMenuItem>
                <DropdownMenuItem disabled={!overridden.length} onClick={() => resetKeys(overridden)}><RotateCcw />{t("decks.options.resetAllOverrides", { n: fn(overridden.length) })}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {resched && (
        <div className="flex flex-col gap-3 rounded-[20px] phone:rounded-[var(--et-r-lg)] border border-highlight/30 bg-highlight/5 p-4 sm:flex-row sm:items-center">
          <RefreshCw className="hidden size-4 shrink-0 text-highlight sm:block" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">{t("decks.options.rescheduleTitle")}</div>
            <div className="text-muted-foreground">{rescheduleDescription}</div>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" className="h-10" onClick={() => setResched(null)}>{t("decks.options.notNow")}</Button>
            <Button className="h-10" disabled={busy || resched.cards === 0} onClick={reschedule}>{t("decks.options.reschedule")}</Button>
          </div>
        </div>
      )}

      <Group title={t("decks.options.groupSchedulerTitle")} description={t("decks.options.groupSchedulerDesc")}>
        {row(
          "scheduler",
          <ChoiceSelect
            value={schedulerId}
            onChange={(v) => {
              set("scheduler", v);
              if (!same(schedOpts, deck.resolved.schedulerOptions)) set("schedulerOptions", deck.resolved.schedulerOptions);
            }}
            options={(schedulers.length ? schedulers : [{ id: "fsrs", name: "FSRS" } as SchedulerSummary]).map((x) => [x.id, x.name])}
            ariaLabel={t("decks.options.groupSchedulerTitle")}
          />,
          <>
            {current?.description || (fsrs ? t("decks.options.fsrsDefaultDesc") : schedulerId)}
            {deck.typeSchedulers.length > 0 && <TypeSchedulers deck={deck} schedulers={schedulers} unset={source("scheduler").kind === "default"} onPin={() => afterSave(["scheduler"], [deck.name])} />}
          </>,
          { wide: true },
        )}
        {!fsrs &&
          (current?.options ?? []).map((o) => {
            const raw = Object.hasOwn(schedOpts, o.name) ? schedOpts[o.name] : o.default;
            const v = typeof raw === "object" ? undefined : raw;
            const put = (x: unknown) => set("schedulerOptions", { ...schedOpts, [o.name]: x });
            return (
              <SettingRow
                key={o.name}
                k="schedulerOptions"
                label={o.label ?? o.name}
                source={deck.config.schedulerOptions?.[o.name] !== undefined ? { kind: "deck", label: "This deck" } : source("schedulerOptions").kind === "deck" ? { kind: "default", label: "Default" } : source("schedulerOptions")}
                dirty={"schedulerOptions" in draft && !same((draft.schedulerOptions ?? {})[o.name], deck.resolved.schedulerOptions?.[o.name])}
                help={o.description}
                inline={o.kind === "boolean"}
                onReset={deck.config.schedulerOptions?.[o.name] !== undefined ? () => {
                  const own = { ...(deck.config.schedulerOptions ?? {}) };
                  delete own[o.name];
                  const config: Partial<PresetConfig> = { ...deck.config, schedulerOptions: own };
                  if (!Object.keys(own).length) delete config.schedulerOptions;
                  api.updateDeck(deck.name, { config }).then(() => afterSave(["schedulerOptions"], [deck.name])).catch((e) => toast.error((e as Error).message));
                } : undefined}
              >
                {o.kind === "boolean" ? (
                  <Switch checked={v === true} onCheckedChange={put} aria-label={o.label ?? o.name} />
                ) : o.kind === "number" ? (
                  <NumberField value={Number.isFinite(Number(v)) ? Number(v) : 0} min={o.min} max={o.max} onChange={put} suffix={o.suffix} ariaLabel={o.label ?? o.name} />
                ) : (
                  <Input value={String(v ?? "")} onChange={(e) => put(e.target.value)} aria-label={o.label ?? o.name} className="h-10" />
                )}
              </SettingRow>
            );
          })}
      </Group>

      {fsrs && <>
      <Group title={t("decks.options.groupMemoryTitle")} description={t("decks.options.groupMemoryDesc")}>
        {row(
          "desiredRetention",
          <div>
            <div className="flex items-center gap-4">
              <Slider min={0.7} max={0.99} step={0.01} value={[retention]} onValueChange={([v]) => set("desiredRetention", Math.round(v * 100) / 100)} aria-label={labelOf("desiredRetention")} className="flex-1 py-3" />
              <span className="tabular w-11 text-right text-sm font-medium">{retentionPct}</span>
            </div>
            <div className="tabular -mt-1 flex justify-between pr-15 text-[11px] text-muted-foreground"><span>70%</span><span>99%</span></div>
          </div>,
          rich(t("decks.options.desiredRetentionHelp", { pct: "\0" }), <span className="text-foreground">{retentionPct}</span>),
        )}
        {row(
          "maximumInterval",
          <NumberField value={value("maximumInterval")} min={1} onChange={(v) => set("maximumInterval", v)} suffix={t("decks.options.suffixDays", { count: value("maximumInterval") })} ariaLabel={t("decks.options.maxIntervalAria")} />,
          t("decks.options.maxIntervalHelp"),
        )}
        {row("enableFuzz", <Switch checked={value("enableFuzz")} onCheckedChange={(v) => set("enableFuzz", v)} aria-label={labelOf("enableFuzz")} />, t("decks.options.fuzzHelp"), { inline: true })}
        {row("enableLoadBalance", <Switch checked={value("enableLoadBalance")} onCheckedChange={(v) => set("enableLoadBalance", v)} aria-label={labelOf("enableLoadBalance")} />, t("decks.options.loadBalanceHelp"), { inline: true })}
        {row(
          "easyDays",
          <EasyDaysPicker value={value("easyDays") ?? null} onChange={(v) => set("easyDays", v)} />,
          t("decks.options.easyDaysHelp"),
          { wide: true },
        )}
      </Group>

      <Group title={t("decks.options.groupStepsTitle")} description={t("decks.options.groupStepsDesc")}>
        {row("learningSteps", <StepsInput value={value("learningSteps")} onChange={(v) => set("learningSteps", v)} ariaLabel={labelOf("learningSteps")} />, t("decks.options.learningStepsHelp"), { wide: true })}
        {row("relearningSteps", <StepsInput value={value("relearningSteps")} onChange={(v) => set("relearningSteps", v)} ariaLabel={labelOf("relearningSteps")} />, t("decks.options.relearningStepsHelp"), { wide: true })}
        {row(
          "enableShortTerm",
          <Switch checked={value("enableShortTerm")} onCheckedChange={(v) => set("enableShortTerm", v)} aria-label={labelOf("enableShortTerm")} />,
          t("decks.options.shortTermHelp"),
          { inline: true },
        )}
      </Group>

      </>}

      <Group title={t("decks.options.groupLimitsTitle")} description={t("decks.options.groupLimitsDesc")}>
        {faces.length > 1 && faces.map(faceRow)}
        {row("reviewsPerDay", <NumberField value={value("reviewsPerDay")} min={0} onChange={(v) => set("reviewsPerDay", v)} suffix={t("decks.options.suffixCards", { count: value("reviewsPerDay") })} ariaLabel={labelOf("reviewsPerDay")} />, t("decks.options.reviewsPerDayHelp"))}
        {row(
          "newCardsIgnoreReviewLimit",
          <Switch checked={value("newCardsIgnoreReviewLimit")} onCheckedChange={(v) => set("newCardsIgnoreReviewLimit", v)} aria-label={labelOf("newCardsIgnoreReviewLimit")} />,
          t("decks.options.newCardsIgnoreReviewLimitHelp"),
          { inline: true },
        )}
        <TodayLimitsRow
          deck={deck}
          todayKey={todayKey}
          resolvedNew={value("newPerDay")}
          resolvedReviews={value("reviewsPerDay")}
          onChanged={onChanged}
        />
      </Group>

      <Group title={t("decks.options.groupOrderTitle")} description={t("decks.options.groupOrderDesc")}>
        {row(
          "newOrder",
          <ChoiceSelect value={value("newOrder")} onChange={(v) => set("newOrder", v as PresetConfig["newOrder"])} options={[["added", t("decks.options.newOrderAdded")], ["added-desc", t("decks.options.newOrderNewest")], ["deck", t("decks.options.newOrderDeck")], ["random", t("decks.options.orderRandom")]]} ariaLabel={labelOf("newOrder")} />,
          t("decks.options.newOrderHelp"),
        )}
        {row(
          "reviewOrder",
          <ChoiceSelect value={value("reviewOrder")} onChange={(v) => set("reviewOrder", v as PresetConfig["reviewOrder"])} options={[["due", t("decks.options.reviewOrderDue")], ["retrievability", t("decks.options.reviewOrderWeakest")], ["retrievability-desc", t("decks.options.reviewOrderStrongest")], ["random", t("decks.options.orderRandom")]]} ariaLabel={labelOf("reviewOrder")} />,
          t("decks.options.reviewOrderHelp"),
        )}
        {row(
          "newMix",
          <ChoiceSelect value={value("newMix")} onChange={(v) => set("newMix", v as PresetConfig["newMix"])} options={[["mix", t("decks.options.newMixSpread")], ["first", t("decks.options.newMixFirst")], ["last", t("decks.options.newMixLast")]]} ariaLabel={labelOf("newMix")} />,
          t("decks.options.newMixHelp"),
        )}
        {row(
          "mode",
          <ChoiceSelect value={value("mode")} onChange={(v) => set("mode", v as PresetConfig["mode"])} options={[["study", t("decks.options.modeStudy")], ["watch", t("decks.options.modeWatch")]]} ariaLabel={labelOf("mode")} />,
          t("decks.options.modeHelp"),
        )}
        {row("burySiblings", <Switch checked={value("burySiblings")} onCheckedChange={(v) => set("burySiblings", v)} aria-label={labelOf("burySiblings")} />, t("decks.options.burySiblingsHelp"), { inline: true })}
        {row("buryReviewSiblings", <Switch checked={value("buryReviewSiblings")} onCheckedChange={(v) => set("buryReviewSiblings", v)} aria-label={labelOf("buryReviewSiblings")} />, t("decks.options.buryReviewSiblingsHelp"), { inline: true })}
      </Group>

      <Group title={t("decks.options.groupLeechesAudioTitle")} description={t("decks.options.groupLeechesAudioDesc")}>
        {row(
          "leechThreshold",
          <NumberField value={value("leechThreshold")} min={0} onChange={(v) => set("leechThreshold", Math.max(0, Math.round(v)))} suffix={t("decks.options.suffixLapses")} ariaLabel={labelOf("leechThreshold")} />,
          t("decks.options.leechThresholdHelp"),
        )}
        {row(
          "leechAction",
          <ChoiceSelect value={value("leechAction")} onChange={(v) => set("leechAction", v as PresetConfig["leechAction"])} options={[["tag", t("decks.options.leechActionTag")], ["suspend", t("decks.options.leechActionSuspend")]]} ariaLabel={labelOf("leechAction")} />,
          t("decks.options.leechActionHelp"),
        )}
        {row(
          "maxAnswerSeconds",
          <NumberField value={value("maxAnswerSeconds")} min={0} onChange={(v) => set("maxAnswerSeconds", Math.max(0, Math.round(v)))} suffix="s" ariaLabel={labelOf("maxAnswerSeconds")} />,
          t("decks.options.maxAnswerSecondsHelp"),
        )}
        {row(
          "audioAutoplay",
          <Switch checked={value("audioAutoplay")} onCheckedChange={(v) => set("audioAutoplay", v)} aria-label={labelOf("audioAutoplay")} />,
          t("decks.options.audioAutoplayHelp"),
          { inline: true },
        )}
      </Group>

      <Group title={t("decks.options.groupAdaptiveTitle")} description={t("decks.options.groupAdaptiveDesc")}>
        {row("adaptivePace", <Switch checked={value("adaptivePace")} onCheckedChange={(v) => set("adaptivePace", v)} aria-label={labelOf("adaptivePace")} />, fsrs ? t("decks.options.adaptivePaceHelpFsrs") : t("decks.options.adaptivePaceHelpDrill"), { inline: true })}
        {value("adaptivePace") && <>
          {row("minutesPerDay", <NumberField value={value("minutesPerDay")} min={1} onChange={(v) => set("minutesPerDay", v)} suffix={t("decks.options.suffixMinPerDay")} ariaLabel={t("decks.options.minutesPerDayAria")} />, t("decks.options.minutesPerDayHelp"))}
          {row("newPerDayMin", <NumberField value={value("newPerDayMin")} min={0} onChange={(v) => set("newPerDayMin", v)} suffix={t("decks.options.suffixCards", { count: value("newPerDayMin") })} ariaLabel={t("decks.options.newPerDayMinAria")} />, t("decks.options.newPerDayMinHelp"))}
          {row("newPerDayMax", <NumberField value={value("newPerDayMax")} min={0} onChange={(v) => set("newPerDayMax", v)} suffix={t("decks.options.suffixCards", { count: value("newPerDayMax") })} ariaLabel={t("decks.options.newPerDayMaxAria")} />, t("decks.options.newPerDayMaxHelp"))}
        </>}
        {row(
          "adaptiveChallenge",
          <Switch checked={value("adaptiveChallenge")} onCheckedChange={(v) => set("adaptiveChallenge", v)} aria-label={labelOf("adaptiveChallenge")} />,
          t("decks.options.adaptiveChallengeHelp"),
          { inline: true },
        )}
        {(value("adaptivePace") || value("adaptiveChallenge")) && <>
          {row(
            "targetSuccess",
            <NumberField value={Math.round((value("targetSuccess") ?? retention) * 100)} min={50} max={99} onChange={(v) => set("targetSuccess", v / 100)} suffix={t("decks.options.suffixPercentPass")} ariaLabel={labelOf("targetSuccess")} />,
            value("targetSuccess") == null ? t("decks.options.targetSuccessHelpFollows") : t("decks.options.targetSuccessHelp"),
          )}
          {row(
            "levels",
            <Textarea value={levelsText(value("levels"))} onChange={(e) => set("levels", parseLevels(e.target.value))} placeholder={"level::1 check::1\nlevel::2 check::2"} rows={3} className="font-mono text-sm" aria-label={labelOf("levels")} />,
            t("decks.options.levelsHelp"),
            { wide: true },
          )}
          {value("levels").length > 0 && <>
            {row("levelAdvanceAt", <NumberField value={Math.round(value("levelAdvanceAt") * 100)} min={0} max={100} onChange={(v) => set("levelAdvanceAt", v / 100)} suffix={t("decks.options.suffixPercentStable")} ariaLabel={labelOf("levelAdvanceAt")} />, t("decks.options.levelAdvanceAtHelp"))}
            {row("levelMix", <NumberField value={Math.round(value("levelMix") * 100)} min={0} max={100} onChange={(v) => set("levelMix", v / 100)} suffix="%" ariaLabel={labelOf("levelMix")} />, t("decks.options.levelMixHelp"))}
          </>}
          {row("quickChecksPerDay", <NumberField value={value("quickChecksPerDay")} min={0} onChange={(v) => set("quickChecksPerDay", v)} suffix={t("decks.options.suffixCards", { count: value("quickChecksPerDay") })} ariaLabel={labelOf("quickChecksPerDay")} />, t("decks.options.quickChecksHelp"))}
        </>}
      </Group>

      <Group title={t("decks.options.groupPrereqTitle")} description={t("decks.options.groupPrereqDesc")}>
        {row("prerequisites", <Switch checked={value("prerequisites")} onCheckedChange={(v) => set("prerequisites", v)} aria-label={labelOf("prerequisites")} />, t("decks.options.prereqHelp"), { inline: true })}
        {value("prerequisites") && <>
          {row("masteryStreak", <NumberField value={value("masteryStreak")} min={1} max={20} onChange={(v) => set("masteryStreak", Math.max(1, Math.round(v)))} suffix={t("decks.options.suffixRightInRow", { count: value("masteryStreak") })} ariaLabel={labelOf("masteryStreak")} />, t("decks.options.masteryStreakHelp"))}
          {row("masteryShare", <NumberField value={Math.round(value("masteryShare") * 100)} min={1} max={100} onChange={(v) => set("masteryShare", Math.max(0.01, v / 100))} suffix={t("decks.options.suffixPercentCards")} ariaLabel={labelOf("masteryShare")} />, t("decks.options.masteryShareHelp"))}
          {row("conceptsInProgress", <NumberField value={value("conceptsInProgress")} min={0} onChange={(v) => set("conceptsInProgress", Math.max(0, Math.round(v)))} suffix={t("decks.options.suffixConcepts", { count: value("conceptsInProgress") })} ariaLabel={labelOf("conceptsInProgress")} />, t("decks.options.conceptsInProgressHelp"))}
          {row("implicitReviews", <Switch checked={value("implicitReviews")} onCheckedChange={(v) => set("implicitReviews", v)} aria-label={labelOf("implicitReviews")} />, t("decks.options.implicitReviewsHelp"), { inline: true })}
        </>}
      </Group>

      {fsrs && <>
      <Group title={t("decks.options.groupExamTitle")} description={t("decks.options.groupExamDesc")}>
        {row(
          "deadline",
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              type="datetime-local"
              value={toLocalInput(deadline)}
              onChange={(e) => {
                const d = e.target.value ? new Date(e.target.value) : null;
                if (!d || !Number.isNaN(d.getTime())) set("deadline", d ? d.toISOString() : null);
              }}
              aria-label={labelOf("deadline")}
              className="h-10 sm:w-60"
            />
            {deadline && (
              <Button variant="ghost" className="h-10 gap-1.5 self-start text-muted-foreground" onClick={() => set("deadline", null)}><X className="size-4" />{t("decks.options.clear")}</Button>
            )}
          </div>,
          deadline ? (
            <span className="inline-flex items-center gap-1.5">
              <CalendarClock className="size-3.5 text-highlight" />
              {new Date(deadline) < new Date() ? t("decks.options.deadlinePassed", { date: formatDeadline(deadline) }) : formatDeadline(deadline)}
            </span>
          ) : (
            t("decks.options.noDeadlineHelp")
          ),
          { wide: true },
        )}
        {row("deadlineMargin", <NumberField value={value("deadlineMargin")} min={0} step={0.5} onChange={(v) => set("deadlineMargin", v)} suffix={t("decks.options.suffixHours", { count: value("deadlineMargin") })} ariaLabel={t("decks.options.deadlineMarginAria")} />, t("decks.options.deadlineMarginHelp"))}
      </Group>

      </>}

      {(fsrs || current?.ratings !== false) && <Group title={t("decks.options.groupGradingTitle")} description={t("decks.options.groupGradingDesc")}>
        {row(
          "autoRate",
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 text-xs text-muted-foreground">{t("decks.options.goodAtOrAbove")}</Label>
              <NumberField value={Math.round(autoRate.good * 100)} min={0} max={100} onChange={(v) => set("autoRate", { ...autoRate, good: v / 100 })} suffix="%" ariaLabel={t("decks.options.goodThresholdAria")} />
            </div>
            <div>
              <Label className="mb-1.5 text-xs text-muted-foreground">{t("decks.options.hardAtOrAbove")}</Label>
              <NumberField value={Math.round(autoRate.hard * 100)} min={0} max={100} onChange={(v) => set("autoRate", { ...autoRate, hard: v / 100 })} suffix="%" ariaLabel={t("decks.options.hardThresholdAria")} />
            </div>
          </div>,
          autoRate.hard > autoRate.good ? <span className="text-destructive">{t("decks.options.hardAboveGoodError")}</span> : t("decks.options.autoRateHelp"),
          { wide: true },
        )}
        {row("autoApply", <Switch checked={value("autoApply")} onCheckedChange={(v) => set("autoApply", v)} aria-label={labelOf("autoApply")} />, t("decks.options.autoApplyHelp"), { inline: true })}
      </Group>}

      {fsrs && <WeightsGroup
        deck={deck.name}
        value={weights ?? null}
        inherited={deck.inherited.weights ?? null}
        source={source("weights")}
        dirty={"weights" in draft}
        onChange={(w) => set("weights", (w ?? (deck.inherited.weights ? null : undefined)) as PresetConfig["weights"])}
        onReset={deck.config.weights !== undefined ? () => resetKeys(["weights"]) : undefined}
        ignoreBefore={value("optimizeIgnoreBefore") ?? null}
        ignoreBeforeSource={source("optimizeIgnoreBefore")}
        ignoreBeforeDirty={"optimizeIgnoreBefore" in draft}
        onIgnoreBeforeChange={(d) => set("optimizeIgnoreBefore", d)}
        onIgnoreBeforeReset={deck.config.optimizeIgnoreBefore !== undefined ? () => resetKeys(["optimizeIgnoreBefore"]) : undefined}
      />}
    </div>
  );

  const watch = value("mode") === "watch";
  return (
    <div className="flex flex-col gap-6">
      <Group title={watch ? t("decks.options.modeWatch") : t("cardGrouping.schedules")}>
        {row(
          "newPerDay",
          <NumberField value={value("newPerDay")} min={0} onChange={(v) => set("newPerDay", v)} suffix={t("decks.options.suffixCards", { count: value("newPerDay") })} ariaLabel={labelOf("newPerDay")} />,
          <>
            {watch ? t("decks.options.modeHelp") : value("adaptivePace") ? t("decks.options.newPerDayAdaptiveHelp") : t("decks.options.newPerDayHelp")}
            {todayNew != null && !watch && <span className="tabular mt-1 block text-foreground">{t("cardGrouping.today", { n: fn(todayNew) })}</span>}
          </>,
        )}
      </Group>

      <details className="group/scheduling border-t border-[var(--et-hairline)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 py-2 text-sm font-medium">
          <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted-foreground group-open/scheduling:rotate-0" aria-hidden />
          {t("cardGrouping.advancedScheduling")}
        </summary>
        {advancedScheduling}
      </details>

      {renderInstructions(faces.some((face) => face.types.some((type) => gradingTypes.has(type.id))))}

      {changed.length > 0 && (
        <div className="sticky bottom-4 z-10 phone:bottom-[calc(4.5rem+env(safe-area-inset-bottom))]">
          <div className="et-glass-popover flex flex-col gap-3 rounded-[20px] phone:rounded-[var(--et-r-lg)] p-3.5 sm:flex-row sm:items-center sm:pl-4">
            <div className="min-w-0 flex-1 text-sm">
              <span className="font-medium">{t("decks.options.unsavedChanges", { count: changed.length, n: fn(changed.length) })}</span>
              <span className="text-muted-foreground"> · {changed.map((k) => labelOf(k)).join(", ")}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" className="h-10" onClick={() => setDraft({})} disabled={busy}>{t("decks.options.discard")}</Button>
              {preset && (
                <Button variant="outline" className="h-10" onClick={() => setConfirmPresetSave(true)} disabled={busy || autoRate.hard > autoRate.good}>
                  {t("decks.options.saveToPreset")}
                </Button>
              )}
              <Button className="h-10" onClick={saveToDeck} disabled={busy || autoRate.hard > autoRate.good}>{t("decks.options.saveToDeck")}</Button>
            </div>
          </div>
        </div>
      )}

      <PresetNameDialog
        mode={presetDialog}
        preset={preset}
        presets={presets}
        onOpenChange={(o) => !o && setPresetDialog(null)}
        onCreate={async (name, id) => {
          // The new preset captures what this deck uses now; its own overrides move into it.
          const config: Partial<PresetConfig> = { ...deck.resolved, ...draft };
          if (config.weights == null) delete config.weights;
          delete config.todayLimits;
          await api.savePreset(id, name, config);
          await api.updateDeck(deck.name, { presetId: id, config: {} });
          toast.success(t("decks.options.createdPresetToast", { name }));
          setPresetDialog(null);
          setDraft({});
          await onChanged();
        }}
        onRename={async (name) => {
          if (!preset) return;
          await api.savePreset(preset.id, name, preset.config);
          toast.success(t("decks.detail.renamedToast", { name }));
          setPresetDialog(null);
          await onChanged();
        }}
      />

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("decks.options.deletePresetTitle", { name: preset?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {presetUsers.length
                ? t("decks.options.deletePresetInUse", { count: presetUsers.length, n: fn(presetUsers.length), decks: presetUsers.map((d) => d.name).join(", ") })
                : t("decks.options.deletePresetUnused")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("decks.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={presetUsers.length > 0}
              variant="destructive"
              onClick={async () => {
                if (!preset) return;
                try {
                  await api.deletePreset(preset.id);
                  toast.success(t("decks.options.deletedPresetToast", { name: preset.name }));
                  await onChanged();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              {t("decks.common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmPresetSave} onOpenChange={setConfirmPresetSave}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("decks.options.saveToPresetTitle", { name: preset?.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {presetUsers.length === 1
                ? ownCollisions.length > 0
                  ? t("decks.options.saveToPresetOnlyThisOverride", { fields: ownCollisions.map((k) => labelOf(k).toLowerCase()).join(", ") })
                  : t("decks.options.saveToPresetOnlyThis")
                : ownCollisions.length > 0
                  ? t("decks.options.saveToPresetManyOverride", {
                      n: fn(presetUsers.length),
                      decks: presetUsers.map((d) => short(d.name)).join(", "),
                      fields: ownCollisions.map((k) => labelOf(k).toLowerCase()).join(", "),
                    })
                  : t("decks.options.saveToPresetMany", {
                      n: fn(presetUsers.length),
                      decks: presetUsers.map((d) => short(d.name)).join(", "),
                    })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("decks.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={saveToPreset}>{t("decks.options.saveToPreset")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** Card types here that pick their own scheduler: whether they follow it, and a way to put every card on this deck's. */
function TypeSchedulers({ deck, schedulers, unset, onPin }: { deck: DeckFull; schedulers: SchedulerSummary[]; unset: boolean; onPin(): void }) {
  const { t, fmtNumber: fn } = useI18n();
  const [busy, setBusy] = useState(false);
  const nameOf = (id: string) => schedulers.find((x) => x.id === id)?.name ?? id;
  const list = fmtList(
    deck.typeSchedulers.map((ts) =>
      t("decks.options.typeSchedulerEntry", {
        count: ts.cards,
        n: fn(ts.cards),
        name: ts.name,
        scheduler: nameOf(ts.scheduler),
      }),
    ),
  );
  const pin = async () => {
    setBusy(true);
    try {
      await api.updateDeck(deck.name, { config: { ...deck.config, scheduler: deck.resolved.scheduler } });
      onPin();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return unset ? (
    <span className="mt-1.5 block">
      {t("decks.options.typeSchedulersUnset", { list })}{" "}
      <button className="underline underline-offset-2 hover:text-foreground disabled:opacity-50" disabled={busy} onClick={pin}>
        {t("decks.options.typeSchedulersPin", { scheduler: nameOf(deck.resolved.scheduler) })}
      </button>
    </span>
  ) : (
    <span className="mt-1.5 block">
      {t("decks.options.typeSchedulersPinned", { list: deck.typeSchedulers.map((ts) => `${ts.name} (${nameOf(ts.scheduler)})`).join(", ") })}
    </span>
  );
}

function Group({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2">
        <h3 className="text-sm font-medium">{title}</h3>
        {description && <p className="mt-0.5 text-[13px] text-muted-foreground">{description}</p>}
      </div>
      <div className="divide-y divide-[var(--et-hairline)] overflow-hidden rounded-[22px] phone:rounded-[var(--et-r-lg)] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]">{children}</div>
    </section>
  );
}

const SOURCE_CLS: Record<Source["kind"], string> = {
  default: "border-border text-muted-foreground",
  parent: "border-border text-muted-foreground",
  preset: "border-foreground/15 text-foreground/75",
  deck: "border-highlight/40 text-highlight",
};

function SourceTag({ source }: { source: Source }) {
  const { t } = useI18n();
  const text =
    source.kind === "default"
      ? t("decks.options.sourceDefault")
      : source.kind === "deck"
        ? t("decks.options.sourceThisDeck")
        : source.kind === "parent"
          ? t("decks.options.sourceFrom", { label: source.label })
          : t("decks.options.sourcePreset", { label: source.label });
  return (
    <span className={cn("inline-flex h-5 max-w-full items-center truncate rounded-full border px-2 text-[11px] leading-none", SOURCE_CLS[source.kind])} title={t("decks.options.sourceTooltip", { source: text })}>
      <span className="truncate">{text}</span>
    </span>
  );
}

function SettingRow({ k, label, source, dirty, help, wide, inline, onReset, children }: { k: Key; label?: string; source: Source; dirty: boolean; help?: ReactNode; wide?: boolean; inline?: boolean; onReset?: () => void; children: ReactNode }) {
  useI18n();
  // Switches sit beside the label at every width; other controls drop below it on small screens.
  if (inline)
    return (
      <div className="flex items-start gap-4 px-4 py-4 sm:px-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-sm font-medium">{label ?? labelOf(k)}</span>
            {dirty ? <EditedTag /> : <SourceTag source={source} />}
            {onReset && !dirty && <ResetButton onClick={onReset} />}
          </div>
          {help && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{help}</p>}
        </div>
        <div className="flex h-10 shrink-0 items-center">{children}</div>
      </div>
    );
  return (
    <div className={cn("grid gap-3 px-4 py-4 sm:px-5", wide ? "md:grid-cols-[minmax(0,1fr)_22rem]" : "md:grid-cols-[minmax(0,1fr)_16rem]", "md:items-start md:gap-8")}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-sm font-medium">{label ?? labelOf(k)}</span>
          {dirty ? <EditedTag /> : <SourceTag source={source} />}
          {onReset && !dirty && <ResetButton onClick={onReset} />}
        </div>
        {help && <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{help}</p>}
      </div>
      <div className="min-w-0 md:pt-px">{children}</div>
    </div>
  );
}

function EditedTag() {
  const { t } = useI18n();
  return <span className="inline-flex h-5 items-center rounded-full border border-warning/40 px-2 text-[11px] leading-none text-warning">{t("decks.options.editedNotSaved")}</span>;
}

function ResetButton({ onClick }: { onClick(): void }) {
  const { t } = useI18n();
  return (
    <button className="-my-2 inline-flex h-8 items-center gap-1 rounded px-1.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground" onClick={onClick}>
      <RotateCcw className="size-3" />{t("decks.options.resetToInherited")}
    </button>
  );
}

/** A non-negative whole number, or nothing (null): "no limit of its own". */
function LimitField({ value, onChange, ariaLabel }: { value: number | null; onChange(v: number | null): void; ariaLabel: string }) {
  const { t } = useI18n();
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => setText((prev) => (prev.trim() === "" ? value == null : Number(prev) === value) ? prev : value == null ? "" : String(value)), [value]);
  const invalid = text.trim() !== "" && !/^\d+$/.test(text.trim());
  return (
    <div className="relative">
      <Input
        inputMode="numeric"
        value={text}
        placeholder={t("decks.options.noOwnLimitPlaceholder")}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          setText(e.target.value);
          const trimmed = e.target.value.trim();
          if (trimmed === "") onChange(null);
          else if (/^\d+$/.test(trimmed)) onChange(Number(trimmed));
        }}
        onBlur={() => invalid && setText(value == null ? "" : String(value))}
        className="tabular h-10 pr-16"
      />
      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">{t("decks.options.suffixCards", { count: value ?? 0 })}</span>
    </div>
  );
}

function NumberField({ value, onChange, min, max, step = 1, suffix, ariaLabel }: { value: number; onChange(v: number): void; min?: number; max?: number; step?: number; suffix?: string; ariaLabel: string }) {
  const [text, setText] = useState(String(value));
  // Keep partial input like "0." while typing; sync only when the value really changed.
  useEffect(() => setText((t) => (Number(t) === value && t.trim() !== "" ? t : String(value))), [value]);
  const invalid = text.trim() === "" || !Number.isFinite(Number(text)) || (min !== undefined && Number(text) < min) || (max !== undefined && Number(text) > max);
  return (
    <div className="relative">
      <Input
        inputMode="decimal"
        value={text}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          setText(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
        }}
        onBlur={() => invalid && setText(String(value))}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const n = Number(text) + (e.key === "ArrowUp" ? step : -step);
            if ((min === undefined || n >= min) && (max === undefined || n <= max)) onChange(Math.round(n * 1000) / 1000);
          }
        }}
        className={cn("tabular h-10", suffix && "pr-16")}
      />
      {suffix && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">{suffix}</span>}
    </div>
  );
}

function ChoiceSelect({ value, onChange, options, ariaLabel }: { value: string; onChange(v: string): void; options: [string, string][]; ariaLabel: string }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="h-10 w-full" aria-label={ariaLabel}><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map(([v, l]) => (
          <SelectItem key={v} value={v}>{l}</SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function EasyDaysPicker({ value, onChange }: { value: number[] | null; onChange(v: number[] | null): void }) {
  const { t } = useI18n();
  const weights = Array.isArray(value) && value.length === 7 ? value : [1, 1, 1, 1, 1, 1, 1];
  const levelOf = (w: number): "normal" | "reduced" | "minimum" => (w <= 0.01 ? "minimum" : w < 0.99 ? "reduced" : "normal");
  const levelLabel = (lvl: "normal" | "reduced" | "minimum") =>
    lvl === "minimum" ? t("decks.options.easyDaysMinimum") : lvl === "reduced" ? t("decks.options.easyDaysReduced") : t("decks.options.easyDaysNormal");
  const cycle = (i: number) => {
    const next = [...weights];
    const lvl = levelOf(next[i]);
    if (lvl === "normal") next[i] = 0.5;
    else if (lvl === "reduced") {
      // Never allow all 7 weekdays to reach 0 (at least one weekday must stay above 0).
      const hasOtherActive = next.some((w, idx) => idx !== i && w > 0.01);
      next[i] = hasOtherActive ? 0 : 1;
    } else next[i] = 1;
    onChange(next.every((w) => w >= 0.99) ? null : next);
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-7 gap-1.5" role="group" aria-label={labelOf("easyDays")}>
        {[0, 1, 2, 3, 4, 5, 6].map((dayIdx) => {
          const day = t(`decks.options.weekday.${dayIdx}`);
          const lvl = levelOf(weights[dayIdx]);
          const tip = t("decks.options.easyDayAria", { day, level: levelLabel(lvl) });
          return (
            <button
              key={dayIdx}
              type="button"
              onClick={() => cycle(dayIdx)}
              aria-label={tip}
              title={tip}
              className={cn(
                "flex h-10 flex-col items-center justify-center rounded-xl border text-xs font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                lvl === "normal" && "border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] text-foreground hover:bg-[var(--et-tile-elevated)]",
                lvl === "reduced" && "border-warning/50 bg-warning/15 text-warning hover:bg-warning/20",
                lvl === "minimum" && "border-highlight/50 bg-highlight/15 text-highlight hover:bg-highlight/20",
              )}
            >
              <span>{day}</span>
              <span className="text-[10px] leading-none opacity-80">{lvl === "minimum" ? "0" : lvl === "reduced" ? "½" : "·"}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]" aria-hidden />{t("decks.options.easyDaysNormal")}</span>
        <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-warning/70" aria-hidden />{t("decks.options.easyDaysReduced")}</span>
        <span className="inline-flex items-center gap-1"><span className="size-2 rounded-full bg-highlight/70" aria-hidden />{t("decks.options.easyDaysMinimum")}</span>
      </div>
    </div>
  );
}

/** Deck-only temporary daily limit override for the current study day. Saved directly to this deck, never to a preset. */
function TodayLimitsRow({ deck, todayKey, resolvedNew, resolvedReviews, onChanged }: { deck: DeckFull; todayKey: string; resolvedNew: number; resolvedReviews: number; onChanged(): Promise<void> | void }) {
  const { t } = useI18n();
  const saved = deck.config.todayLimits?.day === todayKey ? deck.config.todayLimits : null;
  const [newText, setNewText] = useState(saved?.newPerDay != null ? String(saved.newPerDay) : "");
  const [revText, setRevText] = useState(saved?.reviewsPerDay != null ? String(saved.reviewsPerDay) : "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setNewText(saved?.newPerDay != null ? String(saved.newPerDay) : "");
    setRevText(saved?.reviewsPerDay != null ? String(saved.reviewsPerDay) : "");
  }, [saved?.day, saved?.newPerDay, saved?.reviewsPerDay, deck.name]);

  const parseOpt = (raw: string): number | null | "invalid" => {
    const s = raw.trim();
    if (!s) return null;
    if (!/^\d+$/.test(s)) return "invalid";
    return Number(s);
  };
  const parsedNew = parseOpt(newText);
  const parsedRev = parseOpt(revText);
  const invalid = parsedNew === "invalid" || parsedRev === "invalid";
  const dirty = !invalid && (parsedNew !== (saved?.newPerDay ?? null) || parsedRev !== (saved?.reviewsPerDay ?? null));

  const save = async () => {
    if (invalid) return;
    setBusy(true);
    try {
      const config: Partial<PresetConfig> = { ...deck.config };
      if (parsedNew === null && parsedRev === null) {
        delete config.todayLimits;
      } else {
        config.todayLimits = { day: todayKey, newPerDay: parsedNew, reviewsPerDay: parsedRev };
      }
      await api.updateDeck(deck.name, { config });
      toast.success(parsedNew === null && parsedRev === null ? t("decks.options.todayLimitsClearedToast") : t("decks.options.todayLimitsSavedToast"));
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setBusy(true);
    try {
      const config: Partial<PresetConfig> = { ...deck.config };
      delete config.todayLimits;
      await api.updateDeck(deck.name, { config });
      toast.success(t("decks.options.todayLimitsClearedToast"));
      await onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1fr)_22rem] md:items-start md:gap-8">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="text-sm font-medium">{t("decks.options.todayLimitsTitle")}</span>
          {saved && (
            <span className="inline-flex h-5 items-center rounded-full border border-highlight/40 bg-highlight/10 px-2 text-[11px] leading-none text-highlight">
              {t("decks.options.todayLimitsActive")}
            </span>
          )}
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t("decks.options.todayLimitsHelp")}</p>
      </div>
      <div className="min-w-0 flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <Label className="mb-1 text-xs text-muted-foreground">{t("decks.options.todayLimitsNewLabel")}</Label>
            <Input
              inputMode="numeric"
              value={newText}
              placeholder={String(resolvedNew)}
              aria-label={t("decks.options.todayLimitsNewLabel")}
              aria-invalid={parsedNew === "invalid" || undefined}
              onChange={(e) => setNewText(e.target.value)}
              className="tabular h-9"
            />
          </div>
          <div>
            <Label className="mb-1 text-xs text-muted-foreground">{t("decks.options.todayLimitsReviewsLabel")}</Label>
            <Input
              inputMode="numeric"
              value={revText}
              placeholder={String(resolvedReviews)}
              aria-label={t("decks.options.todayLimitsReviewsLabel")}
              aria-invalid={parsedRev === "invalid" || undefined}
              onChange={(e) => setRevText(e.target.value)}
              className="tabular h-9"
            />
          </div>
        </div>
        {(dirty || saved) && (
          <div className="flex flex-wrap items-center gap-2">
            {dirty && (
              <Button size="sm" className="h-8" disabled={busy || invalid} onClick={save}>
                {t("decks.options.apply")}
              </Button>
            )}
            {saved && (
              <Button variant="ghost" size="sm" className="h-8 gap-1 text-muted-foreground" disabled={busy} onClick={clear}>
                <X className="size-3.5" />{t("decks.options.clear")}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function WeightsGroup({
  deck,
  value,
  inherited,
  source,
  dirty,
  onChange,
  onReset,
  ignoreBefore,
  ignoreBeforeSource,
  ignoreBeforeDirty,
  onIgnoreBeforeChange,
  onIgnoreBeforeReset,
}: {
  deck: string;
  value: number[] | null;
  inherited: number[] | null;
  source: Source;
  dirty: boolean;
  onChange(w: number[] | null): void;
  onReset?: () => void;
  ignoreBefore: string | null;
  ignoreBeforeSource: Source;
  ignoreBeforeDirty: boolean;
  onIgnoreBeforeChange(v: string | null): void;
  onIgnoreBeforeReset?: () => void;
}) {
  const { t, fmtNumber: fn } = useI18n();
  const [open, setOpen] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const optimize = async () => {
    setOptimizing(true);
    try {
      setResult(await api.optimizeWeights(deck));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setOptimizing(false);
    }
  };
  const fmt = (w: number[] | null) => JSON.stringify(w ?? DEFAULT_WEIGHTS).replace(/,/g, ", ");
  const [text, setText] = useState(fmt(value));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(fmt(value));
    setError(null);
  }, [JSON.stringify(value)]);

  const apply = (raw: string) => {
    let w: unknown;
    try {
      w = JSON.parse(raw);
    } catch {
      return setError(t("decks.options.weightsInvalidJson"));
    }
    if (!Array.isArray(w) || !w.every((n) => typeof n === "number" && Number.isFinite(n))) return setError(t("decks.options.weightsNotNumbers"));
    if (w.length !== 21) return setError(t("decks.options.weightsWrongLength", { n: fn(w.length) }));
    setError(null);
    onChange(same(w, DEFAULT_WEIGHTS) && !inherited ? null : (w as number[]));
  };

  return (
    <section>
      <button className="mb-2 flex h-10 w-full items-center gap-2 rounded text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", !open && "-rotate-90")} />
        <h3 className="text-sm font-medium">{t("decks.options.weightsHeading")}</h3>
        <span className="ml-auto text-xs text-muted-foreground">{value ? t("decks.options.weightsCustom") : t("decks.options.weightsDefaults")}</span>
      </button>
      <SmoothFold open={open} unmountWhenClosed>
        <div className="rounded-[22px] phone:rounded-[var(--et-r-lg)] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-4 py-4 sm:px-5">
          <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-sm font-medium">{labelOf("weights")}</span>
            {dirty ? <EditedTag /> : <SourceTag source={source} />}
            {onReset && !dirty && <ResetButton onClick={onReset} />}
          </div>
          <p className="mb-3 text-[13px] leading-relaxed text-muted-foreground">
            {t("decks.options.weightsHelp")}
          </p>
          <Textarea
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
            onBlur={() => apply(text)}
            spellCheck={false}
            aria-label={t("decks.options.weightsTextareaAria")}
            aria-invalid={!!error || undefined}
            className="min-h-24 font-mono text-[12.5px] leading-relaxed"
          />
          {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-9" onClick={() => apply(text)}>{t("decks.options.apply")}</Button>
            <Button variant="ghost" size="sm" className="h-9 text-muted-foreground" disabled={!value} onClick={() => onChange(null)}>{t("decks.options.useFsrsDefaults")}</Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1.5 text-muted-foreground"
              onClick={() => navigator.clipboard?.writeText(JSON.stringify(value ?? DEFAULT_WEIGHTS)).then(() => toast.success(t("decks.options.copiedWeightsToast")))}
            >
              <Copy className="size-3.5" />{t("decks.options.copy")}
            </Button>
          </div>
          <div className="mt-4 border-t pt-4">
            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="text-sm font-medium">{labelOf("optimizeIgnoreBefore")}</span>
                  {ignoreBeforeDirty ? <EditedTag /> : <SourceTag source={ignoreBeforeSource} />}
                  {onIgnoreBeforeReset && !ignoreBeforeDirty && <ResetButton onClick={onIgnoreBeforeReset} />}
                </div>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t("decks.options.optimizeIgnoreBeforeHelp")}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  type="date"
                  value={ignoreBefore ? ignoreBefore.slice(0, 10) : ""}
                  onChange={(e) => onIgnoreBeforeChange(e.target.value ? e.target.value : null)}
                  aria-label={labelOf("optimizeIgnoreBefore")}
                  className="h-9 w-40"
                />
                {ignoreBefore && (
                  <Button variant="ghost" size="sm" className="h-9 gap-1 px-2 text-muted-foreground" onClick={() => onIgnoreBeforeChange(null)}>
                    <X className="size-3.5" />{t("decks.options.clear")}
                  </Button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{t("decks.options.optimize")}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{t("decks.options.optimizeHelp")}</span>
              </div>
              <Button variant="outline" size="sm" className="h-9 gap-1.5" disabled={optimizing} onClick={optimize}>
                <RefreshCw className={cn("size-3.5", optimizing && "animate-spin")} />
                {optimizing ? t("decks.options.optimizing") : t("decks.options.optimize")}
              </Button>
            </div>
            {result && <OptimizeReport result={result} onUse={() => { onChange(result.weights); setResult(null); toast.success(result.source.kind === "preset" ? t("decks.options.weightsInDraftPresetToast") : t("decks.options.weightsInDraftDeckToast")); }} />}
          </div>
        </div>
      </SmoothFold>
    </section>
  );
}

function OptimizeReport({ result, onUse }: { result: OptimizeResult; onUse(): void }) {
  const { t, fmtNumber: fn, fmtPercent: fp } = useI18n();
  const pct = (x: number) => fp(x, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return (
    <div className="mt-3 rounded-[14px] phone:rounded-[var(--et-r-md)] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3.5 py-3 text-[13px] leading-relaxed">
      <p>
        {t("decks.options.optimizeSummary", {
          reviews: t("decks.import.reviewsCount", { count: result.reviews, n: fn(result.reviews) }),
          cards: t("decks.common.cardsCount", { count: result.cards, n: fn(result.cards) }),
          decks: t("decks.common.decksCount", { count: result.decks.length, n: fn(result.decks.length) }),
        })}
      </p>
      <p className="mt-1 text-muted-foreground">
        {t("decks.options.logLoss")} {fmtFixed(result.before.logLoss, 3)} → <span className="text-foreground">{fmtFixed(result.after.logLoss, 3)}</span> · {t("decks.options.rmse")} {pct(result.before.rmse)} → <span className="text-foreground">{pct(result.after.rmse)}</span>
      </p>
      {result.better ? (
        <Button size="sm" className="mt-3 h-9" onClick={onUse}>{t("decks.options.useTheseWeights")}</Button>
      ) : (
        <p className="mt-2 text-muted-foreground">{t("decks.options.keepCurrentWeights")}</p>
      )}
    </div>
  );
}

function PresetNameDialog({
  mode,
  preset,
  presets,
  onOpenChange,
  onCreate,
  onRename,
}: {
  mode: null | "create" | "rename";
  preset: Preset | null;
  presets: Preset[];
  onOpenChange(o: boolean): void;
  onCreate(name: string, id: string): Promise<void>;
  onRename(name: string): Promise<void>;
}) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (mode === "rename") setName(preset?.name ?? "");
    else if (mode === "create") setName("");
  }, [mode]);
  const id = useMemo(() => {
    const base = slug(name) || "preset";
    let s = base;
    for (let i = 2; presets.some((p) => p.id === s); i++) s = `${base}-${i}`;
    return s;
  }, [name, presets]);
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      if (mode === "create") await onCreate(name.trim(), id);
      else await onRename(name.trim());
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={mode !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{mode === "create" ? t("decks.options.newPresetTitle") : t("decks.options.renamePreset")}</DialogTitle>
          <DialogDescription>
            {mode === "create" ? t("decks.options.newPresetDesc") : t("decks.options.renamePresetDesc")}
          </DialogDescription>
        </DialogHeader>
        <div>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} placeholder={t("decks.options.presetNamePlaceholder")} className="h-10" />
          {mode === "create" && name.trim() && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              {rich(t("decks.options.presetIdLabel", { id: "\0" }), <span className="font-mono">{id}</span>)}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button className="h-10" onClick={submit} disabled={!name.trim() || busy}>{mode === "create" ? t("decks.common.create") : t("decks.common.rename")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
