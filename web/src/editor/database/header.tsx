import type { useDatabaseDraft } from "../database-events";
import { toast } from "sonner";
import { saveBlobFile } from "@/lib/local-url";
import { useId, useState, type ReactNode, type RefObject } from "react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import {
  Archive,
  Check,
  ChevronDown,
  Copy,
  Download,
  Ellipsis,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  FileText,
  ListRestart,
  Lock,
  Maximize2,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  Unlock,
  X,
} from "lucide-react";
import { runNotesAction } from "@/lib/sidebar-slot";
import { t } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import {
  addView,
  databaseId,
  removeView,
  type DatabaseDoc,
  type DatabaseLayout,
  type DatabaseView,
} from "../../../../src/core/database.ts";
import { databaseToCsv, databaseToMarkdown, previewCsv } from "../../../../src/core/database-csv.ts";
import { docToMarkdown } from "../../../../src/core/notes-md.ts";
import { dt, IconPicker, label, layouts, message, moved, Pop, useDb } from "./shared";
import { CsvImportDialog, JsonImportDialog, type CsvImportPreview } from "./setup";
import { boardTypes, LayoutPickerGrid, Settings, Tools } from "./view-settings";

function copy(key: string, fallback: string): string {
  const full = "notes.database." + key;
  const out = t(full);
  return out === full ? fallback : out;
}

const EXPORT_MIME: Record<"csv" | "json" | "md", string> = {
  csv: "text/csv;charset=utf-8",
  json: "application/json;charset=utf-8",
  md: "text/markdown;charset=utf-8",
};

function exportData(title: string, content: string, format: "csv" | "json" | "md" = "csv") {
  const blob = new Blob([content], { type: EXPORT_MIME[format] });
  void saveBlobFile(blob, (title || dt("database")) + "." + format).catch((e: Error) =>
    toast.error(t("media.download.saveFailed", { error: e.message })),
  );
}

function layoutPatchFor(db: DatabaseDoc, current: DatabaseView, layout: DatabaseLayout): Partial<DatabaseView> {
  const patch: Partial<DatabaseView> = { layout };
  if (layout === "board") {
    const validGroup = current.group && db.properties.some((p) => p.id === current.group?.propertyId && boardTypes.includes(p.type));
    if (!validGroup) {
      const p = db.properties.find((x) => x.type === "status") ?? db.properties.find((x) => boardTypes.includes(x.type));
      patch.group = p ? { propertyId: p.id } : undefined;
      patch.subgroup = undefined;
    }
  } else if (layout === "calendar" || layout === "timeline") {
    if (!current.dateId) {
      const d = db.properties.find((x) => x.type === "date" || x.type === "created_time" || x.type === "last_edited_time");
      if (d) patch.dateId = d.id;
    }
  } else if (layout === "chart") {
    if (!current.chart) {
      const xProp = db.properties.find((x) => x.type === "status" || x.type === "select" || x.type === "date") ?? db.properties[0];
      patch.chart = { type: "column", yAggregation: "count_all", ...(xProp ? { xPropertyId: xProp.id } : {}) };
    }
  }
  return patch;
}

function newViewFor(db: DatabaseDoc, layout: DatabaseLayout): Partial<DatabaseView> {
  const base = db.views.find((v) => v.layout === layout);
  const seed: Partial<DatabaseView> = {
    ...(base ? { ...base } : {}),
    id: databaseId(),
    name: dt(layout),
    layout,
  };
  if (!base) {
    Object.assign(seed, layoutPatchFor(db, { id: seed.id!, name: seed.name!, layout }, layout));
  }
  return seed;
}

