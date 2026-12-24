import { t as tr } from "@/lib/i18n";
import { Clock, Cloud, Database, Info, Keyboard, MessageSquareCheck, Palette, Puzzle, Shield } from "lucide-react";
import { canShowPurchases, desktopApp, isNativeApp } from "@/lib/platform";
import { isPhone } from "@/lib/device";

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
export const GROUPS = ALL_GROUPS.filter((g) => g.id !== "plugins" || !isNativeApp());
export type GroupId = (typeof ALL_GROUPS)[number]["id"];
/** Sections the rail sets apart with a hairline above. */
export const RAIL_BREAKS = new Set<GroupId>(["ai", "keys"]);
export const isGroup = (id: string): id is GroupId => GROUPS.some((g) => g.id === id);
export const groupLabel = (id: GroupId) => tr(`settings.section.${id}`);
export const groupIndex = (id: GroupId) => GROUPS.findIndex((g) => g.id === id);

// Approximate desktop body heights, only while offscreen. Keep all headings in
// the document so the scroll spy and scrollbar still span the whole page.
export const DEFERRED_HEIGHT: Partial<Record<GroupId, string>> = { appearance: "160rem", ai: "90rem", keys: "155rem" };

/** Deep links to controls inside a section. */
export const ANCHOR_GROUP: Record<string, GroupId> = { profile: "account", sync: "account", account: "account", navigation: "appearance", "ai-agents": "ai", "ai-remote-host": "ai", cleanup: "data", desktop: "about" };

/** What search knows: [section, row title as shown, extra words]. A row inside a fold names the fold. */
export const INDEX: { g: GroupId; label: string; words: string; fold?: string }[] = [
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
  { g: "ai", label: "Connect AI in one click", words: "quick setup connect claude code codex antigravity hermes chatgpt etude ai api key anthropic openai gemini openrouter ollama lm studio local models" },
  { g: "ai", label: "Who grades your answers", words: "provider openrouter openai chatgpt local ollama preset quick setup" },
  { g: "ai", label: "API keys", words: "key token openrouter openai" },
  { g: "ai", label: "ChatGPT plan", words: "chatgpt plus pro sign in" },
  { g: "ai", label: "Feedback", words: "feedback automatically language explanation" },
  { g: "ai", label: "Remote agent host", words: "remote agent host server tailscale connect token external harness ask" },
  { g: "ai", label: "Agents", words: "ask etude agents profiles tutor personality avatar body picture brain model reasoning effort default switch hermes gemini claude code codex acp external command", fold: "ai-custom-profiles" },
  { g: "ai", label: "Providers", words: "ask agents chatgpt openrouter key custom endpoint sign in", fold: "ai-custom-profiles" },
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
  "Connect AI in one click": "settings.ai.quick.title",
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
export const searchLabel = (label: string) => SEARCH_LABEL_KEYS[label] ? tr(SEARCH_LABEL_KEYS[label]) : label;

/** What a phone doesn't have: the desktop keyboard shortcuts and sidebar, interface zoom and the plugin host. */
export const PHONE_HIDDEN_GROUPS = new Set<GroupId>(["keys", "plugins"]);
const PHONE_HIDDEN_ROWS = new Set(["Vim keys", "Notes files", "Anywhere", "Customize navigation", "Zoom"]);
export function searchHits(q: string, limit = 8) {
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
export type Hit = (typeof INDEX)[number];

export function Marked({ text, q }: { text: string; q: string }) {
  const words = q.trim().split(/\s+/).filter((v) => v.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return <>{text.split(re).map((part, i) => (i % 2 ? <mark key={i} className="bg-transparent font-semibold text-foreground">{part}</mark> : part))}</>;
}

/** Search hits that live in the profile header rather than in a section. */
export const PROFILE_HITS = new Set(["Your picture", "Banner"]);

export function findRow(page: HTMLElement | null, g: GroupId, label: string): Element | null {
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
