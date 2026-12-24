import { blankPage } from "./database-starters.ts";
import {
  type AutomationTrigger, type CellValue, type DatabaseAutomation, type DatabaseDoc, type DatabaseProperty, type DatabaseRow,
  type DatabaseTemplate, type DeletedPropertyEntry, type DependenciesConfig, isComputed, type PageLayoutConfig,
  type PageLayoutSection, type RowPage,
} from "./database-types.ts";
import {
  actionStepOf, actorOf, bool, cellOf, counter, coverOf, fail, finite, idOf, isDatabaseDate, isNonEmptyCellValue, list,
  MAX_DELETED_PROPERTIES, MAX_ROWS, nameOf, oneOf, optionMap, personOf, propertyOf, record, string, strings, unique,
} from "./database-validate-values.ts";
import { checkDatabaseView, FILTER_OPERATORS, filterValueOf } from "./database-validate-views.ts";
import { EtudeError } from "./errors.ts";
import type { DocNode } from "./notes-md.ts";

type CheckDoc = (raw: unknown) => DocNode;

export function propsReader(properties: DatabaseProperty[], names = false) {
  const ids = new Map(properties.map((p) => [p.id, p]));
  const byName = names && new Map(properties.map((p) => [p.name.toLowerCase(), p]));
  const options = new Map<string, ReturnType<typeof optionMap>>();
  return (raw: unknown): Record<string, CellValue> => {
    const props: Record<string, CellValue> = {};
    for (const [k, v] of Object.entries(record(raw, "row properties"))) {
      const p = ids.get(k) ?? (byName && byName.get(k.toLowerCase()));
      if (!p) fail(`unknown property "${k.slice(0, 100)}"`);
      if (Object.hasOwn(props, p.id)) fail(`duplicate property "${p.name}"`);
      if (p.options && !options.has(p.id)) options.set(p.id, optionMap(p));
      props[p.id] = cellOf(p, v, options.get(p.id) ?? idOf);
    }
    return props;
  };
}

function pageOf(r: Record<string, unknown>, propsOf: ReturnType<typeof propsReader>, checkDoc: CheckDoc): RowPage {
  return {
    id: idOf(r.id), icon: r.icon == null ? null : string(r.icon, "icon", 120), cover: coverOf(r.cover),
    props: propsOf(r.props ?? {}), doc: checkDoc(r.doc ?? blankPage()),
  };
}

function timestamp(x: unknown) {
  if (!isDatabaseDate(x) || x.length <= 10) fail("expected an ISO timestamp");
  return x;
}

export function checkProperties(properties: DatabaseProperty[]) {
  unique(properties, "property");
  if (properties.filter((p) => p.type === "title").length !== 1) fail("a database has exactly one title property");
  for (const p of properties) {
    if (p.type === "rollup" && p.relationId && !properties.some((rel) => rel.type === "relation" && rel.id === p.relationId)) fail("a rollup needs a relation property");
    if (p.type === "verification" && p.ownerPropertyId && !properties.some((owner) => owner.id === p.ownerPropertyId && ["person", "created_by", "last_edited_by"].includes(owner.type))) {
      fail("a verification owner must reference a person, created_by or last_edited_by property");
    }
  }
}

export function checkTemplates(templates: DatabaseTemplate[]) {
  if (templates.filter((t) => t.isDefault).length > 1) fail("only one default row template is allowed");
  return unique(templates, "template");
}

function pageLayoutOf(raw: unknown, propertyId: (v: unknown) => string): PageLayoutConfig {
  const pl = record(raw, "page layout");
  const out: PageLayoutConfig = {};
  if (pl.pinned !== undefined) out.pinned = strings(pl.pinned, "pinned properties").map(propertyId);
  if (pl.visibility !== undefined) {
    out.visibility = Object.fromEntries(
      Object.entries(record(pl.visibility, "property visibility")).map(([k, v]) => [
        propertyId(k),
        oneOf(v, ["always", "hide_when_empty", "always_hide"], "property visibility"),
      ]),
    );
  }
  if (pl.sections !== undefined) {
    out.sections = unique(list(pl.sections, "page layout sections", 64).map((rawSection) => {
      const s = record(rawSection, "page layout section");
      const section: PageLayoutSection = {
        id: idOf(s.id),
        name: nameOf(s.name, "section name"),
        propertyIds: strings(s.propertyIds, "section properties").map(propertyId),
      };
      if (s.collapsed !== undefined) section.collapsed = bool(s.collapsed);
      return section;
    }), "page layout section", false);
  }
  if (pl.modules !== undefined) out.modules = [...new Set(list(pl.modules, "page layout modules", 32).map((m) => string(m, "module", 64)))];
  if (pl.detailsPanel !== undefined) out.detailsPanel = bool(pl.detailsPanel);
  if (pl.backlinks !== undefined) out.backlinks = oneOf(pl.backlinks, ["always", "hover", "off"], "backlinks");
  if (pl.fullWidth !== undefined) out.fullWidth = bool(pl.fullWidth);
  if (pl.showPropertyIcons !== undefined) out.showPropertyIcons = bool(pl.showPropertyIcons);
  if (pl.subitemsDisplay !== undefined) out.subitemsDisplay = oneOf(pl.subitemsDisplay, ["section", "property", "off"], "subitemsDisplay");
  if (pl.structure !== undefined) out.structure = oneOf(pl.structure, ["simple", "tabbed"], "page layout structure");
  return out;
}

