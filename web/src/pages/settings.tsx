import { currentLocale, fmtHour, fmtPercent, t as tr, useI18n } from "@/lib/i18n";
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BookOpen, Bug, ChevronLeft, ChevronRight, Clock, Cloud, Database, Globe, Info, Keyboard, Lightbulb, Loader2, Mail, MessageSquareCheck, Palette, Puzzle, RotateCcw, Save, Search, Shield, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { StepsInput } from "@/components/deck-steps-input";
import "./settings.css";
import { ProfileHeader } from "@/components/profile-header";
import { Skeleton } from "@/components/ui/skeleton";
import { api, peekSettings } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { UpdateSettingsRow } from "@/components/update-bar";
import { Logo, Wordmark } from "@/components/logo";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { settingsChanges } from "@/components/settings-changes";
import { AiSection } from "@/components/settings-ai";
import { AppearanceSection } from "@/components/settings-appearance";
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
import { currentTheme, THEME_EVENT } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { BigSwitch, Block, Disclosure, Group, NumberField, REVEAL_EVENT, SettingsPageContext, rich, translateSettingsError } from "@/components/settings-ui";
import { draftOf, matchPreset, type SettingsDraft, type SettingsResponse } from "@/components/settings-model";

// Desktop shows every section on one scrolling page with a table of contents; iPad (or a narrow window) shows
// a section list beside one section; a phone shows the list, and a tap opens the section on its own page.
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
const isGroup = (id: string): id is GroupId => GROUPS.some((g) => g.id === id);
const groupLabel = (id: GroupId) => tr(`settings.section.${id}`);
const groupIndex = (id: GroupId) => GROUPS.findIndex((g) => g.id === id);

// Approximate desktop body heights, only while offscreen. Keep all headings in
// the document so the scroll spy and scrollbar still span the whole page.
const DEFERRED_HEIGHT: Partial<Record<GroupId, string>> = { appearance: "160rem", ai: "90rem", keys: "155rem" };

/** Deep links to controls inside a section. */
const ANCHOR_GROUP: Record<string, GroupId> = { profile: "account", sync: "account", navigation: "appearance", "ai-agents": "ai", cleanup: "data", desktop: "about" };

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
  { g: "ai", label: "Agents", words: "ask etude agents profiles tutor personality avatar body picture brain model reasoning effort default switch hermes gemini claude code codex acp external command" },
  { g: "ai", label: "Providers", words: "ask agents chatgpt openrouter key custom endpoint sign in" },
  { g: "ai", label: "Test", words: "test try check grading works" },
  { g: "ai", label: "Decision model", words: "decision verdict model url timeout endpoint advanced", fold: "ai-endpoints" },
  { g: "ai", label: "Feedback model", words: "feedback model url timeout temperature endpoint advanced", fold: "ai-endpoints" },
  { g: "ai", label: "Vision model", words: "vision drawings images endpoint advanced", fold: "ai-endpoints" },
  { g: "appearance", label: "Customize navigation", words: "compact menu sidebar workspace layout home more" },
  { g: "appearance", label: "Theme", words: "theme dark light mode system night snow paper midnight colour color" },
  { g: "appearance", label: "Accent color", words: "accent color colour highlight primary button tint brand" },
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

function searchHits(q: string) {
  const w = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!w.length) return [];
  return INDEX.filter((e) => desktopApp() || !["The etude command", "Use with an AI agent", "Logs"].includes(e.label))
    // Notes isn't on phones yet, nor its file editor's keys or desktop sidebar shortcuts. Plugins are desktop and web only.
    .filter((e) => !isPhone() || (e.label !== "Vim keys" && e.label !== "Notes files" && e.label !== "Anywhere"))
    .filter((e) => !isNativeApp() || e.g !== "plugins")
    .filter((e) => canShowPurchases() || e.label !== "Selling decks")
    .filter((e) => {
      const t = `${e.label} ${searchLabel(e.label)} ${e.words} ${ALL_GROUPS.find((group) => group.id === e.g)?.label ?? ""} ${groupLabel(e.g)}`.toLowerCase();
      return w.every((v) => t.includes(v));
    })
    .slice(0, 8);
}
type Hit = (typeof INDEX)[number];

