// Leaf message/turn display components for Ask Etude: conversation messages, live streaming view,
// folded work rows, tool groups/rows, navigation rows, confirmation/permission cards,
// background tasks bar, empty state, attachment chips, and the model picker.
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Ban, Check, ChevronDown, ChevronRight, Circle, CircleDot, Copy, CornerDownRight, FileText, ImageIcon, Layers, ListChecks, Loader2, Package, Pencil, RotateCcw, Sparkles, Volume2, VolumeX, X } from "lucide-react";
import { toast } from "sonner";
import { PickerSearch, SmoothFold, ThoughtRow } from "@/components/agent-controls";
import { ReadAloudDialog } from "@/components/voice-dictation-dialog";
import { asksAiConsent, consentProvider } from "@/components/ai-consent";
import {
  DEVICE_TTS_ID,
  getSavedTtsModel,
  getSavedTtsVoice,
  saveTtsModel,
  saveTtsVoice,
  synthesizeSpeech,
} from "@/lib/voice-dictation";
import { Button } from "@/components/ui/button";
import { SmoothFold as UiSmoothFold } from "@/components/ui/smooth-fold";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n";
import { agentProfileNote } from "@/lib/agent-profile-note";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "@/components/ui/command";
import { citations, RichBlock, RichContext, RichMarkdown, SourceList, Zoom, richSegments } from "@/components/agent-rich";
import { Markdown } from "@/components/markdown";
import { formatQuotedMessage, splitQuotedMessage } from "@/lib/selection-text";
import { Logo } from "@/components/logo";
import { useMinimiFace } from "@/lib/minimi-face";
import { useAskWelcome } from "@/lib/use-ask-welcome";
import { agentApi, type AssistantContent, type Attachment, type BackgroundTask, type FileDiff, type Item, type Message, type ModelGroup, type PlanEntry, type ToolItem, type UserContent } from "@/lib/agent";
import { navigate } from "@/lib/router";
import { EtudeImg } from "@/lib/local-url";
import { THEME_EVENT } from "@/lib/theme";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useFunMode } from "@/lib/fun";
import { coinCycleProfiles, mediaUrl, useAgentProfiles, type ProfileView } from "@/lib/agent-profiles";
import { AgentAvatar, AgentCoin } from "@/components/agent-avatar";
import { ChatGptReauthNotice, isChatGptReauthError } from "@/components/settings-chatgpt";
import {
  blocks,
  diffCounts,
  lineDiff,
  planProgress,
  type DiffLine,
  fmtBytes,
  formatElapsed,
  modelLabel,
  pageLabel,
  previewList,
  splitEmphasis,
  toolLabel,
  toolVerb,
  undoSummary,
  type Block,
  type Live,
} from "./helpers";
import { foldWorkBlocks, type DisplaySegment } from "./work-fold";

const readableCache = new Map<string, string>();

/** Black or white, whichever reads better on a theme colour (light pinks on dark themes need black). */
export function useReadableOn(cssVar: string) {
  const [rev, setRev] = useState(0);
  const theme = typeof document !== "undefined" ? document.documentElement.dataset.theme ?? "" : "";
  const cacheKey = `${theme}|${rev}|${cssVar}`;
  const [color, setColor] = useState<string | undefined>(() => readableCache.get(cacheKey));
  useEffect(() => {
    const onTheme = () => {
      readableCache.clear();
      setRev((n) => n + 1);
    };
    window.addEventListener(THEME_EVENT, onTheme);
    return () => window.removeEventListener(THEME_EVENT, onTheme);
  }, []);
  useLayoutEffect(() => {
    const cached = readableCache.get(cacheKey);
    if (cached) {
      setColor(cached);
      return;
    }
    const probe = document.createElement("div");
    probe.style.cssText = `position:absolute;visibility:hidden;background:var(${cssVar})`;
    document.body.appendChild(probe);
    const ctx = document.createElement("canvas").getContext("2d");
    if (ctx) {
      ctx.fillStyle = getComputedStyle(probe).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
      const lin = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const resolved = 1.05 / (L + 0.05) >= (L + 0.05) / 0.05 ? "#fff" : "oklch(0.16 0 0)";
      readableCache.set(cacheKey, resolved);
      setColor(resolved);
    }
    probe.remove();
  }, [cacheKey, cssVar]);
  return color;
}

/** The agent profile the open chat is with. */
export const ProfileContext = createContext<ProfileView | null>(null);
/** In Minimi's mini chat and the side panel, replies and your messages sit in balloons. */
export const BubbleContext = createContext(false);
/** In the side panel his replies carry his face at the bottom left; the mini chat sits beside Minimi himself. */
export const FaceContext = createContext(false);
/** In the side panel only your messages sit in balloons; replies are plain text on the page, so long ones read like a document. */
export const YouContext = createContext(false);

/** Who's talking: the chat's profile picture (Minimi's face in Fun mode), otherwise the ε on an ink disc. */
function Avatar({ size = 34 }: { size?: number }) {
  const fun = useFunMode();
  const minimiFace = useMinimiFace();
  const profile = useContext(ProfileContext);
  if (profile) return <AgentAvatar profile={profile} size={size} />;
  return fun ? (
    <img src={minimiFace} alt="" loading="lazy" decoding="async" data-agent-avatar className="shrink-0 rounded-full bg-card object-cover shadow-[inset_0_0_0_1px_var(--border),0_2px_6px_rgb(0_0_0/0.06)]" style={{ width: size, height: size, objectPosition: "50% 20%" }} />
  ) : (
    <span data-agent-avatar className="grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <Logo className="size-[92%]" />
    </span>
  );
}

/** Minimi's balloons with his face beside the last one; undo and the model line go under, in the balloon column. */
function Said({ children, below }: { children: React.ReactNode; below?: React.ReactNode }) {
  if (!useContext(FaceContext)) return <>{children}{below}</>;
  return (
    <>
      <div className="flex items-end gap-2" data-agent-said>
        <Avatar />
        <div className="flex min-w-0 flex-1 flex-col gap-2">{children}</div>
      </div>
      {below && <div className="pl-[42px]">{below}</div>}
    </>
  );
}

