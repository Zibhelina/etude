// Shared operations for HTTP and the CLI, with the same checks for collection notes and open folder files.
import type { Etude } from "./engine.ts";
import type { Note } from "./notes.ts";
import { docToMarkdown, type DocNode } from "./notes-md.ts";
import { EtudeError } from "./errors.ts";
import {
  addProperty, addRow, addTemplate, addView, checkDatabase, databaseId, editProperty, editRow, editTemplate, editView,
  PROPERTY_TYPES, purgeDeletedProperty, removeProperty, removeRow, removeTemplate, removeView, restoreProperty,
  uniquePropertyName, uniqueTemplateName,
  type ActionPropValue, type CellValue, type DatabaseActionStep, type DatabaseAutomation, type DatabaseDoc, type DatabaseFilter,
  type DatabaseProperty, type DatabaseRow, type DatabaseView, type DependenciesConfig, type PageLayoutConfig,
} from "./database.ts";
import { databaseToCsv, databaseToMarkdown, importCsv } from "./database-csv.ts";
import { queryDatabase } from "./database-query.ts";
import { inverseChanges, prepareDatabase } from "./database-relations.ts";
import { followMoves, type FileMove } from "./folders.ts";
import {
  disableDependencies, disableSubitems, enableDependencies, enableSubitems, executeSteps, runAutomations, verifyRow,
  type ExternalRowWrite, type StepExecutionResult,
} from "./database-structure.ts";

type DatabaseNote = Note & { database: DatabaseDoc };
type Input = Record<string, unknown>;
/** The files one operation wrote: what each held before it, and what it last wrote there. */
type FileJournal = Map<string, { before: DatabaseDoc; written: string }>;
export const DB_PARTS = {
  rows: "row", properties: "prop", views: "view", templates: "template", automations: "automation",
} as const;
export type DatabaseAction =
  | `${typeof DB_PARTS[keyof typeof DB_PARTS]}-${"add" | "edit" | "rm"}`
  | "prop-restore"
  | "prop-purge"
  | "import-csv"
  | "import-json"
  | "button-run"
  | "verify-row"
  | "subitems-enable"
  | "subitems-disable"
  | "dependencies-enable"
  | "dependencies-disable"
  | "edit";

export interface ButtonRunResponse {
  note: Note;
  result: StepExecutionResult;
}

const EDIT_KEYS = new Set(["description", "activeViewId", "locked", "people", "pageLayout", "subitems", "dependencies", "automations"]);
const OPTIONAL_EDIT_KEYS = new Set(["people", "pageLayout", "subitems", "dependencies", "automations"]);

function diffRowProps(before: DatabaseRow, after: DatabaseRow): string[] {
  const changed: string[] = [];
  const keys = new Set([...Object.keys(before.props), ...Object.keys(after.props)]);
  for (const key of keys) {
    if (JSON.stringify(before.props[key]) !== JSON.stringify(after.props[key])) changed.push(key);
  }
  return changed;
}

