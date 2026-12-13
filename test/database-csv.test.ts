import assert from "node:assert/strict";
import { test } from "node:test";
import { databaseToCsv, databaseToMarkdown, importCsv, inferColumn, parseCsv, previewCsv, serializeCsv } from "../src/core/database-csv.ts";
import { addProperty, addRow, checkDatabase, editProperty, editView, emptyDatabase } from "../src/core/database.ts";
import { checkDoc } from "../src/core/notes.ts";
import { docToMarkdown, markdownToDoc } from "../src/core/notes-md.ts";

test("RFC 4180 handles escaped quotes, Unicode, UTF-8 BOM, line endings and trailing empty columns", () => {
  const csv = '\uFEFFTask,Notes,Value\r\n"Build, test","a ""quote""\r\nand a line",\r\n終わり, café ,0';
  const rows = [["Task", "Notes", "Value"], ["Build, test", 'a "quote"\r\nand a line', ""], ["終わり", " café ", "0"]];
  assert.deepEqual(parseCsv(csv), rows);
  assert.equal(serializeCsv(rows), csv.slice(1) + "\r\n");
  assert.deepEqual(parseCsv("a,b,\nc,d,\re,f,"), [["a", "b", ""], ["c", "d", ""], ["e", "f", ""]]);
  assert.deepEqual(parseCsv("a\n\n"), [["a"], [""]]);
  assert.deepEqual(parseCsv("\uFEFF"), []);
  assert.deepEqual(parseCsv(""), []);
  const varied = [["\uFEFFinner", "plain", ""], ["", "line\nfeed", 'a"b'], [" ", "\r", '""']];
  assert.deepEqual(parseCsv(serializeCsv(varied)), varied);
});

test("invalid CSV diagnoses record and column, fails atomically, and never silently truncates a row", () => {
  assert.throws(() => parseCsv('a,b\n1,"open'), /record 2, column 2.*closing/);
  assert.throws(() => parseCsv('a,"a"b'), /after closing/);
  assert.throws(() => parseCsv('a,b"c'), /unquoted/);
  const db = emptyDatabase("tasks");
  const before = structuredClone(db);
  assert.throws(() => importCsv(db, ""), /header/);
  assert.throws(() => importCsv(db, "title,Title\na,b"), /unique/);
  assert.throws(() => importCsv(db, "title,note\na,b,c"), /record 2.*3 fields/);
  assert.throws(() => importCsv(db, "title,estimate\na,no"), /record 2, estimate.*number/);
  assert.throws(() => importCsv(db, "title,done\na,maybe"), /record 2, done/);
  assert.deepEqual(db, before);
});

test("preview infers column types, honors known names and protects padded identifiers and large integers", () => {
  const csv = [
    "Task,Cost,Published,Release,URL,Contact,Category,Detail",
    "Build,1.25,true,2028-01-01,https://example.invalid,a@example.invalid,Work,First pass",
    "Polish,-5e-2,false,2028-02-29,https://example.invalid,b@example.invalid,Work,Second pass",
    "Launch,0,yes,2028-03-01,https://example.invalid,c@example.invalid,Release,Finish",
  ].join("\n");
  const db = emptyDatabase();
  const preview = previewCsv(db, csv);
  assert.deepEqual(preview.types, ["title", "number", "checkbox", "date", "url", "email", "select", "text"]);
  assert.equal(preview.rows.length, 3);
  assert.equal(inferColumn(["0007", "0008"]), "text");
  assert.equal(inferColumn(["99999999999999999"]), "text");
  assert.equal(inferColumn(["2027-02-29"]), "text");
  assert.deepEqual(previewCsv(db, "Cost,Name\n10,Part").types, ["number", "title"]);
  const imported = importCsv(db, csv);
  assert.deepEqual(checkDatabase(imported, checkDoc), imported);
  assert.equal(imported.properties[0].name, "Task");
  const column = (name: string) => imported.properties.find((p) => p.name === name)!;
  assert.equal(imported.rows[1].props[column("Cost").id], -0.05);
  assert.equal(imported.rows[1].props[column("Published").id], false);
  assert.deepEqual(imported.rows[1].props[column("Release").id], { start: "2028-02-29" });
  assert.equal(column("Category").options?.length, 2);
  preview.types[6] = "text";
  assert.equal(importCsv(db, csv, preview.types).properties.find((p) => p.name === "Category")?.type, "text");
});

test("CSV preserves typed cells, choices with commas, date ranges, media and relation IDs on re-import", () => {
  let schema = editProperty(emptyDatabase(), "tags", { options: [
    { name: "Red, blue", id: "red", color: "red" }, { name: "Gold", id: "gold", color: "gold" },
  ] });
  schema = addProperty(schema, { id: "file", name: "File", type: "files" });
  schema = addProperty(schema, { id: "link", name: "Link", type: "relation", databaseId: "other" });
  schema = addProperty(schema, { id: "cost", name: "Cost", type: "number", format: "currency", currency: "GBP" });
  schema = addProperty(schema, { id: "calc", name: "Double", type: "formula", formula: 'prop("Cost") * 2' });
  const source = addRow(schema, { props: {
    title: 'First, "draft"\npage', tags: ["red", "gold"], status: "doing", cost: 1024.5, link: ["p1"],
    date: { start: "2028-01-31T23:00Z", end: "2028-02-02T01:00Z", includeTime: true }, file: ["files/" + "a".repeat(64) + ".jpg"],
  } });
  const csv = databaseToCsv(source);
  assert.equal(parseCsv(csv)[1].at(-1), "2049");
  assert.equal(parseCsv(csv)[1][3], "2028-01-31T23:00Z → 2028-02-02T01:00Z");
  const restored = importCsv(schema, csv);
  assert.deepEqual(restored.rows[0].props, source.rows[0].props);
  assert.equal(databaseToCsv(restored), csv);
});

test("exports ignore the active view filter, omit archived rows and include Markdown bodies with page links", () => {
  let db = addRow(emptyDatabase(), { props: { title: "A | B", date: { start: "2028-02-01", end: "2028-02-03" } }, doc: markdownToDoc("Follow [[Source]]") });
  db = addRow(db, { props: { title: "Old" }, archived: true });
  db = editView(db, "table", { filter: { propertyId: "title", operator: "is", value: "Other" } });
  const csv = databaseToCsv(db);
  assert.deepEqual(parseCsv(csv).slice(1), [["A | B", "To do", "", "2028-02-01 → 2028-02-03"]]);
  assert.deepEqual(importCsv(emptyDatabase(), csv).rows[0].props.date, db.rows[0].props.date);
  const md = databaseToMarkdown(db, (doc) => docToMarkdown(doc));
  assert.ok(md.includes("A \\| B"));
  assert.ok(md.includes("Follow [[Source]]"));
  assert.ok(!md.includes("Old"));
});