function automationOf(raw: unknown, propertyId: (v: unknown) => string, viewIds: ReadonlySet<string>): DatabaseAutomation {
  const a = record(raw, "automation");
  const triggers = list(a.triggers, "automation triggers", 16).map((rawTrigger): AutomationTrigger => {
    const t = record(rawTrigger, "automation trigger");
    const type = oneOf(t.type, ["page_added", "property_edited"], "trigger type");
    if (type === "page_added") return { type };
    const out: Extract<AutomationTrigger, { type: "property_edited" }> = { type };
    if (t.propertyId !== undefined && t.propertyId !== null && t.propertyId !== "") out.propertyId = propertyId(t.propertyId);
    if (t.operator !== undefined && t.operator !== null && t.operator !== "") {
      const op = oneOf(t.operator, FILTER_OPERATORS, "trigger operator");
      out.operator = op;
      if (t.value !== undefined) out.value = filterValueOf(op, t.value);
    } else if (t.value !== undefined) {
      out.value = filterValueOf("is", t.value);
    }
    return out;
  });
  const actions = list(a.actions, "automation actions", 32).map(actionStepOf);
  const out: DatabaseAutomation = { id: idOf(a.id), name: nameOf(a.name, "automation name"), enabled: bool(a.enabled), triggers, actions };
  if (a.viewId !== undefined && a.viewId !== null && a.viewId !== "") {
    const vid = idOf(a.viewId);
    if (!viewIds.has(vid)) fail(`unknown view "${vid}" in automation`);
    out.viewId = vid;
  }
  if (a.triggerMatch !== undefined) out.triggerMatch = oneOf(a.triggerMatch, ["any", "all"], "triggerMatch");
  if (a.lastError !== undefined && a.lastError !== null && a.lastError !== "") out.lastError = string(a.lastError, "lastError", 1000);
  return out;
}

