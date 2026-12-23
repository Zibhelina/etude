// Phone only: the Notebook library and a folder opened from it. Search over every page and synced folder, Pinned
// cards (a cover dissolves into the card; a page without one stays a plain sheet), and a Cards / List view toggle
// matching Desktop's Folder Explorer (folder cards with inline children + visual page preview cards).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, FolderPlus, LayoutGrid, List, Mic, MoreHorizontal, Pin, Plus, RotateCw, Search, X } from "lucide-react";
import { api, isFsId, type NoteDoc, type NoteSummary } from "@/lib/api";
import { BANNER_PRESETS } from "@/lib/banner";
import { useEtudeSrc } from "@/lib/local-url";
import { useLongPress } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { fmtNumber, t, useI18n } from "@/lib/i18n";
import { PatternSvg } from "@/components/profile-header";
import { PhoneAskButton, PhoneIconButton, PhoneTitle } from "@/components/phone-shell";
import { CreateSheet, type CreateKind } from "@/components/phone-notebook-sheets";
import { ago, KindIcon, Peek, useNotePreviews } from "@/components/note-start";
import { display, isFolder, type Tree } from "@/pages/notes/helpers";
import { useSubfolderChildren } from "@/pages/notes/use-subfolder-children";
import { cn } from "@/lib/utils";
import "./phone-notebook-ask-rework.css";
import "./phone-notebook-parity.css";

type PhoneNotebookViewMode = "cards" | "list";
const NOTEBOOK_VIEW_KEY = "etude.phone.notebook.view";
const NOTEBOOK_VIEW_EVENT = "etude:phone-notebook-view";

function readNotebookView(): PhoneNotebookViewMode {
  try {
    return localStorage.getItem(NOTEBOOK_VIEW_KEY) === "list" ? "list" : "cards";
  } catch {
    return "cards";
  }
}