type Props = {
  embedded: boolean;
  file: RefObject<HTMLInputElement | null>;
  initialCsv?: string;
  jsonImportOpen: boolean;
  setJsonImportOpen: (v: boolean) => void;
  onImportJson: (doc: DatabaseDoc, mode: "replace" | "merge") => Promise<void>;
  canWrite: boolean;
  newRows: ReactNode;
  transformViews: (fn: (d: DatabaseDoc) => DatabaseDoc) => void;
  rename: (title: string) => void;
  setIcon: (icon: string | null) => void;
  search: string;
  setSearch: (v: string) => void;
  filterOpen: boolean;
  setFilterOpen: (v: boolean) => void;
  undo?: () => void;
  redo?: () => void;
  lock: () => void;
  status: string;
  error?: string;
  recovery?: ReturnType<typeof useDatabaseDraft>["recovery"];
  reload: () => void;
  retry: () => void;
};

export function Header({
  embedded,
  file,
  initialCsv,
  jsonImportOpen,
  setJsonImportOpen,
  onImportJson,
  canWrite,
  newRows,
  transformViews,
  rename,
  setIcon,
  search,
  setSearch,
  filterOpen,
  setFilterOpen,
  undo,
  redo,
  lock,
  status,
  error,
  recovery,
  reload,
  retry,
}: Props) {
  const { note, db, view, setView, readonly, update, open, title, related } = useDb();
  const uid = useId();
  const [desc, setDesc] = useState(!!db.description);
  const [searching, searchOn] = useState(false);
  const [showViews, toggleViews] = useState(false);
  const [compactOpen, setCompactOpen] = useState(false);
  const [compactAdding, setCompactAdding] = useState(false);
  const LayoutIcon = layouts[view.layout];
  const [csv, setCsv] = useState<CsvImportPreview | undefined>(() => {
    if (initialCsv === undefined) return undefined;
    try {
      return { ...previewCsv(db, initialCsv), text: initialCsv };
    } catch (err) {
      queueMicrotask(() => message(err));
      return undefined;
    }
  });

  const name = note.local?.pageTitle ?? note.title;
  // Always serialize the canonical source database for JSON/full exports, never linked-view overrides.
  const canonical = note.database ?? db;

  const choose = (layout: DatabaseLayout) => {
    if (embedded && layout === "form") return;
    transformViews((d) => addView(d, newViewFor(d, layout)));
  };

  const switchCurrentLayout = (layout: DatabaseLayout) => {
    if (embedded && layout === "form") return;
    setView(layoutPatchFor(db, view, layout));
  };

  const duplicateCurrentView = () => {
    transformViews((d) => addView(d, { ...view, id: databaseId(), name: (view.name || dt(view.layout)) + " " + dt("copy") }));
  };

  const deleteCurrentView = () => {
    if (db.views.length <= 1) return;
    transformViews((d) => removeView(d, view.id));
  };

  const exportCsvView = () => exportData(name, databaseToCsv(db, related, { viewId: view.id }), "csv");
  const exportCsvAll = () => exportData(name, databaseToCsv(canonical, related), "csv");
  const exportJson = () => exportData(name, JSON.stringify(canonical, null, 2), "json");
  const exportMarkdown = () => exportData(name, databaseToMarkdown(canonical, docToMarkdown, related), "md");
  const triggerImportCsv = () => file.current?.click();
  const triggerImportJson = () => setJsonImportOpen(true);
  const triggerImportNotion = () => {
    runNotesAction("import-notion");
  };

  return (
    <header className="db-header">
      <div className="db-line db-heading">
        {(!embedded || note.icon) && <IconPicker icon={note.icon} onPick={setIcon} locked={readonly} size={embedded ? 20 : 32} />}
        <input
          id={`db-title-${uid}`}
          name="database_title"
          className="db-name"
          aria-label={dt("database")}
          value={name}
          placeholder={dt("untitled")}
          onChange={(e) => rename(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          readOnly={readonly}
        />
        {embedded && (
          <button
            type="button"
            title={dt("layout")}
            className="db-show-views"
            aria-expanded={showViews}
            onClick={() => toggleViews(!showViews)}
          >
            <LayoutIcon size={15} />
            <ChevronDown size={12} />
          </button>
        )}
        <span className="db-muted db-status" role="status">
          {status}
        </span>
        {(db.description || !readonly) && (
          <button
            type="button"
            className="db-description-toggle"
            title={dt("description")}
            aria-expanded={desc}
            onClick={() => setDesc(!desc)}
          >
            <ChevronDown className={desc ? "rotate-180" : ""} size={16} />
          </button>
        )}
        {db.locked && (
          <button type="button" title={dt("unlock")} disabled={!canWrite} onClick={lock}>
            <Lock size={16} />
          </button>
        )}
        <Pop
          label={dt("more")}
          align="end"
          body={(close) => (
            <>
              <div className="db-line">
                <button type="button" disabled={!undo} onClick={undo}>
                  <Undo2 size={15} />
                  {dt("undo")}
                </button>
                <button type="button" disabled={!redo} onClick={redo}>
                  <Redo2 size={15} />
                  {dt("redo")}
                </button>
              </div>
              {!readonly && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      triggerImportCsv();
                    }}
                  >
                    <FileSpreadsheet size={15} />
                    {dt("import")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      triggerImportJson();
                    }}
                  >
                    <FileJson size={15} />
                    {copy("importJson", "Import JSON")}
                  </button>
                </>
              )}
              {!embedded && (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    triggerImportNotion();
                  }}
                >
                  <FileArchive size={15} />
                  {t("notes.notion.import")}
                </button>
              )}
              <hr className="db-sep" />
              <button
                type="button"
                onClick={() => {
                  exportCsvView();
                  close();
                }}
              >
                <Download size={15} />
                {copy("exportCsvView", "Export CSV (current view)")}
              </button>
              <button
                type="button"
                onClick={() => {
                  exportCsvAll();
                  close();
                }}
              >
                <Download size={15} />
                {copy("exportCsvAll", "Export CSV (all rows)")}
              </button>
              <button
                type="button"
                onClick={() => {
                  exportJson();
                  close();
                }}
              >
                <FileJson size={15} />
                {dt("exportJson")}
              </button>
              <button
                type="button"
                onClick={() => {
                  exportMarkdown();
                  close();
                }}
              >
                <FileText size={15} />
                {copy("exportMarkdown", "Export Markdown")}
              </button>
              {canWrite && (
                <>
                  <hr className="db-sep" />
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      lock();
                    }}
                  >
                    {db.locked ? <Unlock size={15} /> : <Lock size={15} />}
                    {dt(db.locked ? "unlock" : "lock")}
                  </button>
                </>
              )}
              <details>
                <summary>
                  <Archive size={15} />
                  {dt("archived")} · {db.rows.filter((r) => r.archived).length}
                </summary>
                {db.rows
                  .filter((r) => r.archived)
                  .map((r) => (
                    <button
                      type="button"
                      className="db-action"
                      key={r.id}
                      onClick={() => {
                        close();
                        open(r.id);
                      }}
                    >
                      <ListRestart size={16} />
                      {label(r, title)}
                    </button>
                  ))}
              </details>
            </>
          )}
        >
          <Ellipsis size={19} />
        </Pop>
        <input
          ref={file}
          id={`db-csv-${uid}`}
          name="database_csv_import"
          aria-label={dt("import")}
          hidden
          type="file"
          accept=".csv,text/csv"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            try {
              const text = await f.text();
              setCsv({ ...previewCsv(db, text), text });
            } catch (err) {
              message(err);
            }
          }}
        />
      </div>

      {recovery ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span className="db-danger">
            {dt("unavailable")} · {t("notes.save.error")}
          </span>
          {recovery.map(({ label: lbl, onClick, disabled, destructive }) => (
            <button
              key={lbl}
              type="button"
              className={destructive ? "db-danger" : undefined}
              style={{ whiteSpace: "normal" }}
              disabled={disabled}
              onClick={onClick}
            >
              {lbl}
            </button>
          ))}
        </div>
      ) : (
        error && (
          <div className="db-line db-danger" role="alert">
            {error}
            <button type="button" onClick={retry}>
              {dt("retry")}
            </button>
            <button
              type="button"
              onClick={() => {
                if (window.confirm(dt("reloadWarning"))) reload();
              }}
            >
              {dt("reload")}
            </button>
          </div>
        )
      )}

      {desc && (
        <textarea
          id={`db-desc-${uid}`}
          name="database_description"
          aria-label={dt("description")}
          className="db-description"
          rows={1}
          value={db.description}
          readOnly={readonly}
          placeholder={dt("description")}
          onChange={(e) => update((d) => ({ ...d, description: e.target.value }))}
        />
      )}

      <div className="db-toolbar">
        {/* Narrow-pane (<=620px container) single-pill active-view switcher */}
        <div className="db-tabs-compact">
          <Popover
            open={compactOpen}
            onOpenChange={(next) => {
              setCompactOpen(next);
              if (!next) setCompactAdding(false);
            }}
          >
            <PopoverTrigger asChild>
              <button type="button" className="db-tab-pill" aria-label={view.name || dt(view.layout)}>
                <LayoutIcon size={15} />
                <span className="truncate">{view.name || dt(view.layout)}</span>
                <ChevronDown size={13} />
              </button>
            </PopoverTrigger>
            <ToolPopover
              align="start"
              collisionPadding={10}
              sideOffset={7}
              className="db-ui db-pop"
              onKeyDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col gap-1">
                {!compactAdding ? (
                  <>
                    {db.views.map((v) => {
                      const Icon = layouts[v.layout];
                      const active = v.id === view.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          className="db-action justify-between"
                          aria-selected={active}
                          onClick={() => {
                            transformViews((d) => ({ ...d, activeViewId: v.id }));
                            setCompactOpen(false);
                          }}
                        >
                          <Icon size={15} />
                          <span className="db-grow truncate">{v.name || dt(v.layout)}</span>
                          {active && <Check size={14} />}
                        </button>
                      );
                    })}
                    {!readonly && (
                      <>
                        <hr className="db-sep" />
                        <button type="button" className="db-action" onClick={() => setCompactAdding(true)}>
                          <Plus size={15} />
                          {dt("addView")}
                        </button>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div className="db-line justify-between pb-1">
                      <span className="db-label">{dt("addView")}</span>
                      <button type="button" title={dt("cancel")} onClick={() => setCompactAdding(false)}>
                        <X size={14} />
                      </button>
                    </div>
                    <LayoutPickerGrid
                      embedded={embedded}
                      onPick={(layout) => {
                        choose(layout);
                        setCompactAdding(false);
                        setCompactOpen(false);
                      }}
                    />
                  </>
                )}
              </div>
            </ToolPopover>
          </Popover>
        </div>

        {/* Full view tabs bar with drag-to-reorder + 3x3 Add View picker */}
        <div className="db-tabs" role="tablist" hidden={embedded && !showViews}>
          {db.views.map((v, i) => {
            const Icon = layouts[v.layout];
            const active = v.id === view.id;
            const canDrag = !readonly && db.views.length > 1;
            return (
              <div
                className="db-tab"
                data-active={active}
                key={v.id}
                draggable={canDrag}
                onDragStart={(e) => {
                  if (!canDrag) return;
                  e.dataTransfer.setData("application/x-db-view", v.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                onDragOver={(e) => {
                  if (canDrag && e.dataTransfer.types.includes("application/x-db-view")) e.preventDefault();
                }}
                onDrop={(e) => {
                  if (!canDrag) return;
                  const fromId = e.dataTransfer.getData("application/x-db-view");
                  if (!fromId || fromId === v.id) return;
                  e.preventDefault();
                  const from = db.views.findIndex((x) => x.id === fromId);
                  if (from >= 0 && from !== i) {
                    transformViews((d) => ({ ...d, views: moved(d.views, from, i) }));
                  }
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    transformViews((d) => ({ ...d, activeViewId: v.id }));
                    toggleViews(false);
                  }}
                >
                  <Icon size={15} />
                  {v.name || dt(v.layout)}
                </button>
                {active && !readonly && (
                  <Pop
                    label={dt("edit") + " " + (v.name || dt(v.layout))}
                    body={(close) => (
                      <div className="flex flex-col gap-2">
                        <input
                          id={`db-view-name-${uid}-${v.id}`}
                          name="database_view_name"
                          aria-label={dt("name")}
                          defaultValue={v.name}
                          onBlur={(e) => {
                            if (e.target.value.trim() && e.target.value.trim() !== v.name) {
                              setView({ name: e.target.value.trim() });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                        />
                        <div className="db-label">{dt("layout")}</div>
                        <LayoutPickerGrid
                          active={v.layout}
                          embedded={embedded}
                          onPick={(layout) => {
                            switchCurrentLayout(layout);
                            close();
                          }}
                        />
                        <hr className="db-sep" />
                        <button
                          type="button"
                          className="db-action"
                          onClick={() => {
                            duplicateCurrentView();
                            close();
                          }}
                        >
                          <Copy size={15} />
                          {dt("duplicate")}
                        </button>
                        <button
                          type="button"
                          className="db-action db-danger"
                          disabled={db.views.length === 1}
                          onClick={() => {
                            deleteCurrentView();
                            close();
                          }}
                        >
                          <Trash2 size={15} />
                          {dt("deleteView")}
                        </button>
                      </div>
                    )}
                  >
                    <ChevronDown size={13} />
                  </Pop>
                )}
              </div>
            );
          })}
          {!readonly && (
            <Pop
              label={dt("addView")}
              body={(close) => (
                <div className="flex flex-col gap-2">
                  <div className="db-label">{dt("addView")}</div>
                  <LayoutPickerGrid
                    embedded={embedded}
                    onPick={(layout) => {
                      choose(layout);
                      close();
                    }}
                  />
                </div>
              )}
            >
              <Plus size={16} />
            </Pop>
          )}
        </div>

        {/* Streamlined Right Toolbar: Filter, Sort, Automations, Search, (Full Page), Settings, New|v */}
        <div className="db-line db-tools">
          <Tools filterOpen={filterOpen} setFilterOpen={setFilterOpen} />
          <button
            type="button"
            title={dt("search")}
            aria-label={dt("search")}
            data-active={!!search}
            aria-pressed={searching}
            onClick={() => {
              searchOn(!searching);
              setSearch("");
            }}
          >
            <Search size={16} />
          </button>
          {embedded && (
            <button
              type="button"
              title={dt("openDatabase")}
              aria-label={dt("openDatabase")}
              onClick={() => navigate("/notes?id=" + encodeURIComponent(note.id))}
            >
              <Maximize2 size={16} />
            </button>
          )}
          <Settings
            embedded={embedded}
            canWrite={canWrite}
            onLock={lock}
            onDuplicateView={duplicateCurrentView}
            onDeleteView={deleteCurrentView}
            onChooseLayout={switchCurrentLayout}
            onImportCsv={triggerImportCsv}
            onImportJson={triggerImportJson}
            onImportNotion={triggerImportNotion}
            onExportCsvView={exportCsvView}
            onExportCsvAll={exportCsvAll}
            onExportJson={exportJson}
            onExportMarkdown={exportMarkdown}
          />
          {!readonly && newRows}
        </div>
      </div>

      {searching && (
        <div className="db-line db-search">
          <Search size={15} />
          <input
            id={`db-search-${uid}`}
            name="database_search"
            aria-label={dt("search")}
            autoFocus
            className="db-grow"
            placeholder={dt("search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                searchOn(false);
                setSearch("");
              }
            }}
          />
          <button
            type="button"
            title={dt("close")}
            onClick={() => {
              searchOn(false);
              setSearch("");
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {csv && <CsvImportDialog preview={csv} close={() => setCsv(undefined)} />}
      {jsonImportOpen && (
        <JsonImportDialog
          open
          onClose={() => setJsonImportOpen(false)}
          modeDefault="merge"
          onImport={onImportJson}
        />
      )}
    </header>
  );
}
