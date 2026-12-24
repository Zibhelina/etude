import { renameFormulaProperty } from "./database-formula.ts";
import { nextRowUpdated, requireId, uniquePropertyName, writable } from "./database-rows.ts";
import {
  type AutomationTrigger, type CellValue, type ConditionalColorRule, type DatabaseActionStep, type DatabaseAutomation,
  type DatabaseDoc, type DatabaseFilter, databaseId, type DatabaseOption, type DatabaseProperty, type DatabaseView,
  type DeletedPropertyEntry, isComputed, type PageLayoutConfig, type RowPage,
} from "./database-types.ts";
import {
  cellOf, fail, idOf, isDatabaseDate, isNonEmptyCellValue, MAX_DELETED_PROPERTIES, now, optionMap, propertyOf,
} from "./database-validate-values.ts";
import { checkProperties } from "./database-validate.ts";
import { EtudeError } from "./errors.ts";

function withoutFilter(f: DatabaseFilter, id: string): DatabaseFilter | undefined {
  if ("propertyId" in f) return f.propertyId === id ? undefined : f;
  const rules = f.rules.flatMap((r) => withoutFilter(r, id) ?? []);
  return rules.length ? { op: f.op, rules } : undefined;
}

function withoutProperty(view: DatabaseView, id: string, removed: boolean): DatabaseView {
  const v = structuredClone(view);
  if (v.group?.propertyId === id) delete v.group;
  if (v.subgroup?.propertyId === id) delete v.subgroup;
  if (v.dateId === id) delete v.dateId;
  if (v.endDateId === id) delete v.endDateId;
  if (v.arrowsBy === id) delete v.arrowsBy;
  if (v.calculations) delete v.calculations[id];
  if (v.filter) {
    const filter = withoutFilter(v.filter, id);
    if (filter) v.filter = filter;
    else delete v.filter;
  }
  if (v.conditionalColors) {
    const cleaned: ConditionalColorRule[] = [];
    for (const rule of v.conditionalColors) {
      if (rule.propertyId === id) continue;
      const nextRule = { ...rule };
      if (nextRule.filter) {
        const filter = withoutFilter(nextRule.filter, id);
        if (filter) nextRule.filter = filter;
        else {
          delete nextRule.filter;
          if (!nextRule.matchOptionColors && !nextRule.propertyId) continue;
        }
      }
      cleaned.push(nextRule);
    }
    if (cleaned.length) v.conditionalColors = cleaned;
    else delete v.conditionalColors;
  }
  if (v.chart) {
    if (v.chart.xPropertyId === id) delete v.chart.xPropertyId;
    if (v.chart.yPropertyId === id) delete v.chart.yPropertyId;
    if (v.chart.stackPropertyId === id) delete v.chart.stackPropertyId;
  }
  if (v.form) {
    v.form.questions = v.form.questions
      .filter((q) => !removed || q.propertyId !== id)
      .map((q) => {
        if (q.showWhen?.propertyId !== id) return q;
        const copy = { ...q };
        delete copy.showWhen;
        return copy;
      });
  }
  if (removed) {
    if (v.hidden) v.hidden = v.hidden.filter((k) => k !== id);
    if (v.propertyOrder) v.propertyOrder = v.propertyOrder.filter((k) => k !== id);
    if (v.tableProperties) v.tableProperties = v.tableProperties.filter((k) => k !== id);
    if (v.widths) delete v.widths[id];
    if (v.sorts) v.sorts = v.sorts.filter((s) => s.propertyId !== id);
    if (v.subtasks?.toggleColumnId === id) delete v.subtasks.toggleColumnId;
  }
  return v;
}

const TEXT_TYPES = ["text", "url", "phone", "email"];

