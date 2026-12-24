import { Action, ChoiceContent, ChoiceTrigger, SearchField, PageTitle } from "@/components/ui/workspace";
import { currentLocale, fmtHour, fmtPercent, t as tr, useI18n } from "@/lib/i18n";
import { Fragment, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, BookOpen, Bug, ChevronLeft, ChevronRight, Clock, Cloud, Database, Globe, Info, Keyboard, Lightbulb, Loader2, Mail, MessageSquareCheck, Palette, Puzzle, RotateCcw, Save, SearchX, Shield, Volume2, WifiOff } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { StepsInput } from "@/components/deck-steps-input";
import "./settings.css";
import { ProfileHeader } from "@/components/profile-header";
import { MyAvatar } from "@/components/avatar";
import { api, peekSettings } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { UpdateSettingsRow } from "@/components/update-bar";
import { Logo, Wordmark } from "@/components/logo";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { settingsChanges } from "@/components/settings-changes";
import { AiSection } from "@/components/settings-ai";
import { AppearanceSection, useRevertibleSave } from "@/components/settings-appearance";
import { DataSection } from "@/components/settings-data";
import { CleanupSection } from "@/components/settings-cleanup";
import { ShortcutsSection } from "@/components/settings-shortcuts";
import { SyncSection } from "@/components/settings-sync";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { STOREKIT_EVENT } from "@/lib/storekit";
import { DesktopSection } from "@/components/settings-desktop";
import { ActivitySection, HiddenAuthorsSection, PrivacySection } from "@/components/settings-privacy";
import { PluginsSection } from "@/components/settings-plugins";
import { canShowPurchases, desktopApp, isNativeApp } from "@/lib/platform";
import { isPhone, usePhone } from "@/lib/device";
import { useLocation, ReplaceRouteContext } from "@/lib/router";
import { account, openMail, peekAccountStatus, type AccountStatus } from "@/lib/account";
import { CONTACT_EMAIL, contactMail } from "@/lib/contact";
import { openFeedback } from "@/components/feedback-dialog";
import { currentTheme, THEME_EVENT, useAccent } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { phoneThemeLabel } from "@/components/settings-theme-preview";
import { BigSwitch, Block, Card, Disclosure, Group, GroupLabel, NumberField, PhoneRow, REVEAL_EVENT, RowsSkeleton, SettingsPageContext, rich, translateSettingsError } from "@/components/settings-ui";
import { draftOf, matchPreset, type SettingsDraft, type SettingsResponse } from "@/components/settings-model";
import { PhoneAskButton, PhoneMenuButton } from "@/components/phone-shell";
import { playSound, setSounds, useSounds } from "@/lib/sounds";
import { haptic } from "@/lib/haptics";

// Desktop shows every section on one scrolling page beside a rail that follows it; iPad (or a narrow window) shows
// the same rail beside one section; a phone shows the list, and a tap opens the section on its own page.
type Mode = "page" | "split" | "phone";

const ALL_GROUPS = [
  { id: "study", label: "Study", icon: Clock },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "account", label: "Account & Sync", icon: Cloud },
  { id: "privacy", label: "Privacy", icon: Shield },
  { id: "ai", label: "AI tools", icon: MessageSquareCheck },
  { id: "plugins", label: "Plugins", icon: Puzzle },
  { id: "data", label: "Data", icon: Database },
  { id: "keys", label: "Keyboard", icon: Keyboard },
  { id: "about", label: "About", icon: Info },
] as const;
const GROUPS = ALL_GROUPS.filter((g) => g.id !== "plugins" || !isNativeApp());
type GroupId = (typeof ALL_GROUPS)[number]["id"];
/** Sections the rail sets apart with a hairline above. */
const RAIL_BREAKS = new Set<GroupId>(["ai", "keys"]);
const isGroup = (id: string): id is GroupId => GROUPS.some((g) => g.id === id);
const groupLabel = (id: GroupId) => tr(`settings.section.${id}`);
const groupIndex = (id: GroupId) => GROUPS.findIndex((g) => g.id === id);

// Approximate desktop body heights, only while offscreen. Keep all headings in
// the document so the scroll spy and scrollbar still span the whole page.
const DEFERRED_HEIGHT: Partial<Record<GroupId, string>> = { appearance: "160rem", ai: "90rem", keys: "155rem" };

/** Deep links to controls inside a section. */
const ANCHOR_GROUP: Record<string, GroupId> = { profile: "account", sync: "account", account: "account", navigation: "appearance", "ai-agents": "ai", "ai-remote-host": "ai", cleanup: "data", desktop: "about" };

/** What search knows: [section, row title as shown, extra words]. A row inside a fold names the fold. */
const INDEX: { g: GroupId; label: string; words: string; fold?: string }[] = [
  { g: "account", label: "Sync", words: "sync now synced encrypted devices storage plan subscription billing", fold: "signin" },
  { g: "account", label: "Other sync options", words: "sync folder server self-hosted", fold: "other-sync" },
  { g: "account", label: "Your picture", words: "picture avatar photo profile emoji character face initial name" },
  { g: "account", label: "Banner", words: "banner cover header background profile image" },
  { g: "account", label: "Sign in or create an account", words: "account email login sign in code recovery", fold: "signin" },
  { g: "account", label: "Passkeys", words: "passkey fingerprint face touch id login" },
  { g: "account", label: "Devices", words: "device iphone mac sign out" },
  { g: "account", label: "Your data", words: "download export delete account gdpr" },
  { g: "account", label: "Selling decks", words: "sell market creator payouts" },
  { g: "study", label: "Next day starts at", words: "midnight hour late night day start reviews count" },
  { g: "study", label: "Learn-ahead limit", words: "learn ahead early learning cards minutes" },
  { g: "study", label: "New cards per day", words: "new cards daily limit default 20 per day quota" },
  { g: "study", label: "Maximum reviews per day", words: "maximum reviews daily limit default 200 per day cap" },
  { g: "study", label: "New cards ignore review limit", words: "new cards ignore review limit cap backlog pause daily" },
  { g: "study", label: "Show next review intervals", words: "show next review intervals buttons again hard good easy hide" },
  { g: "study", label: "Show remaining card count", words: "show remaining card count header tally new learning review hide" },
  { g: "study", label: "Show card timer", words: "show card timer elapsed stopwatch time answer" },
  { g: "study", label: "Spacebar and Enter answer card", words: "spacebar enter answer card shortcut keyboard rate" },
  { g: "study", label: "Interrupt audio when answering", words: "interrupt audio stop sound when answering flip next card" },
  { g: "study", label: "Minimal review screen", words: "minimal review screen focus mode distraction free hide header chrome" },
  { g: "study", label: "Desired retention", words: "fsrs desired retention target recall percent default", fold: "study-defaults" },
  { g: "study", label: "Learning steps", words: "fsrs learning steps minutes new cards default", fold: "study-defaults" },
  { g: "study", label: "Relearning steps", words: "fsrs relearning steps lapses again default", fold: "study-defaults" },
  { g: "study", label: "New card order", words: "new card order added newest deck random", fold: "study-defaults" },
  { g: "study", label: "Review order", words: "review order due retrievability recall backlog random", fold: "study-defaults" },
  { g: "study", label: "New and review mix", words: "new review mix spread first last order", fold: "study-defaults" },
  { g: "study", label: "Bury new siblings", words: "bury new siblings related cards same note", fold: "study-defaults" },
  { g: "study", label: "Bury review siblings", words: "bury review siblings related cards same note", fold: "study-defaults" },
  { g: "study", label: "Leech threshold", words: "leech threshold lapses stubborn difficult cards", fold: "study-defaults" },
  { g: "study", label: "Leech action", words: "leech action tag suspend stubborn cards", fold: "study-defaults" },
  { g: "study", label: "Maximum answer timer", words: "maximum answer timer seconds cap duration stats", fold: "study-defaults" },
  { g: "study", label: "Autoplay card audio", words: "autoplay card audio sound play automatically", fold: "study-defaults" },
  { g: "ai", label: "Who grades your answers", words: "provider openrouter openai chatgpt local ollama preset quick setup" },
  { g: "ai", label: "API keys", words: "key token openrouter openai" },
  { g: "ai", label: "ChatGPT plan", words: "chatgpt plus pro sign in" },
  { g: "ai", label: "Feedback", words: "feedback automatically language explanation" },
  { g: "ai", label: "Remote agent host", words: "remote agent host server tailscale connect token external harness ask" },
  { g: "ai", label: "Agents", words: "ask etude agents profiles tutor personality avatar body picture brain model reasoning effort default switch hermes gemini claude code codex acp external command" },
  { g: "ai", label: "Providers", words: "ask agents chatgpt openrouter key custom endpoint sign in" },
  { g: "ai", label: "Test", words: "test try check grading works" },
  { g: "ai", label: "Decision model", words: "decision verdict model url timeout endpoint advanced", fold: "ai-endpoints" },
  { g: "ai", label: "Feedback model", words: "feedback model url timeout temperature endpoint advanced", fold: "ai-endpoints" },
  { g: "ai", label: "Vision model", words: "vision drawings images endpoint advanced", fold: "ai-endpoints" },
  { g: "appearance", label: "Customize navigation", words: "compact menu sidebar workspace layout home more" },
  { g: "appearance", label: "Theme", words: "theme dark light mode system night snow paper midnight colour color" },
  { g: "appearance", label: "Accent color", words: "accent color colour highlight primary button tint brand" },
  { g: "appearance", label: "Deck header style", words: "deck header artwork cover poster full bleed aura phone" },
  { g: "appearance", label: "Sounds", words: "sound audio pop chime todo to-do tick check mute quiet" },
  { g: "appearance", label: "Reduce motion", words: "reduce motion animations transitions flips accessibility system" },
  { g: "appearance", label: "Language", words: "language idioma locale translation english portuguese spanish french german japanese korean chinese auto" },
  { g: "appearance", label: "Typing suggestions", words: "typing suggestions spellcheck spelling autocorrect accents diacritics cedilla tab writing languages ignored words dictionary portuguese spanish french german" },
  { g: "appearance", label: "Zoom", words: "zoom scale size text interface display magnification bigger smaller" },
  { g: "appearance", label: "Custom themes", words: "custom theme css editor import market" },
  { g: "plugins", label: "Installed", words: "plugin plugins pomodoro interface studio css layout screen safe mode extensions timer permissions sandbox" },
  { g: "data", label: "Backup", words: "backup download restore copy database" },
  { g: "data", label: "Import packs", words: "import anki apkg colpkg pack" },
  { g: "data", label: "Export", words: "export pack share" },
  { g: "data", label: "Leftover cards", words: "clean up orphan leftover" },
  { g: "data", label: "Unused media", words: "clean up media files images audio" },
  { g: "privacy", label: "Send error reports", words: "crash errors telemetry" },
  { g: "privacy", label: "Share usage stats", words: "usage analytics telemetry" },
  { g: "privacy", label: "Keep track of my activity", words: "activity tracking time spent words written typed characters files pages stats history" },
  { g: "privacy", label: "Hidden authors", words: "market hide hidden block author creator show again age rating 13" },
  { g: "keys", label: "Studying", words: "shortcuts keyboard space enter undo bury suspend keys" },
  { g: "keys", label: "Vim keys", words: "vim vi neovim modal editor normal insert visual hjkl code files notes" },
  { g: "keys", label: "Notes files", words: "shortcuts code file editor find replace fold comment notes" },
  { g: "keys", label: "Anywhere", words: "shortcuts keyboard ask search sidebar keys" },
  { g: "about", label: "Etude", words: "version update check new about" },
  { g: "about", label: "Contact us", words: "contact email support help hello problem question feedback report" },
  { g: "about", label: "The etude command", words: "cli terminal command line agents" },
  { g: "about", label: "Use with an AI agent", words: "mcp claude code codex cursor agent ai assistant notes" },
  { g: "about", label: "Logs", words: "logs debug problem report" },
];

