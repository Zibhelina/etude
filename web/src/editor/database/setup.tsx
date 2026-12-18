import "@/lib/database-locale";
import { t } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Check,
  Database,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  FlaskConical,
  GraduationCap,
  ListChecks,
  Plus,
  Table2,
  Upload,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { fsParent, fsAncestors } from "@/components/local-files";
import { api, isFsId, type Note, type NoteSummary } from "@/lib/api";
import {
  addProperty,
  addRow,
  addView,
  checkDatabase,
  emptyDatabase,
  STARTERS,
  type DatabaseDoc,
  type DatabaseLayout,
  type DatabaseStarter,
  type PropertyType,
} from "../../../../src/core/database.ts";
import { importCsv, type CsvPreview } from "../../../../src/core/database-csv.ts";
import type { DocNode } from "../../../../src/core/notes-md.ts";
import { runNotesAction } from "@/lib/sidebar-slot";
import { Choice, dt, MenuSelect, message, Pop, useDb } from "./shared";
import "./database.css";

function copy(key: string, fallback: string, params?: Record<string, string | number>): string {
  const full = "notes.database." + key;
  const out = t(full, params);
  return out === full ? fallback : out;
}

const CSV_IMPORT_TYPES: readonly PropertyType[] = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "date",
  "checkbox",
  "url",
  "email",
  "phone",
  "person",
  "verification",
];

function checkRichDoc(raw: unknown): DocNode {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Row body must be a valid rich document");
  const node = raw as Record<string, unknown>;
  if (node.type !== "doc") throw new Error("Row body must have type \"doc\"");
  if (node.content !== undefined && !Array.isArray(node.content)) throw new Error("Row body content must be an array");
  return raw as DocNode;
}

export type CsvImportPreview = CsvPreview & { text: string };

