// Sidebar & mobile page-tree leaf components for the Notebook screen: shared indicator,
// memoized flat tree rows with lazy menus, lightweight viewport virtualization, and inline rename input.
import { memo, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronRight, Code2, Columns3, Database, FileCode2, FileText, FileType, Folder, FolderOpen, HardDrive, PenTool, MoreHorizontal, Plus, RefreshCw, Users } from "lucide-react";
import type { NoteSummary } from "@/lib/api";
import type { GroupColor } from "@/lib/note-layout";
import { NoteIcon } from "@/editor/note-icon";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PresenceDots, ShareCtx, waitingKeyText } from "@/components/note-share";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { display, fallbackIcon, isFile, isFolder, isMarkdownFile, isWeb, kindTag, type FlatTreeRow } from "./helpers";

export type MenuEntry = { label: string; onSelect(): void; disabled?: boolean; danger?: boolean; /** A group's colour, shown as a dot before the label. */ dot?: GroupColor } | "sep";
/** "new": open it in a new tab and go there; "background": add the tab and stay where you are. */
export type TabMode = "new" | "background";
export type DragProps = { start(n: NoteSummary, e: React.PointerEvent<HTMLElement>): void; draggingId: string | null; draggingMany: boolean; targetId: string | null };
/** The row whose name is being typed in place (a new folder, or Rename). */
export type RenameProps = { id: string | null; done(id: string, title: string | null): void };
/** Several pages picked at once with Shift+click, to move, archive or open together. */
export type SelectProps = { ids: Set<string>; shift(id: string): void; clear(): void };

/** Evaluates tree context-menu items only while Radix actually mounts the open portal content. */
function TreeContextMenuItems({ menuItems, note }: { menuItems(n: NoteSummary): MenuEntry[]; note: NoteSummary }) {
  return (
    <>
      {menuItems(note).map((m, i) =>
        m === "sep" ? (
          <ContextMenuSeparator key={i} />
        ) : (
          <ContextMenuItem key={i} disabled={m.disabled} variant={m.danger ? "destructive" : "default"} onSelect={m.onSelect}>
            {m.label}
          </ContextMenuItem>
        ),
      )}
    </>
  );
}

/** Evaluates row dropdown-menu items lazily ONLY while Radix mounts the open portal content. */
function TreeDropdownMenuItems({ menuItems, note }: { menuItems(n: NoteSummary): MenuEntry[]; note: NoteSummary }) {
  return (
    <>
      {menuItems(note).map((m, i) =>
        m === "sep" ? (
          <DropdownMenuSeparator key={i} />
        ) : (
          <DropdownMenuItem key={i} disabled={m.disabled} variant={m.danger ? "destructive" : "default"} onSelect={m.onSelect}>
            {m.label}
          </DropdownMenuItem>
        ),
      )}
    </>
  );
}

/** The people mark on a shared root, saying so when this device is still getting the folder's key. */
export function SharedMark({ space }: { space: string }) {
  const { t } = useI18n();
  const waiting = useContext(ShareCtx)?.status?.spaces.some((s) => s.id === space && s.waitingKey);
  return (
    <Users className={cn("note-row-shared", waiting && "is-waiting")} aria-label={waiting ? t("notes.tree.sharedWaitingAria") : t("notes.tree.shared")}>
      <title>{waiting ? waitingKeyText() : t("notes.tree.shared")}</title>
    </Users>
  );
}

export function DrawerGlyph({ note, expanded }: { note: NoteSummary; expanded?: boolean }) {
  const Icon = isFolder(note) ? expanded ? FolderOpen : Folder : note.kind === "canvas" ? PenTool
    : note.kind === "database" ? Database : note.kind === "kanban" ? Columns3 : note.kind === "pdf" ? FileType : isWeb(note) ? Code2
    : isFile(note) && !isMarkdownFile(note) ? FileCode2 : FileText;
  return (
    <span className="note-row-icon" aria-hidden>
      {note.look?.showIcon && note.icon ? <NoteIcon icon={note.icon} size={16} /> : <Icon size={15} />}
    </span>
  );
}

