// Ctrl/⌘K: a unified command palette over a blurred page that searches decks,
// Notebook pages, app commands, and plugin commands together — with scope filters (All / Decks / Pages / Commands)
// and ">" as a quick shorthand for Commands-only. Enter opens or runs, ⌘/Ctrl+Enter studies a deck, and Tab on a
// page (or a placeable command) lets you pick which pane it opens in.
import { shortcutBlocked } from "@/lib/shortcut-blocked";
import { useTerminal } from "@/components/terminal-host";
import { NoteIcon } from "@/editor/note-icon";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import {
  BarChart3, Database,
  BookOpen,
  Calendar,
  ChevronRight,
  FilePlus2,
  Globe,
  Layers,
  MessageSquarePlus,
  PanelLeft,
  PanelRight,
  Plus,
  Puzzle,
  Search,
  Settings,
  Store,
  Terminal,
  X,
} from "lucide-react";
import { api, type DeckNode, type NoteSummary } from "@/lib/api";
import { isLocal } from "@/lib/transport";
import { findPages, fold, pagePaths, recentPages, type PageHit } from "@/lib/page-find";
import { isPhone } from "@/lib/device";
import { isNativeApp } from "@/lib/platform";
import { appPath, navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { defaultEditorialSkin, skinUrl } from "@/lib/deck-skins";
import { EtudeImg } from "@/lib/local-url";
import { DeckBadge } from "@/components/deck-icon";
import { AgentsIcon, HomeIcon, TypesIcon } from "@/components/nav-icons";
import { toast } from "sonner";
import { WEB_HOME, canWebTabs, isWebTab, webTabs, webTitle } from "@/lib/web-tabs";
import { applyView, viewNow } from "@/lib/view-remote";
import { openScreen } from "@/lib/screen-tabs";
import { chatToPanel } from "@/lib/agent-events";
import { PlacePicker, canPlaceLive, type Place } from "@/components/place-picker";
import { EXIT_MS, prefersReducedMotion, usePresence, useRetainedValue } from "@/lib/motion-presence";
import { usePluginCommands, type PluginCommand } from "@/lib/plugins";
import { currentLocale, t, useI18n } from "@/lib/i18n";
import { studyRemainingCounts } from "@/lib/study-counts";

/** Other parts of the app (a search button, a menu) can open it with this event. */
export const DECK_FINDER_EVENT = "etude:deck-finder";
/** `q` starts the box with that text (">" opens straight into the commands). */
export const openDeckFinder = (q?: string) => window.dispatchEvent(new CustomEvent(DECK_FINDER_EVENT, { detail: typeof q === "string" ? q : undefined }));

const enc = encodeURIComponent;
const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const FINDER_KEY = mac ? "⌘K" : "Ctrl+K";
const todo = (d: DeckNode) => studyRemainingCounts(d).total;
const leaf = (name: string) => name.split("::").pop()!;
const parentPath = (name: string) => name.split("::").slice(0, -1).join(" › ");

type Scope = "all" | "decks" | "pages" | "commands";

interface Hit {
  deck: DeckNode;
  score: number;
  /** Character positions in the deck's own name to bold. */
  marks: number[];
}

/** Where `q`'s characters appear in order inside `s` (all lowercased), preferring starts of words; null when they don't. */
function subsequence(s: string, q: string): number[] | null {
  const out: number[] = [];
  let from = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    let i = -1;
    // A word start is a better place for the letter than the middle of a word.
    for (let j = from; j < s.length; j++) {
      if (s[j] === ch && (j === 0 || /[\s\-_:./()]/.test(s[j - 1]))) {
        i = j;
        break;
      }
    }
    if (i < 0) i = s.indexOf(ch, from);
    if (i < 0) return null;
    out.push(i);
    from = i + 1;
  }
  return out;
}

