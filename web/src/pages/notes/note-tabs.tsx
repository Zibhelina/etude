// Pane tab strip and tab-group UI for the Notebook screen: custom group colour mixer,
// collapsible group label chips, and the scrollable tab bar with pinned icons and context menus.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Code2, Database, FileCode2, Loader2, X } from "lucide-react";
import type { NoteSummary } from "@/lib/api";
import { NoteIcon, NoteIconPicker } from "@/editor/note-icon";
import { hexToHsv, hsvToHex, useDrag, type Hsv } from "@/components/accent-wheel";
import { accentText } from "../../../../src/core/themes.ts";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { cn } from "@/lib/utils";
import { t, useI18n } from "@/lib/i18n";
import { StartTabIcon, isStartTab } from "@/components/note-start";
import { chatKey, isChatTab, useDock } from "@/lib/agent-dock";
import { isScreenTab, screenTitle, useScreenRoutes } from "@/lib/screen-tabs";
import { screenIcon } from "@/components/nav-icons";
import { AgentAvatar } from "@/components/agent-avatar";
import { profileFrom, useAgentProfiles } from "@/lib/agent-profiles";
import { WebTabIcon, isWebTab, useWebTabs, webTitle } from "@/lib/web-tabs";
import { GROUP_COLORS, groupOf, groupTint, isPinned, type GroupColor, type PaneNode, type TabGroup } from "@/lib/note-layout";
import { display, isFile, isWeb, tabDisplay } from "./helpers";
import type { MenuEntry } from "./tree";

/** What a tab group's label does: rename, recolour, fold, dissolve, close. */
export type GroupActions = {
  editing: string | null;
  setEditing(id: string | null): void;
  edit(id: string, patch: { name?: string; color?: GroupColor; collapsed?: boolean }): void;
  ungroup(id: string): void;
  close(id: string): void;
  /** The label was pressed: a drag from here moves the whole group. */
  drag(g: TabGroup, e: React.PointerEvent<HTMLElement>): void;
  /** False right after a drag, whose pointer-up isn't a click on the label. */
  clickable(): boolean;
  /** False for a moment after the card opens, so the closing of the menu that opened it doesn't shut it. */
  settled(): boolean;
  /** The group a dragged tab would join, and the group being dragged. */
  target: string | null;
  moving: string | null;
};
/** A pinned tab's own icon: the tab whose picker is open, and setting it (null: the page's own again). */
export type IconActions = { editing: string | null; setEditing(tab: string | null): void; set(tab: string, icon: string | null): void; settled(): boolean };

export const groupLabel = (g: TabGroup) =>
  g.name.trim() || (g.color.startsWith("#") ? t("notes.tabs.unnamedGroup") : t(`notes.tabs.groupColor.${g.color}`));
/** A group's colour for its label, its tabs' line and its swatch; a colour of your own also sets the label's text so it reads. */
export const groupStyle = (c: GroupColor) => ({ "--tg": groupTint(c), ...(c.startsWith("#") ? { "--tgf": accentText(c) } : {}) }) as React.CSSProperties;

/** A group folding or unfolding: each tab takes FOLD_MS, one starting a step after the other; a big group's steps shrink so the whole stays short. */
const FOLD_MS = 240;
const foldStep = (n: number) => (n > 1 ? Math.min(55, 220 / (n - 1)) : 0);

type TabAnimMeta = { tid: string; title: string; pinned: boolean; wasOn: boolean };
type ClosingGhost = { tid: string; beforeTid: string | null; title: string; pinned: boolean; wasOn: boolean; startedAt: number; expiresAt: number };
type OpeningEntry = { startedAt: number; expiresAt: number };
type PaneTabAnim = {
  prev: TabAnimMeta[];
  prevTabs: Set<string>;
  wasActive: boolean;
  unmountedAt: number | null;
  opening: Map<string, OpeningEntry>;
  closing: ClosingGhost[];
};
const paneTabAnim = new Map<string, PaneTabAnim>();
const paneTabAnimCleanup = new Map<string, number>();
const TAB_OPEN_MS = 320;
const TAB_CLOSE_MS = 210;