export interface TreeRowProps {
  n: NoteSummary;
  depth: number;
  hasKids: boolean;
  kidsLen: number;
  expanded: boolean;
  isCurrent: boolean;
  tabStop: boolean;
  isEditing: boolean;
  isPicked: boolean;
  isDragged: boolean;
  isDropTarget: boolean;
  hasSelection: boolean;
  inSidebar?: boolean;
  onToggleOpen(id: string, on: boolean): void;
  onPick(id: string, tab?: TabMode): void;
  onAdd(parent: string): void;
  onDragStart(n: NoteSummary, e: React.PointerEvent<HTMLElement>): void;
  onRenameDone(id: string, title: string | null): void;
  onShiftSelect(id: string): void;
  onClearSelect(): void;
  menuItems(n: NoteSummary): MenuEntry[];
}

export const TreeRow = memo(function TreeRow({
  n,
  depth,
  hasKids,
  kidsLen,
  expanded,
  isCurrent,
  tabStop,
  isEditing,
  isPicked,
  isDragged,
  isDropTarget,
  hasSelection,
  inSidebar,
  onToggleOpen,
  onPick,
  onAdd,
  onDragStart,
  onRenameDone,
  onShiftSelect,
  onClearSelect,
  menuItems,
}: TreeRowProps) {
  const { t, fmtNumber } = useI18n();
  const folder = isFolder(n);
  const ro = !!n.share?.readonly;
  const label = display(n);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          role="treeitem"
          tabIndex={tabStop ? 0 : -1}
          aria-selected={isCurrent}
          aria-expanded={hasKids ? expanded : undefined}
          data-note-row={n.id}
          className={cn(
            "note-row group",
            isCurrent && "is-on",
            isPicked && "is-sel",
            isDragged && "is-dragged",
            isDropTarget && "is-drop-into",
            n.local?.root?.missing && "is-missing",
          )}
          data-kind={folder ? "folder" : "page"}
          title={n.local?.root ? (n.local.root.missing ? t("notes.tree.folderMissingTooltip", { path: n.local.root.path }) : n.local.root.path) : undefined}
          onPointerDown={(e) => !isEditing && !ro && !n.local?.root && onDragStart(n, e)}
          style={{ paddingLeft: inSidebar ? `min(${6 + depth * 16}px, 40%)` : 6 + depth * 12 }}
          // A folder has no page of its own: clicking it opens or closes it.
          // Ctrl/⌘+click or a middle click opens the page in a new tab.
          // Shift+click picks a run of pages, from the last one picked (or the open page) to this one.
          onClick={(e) => {
            if (isEditing) return;
            if (e.shiftKey) return void (e.preventDefault(), onShiftSelect(n.id));
            if (hasSelection) onClearSelect();
            if (folder) onToggleOpen(n.id, !expanded);
            else onPick(n.id, e.ctrlKey || e.metaKey ? "background" : undefined);
          }}
          onContextMenu={() => !isPicked && hasSelection && onClearSelect()}
          onMouseDown={(e) => e.button === 1 && !folder && e.preventDefault()}
          onAuxClick={(e) => e.button === 1 && !folder && !isEditing && onPick(n.id, "background")}
        >
          {inSidebar && depth > 0 && <span aria-hidden className="note-guides" style={{ width: `min(${depth * 16}px, 40% - 6px)` }} />}
          <button
            type="button"
            tabIndex={-1}
            aria-label={expanded ? t("notes.tree.foldAria") : t("notes.tree.unfoldAria")}
            onClick={(e) => {
              e.stopPropagation();
              onToggleOpen(n.id, !expanded);
            }}
            className={cn("note-row-chev", !hasKids && "invisible")}
          >
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", expanded && "rotate-90")} />
          </button>
          {inSidebar ? <DrawerGlyph note={n} expanded={expanded} /> : n.look?.showIcon && (
            <span className="note-row-icon" aria-hidden>
              {folder && !n.icon ? (
                expanded && kidsLen ? <FolderOpen className="size-4" /> : <Folder className="size-4" />
              ) : isFile(n) && !n.icon ? (
                <FileCode2 className="size-4" />
              ) : isWeb(n) && !n.icon ? (
                <Code2 className="size-4" />
              ) : (
                <NoteIcon icon={n.icon} size={18} fallback={fallbackIcon(n)} />
              )}
            </span>
          )}
          {isEditing ? (
            <RenameInput initial={n.title || (folder ? t("notes.untitled.folder") : "")} onDone={(title) => onRenameDone(n.id, title)} />
          ) : (
            <span data-note-title className={cn("min-w-0 flex-1 truncate", !n.title.trim() && "text-muted-foreground")}>{label}</span>
          )}
          {!isEditing && n.share && <PresenceDots note={n.id} />}
          {!isEditing && n.share?.root && <SharedMark space={n.share.space} />}
          {!isEditing && n.local?.synced === "root" && <RefreshCw className="note-row-shared" data-synced aria-label={t("notes.tree.syncedAria")} />}
          {!isEditing && n.local?.root && <HardDrive className="note-row-shared" aria-label={t("notes.tree.localFolderAria")} />}
          {inSidebar ? (
            <span className={cn("note-meta", !folder && "font-mono")}>
              {folder ? (!n.local || expanded ? fmtNumber(kidsLen) : n.children >= 0 ? fmtNumber(n.children) : null)
                : n.kind === "pdf" ? t("notes.kindTag.pdf") : isMarkdownFile(n) ? "MD" : null}
            </span>
          ) : !isEditing && kindTag(n) && <span className="note-row-tag">{kindTag(n)}</span>}
          <span className="note-row-acts" onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={t("notes.menu.moreForAria", { title: label })} className="note-row-act">
                  <MoreHorizontal className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
                <TreeDropdownMenuItems menuItems={menuItems} note={n} />
              </DropdownMenuContent>
            </DropdownMenu>
            {!inSidebar && !ro && (
              <button type="button" aria-label={t("notes.tree.addInsideAria")} title={t("notes.tree.addInsideAria")} onClick={() => onAdd(n.id)} className="note-row-act">
                <Plus className="size-3.5" />
              </button>
            )}
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <TreeContextMenuItems menuItems={menuItems} note={n} />
      </ContextMenuContent>
    </ContextMenu>
  );
});

