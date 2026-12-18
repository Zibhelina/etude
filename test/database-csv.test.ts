import assert from "node:assert/strict";
import { test } from "node:test";
import { databaseToCsv, databaseToMarkdown, importCsv, inferColumn, parseCsv, previewCsv, serializeCsv } from "../src/core/database-csv.ts";
import { addProperty, addRow, checkDatabase, editProperty, editView, emptyDatabase, verificationStatus, type DatabaseVerification } from "../src/core/database.ts";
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

test("empty relation, files, multi_select and person cells export as empty string (never []) and round-trip cleanly", () => {
  let schema = emptyDatabase();
  schema.people = [{ id: "u1", name: "Ada" }, { id: "u2", name: "Linus" }];
  schema = addProperty(schema, { id: "rel", name: "Links", type: "relation", databaseId: "self" });
  schema = addProperty(schema, { id: "files", name: "Files", type: "files" });
  schema = addProperty(schema, { id: "owner", name: "Owner", type: "person" });
  schema = addProperty(schema, { id: "ver", name: "Verification", type: "verification" });
  schema = addProperty(schema, { id: "btn", name: "Action", type: "button", buttonLabel: "Run", actions: [] });
  let db = addRow(schema, {
    props: {
      title: "Empty arrays",
      tags: [],
      rel: [],
      files: [],
      owner: [],
      ver: { state: "unverified" },
    },
  });
  db = addRow(db, {
    props: {
      title: "Populated",
      owner: ["u1", "u2"],
      ver: { state: "verified", verifiedBy: "u1", start: "2025-01-01T00:00:00.000Z", end: "2099-01-01T00:00:00.000Z" },
    },
  });
  db = addRow(db, {
    props: {
      title: "Past verification",
      ver: { state: "verified", verifiedBy: "u1", start: "2020-01-01T00:00:00.000Z", end: "2020-02-01T00:00:00.000Z" },
    },
  });
  const csv = databaseToCsv(db);
  const records = parseCsv(csv);
  assert.ok(!csv.includes("[]"), "CSV export must never contain literal [] for empty arrays");
  // Row 1: Title, Status, Tags, Date, Links, Files, Owner, Verification, Action
  assert.deepEqual(records[1], ["Empty arrays", "To do", "", "", "", "", "", "Unverified", ""]);
  assert.equal(records[2][6], "Ada, Linus");
  assert.equal(records[2][7], "Verified until 2099-01-01");
  assert.equal(records[3][7], "Expired 2020-02-01");

  // Re-import into same schema: person names resolve back to people IDs, verification expiry round-trips cleanly, empty cells stay null.
  const restored = importCsv(schema, csv);
  assert.deepEqual(checkDatabase(restored, checkDoc), restored);
  assert.equal(restored.rows[0].props.rel, null);
  assert.equal(restored.rows[0].props.files, null);
  assert.equal(restored.rows[0].props.tags, null);
  assert.equal(restored.rows[0].props.owner, null);
  assert.deepEqual(restored.rows[0].props.ver, { state: "unverified" });
  assert.deepEqual(restored.rows[1].props.owner, ["u1", "u2"]);
  const activeVer = restored.rows[1].props.ver as DatabaseVerification;
  assert.equal(activeVer.state, "verified");
  assert.equal(activeVer.end, "2099-01-01T23:59:59.999Z");
  assert.equal(verificationStatus(activeVer), "verified");
  const expiredVer = restored.rows[2].props.ver as DatabaseVerification;
  assert.equal(expiredVer.state, "verified");
  assert.equal(expiredVer.end, "2020-02-01T23:59:59.999Z");
  assert.equal(verificationStatus(expiredVer), "expired");
  assert.equal(inferColumn(["[]", "[]", "[]"]), "text");
  assert.equal(inferColumn(["[]", "[]", "[]"], "Priority"), "text");
});

