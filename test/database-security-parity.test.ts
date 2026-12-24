import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { checkDoc } from "../src/core/notes.ts";
import { markdownToDoc } from "../src/core/notes-md.ts";
import {
  addProperty, addRow, checkDatabase, editRow, emptyDatabase, isSafeOpenTarget,
  type DatabaseDoc,
} from "../src/core/database.ts";
import { evaluateFormula, isFormulaRichText } from "../src/core/database-formula.ts";
import { databaseToCsv } from "../src/core/database-csv.ts";
import { inverseChanges, prepareDatabase } from "../src/core/database-relations.ts";
import {
  buildSubitemTree, deleteRowsWithSubitems, dependencyEdges, duplicateRowWithSubitems,
  enableDependencies, enableSubitems, executeSteps, linkDependency, runAutomations,
  setRowParent, shiftDependentDates, subitemDescendants, verifyRow,
} from "../src/core/database-structure.ts";
import { databaseTasks } from "../src/core/agenda.ts";
import { agentRefusal, DATABASE_READS, DATABASE_WRITES, mcpRefusal } from "../src/core/agent-guard.ts";
import { parseInvocation } from "../src/cli/run.ts";
import "../src/cli/commands/note.ts";

const cli = join(import.meta.dirname, "../src/cli/main.ts");

async function openTemp(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "etude-db-sec-")));
  const dbPath = join(dir, "etude.db");
  const home = join(dir, "home");
  mkdirSync(home, { recursive: true });
  const etude = await Etude.open(dbPath, { home });
  t.after(() => {
    etude.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { dir, home, dbPath, etude };
}

function mcpSession(dbPath: string, home: string, messages: object[], flags: string[] = []) {
  const proc = spawnSync(process.execPath, [cli, "mcp", "--db", dbPath, ...flags], {
    input: messages.map((m, id) => JSON.stringify({ jsonrpc: "2.0", id, ...m })).join("\n") + "\n",
    env: { ...process.env, ETUDE_HOME: home, ETUDE_DB: dbPath },
    cwd: home,
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(proc.status, 0, proc.stderr);
  return proc.stdout
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line).result);
}

// ---------------------------------------------------------------------------
// 1. Formula 2.0 XSS & Sanitization
// ---------------------------------------------------------------------------

/** The cell editor's source: its entry file and every part in `cell/`. */
function readCell(): string {
  const dir = join(import.meta.dirname, "../web/src/editor/database");
  return ["cell.tsx", ...readdirSync(join(dir, "cell")).sort().map((name) => join("cell", name))]
    .map((name) => readFileSync(join(dir, name), "utf8")).join("\n");
}

test("Formula 2.0 link() and style() block XSS schemes, control-char bypasses, protocol-relative URLs, and CSS/HTML injection", () => {
  const badUrls = [
    "javascript:alert(1)",
    "java\tscript:alert(1)",
    "java\nscript:alert(1)",
    "java\rscript:alert(1)",
    "DATA:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "blob:https://example.org/uuid",
    "//evil.example",
  ];
  for (const url of badUrls) {
    const res = evaluateFormula(`link("click", ${JSON.stringify(url)})`);
    assert.equal(res.ok, false, `link() must reject malicious URL: ${JSON.stringify(url)}, got ${JSON.stringify(res)}`);
  }

  for (const safeUrl of ["https://example.org/docs", "http://example.org", "mailto:team@example.org", "/notes?id=abc"]) {
    const res = evaluateFormula(`link("Safe", ${JSON.stringify(safeUrl)})`);
    assert.equal(res.ok, true, `link() should allow ${safeUrl}: ${JSON.stringify(res)}`);
    assert.ok(isFormulaRichText(res.value));
    assert.equal(res.value.segments[0].href, safeUrl);
  }

  for (const badStyle of ["<script>", "red;background:url(javascript:alert(1))", "expression(alert(1))", "onclick=alert(1)"]) {
    const res = evaluateFormula(`style("hello", ${JSON.stringify(badStyle)})`);
    assert.equal(res.ok, false, `style() must reject untrusted token: ${badStyle}`);
  }

  const htmlPayload = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  const styled = evaluateFormula(`style(${JSON.stringify(htmlPayload)}, "b", "red")`);
  assert.equal(styled.ok, true);
  assert.ok(isFormulaRichText(styled.value));
  assert.equal(styled.value.segments[0].text, htmlPayload);
  assert.equal(styled.value.segments[0].bold, true);
  assert.equal(styled.value.segments[0].color, "red");

  // UI defense-in-depth: cell.tsx must never use dangerouslySetInnerHTML and must block unsafe URL schemes.
  const cellSource = readCell();
  assert.doesNotMatch(cellSource, /dangerouslySetInnerHTML|innerHTML/);

  // Verify prop("Url") scheme handling in cell.tsx rejects dangerous schemes.
  const urlBlockMatch = cellSource.match(/const trimmed = text\.trim\(\);[\s\S]*?if \(safeUrl\)/);
  assert.ok(urlBlockMatch, "URL scheme check should exist in cell.tsx");
  const evalUrlSafe = new Function(
    "text",
    urlBlockMatch[0].replace(/if \(safeUrl\)$/, "return safeUrl;"),
  ) as (text: string) => string | null;
  assert.equal(evalUrlSafe("javascript:alert(1)"), null);
  assert.equal(evalUrlSafe("DATA:text/html,<script>"), null);
  assert.equal(evalUrlSafe("vbscript:msgbox(1)"), null);
  assert.equal(evalUrlSafe("file:///etc/passwd"), null);
  assert.equal(evalUrlSafe("https://example.org"), "https://example.org");
  assert.equal(evalUrlSafe("example.org"), "https://example.org");
});

test("Formula 2.0 link() and cell.tsx isSafeFormulaHref reject backslash protocol-relative URL (/\\evil.example)", () => {
  const res = evaluateFormula('link("click", "/\\\\evil.example")');
  assert.equal(res.ok, false, `link() must reject backslash protocol-relative URL, got ${JSON.stringify(res)}`);

  const cellSource = readCell();
  const hrefMatch = cellSource.match(/export function isSafeFormulaHref[\s\S]*?\n\}/);
  assert.ok(hrefMatch, "isSafeFormulaHref should exist in cell.tsx");
  const isSafeFormulaHref = new Function(
    "href",
    hrefMatch[0]
      .replace(/^export function isSafeFormulaHref\(href: unknown\): href is string \{/, "")
      .replace(/\}$/, ""),
  ) as (href: unknown) => boolean;
  assert.equal(isSafeFormulaHref("/\\evil.example"), false, "isSafeFormulaHref must reject /\\evil.example");
});

