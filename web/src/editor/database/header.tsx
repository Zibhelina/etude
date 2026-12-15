import type { useDatabaseDraft } from "../database-events";
import { toast } from "sonner";
import { saveBlobFile } from "@/lib/local-url";
import { useState } from "react";
import {
  Maximize2,
  Archive,
  ChevronDown,
  Copy,
  Download,
  Ellipsis,
  ListRestart,
  Lock,
  Plus,
  Redo2,
  Search,
  Trash2,
  Undo2,
  Unlock,
  Upload,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { runNotesAction } from "@/lib/sidebar-slot";
import { t } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import {
  addView,
  databaseId,
  LAYOUTS,
  removeView,
  type DatabaseDoc,
  type DatabaseLayout,
  type PropertyType,
} from "../../../../src/core/database.ts";
import { databaseToCsv, importCsv, previewCsv } from "../../../../src/core/database-csv.ts";
import { Choice, dt, IconPicker, label, layouts, message, Pop, useDb } from "./shared";
import { Settings, Tools } from "./view-settings";

type Preview = ReturnType<typeof previewCsv> & { text: string };
function Csv({ preview, close }: { preview: Preview; close: () => void }) {
  const { db, update } = useDb();
  const [types, set] = useState(preview.types);
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className="db-dialog db-ui" aria-describedby={undefined}>
        <DialogTitle>
          {dt("import")} · {preview.rows.length}
        </DialogTitle>
        <div className="db-preview-scroll">
          <table>
            <thead>
              <tr>
                {preview.headers.map((name, i) => (
                  <th key={i}>
                    {name}
                    {db.properties.some((p) => p.name.toLowerCase() === name.toLowerCase()) || types[i] === "title" ? (
                      <small>{dt(types[i])}</small>
                    ) : (
                      <Choice
                        name={name}
                        options={["text", "select", "multi_select", "date", "number", "checkbox", "email", "url", "phone"]}
                        value={types[i]}
                        change={(value) => set(types.map((x, j) => (j === i ? (value as PropertyType) : x)))}
                      />
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.rows.slice(0, 8).map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="db-line db-end">
          <button onClick={close}>{dt("cancel")}</button>
          <button
            className="db-primary"
            onClick={() => {
              if (update((d) => importCsv(d, preview.text, types))) close();
            }}
          >
            {dt("import")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
function exportData(title: string, content: string, format = "csv") {
  const blob = new Blob([content], { type: format === "csv" ? "text/csv;charset=utf-8" : "application/json" });
  void saveBlobFile(blob, (title || dt("database")) + "." + format)
    .catch((e: Error) => toast.error(t("media.download.saveFailed", { error: e.message })));
}
type Props = {
  embedded: boolean;
  file: React.RefObject<HTMLInputElement | null>;
  initialCsv?: string;
  canWrite: boolean;
  newRows: React.ReactNode;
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
  const [desc, setDesc] = useState(!!db.description);
  const [searching, searchOn] = useState(false);
  const [showViews, toggleViews] = useState(false);
  const LayoutIcon = layouts[view.layout];
  const [csv, setCsv] = useState<Preview | undefined>(() => {
    if (initialCsv === undefined) return undefined;
    try {
      return { ...previewCsv(db, initialCsv), text: initialCsv };
    } catch (error) {
      queueMicrotask(() => message(error));
    }
  });
  const name = note.local?.pageTitle ?? note.title;
  const choose = (layout: DatabaseLayout) => {
    const base = db.views.find((v) => v.layout === layout);
    transformViews((d) => addView(d, { ...base, id: databaseId(), name: dt(layout), layout }));
  };
  return (
    <header className="db-header">
      <div className="db-line db-heading">
        {(!embedded || note.icon) && <IconPicker icon={note.icon} onPick={setIcon} locked={readonly} size={embedded ? 20 : 32} />}
        <input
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
        {embedded && <button title={dt("layout")} className="db-show-views" aria-expanded={showViews} onClick={() => toggleViews(!showViews)}>
          <LayoutIcon size={15} /><ChevronDown size={12} />
        </button>}
        <span className="db-muted db-status" role="status">
          {status}
        </span>
        {(db.description || !readonly) && (
          <button className="db-description-toggle" title={dt("description")} aria-expanded={desc} onClick={() => setDesc(!desc)}>
            <ChevronDown className={desc ? "rotate-180" : ""} size={16} />
          </button>
        )}
        {db.locked && (
          <button title={dt("unlock")} disabled={!canWrite} onClick={lock}>
            <Lock size={16} />
          </button>
        )}
        <Pop
          label={dt("more")}
          body={(close) => (
            <>
              <div className="db-line">
                <button disabled={!undo} onClick={undo}>
                  <Undo2 size={15} />
                  {dt("undo")}
                </button>
                <button disabled={!redo} onClick={redo}>
                  <Redo2 size={15} />
                  {dt("redo")}
                </button>
              </div>
              {!readonly && (
                <button
                  onClick={() => {
                    close();
                    file.current?.click();
                  }}
                >
                  <Upload size={15} />
                  {dt("import")}
                </button>
              )}
              {!embedded && (
                <button onClick={() => { close(); runNotesAction("import-notion"); }}>
                  <Upload size={15} />
                  {t("notes.notion.import")}
                </button>
              )}
              <button
                onClick={() => {
                  exportData(name, databaseToCsv(db, related));
                  close();
                }}
              >
                <Download size={15} />
                {dt("export")}
              </button>
              <button
                onClick={() => {
                  exportData(name, JSON.stringify(db, null, 2), "json");
                  close();
                }}
              >
                <Download size={15} />
                {dt("exportJson")}
              </button>
              {canWrite && (
                <button
                  onClick={() => {
                    close();
                    lock();
                  }}
                >
                  {db.locked ? <Unlock size={15} /> : <Lock size={15} />}
                  {dt(db.locked ? "unlock" : "lock")}
                </button>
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
            } catch (error) {
              message(error);
            }
          }}
        />
      </div>
      {recovery ? (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <span className="db-danger">{dt("unavailable")} · {t("notes.save.error")}</span>
          {recovery.map(({ label, onClick, disabled, destructive }) => (
            <button key={label} type="button" className={destructive ? "db-danger" : undefined} style={{ whiteSpace: "normal" }}
              disabled={disabled} onClick={onClick}>{label}</button>
          ))}
        </div>
      ) : error && (
        <div className="db-line db-danger" role="alert">
          {error}
          <button onClick={retry}>{dt("retry")}</button>
          <button
            onClick={() => {
              if (window.confirm(dt("reloadWarning"))) reload();
            }}
          >
            {dt("reload")}
          </button>
        </div>
      )}
      {desc && (
        <textarea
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
        <div className="db-tabs" role="tablist" hidden={embedded && !showViews}>
          {db.views.map((v) => {
            const Icon = layouts[v.layout],
              active = v.id === view.id;
            return (
              <div className="db-tab" data-active={active} key={v.id}>
                <button role="tab" aria-selected={active} onClick={() => { transformViews((d) => ({ ...d, activeViewId: v.id })); toggleViews(false); }}>
                  <Icon size={15} />
                  {v.name || dt(v.layout)}
                </button>
                {active && !readonly && (
                  <Pop
                    label={dt("edit") + " " + v.name}
                    body={(close) => (
                      <>
                        <input
                          aria-label={dt("name")}
                          defaultValue={v.name}
                          onBlur={(e) => {
                            if (e.target.value.trim()) setView({ name: e.target.value.trim() });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                        />
                        <label>
                          {dt("layout")}
                          <Choice
                            options={LAYOUTS}
                            name={dt("layout")}
                            value={v.layout}
                            change={(layout) => setView({ layout, group: undefined, subgroup: undefined })}
                          />
                        </label>
                        <button
                          onClick={() => {
                            transformViews((d) => addView(d, { ...v, id: databaseId(), name: v.name + " " + dt("copy") }));
                            close();
                          }}
                        >
                          <Copy size={15} />
                          {dt("duplicate")}
                        </button>
                        <button
                          className="db-danger"
                          disabled={db.views.length === 1}
                          onClick={() => {
                            transformViews((d) => removeView(d, v.id));
                            close();
                          }}
                        >
                          <Trash2 size={15} />
                          {dt("deleteView")}
                        </button>
                      </>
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
                <>
                  {LAYOUTS.map((layout) => {
                    const Icon = layouts[layout];
                    return (
                      <button
                        key={layout}
                        onClick={() => {
                          choose(layout);
                          close();
                        }}
                      >
                        <Icon size={16} />
                        {dt(layout)}
                      </button>
                    );
                  })}
                </>
              )}
            >
              <Plus size={16} />
            </Pop>
          )}
        </div>
        <div className="db-line db-tools">
          <Tools filterOpen={filterOpen} setFilterOpen={setFilterOpen} />
          <button
            title={dt("search")}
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
            <button title={dt("openDatabase")} onClick={() => navigate("/notes?id=" + encodeURIComponent(note.id))}>
              <Maximize2 size={16} />
            </button>
          )}
          <Settings />
          {!readonly && newRows}
        </div>
      </div>
      {searching && (
        <div className="db-line db-search">
          <Search size={15} />
          <input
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
      {csv && <Csv preview={csv} close={() => setCsv(undefined)} />}
    </header>
  );
}
