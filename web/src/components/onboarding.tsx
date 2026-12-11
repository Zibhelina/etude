import { fmtFixed, fmtList, t as tr, useI18n } from "@/lib/i18n";
// First-run setup: comfort level, AI grading, Sync, your picture and name, then something to study. Every step can
// be skipped, and everything chosen here is in Settings afterwards. The comfort level only changes what this flow
// offers; it doesn't hide anything elsewhere in the app.
//
// Layout and motion ("E · Open", Design Lab round 25): the question sits on the page in one 520 px column, the main
// button stays in one spot at the bottom, and each step morphs into the next (onboarding-ui.tsx).
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronLeft,
  CircleCheck,
  CircleHelp,
  Coffee,
  Download,
  FileInput,
  Folder,
  Key,
  Loader2,
  MessageCircle,
  NotebookText,
  Server,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Star,
  Terminal,
  Ticket,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { Logo, Wordmark } from "@/components/logo";
import { Input } from "@/components/ui/input";
import { CopyValue, rich } from "@/components/settings-ui";
import { useChatGptSignIn } from "@/components/settings-chatgpt";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { ChooseFolder } from "@/components/settings-sync";
import { aiProviderName, aiProvidersOf, presetAi, type AiSettings, type OnboardingLevel, type PresetId, type SettingsResponse, type TestResult } from "@/components/settings-model";
import { asksAiConsent, useAiConsent, whatIsSent } from "@/components/ai-consent";
import { useImportPicker } from "@/pages/decks";
import { announceDataChange } from "@/components/agent-panel";
import { api, ApiError } from "@/lib/api";
import { account, openOutside } from "@/lib/account";
import { jsonFetch } from "@/lib/http";
import { chatGptSignInHere, inNativeShell, saveApiKey, serverless } from "@/lib/native";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { usePhone } from "@/lib/phone";
import { appPath, navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import type { PresenceProps } from "@/lib/motion-presence";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { AvatarStep } from "@/components/avatar-studio";
import { AvatarPic } from "@/components/avatar";
import { avatarLabel, useAvatar, useMyName } from "@/lib/avatar";
import { useFunMode } from "@/lib/fun";
import { track, trackEvent } from "@/lib/telemetry";
import { BackCtx, FootSlot, Foot, Ghost, MorphCtx, Note, Option, Options, Primary, Problem, Steps, Title, fieldClass, useMorph } from "@/components/onboarding-ui";
import { AgendaIcon, AgentsIcon, ArchiveIcon, BrowseIcon, HomeIcon, LibraryIcon, MarketIcon, NotesIcon, StatsIcon, StudyIcon, TypesIcon } from "@/components/nav-icons";
import { SIDEBAR_ITEMS, SIDEBAR_ITEM_BY_ROUTE, WORKSPACE_PRESETS, WORKSPACE_PRESETS_BY_ID, applyWorkspacePreset, getWorkspaceHome, getWorkspaceMode, type SidebarRoute, type WorkspacePresetId } from "@/lib/sidebar-prefs";
import cheer from "@/assets/library/minimi-cheer.webp";
import { holidayArt } from "@/lib/holiday";

/** Settings → About → Run setup again. */
export const ONBOARDING_EVENT = "etude:onboarding";

type Step = "welcome" | "audience" | "avatar" | "level" | "ai" | "accounts" | "setup" | "sync" | "done" | "community";
type Account = "etude" | "chatgpt" | "openrouter" | "openai" | "local" | "none";
type SyncChoice = "cloud" | "folder" | "server" | "device";
type AiOutcome = { preset: PresetId | null; tested: boolean } | "off" | "later";
type SyncOutcome = { choice: SyncChoice; next: string | null } | "skipped";

const AUDIENCE_ICON: Record<WorkspacePresetId, React.ComponentType<{ className?: string }>> = {
  study: LibraryIcon,
  agents: AgentsIcon,
  calendar: AgendaIcon,
  flashcards: StudyIcon,
  notes: NotesIcon,
};

const PREVIEW_ROUTE_ICON: Record<SidebarRoute, React.ComponentType<{ className?: string }>> = {
  "/start": HomeIcon,
  "/": LibraryIcon,
  "/notes": NotesIcon,
  "/agents": AgentsIcon,
  "/browse": BrowseIcon,
  "/stats": StatsIcon,
  "/agenda": AgendaIcon,
  "/archive": ArchiveIcon,
  "/types": TypesIcon,
  "/market": MarketIcon,
};

const hasLevelStep = (a: WorkspacePresetId) => a === "study" || a === "flashcards";
const hasAiStep = (a: WorkspacePresetId) => a === "study" || a === "flashcards" || a === "agents";
const nextAfterAudience = (a: WorkspacePresetId): Step => (hasLevelStep(a) ? "level" : hasAiStep(a) ? "ai" : "sync");

const DEFAULT_SYNC_SERVER = "https://sync.etude.study";
const OPENROUTER_KEYS = "https://openrouter.ai/keys";
const OPENAI_KEYS = "https://platform.openai.com/api-keys";
const DISCORD_INVITE = "https://discord.gg/zJzT8MQVc";

const LEVELS: { id: OnboardingLevel; icon: typeof Coffee; title: string; hint: string }[] = [
  { id: "simple", icon: Coffee, title: "settings.onboarding.level.simple.title", hint: "settings.onboarding.level.simple.hint" },
  { id: "standard", icon: SlidersHorizontal, title: "settings.onboarding.level.standard.title", hint: "settings.onboarding.level.standard.hint" },
  { id: "tinker", icon: Terminal, title: "settings.onboarding.level.tinker.title", hint: "settings.onboarding.level.tinker.hint" },
];
const levelTitle = (l: OnboardingLevel) => tr(LEVELS.find((x) => x.id === l)!.title);

const PRESET_LABEL: Record<PresetId, string> = {
  etude: "Etude AI",
  chatgpt: "ChatGPT",
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Google Gemini",
  local: "Local server",
};
const KEY_ENV: Record<"openrouter" | "openai", string> = { openrouter: "OPENROUTER_API_KEY", openai: "OPENAI_API_KEY" };

/** The one path the ticked boxes lead to: Etude AI, ChatGPT, OpenRouter, OpenAI, then a local server. */
function pickPath(ticked: Set<Account>): Account {
  for (const a of ["etude", "chatgpt", "openrouter", "openai", "local"] as const) if (ticked.has(a)) return a;
  return "none";
}

async function postJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const { res, data } = await jsonFetch<any>("POST", path, body);
  if (!res.ok) {
    const message = typeof data?.error === "string" ? data.error : data?.error?.message ?? (res.statusText || tr("settings.onboarding.requestFailed", { status: res.status }));
    const rawCode = data?.code ?? data?.error?.code;
    throw new ApiError(message, res.status, typeof rawCode === "string" ? rawCode : undefined);
  }
  return data as T;
}

const fmtSec = (ms: number) => `${fmtFixed(ms / 1000, 1)} s`;
const reducedMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE_OUT = "cubic-bezier(.2,.8,.2,1)";

/** What the column looked like right before a change, for the morph. */
type Snap = { clone: HTMLElement; h: number; top: number; left: number; w: number; back: boolean };