function remapSelfRowRefs(doc: DatabaseDoc, rowIdMap: ReadonlyMap<string, string>) {
  if (!rowIdMap.size) return;
  const selfRels = doc.properties.filter((p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
  if (!selfRels.length) return;
  const rewrite = (props: Record<string, CellValue>) => {
    for (const rel of selfRels) {
      const val = props[rel.id];
      if (!Array.isArray(val)) continue;
      props[rel.id] = val.map((id) => rowIdMap.get(id) ?? id);
    }
  };
  for (const row of doc.rows) rewrite(row.props);
  for (const tpl of doc.templates) rewrite(tpl.props);
}

function remapFilter(filter: DatabaseFilter, propMap: ReadonlyMap<string, string>): DatabaseFilter {
  if ("rules" in filter) return { op: filter.op, rules: filter.rules.map((r) => remapFilter(r, propMap)) };
  return { ...filter, propertyId: propMap.get(filter.propertyId) ?? filter.propertyId };
}

function remapView(view: DatabaseView, propMap: ReadonlyMap<string, string>): DatabaseView {
  const mapId = (id: string) => propMap.get(id) ?? id;
  const v = structuredClone(view);
  if (v.hidden) v.hidden = v.hidden.map(mapId);
  if (v.propertyOrder) v.propertyOrder = v.propertyOrder.map(mapId);
  if (v.tableProperties) v.tableProperties = v.tableProperties.map(mapId);
  if (v.widths) v.widths = Object.fromEntries(Object.entries(v.widths).map(([k, n]) => [mapId(k), n]));
  if (v.calculations) v.calculations = Object.fromEntries(Object.entries(v.calculations).map(([k, a]) => [mapId(k), a]));
  if (v.filter) v.filter = remapFilter(v.filter, propMap);
  if (v.sorts) v.sorts = v.sorts.map((s) => ({ ...s, propertyId: mapId(s.propertyId) }));
  if (v.group) v.group = { ...v.group, propertyId: mapId(v.group.propertyId) };
  if (v.subgroup) v.subgroup = { ...v.subgroup, propertyId: mapId(v.subgroup.propertyId) };
  if (v.dateId) v.dateId = mapId(v.dateId);
  if (v.endDateId) v.endDateId = mapId(v.endDateId);
  if (v.arrowsBy) v.arrowsBy = mapId(v.arrowsBy);
  if (v.subtasks?.toggleColumnId) v.subtasks.toggleColumnId = mapId(v.subtasks.toggleColumnId);
  if (v.conditionalColors) {
    v.conditionalColors = v.conditionalColors.map((rule) => ({
      ...rule,
      ...(rule.propertyId && { propertyId: mapId(rule.propertyId) }),
      ...(rule.filter && { filter: remapFilter(rule.filter, propMap) }),
    }));
  }
  if (v.chart) {
    if (v.chart.xPropertyId) v.chart.xPropertyId = mapId(v.chart.xPropertyId);
    if (v.chart.yPropertyId) v.chart.yPropertyId = mapId(v.chart.yPropertyId);
    if (v.chart.stackPropertyId) v.chart.stackPropertyId = mapId(v.chart.stackPropertyId);
  }
  if (v.form) {
    v.form.questions = v.form.questions.map((q) => ({
      ...q,
      propertyId: mapId(q.propertyId),
      ...(q.showWhen && { showWhen: { ...q.showWhen, propertyId: mapId(q.showWhen.propertyId) } }),
    }));
  }
  return v;
}

function remapPageLayout(layout: PageLayoutConfig, propMap: ReadonlyMap<string, string>): PageLayoutConfig {
  const mapId = (id: string) => propMap.get(id) ?? id;
  const pl = structuredClone(layout);
  if (pl.pinned) pl.pinned = pl.pinned.map(mapId);
  if (pl.visibility) pl.visibility = Object.fromEntries(Object.entries(pl.visibility).map(([k, v]) => [mapId(k), v]));
  if (pl.sections) pl.sections = pl.sections.map((s) => ({ ...s, propertyIds: s.propertyIds.map(mapId) }));
  return pl;
}

function remapActionProps(
  props: Record<string, ActionPropValue>,
  propMap: ReadonlyMap<string, string>,
  optionMaps?: ReadonlyMap<string, ReadonlyMap<string, string>>,
): Record<string, ActionPropValue> {
  const out: Record<string, ActionPropValue> = {};
  for (const [k, v] of Object.entries(props)) {
    const nextKey = propMap.get(k) ?? k;
    const optMap = optionMaps?.get(k);
    if (optMap && typeof v === "string") {
      out[nextKey] = optMap.get(v) ?? v;
    } else if (optMap && Array.isArray(v)) {
      out[nextKey] = v.map((id) => optMap.get(id) ?? id);
    } else {
      out[nextKey] = structuredClone(v);
    }
  }
  return out;
}

function remapActionSteps(
  steps: readonly DatabaseActionStep[],
  propMap: ReadonlyMap<string, string>,
  optionMaps?: ReadonlyMap<string, ReadonlyMap<string, string>>,
  templateMap?: ReadonlyMap<string, string>,
): DatabaseActionStep[] {
  return steps.map((step) => {
    if (step.type === "edit_row") {
      return { ...step, props: remapActionProps(step.props, propMap, optionMaps) };
    }
    if (step.type === "add_row" && (!step.databaseId || step.databaseId === "self")) {
      return {
        ...step,
        ...(step.templateId ? { templateId: templateMap?.get(step.templateId) ?? step.templateId } : {}),
        ...(step.props ? { props: remapActionProps(step.props, propMap, optionMaps) } : {}),
      };
    }
    return structuredClone(step);
  });
}

function remapAutomation(
  auto: DatabaseAutomation,
  propMap: ReadonlyMap<string, string>,
  viewMap: ReadonlyMap<string, string>,
  optionMaps?: ReadonlyMap<string, ReadonlyMap<string, string>>,
  templateMap?: ReadonlyMap<string, string>,
): DatabaseAutomation {
  const mapProp = (id: string) => propMap.get(id) ?? id;
  const copy = structuredClone(auto);
  if (copy.viewId) copy.viewId = viewMap.get(copy.viewId) ?? copy.viewId;
  copy.triggers = copy.triggers.map((t) => {
    if (t.type !== "property_edited" || !t.propertyId) return t;
    const optMap = optionMaps?.get(t.propertyId);
    let value = t.value;
    if (optMap && typeof value === "string") value = optMap.get(value) ?? value;
    else if (optMap && Array.isArray(value)) value = value.map((id) => optMap.get(id) ?? id);
    return { ...t, propertyId: mapProp(t.propertyId), ...(value !== undefined && { value }) };
  });
  copy.actions = remapActionSteps(copy.actions, propMap, optionMaps, templateMap);
  return copy;
}

function mergeDatabaseDocs(target: DatabaseDoc, incoming: DatabaseDoc, checkDoc: (doc: unknown) => DocNode): DatabaseDoc {
  const properties = structuredClone(target.properties);
  const propMap = new Map<string, string>();
  const optionMaps = new Map<string, Map<string, string>>();
  const targetTitle = properties.find((p) => p.type === "title")!;
  const incomingSelfRelIds = new Set(
    incoming.properties.filter((p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self")).map((p) => p.id),
  );

  for (const ip of incoming.properties) {
    if (ip.type === "title") {
      propMap.set(ip.id, targetTitle.id);
      continue;
    }
    const existing = properties.find((p) => (p.id === ip.id || p.name.toLowerCase() === ip.name.toLowerCase()) && p.type === ip.type);
    if (existing) {
      propMap.set(ip.id, existing.id);
      if (ip.options && existing.options) {
        const optMap = new Map<string, string>();
        for (const opt of ip.options) {
          const hit = existing.options.find((o) => o.id === opt.id || o.name.toLowerCase() === opt.name.toLowerCase());
          if (hit) {
            optMap.set(opt.id, hit.id);
          } else {
            const id = existing.options.some((o) => o.id === opt.id) ? databaseId() : opt.id;
            existing.options.push({ ...structuredClone(opt), id });
            optMap.set(opt.id, id);
          }
        }
        optionMaps.set(ip.id, optMap);
      }
      continue;
    }
    const clone = structuredClone(ip);
    if (properties.some((p) => p.id === clone.id)) clone.id = databaseId();
    clone.name = uniquePropertyName({ ...target, properties }, clone.name);
    propMap.set(ip.id, clone.id);
    properties.push(clone);
  }

  // Remap internal property pointers on newly added properties.
  const originalPropIds = new Set(target.properties.map((p) => p.id));
  for (const p of properties) {
    if (originalPropIds.has(p.id)) continue;
    if (p.type === "relation" && (!p.databaseId || p.databaseId === "self")) {
      if (p.inverseId) p.inverseId = propMap.get(p.inverseId) ?? p.inverseId;
      if (p.showProperties) p.showProperties = p.showProperties.map((id) => propMap.get(id) ?? id);
    }
    if (p.type === "rollup" && p.relationId) {
      const oldRelId = p.relationId;
      p.relationId = propMap.get(p.relationId) ?? p.relationId;
      if (incomingSelfRelIds.has(oldRelId) && p.targetId) {
        p.targetId = propMap.get(p.targetId) ?? p.targetId;
      }
    }
    if (p.type === "verification" && p.ownerPropertyId) {
      p.ownerPropertyId = propMap.get(p.ownerPropertyId) ?? p.ownerPropertyId;
    }
  }

  const people = structuredClone(target.people ?? []);
  const peopleIds = new Set(people.map((p) => p.id));
  for (const person of incoming.people ?? []) {
    if (!peopleIds.has(person.id) && people.length < 500) {
      peopleIds.add(person.id);
      people.push(structuredClone(person));
    }
  }

  const existingRowIds = new Set(target.rows.map((r) => r.id));
  const rowIdMap = new Map<string, string>();
  for (const r of incoming.rows) {
    rowIdMap.set(r.id, existingRowIds.has(r.id) ? databaseId() : r.id);
    existingRowIds.add(rowIdMap.get(r.id)!);
  }

  const propById = new Map(properties.map((p) => [p.id, p]));
  const remapRowProps = (rawProps: Record<string, CellValue>): Record<string, CellValue> => {
    const out: Record<string, CellValue> = {};
    for (const [oldPropId, val] of Object.entries(rawProps)) {
      const targetPropId = propMap.get(oldPropId);
      if (!targetPropId) continue;
      const targetProp = propById.get(targetPropId);
      if (!targetProp) continue;
      const optMap = optionMaps.get(oldPropId);
      if (optMap && typeof val === "string") {
        out[targetPropId] = optMap.get(val) ?? val;
      } else if (optMap && Array.isArray(val)) {
        out[targetPropId] = val.map((id) => optMap.get(id) ?? id);
      } else if (incomingSelfRelIds.has(oldPropId) && Array.isArray(val)) {
        out[targetPropId] = val.map((id) => rowIdMap.get(id) ?? id);
      } else {
        out[targetPropId] = structuredClone(val);
      }
    }
    return out;
  };

  let nextUniqueId = target.nextUniqueId;
  let nextOrder = target.rows.reduce((n, r) => Math.max(n, r.order + 1), 0);
  const rows: DatabaseRow[] = [
    ...structuredClone(target.rows),
    ...incoming.rows.map((r) => ({
      ...structuredClone(r),
      id: rowIdMap.get(r.id)!,
      props: remapRowProps(r.props),
      order: nextOrder++,
      uniqueId: nextUniqueId++,
    })),
  ];

  const views = structuredClone(target.views);
  const viewIds = new Set(views.map((v) => v.id));
  const viewMap = new Map<string, string>();
  for (const iv of incoming.views) {
    const existing = views.find((v) => v.id === iv.id);
    if (existing && existing.name.toLowerCase() === iv.name.toLowerCase() && existing.layout === iv.layout) {
      viewMap.set(iv.id, existing.id);
      continue;
    }
    const id = viewIds.has(iv.id) ? databaseId() : iv.id;
    viewIds.add(id);
    viewMap.set(iv.id, id);
    views.push({ ...remapView(iv, propMap), id });
  }

  const templates = structuredClone(target.templates);
  const templateIds = new Set(templates.map((t) => t.id));
  const templateMap = new Map<string, string>();
  const hasDefault = templates.some((t) => t.isDefault);
  for (const it of incoming.templates) {
    const id = templateIds.has(it.id) ? databaseId() : it.id;
    templateIds.add(id);
    templateMap.set(it.id, id);
    const name = uniqueTemplateName({ ...target, templates }, it.name);
    templates.push({
      ...structuredClone(it),
      id,
      name,
      props: remapRowProps(it.props),
      ...(hasDefault && it.isDefault ? { isDefault: false } : {}),
    });
  }

  for (const p of properties) {
    if (!originalPropIds.has(p.id) && p.type === "button" && p.actions) {
      p.actions = remapActionSteps(p.actions, propMap, optionMaps, templateMap);
    }
  }

  const automations = structuredClone(target.automations ?? []);
  const autoIds = new Set(automations.map((a) => a.id));
  for (const ia of incoming.automations ?? []) {
    const id = autoIds.has(ia.id) ? databaseId() : ia.id;
    autoIds.add(id);
    automations.push({ ...remapAutomation(ia, propMap, viewMap, optionMaps, templateMap), id });
  }

  const merged: DatabaseDoc = {
    ...structuredClone(target),
    description: target.description || incoming.description,
    properties,
    rows,
    views,
    templates,
    nextUniqueId,
  };
  if (people.length) merged.people = people;
  if (automations.length) merged.automations = automations;
  if (!merged.subitems && incoming.subitems) {
    merged.subitems = {
      enabled: incoming.subitems.enabled,
      parentPropertyId: propMap.get(incoming.subitems.parentPropertyId) ?? incoming.subitems.parentPropertyId,
      childPropertyId: propMap.get(incoming.subitems.childPropertyId) ?? incoming.subitems.childPropertyId,
    };
  }
  if (!merged.dependencies && incoming.dependencies) {
    merged.dependencies = {
      ...incoming.dependencies,
      blockingPropertyId: propMap.get(incoming.dependencies.blockingPropertyId) ?? incoming.dependencies.blockingPropertyId,
      blockedByPropertyId: propMap.get(incoming.dependencies.blockedByPropertyId) ?? incoming.dependencies.blockedByPropertyId,
    };
  }
  if (!merged.pageLayout && incoming.pageLayout) {
    merged.pageLayout = remapPageLayout(incoming.pageLayout, propMap);
  }
  return checkDatabase(merged, checkDoc);
}

export class DatabaseStore {
  private readonly e: Etude;
  private readonly checkDoc: (doc: unknown) => DocNode;
  /** Set while an operation spans several databases, so that files a mirrored relation writes are undone with it. */
  private journal: FileJournal | null = null;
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

  private relatedForSteps(source: DatabaseNote, steps: readonly DatabaseActionStep[]): Record<string, DatabaseDoc> {
    const docs = this.related(source);
    for (const step of steps) {
      if (step.type !== "add_row" || !step.databaseId || step.databaseId === "self" || Object.hasOwn(docs, step.databaseId)) continue;
      try {
        const target = this.get(step.databaseId);
        if (!target.archived && target.share?.space === source.share?.space) docs[step.databaseId] = target.database;
      } catch (e) {
        if (!(e instanceof EtudeError)) throw e;
      }
    }
    return docs;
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

  export(id: string, format = "csv", opts?: { viewId?: string }): string {
    const source = this.get(id);
    if (format === "json") return JSON.stringify(source.database, null, 2);
    if (format === "md") return databaseToMarkdown(source.database, (doc) => docToMarkdown(doc), this.related(source));
    if (format === "csv") return databaseToCsv(source.database, this.related(source), opts?.viewId ? { viewId: opts.viewId } : undefined);
    throw new EtudeError("a database exports as csv, md or json");
  }

  sanitizeImportedRelations(doc: DatabaseDoc, source?: { id?: string; space?: string }): DatabaseDoc {
    const copy = structuredClone(doc);
    for (const p of copy.properties) {
      if (p.type !== "relation" || (!p.inverseId && !p.inverseName) || !p.databaseId || p.databaseId === "self") continue;
      let keepInverse = false;
      try {
        const target = this.get(p.databaseId);
        if (!target.archived && target.share?.space === source?.space && !target.share?.readonly && !target.database.locked) {
          if (!p.inverseId) {
            keepInverse = true;
          } else {
            const inv = target.database.properties.find((x) => x.id === p.inverseId);
            if (!inv || (source?.id && inv.type === "relation" && inv.databaseId === source.id && (!inv.inverseId || inv.inverseId === p.id))) {
              keepInverse = true;
            }
          }
        }
      } catch {
        keepInverse = false;
      }
      if (!keepInverse) {
        delete p.inverseId;
        delete p.inverseName;
      }
    }
    return copy;
  }

  prepareImportedDatabase(raw: unknown, source?: { id?: string; space?: string }): DatabaseDoc {
    let parsed: unknown = raw;
    if (typeof raw === "string") {
      if (new TextEncoder().encode(raw).length > 16 * 1024 * 1024) throw new EtudeError("that database is too big (16 MB at most)", 413);
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new EtudeError("invalid database JSON");
      }
    }
    return this.sanitizeImportedRelations(checkDatabase(parsed, this.checkDoc), source);
  }

  private persistAtomic(
    mainId: string,
    mainOrig: DatabaseNote,
    mainNext: DatabaseDoc,
    base: string,
    externalWrites: readonly ExternalRowWrite[],
    actor: string | undefined,
    dry: boolean,
  ): Note {
    let workingMain = mainNext;
    const extQueue = new Map<string, ExternalRowWrite[]>();
    for (const write of externalWrites) {
      if (write.databaseId === mainId || write.databaseId === "self") {
        workingMain = addRow(workingMain, write.row, write.templateId, actor);
      } else {
        const list = extQueue.get(write.databaseId);
        if (list) list.push(write);
        else extQueue.set(write.databaseId, [write]);
      }
    }

    if (!extQueue.size) {
      if (dry) {
        const checked = checkDatabase(workingMain, this.checkDoc);
        prepareDatabase(checked, mainOrig.database);
        this.mirror(mainId, mainOrig.database, checked, true);
        return { ...mainOrig, database: checked };
      }
      return mainId.startsWith("fs:")
        ? this.e.folders.writePage(mainId, { database: workingMain }, { base })
        : this.e.notes.update(mainId, { database: workingMain, base });
    }

    // Pre-validate main and all external targets before writing anything.
    const checkedMain = checkDatabase(workingMain, this.checkDoc);
    prepareDatabase(checkedMain, mainOrig.database);
    this.mirror(mainId, mainOrig.database, checkedMain, true);
    const extOriginals = new Map<string, DatabaseNote>();
    for (const [extId, writes] of extQueue) {
      const orig = this.get(extId);
      if (orig.share?.space !== mainOrig.share?.space) throw new EtudeError("external row writes must stay within the same shared space", 409);
      if (orig.share?.readonly || orig.database.locked) throw new EtudeError("the target database is read-only or locked", 409);
      extOriginals.set(extId, orig);
      let extDoc = orig.database;
      for (const w of writes) extDoc = addRow(extDoc, w.row, w.templateId, actor);
      const checkedExt = checkDatabase(extDoc, this.checkDoc);
      prepareDatabase(checkedExt, orig.database);
      this.mirror(extId, orig.database, checkedExt, true);
    }

    if (dry) return { ...mainOrig, database: checkedMain };

    // Commit main + external writes inside one SQLite tx, restoring any fs: files if a later step fails.
    const writtenFs: FileJournal = new Map();
    const outer = this.journal;
    // Known before the first write: a mirror can reach any of these files ahead of its own turn.
    const originals = new Map([[mainId, mainOrig.database], ...[...extOriginals].map(([id, n]) => [id, n.database] as const)]);
    const wrote = (id: string, saved: Note) => writtenFs.set(id, {
      before: originals.get(id) ?? writtenFs.get(id)!.before, written: JSON.stringify(saved.database),
    });
    this.journal = writtenFs;
    try {
      let savedMain!: Note;
      this.e.db.tx(() => {
        if (mainId.startsWith("fs:")) {
          savedMain = this.e.folders.writePage(mainId, { database: checkedMain }, { base });
          wrote(mainId, savedMain);
        } else {
          savedMain = this.e.notes.update(mainId, { database: checkedMain, base });
        }
        for (const [extId, writes] of extQueue) {
          // Re-read after main write in case two-way relation mirroring already updated this target.
          const current = this.get(extId);
          let extDoc = current.database;
          for (const w of writes) extDoc = addRow(extDoc, w.row, w.templateId, actor);
          if (extId.startsWith("fs:")) {
            wrote(extId, this.e.folders.writePage(extId, { database: extDoc }, { base: current.updated }));
          } else {
            this.e.notes.update(extId, { database: extDoc, base: current.updated });
          }
        }
      });
      return savedMain;
    } catch (error) {
      const failures: unknown[] = [];
      for (const [target, { before, written }] of writtenFs) {
        try {
          const now = this.get(target);
          // Someone else has written it since: their version stays.
          if (JSON.stringify(now.database) !== written) continue;
          this.e.folders.writePage(target, { database: originals.get(target) ?? before }, { base: now.updated, mirrored: true });
        } catch (failure) {
          failures.push(failure);
        }
      }
      if (failures.length) throw new AggregateError([error, ...failures], "The change failed, and a file it wrote could not be put back");
      throw error;
    } finally {
      this.journal = outer;
    }
  }

  change(id: string, action: "button-run", input?: Input, key?: string, dry?: boolean): ButtonRunResponse;
  change(id: string, action: Exclude<DatabaseAction, "button-run">, input?: Input, key?: string, dry?: boolean): Note;
  change(id: string, action: DatabaseAction, input?: Input, key?: string, dry?: boolean): Note | ButtonRunResponse;
  change(id: string, action: DatabaseAction, input: Input = {}, key = "", dry = false): Note | ButtonRunResponse {
    const n = this.get(id);
    const d = n.database;
    const { templateId, base = n.updated, actor: rawActor, skipAutomations, ...data } = input;
    const actor = typeof rawActor === "string" && rawActor.trim() ? rawActor.trim() : undefined;
    if (templateId !== undefined && templateId !== null && typeof templateId !== "string") throw new EtudeError("expected a template id or null");
    if (typeof base !== "string" || base !== n.updated) throw new EtudeError("the database has changed since it was read", 409);

    if (action === "button-run") {
      const rowId = key || (typeof data.rowId === "string" && data.rowId !== "-" ? data.rowId : null);
      const rawProp = typeof data.propId === "string" ? data.propId : typeof data.propertyId === "string" ? data.propertyId : "";
      if (!rawProp) throw new EtudeError("give propId for the button property");
      const prop = d.properties.find((p) => p.id === rawProp) ?? d.properties.find((p) => p.name.toLowerCase() === rawProp.toLowerCase());
      if (!prop) throw new EtudeError(`no property with id "${rawProp.slice(0, 120)}"`, 404);
      if (prop.type !== "button") throw new EtudeError(`"${prop.name}" is not a button property`);
      const allSteps: DatabaseActionStep[] = [
        ...(prop.actions ?? []),
        ...(d.automations ?? []).flatMap((a) => a.actions),
      ];
      const databases = this.relatedForSteps(n, allSteps);
      const exec = executeSteps(d, rowId, prop.actions ?? [], {
        actor,
        confirmed: data.confirmed === true,
        databases,
        depth: 0,
      });
      if (exec.needsConfirmation) return { note: n, result: exec };

      // Buttons trigger local automations at depth 0; automations themselves run at depth 1 and never chain.
      let currentDoc = exec.doc;
      const createdRowIds = [...exec.createdRowIds];
      const externalWrites = [...exec.externalWrites];
      const notifications = [...exec.notifications];
      if (currentDoc.automations?.some((a) => a.enabled)) {
        const beforeById = new Map(d.rows.map((r) => [r.id, r]));
        const createdSet = new Set(exec.createdRowIds);
        for (const cid of exec.createdRowIds) {
          const auto = runAutomations(currentDoc, { type: "page_added", rowId: cid }, { actor, databases, depth: 0 });
          currentDoc = auto.doc;
          createdRowIds.push(...auto.createdRowIds);
          externalWrites.push(...auto.externalWrites);
          notifications.push(...auto.notifications);
        }
        for (const afterRow of exec.doc.rows) {
          if (createdSet.has(afterRow.id)) continue;
          const beforeRow = beforeById.get(afterRow.id);
          if (!beforeRow) continue;
          const changedProps = diffRowProps(beforeRow, afterRow);
          if (!changedProps.length) continue;
          const auto = runAutomations(currentDoc, { type: "property_edited", rowId: afterRow.id, changedProps, beforeRow }, { actor, databases, depth: 0 });
          currentDoc = auto.doc;
          createdRowIds.push(...auto.createdRowIds);
          externalWrites.push(...auto.externalWrites);
          notifications.push(...auto.notifications);
        }
      }
      const saved = this.persistAtomic(id, n, currentDoc, base, externalWrites, actor, dry);
      const finalResult: StepExecutionResult = {
        ...exec,
        doc: saved.database!,
        createdRowIds,
        externalWrites,
        notifications,
      };
      return { note: saved, result: finalResult };
    }

    if ((action === "row-add" || action === "row-edit") && data.title !== undefined) {
      if (data.props !== undefined && (!data.props || typeof data.props !== "object" || Array.isArray(data.props))) throw new EtudeError("expected a props object");
      data.props = { ...data.props, [d.properties.find((p) => p.type === "title")!.id]: data.title };
    }
    if (action === "prop-edit" && data.inverseId === null) data.inverseName = null;

    let externalWrites: ExternalRowWrite[] = [];
    const change = (): DatabaseDoc => {
      switch (action) {
        case "row-add": {
          let next = addRow(d, data, templateId, actor);
          const added = next.rows[next.rows.length - 1];
          if (added && skipAutomations !== true && next.automations?.some((a) => a.enabled)) {
            const databases = this.relatedForSteps(n, next.automations.flatMap((a) => a.actions));
            const auto = runAutomations(next, { type: "page_added", rowId: added.id }, { actor, databases, depth: 0 });
            next = auto.doc;
            externalWrites = auto.externalWrites;
          }
          return next;
        }
        case "row-edit": {
          const beforeRow = d.rows.find((r) => r.id === key);
          let next = editRow(d, key, data, actor);
          const afterRow = next.rows.find((r) => r.id === key);
          const changedProps = beforeRow && afterRow ? diffRowProps(beforeRow, afterRow) : [];
          if (beforeRow && changedProps.length && next.automations?.some((a) => a.enabled)) {
            const databases = this.relatedForSteps(n, next.automations.flatMap((a) => a.actions));
            const auto = runAutomations(next, { type: "property_edited", rowId: key, changedProps, beforeRow }, { actor, databases, depth: 0 });
            next = auto.doc;
            externalWrites = auto.externalWrites;
          }
          return next;
        }
        case "row-rm": return removeRow(d, key);
        case "prop-add": return addProperty(d, data);
        case "prop-edit": return editProperty(d, key, data);
        case "prop-rm": return removeProperty(d, key);
        case "prop-restore": return restoreProperty(d, key || String(data.id ?? ""));
        case "prop-purge": return purgeDeletedProperty(d, key || String(data.id ?? ""));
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
        case "import-json": {
          if (d.locked) throw new EtudeError("unlock the database before editing it", 409);
          const rawInput = data.database ?? data.json ?? (data.type === "database" ? data : undefined);
          if (rawInput === undefined) throw new EtudeError("give the database JSON to import");
          const mode = data.mode ?? "replace";
          if (mode !== "replace" && mode !== "merge") throw new EtudeError('import-json mode must be "replace" or "merge"');
          const checked = this.prepareImportedDatabase(rawInput, { id, space: n.share?.space });
          if (mode === "merge") return mergeDatabaseDocs(d, checked, this.checkDoc);
          const next = structuredClone(checked);
          next.nextUniqueId = Math.max(next.nextUniqueId, d.nextUniqueId);
          const existingById = new Map(d.rows.map((r) => [r.id, r]));
          const collideMap = new Map<string, string>();
          for (const row of next.rows) {
            const prev = existingById.get(row.id);
            if (prev && (prev.created !== row.created || prev.uniqueId !== row.uniqueId)) {
              const freshId = databaseId();
              collideMap.set(row.id, freshId);
              row.id = freshId;
            }
          }
          remapSelfRowRefs(next, collideMap);
          return checkDatabase(next, this.checkDoc);
        }
        case "verify-row": {
          const rowId = key || (typeof data.rowId === "string" ? data.rowId : "");
          if (!rowId) throw new EtudeError("row id is required");
          let propId = typeof data.propId === "string" ? data.propId : typeof data.propertyId === "string" ? data.propertyId : "";
          if (!propId) {
            const verProps = d.properties.filter((p) => p.type === "verification");
            if (verProps.length === 1) propId = verProps[0].id;
            else throw new EtudeError("give propId for the verification property");
          }
          if (data.state !== undefined && data.state !== "verified" && data.state !== "unverified") {
            throw new EtudeError('verification state must be "verified" or "unverified"');
          }
          const state = data.state ?? "verified";
          const days = data.days === undefined ? undefined : data.days === null ? null : typeof data.days === "number" ? data.days : (() => { throw new EtudeError("days must be a number or null"); })();
          const end = data.end === undefined ? undefined : data.end === null ? null : typeof data.end === "string" ? data.end : (() => { throw new EtudeError("end must be an ISO date or null"); })();
          const verifiedBy = typeof data.verifiedBy === "string" && data.verifiedBy.trim() ? data.verifiedBy.trim() : actor;
          const nowIso = typeof data.now === "string" ? data.now : undefined;
          const beforeRow = d.rows.find((r) => r.id === rowId);
          let next = verifyRow(d, rowId, propId, { state, verifiedBy, days, end, now: nowIso });
          const afterRow = next.rows.find((r) => r.id === rowId);
          const changedProps = beforeRow && afterRow ? diffRowProps(beforeRow, afterRow) : [];
          if (beforeRow && changedProps.length && next.automations?.some((a) => a.enabled)) {
            const databases = this.relatedForSteps(n, next.automations.flatMap((a) => a.actions));
            const auto = runAutomations(next, { type: "property_edited", rowId, changedProps, beforeRow }, { actor: verifiedBy, databases, depth: 0 });
            next = auto.doc;
            externalWrites = auto.externalWrites;
          }
          return next;
        }
        case "subitems-enable":
          return enableSubitems(d, {
            ...(typeof data.parent === "string" && data.parent.trim() ? { parent: data.parent.trim() } : {}),
            ...(typeof data.child === "string" && data.child.trim() ? { child: data.child.trim() } : {}),
          });
        case "subitems-disable":
          return disableSubitems(d);
        case "dependencies-enable": {
          if (data.shiftMode !== undefined && data.shiftMode !== "shift_overlapping" && data.shiftMode !== "shift_maintain_gap" && data.shiftMode !== "no_shift") {
            throw new EtudeError("shiftMode must be shift_overlapping, shift_maintain_gap or no_shift");
          }
          if (data.avoidWeekends !== undefined && typeof data.avoidWeekends !== "boolean") {
            throw new EtudeError("avoidWeekends must be true or false");
          }
          return enableDependencies(d, {
            ...(typeof data.blocking === "string" && data.blocking.trim() ? { blocking: data.blocking.trim() } : {}),
            ...(typeof data.blockedBy === "string" && data.blockedBy.trim() ? { blockedBy: data.blockedBy.trim() } : {}),
            ...(data.shiftMode !== undefined ? { shiftMode: data.shiftMode as DependenciesConfig["shiftMode"] } : {}),
            ...(data.avoidWeekends !== undefined ? { avoidWeekends: data.avoidWeekends } : {}),
          });
        }
        case "dependencies-disable":
          return disableDependencies(d);
        case "automation-add": {
          if (d.locked) throw new EtudeError("unlock the database before editing it", 409);
          const candidate = { id: typeof data.id === "string" && data.id ? data.id : databaseId(), enabled: true, ...data };
          return checkDatabase({ ...d, automations: [...(d.automations ?? []), candidate] }, this.checkDoc);
        }
        case "automation-edit": {
          if (d.locked) throw new EtudeError("unlock the database before editing it", 409);
          const list = d.automations ?? [];
          const prev = list.find((a) => a.id === key);
          if (!prev) throw new EtudeError(`no automation with id "${String(key).slice(0, 120)}"`, 404);
          const merged: Record<string, unknown> = { ...prev, ...data, id: key };
          if (merged.viewId === null) delete merged.viewId;
          if (merged.lastError === null) delete merged.lastError;
          return checkDatabase({ ...d, automations: list.map((a) => a === prev ? merged : a) }, this.checkDoc);
        }
        case "automation-rm": {
          if (d.locked) throw new EtudeError("unlock the database before editing it", 409);
          const list = d.automations ?? [];
          if (!list.some((a) => a.id === key)) throw new EtudeError(`no automation with id "${String(key).slice(0, 120)}"`, 404);
          const remaining = list.filter((a) => a.id !== key);
          const next: DatabaseDoc = { ...d };
          if (remaining.length) next.automations = remaining;
          else delete next.automations;
          return next;
        }
        case "edit": {
          for (const k of Object.keys(data)) if (!EDIT_KEYS.has(k)) throw new EtudeError(`unknown database setting "${k}"`);
          if (d.locked && data.locked !== false) throw new EtudeError("unlock the database before editing it", 409);
          const next: Record<string, unknown> = { ...d };
          for (const [k, v] of Object.entries(data)) {
            if (v === null && OPTIONAL_EDIT_KEYS.has(k)) delete next[k];
            else next[k] = v;
          }
          return checkDatabase(next, this.checkDoc);
        }
        default: throw new EtudeError("unknown database operation");
      }
    };
    const database = change();
    return this.persistAtomic(id, n, database, base, externalWrites, actor, dry);
  }

  /** Local ids include the path. Move references with a renamed file, including files inside a moved directory. */
  moved(moves: readonly FileMove[]) {
    const notes = this.e.notes;
    const { db } = this.e;
    // "0" sorts right after "/", so the range is every path inside a folder and note_links_to can find it.
    const referring = new Set(moves.flatMap(([from]) =>
      db.all<{ from_id: string }>("SELECT from_id FROM note_links WHERE to_id = ? OR (to_id > ? AND to_id < ?)", from, from + "/", from + "0").map((r) => r.from_id)));
    if (referring.size) db.tx(() => {
      for (const id of referring) {
        const n = notes.get(id);
        if (n.share || n.archived) continue;
        const patch = followMoves(n, moves);
        if (patch) notes.update(n.id, patch, { relocating: true });
      }
    });
    this.e.folders.followDatabaseMove(moves);
  }

  mirror(id: string, before: DatabaseDoc | null, after: DatabaseDoc, dry = false) {
    if (![...(before?.properties ?? []), ...after.properties].some((p) => p.inverseId)) return;
    const source = { ...this.get(id), database: after };
    const originals = new Map<string, DatabaseNote>([[id, source]]);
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
    const written = new Map<string, Note>();
    try {
      this.e.db.tx(() => {
        for (const [target, database] of changes) {
          const base = originals.get(target)!.updated;
          if (target.startsWith("fs:")) {
            written.set(target, this.e.folders.writePage(target, { database }, { base, mirrored: true }));
          } else this.e.notes.update(target, { database, base }, { mirrored: true });
        }
      });
    } catch (error) {
      for (const [target, { updated: base }] of written) this.e.folders.writePage(target, { database: originals.get(target)!.database }, { base, mirrored: true });
      throw error;
    }
    for (const [target, saved] of written) {
      this.journal?.set(target, { before: this.journal.get(target)?.before ?? originals.get(target)!.database, written: JSON.stringify(saved.database) });
    }
  }
}