/** Top-right circular counter badge that smoothly morphs into a floating pill card listing running background tasks. */
export const BackgroundTasksBar = memo(function BackgroundTasksBar({ tasks }: { tasks: BackgroundTask[] }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const rootRef = useRef<HTMLDivElement>(null);
  const hasTasks = tasks.length > 0;

  // Elapsed timers are only visible while expanded; pause completely when collapsed, empty, or in a background tab.
  useEffect(() => {
    if (!open || !hasTasks) return;
    setNow(Date.now());
    const tick = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [open, hasTasks]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const oldest = Math.min(...tasks.map((task) => task.startedAt));
  const single = tasks.length === 1 ? tasks[0] : null;
  const heading = single ? t("agent.bgTasks.running") : t("agent.bgTasks.count", { count: tasks.length, n: fmtNumber(tasks.length) });
  const countLabel = fmtNumber(tasks.length);

  return (
    <div ref={rootRef} className="achat-bg-anchor">
      <div
        data-agent-bg-tasks
        data-state={open ? "open" : "closed"}
        className={cn("achat-bg-morph", open && "is-open")}
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={heading}
          title={open ? undefined : single ? `${heading} · ${single.title}` : heading}
          className="achat-bg-head outline-ring focus-visible:outline-2"
        >
          <span className="achat-bg-head-copy" aria-hidden={!open || undefined}>
            <span className="truncate font-semibold text-foreground">{heading}</span>
            <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{formatElapsed(oldest, now)}</span>
          </span>
          <span className="achat-bg-orb" aria-hidden="true">
            <svg viewBox="0 0 32 32" className="achat-bg-ring" fill="none">
              <circle cx="16" cy="16" r="14.2" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1.6" />
              <circle
                cx="16"
                cy="16"
                r="14.2"
                stroke="var(--primary)"
                strokeWidth="1.85"
                strokeLinecap="round"
                strokeDasharray="24 66"
                className="achat-bg-arc"
              />
            </svg>
            <span className="achat-bg-count">{countLabel}</span>
            <X className="achat-bg-close size-3.5" strokeWidth={2.2} />
          </span>
        </button>

        <div className={cn("achat-bg-tray", open && "is-open")} aria-hidden={!open || undefined}>
          <div className="achat-bg-tray-inner">
            <div className="achat-bg-list">
              {tasks.map((task) => (
                <div key={task.id} className="flex items-start gap-2 text-[12.5px] leading-snug">
                  <Loader2 className="mt-0.5 size-3 shrink-0 animate-spin text-primary/85" aria-hidden />
                  <span className="min-w-0 flex-1 break-words text-foreground/88">
                    {(task.kind === "subagent" || task.kind === "monitor") && (
                      <span className="mr-1.5 rounded-full bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                        {t(task.kind === "monitor" ? "agent.bgTasks.monitor" : "agent.bgTasks.subagent")}
                      </span>
                    )}
                    {task.title}
                  </span>
                  <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">{formatElapsed(task.startedAt, now)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
});

type Idea = { label: string; say?: string; file?: boolean; hot?: boolean; kind: "plan" | "quiz" | "file" | "organize" | "type" };

export type AgentToday = { due: number; decks: number; top: string | null };

let cachedAgentToday: AgentToday | null = null;

/** What's due today across the study decks (top level, Watch decks left out), and the deck carrying most of it. */
export function useAgentToday(enabled = true) {
  const [t, setT] = useState<AgentToday | null>(() => cachedAgentToday);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    api
      .decks()
      .then((all) => {
        if (!live) return;
        const open = all.filter((d) => !d.archived);
        const names = new Set(open.map((d) => d.name));
        const study = open.filter((d) => d.mode !== "watch" && !names.has(d.name.split("::").slice(0, -1).join("::")));
        const work = (d: (typeof study)[number]) => d.new + d.learning + d.review;
        const top = [...study].sort((a, b) => work(b) - work(a))[0];
        const next: AgentToday = { due: study.reduce((a, d) => a + work(d), 0), decks: study.length, top: top && work(top) > 0 ? top.name : null };
        cachedAgentToday = next;
        setT(next);
      })
      .catch(() => {
        if (!live) return;
        const fallback: AgentToday = { due: 0, decks: 0, top: null };
        cachedAgentToday = fallback;
        setT(fallback);
      });
    return () => {
      live = false;
    };
  }, [enabled]);
  return t;
}

function buildEmptyIdeas(today: AgentToday | null, t: ReturnType<typeof useI18n>["t"]): Idea[] {
  const due = today?.due ?? 0;
  return [
    ...(due ? [{ label: t("agent.empty.idea.planDue", { count: due }), say: t("agent.empty.idea.planDuePrompt"), hot: true, kind: "plan" as const }] : []),
    ...(today?.top ? [{ label: t("agent.empty.idea.quizMe", { deck: today.top }), say: t("agent.empty.idea.quizMePrompt", { deck: today.top }), kind: "quiz" as const }] : []),
    { label: t("agent.empty.idea.makeDeckFromFile"), file: true, kind: "file" as const },
    { label: t("agent.empty.idea.organizeDecks"), kind: "organize" as const },
    { label: t("agent.empty.idea.makeCardType"), say: t("agent.empty.idea.makeCardTypePrompt"), kind: "type" as const },
  ].slice(0, 3);
}

/**
 * Before the first message. An agent with a banner shows just that, in the middle, its edges fading into the page.
 * Otherwise, Quiet Presence: centered orb + avatar and display sans title above the composer, with up to three
 * quiet borderless action links below via EmptyStateLinks.
 */
export const EmptyState = memo(function EmptyState({
  today: todayProp,
  seedKey,
  onPickProfile,
  flipping = false,
  onFlipChange,
}: {
  onPick?(t: string): void;
  onFile?(): void;
  today?: AgentToday | null;
  seedKey?: string | null;
  onPickProfile?(id: string): void;
  flipping?: boolean;
  onFlipChange?(flipping: boolean): void;
}) {
  const { t } = useI18n();
  const profile = useContext(ProfileContext);
  const { profiles } = useAgentProfiles();
  const fetched = useAgentToday(todayProp === undefined);
  const today = todayProp !== undefined ? todayProp : fetched;
  const welcome = useAskWelcome({ today, seedKey: seedKey ?? null });
  const nextAfterBanner = useMemo(() => {
    if (!profile || !onPickProfile) return null;
    const avail = coinCycleProfiles(profiles);
    if (!avail.length) return null;
    const idx = avail.findIndex((p) => p.id === profile.id);
    const next = avail[(idx + 1) % avail.length];
    return next && next.id !== profile.id ? next : null;
  }, [profiles, profile, onPickProfile]);
  if (profile?.banner && profile.available && !flipping)
    return (
      <div className="my-auto w-full py-3" data-agent-empty>
        {nextAfterBanner && onPickProfile ? (
          <button
            type="button"
            onClick={() => onPickProfile(nextAfterBanner.id)}
            aria-label={t("agent.switcher.changeAria", { name: profile.name })}
            title={nextAfterBanner.name}
            className="block w-full cursor-pointer rounded-xl outline-ring focus-visible:outline-2"
          >
            <EtudeImg src={mediaUrl(profile.banner)} alt={profile.name} draggable={false} data-agent-banner={profile.id} className="agent-banner" />
          </button>
        ) : (
          <EtudeImg src={mediaUrl(profile.banner)} alt={profile.name} draggable={false} data-agent-banner={profile.id} className="agent-banner" />
        )}
      </div>
    );
  const unavailable = Boolean(profile && !profile.available);
  return (
    <div className="mt-auto flex w-full flex-col items-center gap-4 pb-[22px] text-center" data-ask-welcome={welcome.id}>
      {profile ? (
        <AgentCoin
          profile={profile}
          onPick={onPickProfile}
          onFlipChange={onFlipChange}
          size={68}
          avatarClassName="!shadow-none ring-2 ring-primary"
        />
      ) : (
        <Logo className="size-[56px]" />
      )}
      <h1 className="agent-empty-title max-w-full text-balance text-foreground">
        {welcome.subtitle}
      </h1>
      {unavailable && (
        <p className="mt-0.5 max-w-[46ch] text-[13.5px] leading-relaxed text-foreground/75" data-agent-bubble>
          {t("agent.profileUnavailable", { note: agentProfileNote(profile!.note, t) })}
        </p>
      )}
    </div>
  );
});

const IDEA_ICON = {
  plan: ListChecks,
  quiz: ListChecks,
  file: FileText,
  organize: Layers,
  type: Sparkles,
} as const;

/** Quiet borderless links tucked directly below the centered empty-state composer. */
export const EmptyStateLinks = memo(function EmptyStateLinks({ onPick, onFile, today }: { onPick(t: string): void; onFile(): void; today: AgentToday | null }) {
  const { t } = useI18n();
  const ideas = buildEmptyIdeas(today, t);
  if (!ideas.length) return null;
  return (
    <div className="mx-auto flex w-full max-w-[608px] flex-wrap items-center justify-center gap-x-5 gap-y-1.5 px-4 pt-3 pb-4 phone:gap-x-3.5 phone:px-3.5">
      {ideas.map(({ label, say, file, kind }) => {
        const Icon = IDEA_ICON[kind];
        return (
          <button
            key={label}
            type="button"
            data-suggestion
            onClick={() => (file ? onFile() : onPick(say ?? label))}
            className="inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] font-medium text-foreground/75 transition-colors outline-ring hover:text-primary focus-visible:outline-2 pointer-coarse:py-2"
          >
            <Icon className="size-3.5 shrink-0 opacity-85" strokeWidth={1.85} aria-hidden />
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );
});

export const AttachmentChip = memo(function AttachmentChip({ a, conv, onRemove }: { a: Attachment | { uploading: string; key: string }; conv?: string; onRemove?(): void }) {
  const { t, fmtNumber } = useI18n();
  const [zoom, setZoom] = useState(false);
  if ("uploading" in a)
    return (
      <span className="flex h-7 max-w-full items-center gap-1.5 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-2.5 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        <span className="truncate">{a.uploading}</span>
      </span>
    );
  const Icon = a.kind === "image" ? ImageIcon : a.kind === "anki" ? Package : FileText;
  const src = conv ? agentApi.attachmentUrl(conv, a.id) : null;
  // A picture shows itself: a thumbnail that opens full size, before sending and after.
  if (a.kind === "image" && src)
    return (
      <span data-agent-att="image" className="relative block size-16 shrink-0" title={a.name}>
        <button type="button" onClick={() => setZoom(true)} aria-label={t("agent.attach.previewAria", { name: a.name })} className="block size-full cursor-zoom-in overflow-hidden rounded-xl border bg-background outline-ring focus-visible:outline-2">
          <EtudeImg src={src} alt="" className="size-full object-cover" />
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} aria-label={t("agent.attach.removeAria", { name: a.name })} className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full border bg-card text-muted-foreground hover:text-foreground pointer-coarse:size-6">
            <X className="size-3" />
          </button>
        )}
        <Zoom open={zoom} src={src} alt={a.name} onClose={() => setZoom(false)} />
      </span>
    );
  return (
    <span className="flex h-7 max-w-full items-center gap-1.5 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] pr-1.5 pl-2.5 text-xs" title={a.name}>
      <Icon className="size-3.5 text-muted-foreground" />
      {a.kind === "pdf" && src ? (
        <a href={src} target="_blank" rel="noopener noreferrer" className="max-w-40 truncate hover:underline">{a.name}</a>
      ) : (
        <span className="max-w-40 truncate">{a.name}</span>
      )}
      <span className="text-muted-foreground">{a.pages ? t("agent.attach.pagesShort", { count: a.pages, n: fmtNumber(a.pages) }) : fmtBytes(a.bytes)}</span>
      {onRemove ? (
        <button onClick={onRemove} aria-label={t("agent.attach.removeAria", { name: a.name })} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
          <X className="size-3" />
        </button>
      ) : (
        <span className="w-1" />
      )}
    </span>
  );
});

const launchedOnce = new Set<string>();
const TTS_CHANGED_EVENT = "etude:tts-changed";
let stopActiveSpeech: (() => void) | null = null;

function useOneShotLaunch(enabled: boolean, key: string): [boolean, () => void] {
  const [anim, setAnim] = useState(() => enabled && !launchedOnce.has(key));
  useEffect(() => {
    if (!anim) return;
    const t = window.setTimeout(() => {
      launchedOnce.add(key);
      setAnim(false);
    }, 480);
    return () => window.clearTimeout(t);
  }, [anim, key]);
  const done = useCallback(() => {
    launchedOnce.add(key);
    setAnim(false);
  }, [key]);
  return [anim, done];
}

function assistantPlainText(c: AssistantContent): string {
  return c.items
    .filter((i) => i.type === "text")
    .map((i) => i.text)
    .join("\n\n")
    .trim();
}

function UserBubbleText({ text, you, steer }: { text: string; you: boolean; steer?: boolean }) {
  const parts = useMemo(() => splitQuotedMessage(text), [text]);
  return (
    <div
      data-agent-steer={steer ? "" : undefined}
      className={cn(
        "max-w-[85%] rounded-[20px] px-3.5 py-2 text-sm leading-normal whitespace-pre-wrap [overflow-wrap:anywhere]",
        you ? "mchat-you rounded-[20px] px-[14px] py-[9px] text-[14.5px] leading-[1.42]" : "bg-[var(--et-user-bg)] text-[var(--et-user-ink)]",
      )}
    >
      {parts ? (
        <div className="flex flex-col gap-1.5">
          <div className="achat-user-quote" data-agent-user-quote>
            <CornerDownRight className="mt-0.5 size-3.5 shrink-0 opacity-65" aria-hidden="true" />
            <Markdown className="achat-quote-md min-w-0 flex-1 whitespace-normal">{parts.quote}</Markdown>
          </div>
          <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{parts.body}</div>
        </div>
      ) : (
        text
      )}
    </div>
  );
}

const userActionCls = "grid size-7 shrink-0 place-items-center rounded-md transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2";

/** Copy and edit under one of the user's messages, shown on hover (always on touch). */
function UserActionsRow({ text, onEdit }: { text: string; onEdit?(): void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error(t("agent.message.copyFailed"));
    }
  };
  return (
    <div
      data-agent-user-actions
      className={cn(
        "-mr-1 -mt-1 flex min-h-7 items-center gap-0.5 text-xs text-muted-foreground transition-opacity",
        !copied && "opacity-0 group-focus-within/user:opacity-100 group-hover/user:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      <button type="button" onClick={() => void copy()} title={copied ? t("agent.message.copied") : t("agent.message.copy")} aria-label={copied ? t("agent.message.copied") : t("agent.message.copy")} data-agent-user-copy className={userActionCls}>
        {copied ? <Check className="size-3.5 text-primary" strokeWidth={2.2} /> : <Copy className="size-3.5" strokeWidth={1.85} />}
      </button>
      {onEdit && (
        <button type="button" onClick={onEdit} title={t("agent.message.edit")} aria-label={t("agent.message.edit")} data-agent-user-edit className={userActionCls}>
          <Pencil className="size-3.5" strokeWidth={1.85} />
        </button>
      )}
    </div>
  );
}

/** The user's message as an editable box. Sending takes the chat back to just before it; a quote it answered stays. */
function UserEditBox({ text, onCancel, onSend }: { text: string; onCancel(): void; onSend(text: string): void }) {
  const { t } = useI18n();
  const parts = useMemo(() => splitQuotedMessage(text), [text]);
  const [draft, setDraft] = useState(parts ? parts.body : text);
  const box = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  };
  useLayoutEffect(() => {
    fit();
    const el = box.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const words = draft.trim();
  const changed = words && (parts ? formatQuotedMessage(parts.quote, words) : words) !== text.trim();
  const send = () => {
    if (!words) return;
    if (!changed) return onCancel();
    onSend(parts ? formatQuotedMessage(parts.quote, words) : words);
  };
  return (
    <div data-agent-user-editing className="flex w-full max-w-[85%] flex-col gap-2 rounded-[20px] bg-[var(--et-user-bg)] px-3.5 py-2.5 text-[var(--et-user-ink)]">
      {parts && (
        <div className="achat-user-quote">
          <CornerDownRight className="mt-0.5 size-3.5 shrink-0 opacity-65" aria-hidden="true" />
          <Markdown className="achat-quote-md min-w-0 flex-1 whitespace-normal">{parts.quote}</Markdown>
        </div>
      )}
      <textarea
        ref={box}
        value={draft}
        rows={1}
        aria-label={t("agent.message.editAria")}
        onChange={(e) => {
          setDraft(e.target.value);
          fit();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          } else if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        className="w-full resize-none bg-transparent text-sm leading-normal outline-none [overflow-wrap:anywhere]"
      />
      <div className="flex items-center justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" className="h-7 rounded-full px-3" onClick={onCancel}>
          {t("agent.message.editCancel")}
        </Button>
        <Button type="button" size="sm" className="h-7 rounded-full px-3" disabled={!words} onClick={send}>
          {t("agent.message.editSend")}
        </Button>
      </div>
    </div>
  );
}

function UserMessageView({ m, conv, launch, onEdit }: { m: Message; conv: string; launch?: boolean; onEdit?(m: Message, text: string): boolean }) {
  const bubble = useContext(BubbleContext);
  const you = useContext(YouContext) || bubble;
  const c = m.content as UserContent;
  const [anim, finishAnim] = useOneShotLaunch(!!launch, `u:${m.id}`);
  const [editing, setEditing] = useState(false);
  // A reply that started meanwhile (onEdit gone) closes the box; what was typed there isn't kept.
  useEffect(() => {
    if (!onEdit) setEditing(false);
  }, [onEdit]);
  return (
    <div
      className={cn(anim && "agent-user-launch", "group/user flex flex-col items-end gap-1.5")}
      onAnimationEnd={anim ? finishAnim : undefined}
      data-agent-user
      data-agent-msg-id={String(m.id)}
    >
      {c.attachments?.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {c.attachments.map((a) => (
            <AttachmentChip key={a.id} a={a} conv={conv} />
          ))}
        </div>
      )}
      {editing && onEdit ? (
        <UserEditBox text={c.text ?? ""} onCancel={() => setEditing(false)} onSend={(text) => onEdit(m, text) && setEditing(false)} />
      ) : (
        <>
          {c.text && <UserBubbleText text={c.text} you={you} />}
          {c.text && <UserActionsRow text={c.text} onEdit={onEdit ? () => setEditing(true) : undefined} />}
        </>
      )}
    </div>
  );
}

function SteerBubble({ b, conv, live, you }: { b: Extract<Block, { kind: "steer" }>; conv: string; live: boolean; you: boolean }) {
  const [anim, finishAnim] = useOneShotLaunch(live, `s:${b.key}`);
  return (
    <div
      className={cn(anim && "agent-user-launch", "flex max-w-full flex-col items-end gap-1.5 self-end")}
      onAnimationEnd={anim ? finishAnim : undefined}
    >
      {b.attachments?.length ? (
        <div data-agent-steer-files className="flex flex-wrap justify-end gap-1.5">
          {b.attachments.map((a) => (
            <AttachmentChip key={a.id} a={a} conv={conv || undefined} />
          ))}
        </div>
      ) : null}
      {b.text && <UserBubbleText text={b.text} you={you} steer />}
    </div>
  );
}

function ReplyActionsRow({
  m,
  c,
  plain,
  bubble,
  last,
  undo,
  undoLabel,
  onUndo,
}: {
  m: Message;
  c: AssistantContent;
  plain: string;
  bubble: boolean;
  last?: boolean;
  undo: boolean;
  undoLabel: string;
  onUndo?(m: Message): void;
}) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [speakState, setSpeakState] = useState<"idle" | "loading" | "playing">("idle");
  const [ttsModel, setTtsModel] = useState<string | null>(() => getSavedTtsModel());
  const [ttsVoice, setTtsVoice] = useState<string | null>(() => getSavedTtsVoice());
  const [ttsOpen, setTtsOpen] = useState(false);
  const [speakOnSave, setSpeakOnSave] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speakSeqRef = useRef(0);
  const speakAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const sync = () => {
      setTtsModel(getSavedTtsModel());
      setTtsVoice(getSavedTtsVoice());
    };
    window.addEventListener(TTS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(TTS_CHANGED_EVENT, sync);
  }, []);

  const stopAudio = useCallback(() => {
    speakSeqRef.current += 1;
    speakAbortRef.current?.abort();
    speakAbortRef.current = null;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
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

  useEffect(() => {
    return () => {
      if (stopActiveSpeech === stopAudio) stopActiveSpeech = null;
      stopAudio();
    };
  }, [stopAudio]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plain);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error("Couldn't copy response");
    }
  };

  const speakWith = useCallback(
    async (model: string, voice: string | null) => {
      if (stopActiveSpeech && stopActiveSpeech !== stopAudio) stopActiveSpeech();
      stopAudio();
      const seq = ++speakSeqRef.current;
      stopActiveSpeech = stopAudio;
      if (model === DEVICE_TTS_ID) {
        if (typeof speechSynthesis === "undefined") {
          toast("Device speech isn't available here");
          return;
        }
        const u = new SpeechSynthesisUtterance(plain);
        u.onend = () => {
          if (seq === speakSeqRef.current) setSpeakState("idle");
        };
        u.onerror = () => {
          if (seq === speakSeqRef.current) setSpeakState("idle");
        };
        setSpeakState("playing");
        speechSynthesis.speak(u);
        return;
      }
      const ctl = new AbortController();
      speakAbortRef.current = ctl;
      setSpeakState("loading");
      try {
        const req: Parameters<typeof synthesizeSpeech>[0] & { signal?: AbortSignal } = {
          text: plain,
          model,
          voice,
          signal: ctl.signal,
        };
        const blob = await synthesizeSpeech(req);
        if (seq !== speakSeqRef.current || ctl.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          if (seq === speakSeqRef.current) stopAudio();
        };
        audio.onerror = () => {
          if (seq !== speakSeqRef.current) return;
          stopAudio();
          toast.error("Couldn't play audio");
        };
        setSpeakState("playing");
        await audio.play();
        if (seq !== speakSeqRef.current) {
          audio.onended = null;
          audio.onerror = null;
          audio.pause();
          audio.src = "";
          if (audioRef.current === audio) audioRef.current = null;
          if (audioUrlRef.current === url) {
            URL.revokeObjectURL(url);
            audioUrlRef.current = null;
          }
        }
      } catch (e) {
        if (seq !== speakSeqRef.current || ctl.signal.aborted) return;
        stopAudio();
        const err = e as Error & { needsKey?: boolean };
        if (err.name === "AbortError") return;
        if (err.needsKey) {
          toast.error("Add your OpenRouter API key for AI voices");
          setSpeakOnSave(true);
          setTtsOpen(true);
        } else if (asksAiConsent() && consentProvider(e)) {
          setSpeakOnSave(true);
          setTtsOpen(true);
        } else {
          toast.error("Read aloud failed", { description: err.message });
        }
      } finally {
        if (speakAbortRef.current === ctl) speakAbortRef.current = null;
      }
    },
    [plain, stopAudio],
  );

  const toggleSpeak = () => {
    if (speakState !== "idle") {
      stopAudio();
      return;
    }
    const model = getSavedTtsModel();
    const voice = getSavedTtsVoice();
    if (!model) {
      setSpeakOnSave(true);
      setTtsOpen(true);
      return;
    }
    void speakWith(model, voice);
  };

  const keepVisible = last || speakState !== "idle" || copied;

  return (
    <>
      <div
        className={cn(
          "-ml-1.5 flex min-h-7 min-w-0 flex-wrap items-center gap-0.5 text-xs text-muted-foreground transition-opacity",
          bubble && "mchat-b ml-0 w-fit max-w-[88%] self-start px-1 py-0.5",
          !keepVisible && "opacity-0 group-focus-within/reply:opacity-100 group-hover/reply:opacity-100 pointer-coarse:opacity-100",
        )}
      >
        {plain && (
          <button
            type="button"
            onClick={() => void handleCopy()}
            title={copied ? "Copied" : "Copy response"}
            aria-label={copied ? "Copied" : "Copy response"}
            data-agent-copy
            className="grid size-7 shrink-0 place-items-center rounded-md transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2"
          >
            {copied ? <Check className="size-3.5 text-primary" strokeWidth={2.2} /> : <Copy className="size-3.5" strokeWidth={1.85} />}
          </button>
        )}
        {plain && (
          <button
            type="button"
            onClick={toggleSpeak}
            onContextMenu={(e) => {
              e.preventDefault();
              setSpeakOnSave(false);
              setTtsOpen(true);
            }}
            title={speakState !== "idle" ? "Stop reading aloud" : "Read aloud (right-click for voice settings)"}
            aria-label={speakState !== "idle" ? "Stop reading aloud" : "Read aloud"}
            data-agent-speak
            className={cn(
              "grid size-7 shrink-0 place-items-center rounded-md transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2",
              speakState !== "idle" && "text-primary hover:text-primary",
            )}
          >
            {speakState === "loading" ? (
              <Loader2 className="size-3.5 animate-spin" strokeWidth={2} />
            ) : speakState === "playing" ? (
              <VolumeX className="size-[15px]" strokeWidth={1.9} />
            ) : (
              <Volume2 className="size-[15px]" strokeWidth={1.85} />
            )}
          </button>
        )}
        {undo ? (
          <button type="button" onClick={() => onUndo?.(m)} title={undoLabel} className="ml-0.5 flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2">
            <RotateCcw className="size-3 shrink-0" />
            <span className="truncate">{undoLabel}</span>
          </button>
        ) : c.changed && m.undone ? (
          <span className="px-1.5">{c.changes?.length ? t("agent.undo.undoneWithList", { list: c.changes.join(", ") }) : t("agent.undo.undone")}</span>
        ) : null}
      </div>
      {ttsOpen && (
        <ReadAloudDialog
          open={ttsOpen}
          selectedModel={ttsModel}
          selectedVoice={ttsVoice}
          speakOnPick={speakOnSave}
          onSave={(model, voice) => {
            saveTtsModel(model);
            saveTtsVoice(voice);
            setTtsModel(model);
            setTtsVoice(voice);
            window.dispatchEvent(new Event(TTS_CHANGED_EVENT));
            if (speakOnSave) void speakWith(model, voice);
          }}
          onClose={() => setTtsOpen(false)}
        />
      )}
    </>
  );
}

function AssistantMessageView({ m, conv, last, onUndo }: { m: Message; conv: string; last?: boolean; onUndo?(m: Message): void }) {
  const { t } = useI18n();
  const bubble = useContext(BubbleContext);
  const c = m.content as AssistantContent;
  const host = useContext(RichContext);
  const mine = useMemo(() => ({ ...host, conv, message: m.id }), [host, conv, m.id]);
  const cites = useMemo(() => citations(c.items.flatMap((i) => (i.type === "text" ? [i.text] : []))), [c.items]);
  const plain = useMemo(() => assistantPlainText(c), [c]);
  const undoLabel = c.changes?.length ? t("agent.undo.summary", { summary: undoSummary(c.changes) }) : t("agent.undo.theseChanges");
  const undo = Boolean(c.changed && !m.undone && m.canUndo);
  const showActions = Boolean(plain || undo || (c.changed && m.undone));
  return (
    <RichContext.Provider value={mine}>
    <div className={cn("group/reply flex flex-col", bubble ? "gap-2.5" : "gap-1.5")} data-agent-reply>
      <Said
        below={showActions && (
          <ReplyActionsRow m={m} c={c} plain={plain} bubble={bubble} last={last} undo={undo} undoLabel={undoLabel} onUndo={onUndo} />
        )}
      >
        {c.deferredWork ? <DeferredItems key={`${conv}:${m.id}:${m.created}`} message={m} items={c.items} /> : <Items items={c.items} />}
        <SourceList items={cites} />
        {c.error &&
          (isChatGptReauthError(c.error) ? (
            <ChatGptReauthNotice message={c.error} bubble={bubble} />
          ) : (
            <div className={cn("rounded-[14px] border border-destructive/40 px-3 py-2 text-[13px] text-destructive", bubble && "max-w-[88%] self-start bg-card")}>{c.error}</div>
          ))}
        {c.stopped && <div className={cn("text-[13px] text-muted-foreground", bubble && "mchat-b self-start px-3 py-1.5")}>{t("agent.status.stopped")}</div>}
        {c.cut && <div data-agent-cut className={cn("text-[13px] text-muted-foreground", bubble && "mchat-b self-start px-3 py-1.5")}>{t("agent.status.cut")}</div>}
      </Said>
    </div>
    </RichContext.Provider>
  );
}

export const MessageView = memo(function MessageView({ m, conv, last, launch, onUndo, onEdit }: { m: Message; conv: string; last?: boolean; launch?: boolean; groups?: ModelGroup[]; onUndo?(m: Message): void; onEdit?(m: Message, text: string): boolean }) {
  if (m.role === "user") return <UserMessageView m={m} conv={conv} launch={launch} onEdit={onEdit} />;
  return <AssistantMessageView m={m} conv={conv} last={last} onUndo={onUndo} />;
});

type AnswerTool = (item: ToolItem, allow: boolean, optionId?: string) => Promise<boolean>;

export const LiveView = memo(function LiveView({ live, onAnswer }: { live: Live; onAnswer: AnswerTool }) {
  const { t } = useI18n();
  const bubble = useContext(BubbleContext);
  const waiting = live.items.some((i) => i.type === "tool" && i.status === "waiting");
  const running = live.items.some((i) => i.type === "tool" && i.status === "running" && !i.lookup);
  const lastIsText = live.items[live.items.length - 1]?.type === "text";
  return (
    <div className={cn("flex flex-col", bubble ? "gap-2.5" : "gap-1.5")}>
      <Said>
        <Items items={live.items} onAnswer={onAnswer} live />
      {live.error &&
        (isChatGptReauthError(live.error) ? (
          <ChatGptReauthNotice message={live.error} bubble={bubble} />
        ) : (
          <div className={cn("rounded-[14px] border border-destructive/40 px-3 py-2 text-[13px] text-destructive", bubble && "max-w-[88%] self-start bg-card")}>{live.error}</div>
        ))}
      {live.lost && <div data-agent-lost className={cn("text-[13px] text-muted-foreground", bubble && "mchat-b self-start px-3 py-1.5")}>{t("agent.status.lost")}</div>}
      {!live.lost && !waiting && !running && !lastIsText && (
        <div data-mbub={bubble ? "" : undefined} className={cn("flex h-7 items-center gap-2 text-[13px] text-muted-foreground", bubble && "mchat-b h-9 self-start px-3.5")}>
          <Loader2 className="size-3.5 animate-spin" />
          {live.items.some((i) => i.type !== "text") ? t("agent.status.working") : t("agent.status.thinking")}
        </div>
      )}
      </Said>
    </div>
  );
});

/** Memoized rich-text block so completed text runs skip re-segmenting when newer tool/text items stream in. */
const RichTextBlock = memo(function RichTextBlock({ text, live, bubble }: { text: string; live: boolean; bubble: boolean }) {
  const segs = useMemo(() => richSegments(text, live), [text, live]);
  return (
    <>
      {segs.map((seg, k) =>
        seg.kind !== "md" ? (
          <div key={k} data-agent-rich={seg.kind} className={cn("achat-rich", seg.kind === "sticker" || seg.kind === "media" ? "self-start" : "self-stretch")}>
            <RichBlock seg={seg} />
          </div>
        ) : bubble ? (
          <div key={k} data-mbub className="mchat-b max-w-[88%] self-start px-[14px] py-[3px]">
            <RichMarkdown className="agent-prose text-[14.5px]" text={seg.text} live={live && k === segs.length - 1} />
          </div>
        ) : (
          <RichMarkdown key={k} className="agent-prose" text={seg.text} live={live && k === segs.length - 1} />
        ),
      )}
    </>
  );
});

/** SmoothFold mounts this only on disclosure, including a lone thought outside a work group. */
function WorkRequest({ load }: { load(): void }) {
  const { t } = useI18n();
  useEffect(load, [load]);
  return <span role="status" className="text-xs text-muted-foreground">{t("decks.common.loading")}</span>;
}

function DeferredItems({ message, items }: { message: Message; items: Item[] }) {
  const { t } = useI18n();
  const [resolved, setResolved] = useState<Item[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  const load = useCallback(() => {
    if (request.current) return;
    const ctl = request.current = new AbortController();
    setError(null);
    agentApi.work(message.conversationId, message.id, message.created, ctl.signal).then((work) => {
      if (ctl.signal.aborted) return;
      setResolved(items.map((item, i) => work.items[i] ?? item));
    }).catch((e: Error) => {
      if (ctl.signal.aborted) return;
      request.current = null;
      setError(e);
    });
  }, [message, items]);
  const pending = error ? (
    <div role="alert" className="text-xs text-muted-foreground">
      {error.message} <button type="button" className="underline" onClick={load}>{t("compose.retry")}</button>
    </div>
  ) : <WorkRequest load={load} />;
  return <Items items={resolved ?? items} pending={resolved ? undefined : pending} />;
}

export const Items = memo(function Items({ items, onAnswer, live = false, pending }: { items: Item[]; onAnswer?: AnswerTool; live?: boolean; pending?: React.ReactNode }) {
  const bubble = useContext(BubbleContext);
  const you = useContext(YouContext) || bubble;
  const rich = useContext(RichContext);
  const canConfirm = live && !!onAnswer;
  const { plans, segments, lastTextKey } = useMemo(() => {
    // The plan stands apart: above the reply once it's done, and in the bar over the message box while it's written.
    const blocksAll = blocks(items, canConfirm);
    const plans = live ? [] : blocksAll.filter((b) => b.kind === "plan");
    const all = blocksAll.filter((b) => b.kind !== "plan");
    let lastTextKey: string | null = null;
    if (live) {
      for (let i = all.length - 1; i >= 0; i--) {
        if (all[i].kind === "text") {
          lastTextKey = all[i].key;
          break;
        }
      }
    }
    // While streaming, every block renders inline in order. Once finished, each contiguous run of work
    // (thoughts, tool groups, navigation rows) folds into one collapsible row, while every assistant text
    // and user steer stays visible right where it landed.
    const segments: DisplaySegment<Block>[] = live
      ? all.map((block) => ({ kind: "block", block }))
      : foldWorkBlocks(all);
    return { plans, segments, lastTextKey };
  }, [items, canConfirm, live]);
  const render = useCallback(
    (b: Block) =>
        b.kind === "thought" ? (
          <ThoughtRow key={b.key} text={b.text} ms={b.ms} live={live && b.last} pending={pending} />
        ) : b.kind === "plan" ? (
          bubble ? (
            <div key={b.key} data-mbub className="mchat-b max-w-[88%] self-start px-3 py-2">
              <PlanCard entries={b.entries} />
            </div>
          ) : (
            <PlanCard key={b.key} entries={b.entries} />
          )
        ) : b.kind === "text" ? (
          // Text in balloons; a widget, chart, picture or voice note the reply shows stands between them.
          <RichTextBlock key={b.key} text={b.text} live={live && b.key === lastTextKey} bubble={bubble} />
        ) : b.kind === "steer" ? (
          // What the user sent mid-reply, where it landed: their own balloon, on their side.
          <SteerBubble key={b.key} b={b} conv={rich.conv} live={live} you={you} />
        ) : b.kind === "ui" ? (
          bubble ? (
            <div key={b.key} data-mbub className="mchat-b max-w-[88%] self-start px-3 py-1">
              <NavRow path={b.item.path!} />
            </div>
          ) : (
            <NavRow key={b.key} path={b.item.path!} />
          )
        ) : b.kind === "confirm" ? (
          bubble ? (
            <div key={b.key} data-mbub className="mchat-b self-stretch">
              {b.item.options ? <PermissionCard item={b.item} onAnswer={onAnswer!} /> : <ConfirmCard item={b.item} onAnswer={onAnswer!} />}
            </div>
          ) : (
            b.item.options ? <PermissionCard key={b.key} item={b.item} onAnswer={onAnswer!} /> : <ConfirmCard key={b.key} item={b.item} onAnswer={onAnswer!} />
          )
        ) : bubble ? (
          <div key={b.key} data-mbub className="mchat-b max-w-[88%] self-start px-3 py-1">
            <ToolGroup tools={b.tools} live={live} />
          </div>
        ) : (
          <ToolGroup key={b.key} tools={b.tools} live={live} />
        ),
    [live, lastTextKey, bubble, you, rich.conv, onAnswer, pending],
  );
  return (
    <>
      {plans.map(render)}
      {segments.map((seg) =>
        seg.kind === "work" ? (
          <WorkFold key={seg.key} blocks={seg.blocks} render={render} pending={pending} />
        ) : (
          render(seg.block)
        ),
      )}
    </>
  );
});

/** The work behind a finished answer, folded: one row that opens to every thought and step. */
export const WorkFold = memo(function WorkFold({ blocks: work, render, pending }: { blocks: Block[]; render(b: Block): React.ReactNode; pending?: React.ReactNode }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const bubble = useContext(BubbleContext);
  const tools = work.flatMap((b) => (b.kind === "tools" ? b.tools : b.kind === "confirm" ? [b.item] : []));
  const thoughts = work.filter((b) => b.kind === "thought");
  const ms = thoughts.reduce((n, b) => n + (b.kind === "thought" ? b.ms : 0), 0);
  const summary = tools.length
    ? t("agent.work.workedSteps", { count: tools.length, n: fmtNumber(tools.length) })
    : ms >= 1000
      ? t("agent.work.workedThoughtsSeconds", { count: thoughts.length, n: fmtNumber(thoughts.length), seconds: fmtNumber(Math.round(ms / 1000)) })
      : t("agent.work.workedThoughts", { count: thoughts.length, n: fmtNumber(thoughts.length) });
  const row = (
    <RowShell onClick={() => setOpen((o) => !o)} expanded={open}>
      <span className="truncate" data-agent-work>
        {summary}
      </span>
      <Chevron open={open} />
    </RowShell>
  );
  return (
    <div className="flex flex-col">
      {bubble ? <div data-mbub className="mchat-b max-w-[88%] self-start px-3 py-1">{row}</div> : row}
      <SmoothFold open={open}>
        {() => <div className="mt-0.5 ml-[0.45rem] flex flex-col gap-1.5 border-l pl-2.5">{pending ?? work.map(render)}</div>}
      </SmoothFold>
    </div>
  );
});

/** One leading-icon row: the shape tool groups and navigation rows share. */
function RowShell({ icon, children, trailing, onClick, expanded }: { icon?: React.ReactNode; children: React.ReactNode; trailing?: React.ReactNode; onClick?(): void; expanded?: boolean }) {
  const inner = (
    <>
      {icon && <span className="flex size-4 shrink-0 items-center justify-center">{icon}</span>}
      <span className="flex min-w-0 flex-1 items-center gap-1.5">{children}</span>
      {trailing}
    </>
  );
  const cls = "-ml-1.5 flex h-7 w-[calc(100%+0.375rem)] min-w-0 items-center gap-2 rounded-[10px] px-1.5 text-left text-[13px] text-muted-foreground";
  return onClick ? (
    <button type="button" onClick={onClick} aria-expanded={expanded} className={cn(cls, "transition-colors hover:bg-accent/60 hover:text-foreground")}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

const Chevron = ({ open }: { open: boolean }) => <ChevronRight className={cn("size-3.5 shrink-0 transition-transform duration-200 ease-[var(--et-liquid-spring)]", open && "rotate-90")} />;

export const ToolGroup = memo(
  function ToolGroup({ tools, live }: { tools: ToolItem[]; live: boolean }) {
    const { t, fmtNumber } = useI18n();
    const [open, setOpen] = useState(false);
    const current = tools.find((t) => t.status === "running");
    if (current && live) {
      return (
        <RowShell icon={<Loader2 className="size-3.5 animate-spin" />}>
          <span className="shrink-0">{toolVerb(current, true)}</span>
          <code className="min-w-0 truncate font-mono text-xs text-foreground/75">{toolLabel(current)}</code>
          <span className="shrink-0">…</span>
        </RowShell>
      );
    }
    if (tools.length === 1) return <ToolRow item={tools[0]} />;
    const failed = tools.filter((t) => t.status === "error").length;
    const denied = tools.filter((t) => t.status === "denied").length;
    const icon = failed ? <X className="size-3.5 text-destructive" /> : <Check className="size-3.5" />;
    return (
      <div>
        <RowShell icon={icon} onClick={() => setOpen((o) => !o)} expanded={open} trailing={<Chevron open={open} />}>
          <span className="truncate">
            {t("agent.tools.steps", { count: tools.length, n: fmtNumber(tools.length) })}
            {failed ? <span className="text-destructive"> · {t("agent.tools.failed", { count: failed, n: fmtNumber(failed) })}</span> : null}
            {denied ? ` · ${t("agent.tools.notRun", { count: denied, n: fmtNumber(denied) })}` : null}
          </span>
        </RowShell>
        <SmoothFold open={open}>
          {() => (
            <div className="mt-0.5 ml-[0.45rem] flex flex-col border-l pl-2.5">
              {tools.map((tool) => (
                <ToolRow key={tool.id} item={tool} />
              ))}
            </div>
          )}
        </SmoothFold>
      </div>
    );
  },
  (prev, next) => prev.live === next.live && prev.tools.length === next.tools.length && prev.tools.every((t, i) => t === next.tools[i]),
);

export const ToolRow = memo(function ToolRow({ item }: { item: ToolItem }) {
  useI18n();
  const [open, setOpen] = useState(false);
  const Icon = item.status === "running" ? Loader2 : item.status === "denied" ? Ban : item.status === "error" ? X : Check;
  const icon = <Icon className={cn("size-3.5", item.status === "running" && "animate-spin", item.status === "error" && "text-destructive")} />;
  const body = (
    <>
      <span className="shrink-0">{toolVerb(item)}</span>
      <code className="min-w-0 truncate font-mono text-xs text-foreground/75">{toolLabel(item)}</code>
    </>
  );
  const diffs = item.diffs ?? [];
  const diffEntries = useMemo(() => diffs.map((d) => ({ diff: d, lines: lineDiff(d.oldText, d.newText, 3, d.startLine ?? 1) })), [diffs]);
  const extraOutput = useMemo(() => {
    if (!item.output) return "";
    if (!diffs.length) return item.output;
    const placeholders = new Set(diffs.map((d) => `${d.path} changed`));
    return item.output.split("\n").filter((l) => !placeholders.has(l)).join("\n").trim();
  }, [item.output, diffs]);
  if (!item.output && !diffs.length) return <RowShell icon={icon}>{body}</RowShell>;
  return (
    <div>
      <RowShell icon={icon} onClick={() => setOpen((o) => !o)} expanded={open} trailing={<>{diffEntries.length > 0 && <DiffCount entries={diffEntries} />}<Chevron open={open} /></>}>
        {body}
      </RowShell>
      <SmoothFold open={open}>
        {() =>
          diffEntries.length ? (
            <div className="mt-1 mb-1 flex flex-col gap-1.5">
              {diffEntries.map(({ diff, lines }, i) => (
                <DiffView key={`${diff.path}.${i}`} diff={diff} lines={lines} />
              ))}
              {extraOutput && (
                <pre className="max-h-64 overflow-auto rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-3 py-2 font-mono text-[11.5px] whitespace-pre-wrap">{extraOutput}</pre>
              )}
            </div>
          ) : (
            <pre className="mt-1 mb-1 max-h-64 overflow-auto rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-3 py-2 font-mono text-[11.5px] whitespace-pre-wrap">{item.output}</pre>
          )
        }
      </SmoothFold>
    </div>
  );
});

/** "+12 −3" for the files a step changed. */
function DiffCount({ entries }: { entries: { diff: FileDiff; lines: DiffLine[] }[] }) {
  const { added, removed } = useMemo(
    () =>
      entries.reduce(
        (n, { lines }) => {
          const c = diffCounts(lines);
          return { added: n.added + c.added, removed: n.removed + c.removed };
        },
        { added: 0, removed: 0 },
      ),
    [entries],
  );
  return (
    <span className="shrink-0 font-mono text-[11px] tabular-nums" data-agent-diff-count>
      <span className="text-[var(--diff-add,oklch(0.6_0.15_150))]">+{added}</span> <span className="text-destructive">−{removed}</span>
    </span>
  );
}

/** One changed file: its path, then the changed lines with a little context, as a unified diff. */
export function DiffView({ diff, lines: precomputed }: { diff: FileDiff; lines?: DiffLine[] }) {
  const { t, fmtNumber } = useI18n();
  const lines = useMemo(() => precomputed ?? lineDiff(diff.oldText, diff.newText, 3, diff.startLine ?? 1), [precomputed, diff.oldText, diff.newText, diff.startLine]);
  const slash = Math.max(diff.path.lastIndexOf("/"), diff.path.lastIndexOf("\\"));
  const counts = diffCounts(lines);
  return (
    <div className="overflow-hidden rounded-[14px] border border-[var(--et-tile-border)]" data-agent-diff={diff.path}>
      <div className="flex min-w-0 items-center gap-2 border-b border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-2.5 py-1 text-[12px]" title={diff.path}>
        <span className="min-w-0 flex-1 truncate">
          {slash >= 0 && <span className="text-muted-foreground">{diff.path.slice(0, slash + 1)}</span>}
          <span className="font-medium text-foreground">{diff.path.slice(slash + 1)}</span>
        </span>
        {diff.oldText === null && <span className="shrink-0 text-[11px] text-muted-foreground">{t("agent.diff.newFile")}</span>}
        <span className="shrink-0 font-mono text-[11px] tabular-nums">
          <span className="text-[var(--diff-add,oklch(0.6_0.15_150))]">+{counts.added}</span> <span className="text-destructive">−{counts.removed}</span>
        </span>
      </div>
      <div className="max-h-80 overflow-auto font-mono text-[11.5px] leading-[1.5]">
        {lines.length === 0 ? (
          <div className="px-2.5 py-1.5 text-muted-foreground">{t("agent.diff.noChanges")}</div>
        ) : (
          lines.map((l, i) =>
            l.kind === "gap" ? (
              <div key={i} className="bg-muted/60 px-2.5 py-0.5 text-[11px] text-muted-foreground select-none">
                {t("agent.diff.unchanged", { count: Number(l.text), n: fmtNumber(Number(l.text)) })}
              </div>
            ) : (
              <div
                key={i}
                data-diff-line={l.kind}
                className={cn(
                  "flex min-w-max whitespace-pre",
                  l.kind === "add" && "bg-[color-mix(in_oklab,var(--background),oklch(0.65_0.17_150)_16%)]",
                  l.kind === "del" && "bg-[color-mix(in_oklab,var(--background),var(--destructive)_14%)]",
                )}
              >
                <span className="w-10 shrink-0 pr-1.5 text-right text-muted-foreground/70 select-none">{l.kind === "add" ? l.b : l.a}</span>
                <span className="w-4 shrink-0 text-center text-muted-foreground select-none">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}</span>
                <span className="pr-3">{l.text || " "}</span>
              </div>
            ),
          )
        )}
        {diff.cut && <div className="px-2.5 py-1 text-[11px] text-muted-foreground">{t("agent.diff.cut")}</div>}
      </div>
    </div>
  );
}

function PlanStep({ e, live }: { e: PlanEntry; live?: boolean }) {
  const Icon = e.status === "completed" ? Check : e.status === "in_progress" ? (live ? Loader2 : CircleDot) : Circle;
  return (
    <li className="flex items-start gap-2" data-plan-step={e.status}>
      <Icon className={cn("mt-[3px] size-3.5 shrink-0", e.status === "completed" ? "text-muted-foreground" : e.status === "in_progress" ? "text-primary" : "text-muted-foreground/60", e.status === "in_progress" && live && "animate-spin")} />
      <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", e.status === "completed" ? "text-muted-foreground line-through decoration-muted-foreground/40" : e.status === "in_progress" ? "font-medium text-foreground" : "text-foreground/85")}>{e.content}</span>
    </li>
  );
}

/** A reply's plan, done: every step with how it ended. */
export function PlanCard({ entries }: { entries: PlanEntry[] }) {
  const { t, fmtNumber } = useI18n();
  const { done, total } = planProgress(entries);
  return (
    <div className="agent-rise rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-3 py-2 text-[13px]" data-agent-plan>
      <div className="mb-1.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
        <ListChecks className="size-3.5" />
        <span>{t("agent.plan.title")}</span>
        <span className="tabular-nums">· {t("agent.plan.progress", { done: fmtNumber(done), total: fmtNumber(total) })}</span>
      </div>
      <ol className="flex flex-col gap-1">
        {entries.map((e, i) => (
          <PlanStep key={i} e={e} />
        ))}
      </ol>
    </div>
  );
}

/** The plan of the reply being written, pinned over the message box: how far it got and the step it's on; opens to the whole list. */
export function PlanBar({ entries }: { entries: PlanEntry[] }) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState(false);
  const { done, total, current } = planProgress(entries);
  return (
    <div data-agent-plan-bar className="mb-2 overflow-hidden rounded-2xl border border-border/80 bg-card/85 text-[12.5px] text-muted-foreground shadow-xs backdrop-blur-sm">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-3 py-1.5 text-left transition-colors hover:bg-accent/50">
        <ListChecks className="size-3.5 shrink-0 text-primary" aria-hidden />
        <span className="shrink-0 font-medium text-foreground/90">{t("agent.plan.title")}</span>
        <span className="shrink-0 tabular-nums">{t("agent.plan.progress", { done: fmtNumber(done), total: fmtNumber(total) })}</span>
        {current && !open ? (
          <>
            <span aria-hidden className="opacity-45">·</span>
            <span className="min-w-0 flex-1 truncate text-foreground/80">{current.content}</span>
          </>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <ChevronDown className={cn("size-3.5 shrink-0 opacity-60 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div className="h-0.5 bg-border/50">
        <div className="h-full bg-primary/70 transition-[width] duration-300" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
      </div>
      <UiSmoothFold open={open} unmountWhenClosed>
        <ol className="flex max-h-56 flex-col gap-1 overflow-auto px-3 py-2 text-[12.5px]">
          {entries.map((e, i) => (
            <PlanStep key={i} e={e} live />
          ))}
        </ol>
      </UiSmoothFold>
    </div>
  );
}

export const NavRow = memo(function NavRow({ path }: { path: string }) {
  useI18n();
  const { verb, name } = pageLabel(path);
  return (
    <RowShell icon={<CornerDownRight className="size-3.5" />}>
      <span className="shrink-0">{verb}</span>
      <button type="button" onClick={() => navigate(path)} className="min-w-0 truncate font-medium text-foreground underline-offset-2 hover:underline">
        {name}
      </button>
    </RowShell>
  );
});

/** The target's name in bold, where it appears in the sentence. */
function emphasize(text: string, target?: string) {
  const parts = splitEmphasis(text, target);
  if (!parts) return text;
  return (
    <>
      {parts[0]}
      <strong className="font-semibold">{parts[1]}</strong>
      {parts[2]}
    </>
  );
}

/** Black or white text, whichever reads better on the theme's --destructive (light reds on dark themes need black). */
function useDangerText() {
  return useReadableOn("--destructive");
}

function useToolAnswer(item: ToolItem, onAnswer: AnswerTool) {
  const [sent, setSent] = useState(false);
  const answer = async (allow: boolean, optionId?: string) => {
    setSent(true);
    if (!(await onAnswer(item, allow, optionId))) setSent(false);
  };
  return { sent, answer };
}

export function ConfirmCard({ item, onAnswer }: { item: ToolItem; onAnswer: AnswerTool }) {
  const { t } = useI18n();
  const { sent, answer } = useToolAnswer(item, onAnswer);
  const dangerText = useDangerText();
  const [open, setOpen] = useState(true);
  const label = item.label.replace(/^etude /, "").replace(/ --yes\b/, "");
  const summary = item.summary ?? t("agent.confirm.runsFallback", { command: label });
  const affected = previewList(item.preview);
  const bubble = useContext(BubbleContext);
  return (
    <div className={cn("p-4", !bubble && "rounded-[20px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]")} role="alertdialog" aria-label={t("agent.confirm.ariaLabel")} aria-describedby={`cf-${item.id}`}>
      <p id={`cf-${item.id}`} className="text-sm leading-snug text-pretty text-foreground">
        {emphasize(summary.replace(/(\d) /g, "$1\u00a0").replace(/, (\d)/g, ",\u00a0$1"), item.target)}
      </p>
      <p className="mt-1 text-[13px] text-foreground/75">{t("agent.confirm.canUndo")}</p>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-2.5 -ml-0.5 flex items-center gap-1 rounded-sm px-0.5 text-[13px] text-foreground/75 hover:text-foreground">
        <Chevron open={open} />
        {t("agent.confirm.details")}
      </button>
      <UiSmoothFold open={open} unmountWhenClosed>
        <div className="flex flex-col gap-1.5 pt-1.5">
          {affected ? (
            <div className="rounded-lg bg-muted px-2.5 py-1.5 text-xs">
              <div className="text-foreground/80">{affected.label}</div>
              <ul className="mt-0.5 flex max-h-40 flex-col overflow-auto">
                {affected.names.map((n) => (
                  <li key={n} className="truncate text-foreground" title={n}>
                    {n.split("::").join(" › ")}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            item.preview && <pre className="max-h-40 overflow-auto rounded-lg bg-muted px-2 py-1.5 font-mono text-[11px] break-words whitespace-pre-wrap text-foreground/80">{item.preview}</pre>
          )}
          <code className="block rounded-lg bg-muted px-2.5 py-1.5 font-mono text-[11.5px] break-all text-foreground/90">{label}</code>
        </div>
      </UiSmoothFold>
      <div className="mt-3 flex justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={sent} onClick={() => answer(false)}>
          {t("agent.confirm.cancel")}
        </Button>
        <Button size="sm" variant="destructive" disabled={sent} className="bg-destructive hover:bg-destructive/90 dark:bg-destructive" style={{ color: dangerText }} onClick={() => answer(true)}>
          {item.action ?? t("agent.confirm.run")}
        </Button>
      </div>
    </div>
  );
}

/** An external agent asking before a step: what it wants to do, and its own options as buttons. */
export function PermissionCard({ item, onAnswer }: { item: ToolItem; onAnswer: AnswerTool }) {
  const { t } = useI18n();
  const { sent, answer } = useToolAnswer(item, onAnswer);
  const [open, setOpen] = useState(false);
  const bubble = useContext(BubbleContext);
  const options = item.options ?? [];
  const pick = (o: { id: string; kind: string }) => answer(o.kind.startsWith("allow"), o.id);
  return (
    <div className={cn("p-4", !bubble && "rounded-[20px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]")} role="alertdialog" aria-label={t("agent.permission.cardAria")} aria-describedby={`pm-${item.id}`} data-agent-permission>
      <p id={`pm-${item.id}`} className="text-sm leading-snug text-pretty text-foreground">
        {emphasize(item.summary ?? t("agent.permission.runFallback", { label: item.label }), item.target)}
      </p>
      {item.preview && (
        <>
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="mt-2.5 -ml-0.5 flex items-center gap-1 rounded-sm px-0.5 text-[13px] text-foreground/75 hover:text-foreground">
            <Chevron open={open} />
            {t("agent.confirm.details")}
          </button>
          <UiSmoothFold open={open} unmountWhenClosed>
            <div className="pt-1.5">
              <pre className="max-h-40 overflow-auto rounded-lg bg-muted px-2 py-1.5 font-mono text-[11px] break-words whitespace-pre-wrap text-foreground/80">{item.preview}</pre>
            </div>
          </UiSmoothFold>
        </>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {options.map((o) => (
          <Button key={o.id} size="sm" variant={o.kind.startsWith("allow") ? (o.kind === "allow_once" ? "default" : "outline") : "ghost"} disabled={sent} onClick={() => pick(o)}>
            {o.name}
          </Button>
        ))}
      </div>
    </div>
  );
}

export const ModelPicker = memo(function ModelPicker({ models, value, onPick, side = "top", className, placeholder, onReload }: { models: { groups: ModelGroup[]; default: string | null } | null; value: string | null; onPick(ref: string): void; side?: "top" | "bottom"; className?: string; placeholder?: string; /** Fetches the providers' model lists again. */ onReload?: () => Promise<unknown> }) {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const groups = models?.groups ?? [];
  const label = useMemo(() => (placeholder && !value && !models?.default ? placeholder : modelLabel(value ?? models?.default ?? null, groups)), [value, models, placeholder, locale]);
  if (!models) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("agent.model.ariaLabel")}
          className={cn("group/model flex h-7 max-w-[12rem] min-w-0 items-center gap-0.5 rounded-md px-2 text-[13px] text-foreground/80 transition-colors outline-ring hover:bg-accent/70 hover:text-foreground focus-visible:outline-2 data-[state=open]:text-foreground pointer-coarse:h-9", className)}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-80 transition-opacity group-hover/model:opacity-100 group-focus-visible/model:opacity-100 group-data-[state=open]/model:opacity-100 pointer-coarse:opacity-100" />
        </button>
      </PopoverTrigger>
      <PopoverContent align={side === "top" ? "end" : "start"} side={side} sideOffset={8} className="et-liquid-morph-popover w-[min(20rem,calc(100vw-1.5rem))] overflow-hidden rounded-[18px] p-0">
        <Command filter={(v, s) => (v.toLowerCase().includes(s.toLowerCase()) ? 1 : 0)}>
          <PickerSearch placeholder={t("agent.model.searchPlaceholder")} onReload={onReload} />
          <CommandList className="max-h-72">
            <CommandEmpty>{t("agent.model.empty")}</CommandEmpty>
            {groups.map((g) => (
              <CommandGroup key={g.provider} heading={g.label}>
                {g.error && <div className="px-2 py-1 text-[11px] text-destructive">{g.error}</div>}
                {g.models.map((m) => (
                  <CommandItem
                    key={m.ref}
                    value={`${m.name} ${m.ref}`}
                    onSelect={() => {
                      onPick(m.ref);
                      setOpen(false);
                    }}
                  >
                    <span className={cn("min-w-0 flex-1 truncate", m.ref === value && "text-highlight")}>{m.name}</span>
                    {m.ref === value && <Check className="size-3.5 text-highlight" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
});
