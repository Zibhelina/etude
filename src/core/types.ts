// Card types: loading the built-ins from disk, validating custom ones, storing both.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CardTypeDef, FieldKind, GraderSpec } from "./model.ts";
import { EtudeError } from "./errors.ts";
import { checkSyntax } from "./sandbox.ts";
import { readAssetDir, validateAssets } from "./assets.ts";

export const TYPE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Item ids: what the engine stores, including the `anki-<guid>` ids the Anki importer makes. */
export const ITEM_ID = /^[A-Za-z0-9][\w.:-]{0,199}$/;
const FIELD_KINDS = new Set(["markdown", "text", "number", "boolean", "list", "json", "code", "html"]);
const GRADER_KINDS = new Set(["self", "script", "ai", "hybrid"]);
/** Field kinds that can name an item in lists. */
export const TITLE_KINDS = new Set(["markdown", "text", "html", "code"]);

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

const read = (dir: string, file: string) => {
  const p = join(dir, file);
  return existsSync(p) ? readFileSync(p, "utf8") : undefined;
};

/**
 * A type directory holds `type.json` plus optional `template.html`, `style.css`, `card.js`,
 * `prepare.js`, `grade.js`, `demo.js` and an `assets/` folder. Files win over the same keys inside
 * type.json. `assets: false` skips reading the asset files.
 */
export function loadTypeDir(dir: string, opts: { assets?: boolean } = {}): CardTypeDef {
  const meta: CardTypeDef = JSON.parse(readFileSync(join(dir, "type.json"), "utf8"));
  if (!isObject(meta)) throw new EtudeError("type.json must be an object");
  for (const key of ["template", "grader", "assets"]) {
    if (meta[key] !== undefined && !isObject(meta[key])) throw new EtudeError(`${key} must be an object`);
  }
  const grade = read(dir, "grade.js");
  const grader: GraderSpec = { ...(meta.grader ?? { kind: "self" }) };
  if (grade && (grader.kind === "script" || grader.kind === "hybrid")) grader.code = grade;
  const assets = opts.assets === false ? undefined : readAssetDir(dir);
  // Only omitted values get defaults. Preserve explicit nulls for validation.
  const { html = "", css = "", js = "" } = meta.template ?? {};
  const homeHtml = read(dir, "home.html");
  const { css: homeCss = "", js: homeJs = "" } = typeof meta.home === "object" && meta.home ? meta.home : {};
  const home = homeHtml === undefined ? meta.home : { html: homeHtml, css: read(dir, "home.css") ?? homeCss, js: read(dir, "home.js") ?? homeJs };
  return {
    ...meta,
    prepare: read(dir, "prepare.js") ?? meta.prepare,
    ...((read(dir, "demo.js") ?? meta.demo) ? { demo: read(dir, "demo.js") ?? meta.demo } : {}),
    ...(home !== undefined ? { home } : {}),
    template: {
      html: read(dir, "template.html") ?? html,
      css: read(dir, "style.css") ?? css,
      js: read(dir, "card.js") ?? js,
    },
    grader,
    ...(assets ? { assets: { ...(meta.assets ?? {}), ...assets } } : {}),
  };
}

export function loadBuiltinTypes(root: string, opts: { assets?: boolean } = {}): CardTypeDef[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "type.json")))
    .map((d) => loadTypeDir(join(root, d.name), opts))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/** Check the wire format before a pack writes media or rows. Script and asset checks run on save. */