// ---------------------------------------------------------------------------
// 2. Formula 2.0 Prototype Escape
// ---------------------------------------------------------------------------

test("Formula 2.0 rejects prototype property access, Object.prototype methods, and forbidden lexical bindings", () => {
  const rowRef = { __rowRef: true as const, id: "p1", title: "Alpha", props: { Title: "Alpha" } };
  const lookup = (name: string) => {
    if (name === "Points") return 42;
    if (name === "Rel") return [rowRef];
    return undefined;
  };

  const attacks = [
    'prop("Points").valueOf()',
    'prop("Points").toString()',
    'prop("Points").constructor()',
    'prop("Points").__proto__',
    'prop("Points").prototype',
    'prop("Points").hasOwnProperty("x")',
    "let(__proto__, 1, 1)",
    "let(constructor, 1, 1)",
    "let(prototype, 1, 1)",
    "let(toString, 1, 1)",
    "lets(a, 1, __proto__, 2, a)",
    "lets(a, 1, constructor, 2, a)",
    'prop("Rel").map(current.constructor)',
    'prop("Rel").map(current.constructor())',
    'prop("Rel").map(current.__proto__)',
    'prop("Rel").map(current.valueOf())',
    'prop("Rel").map(current.toString())',
    'prop("Rel").map(current.prop("__proto__"))',
    'prop("Rel").map(current.prop("constructor"))',
    'prop("Rel").map(current.prop("toString"))',
    'prop("Rel").first().valueOf()',
  ];

  for (const expr of attacks) {
    const res = evaluateFormula(expr, lookup);
    assert.equal(res.ok, false, `Prototype attack must fail: ${expr}, got ${JSON.stringify(res)}`);
  }
});

// ---------------------------------------------------------------------------
// 3. Formula 2.0 ReDoS Resistance
// ---------------------------------------------------------------------------

test("Formula 2.0 regex compiler rejects baseline catastrophic ReDoS patterns in < 100ms total", () => {
  const baselinePatterns = [
    "(a+)+$",
    "(a|aa)+$",
    ".*.*.*.*z",
    "(a+){2,10}",
    "(a)\\1",
    "a{1,99999}",
  ];
  const sample = "a".repeat(40) + "!";
  const t0 = performance.now();
  for (const pattern of baselinePatterns) {
    const res = evaluateFormula(`test(${JSON.stringify(sample)}, ${JSON.stringify(pattern)})`);
    assert.equal(res.ok, false, `ReDoS pattern must be rejected: ${pattern}`);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 100, `Baseline ReDoS rejections took ${elapsed.toFixed(2)}ms (must be < 100ms)`);
});

test("Formula 2.0 regex compiler rejects character-class/shorthand alternation and non-dot polynomial ReDoS bypasses in < 100ms", () => {
  const bypassPatterns = [
    "([a-z]|a)+$",
    "(\\w|a)+$",
    "(\\w|[a-z])+$",
    "[^z]*[^z]*[^z]*[^z]*z",
    "a*a*a*a*b",
  ];
  const sample = "aaaaaaaaaa!"; // kept short so a regression failure never hangs CI
  const t0 = performance.now();
  for (const pattern of bypassPatterns) {
    const res = evaluateFormula(`test(${JSON.stringify(sample)}, ${JSON.stringify(pattern)})`);
    assert.equal(res.ok, false, `Adversarial ReDoS bypass pattern must be rejected by compileSafeRegex: ${pattern}`);
  }
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 100, `Adversarial ReDoS rejections took ${elapsed.toFixed(2)}ms (must be < 100ms)`);
});

test("Formula 2.0 regex compiler rejects nested alternation groups, lookarounds, and 3-quantifier polynomial ReDoS in < 20ms", () => {
  const patterns = [
    "((a|aa))+$",
    "(?:(a|aa))+$",
    "(([a-z]|a))+$",
    "a*(?=a)a*(?=a)a*$",
    "^[^z]*a[^z]*a[^z]*$",
    "(?!a)b",
    "(?<=a)b",
    "(?<!a)b",
  ];
  const sample = "a".repeat(30) + "!";
  for (const pattern of patterns) {
    const t0 = performance.now();
    const res = evaluateFormula(`test(${JSON.stringify(sample)}, ${JSON.stringify(pattern)})`);
    const elapsed = performance.now() - t0;
    assert.equal(res.ok, false, `ReDoS / lookaround pattern must be rejected: ${pattern}`);
    assert.ok(elapsed < 20, `Rejection for ${pattern} took ${elapsed.toFixed(2)}ms (must be < 20ms)`);
  }
});

// ---------------------------------------------------------------------------
// 4. Sub-items & Dependencies Cycles
// ---------------------------------------------------------------------------