export function CsvImportDialog({ preview, close }: { preview: CsvImportPreview; close: () => void }) {
  const { db, update } = useDb();
  const [types, set] = useState<PropertyType[]>(preview.types);
  return (
    <Dialog open onOpenChange={(v) => !v && close()}>
      <DialogContent className="db-dialog db-ui" aria-describedby={undefined}>
        <DialogTitle>
          {dt("import")} · {preview.rows.length}
        </DialogTitle>
        {preview.warnings.length > 0 && (
          <div
            role="status"
            className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 py-2.5 text-[12.5px]"
          >
            <div className="db-line font-medium text-foreground">
              <AlertTriangle size={14} className="text-muted-foreground" />
              <span>{copy("importWarnings", "Import notes")} ({preview.warnings.length})</span>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {preview.warnings.map((w, i) => (
                <li key={`${i}-${w}`}>{w}</li>
              ))}
            </ul>
          </div>
        )}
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
                        options={CSV_IMPORT_TYPES}
                        value={types[i]}
                        change={(value) => set(types.map((x, j) => (j === i ? value : x)))}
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
        {preview.schemaLossNote && (
          <p className="db-muted text-[12px] leading-relaxed">
            {copy(
              "csvSchemaLossNote",
              "CSV does not preserve relations, formulas, or views. Use JSON export/import for lossless backups.",
            )}
          </p>
        )}
        <div className="db-line db-end">
          <button type="button" onClick={close}>{dt("cancel")}</button>
          <button
            type="button"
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

export interface JsonImportDialogProps {
  open: boolean;
  onClose: () => void;
  modeDefault?: "replace" | "merge";
  initialText?: string;
  allowMerge?: boolean;
  onImport: (doc: DatabaseDoc, mode: "replace" | "merge") => void | Promise<void>;
}

export function JsonImportDialog({
  open,
  onClose,
  modeDefault = "replace",
  initialText = "",
  allowMerge = true,
  onImport,
}: JsonImportDialogProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(initialText);
  const [fileName, setFileName] = useState<string>();
  const [mode, setMode] = useState<"replace" | "merge">(allowMerge ? modeDefault : "replace");
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string>();
  const [workspaceDbIds, setWorkspaceDbIds] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!open) return;
    setText(initialText);
    setFileName(undefined);
    setMode(allowMerge ? modeDefault : "replace");
    setSubmitError(undefined);
    setBusy(false);
  }, [open, initialText, modeDefault, allowMerge]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setWorkspaceDbIds(null);
    void api
      .databases()
      .then((list) => {
        if (active) setWorkspaceDbIds(new Set(list.filter((n) => !n.archived).map((n) => n.id)));
      })
      .catch(() => {
        // Ignore when offline/unavailable so we don't show false warnings.
      });
    return () => {
      active = false;
    };
  }, [open]);

  const parsed = useMemo<{ doc?: DatabaseDoc; error?: string }>(() => {
    const trimmed = text.trim();
    if (!trimmed) return {};
    try {
      const raw: unknown = JSON.parse(trimmed);
      return { doc: checkDatabase(raw, checkRichDoc) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [text]);

  const missingExternalRelations = useMemo(() => {
    if (!parsed.doc || !workspaceDbIds) return [];
    return parsed.doc.properties.filter(
      (p) => p.type === "relation" && !!p.databaseId && p.databaseId !== "self" && !workspaceDbIds.has(p.databaseId),
    );
  }, [parsed.doc, workspaceDbIds]);

  const readFile = async (file?: File) => {
    if (!file) return;
    setSubmitError(undefined);
    try {
      const content = await file.text();
      setFileName(file.name);
      setText(content);
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : String(e));
    }
  };

  const submit = async () => {
    if (!parsed.doc || busy) return;
    setBusy(true);
    setSubmitError(undefined);
    try {
      await onImport(parsed.doc, allowMerge ? mode : "replace");
      onClose();
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !busy) onClose(); }}>
      <DialogContent className="db-dialog db-ui" aria-describedby={undefined}>
        <DialogTitle>{copy("importJson", "Import JSON")}</DialogTitle>
        <input
          ref={inputRef}
          type="file"
          hidden
          accept=".json,application/json"
          onChange={(e) => {
            void readFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(false);
            void readFile(e.dataTransfer.files[0]);
          }}
          className={
            "flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-[12px] border border-dashed px-4 py-3 text-[13px] font-medium transition-colors " +
            (over ? "border-primary bg-primary/10 text-foreground" : "border-[var(--et-tile-border)] bg-[var(--et-input-bg)] text-muted-foreground hover:text-foreground")
          }
        >
          <Upload size={17} />
          <span>{fileName || copy("chooseJsonFile", "Drop a .json file here or choose a file")}</span>
        </button>
        <div className="flex flex-col gap-1.5">
          <div className="db-label">{copy("pasteJson", "Or paste database JSON")}</div>
          <textarea
            className="db-code min-h-[120px] resize-y"
            aria-label={copy("pasteJson", "Or paste database JSON")}
            placeholder={'{"type":"database","version":1,...}'}
            value={text}
            disabled={busy}
            onChange={(e) => {
              setText(e.target.value);
              setSubmitError(undefined);
            }}
          />
        </div>
        {parsed.doc && (
          <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 py-2.5 text-[12.5px] sm:grid-cols-4">
            <div>
              <div className="db-muted text-[11px]">{dt("properties")}</div>
              <div className="font-semibold">{parsed.doc.properties.length}</div>
            </div>
            <div>
              <div className="db-muted text-[11px]">{copy("views", "Views")}</div>
              <div className="font-semibold">{parsed.doc.views.length}</div>
            </div>
            <div>
              <div className="db-muted text-[11px]">{copy("rows", "Rows")}</div>
              <div className="font-semibold">{parsed.doc.rows.length}</div>
            </div>
            <div>
              <div className="db-muted text-[11px]">{dt("templates")}</div>
              <div className="font-semibold">{parsed.doc.templates.length}</div>
            </div>
          </div>
        )}
        {missingExternalRelations.length > 0 && (
          <div
            role="status"
            className="flex flex-col gap-1 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 py-2.5 text-[12.5px]"
          >
            <div className="db-line font-medium text-foreground">
              <AlertTriangle size={14} className="text-muted-foreground" />
              <span>
                {copy("importWarnings", "Import notes")} ({missingExternalRelations.length})
              </span>
            </div>
            <p className="m-0 text-muted-foreground leading-relaxed">
              {copy(
                "externalRelationMissingWarning",
                "External relation targets not found in this workspace will be imported as one-way links and may appear unavailable:",
              )}{" "}
              <span className="font-medium text-foreground">
                {missingExternalRelations.map((p) => p.name).join(", ")}
              </span>
            </p>
          </div>
        )}
        {allowMerge && (
          <div className="flex flex-col gap-1.5">
            <div className="db-label">{copy("importMode", "Import mode")}</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className="db-action justify-center rounded-[10px] border border-[var(--et-tile-border)] py-2"
                aria-pressed={mode === "replace"}
                disabled={busy}
                onClick={() => setMode("replace")}
              >
                {copy("replaceDatabase", "Replace database")}
              </button>
              <button
                type="button"
                className="db-action justify-center rounded-[10px] border border-[var(--et-tile-border)] py-2"
                aria-pressed={mode === "merge"}
                disabled={busy}
                onClick={() => setMode("merge")}
              >
                {copy("mergeRowsSchema", "Merge rows & schema")}
              </button>
            </div>
          </div>
        )}
        {(parsed.error || submitError) && (
          <p role="alert" className="db-danger text-[12.5px] break-words">
            {submitError || parsed.error}
          </p>
        )}
        <div className="db-line db-end">
          <button type="button" disabled={busy} onClick={onClose}>
            {dt("cancel")}
          </button>
          <button type="button" className="db-primary" disabled={busy || !parsed.doc} onClick={() => void submit()}>
            {copy("importJson", "Import JSON")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function starterDocument(starter: DatabaseStarter) {
  const doc = emptyDatabase(starter);
  for (const p of doc.properties) {
    p.name = dt(["title", "status", "type", "url", "date"].includes(p.id) ? p.id : "initial." + p.id);
    for (const option of p.options ?? []) option.name = dt(option.group ?? "initial." + option.id);
  }
  for (const v of doc.views) v.name = dt(v.layout);
  return doc;
}

const icons = { blank: Table2, tasks: ListChecks, study: GraduationCap, reading: BookOpen, habit: FlaskConical };

interface SetupProps {
  parentId?: string | null;
  pageId?: string;
  onMade: (n: Note) => void;
  onClose: () => void;
  onPick?: (n: NoteSummary) => void;
  startLinked?: boolean;
}

export function DatabaseSetup({ parentId, pageId, onMade, onClose, onPick, startLinked }: SetupProps) {
  const [list, setList] = useState<NoteSummary[]>([]);
  const [linked, setLinked] = useState(!!startLinked);
  const [starter, setStarter] = useState<DatabaseStarter>("blank");
  const [folder, setFolder] = useState<string | null | undefined>(parentId);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  useEffect(() => {
    void Promise.all([api.notes(), api.databases()])
      .then(([list, dbs]) => setList([...list.filter((n) => n.kind !== "database"), ...dbs]))
      .catch(message);
  }, []);
  const where = folder === undefined ? databaseParent(pageId) : folder;
  const [disk, setDisk] = useState<NoteSummary[]>([]);
  useEffect(() => {
    let live = true;
    const dirs = isFsId(where) ? [...fsAncestors(where), where] : [];
    void api
      .folderEntries(dirs)
      .then(({ roots, dirs: entries }) => {
        if (live) setDisk([...roots, ...dirs.flatMap((dir) => entries[dir] ?? [])].filter((n) => n.kind === "folder"));
      })
      .catch(() => {
        /* Folder access is optional in the browser. */
      });
    return () => {
      live = false;
    };
  }, [where]);
  const folders = [...list.filter((n) => n.kind === "folder" || n.id === where), ...disk];
  const choices = list.filter((n) => n.kind === "database" && !n.archived && n.title.toLowerCase().includes(search.toLowerCase()));
  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const n = await api.createNote({
        kind: "database",
        database: starterDocument(starter),
        title: name.trim() || dt("starter." + starter),
        parentId: where,
        unique: true,
      });
      window.dispatchEvent(new Event("etude:notes-changed"));
      onMade(n);
    } catch (e) {
      setBusy(false);
      message(e);
    }
  };
  return (
    <div className="db-ui db-setup" contentEditable={false}>
      {onPick && (
        <div className="db-tabs">
          <button type="button" aria-selected={!linked} onClick={() => setLinked(false)}>
            {t("notes.menu.newDatabase")}
          </button>
          <button type="button" aria-selected={linked} onClick={() => setLinked(true)}>
            {dt("linked")}
          </button>
        </div>
      )}
      {linked ? (
        <>
          <input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder={dt("searchDatabases")} />
          {choices.map((n) => (
            <button key={n.id} className="db-action" type="button" onClick={() => onPick?.(n)}>
              <Database size={16} />
              {n.title || dt("untitled")}
            </button>
          ))}
          {!choices.length && <span className="db-muted">{dt("noResults")}</span>}
        </>
      ) : (
        <>
          <input
            autoFocus
            aria-label={dt("name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void create();
              }
            }}
            placeholder={dt("starter." + starter)}
          />
          <label>
            {dt("saveIn")}
            <MenuSelect
              name={dt("saveIn")}
              value={where ?? ""}
              options={[
                { value: "", label: dt("notebook") },
                ...(where && !folders.some((n) => n.id === where) ? [{ value: where, label: dt("here") }] : []),
                ...folders.map((n) => ({
                  value: n.id,
                  label: (isFsId(n.id) ? "　".repeat(fsAncestors(n.id).length) : "") + (n.title || dt("untitled")),
                })),
              ]}
              change={(next) => setFolder(next || null)}
            />
          </label>
          <div className="db-options">
            {STARTERS.map((key) => {
              const Icon = icons[key];
              return (
                <button
                  className="db-action"
                  type="button"
                  key={key}
                  aria-pressed={starter === key}
                  onClick={() => setStarter(key)}
                >
                  <Icon size={17} />
                  <span className="db-grow">
                    {dt("starter." + key)}
                    <small>{dt("hint." + key)}</small>
                  </span>
                  {starter === key && <Check size={16} />}
                </button>
              );
            })}
          </div>
        </>
      )}
      <div className="db-line db-end">
        <button type="button" onClick={onClose}>
          {dt("cancel")}
        </button>
        {!linked && (
          <button type="button" disabled={busy} className="db-primary" onClick={() => void create()}>
            {dt("create")}
          </button>
        )}
      </div>
    </div>
  );
}