export function validateTypeShape(def: unknown): string[] {
  const errors: string[] = [];
  const t = def as Partial<CardTypeDef>;
  if (!isObject(t)) return ["type must be an object"];
  if (typeof t.id !== "string" || !TYPE_ID.test(t.id)) errors.push("id must be a lowercase slug (a-z, 0-9, -)");
  if (typeof t.name !== "string" || !t.name.trim()) errors.push("name is required");
  for (const key of ["description", "instructions", "prepare"] as const) {
    if (t[key] !== undefined && typeof t[key] !== "string") errors.push(`${key} must be text`);
  }
  if (!Array.isArray(t.fields)) errors.push("fields must be an array");
  else {
    const names = new Set<string>();
    for (const [i, f] of t.fields.entries()) {
      if (!isObject(f)) {
        errors.push(`fields[${i}] must be an object`);
        continue;
      }
      if (typeof f.name !== "string" || !/^[A-Za-z_][\w]*$/.test(f.name)) errors.push(`fields[${i}].name must be an identifier`);
      else if (names.has(f.name)) errors.push(`field ${f.name} is defined twice`);
      else names.add(f.name);
      if (!FIELD_KINDS.has(f.kind)) errors.push(`fields[${i}].kind must be one of ${[...FIELD_KINDS].join(", ")}`);
      else if (!validFieldValue(f.kind, f.default)) errors.push(`fields[${i}].default should be ${f.kind}`);
      for (const key of ["label", "description", "language"] as const) {
        if (f[key] !== undefined && typeof f[key] !== "string") errors.push(`fields[${i}].${key} must be text`);
      }
      for (const key of ["required", "private"] as const) {
        if (f[key] !== undefined && typeof f[key] !== "boolean") errors.push(`fields[${i}].${key} must be true or false`);
      }
      if (f.editor !== undefined && !["choices", "pairs", "parts", "occlusion"].includes(f.editor)) errors.push(`fields[${i}].editor is invalid`);
    }
  }
  if (t.titleField !== undefined && Array.isArray(t.fields) && !t.fields.some((f) => f?.name === t.titleField && TITLE_KINDS.has(f.kind)))
    errors.push(`titleField must name a ${[...TITLE_KINDS].join(", ")} field of the type`);
  if (t.faces !== undefined && (!Array.isArray(t.faces) || !t.faces.length || !t.faces.every((f) => typeof f === "string" && /^[\w-]+$/.test(f))))
    errors.push("faces must be a non-empty list of simple names");
  else if (t.faces && t.faces.length > 1000)
    errors.push("faces cannot have more than 1000 entries");
  if (t.facesWhen !== undefined && typeof t.facesWhen !== "string") errors.push("facesWhen must be a script");
  else if (t.facesWhen && !t.faces?.length) errors.push("facesWhen needs a faces list to choose from");
  if (!isObject(t.template) || typeof t.template.html !== "string") errors.push("template.html is required");
  else {
    if (t.template.css !== undefined && typeof t.template.css !== "string") errors.push("template.css must be text");
    if (t.template.js !== undefined && typeof t.template.js !== "string") errors.push("template.js must be text");
  }
  const g: unknown = t.grader;
  if (!isObject(g) || typeof g.kind !== "string" || !GRADER_KINDS.has(g.kind)) errors.push(`grader.kind must be one of ${[...GRADER_KINDS].join(", ")}`);
  else {
    if ((g.kind === "script" || g.kind === "hybrid") && typeof g.code !== "string") errors.push("script graders need grader.code");
    else if (g.code !== undefined && typeof g.code !== "string") errors.push("grader.code must be text");
    if (g.instructions !== undefined && typeof g.instructions !== "string") errors.push("grader.instructions must be text");
    if (g.vision !== undefined && typeof g.vision !== "boolean") errors.push("grader.vision must be true or false");
  }
  if (errors.length) return errors;
  if (t.skills !== undefined && (!isObject(t.skills) || !Object.entries(t.skills).every(([face, s]) => /^[\w-]+$/.test(face) && typeof s === "string" && /^[\w-]+$/.test(s))))
    errors.push('skills must map face names to skill names, like {"read": "reading"}');
  if (t.variants !== undefined) {
    const v = t.variants;
    const keyOk = (k: unknown) => k === undefined || (typeof k === "string" && /^[A-Za-z_]\w*$/.test(k));
    if (!isObject(v) || typeof v.field !== "string" || !keyOk(v.id) || !keyOk(v.requires) || !keyOk(v.difficulty)) errors.push('variants must look like {"field": "sentences"}, with optional id, requires and difficulty keys');
    else if (!t.fields?.some((f) => f.name === v.field && (f.kind === "json" || f.kind === "list"))) errors.push("variants.field must name a json or list field of the type");
  }
  if (t.passAt !== undefined && !(typeof t.passAt === "number" && t.passAt > 0 && t.passAt <= 1)) errors.push("passAt must be a score above 0 and at most 1");
  if (t.demo !== undefined && typeof t.demo !== "string") errors.push("demo must be a script");
  if (t.showVerdict !== undefined && typeof t.showVerdict !== "boolean") errors.push("showVerdict must be true or false");
  if (t.fitScreen !== undefined && typeof t.fitScreen !== "boolean") errors.push("fitScreen must be true or false");
  if (t.leadFaces !== undefined) {
    if (!Array.isArray(t.leadFaces) || t.leadFaces.some((f) => typeof f !== "string" || !/^[\w-]+$/.test(f))) errors.push("leadFaces must be a list of face names");
    else if (!t.faces?.length || t.leadFaces.some((f) => !t.faces!.includes(f))) errors.push("leadFaces must name faces in the type's faces list");
  }
  if (t.metrics !== undefined && !Array.isArray(t.metrics)) errors.push("metrics must be an array");
  else if (t.metrics) {
    for (const [i, m] of t.metrics.entries()) {
      if (!isObject(m) || typeof m.key !== "string" || !/^[\w.]+$/.test(m.key)) {
        errors.push(`metrics[${i}].key must name a value in the grade's details`);
        continue;
      }
      if (m.better !== undefined && m.better !== "higher" && m.better !== "lower") errors.push(`metrics[${i}].better must be "higher" or "lower"`);
      if (m.label !== undefined && typeof m.label !== "string") errors.push(`metrics[${i}].label must be text`);
      if (m.unit !== undefined && typeof m.unit !== "string") errors.push(`metrics[${i}].unit must be text`);
      if (m.digits !== undefined && (!Number.isInteger(m.digits) || m.digits < 0 || m.digits > 100)) errors.push(`metrics[${i}].digits must be an integer from 0 to 100`);
    }
  }
  if (t.scheduler !== undefined && (typeof t.scheduler !== "string" || !TYPE_ID.test(t.scheduler))) errors.push('scheduler must be a scheduler id ("fsrs", "drill", ...)');
  if (t.schedulerOptions !== undefined && !isObject(t.schedulerOptions)) errors.push("schedulerOptions must be an object");
  if (t.home !== undefined && t.home !== "catalog") {
    const h = t.home;
    if (!isObject(h) || typeof h.html !== "string") errors.push('home must be "catalog" or { html, css?, js? }');
    else if ((h.css !== undefined && typeof h.css !== "string") || (h.js !== undefined && typeof h.js !== "string")) errors.push("home.css and home.js must be strings");
    else if (h.html.length + (h.css?.length ?? 0) + (h.js?.length ?? 0) > 512 * 1024) errors.push("home template is too large (max 512 KB)");
  }
  return errors;
}

