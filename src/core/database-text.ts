import type { DatabaseDoc, DatabaseProperty, DatabaseRow } from "./database-types.ts";
import type { DocNode } from "./notes-md.ts";

export function uniqueLabel(p: DatabaseProperty, row: DatabaseRow): string {
  return (p.prefix ? p.prefix.replace(/-$/, "") + "-" : "") + row.uniqueId;
}

/** Include searchable labels, not opaque option keys, alongside each page's plain text. */
export function databaseText(db: DatabaseDoc, docText: (doc: DocNode) => string): string {
  const lines = [db.description, ...db.properties.map((p) => p.name)];
  const labels = new Map(db.properties.map((p) => [p.id, new Map(p.options?.map((o) => [o.id, o.name]))]));
  const people = new Map((db.people ?? []).map((person) => [person.id, person.name]));
  const personLabel = (id: string | undefined) => id ? people.get(id) ?? id : "";
  for (const row of db.rows) {
    const values: string[] = [];
    for (const p of db.properties) {
      const v = row.props[p.id];
      if (p.type === "unique_id") values.push(uniqueLabel(p, row));
      else if (p.type === "created_time") values.push(row.created);
      else if (p.type === "last_edited_time") values.push(row.updated);
      else if (p.type === "created_by") { if (row.createdBy) values.push(personLabel(row.createdBy)); }
      else if (p.type === "last_edited_by") { if (row.updatedBy) values.push(personLabel(row.updatedBy)); }
      else if (p.type === "button" || v == null || p.type === "relation" || p.type === "files") continue;
      else if (p.type === "person") {
        for (const id of Array.isArray(v) ? v : [String(v)]) values.push(personLabel(id));
      } else if (p.type === "verification" && typeof v === "object" && !Array.isArray(v) && "state" in v) {
        values.push(v.state);
        if (v.verifiedBy) values.push(personLabel(v.verifiedBy));
      } else if (p.options) {
        for (const id of Array.isArray(v) ? v : [v]) values.push(labels.get(p.id)?.get(String(id)) ?? "");
      } else if (typeof v === "object" && !Array.isArray(v)) {
        if ("state" in v) values.push(v.state);
        else values.push(v.start, v.end ?? "");
      } else values.push(String(v));
    }
    lines.push(values.filter(Boolean).join(" "), docText(row.doc));
  }
  return lines.filter(Boolean).join("\n");
}

/** Share the child nodes so resolving a new backlink updates the row's original page. */
export function databaseDocs(db: DatabaseDoc): DocNode {
  const content = db.rows.flatMap((r) => r.doc.content ?? []);
  for (const p of db.properties) {
    if (p.type === "relation" && p.databaseId && p.databaseId !== "self") content.push({ type: "noteLink", attrs: { id: p.databaseId } });
  }
  return { type: "doc", content };
}