export function databaseParent(pageId?: string) {
  return isFsId(pageId) ? fsParent(pageId) : pageId ?? null;
}

export async function createFromPage(
  pageId?: string,
  starter: DatabaseStarter = "blank",
  layout: DatabaseLayout = "table",
  firstRow = false,
  name = "",
) {
  let doc = starterDocument(starter);
  if (doc.views.some((v) => v.id === layout)) {
    doc = { ...doc, activeViewId: layout };
  } else {
    doc = addView(doc, { id: layout, name: dt(layout), layout });
  }
  const n = await api.createNote({
    kind: "database",
    title: name.trim() || (starter === "blank" ? t("notes.menu.newDatabase") : dt("starter." + starter)),
    database: firstRow ? addRow(doc) : doc,
    parentId: databaseParent(pageId),
    unique: true,
  });
  window.dispatchEvent(new Event("etude:notes-changed"));
  return n;
}

export async function createDatabaseFromJson(pageId: string | undefined, doc: DatabaseDoc, name = "") {
  const n = await api.createNote({
    kind: "database",
    title: name.trim() || t("notes.menu.newDatabase"),
    database: doc,
    parentId: databaseParent(pageId),
    unique: true,
  });
  window.dispatchEvent(new Event("etude:notes-changed"));
  return n;
}