test("CSV verification export and import preserve active expiry, expired dates, bare Expired, indefinite verified, and unverified", () => {
  const schema = addProperty(emptyDatabase(), { id: "ver", name: "Verification", type: "verification" });
  const futureEnd = new Date(Date.now() + 90 * 86_400_000).toISOString();
  const futureDay = futureEnd.slice(0, 10);
  const pastDay = "2024-03-15";

  let db = addRow(schema, {
    id: "r_active",
    props: { title: "Active 90d", ver: { state: "verified", start: "2024-01-01T00:00:00.000Z", end: futureEnd } },
  });
  db = addRow(db, {
    id: "r_expired",
    props: { title: "Expired dated", ver: { state: "verified", start: "2024-01-01T00:00:00.000Z", end: `${pastDay}T23:59:59.999Z` } },
  });
  db = addRow(db, {
    id: "r_indef",
    props: { title: "Indefinite", ver: { state: "verified", start: "2024-01-01T00:00:00.000Z", end: null } },
  });
  db = addRow(db, {
    id: "r_unver",
    props: { title: "Unverified", ver: { state: "unverified" } },
  });

  const csv = databaseToCsv(db);
  const records = parseCsv(csv);
  const verIdx = records[0].indexOf("Verification");
  assert.equal(records[1][verIdx], `Verified until ${futureDay}`);
  assert.equal(records[2][verIdx], `Expired ${pastDay}`);
  assert.equal(records[3][verIdx], "Verified");
  assert.equal(records[4][verIdx], "Unverified");

  const reimported = importCsv(schema, csv);
  assert.deepEqual(checkDatabase(reimported, checkDoc), reimported);

  const reActive = reimported.rows[0].props.ver as DatabaseVerification;
  assert.equal(reActive.state, "verified");
  assert.equal(reActive.end, `${futureDay}T23:59:59.999Z`);
  assert.equal(verificationStatus(reActive), "verified");

  const reExpired = reimported.rows[1].props.ver as DatabaseVerification;
  assert.equal(reExpired.state, "verified");
  assert.equal(reExpired.start, `${pastDay}T00:00:00.000Z`);
  assert.equal(reExpired.end, `${pastDay}T23:59:59.999Z`);
  assert.equal(verificationStatus(reExpired), "expired");

  const reIndef = reimported.rows[2].props.ver as DatabaseVerification;
  assert.equal(reIndef.state, "verified");
  assert.equal(reIndef.end, null);
  assert.equal(verificationStatus(reIndef), "verified");

  const reUnver = reimported.rows[3].props.ver as DatabaseVerification;
  assert.deepEqual(reUnver, { state: "unverified" });
  assert.equal(verificationStatus(reUnver), "unverified");

  // Re-exporting produces the exact same CSV string losslessly.
  assert.equal(databaseToCsv(reimported), csv);

  // Bare "Expired", "Expired on YYYY-MM-DD", past "Verified until YYYY-MM-DD", "true", and blank cells all parse safely.
  const manualCsv = [
    "Title,Verification",
    "Bare expired,Expired",
    "Expired on date,Expired on 2023-11-20",
    "Past until,Verified until 2022-05-01",
    "True verified,true",
    "Blank cell,",
  ].join("\n");
  const manual = importCsv(schema, manualCsv);
  assert.deepEqual(checkDatabase(manual, checkDoc), manual);

  const bareExpired = manual.rows[0].props.ver as DatabaseVerification;
  assert.equal(bareExpired.state, "verified");
  assert.equal(bareExpired.start, bareExpired.end);
  assert.equal(verificationStatus(bareExpired), "expired");

  const expiredOn = manual.rows[1].props.ver as DatabaseVerification;
  assert.equal(expiredOn.end, "2023-11-20T23:59:59.999Z");
  assert.equal(verificationStatus(expiredOn), "expired");

  const pastUntil = manual.rows[2].props.ver as DatabaseVerification;
  assert.equal(pastUntil.start, "2022-05-01T23:59:59.999Z");
  assert.equal(pastUntil.end, "2022-05-01T23:59:59.999Z");
  assert.equal(verificationStatus(pastUntil), "expired");

  const trueVer = manual.rows[3].props.ver as DatabaseVerification;
  assert.equal(trueVer.state, "verified");
  assert.equal(trueVer.end, null);
  assert.equal(verificationStatus(trueVer), "verified");

  assert.equal(manual.rows[4].props.ver, null);
  assert.equal(verificationStatus(manual.rows[4].props.ver), "unverified");
});

