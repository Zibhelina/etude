import {
  databaseId,
  type CellValue,
  type DatabaseProperty,
  type FormConfig,
  type FormQuestion,
  type FormShowWhen,
  type PropertyType,
} from "../../../../../src/core/database.ts";

export const ADDABLE_QUESTION_TYPES: readonly PropertyType[] = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "checkbox",
  "date",
  "url",
  "email",
  "phone",
  "person",
  "relation",
  "files",
];

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DANGEROUS_SCHEME_RE = /^\s*(?:javascript|data|vbscript|file|blob):/i;

export function isValidFormUrl(raw: string): boolean {
  if (/[\u0000-\u001f\u007f]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || /^\/[\\/]|^\\/.test(trimmed) || DANGEROUS_SCHEME_RE.test(trimmed)) return false;
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

export function isAnswerEmpty(p: DatabaseProperty, v: CellValue | undefined): boolean {
  if (v == null || v === "") return true;
  if (p.type === "checkbox") return v !== true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "string") return v.trim().length === 0;
  if (typeof v === "number") return !Number.isFinite(v);
  if (typeof v === "object") {
    if ("state" in v) return v.state !== "verified";
    return !v.start;
  }
  return false;
}

export function matchesShowWhen(cond: FormShowWhen | undefined, answers: Record<string, CellValue>, propsMap: Map<string, DatabaseProperty>): boolean {
  if (!cond) return true;
  const driver = propsMap.get(cond.propertyId);
  if (!driver) return true;
  const val = answers[cond.propertyId];
  switch (cond.operator) {
    case "is_checked":
      return val === true;
    case "is_unchecked":
      return val !== true;
    case "is_empty":
      return isAnswerEmpty(driver, val);
    case "is_not_empty":
      return !isAnswerEmpty(driver, val);
    case "is":
    case "=": {
      if (val == null || cond.value == null) return val === cond.value;
      if (Array.isArray(val)) return val.includes(String(cond.value));
      return String(val) === String(cond.value);
    }
    case "is_not":
    case "!=": {
      if (val == null || cond.value == null) return val !== cond.value;
      if (Array.isArray(val)) return !val.includes(String(cond.value));
      return String(val) !== String(cond.value);
    }
    case "contains": {
      if (Array.isArray(val)) return val.includes(String(cond.value ?? ""));
      return String(val ?? "").toLowerCase().includes(String(cond.value ?? "").toLowerCase());
    }
    case "does_not_contain": {
      if (Array.isArray(val)) return !val.includes(String(cond.value ?? ""));
      return !String(val ?? "").toLowerCase().includes(String(cond.value ?? "").toLowerCase());
    }
    default:
      return true;
  }
}

export function sanitizeForm(form: FormConfig, validPropIds: ReadonlySet<string>): FormConfig {
  const seen = new Set<string>();
  const questions: FormQuestion[] = [];
  for (const q of form.questions) {
    if (!validPropIds.has(q.propertyId)) continue;
    const id = seen.has(q.id) ? databaseId() : q.id;
    seen.add(id);
    const out: FormQuestion = { id, propertyId: q.propertyId };
    if (q.label !== undefined && q.label !== "") out.label = q.label.slice(0, 256);
    if (q.description !== undefined && q.description !== "") out.description = q.description.slice(0, 2000);
    if (q.required) out.required = true;
    if (q.hidden) out.hidden = true;
    if (q.longAnswer) out.longAnswer = true;
    if (q.optionsDisplay === "dropdown" || q.optionsDisplay === "list") out.optionsDisplay = q.optionsDisplay;
    if (q.maxSelections !== undefined && Number.isInteger(q.maxSelections) && q.maxSelections >= 1) {
      out.maxSelections = Math.min(500, q.maxSelections);
    }
    if (q.syncPropertyName === false) out.syncPropertyName = false;
    if (q.showWhen && validPropIds.has(q.showWhen.propertyId)) {
      const sw: FormShowWhen = { propertyId: q.showWhen.propertyId, operator: q.showWhen.operator };
      if (q.showWhen.value !== undefined) sw.value = q.showWhen.value;
      out.showWhen = sw;
    }
    questions.push(out);
  }
  const out: FormConfig = { questions };
  if (form.title !== undefined) out.title = form.title.slice(0, 256);
  if (form.description !== undefined) out.description = form.description.slice(0, 10_000);
  if (form.icon !== undefined) out.icon = form.icon;
  if (form.cover !== undefined) out.cover = form.cover;
  if (form.buttonText !== undefined && form.buttonText !== "") out.buttonText = form.buttonText.slice(0, 128);
  if (form.buttonColor) out.buttonColor = form.buttonColor;
  if (form.confirmationTitle !== undefined && form.confirmationTitle !== "") out.confirmationTitle = form.confirmationTitle.slice(0, 256);
  if (form.confirmationBody !== undefined && form.confirmationBody !== "") out.confirmationBody = form.confirmationBody.slice(0, 4000);
  if (form.closed) out.closed = true;
  if (form.anonymous) out.anonymous = true;
  return out;
}
