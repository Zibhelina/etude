// Shared operations for HTTP and the CLI, with the same checks for collection notes and open folder files.
import type { Etude } from "./engine.ts";
import type { Note } from "./notes.ts";
import { docToMarkdown, type DocNode } from "./notes-md.ts";
import { EtudeError } from "./errors.ts";
import {
  addProperty, addRow, addTemplate, addView, editProperty, editRow, editTemplate, editView,
  checkDatabase, removeProperty, removeRow, removeTemplate, removeView, PROPERTY_TYPES, type DatabaseDoc,
} from "./database.ts";
import { databaseToCsv, databaseToMarkdown, importCsv } from "./database-csv.ts";
import { queryDatabase } from "./database-query.ts";
import { inverseChanges, movedDatabaseReferences, prepareDatabase } from "./database-relations.ts";

type DatabaseNote = Note & { database: DatabaseDoc };
type Input = Record<string, unknown>;
export const DB_PARTS = { rows: "row", properties: "prop", views: "view", templates: "template" } as const;
export type DatabaseAction = `${typeof DB_PARTS[keyof typeof DB_PARTS]}-${"add" | "edit" | "rm"}` | "import-csv" | "edit";

export class DatabaseStore {
  private readonly e: Etude;
  private readonly checkDoc: (doc: unknown) => DocNode;
  constructor(e: Etude, checkDoc: (doc: unknown) => DocNode) {
    this.e = e;
    this.checkDoc = checkDoc;
  }

  get(id: string): DatabaseNote {
    const n = id.startsWith("fs:") ? this.e.folders.get(id) : this.e.notes.get(id);
    if (n.kind !== "database" || !n.database) throw new EtudeError("this note is not a database");
    return { ...n, database: n.database };
  }

  /** Resolve only notes reachable through relations. Missing or disconnected databases are left unresolved. */
  private related(source: DatabaseNote): Record<string, DatabaseDoc> {
    const seen = new Set([source.id, "self"]);
    const docs = new Map([[source.id, source.database]]);
    for (const doc of docs.values()) {
      for (const p of doc.properties) {
        const id = p.databaseId;
        if (p.type !== "relation" || !id || seen.has(id)) continue;
        seen.add(id);
        try {
          const n = this.get(id);
          if (!n.archived && (!source.share || source.share.space === n.share?.space)) docs.set(id, n.database);
        } catch (e) {
          if (!(e instanceof EtudeError)) throw e;
        }
      }
    }
    return Object.fromEntries(docs);
  }

  query(id: string, input: Input = {}) {
    const source = this.get(id);
    const options = { ...input };
    if (typeof options.view === "string") {
      options.viewId = options.view;
      delete options.view;
    }
    return queryDatabase(source.database, { ...options, databases: this.related(source) });
  }

  export(id: string, format = "csv"): string {
    const source = this.get(id);
    if (format === "json") return JSON.stringify(source.database, null, 2);
    if (format === "md") return databaseToMarkdown(source.database, (doc) => docToMarkdown(doc), this.related(source));
    if (format === "csv") return databaseToCsv(source.database, this.related(source));
    throw new EtudeError("a database exports as csv, md or json");
  }

