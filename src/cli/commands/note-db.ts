// etude note db …: databases, their rows, properties and views.
import { command, CliError, type Ctx, type FlagSpec } from "../registry.ts";
import { parseJson, textInput } from "../input.ts";
import { resolveNote, resolveParentId } from "../../core/note-operations.ts";
import { emptyDatabase, LAYOUTS, PROPERTY_TYPES, STARTERS } from "../../core/database.ts";
import type { DatabaseAction } from "../../core/database-store.ts";
import { markdownToDoc } from "../../core/notes-md.ts";
import { isFsId } from "../../core/folders.ts";
import { mdContext } from "./note-shared.ts";

// ---------------------------------------------------------------- databases

const dbArg = { name: "database", description: "Database note id, title, path or open folder file.", required: true } as const;
const dbKey = { name: "id", description: "Row, property, view or template id from note db show.", required: true } as const;
const dbData = { name: "data", type: "string", description: "JSON object. A dash reads stdin.", placeholder: "JSON" } as const;
const dbOut = "the saved note, including database with properties, rows, views, templates and nextUniqueId";
function dbInput(ctx: Ctx, inline: string | undefined): Record<string, unknown> {
  const raw = textInput(ctx, inline, undefined);
  if (raw === undefined) return {};
  const data: unknown = parseJson(raw, "--data");
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new CliError("--data must be a JSON object");
  return data as Record<string, unknown>;
}
function databaseNote(ctx: Ctx<{ database: string }>) {
  const n = resolveNote(ctx.e, ctx.args.database);
  if (!n.database) throw new CliError(`"${n.title}" is not a database`, "validation");
  return { ...n, database: n.database };
}

/** Every flag a `note db` edit may take; each action declares its own. */
type DbEditFlags = { [K in "type" | "name" | "layout" | "mode" | "parent" | "child" | "blocking" | "state" | "end" | "actor" | "data" | "prop" | "by" | "blocked-by" | "shift-mode" | "props" | "title" | "md" | "csv" | "csv-file" | "json" | "json-file"]?: string }
  & { confirm?: boolean; "avoid-weekends"?: boolean; days?: number };

const dbEdits: Record<DatabaseAction, [string, string]> = {
  edit: ["Change the description, activeViewId, locked, people, pageLayout, subitems, dependencies or automations setting.", `--data '{"description":"This quarter"}'`],
  "row-add": ["Add a row and its page. Use templateId in --data, null for blank.", `--title "First draft" --props '{"estimate":2}' --md "Check [[Outline]]"`],
  "row-edit": ["Change a row. Merge props by property name or id, set archived to archive or restore.", `r1 --props '{"estimate":4}'`],
  "row-rm": ["Permanently remove the row and page.", "r1 --yes"],
  "prop-add": ["Add a property. Set options, formats, formulas and relation targets in --data.", "--name Budget --type number"],
  "prop-edit": ["Rename or reconfigure a property.", "estimate --name Hours"],
  "prop-rm": ["Remove a non-title property and move its definition to deletedProperties.", "estimate --yes"],
  "prop-restore": ["Restore a soft-deleted property from deletedProperties.", "estimate"],
  "prop-purge": ["Permanently remove a soft-deleted property from deletedProperties.", "estimate --yes"],
  "view-add": ["Add and activate a view.", '--name Schedule --layout calendar'],
  "view-edit": ["Change a view, including its filters, ordering, grouping or layout.", `table --data '{"calculations":{"estimate":"sum"}}'`],
  "view-rm": ["Remove one view, keeping its rows.", "gallery --yes"],
  "template-add": ["Save a reusable row page, optionally the default.", `--name Review --data '{"isDefault":true}' --md "## Checklist"`],
  "template-edit": ["Edit a row template.", 'review --name Checklist'],
  "template-rm": ["Remove a template. Existing rows are unchanged.", "review --yes"],
  "automation-add": ["Add a local automation rule.", `--name "Auto-tag" --data '{"triggers":[{"type":"page_added"}],"actions":[{"type":"notify","message":"Added"}]}'`],
  "automation-edit": ["Edit a local automation rule.", `a1 --data '{"enabled":false}'`],
  "automation-rm": ["Remove a local automation rule.", "a1 --yes"],
  "import-csv": ["Append CSV data, matching header names and inferring new properties.", "--csv -"],
  "import-json": ["Import a full-fidelity DatabaseDoc JSON (replace or merge), preserving views, templates, relations, subitems, dependencies, automations and row pages.", "--json -"],
  "button-run": ["Run a button property's configured actions on a row.", "r1 --prop action"],
  "verify-row": ["Mark a row verified or unverified on a verification property.", "r1 --prop verified --state verified --days 90"],
  "subitems-enable": ["Enable sub-items (Parent item / Sub-item self-relations).", ""],
  "subitems-disable": ["Disable sub-items while keeping existing links.", ""],
  "dependencies-enable": ["Enable dependencies (Blocking / Blocked by self-relations).", "--shift-mode shift_overlapping"],
  "dependencies-disable": ["Disable dependencies while keeping existing links.", ""],
};

