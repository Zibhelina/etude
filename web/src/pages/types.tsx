import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Calculator, ChevronRight, CodeXml, Copy, Download, FolderInput, FolderOpen, FolderPlus, GalleryVerticalEnd, ListChecks, ListOrdered, MoreHorizontal, PenLine, PenTool, Plus, Search, Sigma, SquareDashed, SquareDashedMousePointer, TextCursorInput, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
import { faceSrc, minimiFaceId } from "@/lib/minimi-face";
import { api, type TypeSummary } from "@/lib/api";
import { useFunMode } from "@/lib/fun";
import { navigate, useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useHScroll } from "@/lib/hscroll";
import { PhoneBrowseNav } from "@/components/phone-shell";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { useRetainedValue } from "@/lib/motion-presence";

/** `/types` is the gallery, `/types/<id>` a type's page, `/types/<id>?edit=1` its editor. */
export function TypesPage({ id }: { id: string | null }) {
  const { params } = useLocation();
  if (!id) return <TypeLibrary />;
  return <TypeRoute key={id} id={id} edit={!!params.get("edit")} />;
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
  const { params } = useLocation();
  const fun = useFunMode();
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
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) return;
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

  return (
    <div className="types-page mx-auto w-full max-w-[62rem] px-4 pt-5 pb-14 phone:pt-[calc(0.5rem+env(safe-area-inset-top))] sm:px-8 sm:pt-12">
      <PhoneBrowseNav current="types" />
      <header>
        <h1 className="score-serif score-display text-[2.25rem] leading-[1.1] sm:text-[2.5rem]">{tr("editor.types.title")}</h1>
        <p className="mt-2 max-w-[38rem] text-[15.5px] leading-snug text-pretty text-muted-foreground max-sm:hidden">{tr("editor.types.subtitle")}</p>
        <div className="mt-5 flex gap-2.5 max-sm:mt-4">
          <Button variant="outline" className="types-raised h-11 gap-2 px-4 text-[15px]" onClick={() => setImporting(true)}><Upload className="size-4" />{tr("editor.common.import")}</Button>
          <Button className="h-11 gap-2 px-5 text-[15px] max-sm:flex-1" onClick={() => newType()}><Plus className="size-4" strokeWidth={2.4} />{tr("editor.types.newType")}</Button>
        </div>
      </header>

      {/* search, filters and grouping */}
      <div className="mt-6 flex flex-wrap items-center gap-2.5">
        <label className={cn("types-search relative flex h-11 items-center overflow-hidden rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)]", searching || query ? "w-full sm:w-64" : "w-11 sm:w-64")}>
          <Search className="pointer-events-none absolute left-3.5 size-4 text-muted-foreground" />
          <input
            ref={search}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setSearching(true)}
            onBlur={() => !query && setSearching(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setQuery("");
                (e.target as HTMLInputElement).blur();
              }
            }}
            placeholder={tr("editor.types.searchPlaceholder")}
            aria-label={tr("editor.types.searchPlaceholder")}
            className={cn(
              "h-full w-full min-w-0 rounded-full bg-transparent text-[15px] outline-none placeholder:text-muted-foreground max-sm:placeholder:text-transparent max-sm:focus:placeholder:text-muted-foreground",
              searching || query ? "pl-10 pr-10" : "pl-10 pr-0 sm:pr-10",
            )}
          />
          {query && (
            <button className="absolute right-1.5 flex size-8 items-center justify-center rounded-full text-muted-foreground hover:text-foreground" onClick={() => setQuery("")} aria-label={tr("editor.common.clearSearch")}><X className="size-4" /></button>
          )}
        </label>
        <div className="flex gap-2 max-sm:min-w-0 max-sm:flex-1 max-sm:overflow-x-auto" role="group" aria-label={tr("editor.types.showFilterAria")}>
          {([["all", tr("editor.types.filterAll"), all.length], ["built", tr("editor.types.builtIn"), builtCount], ["yours", tr("editor.types.yours"), yours.length]] as const).map(([k, label, n]) => (
            <button key={k} onClick={() => setChip(k)} aria-pressed={chip === k} className={cn("types-chip h-10 shrink-0 rounded-full border px-4 text-[14px] font-semibold transition-colors", chip === k ? "border-transparent bg-primary text-primary-foreground" : "border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] text-muted-foreground hover:text-foreground")}>
              {label} <span className={cn("tabular", chip === k ? "text-primary-foreground/80" : "text-muted-foreground")}>{fmtNumber(n)}</span>
            </button>
          ))}
        </div>
        <div className="flex max-w-full items-center gap-2 text-sm text-muted-foreground lg:ml-auto max-lg:w-full">
          {!yoursEmpty && (
            <>
              <span className="max-sm:hidden">{tr("editor.types.groupBy")}</span>
              <div className="flex min-w-0 items-center rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-1" role="radiogroup" aria-label={tr("editor.types.groupBy")}>
                {([["format", tr("cardGrouping.format")], ["act", tr("editor.types.groupAct")], ["folder", tr("editor.types.groupFolder")]] as const).map(([k, label]) => (
                  <button key={k} role="radio" aria-checked={grouping === k} onClick={() => setGrouping(k)} className={cn("min-h-8 min-w-0 rounded-full px-2.5 py-1 text-[13.5px] leading-tight font-semibold wrap-anywhere transition-colors pointer-coarse:min-h-11", grouping === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                    {label}
                  </button>
                ))}
              </div>
              {grouping === "folder" && (
                <Button variant="ghost" size="icon" className="size-10 text-muted-foreground" onClick={() => setFolderDialog({ mode: "create", parent: "" })} aria-label={tr("editor.folders.newFolderTitle")} title={tr("editor.folders.newFolderTitle")}><FolderPlus className="size-[1.1rem]" /></Button>
              )}
            </>
          )}
        </div>
      </div>

      {fun && types && !yoursEmpty && <MinimiLine types={all} onDescribe={() => newType("describe")} />}

      {!types && (
        <div className="mt-10 grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-80 rounded-[22px]" />)}
        </div>
      )}

      {types && yoursEmpty && <YoursEmpty fun={fun} onStart={newType} />}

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
              title={g.title}
              count={g.types.length}
              sub={g.sub}
              open={open}
              onToggle={g.types.length > 1 ? () => setExpanded((s) => (s.has(g.key) ? (s.delete(g.key), new Set(s)) : new Set(s).add(g.key))) : undefined}
              menu={droppable && g.folder ? <FolderMenu name={leaf(g.folder)} {...folderActions(g.folder)} className="size-8" /> : undefined}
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
                  <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => setCreating({ folder: g.folder })}><Plus className="size-4" />{tr("editor.types.newTypeHere")}</Button>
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