function Marked({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter((v) => v.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((part, i) => (i % 2 ? <b key={i} className="font-bold text-foreground">{part}</b> : part))}</>;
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
  const titles = [...root.querySelectorAll("[data-settings-title], [data-settings-section]")];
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
  for (const key of Object.keys(next) as (keyof SettingsDraft)[]) {
    if (JSON.stringify(current[key]) !== JSON.stringify(baseline[key])) {
      Object.assign(next, { [key]: current[key] });
    }
  }
  return next;
}

export function SettingsPage() {
  useI18n();
  const initialSettings = useMemo(() => peekSettings<SettingsResponse>(), []);
  const [saved, setSaved] = useState<SettingsResponse | null>(initialSettings);
  const [draft, setDraft] = useState<SettingsDraft | null>(() => (initialSettings ? draftOf(initialSettings) : null));
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acct, setAcct] = useState<AccountStatus | null>(() => peekAccountStatus());
  const [theme, setTheme] = useState(() => currentTheme());
  const themeName = themeLabel(theme, tr);
  const rootRef = useRef<HTMLDivElement>(null);
  const mode = useMode(rootRef);
  const { hash, params } = useLocation();
  const replaceInPane = useContext(ReplaceRouteContext);
  const initial = safeDecodeURIComponent(hash.slice(1));
  const initialGroup: GroupId | null = isGroup(initial) ? initial : Object.hasOwn(ANCHOR_GROUP, initial) ? ANCHOR_GROUP[initial] : null;
  const localJump = useRef<GroupId | null>(null);
  // Opening Account in the list is exploratory; a sign-in link is an explicit request.
  const directAccount = initialGroup === "account" && (replaceInPane ? localJump.current !== "account" : history.state?.settings !== "account");
  // The section shown in split and phone mode (null on a phone: the list), and the one under the TOC on desktop.
  const [active, setActive] = useState<GroupId | null>(initialGroup);
  const [spy, setSpy] = useState<GroupId>(initialGroup ?? "study");
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const loadVersion = useRef(0);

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
      setSaved(s);
      setDraft((current) => mergeSettingsDraft(s, initialSettings && draftOf(initialSettings), current));
      setLoadError(null);
    } catch (e) {
      if (version === loadVersion.current && !initialSettings) setLoadError((e as Error).message);
    }
  }, [initialSettings]);
  useEffect(() => {
    load();
  }, [load]);

  // Only for the opening sentence and the phone's account row; the Account section loads its own.
  useEffect(() => {
    const get = (fresh = false) => account.status({ fresh }).then(setAcct, () => setAcct(null));
    void get(false);
    const onChange = () => void get(true);
    window.addEventListener(ACCOUNT_EVENT, onChange);
    window.addEventListener(STOREKIT_EVENT, onChange);
    return () => {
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
      // Reload so key status covers any new variable names.
      const s = (await api.settings()) as SettingsResponse;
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
    setQ("");
    remember(g);
    if (mode === "page") {
      setSpy(g);
      jumping.current = window.setTimeout(() => (jumping.current = null), 900);
      rootRef.current?.querySelector(`[data-group="${g}"]`)?.scrollIntoView({ block: "start" });
      return;
    }
    setActive(g);
    setSpy(g);
    window.scrollTo(0, 0);
  };

  const pending = useRef<Hit | null>(null);
  const goHit = (h: Hit) => {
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
    return () => window.clearTimeout(t);
  }, [active]);

  // Desktop: highlight the section at the top of the window in the table of contents.
  const jumping = useRef<number | null>(null);
  useEffect(() => {
    if (!saved || mode !== "page") return;
    const onScroll = () => {
      if (jumping.current) return;
      let cur: GroupId = GROUPS[0].id;
      for (const g of GROUPS) {
        const el = rootRef.current?.querySelector(`[data-group="${g.id}"]`);
        if (el && el.getBoundingClientRect().top <= 180) cur = g.id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = GROUPS[GROUPS.length - 1].id;
      setSpy(cur);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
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
  const shown = dirty ? errors : {};

  if (!saved || !draft) {
    return (
      <div ref={rootRef} className="mx-auto w-full max-w-[1140px] px-5 py-10 phone:pt-[calc(1.25rem+env(safe-area-inset-top))] sm:px-8 lg:px-12">
        <h1 className="score-serif score-display mb-6 text-[2rem] leading-[1.1] text-foreground">{tr("settings.page.settings_74a883")}</h1>
        {loadError ? (
          <div className="rounded-[14px] p-6 text-sm ring-1 ring-destructive/40 ring-inset">
            <p className="text-destructive">{tr("settings.page.loadError", { error: loadError })}</p>
            <Button variant="outline" size="sm" className="mt-4" onClick={load}>{tr("settings.page.try_again_d8b839")}</Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-6 w-80 max-w-full rounded-full" />
            <Skeleton className="h-80 w-full rounded-[24px]" />
            <Skeleton className="h-40 w-full rounded-[24px]" />
          </div>
        )}
      </div>
    );
  }

  const signedIn = !!acct?.signedIn && !!acct.me;
  const email = acct?.me?.email ?? acct?.email ?? null;
  const preset = matchPreset(draft.ai, saved.defaults?.ai);
  const gradingOff = draft.ai.gradingEnabled === false || !draft.ai.feedback;
  const day = draft.dayStartHour;
  const dayOk = typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 23;

  const intro: Record<GroupId, React.ReactNode> = {
    account: null,
    study: dayOk ? rich(tr(day > 0 && day < 7 ? "settings.page.introStudyEarly" : "settings.page.introStudy", { hour: hour12(day) })) : tr("settings.page.introStudyDefault"),
    ai: gradingOff ? rich(tr("settings.page.introAiOff")) : preset ? rich(tr("settings.page.introAiPreset", { provider: tr(`settings.page.provider.${preset}`) })) : tr("settings.page.introAiCustom"),
    appearance: rich(tr("settings.page.introAppearance", { theme: themeName })),
    plugins: tr("settings.page.introPlugins"),
    data: tr(serverless() ? "settings.page.introDataBrowser" : "settings.page.introDataLocal"),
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
            <Disclosure id="study-defaults" open={!!(shown.desiredRetention || shown.leechThreshold || shown.maxAnswerSeconds)} title={tr("settings.page.studyDefaultsDisclosure")}>
              <Group title={tr("settings.page.studyDefaultsFsrsGroup")} note={tr("settings.page.studyDefaultsNote")}>
                <Block
                  title={tr("decks.options.label.desiredRetention")}
                  description={tr("settings.page.desiredRetentionDescription")}
                  stackAside
                  aside={
                    <div className="w-full sm:w-56">
                      <div className="flex items-center gap-3">
                        <Slider
                          min={0.7}
                          max={0.99}
                          step={0.01}
                          value={[draft.desiredRetention]}
                          onValueChange={([v]) => setDraft({ ...draft, desiredRetention: Math.round(v * 100) / 100 })}
                          aria-label={tr("decks.options.label.desiredRetention")}
                          className="flex-1 py-2"
                        />
                        <span className="tabular w-11 text-right text-sm font-medium">{fmtPercent(draft.desiredRetention, { maximumFractionDigits: 0 })}</span>
                      </div>
                      <div className="tabular -mt-1 flex justify-between pr-14 text-[11px] text-muted-foreground"><span>70%</span><span>99%</span></div>
                      {shown.desiredRetention && <p className="mt-1 text-xs text-destructive">{translateSettingsError(shown.desiredRetention, tr)}</p>}
                    </div>
                  }
                />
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
                      <SelectTrigger className="phone:h-10 h-9 w-full sm:w-56" aria-label={tr("decks.options.label.newOrder")}><SelectValue /></SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="added">{tr("decks.options.newOrderAdded")}</SelectItem>
                        <SelectItem value="added-desc">{tr("decks.options.newOrderNewest")}</SelectItem>
                        <SelectItem value="deck">{tr("decks.options.newOrderDeck")}</SelectItem>
                        <SelectItem value="random">{tr("decks.options.orderRandom")}</SelectItem>
                      </SelectContent>
                    </Select>
                  }
                />
                <Block
                  title={tr("decks.options.label.reviewOrder")}
                  description={tr("settings.page.reviewOrderDescription")}
                  stackAside
                  aside={
                    <Select value={draft.reviewOrder} onValueChange={(v) => setDraft({ ...draft, reviewOrder: v as SettingsDraft["reviewOrder"] })}>
                      <SelectTrigger className="phone:h-10 h-9 w-full sm:w-56" aria-label={tr("decks.options.label.reviewOrder")}><SelectValue /></SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="due">{tr("decks.options.reviewOrderDue")}</SelectItem>
                        <SelectItem value="retrievability">{tr("decks.options.reviewOrderWeakest")}</SelectItem>
                        <SelectItem value="retrievability-desc">{tr("decks.options.reviewOrderStrongest")}</SelectItem>
                        <SelectItem value="random">{tr("decks.options.orderRandom")}</SelectItem>
                      </SelectContent>
                    </Select>
                  }
                />
                <Block
                  title={tr("decks.options.label.newMix")}
                  description={tr("settings.page.newMixDescription")}
                  stackAside
                  aside={
                    <Select value={draft.newMix} onValueChange={(v) => setDraft({ ...draft, newMix: v as SettingsDraft["newMix"] })}>
                      <SelectTrigger className="phone:h-10 h-9 w-full sm:w-56" aria-label={tr("decks.options.label.newMix")}><SelectValue /></SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="mix">{tr("decks.options.newMixSpread")}</SelectItem>
                        <SelectItem value="first">{tr("decks.options.newMixFirst")}</SelectItem>
                        <SelectItem value="last">{tr("decks.options.newMixLast")}</SelectItem>
                      </SelectContent>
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
                      <SelectTrigger className="phone:h-10 h-9 w-full sm:w-56" aria-label={tr("decks.options.label.leechAction")}><SelectValue /></SelectTrigger>
                      <SelectContent align="end">
                        <SelectItem value="tag">{tr("decks.options.leechActionTag")}</SelectItem>
                        <SelectItem value="suspend">{tr("decks.options.leechActionSuspend")}</SelectItem>
                      </SelectContent>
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
            onChange={(ai) => setDraft({ ...draft, ai })}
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
                {!serverless() && (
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
                    <Button variant="outline" size="sm" className="phone:h-10 h-8 gap-1.5" onClick={() => openFeedback({ kind: "bug", screen: "settings" })}>
                      <Bug className="size-4" />
                      {tr("feedback.reportBug")}
                    </Button>
                    <Button variant="outline" size="sm" className="phone:h-10 h-8 gap-1.5" onClick={() => openFeedback({ kind: "idea", screen: "settings" })}>
                      <Lightbulb className="size-4" />
                      {tr("feedback.suggestIdea")}
                    </Button>
                  </div>
                }
              />

            </Group>
            <DesktopSection />
          </>
        );
    }
  };

  const sectionView = (g: GroupId, headingLevel: "h1" | "h2" = "h2") => {
    const H = headingLevel;
    const height = defer && groupIndex(g) > through ? DEFERRED_HEIGHT[g] : undefined;
    return (
      <section key={g} data-group={g} data-deferred={height ? "" : undefined} aria-labelledby={`settings-h-${g}`} className="scroll-mt-6">
        <H id={`settings-h-${g}`} className={cn("score-serif score-display text-foreground", H === "h1" ? "text-[2rem] leading-[1.1]" : "text-[1.625rem] leading-[1.15] max-lg:text-[1.5rem]")}>
          {groupLabel(g)}
        </H>
        {intro[g] && (
          <p data-settings-intro className="mt-2 mb-6 max-w-[600px] text-[15px] leading-normal text-pretty text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground">
            {intro[g]}
          </p>
        )}
        <SettingsPageContext.Provider value={g}>
          <div className="flex flex-col gap-7" style={height ? { height } : undefined}>{body(g, !!height)}</div>
        </SettingsPageContext.Provider>
      </section>
    );
  };

  const hits = searchHits(q);
  const searchBox = (placeholder: string, className?: string, big = false) => (
    <div className={cn("relative", className)}>
      <Search className={cn("pointer-events-none absolute top-1/2 -translate-y-1/2 text-muted-foreground", big ? "left-4 size-[18px]" : "left-3 size-4")} />
      <input
        ref={searchRef}
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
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
        className={cn("w-full rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] pr-10 pl-10 text-[14.5px] phone:text-[16px] text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary/60 [&::-webkit-search-cancel-button]:hidden", big ? "h-12 pl-11 pr-12 text-[15.5px]" : "h-10")}
      />
      {q && (
        <button type="button" aria-label={tr("settings.page.clear_search_3b7ea5")} onClick={() => setQ("")} className="absolute top-1/2 right-2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
  const results = (
    <div role="listbox" aria-label={tr("settings.page.search_results_e978b0")} data-settings-results className="flex flex-col gap-0.5">
      {hits.length ? (
        hits.map((h) => (
          <button
            key={`${h.g}-${h.label}`}
            role="option"
            aria-selected={false}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => goHit(h)}
            className="flex flex-col items-start gap-px rounded-[10px] px-3 py-2 text-left text-[14.5px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <span><Marked text={searchLabel(h.label)} q={q} /></span>
            <span className="text-xs font-medium text-muted-foreground/80">{groupLabel(h.g)}</span>
          </button>
        ))
      ) : (
        <p className="px-3 py-2 text-[13.5px] leading-snug text-muted-foreground">{tr("settings.page.noSearchResults", { query: q })}</p>
      )}
    </div>
  );

  const saveBar = (
    <div
      className={cn(
        "et-glass-popover sticky bottom-4 phone:bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 mt-10 flex items-center gap-2 rounded-full px-5 py-2.5 transition-opacity",
        dirty ? "opacity-100" : "pointer-events-none opacity-0",
      )}
      aria-hidden={!dirty}
    >
      <span className="min-w-0 truncate text-sm">{invalid ? <span className="text-destructive">{tr("settings.page.some_fields_need_fixing_ecc2a1")}</span> : <span className="text-muted-foreground">{tr("settings.page.unsaved_changes_a710c2")}</span>}</span>
      <div className="flex-1" />
      <Button variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={saving} onClick={() => setDraft(draftOf(saved))} tabIndex={dirty ? 0 : -1}>
        <RotateCcw className="size-4" />{tr("settings.page.discard")}
      </Button>
      <Button size="sm" className="phone:h-10 gap-1.5 h-8" onClick={save} disabled={saving || invalid} tabIndex={dirty ? 0 : -1}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{tr(studyOnly ? "settings.page.saveStudy" : "settings.common.save")} <kbd className="hidden text-[10px] opacity-60 sm:inline">Ctrl S</kbd>
      </Button>
    </div>
  );

  const openSignIn = () => goHit({ g: "account", label: "Sign in or create an account", words: "", fold: "signin" });

  if (mode === "phone") {
    return (
      <div ref={rootRef} data-settings-mode="phone">
        {!active && <ProfileHeader acct={acct} inner="max-w-xl px-5" onSignIn={openSignIn} />}
        <div className={cn("mx-auto w-full max-w-xl px-5 pb-6", active ? "pt-[calc(1.25rem+env(safe-area-inset-top))]" : "pt-7")}>
        {active ? (
          <>
            <button
              type="button"
              onClick={backToList}
              className="-ml-1.5 mb-3 inline-flex h-10 items-center gap-0.5 pr-2 text-[15px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
            >
              <ChevronLeft className="size-5" />
              {tr("settings.page.settings_74a883")}
            </button>
            {sectionView(active, "h1")}
          </>
        ) : (
          <>
            <h1 className="score-serif score-display mb-4 text-[2rem] leading-[1.1] text-foreground">{tr("settings.page.settings_74a883")}</h1>
            {searchBox(tr("settings.page.search_settings_255b07"), "mb-3")}
            {q ? (
              <div className="et-glass-popover rounded-[20px] p-1.5">{results}</div>
            ) : (
              <nav aria-label={tr("settings.page.sections_9bae91")} className="flex flex-col gap-[18px]">
                <PhoneList>
                  {GROUPS.map((g) => (
                    <PhoneRow key={g.id} onClick={() => open(g.id)} Icon={g.icon} title={groupLabel(g.id)} sub={summary[g.id]} />
                  ))}
                </PhoneList>
              </nav>
            )}
          </>
        )}
        {saveBar}
        </div>
      </div>
    );
  }

  if (mode === "split") {
    const cur = active ?? spy;
    return (
      <div ref={rootRef} data-settings-mode="split">
        <ProfileHeader acct={acct} inner="max-w-[1040px] px-8 max-sm:px-5" onSignIn={openSignIn} />
        {/* A narrow desktop window: the sections become a row of chips above the section, still the desktop layout. */}
        <div className="@container mx-auto w-full max-w-[1040px] px-8 pt-9 pb-10 max-sm:px-5">
        <h1 className="score-serif score-display mb-6 text-[2rem] leading-[1.1] text-foreground">{tr("settings.page.settings_74a883")}</h1>
        <div className="grid grid-cols-[200px_minmax(0,1fr)] items-start gap-8 @max-[500px]:grid-cols-1 @max-[500px]:gap-5">
          <nav aria-label={tr("settings.page.sections_9bae91")} className="sticky top-6 flex flex-col gap-0.5 @max-[500px]:static @max-[500px]:flex-row @max-[500px]:flex-wrap @max-[500px]:gap-1">
            {searchBox(tr("settings.page.search"), "mb-3 @max-[500px]:w-full")}
            {q
              ? results
              : GROUPS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    data-id={g.id}
                    aria-current={cur === g.id ? "page" : undefined}
                    onClick={() => open(g.id)}
                    className={cn(
                      "flex h-10 w-full items-center gap-2.5 rounded-[12px] px-3 text-left text-[14.5px] whitespace-nowrap text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground @max-[500px]:h-9 @max-[500px]:w-auto @max-[500px]:rounded-full",
                      cur === g.id && "bg-sidebar-accent font-semibold text-foreground",
                    )}
                  >
                    <g.icon className="size-[18px] shrink-0" strokeWidth={1.9} />
                    <span className="truncate">{groupLabel(g.id)}</span>
                  </button>
                ))}
          </nav>
          <div className="min-w-0 max-w-[660px]">
            {sectionView(cur)}
            {saveBar}
          </div>
        </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} data-settings-mode="page">
      <ProfileHeader acct={acct} inner="max-w-[1140px] px-12" onSignIn={openSignIn} />
      <div className="mx-auto w-full max-w-[1140px] px-12 pt-10 pb-10">
      <div className="grid grid-cols-[minmax(0,1fr)_180px] items-start gap-x-14">
        <div className="relative mb-11">
          <h1 className="score-serif score-display mb-5 text-[2rem] leading-[1.1] text-foreground">{tr("settings.page.settings_74a883")}</h1>
          {searchBox(tr("settings.page.search_settings_255b07"), undefined, true)}
          {q && <div className="et-glass-popover absolute top-full right-0 left-0 z-30 mt-2 rounded-[20px] p-1.5">{results}</div>}
        </div>
        <div className="col-start-1 row-start-2 flex min-w-0 flex-col gap-[54px]">
          {GROUPS.map((g) => sectionView(g.id))}
          {saveBar}
        </div>
        <nav aria-label={tr("settings.page.on_this_page_b5658f")} className="sticky top-8 col-start-2 row-span-2 row-start-1 flex flex-col gap-px pt-2.5">
          <div className="px-2.5 pb-2 text-[11.5px] font-bold tracking-[0.12em] text-muted-foreground/70 uppercase">{tr("settings.page.on_this_page_b5658f")}</div>
          {GROUPS.map((g) => (
            <a
              key={g.id}
              href={`#${g.id}`}
              data-id={g.id}
              aria-current={spy === g.id ? "true" : undefined}
              onClick={(e) => {
                e.preventDefault();
                open(g.id);
              }}
              className={cn("rounded-[10px] px-3 py-1.5 text-[14px] text-muted-foreground transition-colors hover:bg-sidebar-accent/70 hover:text-foreground", spy === g.id && "bg-sidebar-accent font-semibold text-foreground")}
            >
              {groupLabel(g.id)}
            </a>
          ))}
        </nav>
      </div>
      </div>
    </div>
  );
}

function PhoneList({ children }: { children: React.ReactNode }) {
  return <div className="settings-card overflow-hidden rounded-[24px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]">{children}</div>;
}

function PhoneRow({ title, sub, Icon, icon, onClick }: { title: string; sub: string; Icon?: React.ComponentType<{ className?: string; strokeWidth?: number }>; icon?: React.ReactNode; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="settings-block relative flex min-h-[66px] w-full items-center gap-3.5 px-4 py-3 text-left transition-colors active:bg-accent"
    >
      {icon ?? (Icon && (
        <span className="grid size-8 shrink-0 place-items-center text-muted-foreground">
          <Icon className="size-[19px]" strokeWidth={1.85} />
        </span>
      ))}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15.5px] font-medium text-foreground">{title}</span>
        <span className="mt-px block truncate text-[13px] text-muted-foreground">{sub}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" />
    </button>
  );
}
