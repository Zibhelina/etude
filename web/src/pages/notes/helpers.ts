// Pure non-React helpers for the Notebook screen: tree building, kind predicates, cycle-safe
// breadcrumbs, safe localStorage layout/preference readers, and tab-drop hit testing.
import type { FolderStamps, NoteSummary } from "@/lib/api";
import { safeJsonParse } from "@/lib/http";
import { t } from "@/lib/i18n";
import { isChatTab } from "@/lib/agent-dock";
import {
  canSplitTo,
  count,
  findPane,
  groupTint,
  MAX_PANES,
  normalizeLayout,
  panes,
  prune,
  single,
  type Layout,
  type Rect,
  type Side,
  type TabDrop,
} from "@/lib/note-layout";
import { isExtraWindow, windowStore } from "@/lib/window-store";
import {
  ETUDEX_LAYOUT_KEY,
  migrateChatsFromNotesLayout,
  migrateLegacyWorkbenchLayout,
  WORKBENCH_MIGRATED_KEY,
} from "@/lib/workbench-nav";
import { wrapsByDefault } from "@/editor/file-editor";

export const OPEN_KEY = "etude.notes.open";
export const TABS_KEY = "etude.notes.tabs";
export const LAYOUT_KEY = "etude.notes.layout";
export const WRAP_KEY = "etude.notes.wrap";
export const SOURCE_KEY = "etude.notes.mdSource";

/** What's dragged when it's a whole group: its label stands for it. */
export const GROUP_DRAG = "group:";

export type Tree = Map<string | null, NoteSummary[]>;

export function buildTree(list: NoteSummary[]): Tree {
  const t: Tree = new Map();
  const ids = new Set(list.map((n) => n.id));
  for (const n of list) {
    const p = n.parentId && ids.has(n.parentId) ? n.parentId : null;
    if (!t.has(p)) t.set(p, []);
    t.get(p)!.push(n);
  }
  return t;
}

export interface FlatTreeRow {
  note: NoteSummary;
  depth: number;
  hasKids: boolean;
  kidsLen: number;
  expanded: boolean;
}