/** Fun mode: Minimi sums up what you've made and offers to write the next one. */
function MinimiLine({ types, onDescribe }: { types: TypeSummary[]; onDescribe(): void }) {
  const { t: tr } = useI18n();
  const mine = types.filter((t) => !isStockType(t));
  // "Mostly piano and networks": the two folders holding most of your types.
  const counts = new Map<string, number>();
  for (const t of mine) if (t.folder) counts.set(t.folder.split("::")[0], (counts.get(t.folder.split("::")[0]) ?? 0) + 1);
  // Only worth saying when those folders hold most of what you made.
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2);
  const covered = ranked.reduce((n, [, c]) => n + c, 0);
  const top = covered * 2 >= mine.length && covered >= 3 ? ranked.map(([f]) => (/^[A-Z][a-z]+$/.test(f) ? f.toLowerCase() : f)) : [];
  const action = (
    <button className="inline-flex items-center gap-0.5 font-semibold whitespace-nowrap underline-offset-4 hover:underline" onClick={onDescribe}>
      {tr("editor.types.describeOne")}<ChevronRight className="size-3.5" strokeWidth={2.6} />
    </button>
  );
  return (
    <div className="mt-6 flex items-start gap-3">
      <img src={faceSrc(minimiFaceId())} alt="Minimi" className="size-12 shrink-0 rounded-full object-cover" />
      <p className="types-bubble relative min-w-0 max-w-[40rem] flex-1 break-words rounded-2xl bg-muted px-4 py-2.5 text-[15.5px] leading-snug">
        {mine.length
          ? top.length === 2
            ? renderRich(tr, "editor.types.minimiMineMostlyTwo", { first: top[0], second: top[1] }, { count: <b>{fmtNumber(mine.length)}</b>, action })
            : top.length === 1
              ? renderRich(tr, "editor.types.minimiMineMostlyOne", { first: top[0] }, { count: <b>{fmtNumber(mine.length)}</b>, action })
              : renderRich(tr, "editor.types.minimiMine", {}, { count: <b>{fmtNumber(mine.length)}</b>, action })
          : renderRich(tr, "editor.types.minimiNone", { n: fmtNumber(types.length) }, { action })}
      </p>
    </div>
  );
}