/** Returns a list of problems; empty means the type can be saved. */
export function validateType(def: unknown): string[] {
  const errors = validateTypeShape(def);
  if (errors.length) return errors;
  const t = def as CardTypeDef;
  errors.push(...validateAssets(t.assets));
  if (t.prepare) {
    const e = checkSyntax(t.prepare, ["fields", "face", "rng", "learner"], `${t.id}/prepare`);
    if (e) errors.push(e);
  }
  if (t.facesWhen) {
    const e = checkSyntax(t.facesWhen, ["fields"], `${t.id}/facesWhen`);
    if (e) errors.push(e);
  }
  if (t.demo !== undefined) {
    const e = checkSyntax(t.demo, ["view", "key", "fields", "rng"], `${t.id}/demo`);
    if (e) errors.push(e);
  }
  if ("code" in t.grader && t.grader.code) {
    const e = checkSyntax(t.grader.code, ["answer", "view", "key", "fields"], `${t.id}/grade`);
    if (e) errors.push(e);
  }
  // Card and home scripts run in the browser, as the body of an async function.
  for (const [file, js] of [["card", t.template.js], ["home", t.home !== "catalog" && t.home?.js]] as const) {
    if (!js) continue;
    try {
      new Function(`return async function (etude) {\n${js}\n}`);
    } catch (e) {
      errors.push(`${t.id}/${file}.js: ${(e as Error).message}`);
    }
  }
  return errors;
}

export function fieldDefaults(def: CardTypeDef): Record<string, unknown> {
  return Object.fromEntries(def.fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default]));
}

// Lists may contain structured variants. Check every leaf before JSON storage can silently change it.
function jsonValue(value: unknown, parents = new Set<object>()): boolean {
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || parents.has(value)) return false;
  parents.add(value);
  const keys = Object.keys(value);
  const valid = Array.isArray(value)
    ? keys.length === value.length && keys.every((key, i) => key === String(i) && jsonValue(value[i], parents))
    : (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
      && keys.every((key) => jsonValue((value as Record<string, unknown>)[key], parents));
  parents.delete(value);
  return valid;
}

function validFieldValue(kind: FieldKind, value: unknown): boolean {
  if (value === undefined) return true;
  switch (kind) {
    case "number": return typeof value === "number" && Number.isFinite(value);
    case "boolean": return typeof value === "boolean";
    case "list": return Array.isArray(value) && jsonValue(value);
    case "json": return jsonValue(value);
    default: return typeof value === "string";
  }
}

/** Checks an item's fields against its type: required fields present, kinds roughly right. */
export function validateFields(def: CardTypeDef, fields: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const f of def.fields) {
    const v = fields[f.name];
    if (v === undefined || v === null || v === "") {
      if (f.required) errors.push(`missing field "${f.name}"`);
      continue;
    }
    if (!validFieldValue(f.kind, v)) errors.push(`field "${f.name}" should be ${f.kind}`);
  }
  return errors;
}
