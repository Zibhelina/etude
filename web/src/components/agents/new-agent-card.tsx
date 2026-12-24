import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, Field } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { AgentAvatar } from "@/components/agent-avatar";
import { isNativeApp } from "@/lib/platform";
import { profilesApi, type BrainPick } from "@/lib/agent-profiles";
import { PROFILE_NAME_MAX, PROFILE_PERSONALITY_MAX } from "../../../../src/core/agent-profiles.ts";
import { type BrainGroupSeg, type Hermes, type Models, brainGroupOf, groupsForSeg } from "./brain-model.ts";
import { run } from "./run.ts";
import { BrainEditor } from "./brain-editor.tsx";

/** A new agent, before it exists: name, brain, personality; Create makes it. */
export function NewAgentCard({ models, hermes, remoteConnected, onDone }: { models: Models | null; hermes: Hermes | null; remoteConnected: boolean; onDone(): void }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [personality, setPersonality] = useState("");
  const [tutor, setTutor] = useState(false);
  const [busy, setBusy] = useState(false);
  const firstModel = (seg: BrainGroupSeg) => {
    const groups = groupsForSeg(seg, models);
    if (brainGroupOf(models?.default) === seg && models?.default) return models.default;
    const first = groups.find((g) => g.models.length > 0);
    return first ? first.models[0].ref : null;
  };
  const initial = (): BrainPick => {
    const gpt = firstModel("chatgpt");
    if (gpt) return { kind: "model", model: gpt, effort: "low" };
    const hideDesktopBrains = isNativeApp() && !remoteConnected;
    if (!hideDesktopBrains && hermes?.installed)
      return {
        kind: "hermes",
        profile: hermes.profiles.includes("default") ? "default" : hermes.profiles[0] ?? "default",
      };
    for (const seg of hideDesktopBrains ? (["api"] as const) : (["api", "local"] as const)) {
      const m = firstModel(seg);
      if (m) return { kind: "model", model: m, effort: "low" };
    }
    return { kind: "model", model: null, effort: "low" };
  };
  const [pick, setPick] = useState<BrainPick>(initial);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setPick(initial());
  }, [!!models, !!hermes]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  // The agent this card already made: a retry after its brain failed to save finishes that one.
  const created = useRef<string | null>(null);
  const creating = useRef(false);
  const create = async () => {
    const n = name.trim();
    if (!n) return toast.error(t("settings.validation.nameRequired"));
    if (creating.current) return;
    creating.current = true;
    setBusy(true);
    const ok = await run(async () => {
      if (created.current) {
        await profilesApi.edit(created.current, { name: n, personality: personality.trim(), tutor });
        await profilesApi.setBrain(created.current, pick);
        return;
      }
      const r = await profilesApi.add({
        name: n,
        personality: personality.trim(),
        ...(tutor ? { tutor: true } : {}),
        avatar: null,
        body: null,
        banner: null,
        ...(pick.kind === "model"
          ? {
              brain: {
                kind: "model",
                model: pick.model,
                ...(pick.effort ? { effort: pick.effort } : {}),
              },
            }
          : {}),
      });
      created.current = r.created ?? null;
      if (pick.kind !== "model" && r.created) await profilesApi.setBrain(r.created, pick);
    }, t("settings.agents.readyInAskToast", { name: n }));
    creating.current = false;
    setBusy(false);
    if (ok) onDone();
  };
  const view = { id: "new", name: name || "?", avatar: null };
  return (
    <div data-agent-card="new" className="@container/agent">
      <Card className="flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
          <AgentAvatar profile={view} size={40} />
          <input
            ref={input}
            aria-label={t("settings.agents.newNameLabel")}
            value={name}
            maxLength={PROFILE_NAME_MAX}
            placeholder={t("settings.agents.newNameLabel")}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
              if (e.key === "Escape") onDone();
            }}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-transparent px-1.5 text-[15.5px] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground focus:border-ring"
            data-agent-new-name
          />
        </div>
        <div className="flex flex-col gap-5 border-t border-[var(--et-hairline)] px-4 py-4 sm:px-5">
          <BrainEditor
            name={name}
            pick={pick}
            onPick={(p) => {
              touched.current = true;
              setPick(p);
            }}
            models={models}
            hermes={hermes}
            remoteConnected={remoteConnected}
          />
          <Field
            label={pick.kind === "model" ? t("settings.agents.personality.label") : name.trim() ? t("settings.agents.personality.notesFor", { name: name.trim() }) : t("settings.agents.personality.notesLabel")}
            htmlFor="agent-personality-new"
            hint={pick.kind !== "model" ? t("settings.agents.personality.newLivesInHint", { where: pick.kind === "hermes" ? "Hermes" : t("settings.agents.personality.theAgent") }) : undefined}
          >
            <Textarea
              id="agent-personality-new"
              value={personality}
              maxLength={PROFILE_PERSONALITY_MAX}
              onChange={(e) => setPersonality(e.target.value)}
              placeholder={t("settings.agents.personality.newPlaceholder")}
              className="min-h-20 text-[14px] md:text-[14px]"
            />
          </Field>
          <div className="flex items-start justify-between gap-4 pt-1" data-agent-tutor="new">
            <div className="min-w-0 flex-1">
              <label htmlFor="agent-tutor-new" className="block cursor-pointer text-[13.5px] font-medium text-foreground">
                {t("settings.agents.tutor.label")}
              </label>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t("settings.agents.tutor.description")}</p>
            </div>
            <Switch
              id="agent-tutor-new"
              checked={tutor}
              onCheckedChange={setTutor}
              aria-label={t("settings.agents.tutor.label")}
              className="mt-0.5 shrink-0"
              data-agent-tutor-switch
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--et-hairline)] px-4 py-3 sm:px-5">
          <Button variant="ghost" disabled={busy} onClick={onDone}>
            {t("settings.common.cancel")}
          </Button>
          <Button disabled={busy || !name.trim()} onClick={create} data-agent-create>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t("settings.agents.createButton")}
          </Button>
        </div>
      </Card>
    </div>
  );
}