export function registerNoteDatabases() {
  command({
    name: "note db create",
    summary: "Create a database from a starter or a complete version 1 JSON document.",
    args: [{ name: "title", description: "New database title.", required: true }],
    flags: [dbData,
      { name: "parent", type: "string", description: "Parent note or open folder." },
      { name: "icon", type: "string", description: "Note icon." },
      { name: "template", type: "string", values: [...STARTERS], description: "Starter schema and views. Defaults to blank." },
    ],
    examples: ['etude note db create "Projects" --template tasks', 'etude note db create "Library" --parent Reading --data -'],
    writes: true, dryRun: "self", output: dbOut,
    run(ctx) {
      const parentId = resolveParentId(ctx.e, ctx.flags.parent);
      if (ctx.flags.data !== undefined && ctx.flags.template !== undefined) throw new CliError("choose --template or --data");
      const space = parentId && !isFsId(parentId) ? ctx.e.notes.get(parentId).share?.space : undefined;
      const database = ctx.flags.data === undefined
        ? emptyDatabase(ctx.flags.template)
        : ctx.e.databases.prepareImportedDatabase(dbInput(ctx, ctx.flags.data), { space });
      const input = { kind: "database" as const, title: ctx.args.title, icon: ctx.flags.icon, database };
      if (ctx.dry) return { dryRun: true, parentId, ...input };
      return isFsId(parentId) ? ctx.e.folders.create(parentId, input) : ctx.e.notes.create({ parentId, ...input });
    },
  });

  command({
    name: "note db show", summary: "Read a complete database, including archived rows and their pages.",
    args: [dbArg], examples: ['etude note db show "Projects"'], output: "DatabaseDoc version 1",
    run: (ctx) => databaseNote(ctx).database,
  });
  command({
    name: "note db schema", summary: "Read the column definitions, saved views and row templates.",
    args: [dbArg], examples: ['etude note db schema "Projects"'], output: "{ properties, views, activeViewId, templates, locked, description, people?, subitems?, dependencies?, automations?, pageLayout?, deletedProperties? }",
    run(ctx) {
      const {
        properties, views, activeViewId, templates, locked, description,
        people, subitems, dependencies, automations, pageLayout, deletedProperties,
      } = databaseNote(ctx).database;
      return {
        properties, views, activeViewId, templates, locked: !!locked, description,
        ...(people && { people }),
        ...(subitems && { subitems }),
        ...(dependencies && { dependencies }),
        ...(automations && { automations }),
        ...(pageLayout && { pageLayout }),
        ...(deletedProperties && { deletedProperties }),
      };
    },
  });
  command({
    name: "note db row-show", summary: "Read one row, including its rich page.",
    args: [dbArg, dbKey], examples: ['etude note db row-show "Projects" r1'], output: "{ id, icon, cover, props, doc, archived, created, updated, order, uniqueId }",
    run(ctx) {
      const row = databaseNote(ctx).database.rows.find((r) => r.id === ctx.args.id);
      if (!row) throw new CliError("unknown database row", "not_found");
      return row;
    },
  });
  command({
    name: "note db query", summary: "Search and evaluate rows, computed values, groups and calculations.",
    args: [dbArg],
    flags: [dbData,
      { name: "view", type: "string", description: "Saved view id. Defaults to the active view." },
      { name: "all", type: "boolean", description: "Ignore saved view filters and ordering." },
      { name: "search", type: "string", description: "Find text in any property or the row page." },
      { name: "archived", type: "boolean", description: "Only archived rows." },
      { name: "filter", type: "string", description: "JSON rule {propertyId,operator,value} or nested group {op,rules}." },
      { name: "sorts", type: "string", description: "JSON list of {propertyId,direction}." },
    ],
    description: "Pass view overrides as --data JSON. Use group, subgroup and calculations for per-group totals. Relation and rollup values use the current linked notes.",
    examples: ['etude note db query Projects --view table --search draft', 'etude note db query Projects --filter \'{"propertyId":"estimate","operator":">","value":3}\''],
    output: "{ rows, values, errors, groups, calculations }",
    run(ctx) {
      const input = dbInput(ctx, ctx.flags.data);
      for (const k of ["search", "archived", "all", "view"] as const) if (ctx.flags[k] !== undefined) input[k] = ctx.flags[k];
      for (const k of ["filter", "sorts"] as const) {
        const raw = ctx.flags[k];
        if (raw !== undefined) input[k] = parseJson(raw, "--" + k);
      }
      return ctx.e.databases.query(databaseNote(ctx).id, input);
    },
  });
  for (const action of Object.keys(dbEdits) as DatabaseAction[]) {
    const [summary, sample] = dbEdits[action];
    const remove = action.endsWith("-rm") || action === "prop-purge";
    const needsKey = remove || action.endsWith("-edit") || action === "prop-restore" || action === "verify-row";
    const optionalKey = action === "button-run";
    const flags: FlagSpec[] = [];
    if (action === "import-csv") {
      flags.push({ name: "csv", type: "string", description: "CSV text, or a dash for stdin." }, { name: "csv-file", type: "string", description: "CSV file to import." });
    } else if (action === "import-json") {
      flags.push(
        dbData,
        { name: "json", type: "string", description: "DatabaseDoc JSON text, or a dash for stdin." },
        { name: "json-file", type: "string", description: "JSON file to import." },
        { name: "mode", type: "string", values: ["replace", "merge"], description: "replace (default) or merge." },
      );
    } else if (action === "button-run") {
      flags.push(
        dbData,
        { name: "prop", type: "string", description: "Button property id or name." },
        { name: "confirm", type: "boolean", description: "Confirm a button that has a confirmation step." },
        { name: "actor", type: "string", description: "Person id or name for @me and audit metadata." },
      );
    } else if (action === "verify-row") {
      flags.push(
        dbData,
        { name: "prop", type: "string", description: "Verification property id." },
        { name: "state", type: "string", values: ["verified", "unverified"], description: "Verification state." },
        { name: "days", type: "number", description: "Days until verification expires." },
        { name: "end", type: "string", description: "Explicit ISO expiration date." },
        { name: "by", type: "string", description: "Verifier person id or name." },
      );
    } else if (action === "subitems-enable") {
      flags.push(
        dbData,
        { name: "parent", type: "string", description: "Parent relation property name." },
        { name: "child", type: "string", description: "Child relation property name." },
      );
    } else if (action === "dependencies-enable") {
      flags.push(
        dbData,
        { name: "blocking", type: "string", description: "Blocking relation property name." },
        { name: "blocked-by", type: "string", description: "Blocked-by relation property name." },
        { name: "shift-mode", type: "string", values: ["shift_overlapping", "shift_maintain_gap", "no_shift"], description: "Date auto-shift mode." },
        { name: "avoid-weekends", type: "boolean", description: "Skip weekends when shifting dependent dates." },
      );
    } else if (!remove) {
      flags.push(dbData);
      if (action.startsWith("row-") || action.startsWith("template-")) {
        flags.push({ name: "props", type: "string", description: "JSON cells by property id or name." }, { name: "md", type: "string", description: "Page as Markdown. A dash reads stdin." });
      }
      if (action.startsWith("row-")) flags.push({ name: "title", type: "string", description: "Row title." });
      else if (action !== "edit" && action !== "prop-restore" && action !== "subitems-disable" && action !== "dependencies-disable") {
        flags.push({ name: "name", type: "string", description: "Display name." });
      }
      if (action === "prop-add" || action === "prop-edit") flags.push({ name: "type", type: "string", values: [...PROPERTY_TYPES], description: "Property type." });
      if (action.startsWith("view-")) flags.push({ name: "layout", type: "string", values: [...LAYOUTS], description: "View layout." });
    }
    const args = needsKey ? [dbArg, dbKey] : optionalKey ? [dbArg, { ...dbKey, required: false }] : [dbArg];
    command({
      name: "note db " + action, summary,
      args, flags,
      writes: true, dryRun: true, confirm: remove,
      examples: [`etude note db ${action} Projects${sample ? " " + sample : ""}`],
      output: action === "button-run" ? "{ note, result }" : dbOut,
      run(ctx) {
        const n = databaseNote(ctx);
        const flags = ctx.flags as DbEditFlags;
        const input = dbInput(ctx, flags.data);
        for (const k of ["type", "name", "layout", "mode", "parent", "child", "blocking", "state", "end", "actor"] as const) {
          if (flags[k] !== undefined) input[k] = flags[k];
        }
        if (flags.prop !== undefined) input.propId = flags.prop;
        if (flags.confirm) input.confirmed = true;
        if (flags.days !== undefined) input.days = flags.days;
        if (flags.by !== undefined) input.verifiedBy = flags.by;
        if (flags["blocked-by"] !== undefined) input.blockedBy = flags["blocked-by"];
        if (flags["shift-mode"] !== undefined) input.shiftMode = flags["shift-mode"];
        if (flags["avoid-weekends"]) input.avoidWeekends = true;
        if (flags.props !== undefined) input.props = parseJson(flags.props, "--props");
        if (flags.title !== undefined) {
          if (input.props !== undefined && (!input.props || Array.isArray(input.props) || typeof input.props !== "object")) throw new CliError("--props must be a JSON object");
          input.props = { ...input.props, [n.database.properties.find((p) => p.type === "title")!.id]: flags.title };
        }
        const md = textInput(ctx, flags.md, undefined);
        if (md !== undefined) input.doc = markdownToDoc(md, { page: mdContext(ctx).page });
        if (action === "import-csv") input.csv = textInput(ctx, flags.csv, flags["csv-file"]) ?? ctx.stdin();
        if (action === "import-json") {
          const rawJson = textInput(ctx, flags.json, flags["json-file"]);
          if (rawJson !== undefined) input.database = rawJson;
          else if (input.database === undefined && input.json === undefined && input.type !== "database") input.database = ctx.stdin();
        }
        return ctx.e.databases.change(n.id, action, input, ctx.args.id ?? "", ctx.dry);
      },
    });
  }

  command({
    name: "note db export", summary: "Export active rows as CSV or Markdown, or the entire database as JSON.",
    args: [dbArg], flags: [
      { name: "as", type: "string", values: ["csv", "json", "md"], default: "csv", description: "Export format." },
      { name: "view", type: "string", description: "Export only rows and visible columns from this saved view id (CSV)." },
      { name: "output", short: "o", type: "string", description: "Write to a file instead of stdout." },
    ],
    writes: true, examples: ["etude note db export Projects -o projects.csv", "etude note db export Projects --as md", "etude note db export Projects --view table"],
    output: "CSV, Markdown or JSON text, or { file } with -o",
    async run(ctx) {
      const text = ctx.e.databases.export(databaseNote(ctx).id, ctx.flags.as, ctx.flags.view ? { viewId: ctx.flags.view } : undefined);
      if (ctx.flags.output) {
        const { writeFileSync } = await import("node:fs");
        writeFileSync(ctx.flags.output, text);
        return { file: ctx.flags.output };
      }
      return text;
    },
  });
}
