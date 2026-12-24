import { Action, SearchField, PageTitle, ViewOptions } from "@/components/ui/workspace";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Braces, Calculator, CodeXml, Copy, Download, FolderInput, FolderOpen, FolderPlus, GalleryVerticalEnd, ListChecks, ListOrdered, MoreHorizontal, PenLine, PenTool, Plus, Sigma, SquareDashed, SquareDashedMousePointer, TextCursorInput, Upload } from "lucide-react";
import { toast } from "sonner";
import { Logo } from "@/components/logo";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { TypeEditor } from "@/components/type-editor/editor";
import { TypeDetail } from "@/components/type-editor/detail";
import { ImportTypesDialog, NewTypeDialog, type Start } from "@/components/type-editor/dialogs";
import { FolderMenu, FolderNameDialog, MoveDialog, leaf, parentOf, within, type FolderDialog, type MoveTarget } from "@/components/type-editor/folders";
import { TypeThumb } from "@/components/type-editor/type-card";
import { ACTS, actOf } from "@/components/type-editor/acts";
import { builtinTypeDesc, builtinTypeName, cardTypeGroups, checkingLabel, download, exportShape, isStockType, readPending, renderRich, typeOrigin } from "@/components/type-editor/starter";
import { api, type TypeSummary } from "@/lib/api";

import { navigate, useLocation } from "@/lib/router";
import { setPhoneNavDir } from "@/lib/phone-nav";
import { cn } from "@/lib/utils";
import { useHScroll } from "@/lib/hscroll";
import { FlashcardsDesktopNav, FlashcardsSubpageNav } from "@/components/flashcards-subpages";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { useRetainedValue } from "@/lib/motion-presence";
import { usePhone } from "@/lib/phone";
import "./decks-ui.css";

/** `/types` is the gallery, `/types/<id>` a type's page, `/types/<id>?edit=1` its editor. */
export function TypesPage({ id }: { id: string | null }) {
  const { params } = useLocation();
  const phone = usePhone();
  if (!id) return <TypeLibrary />;
  return <div className={phone ? "contents" : "dk-page"}><TypeRoute key={id} id={id} edit={!!params.get("edit")} /></div>;
}

function TypeRoute({ id, edit }: { id: string; edit: boolean }) {
  // A new type that was never saved only exists in the editor; so does the "no such type" message.
  const [missing, setMissing] = useState(false);
  if (edit || missing || readPending(id)) return <TypeEditor id={id} />;
  return <TypeDetail id={id} onMissing={() => setMissing(true)} />;
}

// The gallery: every type as a live card, grouped by what you do on it (or by the folders you made).

const GROUP_KEY = "etude.types.group";
const DRAG_TYPE = "application/x-etude-type";
const DRAG_FOLDER = "application/x-etude-folder";
const BUILT_IN = "@built";
const NO_FOLDER = "@none";

type Chip = "all" | "built" | "yours";
type Grouping = "format" | "act" | "folder";
type Group = { key: string; title: string; sub?: string; folder?: string; types: TypeSummary[] };
type DragProps = { draggable: boolean; onDragStart(e: React.DragEvent): void; onDragEnd(): void };
type DropProps = { onDragOver(e: React.DragEvent): void; onDragLeave(e: React.DragEvent): void; onDrop(e: React.DragEvent): void };

const byUse = (a: TypeSummary, b: TypeSummary) => b.items - a.items || a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
// Yours first, then the built-ins: the ones you made are what you came for.
const yoursFirst = (a: TypeSummary, b: TypeSummary) => Number(isStockType(a)) - Number(isStockType(b)) || byUse(a, b);
const ancestors = (path: string) => path.split("::").map((_, i, parts) => parts.slice(0, i + 1).join("::"));
const isDrill = (t: TypeSummary) => t.scheduler === "drill";

