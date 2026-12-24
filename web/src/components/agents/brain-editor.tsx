import { useEffect, useMemo, useRef, useState } from "react";
import { ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Switch } from "@/components/ui/switch";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { Field, rich } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { ModelPicker } from "@/components/agent/message-list";
import { serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { HARNESS_PRESETS, profilesApi, type BrainPick, type ExternalVia, type HarnessPresetId, type ProfileView } from "@/lib/agent-profiles";
import { cn } from "@/lib/utils";
import type { BrainEffort } from "../../../../src/core/agent-profiles.ts";
import { type BrainGroupSeg, EFFORTS, HARNESS_LIST, HERMES_URL, type Hermes, type Models, SEGS, type Seg, brainGroupOf, envText, groupsForSeg, joinWords, parseEnv, segOf, slug, splitWords } from "./brain-model.ts";
import { run } from "./run.ts";

/**
 * The brain: one segmented control (a select on phones) and what that choice needs. `onPick` gets complete picks
 * only; a choice that still needs something (a provider to connect, an agent to pick) stays on the card until then.
 */
export function BrainEditor({
  profile,
  name,
  pick,
  onPick,
  onSeg,
  models,
  hermes,
  remoteConnected = false,
  unavailable,
}: {
  profile?: ProfileView;
  name: string;
  pick: BrainPick;
  onPick(p: BrainPick): void;
  onSeg?(s: Seg): void;
  models: Models | null;
  hermes: Hermes | null;
  remoteConnected?: boolean;
  unavailable?: { setupHere?: () => void };
}) {
  const { t } = useI18n();
  const hideDesktopBrains = isNativeApp() && !remoteConnected;
  const segs = useMemo(() => (hideDesktopBrains ? SEGS.filter((s) => s.id !== "harness" && s.id !== "local") : SEGS), [hideDesktopBrains]);
  const [seg, setSeg] = useState<Seg>(() => segOf(pick, models, hideDesktopBrains));
  // What each choice was last, so going Harness → OpenRouter → Harness comes back to the same setup.
  const last = useRef<Partial<Record<Seg, BrainPick>>>({});
  const key = JSON.stringify(pick);
  useEffect(() => {
    const s = segOf(pick, models, hideDesktopBrains);
    last.current[s] = pick;
    setSeg(s);
  }, [key, !!models, hideDesktopBrains]);
  useEffect(() => onSeg?.(seg), [seg]);
  const effort: BrainEffort = (pick.kind === "model" ? pick.effort : undefined) ?? "low";

  const choose = (s: Seg) => {
    if (s === seg) return;
    setSeg(s);
    const remembered = last.current[s];
    if (s === "harness") {
      if (remembered) return onPick(remembered);
      const firstInstalled = HARNESS_PRESETS.find((id) => hermes?.presets?.[id]);
      if (!firstInstalled || firstInstalled === "hermes") {
        const guess = hermes?.profiles.find((x) => x === slug(name)) ?? hermes?.profiles.find((x) => x === "default") ?? hermes?.profiles[0] ?? "default";
        return onPick({ kind: "hermes", profile: guess });
      }
      return onPick({ kind: "agent", preset: firstInstalled });
    }
    const groups = groupsForSeg(s, models);
    if (!groups.some((g) => g.models.length > 0)) return;
    // The model it had there before, or the default when it's in this group; else it waits for a pick.
    const model = remembered?.kind === "model" ? remembered.model : brainGroupOf(models?.default) === s ? models!.default : null;
    if (model) onPick({ kind: "model", model, effort });
  };

  return (
    <div className="flex flex-col gap-3" data-agent-brain={seg}>
      {/* Segments when the card has room for all four on one line, else a select (phones, a narrow settings column). */}
      <div className="flex items-center gap-3">
        <span className="hidden w-24 shrink-0 text-xs font-medium text-muted-foreground @[38rem]/agent:block">{t("settings.agents.brain.label")}</span>
        <ToggleGroup type="single" variant="outline" value={segs.some((s) => s.id === seg) ? seg : ""} onValueChange={(v) => v && choose(v as Seg)} aria-label={t("settings.agents.brain.label")} className="hidden @[38rem]/agent:flex">
          {segs.map((s) => (
            <ToggleGroupItem key={s.id} value={s.id} className="h-8 px-3 text-[13px]" data-brain-seg={s.id}>
              {s.labelKey ? t(s.labelKey) : s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="w-full @[38rem]/agent:hidden">
          <Field label={t("settings.agents.brain.label")}>
            <Select value={segs.some((s) => s.id === seg) ? seg : undefined} onValueChange={(v) => choose(v as Seg)}>
              <SelectTrigger className="phone:h-10 h-9 w-full" aria-label={t("settings.agents.brain.label")} data-brain-select>
                <SelectValue placeholder={t("settings.agents.brain.label")} />
              </SelectTrigger>
              <SelectContent>
                {segs.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.labelKey ? t(s.labelKey) : s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>
      <div className="flex flex-col gap-2 @[38rem]/agent:pl-[108px]">
        {seg === "harness" && (unavailable || hideDesktopBrains) ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted-foreground" data-agent-elsewhere>
            <span>{t("settings.agents.brain.runsElsewhere")}</span>
            {!hideDesktopBrains && unavailable?.setupHere && (
              <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={unavailable.setupHere}>
                {t("settings.agents.brain.setupHere")}
              </Button>
            )}
          </div>
        ) : seg === "harness" ? (
          <HarnessBrain profile={profile} name={name} pick={pick.kind === "model" ? null : pick} hermes={hermes} remoteConnected={remoteConnected} onPick={onPick} />
        ) : (
          <ModelBrain seg={hideDesktopBrains && seg === "local" ? "api" : seg} pick={pick.kind === "model" && brainGroupOf(pick.model ?? models?.default) === seg ? pick : null} models={models} effort={effort} onPick={onPick} />
        )}
      </div>
    </div>
  );
}

/**
 * Unified local-agent harness selector: Hermes, Antigravity, Claude Code, Codex and Gemini CLI live together
 * in one list. On an existing agent card, toggle any combination on/off and pick which one new chats start in;
 * on a new agent card, pick the starting harness. Custom ACP commands and environment live under one disclosure.
 */
function HarnessBrain({
  profile,
  name,
  pick,
  hermes,
  remoteConnected = false,
  onPick,
}: {
  profile?: ProfileView;
  name: string;
  pick: Exclude<BrainPick, { kind: "model" }> | null;
  hermes: Hermes | null;
  remoteConnected?: boolean;
  onPick(p: BrainPick): void;
}) {
  const { t } = useI18n();
  const savedBrain = profile?.brain.kind === "external" ? profile.brain : null;
  const canMulti = (!serverless() || remoteConnected) && !!savedBrain;
  const primaryVia: ExternalVia | null =
    savedBrain ? (profile!.setup?.via ?? savedBrain.via ?? null) : pick?.kind === "hermes" ? "hermes" : pick?.kind === "agent" ? pick.preset : null;

  const guessHermes = () =>
    (pick?.kind === "hermes" ? pick.profile : savedBrain?.hermes) ||
    hermes?.profiles.find((x) => x === slug(name)) ||
    hermes?.profiles.find((x) => x === "default") ||
    hermes?.profiles[0] ||
    "default";

  const [hermesProf, setHermesProf] = useState(guessHermes);
  useEffect(() => {
    const cur = pick?.kind === "hermes" ? pick.profile : savedBrain?.hermes;
    if (cur) setHermesProf(cur);
  }, [pick?.kind === "hermes" ? pick.profile : savedBrain?.hermes]);

  const [line, setLine] = useState(() => (pick?.kind === "agent" && pick.command ? joinWords([pick.command, ...(pick.args ?? [])]) : ""));
  const [env, setEnv] = useState(() => (pick?.kind === "agent" || pick?.kind === "hermes" ? envText(pick.env) : ""));
  const [cwd, setCwd] = useState(() => (pick?.kind === "agent" || pick?.kind === "hermes" ? (pick.cwd ?? "") : ""));
  const [customOpen, setCustomOpen] = useState(() => primaryVia === "custom" || ((pick?.kind === "agent" || pick?.kind === "hermes") && (!!pick.env || !!pick.cwd)));
  useEffect(() => {
    setLine(pick?.kind === "agent" && pick.command ? joinWords([pick.command, ...(pick.args ?? [])]) : "");
    setEnv(pick?.kind === "agent" || pick?.kind === "hermes" ? envText(pick.env) : "");
    setCwd(pick?.kind === "agent" || pick?.kind === "hermes" ? (pick.cwd ?? "") : "");
    if (primaryVia === "custom") setCustomOpen(true);
  }, [JSON.stringify(pick), primaryVia]);

  const isEnabled = (id: HarnessPresetId, label: string): boolean => {
    if (primaryVia === id) return true;
    if (!savedBrain) return false;
    const suf = id === "antigravity" ? "agy" : id;
    return (savedBrain.harnesses ?? []).some((h) => h.agent !== savedBrain.agent && (h.name.toLowerCase() === label.toLowerCase() || h.agent.endsWith(`-${suf}`)));
  };

  const enabledList = HARNESS_LIST.filter((h) => isEnabled(h.id as HarnessPresetId, h.label));
  const enabledCount = enabledList.length + (primaryVia === "custom" ? 1 : 0);
  const hermesList = hermes?.profiles ?? [];
  const hermesOptions = hermesProf && !hermesList.includes(hermesProf) ? [hermesProf, ...hermesList] : hermesList;

  const toggle = (id: HarnessPresetId, label: string, on: boolean) => {
    if (!canMulti || !profile) {
      if (!on) return;
      if (id === "hermes") return onPick({ kind: "hermes", profile: hermesProf || "default" });
      return onPick({ kind: "agent", preset: id });
    }
    void run(
      () => profilesApi.toggleHarness(profile.id, id, on, id === "hermes" ? hermesProf || "default" : undefined),
      on ? t("settings.agents.harness.enabledToast", { name: profile.name, harness: label }) : t("settings.agents.harness.removedToast", { harness: label }),
    );
  };

  const setDefault = (id: HarnessPresetId, label: string) => {
    if (!profile) return;
    void run(() => profilesApi.setDefaultHarness(profile.id, id, id === "hermes" ? hermesProf || "default" : undefined), t("settings.agents.harness.startsInToast", { name: profile.name, harness: label }));
  };

  const changeHermesProfile = (nextProf: string) => {
    const v = nextProf.trim();
    if (!v) return;
    setHermesProf(v);
    if (!canMulti || !profile) return onPick({ kind: "hermes", profile: v });
    void run(() => profilesApi.toggleHarness(profile.id, "hermes", true, v), `Hermes · ${v}`);
  };

  const commitCustom = () => {
    const parsed = parseEnv(env);
    const folder = cwd.trim();
    if (primaryVia === "custom" || line.trim()) {
      const words = splitWords(line);
      if (!words.length) return;
      const same =
        pick?.kind === "agent" &&
        pick.preset === "custom" &&
        pick.command === words[0] &&
        JSON.stringify(pick.args ?? []) === JSON.stringify(words.slice(1)) &&
        envText(pick.env) === envText(parsed) &&
        (pick.cwd ?? "") === folder;
      if (!same) onPick({ kind: "agent", preset: "custom", command: words[0], args: words.slice(1), ...(parsed ? { env: parsed } : {}), ...(folder ? { cwd: folder } : {}) });
    } else if (pick?.kind === "agent" && pick.preset !== "custom") {
      if (envText(pick.env) !== envText(parsed) || (pick.cwd ?? "") !== folder) onPick({ kind: "agent", preset: pick.preset, ...(parsed ? { env: parsed } : {}), ...(folder ? { cwd: folder } : {}) });
    } else if (pick?.kind === "hermes") {
      if (envText(pick.env) !== envText(parsed) || (pick.cwd ?? "") !== folder) onPick({ kind: "hermes", profile: pick.profile, ...(parsed ? { env: parsed } : {}), ...(folder ? { cwd: folder } : {}) });
    }
  };

  const defaultLabel = HARNESS_LIST.find((h) => h.id === primaryVia)?.label ?? (primaryVia === "custom" ? t("settings.agents.harness.customCommandShort") : null);

  return (
    <div className="flex flex-col gap-2.5" data-agent-harnesses>
      <div className="divide-y divide-[var(--et-hairline)] rounded-[12px] bg-foreground/[0.04]">
        {HARNESS_LIST.map((h) => {
          const id = h.id as HarnessPresetId;
          const on = isEnabled(id, h.label);
          const isDefault = primaryVia === id;
          const missing = on && !!hermes?.available && hermes.presets?.[id] === false;
          const lockedOn = on && (!canMulti || enabledCount <= 1);
          return (
            <div key={id} className="flex flex-col gap-1.5 px-3 py-2.5" data-harness-row={id}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <label className={cn("flex items-center gap-2.5 text-[13.5px] font-medium", lockedOn ? "cursor-default" : "cursor-pointer", on ? "text-foreground" : "text-muted-foreground")} data-harness-toggle={id}>
                  <Switch checked={on} disabled={lockedOn} onCheckedChange={(v) => toggle(id, h.label, v)} aria-label={t("settings.agents.harness.runInAria", { name: name || t("settings.agents.harness.agentFallback"), harness: h.label })} />
                  <span>{h.label}</span>
                </label>
                {id === "hermes" && on && (
                  hermesOptions.length ? (
                    <Select value={hermesProf || undefined} onValueChange={changeHermesProfile}>
                      <SelectTrigger className="h-7 w-40 text-xs" aria-label={t("settings.agents.harness.hermesProfileAria")} data-hermes-profile>
                        <SelectValue placeholder={t("settings.agents.harness.pickProfile")} />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {hermesOptions.map((x) => (
                          <SelectItem key={x} value={x}>{x}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      aria-label={t("settings.agents.harness.hermesProfileAria")}
                      value={hermesProf}
                      placeholder="default"
                      className="h-7 w-40 font-mono text-xs"
                      onChange={(e) => setHermesProf(e.target.value)}
                      onBlur={() => changeHermesProfile(hermesProf || "default")}
                      onKeyDown={(e) => e.key === "Enter" && changeHermesProfile(hermesProf || "default")}
                      data-hermes-profile
                    />
                  )
                )}
                <div className="ml-auto flex items-center gap-2">
                  {isDefault && (
                    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground" data-harness-default={id}>
                      {t("settings.agents.defaultBadge")}
                    </span>
                  )}
                  {canMulti && on && !isDefault && (
                    <button
                      type="button"
                      onClick={() => setDefault(id, h.label)}
                      className="rounded-md px-2 py-0.5 text-[11.5px] text-muted-foreground outline-ring transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2"
                      data-harness-make-default={id}
                    >
                      {t("settings.agents.makeDefault")}
                    </button>
                  )}
                </div>
              </div>
              {missing && (
                <p className="pl-10 text-[12px] leading-relaxed text-amber-500/90" data-harness-missing={id}>
                  {id === "hermes" ? (
                    <>
                      {t("settings.agents.harness.hermesNotInstalled")}{" "}
                      <a href={HERMES_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-foreground underline-offset-4 hover:underline">
                        {t("settings.agents.harness.getHermes")}
                        <ExternalLink className="size-3" />
                      </a>
                    </>
                  ) : h.needs ? (
                    rich(t("settings.agents.harness.needsAdapter", { cmd: h.needs }), {
                      code: (c) => <code className="inline-block font-mono text-foreground">{c}</code>,
                    })
                  ) : (
                    t("settings.agents.harness.notInstalled", { harness: h.label })
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {serverless() || (hermes && !hermes.available) ? (
        <p className="text-[12.5px] text-muted-foreground">{t("settings.agents.harness.desktopNote")}</p>
      ) : (
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          {enabledCount > 1 && defaultLabel ? (
            t("settings.agents.harness.multiHint", { harness: defaultLabel })
          ) : (
            rich(t("settings.agents.harness.localAccessHint"), {
              code: (c) => <code className="font-mono text-foreground/85">{c}</code>,
            })
          )}
        </p>
      )}

      <div>
        <button
          type="button"
          className="text-[12.5px] text-muted-foreground underline-offset-4 outline-ring hover:text-foreground hover:underline focus-visible:outline-2"
          aria-expanded={customOpen}
          onClick={() => setCustomOpen((o) => !o)}
        >
          {t("settings.agents.harness.customToggle")}
        </button>
        <SmoothFold open={customOpen} unmountWhenClosed>
          <div className="flex flex-col gap-2.5 pt-2">
            <Field label={t("settings.agents.harness.customCommandLabel")} hint={t("settings.agents.harness.customCommandHint")}>
              <Input
                aria-label={t("settings.agents.harness.commandAria")}
                value={line}
                placeholder="my-agent --acp"
                spellCheck={false}
                className="phone:h-10 h-9 font-mono text-[13px]"
                onChange={(e) => setLine(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === "Enter" && commitCustom()}
                data-agent-command
              />
            </Field>
            <Field label={t("settings.agents.harness.cwdLabel")} hint={t("settings.agents.harness.cwdHint")}>
              <Input
                aria-label={t("settings.agents.harness.cwdLabel")}
                value={cwd}
                placeholder="~/Projects/my-project"
                spellCheck={false}
                className="phone:h-10 h-9 font-mono text-[13px]"
                onChange={(e) => setCwd(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === "Enter" && commitCustom()}
                data-agent-cwd
              />
            </Field>
            <Field label={t("settings.agents.harness.envLabel")} hint={t("settings.agents.harness.envHint")}>
              <Input
                aria-label={t("settings.agents.harness.envLabel")}
                value={env}
                placeholder={t("settings.agents.harness.envPlaceholder")}
                spellCheck={false}
                className="phone:h-10 h-9 font-mono text-[13px]"
                onChange={(e) => setEnv(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === "Enter" && commitCustom()}
              />
            </Field>
          </div>
        </SmoothFold>
      </div>
    </div>
  );
}

function ModelBrain({
  seg,
  pick,
  models,
  effort,
  onPick,
}: {
  seg: BrainGroupSeg;
  pick: { kind: "model"; model: string | null; effort?: BrainEffort } | null;
  models: Models | null;
  effort: BrainEffort;
  onPick(p: BrainPick): void;
}) {
  const { t } = useI18n();
  const groups = groupsForSeg(seg, models);
  if (!models) return <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  if (!groups.length)
    return (
      <p className="text-[13px] text-muted-foreground" data-provider-missing={seg}>
        <a
          href="#ai-providers"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById("ai-providers")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="text-foreground underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
        >
          {seg === "local"
            ? t("settings.agents.brain.connectLocalBelow")
            : seg === "api"
              ? t("settings.agents.brain.connectApiBelow")
              : t("settings.agents.brain.connectProviderBelow", { provider: "ChatGPT" })}
        </a>
      </p>
    );
  const value = pick?.model ?? (brainGroupOf(models.default) === seg ? models.default : null);
  const firstError = groups.find((g) => g.error)?.error;
  return (
    <div className="grid gap-3 @[30rem]/agent:grid-cols-[minmax(0,1fr)_12rem]">
      <Field label={t("settings.ai.field.model")}>
        <ModelPicker
          models={{ groups, default: null }}
          value={value}
          onPick={(ref) => onPick({ kind: "model", model: ref, effort })}
          placeholder={t("settings.agents.brain.pickModel")}
          side="bottom"
          className="phone:h-10 h-9 w-full max-w-none justify-between rounded-full border border-input px-3.5 text-[13.5px]"
        />
        {firstError && <p className="text-xs text-destructive">{firstError}</p>}
      </Field>
      <Field label={t("settings.agents.effort.label")} hint={!value ? t("settings.agents.effort.pickModelFirst") : undefined}>
        <Select value={effort} disabled={!value} onValueChange={(v) => value && onPick({ kind: "model", model: value, effort: v as BrainEffort })}>
          <SelectTrigger className="phone:h-10 h-9 w-full" aria-label={t("settings.agents.effort.label")} data-agent-effort>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EFFORTS.map((e) => (
              <SelectItem key={e.value} value={e.value}>
                {t(e.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}