function migratedValue(old: DatabaseProperty, p: DatabaseProperty, value: CellValue): CellValue {
  if (value == null) return null;
  if (p.type === old.type) {
    if (p.type === "relation" && (old.databaseId ?? "self") !== (p.databaseId ?? "self")) return [];
    if ((p.type === "relation" || p.type === "person") && p.limit === 1 && Array.isArray(value) && value.length > 1) return value.slice(0, 1);
    if (p.type === "number" && typeof value === "number") {
      let n = value;
      if (p.numberMin !== undefined && n < p.numberMin) n = p.numberMin;
      if (p.numberMax !== undefined && n > p.numberMax) n = p.numberMax;
      return n;
    }
    if (!p.options) return value;
    const present = (id: CellValue) => p.options?.some((o) => o.id === id);
    return Array.isArray(value) ? value.filter(present) : present(value) ? value : null;
  }
  const stringOf = (id: string) => old.options?.find((o) => o.id === id)?.name ?? id;
  const text = Array.isArray(value)
    ? value.map(stringOf).join(", ")
    : typeof value === "object"
      ? ("state" in value ? value.state : value.start)
      : stringOf(String(value));
  if (TEXT_TYPES.includes(p.type)) return text;
  if (p.type === "number" && text.trim() && Number.isFinite(Number(text))) {
    let n = Number(text);
    if (p.numberMin !== undefined && n < p.numberMin) n = p.numberMin;
    if (p.numberMax !== undefined && n > p.numberMax) n = p.numberMax;
    return n;
  }
  if (p.type === "date" && isDatabaseDate(text)) return { start: text };
  if (p.type === "checkbox" && /^(?:true|false|0|1)$/i.test(text)) return /^(?:true|1)$/i.test(text);
  if (p.type === "person") {
    const items = [...new Set(text.split(",").map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 128))];
    return p.limit === 1 ? items.slice(0, 1) : items;
  }
  if (p.type === "verification") {
    return /^(?:verified|true|1)$/i.test(text.trim()) ? { state: "verified" } : { state: "unverified" };
  }
  if (p.options) {
    const choices = p.options.filter((o) => o.name === text || o.id === value || Array.isArray(value) && value.includes(o.id));
    return p.type === "multi_select" ? choices.map((o) => o.id) : choices[0]?.id ?? null;
  }
  return null;
}

function cleanPageLayout(layout: PageLayoutConfig, id: string): PageLayoutConfig {
  const next = structuredClone(layout);
  if (next.pinned) next.pinned = next.pinned.filter((k) => k !== id);
  if (next.visibility) delete next.visibility[id];
  if (next.sections) next.sections = next.sections.map((s) => ({ ...s, propertyIds: s.propertyIds.filter((k) => k !== id) }));
  return next;
}

/** Drops the values steps set on this database's properties that `keep` refuses. Another database's keys are its own. */
function cleanActions(steps: DatabaseActionStep[], keep: (key: string) => boolean): DatabaseActionStep[] {
  return steps.map((step) => {
    if ((step.type !== "edit_row" && step.type !== "add_row") || !step.props) return step;
    if (step.type === "add_row" && step.databaseId && step.databaseId !== "self") return step;
    const entries = Object.entries(step.props);
    const kept = entries.filter(([key]) => keep(key));
    return kept.length === entries.length ? step : { ...step, props: Object.fromEntries(kept) };
  });
}

/** Whether a step's key (an id, or a name in any case) names one of these properties, and one that can be written. */
function writableKeys(properties: DatabaseProperty[]): (key: string) => boolean {
  const open = properties.filter((p) => !isComputed(p.type));
  const ids = new Set(open.map((p) => p.id)), names = new Set(open.map((p) => p.name.toLowerCase()));
  return (key) => ids.has(key) || names.has(key.toLowerCase());
}

function cleanAutomations(automations: DatabaseAutomation[], id: string, removed: boolean, keep: (key: string) => boolean): DatabaseAutomation[] {
  return automations.map((auto) => {
    const triggers = auto.triggers.flatMap((t): AutomationTrigger[] => {
      if (t.type !== "property_edited" || t.propertyId !== id) return [t];
      if (removed) return [];
      return [{ type: "property_edited", propertyId: id }];
    });
    const actions = cleanActions(auto.actions, keep);
    const disabled = removed && auto.triggers.length > 0 && triggers.length === 0;
    return { ...auto, triggers, actions, ...(disabled ? { enabled: false } : {}) };
  });
}

