import type { CardType, FieldSpec } from "@/lib/api";
import { t } from "@/lib/i18n";
import basic from "../../../types/basic/type.json";
import cloze from "../../../types/cloze/type.json";
import mcq from "../../../types/mcq/type.json";
import occlusion from "../../../types/occlusion/type.json";
import typed from "../../../types/typed/type.json";

const stock = [basic, cloze, mcq, occlusion, typed];

// Read the shipped schema, not a second hand-maintained list of required fields.
// A saved fork can retain its original ID. Older servers can also have different fields.
export function guidedKind(type: CardType): string | null {
  const def = stock.find((d) => d.id === type.id);
  if (!type.builtin || !def || type.grader?.kind !== def.grader.kind || type.fields?.length !== def.fields.length) return null;
  return def.fields.every((spec, i) => {
    const field = type.fields[i];
    return field && Object.keys(field).length === Object.keys(spec).length &&
      Object.entries(spec).every(([key, val]) => field[key as keyof FieldSpec] === val);
  }) ? def.id : null;
}

const text = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const validKind = (field: FieldSpec, v: unknown) => {
  switch (field.kind) {
    case "boolean": return typeof v === "boolean";
    case "number": return Number.isFinite(v);
    case "json": return true;
    case "list": return Array.isArray(v);
    default: return typeof v === "string";
  }
};

export interface Choice { text: string; correct?: boolean; why?: string }
export function isChoice(v: unknown): v is Choice {
  if (!v || typeof v !== "object" || !("text" in v) || typeof v.text !== "string") return false;
  return (!("correct" in v) || v.correct == null || typeof v.correct === "boolean") &&
    (!("why" in v) || v.why == null || typeof v.why === "string");
}

/** Creation checks only. The engine validates generator output in its sandbox, never here. */
export function fieldProblem(type: CardType, fields: Record<string, unknown>): { name: string; message: string } | null {
  if (fields.generator !== undefined) return text(fields.generator) ? null : { name: "generator", message: t("cardFields.generatorError") };
  const kind = guidedKind(type);
  for (const field of type.fields) {
    const { name, required } = field;
    const v = fields[name] === undefined ? field.default : fields[name];
    const missing = v == null || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
    if (kind && (name === "front" || name === "prompt") && !text(v)) return { name, message: t("cardFields.questionError") };
    if (kind === "basic" && name === "back" && !text(v)) return { name, message: t("cardFields.answerError") };
    if (kind === "cloze" && name === "text") {
      // Match the separators used by cloze/prepare.js, including multiline answers.
      const blanks = text(v) ? [...v.matchAll(/\{\{([\s\S]*?)\}\}/g)] : [];
      if (!blanks.length || blanks.some((m) => !m[1].split("::")[0].split("|").some(text))) return { name, message: t("cardFields.blankError") };
    }
    if (kind === "typed" && name === "answers") {
      if (!Array.isArray(v) || !v.length || !v.every(text)) return { name, message: t("cardFields.acceptedError") };
      if (fields.match === "regex") {
        try { for (const answer of v) new RegExp(`^(?:${answer})$`, "i"); }
        catch { return { name, message: t("cardFields.regexError") }; }
      }
    }
    if (kind === "mcq" && name === "options") {
      if (!Array.isArray(v) || v.length < 2 || !v.every((o) => isChoice(o) && text(o.text))) return { name, message: t("cardFields.optionsError") };
      const n = v.filter((o) => o.correct).length;
      if (!n || (fields.multiple === false && n !== 1)) return { name, message: t("cardFields.correctError") };
    }
    if (kind === "occlusion") {
      if (name === "image" && !text(v)) return { name, message: t("cardFields.imageError") };
      if (name === "boxes") {
        const ids = new Set<string>();
        if (!Array.isArray(v) || !v.length || v.some((b) => {
          if (!text(b?.id) || ids.has(b.id) || !/\w/.test(b.group || b.id)) return true;
          ids.add(b.id);
          return ![b.x, b.y, b.w, b.h].every(Number.isFinite) || b.x < 0 || b.y < 0 || b.w <= 0 || b.h <= 0 || b.x + b.w > 1.0001 || b.y + b.h > 1.0001;
        })) return { name, message: t("cardFields.coverError") };
      }
    }
    if (required && (missing || (field.kind === "list" && Array.isArray(v) && !v.some(text)))) {
      return { name, message: t("cardFields.requiredError", { field: field.label || name }) };
    }
    if (v != null && v !== "" && !validKind(field, v)) return { name, message: t("cardFields.invalidError", { field: field.label || name }) };
  }
  return null;
}