/** Validate the full scene at every persistence boundary, including row/template documents. */
export function checkDatabase(raw: unknown, checkDoc: CheckDoc): DatabaseDoc {
  const d = record(raw, "database");
  if (d.type !== "database" || d.version !== 1) fail("expected a database, version 1");
  if (new TextEncoder().encode(JSON.stringify(d)).length > 16 * 1024 * 1024) throw new EtudeError("that database is too big (16 MB at most)", 413);
  const properties = list(d.properties, "properties", 512).map(propertyOf);
  checkProperties(properties);
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const propertyId = (x: unknown) => propMap.get(idOf(x))?.id ?? fail(`unknown property "${x}"`);
  const selfRelationId = (x: unknown, what: string) => {
    const id = propertyId(x);
    const prop = propMap.get(id)!;
    if (prop.type !== "relation" || (prop.databaseId && prop.databaseId !== "self")) fail(`${what} must reference a self-relation property`);
    return id;
  };
  const propsOf = propsReader(properties);
  const views = unique(list(d.views, "views", 256).map((v) => checkDatabaseView(v, properties)), "view", false);
  if (!views.length) fail("keep at least one database view");
  const viewIds = new Set(views.map((v) => v.id));
  const templates = checkTemplates(list(d.templates ?? [], "templates", 256).map((rawTemplate) => {
    const t = record(rawTemplate, "template");
    return { ...pageOf(t, propsOf, checkDoc), name: nameOf(t.name, "template name"), ...(t.isDefault !== undefined && { isDefault: bool(t.isDefault) }) };
  }));
  const numbers = new Set<number>();
  const nextUniqueId = counter(d.nextUniqueId);
  const rows = unique(list(d.rows, "rows", MAX_ROWS).map((rawRow) => {
    const r = record(rawRow, "row");
    const uniqueId = counter(r.uniqueId);
    if (numbers.has(uniqueId) || uniqueId >= nextUniqueId) fail("row numbers must be unique and below nextUniqueId");
    numbers.add(uniqueId);
    const row: DatabaseRow = {
      ...pageOf(r, propsOf, checkDoc), uniqueId, created: timestamp(r.created), updated: timestamp(r.updated),
      order: finite(r.order), archived: bool(r.archived),
    };
    if (r.createdBy !== undefined && r.createdBy !== null && r.createdBy !== "") row.createdBy = actorOf(r.createdBy, "createdBy");
    if (r.updatedBy !== undefined && r.updatedBy !== null && r.updatedBy !== "") row.updatedBy = actorOf(r.updatedBy, "updatedBy");
    return row;
  }), "row");
  const out: DatabaseDoc = { type: "database", version: 1, description: string(d.description ?? "", "description"), properties, views, rows, templates, nextUniqueId };
  if (d.activeViewId !== undefined) out.activeViewId = views.find((v) => v.id === d.activeViewId)?.id ?? fail("unknown active view");
  if (d.locked !== undefined) out.locked = bool(d.locked);
  if (d.people !== undefined) out.people = unique(list(d.people, "people", 500).map(personOf), "person", false);
  if (d.subitems !== undefined && d.subitems !== null) {
    const sub = record(d.subitems, "subitems");
    const parentPropertyId = selfRelationId(sub.parentPropertyId, "parentPropertyId");
    const childPropertyId = selfRelationId(sub.childPropertyId, "childPropertyId");
    if (parentPropertyId === childPropertyId) fail("subitems parent and child properties must be distinct");
    out.subitems = { enabled: bool(sub.enabled), parentPropertyId, childPropertyId };
  }
  if (d.dependencies !== undefined && d.dependencies !== null) {
    const dep = record(d.dependencies, "dependencies");
    const blockingPropertyId = selfRelationId(dep.blockingPropertyId, "blockingPropertyId");
    const blockedByPropertyId = selfRelationId(dep.blockedByPropertyId, "blockedByPropertyId");
    if (blockingPropertyId === blockedByPropertyId) fail("dependencies blocking and blockedBy properties must be distinct");
    const dependencies: DependenciesConfig = {
      enabled: bool(dep.enabled),
      blockingPropertyId,
      blockedByPropertyId,
      shiftMode: oneOf(dep.shiftMode, ["shift_overlapping", "shift_maintain_gap", "no_shift"], "dependency shiftMode"),
    };
    if (dep.avoidWeekends !== undefined) dependencies.avoidWeekends = bool(dep.avoidWeekends);
    out.dependencies = dependencies;
  }
  if (d.automations !== undefined) {
    out.automations = unique(list(d.automations, "automations", 64).map((a) => automationOf(a, propertyId, viewIds)), "automation", false);
  }
  if (d.pageLayout !== undefined && d.pageLayout !== null) out.pageLayout = pageLayoutOf(d.pageLayout, propertyId);
  if (d.deletedProperties !== undefined) {
    const rowIds = new Set(rows.map((r) => r.id));
    out.deletedProperties = list(d.deletedProperties, "deleted properties", MAX_DELETED_PROPERTIES).map((rawEntry) => {
      const e = record(rawEntry, "deleted property");
      const property = propertyOf(e.property);
      if (property.type === "title") fail("the title property cannot be in deletedProperties");
      const entry: DeletedPropertyEntry = { property, deletedAt: timestamp(e.deletedAt) };
      if (e.values !== undefined && e.values !== null && typeof e.values === "object" && !Array.isArray(e.values) && !isComputed(property.type)) {
        const optFn = property.options ? optionMap(property) : idOf;
        const values: Record<string, CellValue> = {};
        for (const [rowId, rawVal] of Object.entries(e.values as Record<string, unknown>)) {
          if (!rowIds.has(rowId) || !isNonEmptyCellValue(rawVal as CellValue | undefined)) continue;
          try {
            const checked = cellOf(property, rawVal, optFn);
            if (isNonEmptyCellValue(checked)) values[rowId] = checked;
          } catch {
            // Skip invalid or corrupt stashed cell entries so legacy/corrupt documents still load.
          }
        }
        if (Object.keys(values).length) entry.values = values;
      }
      return entry;
    });
  }
  return out;
}