function replaceProperty(db: DatabaseDoc, old: DatabaseProperty, next?: DatabaseProperty): DatabaseDoc {
  writable(db);
  if ((old.type === "title") !== (next?.type === "title")) fail("the title property can only be renamed");
  const changedType = old.type !== next?.type || old.type === "relation" && (old.databaseId ?? "self") !== (next?.databaseId ?? "self");
  const stableIds = new Set(db.properties.map((p) => p.id));
  const properties = db.properties.filter((p) => p !== old || next).map((p) => {
    if (p === old && next) return next;
    if (next && old.name !== next.name && p.type === "formula" && p.formula) {
      return { ...p, formula: renameFormulaProperty(p.formula, old.name, stableIds.has(next.name) ? next.id : next.name, stableIds) };
    }
    if (changedType && p.type === "rollup" && p.relationId === old.id) {
      const copy = { ...p };
      delete copy.relationId;
      delete copy.targetId;
      return copy;
    }
    if (changedType && p.type === "verification" && p.ownerPropertyId === old.id) {
      const copy = { ...p };
      delete copy.ownerPropertyId;
      return copy;
    }
    return p;
  });
  checkProperties(properties);
  // A step that sets a property nobody can write any more would stop its button or automation from running at all.
  const gone = !next || (changedType && isComputed(next.type));
  // A key is read as an id before it's read as a name.
  const keep = (key: string) => !gone ||
    (key !== old.id && (stableIds.has(key) || key.toLowerCase() !== old.name.toLowerCase()));
  if (gone) {
    properties.forEach((p, i) => {
      if (p.type === "button" && p.actions) properties[i] = { ...p, actions: cleanActions(p.actions, keep) };
    });
  }
  const stamp = now();
  function migrate<T extends RowPage>(page: T): T {
    const value = page.props[old.id];
    if (value === undefined) return page;
    const props = { ...page.props };
    if (!next || isComputed(next.type)) delete props[old.id];
    else {
      const migrated = migratedValue(old, next, value);
      if (
        value === migrated
        || (Array.isArray(value) && Array.isArray(migrated) && value.length === migrated.length && value.every((x, i) => x === migrated[i]) && !changedType)
      ) return page;
      props[old.id] = migrated;
    }
    return { ...page, props, ...("updated" in page && { updated: stamp }) };
  }
  const views = changedType ? db.views.map((v) => withoutProperty(v, old.id, !next)) : db.views;
  const out: DatabaseDoc = { ...db, properties, views, rows: db.rows.map(migrate), templates: db.templates.map(migrate) };
  if (changedType && out.subitems && (out.subitems.parentPropertyId === old.id || out.subitems.childPropertyId === old.id)) {
    delete out.subitems;
  }
  if (changedType && out.dependencies && (out.dependencies.blockingPropertyId === old.id || out.dependencies.blockedByPropertyId === old.id)) {
    delete out.dependencies;
  }
  if (changedType && out.automations) {
    out.automations = cleanAutomations(out.automations, old.id, !next, keep);
  }
  if (!next && out.pageLayout) {
    out.pageLayout = cleanPageLayout(out.pageLayout, old.id);
  }
  if (!next) {
    const prior = (db.deletedProperties ?? []).filter((entry) => entry.property.id !== old.id);
    const stashedValues: Record<string, CellValue> = {};
    if (!isComputed(old.type)) {
      for (const row of db.rows) {
        const val = row.props[old.id];
        if (isNonEmptyCellValue(val)) stashedValues[row.id] = structuredClone(val);
      }
    }
    const entry: DeletedPropertyEntry = {
      property: structuredClone(old),
      deletedAt: stamp,
      ...(Object.keys(stashedValues).length ? { values: stashedValues } : {}),
    };
    out.deletedProperties = [...prior, entry].slice(-MAX_DELETED_PROPERTIES);
  }
  return out;
}

/** Granular edits may supply new options without an id. Never allocate ids while replaying a complete scene. */
type PropertyInput = Omit<Partial<DatabaseProperty>, "options"> & { options?: (Partial<DatabaseOption> & { name: string })[] };