/** Flatten visible expanded rows in display order once when `tree` or `open` changes. */
export function flattenTree(tree: Tree, open: Set<string>): FlatTreeRow[] {
  const out: FlatTreeRow[] = [];
  const visited = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    const kids = tree.get(parentId);
    if (!kids?.length) return;
    for (const n of kids) {
      if (visited.has(n.id)) continue;
      visited.add(n.id);
      const childList = tree.get(n.id);
      const kidsLen = childList?.length ?? 0;
      const expanded = open.has(n.id);
      // A folder on disk is listed when it's unfolded: until then it has an arrow if it holds anything.
      const hasKids = kidsLen > 0 || (n.local?.type === "dir" && n.children !== 0 && !n.local.root?.missing);
      out.push({ note: n, depth, hasKids, kidsLen, expanded });
      if (expanded && kidsLen > 0) walk(n.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export interface SiblingInfo {
  index: number;
  count: number;
  prev?: NoteSummary;
}

/** Precompute O(1) sibling index, count, and preceding sibling lookup per note ID. */
export function buildSiblingIndex(tree: Tree): Map<string, SiblingInfo> {
  const map = new Map<string, SiblingInfo>();
  for (const sibs of tree.values()) {
    const len = sibs.length;
    for (let i = 0; i < len; i++) {
      map.set(sibs[i].id, { index: i, count: len, prev: i > 0 ? sibs[i - 1] : undefined });
    }
  }
  return map;
}

/** Pure zero-allocation check matching `sideLayout(pid, side, beside) !== null`. */
export function canOpenSplit(layout: Layout, pid: string, beside?: string): boolean {
  const target = beside ?? layout.focus;
  const allPanes = panes(layout.root);
  const owner = allPanes.find((p) => p.tabs.includes(pid));
  if (owner) return canSplitTo(layout, owner.id, pid, target);
  if (allPanes.length === 1 && allPanes[0].tabs.length === 0) return !!findPane(layout.root, layout.focus);
  return allPanes.length < MAX_PANES && !!findPane(layout.root, target);
}

export const display = (n: { title: string; kind?: string }) =>
  n.title.trim() ||
  (n.kind === "folder"
    ? t("notes.untitled.folder")
    : n.kind === "canvas"
      ? t("notes.untitled.canvas")
      : n.kind === "pdf"
        ? t("notes.untitled.pdf")
        : n.kind === "file"
          ? t("notes.untitled.file")
          : n.kind === "web"
            ? t("notes.untitled.web")
            : n.kind === "database" ? t("notes.untitled.database") : n.kind === "kanban"
              ? t("notes.untitled.kanban")
              : t("notes.untitled.page"));

/** A tab's label: a page or board kept as a file shows its page title when set, otherwise its filename. */
export const tabDisplay = (n: { title: string; kind?: string; local?: { pageTitle?: string } }) =>
  n.local?.pageTitle?.trim() || display(n);

/** A note's glyph when it has no icon of its own. */
export const fallbackIcon = (n: { kind?: string }) =>
  n.kind === "canvas" ? "🎨" : n.kind === "pdf" ? "📕" : n.kind === "web" ? "◈" : n.kind === "database" ? "▦" : n.kind === "kanban" ? "▥" : "📄";

export const isFolder = (n: { kind?: string } | null | undefined) => n?.kind === "folder";
export const isFile = (n: { kind?: string } | null | undefined) => n?.kind === "file";
export const isWeb = (n: { kind?: string } | null | undefined) => n?.kind === "web";
export const isKanban = (n: { kind?: string } | null | undefined) => n?.kind === "kanban";

/** The small grey tag after a name that isn't a plain page, as Obsidian marks PDF and CANVAS. A file's name already ends in its extension. */
export const kindTag = (n: { kind?: string }): string | null =>
  n.kind === "pdf"
    ? t("notes.kindTag.pdf")
    : n.kind === "canvas"
      ? t("notes.kindTag.canvas")
      : n.kind === "web"
        ? t("notes.kindTag.web")
        : n.kind === "database" ? t("notes.kindTag.database") : n.kind === "kanban"
          ? t("notes.kindTag.kanban")
          : null;

/** A Markdown file (in the collection or on disk): it opens in the live editor, not the code one. */
export const isMarkdownFile = (n: { title: string; local?: NoteSummary["local"] }) =>
  /\.(md|markdown)$/i.test(n.local?.name ?? n.title);

/** Folders on this computer as the tree's rows: each open folder, then what's inside every folder that was listed. */
export type Disk = { roots: NoteSummary[]; dirs: Record<string, NoteSummary[]> };

export function diskRows(d: Disk): NoteSummary[] {
  const out: NoteSummary[] = [];
  const walk = (rows: NoteSummary[]) => {
    for (const r of rows) {
      out.push(r);
      const kids = d.dirs[r.id];
      if (kids) walk(kids);
    }
  };
  walk(d.roots);
  return out;
}

export const stampsDiffer = (a: FolderStamps | null, b: FolderStamps) =>
  !a ||
  a.roots !== b.roots ||
  (a.synced ?? "") !== (b.synced ?? "") ||
  (a.order ?? "") !== (b.order ?? "") ||
  Object.keys(b.dirs).some((k) => a.dirs[k] !== b.dirs[k]);

/**
 * Walk ancestor breadcrumbs from `parentId` up to the root, returning root-first order.
 * Guards against corrupted parent cycles with a `visited` set.
 */
export function buildCrumbs(
  all: readonly NoteSummary[] | ReadonlyMap<string, NoteSummary>,
  parentId: string | null | undefined,
): NoteSummary[] {
  if (!parentId) return [];
  const by = all instanceof Map ? all : new Map((all as readonly NoteSummary[]).map((n) => [n.id, n]));
  const out: NoteSummary[] = [];
  const visited = new Set<string>();
  for (let p = by.get(parentId); p && !visited.has(p.id); p = p.parentId ? by.get(p.parentId) : undefined) {
    visited.add(p.id);
    out.unshift(p);
  }
  return out;
}

/** Read the persisted set of expanded sidebar folders without throwing on malformed storage. */
export function loadOpenSet(): Set<string> {
  try {
    const parsed = safeJsonParse<unknown>(localStorage.getItem(OPEN_KEY));
    if (Array.isArray(parsed)) return new Set(parsed.filter((x): x is string => typeof x === "string"));
  } catch {}
  return new Set();
}

/**
 * One-time migration copying any legacy `chat:*` tabs out of `"etude.notes.layout"` into
 * `"etude.etudex.layout"` (only when `"etude.etudex.layout"` does not exist yet), then pruning
 * them from Notebook's saved layout so users keep their open chats on upgrade.
 */
export function ensureChatsMigratedFromNotesLayout(): void {
  try {
    const raw = normalizeLayout(safeJsonParse(windowStore.get(LAYOUT_KEY)));
    if (!raw) return;
    const { notesLayout, etudexLayout, movedChatTabs } = migrateChatsFromNotesLayout(raw);
    if (movedChatTabs.length === 0) return;
    const existingEtudex = normalizeLayout(safeJsonParse(windowStore.get(ETUDEX_LAYOUT_KEY)));
    if (!existingEtudex && etudexLayout) {
      windowStore.set(ETUDEX_LAYOUT_KEY, JSON.stringify(etudexLayout));
    }
    windowStore.set(LAYOUT_KEY, JSON.stringify(notesLayout));
  } catch {}
}

export function loadEtudexLayout(): Layout {
  ensureChatsMigratedFromNotesLayout();
  try {
    const v = normalizeLayout(safeJsonParse(windowStore.get(ETUDEX_LAYOUT_KEY)));
    if (v) return prune(v, isChatTab);
  } catch {}
  return single([]);
}

function loadRawLayout(): Layout {
  try {
    const v = normalizeLayout(safeJsonParse(windowStore.get(LAYOUT_KEY)));
    if (v) return v;
  } catch {}
  // Before split view the tabs were one list.
  try {
    const old = isExtraWindow() ? [] : safeJsonParse<unknown>(localStorage.getItem(TABS_KEY));
    if (Array.isArray(old)) return single(old.filter((x): x is string => typeof x === "string"));
  } catch {}
  return single([]);
}

export function loadLayout(migrateLegacy = false): Layout {
  ensureChatsMigratedFromNotesLayout();
  let layout = loadRawLayout();
  if (migrateLegacy) {
    try {
      if (windowStore.get(WORKBENCH_MIGRATED_KEY) !== "1") {
        const { layout: migrated, changed } = migrateLegacyWorkbenchLayout(layout);
        windowStore.set(WORKBENCH_MIGRATED_KEY, "1");
        if (changed) {
          layout = migrated;
          windowStore.set(LAYOUT_KEY, JSON.stringify(migrated));
        }
      }
    } catch {}
  }
  const cleaned = prune(layout, (tid) => !isChatTab(tid));
  if (cleaned !== layout) {
    try {
      windowStore.set(LAYOUT_KEY, JSON.stringify(cleaned));
    } catch {}
  }
  return cleaned;
}

/** Per-file wrap choice; files without one wrap when they read like prose (.tex, .txt). */
export function wrapOf(id: string, name: string): boolean {
  try {
    const m = safeJsonParse<Record<string, unknown>>(localStorage.getItem(WRAP_KEY));
    if (m && typeof m[id] === "boolean") return m[id];
  } catch {}
  // Phones wrap everything by default: sideways scrolling on a narrow screen loses the line.
  return wrapsByDefault(name) || matchMedia("(max-width: 767px)").matches;
}

export function saveWrap(id: string, on: boolean) {
  try {
    const raw = safeJsonParse<Record<string, boolean>>(localStorage.getItem(WRAP_KEY));
    const m: Record<string, boolean> = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
    m[id] = on;
    localStorage.setItem(WRAP_KEY, JSON.stringify(m));
  } catch {}
}

/** Markdown files shown as their raw text instead of the live preview (a choice per file). */
export function sourceOf(id: string): boolean {
  try {
    const m = safeJsonParse<Record<string, unknown>>(localStorage.getItem(SOURCE_KEY));
    return m?.[id] === true;
  } catch {
    return false;
  }
}

export function saveSource(id: string, on: boolean) {
  try {
    const raw = safeJsonParse<Record<string, boolean>>(localStorage.getItem(SOURCE_KEY));
    const m: Record<string, boolean> = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...raw } : {};
    if (on) m[id] = true;
    else delete m[id];
    localStorage.setItem(SOURCE_KEY, JSON.stringify(m));
  } catch {}
}

// ---------------------------------------------------------------- dragging tabs

/** Where a dragged chat can also go: back to the side panel. */
export type PanelDrop = "panel";

export type TabDragView = {
  pane: string;
  note: string;
  label: string;
  x: number;
  y: number;
  drop: TabDrop | PanelDrop | null;
  zone: Rect | null;
  line: Rect | null;
  /** The colour of the group it would join. */
  tint?: string;
  /** That group, to light its label. */
  into?: string;
};

/** The part of a pane you can see, in viewport pixels: its own box when split (it scrolls inside), the window otherwise. */
export function visibleRect(el: Element): Rect {
  const r = (el.closest(".is-multi .note-pane-box") ?? el).getBoundingClientRect();
  const top = Math.max(r.top, 0);
  const bottom = Math.min(r.bottom, window.innerHeight);
  return { x: r.left, y: top, w: r.width, h: Math.max(0, bottom - top) };
}

/** Where a tab dragged from `from` would land under the pointer, and what to draw for it. */
export function hitTabDrop(
  l: Layout,
  from: string | null,
  note: string,
  x: number,
  y: number,
): Pick<TabDragView, "drop" | "zone" | "line" | "tint" | "into"> {
  const none = { drop: null, zone: null, line: null };
  const el = document.elementFromPoint(x, y);
  // A chat's tab over the side panel: it goes back there.
  const sidePanel = from && isChatTab(note) ? el?.closest<HTMLElement>("[data-agent-panel]") : null;
  if (sidePanel) {
    const r = sidePanel.getBoundingClientRect();
    return { drop: "panel", zone: { x: r.left + 6, y: r.top + 6, w: r.width - 12, h: r.height - 12 }, line: null };
  }
  const paneEl = el?.closest<HTMLElement>("[data-pane]");
  const pid = paneEl?.dataset.pane;
  if (!paneEl || !pid || !findPane(l.root, pid)) return none;
  // Over a pane's top bar: among its tabs, before the one whose middle is right of the pointer.
  const bar = el!.closest(".note-topbar");
  if (bar && paneEl.contains(bar)) {
    // A whole group being dragged: its own tabs don't count as places to land.
    const whole = note.startsWith(GROUP_DRAG) ? note.slice(GROUP_DRAG.length) : null;
    const tabs = [...paneEl.querySelectorAll<HTMLElement>(".note-tab[data-tab]")].filter(
      (t) => t.dataset.tab !== note && !(whole && t.dataset.inGroup === whole),
    );
    const groups = findPane(l.root, pid)?.groups ?? [];
    // What a tab can land in front of: the tabs in view, and the label of a folded group (standing for its
    // hidden tabs), in the order they sit.
    const spots = [...paneEl.querySelectorAll<HTMLElement>(".note-tab[data-tab], .note-tab-group.is-folded[data-tab-group]")]
      .map((s) => ({
        el: s,
        tab: s.dataset.tab ?? groups.find((g) => g.id === s.dataset.tabGroup && g.id !== whole)?.tabs.find((t) => t !== note),
      }))
      .filter((sp): sp is { el: HTMLElement; tab: string } => !!sp.tab && sp.tab !== note && !(whole && sp.el.dataset.inGroup === whole));
    const nextSpot = spots.find((sp) => {
      const r = sp.el.getBoundingClientRect();
      return r.left + r.width / 2 > x;
    });
    const next = nextSpot ? { dataset: { tab: nextSpot.tab } } : undefined;
    const br = bar.getBoundingClientRect();
    const ref = nextSpot?.el ?? spots[spots.length - 1]?.el;
    const lx = ref ? (nextSpot ? ref.getBoundingClientRect().left - 2 : ref.getBoundingClientRect().right + 1) : br.left + 16;
    const line = { x: lx, y: br.top + 8, w: 2, h: br.height - 16 };
    if (whole) return { drop: { pane: pid, before: next?.dataset.tab ?? null }, zone: null, line };
    // On a group's label: it joins, after the group's last tab (the only way into a folded one).
    const chip = el!.closest<HTMLElement>("[data-tab-group]");
    const onChip = chip && paneEl.contains(chip) ? groups.find((g) => g.id === chip.dataset.tabGroup) : undefined;
    if (onChip) {
      const cr = chip!.getBoundingClientRect();
      const last = onChip.collapsed
        ? null
        : paneEl.querySelector<HTMLElement>(`.note-tab[data-tab="${CSS.escape(onChip.tabs.filter((t) => t !== note).at(-1) ?? "")}"]`);
      return {
        drop: { pane: pid, before: null, group: onChip.id },
        zone: null,
        line: { ...line, x: (last?.getBoundingClientRect().right ?? cr.right) + 1 },
        tint: groupTint(onChip.color),
        into: onChip.id,
      };
    }
    // On a tab: it lands beside it, in that tab's group (or in none).
    const over = tabs.find((t) => {
      const r = t.getBoundingClientRect();
      return x >= r.left && x <= r.right;
    });
    // Beside a folded group's label (not on it): it lands next to the group, outside it.
    if (!over) {
      return {
        drop: { pane: pid, before: next?.dataset.tab ?? null, ...(nextSpot && !nextSpot.el.dataset.tab ? { group: null } : {}) },
        zone: null,
        line,
      };
    }
    const g = groups.find((x) => x.id === over.dataset.inGroup);
    return {
      drop: { pane: pid, before: next?.dataset.tab ?? null, group: g?.id ?? null },
      zone: null,
      line,
      ...(g ? { tint: groupTint(g.color), into: g.id } : {}),
    };
  }
  // Over the page: near an edge splits that side; the middle of another pane joins its tabs.
  const R = visibleRect(paneEl);
  if (R.w < 40 || R.h < 40) return none;
  const fx = (x - R.x) / R.w;
  const fy = (y - R.y) / R.h;
  const edges: [Side, number][] = [
    ["left", fx],
    ["right", 1 - fx],
    ["top", fy],
    ["bottom", 1 - fy],
  ];
  const [side, d] = edges.reduce((a, b) => (b[1] < a[1] ? b : a));
  const inset = (z: Rect): Rect => ({ x: z.x + 6, y: z.y + 6, w: z.w - 12, h: z.h - 12 });
  // A page from the sidebar that's already open somewhere drags like that tab.
  const owner = from ?? panes(l.root).find((p) => p.tabs.includes(note))?.id ?? null;
  const splittable = owner ? canSplitTo(l, owner, note, pid) : count(l.root) < MAX_PANES;
  if (d < 0.32 && splittable) {
    const zone =
      side === "left"
        ? { ...R, w: R.w / 2 }
        : side === "right"
          ? { ...R, x: R.x + R.w / 2, w: R.w / 2 }
          : side === "top"
            ? { ...R, h: R.h / 2 }
            : { ...R, y: R.y + R.h / 2, h: R.h / 2 };
    return { drop: { pane: pid, side }, zone: inset(zone), line: null };
  }
  if (pid !== owner) return { drop: { pane: pid, before: null }, zone: inset(R), line: null };
  return none;
}