test("Sub-items and Dependencies block self/2/3-cycles and corrupted cyclic scenes terminate safely", () => {
  let db = enableSubitems(emptyDatabase("tasks"));
  db = enableDependencies(db, { shiftMode: "shift_overlapping" });
  db = addRow(db, { id: "r1", props: { title: "One", due: { start: "2026-06-01", end: "2026-06-03" } } });
  db = addRow(db, { id: "r2", props: { title: "Two", due: { start: "2026-06-04", end: "2026-06-06" } } });
  db = addRow(db, { id: "r3", props: { title: "Three", due: { start: "2026-06-07", end: "2026-06-09" } } });

  // Sub-items cycle guards
  assert.throws(() => setRowParent(db, "r1", "r1"), /sub-item of itself|descendants/i);
  const sub2 = setRowParent(db, "r2", "r1");
  assert.throws(() => setRowParent(sub2, "r1", "r2"), /sub-item of itself|descendants/i);
  const sub3 = setRowParent(sub2, "r3", "r2");
  assert.throws(() => setRowParent(sub3, "r1", "r3"), /sub-item of itself|descendants/i);

  // Dependencies cycle guards
  assert.throws(() => linkDependency(db, "r1", "r1"), /circular dependency/i);
  const dep2 = linkDependency(db, "r1", "r2");
  assert.throws(() => linkDependency(dep2, "r2", "r1"), /circular dependency/i);
  const dep3 = linkDependency(dep2, "r2", "r3");
  assert.throws(() => linkDependency(dep3, "r3", "r1"), /circular dependency/i);

  // Corrupted cyclic scene injected directly: must terminate fast without hang/crash
  const { parentPropertyId, childPropertyId } = db.subitems!;
  const { blockingPropertyId, blockedByPropertyId } = db.dependencies!;
  const corrupted: DatabaseDoc = structuredClone(db);
  corrupted.rows[0].props[parentPropertyId] = ["r3"];
  corrupted.rows[0].props[childPropertyId] = ["r2"];
  corrupted.rows[1].props[parentPropertyId] = ["r1"];
  corrupted.rows[1].props[childPropertyId] = ["r3"];
  corrupted.rows[2].props[parentPropertyId] = ["r2"];
  corrupted.rows[2].props[childPropertyId] = ["r1"];
  corrupted.rows[0].props[blockingPropertyId] = ["r1", "r2"];
  corrupted.rows[1].props[blockingPropertyId] = ["r3"];
  corrupted.rows[2].props[blockingPropertyId] = ["r1"];
  corrupted.rows[0].props[blockedByPropertyId] = ["r1", "r3"];
  corrupted.rows[1].props[blockedByPropertyId] = ["r1"];
  corrupted.rows[2].props[blockedByPropertyId] = ["r2"];

  const t0 = performance.now();
  for (const mode of ["nested", "flattened", "hidden", "disabled"] as const) {
    const nodes = buildSubitemTree(corrupted, corrupted.rows, mode, new Set(["r1", "r2", "r3"]));
    assert.ok(nodes.length <= corrupted.rows.length);
    if (mode === "nested") assert.equal(nodes.length, 3, "nested mode must surface cyclic stragglers once");
  }
  const desc = subitemDescendants(corrupted, ["r1"]);
  assert.deepEqual([...desc].sort(), ["r2", "r3"]);
  const duplicated = duplicateRowWithSubitems(corrupted, "r1");
  assert.equal(duplicated.rows.length, 6);
  const deleted = deleteRowsWithSubitems(corrupted, ["r1"]);
  assert.equal(deleted.rows.length, 0);

  for (const shiftMode of ["shift_overlapping", "shift_maintain_gap"] as const) {
    for (const avoidWeekends of [false, true]) {
      const candidate: DatabaseDoc = {
        ...structuredClone(corrupted),
        dependencies: { ...corrupted.dependencies!, shiftMode, avoidWeekends },
      };
      const shifted = shiftDependentDates(
        candidate,
        "r1",
        { start: "2026-06-01", end: "2026-06-03" },
        { start: "2026-06-10", end: "2026-06-12" },
        "due",
      );
      assert.equal(shifted.rows.length, 3);
    }
  }
  const edges = dependencyEdges(corrupted, corrupted.rows, "due");
  assert.ok(edges.every((e) => e.fromRowId !== e.toRowId));
  assert.ok(performance.now() - t0 < 100, "corrupted cyclic traversal must complete in < 100ms");
});

// ---------------------------------------------------------------------------
// 5. Automations Loop Guard & Isolation
// ---------------------------------------------------------------------------