const VIRTUAL_THRESHOLD = 120;
const VIRTUAL_OVERSCAN = 15;

function findScrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === "auto" || oy === "scroll" || oy === "overlay") return p;
  }
  return null;
}

/**
 * Renders flattened Notebook tree rows with automatic lightweight viewport virtualization
 * once the expanded row count exceeds 120, keeping drag-and-drop, inline rename, multi-selection,
 * and keyboard navigation intact.
 */
export function VirtualTreeList({
  rows,
  current,
  inSidebar,
  dnd,
  rename,
  sel,
  onToggleOpen,
  onPick,
  onAdd,
  menuItems,
}: {
  rows: FlatTreeRow[];
  current: string | null;
  inSidebar?: boolean;
  dnd: DragProps;
  rename: RenameProps;
  sel: SelectProps;
  onToggleOpen(id: string, on: boolean): void;
  onPick(id: string, tab?: TabMode): void;
  onAdd(parent: string): void;
  menuItems(n: NoteSummary): MenuEntry[];
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const virtual = rows.length > VIRTUAL_THRESHOLD;
  const defaultPitch = inSidebar ? 33 : 45;
  const pitchRef = useRef(defaultPitch);
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>({ start: 0, end: 80 });
  const hasSelection = sel.ids.size > 0;

  const updateRange = useCallback(() => {
    const host = hostRef.current;
    if (!host || !virtual) return;
    const scroller = findScrollParent(host);
    // Measure live row pitch from a mounted row when available.
    const sample = host.querySelector<HTMLElement>("[data-note-row]");
    if (sample) {
      const h = sample.offsetHeight;
      if (h >= 24 && h <= 72) pitchRef.current = h + 1;
    }
    const pitch = pitchRef.current;
    const hostRect = host.getBoundingClientRect();
    let viewTop = 0;
    let viewHeight = window.innerHeight;
    if (scroller) {
      const sRect = scroller.getBoundingClientRect();
      viewTop = sRect.top;
      viewHeight = sRect.height || scroller.clientHeight || window.innerHeight;
    }
    const offsetInHost = Math.max(0, viewTop - hostRect.top);
    const start = Math.max(0, Math.floor(offsetInHost / pitch) - VIRTUAL_OVERSCAN);
    const visibleCount = Math.ceil(viewHeight / pitch) + VIRTUAL_OVERSCAN * 2;
    const end = Math.min(rows.length, start + visibleCount);
    setWindowRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [virtual, rows.length]);

  useLayoutEffect(() => {
    if (!virtual) return;
    updateRange();
    const host = hostRef.current;
    if (!host) return;
    const scroller = findScrollParent(host);
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        updateRange();
      });
    };
    const target: EventTarget = scroller ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(onScroll);
      if (scroller) ro.observe(scroller);
      else ro.observe(host);
    }
    return () => {
      if (raf) cancelAnimationFrame(raf);
      target.removeEventListener("scroll", onScroll);
      ro?.disconnect();
    };
  }, [virtual, updateRange]);

  // Keep a row being renamed scrolled into view when virtualized.
  useEffect(() => {
    if (!virtual || !rename.id) return;
    const idx = rows.findIndex((r) => r.note.id === rename.id);
    if (idx < 0) return;
    const host = hostRef.current;
    const scroller = findScrollParent(host);
    if (!host || !scroller) return;
    const pitch = pitchRef.current;
    const targetTop = idx * pitch;
    const hostOffset = host.offsetTop;
    const desired = hostOffset + targetTop - scroller.clientHeight / 3;
    if (targetTop < scroller.scrollTop - hostOffset || targetTop > scroller.scrollTop - hostOffset + scroller.clientHeight - pitch) {
      scroller.scrollTop = Math.max(0, desired);
      updateRange();
    }
  }, [virtual, rename.id, rows, updateRange]);

  // Keyboard navigation across the flat tree (ArrowUp/ArrowDown/ArrowLeft/ArrowRight/Home/End/Enter).
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (e.defaultPrevented || !target.matches("[data-note-row]")) return;
      const rowId = target.dataset.noteRow;
      if (!rowId) return;
      const idx = rows.findIndex((r) => r.note.id === rowId);
      if (idx < 0) return;
      const row = rows[idx];

      const focusIndex = (nextIdx: number) => {
        const clamped = Math.max(0, Math.min(rows.length - 1, nextIdx));
        const nextId = rows[clamped]?.note.id;
        if (!nextId) return;
        const focusEl = () => hostRef.current?.querySelector<HTMLElement>(`[data-note-row="${CSS.escape(nextId)}"]`)?.focus();
        const existing = hostRef.current?.querySelector<HTMLElement>(`[data-note-row="${CSS.escape(nextId)}"]`);
        if (existing) {
          existing.focus();
          existing.scrollIntoView({ block: "nearest" });
        } else if (virtual) {
          const scroller = findScrollParent(hostRef.current);
          if (scroller && hostRef.current) {
            scroller.scrollTop = Math.max(0, hostRef.current.offsetTop + clamped * pitchRef.current - scroller.clientHeight / 2);
            updateRange();
            requestAnimationFrame(focusEl);
          }
        }
      };

      if (e.key === "ArrowDown") {
        e.preventDefault();
        focusIndex(idx + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        focusIndex(idx - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        focusIndex(0);
      } else if (e.key === "End") {
        e.preventDefault();
        focusIndex(rows.length - 1);
      } else if (e.key === "ArrowRight") {
        if (row.hasKids && !row.expanded) {
          e.preventDefault();
          onToggleOpen(row.note.id, true);
        } else if (row.hasKids && row.expanded && idx + 1 < rows.length) {
          e.preventDefault();
          focusIndex(idx + 1);
        }
      } else if (e.key === "ArrowLeft") {
        if (row.hasKids && row.expanded) {
          e.preventDefault();
          onToggleOpen(row.note.id, false);
        } else if (row.note.parentId) {
          const parentIdx = rows.findIndex((r) => r.note.id === row.note.parentId);
          if (parentIdx >= 0) {
            e.preventDefault();
            focusIndex(parentIdx);
          }
        }
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        if (isFolder(row.note)) onToggleOpen(row.note.id, !row.expanded);
        else onPick(row.note.id);
      }
    },
    [rows, virtual, updateRange, onToggleOpen, onPick],
  );

  const start = Math.min(windowRange.start, rows.length);
  const end = Math.min(Math.max(windowRange.end, start), rows.length);
  const slice = virtual ? rows.slice(start, end) : rows;
  const tabStop = slice.some((r) => r.note.id === current) ? current : slice[0]?.note.id;
  const renderRow = (r: FlatTreeRow) => {
    const id = r.note.id;
    const isPicked = sel.ids.has(id);
    return (
      <TreeRow
        key={id}
        n={r.note}
        depth={r.depth}
        hasKids={r.hasKids}
        kidsLen={r.kidsLen}
        expanded={r.expanded}
        isCurrent={current === id}
        tabStop={tabStop === id}
        isEditing={rename.id === id}
        isPicked={isPicked}
        isDragged={dnd.draggingId === id || (dnd.draggingMany && isPicked)}
        isDropTarget={dnd.targetId === id}
        hasSelection={hasSelection}
        inSidebar={inSidebar}
        onToggleOpen={onToggleOpen}
        onPick={onPick}
        onAdd={onAdd}
        onDragStart={dnd.start}
        onRenameDone={rename.done}
        onShiftSelect={sel.shift}
        onClearSelect={sel.clear}
        menuItems={menuItems}
      />
    );
  };

  if (!virtual) {
    return (
      <div ref={hostRef} className="contents" onKeyDown={onKeyDown}>
        {rows.map(renderRow)}
      </div>
    );
  }

  const pitch = pitchRef.current;
  // Ensure the actively renamed row stays mounted even if momentarily outside the window.
  const pinnedRename =
    rename.id && !slice.some((r) => r.note.id === rename.id)
      ? rows.find((r) => r.note.id === rename.id)
      : undefined;

  return (
    <div ref={hostRef} className="flex flex-col gap-[1px]" onKeyDown={onKeyDown}>
      {start > 0 && <div aria-hidden style={{ height: start * pitch, flexShrink: 0 }} />}
      {pinnedRename && renderRow(pinnedRename)}
      {slice.map(renderRow)}
      {end < rows.length && <div aria-hidden style={{ height: (rows.length - end) * pitch, flexShrink: 0 }} />}
    </div>
  );
}

/** Typing a name in place: Enter or clicking away keeps it, Esc leaves it as it was. */
export function RenameInput({ initial, onDone }: { initial: string; onDone(title: string | null): void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const born = useRef(performance.now());
  useEffect(() => {
    // A closing menu hands focus back to whatever opened it, so take it back once that has happened.
    const grab = () => {
      const el = ref.current;
      if (!el || done.current) return;
      el.focus();
      el.select();
    };
    grab();
    const t1 = setTimeout(grab, 0);
    const t2 = setTimeout(grab, 120);
    return () => (clearTimeout(t1), clearTimeout(t2));
  }, []);
  const finish = (t: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(t);
  };
  return (
    <input
      ref={ref}
      defaultValue={initial}
      aria-label={t("notes.tree.nameAria")}
      maxLength={200}
      className="note-row-rename"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => {
        // Focus stolen right after it appeared (a menu closing): take it back instead of finishing.
        if (performance.now() - born.current < 400) {
          const el = e.currentTarget;
          setTimeout(() => !done.current && (el.focus(), el.select()), 0);
          return;
        }
        finish(e.currentTarget.value);
      }}
    />
  );
}