function LinkRelation({ close }: { close: () => void }) {
  const { db, note, choices, update } = useDb();
  const [query, search] = useState("");
  const items = choices.filter((n) => n.id !== note.id && n.title.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Pop
      label={dt("linkExisting")}
      classes="db-action"
      align="end"
      body={
        <>
          <div className="db-label">
            {dt("addProperty")} · {dt("relation")}
          </div>
          <input placeholder={dt("searchDatabases")} value={query} onChange={(e) => search(e.target.value)} />
          {items.map((n) => (
            <button
              className="db-action"
              key={n.id}
              onClick={() => {
                const base = n.title.trim() || dt("relation");
                let name = base;
                for (let i = 2; db.properties.some((p) => p.name.toLowerCase() === name.toLowerCase()); i++) name = base + " " + i;
                if (update((d) => addProperty(d, { name, type: "relation", databaseId: n.id }))) close();
              }}
            >
              <Database size={16} />
              {n.title || dt("untitled")}
            </button>
          ))}
          {!items.length && <span className="db-muted">{dt("noResults")}</span>}
        </>
      }
    >
      <ArrowUpRight size={17} />
      {dt("linkExisting")}
    </Pop>
  );
}

function StarterPreview({ starter }: { starter: Exclude<DatabaseStarter, "blank"> }) {
  const Icon = icons[starter];
  const doc = starterDocument(starter);
  const cols = doc.properties.slice(0, 3);
  const statusProp = doc.properties.find((p) => p.type === "status" || p.type === "select");
  const opts = (statusProp?.options ?? []).slice(0, 3);
  const tones = [
    { bg: "color-mix(in oklab,var(--foreground) 10%,transparent)", dot: "var(--muted-foreground)", fg: "var(--foreground)" },
    { bg: "color-mix(in oklab,var(--new) 18%,transparent)", dot: "var(--new)", fg: "var(--foreground)" },
    { bg: "color-mix(in oklab,var(--review) 18%,transparent)", dot: "var(--review)", fg: "var(--foreground)" },
  ];
  return (
    <div className="db-starter-preview" aria-hidden="true">
      <div className="db-starter-preview-head">
        <Icon size={14} />
        <span className="truncate">{dt("starter." + starter)}</span>
      </div>
      <div className="db-starter-preview-table">
        {cols.map((c) => (
          <span className="db-starter-preview-th" key={c.id}>
            {c.name}
          </span>
        ))}
        {[0, 1, 2].map((row) => (
          <div className="contents" key={row}>
            <span className="db-starter-preview-cell">
              <span className="db-starter-preview-bar" style={{ width: `${[82, 68, 76][row]}%` }} />
            </span>
            <span className="db-starter-preview-cell">
              {opts[row] ? (
                <span className="db-starter-preview-pill" style={{ background: tones[row].bg, color: tones[row].fg }}>
                  <i style={{ background: tones[row].dot }} />
                  {opts[row].name}
                </span>
              ) : (
                <span className="db-starter-preview-bar" style={{ width: "62%" }} />
              )}
            </span>
            <span className="db-starter-preview-cell">
              <span className="db-starter-preview-bar" style={{ width: `${[54, 70, 46][row]}%` }} />
            </span>
          </div>
        ))}
      </div>
      <div className="db-starter-preview-cap">{dt("hint." + starter)}</div>
    </div>
  );
}