test("Automations enforce store loop guard, locked DB halt, per-rule error isolation, and Button -> Automation trigger", async (t) => {
  const { etude } = await openTemp(t);
  let db = emptyDatabase("tasks");
  db = addProperty(db, {
    id: "btn",
    name: "Complete",
    type: "button",
    actions: [{ type: "edit_row", props: { status: "done" } }],
  });
  db = addRow(db, { id: "r1", props: { title: "Ship release", status: "todo", priority: "low", notes: "" } });
  db.automations = [
    {
      id: "autoA",
      name: "On status done -> high priority",
      enabled: true,
      triggers: [{ type: "property_edited", propertyId: "status", operator: "is", value: "done" }],
      actions: [{ type: "edit_row", props: { priority: "high" } }],
    },
    {
      id: "autoB",
      name: "On priority edited -> MUST NOT chain",
      enabled: true,
      triggers: [{ type: "property_edited", propertyId: "priority" }],
      actions: [{ type: "edit_row", props: { notes: "CHAINED" } }],
    },
  ];

  const beforeRow = db.rows[0];
  const edited = editRow(db, "r1", { props: { status: "done" } });

  // Depth guard: depth >= 1 never runs automations
  const deepRes = runAutomations(edited, { type: "property_edited", rowId: "r1", changedProps: ["status"], beforeRow }, { depth: 1 });
  assert.deepEqual(deepRes.ranIds, []);

  // Locked DB halts automations
  const lockedRes = runAutomations({ ...edited, locked: true }, { type: "property_edited", rowId: "r1", changedProps: ["status"], beforeRow }, { depth: 0 });
  assert.deepEqual(lockedRes.ranIds, []);

  // Store path: row-edit triggers A, does NOT chain B
  const noteEdit = etude.notes.create({ title: "OpsEdit", kind: "database", database: db });
  const afterEdit = etude.databases.change(noteEdit.id, "row-edit", { props: { status: "done" } }, "r1").database!;
  assert.equal(afterEdit.rows[0].props.priority, "high");
  assert.equal(afterEdit.rows[0].props.notes, "");

  // Store path: Button triggers Automation A, does NOT chain Automation B
  const noteBtn = etude.notes.create({ title: "OpsBtn", kind: "database", database: db });
  const btnRes = etude.databases.change(noteBtn.id, "button-run", { propId: "btn" }, "r1");
  const afterBtn = btnRes.note.database!;
  assert.equal(afterBtn.rows[0].props.status, "done");
  assert.equal(afterBtn.rows[0].props.priority, "high");
  assert.equal(afterBtn.rows[0].props.notes, "");

  // Runtime error in one automation pauses ONLY that automation, saves row, and runs healthy sibling
  let dbErr = emptyDatabase("tasks");
  dbErr = addRow(dbErr, { id: "r1", props: { title: "Audit", status: "todo", notes: "" } });
  dbErr.automations = [
    {
      id: "broken",
      name: "Broken rule",
      enabled: true,
      triggers: [{ type: "property_edited", propertyId: "status" }],
      actions: [{ type: "edit_row", props: { nonexistent_prop: "boom" } }],
    },
    {
      id: "healthy",
      name: "Healthy rule",
      enabled: true,
      triggers: [{ type: "property_edited", propertyId: "status" }],
      actions: [{ type: "edit_row", props: { notes: "ran-ok" } }],
    },
  ];
  const errNote = etude.notes.create({ title: "Isolation", kind: "database", database: dbErr });
  const saved = etude.databases.change(errNote.id, "row-edit", { props: { status: "doing" } }, "r1");
  const finalDb = saved.database!;
  assert.equal(finalDb.rows[0].props.status, "doing", "row save must succeed despite failing automation");
  assert.equal(finalDb.rows[0].props.notes, "ran-ok", "healthy sibling automation must still run");
  const broken = finalDb.automations!.find((a) => a.id === "broken")!;
  const healthy = finalDb.automations!.find((a) => a.id === "healthy")!;
  assert.equal(broken.enabled, false);
  assert.ok(broken.lastError && broken.lastError.length > 0);
  assert.equal(healthy.enabled, true);
  assert.equal(healthy.lastError, undefined);
});

test("runAutomations must NOT chain Automation A -> B when changedProps is omitted (UI button path in index.tsx:666)", () => {
  let db = emptyDatabase("tasks");
  db = addRow(db, { id: "r1", props: { title: "Ship release", status: "todo", priority: "low", notes: "" } });
  db.automations = [
    {
      id: "autoA",
      name: "On status done -> high priority",
      enabled: true,
      triggers: [{ type: "property_edited", propertyId: "status", operator: "is", value: "done" }],
      actions: [{ type: "edit_row", props: { priority: "high" } }],
    },
    {
      id: "autoB",
      name: "On priority edited -> MUST NOT chain",
      enabled: true,
      triggers: [{ type: "property_edited", propertyId: "priority" }],
      actions: [{ type: "edit_row", props: { notes: "CHAINED" } }],
    },
  ];
  const beforeRow = db.rows[0];
  const edited = editRow(db, "r1", { props: { status: "done" } });
  const res = runAutomations(edited, { type: "property_edited", rowId: "r1", beforeRow }, { depth: 0 });
  assert.deepEqual(res.ranIds, ["autoA"], "Automation B must NOT chain from Automation A's mutation");
  assert.equal(res.doc.rows[0].props.notes, "");
});

// ---------------------------------------------------------------------------
// 6. Button Safety (open_page, confirm abort, atomic multi-DB rollback)
// ---------------------------------------------------------------------------

test("Button safety: open_page rejects malicious schemes, confirm aborts mutations, multi-DB failure rolls back atomically", async (t) => {
  const { etude } = await openTemp(t);
  const badTargets = [
    "javascript:alert(1)",
    "java\tscript:alert(1)",
    "DATA:text/html,<script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "blob:https://example.org/1",
    "//evil.example",
    "fs:root/../secret.md",
  ];

  const base = addRow(emptyDatabase("tasks"), { id: "r1", props: { title: "Item", status: "todo" } });
  for (const target of badTargets) {
    assert.equal(isSafeOpenTarget(target), false, `isSafeOpenTarget must reject ${JSON.stringify(target)}`);
    const candidate = structuredClone(base);
    candidate.properties.push({
      id: "btn_bad",
      name: "Bad",
      type: "button",
      actions: [{ type: "open_page", target }],
    });
    assert.throws(
      () => checkDatabase(candidate, checkDoc),
      /unsafe|invalid/i,
      `checkDatabase must reject open_page target ${JSON.stringify(target)}`,
    );
    assert.throws(
      () => executeSteps(base, "r1", [{ type: "open_page", target }], { confirmed: true }),
      /unsafe|invalid/i,
      `executeSteps must reject open_page target ${JSON.stringify(target)}`,
    );
  }

  // Confirm step aborts ALL mutations (even those listed before confirm!) when confirmed: false
  const confirmSteps = [
    { type: "edit_row" as const, props: { status: "done" } },
    { type: "confirm" as const, title: "Proceed?", body: "Will mutate row" },
    { type: "notify" as const, message: "Done" },
  ];
  const unconfirmed = executeSteps(base, "r1", confirmSteps, { confirmed: false });
  assert.ok(unconfirmed.needsConfirmation);
  assert.equal(unconfirmed.needsConfirmation.title, "Proceed?");
  assert.equal(unconfirmed.doc.rows[0].props.status, "todo", "unconfirmed button must not mutate row");
  assert.deepEqual(unconfirmed.notifications, []);

  const confirmed = executeSteps(base, "r1", confirmSteps, { confirmed: true });
  assert.equal(confirmed.needsConfirmation, undefined);
  assert.equal(confirmed.doc.rows[0].props.status, "done");
  assert.deepEqual(confirmed.notifications, ["Done"]);

  // Atomic multi-DB rollback: DB A edits row + writes DB B + fails on locked DB C -> neither DB A nor DB B changes
  const noteB = etude.notes.create({ title: "DB B", kind: "database", database: emptyDatabase("tasks") });
  const noteC = etude.notes.create({
    title: "DB C",
    kind: "database",
    database: { ...emptyDatabase("tasks"), locked: true },
  });
  let docA = emptyDatabase("tasks");
  docA = addProperty(docA, {
    id: "multi",
    name: "Sync All",
    type: "button",
    actions: [
      { type: "edit_row", props: { status: "done" } },
      { type: "add_row", databaseId: noteB.id, props: { title: "Should rollback" } },
      { type: "add_row", databaseId: noteC.id, props: { title: "Fails on locked C" } },
    ],
  });
  docA = addRow(docA, { id: "r1", props: { title: "Source", status: "todo" } });
  const noteA = etude.notes.create({ title: "DB A", kind: "database", database: docA });

  assert.throws(
    () => etude.databases.change(noteA.id, "button-run", { propId: "multi", confirmed: true }, "r1"),
    /read-only|locked/i,
  );

  const freshA = etude.notes.get(noteA.id).database!;
  const freshB = etude.notes.get(noteB.id).database!;
  const freshC = etude.notes.get(noteC.id).database!;
  assert.equal(freshA.rows[0].props.status, "todo", "DB A must roll back on multi-DB button failure");
  assert.equal(freshB.rows.length, 0, "DB B must roll back on multi-DB button failure");
  assert.equal(freshC.rows.length, 0, "DB C must remain untouched");
});