function propertyForEdit(input: PropertyInput, old?: DatabaseProperty) {
  const options = Array.isArray(input.options) ? input.options.map((o) => {
    if (!o || typeof o !== "object" || o.id !== undefined) return o;
    const same = old?.options?.find((item) => item.name === o.name);
    return { ...o, id: same?.id ?? databaseId() };
  }) : input.options;
  const merged: Record<string, unknown> = { ...old, ...input, ...(options !== undefined && { options }), id: old?.id ?? input.id ?? databaseId() };
  if (typeof merged.defaultOptionId === "string" && Array.isArray(merged.options) && !merged.options.some((o) => o && typeof o === "object" && (o as { id?: unknown }).id === merged.defaultOptionId)) {
    delete merged.defaultOptionId;
  }
  return propertyOf(merged);
}

export function addProperty(db: DatabaseDoc, input: PropertyInput): DatabaseDoc {
  writable(db);
  const property = propertyForEdit(input);
  const properties = [...db.properties, property];
  checkProperties(properties);
  return { ...db, properties };
}

export function editProperty(db: DatabaseDoc, id: string, patch: PropertyInput): DatabaseDoc {
  const old = requireId(db.properties, id, "property");
  return replaceProperty(db, old, propertyForEdit(patch, old));
}

export function removeProperty(db: DatabaseDoc, id: string): DatabaseDoc {
  return replaceProperty(db, requireId(db.properties, id, "property"));
}

export function restoreProperty(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  const deleted = db.deletedProperties ?? [];
  const entry = deleted.find((e) => e.property.id === id);
  if (!entry) throw new EtudeError(`no deleted property with id "${String(id).slice(0, 120)}"`, 404);
  const prop = structuredClone(entry.property);
  if (db.properties.some((p) => p.id === prop.id)) prop.id = databaseId();
  prop.name = uniquePropertyName(db, prop.name);
  if (prop.type === "relation") {
    delete prop.inverseId;
    delete prop.inverseName;
  }
  if (prop.type === "rollup" && prop.relationId && !db.properties.some((p) => p.type === "relation" && p.id === prop.relationId)) {
    delete prop.relationId;
    delete prop.targetId;
  }
  if (prop.type === "verification" && prop.ownerPropertyId && !db.properties.some((p) => p.id === prop.ownerPropertyId && ["person", "created_by", "last_edited_by"].includes(p.type))) {
    delete prop.ownerPropertyId;
  }
  // Its steps may set properties deleted since.
  if (prop.type === "button" && prop.actions) prop.actions = cleanActions(prop.actions, writableKeys(db.properties));
  const restoredProp = propertyOf(prop);
  const properties = [...db.properties, restoredProp];
  checkProperties(properties);
  const remaining = deleted.filter((e) => e !== entry);
  let rows = db.rows;
  if (entry.values && !isComputed(restoredProp.type)) {
    const optFn = restoredProp.options ? optionMap(restoredProp) : idOf;
    let restoredAny = false;
    const nextRows = db.rows.map((row) => {
      if (row.props[restoredProp.id] !== undefined || !Object.hasOwn(entry.values!, row.id)) return row;
      const rawVal = entry.values![row.id];
      if (!isNonEmptyCellValue(rawVal)) return row;
      try {
        const checked = cellOf(restoredProp, rawVal, optFn);
        if (!isNonEmptyCellValue(checked)) return row;
        restoredAny = true;
        return {
          ...row,
          props: { ...row.props, [restoredProp.id]: structuredClone(checked) },
          updated: nextRowUpdated(row.updated),
        };
      } catch {
        return row;
      }
    });
    if (restoredAny) rows = nextRows;
  }
  const next: DatabaseDoc = { ...db, properties, rows };
  if (remaining.length) next.deletedProperties = remaining;
  else delete next.deletedProperties;
  return next;
}

export function purgeDeletedProperty(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  const deleted = db.deletedProperties ?? [];
  const entry = deleted.find((e) => e.property.id === id);
  if (!entry) throw new EtudeError(`no deleted property with id "${String(id).slice(0, 120)}"`, 404);
  const remaining = deleted.filter((e) => e !== entry);
  const next: DatabaseDoc = { ...db };
  if (remaining.length) next.deletedProperties = remaining;
  else delete next.deletedProperties;
  return next;
}