function YoursEmpty({ fun, onStart }: { fun: boolean; onStart(s: Start): void }) {
  const { t: tr } = useI18n();
  const starts: [Start, React.ReactNode, string, string][] = [
    ["describe", fun ? <img src={faceSrc(minimiFaceId())} alt="" className="size-full object-cover" /> : <Logo className="size-6" />, tr("editor.types.startDescribeTitle"), tr("editor.types.startDescribeSub", { who: fun ? "Minimi" : "Etude" })],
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
            <span className={cn("flex size-11 items-center justify-center overflow-hidden rounded-xl bg-muted text-muted-foreground", k === "describe" && fun && "rounded-full bg-transparent")}>{icon}</span>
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
  children: React.ReactNode;
}) {
  const { t: tr } = useI18n();
  // On a phone a closed group is one sideways row; the shared scroller gives it the edge fade and ← →.
  const row = useRef<HTMLDivElement>(null);
  const sideways = !p.phoneGrid && !p.open;
  const hs = useHScroll(row, { dep: sideways });
  return (
    <section data-group={p.id} className={cn("mt-9 scroll-mt-6 rounded-2xl transition-shadow", p.dropping && "shadow-[0_0_0_2px_var(--ring)]")} {...p.drop}>
      <div className="mb-3 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1" {...p.dragHandle}>
        <h2 className="types-kicker wrap-anywhere">{p.title}</h2>
        {p.count !== undefined && <span className="tabular text-[13.5px] text-muted-foreground">{fmtNumber(p.count)}{p.sub && <span> · {p.sub}</span>}</span>}
        {p.menu}
        <span className="flex-1" />
        {p.onToggle && (
          <button className="text-[15px] text-muted-foreground transition-colors hover:text-foreground sm:hidden" onClick={p.onToggle}>{p.open ? tr("editor.types.less") : tr("editor.types.seeAll")}</button>
        )}
      </div>
      <div
        ref={row}
        {...(sideways ? hs.rowProps : {})}
        className={cn(
          "grid gap-4 sm:[grid-template-columns:repeat(auto-fill,minmax(16rem,1fr))]",
          p.phoneGrid
            ? "types-grid2 max-sm:grid-cols-2 max-sm:gap-2.5"
            : p.open
              ? "types-list max-sm:gap-0"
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

function Tile({ t, drag, onMove, onDuplicate, onExport }: { t: TypeSummary; drag?: DragProps; onMove(): void; onDuplicate(): void; onExport(): void }) {
  const { t: tr } = useI18n();
  const Icon = isStockType(t) && !t.items ? formatIcons[t.id] : null;
  const how = checkingLabel(t, tr);
  const name = builtinTypeName(t, tr);
  const desc = builtinTypeDesc(t, tr);
  const go = () => navigate(`/types/${encodeURIComponent(t.id)}`);
  return (
    <div data-type={t.id} className="types-tile group relative flex min-w-0 flex-col overflow-hidden rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] max-sm:w-[15rem] max-sm:shrink-0 max-sm:snap-start" {...drag}>
      <button className="flex min-w-0 flex-1 flex-col text-left outline-none" onClick={go} aria-label={tr("editor.types.openTileAria", { name })}>
        {Icon ? (
          <div className="types-thumb types-well flex min-h-32 flex-col items-center justify-center gap-3 px-4 py-5 text-center">
            <Icon className="size-7 text-muted-foreground" strokeWidth={1.5} aria-hidden />
            <span className="line-clamp-3 text-sm leading-snug text-balance">{desc}</span>
          </div>
        ) : <TypeThumb t={t} className="types-thumb h-[11.75rem] max-sm:h-[11rem]" />}
        <div className="types-tile-body flex flex-1 flex-col px-4 pt-3 pb-3.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 text-[16px] font-semibold leading-snug wrap-anywhere">{name}</span>
            <span className="types-badge max-w-full truncate">{typeOrigin(t, tr)}</span>
          </div>
          {!Icon && <p className="types-desc mt-1 line-clamp-2 text-[14.5px] leading-snug wrap-anywhere text-muted-foreground">{desc}</p>}
          <div className="mt-auto pt-2.5 pr-7 text-[13.5px] text-muted-foreground">
            <div className="font-medium text-foreground/80">{how}</div>
            {t.items ? <span className="tabular">{tr("editor.common.itemCount", { count: t.items, n: fmtNumber(t.items) })}</span> : <span>{tr("editor.types.notUsedYetLower")}</span>}
            {isDrill(t) && <> · {tr("editor.types.drill")}</>}
          </div>
        </div>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="types-tile-menu absolute right-2 bottom-2 size-8 text-muted-foreground pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:focus-visible:opacity-100 data-[state=open]:opacity-100" aria-label={tr("editor.types.tileActionsAria", { name })}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onMove}><FolderInput />{tr("editor.types.moveToFolderEllipsis")}</DropdownMenuItem>
          <DropdownMenuItem onClick={onDuplicate}><Copy />{tr("editor.types.duplicateEllipsis")}</DropdownMenuItem>
          <DropdownMenuItem onClick={onExport}><Download />{tr("editor.types.exportJson")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