test("Button open_page rejects backslash protocol-relative (/\\evil.example) and encoded fs traversal (fs:root/%2e%2e/secret.md)", () => {
  const bypassTargets = ["/\\evil.example", "fs:root/%2e%2e/secret.md"];
  const base = addRow(emptyDatabase("tasks"), { id: "r1", props: { title: "Item", status: "todo" } });
  for (const target of bypassTargets) {
    assert.equal(isSafeOpenTarget(target), false, `isSafeOpenTarget must reject ${JSON.stringify(target)}`);
    assert.throws(
      () => executeSteps(base, "r1", [{ type: "open_page", target }], { confirmed: true }),
      /unsafe|invalid/i,
      `executeSteps must reject ${JSON.stringify(target)}`,
    );
  }
});

// ---------------------------------------------------------------------------
// 7. AgentGuard & MCP Boundaries
// ---------------------------------------------------------------------------

test("AgentGuard and MCP block --json-file /etc/passwd, enforce --read-only across all DATABASE_WRITES, and require confirm on destructive actions", async (t) => {
  const { dir, home } = await openTemp(t);
  const attachDir = join(dir, "attachments");
  mkdirSync(attachDir, { recursive: true });
  const dbPath = join(dir, "mcp.db");
  const mcpEtude = await Etude.open(dbPath, { home });
  let doc = emptyDatabase("tasks");
  doc = addProperty(doc, { id: "extra", name: "Extra", type: "text" });
  doc = addRow(doc, { id: "r1", props: { title: "Row 1" } });
  doc.automations = [
    { id: "a1", name: "Auto 1", enabled: true, triggers: [{ type: "page_added" }], actions: [{ type: "notify", message: "Hi" }] },
  ];
  const dbNote = mcpEtude.notes.create({ title: "GuardDB", kind: "database", database: doc });
  mcpEtude.databases.change(dbNote.id, "prop-rm", {}, "extra");
  mcpEtude.close();

  // 7a. --json-file /etc/passwd rejected by BOTH agentRefusal and mcpRefusal
  const parsedEtc = parseInvocation(["note", "db", "import-json", "GuardDB", "--json-file", "/etc/passwd"]);
  assert.ok(parsedEtc);
  assert.ok(agentRefusal({ ...parsedEtc, attachmentDir: attachDir }), "agentRefusal must reject --json-file /etc/passwd");
  assert.ok(mcpRefusal(parsedEtc.cmd, parsedEtc.values, parsedEtc.named), "mcpRefusal must reject --json-file /etc/passwd");

  // Symlink inside attachmentDir pointing outside (both live and dangling) must be rejected on all OSes
  const outsideSecret = join(dir, "outside-secret.json");
  writeFileSync(outsideSecret, JSON.stringify({ secret: true }));
  const escapedLink = join(attachDir, "escape.json");
  symlinkSync(outsideSecret, escapedLink);
  const parsedEscaped = parseInvocation(["note", "db", "import-json", "GuardDB", "--json-file", escapedLink]);
  assert.ok(parsedEscaped);
  assert.ok(agentRefusal({ ...parsedEscaped, attachmentDir: attachDir }), "symlink escape out of attachmentDir must be rejected");

  const danglingLink = join(attachDir, "dangling-escape.json");
  symlinkSync(join(dir, "missing-outside.json"), danglingLink);
  const parsedDangling = parseInvocation(["note", "db", "import-json", "GuardDB", "--json-file", danglingLink]);
  assert.ok(parsedDangling);
  assert.ok(agentRefusal({ ...parsedDangling, attachmentDir: attachDir }), "dangling symlink out of attachmentDir must be rejected");

  // 7b. --read-only MCP blocks EVERY write verb in DATABASE_WRITES (and allows reads)
  const writeCalls = DATABASE_WRITES.map((action) => ({
    method: "tools/call",
    params: {
      name: "notes_database",
      arguments: {
        database: dbNote.id,
        action,
        id: action.startsWith("automation") ? "a1" : action.startsWith("prop") ? "extra" : action.startsWith("view") ? "board" : "r1",
        confirm: true,
        data:
          action === "import-csv"
            ? { csv: "Title\nX\n" }
            : action === "import-json"
              ? { database: emptyDatabase("tasks") }
              : action === "button-run"
                ? { propId: "btn" }
                : action === "prop-add"
                  ? { name: "NewCol", type: "text" }
                  : action === "view-add"
                    ? { name: "V", layout: "table" }
                    : action === "template-add"
                      ? { name: "T" }
                      : action === "automation-add"
                        ? { name: "A", triggers: [{ type: "page_added" }], actions: [{ type: "notify", message: "x" }] }
                        : {},
      },
    },
  }));
  const readCalls = DATABASE_READS.map((action) => ({
    method: "tools/call",
    params: {
      name: "notes_database",
      arguments: { database: dbNote.id, action, ...(action === "row-show" ? { id: "r1" } : {}) },
    },
  }));
  const roReplies = mcpSession(
    dbPath,
    home,
    [{ method: "initialize", params: { protocolVersion: "2025-06-18" } }, ...writeCalls, ...readCalls],
    ["--read-only"],
  );
  const writeResults = roReplies.slice(1, 1 + writeCalls.length);
  const readResults = roReplies.slice(1 + writeCalls.length);
  for (let i = 0; i < DATABASE_WRITES.length; i++) {
    assert.equal(writeResults[i].isError, true, `--read-only must block notes_database action="${DATABASE_WRITES[i]}"`);
    assert.match(writeResults[i].content[0].text, /read-only/i, `expected read-only refusal for ${DATABASE_WRITES[i]}, got ${writeResults[i].content[0].text}`);
  }
  for (let i = 0; i < DATABASE_READS.length; i++) {
    assert.equal(readResults[i].isError, false, `--read-only must still allow notes_database read action="${DATABASE_READS[i]}": ${readResults[i].content[0].text}`);
  }

  // 7c. prop-purge and automation-rm require confirm: true over MCP
  const confirmReplies = mcpSession(dbPath, home, [
    { method: "initialize", params: { protocolVersion: "2025-06-18" } },
    { method: "tools/call", params: { name: "notes_database", arguments: { database: dbNote.id, action: "prop-purge", id: "extra" } } },
    { method: "tools/call", params: { name: "notes_database", arguments: { database: dbNote.id, action: "automation-rm", id: "a1" } } },
    { method: "tools/call", params: { name: "notes_database", arguments: { database: dbNote.id, action: "prop-purge", id: "extra", confirm: true } } },
    { method: "tools/call", params: { name: "notes_database", arguments: { database: dbNote.id, action: "automation-rm", id: "a1", confirm: true } } },
  ]);
  assert.equal(confirmReplies[1].isError, true);
  assert.match(confirmReplies[1].content[0].text, /confirm: true/i);
  assert.equal(confirmReplies[2].isError, true);
  assert.match(confirmReplies[2].content[0].text, /confirm: true/i);
  assert.equal(confirmReplies[3].isError, false, confirmReplies[3].content[0].text);
  assert.equal(confirmReplies[4].isError, false, confirmReplies[4].content[0].text);
});