function TypeLibrary() {
  const { t: tr, locale } = useI18n();
  const phone = usePhone();
  const { params } = useLocation();
  const [types, setTypes] = useState<TypeSummary[] | null>(null);
  const [stored, setStored] = useState<string[]>([]);
  const [creating, setCreating] = useState<{ source?: string; folder?: string; start?: Start } | null>(null);
  const [importing, setImporting] = useState(false);
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [grouping, setGroupingState] = useState<Grouping>(() => {
    const saved = localStorage.getItem(GROUP_KEY);
    if (params.get("folder") != null || saved === "folder") return "folder";
    return saved === "act" ? "act" : "format";
  });
  const [moving, setMoving] = useState<MoveTarget | null>(null);
  const [folderDialog, setFolderDialog] = useState<FolderDialog | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const shownDeleting = useRetainedValue(deleting);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const setGrouping = (g: Grouping) => {
    setGroupingState(g);
    localStorage.setItem(GROUP_KEY, g);
  };

  const reload = () =>
    Promise.all([api.types(), api.typeFolders()])
      .then(([t, f]) => {
        setTypes(t);
        setStored(f);
      })
      .catch((e) => toast.error((e as Error).message));
  useEffect(() => {
    reload();
  }, []);

  // "/" finds a type.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (rootRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)") || document.querySelector("[role=dialog], [role=alertdialog], [role=menu], dialog[open]")) return;
      const target = e.target instanceof Element ? e.target : document.activeElement;
      if (target?.closest("input, textarea, select, [contenteditable=true], [role=textbox], .cm-editor, iframe")) return;
      e.preventDefault();
      setSearching(true);
      requestAnimationFrame(() => search.current?.focus());
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const all = types ?? [];
  const folders = useMemo(() => {
    const s = new Set(stored);
    for (const t of all) if (t.folder) for (const p of ancestors(t.folder)) s.add(p);
    return [...s].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [stored, types]);
  const deepCount = (folder: string) => all.filter((t) => t.folder && within(t.folder, folder)).length;
  const builtCount = all.filter(isStockType).length;
  const yours = all.filter((t) => !isStockType(t));

  // A link to a folder (the editor used to send you back to one) opens that folder's group.
  const linked = params.get("folder");
  useEffect(() => {
    if (!types || !linked) return;
    requestAnimationFrame(() => document.querySelector(`[data-group="${CSS.escape(linked)}"]`)?.scrollIntoView({ block: "start" }));
  }, [!!types, linked]);

  const exportType = async (t: TypeSummary) => {
    try {
      download(`${t.id}.type.json`, exportShape(await api.type(t.id)));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const moveType = async (id: string, folder: string) => {
    try {
      await api.moveType(id, folder);
      await reload();
      const item = all.find((x) => x.id === id);
      const name = item ? builtinTypeName(item, tr) : id;
      toast.success(folder ? tr("editor.types.movedToFolderToast", { name, folder: leaf(folder) }) : tr("editor.types.movedToNoFolderToast", { name }));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const moveFolder = async (path: string, parent: string) => {
    const to = parent ? `${parent}::${leaf(path)}` : leaf(path);
    if (to === path) return;
    if (within(parent, path)) return void toast.error(tr("editor.types.folderIntoSelf"));
    if (folders.includes(to)) return void toast.error(tr("editor.types.folderExistsThere", { name: leaf(path) }));
    try {
      await api.renameTypeFolder(path, to);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  // ------------------------------------------------------------ drag and drop (folder view)
  const drag = (data: { type?: string; folder?: string }): DragProps => ({
    draggable: true,
    onDragStart: (e) => {
      e.stopPropagation();
      if (data.type) e.dataTransfer.setData(DRAG_TYPE, data.type);
      if (data.folder) e.dataTransfer.setData(DRAG_FOLDER, data.folder);
      e.dataTransfer.effectAllowed = "move";
    },
    onDragEnd: () => setDropAt(null),
  });
  const drop = (folder: string): DropProps => ({
    onDragOver: (e) => {
      if (![...e.dataTransfer.types].some((t) => t === DRAG_TYPE || t === DRAG_FOLDER)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      if (dropAt !== folder) setDropAt(folder);
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropAt((d) => (d === folder ? null : d));
    },
    onDrop: (e) => {
      e.preventDefault();
      e.stopPropagation();
      setDropAt(null);
      const type = e.dataTransfer.getData(DRAG_TYPE);
      const path = e.dataTransfer.getData(DRAG_FOLDER);
      if (type) {
        const t = all.find((x) => x.id === type);
        if (t && t.folder !== folder) moveType(type, folder);
      } else if (path && path !== folder) moveFolder(path, folder);
    },
  });

  // ------------------------------------------------------------ what shows
  const q = query.trim().toLowerCase();
  const shown = all
    .filter((t) => chip === "all" || isStockType(t) === (chip === "built"))
    .filter(
      (t) =>
        !q ||
        t.name.toLowerCase().includes(q) ||
        builtinTypeName(t, tr).toLowerCase().includes(q) ||
        t.id.includes(q) ||
        t.description.toLowerCase().includes(q) ||
        builtinTypeDesc(t, tr).toLowerCase().includes(q) ||
        t.folder.toLowerCase().includes(q),
    );

  const groups: Group[] = useMemo(() => {
    if (grouping === "format") return cardTypeGroups(shown, tr);
    if (grouping === "act")
      return ACTS.map((a) => ({
        key: a.id,
        title: tr(`editor.act.${a.id}.title`) || a.title,
        sub: tr(`editor.act.${a.id}.sub`) || a.sub,
        types: shown.filter((t) => actOf(t) === a.id).sort(yoursFirst),
      })).filter((g) => g.types.length);
    const by = new Map<string, TypeSummary[]>();
    for (const t of shown) {
      const k = t.folder || (isStockType(t) ? BUILT_IN : NO_FOLDER);
      by.set(k, [...(by.get(k) ?? []), t]);
    }
    // Empty folders still show, so there's somewhere to drop.
    if (chip !== "built" && !q) for (const f of folders) if (!by.has(f)) by.set(f, []);
    const order = (k: string) => (k === BUILT_IN ? 2 : k === NO_FOLDER ? 1 : 0);
    return [...by.keys()]
      .sort((a, b) => order(a) - order(b) || a.localeCompare(b, undefined, { sensitivity: "base" }))
      .map((k) => ({
        key: k,
        title: k === BUILT_IN ? tr("editor.types.builtIn") : k === NO_FOLDER ? tr("editor.types.notInFolder") : k.split("::").join(" › "),
        sub: k === BUILT_IN ? tr("editor.types.builtInSub") : undefined,
        folder: k === BUILT_IN ? undefined : k === NO_FOLDER ? "" : k,
        types: by.get(k)!.sort(byUse),
      }));
  }, [types, grouping, chip, q, folders.join("\n"), locale, tr]);

  const tileProps = (t: TypeSummary) => ({
    t,
    phone,
    drag: grouping === "folder" && !q ? drag({ type: t.id }) : undefined,
    onMove: () => setMoving({ kind: "type", id: t.id, name: builtinTypeName(t, tr), folder: t.folder }),
    onDuplicate: () => setCreating({ source: t.id, folder: t.folder || undefined }),
    onExport: () => exportType(t),
  });
  const folderActions = (path: string) => ({
    onNewType: () => setCreating({ folder: path }),
    onNewFolder: () => setFolderDialog({ mode: "create", parent: path }),
    onRename: () => setFolderDialog({ mode: "rename", path }),
    onMove: () => setMoving({ kind: "folder", path }),
    onDelete: () => setDeleting(path),
  });

  const yoursEmpty = chip === "yours" && !yours.length && !q;
  const newType = (start?: Start) => setCreating({ start });

  const searchField = (
    <SearchField
      containerClassName={cn("types-search overflow-hidden", searching || query ? "w-full sm:w-auto" : "w-11 sm:w-auto", "phone:w-full phone:border-0 phone:bg-[var(--m-glass-bg)] phone:shadow-[inset_0_0_0_1px_var(--m-glass-border)]")}
      ref={search}
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      onFocus={() => setSearching(true)}
      onBlur={() => !query && setSearching(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setQuery("");
          e.currentTarget.blur();
        }
      }}
      placeholder={tr("editor.types.searchPlaceholder")}
      aria-label={tr("editor.types.searchPlaceholder")}
      className={cn(
        phone
          ? "text-[16px] placeholder:text-muted-foreground"
          : "max-sm:placeholder:text-transparent max-sm:focus:placeholder:text-muted-foreground",
      )}
      aria-keyshortcuts="/"
      clear={query ? { label: tr("editor.common.clearSearch"), run: () => setQuery("") } : undefined}
    />
  );
  const scopes = (
    <div className={phone ? "types-scope" : "dk-chips"} role="group" aria-label={tr("editor.types.showFilterAria")}>
      {([["all", tr("editor.types.filterAll"), all.length], ["built", tr("editor.types.builtIn"), builtCount], ["yours", tr("editor.types.yours"), yours.length]] as const).map(([k, label, n]) => (
        <button key={k} className={phone ? undefined : "dk-chip"} onClick={() => setChip(k)} aria-pressed={chip === k}>
          {label} <span>{fmtNumber(n)}</span>
        </button>
      ))}
    </div>
  );
  const groupingControl = !yoursEmpty && (
    <div className="types-grouping">
      {phone && <span className="max-sm:hidden">{tr("editor.types.groupBy")}</span>}
      <ViewOptions label={tr("editor.types.groupBy")} value={grouping} onChange={setGrouping}
        options={[["format", tr("cardGrouping.format")], ["act", tr("editor.types.groupAct")], ["folder", tr("editor.types.groupFolder")]]} />
      {grouping === "folder" && (
        <Action variant="ghost" icon className="shrink-0" onClick={() => setFolderDialog({ mode: "create", parent: "" })} aria-label={tr("editor.folders.newFolderTitle")} title={tr("editor.folders.newFolderTitle")}><FolderPlus className="size-[1.1rem]" /></Action>
      )}
    </div>
  );

  return (
    <div ref={rootRef} className={cn("types-page mx-auto w-full", phone ? "ui-page max-w-[69rem] px-4 pb-14 sm:px-8" : "dk-page dk-canvas")}>
      {phone ? (
        <>
          <FlashcardsSubpageNav current="types" />
          <header className="catalog-heading">
            <div>
              <PageTitle>{tr("editor.types.title")}</PageTitle>
              <p className="max-sm:hidden">{tr("editor.types.subtitle")}</p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Action variant="outline" onClick={() => setImporting(true)}><Upload className="size-4" />{tr("editor.common.import")}</Action>
              <Action className="max-sm:flex-1" onClick={() => newType()}><Plus className="size-4" strokeWidth={2.4} />{tr("editor.types.newType")}</Action>
            </div>
          </header>
          <div className="types-tools phone:mt-1">{searchField}{scopes}{groupingControl}</div>
        </>
      ) : (
        <header className="dk-head">
          <div className="dk-head-row">
            <PageTitle>{tr("editor.types.title")}</PageTitle>
            <div className="dk-actions">
              {searchField}
              <button type="button" className="dk-btn" onClick={() => setImporting(true)}><Upload size={15} />{tr("editor.common.import")}</button>
              <button type="button" className="dk-btn is-primary" onClick={() => newType()}><Plus size={15} />{tr("editor.types.newType")}</button>
            </div>
          </div>
          <div className="dk-head-row">
            <FlashcardsDesktopNav current="types" />
            <div className="dk-controls">{scopes}{groupingControl}</div>
          </div>
        </header>
      )}

      {!types && (phone ? (
        <div className="mt-10 grid gap-4 types-grid">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-48 rounded-[var(--ui-surface-radius)]" />)}
        </div>
      ) : (
        <div className="grid types-grid" role="status" aria-busy="true" aria-label={tr("decks.common.loading")}>
          {[58, 44, 66, 50, 62, 48, 54, 60].map((w, i) => (
            <div key={i} className="et-sk-plate grid gap-3 p-3.5">
              <span className="et-shimmer dk-bone" style={{ width: 18, height: 18 }} />
              <span className="et-shimmer rounded-xl" style={{ height: 116 }} />
              <span className="grid gap-1.5"><span className="et-shimmer dk-bone" style={{ width: `${w}%`, height: 14 }} /><span className="et-shimmer dk-bone" style={{ width: "36%", height: 11 }} /></span>
            </div>
          ))}
        </div>
      ))}

      {types && yoursEmpty && <YoursEmpty onStart={newType} />}

      {types && !yoursEmpty && !shown.length && (
        <p className="mt-10 rounded-2xl border border-dashed px-6 py-10 text-center text-[15px] text-muted-foreground">
          {renderRich(tr, "editor.types.noMatch", {}, {
            query: <b className="text-foreground">“{query.trim()}”</b>,
            describe: <button className="font-medium text-foreground underline-offset-4 hover:underline" onClick={() => newType("describe")}>{tr("editor.types.describeNewType")}</button>,
          })}
        </p>
      )}

      {types && !yoursEmpty && shown.length > 0 && q && (
        <GroupSection title={tr("editor.types.matchCount", { count: shown.length, n: fmtNumber(shown.length) })} phoneGrid>
          {shown.sort(byUse).map((t) => <Tile key={t.id} {...tileProps(t)} />)}
        </GroupSection>
      )}

      {types && !yoursEmpty && shown.length > 0 && !q &&
        groups.map((g) => {
          const open = expanded.has(g.key);
          const droppable = grouping === "folder" && g.folder !== undefined;
          return (
            <GroupSection
              key={g.key}
              id={g.key}
              folderView={grouping === "folder"}
              title={g.title}
              count={g.types.length}
              sub={g.sub}
              open={open}
              onToggle={g.types.length > 1 ? () => setExpanded((s) => (s.has(g.key) ? (s.delete(g.key), new Set(s)) : new Set(s).add(g.key))) : undefined}
              menu={droppable && g.folder ? <FolderMenu name={leaf(g.folder)} {...folderActions(g.folder)} className="size-11" /> : undefined}
              drop={droppable ? drop(g.folder!) : undefined}
              dropping={droppable && dropAt === g.folder}
              dragHandle={droppable && g.folder ? drag({ folder: g.folder }) : undefined}
            >
              {g.types.length ? (
                g.types.map((t) => <Tile key={t.id} {...tileProps(t)} />)
              ) : (
                <div className="col-span-full flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-8 text-center max-sm:mx-4">
                  <FolderOpen className="size-5 text-muted-foreground/70" />
                  <p className="max-w-xs text-sm text-pretty text-muted-foreground">{tr("editor.types.emptyFolder")}</p>
                  <Action variant="outline" onClick={() => setCreating({ folder: g.folder })}><Plus className="size-4" />{tr("editor.types.newTypeHere")}</Action>
                </div>
              )}
            </GroupSection>
          );
        })}

      <NewTypeDialog open={!!creating} onOpenChange={(o) => !o && setCreating(null)} types={all} initialSource={creating?.source} folder={creating?.folder} start={creating?.start} />
      <ImportTypesDialog open={importing} onOpenChange={setImporting} types={all} onDone={reload} />
      <MoveDialog target={moving} folders={folders} onOpenChange={(o) => !o && setMoving(null)} onMoveType={moveType} onMoveFolder={moveFolder} />
      <FolderNameDialog state={folderDialog} folders={folders} onOpenChange={(o) => !o && setFolderDialog(null)} onDone={async () => { await reload(); }} />
      <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("editor.types.deleteFolderTitle", { name: shownDeleting ? leaf(shownDeleting) : "" })}</AlertDialogTitle>
            <AlertDialogDescription>
              {shownDeleting && deepCount(shownDeleting) > 0
                ? parentOf(shownDeleting)
                  ? tr("editor.types.deleteFolderDescParent", { count: deepCount(shownDeleting), n: fmtNumber(deepCount(shownDeleting)), parent: leaf(parentOf(shownDeleting)) })
                  : tr("editor.types.deleteFolderDescNoParent", { count: deepCount(shownDeleting), n: fmtNumber(deepCount(shownDeleting)) })
                : tr("editor.types.deleteFolderDescEmpty")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("editor.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deleting) return;
                try {
                  await api.deleteTypeFolder(deleting);
                  await reload();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
            >
              {tr("editor.types.deleteFolderButton")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ------------------------------------------------------------------ pieces

function YoursEmpty({ onStart }: { onStart(s: Start): void }) {
  const { t: tr } = useI18n();
  const starts: [Start, React.ReactNode, string, string][] = [
    ["describe", <Logo className="size-6" />, tr("editor.types.startDescribeTitle"), tr("editor.types.startDescribeSub", { who: "Etude" })],
    ["copy", <Copy className="size-5" />, tr("editor.types.startCopyTitle"), tr("editor.types.startCopySub")],
    ["blank", <Plus className="size-5" />, tr("editor.types.startBlankTitle"), tr("editor.types.startBlankSub")],
  ];
  return (
    <section className="mt-8 rounded-[24px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-5 sm:p-6">
      <h2 className="types-kicker">{tr("editor.types.yours")}</h2>
      <p className="mt-2.5 text-[15px]">{tr("editor.types.yoursEmpty")}</p>
      <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
        {starts.map(([k, icon, title, sub]) => (
          <button key={k} onClick={() => onStart(k)} className="flex flex-col items-start gap-1.5 rounded-[18px] border border-[var(--et-tile-border)] p-4 text-left transition-colors hover:bg-[var(--et-tile-elevated)]">
            <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">{icon}</span>
            <b className="text-[15px] font-semibold">{title}</b>
            <span className="text-[13px] leading-snug text-muted-foreground">{sub}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

/**
 * A titled group of tiles. On a phone it's one swipeable row, with "See all" turning it into a list;
 * wider, a grid. `phoneGrid` keeps two columns on the phone (search results).
 */
function GroupSection(p: {
  id?: string;
  title: string;
  count?: number;
  sub?: string;
  open?: boolean;
  onToggle?(): void;
  menu?: React.ReactNode;
  drop?: DropProps;
  dropping?: boolean;
  dragHandle?: DragProps;
  phoneGrid?: boolean;
  folderView?: boolean;
  children: React.ReactNode;
}) {
  const { t: tr } = useI18n();
  // On a phone a closed group is one sideways row; the shared scroller gives it the edge fade and ← →.
  const row = useRef<HTMLDivElement>(null);
  // The mouse scroller suppresses native dragstart. Folder rows need it to move types.
  const sideways = !p.phoneGrid && !p.open && !p.folderView;
  const hs = useHScroll(row, { dep: sideways });
  return (
    <section data-group={p.id} className="types-section" data-dropping={p.dropping || undefined} {...p.drop}>
      <div className="mb-3 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1" {...p.dragHandle}>
        <h2 className="types-kicker wrap-anywhere">{p.title}</h2>
        {p.count !== undefined && <span className="tabular text-[13.5px] text-muted-foreground">{fmtNumber(p.count)}{p.sub && <span> · {p.sub}</span>}</span>}
        {p.menu}
        <span className="flex-1" />
        {p.onToggle && (
          <button className="min-h-11 min-w-11 text-sm text-muted-foreground hover:text-foreground sm:hidden" aria-expanded={p.open} onClick={p.onToggle}>{p.open ? tr("editor.types.less") : tr("editor.types.seeAll")}</button>
        )}
      </div>
      <div
        ref={sideways ? row : undefined}
        {...(sideways ? hs.rowProps : {})}
        className={cn(
          "grid gap-4 types-grid",
          p.phoneGrid
            ? "types-grid2 max-sm:grid-cols-2 max-sm:gap-2.5"
            : p.open
              ? "types-list max-sm:gap-3"
              : "types-row max-sm:-mx-4 max-sm:flex max-sm:snap-x max-sm:snap-mandatory max-sm:gap-3 max-sm:overflow-x-auto max-sm:scroll-px-4 max-sm:px-4 max-sm:pb-1",
        )}
      >
        {p.children}
      </div>
    </section>
  );
}

// An unused stock type has no sample fields: rendering its template can show a blank or “undefined”.
const formatIcons: Record<string, typeof GalleryVerticalEnd> = {
  basic: GalleryVerticalEnd, cloze: SquareDashed, mcq: ListChecks, occlusion: SquareDashedMousePointer, typed: TextCursorInput,
  match: ArrowLeftRight, order: ListOrdered, numeric: Calculator, math: Sigma, free: PenLine, draw: PenTool, code: CodeXml,
};

function Tile({ t, phone, drag, onMove, onDuplicate, onExport }: { t: TypeSummary; phone: boolean; drag?: DragProps; onMove(): void; onDuplicate(): void; onExport(): void }) {
  const { t: tr } = useI18n();
  const Format = formatIcons[t.id] ?? Braces;
  const Icon = isStockType(t) && !t.items ? formatIcons[t.id] : null;
  const how = checkingLabel(t, tr);
  const name = builtinTypeName(t, tr);
  const desc = builtinTypeDesc(t, tr);
  const count = tr("editor.common.itemCount", { count: t.items, n: fmtNumber(t.items) });
  const method = isDrill(t) ? `${how} · ${tr("editor.types.drill")}` : how;
  const hint = [name, !isStockType(t) && typeOrigin(t, tr), desc, method, count].filter(Boolean).join("\n");
  const go = () => {
    setPhoneNavDir("push");
    navigate(`/types/${encodeURIComponent(t.id)}`);
  };
  return (
    <div data-type={t.id} className="types-tile group relative flex min-w-0 flex-col overflow-hidden max-sm:w-[13rem] max-sm:shrink-0 max-sm:snap-start" {...drag}>
      <button className="flex min-w-0 flex-1 flex-col text-left outline-none" onClick={go} title={hint} aria-description={`${count} · ${method}`} aria-label={tr("editor.types.openTileAria", { name })}>
        {!phone && <span className="dk-tile-top"><Format size={18} aria-hidden /><span>{count}</span></span>}
        {Icon ? (
          <div className="types-thumb types-well grid place-items-center" aria-hidden>
            <span className="types-specimen"><Icon size={24} strokeWidth={1.5} /></span>
          </div>
        ) : <TypeThumb t={t} base={420} className="types-thumb" />}
        <div className="types-tile-body">
          <span className="types-name">{name}</span>
          <span className="types-meta">{phone ? count : method}</span>
        </div>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Action variant="ghost" icon className="types-tile-menu absolute right-2" aria-label={tr("editor.types.tileActionsAria", { name })}>
            <MoreHorizontal className="size-4" />
          </Action>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" data-ui="compact-menu">
          <DropdownMenuItem onClick={onMove}><FolderInput />{tr("editor.types.moveToFolderEllipsis")}</DropdownMenuItem>
          <DropdownMenuItem onClick={onDuplicate}><Copy />{tr("editor.types.duplicateEllipsis")}</DropdownMenuItem>
          <DropdownMenuItem onClick={onExport}><Download />{tr("editor.types.exportJson")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