  change(id: string, action: DatabaseAction, input: Input = {}, key = "", dry = false): Note {
    const n = this.get(id);
    const d = n.database;
    const { templateId, base = n.updated, ...data } = input;
    if (templateId !== undefined && templateId !== null && typeof templateId !== "string") throw new EtudeError("expected a template id or null");
    if (base !== n.updated) throw new EtudeError("the database has changed since it was read", 409);
    if ((action === "row-add" || action === "row-edit") && data.title !== undefined) {
      if (data.props !== undefined && (!data.props || typeof data.props !== "object" || Array.isArray(data.props))) throw new EtudeError("expected a props object");
      data.props = { ...data.props, [d.properties.find((p) => p.type === "title")!.id]: data.title };
    }
    if (action === "prop-edit" && data.inverseId === null) data.inverseName = null;
    const change = (): DatabaseDoc => {
      switch (action) {
        case "row-add": return addRow(d, data, templateId);
        case "row-edit": return editRow(d, key, data);
        case "row-rm": return removeRow(d, key);
        case "prop-add": return addProperty(d, data);
        case "prop-edit": return editProperty(d, key, data);
        case "prop-rm": return removeProperty(d, key);
        case "view-add": return addView(d, data);
        case "view-edit": return editView(d, key, data);
        case "view-rm": return removeView(d, key);
        case "template-add": return addTemplate(d, data);
        case "template-edit": return editTemplate(d, key, data);
        case "template-rm": return removeTemplate(d, key);
        case "import-csv":
          if (typeof data.csv !== "string") throw new EtudeError("give the CSV as text");
          if (data.types !== undefined && (!Array.isArray(data.types) || !data.types.every((type) => PROPERTY_TYPES.includes(type)))) throw new EtudeError("expected a list of property types");
          return importCsv(d, data.csv, data.types);
        case "edit":
          for (const k of Object.keys(data)) if (!["description", "activeViewId", "locked"].includes(k)) throw new EtudeError(`unknown database setting "${k}"`);
          return { ...d, ...data };
        default: throw new EtudeError("unknown database operation");
      }
    };
    const database = change();
    if (dry) {
      const checked = checkDatabase(database, this.checkDoc);
      prepareDatabase(checked, d);
      this.mirror(id, d, checked, true);
      return { ...n, database: checked };
    }
    return id.startsWith("fs:") ? this.e.folders.writePage(id, { database }, { base }) : this.e.notes.update(id, { database, base });
  }

  /** Local ids include the path. Move references with a renamed file, including files inside a moved directory. */
  moved(from: string, to: string) {
    const notes = this.e.notes;
    this.e.db.tx(() => {
      const referring = this.e.db.all("SELECT DISTINCT from_id FROM note_links WHERE to_id = ? OR substr(to_id, 1, length(?)) = ?", from, from + "/", from + "/");
      for (const { from_id } of referring) {
        const n = notes.get(from_id);
        if (n.share || n.archived) continue;
        const patch = movedDatabaseReferences(n, from, to);
        if (patch) notes.update(n.id, patch, { relocating: true });
      }
    });
    this.e.folders.followDatabaseMove(from, to);
  }

  mirror(id: string, before: DatabaseDoc | null, after: DatabaseDoc, dry = false) {
    if (![...(before?.properties ?? []), ...after.properties].some((p) => p.inverseId)) return;
    const source = { ...this.get(id), database: after };
    const originals = new Map<string, DatabaseNote>();
    const changes = inverseChanges(id, source.title, before, after, (target) => {
      const n = target === id ? source : this.get(target);
      if (n.share?.space !== source.share?.space) throw new EtudeError("two-way relations must stay within the same shared space", 409);
      if (n.share?.readonly || n.database.locked) throw new EtudeError("the related database is read-only or locked", 409);
      originals.set(target, n);
      return n.database;
    });
    if (dry) {
      for (const database of changes.values()) checkDatabase(database, this.checkDoc);
      return;
    }
    // SQLite rolls back collection writes. Restore changed files too if a later write fails.
    const written = new Map<string, string>();
    try {
      this.e.db.tx(() => {
        for (const [target, database] of changes) {
          const base = originals.get(target)!.updated;
          if (target.startsWith("fs:")) {
            written.set(target, this.e.folders.writePage(target, { database }, { base, mirrored: true }).updated);
          } else this.e.notes.update(target, { database, base }, { mirrored: true });
        }
      });
    } catch (error) {
      for (const [target, base] of written) this.e.folders.writePage(target, { database: originals.get(target)!.database }, { base, mirrored: true });
      throw error;
    }
  }
}