// ---------------------------------------------------------------------------
// 8. Data Safety Regression Locks
// ---------------------------------------------------------------------------

test("Two-way relation disconnect preserves target database property and existing links", async (t) => {
  const { etude } = await openTemp(t);
  let dbB = emptyDatabase();
  dbB = addRow(dbB, { id: "b1", props: { title: "Project B" } });
  const noteB = etude.notes.create({ title: "Projects", kind: "database", database: dbB });

  let dbA = emptyDatabase();
  dbA = addProperty(dbA, {
    id: "relA",
    name: "Project",
    type: "relation",
    databaseId: noteB.id,
    inverseId: "relB",
    inverseName: "Tasks",
  });
  dbA = addRow(dbA, { id: "a1", props: { title: "Task A", relA: ["b1"] } });
  const noteA = etude.notes.create({ title: "Tasks", kind: "database", database: dbA });

  const linkedB = etude.notes.get(noteB.id).database!;
  assert.deepEqual(linkedB.rows[0].props.relB, ["a1"]);

  // Disconnect two-way link on A (inverseId: null) -> B must retain relB AND its ["a1"] link!
  etude.databases.change(noteA.id, "prop-edit", { inverseId: null }, "relA");
  const afterB = etude.notes.get(noteB.id).database!;
  const propB = afterB.properties.find((p) => p.id === "relB");
  assert.ok(propB, "B's relation property must remain after two-way disconnect");
  assert.equal(propB.inverseId, undefined, "B's inverseId should be detached to one-way");
  assert.deepEqual(afterB.rows[0].props.relB, ["a1"], "B's existing links MUST be preserved on two-way disconnect");

  // Also verify direct inverseChanges unit invariant
  const changes = inverseChanges(
    noteA.id,
    "Tasks",
    { ...dbA, properties: dbA.properties },
    { ...dbA, properties: dbA.properties.filter((p) => p.id !== "relA") },
    () => linkedB,
  );
  const updatedB = changes.get(noteB.id)!;
  assert.deepEqual(updatedB.rows[0].props.relB, ["a1"]);
});

test("Empty arrays export as empty CSV cells, never literal '[]'", () => {
  let db = emptyDatabase();
  db = addProperty(db, { id: "files", name: "Files", type: "files" });
  db = addProperty(db, { id: "rel", name: "Related", type: "relation", databaseId: "self" });
  db = addProperty(db, { id: "who", name: "People", type: "person" });
  db = addRow(db, { id: "r1", props: { title: "Empty lists", tags: [], files: [], rel: [], who: [] } });
  const csv = databaseToCsv(db);
  assert.doesNotMatch(csv, /\[\]/, `CSV must never emit literal []: ${csv}`);
  const lines = csv.trim().split(/\r?\n/);
  assert.equal(lines.length, 2);
  assert.equal(lines[1], "Empty lists,To do,,,,,");
});

