import { requireId, styleOf, writable } from "./database-rows.ts";
import { type DatabaseDoc, databaseId, type DatabaseTemplate, type DatabaseView, LAYOUTS } from "./database-types.ts";
import { bool, fail, idOf, nameOf, oneOf, unique } from "./database-validate-values.ts";
import { checkDatabaseView } from "./database-validate-views.ts";
import { checkTemplates, propsReader } from "./database-validate.ts";

export function addView(db: DatabaseDoc, input: Partial<DatabaseView>): DatabaseDoc {
  writable(db);
  const layout = oneOf(input.layout ?? "table", LAYOUTS, "layout");
  const defaults = { layout, name: layout[0].toUpperCase() + layout.slice(1) };
  const view = checkDatabaseView({ ...defaults, ...input, id: input.id ?? databaseId() }, db.properties);
  return { ...db, views: unique([...db.views, view], "view", false), activeViewId: view.id };
}

export function editView(db: DatabaseDoc, id: string, patch: Partial<DatabaseView>): DatabaseDoc {
  writable(db);
  const old = requireId(db.views, id, "view");
  const view = checkDatabaseView({ ...old, ...patch, id }, db.properties);
  return { ...db, views: db.views.map((v) => v === old ? view : v) };
}

export function removeView(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  requireId(db.views, id, "view");
  if (db.views.length === 1) fail("keep at least one database view");
  const views = db.views.filter((v) => v.id !== id);
  const automations = db.automations?.map((a) => {
    if (a.viewId !== id) return a;
    const copy = { ...a };
    delete copy.viewId;
    return copy;
  });
  return {
    ...db,
    views,
    ...(db.activeViewId === id && { activeViewId: views[0].id }),
    ...(automations !== undefined && { automations }),
  };
}

function setTemplate(db: DatabaseDoc, old: DatabaseTemplate | undefined, input: Partial<DatabaseTemplate>): DatabaseDoc {
  writable(db);
  const t: DatabaseTemplate = {
    id: idOf(old?.id ?? input.id ?? databaseId()), name: nameOf(input.name ?? old?.name, "template name"),
    ...styleOf(input, old), props: { ...old?.props, ...propsReader(db.properties, true)(input.props ?? {}) },
    isDefault: bool(input.isDefault ?? old?.isDefault ?? false),
  };
  const templates = db.templates.map((item) => item === old ? t : t.isDefault && item.isDefault ? { ...item, isDefault: false } : item);
  if (!old) templates.push(t);
  return { ...db, templates: checkTemplates(templates) };
}

export function addTemplate(db: DatabaseDoc, input: Partial<DatabaseTemplate>): DatabaseDoc {
  return setTemplate(db, undefined, input);
}

export function editTemplate(db: DatabaseDoc, id: string, patch: Partial<DatabaseTemplate>): DatabaseDoc {
  return setTemplate(db, requireId(db.templates, id, "template"), patch);
}

export function removeTemplate(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  requireId(db.templates, id, "template");
  return { ...db, templates: db.templates.filter((t) => t.id !== id) };
}