test("CSV inference detects percents, currencies, phones, human dates, JSON arrays, header hints on 1-2 rows, and preview warns on schema loss", () => {
  assert.equal(inferColumn(["50%", "100%"]), "number");
  assert.equal(inferColumn(["$10", "$25.50"]), "number");
  assert.equal(inferColumn(["€25", "€40"]), "number");
  assert.equal(inferColumn(["R$100", "R$ 250"]), "number");
  assert.equal(inferColumn(["+1 (555) 010-0010", "+1 (555) 010-0020"]), "phone");
  assert.equal(inferColumn(["Aug 30, 2025", "2025-08-30"]), "date");
  assert.equal(inferColumn(['["A","B"]', '["C"]']), "multi_select");
  assert.equal(inferColumn(["High"], "Priority"), "select");
  assert.equal(inferColumn(["In progress"], "Status"), "status");
  assert.equal(inferColumn(["Research"], "Category"), "select");
  assert.equal(inferColumn(["Draft"], "Stage"), "select");
  assert.equal(inferColumn(["Alex Rivera"], "Assignee"), "person");
  assert.equal(inferColumn(["Sam Lee"], "Owner"), "person");
  // Arbitrary 1-2 row free-text notes must NOT become select!
  assert.equal(inferColumn(["Quick thought"], "Notes"), "text");
  assert.equal(inferColumn(["First note", "Second note"], "Summary"), "text");
  assert.equal(inferColumn(["Draft alpha", "Draft beta"], "Remark"), "text");

  const smallCsv = [
    "Task,Priority,Assignee,Budget,Completion,When,Topics,Notes",
    'Alpha,High,Alex,$120,50%,"Aug 30, 2025","[""Core"",""API""]",Initial note',
    'Beta,Low,Sam,$80,100%,2025-09-01,"[""UI""]",Follow up note',
  ].join("\n");
  const db = emptyDatabase();
  const preview = previewCsv(db, smallCsv);
  assert.equal(preview.schemaLossNote, true);
  assert.ok(preview.warnings.length > 0);
  assert.deepEqual(preview.types, ["title", "select", "person", "number", "number", "date", "multi_select", "text"]);
  const imported = importCsv(db, smallCsv);
  assert.deepEqual(checkDatabase(imported, checkDoc), imported);
  const byName = (name: string) => imported.properties.find((p) => p.name === name)!;
  assert.equal(byName("Budget").format, "currency");
  assert.equal(byName("Budget").currency, "USD");
  assert.equal(byName("Completion").format, "percent");
  assert.equal(imported.rows[0].props[byName("Budget").id], 120);
  assert.equal(imported.rows[0].props[byName("Completion").id], 50);
  assert.deepEqual(imported.rows[0].props[byName("When").id], { start: "2025-08-30" });
  assert.deepEqual(imported.rows[0].props[byName("Assignee").id], ["Alex"]);
});

test("current-view CSV export respects view filter, sort, hidden columns and propertyOrder", () => {
  let db = emptyDatabase("tasks");
  db = addRow(db, { id: "r1", props: { title: "Gamma", priority: "low", estimate: 1 } });
  db = addRow(db, { id: "r2", props: { title: "Alpha", priority: "high", estimate: 8 } });
  db = addRow(db, { id: "r3", props: { title: "Beta", priority: "high", estimate: 3 } });
  db = editView(db, "table", {
    filter: { propertyId: "priority", operator: "is", value: "high" },
    sorts: [{ propertyId: "estimate", direction: "asc" }],
    hidden: ["status", "due", "progress", "done", "notes"],
    propertyOrder: ["estimate", "title", "priority"],
  });
  const viewCsv = parseCsv(databaseToCsv(db, undefined, { viewId: "table" }));
  assert.deepEqual(viewCsv, [
    ["Estimate", "Title", "Priority"],
    ["3", "Beta", "High"],
    ["8", "Alpha", "High"],
  ]);
  // Default export still returns all active rows and all schema columns in schema order.
  const fullCsv = parseCsv(databaseToCsv(db));
  assert.equal(fullCsv.length, 4);
  assert.equal(fullCsv[0].length, db.properties.length);
});