test("Lossless JSON replace and merge round-trip preserves full schema, views, automations, and row bodies", async (t) => {
  const { etude } = await openTemp(t);
  let src = emptyDatabase("tasks");
  src = enableSubitems(src);
  src = enableDependencies(src, { shiftMode: "shift_maintain_gap", avoidWeekends: true });
  src = addProperty(src, { id: "owner", name: "Owner", type: "person" });
  src = addProperty(src, { id: "ver", name: "Verification", type: "verification", verificationDefaultDays: 30 });
  src = addProperty(src, {
    id: "act",
    name: "Run",
    type: "button",
    buttonLabel: "Go",
    actions: [{ type: "notify", message: "Ping" }],
  });
  src.people = [{ id: "u1", name: "Ada", email: "ada@example.org", color: "teal" }];
  src.pageLayout = { pinned: ["status", "owner"], fullWidth: true, showPropertyIcons: true };
  src.automations = [
    { id: "auto1", name: "Auto", enabled: true, triggers: [{ type: "page_added" }], actions: [{ type: "notify", message: "Added" }] },
  ];
  src.views.push(
    { id: "v_chart", name: "Metrics", layout: "chart", chart: { type: "donut", xPropertyId: "status", yAggregation: "count_all" } },
    { id: "v_form", name: "Intake", layout: "form", form: { title: "Submit", questions: [{ id: "q1", propertyId: "title", required: true }] } },
    { id: "v_feed", name: "Updates", layout: "feed", feed: { excerptLines: 3, showComposer: true } },
  );
  src = addRow(src, {
    id: "r1",
    icon: "🧪",
    cover: "teal",
    doc: markdownToDoc("## Heading\n\nBody text with details."),
    props: { title: "Alpha", status: "doing", owner: ["u1"] },
  }, undefined, "u1");
  src = verifyRow(src, "r1", "ver", { state: "verified", verifiedBy: "u1", days: 30 });

  const sourceNote = etude.notes.create({ title: "Source", kind: "database", database: src });
  const exported = etude.databases.export(sourceNote.id, "json");

  // Replace round-trip
  const dstReplace = etude.notes.create({ title: "DestReplace", kind: "database", database: emptyDatabase() });
  const replaced = etude.databases.change(dstReplace.id, "import-json", { database: exported, mode: "replace" }).database!;
  assert.equal(replaced.rows.length, 1);
  assert.equal(replaced.rows[0].icon, "🧪");
  assert.equal(replaced.rows[0].cover, "teal");
  assert.match(JSON.stringify(replaced.rows[0].doc), /Body text with details/);
  assert.equal(replaced.people?.[0].name, "Ada");
  assert.equal(replaced.subitems?.enabled, true);
  assert.equal(replaced.dependencies?.shiftMode, "shift_maintain_gap");
  assert.equal(replaced.dependencies?.avoidWeekends, true);
  assert.equal(replaced.automations?.length, 1);
  assert.deepEqual(replaced.pageLayout?.pinned, ["status", "owner"]);
  assert.ok(replaced.views.some((v) => v.layout === "chart" && v.chart?.type === "donut"));
  assert.ok(replaced.views.some((v) => v.layout === "form" && v.form?.questions.length === 1));
  assert.ok(replaced.views.some((v) => v.layout === "feed" && v.feed?.excerptLines === 3));

  // Merge round-trip into a DB that already has a row
  const existing = addRow(emptyDatabase("tasks"), { id: "r1", props: { title: "Existing row" } });
  const dstMerge = etude.notes.create({ title: "DestMerge", kind: "database", database: existing });
  const merged = etude.databases.change(dstMerge.id, "import-json", { database: exported, mode: "merge" }).database!;
  assert.equal(merged.rows.length, 2, "merge must preserve existing rows and append incoming rows without ID collision");
  assert.equal(new Set(merged.rows.map((r) => r.id)).size, 2);
  assert.ok(merged.rows.some((r) => r.props.title === "Existing row"));
  assert.ok(merged.rows.some((r) => r.props.title === "Alpha"));
  assert.equal(merged.automations?.length, 1);
});

test("Local folder .etude database supports > 5 MB up to 16 MB and rejects > 16 MB", async (t) => {
  const { dir, etude } = await openTemp(t);
  const folderDir = join(dir, "vault");
  mkdirSync(folderDir, { recursive: true });
  const folder = etude.folders.open(folderDir, { name: "Vault" });
  let big = emptyDatabase();
  const payload = "x".repeat(60_000);
  for (let i = 0; i < 105; i++) {
    big = addRow(big, { id: "big" + i, props: { title: "Row " + i }, doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: payload }] }] } });
  }
  const created = etude.folders.create(`fs:${folder.id}`, { title: "BigDB", kind: "database", database: big });
  const loaded = etude.folders.get(created.id);
  assert.equal(loaded.kind, "database");
  assert.equal(loaded.local.locked, undefined);
  assert.equal(loaded.database?.rows.length, 105);
  assert.ok(loaded.local.size > 5 * 1024 * 1024, `expected > 5 MB file, got ${loaded.local.size}`);
  assert.ok(loaded.local.size < 16 * 1024 * 1024);

  const updated = etude.databases.change(created.id, "row-edit", { props: { title: "Row 0 edited" } }, "big0");
  assert.equal(updated.database!.rows[0].props.title, "Row 0 edited");

  const oversizeFile = join(folderDir, "TooBig.etude");
  writeFileSync(oversizeFile, '{"etude":1,"kind":"database","database":' + " ".repeat(16 * 1024 * 1024) + "}");
  const tooBig = etude.folders.get(`fs:${folder.id}/TooBig.etude`);
  assert.equal(tooBig.local.locked, "large");
});