function match(d: DeckNode, raw: string): Hit | null {
  const q = raw.trim().toLowerCase();
  const name = leaf(d.name).toLowerCase();
  const full = d.name.toLowerCase().replaceAll("::", " ");
  const range = (start: number, n: number) => Array.from({ length: n }, (_, i) => start + i);
  // The deck's own name counts most; its parents still find it ("307 week 3").
  if (name === q) return { deck: d, score: 1000, marks: range(0, q.length) };
  if (name.startsWith(q)) return { deck: d, score: 900 - name.length, marks: range(0, q.length) };
  const at = name.indexOf(q);
  if (at >= 0) return { deck: d, score: 700 - at - name.length / 10, marks: range(at, q.length) };
  // Words: each one has to start a word somewhere in the path ("307 week 3"). A word equal to a whole
  // path word counts more than one that only starts it, so "week 3" finds what's in Week 3 before Week 1 of Networking.
  const words = q.split(/\s+/).filter(Boolean);
  const tokens = full.split(/[\s\-_/.()]+/).filter(Boolean);
  if (words.length && words.every((w) => tokens.some((t) => t.startsWith(w)))) {
    const exact = words.filter((w) => tokens.includes(w)).length;
    const marks = words.flatMap((w) => {
      const i = name.search(new RegExp(`(^|[\\s\\-_/.()])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      return i >= 0 ? range(i === 0 && name.startsWith(w) ? 0 : i + 1, w.length) : [];
    });
    // The whole phrase in the path, as typed ("week 3" inside "… week 3 …"), beats words found far apart.
    const phrase = new RegExp(`(^|\\s)${q.replace(/\s+/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`).test(full) ? 80 : 0;
    return { deck: d, score: 500 + phrase + exact * 40 - full.length / 10 + marks.length * 2, marks };
  }
  const sub = subsequence(name, q.replace(/\s+/g, ""));
  if (sub) {
    const spread = sub[sub.length - 1] - sub[0];
    return { deck: d, score: 300 - spread - name.length / 10, marks: sub };
  }
  return null;
}

/** True when one of the words typed starts a word of the text: "lect" finds "lecture", not "select". */
function startsAWord(text: string, q: string): boolean {
  const t = fold(text);
  return fold(q).split(/\s+/).filter(Boolean).some((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u").test(t));
}

function Marked({ text, marks }: { text: string; marks: number[] }) {
  if (!marks.length) return <>{text}</>;
  const set = new Set(marks);
  return (
    <>
      {[...text].map((c, i) => (set.has(i) ? <b key={i} className="deck-finder-mark">{c}</b> : <span key={i}>{c}</span>))}
    </>
  );
}

/** Format a plugin shortcut like "Mod+Alt+I" into platform keycaps. */
function formatShortcutParts(shortcut: string): string[] {
  return shortcut
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const low = part.toLowerCase();
      if (low === "mod") return mac ? "⌘" : "Ctrl";
      if (low === "cmd" || low === "meta") return mac ? "⌘" : "Super";
      if (low === "ctrl" || low === "control") return mac ? "⌃" : "Ctrl";
      if (low === "alt" || low === "option") return mac ? "⌥" : "Alt";
      if (low === "shift") return mac ? "⇧" : "Shift";
      return part.length === 1 ? part.toUpperCase() : part;
    });
}

/** Mounted once by the app; listens for Ctrl/⌘K and the open event. */
export function DeckFinder({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState("");
  const terminal = useTerminal();
  const capture = !!terminal && !enabled;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled || capture;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k")) return;
      // In a canvas Ctrl/⌘+K adds a link to a shape.
      if ((e.target as HTMLElement | null)?.closest?.(".excalidraw")) return;
      if (!isPhone() && appPath() === "/start" && shortcutBlocked(e)) return;
      // On terminal-capable desktops the palette also works in Study, Browse and Deck.
      if (!enabledRef.current || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (document.querySelector("[role=dialog]:not([data-deck-finder]), [role=alertdialog]")) return;
      e.preventDefault();
      setFirst("");
      setOpen((o) => !o);
    };
    const ev = (e: Event) => {
      if (!enabledRef.current) return;
      setFirst(((e as CustomEvent).detail as string | undefined) ?? "");
      setOpen(true);
    };
    window.addEventListener("keydown", h, capture);
    window.addEventListener(DECK_FINDER_EVENT, ev);
    return () => {
      window.removeEventListener("keydown", h, capture);
      window.removeEventListener(DECK_FINDER_EVENT, ev);
    };
  }, [capture]);
  useEffect(() => {
    if (!enabled && !capture) setOpen(false);
  }, [enabled, capture]);
  return open ? <FinderPanel first={first} onClose={() => setOpen(false)} /> : null;
}

// ---------------------------------------------------------------- commands

interface Command {
  id: string;
  label: string;
  /** Other words that find it. */
  also?: string;
  hint?: string;
  shortcut?: string;
  icon: ComponentType<{ className?: string }>;
  isPlugin?: boolean;
  /** Surface in the initial "All" quick actions preview before typing. */
  quick?: boolean;
  /** Opens something in the Notebook: the second step asks where. */
  place?: { what: string; panel?: boolean; initial?: "tab" | "left" | "right" | "top" | "bottom"; slot?: "next" | "end"; open(p: Place): Promise<void> | void };
  run?(): void;
}

interface CommandHit {
  c: Command;
  marks: number[];
  score: number;
}

const fail = (e: unknown) => toast.error((e as Error)?.message || t("decks.finder.commandFailed"));
const where = (p: Extract<Place, { pane: number }>) => ({ where: p.zone, beside: { pane: p.pane }, ...(p.zone === "tab" && p.before !== undefined ? { before: p.before } : {}) }) as const;

// Search-only: keep the former translated commands and inflected screen names discoverable after the rename.
const formerNames: Record<string, [string, string]> = {
  de: ["Zur Bibliothek", "Zum Notizbuch"],
  es: ["Ir a Biblioteca", "Ir a Cuaderno"],
  fr: ["Aller à la Bibliothèque", "Aller au Carnet"],
  hi: ["लाइब्रेरी पर जाएँ", "नोटबुक पर जाएँ"],
  id: ["Buka Perpustakaan", "Buka Notebook"],
  it: ["Vai a Libreria", "Vai a Taccuino"],
  ja: ["ライブラリへ移動", "ノートブックへ移動"],
  ko: ["라이브러리로 이동", "노트로 이동"],
  nl: ["Naar Bibliotheek gaan", "Naar Notitieboek gaan"],
  pl: ["Biblioteka Przejdź do Biblioteki", "Przejdź do Notatnika"],
  "pt-BR": ["Ir para Biblioteca", "Ir para Caderno"],
  ru: ["Библиотека Перейти в Библиотеку", "Перейти в Блокнот"],
  tr: ["Kitaplık'a git", "Not Defteri'ne git"],
  uk: ["Бібліотека Перейти до бібліотеки", "Перейти до нотатника"],
  vi: ["Đi tới Thư viện", "Đi tới Sổ tay"],
  "zh-CN": ["资料库 前往资料库", "笔记本 前往笔记本"],
  "zh-TW": ["牌組庫 前往牌組庫", "筆記本 前往筆記本"],
};

function buildCommands(pluginCommands: PluginCommand[] = []): Command[] {
  const [oldDecks, oldNotes] = formerNames[currentLocale()] ?? ["", ""];
  const shell = viewNow().shell;
  const go = (route: string) => () => void applyView({ action: "go", route }).catch(fail);
  const screenHint = t("decks.finder.hintScreen");
  const out: Command[] = [
    ...pluginCommands.map((pc): Command => ({
      id: `plugin:${pc.pluginId}:${pc.id}`,
      label: pc.label,
      also: `${pc.pluginName} plugin`,
      hint: pc.pluginName,
      shortcut: pc.shortcut,
      icon: Puzzle,
      isPlugin: true,
      quick: true,
      run: pc.run,
    })),
    {
      id: "home",
      label: t("home.finder.goToHome"),
      also: "home start inicio foyer dashboard",
      hint: screenHint,
      shortcut: isNativeApp() ? undefined : "G H",
      icon: HomeIcon,
      quick: true,
      run: go("/start"),
    },
    {
      id: "chat",
      label: t("decks.finder.cmdNewChat"),
      also: "new chat ask agent etudex minimi conversation conversa",
      icon: MessageSquarePlus,
      quick: true,
      run: () => {
        if (isPhone()) chatToPanel({ key: Math.random().toString(36).slice(2, 9), conv: null });
        else if (!openScreen("/agents", "new")) navigate("/agents", { top: true });
      },
    },
    {
      id: "page",
      label: t("decks.finder.cmdNewPage"),
      also: "new page note create write pagina nota",
      icon: FilePlus2,
      quick: true,
      place: {
        what: t("decks.finder.untitled"),
        open: async (p) => {
          if (!("pane" in p)) return;
          const n = await api.createNote({ title: "" });
          await applyView({ action: "open", note: n.id, ...where(p) });
        },
      },
    },
    {
      id: "tab",
      label: t("decks.finder.cmdNewTab"),
      also: "new tab start page blank aba",
      icon: Plus,
      place: { what: t("decks.finder.cmdNewTab"), slot: "end", open: async (p) => void ("pane" in p && (await applyView({ action: "open", ...where(p) }))) },
    },
    ...(canWebTabs()
      ? [
          {
            id: "web",
            label: t("decks.finder.cmdNewWebTab"),
            also: "new web tab browser website internet url search link",
            icon: Globe,
            place: { what: t("decks.finder.cmdNewWebTab"), slot: "end", open: async (p: Place) => void ("pane" in p && (await applyView({ action: "open", note: webTabs.create(WEB_HOME), ...where(p) }))) },
          } satisfies Command,
        ]
      : []),
    { id: "panel", label: shell?.panel ? t("decks.finder.cmdCloseAskPanel") : t("decks.finder.cmdOpenAskPanel"), also: "ask panel chat side toggle painel", icon: PanelRight, run: () => void applyView({ action: "panel", open: !shell?.panel }).catch(fail) },
    { id: "sidebar", label: shell?.sidebar === "none" ? t("decks.finder.cmdOpenSidebar") : t("decks.finder.cmdCollapseSidebar"), also: "sidebar toggle rail barra lateral", icon: PanelLeft, run: () => void applyView({ action: "sidebar", mode: shell?.sidebar === "none" ? "rail" : "none" }).catch(fail) },
    ...(!isNativeApp()
      ? [
          {
            id: "go-plugins",
            label: t("settings.section.plugins"),
            also: "plugins plugin interface studio extensions ui theme css layout safe mode pomodoro customize",
            hint: screenHint,
            icon: Puzzle,
            quick: true,
            run: go("/settings#plugins"),
          } satisfies Command,
        ]
      : []),
    { id: "go-settings", label: t("decks.finder.cmdGoSettings"), also: "settings preferences options configuracoes", hint: screenHint, icon: Settings, quick: true, run: go("/settings") },
    { id: "go-library", label: t("decks.finder.cmdGoLibrary"), also: `library decks home biblioteca ${oldDecks} ${t("shell.nav.library")}`, hint: screenHint, icon: Layers, run: go("/?library=1") },
    { id: "go-notes", label: t("decks.finder.cmdGoNotebook"), also: `notebook notes pages caderno notas ${oldNotes} ${t("shell.nav.notebook")}`, hint: screenHint, icon: BookOpen, run: go("/notes") },
    { id: "go-etudex", label: "Go to Etudex", also: "etudex agents chat ai assistant agentes conversa", hint: screenHint, icon: AgentsIcon, run: go("/agents") },
    { id: "go-browse", label: t("decks.finder.cmdGoBrowse"), also: "browse cards search explorar", hint: screenHint, icon: Search, run: go("/browse") },
    { id: "go-stats", label: t("decks.finder.cmdGoStats"), also: "stats statistics charts estatisticas", hint: screenHint, icon: BarChart3, run: go("/stats") },
    { id: "go-types", label: t("shell.nav.cardTypes"), also: "types card types templates modelos tipos", hint: screenHint, icon: TypesIcon, run: go("/types") },
    { id: "go-agenda", label: t("decks.finder.cmdGoAgenda"), also: "agenda calendar exams deadlines due tasks calendario", hint: screenHint, icon: Calendar, run: go("/agenda") },
    { id: "go-market", label: t("decks.finder.cmdGoMarket"), also: "market shop store loja", hint: screenHint, icon: Store, run: go("/market") },
  ];
  // Phones have no panes to place things in.
  return isPhone() ? out.filter((c) => !c.place || c.id === "chat").map((c) => (c.place ? { ...c, place: undefined, run: () => chatToPanel({ key: Math.random().toString(36).slice(2, 9), conv: null }) } : c)) : out;
}

function findCommands(all: Command[], q: string, allowLooseSubsequence: boolean): CommandHit[] {
  const ql = fold(q).trim();
  if (!ql) return all.map((c) => ({ c, marks: [], score: 0 }));
  const words = ql.split(/\s+/).filter(Boolean);
  const hits: CommandHit[] = [];
  for (const c of all) {
    const l = fold(c.label);
    const range = (start: number, n: number) => Array.from({ length: n }, (_, i) => start + i);
    if (l === ql) {
      hits.push({ c, marks: range(0, ql.length), score: 1000 });
      continue;
    }
    if (l.startsWith(ql)) {
      hits.push({ c, marks: range(0, ql.length), score: 940 - l.length });
      continue;
    }
    const at = l.indexOf(ql);
    if (at >= 0) {
      const boundary = at === 0 || /[\s\-_:./()]/.test(l[at - 1]);
      hits.push({ c, marks: range(at, ql.length), score: (boundary ? 890 : 720) - at });
      continue;
    }
    const pool = fold(`${c.label} ${c.also ?? ""}`).split(/[\s\-_:./()]+/).filter(Boolean);
    if (words.length && words.every((w) => pool.some((tok) => tok.startsWith(w)))) {
      const exact = words.filter((w) => pool.includes(w)).length;
      const marks = words.flatMap((w) => {
        const i = l.search(new RegExp(`(^|[\\s\\-_:./()])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
        return i >= 0 ? range(i === 0 && l.startsWith(w) ? 0 : i + 1, w.length) : [];
      });
      // Exact alias hits (e.g. "plugins", "interface", "settings", "pomodoro") rank cleanly near top.
      const boost = exact === words.length ? 840 : 620 + exact * 40;
      hits.push({ c, marks, score: boost + marks.length * 2 });
      continue;
    }
    if (allowLooseSubsequence && words.length === 1 && ql.length >= 2) {
      const sub = subsequence(l, ql);
      if (sub) {
        const spread = sub[sub.length - 1] - sub[0];
        if (spread <= ql.length * 3 + 4) {
          hits.push({ c, marks: sub, score: 280 - spread });
        }
      }
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.c.label.localeCompare(b.c.label));
}

type FinderItem =
  | { kind: "deck"; id: string; hit: Hit }
  | { kind: "page"; id: string; hit: PageHit<NoteSummary> }
  | { kind: "command"; id: string; hit: CommandHit };

interface FinderSection {
  id: string;
  title: string;
  score: number;
  items: FinderItem[];
  more?: { count: number; onClick(): void };
}

// Stale-while-revalidate snapshot so Ctrl/⌘K renders immediately on repeat opens while fresh data loads.
let cachedDecks: DeckNode[] | null = null;
let cachedPages: NoteSummary[] | null = null;
let cachedFolders: Map<string, string> | null = null;

/** Rows still on their way: shimmer bones on a Veil plate, at the height of real rows. */
function FinderSkeleton({ rows }: { rows: number }) {
  return (
    <div className="et-sk-plate m-1.5 rounded-[14px]! px-3 py-1" aria-hidden="true" data-finder-loading="">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex h-12 items-center gap-3">
          <span className="et-shimmer size-8 shrink-0 rounded-lg" />
          <span className="grid flex-1 gap-2">
            <span className={cn("et-shimmer h-3 rounded-full", ["w-2/5", "w-1/3", "w-1/2"][i % 3])} />
            <span className={cn("et-shimmer h-2 rounded-full", ["w-1/4", "w-1/5", "w-1/3"][i % 3])} />
          </span>
          <span className="et-shimmer h-2.5 w-14 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function FinderPanel({ first, onClose }: { first: string; onClose(): void }) {
  const { t: tr, locale, fmtNumber } = useI18n();
  const phone = isPhone();
  const [decks, setDecks] = useState<DeckNode[] | null>(() => cachedDecks);
  const [pages, setPages] = useState<NoteSummary[] | null>(() => cachedPages);
  const [folders, setFolders] = useState<Map<string, string>>(() => cachedFolders ?? new Map());
  const [q, setQ] = useState(first);
  const [scope, setScope] = useState<Scope>(() => (first.trimStart().startsWith(">") ? "commands" : "all"));
  const [active, setActive] = useState(0);
  /** The second step: where the chosen thing opens. */
  const [placing, setPlacing] = useState<NonNullable<Command["place"]> | null>(null);
  /** The place is drawn on the Notebook itself, so the box steps aside. */
  const live = !!placing && canPlaceLive();
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const finishedRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const pendingThenRef = useRef<(() => void) | undefined>(undefined);
  const placingKeyRef = useRef(0);
  const wasPlacingRef = useRef(false);
  if (placing && !wasPlacingRef.current) placingKeyRef.current++;
  wasPlacingRef.current = Boolean(placing);
  const livePlacing = Boolean(live && placing && !closing);
  const livePlacePresence = usePresence(livePlacing, EXIT_MS.bar);
  const retainedLivePlace = useRetainedValue(livePlacing ? placing : null, livePlacePresence.mounted);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // Hover only moves the selection once the mouse really moves, so the list scrolling under a still pointer doesn't.
  const pointerMoved = useRef(false);

  useEffect(() => {
    let alive = true;
    const ctl = new AbortController();
    const timeout = window.setTimeout(() => ctl.abort(), 10_000);
    api
      .decks(false, { signal: ctl.signal })
      .then((d) => {
        cachedDecks = d;
        if (alive) setDecks(d);
      })
      .catch(() => {
        if (alive) setDecks((cur) => cur ?? []);
      });
    // Notes isn't on phones yet, so the finder lists only decks and commands there.
    if (!phone) {
      api
        .notes(false, { signal: ctl.signal })
        .then((n) => {
          cachedPages = n;
          if (alive) setPages(n);
        })
        .catch(() => {
          if (alive) setPages((cur) => cur ?? []);
        });
    }
    // Folders on this computer, open in the Notebook: their names, to say where a file found in one is.
    if (!phone && !isLocal()) {
      api
        .folders({ signal: ctl.signal })
        .then(
          (f) => {
            const map = new Map(f.folders.map((x) => [x.id, x.name]));
            cachedFolders = map;
            if (alive) setFolders(map);
          },
          () => {},
        );
    }
    return () => {
      alive = false;
      window.clearTimeout(timeout);
      ctl.abort();
    };
  }, [phone]);
  useLayoutEffect(() => {
    const prev = document.activeElement;
    input.current?.focus({ preventScroll: true });
    return () => {
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true });
    };
  }, []);

  const pluginCommands = usePluginCommands();
  const hasGtPrefix = q.trimStart().startsWith(">");
  const effectiveScope: Scope = hasGtPrefix ? "commands" : scope;
  const query = hasGtPrefix ? q.trimStart().slice(1).trim() : q.trim();

  const selectScope = (next: Scope) => {
    if (hasGtPrefix && next !== "commands") {
      setQ(q.trimStart().replace(/^>\s*/, ""));
    }
    setScope(next);
    requestAnimationFrame(() => input.current?.focus());
  };

  const terminal = useTerminal();
  const allCommands = useMemo(() => {
    const commands = buildCommands(pluginCommands);
    if (terminal) commands.push(
      { id: "terminal", label: t("terminal.toggle"), also: "terminal shell", icon: Terminal, shortcut: "Ctrl+`", run: () => terminal.toggle("floating") },
      { id: "new-terminal", label: t("terminal.new"), also: "terminal shell", icon: Terminal, run: () => terminal.toggle("floating", true) },
    );
    return commands;
  }, [pluginCommands, locale, terminal]);

  // Decks
  const deckResults = useMemo(() => {
    const all = (decks ?? []).filter((d) => !d.archived);
    if (!query) {
      // Before you type: the decks with the most waiting today, or top-level decks when nothing is due.
      const due = all.filter((d) => d.mode !== "watch" && todo(d) > 0);
      const hasDueDescendant = new Set<string>();
      for (const d of due) {
        let idx = d.name.lastIndexOf("::");
        while (idx > 0) {
          const anc = d.name.slice(0, idx);
          if (hasDueDescendant.has(anc)) break;
          hasDueDescendant.add(anc);
          idx = anc.lastIndexOf("::");
        }
      }
      const picks: Hit[] = due
        .filter((d) => !hasDueDescendant.has(d.name))
        .sort((a, b) => todo(b) - todo(a) || a.name.localeCompare(b.name))
        .map((deck) => ({ deck, score: 0, marks: [] }));
      if (picks.length) return { title: tr("decks.finder.sectionWaitingToday"), hits: picks };
      return { title: tr("decks.finder.sectionYourDecks"), hits: all.filter((d) => d.depth === 0).map((deck) => ({ deck, score: 0, marks: [] })) };
    }
    const hits = all.map((d) => match(d, query)).filter((h): h is Hit => !!h);
    hits.sort((a, b) => b.score - a.score || a.deck.depth - b.deck.depth || a.deck.name.localeCompare(b.deck.name));
    return { title: tr("decks.common.decks"), hits };
  }, [decks, query, locale, tr]);

  // Pages found by their text (the server searches the bodies), a moment after typing stops.
  const [inText, setInText] = useState<{ q: string; hits: (NoteSummary & { snippet: string })[] }>({ q: "", hits: [] });
  useEffect(() => {
    if (query.length < 2 || phone || effectiveScope === "decks" || effectiveScope === "commands") return setInText({ q: "", hits: [] });
    let alive = true;
    const timer = window.setTimeout(() => api.searchNotes(query, 12).then((hits) => alive && setInText({ q: query, hits }), () => {}), 140);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, phone, effectiveScope]);

  const pageResults = useMemo<PageHit<NoteSummary>[]>(() => {
    if (phone) return [];
    const list = pages ?? [];
    if (!query) return recentPages(list, 10);
    const byTitle = findPages(list, query, 30);
    const have = new Set(byTitle.map((h) => h.n.id));
    const paths = pagePaths(list);
    const diskPath = (n: NoteSummary) => [folders.get(n.local!.folder) ?? "", ...n.local!.path.split("/").slice(0, -1)].filter(Boolean).join(" › ");
    const byText =
      inText.q === query
        ? inText.hits
            .filter((n) => !have.has(n.id) && !n.archived && (n.local || startsAWord(n.snippet, query)))
            .map((n) => ({ n, score: 100, marks: [], path: n.local ? diskPath(n) : paths.get(n.id) ?? "", snippet: n.snippet }))
        : [];
    return [...byTitle, ...byText];
  }, [pages, query, inText, folders, phone]);

  // Commands & plugin commands (always searched — no ">" required!)
  const commandResults = useMemo(
    () => findCommands(allCommands, query, effectiveScope === "commands"),
    [allCommands, query, effectiveScope],
  );
  const pluginHits = useMemo(() => commandResults.filter((h) => h.c.isPlugin), [commandResults]);
  const appCommandHits = useMemo(() => commandResults.filter((h) => !h.c.isPlugin), [commandResults]);

  // Build ordered sections according to active scope and relevance.
  const sections = useMemo<FinderSection[]>(() => {
    const out: FinderSection[] = [];

    if (effectiveScope === "decks") {
      const slice = deckResults.hits.slice(0, query ? 50 : 12);
      if (slice.length) {
        out.push({
          id: "decks",
          title: deckResults.title,
          score: slice[0].score,
          items: slice.map((hit) => ({ kind: "deck", id: `deck:${hit.deck.id}`, hit })),
        });
      }
      return out;
    }

    if (effectiveScope === "pages") {
      const slice = pageResults.slice(0, query ? 50 : 12);
      if (slice.length) {
        out.push({
          id: "pages",
          title: query ? tr("decks.finder.sectionNotebook") : tr("decks.finder.sectionJumpBackIn"),
          score: slice[0].score,
          items: slice.map((hit) => ({ kind: "page", id: `page:${hit.n.id}`, hit })),
        });
      }
      return out;
    }

    if (effectiveScope === "commands") {
      if (pluginHits.length) {
        out.push({
          id: "plugins",
          title: tr("decks.finder.sectionPlugins"),
          score: pluginHits[0].score,
          items: pluginHits.map((hit) => ({ kind: "command", id: hit.c.id, hit })),
        });
      }
      if (appCommandHits.length) {
        out.push({
          id: "commands",
          title: tr("decks.finder.sectionCommands"),
          score: appCommandHits[0].score,
          items: appCommandHits.map((hit) => ({ kind: "command", id: hit.c.id, hit })),
        });
      }
      return out;
    }

    // Unified "All" scope
    if (!query) {
      // Balanced initial view: urgent decks + recent pages + quick commands all visible above the fold together.
      const deckSlice = deckResults.hits.slice(0, 3);
      if (deckSlice.length) {
        out.push({
          id: "decks",
          title: deckResults.title,
          score: 3,
          items: deckSlice.map((hit) => ({ kind: "deck", id: `deck:${hit.deck.id}`, hit })),
        });
      }
      const pageSlice = pageResults.slice(0, 2);
      if (pageSlice.length) {
        out.push({
          id: "pages",
          title: tr("decks.finder.sectionJumpBackIn"),
          score: 2,
          items: pageSlice.map((hit) => ({ kind: "page", id: `page:${hit.n.id}`, hit })),
        });
      }
      // Show at most 1 primary command per installed plugin (preferring shortcutted toggles) + core quick actions.
      const seenPlugins = new Set<string>();
      const quickPlugins: CommandHit[] = [];
      const sortedPlugins = [...pluginHits].sort((a, b) => Number(!!b.c.shortcut) - Number(!!a.c.shortcut));
      for (const hit of sortedPlugins) {
        const key = hit.c.hint ?? hit.c.id;
        if (seenPlugins.has(key)) continue;
        seenPlugins.add(key);
        quickPlugins.push(hit);
        if (quickPlugins.length >= 2) break;
      }
      const quickCore = appCommandHits.filter((h) => h.c.quick).slice(0, Math.max(2, 4 - quickPlugins.length));
      const quickAll = [...quickPlugins, ...quickCore].slice(0, 4);
      if (quickAll.length) {
        out.push({
          id: "commands",
          title: tr("decks.finder.sectionCommands"),
          score: 1,
          items: quickAll.map((hit) => ({ kind: "command", id: hit.c.id, hit })),
          more: allCommands.length > quickAll.length ? { count: allCommands.length, onClick: () => selectScope("commands") } : undefined,
        });
      }
      return out;
    }

    // Searching across everything: sort sections by their strongest hit so the best match is always row 0.
    const candidates: FinderSection[] = [];
    if (deckResults.hits.length) {
      const slice = deckResults.hits.slice(0, 20);
      candidates.push({
        id: "decks",
        title: tr("decks.common.decks"),
        score: slice[0].score,
        items: slice.map((hit) => ({ kind: "deck", id: `deck:${hit.deck.id}`, hit })),
      });
    }
    if (pageResults.length) {
      const slice = pageResults.slice(0, 20);
      candidates.push({
        id: "pages",
        title: tr("decks.finder.sectionNotebook"),
        score: slice[0].score,
        items: slice.map((hit) => ({ kind: "page", id: `page:${hit.n.id}`, hit })),
      });
    }
    if (pluginHits.length) {
      const slice = pluginHits.slice(0, 8);
      candidates.push({
        id: "plugins",
        title: tr("decks.finder.sectionPlugins"),
        score: slice[0].score + 15, // Slight tie-breaker so explicit plugin names jump to top
        items: slice.map((hit) => ({ kind: "command", id: hit.c.id, hit })),
      });
    }
    if (appCommandHits.length) {
      const slice = appCommandHits.slice(0, 8);
      candidates.push({
        id: "commands",
        title: tr("decks.finder.sectionCommands"),
        score: slice[0].score,
        items: slice.map((hit) => ({ kind: "command", id: hit.c.id, hit })),
      });
    }
    return candidates.sort((a, b) => b.score - a.score);
  }, [effectiveScope, query, deckResults, pageResults, pluginHits, appCommandHits, allCommands.length, tr]);

  const flatItems = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const count = flatItems.length;
  const activeItem = flatItems[active];
  const deckRowsPending = decks === null && (effectiveScope === "all" || effectiveScope === "decks");
  const pageRowsPending = pages === null && !phone && effectiveScope === "pages";

  useEffect(() => setActive(0), [query, effectiveScope]);
  useEffect(() => {
    if (active >= count && count > 0) setActive(count - 1);
  }, [active, count]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, []);

  const finishClose = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    const then = pendingThenRef.current;
    pendingThenRef.current = undefined;
    onClose();
    then?.();
  };

  const close = (then?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    pendingThenRef.current = then;
    setClosing(true);
    if (prefersReducedMotion()) {
      finishClose();
      return;
    }
    closeTimerRef.current = window.setTimeout(finishClose, EXIT_MS.modal + 32);
  };
  const goPage = (n: NoteSummary) => close(() => navigate(`/notes?id=${enc(n.id)}`, { top: true }));
  /** Tab on a page: pick where it opens. */
  const placePage = (n: NoteSummary) =>
    setPlacing({ what: n.title.trim() || tr("decks.finder.untitled"), open: async (p) => void ("pane" in p && (await applyView({ action: "open", note: n.id, ...where(p) }))) });
  const runCommand = (c: Command) => {
    if (c.place) return setPlacing(c.place);
    close(() => c.run?.());
  };
  const placed = (p: Place) => {
    const job = placing;
    if (!job) return;
    close(() => void Promise.resolve(job.open(p)).catch(fail));
  };
  const titleOf = (id: string) =>
    id.startsWith("chat:")
      ? tr("decks.finder.tabChat")
      : id.startsWith("new:")
        ? tr("decks.finder.cmdNewTab")
        : isWebTab(id)
          ? webTitle(webTabs.get(id))
          : (pages ?? []).find((n) => n.id === id)?.title.trim() || tr("decks.finder.untitled");
  const goDeck = (d: DeckNode, study: boolean) => {
    const to = !study
      ? `/deck?name=${enc(d.name)}`
      : d.mode === "watch"
        ? `/watch?deck=${enc(d.name)}`
        : `/study?deck=${enc(d.name)}${todo(d) ? "" : "&ahead=1"}`;
    close(() => navigate(to, { top: true }));
  };

  const scopeTabs = useMemo<{ id: Scope; label: string; count?: number }[]>(() => {
    const tabs: { id: Scope; label: string; count?: number }[] = [
      { id: "all", label: tr("decks.common.all") },
      { id: "decks", label: tr("decks.common.decks"), count: query ? deckResults.hits.length : undefined },
    ];
    if (!phone) {
      tabs.push({ id: "pages", label: tr("notes.pagesAria"), count: query ? pageResults.length : undefined });
    }
    tabs.push({ id: "commands", label: tr("decks.finder.sectionCommands"), count: query ? commandResults.length : undefined });
    return tabs;
  }, [tr, phone, query, deckResults.hits.length, pageResults.length, commandResults.length]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if (placing) return;

    // Alt+1..4 quick scope switching
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && /^[1-4]$/.test(e.key)) {
      const tab = scopeTabs[Number(e.key) - 1];
      if (tab) {
        e.preventDefault();
        selectScope(tab.id);
        return;
      }
    }

    // Backspace on an empty input inside a filtered scope returns to All.
    if (e.key === "Backspace" && !q && scope !== "all") {
      e.preventDefault();
      selectScope("all");
      return;
    }

    if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      setActive((a) => (count ? (a + 1) % count : 0));
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      setActive((a) => (count ? (a - 1 + count) % count : 0));
    } else if (e.key === "PageDown") {
      e.preventDefault();
      setActive((a) => (count ? Math.min(count - 1, a + 5) : 0));
    } else if (e.key === "PageUp") {
      e.preventDefault();
      setActive((a) => (count ? Math.max(0, a - 5) : 0));
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (!activeItem) return;
      if (activeItem.kind === "page" && !phone) placePage(activeItem.hit.n);
      else if (activeItem.kind === "command") runCommand(activeItem.hit.c);
    } else if (e.key === "Enter" && activeItem) {
      e.preventDefault();
      if (activeItem.kind === "deck") goDeck(activeItem.hit.deck, e.metaKey || e.ctrlKey);
      else if (activeItem.kind === "page") goPage(activeItem.hit.n);
      else runCommand(activeItem.hit.c);
    }
  };

  const renderItem = (item: FinderItem, i: number, inSectionIndex: number) => {
    const isActive = i === active;
    if (item.kind === "deck") {
      const h = item.hit;
      const d = h.deck;
      const name = leaf(d.name);
      const parent = parentPath(d.name);
      const n = todo(d);
      return (
        <div
          key={item.id}
          id={`deck-finder-${i}`}
          data-i={i}
          role="option"
          aria-selected={isActive}
          className={cn("deck-finder-row flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2", isActive && "is-active")}
          style={{ animationDelay: `${Math.min(inSectionIndex, 8) * 16}ms` }}
          onMouseMove={() => pointerMoved.current && setActive(i)}
          onClick={(e) => goDeck(d, e.metaKey || e.ctrlKey)}
        >
          <span className="flex size-8 shrink-0 items-center justify-center">
            {!phone && !d.icon ? (
              <span className="relative size-8 overflow-hidden rounded-lg">
                <EtudeImg src={skinUrl(d.config?.skin) ?? skinUrl(defaultEditorialSkin(d.name))} alt="" draggable={false} className="absolute inset-0 size-full object-cover" />
              </span>
            ) : d.icon === "none" ? <span className="size-2 rounded-full bg-muted-foreground/40" /> : <DeckBadge icon={d.icon} d={d} size={30} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] text-foreground/85">
              <Marked text={name} marks={h.marks} />
            </span>
            {parent && <span className="block truncate text-[12.5px] text-muted-foreground">{parent}</span>}
          </span>
          {d.mode === "watch" ? (
            <span className="shrink-0 text-[12.5px] text-muted-foreground">{tr("decks.common.tour")}</span>
          ) : n ? (
            <span className="shrink-0 text-[12.5px] text-muted-foreground tabular-nums">{tr("decks.finder.dueToday", { n: fmtNumber(n) })}</span>
          ) : null}
          <span className="deck-finder-enter shrink-0 text-[12px] text-muted-foreground" aria-hidden>↵</span>
        </div>
      );
    }

    if (item.kind === "page") {
      const h = item.hit;
      const kindLabel =
        h.n.kind === "file"
          ? tr("decks.finder.kindFile")
          : h.n.kind === "canvas"
            ? tr("decks.finder.kindCanvas")
            : h.n.kind === "web"
              ? tr("decks.finder.kindWeb")
              : h.n.kind === "database" ? tr("notes.kind.database") : h.n.kind === "kanban"
                ? tr("decks.finder.kindKanban")
                : h.n.kind === "pdf"
                  ? tr("decks.finder.kindPdf")
                  : h.n.kind === "folder"
                    ? tr("decks.finder.kindFolder")
                    : tr("decks.finder.kindPage");
      return (
        <div
          key={item.id}
          id={`deck-finder-${i}`}
          data-i={i}
          role="option"
          aria-selected={isActive}
          className={cn("deck-finder-row flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2", isActive && "is-active")}
          style={{ animationDelay: `${Math.min(inSectionIndex, 8) * 16}ms` }}
          onMouseMove={() => pointerMoved.current && setActive(i)}
          onClick={() => goPage(h.n)}
        >
          <span className="flex size-8 shrink-0 items-center justify-center" aria-hidden>
            {h.n.kind === "database" && !h.n.icon ? <Database size={20} /> : <NoteIcon icon={h.n.icon} size={22} fallback={h.n.kind === "folder" ? "📁" : "📄"} />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] text-foreground/85">
              <Marked text={h.n.title.trim() || tr("decks.finder.untitled")} marks={h.marks} />
            </span>
            {(h.snippet || h.path) && (
              <span className="block truncate text-[12.5px] text-muted-foreground" data-finder-sub>
                {h.snippet ? `${h.path ? `${h.path} · ` : ""}${h.snippet}` : h.path}
              </span>
            )}
          </span>
          <span className="shrink-0 text-[12.5px] text-muted-foreground">{kindLabel}</span>
          <span className="deck-finder-enter shrink-0 text-[12px] text-muted-foreground" aria-hidden>↵</span>
        </div>
      );
    }

    const { c, marks } = item.hit;
    const Icon = c.icon;
    const shortcutKeys = c.shortcut ? formatShortcutParts(c.shortcut) : null;
    return (
      <div
        key={item.id}
        id={`deck-finder-${i}`}
        data-i={i}
        role="option"
        aria-selected={isActive}
        data-command={c.id}
        className={cn("deck-finder-row flex cursor-pointer items-center gap-3 rounded-xl px-2.5 py-2", isActive && "is-active")}
        style={{ animationDelay: `${Math.min(inSectionIndex, 8) * 16}ms` }}
        onMouseMove={() => pointerMoved.current && setActive(i)}
        onClick={() => runCommand(c)}
      >
        <span className="deck-finder-cmd-icon flex size-8 shrink-0 items-center justify-center rounded-lg" aria-hidden>
          <Icon className="size-4" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[15px] text-foreground/85">
          <Marked text={c.label} marks={marks} />
        </span>
        {shortcutKeys ? (
          <span className="flex shrink-0 items-center gap-0.5 text-muted-foreground">
            {shortcutKeys.map((k, ki) => (
              <kbd key={ki} className="deck-finder-kbd !mr-0">{k}</kbd>
            ))}
          </span>
        ) : c.place ? (
          <span className="shrink-0 text-[12.5px] text-muted-foreground">{tr("decks.finder.pickWhere")}</span>
        ) : c.hint ? (
          <span className="shrink-0 text-[12.5px] text-muted-foreground">{c.hint}</span>
        ) : null}
        <span className="deck-finder-enter shrink-0 text-[12px] text-muted-foreground" aria-hidden>↵</span>
      </div>
    );
  };

  let flatCursor = 0;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={tr("decks.finder.findDeckAria")}
      data-deck-finder=""
      data-closing={closing || undefined}
      data-placing-live={live || undefined}
      aria-hidden={closing || undefined}
      inert={closing || undefined}
      // Contain scrolling here: hiding the root scrollbar shifts the page in WebKit.
      className="deck-finder fixed inset-0 z-[60] flex justify-center overflow-auto overscroll-none px-4"
      onMouseDown={(e) => !live && !(e.target as HTMLElement).closest(".deck-finder-box") && close()}
      onKeyDown={onKey}
      onMouseMove={() => (pointerMoved.current = true)}
    >
      {livePlacePresence.mounted && retainedLivePlace && (
        <PlacePicker
          key={placingKeyRef.current}
          live
          open={livePlacing}
          what={retainedLivePlace.what}
          panel={retainedLivePlace.panel}
          initial={retainedLivePlace.initial}
          slot={retainedLivePlace.slot}
          titleOf={titleOf}
          onPick={placed}
          onBack={() => (setPlacing(null), requestAnimationFrame(() => input.current?.focus()))}
        />
      )}
      <div className="deck-finder-veil" aria-hidden style={{ backdropFilter: "blur(14px) saturate(0.9)", WebkitBackdropFilter: "blur(14px) saturate(0.9)" }} />
      <div
        className={cn(
          "deck-finder-box et-glass-dialog relative flex max-h-[min(600px,74dvh)] w-full max-w-[640px] flex-col self-start overflow-hidden text-popover-foreground",
          phone ? "rounded-[24px]" : "rounded-[20px]!",
        )}
        onAnimationEnd={(e) => {
          if (closingRef.current && e.target === e.currentTarget) finishClose();
        }}
      >
        <label
          data-finder-search=""
          className={cn(
            "flex shrink-0 items-center gap-3",
            phone
              ? "h-14 px-4.5"
              : "mx-3 mt-3 mb-2.5 h-11 rounded-full bg-[var(--et-input-bg)] pr-2.5 pl-4 transition-shadow duration-150 focus-within:shadow-[inset_0_0_0_1px_var(--border)]",
          )}
        >
          {effectiveScope === "commands" ? (
            <Terminal className="size-5 shrink-0 text-primary" aria-hidden />
          ) : (
            <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          )}
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={effectiveScope === "commands" ? tr("decks.finder.cmdPlaceholder") : tr("decks.finder.searchPlaceholder")}
            aria-label={tr("decks.finder.findDeckAria")}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="deck-finder-list"
            aria-activedescendant={active < count ? `deck-finder-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="h-full min-w-0 flex-1 bg-transparent text-[15.5px] outline-none placeholder:text-muted-foreground/80 sm:text-[17px]"
          />
          {q && (
            <button
              type="button"
              aria-label={tr("decks.options.clear")}
              className="flex size-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQ("");
                input.current?.focus();
              }}
            >
              <X className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label={tr(placing ? "decks.finder.footerBack" : "decks.common.close")}
            className="hidden shrink-0 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-2.5 py-px font-sans text-[11.5px] leading-[18px] font-medium text-muted-foreground transition-colors hover:text-foreground sm:block"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              if (!placing) return close();
              setPlacing(null);
              input.current?.focus();
            }}
          >
            esc
          </button>
        </label>

        {!placing && (
          <div
            role="tablist"
            aria-label={tr("decks.finder.findDeckAria")}
            className="flex shrink-0 items-center gap-1 overflow-x-auto border-t border-[var(--et-hairline)] px-3.5 py-2"
          >
            {scopeTabs.map((tab) => {
              const selected = effectiveScope === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-scope={tab.id}
                  className={cn("deck-finder-scope", !phone && "h-8! rounded-full! px-3! text-[13px]!", selected && "is-selected")}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectScope(tab.id)}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && tab.count > 0 && (
                    <span className="deck-finder-scope-count tabular-nums">{fmtNumber(tab.count)}</span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="h-px shrink-0 bg-[var(--et-hairline)]" />

        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {deckRowsPending || pageRowsPending
            ? tr(pageRowsPending ? "decks.common.loading" : "decks.finder.loadingDecks")
            : count > 0
            ? `${count}`
            : query && ((effectiveScope === "pages" ? pages !== null : decks !== null) || effectiveScope === "commands")
              ? tr("decks.finder.noMatch", { query })
              : ""}
        </div>

        {placing && !live ? (
          <PlacePicker what={placing.what} panel={placing.panel} initial={placing.initial} slot={placing.slot} titleOf={titleOf} onPick={placed} onBack={() => (setPlacing(null), requestAnimationFrame(() => input.current?.focus()))} />
        ) : (
          <div ref={list} id="deck-finder-list" role="listbox" aria-busy={deckRowsPending || pageRowsPending || undefined} aria-label={tr("decks.finder.findDeckAria")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
            {(deckRowsPending || pageRowsPending) && !count ? (
              <FinderSkeleton rows={5} />
            ) : !count ? (
              <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                {query
                  ? effectiveScope === "commands"
                    ? tr("decks.finder.noCommandMatch", { query })
                    : tr("decks.finder.noMatch", { query })
                  : tr("decks.finder.noDecksYet")}
              </div>
            ) : (
              <>
                {deckRowsPending && !query && <FinderSkeleton rows={3} />}
                {sections.map((section, si) => {
                  const headingId = `deck-finder-sec-${section.id}`;
                  const rendered = section.items.map((item, idx) => renderItem(item, flatCursor++, idx));
                  return (
                    <div key={section.id} role="group" aria-labelledby={headingId}>
                      <div className={cn("flex items-center justify-between px-2.5 pb-1", si === 0 ? "pt-1.5" : "pt-3")}>
                        <span id={headingId} className="text-[11.5px] font-semibold tracking-wide text-muted-foreground uppercase">
                          {section.title}
                        </span>
                        {section.more && (
                          <button
                            type="button"
                            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={section.more.onClick}
                          >
                            <span>{tr("decks.common.all")} ({fmtNumber(section.more.count)})</span>
                            <ChevronRight className="size-3" aria-hidden />
                          </button>
                        )}
                      </div>
                      {rendered}
                    </div>
                  );
                })}
                {deckRowsPending && query && <FinderSkeleton rows={1} />}
              </>
            )}
          </div>
        )}

        <div className="hidden shrink-0 items-center gap-4 border-t border-[var(--et-hairline)] px-4 py-2.5 text-[11.5px] text-muted-foreground sm:flex">
          {placing ? (
            <>
              <span><kbd className="deck-finder-kbd">←</kbd><kbd className="deck-finder-kbd">→</kbd><kbd className="deck-finder-kbd">↑</kbd><kbd className="deck-finder-kbd">↓</kbd> {tr("decks.finder.footerEdgeNextPane")}</span>
              <span><kbd className="deck-finder-kbd">tab</kbd> {tr("decks.finder.footerPane")}</span>
              {placing.panel && <span><kbd className="deck-finder-kbd">P</kbd> {tr("decks.finder.footerPanel")}</span>}
              <span><kbd className="deck-finder-kbd">↵</kbd> {tr("decks.finder.footerOpenHere")}</span>
              <span className="ml-auto"><kbd className="deck-finder-kbd">esc</kbd> {tr("decks.finder.footerBack")}</span>
            </>
          ) : (
            <>
              <span><kbd className="deck-finder-kbd">↑</kbd><kbd className="deck-finder-kbd">↓</kbd> {tr("decks.finder.footerMove")}</span>
              {activeItem?.kind === "command" ? (
                <span><kbd className="deck-finder-kbd">↵</kbd> {activeItem.hit.c.place ? tr("decks.finder.footerPickWhere") : tr("decks.finder.footerRun")}</span>
              ) : (
                <span><kbd className="deck-finder-kbd">↵</kbd> {tr("decks.finder.footerOpen")}</span>
              )}
              {activeItem?.kind === "page" && !phone && (
                <span><kbd className="deck-finder-kbd">tab</kbd> {tr("decks.finder.footerPickWhere")}</span>
              )}
              {activeItem?.kind === "deck" && (
                <span><kbd className="deck-finder-kbd">{mac ? "⌘" : "Ctrl"}</kbd><kbd className="deck-finder-kbd">↵</kbd> {tr("decks.finder.footerStudy")}</span>
              )}
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectScope(effectiveScope === "commands" ? "all" : "commands")}
              >
                <span>{effectiveScope === "commands" ? tr("decks.common.all") : tr("decks.finder.footerCommands")}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