function usePhoneNotebookView(): [PhoneNotebookViewMode, (next: PhoneNotebookViewMode) => void] {
  const [mode, setMode] = useState<PhoneNotebookViewMode>(readNotebookView);
  useEffect(() => {
    const sync = () => setMode(readNotebookView());
    window.addEventListener(NOTEBOOK_VIEW_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(NOTEBOOK_VIEW_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const change = (next: PhoneNotebookViewMode) => {
    if (next === mode) return;
    haptic("selection");
    setMode(next);
    try {
      localStorage.setItem(NOTEBOOK_VIEW_KEY, next);
    } catch {
      // ignore storage errors
    }
    window.dispatchEvent(new Event(NOTEBOOK_VIEW_EVENT));
  };
  return [mode, change];
}

function NotebookViewToggle({ mode, onChange }: { mode: PhoneNotebookViewMode; onChange(next: PhoneNotebookViewMode): void }) {
  return (
    <div className="pn-view-toggle" role="group" aria-label={t("notes.folder.viewAria")}>
      <button
        type="button"
        aria-label={t("notes.folder.cards")}
        title={t("notes.folder.cards")}
        aria-pressed={mode === "cards"}
        onClick={() => onChange("cards")}
      >
        <LayoutGrid size={15} strokeWidth={1.9} aria-hidden />
      </button>
      <button
        type="button"
        aria-label={t("notes.folder.list")}
        title={t("notes.folder.list")}
        aria-pressed={mode === "list"}
        onClick={() => onChange("list")}
      >
        <List size={15} strokeWidth={1.9} aria-hidden />
      </button>
    </div>
  );
}

/** Where a note sits, as the last two folders above it: "Courses › Notes". */
function whereOf(n: NoteSummary, by: Map<string, NoteSummary>): string {
  if (isFsId(n.id) && n.local) return n.local.path.split("/").slice(0, -1).slice(-2).join(" › ");
  const out: string[] = [];
  for (let p = n.parentId ? by.get(n.parentId) : undefined; p && out.length < 2; p = p.parentId ? by.get(p.parentId) : undefined) out.unshift(display(p));
  return out.join(" › ");
}

/** "Edited 12m ago", as Home says it. */
export function useEdited() {
  const { t, fmtNumber: fn, fmtDate } = useI18n();
  return (iso: string): string => {
    const mins = Math.floor((Date.now() - Date.parse(iso)) / 60_000);
    if (!(mins >= 2)) return t("home.time.justNow");
    if (mins < 60) return t("home.time.editedMinutesAgo", { n: fn(mins) });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return t("home.time.editedHoursAgo", { n: fn(hours) });
    const days = Math.floor(hours / 24);
    if (days === 1) return t("home.time.editedYesterday");
    if (days < 7) return t("home.time.editedDaysAgo", { n: fn(days) });
    return fmtDate(iso, { month: "short", day: "numeric" });
  };
}

function kindLabel(n: NoteSummary): string {
  if (n.kind === "folder") return t("notes.kind.folder");
  if (n.kind === "database") return t("settings.data.database");
  if (n.kind === "kanban") return t("notes.start.board");
  if (n.kind === "canvas") return t("notes.start.block.canvas");
  if (n.kind === "pdf") return t("notes.start.block.pdf");
  if (n.kind === "file") return t("notes.kind.file");
  if (n.kind === "web") return t("notes.kind.web");
  return t("notes.kind.page");
}

function useMeta() {
  const { t, fmtNumber: fn } = useI18n();
  const edited = useEdited();
  return (n: NoteSummary) =>
    n.kind === "folder" ? (n.children < 0 ? t("notes.kind.folder") : t("notes.import.countPages", { count: n.children, n: fn(n.children) }))
      : n.kind && n.kind !== "page" ? `${kindLabel(n)} · ${edited(n.updated)}`
        : edited(n.updated);
}

const plain = (d: NoteDoc): string => d.text ?? (d.content ?? []).map(plain).join(d.type === "paragraph" || d.type === "heading" ? "" : " ");

/** The first lines of each pinned page, for the cards. A card without them still shows its name and age. */
function useExcerpts(pinned: NoteSummary[]) {
  const [text, setText] = useState<Record<string, string>>({});
  const key = pinned.filter((n) => n.kind !== "folder").map((n) => `${n.id}@${n.updated}`).join("|");
  useEffect(() => {
    if (!key) return;
    let live = true;
    api.notePreviews(key.split("|").map((k) => k.slice(0, k.lastIndexOf("@")))).then(
      (rows) => live && setText(Object.fromEntries(rows.map((r) => [r.id, (r.blocks.length ? r.blocks.map(plain).join(" ") : r.head ?? "").replace(/\s+/g, " ").trim().slice(0, 260)]))),
      () => {},
    );
    return () => void (live = false);
  }, [key]);
  return text;
}

function useHold(onOpen: () => void, onHold: () => void) {
  const { handlers, held } = useLongPress(onHold, 420);
  return {
    ...handlers,
    onClick: () => {
      if (held()) return;
      haptic("light");
      onOpen();
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      onHold();
    },
  };
}

function PinnedCard({ n, where, excerpt, onOpen, onHold, onUnpin }: { n: NoteSummary; where: string; excerpt: string; onOpen(): void; onHold(): void; onUnpin(): void }) {
  const edited = useEdited();
  const hold = useHold(onOpen, onHold);
  const cover = n.look?.cover;
  const src = useEtudeSrc(cover?.kind === "image" ? `/media/${cover.media}` : null);
  const preset = cover?.kind === "preset" ? (BANNER_PRESETS.find((p) => p.id === cover.id) ?? BANNER_PRESETS[0]) : null;
  const title = display(n);
  return (
    <div className={cn("pn-pin-card", cover ? "is-cover" : "is-plain")} data-pn-pinned={n.id}>
      <button type="button" className="pn-pin-open" {...hold}>
        {cover && (
          <span className="pn-pin-cover" aria-hidden="true" style={preset ? { background: preset.bg } : undefined}>
            {preset ? <PatternSvg pattern={preset.pattern} ink={preset.ink} /> : src && cover.kind === "image" && <img src={src} alt="" draggable={false} style={{ objectPosition: `50% ${cover.y}%` }} />}
          </span>
        )}
        <span className="pn-pin-body">
          {!cover && <span className="pn-pin-kicker">{kindLabel(n)} · {edited(n.updated)}</span>}
          <strong className="pn-pin-title">{title}</strong>
          {excerpt && <span className="pn-pin-excerpt">{excerpt}</span>}
          <span className="pn-pin-caption"><KindIcon n={{ ...n, icon: null, kind: where ? "folder" : n.kind }} size={14} /><span>{where || kindLabel(n)}</span></span>
        </span>
      </button>
      <button type="button" className="pn-pin-mark" aria-label={t("notes.start.unpinAria", { title })} onClick={() => (haptic("selection"), onUnpin())}>
        <Pin size={13} fill="currentColor" aria-hidden />
      </button>
    </div>
  );
}

function FolderChildRow({ n, onOpen, onHold }: { n: NoteSummary; onOpen(): void; onHold(): void }) {
  const hold = useHold(onOpen, onHold);
  return (
    <button type="button" className="pn-fc-child" {...hold}>
      <KindIcon n={n} size={16} />
      <span className="truncate">{display(n)}</span>
    </button>
  );
}

function FolderCard({
  folder,
  childrenRows,
  onRetry,
  onOpen,
  onHold,
}: {
  folder: NoteSummary;
  childrenRows?: NoteSummary[] | null;
  onRetry(): void;
  onOpen(id: string): void;
  onHold(n: NoteSummary): void;
}) {
  const headHold = useHold(() => onOpen(folder.id), () => onHold(folder));
  const total = childrenRows ? childrenRows.length : folder.children;
  return (
    <div className="pn-folder-card" data-pn-folder-card={folder.id}>
      <button type="button" className="pn-fc-head" {...headHold}>
        <span className="pn-fc-ic" aria-hidden><KindIcon n={folder} size={20} /></span>
        <span className="pn-fc-title truncate">{display(folder)}</span>
        <span className="pn-fc-count">{total < 0 ? "…" : fmtNumber(total)}</span>
      </button>
      <div className="pn-fc-children">
        {childrenRows === null ? (
          <button type="button" className="pn-fc-child pn-fc-status" onClick={onRetry}>
            {t("notes.folder.loadError")} · {t("notes.database.retry")}
          </button>
        ) : childrenRows === undefined ? (
          <span className="pn-fc-child pn-fc-status" role="status">…</span>
        ) : !childrenRows.length ? (
          <span className="pn-fc-child pn-fc-status">{t("notes.folder.empty")}</span>
        ) : (
          <>
            {childrenRows.slice(0, 4).map((child) => (
              <FolderChildRow key={child.id} n={child} onOpen={() => onOpen(child.id)} onHold={() => onHold(child)} />
            ))}
            {childrenRows.length > 4 && (
              <button
                type="button"
                className="pn-fc-child pn-fc-more"
                onClick={() => {
                  haptic("light");
                  onOpen(folder.id);
                }}
              >
                {t("notes.folder.moreItems", { n: fmtNumber(childrenRows.length - 4) })}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function PagePreviewCard({
  n,
  preview,
  onOpen,
  onHold,
  onPin,
}: {
  n: NoteSummary;
  preview: ReturnType<typeof useNotePreviews> extends Map<string, infer V> ? V | undefined : never;
  onOpen(): void;
  onHold(): void;
  onPin?: (on: boolean) => void;
}) {
  const hold = useHold(onOpen, onHold);
  const title = display(n);
  return (
    <div className="pn-page-card" data-pn-card={n.id}>
      <button type="button" className="pn-pc-open" {...hold}>
        <div className="pn-pc-stage" aria-hidden>
          <Peek n={n} p={preview} />
        </div>
        <div className="pn-pc-foot">
          <div className="pn-pc-title-row">
            <KindIcon n={n} size={16} />
            <span className="truncate">{title}</span>
          </div>
          <div className="pn-pc-meta-row">
            <span className="truncate">{kindLabel(n)}</span>
            <span>{ago(n.updated)}</span>
          </div>
        </div>
      </button>
      {onPin && (
        <button
          type="button"
          className={cn("pn-pc-pin", n.pinned && "is-pinned")}
          aria-pressed={!!n.pinned}
          aria-label={t(n.pinned ? "notes.start.unpinAria" : "notes.start.pinAria", { title })}
          onClick={() => {
            haptic("selection");
            onPin(!n.pinned);
          }}
        >
          <Pin size={13} fill={n.pinned ? "currentColor" : "none"} aria-hidden />
        </button>
      )}
    </div>
  );
}

function CardBatch({
  rows,
  folders,
  tree,
  onOpen,
  onHold,
  onPin,
}: {
  rows: NoteSummary[];
  folders: boolean;
  tree: Tree;
  onOpen(id: string): void;
  onHold(n: NoteSummary): void;
  onPin?: (n: NoteSummary, on: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !ref.current) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: "240px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  const dirs = useSubfolderChildren(tree, seen && folders ? rows : []);
  const previews = useNotePreviews(seen && !folders ? rows.filter((n) => n.kind !== "canvas" && n.kind !== "pdf") : []);
  return (
    <div ref={ref} className={folders ? "pn-folder-grid" : "pn-card-grid"}>
      {folders
        ? rows.map((f) => (
            <FolderCard
              key={f.id}
              folder={f}
              childrenRows={dirs.read(f)}
              onRetry={() => dirs.retry(f)}
              onOpen={onOpen}
              onHold={onHold}
            />
          ))
        : rows.map((n) => (
            <PagePreviewCard
              key={n.id}
              n={n}
              preview={previews.get(n.id)}
              onOpen={() => onOpen(n.id)}
              onHold={() => onHold(n)}
              onPin={onPin ? (on) => onPin(n, on) : undefined}
            />
          ))}
    </div>
  );
}

function NotebookCards({
  items,
  tree,
  onOpen,
  onHold,
  onPin,
  showFolderSectionLabel,
  showFileSectionLabel,
}: {
  items: NoteSummary[];
  tree: Tree;
  onOpen(id: string): void;
  onHold(n: NoteSummary): void;
  onPin?: (n: NoteSummary, on: boolean) => void;
  showFolderSectionLabel: boolean;
  showFileSectionLabel: boolean;
}) {
  const folders = useMemo(() => items.filter((n) => isFolder(n)), [items]);
  const files = useMemo(() => items.filter((n) => !isFolder(n)), [items]);
  return (
    <div className="pn-gallery" data-pn-cards>
      {folders.length > 0 && (
        <div className="pn-gallery-group">
          {showFolderSectionLabel && (
            <h3 className="pn-gallery-subhead">
              {t("notes.folder.foldersSection")} · {fmtNumber(folders.length)}
            </h3>
          )}
          {Array.from({ length: Math.ceil(folders.length / 24) }, (_, i) => (
            <CardBatch
              key={i}
              rows={folders.slice(i * 24, i * 24 + 24)}
              folders
              tree={tree}
              onOpen={onOpen}
              onHold={onHold}
            />
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="pn-gallery-group">
          {showFileSectionLabel && (
            <h3 className="pn-gallery-subhead">
              {t("notes.folder.filesSection")} · {fmtNumber(files.length)}
            </h3>
          )}
          {Array.from({ length: Math.ceil(files.length / 24) }, (_, i) => (
            <CardBatch
              key={i}
              rows={files.slice(i * 24, i * 24 + 24)}
              folders={false}
              tree={tree}
              onOpen={onOpen}
              onHold={onHold}
              onPin={onPin}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ n, sub, onOpen, onHold }: { n: NoteSummary; sub: string; onOpen(): void; onHold(): void }) {
  const hold = useHold(onOpen, onHold);
  return (
    <button type="button" data-pn-row={n.id} className="pn-row" {...hold}>
      <span className={cn("pn-ic", n.kind === "folder" && "is-folder")} aria-hidden><KindIcon n={n} size={21} /></span>
      <span className="pn-txt">
        <span className="pn-t">{display(n)}</span>
        {sub && <span className="pn-s">{sub}</span>}
      </span>
      <ChevronRight className="pn-chev" aria-hidden />
    </button>
  );
}

export function NotebookRowsLoading({ rows = 5 }: { rows?: number }) {
  return (
    <div className="pn-list pn-loading" role="status" aria-label={t("decks.common.loading")}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i}>
          <span className="m-shimmer" style={{ width: 21, height: 21 }} />
          <span>
            <span className="m-shimmer" style={{ width: `${46 + ((i * 17) % 34)}%`, height: 14 }} />
            <span className="m-shimmer" style={{ width: 84, height: 10 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

type Hit = NoteSummary & { snippet?: string };

/** The search pill, and what it finds in place of the screen under it. */
function Searchable({ by, onOpen, onHold, children }: { by: Map<string, NoteSummary>; onOpen(id: string): void; onHold(n: NoteSummary): void; children: ReactNode }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | "error" | null>(null);
  const [again, setAgain] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const meta = useMeta();
  const query = q.trim();
  useEffect(() => {
    if (!query) return setHits(null);
    let live = true;
    const timer = setTimeout(() => void api.searchNotes(query, 30).then((r) => live && setHits(r), () => live && setHits("error")), 160);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, again]);
  return (
    <>
      <div className="pn-search-wrap">
        <div className="pn-search">
          <Search className="pn-search-ic" aria-hidden />
          <input ref={box} type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("notes.sidebar.search")} aria-label={t("notes.sidebar.search")} enterKeyHint="search" autoCapitalize="off" autoCorrect="off" spellCheck={false}
            onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && e.currentTarget.blur()} />
          {q && <button type="button" aria-label={t("decks.detail.clearSearch")} className="pn-search-x" onClick={() => (haptic("light"), setQ(""), box.current?.focus())}><X className="size-4" /></button>}
        </div>
      </div>
      {!query ? children : (
        <section className="pn-sec" aria-label={t("notes.phone.results")} aria-live="polite">
          <h2 className="pn-sec-title">{t("notes.phone.results")}</h2>
          {hits === null ? <NotebookRowsLoading rows={3} />
            : hits === "error" ? (
              <div className="pn-state">
                <p>{t("notes.phone.searchError")}</p>
                <button type="button" className="pn-tonal" onClick={() => (setHits(null), setAgain((n) => n + 1))}><RotateCw size={15} aria-hidden />{t("market.action.tryAgain")}</button>
              </div>
            )
              : !hits.length ? <div className="pn-state"><p>{t("notes.phone.noMatches", { query })}</p></div>
                : <div className="pn-list">{hits.map((h) => <Row key={h.id} n={h} sub={h.snippet || whereOf(h, by) || meta(h)} onOpen={() => onOpen(h.id)} onHold={() => onHold(h)} />)}</div>}
        </section>
      )}
    </>
  );
}

const EMPTY_TREE: Tree = new Map();

export function PhoneNotebook({ list, top, tree = EMPTY_TREE, notice, onOpen, onCreate, onHold, onPin, onExamples }: {
  list: NoteSummary[] | null;
  top: NoteSummary[];
  tree?: Tree;
  /** Invitations to shared folders. */
  notice?: ReactNode;
  onOpen(id: string): void;
  onCreate(kind: CreateKind): void;
  onHold(n: NoteSummary): void;
  onPin(n: NoteSummary, on: boolean): void;
  onExamples(): void;
}) {
  const [adding, setAdding] = useState(false);
  const [viewMode, setViewMode] = usePhoneNotebookView();
  const meta = useMeta();
  const by = useMemo(() => new Map((list ?? []).map((n) => [n.id, n])), [list]);
  const pinned = useMemo(() => (list ?? []).filter((n) => n.pinned).sort((a, b) => a.pinned!.localeCompare(b.pinned!)), [list]);
  const excerpts = useExcerpts(pinned);
  const hasFolders = useMemo(() => top.some((n) => isFolder(n)), [top]);
  const hasFiles = useMemo(() => top.some((n) => !isFolder(n)), [top]);
  return (
    <div className="pn" data-phone-notebook data-pn-view={viewMode}>
      <PhoneTitle title={t("notes.notebook")} actions={<><PhoneIconButton label={t("notes.newFile.create")} onClick={() => setAdding(true)}><Plus /></PhoneIconButton><PhoneAskButton /></>} />
      <Searchable by={by} onOpen={onOpen} onHold={onHold}>
        {notice && <div className="pn-notice">{notice}</div>}
        {list === null ? <div className="pn-sec"><NotebookRowsLoading /></div> : (
          <>
            {pinned.length > 0 && (
              <section className="pn-sec" aria-label={t("notes.start.pinned")}>
                <h2 className="pn-sec-title">{t("notes.start.pinned")}</h2>
                <div className="pn-pin-rail" data-pn-pinned-rail>
                  {pinned.map((n) => <PinnedCard key={n.id} n={n} where={whereOf(n, by)} excerpt={excerpts[n.id] ?? ""} onOpen={() => onOpen(n.id)} onHold={() => onHold(n)} onUnpin={() => onPin(n, false)} />)}
                </div>
              </section>
            )}
            <section className="pn-sec" aria-label={t("notes.phone.foldersAndPages")}>
              <div className="pn-sec-head">
                <h2 className="pn-sec-title">{t("notes.phone.foldersAndPages")}</h2>
                {top.length > 0 && <NotebookViewToggle mode={viewMode} onChange={setViewMode} />}
              </div>
              {!top.length ? (
                <NothingYet onCreate={onCreate} onExamples={onExamples} />
              ) : viewMode === "cards" ? (
                <NotebookCards
                  items={top}
                  tree={tree}
                  onOpen={onOpen}
                  onHold={onHold}
                  onPin={onPin}
                  showFolderSectionLabel={hasFolders && hasFiles}
                  showFileSectionLabel={hasFolders && hasFiles}
                />
              ) : (
                <div className="pn-list">{top.map((n) => <Row key={n.id} n={n} sub={meta(n)} onOpen={() => onOpen(n.id)} onHold={() => onHold(n)} />)}</div>
              )}
            </section>
          </>
        )}
      </Searchable>
      <CreateSheet open={adding} onClose={() => setAdding(false)} onCreate={onCreate} />
    </div>
  );
}

function NothingYet({ folder, onCreate, onExamples }: { folder?: boolean; onCreate(kind: CreateKind): void; onExamples?(): void }) {
  return (
    <div className="pn-state">
      <strong>{t(folder ? "notes.phone.folderEmpty" : "notes.tree.empty")}</strong>
      <div>
        <button type="button" className="pn-mono-cta" onClick={() => (haptic("light"), onCreate("page"))}><Plus size={16} aria-hidden />{t("notes.menu.newPage")}</button>
        {folder ? <button type="button" className="pn-tonal" onClick={() => onCreate("folder")}><FolderPlus size={16} aria-hidden />{t("notes.menu.newFolder")}</button>
          : <button type="button" className="pn-tonal" onClick={() => onCreate("lecture")}><Mic size={16} aria-hidden />{t("notes.phone.recordLecture")}</button>}
      </div>
      {onExamples && <button type="button" className="pn-link" onClick={onExamples}>{t("notes.menu.tutorial")}</button>}
    </div>
  );
}

/** A folder: "< Notebook" (or the folder it is in), its name, and what's inside. */
export function PhoneFolder({ folder, kids, list, tree = EMPTY_TREE, readonly, onOpen, onBack, onCreate, onHold, onPin }: {
  folder: NoteSummary;
  kids: NoteSummary[];
  list: NoteSummary[] | null;
  tree?: Tree;
  readonly: boolean;
  onOpen(id: string): void;
  onBack(parent: string | null): void;
  onCreate(kind: CreateKind): void;
  /** Its own menu too, from the ⋯ at the top. */
  onHold(n: NoteSummary): void;
  onPin?: (n: NoteSummary, on: boolean) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [viewMode, setViewMode] = usePhoneNotebookView();
  const meta = useMeta();
  const by = useMemo(() => new Map((list ?? []).map((n) => [n.id, n])), [list]);
  const parent = folder.parentId ? by.get(folder.parentId) : undefined;
  const hasFolders = useMemo(() => kids.some((n) => isFolder(n)), [kids]);
  const hasFiles = useMemo(() => kids.some((n) => !isFolder(n)), [kids]);
  return (
    <div className="pn" data-phone-folder={folder.id} data-pn-view={viewMode}>
      <PhoneTitle
        title={display(folder)}
        back={{ label: parent ? display(parent) : t("notes.notebook"), onClick: () => onBack(parent?.id ?? null) }}
        actions={<>
          {!readonly && <PhoneIconButton label={t("notes.newFile.create")} onClick={() => setAdding(true)}><Plus /></PhoneIconButton>}
          <PhoneAskButton />
          <PhoneIconButton label={t("notes.menu.moreForAria", { title: display(folder) })} onClick={() => onHold(folder)}><MoreHorizontal /></PhoneIconButton>
        </>}
      />
      <Searchable by={by} onOpen={onOpen} onHold={onHold}>
        <section className="pn-sec" aria-label={t("notes.pagesAria")}>
          <div className="pn-sec-head">
            <h2 className="pn-sec-title">{t("notes.pagesAria")}</h2>
            {kids.length > 0 && <NotebookViewToggle mode={viewMode} onChange={setViewMode} />}
          </div>
          {!kids.length ? (
            readonly ? <div className="pn-state"><strong>{t("notes.phone.folderEmpty")}</strong></div> : <NothingYet folder onCreate={onCreate} />
          ) : viewMode === "cards" ? (
            <NotebookCards
              items={kids}
              tree={tree}
              onOpen={onOpen}
              onHold={onHold}
              onPin={onPin}
              showFolderSectionLabel={hasFolders && hasFiles}
              showFileSectionLabel={hasFolders && hasFiles}
            />
          ) : (
            <div className="pn-list">{kids.map((n) => <Row key={n.id} n={n} sub={meta(n)} onOpen={() => onOpen(n.id)} onHold={() => onHold(n)} />)}</div>
          )}
        </section>
      </Searchable>
      <CreateSheet open={adding} onClose={() => setAdding(false)} onCreate={onCreate} />
    </div>
  );
}