/** Evaluates tab menu items only while Radix actually mounts the open ContextMenuContent portal. */
function TabContextMenuItems({ menu, tid }: { menu(id: string): MenuEntry[]; tid: string }) {
  return (
    <>
      {menu(tid).map((m, i) =>
        m === "sep" ? (
          <ContextMenuSeparator key={i} />
        ) : (
          <ContextMenuItem key={i} disabled={m.disabled} variant={m.danger ? "destructive" : "default"} onSelect={m.onSelect}>
            {m.dot && <span className="note-tab-dot" style={{ background: groupTint(m.dot) }} aria-hidden />}
            <span className="min-w-0 truncate">{m.label}</span>
          </ContextMenuItem>
        ),
      )}
    </>
  );
}

const MIX_HUES = `conic-gradient(from 0deg, ${Array.from({ length: 25 }, (_, i) => `hsl(${i * 15} 100% 50%)`).join(", ")})`;
const MIX_SIZE = 148;

/** Any colour for a group, on a small wheel like the accent's: around it the hue, toward its middle the paler
 *  shades, a bar under it for brightness, and the hex to type or paste. */
export function GroupColorMixer({ value, onChange }: { value: string; onChange(hex: string): void }) {
  const { t } = useI18n();
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [text, setText] = useState(value);
  const set = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    setText(hex);
    onChange(hex);
  };
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const wheel = useDrag((x, y, r) => {
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    // A colour picked on a wheel that was nearly black comes out bright enough to see.
    set({ h, s: Math.min(1, Math.hypot(dx, dy) / (r.width / 2)), v: hsv.v < 0.25 ? 0.85 : hsv.v });
  });
  const bar = useDrag((x, _y, r) => set({ ...hsv, v: clamp((x - r.left) / r.width) }));
  const rad = (hsv.h * Math.PI) / 180;
  const pin = { x: MIX_SIZE / 2 + Math.sin(rad) * hsv.s * (MIX_SIZE / 2), y: MIX_SIZE / 2 - Math.cos(rad) * hsv.s * (MIX_SIZE / 2) };
  const hex = hsvToHex(hsv);
  return (
    <div className="mt-3 flex flex-col items-center gap-2.5" data-group-mixer>
      <div {...wheel} role="slider" aria-label={t("notes.tabs.mixer.hueStrength")} aria-valuemin={0} aria-valuemax={360} aria-valuenow={Math.round(hsv.h)} tabIndex={-1} className="note-mix-wheel" style={{ width: MIX_SIZE, height: MIX_SIZE }}>
        <span className="absolute inset-0 rounded-full" style={{ background: MIX_HUES }} />
        <span className="absolute inset-0 rounded-full" style={{ background: "radial-gradient(circle closest-side, #fff, rgb(255 255 255 / 0.6) 35%, transparent)" }} />
        <span className="absolute inset-0 rounded-full bg-black" style={{ opacity: 1 - hsv.v }} />
        <span className="absolute inset-0 rounded-full ring-1 ring-black/10 ring-inset" />
        <span className="note-mix-pin" style={{ left: pin.x, top: pin.y, background: hex }} />
      </div>
      <div {...bar} role="slider" aria-label={t("notes.tabs.mixer.brightness")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(hsv.v * 100)} tabIndex={-1} className="note-mix-bar" style={{ background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv, v: 1 })})` }}>
        <span className="note-mix-pin" style={{ left: `${hsv.v * 100}%`, top: "50%", background: hex }} />
      </div>
      <input
        value={text}
        spellCheck={false}
        maxLength={7}
        aria-label={t("notes.tabs.mixer.hexColor")}
        onChange={(e) => {
          const v = e.target.value.trim();
          setText(v);
          const typed = /^#?[0-9a-f]{6}$/i.test(v) ? (v.startsWith("#") ? v : `#${v}`).toLowerCase() : null;
          if (typed) (setHsv(hexToHsv(typed)), onChange(typed));
        }}
        onKeyDown={(e) => e.stopPropagation()}
        className="h-7 w-full rounded-[7px] border border-border bg-transparent px-2 text-center font-mono text-[12px] outline-none focus:border-foreground/40"
      />
    </div>
  );
}

/** A group's label in the strip, before its tabs: its name on its colour. A click folds or unfolds the group;
 *  a right-click (and making the group) opens its card: name, colour, Ungroup, Close group. */