const SEARCH_LABEL_KEYS: Record<string, string> = {
  "Sync": "settings.search.8d261a372f",
  "Other sync options": "settings.page.otherSync",
  "Customize navigation": "settings.page.navigation",
  "Your picture": "settings.profile.avatar.dialogTitle",
  "Banner": "settings.profile.changeBanner",
  "Sign in or create an account": "settings.search.f2fe3e7a3a",
  "Passkeys": "settings.search.c87ccdb428",
  "Devices": "settings.search.4ba5121d4d",
  "Your data": "settings.search.ee5ef73aae",
  "Selling decks": "settings.search.089770f288",
  "Next day starts at": "settings.search.a836434c2a",
  "Learn-ahead limit": "settings.search.aaed19ecbc",
  "New cards per day": "settings.page.newPerDayTitle",
  "Maximum reviews per day": "settings.page.reviewsPerDayTitle",
  "New cards ignore review limit": "settings.page.newCardsIgnoreReviewLimitTitle",
  "Show next review intervals": "settings.page.showButtonIntervalsTitle",
  "Show remaining card count": "settings.page.showRemainingCountTitle",
  "Show card timer": "settings.page.showCardTimerTitle",
  "Spacebar and Enter answer card": "settings.page.spaceAnswersCardTitle",
  "Interrupt audio when answering": "settings.page.audioInterruptOnAnswerTitle",
  "Minimal review screen": "settings.page.minimalReviewChromeTitle",
  "Desired retention": "decks.options.label.desiredRetention",
  "Learning steps": "decks.options.label.learningSteps",
  "Relearning steps": "decks.options.label.relearningSteps",
  "New card order": "decks.options.label.newOrder",
  "Review order": "decks.options.label.reviewOrder",
  "New and review mix": "decks.options.label.newMix",
  "Bury new siblings": "decks.options.label.burySiblings",
  "Bury review siblings": "decks.options.label.buryReviewSiblings",
  "Leech threshold": "decks.options.label.leechThreshold",
  "Leech action": "decks.options.label.leechAction",
  "Maximum answer timer": "decks.options.label.maxAnswerSeconds",
  "Autoplay card audio": "decks.options.label.audioAutoplay",
  "Who grades your answers": "settings.search.eef31012a2",
  "API keys": "settings.search.98aae89721",
  "ChatGPT plan": "settings.search.17db35179c",
  "Feedback": "settings.search.aac77df347",
  "Agents": "settings.search.279b44d2ab",
  "Providers": "settings.search.996c32b35f",
  "Test": "settings.search.532eaabd95",
  "Decision model": "settings.search.1e7a941a0d",
  "Feedback model": "settings.search.932da8fc7b",
  "Vision model": "settings.search.0a15fd3848",
  "Theme": "settings.search.efb52e7172",
  "Accent color": "settings.search.baeefbad50",
  "Deck header style": "settings.phone.deckHeader.title",
  "Sounds": "settings.search.6f305c4b18",
  "Reduce motion": "settings.appearance.reduceMotion.title",
  "Language": "settings.search.a4fe65264e",
  "Typing suggestions": "settings.spelling.title",
  "Zoom": "settings.search.509c517ede",
  "Custom themes": "settings.search.343cee8659",
  "Installed": "settings.search.f8b32f4e92",
  "Backup": "settings.search.838557924a",
  "Import packs": "settings.search.9a54009d90",
  "Export": "settings.search.3664895579",
  "Leftover cards": "settings.search.931732ec91",
  "Unused media": "settings.search.b482c23b4a",
  "Send error reports": "settings.search.634b00513d",
  "Share usage stats": "settings.search.cf611f6088",
  "Keep track of my activity": "settings.search.47a5a3246d",
  "Hidden authors": "settings.search.cc8643f41a",
  "Studying": "settings.search.cb80208204",
  "Vim keys": "settings.search.a69e25b2f0",
  "Notes files": "settings.search.cd0f7dc0a4",
  "Anywhere": "settings.search.911b14a9b9",
  "Etude": "settings.search.6ae937e431",
  "Contact us": "settings.search.47aaf31b83",
  "The etude command": "settings.search.2a4a8d31bc",
  "Use with an AI agent": "settings.search.9652df5511",
  "Logs": "settings.search.ea2100dc89",
};
const searchLabel = (label: string) => SEARCH_LABEL_KEYS[label] ? tr(SEARCH_LABEL_KEYS[label]) : label;

/** What a phone doesn't have: the desktop keyboard shortcuts and sidebar, interface zoom and the plugin host. */
const PHONE_HIDDEN_GROUPS = new Set<GroupId>(["keys", "plugins"]);
const PHONE_HIDDEN_ROWS = new Set(["Vim keys", "Notes files", "Anywhere", "Customize navigation", "Zoom"]);
function searchHits(q: string, limit = 8) {
  const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!w.length) return [];
  return INDEX.filter((e) => desktopApp() || !["The etude command", "Use with an AI agent", "Logs"].includes(e.label))
    .filter((e) => (isPhone() ? !PHONE_HIDDEN_GROUPS.has(e.g) && !PHONE_HIDDEN_ROWS.has(e.label) : e.label !== "Deck header style"))
    .filter((e) => !isNativeApp() || e.g !== "plugins")
    .filter((e) => canShowPurchases() || e.label !== "Selling decks")
    .filter((e) => {
      const t = `${e.label} ${searchLabel(e.label)} ${e.words} ${ALL_GROUPS.find((group) => group.id === e.g)?.label ?? ""} ${groupLabel(e.g)}`.toLowerCase();
      return w.every((v) => t.includes(v));
    })
    .slice(0, limit);
}
type Hit = (typeof INDEX)[number];

function Marked({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter((v) => v.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="bg-transparent font-semibold text-foreground">{part}</mark> : part))}</>;
}

function GithubMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

const ABOUT_LINKS = [
  { label: "GitHub", href: "https://github.com/Zibhelina/etude", icon: GithubMark },
  { label: "Website", href: "https://etude.study/", icon: Globe },
  { label: "Docs", href: "https://github.com/Zibhelina/etude/tree/main/docs", icon: BookOpen },
];

const hour12 = (h: number) => h === 0 ? tr("settings.page.midnight") : h === 12 ? tr("settings.page.noon") : currentLocale() === "en" ? `${h < 12 ? h : h - 12} ${h < 12 ? "am" : "pm"}` : fmtHour(h);


function useMode(ref: React.RefObject<HTMLElement | null>): Mode {
  // A phone gets the list → section flow; a desktop at any width gets the split or, with room, the one page.
  const phone = usePhone();
  const [wide, setWide] = useState(() => window.innerWidth >= 1280);
  useLayoutEffect(() => {
    // Measure the page's container: it stays put while this page swaps layouts inside it.
    const el = ref.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 1000));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return phone ? "phone" : wide ? "page" : "split";
}

/** Scroll so `el` sits a little below the top, then flash its row. */
function land(el: Element | null, smooth = true) {
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 96;
  window.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  const row = el.closest("[data-settings-row]") ?? el;
  row.classList.remove("settings-flash");
  void (row as HTMLElement).offsetWidth;
  row.classList.add("settings-flash");
}


/** Search hits that live in the profile header rather than in a section. */
const PROFILE_HITS = new Set(["Your picture", "Banner"]);

function findRow(page: HTMLElement | null, g: GroupId, label: string): Element | null {
  const root = page?.querySelector(`[data-group="${g}"]`);
  if (!root) return null;
  if (g === "appearance" && label === searchLabel("Customize navigation")) return root.querySelector("#navigation") ?? root;
  const want = label.toLowerCase();
  const titles = [...root.querySelectorAll(`[data-settings-title], [data-settings-section]${isPhone() ? ", h3" : ""}`)];
  return (
    titles.find((t) => (t.getAttribute("aria-label") ?? t.textContent ?? "").trim().toLowerCase() === want) ??
    titles.find((t) => (t.getAttribute("aria-label") ?? t.textContent ?? "").trim().toLowerCase().startsWith(want)) ??
    root
  );
}

