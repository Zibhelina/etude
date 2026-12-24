import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { ArrowRight, ArrowUpDown, ChevronDown, ChevronLeft, ChevronRight, Columns3, Database, Eye, FileCode2, FilePlus2, FolderPlus, LayoutGrid, List, PenTool, Pin, PinOff, Plus, Search, SquareKanban, X } from "lucide-react";
import { ago, KindIcon, Peek, useNotePreviews } from "@/components/note-start";
import { copyPath, fileSize } from "@/components/local-files";
import { useReadOnly } from "@/components/note-share";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Note, NoteSummary } from "@/lib/api";
import { startDragResize } from "@/lib/drag-resize";
import { fmtNumber, t, useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { buildCrumbs, display, isFolder, type Tree } from "./helpers";
import { clampPeekWidth, columnPath, folderItems, folderPreferences, folderUpdatedMap, latestUpdated, PEEK_WIDTH_DEFAULT, PEEK_WIDTH_MAX, PEEK_WIDTH_MIN, readPeekWidth, saveFolderPreference, savePeekWidth, visitFolder, type FolderHistory, type FolderMode, type FolderSort } from "./folder-explorer-model";
import { useSubfolderChildren } from "./use-subfolder-children";
import "./folder-explorer.css";

export interface FolderExplorerProps {
  folder: Note;
  kids: NoteSummary[];
  all: NoteSummary[];
  tree: Tree;
  breadcrumbs?: ReactNode;
  history?: RefObject<FolderHistory>;
  onPick(id: string, tab?: "new" | "background"): void;
  onHistoryMove?(id: string, direction: -1 | 1): void;
  onPin?(id: string, on: boolean): void | Promise<void>;
  onAdd(): void;
  onAddMarkdown?(): void;
  onAddFolder(): void;
  onAddCanvas?(): void;
  onAddDatabase?(): void;
  onAddKanban?(): void;
  onMakePage?(): void;
  path?: string | null;
  onOpenFolder(id: string): void;
  onBack?(): void;
  hideNav?: boolean;
}

const modes = [["cards", LayoutGrid], ["list", List], ["columns", Columns3]] as const;
const sorts = { notebook: "sortNotebook", name: "sortName", modified: "sortModified", kind: "sortKind" };
const kind = (n: NoteSummary) => t(`notes.kind.${n.kind ?? "page"}`);
const count = (n: number) => t("notes.folder.items", { count: n, n: fmtNumber(n) });
const details = (n: NoteSummary) => isFolder(n) || n.children > 0
  ? n.children < 0 ? "—" : count(n.children)
  : n.local ? fileSize(n.local.size) : n.pinned ? t("notes.start.pinned") : "—";

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function CreateMenu({ actions }: { actions: FolderExplorerProps }) {
  const entries = [
    [actions.onAdd, FilePlus2, "newPage"], [actions.onAddMarkdown, FileCode2, "newMarkdownFile"],
    [actions.onAddFolder, FolderPlus, "newFolder"], [actions.onAddCanvas, PenTool, "newCanvas"],
    [actions.onAddDatabase, Database, "newDatabase"], [actions.onAddKanban, SquareKanban, "newKanban"],
  ] as const;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <button className="fe-control fe-new" aria-label={t("notes.folder.newItem")}><Plus size={15} /><span>{t("notes.folder.newItem")}</span></button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" data-ui="compact-menu">
      {entries.map(([add, Icon, key]) => add && <DropdownMenuItem key={key} onSelect={add}><Icon />{t(`notes.menu.${key}`)}</DropdownMenuItem>)}
      {actions.onMakePage && <><DropdownMenuSeparator /><DropdownMenuItem onSelect={actions.onMakePage}>{t("notes.menu.turnIntoPage")}</DropdownMenuItem></>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

type Items = (rows: NoteSummary[], filter?: string) => NoteSummary[];
type ItemProps = {
  selected?: NoteSummary;
  peekOpen?: boolean;
  updatedBy: ReadonlyMap<string, string>;
  onPreview(n: NoteSummary): void;
  activate(n: NoteSummary, direct?: boolean): React.ButtonHTMLAttributes<HTMLButtonElement>;
  items: Items;
};

function EyeButton({ n, active, className, onPreview }: {
  n: NoteSummary; active: boolean; className: string; onPreview(n: NoteSummary): void;
}) {
  const label = t("notes.folder.quickPeek");
  return <button type="button" className={`fe-icon ${className}`} aria-pressed={active}
    aria-label={`${label}: ${display(n)}`} title={label}
    onClick={e => { e.stopPropagation(); onPreview(n); }}>
    <Eye size={14} />
  </button>;
}

function Children({ rows, retry, limit, parent, activate }: Pick<ItemProps, "activate"> & {
  rows?: NoteSummary[] | null; retry(): void; limit?: number; parent: NoteSummary;
}) {
  if (rows === null) return <button className="fe-child" onClick={retry}>{t("notes.folder.loadError")} · {t("notes.database.retry")}</button>;
  if (!rows) return <span role="status">…</span>;
  if (!rows.length) return <span className="fe-child">{t("notes.folder.empty")}</span>;
  return <>
    {rows.slice(0, limit).map(n => <button className="fe-child" key={n.id} {...activate(n, true)}>
      <KindIcon n={n} size={16} /><span className="truncate">{display(n)}</span>
    </button>)}
    {limit && rows.length > limit && <button className="fe-child fe-more" {...activate(parent, true)}>
      {t("notes.folder.moreItems", { n: fmtNumber(rows.length - limit) })}
    </button>}
  </>;
}

function CardBatch({ rows, folders, tree, activate, selected, peekOpen, updatedBy, onPreview, items, pin }: ItemProps & {
  rows: NoteSummary[]; folders: boolean; tree: Tree; pin?: (n: NoteSummary) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setSeen(true);
    }, { rootMargin: "200px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  const dirs = useSubfolderChildren(tree, seen && folders ? rows : []);
  const previews = useNotePreviews(seen && !folders ? rows.filter(n => n.kind !== "canvas" && n.kind !== "pdf") : []);
  return <div ref={ref} className={folders ? "fe-grid fe-folders" : "fe-grid"}>
    {rows.map(n => {
      const children = folders ? dirs.read(n) : undefined;
      const total = children?.length ?? n.children;
      const updated = latestUpdated(n, updatedBy, children);
      const previewing = !!peekOpen && selected?.id === n.id;
      return <div key={n.id} className="fe-card" data-id={n.id} data-selected={selected?.id === n.id}>
        <button className="fe-select" aria-label={display(n)} title={display(n)} {...activate(n)} />
        {folders ? <>
          <div className="fe-folder-head">
            <KindIcon n={n} size={21} />
            <button className="fe-folder-title truncate" {...activate(n, true)}>{display(n)}</button>
            <EyeButton n={n} active={previewing} className="fe-folder-eye" onPreview={onPreview} />
            <span className="fe-count">{total < 0 ? "…" : fmtNumber(total)}</span>
          </div>
          <div className="fe-children">
            <Children parent={n} rows={children ? items(children) : children} retry={() => dirs.retry(n)} limit={4} activate={activate} />
          </div>
          <div className="fe-folder-foot">
            <span className="truncate">{kind(n)}</span>
            <span>{ago(updated)}</span>
          </div>
        </> : <>
          <div className="fe-stage" aria-hidden><Peek n={n} p={previews.get(n.id)} /></div>
          <div className="fe-foot">
            <div><KindIcon n={n} size={17} /><span className="truncate">{display(n)}</span></div>
            <div><span className="truncate">{kind(n)}</span><span>{ago(updated)}</span></div>
          </div>
          <div className="fe-card-actions">
            <EyeButton n={n} active={previewing} className="fe-eye" onPreview={onPreview} />
            {pin && <button type="button" className="fe-icon fe-pin" aria-pressed={!!n.pinned}
              aria-label={t(n.pinned ? "notes.start.unpinAria" : "notes.start.pinAria", { title: display(n) })}
              onClick={e => { e.stopPropagation(); pin(n); }}>
              <Pin size={14} fill={n.pinned ? "currentColor" : "none"} />
            </button>}
          </div>
        </>}
      </div>;
    })}
  </div>;
}

function Gallery({ rows, ...props }: Omit<Parameters<typeof CardBatch>[0], "folders">) {
  function section(folders: boolean) {
    const group = rows.filter(n => isFolder(n) === folders);
    if (!group.length) return null;
    return <section>
      <h2>{t(folders ? "notes.folder.foldersSection" : "notes.folder.filesSection")} · {fmtNumber(group.length)}</h2>
      {Array.from({ length: Math.ceil(group.length / 24) }, (_, i) =>
        <CardBatch key={i} {...props} folders={folders} rows={group.slice(i * 24, i * 24 + 24)} />)}
    </section>;
  }
  return <div className="fe-gallery">{section(true)}{section(false)}</div>;
}

type Directories = ReturnType<typeof useSubfolderChildren>;

function Listing({ rows, dirs, expanded, toggle, activate, items, selected, peekOpen, updatedBy, onPreview }: ItemProps & {
  rows: NoteSummary[]; dirs: Directories; expanded: Map<string, NoteSummary>; toggle(n: NoteSummary): void;
}) {
  const seen = new Set<string>();
  function render(list: NoteSummary[], level = 0): ReactNode {
    return list.map(n => {
      if (seen.has(n.id)) return null;
      seen.add(n.id);
      const open = expanded.has(n.id);
      const children = open && dirs.read(n);
      const updated = latestUpdated(n, updatedBy, isFolder(n) ? dirs.read(n) : undefined);
      const previewing = !!peekOpen && selected?.id === n.id;
      return <div key={n.id} role="rowgroup">
        <div role="row" className="fe-list-row" data-id={n.id} data-selected={selected?.id === n.id}>
          <div role="cell" style={{ paddingInlineStart: `min(${level * 22}px, 40%)` }}>
            {isFolder(n) ? <button className="fe-icon" aria-expanded={open} onClick={() => toggle(n)}
              aria-label={t(open ? "notes.tree.foldAria" : "notes.tree.unfoldAria") + " " + display(n)}>
              {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            </button> : <span className="fe-spacer" />}
            <button className="fe-label" {...activate(n)}><KindIcon n={n} /><span className="truncate">{display(n)}</span></button>
            <EyeButton n={n} active={previewing} className="fe-row-eye" onPreview={onPreview} />
          </div>
          <span role="cell">{kind(n)}</span>
          <span role="cell">{children ? count(children.length) : details(n)}</span>
          <span role="cell">{ago(updated)}</span>
        </div>
        {open && <div className="fe-nested" style={{ insetInlineStart: 0 }}>
          <i aria-hidden style={{ left: `min(${22 + level * 22}px, 22%)` }} />
          {children ? render(items(children), level + 1) : <Children rows={children || (children === null ? null : undefined)} parent={n} retry={() => dirs.retry(n)} activate={activate} />}
        </div>}
      </div>;
    });
  }
  return <div className="fe-list" role="table" aria-label={t("notes.folder.list")}>
    <div className="fe-table-head" role="row">
      {["colName", "colKind", "colInfo", "colModified"].map(k => <span role="columnheader" key={k}>{t(`notes.folder.${k}`)}</span>)}
    </div>
    {render(rows)}
  </div>;
}

function Columns({ folder, rows, tree, parent, branch, dirs, items, activate, selected, peekOpen, onPreview }: ItemProps & {
  folder: NoteSummary; rows: NoteSummary[]; tree: Tree; parent?: NoteSummary; branch: NoteSummary[]; dirs: Directories;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const path = columnPath(rows, branch.map(n => n.id), n => dirs.read(n) ?? []);
  const last = path.at(-1)?.id;
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = last ? el.scrollWidth : 0;
  }, [last]);
  function column(n: NoteSummary | undefined, children: NoteSummary[] | null | undefined, active?: string) {
    return <section className="fe-column" key={n?.id ?? "root"}>
      <h3 className="truncate">{n ? display(n) : t("notes.notebook")}</h3>
      {children?.length ? children.map(child => <div className="fe-col-row" key={child.id} data-selected={child.id === active || child.id === selected?.id}>
        <button data-id={child.id}
          data-selected={child.id === active || child.id === selected?.id} {...activate(child, child.id === folder.id)}>
          <KindIcon n={child} /><span className="truncate">{display(child)}</span>
          {isFolder(child) && <ChevronRight size={14} />}
        </button>
        <EyeButton n={child} active={!!peekOpen && selected?.id === child.id} className="fe-col-eye" onPreview={onPreview} />
      </div>) : n && <Children parent={n} rows={children} retry={() => dirs.retry(n)} activate={activate} />}
    </section>;
  }
  return <div className="fe-columns" ref={ref}>
    {column(parent, items(tree.get(folder.parentId) ?? [folder]), folder.id)}
    {column(folder, rows, path[0]?.id)}
    {path.map((n, i) => {
      const children = dirs.read(n);
      return column(n, children ? items(children) : children, path[i + 1]?.id);
    })}
  </div>;
}

function Inspector({ selected: n, byId, close, onPick, pin, activate, items, dirs, updatedBy, width, onResize }: ItemProps & {
  byId: Map<string, NoteSummary>; close(): void; onPick: FolderExplorerProps["onPick"];
  pin?: (n: NoteSummary) => void; dirs: Directories; width: number; onResize(width: number): void;
}) {
  const folder = isFolder(n);
  const visual = n?.kind === "canvas" || n?.kind === "pdf";
  const previews = useNotePreviews(n && !folder && !visual ? [n] : []);
  const children = folder && n ? dirs.read(n) : undefined;
  const peekRef = useRef<HTMLElement>(null);
  const dragStopRef = useRef<(() => void) | null>(null);
  const [resizing, setResizing] = useState(false);
  useEffect(() => () => { dragStopRef.current?.(); }, []);
  function beginResize(e: ReactPointerEvent<HTMLDivElement>) {
    const el = peekRef.current;
    const container = el?.parentElement;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    dragStopRef.current?.();
    const startWidth = el.getBoundingClientRect().width / (parseFloat(document.documentElement.style.zoom) || 1);
    const maxHost = container ? container.getBoundingClientRect().width / (parseFloat(document.documentElement.style.zoom) || 1) : undefined;
    setResizing(true);
    dragStopRef.current = startDragResize({
      pointerId: e.pointerId,
      startCoord: e.clientX,
      startSize: startWidth,
      direction: -1,
      axis: "x",
      cursor: "col-resize",
      clamp: raw => clampPeekWidth(raw, maxHost),
      onFrame: next => { el.style.setProperty("--fe-peek-width", `${next}px`); },
      onCommit: next => { onResize(next); },
      onCancel: start => { el.style.setProperty("--fe-peek-width", `${clampPeekWidth(start, maxHost)}px`); },
      onCleanup: () => { setResizing(false); dragStopRef.current = null; },
    });
  }
  return <>
    <div className="fe-peek-resize" role="separator" aria-orientation="vertical"
      aria-label={t("notes.folder.quickPeek")} aria-valuemin={PEEK_WIDTH_MIN} aria-valuemax={PEEK_WIDTH_MAX}
      aria-valuenow={width} tabIndex={0} data-resizing={resizing || undefined}
      onPointerDown={beginResize}
      onDoubleClick={() => onResize(PEEK_WIDTH_DEFAULT)}
      onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        const maxHost = peekRef.current?.parentElement?.getBoundingClientRect().width;
        onResize(clampPeekWidth(width + (e.key === "ArrowLeft" ? 24 : -24), maxHost));
      }} />
    <aside ref={peekRef} className="fe-peek" aria-label={t("notes.folder.quickPeek")}
      style={{ "--fe-peek-width": `${width}px` } as CSSProperties}>
      <header><Eye size={14} />{t("notes.folder.quickPeek")}
      <button className="fe-icon" aria-label={t("notes.editor.common.close")} onClick={close}><X size={15} /></button>
    </header>
    {!n ? <p>{t("notes.folder.selectHint")}</p> : <>
      <div className="fe-peek-meta">
        <div className="fe-peek-head">
          <h3 aria-live="polite"><KindIcon n={n} size={19} /><span>{display(n)}</span></h3>
          <div className="fe-actions">
            <button className="fe-control fe-primary" {...activate(n, true)}>{t(folder ? "notes.folder.openFolder" : "notes.folder.openPage")}<ArrowRight size={14} /></button>
            {!folder && <>
              <button className="fe-control" onClick={() => onPick(n.id, "new")}>{t("notes.folder.openNewTab")}</button>
              {pin && <button className="fe-control" aria-pressed={!!n.pinned} onClick={() => pin(n)}>
                {n.pinned ? <PinOff size={14} /> : <Pin size={14} />}{t(n.pinned ? "notes.menu.unpin" : "notes.menu.pin")}
              </button>}
            </>}
          </div>
        </div>
        <dl>
          <dt>{t("notes.folder.colKind")}</dt><dd>{kind(n)}{children ? " · " + count(children.length) : n.local && !folder ? " · " + fileSize(n.local.size) : ""}</dd>
          <dt>{t("notes.folder.location")}</dt><dd>{buildCrumbs(byId, n.parentId).map(display).join(" › ") || t("notes.notebook")}</dd>
          <dt>{t("notes.folder.updated")}</dt><dd>{ago(latestUpdated(n, updatedBy, children))}</dd>
        </dl>
      </div>
      {folder ? <div className="fe-inside">
        <Children parent={n} rows={children ? items(children) : children} retry={() => dirs.retry(n)} activate={activate} />
      </div> : <div className={visual ? "fe-stage fe-stage-visual" : "fe-stage fe-stage-doc"} tabIndex={0}>
        <Peek n={n} p={previews.get(n.id)} />
      </div>}
    </>}
    </aside>
  </>;
}

export function FolderExplorer(props: FolderExplorerProps) {
  const { folder, kids, tree, all, onPick, onPin, path, onOpenFolder, history } = props;
  const { t, locale } = useI18n();
  const readOnly = useReadOnly(folder);
  const phone = usePhone();
  const [prefs, setPrefs] = useState(() => ({ ...folderPreferences(storage(), phone ? 0 : window.innerWidth), peek: false }));
  const { view, sort } = prefs;
  const [peek, setPeek] = useState(false);
  const [peekWidth, setPeekWidth] = useState(() => readPeekWidth(storage()));
  function resizePeek(next: number) {
    const clamped = clampPeekWidth(next);
    setPeekWidth(clamped);
    savePeekWidth(storage(), clamped);
  }
  const [filter, setFilter] = useState("");
  const [selection, select] = useState<NoteSummary>();
  const [expanded, setExpanded] = useState(new Map<string, NoteSummary>());
  const [branch, setBranch] = useState<NoteSummary[]>([]);
  const [visits] = useState(() => visitFolder(history?.current ?? { ids: [], index: -1 }, folder.id));
  useLayoutEffect(() => {
    if (history) history.current = visits;
  }, [history, visits]);
  const byId = useMemo(() => new Map(all.map(n => [n.id, n])), [all]);
  const updatedBy = useMemo(() => folderUpdatedMap(all), [all]);
  const items: Items = useMemo(
    () => (rows, query = "") => folderItems(rows, sort, query, display, kind, locale, n => latestUpdated(n, updatedBy)),
    [sort, locale, updatedBy],
  );
  const rows = useMemo(() => items(kids, filter), [kids, filter, items]);
  const active = view === "columns" ? branch : view === "list" ? [...expanded.values()] : [];
  const want = [...active, ...(peek && selection && isFolder(selection) ? [selection] : [])];
  const dirs = useSubfolderChildren(tree, want.map(n => byId.get(n.id) ?? n));
  const parent = selection?.parentId && active.find(a => a.id === selection.parentId);
  const selected = selection && (byId.get(selection.id) ?? (parent ? dirs.read(parent)?.find(n => n.id === selection.id) : undefined));
  const inspecting = peek || (view === "columns" && selected && !isFolder(selected));
  function change<K extends keyof typeof prefs>(key: K, value: typeof prefs[K]) {
    saveFolderPreference(storage(), key, value);
    setPrefs(prev => ({ ...prev, [key]: value }));
  }
  function move(index: number) {
    const direction: -1 | 1 = index < visits.index ? -1 : 1;
    if (history) history.current = { ...visits, index };
    if (props.onHistoryMove) props.onHistoryMove(visits.ids[index], direction);
    else onPick(visits.ids[index]);
  }
  function open(n: NoteSummary) {
    if (isFolder(n)) onOpenFolder(n.id);
    onPick(n.id);
  }
  function activate(n: NoteSummary, direct = false) {
    function click(e: MouseEvent<HTMLButtonElement>) {
      if (e.ctrlKey || e.metaKey) return onPick(n.id, "background");
      if (direct || e.detail === 0 || e.detail > 1 || (!peek && view !== "columns")) return open(n);
      if (view === "columns") {
        if (n.parentId === folder.parentId) return open(n);
        const depth = branch.findIndex(b => b.id === n.parentId) + 1;
        const next = branch.slice(0, depth);
        if (isFolder(n)) next.push(n);
        setBranch(next);
      }
      select(n);
    }
    return {
      onClick: click,
      onMouseDown: (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); },
      onAuxClick: (e: MouseEvent) => { if (e.button === 1) onPick(n.id, "background"); },
    };
  }
  function toggle(n: NoteSummary) {
    const next = new Map(expanded);
    if (next.has(n.id)) {
      next.delete(n.id);
      select(undefined);
    } else next.set(n.id, n);
    setExpanded(next);
  }
  function updateFilter(query: string) {
    setFilter(query);
    setBranch([]);
    select(undefined);
  }
  function switchView(mode: FolderMode) {
    change("view", mode);
    select(undefined);
    setBranch([]);
  }
  function preview(n: NoteSummary) {
    if (!peek) setPeek(true);
    select(n);
  }
  function close() {
    if (peek) setPeek(false);
    select(undefined);
  }
  const pin = onPin && (async (n: NoteSummary) => {
    await onPin(n.id, !n.pinned);
    if (parent && !tree.has(parent.id)) dirs.retry(parent);
  });
  const common = { selected, peekOpen: peek, updatedBy, onPreview: preview, items, activate };
  const ancestor = folder.parentId ? byId.get(folder.parentId) : undefined;
  return <div className="folder-explorer" onKeyDown={e => {
    if (e.key === "Escape" && inspecting) { e.stopPropagation(); close(); }
  }}>
    <div className="fe-top">
      {!props.hideNav && <>
        <button className="fe-icon" aria-label={t("notes.folder.backAria")} disabled={visits.index === 0 && !props.onBack}
          onClick={() => {
            if (visits.index) move(visits.index - 1);
            else {
              if (history) history.current = { ids: [], index: -1 };
              props.onBack?.();
            }
          }}><ChevronLeft size={16} strokeWidth={2} /></button>
        <button className="fe-icon" aria-label={t("notes.folder.forwardAria")} disabled={visits.index === visits.ids.length - 1}
          onClick={() => move(visits.index + 1)}><ChevronRight size={16} strokeWidth={2} /></button>
      </>}
      {props.breadcrumbs}
      {!readOnly && <CreateMenu actions={props} />}
    </div>
    <div className="fe-toolbar">
      <div className="fe-heading">
        <h1 className="truncate" title={display(folder)}>{display(folder)}</h1>
        <div className="truncate">
          {count(kids.length)} · {t("notes.folder.updated")} {ago(latestUpdated(folder, updatedBy, kids))}
          {path && <> · <button title={t("notes.local.copyPath")} onClick={() => copyPath(path)}>{path}</button></>}
        </div>
      </div>
      <div className="fe-control fe-filter"><Search size={15} />
        <input type="search" placeholder={t("notes.folder.filterPlaceholder")} aria-label={t("notes.folder.filterPlaceholder")}
          value={filter} onChange={e => updateFilter(e.target.value)} />
        {filter && <button className="fe-icon" aria-label={t("notes.folder.clearFilter")} onClick={() => updateFilter("")}><X size={14} /></button>}
      </div>
      <label className="fe-control fe-sort">
        <ArrowUpDown size={15} /><span>{t("notes.folder.sort")}</span><ChevronDown size={13} />
        <select aria-label={t("notes.folder.sortAria")} value={sort} onChange={e => change("sort", e.target.value as FolderSort)}>
          {Object.entries(sorts).map(([v, label]) => <option key={v} value={v}>{t(`notes.folder.${label}`)}</option>)}
        </select>
      </label>
      <div className="fe-control fe-modes" role="group" aria-label={t("notes.folder.viewAria")}>
        {modes.map(([name, Icon]) => <button key={name} title={t(`notes.folder.${name}`)} aria-label={t(`notes.folder.${name}`)}
          aria-pressed={view === name} onClick={() => switchView(name)}><Icon size={15} /><span>{t(`notes.folder.${name}`)}</span></button>)}
      </div>
    </div>
    <div className="fe-content" data-inspecting={!!inspecting}>
      {!rows.length ? <div className="fe-empty" role="status">
        <strong>{t(filter ? "notes.folder.emptyFilter" : "notes.folder.empty")}</strong>
        {filter && <button className="fe-control" onClick={() => updateFilter("")}>{t("notes.folder.clearFilter")}</button>}
      </div> : view === "cards" ? <Gallery {...common} rows={rows} tree={tree} pin={pin} />
        : view === "list" ? <Listing {...common} rows={rows} dirs={dirs} expanded={expanded} toggle={toggle} />
        : <Columns {...common} folder={folder} tree={tree} parent={ancestor} rows={rows} branch={branch} dirs={dirs} />}
      {inspecting && <Inspector key={selected?.id} {...common} close={close} onPick={onPick} pin={pin} dirs={dirs}
        width={peekWidth} onResize={resizePeek}
        byId={active.length ? new Map([...byId, ...active.map(n => [n.id, n] as const)]) : byId} />}
    </div>
  </div>;
}