export function Onboarding({ onFinish, initialHref, presenceProps }: { onFinish(): void; initialHref?: string; presenceProps?: PresenceProps }) {
  useI18n();
  // Opened through a link to somewhere in particular (a Market entry, a deck): setup ends there, not on workspace home.
  const [link] = useState(() => {
    const at = initialHref ?? appPath() + location.search + location.hash;
    return at === "/" || at === "/notes" || at === "/agents" || at === "/agenda" ? null : at;
  });
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [history, setHistory] = useState<Step[]>(["welcome"]);
  const step = history[history.length - 1];
  const [audience, setAudience] = useState<WorkspacePresetId>(() => {
    const cur = getWorkspaceMode();
    return cur === "custom" ? "study" : cur;
  });
  const [pickedAudience, setPickedAudience] = useState(false);
  const [level, setLevel] = useState<OnboardingLevel>("standard");
  const [wantsAi, setWantsAi] = useState<boolean | null>(true);
  const [ticked, setTicked] = useState<Set<Account>>(new Set());
  const [ai, setAi] = useState<AiOutcome | null>(null);
  const [sync, setSync] = useState<SyncOutcome | null>(null);
  /** Came in through "Sign in to Sync": only the Sync step. */
  const [syncOnly, setSyncOnly] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const col = useRef<HTMLDivElement>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const backHandler = useRef<(() => boolean) | null>(null);

  useEffect(() => {
    api.settings().then((s: SettingsResponse) => {
      setSettings(s);
      if (s.onboarding?.level) setLevel(s.onboarding.level);
    }).catch(() => {});
  }, []);

  // ---- the morph between steps
  const pending = useRef<Snap | null>(null);
  const [, setTick] = useState(0);
  const morph = useCallback((back = false) => {
    const c = col.current;
    if (!c || reducedMotion()) return;
    const clone = c.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("[id]").forEach((e) => e.removeAttribute("id"));
    clone.removeAttribute("data-ob-col");
    clone.setAttribute("aria-hidden", "true");
    clone.setAttribute("inert", "");
    clone.setAttribute("data-ob-old", "");
    pending.current = { clone, h: c.offsetHeight, top: c.offsetTop - (stage.current?.scrollTop ?? 0), left: c.offsetLeft, w: c.offsetWidth, back };
    setTick((t) => t + 1);
  }, []);

  useLayoutEffect(() => {
    const p = pending.current;
    const c = col.current;
    const s = stage.current;
    if (!p || !c || !s) return;
    pending.current = null;
    s.scrollTop = 0;
    // The old content fades where it was, over the new one, and is gone before the new one shows.
    const old = p.clone;
    Object.assign(old.style, { position: "absolute", top: `${p.top}px`, left: `${p.left}px`, width: `${p.w}px`, margin: "0", pointerEvents: "none", zIndex: "6" });
    s.append(old);
    const fades = Array.from(old.children).map((el) => el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${p.back ? 6 : -6}px)` }], { duration: 110, easing: "ease-in", fill: "forwards" }));
    Promise.all(fades.map((a) => a.finished)).then(() => old.remove(), () => old.remove());
    // The column eases from the old height to the new one, and the new lines rise one after the other.
    const nh = c.offsetHeight;
    if (Math.abs(nh - p.h) > 1) {
      c.style.overflow = "clip";
      c.animate([{ height: `${p.h}px` }, { height: `${nh}px` }], { duration: 420, easing: EASE_OUT }).finished.then(
        () => (c.style.overflow = ""),
        () => (c.style.overflow = ""),
      );
    }
    Array.from(c.children).forEach((el, i) =>
      el.animate([{ opacity: 0, transform: `translateY(${p.back ? -8 : 8}px)` }, { opacity: 1, transform: "none" }], { duration: 300, delay: 100 + Math.min(i, 10) * 28, easing: EASE_OUT, fill: "backwards" }),
    );
  });

  // The steps this run goes through, tailored to the chosen workspace audience, for the progress bar.
  const steps: Step[] = syncOnly
    ? ["sync"]
    : !hasAiStep(audience)
      ? ["audience", "sync", "avatar"]
      : hasLevelStep(audience)
        ? wantsAi === false
          ? ["audience", "level", "ai", "sync", "avatar"]
          : ["audience", "level", "ai", "accounts", "setup", "sync", "avatar"]
        : wantsAi === false
          ? ["audience", "ai", "sync", "avatar"]
          : ["audience", "ai", "accounts", "setup", "sync", "avatar"];
  const at = steps.indexOf(step);

  const go = (s: Step) => {
    morph(false);
    setHistory((h) => [...h, s]);
    trackEvent("onboarding.step", { screen: "onboarding", props: { step: s } });
  };
  const back = () => {
    if (backHandler.current?.()) return;
    if (history.length <= 1) return;
    morph(true);
    setHistory((h) => {
      const next = h.length > 1 ? h.slice(0, -1) : h;
      if (next[next.length - 1] === "welcome") setSyncOnly(false);
      return next;
    });
  };
  // The last step's "Help improve Etude" box: on unless unticked.
  const [shareUsage, setShareUsage] = useState(true);

  const finish = async (then?: () => void) => {
    if (!syncOnly && pickedAudience) {
      applyWorkspacePreset(audience);
    }
    try {
      const last = history[history.length - 1];
      const done = last === "done" || last === "community";
      await api.saveSettings({ onboarding: { done: true, level }, ...(done ? { privacy: { usageStats: shareUsage } } : {}) });
      track(done ? "onboarding.finish" : "onboarding.skip");
      trackEvent(done ? "onboarding.finish" : "onboarding.skip", { screen: "onboarding", props: { share_usage: shareUsage, audience } });
    } catch (e) {
      toast.error(tr("settings.onboarding.saveSetupFailed"), { description: (e as Error).message });
    }
    onFinish();
    then?.();
  };

  const afterAi = (outcome: AiOutcome) => {
    setAi(outcome);
    go("sync");
  };

  const afterSync = (outcome: SyncOutcome) => {
    setSync(outcome);
    // Came to sign in: the rest of Sync (sign-in code, starting it) is in Settings.
    if (syncOnly && outcome !== "skipped" && outcome.next) return void finish(() => navigate("/settings#sync"));
    // The face comes last, right before Done.
    go(syncOnly ? "done" : "avatar");
  };

  const skip = () => {
    if (step === "audience") {
      setPickedAudience(true);
      go(nextAfterAudience(audience));
    } else if (step === "avatar") go("done");
    else if (step === "level") go("ai");
    else if (step === "ai") {
      setWantsAi(false);
      afterAi("off");
    } else if (step === "accounts") afterAi("later");
    else if (step === "setup") afterAi(ai && ai !== "off" && ai !== "later" && ai.tested ? ai : "later");
    else if (step === "sync") afterSync("skipped");
  };

  // Keys: Enter presses the main button, 1–5 pick an answer, Escape goes back.
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (presenceProps?.["data-closing"] !== undefined) return;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (document.querySelector("[role=dialog]") || t?.closest?.("[role=dialog]")) return;
    const field = !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    if (e.key === "Enter" && !e.shiftKey) {
      if (t?.tagName === "TEXTAREA" || t?.closest?.("a, header, [data-ob-foot]")) return;
      if (field && t?.closest?.("form")) return; // the form submits itself
      if (t?.tagName === "BUTTON" && !t.closest("[data-ob-tile]") && !t.hasAttribute("data-ob-opt") && !field) return;
      const b = document.querySelector<HTMLButtonElement>("[data-ob-foot] [data-ob-primary]");
      if (b && !b.disabled) {
        e.preventDefault();
        b.click();
      }
      return;
    }
    if (field) return;
    if (/^[1-5]$/.test(e.key)) {
      const opts = col.current?.querySelectorAll<HTMLButtonElement>("[data-ob-opt]:not(:disabled)");
      const b = opts?.[+e.key - 1];
      if (b) (e.preventDefault(), b.click(), b.focus());
    } else if (e.key === "Escape" && step !== "welcome" && step !== "done" && step !== "community") {
      e.preventDefault();
      back();
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const fun = useFunMode();
  const phone = usePhone();

  return (
    <MorphCtx.Provider value={morph}>
      <BackCtx.Provider value={backHandler}>
        <FootSlot.Provider value={foot}>
          <div className="ob et-modal-box fixed inset-0 z-40 flex flex-col bg-background text-foreground" data-onboarding={step} {...presenceProps}>
            <header className="mx-auto flex h-[calc(58px+env(safe-area-inset-top))] w-full max-w-[604px] shrink-0 items-center gap-3.5 px-3.5 pt-[env(safe-area-inset-top)] md:h-16 md:px-5">
              <div className="flex w-16 shrink-0">
                {step !== "welcome" && step !== "done" && (
                  <button onClick={back} aria-label={tr("settings.onboarding.back_76900f")} className="-ml-1.5 grid size-[38px] place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground">
                    <ChevronLeft className="size-[18px]" />
                  </button>
                )}
              </div>
              {step === "welcome" ? (
                <div className="flex-1" />
              ) : (
                <div className="ob-bar flex-1" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={step === "done" || step === "community" ? steps.length : at} aria-label={step === "done" || step === "community" ? tr("settings.onboarding.done_11a676") : tr("settings.onboarding.stepProgress", { current: at + 1, total: steps.length })}>
                  <i style={{ width: `${(step === "done" || step === "community" ? 1 : Math.max(0, at) / steps.length) * 100}%` }} />
                </div>
              )}
              <div className="flex w-16 shrink-0 justify-end">
                {step !== "done" && step !== "community" && (
                  <button onClick={step === "welcome" ? () => void finish() : skip} className="-mr-2 h-9 rounded-full px-2.5 text-[13.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground" data-ob-skip>
                    {step === "setup" || step === "accounts" ? tr("settings.onboarding.later_73b6e4") : tr("settings.onboarding.skip_28d035")}
                  </button>
                )}
              </div>
            </header>
            <div ref={stage} className="ob-stage relative flex min-h-0 flex-1 flex-col items-center overflow-x-hidden overflow-y-auto px-4 pt-3.5 pb-10 md:px-5 md:pt-6">
              <div
                ref={col}
                data-ob-col
                className={cn(
                  "relative flex w-full flex-col px-0.5 my-auto md:mb-auto md:px-1",
                  step === "audience" && !phone ? "max-w-[820px] md:mt-[4.5vh]" : "max-w-[520px] md:mt-[6vh]",
                  (step === "welcome" || step === "community") && "items-center text-center",
                )}
              >
                {step === "welcome" && (
                  <Welcome
                    fun={fun}
                    onStart={() => go("audience")}
                    onSignIn={() => {
                      setSyncOnly(true);
                      go("sync");
                    }}
                  />
                )}
                {step === "audience" && (
                  <AudienceStep
                    audience={audience}
                    onChange={setAudience}
                    onNext={() => {
                      setPickedAudience(true);
                      go(nextAfterAudience(audience));
                    }}
                  />
                )}
                {step === "avatar" && <AvatarStep onNext={() => go("done")} />}
                {step === "level" && <LevelStep level={level} onChange={setLevel} onNext={() => go("ai")} />}
                {step === "ai" && (
                  <AiStep
                    value={wantsAi}
                    forAgents={audience === "agents"}
                    onChange={setWantsAi}
                    onNext={() => {
                      if (wantsAi) go("accounts");
                      else afterAi("off");
                    }}
                  />
                )}
                {step === "accounts" && <AccountsStep level={level} forAgents={audience === "agents"} ticked={ticked} onChange={setTicked} onNext={() => go("setup")} />}
                {step === "setup" && settings && <SetupStep path={pickPath(ticked)} level={level} settings={settings} onSettings={setSettings} onDone={afterAi} />}
                {step === "setup" && !settings && <Loading />}
                {step === "sync" && <SyncStep level={level} studyCopy={syncOnly || hasLevelStep(audience)} onDone={afterSync} />}
                {step === "done" && <DoneStep audience={audience} syncOnly={syncOnly} level={level} ai={ai} sync={sync} profile={!syncOnly} onNext={!syncOnly && canShowPurchases() ? () => go("community") : undefined} onFinish={finish} link={link} shareUsage={shareUsage} onShareUsage={setShareUsage} />}
                {step === "community" && canShowPurchases() && <CommunityStep audience={audience} syncOnly={syncOnly} link={link} onFinish={finish} />}
              </div>
            </div>
            <footer
              ref={setFoot}
              data-ob-foot
              className="mx-auto flex w-full max-w-[432px] shrink-0 flex-col items-stretch px-4 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+14px)] md:px-4 md:pt-3 md:pb-[22px]"
            />
          </div>
        </FootSlot.Provider>
      </BackCtx.Provider>
    </MorphCtx.Provider>
  );
}

const Loading = () => (
  <div className="flex items-center justify-center py-16 text-muted-foreground">
    <Loader2 className="size-5 animate-spin" />
  </div>
);

// ------------------------------------------------------------------ steps

function Welcome({ fun, onStart, onSignIn }: { fun: boolean; onStart(): void; onSignIn(): void }) {
  return (
    <>
      <Logo className="size-[84px]" />
      <Wordmark className="mt-3 block text-[38px] leading-none" />
      <h1 className="ob-serif mt-5 text-[28px] leading-[1.15] text-balance md:mt-[22px] md:text-[34px]">{tr("settings.onboarding.welcomeHeadlineV2")}</h1>
      <p className="mt-2.5 max-w-[26rem] text-[14px] leading-normal text-pretty text-muted-foreground md:text-[15px]">
        {tr("settings.onboarding.welcomeBodyV2")}
      </p>
      <Foot ghost={<Ghost onClick={onSignIn}>{tr("settings.onboarding.i_already_use_etude_9a73cd")}</Ghost>}>
        <Primary onClick={onStart}>{tr("settings.onboarding.get_started_61e8d4")}</Primary>
      </Foot>
    </>
  );
}

function presetTitle(id: WorkspacePresetId) {
  return tr(`settings.onboarding.audience.preset.${id}.title`);
}
function presetHint(id: WorkspacePresetId, phone: boolean) {
  if (phone && (id === "agents" || id === "flashcards")) return tr(`settings.onboarding.audience.preset.${id}.hintPhone`);
  return tr(`settings.onboarding.audience.preset.${id}.hint`);
}

function AudienceStep({ audience, onChange, onNext }: { audience: WorkspacePresetId; onChange(a: WorkspacePresetId): void; onNext(): void }) {
  const phone = usePhone();
  const active = WORKSPACE_PRESETS_BY_ID[audience];
  const visibleSet = useMemo(() => new Set<SidebarRoute>(active.visible), [active]);
  const labelFor = (route: SidebarRoute) => {
    const meta = SIDEBAR_ITEM_BY_ROUTE[route];
    return meta.labelKey ? tr(meta.labelKey) : meta.label;
  };
  const tabNames = active.visible.map(labelFor);
  const studyItems = SIDEBAR_ITEMS.filter((i) => i.group === "study");
  const makeItems = SIDEBAR_ITEMS.filter((i) => i.group === "make");
  const hasMake = makeItems.some((i) => visibleSet.has(i.route));
  const homeLabel = labelFor(active.home);

  return (
    <>
      <Title
        eyebrow={tr("settings.onboarding.audience.eyebrow")}
        lead={tr(phone ? "settings.onboarding.audience.leadPhone" : "settings.onboarding.audience.leadDesktop")}
      >
        {tr("settings.onboarding.audience.title")}
      </Title>

      <div className={cn("mt-5 gap-5 md:mt-6", phone ? "flex flex-col" : "grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_272px] md:items-stretch")}>
        <div role="radiogroup" aria-label={tr("settings.onboarding.audience.groupAria")} className="flex flex-col gap-2">
          {WORKSPACE_PRESETS.map((preset, idx) => {
            const Icon = AUDIENCE_ICON[preset.id];
            const selected = audience === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={selected}
                data-ob-opt=""
                onClick={() => onChange(preset.id)}
                className={cn(
                  "group flex w-full items-center gap-3 rounded-[15px] border px-3.5 py-3 text-left transition-[background-color,border-color,transform] duration-150 active:scale-[0.99] outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/60",
                  selected
                    ? "border-foreground/45 bg-accent/85 text-foreground"
                    : "border-border bg-card/65 text-foreground hover:border-foreground/22 hover:bg-accent/45",
                )}
              >
                <span
                  className={cn(
                    "grid size-8 shrink-0 place-items-center rounded-[9px] border transition-colors duration-150",
                    selected
                      ? "border-foreground/20 bg-foreground/[0.09] text-foreground"
                      : "border-border/80 bg-foreground/[0.035] text-muted-foreground group-hover:text-foreground",
                  )}
                >
                  <Icon className="size-[17px]" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14.5px] leading-[1.3] font-medium tracking-[-0.01em] text-foreground">
                    {presetTitle(preset.id)}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] leading-[1.38] font-normal text-pretty text-muted-foreground">
                    {presetHint(preset.id, phone)}
                  </span>
                </span>
                <span
                  className={cn(
                    "hidden h-[22px] min-w-[22px] shrink-0 place-items-center rounded-full border px-1 text-[11px] font-medium transition-colors duration-150 md:grid pointer-coarse:hidden",
                    selected
                      ? "border-foreground bg-foreground text-background"
                      : "border-border text-muted-foreground",
                  )}
                >
                  {idx + 1}
                </span>
              </button>
            );
          })}
        </div>

        {/* Live miniature Etude shell preview showing the exact sidebar rows and home screen (desktop & iPad only) */}
        {!phone && (
        <div className="flex flex-col" aria-label={tr("settings.onboarding.audience.previewAria")}>
          <div className="flex min-h-[280px] flex-1 overflow-hidden rounded-[15px] border border-border bg-card md:min-h-0">
            {/* Mini sidebar */}
            <div className="flex w-[144px] shrink-0 flex-col border-r border-border bg-sidebar px-2 py-2.5">
              <div className="mb-2 flex items-center gap-1.5 px-1.5">
                <Logo className="size-3.5 shrink-0 text-foreground" />
                <span className="text-[11.5px] font-medium tracking-[-0.02em] text-foreground/90">etude</span>
              </div>

              <div className="flex min-h-0 flex-1 flex-col">
                <div className="px-1.5 pt-1 pb-1 text-[9px] font-medium tracking-[0.09em] text-muted-foreground uppercase">
                  {tr("shell.nav.group.study")}
                </div>
                {studyItems.map((item) => {
                  const Icon = PREVIEW_ROUTE_ICON[item.route];
                  const shown = visibleSet.has(item.route);
                  const isHome = active.home === item.route;
                  return (
                    <div
                      key={item.route}
                      className={cn(
                        "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                        shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                      )}
                      aria-hidden={!shown || undefined}
                    >
                      <div className="overflow-hidden">
                        <div
                          className={cn(
                            "my-px flex h-[23px] items-center gap-1.5 rounded-[6px] px-1.5 text-[11px] leading-none transition-colors duration-150",
                            isHome ? "bg-sidebar-accent font-medium text-foreground" : "font-normal text-muted-foreground",
                          )}
                        >
                          <Icon className={cn("size-[12px] shrink-0", isHome ? "text-foreground" : "text-muted-foreground")} />
                          <span className="truncate">{labelFor(item.route)}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div
                  className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                    hasMake ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                  )}
                  aria-hidden={!hasMake || undefined}
                >
                  <div className="overflow-hidden">
                    <div className="px-1.5 pt-2.5 pb-1 text-[9px] font-medium tracking-[0.09em] text-muted-foreground uppercase">
                      {tr("shell.nav.group.make")}
                    </div>
                    {makeItems.map((item) => {
                      const Icon = PREVIEW_ROUTE_ICON[item.route];
                      const shown = visibleSet.has(item.route);
                      const isHome = active.home === item.route;
                      return (
                        <div
                          key={item.route}
                          className={cn(
                            "grid transition-[grid-template-rows,opacity] duration-200 ease-out",
                            shown ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                          )}
                          aria-hidden={!shown || undefined}
                        >
                          <div className="overflow-hidden">
                            <div
                              className={cn(
                                "my-px flex h-[23px] items-center gap-1.5 rounded-[6px] px-1.5 text-[11px] leading-none transition-colors duration-150",
                                isHome ? "bg-sidebar-accent font-medium text-foreground" : "font-normal text-muted-foreground",
                              )}
                            >
                              <Icon className={cn("size-[12px] shrink-0", isHome ? "text-foreground" : "text-muted-foreground")} />
                              <span className="truncate">{labelFor(item.route)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-2 flex items-center gap-1.5 border-t border-border/60 px-1 pt-2">
                <span className="size-4 shrink-0 rounded-full bg-foreground/[0.12]" />
                <span className="h-1.5 w-12 rounded-full bg-foreground/[0.12]" />
              </div>
            </div>

            {/* Quiet mini workspace canvas mirroring the landing home screen */}
            <div className="flex min-w-0 flex-1 flex-col bg-background p-2.5">
              <div className="mb-3 flex items-center justify-between gap-1 border-b border-border/60 pb-2">
                <span className="truncate rounded-[5px] bg-foreground/[0.06] px-1.5 py-0.5 text-[9.5px] font-medium text-foreground/80">
                  {homeLabel}
                </span>
                <span className="size-1.5 shrink-0 rounded-full bg-foreground/[0.16]" />
              </div>
              {active.home === "/agents" ? (
                <div className="flex flex-1 flex-col justify-between gap-2">
                  <div className="flex flex-col gap-2 pt-3">
                    <div className="h-2 w-16 rounded-full bg-foreground/[0.11]" />
                    <div className="h-1.5 w-full rounded-full bg-foreground/[0.06]" />
                    <div className="h-1.5 w-4/5 rounded-full bg-foreground/[0.06]" />
                    <div className="mt-2 self-end rounded-[7px] border border-border/70 bg-card px-2 py-1.5">
                      <div className="h-1.5 w-14 rounded-full bg-foreground/[0.10]" />
                    </div>
                  </div>
                  <div className="rounded-[9px] border border-border bg-card p-2">
                    <div className="h-1.5 w-12 rounded-full bg-foreground/[0.09]" />
                    <div className="mt-2 flex justify-end">
                      <span className="size-3 rounded-full bg-foreground/[0.18]" />
                    </div>
                  </div>
                </div>
              ) : active.home === "/agenda" ? (
                <div className="flex flex-1 flex-col gap-2">
                  <div className="grid grid-cols-4 gap-1">
                    {[0, 1, 2, 3].map((d) => (
                      <div key={d} className="h-1.5 rounded-full bg-foreground/[0.09]" />
                    ))}
                  </div>
                  <div className="grid flex-1 grid-cols-4 grid-rows-4 gap-1">
                    {Array.from({ length: 16 }).map((_, cell) => (
                      <div key={cell} className="rounded-[4px] border border-border/60 bg-card/50 p-0.5">
                        {(cell === 2 || cell === 5 || cell === 10) && <div className="h-1.5 w-full rounded-[2px] bg-foreground/[0.18]" />}
                      </div>
                    ))}
                  </div>
                </div>
              ) : active.home === "/notes" ? (
                <div className="flex flex-1 flex-col gap-2 pt-1">
                  <div className="h-2.5 w-20 rounded-full bg-foreground/[0.14]" />
                  <div className="mt-1 h-1.5 w-full rounded-full bg-foreground/[0.07]" />
                  <div className="h-1.5 w-11/12 rounded-full bg-foreground/[0.07]" />
                  <div className="h-1.5 w-3/4 rounded-full bg-foreground/[0.07]" />
                  <div className="mt-2 rounded-[7px] border border-border/70 bg-card/70 p-2">
                    <div className="h-1.5 w-4/5 rounded-full bg-foreground/[0.09]" />
                    <div className="mt-1.5 h-1.5 w-3/5 rounded-full bg-foreground/[0.06]" />
                  </div>
                </div>
              ) : (
                <div className="flex flex-1 flex-col gap-1.5 pt-0.5">
                  {[0.72, 0.54, 0.85].map((w, i) => (
                    <div key={i} className="rounded-[7px] border border-border/70 bg-card/70 px-2 py-2">
                      <div className="h-1.5 rounded-full bg-foreground/[0.12]" style={{ width: `${Math.round(w * 100)}%` }} />
                      <div className="mt-1.5 h-1 w-8 rounded-full bg-foreground/[0.07]" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <p
            data-ob-sidebar-preview
            aria-live="polite"
            className="mt-2 px-0.5 text-[11.5px] leading-[1.4] text-muted-foreground tabular-nums"
          >
            <span className="font-medium text-foreground/80">
              {tr("settings.onboarding.audience.tabsOfTotal", { shown: active.visible.length, total: SIDEBAR_ITEMS.length })}
            </span>
            {" · "}
            {tr("settings.onboarding.audience.startsOn", { home: homeLabel })}
            <span className="sr-only">. {tr("settings.onboarding.audience.visibleItemsSr", { items: tabNames.join(", ") })}</span>
          </p>
        </div>
        )}
      </div>

      <Foot>
        <Primary onClick={onNext}>{tr("settings.onboarding.continue_31fbef")}</Primary>
      </Foot>
    </>
  );
}

function LevelStep({ level, onChange, onNext }: { level: OnboardingLevel; onChange(l: OnboardingLevel): void; onNext(): void }) {
  return (
    <>
      <Title eyebrow={tr("settings.onboarding.setup_7013af")} lead={tr("settings.onboarding.we_ll_show_more_0f9349")}>{tr("settings.onboarding.how_do_you_like_0019b9")}</Title>
      <Options role="radiogroup">
        {LEVELS.map((l) => (
          <Option key={l.id} kind="radio" icon={l.icon} title={tr(l.title)} hint={tr(l.hint)} selected={level === l.id} onClick={() => onChange(l.id)} />
        ))}
      </Options>
      <Foot>
        <Primary onClick={onNext}>{tr("settings.onboarding.continue_31fbef")}</Primary>
      </Foot>
    </>
  );
}

function AiStep({ value, forAgents, onChange, onNext }: { value: boolean | null; forAgents?: boolean; onChange(v: boolean): void; onNext(): void }) {
  const native = isNativeApp();
  return (
    <>
      <Title
        eyebrow={forAgents ? tr("settings.onboarding.agentsAiEyebrow") : tr("settings.onboarding.ai_grading_684241")}
        lead={forAgents ? tr(native ? "settings.onboarding.agentsAiLeadNative" : "settings.onboarding.agentsAiLeadDesktop") : tr("settings.onboarding.it_reads_what_you_f44864")}
      >
        {forAgents ? tr("settings.onboarding.agentsAiTitle") : tr("settings.onboarding.want_ai_to_grade_671d69")}
      </Title>
      <Options role="radiogroup">
        <Option
          kind="radio"
          icon={CircleCheck}
          title={forAgents ? tr("settings.onboarding.agentsAiYesTitle") : tr("settings.onboarding.yes_use_ai_3bf372")}
          hint={forAgents ? tr(native ? "settings.onboarding.agentsAiYesHintNative" : "settings.onboarding.agentsAiYesHintDesktop") : tr("settings.onboarding.grading_and_feedback_on_8e11c1")}
          selected={value === true}
          onClick={() => onChange(true)}
        />
        <Option
          kind="radio"
          icon={NotebookText}
          title={forAgents ? tr("settings.onboarding.agentsAiNoTitle") : tr("settings.onboarding.no_ai_8b86e9")}
          hint={forAgents ? tr("settings.onboarding.agentsAiNoHint") : tr("settings.onboarding.classic_flashcards_you_flip_746b10")}
          selected={value === false}
          onClick={() => onChange(false)}
        />
      </Options>
      {!forAgents && (
        <Note>
          {rich(tr("settings.onboarding.aiEitherWay"))}
        </Note>
      )}
      {value === true && asksAiConsent() && (
        <Note className="mt-2.5">
          {rich(tr("settings.onboarding.aiWhatItSees", { what: whatIsSent() }))}
        </Note>
      )}
      <Foot>
        <Primary onClick={onNext} disabled={value === null}>{tr("settings.onboarding.continue_31fbef")}</Primary>
      </Foot>
    </>
  );
}

/** The iPhone app: what the Agree button on a connect screen agrees to, or that it was. */
function AgreeNote({ ids, agreed }: { ids: string[]; agreed: boolean }) {
  const who = fmtList(ids.map(aiProviderName));
  const hosted = ids.includes("etude-cloud");
  return (
    <Note className="mt-2.5">
      {agreed ? (
        tr("settings.onboarding.aiConsentAgreed", { what: whatIsSent(), who })
      ) : (
        rich(tr(hosted ? "settings.onboarding.aiConsentHosted" : "settings.onboarding.aiConsentDirect", { what: whatIsSent(), who }))
      )}
    </Note>
  );
}

function AccountsStep({ level, forAgents, ticked, onChange, onNext }: { level: OnboardingLevel; forAgents?: boolean; ticked: Set<Account>; onChange(s: Set<Account>): void; onNext(): void }) {
  const toggle = (a: Account) => {
    const next = new Set(ticked);
    if (a === "none") {
      onChange(next.has("none") ? new Set() : new Set(["none"]));
      return;
    }
    next.delete("none");
    if (next.has(a)) next.delete(a);
    else next.add(a);
    onChange(next);
  };
  const purchases = canShowPurchases();
  const rows: { id: Account; icon: typeof Key; title: string; badge?: string; hint: string; featured?: boolean }[] = [
    { id: "etude", icon: Sparkles, title: tr("settings.onboarding.account.etudeTitle"), badge: tr("settings.onboarding.recommended"), hint: tr("settings.onboarding.account.etudeHint"), featured: true },
    // ChatGPT sign-in needs a 127.0.0.1 listener: the desktop server's, or the phone app's own.
    ...(!chatGptSignInHere() ? [] : [{ id: "chatgpt" as const, icon: MessageCircle, title: "ChatGPT Plus or Pro", hint: tr("settings.onboarding.account.chatgptHint") }]),
    { id: "openrouter", icon: ArrowLeftRight, title: "OpenRouter", hint: tr(purchases ? "settings.onboarding.account.openrouterHint" : "settings.onboarding.account.openrouterHintNative") },
    { id: "openai", icon: Key, title: tr("settings.onboarding.account.openaiTitle"), hint: tr(purchases ? "settings.onboarding.account.openaiHint" : "settings.onboarding.account.openaiHintNative") },
    ...(!isNativeApp() && (level === "tinker" || forAgents) ? [{ id: "local" as const, icon: Server, title: tr("settings.onboarding.account.localTitle"), hint: tr("settings.onboarding.account.localHint") }] : []),
    { id: "none", icon: CircleHelp, title: tr("settings.onboarding.account.noneTitle"), hint: tr("settings.onboarding.account.noneHint") },
  ];
  return (
    <>
      <Title eyebrow={forAgents ? tr("settings.onboarding.agentsAiEyebrow") : tr("settings.onboarding.ai_grading_684241")} lead={tr("settings.onboarding.pick_all_that_apply_6a12cb")}>{tr("settings.onboarding.do_you_have_any_d05636")}</Title>
      <Options>
        {rows.map((r) => (
          <Option key={r.id} kind="check" icon={r.icon} title={r.title} badge={r.badge} hint={r.hint} featured={r.featured} selected={ticked.has(r.id)} onClick={() => toggle(r.id)} />
        ))}
      </Options>
      <Foot>
        <Primary onClick={onNext} disabled={ticked.size === 0}>{tr("settings.onboarding.continue_31fbef")}</Primary>
      </Foot>
    </>
  );
}

function SetupStep({ path, level, settings, onSettings, onDone }: {
  path: Account;
  level: OnboardingLevel;
  settings: SettingsResponse;
  onSettings(s: SettingsResponse): void;
  onDone(outcome: AiOutcome): void;
}) {
  const morph = useMorph();
  const purchases = canShowPurchases();
  const [guided, setGuided] = useState(path === "none" && (!purchases || level === "simple"));
  // Applies a preset with the existing presetAi(), the same as Settings → AI grading → Quick setup.
  const apply = async (id: PresetId, patch?: (ai: AiSettings) => AiSettings) => {
    const defaults = settings.defaults?.ai;
    if (!defaults) throw new Error(tr("settings.onboarding.noDefaults"));
    let next = presetAi(id, defaults, settings.ai);
    if (patch) next = patch(next);
    await api.saveSettings({ ai: next });
    const s = (await api.settings()) as SettingsResponse;
    onSettings(s);
  };
  // Who a preset sends answers to, for the person's OK before the first one goes.
  const providersOf = (id: PresetId) => (settings.defaults?.ai ? aiProvidersOf(presetAi(id, settings.defaults.ai, settings.ai)) : []);
  if (path === "etude") return <EtudeAiSetup apply={apply} providers={providersOf("etude")} onDone={onDone} />;
  if (path === "chatgpt") return <ChatGptSetup apply={apply} onDone={onDone} />;
  if (path === "local" && !isNativeApp()) return <LocalSetup apply={apply} onDone={onDone} />;
  if (guided) {
    if (purchases) {
      return (
        <GuidedOpenRouter
          onOpened={() => {
            morph();
            setGuided(false);
          }}
          onSkip={() => onDone("off")}
        />
      );
    }
    return (
      <NativeNoAccountSetup
        apply={apply}
        onPasteKey={() => {
          morph();
          setGuided(false);
        }}
        onDone={onDone}
      />
    );
  }
  const keyProvider = path === "openai" ? "openai" : "openrouter";
  return <KeySetup provider={keyProvider} providersOf={providersOf} newcomer={path === "none"} apply={apply} onDone={onDone} />;
}

type Apply = (id: PresetId, patch?: (ai: AiSettings) => AiSettings) => Promise<void>;

/** Runs the Settings test (a sample answer graded with the saved settings) and reads the verdict. */
async function runTest(): Promise<{ ok: true; ms: number } | { ok: false; error: string }> {
  try {
    const r = (await api.testAi()) as TestResult;
    if (r.verdict) return { ok: true, ms: r.verdict.ms };
    return { ok: false, error: r.verdictError ?? r.feedbackError ?? tr("settings.onboarding.testNoVerdict") };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

function Verdict({ result }: { result: { ok: true; ms: number } | { ok: false; error: string } | null }) {
  if (!result) return null;
  if (result.ok)
    return (
      <p className="mt-3 flex items-center gap-[7px] text-[13.5px] font-medium text-success" data-test-result="ok">
        <CircleCheck className="size-4" />
        {tr("settings.onboarding.testWorked", { duration: fmtSec(result.ms) })}
      </p>
    );
  return <Problem>{result.error}</Problem>;
}

function EtudeAiSetup({ apply, providers, onDone }: { apply: Apply; providers: string[]; onDone(o: AiOutcome): void }) {
  const morph = useMorph();
  const consent = useAiConsent();
  const targetProviders = providers.length > 0 ? providers : ["etude-cloud"];
  const toAgree = consent.asks && (consent.agreed === null || consent.missing(targetProviders).length > 0);
  const [signedInEmail, setSignedInEmail] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [cloud, setCloudRaw] = useState<CloudStage | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof runTest>> | null>(null);
  const setCloud = (s: CloudStage | null, back = false) => {
    morph(back);
    setCloudRaw(s);
  };

  useEffect(() => {
    let alive = true;
    account
      .status()
      .then((st) => {
        if (!alive) return;
        setSignedInEmail(st.signedIn ? st.email ?? "" : null);
      })
      .catch(() => {
        if (alive) setSignedInEmail(null);
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const activate = async () => {
    setBusy(true);
    setResult(null);
    try {
      await apply("etude");
      const r = await runTest();
      setResult(r);
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const start = () => {
    const go = () => {
      if (signedInEmail !== null) void activate();
      else setCloud("email");
    };
    if (toAgree) void consent.agree(targetProviders).then((ok) => void (ok && go()));
    else go();
  };

  if (cloud) {
    return (
      <CloudSignup
        stage={cloud}
        mode="account"
        onStage={setCloud}
        onDone={async () => {
          setCloud(null);
          const st = await account.status({ fresh: true }).catch(() => null);
          setSignedInEmail(st?.signedIn ? st.email ?? "" : "");
          await activate();
        }}
      />
    );
  }

  return (
    <>
      <Title eyebrow={tr("settings.onboarding.ai_grading_684241")} lead={tr("settings.onboarding.etudeAiLead")}>
        {tr("settings.onboarding.etudeAiTitle")}
      </Title>
      {checking ? (
        <Loading />
      ) : (
        <>
          {signedInEmail !== null && (
            <p className="mt-3 flex items-center gap-1.5 text-[13.5px] text-foreground/90">
              <CircleCheck className="size-4 text-success" />
              {signedInEmail ? tr("settings.onboarding.signedInAs", { email: signedInEmail }) : tr("settings.onboarding.signedIn")}
            </p>
          )}
          <Verdict result={result} />
          {consent.asks && <AgreeNote ids={targetProviders} agreed={!toAgree} />}
          <Foot ghost={!result?.ok ? <Ghost onClick={() => onDone("later")}>{tr("settings.onboarding.skip_for_now_study_6ae9f9")}</Ghost> : undefined}>
            {result?.ok ? (
              <Primary onClick={() => onDone({ preset: "etude", tested: true })}>{tr("settings.onboarding.continue_31fbef")}</Primary>
            ) : (
              <Primary onClick={start} busy={busy}>
                {toAgree ? tr("settings.onboarding.agree_and_test_c97a0e") : result ? tr("settings.onboarding.test_again_022f6c") : tr("settings.onboarding.continue_31fbef")}
              </Primary>
            )}
          </Foot>
        </>
      )}
    </>
  );
}

function ChatGptSetup({ apply, onDone }: { apply: Apply; onDone(o: AiOutcome): void }) {
  const { status, busy, failure, remote, waitingUrl, start: signIn, cancel } = useChatGptSignIn();
  // In the iPhone app the button is the agreement: it records the OK for ChatGPT, then signs in. No dialog here.
  const consent = useAiConsent();
  const toAgree = consent.missing(["chatgpt"]).length > 0 || consent.agreed === null;
  // Elsewhere sign-in starts inside the tap, as before (a browser blocks the window it opens otherwise).
  const start = () => (consent.asks ? void consent.agree(["chatgpt"]).then((ok) => void (ok && signIn())) : void signIn());
  const signInLabel = tr(consent.asks ? "settings.onboarding.agreeContinueChatGpt" : "settings.ai.chatgpt.signInButton");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof runTest>> | null>(null);
  const tested = useRef(false);
  const signedIn = !!status?.signedIn;

  useEffect(() => {
    // Signed in earlier without agreeing (iPhone app): the sample answer waits for "Agree and test".
    if (!signedIn || tested.current || toAgree) return;
    tested.current = true;
    setTesting(true);
    apply("chatgpt")
      .then(runTest)
      .catch((e: Error) => ({ ok: false as const, error: e.message }))
      .then((r) => setResult(r))
      .finally(() => setTesting(false));
  }, [signedIn, apply, toAgree]);

  return (
    <>
      <Title eyebrow={tr("settings.onboarding.ai_grading_684241")} lead={tr("settings.onboarding.a_browser_window_opens_3289fb")}>{tr("settings.onboarding.connect_chatgpt_aa0234")}</Title>
      <Steps items={[rich(tr("settings.onboarding.tapSignIn", { label: signInLabel })), tr("settings.onboarding.approveEtude"), tr("settings.onboarding.testSample")]} />
      {signedIn && status && (
        <p className="mt-3 flex items-center gap-1.5 text-[13.5px] text-foreground/90">
          <CircleCheck className="size-4 text-success" />
          {status.email ? tr("settings.onboarding.signedInAs", { email: status.email }) : tr("settings.onboarding.signedIn")}
          {testing && <span className="text-muted-foreground"> {tr("settings.onboarding.testing_4fcb11")}</span>}
        </p>
      )}
      <Verdict result={result} />
      {remote && (
        <div className="mt-3 flex flex-col gap-3 rounded-xl border border-warning/40 bg-warning/[0.04] px-3.5 py-3">
          <p className="text-[13px] leading-relaxed">{remote.message}</p>
          {remote.cli && <CopyValue label={tr("settings.onboarding.run_on_the_machine_752f55")} value={remote.cli} />}
        </div>
      )}
      {failure && <Problem>{failure}</Problem>}
      {waitingUrl && !signedIn && (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-[13px]">
          {inNativeShell() ? (
            <span className="text-muted-foreground">{tr("settings.onboarding.finish_signing_in_on_c84df6")}</span>
          ) : (
            <a href={waitingUrl} target="_blank" rel="noreferrer" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
              {tr("settings.onboarding.waiting_for_the_browser_48d49f")}
            </a>
          )}
          <button
            type="button"
            onClick={() => void cancel()}
            disabled={busy !== null}
            className="text-foreground/80 underline underline-offset-4 hover:text-foreground disabled:opacity-50"
          >
            {tr("settings.onboarding.cancel_19766e")}
          </button>
        </div>
      )}
      <Note>{tr("settings.onboarding.grading_counts_toward_your_3ae9b9")}</Note>
      {consent.asks && <AgreeNote ids={["chatgpt"]} agreed={!toAgree} />}
      <Foot>
        {signedIn && consent.asks && toAgree ? (
          <Primary onClick={() => void consent.agree(["chatgpt"])}>{tr("settings.onboarding.agree_and_test_c97a0e")}</Primary>
        ) : signedIn ? (
          <Primary onClick={() => onDone({ preset: "chatgpt", tested: !!result?.ok })} busy={testing}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        ) : (
          <Primary onClick={start} busy={busy === "login" || !!waitingUrl}>{signInLabel}</Primary>
        )}
      </Foot>
    </>
  );
}

function KeySetup({ provider: initialProvider, providersOf, newcomer, apply, onDone }: { provider: "openrouter" | "openai"; providersOf(id: PresetId): string[]; newcomer: boolean; apply: Apply; onDone(o: AiOutcome): void }) {
  const purchases = canShowPurchases();
  const [provider, setProvider] = useState<"openrouter" | "openai">(initialProvider);
  const providers = providersOf(provider);
  const consent = useAiConsent();
  const toAgree = consent.asks && (consent.agreed === null || consent.missing(providers).length > 0);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof runTest>> | null>(null);
  const [help, setHelp] = useState(false);
  const env = KEY_ENV[provider];
  const name = provider === "openrouter" ? "OpenRouter" : "OpenAI";
  const prefix = provider === "openrouter" ? "sk-or-" : "sk-";

  const test = async () => {
    const v = key.trim();
    if (!v) return;
    setBusy(true);
    setResult(null);
    try {
      await saveApiKey(env, v);
      await apply(provider);
      const r = await runTest();
      setResult(r);
      if (r.ok) setKey("");
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const paste = async () => {
    try {
      setKey((await navigator.clipboard.readText()).trim());
    } catch {
      toast.error(tr("settings.onboarding.clipboardFailed"), { description: tr("settings.onboarding.clipboardPaste") });
    }
  };

  return (
    <>
      <Title
        eyebrow={tr("settings.onboarding.ai_grading_684241")}
        lead={
          !purchases ? (
            rich(tr("settings.onboarding.existingKeyHelp", { name, prefix }), { code: (c) => <span className="whitespace-nowrap"><span className="font-mono text-foreground">{c}</span>.</span> })
          ) : provider === "openrouter" ? (
            rich(tr("settings.onboarding.openRouterKeyHelp", { prefix }), { code: (c) => <span className="whitespace-nowrap"><span className="font-mono text-foreground">{c}</span>.</span> })
          ) : (
            rich(tr("settings.onboarding.openAiKeyHelp", { prefix }), { code: (c) => <span className="whitespace-nowrap"><span className="font-mono text-foreground">{c}</span>.</span> })
          )
        }
      >
        {tr("settings.onboarding.pasteProviderKey", { name })}
      </Title>
      {newcomer && !purchases && (
        <div role="radiogroup" className="mt-3 flex gap-2">
          {(["openrouter", "openai"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={provider === id}
              onClick={() => {
                setProvider(id);
                setResult(null);
              }}
              className={cn(
                "h-8 rounded-full border px-3 text-[13px] font-medium transition-colors",
                provider === id ? "border-foreground/50 bg-accent text-foreground" : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {id === "openrouter" ? "OpenRouter" : "OpenAI"}
            </button>
          ))}
        </div>
      )}
      {newcomer && purchases && (
        <button type="button" onClick={() => setHelp((h) => !h)} aria-expanded={help} className="mt-2.5 self-start text-[13.5px] font-medium text-primary underline-offset-4 hover:underline">
          {help ? tr("settings.onboarding.hide_the_steps_547411") : tr("settings.onboarding.how_do_i_get_3e8472")}
        </button>
      )}
      {purchases && (
        <SmoothFold open={help} unmountWhenClosed>
          <OpenRouterHowTo />
        </SmoothFold>
      )}
      <form
        id="ob-key-form"
        className="mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          // In the iPhone app "Agree and test" is the agreement: the OK is recorded, then the key is saved and tested.
          if (!key.trim()) return;
          if (consent.asks) void consent.agree(providers).then((ok) => void (ok && test()));
          else void test();
        }}
      >
        <label htmlFor="ob-key" className="text-[12.5px] text-muted-foreground">{tr("settings.onboarding.api_key_16f0ee")}</label>
        <div className="relative mt-1.5">
          <Input
            id="ob-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            onChange={(e) => {
              setKey(e.target.value);
              setResult(null);
            }}
            placeholder={result?.ok ? tr("settings.onboarding.saved_paste_another_to_7983ce") : `${prefix}…`}
            className={cn(fieldClass, "pr-16 font-mono text-[13.5px] md:text-[13.5px]")}
          />
          {!key && "clipboard" in navigator && (
            <button type="button" onClick={paste} className="absolute top-1/2 right-1.5 h-8 -translate-y-1/2 rounded-lg px-2.5 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground">
              {tr("settings.onboarding.paste_f3380f")}
            </button>
          )}
        </div>
        <Verdict result={result} />
      </form>
      {purchases && (
        <Note>
          {provider === "openrouter" ? (
            rich(tr("settings.onboarding.openRouterCost"))
          ) : (
            rich(tr("settings.onboarding.openAiCost"))
          )}
        </Note>
      )}
      <p className="mt-2.5 text-[12px] leading-[1.45] text-muted-foreground">
        {serverless() ? tr("settings.onboarding.kept_only_on_this_f8480d") : rich(tr("settings.onboarding.keySavedLocal", { env }), { code: (c) => <span className="font-mono">{c}</span>, variable: (c) => <span className="font-mono">{c}</span> })}
      </p>
      {consent.asks && <AgreeNote ids={providers} agreed={!toAgree} />}
      <Foot ghost={!result?.ok && purchases ? <Ghost href={provider === "openrouter" ? OPENROUTER_KEYS : OPENAI_KEYS}> {tr("settings.onboarding.openSite", { site: provider === "openrouter" ? "openrouter.ai" : "platform.openai.com" })}</Ghost> : undefined}>
        {result?.ok ? (
          <Primary onClick={() => onDone({ preset: provider, tested: true })}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        ) : (
          <Primary form="ob-key-form" busy={busy} disabled={!key.trim()}>{toAgree ? tr("settings.onboarding.agree_and_test_c97a0e") : result ? tr("settings.onboarding.test_again_022f6c") : tr("settings.onboarding.save_and_test_7a6949")}</Primary>
        )}
      </Foot>
    </>
  );
}

/** Store apps ("None of these"): offer Etude AI (free welcome credits) or pasting an existing key, with no external purchase links. */
function NativeNoAccountSetup({ apply, onPasteKey, onDone }: { apply: Apply; onPasteKey(): void; onDone(o: AiOutcome): void }) {
  const [pick, setPick] = useState<"etude" | "key">("etude");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const consent = useAiConsent();
  const toAgree = consent.asks && (consent.agreed === null || consent.missing(["etude-cloud"]).length > 0);

  const useEtude = async () => {
    setBusy(true);
    setError(null);
    try {
      if (consent.asks) {
        const ok = await consent.agree(["etude-cloud"]);
        if (!ok) return;
      }
      await apply("etude");
      onDone({ preset: "etude", tested: false });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Title eyebrow={tr("settings.onboarding.ai_grading_684241")} lead={tr("settings.onboarding.nativeAiLead")}>
        {tr("settings.onboarding.nativeAiTitle")}
      </Title>
      <Options role="radiogroup">
        <Option
          kind="radio"
          icon={Sparkles}
          title={tr("settings.onboarding.nativeAiEtudeTitle")}
          hint={tr("settings.onboarding.nativeAiEtudeHint")}
          selected={pick === "etude"}
          onClick={() => setPick("etude")}
        />
        <Option
          kind="radio"
          icon={Key}
          title={tr("settings.onboarding.nativeAiKeyTitle")}
          hint={tr("settings.onboarding.nativeAiKeyHint")}
          selected={pick === "key"}
          onClick={() => setPick("key")}
        />
      </Options>
      {error && <Problem>{error}</Problem>}
      {pick === "etude" && consent.asks && <AgreeNote ids={["etude-cloud"]} agreed={!toAgree} />}
      <Foot ghost={<Ghost onClick={() => onDone("off")}>{tr("settings.onboarding.skip_for_now_study_6ae9f9")}</Ghost>}>
        {pick === "etude" ? (
          <Primary onClick={() => void useEtude()} busy={busy}>
            {toAgree ? tr("settings.onboarding.agreeUseEtudeAi") : tr("settings.onboarding.useEtudeAi")}
          </Primary>
        ) : (
          <Primary onClick={onPasteKey}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        )}
      </Foot>
    </>
  );
}

function OpenRouterHowTo() {
  return (
    <Steps
      items={[
        rich(tr("settings.onboarding.routerStepAccount")),
        rich(tr("settings.onboarding.routerStepCredit")),
        rich(tr("settings.onboarding.routerStepKey")),
        rich(tr("settings.onboarding.routerStepPaste")),
      ]}
    />
  );
}

function GuidedOpenRouter({ onOpened, onSkip }: { onOpened(): void; onSkip(): void }) {
  return (
    <>
      <Title eyebrow={tr("settings.onboarding.ai_grading_684241")} lead={tr("settings.onboarding.a_site_that_sells_b343ff")}>{tr("settings.onboarding.the_easiest_way_openrouter_674bf3")}</Title>
      <OpenRouterHowTo />
      <Foot ghost={<Ghost onClick={onSkip}>{tr("settings.onboarding.skip_for_now_study_6ae9f9")}</Ghost>}>
        <Primary
          onClick={() => {
            openOutside(OPENROUTER_KEYS);
            onOpened();
          }}
        >
          {tr("settings.onboarding.open_openrouter_ai_7e71ab")}
        </Primary>
      </Foot>
    </>
  );
}

function LocalSetup({ apply, onDone }: { apply: Apply; onDone(o: AiOutcome): void }) {
  const [url, setUrl] = useState("http://127.0.0.1:8080/v1/chat/completions");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof runTest>> | null>(null);
  const consent = useAiConsent();
  // A server on this machine needs no OK; one elsewhere does, and in the iPhone app "Agree and test" gives it.
  const providers = aiProvidersOf({ feedback: { kind: "openai-chat", url: url.trim() } });
  const toAgree = consent.asks && providers.length > 0 && (consent.agreed === null || consent.missing(providers).length > 0);
  const check = () => (consent.asks ? void consent.agree(providers).then((ok) => void (ok && test())) : void test());
  const test = async () => {
    setBusy(true);
    setResult(null);
    try {
      await apply("local", (ai) => ({ ...ai, feedback: ai.feedback && ai.feedback.kind === "openai-chat" ? { ...ai.feedback, url: url.trim(), model: model.trim() } : ai.feedback }));
      setResult(await runTest());
    } catch (e) {
      setResult({ ok: false, error: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Title eyebrow={tr("settings.onboarding.ai_grading_684241")} lead={tr("settings.onboarding.any_openai_compatible_chat_caff3a")}>{tr("settings.onboarding.use_a_local_server_a9098b")}</Title>
      <div className="mt-4 flex flex-col gap-3.5">
        <label className="text-[12.5px] text-muted-foreground">
          {tr("settings.ai.field.url")}
          <Input value={url} onChange={(e) => setUrl(e.target.value)} spellCheck={false} className={cn(fieldClass, "mt-1.5 font-mono text-[13.5px] text-foreground md:text-[13.5px]")} />
        </label>
        <label className="text-[12.5px] text-muted-foreground">
          {tr("settings.ai.field.model")}
          <Input value={model} onChange={(e) => setModel(e.target.value)} spellCheck={false} placeholder={tr("settings.onboarding.the_name_your_server_376f90")} className={cn(fieldClass, "mt-1.5 font-mono text-[13.5px] text-foreground md:text-[13.5px]")} />
        </label>
      </div>
      <Verdict result={result} />
      {consent.asks && providers.length > 0 && <AgreeNote ids={providers} agreed={!toAgree} />}
      <Foot>
        {result?.ok ? (
          <Primary onClick={() => onDone({ preset: "local", tested: true })}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        ) : (
          <Primary onClick={check} busy={busy} disabled={!url.trim() || !model.trim()}>{toAgree ? tr("settings.onboarding.agree_and_test_c97a0e") : result ? tr("settings.onboarding.test_again_022f6c") : tr("settings.onboarding.save_and_test_7a6949")}</Primary>
        )}
      </Foot>
    </>
  );
}

function SyncStep({ level, studyCopy = true, onDone }: { level: OnboardingLevel; studyCopy?: boolean; onDone(o: SyncOutcome): void }) {
  const morph = useMorph();
  const [choice, setChoice] = useState<SyncChoice | null>(null);
  const [folder, setFolder] = useState("");
  const [server, setServer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const noFolder = serverless();
  /** Etude Sync: sign in and subscribe without leaving the setup. */
  const [cloud, setCloudRaw] = useState<CloudStage | null>(null);
  const setCloud = (s: CloudStage | null, back = false) => {
    morph(back);
    setCloudRaw(s);
  };

  const next = async () => {
    if (!choice) return;
    if (choice === "device") return onDone({ choice, next: null });
    setBusy(true);
    setError(null);
    try {
      let body: Record<string, string>;
      if (choice === "folder") {
        if (!folder.trim()) throw new Error(tr("settings.onboarding.folderRequired"));
        body = { folder: folder.trim() };
      } else if (choice === "server") {
        const u = server.trim();
        try {
          if (!/^https?:$/.test(new URL(u).protocol)) throw new Error();
        } catch {
          throw new Error(tr("settings.onboarding.serverRequired"));
        }
        body = { server: u };
      } else {
        // The server the Etude account uses, like Settings → Sync suggests.
        const s = await account.status().then((a) => a.server).catch(() => DEFAULT_SYNC_SERVER);
        body = { server: s || DEFAULT_SYNC_SERVER };
      }
      // Only the destination is chosen here; subscriptions and starting Sync live in Settings → Sync.
      const st = await postJson<{ kind: string | null; signedIn: boolean; unlocked: boolean }>("/api/sync/setup", body);
      if (st.kind === "cloud") {
        if (!st.signedIn) return setCloud("email");
        const a = await account.status().catch(() => null);
        const active = !!a?.me?.sync.active || !a?.offering?.billing;
        return onDone({ choice: "cloud", next: active ? "finish in Settings" : null });
      }
      onDone({ choice, next: !st.unlocked ? "finish in Settings" : null });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (cloud) return <CloudSignup stage={cloud} onStage={setCloud} onDone={(next) => onDone({ choice: "cloud", next })} />;

  return (
    <>
      <Title
        eyebrow={tr("settings.onboarding.sync_8d261a")}
        lead={studyCopy ? tr("settings.onboarding.your_cards_and_reviews_ee5ba3") : tr("settings.onboarding.syncLeadWorkspace")}
      >
        {tr("settings.onboarding.use_etude_on_more_3df135")}
      </Title>
      <Options role="radiogroup">
        <Option
          kind="radio"
          icon={CloudLock}
          title={tr("settings.onboarding.etude_account_sync_4f2b25")}
          hint={canShowPurchases() ? tr("settings.onboarding.free_account_1_000_75e67d") : tr("settings.onboarding.free_account_included_turn_aa416a")}
          selected={choice === "cloud"}
          onClick={() => setChoice("cloud")}
        />
        {/* A phone has no folder to pick, so the store apps leave this option out. */}
        {!isNativeApp() && <Option
            kind="radio"
            icon={FolderSync}
            title={tr("settings.onboarding.my_own_folder_33a26c")}
            hint={noFolder ? tr("settings.onboarding.desktop_app_only_free_97517b") : tr("settings.onboarding.free_point_it_at_777303")}
            selected={choice === "folder"}
            disabled={noFolder}
            onClick={() => setChoice("folder")}
          >
            {choice === "folder" && (
              <div className="flex gap-2 px-3 pb-3 md:px-[15px]">
                <Input autoFocus value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="/home/you/Dropbox/Etude" spellCheck={false} aria-label={tr("settings.onboarding.folder_74ccd4")} className="h-10 min-w-0 flex-1 rounded-xl bg-background font-mono text-[13px]" />
                <ChooseFolder onPick={setFolder} className="rounded-xl md:h-10" />
              </div>
            )}
          </Option>}
        {level === "tinker" && (
          <Option kind="radio" icon={Server} title={tr("settings.onboarding.my_own_server_502555")} hint={tr("settings.onboarding.an_etude_sync_server_d53ed9")} selected={choice === "server"} onClick={() => setChoice("server")}>
            {choice === "server" && (
              <div className="px-3 pb-3 md:px-[15px]">
                <Input autoFocus value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://sync.example.com" spellCheck={false} aria-label={tr("settings.onboarding.server_address_8be897")} className="h-10 rounded-xl bg-background font-mono text-[13px]" />
              </div>
            )}
          </Option>
        )}
        <Option kind="radio" icon={Smartphone} title={tr("settings.onboarding.just_this_device_2db389")} hint={tr("settings.onboarding.no_sync_you_can_81599b")} selected={choice === "device"} onClick={() => setChoice("device")} />
      </Options>
      {error && <Problem>{error}</Problem>}
      <Foot>
        <Primary onClick={next} disabled={!choice} busy={busy}>{tr("settings.onboarding.continue_31fbef")}</Primary>
      </Foot>
    </>
  );
}

type CloudStage = "email" | "code";

/** Etude account sign-in inside setup: email code (and 2FA if enabled). Users stay on the Free plan by default and subscribe in Settings. */
function CloudSignup({ stage, mode = "sync", onStage, onDone }: { stage: CloudStage; mode?: "sync" | "account"; onStage(s: CloudStage | null, back?: boolean): void; onDone(next: string | null): void }) {
  const morph = useMorph();
  const backer = useContext(BackCtx);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Two-step sign-in: after the email code, the authenticator code (or a recovery code).
  const [second, setSecondRaw] = useState<string[] | null>(null);
  const setSecond = (m: string[] | null, back = false) => {
    morph(back);
    setSecondRaw(m);
  };
  const [useRecovery, setUseRecovery] = useState(false);
  const [secondValue, setSecondValue] = useState("");
  const sendCode = (addr: string) => (mode === "account" ? account.signin(addr) : postJson("/api/sync/signin", { email: addr }));
  const verifyCode = (c: string, addr: string) =>
    mode === "account" ? account.verify(c, addr) : postJson<{ secondStep?: { methods: string[] } }>("/api/sync/verify", { code: c });
  const verifySecond = (input: { code?: string; recoveryCode?: string }) =>
    mode === "account" ? account.secondStep(input) : postJson("/api/sync/second-factor", input);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Back walks these pages before leaving Sync: the code goes back to the email, the rest back to the choices.
  useEffect(() => {
    backer.current = () => {
      setError(null);
      if (stage === "code" && second) setSecond(null, true);
      else if (stage === "code") onStage("email", true);
      else onStage(null, true);
      return true;
    };
    return () => {
      backer.current = null;
    };
  });

  /** Signed in: leave users on the Free plan by default; Sync and AI can be configured in Settings. */
  const afterSignIn = async () => {
    window.dispatchEvent(new Event(ACCOUNT_EVENT));
    const a = await account.status({ fresh: true }).catch(() => null);
    if (a?.me?.sync.active || !a?.offering?.billing) return onDone("finish in Settings");
    onDone(null);
  };

  if (stage === "email")
    return (
      <>
        <Title eyebrow={tr("settings.onboarding.etude_account_67d642")} lead={tr("settings.onboarding.we_ll_email_you_b27d6c")}>{tr("settings.onboarding.sign_in_to_etude_204943")}</Title>
        <form id="ob-email" className="mt-5" onSubmit={(e) => (e.preventDefault(), void run(async () => {
          if (!email.trim()) throw new Error(tr("settings.onboarding.emailRequired"));
          await sendCode(email.trim());
          onStage("code");
        }))}>
          <Input autoFocus type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label={tr("settings.onboarding.email_969ccb")} className={fieldClass} />
        </form>
        {error && <Problem>{error}</Problem>}
        <Foot>
          <Primary form="ob-email" busy={busy} disabled={!email.trim()}>{tr("settings.onboarding.send_code_66a5b4")}</Primary>
        </Foot>
      </>
    );

  if (stage === "code" && second) {
    const hasApp = second.includes("authenticator");
    const recovery = useRecovery || !hasApp;
    return (
      <>
        <Title eyebrow={tr("settings.onboarding.etude_account_67d642")} lead={recovery ? tr("settings.onboarding.two_step_sign_in_0e7abb") : tr("settings.onboarding.two_step_sign_in_47110f")}>{tr("settings.onboarding.one_more_step_7d9346")}</Title>
        <form id="ob-second" className="mt-5" onSubmit={(e) => (e.preventDefault(), void run(async () => {
          const v = secondValue.trim();
          if (!v) throw new Error(recovery ? tr("settings.onboarding.enter_a_recovery_code_9492cd") : tr("settings.onboarding.enter_the_code_from_49e378"));
          try {
            await verifySecond(recovery ? { recoveryCode: v } : { code: v.replace(/\s+/g, "") });
          } catch (err) {
            if (/expired|too many/i.test((err as Error).message)) (setSecond(null), setSecondValue(""), onStage("email"));
            throw err;
          }
          setSecondRaw(null);
          await afterSignIn();
        }))}>
          <Input key={recovery ? "recovery" : "code"} autoFocus inputMode={recovery ? "text" : "numeric"} autoComplete="one-time-code" spellCheck={false} value={secondValue} onChange={(e) => setSecondValue(e.target.value)} placeholder={recovery ? "xxxx-xxxx-xxxx" : tr("settings.onboarding.6_digit_code_0d1fa0")} aria-label={recovery ? tr("settings.onboarding.recovery_code_5bda83") : tr("settings.onboarding.code_from_the_app_109de3")} className={cn(fieldClass, "text-center font-mono tracking-[0.3em] placeholder:font-sans placeholder:tracking-normal")} />
        </form>
        {error && <Problem>{error}</Problem>}
        <Foot ghost={hasApp ? <Ghost onClick={() => (setUseRecovery(!useRecovery), setSecondValue(""), setError(null))}>{recovery ? tr("settings.onboarding.use_the_authenticator_app_d33441") : tr("settings.onboarding.use_a_recovery_code_883b55")}</Ghost> : undefined}>
          <Primary form="ob-second" busy={busy} disabled={!secondValue.trim()}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        </Foot>
      </>
    );
  }

  return (
    <>
      <Title eyebrow={tr("settings.onboarding.etude_account_67d642")} lead={rich(tr("settings.onboarding.codeSent", { email: email.trim() }), { email: (c) => <span className="text-foreground">{c}</span> })}>{tr("settings.onboarding.enter_the_code_b0ed70")}</Title>
      <form id="ob-code" className="mt-5" onSubmit={(e) => (e.preventDefault(), void run(async () => {
        if (!code.trim()) throw new Error(tr("settings.onboarding.codeRequired"));
        const r = await verifyCode(code.trim(), email.trim());
        if (r?.secondStep) return void (setSecond(r.secondStep.methods), setCode(""));
        await afterSignIn();
      }))}>
        <Input autoFocus inputMode="numeric" autoComplete="one-time-code" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} placeholder={tr("settings.onboarding.6_digit_code_0d1fa0")} aria-label={tr("settings.onboarding.sign_in_code_fbff35")} className={cn(fieldClass, "text-center font-mono text-[18px] tracking-[0.35em] placeholder:font-sans placeholder:text-[15px] placeholder:tracking-normal md:text-[18px]")} />
      </form>
      {error && <Problem>{error}</Problem>}
      <Foot ghost={<Ghost onClick={() => void run(async () => void (await sendCode(email.trim())))}>{tr("settings.onboarding.send_again_feead9")}</Ghost>}>
        <Primary form="ob-code" busy={busy} disabled={!code.trim()}>{tr("settings.onboarding.verify_eea274")}</Primary>
      </Foot>
    </>
  );
}

function landingFor(audience: WorkspacePresetId, syncOnly: boolean, phone: boolean) {
  const preset = WORKSPACE_PRESETS_BY_ID[audience];
  const rawLandingRoute = syncOnly ? getWorkspaceHome() : preset.home;
  const landingRoute = phone && rawLandingRoute === "/agents" ? "/ask" : rawLandingRoute;
  const landingLabel =
    landingRoute === "/start"
      ? tr("settings.onboarding.openHome")
      : landingRoute === "/ask"
        ? tr("settings.onboarding.openAsk")
        : landingRoute === "/agents"
          ? tr("settings.onboarding.openAgents")
          : landingRoute === "/agenda"
            ? tr("settings.onboarding.openCalendar")
            : landingRoute === "/notes"
              ? tr("settings.onboarding.openNotebook")
              : tr("settings.onboarding.go_to_my_decks_d65c7c");
  return { landingRoute, landingLabel };
}

function DoneStep({ audience, syncOnly, level, ai, sync, profile, onNext, onFinish, link, shareUsage, onShareUsage }: {
  audience: WorkspacePresetId;
  syncOnly: boolean;
  level: OnboardingLevel;
  ai: AiOutcome | null;
  sync: SyncOutcome | null;
  /** This run had the face step, so the summary shows the picture and name. */
  profile: boolean;
  onNext?(): void;
  onFinish(then?: () => void): Promise<void>;
  /** Where the link that opened the app pointed, if anywhere: the main button goes on there. */
  link: string | null;
  shareUsage: boolean;
  onShareUsage(v: boolean): void;
}) {
  const phone = usePhone();
  const [importing, setImporting] = useState(false);
  const pickFile = useImportPicker(() => announceDataChange());
  const avatar = useAvatar();
  const name = useMyName();
  const preset = WORKSPACE_PRESETS_BY_ID[audience];
  const showStudyExtras = syncOnly || hasLevelStep(audience);
  const showAiRow = syncOnly || hasAiStep(audience);
  const { landingRoute, landingLabel } = landingFor(audience, syncOnly, phone);

  const { locale } = useI18n();
  const aiRow = useMemo(() => {
    if (!ai || ai === "off") return { value: tr("settings.onboarding.off"), pill: null };
    if (ai === "later" || !ai.preset) return { value: tr("settings.onboarding.notSetUp"), pill: "later" };
    return { value: ai.preset === "local" ? tr("settings.onboarding.account.localTitle") : PRESET_LABEL[ai.preset], pill: ai.tested ? "tested" : "not tested" };
  }, [ai, locale]);
  const syncRow = useMemo(() => {
    if (!sync || sync === "skipped") return { value: tr("settings.onboarding.notSetUp"), pill: null };
    const label = { cloud: "Etude Sync", folder: tr("settings.onboarding.my_own_folder_33a26c"), server: tr("settings.onboarding.my_own_server_502555"), device: tr("settings.onboarding.just_this_device_2db389") }[sync.choice];
    return { value: label, pill: sync.next };
  }, [sync, locale]);

  const showcase = async () => {
    setImporting(true);
    try {
      const pack = JSON.parse((await import("../../../examples/showcase.pack.json?raw")).default);
      await api.importPack(pack);
      await onFinish(() => navigate(`/deck?name=${encodeURIComponent(pack.decks?.[0]?.name ?? "Etude Showcase")}`));
    } catch (e) {
      setImporting(false);
      toast.error(tr("settings.onboarding.showcaseFailed"), { description: (e as Error).message.slice(0, 300) });
    }
  };

  return (
    <>
      <Title eyebrow={tr("settings.onboarding.all_set_e3650c")}>{tr("settings.onboarding.you_re_set_5a7978")}</Title>
      <div className="mt-4 divide-y overflow-hidden rounded-[14px] border text-[13.5px]" data-ob-summary>
        {profile && (
          <Row
            label={tr("settings.onboarding.profile_d696a3")}
            value={
              avatar || name.trim() ? (
                <>
                  {avatar && <AvatarPic value={avatar} size={22} className="shrink-0" />}
                  <span className="truncate" data-ob-profile-name>{name.trim() || avatarLabel(avatar, tr)}</span>
                </>
              ) : (
                tr("settings.onboarding.notSet")
              )
            }
          />
        )}
        {!syncOnly && <Row label={tr("settings.onboarding.audience.eyebrow")} value={presetTitle(preset.id)} />}
        {showStudyExtras && <Row label={tr("settings.onboarding.setup_level_98c30d")} value={levelTitle(level)} />}
        {showAiRow && (
          <Row
            label={audience === "agents" && !syncOnly ? tr("settings.onboarding.aiProvider") : tr("settings.onboarding.ai_grading_684241")}
            value={aiRow.value}
            pill={aiRow.pill}
            ok={aiRow.pill === "tested"}
            onClick={ai && ai !== "off" && !(typeof ai === "object" && ai.tested) ? () => void onFinish(() => navigate("/settings#ai")) : undefined}
          />
        )}
        <Row label={tr("settings.onboarding.sync_8d261a")} value={syncRow.value} pill={syncRow.pill} onClick={syncRow.pill ? () => void onFinish(() => navigate("/settings#sync")) : undefined} />
      </div>
      <Note className="mt-3.5">{tr("settings.onboarding.doneSettingsHint")}</Note>
      <label className="mt-[18px] flex cursor-pointer items-start gap-[11px] text-[13.5px]">
        <input type="checkbox" className="mt-0.5 size-[17px] shrink-0 accent-primary" checked={shareUsage} onChange={(e) => onShareUsage(e.target.checked)} data-testid="share-usage" />
        <span>
          <span className="block font-semibold">{tr("settings.onboarding.privacyUsageTitle")}</span>
          <span className="mt-0.5 block text-[12.5px] leading-[1.4] text-muted-foreground">{tr("settings.onboarding.privacyUsageHint")}</span>
        </span>
      </label>
      {showStudyExtras ? (
        <>
          <p className="mt-[22px] text-[14.5px] font-semibold md:mt-7">{tr("settings.onboarding.start_with_something_ebb347")}</p>
          <div className="mt-2.5 flex flex-col gap-2">
            <Start icon={importing ? Spinner : Star} title={tr("settings.onboarding.try_the_showcase_deck_15e1f2")} hint={tr("settings.onboarding.every_card_type_in_a9113f")} onClick={importing ? undefined : showcase} />
            <Start icon={Download} title={tr("settings.onboarding.browse_the_market_26282d")} hint={tr("settings.onboarding.countries_periodic_table_morse_645db9")} onClick={() => void onFinish(() => navigate("/market"))} />
            <Start
              icon={FileInput}
              title={tr("settings.onboarding.import_from_anki_26d539")}
              hint={tr("settings.onboarding.bring_your_apkg_with_b005d1")}
              onClick={() => {
                // The file picker has to open inside the click.
                pickFile();
                void onFinish(() => navigate("/"));
              }}
            />
          </div>
        </>
      ) : !phone ? (
        <Note className="mt-5">
          {tr("settings.onboarding.doneSidebarNote")}
        </Note>
      ) : null}
      <Foot>
        {onNext ? (
          <Primary onClick={onNext}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        ) : link ? (
          <Primary onClick={() => void onFinish(() => navigate(link))}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        ) : (
          <Primary onClick={() => void onFinish(() => navigate(landingRoute))}>{landingLabel}</Primary>
        )}
      </Foot>
    </>
  );
}

function CommunityStep({ audience, syncOnly, link, onFinish }: {
  audience: WorkspacePresetId;
  syncOnly: boolean;
  link: string | null;
  onFinish(then?: () => void): Promise<void>;
}) {
  const phone = usePhone();
  const { landingRoute, landingLabel } = landingFor(audience, syncOnly, phone);

  return (
    <>
      <div
        className="mb-5 grid size-[76px] place-items-center rounded-[22px] border border-amber-400/45 bg-gradient-to-br from-amber-300/25 via-amber-400/10 to-amber-600/15 shadow-[0_0_40px_-8px_rgba(245,194,73,0.45),inset_0_1px_1px_rgba(255,255,255,0.25)]"
        aria-hidden
      >
        <Ticket className="size-[34px] text-amber-400" strokeWidth={1.75} />
      </div>
      <p className="text-[11px] font-bold tracking-[0.12em] text-amber-400 uppercase">{tr("settings.onboarding.community.eyebrow")}</p>
      <h1 className="ob-serif mt-2 text-[28px] leading-[1.15] text-balance md:text-[32px]">{tr("settings.onboarding.community.title")}</h1>
      <p className="mt-2.5 max-w-[26rem] text-[14.5px] leading-relaxed text-pretty text-muted-foreground">
        {tr("settings.onboarding.community.lead")}
      </p>
      <button
        type="button"
        onClick={() => openOutside(DISCORD_INVITE)}
        className="mt-6 flex w-full max-w-[440px] cursor-pointer items-center gap-3 rounded-[15px] border border-border bg-card/80 px-4 py-3.5 text-left transition-colors hover:border-amber-400/45 hover:bg-accent/55"
      >
        <span className="grid size-10 shrink-0 place-items-center rounded-[11px] bg-[#5865F2]/15 text-[#7984f5]" aria-hidden>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20.317 4.37a19.79 19.79 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028z" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-foreground">{tr("settings.onboarding.community.discordTitle")}</span>
          <span className="block truncate text-[12px] text-muted-foreground">{tr("settings.onboarding.community.discordHint")}</span>
        </span>
        <span className="shrink-0 text-[12.5px] font-semibold text-amber-400">{tr("settings.onboarding.community.open")} ↗</span>
      </button>
      <Foot>
        {link ? (
          <Primary onClick={() => void onFinish(() => navigate(link))}>{tr("settings.onboarding.continue_31fbef")}</Primary>
        ) : (
          <Primary onClick={() => void onFinish(() => navigate(landingRoute))}>{landingLabel}</Primary>
        )}
      </Foot>
    </>
  );
}

function Start({ icon: Icon, title, hint, onClick }: { icon: React.ComponentType<{ className?: string }>; title: string; hint: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} className="ob-start flex items-center gap-3 rounded-[13px] px-[13px] py-[11px] text-left">
      <span className="grid size-[34px] shrink-0 place-items-center rounded-[10px] bg-muted">
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="block text-[14px] font-semibold">{title}</span>
        <span className="mt-px block text-[12.5px] text-muted-foreground">{hint}</span>
      </span>
    </button>
  );
}

function Row({ label, value, pill, ok, onClick }: { label: string; value: React.ReactNode; pill?: string | null; ok?: boolean; onClick?: () => void }) {
  const inner = (
    <>
      <span className="shrink-0 text-muted-foreground">{label}</span>
      <span className="flex min-w-0 items-center gap-[7px] text-right">
        {typeof value === "string" ? <span className="truncate">{value}</span> : value}
        {pill && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px]", ok ? "bg-primary/[0.14] text-primary" : "bg-muted text-muted-foreground")}>{pill === "tested" ? tr("settings.onboarding.tested") : pill === "not tested" ? tr("settings.onboarding.notTested") : pill === "later" ? tr("settings.onboarding.later") : pill === "finish in Settings" ? tr("settings.onboarding.finishInSettings") : pill === "free plan · upgrade in Settings" ? tr("settings.onboarding.upgradeInSettings") : pill}</span>}
        {onClick && <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />}
      </span>
    </>
  );
  return onClick ? (
    <button onClick={onClick} className="flex w-full items-center justify-between gap-3 px-3.5 py-[11px] text-left hover:bg-accent/40">
      {inner}
    </button>
  ) : (
    <div className="flex items-center justify-between gap-3 px-3.5 py-[11px]">{inner}</div>
  );
}

const Spinner = ({ className }: { className?: string }) => <Loader2 className={cn(className, "animate-spin")} />;

/** A cloud with a padlock, for the encrypted Sync (lucide's stroke style; lucide has no such glyph). */
function CloudLock({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9a4 4 0 0 1 0 9z" />
      <rect x="9.75" y="12" width="5.5" height="3.75" rx="1" />
      <path d="M10.75 12v-.9a1.75 1.75 0 0 1 3.5 0v.9" />
    </svg>
  );
}

/** A folder, for "My own folder". */
function FolderSync({ className }: { className?: string }) {
  return <Folder className={className} />;
}
