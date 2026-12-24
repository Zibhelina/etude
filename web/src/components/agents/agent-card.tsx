import { useMemo, useRef, useState } from "react";
import { ChevronRight, Copy, Ellipsis, Star, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { Card, Field } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { AgentAvatar } from "@/components/agent-avatar";
import { serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { MINIMI_PROFILE_ID, profilesApi, type BrainPick, type ProfileView } from "@/lib/agent-profiles";
import { cn } from "@/lib/utils";
import { ACP_PRESETS } from "../../../../src/core/acp-agents.ts";
import { PROFILE_NAME_MAX, PROFILE_PERSONALITY_MAX } from "../../../../src/core/agent-profiles.ts";
import { type Hermes, type Models, type Seg, brainWords, pickOf, segOf } from "./brain-model.ts";
import { run, useSavedText } from "./run.ts";
import { BrainEditor } from "./brain-editor.tsx";
import { LookEditor } from "./look-editor.tsx";

/** One agent's space: header (picture, name, default, menu), brain, personality, look. */
export function AgentCard({ p, isDefault, models, hermes, remoteConnected }: { p: ProfileView; isDefault: boolean; models: Models | null; hermes: Hermes | null; remoteConnected: boolean }) {
  const { t } = useI18n();
  const minimi = p.id === MINIMI_PROFILE_ID;
  const pick = useMemo(() => pickOf(p), [p]);
  const external = pick.kind !== "model";
  const [lookOpen, setLookOpen] = useState(false);
  // What the brain control shows, which can be ahead of what's saved (a provider or agent still to pick).
  const [shown, setShown] = useState<Seg | null>(null);
  const setBrain = (next: BrainPick) => run(() => profilesApi.setBrain(p.id, next), `${p.name} · ${brainWords(next, models)}`);
  const setupHere = !external || p.available || (serverless() && !remoteConnected) ? undefined : () => void setBrain(pick);

  return (
    <div data-agent-card={p.id} className="@container/agent">
      <Card className="flex flex-col">
        <CardHeader p={p} isDefault={isDefault} minimi={minimi} />
        <div className="flex flex-col gap-5 border-t border-[var(--et-hairline)] px-4 py-4 sm:px-5">
          <BrainEditor profile={p} name={p.name} pick={pick} onPick={setBrain} onSeg={setShown} models={models} hermes={hermes} remoteConnected={remoteConnected} unavailable={external && !p.available ? { setupHere } : undefined} />
          <PersonalityField p={p} seg={shown ?? segOf(pick, models, isNativeApp() && !remoteConnected)} pick={pick} />
          <TutorField p={p} />
        </div>
        <div className="border-t border-[var(--et-hairline)]">
          <button
            type="button"
            aria-expanded={lookOpen}
            onClick={() => setLookOpen((o) => !o)}
            className="flex w-full items-center gap-2 rounded-b-[16px] px-4 py-3 text-left text-[13.5px] outline-ring transition-colors hover:bg-accent/40 focus-visible:outline-2 sm:px-5"
            data-agent-look-toggle
          >
            <span className="font-medium text-foreground">{t("settings.agents.look.toggleTitle")}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{t("settings.agents.look.toggleSubtitle")}</span>
            <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", lookOpen && "rotate-90")} />
          </button>
          <SmoothFold open={lookOpen} unmountWhenClosed>
            <LookEditor p={p} />
          </SmoothFold>
        </div>
      </Card>
    </div>
  );
}

function CardHeader({ p, isDefault, minimi }: { p: ProfileView; isDefault: boolean; minimi: boolean }) {
  const { t } = useI18n();
  const { text: name, setText: setName, submitted } = useSavedText(p.name);
  const input = useRef<HTMLInputElement>(null);
  const commit = () => {
    const n = name.trim();
    if (!n) return setName(p.name);
    if (n === p.name) return;
    submitted();
    void run(() => profilesApi.edit(p.id, { name: n }), t("settings.agents.renamedToast"));
  };
  return (
    <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
      <AgentAvatar profile={p} size={40} className={cn(!p.available && "opacity-60")} />
      <input
        ref={input}
        aria-label={t("settings.agents.nameAria", { name: p.name })}
        value={name}
        maxLength={PROFILE_NAME_MAX}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") input.current?.blur();
          if (e.key === "Escape") {
            setName(p.name);
            requestAnimationFrame(() => input.current?.blur());
          }
        }}
        className="h-8 min-w-[5rem] flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-[15.5px] font-semibold text-foreground outline-none transition-colors hover:border-border focus:border-ring"
        data-agent-name
      />
      {isDefault ? (
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground" data-agent-default>
          {t("settings.agents.defaultBadge")}
        </span>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="hidden h-8 shrink-0 gap-1.5 px-2 text-[13px] text-muted-foreground hover:text-foreground @[26rem]/agent:inline-flex"
          onClick={() => void run(() => profilesApi.setDefault(p.id), t("settings.agents.defaultSetToast", { name: p.name }))}
          data-agent-make-default
        >
          <Star className="size-3.5" />
          {t("settings.agents.makeDefault")}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label={t("settings.agents.moreAria", { name: p.name })} data-agent-menu>
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {!isDefault && (
            <DropdownMenuItem onSelect={() => void run(() => profilesApi.setDefault(p.id), t("settings.agents.defaultSetToast", { name: p.name }))}>
              <Star />
              {t("settings.agents.makeDefault")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => void run(() => profilesApi.duplicate(p.id), t("settings.common.copied"))}>
            <Copy />
            {t("settings.agents.duplicate")}
          </DropdownMenuItem>
          {!minimi && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => void run(() => profilesApi.remove(p.id), t("settings.agents.removedToast", { name: p.name }))}>
                <Trash2 />
                {t("settings.common.delete")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Personality for a model brain; for a harness, notes added in Etude. Follows the brain shown on the card. */
function PersonalityField({ p, seg, pick }: { p: ProfileView; seg: Seg; pick: BrainPick }) {
  const { t } = useI18n();
  const { text, setText, submitted } = useSavedText(p.personality);
  const external = seg === "harness";
  const where =
    !external
      ? null
      : (p.brain.kind === "external" && (p.brain.harnesses?.length ?? 0) > 1)
      ? t("settings.agents.personality.itsHarness")
      : pick.kind === "hermes"
      ? "Hermes"
      : pick.kind === "agent"
      ? (ACP_PRESETS.find((x) => x.id === pick.preset)?.label ?? null)
      : null;
  return (
    <Field
      label={external ? t("settings.agents.personality.notesFor", { name: p.name }) : t("settings.agents.personality.label")}
      htmlFor={`agent-personality-${p.id}`}
      hint={
        external
          ? where
            ? t("settings.agents.personality.livesInHint", { name: p.name, where })
            : t("settings.agents.personality.notesHint")
          : !text.trim()
          ? p.id === MINIMI_PROFILE_ID
            ? t("settings.agents.personality.emptyMinimiHint")
            : t("settings.agents.personality.emptyDefaultHint")
          : undefined
      }
    >
      <Textarea
        id={`agent-personality-${p.id}`}
        value={text}
        maxLength={PROFILE_PERSONALITY_MAX}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text.trim() === p.personality.trim()) return;
          submitted();
          void run(() => profilesApi.edit(p.id, { personality: text.trim() }), t("settings.common.saved"));
        }}
        placeholder={external ? t("settings.agents.personality.notesPlaceholder") : t("settings.agents.personality.placeholder")}
        className="min-h-20 text-[14px] md:text-[14px]"
      />
    </Field>
  );
}

/** Optional toggle enabling Etude's built-in tutoring skill and visual-first Etudim guidance on this profile. */
function TutorField({ p }: { p: ProfileView }) {
  const { t } = useI18n();
  const checked = !!p.tutor;
  return (
    <div className="flex items-start justify-between gap-4 pt-1" data-agent-tutor={p.id}>
      <div className="min-w-0 flex-1">
        <label htmlFor={`agent-tutor-${p.id}`} className="block cursor-pointer text-[13.5px] font-medium text-foreground">
          {t("settings.agents.tutor.label")}
        </label>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t("settings.agents.tutor.description")}</p>
      </div>
      <Switch
        id={`agent-tutor-${p.id}`}
        checked={checked}
        onCheckedChange={(next) =>
          void run(
            () => profilesApi.edit(p.id, { tutor: next }),
            next ? t("settings.agents.tutor.enabledToast") : t("settings.agents.tutor.disabledToast"),
          )
        }
        aria-label={t("settings.agents.tutor.label")}
        className="mt-0.5 shrink-0"
        data-agent-tutor-switch
      />
    </div>
  );
}