// Keep edits made while waiting for a read or save, but take untouched fields from the server.
function mergeSettingsDraft(fresh: SettingsResponse, baseline: SettingsDraft | null, current: SettingsDraft | null) {
  const next = draftOf(fresh);
  if (!current || !baseline) return next;
  const keepEdits = <T extends object>(into: T, now: T, before: T) => {
    for (const key of new Set([...Object.keys(into), ...Object.keys(now)]) as Set<keyof T>) {
      if (JSON.stringify(now[key]) !== JSON.stringify(before[key])) into[key] = now[key];
    }
    return into;
  };
  // The AI address and the assistant switch save on their own, so its fields merge one by one.
  const ai = next.ai && current.ai && baseline.ai && keepEdits({ ...next.ai }, current.ai, baseline.ai);
  const merged = keepEdits(next, current, baseline);
  return ai ? { ...merged, ai } : merged;
}

const NO_ERRORS: ReturnType<typeof settingsChanges>["errors"] = {};

/** A section's content, drawn again only when something it reads changes (not for each letter of a search). */
const SectionBody = memo(
  function SectionBody({ render }: { reads: readonly unknown[]; render(): React.ReactNode }) {
    return render();
  },
  (a, b) => a.reads.length === b.reads.length && a.reads.every((v, i) => Object.is(v, b.reads[i])),
);

