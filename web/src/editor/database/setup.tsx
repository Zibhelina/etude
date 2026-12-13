import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { ArrowUpRight, FileArchive, FileSpreadsheet, Plus, X, BookOpen, Check, Database, FlaskConical, GraduationCap, ListChecks, Table2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { fsParent, fsAncestors } from "@/components/local-files";
import { api, isFsId, type Note, type NoteSummary } from "@/lib/api";
import { addProperty, addRow, emptyDatabase, STARTERS, type DatabaseLayout, type DatabaseStarter } from "../../../../src/core/database.ts";
import { runNotesAction } from "@/lib/sidebar-slot";
import { dt, MenuSelect, message, Pop, useDb } from "./shared";
import "./database.css";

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
function databaseParent(pageId?: string) {
  return isFsId(pageId) ? fsParent(pageId) : pageId ?? null;
}

export async function createFromPage(pageId?: string, starter: DatabaseStarter = "blank", layout: DatabaseLayout = "table", firstRow = false, name = "") {
  const doc = starterDocument(starter);
  doc.activeViewId = layout;
  const n = await api.createNote({
    kind: "database", title: name.trim() || (starter === "blank" ? t("notes.menu.newDatabase") : dt("starter." + starter)),
    database: firstRow ? addRow(doc) : doc, parentId: databaseParent(pageId), unique: true,
  });
  window.dispatchEvent(new Event("etude:notes-changed"));
  return n;
}

function LinkRelation({ close }: { close: () => void }) {
  const { db, note, choices, update } = useDb();
  const [query, search] = useState("");
  const items = choices.filter(n => n.id !== note.id && n.title.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Pop label={dt("linkExisting")} classes="db-action" align="end" body={
      <>
        <div className="db-label">{dt("addProperty")} · {dt("relation")}</div>
        <input placeholder={dt("searchDatabases")} value={query} onChange={e => search(e.target.value)} />
        {items.map(n => <button className="db-action" key={n.id} onClick={() => {
          const base = n.title.trim() || dt("relation");
          let name = base;
          for (let i = 2; db.properties.some(p => p.name.toLowerCase() === name.toLowerCase()); i++) name = base + " " + i;
          if (update(d => addProperty(d, { name, type: "relation", databaseId: n.id }))) close();
        }}><Database size={16} />{n.title || dt("untitled")}</button>)}
        {!items.length && <span className="db-muted">{dt("noResults")}</span>}
      </>
    }>
      <ArrowUpRight size={17} />{dt("linkExisting")}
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
          <span className="db-starter-preview-th" key={c.id}>{c.name}</span>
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

export function Starter({ choose, close, csv, link, busy }: {
  choose: (starter: DatabaseStarter) => void;
  close: () => void;
  csv: () => void;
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
        <button title={dt("close")} onClick={close} disabled={busy}><X size={16} /></button>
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
          <button className="db-action" disabled={busy} onClick={() => choose("blank")}><Plus size={17} />{dt("newEmpty")}</button>
          <button className="db-action" disabled={busy} onClick={csv}><FileSpreadsheet size={17} />{dt("import")}</button>
          <button className="db-action" disabled={busy} onClick={() => { if (runNotesAction("import-notion") && !link) close(); }}>
            <FileArchive size={17} />{t("notes.notion.import")}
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
              className="db-action"
              disabled={busy}
              onFocus={() => setHovered(key)}
              onBlur={() => setHovered((cur) => (cur === key ? null : cur))}
              onClick={() => choose(key)}
            >
              <Icon size={18} />
              <span>{dt("starter." + key)}<small>{dt("hint." + key)}</small></span>
            </button>
            {hovered === key && <StarterPreview starter={key} />}
          </div>
        );
      })}
      {!templates.length && <span className="db-muted">{dt("noResults")}</span>}
      <hr className="db-sep" />
      {link ? <button className="db-action" disabled={busy} onClick={link}><ArrowUpRight size={17} />{dt("linkExisting")}</button> : <LinkRelation close={close} />}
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