export function Starter({
  choose,
  close,
  csv,
  json,
  link,
  busy,
}: {
  choose: (starter: DatabaseStarter) => void;
  close: () => void;
  csv: () => void;
  json?: () => void;
  link?: () => void;
  busy?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [hovered, setHovered] = useState<Exclude<DatabaseStarter, "blank"> | null>(null);
  const q = query.trim().toLowerCase();
  const templates = STARTERS.filter((key): key is Exclude<DatabaseStarter, "blank"> => key !== "blank").filter(
    (key) => !q || dt("starter." + key).toLowerCase().includes(q) || dt("hint." + key).toLowerCase().includes(q),
  );
  return (
    <aside className="db-starter" aria-label={t("notes.menu.newDatabase")}>
      <div className="db-line">
        <strong className="db-grow">{t("notes.menu.newDatabase")}</strong>
        <button type="button" title={dt("close")} onClick={close} disabled={busy}>
          <X size={16} />
        </button>
      </div>
      <input
        className="db-starter-search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={dt("starterSearch")}
        aria-label={dt("starterSearch")}
        disabled={busy}
      />
      {!q && (
        <>
          <button type="button" className="db-action" disabled={busy} onClick={() => choose("blank")}>
            <Plus size={17} />
            {dt("newEmpty")}
          </button>
          <button type="button" className="db-action" disabled={busy} onClick={csv}>
            <FileSpreadsheet size={17} />
            {dt("import")}
          </button>
          {json && (
            <button type="button" className="db-action" disabled={busy} onClick={json}>
              <FileJson size={17} />
              {copy("importJson", "Import JSON")}
            </button>
          )}
          <button
            type="button"
            className="db-action"
            disabled={busy}
            onClick={() => {
              if (runNotesAction("import-notion") && !link) close();
            }}
          >
            <FileArchive size={17} />
            {t("notes.notion.import")}
          </button>
        </>
      )}
      {!q && <hr className="db-sep" />}
      <div className="db-label">{dt("suggested")}</div>
      {templates.map((key) => {
        const Icon = icons[key];
        return (
          <div
            className="db-starter-item"
            key={key}
            onMouseEnter={() => setHovered(key)}
            onMouseLeave={() => setHovered((cur) => (cur === key ? null : cur))}
          >
            <button
              type="button"
              className="db-action"
              disabled={busy}
              onFocus={() => setHovered(key)}
              onBlur={() => setHovered((cur) => (cur === key ? null : cur))}
              onClick={() => choose(key)}
            >
              <Icon size={18} />
              <span>
                {dt("starter." + key)}
                <small>{dt("hint." + key)}</small>
              </span>
            </button>
            {hovered === key && <StarterPreview starter={key} />}
          </div>
        );
      })}
      {!templates.length && <span className="db-muted">{dt("noResults")}</span>}
      <hr className="db-sep" />
      {link ? (
        <button type="button" className="db-action" disabled={busy} onClick={link}>
          <ArrowUpRight size={17} />
          {dt("linkExisting")}
        </button>
      ) : (
        <LinkRelation close={close} />
      )}
    </aside>
  );
}

export function CreateDatabaseDialog(props: SetupProps) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogContent aria-describedby={undefined} className="db-dialog">
        <DialogTitle>{t("notes.menu.newDatabase")}</DialogTitle>
        <DatabaseSetup {...props} />
      </DialogContent>
    </Dialog>
  );
}