export function SettingsPage() {
  const { locale } = useI18n();
  const initialSettings = useMemo(() => peekSettings<SettingsResponse>(), []);
  const [saved, setSaved] = useState<SettingsResponse | null>(initialSettings);
  const [draft, setDraft] = useState<SettingsDraft | null>(() => (initialSettings ? draftOf(initialSettings) : null));
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acct, setAcct] = useState<AccountStatus | null>(() => peekAccountStatus());
  const [theme, setTheme] = useState(() => currentTheme());

  const rootRef = useRef<HTMLDivElement>(null);
  const mode = useMode(rootRef);
  const themeName = mode === "phone" ? phoneThemeLabel(theme, tr) : themeLabel(theme, tr);
  const { hash, params } = useLocation();
  const replaceInPane = useContext(ReplaceRouteContext);
  const initial = safeDecodeURIComponent(hash.slice(1));
  const initialGroup: GroupId | null = isGroup(initial) ? initial : Object.hasOwn(ANCHOR_GROUP, initial) ? ANCHOR_GROUP[initial] : null;
  const localJump = useRef<GroupId | null>(null);
  // Opening Account in the list is exploratory; a sign-in link is an explicit request.
  const directAccount = initialGroup === "account" && (replaceInPane ? localJump.current !== "account" : history.state?.settings !== "account");
  // The section shown in split and phone mode (null on a phone: the list), and the one under the TOC on desktop.
  const [active, setActive] = useState<GroupId | null>(initialGroup);
  const [phoneNavDir, setPhoneNavDir] = useState<"push" | "pop" | null>(null);
  const [spy, setSpy] = useState<GroupId>(initialGroup ?? "study");
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // Results replace the sections on wide layouts, so leaving a search returns to where it began.
  const searching = !!q && mode !== "phone";
  const beforeSearch = useRef<number | null>(null);
  const changeQuery = (next: string) => {
    if (!q && next) beforeSearch.current = window.scrollY;
    setQ(next);
  };
  useLayoutEffect(() => {
    const y = beforeSearch.current;
    if (y === null) return;
    if (!searching) {
      beforeSearch.current = null;
      window.scrollTo(0, y);
      return;
    }
    const grid = rootRef.current?.querySelector(".settings-grid");
    if (grid) window.scrollTo(0, Math.min(y, Math.max(0, grid.getBoundingClientRect().top + window.scrollY - 20)));
  }, [searching]);
  const loadVersion = useRef(0);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const openSignInRef = useRef(() => {});

  // Mount through the destination, never back out: earlier sections must have
  // their real heights before a jump, and visited editors keep their drafts.
  const [through, setThrough] = useState(() => groupIndex(initialGroup ?? "study"));
  const defer = mode === "page" && typeof IntersectionObserver !== "undefined";
  const ready = !!saved && !!draft;
  useEffect(() => {
    if (!ready || !defer) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.getAttribute("data-group");
        if (id && isGroup(id)) setThrough((prev) => Math.max(prev, groupIndex(id)));
      }
    }, { rootMargin: "320px 0px" });
    rootRef.current?.querySelectorAll("[data-deferred]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [ready, defer, through]);

  // Native focus traversal, scrollIntoView and fold listeners need the DOM
  // before the initiating event returns, not on the next observer delivery.
  const mountThrough = (index: number) => {
    if (defer && through < index) flushSync(() => setThrough((prev) => Math.max(prev, index)));
  };

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const s = (await api.settings({ fresh: true })) as SettingsResponse;
      if (version !== loadVersion.current) return;
      const baseline = savedRef.current && draftOf(savedRef.current);
      setSaved(s);
      setDraft((current) => mergeSettingsDraft(s, baseline, current));
      setLoadError(null);
    } catch (e) {
      if (version === loadVersion.current && !savedRef.current) setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const h = (e: Event) => {
      const localUrl = (e as CustomEvent<{ localUrl?: string } | null>).detail?.localUrl;
      if (localUrl === undefined) return;
      setSaved((s) => s && { ...s, ai: { ...s.ai, localUrl } });
      setDraft((d) => d && { ...d, ai: { ...d.ai, localUrl } });
      void load();
    };
    window.addEventListener("etude:ai-settings-changed", h);
    return () => window.removeEventListener("etude:ai-settings-changed", h);
  }, [load]);

  // Only for the opening sentence and the phone's account row; the Account section loads its own.
  useEffect(() => {
    let read = 0;
    const get = (fresh = false) => {
      const mine = ++read;
      const take = (st: AccountStatus | null) => {
        if (mine === read) setAcct(st);
      };
      return account.status({ fresh }).then(take, () => take(null));
    };
    void get(false);
    const onChange = () => void get(true);
    window.addEventListener(ACCOUNT_EVENT, onChange);
    window.addEventListener(STOREKIT_EVENT, onChange);
    return () => {
      read++;
      window.removeEventListener(ACCOUNT_EVENT, onChange);
      window.removeEventListener(STOREKIT_EVENT, onChange);
    };
  }, []);
  useEffect(() => {
    const h = () => setTheme(currentTheme());
    window.addEventListener(THEME_EVENT, h);
    return () => window.removeEventListener(THEME_EVENT, h);
  }, []);

  const changes = useMemo(() => saved && draft ? settingsChanges(saved, draft) : null, [saved, draft]);
  const { dirty = false, invalid = false, studyOnly = false, errors = {} } = changes ?? {};

  const save = useCallback(async () => {
    if (!changes || !saved || !draft || !dirty || saving) return;
    if (invalid) {
      toast.error(tr("settings.page.fixHighlighted"));
      return;
    }
    ++loadVersion.current;
    setSaving(true);
    try {
      await api.saveSettings(changes.patch);
      // Reload so key status covers any new variable names. It's saved either way.
      const { ai, ...rest } = changes.patch;
      const s = await (api.settings() as Promise<SettingsResponse>).catch((): SettingsResponse => ({ ...saved, ...rest, ai: { ...saved.ai, ...ai } }));
      setSaved(s);
      const submitted = studyOnly ? { ...draftOf(saved), ...changes.patch } : draft;
      setDraft((current) => mergeSettingsDraft(s, submitted, current));
      toast.success(tr("settings.page.saved"), studyOnly ? { description: tr("settings.page.aiUnsaved") } : undefined);
    } catch (e) {
      toast.error(tr("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }, [changes, saved, draft, dirty, invalid, saving, studyOnly]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // Split mode always shows a section; a phone starts on the list unless a link named one.
  useEffect(() => {
    if (mode === "split" && !active) setActive(spy);
  }, [mode, active, spy]);

  // A phone opens a section as a new history entry, so the system back gesture returns to the list.
  useEffect(() => {
    if (replaceInPane) return;
    const h = () => {
      const id = safeDecodeURIComponent(location.hash.slice(1));
      const g = isGroup(id) ? id : Object.hasOwn(ANCHOR_GROUP, id) ? ANCHOR_GROUP[id] : null;
      localJump.current = null;
      if (mode === "phone") setPhoneNavDir(g ? "push" : "pop");
      setActive((cur) => (mode === "phone" ? g : g ?? cur));
    };
    window.addEventListener("popstate", h);
    return () => window.removeEventListener("popstate", h);
  }, [mode, replaceInPane]);

  // Only step back through history when this page added the entry; a deep link just returns to the list.
  const pushed = useRef(false);
  const push = (g: GroupId) => {
    history.pushState({ settings: g }, "", `#${g}`);
    pushed.current = true;
  };
  const backToList = () => {
    setPhoneNavDir("pop");
    if (replaceInPane) {
      replaceInPane(`/settings${params.size ? `?${params}` : ""}`);
      setActive(null);
    } else if (pushed.current && history.state?.settings) {
      pushed.current = false;
      history.back();
    } else {
      history.replaceState(null, "", location.pathname + location.search);
      setActive(null);
    }
  };

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || rootRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
    if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], dialog[open]")) return;
    const target = e.target instanceof Element ? e.target : document.activeElement;
    const typing = !!target?.closest("input, textarea, select, [contenteditable=true], [role=textbox], .cm-editor, iframe");
    if (typing && !rootRef.current?.contains(target)) return;
    if (e.key === "Tab" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) {
      mountThrough(GROUPS.length - 1);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
      return;
    }
    if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (e.key === "Escape" && !typing && mode === "phone" && active) {
      backToList();
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const remember = (g: GroupId) => {
    localJump.current = g;
    if (replaceInPane) replaceInPane(`/settings${params.size ? `?${params}` : ""}#${g}`);
    else if (mode === "phone") push(g);
    else history.replaceState({ settings: g }, "", `#${g}`);
    mountThrough(groupIndex(g));
  };
  const open = (g: GroupId) => {
    beforeSearch.current = null;
    setQ("");
    remember(g);
    if (mode === "page") {
      setSpy(g);
      jumping.current = window.setTimeout(() => (jumping.current = null), 900);
      rootRef.current?.querySelector(`[data-group="${g}"]`)?.scrollIntoView({ block: "start" });
      return;
    }
    if (mode === "phone") setPhoneNavDir("push");
    setActive(g);
    setSpy(g);
    window.scrollTo(0, 0);
  };

  const pending = useRef<Hit | null>(null);
  const goHit = (h: Hit) => {
    beforeSearch.current = null;
    setQ("");
    searchRef.current?.blur();
    if (PROFILE_HITS.has(h.label)) {
      if (mode === "phone") setActive(null);
      requestAnimationFrame(() => land(rootRef.current?.querySelector("[data-profile-header]") ?? null));
      return;
    }
    remember(h.g);
    if (h.fold) window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: h.fold }));
    if (mode === "page") {
      setSpy(h.g);
      jumping.current = window.setTimeout(() => (jumping.current = null), 900);
      requestAnimationFrame(() => land(findRow(rootRef.current, h.g, searchLabel(h.label))));
      return;
    }

    if (active === h.g) {
      requestAnimationFrame(() => land(findRow(rootRef.current, h.g, searchLabel(h.label)), false));
      return;
    }
    if (mode === "phone" && active !== h.g) setPhoneNavDir("push");
    pending.current = h;
    setActive(h.g);
    setSpy(h.g);
  };
  // After a search hit opens its section: the fold is revealed on mount, then land on the row.
  useEffect(() => {
    const h = pending.current;
    if (!h || active !== h.g) return;
    pending.current = null;
    if (h.fold) window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: h.fold }));
    const t = window.setTimeout(() => land(findRow(rootRef.current, h.g, searchLabel(h.label)), false), 60);
    // A fold is still opening then, and the page too short to reach a row near its end: settle once it's open.
    const settle = h.fold && mode === "phone" ? window.setTimeout(() => land(findRow(rootRef.current, h.g, searchLabel(h.label)), false), 420) : undefined;
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(settle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Desktop: highlight the section at the top of the window in the table of contents.
  const jumping = useRef<number | null>(null);
  useEffect(() => {
    if (!saved || mode !== "page") return;
    const measure = () => {
      if (jumping.current || rootRef.current?.querySelector("[data-settings-results]")) return;
      let cur: GroupId = GROUPS[0].id;
      for (const g of GROUPS) {
        const el = rootRef.current?.querySelector(`[data-group="${g.id}"]`);
        if (el && el.getBoundingClientRect().top <= 180) cur = g.id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = GROUPS[GROUPS.length - 1].id;
      setSpy(cur);
    };
    let frame = 0;
    const onScroll = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [saved, mode]);

  // /settings#sync or /settings#ai-agents: open that section and scroll to it once rendered. Sections above it load on
  // their own and push it down, so follow it until the page settles or the user scrolls.
  useEffect(() => {
    // A click/search already positions the row. A reload of the same URL still
    // needs to restore the section, even when history.state survived the reload.
    if (!initialGroup || localJump.current === initial) return;
    localJump.current = null;
    setActive(initialGroup);
    setSpy(initialGroup);
    if (mode === "page") setThrough((prev) => Math.max(prev, groupIndex(initialGroup)));
    if (!saved) return;
    let userScrolled = false;
    const stop = () => (userScrolled = true);
    window.addEventListener("pointerdown", stop, { passive: true, once: true });
    window.addEventListener("keydown", stop, { once: true });
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("touchmove", stop, { passive: true, once: true });
    const go = () => {
      if (userScrolled) return;
      const group = rootRef.current?.querySelector(`[data-group="${initialGroup}"]`);
      // When the assistant is off its agent editor is absent. Land on the AI
      // switches instead, without implicitly enabling anything.
      const el = isGroup(initial) ? group : group?.querySelector(`#${CSS.escape(initial)}`) ?? group;
      if (mode === "page" || !isGroup(initial)) el?.scrollIntoView({ block: "start" });
    };
    const timers = [0, 250, 600, 1200, 2000].map((ms) => window.setTimeout(go, ms));
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!saved, initial, mode]);

  // Older providers can be incomplete. Only flag errors in edits being saved.
  const shown = dirty ? errors : NO_ERRORS;

  if (!saved || !draft) {
    if (mode === "phone") {
      return (
        <div ref={rootRef} data-settings-mode="phone">
          <PhoneSettingsBar title={active ? groupLabel(active) : null} onBack={active ? backToList : undefined} folded={!!active} />
          {loadError ? (
            <PhoneSettingsState
              icon={<WifiOff />}
              title={tr("settings.phone.loadErrorTitle")}
              text={tr("settings.page.loadError", { error: loadError })}
              action={<Action variant="outline" onClick={load}>{tr("settings.page.try_again_d8b839")}</Action>}
            />
          ) : (
            <PhoneSettingsSkeleton section={!!active} />
          )}
        </div>
      );
    }
    if (loadError) {
      return (
        <div ref={rootRef} data-settings-mode={mode} className="mx-auto w-full max-w-[1070px] px-8 pb-10 ui-page max-sm:px-5">
          <PageTitle className="mb-6">{tr("settings.page.settings_74a883")}</PageTitle>
          <div className="rounded-[16px] bg-[var(--et-matte)] px-[18px] py-4 text-sm">
            <p className="text-destructive">{tr("settings.page.loadError", { error: loadError })}</p>
            <Action variant="outline" className="mt-4" onClick={load}>{tr("settings.page.try_again_d8b839")}</Action>
          </div>
        </div>
      );
    }
    return (
      <div ref={rootRef} data-settings-mode={mode} aria-busy="true">
        <ProfileHeader acct={acct} inner="max-w-[1070px] px-8 max-sm:px-5" onSignIn={() => open("account")} />
        <div className="mx-auto w-full max-w-[1070px] px-8 pb-10 ui-page-after-cover max-sm:px-5">
          <div className="settings-frame">
            <div className="settings-grid">
              <div className="settings-rail">
                <div className="settings-rail-head"><PageTitle>{tr("settings.page.settings_74a883")}</PageTitle></div>
                <span aria-hidden="true" className="et-shimmer mb-4 block h-9 shrink-0 rounded-full" />
                <div aria-hidden="true" className="phone:hidden">
                  {GROUPS.map((g, i) => <span key={g.id} className="et-shimmer mx-2.5 my-3 block h-3 rounded-full" style={{ width: `${[38, 56, 64, 44][i % 4]}%` }} />)}
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-6">
                <div className="flex flex-col gap-2.5 phone:hidden" aria-hidden="true">
                  <span className="et-shimmer block h-6 w-36 rounded-full" />
                  <span className="et-shimmer block h-[13px] w-80 max-w-full rounded-full" />
                </div>
                <RowsSkeleton />
                <RowsSkeleton />
                <RowsSkeleton rows={2} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const signedIn = !!acct?.signedIn && !!acct.me;
  const email = acct?.me?.email ?? acct?.email ?? null;
  const preset = matchPreset(draft.ai, saved.defaults?.ai);
  const gradingOff = draft.ai.gradingEnabled === false || !draft.ai.feedback;
  const day = draft.dayStartHour;
  const dayOk = typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 23;

  openSignInRef.current = () => goHit({ g: "account", label: "Sign in or create an account", words: "", fold: "signin" });
  const openSignIn = () => openSignInRef.current();

  const intro: Record<GroupId, React.ReactNode> = {
    account: null,
    study: dayOk ? rich(tr(day > 0 && day < 7 ? "settings.page.introStudyEarly" : "settings.page.introStudy", { hour: hour12(day) })) : tr("settings.page.introStudyDefault"),
    ai: gradingOff ? rich(tr("settings.page.introAiOff")) : preset ? rich(tr("settings.page.introAiPreset", { provider: tr(`settings.page.provider.${preset}`) })) : tr("settings.page.introAiCustom"),
    appearance: mode === "phone" ? null : rich(tr("settings.page.introAppearance", { theme: themeName })),
    plugins: tr("settings.page.introPlugins"),
    data: serverless() ? (mode === "phone" ? null : tr("settings.page.introDataBrowser")) : tr(mode === "phone" ? "settings.phone.dataIntro" : "settings.page.introDataLocal"),
    privacy: tr("settings.page.introPrivacy"),
    keys: tr("settings.page.introKeyboard"),
    about: rich(tr("settings.page.introAbout", { version: saved.version ?? "" })),
  };

  const summary: Record<GroupId, string> = {
    account: signedIn ? email ?? tr("settings.page.signedIn") : tr("settings.page.accountSummary"),
    study: dayOk ? tr("settings.page.dayStarts", { hour: hour12(day) }) : tr("settings.page.dayStartSummary"),
    ai: gradingOff ? tr(draft.ai.assistantEnabled !== false ? "shell.nav.agents" : "settings.common.off") : preset ? tr(`settings.page.providerSummary.${preset}`) : tr("settings.page.customSetup"),
    appearance: themeName,
    plugins: tr("settings.page.pluginsSummary"),
    data: tr("settings.page.dataSummary"),
    privacy: tr("settings.page.privacySummary"),
    keys: tr("settings.page.keyboardSummary"),
    about: tr("settings.page.version", { version: saved.version ?? "" }).trim(),
  };

  const body = (g: GroupId, deferred: boolean) => {
    if (deferred && g !== "appearance") return null;
    switch (g) {
      case "account":
        return (
          <SettingsPageContext.Provider value="account-sync">
            {mode === "phone" && (
              <div className="phone-settings-profile">
                <ProfileHeader acct={acct} inner="max-w-xl px-5" onSignIn={openSignIn} />
              </div>
            )}
            <SyncSection direct={directAccount} />
          </SettingsPageContext.Provider>
        );
      case "study":
        return (
          <>
            <Group>
              <Block
                title={tr("settings.page.next_day_starts_at_a83643")}
                description={tr("settings.page.dayStartDescription")}
                stackAside
                aside={<NumberField label={tr("settings.page.next_day_starts_at_a83643")} hideLabel className="sm:w-36" suffix="h" value={draft.dayStartHour} error={translateSettingsError(shown.dayStartHour, tr)} onChange={(v) => setDraft({ ...draft, dayStartHour: v })} />}
              />
              <Block
                title={tr("settings.page.learn_ahead_limit_aaed19")}
                description={tr("settings.page.learnAheadDescription")}
                stackAside
                aside={<NumberField label={tr("settings.page.learn_ahead_limit_aaed19")} hideLabel className="sm:w-36" suffix="min" value={draft.learnAheadMinutes} error={translateSettingsError(shown.learnAheadMinutes, tr)} onChange={(v) => setDraft({ ...draft, learnAheadMinutes: v })} />}
              />
            </Group>
            <Group title={tr("settings.page.dailyLimitsGroup")} note={tr("settings.page.dailyLimitsNote")}>
              <Block
                title={tr("settings.page.newPerDayTitle")}
                description={tr("settings.page.newPerDayDescription")}
                stackAside
                aside={
                  <NumberField
                    label={tr("settings.page.newPerDayTitle")}
                    hideLabel
                    min={0}
                    className="sm:w-36"
                    suffix={tr("decks.options.suffixCards", { count: Number.isFinite(draft.newPerDay) ? draft.newPerDay : 0 })}
                    value={draft.newPerDay}
                    error={translateSettingsError(shown.newPerDay, tr)}
                    onChange={(v) => setDraft({ ...draft, newPerDay: v })}
                  />
                }
              />
              <Block
                title={tr("settings.page.reviewsPerDayTitle")}
                description={tr("settings.page.reviewsPerDayDescription")}
                stackAside
                aside={
                  <NumberField
                    label={tr("settings.page.reviewsPerDayTitle")}
                    hideLabel
                    min={0}
                    className="sm:w-36"
                    suffix={tr("decks.options.suffixCards", { count: Number.isFinite(draft.reviewsPerDay) ? draft.reviewsPerDay : 0 })}
                    value={draft.reviewsPerDay}
                    error={translateSettingsError(shown.reviewsPerDay, tr)}
                    onChange={(v) => setDraft({ ...draft, reviewsPerDay: v })}
                  />
                }
              />
              <Block
                title={tr("settings.page.newCardsIgnoreReviewLimitTitle")}
                description={tr("settings.page.newCardsIgnoreReviewLimitDescription")}
                aside={
                  <BigSwitch
                    checked={draft.newCardsIgnoreReviewLimit}
                    onCheckedChange={(v) => setDraft({ ...draft, newCardsIgnoreReviewLimit: v })}
                    aria-label={tr("settings.page.newCardsIgnoreReviewLimitTitle")}
                  />
                }
              />
            </Group>
            <Group title={tr("settings.page.reviewScreenGroup")}>
              <Block
                title={tr("settings.page.showButtonIntervalsTitle")}
                description={tr("settings.page.showButtonIntervalsDescription")}
                aside={
                  <BigSwitch
                    checked={draft.showButtonIntervals}
                    onCheckedChange={(v) => setDraft({ ...draft, showButtonIntervals: v })}
                    aria-label={tr("settings.page.showButtonIntervalsTitle")}
                  />
                }
              />
              <Block
                title={tr("settings.page.showRemainingCountTitle")}
                description={tr("settings.page.showRemainingCountDescription")}
                aside={
                  <BigSwitch
                    checked={draft.showRemainingCount}
                    onCheckedChange={(v) => setDraft({ ...draft, showRemainingCount: v })}
                    aria-label={tr("settings.page.showRemainingCountTitle")}
                  />
                }
              />
              <Block
                title={tr("settings.page.showCardTimerTitle")}
                description={tr("settings.page.showCardTimerDescription")}
                aside={
                  <BigSwitch
                    checked={draft.showCardTimer}
                    onCheckedChange={(v) => setDraft({ ...draft, showCardTimer: v })}
                    aria-label={tr("settings.page.showCardTimerTitle")}
                  />
                }
              />
              <Block
                title={tr("settings.page.spaceAnswersCardTitle")}
                description={tr("settings.page.spaceAnswersCardDescription")}
                aside={
                  <BigSwitch
                    checked={draft.spaceAnswersCard}
                    onCheckedChange={(v) => setDraft({ ...draft, spaceAnswersCard: v })}
                    aria-label={tr("settings.page.spaceAnswersCardTitle")}
                  />
                }
              />
              <Block
                title={tr("settings.page.audioInterruptOnAnswerTitle")}
                description={tr("settings.page.audioInterruptOnAnswerDescription")}
                aside={
                  <BigSwitch
                    checked={draft.audioInterruptOnAnswer}
                    onCheckedChange={(v) => setDraft({ ...draft, audioInterruptOnAnswer: v })}
                    aria-label={tr("settings.page.audioInterruptOnAnswerTitle")}
                  />
                }
              />
              <Block
                title={tr("settings.page.minimalReviewChromeTitle")}
                description={tr("settings.page.minimalReviewChromeDescription")}
                aside={
                  <BigSwitch
                    checked={draft.minimalReviewChrome}
                    onCheckedChange={(v) => setDraft({ ...draft, minimalReviewChrome: v })}
                    aria-label={tr("settings.page.minimalReviewChromeTitle")}
                  />
                }
              />
            </Group>
            <Disclosure id="study-defaults" defaultOpen open={!!(shown.desiredRetention || shown.leechThreshold || shown.maxAnswerSeconds)} title={tr("settings.page.studyDefaultsDisclosure")}>
              <Group title={tr("settings.page.studyDefaultsFsrsGroup")} note={tr("settings.page.studyDefaultsNote")}>
                <Block
                  title={tr("decks.options.label.desiredRetention")}
                  description={tr("settings.page.desiredRetentionDescription")}
                  aside={<span className="settings-retention">{fmtPercent(draft.desiredRetention, { maximumFractionDigits: 0 })}</span>}
                >
                  <div>
                    <Slider
                      min={0.7}
                      max={0.99}
                      step={0.01}
                      value={[draft.desiredRetention]}
                      onValueChange={([v]) => setDraft({ ...draft, desiredRetention: Math.round(v * 100) / 100 })}
                      aria-label={tr("decks.options.label.desiredRetention")}
                      aria-valuetext={fmtPercent(draft.desiredRetention, { maximumFractionDigits: 0 })}
                      className="py-2"
                    />
                    <div className="tabular flex justify-between text-xs text-muted-foreground"><span>{fmtPercent(0.7, { maximumFractionDigits: 0 })}</span><span>{fmtPercent(0.99, { maximumFractionDigits: 0 })}</span></div>
                    {shown.desiredRetention && <p className="mt-1 text-xs text-destructive">{translateSettingsError(shown.desiredRetention, tr)}</p>}
                  </div>
                </Block>
                <Block
                  title={tr("decks.options.label.learningSteps")}
                  description={tr("settings.page.learningStepsDescription")}
                >
                  <StepsInput
                    value={draft.learningSteps}
                    onChange={(v) => setDraft({ ...draft, learningSteps: v })}
                    ariaLabel={tr("decks.options.label.learningSteps")}
                  />
                </Block>
                <Block
                  title={tr("decks.options.label.relearningSteps")}
                  description={tr("settings.page.relearningStepsDescription")}
                >
                  <StepsInput
                    value={draft.relearningSteps}
                    onChange={(v) => setDraft({ ...draft, relearningSteps: v })}
                    ariaLabel={tr("decks.options.label.relearningSteps")}
                  />
                </Block>
              </Group>
              <Group title={tr("settings.page.studyDefaultsOrderGroup")}>
                <Block
                  title={tr("decks.options.label.newOrder")}
                  description={tr("settings.page.newOrderDescription")}
                  stackAside
                  aside={
                    <Select value={draft.newOrder} onValueChange={(v) => setDraft({ ...draft, newOrder: v as SettingsDraft["newOrder"] })}>
                      <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.newOrder")}><SelectValue /></ChoiceTrigger>
                      <ChoiceContent align="end">
                        <SelectItem value="added">{tr("decks.options.newOrderAdded")}</SelectItem>
                        <SelectItem value="added-desc">{tr("decks.options.newOrderNewest")}</SelectItem>
                        <SelectItem value="deck">{tr("decks.options.newOrderDeck")}</SelectItem>
                        <SelectItem value="random">{tr("decks.options.orderRandom")}</SelectItem>
                      </ChoiceContent>
                    </Select>
                  }
                />
                <Block
                  title={tr("decks.options.label.reviewOrder")}
                  description={tr("settings.page.reviewOrderDescription")}
                  stackAside
                  aside={
                    <Select value={draft.reviewOrder} onValueChange={(v) => setDraft({ ...draft, reviewOrder: v as SettingsDraft["reviewOrder"] })}>
                      <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.reviewOrder")}><SelectValue /></ChoiceTrigger>
                      <ChoiceContent align="end">
                        <SelectItem value="due">{tr("decks.options.reviewOrderDue")}</SelectItem>
                        <SelectItem value="retrievability">{tr("decks.options.reviewOrderWeakest")}</SelectItem>
                        <SelectItem value="retrievability-desc">{tr("decks.options.reviewOrderStrongest")}</SelectItem>
                        <SelectItem value="random">{tr("decks.options.orderRandom")}</SelectItem>
                      </ChoiceContent>
                    </Select>
                  }
                />
                <Block
                  title={tr("decks.options.label.newMix")}
                  description={tr("settings.page.newMixDescription")}
                  stackAside
                  aside={
                    <Select value={draft.newMix} onValueChange={(v) => setDraft({ ...draft, newMix: v as SettingsDraft["newMix"] })}>
                      <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.newMix")}><SelectValue /></ChoiceTrigger>
                      <ChoiceContent align="end">
                        <SelectItem value="mix">{tr("decks.options.newMixSpread")}</SelectItem>
                        <SelectItem value="first">{tr("decks.options.newMixFirst")}</SelectItem>
                        <SelectItem value="last">{tr("decks.options.newMixLast")}</SelectItem>
                      </ChoiceContent>
                    </Select>
                  }
                />
                <Block
                  title={tr("decks.options.label.burySiblings")}
                  description={tr("settings.page.burySiblingsDescription")}
                  aside={
                    <BigSwitch
                      checked={draft.burySiblings}
                      onCheckedChange={(v) => setDraft({ ...draft, burySiblings: v })}
                      aria-label={tr("decks.options.label.burySiblings")}
                    />
                  }
                />
                <Block
                  title={tr("decks.options.label.buryReviewSiblings")}
                  description={tr("settings.page.buryReviewSiblingsDescription")}
                  aside={
                    <BigSwitch
                      checked={draft.buryReviewSiblings}
                      onCheckedChange={(v) => setDraft({ ...draft, buryReviewSiblings: v })}
                      aria-label={tr("decks.options.label.buryReviewSiblings")}
                    />
                  }
                />
              </Group>
              <Group title={tr("settings.page.studyDefaultsLeechesAudioGroup")}>
                <Block
                  title={tr("decks.options.label.leechThreshold")}
                  description={tr("settings.page.leechThresholdDescription")}
                  stackAside
                  aside={
                    <NumberField
                      label={tr("decks.options.label.leechThreshold")}
                      hideLabel
                      min={0}
                      className="sm:w-36"
                      suffix={tr("decks.options.suffixLapses")}
                      value={draft.leechThreshold}
                      error={translateSettingsError(shown.leechThreshold, tr)}
                      onChange={(v) => setDraft({ ...draft, leechThreshold: v })}
                    />
                  }
                />
                <Block
                  title={tr("decks.options.label.leechAction")}
                  description={tr("settings.page.leechActionDescription")}
                  stackAside
                  aside={
                    <Select value={draft.leechAction} onValueChange={(v) => setDraft({ ...draft, leechAction: v as SettingsDraft["leechAction"] })}>
                      <ChoiceTrigger className="w-full sm:w-56" aria-label={tr("decks.options.label.leechAction")}><SelectValue /></ChoiceTrigger>
                      <ChoiceContent align="end">
                        <SelectItem value="tag">{tr("decks.options.leechActionTag")}</SelectItem>
                        <SelectItem value="suspend">{tr("decks.options.leechActionSuspend")}</SelectItem>
                      </ChoiceContent>
                    </Select>
                  }
                />
                <Block
                  title={tr("decks.options.label.maxAnswerSeconds")}
                  description={tr("settings.page.maxAnswerSecondsDescription")}
                  stackAside
                  aside={
                    <NumberField
                      label={tr("decks.options.label.maxAnswerSeconds")}
                      hideLabel
                      min={0}
                      className="sm:w-36"
                      suffix="s"
                      value={draft.maxAnswerSeconds}
                      error={translateSettingsError(shown.maxAnswerSeconds, tr)}
                      onChange={(v) => setDraft({ ...draft, maxAnswerSeconds: v })}
                    />
                  }
                />
                <Block
                  title={tr("decks.options.label.audioAutoplay")}
                  description={tr("settings.page.audioAutoplayDescription")}
                  aside={
                    <BigSwitch
                      checked={draft.audioAutoplay}
                      onCheckedChange={(v) => setDraft({ ...draft, audioAutoplay: v })}
                      aria-label={tr("decks.options.label.audioAutoplay")}
                    />
                  }
                />
              </Group>
            </Disclosure>
          </>
        );
      case "ai":
        return (
          <AiSection
            ai={draft.ai}
            saved={saved}
            errors={shown}
            onChange={(ai) => setDraft((d) => d && { ...d, ai })}
            onConnected={() => {
              // The connection is already saved. Keep unsaved grading and study edits in the draft.
              setSaved((s) => s && { ...s, ai: { ...s.ai, assistantEnabled: true } });
              setDraft((d) => d && { ...d, ai: { ...d.ai, assistantEnabled: true } });
            }}
          />
        );
      case "appearance":
        return <AppearanceSection deferred={deferred} />;
      case "plugins":
        return <PluginsSection />;
      case "data":
        return (
          <>
            <DataSection dbPath={saved.dbPath} mediaDir={saved.mediaDir} />
            <CleanupSection />
          </>
        );
      case "privacy":
        return (
          <>
            <PrivacySection />
            <ActivitySection />
            <HiddenAuthorsSection />
          </>
        );
      case "keys":
        return <ShortcutsSection />;
      case "about":
        if (mode === "phone") {
          return (
            <>
              <Group note={rich(tr("settings.page.contactDescription", { email: CONTACT_EMAIL }), { email: (v) => <span className="text-foreground/90">{v}</span> })}>
                <Block>
                  <div className="flex items-center gap-3.5">
                    <Logo className="size-10 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <span data-settings-title className="sr-only">{tr("settings.page.etude_6ae937")}</span>
                      <Wordmark className="text-[1.35rem] leading-none" />
                      <div className="mt-1 text-[13px] text-muted-foreground">
                        {rich(tr("settings.page.aboutVersion", { version: saved.version ?? tr("settings.page.unknown") }), { version: (v) => <span className="tabular text-foreground/90">{v}</span> })}
                      </div>
                    </div>
                  </div>
                  <UpdateSettingsRow />
                </Block>
                <PhoneRow icon={<Mail />} title={tr("settings.page.contactUs")} data={{ "data-contact": "" }} onClick={() => openMail(contactMail())} />
              </Group>
              <Group title={tr("feedback.settingsTitle")} note={tr("feedback.settingsDescription")}>
                <PhoneRow icon={<Bug />} title={tr("feedback.reportBug")} onClick={() => openFeedback({ kind: "bug", screen: "settings" })} />
                <PhoneRow icon={<Lightbulb />} title={tr("feedback.suggestIdea")} onClick={() => openFeedback({ kind: "idea", screen: "settings" })} />
              </Group>
              <Group title={tr("settings.phone.group.resources")}>
                {/* The website sells Sync and paid decks, so the store apps don't link to it. */}
                {ABOUT_LINKS.filter((l) => canShowPurchases() || l.label !== "Website").map((l) => (
                  <PhoneRow
                    key={l.href}
                    icon={<l.icon />}
                    title={l.label === "Website" ? tr("settings.page.website") : l.label === "Docs" ? tr("settings.page.docs") : l.label}
                    href={l.href}
                    external
                  />
                ))}
              </Group>
            </>
          );
        }
        return (
          <>
            <Group>
              <Block>
                <div className="flex items-center gap-3.5">
                  <Logo className="size-10 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span data-settings-title className="sr-only">{tr("settings.page.etude_6ae937")}</span>
                    <Wordmark className="text-[1.35rem] leading-none" />
                    <div className="mt-1 text-[13px] text-muted-foreground">
                      {rich(tr("settings.page.aboutVersion", { version: saved.version ?? tr("settings.page.unknown") }), { version: (v) => <span className="font-mono text-[12px] text-foreground/90">{v}</span> })}
                    </div>
                  </div>
                </div>
                <UpdateSettingsRow />
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm" data-about-links>
                  {/* The website sells Sync and paid decks, so the store apps don't link to it. */}
                  {ABOUT_LINKS.filter((l) => canShowPurchases() || l.label !== "Website").map((l) => (
                    <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground">
                      <l.icon className="size-3.5" />
                      {l.label === "Website" ? tr("settings.page.website") : l.label === "Docs" ? tr("settings.page.docs") : l.label}
                    </a>
                  ))}
                  <a href={contactMail()} onClick={(e) => (e.preventDefault(), openMail(contactMail()))} className="inline-flex items-center gap-1.5 font-medium text-muted-foreground transition-colors hover:text-foreground" data-contact>
                    <Mail className="size-3.5" />
                    {tr("settings.page.contactUs")}
                  </a>
                </div>
                <p className="text-[13px] text-muted-foreground">
                  {rich(tr("settings.page.contactDescription", { email: CONTACT_EMAIL }), { email: (v) => <span className="text-foreground/90">{v}</span> })}
                </p>
                {!serverless() && !isNativeApp() && (
                  <p className="text-[13px] text-muted-foreground">
                    {rich(tr("settings.page.updateCommand"), { code: (v) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11.5px] text-foreground/85">{v}</code> })}
                  </p>
                )}
              </Block>
              <Block
                title={tr("feedback.settingsTitle")}
                description={tr("feedback.settingsDescription")}
                stackAside
                aside={
                  <div className="flex gap-2" data-feedback-buttons>
                    <Action variant="outline" onClick={() => openFeedback({ kind: "bug", screen: "settings" })}>
                      <Bug className="size-4" />
                      {tr("feedback.reportBug")}
                    </Action>
                    <Action variant="outline" onClick={() => openFeedback({ kind: "idea", screen: "settings" })}>
                      <Lightbulb className="size-4" />
                      {tr("feedback.suggestIdea")}
                    </Action>
                  </div>
                }
              />

            </Group>
            <DesktopSection />
          </>
        );
    }
  };

  /** Everything `body` takes from this page. */
  const reads = (g: GroupId, deferred: boolean): unknown[] => [
    g, deferred, mode, locale, saved,
    ...(g === "study" || g === "ai" ? [draft, shown] : g === "account" ? [acct, directAccount] : []),
  ];

  const sectionView = (g: GroupId, headingLevel: "h1" | "h2" = "h2") => {
    const H = headingLevel === "h1" ? PageTitle : "h2";
    const height = defer && groupIndex(g) > through ? DEFERRED_HEIGHT[g] : undefined;
    return (
      <section key={g} data-group={g} data-deferred={height ? "" : undefined} aria-labelledby={`settings-h-${g}`} className="scroll-mt-6">
        <H
          id={`settings-h-${g}`}
          data-settings-heading
          className={
            mode === "phone"
              ? "px-2 text-[31px] leading-[1.08] font-bold tracking-[-0.03em] text-foreground"
              : headingLevel === "h2"
                ? "settings-heading"
                : undefined
          }
        >
          {groupLabel(g)}
        </H>
        {intro[g] && (
          <p
            data-settings-intro
            className={
              mode === "phone"
                ? "mt-2 mb-6 max-w-[600px] px-2 text-[15px] leading-normal text-pretty text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground"
                : "settings-intro"
            }
          >
            {intro[g]}
          </p>
        )}
        <SettingsPageContext.Provider value={g}>
          <div className="flex flex-col gap-6" style={height ? { height } : undefined}><SectionBody reads={reads(g, !!height)} render={() => body(g, !!height)} /></div>
        </SettingsPageContext.Provider>
      </section>
    );
  };

  const hits = searchHits(q, mode === "phone" ? 40 : INDEX.length);
  const searchBox = (placeholder: string, containerClassName?: string) => (
    <SearchField
      containerClassName={containerClassName}
      ref={searchRef}
      value={q}
      onChange={(e) => changeQuery(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && hits[0]) {
          e.preventDefault();
          goHit(hits[0]);
        } else if (e.key === "Escape") {
          setQ("");
          (e.target as HTMLInputElement).blur();
        }
      }}
      placeholder={placeholder}
      aria-label={tr("settings.page.search_settings_255b07")}
      autoComplete="off"
      spellCheck={false}
      clear={q ? { label: tr("settings.page.clear_search_3b7ea5"), run: () => setQ("") } : undefined}
    />
  );

  const hitGroups = GROUPS.map((g) => ({ g, rows: hits.filter((h) => h.g === g.id) })).filter((x) => x.rows.length);
  const resultsPage = (
    <div className="settings-results">
      <h2 className="settings-heading">{tr("settings.page.search_results_e978b0")}</h2>
      <div role="listbox" aria-label={tr("settings.page.search_results_e978b0")} data-settings-results className="flex flex-col gap-5">
        {hitGroups.map(({ g, rows }) => (
          <div key={g.id} role="group" aria-label={groupLabel(g.id)}>
            <GroupLabel>{groupLabel(g.id)}</GroupLabel>
            <Card>
              {rows.map((h) => (
                <button key={h.label} type="button" role="option" aria-selected={h === hits[0]} onMouseDown={(e) => e.preventDefault()} onClick={() => goHit(h)} className="settings-hit">
                  <span className="min-w-0"><Marked text={searchLabel(h.label)} q={q} /></span>
                  <ArrowRight aria-hidden />
                </button>
              ))}
            </Card>
          </div>
        ))}
      </div>
      {!hits.length && (
        <Card className="settings-empty">
          <p role="status">{tr("settings.page.noSearchResults", { query: q })}</p>
          <Action variant="outline" onClick={() => setQ("")}>{tr("settings.page.clear_search_3b7ea5")}</Action>
        </Card>
      )}
    </div>
  );

  const rail = (current: GroupId) => (
    <div className="settings-rail">
      <div className="settings-rail-head">
        <PageTitle>{tr("settings.page.settings_74a883")}</PageTitle>
        {saved.version && <span>v{saved.version}</span>}
      </div>
      <div className="settings-search">
        {searchBox(tr("settings.page.search_settings_255b07"))}
        {!q && <kbd aria-hidden="true">/</kbd>}
      </div>
      <nav aria-label={tr("settings.page.sections_9bae91")}>
        {GROUPS.map((g) => (
          <Fragment key={g.id}>
            {RAIL_BREAKS.has(g.id) && <hr />}
            <a
              href={`#${g.id}`}
              data-id={g.id}
              aria-current={!searching && current === g.id ? (mode === "page" ? "true" : "page") : undefined}
              onClick={(e) => {
                e.preventDefault();
                open(g.id);
              }}
              className="settings-rail-item"
            >
              <g.icon strokeWidth={1.8} />
              {groupLabel(g.id)}
            </a>
          </Fragment>
        ))}
      </nav>
    </div>
  );

  const saveBar = (
    <div
      className={cn(
        "et-glass-popover sticky bottom-4 phone:bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 mt-10 flex items-center gap-2 rounded-full phone:rounded-[var(--et-r-md)] px-5 py-2.5 transition-opacity",
        dirty ? "opacity-100" : "pointer-events-none opacity-0",
      )}
      aria-hidden={!dirty}
    >
      <span className="min-w-0 truncate text-sm">{invalid ? <span className="text-destructive">{tr("settings.page.some_fields_need_fixing_ecc2a1")}</span> : <span className="text-muted-foreground">{tr("settings.page.unsaved_changes_a710c2")}</span>}</span>
      <div className="flex-1" />
      <Action variant="ghost" disabled={saving} onClick={() => setDraft(draftOf(saved))} tabIndex={dirty ? 0 : -1}>
        <RotateCcw className="size-4" />{tr("settings.page.discard")}
      </Action>
      <Action onClick={save} disabled={saving || invalid} tabIndex={dirty ? 0 : -1}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{tr(studyOnly ? "settings.page.saveStudy" : "settings.common.save")}
      </Action>
    </div>
  );

  if (mode === "phone") {
    return (
      <PhoneSettingsView
        rootRef={rootRef}
        active={active}
        navDir={phoneNavDir}
        acct={acct}
        signedIn={signedIn}
        email={email}
        summary={summary}
        studyTrailing={dayOk ? hour12(day) : tr("settings.page.dayStartSummary")}
        q={q}
        hits={hits}
        goHit={goHit}
        search={searchBox(tr("settings.page.search_settings_255b07"), "phone-settings-search")}
        backToList={backToList}
        open={open}
        sectionView={sectionView}
        saveBar={saveBar}
      />
    );
  }

  const current = mode === "split" ? active ?? spy : spy;
  return (
    <div ref={rootRef} data-settings-mode={mode}>
      <ProfileHeader acct={acct} inner="max-w-[1070px] px-8 max-sm:px-5" onSignIn={openSignIn} />
      <div className="mx-auto w-full max-w-[1070px] px-8 pb-10 ui-page-after-cover max-sm:px-5">
        <div className="settings-frame">
          <div className="settings-grid">
            {rail(current)}
            <div className="min-w-0">
              {searching && resultsPage}
              {/* Hidden, not unmounted: open editors keep their drafts through a search. */}
              <div hidden={searching} className="flex flex-col gap-[54px]">
                {mode === "split" ? sectionView(current) : GROUPS.map((g) => sectionView(g.id))}
              </div>
              {saveBar}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function PhoneSettingsView({
  rootRef,
  active,
  navDir,
  acct,
  signedIn,
  email,
  summary,
  studyTrailing,
  q,
  hits,
  goHit,
  search,
  backToList,
  open,
  sectionView,
  saveBar,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  active: GroupId | null;
  navDir: "push" | "pop" | null;
  acct: AccountStatus | null;
  signedIn: boolean;
  email: string | null | undefined;
  summary: Record<GroupId, string>;
  studyTrailing: string;
  q: string;
  hits: Hit[];
  goHit(h: Hit): void;
  search: React.ReactNode;
  backToList(): void;
  open(g: GroupId): void;
  sectionView(g: GroupId, headingLevel?: "h1" | "h2"): React.ReactNode;
  saveBar: React.ReactNode;
}) {
  const { t, locale, localeName } = useI18n();
  const soundsOn = useSounds();
  const monochrome = useAccent() === null;
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    if (active) return;
    const update = () => {
      const collapse = Math.min(1, Math.max(0, window.scrollY / 56));
      rootRef.current?.style.setProperty("--phone-collapse", String(collapse));
      setFolded(collapse >= 0.85);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [active, rootRef]);

  const phoneGroups = useMemo(
    () => new Set(GROUPS.filter((g) => !isPhone() || !PHONE_HIDDEN_GROUPS.has(g.id)).map((g) => g.id)),
    [],
  );

  const soundSaver = useRevertibleSave(soundsOn, (v) => void setSounds(v, { save: false }));
  const toggleSounds = async (v: boolean) => {
    try {
      await soundSaver.save(v, () => setSounds(v));
      if (v) playSound("tick");
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };

  const syncActive = signedIn && Boolean(acct?.me?.sync.active);
  const bodyAnim = navDir === "push" ? "m-nav-push" : navDir === "pop" ? "m-nav-pop" : "";

  return (
    <div ref={rootRef} data-settings-mode="phone">
      <PhoneSettingsBar title={active ? groupLabel(active) : null} onBack={active ? backToList : undefined} folded={!!active || folded} />

      <div key={active ?? "__list"} className={bodyAnim}>
        <div className={cn("mx-auto w-full max-w-xl px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))]", active ? "pt-[calc(5.125rem+env(safe-area-inset-top))]" : "pt-[calc(55px+env(safe-area-inset-top))]")}>
          {active ? (
            sectionView(active, "h1")
          ) : (
            <>
              <div className="phone-collapse-title">
                <h1 className="text-[34px] leading-[1.06] font-[640] tracking-[-0.035em] text-foreground">
                  {tr("settings.page.settings_74a883")}
                </h1>
              </div>

              {search}
              {q.trim() ? (
                <PhoneSearchResults q={q} hits={hits} goHit={goHit} />
              ) : (
                <>
                  {/* Grouped inset surface card for the 52px-avatar Account row (matches 07-market-settings studio) */}
                  <button
                    type="button"
                    data-phone-settings-account
                    onClick={() => {
                      haptic("light");
                      open("account");
                    }}
                    className="phone-settings-account"
                  >
                    <MyAvatar
                      size={52}
                      initial={signedIn ? (acct?.me?.displayName || email || "").slice(0, 1).toUpperCase() : undefined}
                      className="shrink-0 bg-[var(--phone-wash-strong)]"
                    />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-[18px] leading-tight font-[620] tracking-[-0.02em] text-foreground">
                        {signedIn ? acct?.me?.displayName || tr("settings.page.account") : tr("settings.page.account")}
                      </strong>
                      <span className="mt-0.5 flex items-center gap-1.5 truncate text-[14px] text-[var(--phone-sub,var(--muted-foreground))]">
                        {syncActive && (
                          <span className="size-[7px] shrink-0 rounded-full bg-[var(--review,#5cc49a)]" aria-hidden="true" />
                        )}
                        <span className="truncate">
                          {signedIn
                            ? syncActive
                              ? tr("settings.page.emailSyncOn", { email: email ?? "" })
                              : email ?? ""
                            : tr("settings.page.notSignedIn")}
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="size-[17px] shrink-0 text-[var(--phone-muted,var(--muted-foreground))]" aria-hidden="true" />
                  </button>

                  <nav aria-label={tr("settings.page.sections_9bae91")} className="flex flex-col">
                    <PhoneSettingsSection title={t("settings.phone.group.workspace")}>
                      {phoneGroups.has("study") && (
                        <PhoneRow
                          onClick={() => open("study")}
                          icon={<Clock />}
                          title={groupLabel("study")}
                          value={studyTrailing}
                        />
                      )}
                      {phoneGroups.has("appearance") && (
                        <PhoneRow
                          onClick={() => open("appearance")}
                          icon={<Palette />}
                          title={groupLabel("appearance")}
                          value={
                        monochrome ? (
                          <span className="phone-settings-row-fit">
                            <span>{summary.appearance}</span>
                            <span>&nbsp;· {t("settings.phone.accent.monochrome")}</span>
                          </span>
                        ) : (
                          summary.appearance
                        )
                      }
                        />
                      )}
                      {phoneGroups.has("ai") && (
                        <PhoneRow
                          onClick={() => open("ai")}
                          icon={<Logo className="text-current" />}
                          title={groupLabel("ai")}
                          value={summary.ai}
                        />
                      )}
                    </PhoneSettingsSection>

                    <PhoneSettingsSection title={t("settings.phone.group.syncData")}>
                      <PhoneRow
                        onClick={() => open("account")}
                        icon={<Cloud />}
                        title={t("settings.phone.cloudSync")}
                        value={syncActive ? t("settings.appearance.reduceMotion.on") : t("settings.common.off")}
                      />
                      {phoneGroups.has("data") && (
                        <PhoneRow
                          onClick={() => open("data")}
                          icon={<Database />}
                          title={groupLabel("data")}
                        />
                      )}
                    </PhoneSettingsSection>

                    <PhoneSettingsSection title={t("settings.phone.group.preferences")}>
                      <div className="phone-settings-row" data-icon="">
                        <span className="phone-settings-row-icon"><Volume2 /></span>
                        <label htmlFor="phone-settings-sounds" className="phone-settings-row-copy">
                          <span className="phone-settings-row-title">{t("settings.appearance.sounds.title")}</span>
                        </label>
                        <BigSwitch
                          id="phone-settings-sounds"
                          checked={soundsOn}
                          onCheckedChange={(v) => void toggleSounds(v)}
                          aria-label={t("settings.appearance.sounds.title")}
                        />
                      </div>
                      {phoneGroups.has("appearance") && (
                        <PhoneRow
                          onClick={() => open("appearance")}
                          icon={<Globe />}
                          title={t("settings.language.title")}
                          value={localeName(locale)}
                        />
                      )}
                    </PhoneSettingsSection>

                    <PhoneSettingsSection title={t("settings.phone.group.app")}>
                      {phoneGroups.has("privacy") && (
                        <PhoneRow
                          onClick={() => open("privacy")}
                          icon={<Shield />}
                          title={groupLabel("privacy")}
                        />
                      )}
                      {phoneGroups.has("about") && (
                        <PhoneRow
                          onClick={() => open("about")}
                          icon={<Info />}
                          title={groupLabel("about")}
                          value={summary.about}
                        />
                      )}
                    </PhoneSettingsSection>
                  </nav>
                </>
              )}
            </>
          )}
          {saveBar}
        </div>
      </div>
    </div>
  );
}

function PhoneSettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="phone-settings-group">
      <h2>{title}</h2>
      <Card>{children}</Card>
    </div>
  );
}

/** The top bar every phone Settings screen shares: menu (or ‹ Settings) on the left, the centred title, Ask on the right. */
function PhoneSettingsBar({ title, onBack, folded }: { title: string | null; onBack?: () => void; folded: boolean }) {
  return (
    <div
      data-collapse-driven={onBack ? undefined : "true"}
      data-folded={folded ? "true" : "false"}
      className="phone-settings-bar fixed inset-x-0 top-0 z-20 flex h-[calc(3.75rem+env(safe-area-inset-top))] items-end"
    >
      <div className="relative z-10 flex h-[3.75rem] w-full items-center justify-between gap-2 px-4">
        <div className="shrink-0">
          {onBack ? (
            <button
              type="button"
              data-phone-back=""
              aria-label={tr("settings.phone.back")}
              onClick={() => {
                haptic("light");
                onBack();
              }}
              className="-ml-2 inline-flex min-h-[44px] items-center gap-0.5 rounded-[12px] pr-2.5 pl-0.5 text-[16px] font-[520] text-[var(--phone-sub,var(--muted-foreground))] transition-colors active:bg-[var(--phone-wash)] active:text-foreground"
            >
              <ChevronLeft className="size-[21px] shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{tr("settings.page.settings_74a883")}</span>
            </button>
          ) : (
            <PhoneMenuButton className="-ml-2" />
          )}
        </div>
        <span
          key={title ?? "__root"}
          aria-hidden={!folded}
          className={cn(
            "pointer-events-none absolute inset-y-0 left-1/2 max-w-[46%] -translate-x-1/2 truncate text-[17px] leading-[3.75rem] font-[620] tracking-[-0.018em] text-foreground",
            !onBack && "phone-collapse-nav-title",
          )}
        >
          {title ?? tr("settings.page.settings_74a883")}
        </span>
        <PhoneAskButton />
      </div>
    </div>
  );
}

/** Live results for the phone search: matching rows, grouped under the section they live in. */
function PhoneSearchResults({ q, hits, goHit }: { q: string; hits: Hit[]; goHit(h: Hit): void }) {
  if (!hits.length) {
    return (
      <div data-settings-results>
        <PhoneSettingsState icon={<SearchX />} title={tr("settings.phone.search.emptyTitle")} text={tr("settings.page.noSearchResults", { query: q.trim() })} inline />
      </div>
    );
  }
  return (
    <nav aria-label={tr("settings.page.search_results_e978b0")} data-settings-results className="flex flex-col">
      {GROUPS.filter((g) => hits.some((h) => h.g === g.id)).map((g) => (
        <PhoneSettingsSection key={g.id} title={groupLabel(g.id)}>
          {hits.filter((h) => h.g === g.id).map((h) => (
            <PhoneRow key={h.label} icon={g.id === "ai" ? <Logo className="text-current" /> : <g.icon />} title={<Marked text={searchLabel(h.label)} q={q} />} onClick={() => goHit(h)} />
          ))}
        </PhoneSettingsSection>
      ))}
    </nav>
  );
}

/** One centred message on the open canvas: nothing found, or Settings couldn't load. */
function PhoneSettingsState({ icon, title, text, action, inline }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode; inline?: boolean }) {
  return (
    <div className="phone-settings-state" data-inline={inline ? "" : undefined} role="status">
      <span className="phone-settings-state-icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

/** The shape of the page while settings load: the root list, or a section's cards. */
function PhoneSettingsSkeleton({ section }: { section: boolean }) {
  const rows = (n: number) => (
    <div className="phone-settings-skeleton-card">
      {Array.from({ length: n }, (_, i) => (
        <div key={i}>
          <span className="m-shimmer size-5 shrink-0 rounded-[6px]" />
          <span className="m-shimmer h-3.5 rounded-[5px]" style={{ width: `${34 + ((i * 17) % 28)}%` }} />
        </div>
      ))}
    </div>
  );
  return (
    <div
      role="status"
      aria-label={tr("settings.phone.loading")}
      className={cn("m-reveal mx-auto flex w-full max-w-xl flex-col gap-6 px-5 pb-12", section ? "pt-[calc(5.125rem+env(safe-area-inset-top))]" : "pt-[calc(55px+env(safe-area-inset-top))]")}
    >
      {!section && (
        <div className="flex flex-col gap-4">
          <span className="m-shimmer h-9 w-36 rounded-[8px]" />
          <span className="m-shimmer h-[42px] w-full rounded-full" />
          <div className="phone-settings-account" aria-hidden="true">
            <span className="m-shimmer size-[52px] shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="m-shimmer h-4 w-32 rounded-[5px]" />
              <span className="m-shimmer h-3 w-44 rounded-[5px]" />
            </span>
          </div>
        </div>
      )}
      {rows(3)}
      {rows(2)}
      {section && rows(3)}
    </div>
  );
}