test("Row reorder preserves row.updated timestamp", async (t) => {
  const { etude } = await openTemp(t);
  let db = emptyDatabase("tasks");
  db = addRow(db, { id: "r1", props: { title: "First" } });
  db = addRow(db, { id: "r2", props: { title: "Second" } });
  const note = etude.notes.create({ title: "OrderTest", kind: "database", database: db });
  const before = note.database!;
  const oldUpdated0 = before.rows[0].updated;
  const oldUpdated1 = before.rows[1].updated;

  const reordered: DatabaseDoc = structuredClone(before);
  reordered.rows[0].order = 2;
  reordered.rows[1].order = 0;
  prepareDatabase(reordered, before);
  assert.equal(reordered.rows[0].updated, oldUpdated0, "reordering row 0 must preserve row.updated");
  assert.equal(reordered.rows[1].updated, oldUpdated1, "reordering row 1 must preserve row.updated");

  const saved = etude.notes.update(note.id, { base: note.updated, database: reordered }).database!;
  assert.equal(saved.rows[0].updated, oldUpdated0);
  assert.equal(saved.rows[1].updated, oldUpdated1);
});

test("Agenda excludes done=true checkbox rows, completed status rows, and showInAgenda=false dates", () => {
  let db = emptyDatabase("tasks");
  db = addProperty(db, { id: "hidden_date", name: "Internal Date", type: "date", showInAgenda: false });
  db = addProperty(db, { id: "completed_flag", name: "Completed", type: "checkbox" });
  db = addRow(db, { id: "open", props: { title: "Open task", status: "todo", done: false, due: { start: "2026-06-15" }, hidden_date: { start: "2026-06-16" } } });
  db = addRow(db, { id: "checked_done", props: { title: "Done by checkbox", status: "todo", done: true, due: { start: "2026-06-15" } } });
  db = addRow(db, { id: "checked_completed", props: { title: "Done by named checkbox", status: "todo", completed_flag: true, due: { start: "2026-06-15" } } });
  db = addRow(db, { id: "status_done", props: { title: "Done by status", status: "done", done: false, due: { start: "2026-06-15" } } });

  const tasks = databaseTasks({ id: "db1", title: "Tasks" }, db);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].cardId, "open");
  assert.equal(tasks[0].propertyId, "due");
});

test("Formula ReDoS blocks unanchored/lazy/escape overlapping quantifiers in < 50ms while allowing linear disjoint-separator regexes", () => {
  const longA = "a".repeat(4000);
  for (const pat of [
    "[^z]*a[^z]*z",
    ".*a.*b",
    "[^z]*?a[^z]*?z",
    "\\w+a\\w+X",
    "[^z]*a[^z]*a[^z]*z",
    "a+\\x61+X",
    "a+\\u0061+X",
    "a+\\u{61}+X",
    "[a-z]+\\x61+X",
    "\\p{L}+a\\p{L}+X",
    "\\p{(a+)+}X",
    "\\P{(a+)+}X",
    "(\\p{1,2})+$",
    "\\p{(a)\\1}",
    "\\p{(?=a)a}",
    "a+\\u{0}a+\\u{0}a+\\u{0}a+X",
    "\\u{99999}",
    "(|a)".repeat(22) + "X",
    "(a|aa)".repeat(22) + "X",
    "(?:|a)".repeat(21) + "X",
    "(a{0}|a)".repeat(21) + "X",
    "((a|aa))".repeat(21) + "X",
    "a*(?=a)a*!",
    "a*(?!b)a*!",
  ]) {
    const t0 = performance.now();
    const res = evaluateFormula(`test(${JSON.stringify(longA)}, ${JSON.stringify(pat)})`);
    const elapsed = performance.now() - t0;
    assert.equal(res.ok, false, `expected ${pat} to be rejected, got ${JSON.stringify(res)}`);
    assert.ok(elapsed < 50, `${pat} took ${elapsed.toFixed(1)}ms`);
  }
  for (const [sample, pat] of [
    ["ABC-123", "^[A-Z]+-\\d+$"],
    ["aaabcc", "^a+b?c+$"],
    ["12.34", "^\\d+\\.\\d+$"],
    ["12-34", "^\\d+-\\d+$"],
    ["a@b", "^[a-z]+@[a-z]+$"],
    ["2026-04-01", "^\\d+-\\d+-\\d+$"],
    ["foo-bar-baz", "^[a-z]+-[a-z]+-[a-z]+$"],
    ["catblue", "^(cat|dog)(red|blue)$"],
  ]) {
    const ok = evaluateFormula(`test(${JSON.stringify(sample)}, ${JSON.stringify(pat)})`);
    assert.equal(ok.ok && ok.value, true, `expected ${pat} to match ${sample}, got ${JSON.stringify(ok)}`);
  }
});

test("avatarOf rejects files/.. traversal and isSafeOpenTarget rejects rootless fs:/ paths", () => {
  const db = emptyDatabase("tasks");
  db.people = [{ id: "u1", name: "Alice", avatar: "files/../../v1/account" }];
  assert.throws(() => checkDatabase(db, checkDoc), /invalid avatar media file/i);
  const db2 = emptyDatabase("tasks");
  db2.people = [{ id: "u1", name: "Alice", avatar: "files/../etc/passwd" }];
  assert.throws(() => checkDatabase(db2, checkDoc), /invalid avatar media file/i);
  assert.equal(isSafeOpenTarget("fs:/etc/passwd"), false);
  assert.equal(isSafeOpenTarget("fs://etc/passwd"), false);
  assert.equal(isSafeOpenTarget("fs:root/notes/page.md"), true);
});

test("row-add with skipAutomations=true prevents UI externalWrites from chaining target DB automations", async (t) => {
  const { etude } = await openTemp(t);
  let dbB = emptyDatabase("tasks");
  dbB = {
    ...dbB,
    automations: [
      {
        id: "chain_b",
        name: "Chain on add",
        enabled: true,
        triggers: [{ type: "page_added" }],
        actions: [{ type: "edit_row", props: { notes: "CHAINED_ON_B" } }],
      },
    ],
  };
  const noteB = etude.notes.create({ title: "DB B", kind: "database", database: dbB });
  const added = etude.databases.change(noteB.id, "row-add", {
    props: { title: "From UI external write" },
    skipAutomations: true,
  });
  const row = added.database!.rows[added.database!.rows.length - 1];
  assert.equal(row.props.notes, undefined, "skipAutomations=true must not trigger target DB automations");
});