export function TabGroupChip({ g, act, shown }: { g: TabGroup; act: GroupActions; shown: number }) {
  const { t, fmtNumber } = useI18n();
  const open = act.editing === g.id;
  const own = g.color.startsWith("#");
  const [mixing, setMixing] = useState(false);
  useEffect(() => {
    if (!open) setMixing(false);
  }, [open]);
  const label = groupLabel(g);
  return (
    <Popover open={open} onOpenChange={(o) => (o || act.settled()) && act.setEditing(o ? g.id : null)}>
      <PopoverAnchor asChild>
        <button
          type="button"
          data-tab-group={g.id}
          aria-expanded={!g.collapsed}
          aria-label={t(g.collapsed ? "notes.tabs.groupAriaFolded" : "notes.tabs.groupAria", { name: label, count: g.tabs.length, n: fmtNumber(g.tabs.length) })}
          title={t(g.collapsed ? "notes.tabs.groupTooltipUnfold" : "notes.tabs.groupTooltipFold", { name: label })}
          className={cn("note-tab-group", !g.name.trim() && "is-bare", g.collapsed && "is-folded", act.target === g.id && "is-target", act.moving === g.id && "is-dragging")}
          style={{ ...groupStyle(g.color), "--n": shown, "--tw": `${FOLD_MS + foldStep(g.tabs.length) * (g.tabs.length - 1)}ms` } as React.CSSProperties}
          onPointerDown={(e) => (e.stopPropagation(), act.drag(g, e))}
          onClick={() => act.clickable() && act.edit(g.id, { collapsed: !g.collapsed })}
          onContextMenu={(e) => {
            e.preventDefault();
            act.setEditing(g.id);
          }}
        >
          {g.name.trim() && <span className="truncate">{g.name.trim()}</span>}
          <span className="note-tab-group-n" aria-hidden={!g.collapsed}>{g.tabs.length}</span>
        </button>
      </PopoverAnchor>
      <PopoverContent align="start" sideOffset={8} className="w-[232px] rounded-[14px] p-2.5" data-tab-group-card onEscapeKeyDown={() => act.setEditing(null)} onCloseAutoFocus={(e) => e.preventDefault()}>
        <input
          autoFocus
          value={g.name}
          maxLength={60}
          placeholder={t("notes.tabs.nameGroupPlaceholder")}
          aria-label={t("notes.tabs.groupNameAria")}
          onChange={(e) => act.edit(g.id, { name: e.target.value })}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && (e.preventDefault(), e.stopPropagation(), act.setEditing(null))}
          className="h-8 w-full rounded-[8px] border border-border bg-transparent px-2.5 text-[13px] outline-none placeholder:text-muted-foreground/70 focus:border-foreground/40"
        />
        <div role="radiogroup" aria-label={t("notes.tabs.groupColorAria")} className="mt-2.5 flex items-center justify-between px-0.5">
          {GROUP_COLORS.map((c) => {
            const colorName = t(`notes.tabs.color.${c}`);
            return <button key={c} type="button" role="radio" aria-checked={g.color === c} aria-label={colorName} title={colorName} data-color={c} onClick={() => (setMixing(false), act.edit(g.id, { color: c }))} className={cn("note-tab-swatch", g.color === c && "is-on")} style={groupStyle(c)} />;
          })}
          {/* Any other colour: the rainbow opens a small mixer. */}
          <button type="button" role="radio" aria-checked={own} aria-label={t("notes.tabs.customColor")} title={t("notes.tabs.customColor")} data-color="own" aria-expanded={mixing || own} onClick={() => setMixing(true)} className={cn("note-tab-swatch is-own", own && "is-on")} style={own ? groupStyle(g.color) : undefined} />
        </div>
        <SmoothFold open={Boolean(mixing || own)} unmountWhenClosed>
          <GroupColorMixer value={own ? g.color : "#5b93f0"} onChange={(hex) => act.edit(g.id, { color: hex as GroupColor })} />
        </SmoothFold>
        <div className="mt-2 flex flex-col border-t border-border pt-1.5">
          <button type="button" className="achat-act" onClick={() => (act.setEditing(null), act.ungroup(g.id))}>{t("notes.tabs.ungroup")}</button>
          <button type="button" className="achat-act" onClick={() => (act.setEditing(null), act.close(g.id))}>{t("notes.tabs.closeGroup")}</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** One pane's open pages as tabs in its top bar. Drag a tab to reorder it, to another pane, or to a pane's
 *  edge to split. Middle click or × closes one; right-click has Pin, groups, Split right / Split down.
 *  Pinned tabs are small and first; a group's tabs follow its label and carry its colour. */
export function NoteTabs({ scope, active = true, pane, node, groupAct, iconAct, tabs, all, current, onPick, onClose, onDrag, menu, dragging }: {
  scope?: string;
  active?: boolean;
  pane: string;
  node: PaneNode;
  groupAct: GroupActions;
  iconAct: IconActions;
  tabs: string[];
  all: NoteSummary[];
  current: string | null;
  onPick(id: string): void;
  onClose(id: string): void;
  onDrag(id: string, e: React.PointerEvent<HTMLElement>): void;
  menu(id: string): MenuEntry[];
  dragging: string | null;
}) {
  const animKey = scope ? `${scope}:${pane}` : pane;
  const { t } = useI18n();
  const by = useMemo(() => new Map(all.map((n) => [n.id, n])), [all]);
  const strip = useRef<HTMLDivElement>(null);
  const docked = useDock();
  const profiles = useAgentProfiles();
  const webs = useWebTabs();
  const screens = useScreenRoutes();
  const shown = useMemo(
    () => tabs.filter((tid) => by.has(tid) || isStartTab(tid) || isChatTab(tid) || (isWebTab(tid) && !!webs[tid]) || (isScreenTab(tid) && tid in screens)),
    [tabs, by, webs, screens],
  );
  const labelled = new Set<string>();
  // Smooth open/close animations for individual tabs: persisted per pane so they still play seamlessly even when
  // switching/opening/closing the active tab remounts the view hosting <NoteTabs>.
  const [animRev, setAnimRev] = useState(0);
  const animTimerRef = useRef<number | null>(null);
  // A fade on the edge ONLY when tabs genuinely overflow the top bar's horizontal space (never on a single tab
  // or transient open/close width animation rounding).
  const [over, setOver] = useState<{ l: boolean; r: boolean }>({ l: false, r: false });
  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const f = () => {
      const realOverflow = el.scrollWidth - el.clientWidth > 6 && (shown.length > 1 || el.clientWidth < 176);
      const l = realOverflow && el.scrollLeft > 4;
      const r = realOverflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
      setOver((prev) => (prev.l === l && prev.r === r ? prev : { l, r }));
    };
    f();
    el.addEventListener("scroll", f, { passive: true });
    el.addEventListener("animationend", f);
    const ro = new ResizeObserver(f);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", f);
      el.removeEventListener("animationend", f);
      ro.disconnect();
    };
  }, [tabs.length, shown.length, animRev]);
  // The current tab stays in view when the strip scrolls (horizontal only, so vertical page scroll never jumps).
  useEffect(() => {
    const el = strip.current;
    const active = el?.querySelector<HTMLElement>(".note-tab.is-on");
    if (!el || !active) return;
    const er = el.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    if (ar.left < er.left) el.scrollLeft -= er.left - ar.left;
    else if (ar.right > er.right) el.scrollLeft += ar.right - er.right;
  }, [current, tabs.length]);

  const resolveTab = (tid: string) => {
    const pinned = isPinned(node, tid);
    const chat = isChatTab(tid) ? (docked.metas[chatKey(tid)] ?? { title: "", profile: "", busy: false }) : null;
    const web = isWebTab(tid) ? webs[tid] : undefined;
    const screen = isScreenTab(tid) ? (screens[tid] ?? "/") : null;
    const n = by.get(tid) ?? { id: tid, title: screen ? screenTitle(screen) : chat ? chat.title || t("notes.tabs.newChat") : web || isWebTab(tid) ? webTitle(web) : t("notes.tabs.newTab"), kind: "page" as const, icon: null };
    return { tid, n, title: tabDisplay(n), pinned, chat, web, screen };
  };

  const resolveMeta = (tid: string): TabAnimMeta => {
    const info = resolveTab(tid);
    return { tid, title: info.title, pinned: info.pinned, wasOn: tid === current };
  };

  const tabsKey = tabs.join("\n");
  const shownKey = shown.join("\n");

  useLayoutEffect(() => {
    const pendingCleanup = paneTabAnimCleanup.get(animKey);
    if (pendingCleanup !== undefined) {
      window.clearTimeout(pendingCleanup);
      paneTabAnimCleanup.delete(animKey);
    }
    const now = Date.now();
    const curMeta = shown.map(resolveMeta);
    const curTabsSet = new Set(tabs);
    const existing = paneTabAnim.get(animKey);
    const stale = !existing || (existing.unmountedAt !== null && now - existing.unmountedAt > 1500);

    // Never play tab open/close animations on initial mount, while backgrounded, or right when entering the room.
    if (stale || !active || !existing.wasActive || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const hadAnim = !!existing && (existing.opening.size > 0 || existing.closing.length > 0);
      paneTabAnim.set(animKey, { prev: curMeta, prevTabs: curTabsSet, wasActive: active, unmountedAt: null, opening: new Map(), closing: [] });
      if (hadAnim) setAnimRev((r) => r + 1);
      return;
    }

    existing.unmountedAt = null;
    existing.wasActive = active;
    let changed = false;
    for (const [id, info] of existing.opening) {
      if (info.expiresAt <= now) {
        existing.opening.delete(id);
        changed = true;
      }
    }
    const liveClosing = existing.closing.filter((g) => g.expiresAt > now);
    if (liveClosing.length !== existing.closing.length) {
      existing.closing = liveClosing;
      changed = true;
    }

    const prev = existing.prev;
    const prevSet = new Set(prev.map((x) => x.tid));
    const curSet = new Set(curMeta.map((x) => x.tid));

    // Tabs already present in the layout's tab list whose metadata just finished hydrating (e.g. DB notes or
    // local folder files after reload) are restored tabs, not newly opened tabs — never animate them in.
    const added = curMeta.filter((x) => !prevSet.has(x.tid) && !existing.prevTabs.has(x.tid)).map((x) => x.tid);
    const nextSurvivorAfter = (fromIdx: number): string | null => {
      for (let j = fromIdx + 1; j < prev.length; j++) {
        if (curSet.has(prev[j].tid)) return prev[j].tid;
      }
      return null;
    };
    const removed: ClosingGhost[] = [];
    prev.forEach((item, idx) => {
      if (!curSet.has(item.tid) && !curTabsSet.has(item.tid)) {
        removed.push({
          tid: item.tid,
          beforeTid: nextSurvivorAfter(idx),
          title: item.title,
          pinned: item.pinned,
          wasOn: item.wasOn,
          startedAt: now,
          expiresAt: now + TAB_CLOSE_MS + 15,
        });
      }
    });

    if (added.length) {
      for (const id of added) existing.opening.set(id, { startedAt: now, expiresAt: now + TAB_OPEN_MS + 20 });
      existing.closing = existing.closing.filter((g) => !curSet.has(g.tid));
      changed = true;
    }

    if (removed.length) {
      const removedIds = new Set(removed.map((r) => r.tid));
      const prevIdxById = new Map(prev.map((p, i) => [p.tid, i]));
      const remapped = existing.closing
        .filter((g) => !removedIds.has(g.tid))
        .map((g) => {
          if (!g.beforeTid || curSet.has(g.beforeTid)) return g;
          const pi = prevIdxById.get(g.beforeTid);
          return { ...g, beforeTid: pi !== undefined ? nextSurvivorAfter(pi) : null };
        });
      existing.closing = [...remapped, ...removed];
      for (const id of removedIds) existing.opening.delete(id);
      changed = true;
    }

    existing.prev = curMeta;
    existing.prevTabs = curTabsSet;

    const schedulePrune = () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
        animTimerRef.current = null;
      }
      const st = paneTabAnim.get(animKey);
      if (!st) return;
      let soonest = Infinity;
      for (const info of st.opening.values()) soonest = Math.min(soonest, info.expiresAt);
      for (const g of st.closing) soonest = Math.min(soonest, g.expiresAt);
      if (!Number.isFinite(soonest)) return;
      animTimerRef.current = window.setTimeout(() => {
        animTimerRef.current = null;
        const cur = paneTabAnim.get(animKey);
        if (!cur) return;
        const tNow = Date.now();
        for (const [id, info] of cur.opening) {
          if (info.expiresAt <= tNow) cur.opening.delete(id);
        }
        cur.closing = cur.closing.filter((g) => g.expiresAt > tNow);
        setAnimRev((r) => r + 1);
        schedulePrune();
      }, Math.max(16, soonest - Date.now() + 5));
    };

    if (changed || existing.opening.size > 0 || existing.closing.length > 0) {
      if (changed) setAnimRev((r) => r + 1);
      schedulePrune();
    }
  }, [animKey, tabsKey, shownKey, current, active]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      if (animTimerRef.current !== null) {
        window.clearTimeout(animTimerRef.current);
        animTimerRef.current = null;
      }
      const st = paneTabAnim.get(animKey);
      if (st) {
        const unmountedAt = Date.now();
        st.unmountedAt = unmountedAt;
        const prevCleanup = paneTabAnimCleanup.get(animKey);
        if (prevCleanup !== undefined) window.clearTimeout(prevCleanup);
        // Evict closed panes once past the 1500ms remount handoff grace window.
        paneTabAnimCleanup.set(
          animKey,
          window.setTimeout(() => {
            paneTabAnimCleanup.delete(animKey);
            const cur = paneTabAnim.get(animKey);
            if (cur && cur.unmountedAt !== null && Date.now() - cur.unmountedAt >= 1500) {
              paneTabAnim.delete(animKey);
            }
          }, 1800),
        );
      }
    },
    [animKey],
  );

  // Folding a group tucks its tabs into the label one by one, last first; unfolding deals them back out.
  // A folded group's tabs stay in the strip for the length of that, then go.
  const [motion, setMotion] = useState<Record<string, "in" | "out">>({});
  const was = useRef<Map<string, boolean> | null>(null);
  const timers = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const now = new Map((node.groups ?? []).map((g) => [g.id, !!g.collapsed]));
    const before = was.current;
    was.current = now;
    if (!before || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const g of node.groups ?? []) {
      const b = before.get(g.id);
      if (b === undefined || b === !!g.collapsed) continue;
      window.clearTimeout(timers.current.get(g.id));
      setMotion((m) => ({ ...m, [g.id]: g.collapsed ? "out" : "in" }));
      timers.current.set(g.id, window.setTimeout(() => setMotion(({ [g.id]: _, ...rest }) => rest), FOLD_MS + foldStep(g.tabs.length) * (g.tabs.length - 1) + 30));
    }
  }, [node.groups]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const renderNow = Date.now();
  const rawAnimState = paneTabAnim.get(animKey);
  const animState = active && rawAnimState?.wasActive ? rawAnimState : undefined;
  const activeClosing = animState && animState.closing.length > 0 ? animState.closing.filter((g) => g.expiresAt > renderNow) : [];
  const shownSet = useMemo(() => new Set(shown), [shown]);
  const groupShownCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of node.groups ?? []) {
      let count = 0;
      for (const tid of g.tabs) if (shownSet.has(tid)) count++;
      counts.set(g.id, count);
    }
    return counts;
  }, [node.groups, shownSet]);
  const renderGhost = (g: ClosingGhost) => {
    const elapsed = renderNow - g.startedAt;
    return (
      <div
        key={`closing:${g.tid}`}
        aria-hidden="true"
        data-closing-tab={g.tid}
        style={elapsed > 20 ? { animationDelay: `-${Math.min(TAB_CLOSE_MS, elapsed)}ms` } : undefined}
        className={cn("note-tab is-closing", g.wasOn && "is-on", g.pinned && "is-pinned")}
      >
        <span className="note-tab-title min-w-0 flex-1 truncate">{g.title}</span>
      </div>
    );
  };

  let closingByBefore: Map<string, ClosingGhost[]> | null = null;
  let trailingClosing: ClosingGhost[] | null = null;
  if (activeClosing.length > 0) {
    closingByBefore = new Map();
    trailingClosing = [];
    for (const g of activeClosing) {
      if (g.beforeTid && shownSet.has(g.beforeTid)) {
        let list = closingByBefore.get(g.beforeTid);
        if (!list) closingByBefore.set(g.beforeTid, (list = []));
        list.push(g);
      } else {
        trailingClosing.push(g);
      }
    }
  }
  const ghostsBefore = (tid: string) => {
    const list = closingByBefore?.get(tid);
    return list ? list.map(renderGhost) : [];
  };
  const ghostsAtEnd = () => (trailingClosing && trailingClosing.length > 0 ? trailingClosing.map(renderGhost) : null);

  return (
    <div ref={strip} role="tablist" aria-label={t("notes.tabs.openPagesAria")} data-tabs-of={pane} className={cn("note-tabs", over.l && "fade-l", over.r && "fade-r")}>
      {shown.flatMap((tid) => {
        const g = groupOf(node, tid);
        const move = g ? motion[g.id] : undefined;
        const chip = g && !labelled.has(g.id) ? <TabGroupChip key={`group:${g.id}`} g={g} act={groupAct} shown={groupShownCounts.get(g.id) ?? 0} /> : null;
        if (g) labelled.add(g.id);
        // The label has its own place in the list, never inside a tab's element, so folding doesn't remake it.
        if (g?.collapsed && move !== "out") return [...ghostsBefore(tid), chip];
        const at = g ? g.tabs.indexOf(tid) : 0;
        const { n, title, pinned, chat, web, screen } = resolveTab(tid);
        const own = pinned ? (node.icons?.[tid] ?? null) : null;
        const start = isStartTab(tid);
        const on = tid === current;
        const openInfo = animState?.opening.get(tid);
        const isOpening = !!openInfo && openInfo.expiresAt > renderNow && !move;
        const openElapsed = openInfo ? renderNow - openInfo.startedAt : 0;
        const tabStyle =
          g || (isOpening && openElapsed > 20)
            ? {
                ...(g ? { ...groupStyle(g.color), ...(move ? { "--td": `${foldStep(g.tabs.length) * (move === "out" ? g.tabs.length - 1 - at : at)}ms` } : {}) } : {}),
                ...(isOpening && openElapsed > 20 ? { animationDelay: `-${Math.min(TAB_OPEN_MS, openElapsed)}ms` } : {}),
              }
            : undefined;
        return [
          ...ghostsBefore(tid),
          chip,
          <ContextMenu key={tid}>
            <ContextMenuTrigger asChild>
              <div
                role="tab"
                aria-selected={on}
                tabIndex={on ? 0 : -1}
                title={pinned ? t("notes.tabs.pinnedTitle", { title }) : title}
                data-tab={tid}
                data-tab-title={title}
                data-pinned={pinned || undefined}
                data-in-group={g?.id}
                data-folding={move === "out" || undefined}
                style={tabStyle}
                className={cn("note-tab group", on && "is-on", pinned && "is-pinned", g && "in-group", isOpening && "is-opening", move === "out" && "is-folding", move === "in" && "is-unfolding", (dragging === tid || (g && groupAct.moving === g.id)) && "is-dragging")}
                onPointerDown={(e) => onDrag(tid, e)}
                onClick={() => onPick(tid)}
                onMouseDown={(e) => e.button === 1 && e.preventDefault()}
                onAuxClick={(e) => e.button === 1 && onClose(tid)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onPick(tid))}
              >
                {pinned && (
                  <Popover open={iconAct.editing === tid} onOpenChange={(o) => (o || iconAct.settled()) && iconAct.setEditing(o ? tid : null)}>
                    <PopoverAnchor asChild><span className="pointer-events-none absolute inset-0" aria-hidden /></PopoverAnchor>
                    <PopoverContent align="start" sideOffset={8} className="w-auto p-2" data-tab-icon-card onEscapeKeyDown={() => iconAct.setEditing(null)} onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onCloseAutoFocus={(e) => e.preventDefault()}>
                      <NoteIconPicker icon={own} onPick={(i) => (iconAct.set(tid, i), iconAct.setEditing(null))} onRemove={() => (iconAct.set(tid, null), iconAct.setEditing(null))} />
                    </PopoverContent>
                  </Popover>
                )}
                <span className="note-tab-icon" aria-hidden>{chat?.busy ? <Loader2 className="size-3.5 animate-spin" /> : own ? <NoteIcon icon={own} size={18} /> : chat ? <AgentAvatar profile={profileFrom(profiles, chat.profile || null)} size={16} /> : screen ? screenIcon(screen, "size-3.5") : isWebTab(tid) ? <WebTabIcon meta={web} /> : start ? <StartTabIcon /> : isFile(n) && !n.icon ? <FileCode2 className="size-3.5" /> : isWeb(n) && !n.icon ? <Code2 className="size-3.5" /> : n.kind === "database" && !n.icon ? <Database className="size-3.5" /> : <NoteIcon icon={n.icon} size={15} />}</span>
                <span className={cn("note-tab-title min-w-0 flex-1 truncate", !n.title.trim() && "text-muted-foreground")}>{title}</span>
                <button
                  type="button"
                  aria-label={t("notes.tabs.closeTabAria", { title })}
                  className="note-tab-x"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(tid);
                  }}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="w-56" onCloseAutoFocus={(e) => e.preventDefault()}>
              <TabContextMenuItems menu={menu} tid={tid} />
            </ContextMenuContent>
          </ContextMenu>,
        ];
      })}
      {ghostsAtEnd()}
    </div>
  );
}
