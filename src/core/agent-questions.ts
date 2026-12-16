// Normalization, validation, and summarization for interactive agent questions
// (ACP form elicitation and the built-in ask_question tool).
// Pure module with no Node-only imports so Node, WASM browser, and web UI share one contract.

export type QuestionValue = string | number | boolean | string[];

export interface QuestionOption {
  value: string;
  label: string;
  description?: string;
  recommended?: boolean;
  preview?: string;
}

export type QuestionField =
  | {
      key: string;
      kind: "single";
      header?: string;
      title?: string;
      description?: string;
      required?: boolean;
      defaultValue?: string;
      options: QuestionOption[];
      otherKey?: string;
      otherTitle?: string;
      otherPlaceholder?: string;
    }
  | {
      key: string;
      kind: "multi";
      header?: string;
      title?: string;
      description?: string;
      required?: boolean;
      defaultValue?: string[];
      minItems?: number;
      maxItems?: number;
      options: QuestionOption[];
      otherKey?: string;
      otherTitle?: string;
      otherPlaceholder?: string;
    }
  | {
      key: string;
      kind: "text";
      title?: string;
      description?: string;
      required?: boolean;
      defaultValue?: string;
      format?: string;
      minLength?: number;
      maxLength?: number;
    }
  | {
      key: string;
      kind: "number";
      integer?: boolean;
      title?: string;
      description?: string;
      required?: boolean;
      defaultValue?: number;
      minimum?: number;
      maximum?: number;
    }
  | {
      key: string;
      kind: "boolean";
      title?: string;
      description?: string;
      required?: boolean;
      defaultValue?: boolean;
    };

export interface QuestionPrompt {
  message: string;
  title?: string;
  description?: string;
  fields: QuestionField[];
}

export type QuestionResponse =
  | { action: "accept"; content: Record<string, QuestionValue> }
  | { action: "decline" }
  | { action: "cancel" };

const RECOMMENDED_RE = /(?:^\(Recommended\)\s*|\s*\(Recommended\)$)/i;
const OTHER_TITLES = new Set(["other", "custom", "custom answer", "write in", "write-in"]);
const OTHER_SUFFIXES = ["_custom", "_other", "_write_in", "_writein", "_note", "_notes", "_text"];
const SELECT_BASE_RE = /^(.+?)(?:_(?:select|choice|answer))$/i;
const SELECT_OTHER_RE = /^_(?:write_in|writein|custom|other)$/i;
const CAMEL_SELECT_RE = /^(.+?)(?:Select|Choice|Answer)(Key)?$/;
const CAMEL_OTHER_RE = /^(?:WriteIn|Custom|Other)(Key)?$/;
const MAX_TEXT_LENGTH = 10_000;
const MAX_PREVIEW_LENGTH = 4_000;
const MAX_FIELDS = 24;
const MAX_OPTIONS = 50;

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function cleanText(v: unknown, maxLen = 2000): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  return s ? s.slice(0, maxLen) : undefined;
}

function cleanRecommended(raw: string): { label: string; recommended: boolean } {
  const trimmed = raw.trim();
  if (!RECOMMENDED_RE.test(trimmed)) return { label: trimmed, recommended: false };
  const cleaned = trimmed.replace(RECOMMENDED_RE, "").trim();
  return { label: cleaned || trimmed, recommended: true };
}

function extractOptionPreview(meta: unknown): string | undefined {
  if (!isRecord(meta)) return undefined;
  const claudeOpt = meta["_claude/askUserQuestionOption"];
  if (!isRecord(claudeOpt)) return undefined;
  return cleanText(claudeOpt.preview, MAX_PREVIEW_LENGTH);
}

function parseVariantOptions(list: unknown): QuestionOption[] {
  if (!Array.isArray(list)) return [];
  const out: QuestionOption[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (out.length >= MAX_OPTIONS) break;
    if (!isRecord(raw) || typeof raw.const !== "string") continue;
    const value = raw.const;
    if (seen.has(value)) continue;
    seen.add(value);
    const rawTitle = typeof raw.title === "string" && raw.title.trim() ? raw.title : value;
    const { label, recommended: titleRec } = cleanRecommended(rawTitle);
    const recommended = titleRec || raw.recommended === true;
    const description = cleanText(raw.description, 1000);
    const preview = extractOptionPreview(raw._meta);
    out.push({
      value,
      label,
      ...(description ? { description } : {}),
      ...(recommended ? { recommended: true } : {}),
      ...(preview ? { preview } : {}),
    });
  }
  return out;
}

function parseEnumOptions(values: unknown, names?: unknown): QuestionOption[] {
  if (!Array.isArray(values)) return [];
  const enumNames = Array.isArray(names) ? names : [];
  const out: QuestionOption[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < values.length && out.length < MAX_OPTIONS; i++) {
    const value = values[i];
    if (typeof value !== "string" || seen.has(value)) continue;
    seen.add(value);
    const rawTitle = typeof enumNames[i] === "string" && enumNames[i].trim() ? enumNames[i] : value;
    const { label, recommended } = cleanRecommended(rawTitle);
    out.push({ value, label, ...(recommended ? { recommended: true } : {}) });
  }
  return out;
}

function isPlainStringProp(prop: Record<string, unknown>): boolean {
  return prop.type === "string" && !Array.isArray(prop.oneOf) && !Array.isArray(prop.enum);
}

function matchesCompanionMeta(meta: unknown, primaryKey: string): boolean {
  if (!isRecord(meta)) return false;
  if (isRecord(meta.customAnswer) && meta.customAnswer.questionId === primaryKey) return true;
  if (isRecord(meta["jetbrains.air.customAnswer"]) && meta["jetbrains.air.customAnswer"].questionId === primaryKey) return true;
  if (isRecord(meta.jetbrains) && isRecord(meta.jetbrains.air) && isRecord(meta.jetbrains.air.customAnswer) && meta.jetbrains.air.customAnswer.questionId === primaryKey) {
    return true;
  }
  return false;
}

function isCompanionOtherField(primaryKey: string, nextKey: string, nextProp: Record<string, unknown>, required: Set<string>): boolean {
  if (!isPlainStringProp(nextProp) || required.has(nextKey)) return false;

  const lowerPrimary = primaryKey.toLowerCase();
  const lowerNext = nextKey.toLowerCase();
  for (const suffix of OTHER_SUFFIXES) {
    if (lowerNext === lowerPrimary + suffix) return true;
  }

  const snakeBase = SELECT_BASE_RE.exec(primaryKey)?.[1];
  if (snakeBase && lowerNext.startsWith(snakeBase.toLowerCase()) && SELECT_OTHER_RE.test(nextKey.slice(snakeBase.length))) {
    return true;
  }

  const camelMatch = CAMEL_SELECT_RE.exec(primaryKey);
  if (camelMatch) {
    const [, base, tail] = camelMatch;
    if (nextKey.startsWith(base)) {
      const rest = nextKey.slice(base.length);
      const otherMatch = CAMEL_OTHER_RE.exec(rest);
      if (otherMatch && (!tail || otherMatch[1] === tail || !otherMatch[1])) return true;
    }
  }

  if (matchesCompanionMeta(nextProp._meta, primaryKey)) return true;

  const title = typeof nextProp.title === "string" ? nextProp.title.trim().toLowerCase() : "";
  if (OTHER_TITLES.has(title)) return true;

  return false;
}

function finiteNumber(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined;
}

function nonNegInt(v: unknown): number | undefined {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;
}

/** Normalizes an ACP form elicitation request into a UI-ready QuestionPrompt. */
export function normalizeElicitationForm(input: { message?: unknown; requestedSchema?: unknown }): QuestionPrompt | null {
  if (!isRecord(input) || !isRecord(input.requestedSchema)) return null;
  const schema = input.requestedSchema;
  if (!isRecord(schema.properties)) return null;

  const required = new Set<string>(
    Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === "string") : [],
  );
  const entries = Object.entries(schema.properties);
  const fields: QuestionField[] = [];

  for (let i = 0; i < entries.length && fields.length < MAX_FIELDS; i++) {
    const [key, rawProp] = entries[i];
    if (!key || !isRecord(rawProp)) continue;

    const title = cleanText(rawProp.title, 1000);
    const description = cleanText(rawProp.description, 2000);
    const header = isRecord(rawProp._meta) ? cleanText(rawProp._meta.header, 120) : undefined;
    const isRequired = required.has(key);
    let field: QuestionField | null = null;

    if (rawProp.type === "string" || (rawProp.type === undefined && (Array.isArray(rawProp.oneOf) || Array.isArray(rawProp.enum)))) {
      const options = Array.isArray(rawProp.oneOf)
        ? parseVariantOptions(rawProp.oneOf)
        : Array.isArray(rawProp.enum)
          ? parseEnumOptions(rawProp.enum, rawProp.enumNames)
          : [];
      if (options.length > 0) {
        const defaultValue =
          typeof rawProp.default === "string" && options.some((o) => o.value === rawProp.default)
            ? rawProp.default
            : undefined;
        field = {
          key,
          kind: "single",
          ...(header ? { header } : {}),
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(isRequired ? { required: true } : {}),
          ...(defaultValue !== undefined ? { defaultValue } : {}),
          options,
        };
      } else if (rawProp.type === "string") {
        const format = cleanText(rawProp.format, 60);
        const minLength = nonNegInt(rawProp.minLength);
        const maxLength = nonNegInt(rawProp.maxLength);
        const defaultValue = typeof rawProp.default === "string" ? rawProp.default : undefined;
        field = {
          key,
          kind: "text",
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(isRequired ? { required: true } : {}),
          ...(defaultValue !== undefined ? { defaultValue } : {}),
          ...(format ? { format } : {}),
          ...(minLength !== undefined ? { minLength } : {}),
          ...(maxLength !== undefined ? { maxLength } : {}),
        };
      }
    } else if (rawProp.type === "array" && isRecord(rawProp.items)) {
      const items = rawProp.items;
      const options = Array.isArray(items.anyOf)
        ? parseVariantOptions(items.anyOf)
        : Array.isArray(items.oneOf)
          ? parseVariantOptions(items.oneOf)
          : Array.isArray(items.enum)
            ? parseEnumOptions(items.enum, items.enumNames)
            : [];
      if (options.length > 0) {
        const minItems = nonNegInt(rawProp.minItems);
        const maxItems = nonNegInt(rawProp.maxItems);
        const validSet = new Set(options.map((o) => o.value));
        let defaultValue: string[] | undefined;
        if (Array.isArray(rawProp.default)) {
          const filtered: string[] = [];
          const seenDef = new Set<string>();
          for (const item of rawProp.default) {
            if (typeof item !== "string" || !validSet.has(item) || seenDef.has(item)) continue;
            seenDef.add(item);
            filtered.push(item);
            if (maxItems !== undefined && filtered.length >= maxItems) break;
          }
          if (filtered.length > 0) defaultValue = filtered;
        }
        field = {
          key,
          kind: "multi",
          ...(header ? { header } : {}),
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(isRequired ? { required: true } : {}),
          ...(defaultValue !== undefined ? { defaultValue } : {}),
          ...(minItems !== undefined ? { minItems } : {}),
          ...(maxItems !== undefined ? { maxItems } : {}),
          options,
        };
      }
    } else if (rawProp.type === "number" || rawProp.type === "integer") {
      const minimum = finiteNumber(rawProp.minimum);
      const maximum = finiteNumber(rawProp.maximum);
      const defaultValue = finiteNumber(rawProp.default);
      field = {
        key,
        kind: "number",
        ...(rawProp.type === "integer" ? { integer: true } : {}),
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(isRequired ? { required: true } : {}),
        ...(defaultValue !== undefined ? { defaultValue } : {}),
        ...(minimum !== undefined ? { minimum } : {}),
        ...(maximum !== undefined ? { maximum } : {}),
      };
    } else if (rawProp.type === "boolean") {
      const defaultValue = typeof rawProp.default === "boolean" ? rawProp.default : undefined;
      field = {
        key,
        kind: "boolean",
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(isRequired ? { required: true } : {}),
        ...(defaultValue !== undefined ? { defaultValue } : {}),
      };
    }

    if (!field) continue;

    if ((field.kind === "single" || field.kind === "multi") && i + 1 < entries.length) {
      const [nextKey, nextRaw] = entries[i + 1];
      if (nextKey && isRecord(nextRaw) && isCompanionOtherField(key, nextKey, nextRaw, required)) {
        field.otherKey = nextKey;
        const otherTitle = cleanText(nextRaw.title, 200);
        const otherPlaceholder = cleanText(nextRaw.description, 400);
        if (otherTitle) field.otherTitle = otherTitle;
        if (otherPlaceholder) field.otherPlaceholder = otherPlaceholder;
        i++;
      }
    }

    fields.push(field);
  }

  // Never present a partial form if a required field was unsupported or beyond the limit.
  if (!fields.length || [...required].some((key) => !fields.some((f) => f.key === key))) return null;

  const schemaTitle = cleanText(schema.title, 400);
  const schemaDesc = cleanText(schema.description, 2000);
  const message = cleanText(input.message, 2000) ?? schemaTitle ?? fields[0].title ?? "";

  return {
    message,
    ...(schemaTitle ? { title: schemaTitle } : {}),
    ...(schemaDesc ? { description: schemaDesc } : {}),
    fields,
  };
}

/** Converts built-in ask_question tool arguments into a shared QuestionPrompt. */
export function questionsFromToolArgs(
  args: Record<string, unknown>,
): { prompt: QuestionPrompt; questions: { key: string; otherKey?: string; question: string; multiSelect: boolean }[] } | null {
  if (!isRecord(args) || !Array.isArray(args.questions) || args.questions.length === 0 || args.questions.length > 8) return null;
  const fields: QuestionField[] = [];
  const questions: { key: string; otherKey?: string; question: string; multiSelect: boolean }[] = [];

  for (let i = 0; i < args.questions.length; i++) {
    const raw = args.questions[i];
    if (!isRecord(raw)) return null;
    const question = cleanText(raw.question, 1000);
    // Tool results are keyed by question text, so duplicate prompts would overwrite an answer.
    if (!question || questions.some((q) => q.question === question)) return null;
    if (!Array.isArray(raw.options) || raw.options.length === 0 || raw.options.length > 12) return null;

    const options: QuestionOption[] = [];
    const seen = new Set<string>();
    for (const rawOpt of raw.options) {
      if (!isRecord(rawOpt)) return null;
      const rawLabel = cleanText(rawOpt.label, 300);
      if (!rawLabel) return null;
      const { label, recommended: titleRec } = cleanRecommended(rawLabel);
      if (seen.has(label)) continue;
      seen.add(label);
      const description = cleanText(rawOpt.description, 600);
      const recommended = titleRec || rawOpt.recommended === true;
      options.push({
        value: label,
        label,
        ...(description ? { description } : {}),
        ...(recommended ? { recommended: true } : {}),
      });
    }
    if (options.length === 0) return null;

    const header = cleanText(raw.header, 80);
    const multiSelect = raw.multiSelect === true;
    const allowOther = raw.allowOther !== false;
    const key = `q_${i}`;
    const otherKey = allowOther ? `${key}_other` : undefined;

    fields.push({
      key,
      kind: multiSelect ? "multi" : "single",
      ...(header && header !== question ? { header } : {}),
      title: question,
      required: true,
      options,
      ...(otherKey ? { otherKey } : {}),
    });
    questions.push({ key, ...(otherKey ? { otherKey } : {}), question, multiSelect });
  }

  if (fields.length === 0) return null;
  const first = questions[0];
  const prompt: QuestionPrompt = {
    message: questions.length === 1 ? first.question : "",
    ...(questions.length === 1 && fields[0].kind !== "text" && fields[0].kind !== "number" && fields[0].kind !== "boolean" && fields[0].header
      ? { title: fields[0].header }
      : {}),
    fields,
  };
  return { prompt, questions };
}

/** Validates and sanitizes a user response against a QuestionPrompt. */
export function validateQuestionResponse(prompt: QuestionPrompt, raw: unknown): QuestionResponse | null {
  if (!isRecord(raw)) return null;
  const action = raw.action;
  if (action === "decline" || action === "cancel") return { action };
  if (action !== "accept") return null;
  if (!isRecord(raw.content)) return null;

  const rawContent = raw.content;
  const allowedKeys = new Set<string>();
  for (const f of prompt.fields) {
    allowedKeys.add(f.key);
    if ((f.kind === "single" || f.kind === "multi") && f.otherKey) allowedKeys.add(f.otherKey);
  }
  for (const k of Object.keys(rawContent)) {
    if (rawContent[k] !== undefined && !allowedKeys.has(k)) return null;
  }

  const content: Record<string, QuestionValue> = {};

  for (const field of prompt.fields) {
    const hasKey = Object.hasOwn(rawContent, field.key) && rawContent[field.key] !== undefined;
    const rawVal = hasKey ? rawContent[field.key] : undefined;

    if (field.kind === "single") {
      let hasSelected = false;
      if (hasKey && rawVal !== "") {
        if (typeof rawVal !== "string" || rawVal.length > MAX_TEXT_LENGTH) return null;
        if (!field.options.some((o) => o.value === rawVal)) return null;
        content[field.key] = rawVal;
        hasSelected = true;
      }
      let hasOther = false;
      if (field.otherKey && Object.hasOwn(rawContent, field.otherKey) && rawContent[field.otherKey] !== undefined) {
        const rawOther = rawContent[field.otherKey];
        if (typeof rawOther !== "string" || rawOther.length > MAX_TEXT_LENGTH) return null;
        const trimmed = rawOther.trim();
        if (trimmed) {
          content[field.otherKey] = trimmed;
          hasOther = true;
        }
      }
      if (hasSelected && hasOther) return null;
      if (field.required && !hasSelected && !hasOther) return null;
    } else if (field.kind === "multi") {
      const validValues = new Set(field.options.map((o) => o.value));
      let selected: string[] = [];
      if (hasKey) {
        if (!Array.isArray(rawVal)) return null;
        const seen = new Set<string>();
        for (const item of rawVal) {
          if (typeof item !== "string" || !validValues.has(item)) return null;
          if (!seen.has(item)) {
            seen.add(item);
            selected.push(item);
          }
        }
        if (field.maxItems !== undefined && selected.length > field.maxItems) return null;
      }
      let hasOther = false;
      if (field.otherKey && Object.hasOwn(rawContent, field.otherKey) && rawContent[field.otherKey] !== undefined) {
        const rawOther = rawContent[field.otherKey];
        if (typeof rawOther !== "string" || rawOther.length > MAX_TEXT_LENGTH) return null;
        const trimmed = rawOther.trim();
        if (trimmed) {
          content[field.otherKey] = trimmed;
          hasOther = true;
        }
      }
      const totalCount = selected.length + (hasOther ? 1 : 0);
      if ((hasKey || hasOther) && field.minItems !== undefined && totalCount < field.minItems) return null;
      if (field.required && totalCount === 0) return null;
      if (selected.length > 0 || (hasKey && !hasOther)) {
        content[field.key] = selected;
      }
    } else if (field.kind === "text") {
      if (hasKey) {
        if (typeof rawVal !== "string" || rawVal.length > MAX_TEXT_LENGTH) return null;
        if (rawVal.length > 0) {
          if (field.minLength !== undefined && rawVal.length < field.minLength) return null;
          if (field.maxLength !== undefined && rawVal.length > field.maxLength) return null;
          content[field.key] = rawVal;
        } else if (field.required) {
          return null;
        }
      } else if (field.required) {
        return null;
      }
    } else if (field.kind === "number") {
      if (hasKey) {
        if (typeof rawVal !== "number" || !Number.isFinite(rawVal)) return null;
        if (field.integer && !Number.isInteger(rawVal)) return null;
        if (field.minimum !== undefined && rawVal < field.minimum) return null;
        if (field.maximum !== undefined && rawVal > field.maximum) return null;
        content[field.key] = rawVal;
      } else if (field.required) {
        return null;
      }
    } else if (field.kind === "boolean") {
      if (hasKey) {
        if (typeof rawVal !== "boolean") return null;
        content[field.key] = rawVal;
      } else if (field.required) {
        return null;
      }
    }
  }

  return { action: "accept", content };
}

function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** The answer as shown on the step (`chose`, the user's own words; the app words skipped answers itself) and the text the model reads. */
export function summarizeQuestionAnswer(prompt: QuestionPrompt, response: QuestionResponse): { chose?: string; output: string } {
  if (response.action === "decline") {
    return { output: "The user skipped this question." };
  }
  if (response.action === "cancel") {
    return { output: "The user cancelled this question." };
  }

  const lines: string[] = [];
  const pieces: string[] = [];
  // Yes/No reach the model in English; the step shows a mark that needs no translation.
  const shown: string[] = [];

  for (const field of prompt.fields) {
    const val = response.content[field.key];
    let answerText = "";
    if (field.kind === "single") {
      const label = typeof val === "string" ? (field.options.find((o) => o.value === val)?.label ?? val) : "";
      const other = field.otherKey && typeof response.content[field.otherKey] === "string" ? String(response.content[field.otherKey]) : "";
      answerText = [label, other].filter(Boolean).join(" · ");
    } else if (field.kind === "multi") {
      const labels = Array.isArray(val) ? val.map((v) => field.options.find((o) => o.value === v)?.label ?? v) : [];
      const other = field.otherKey && typeof response.content[field.otherKey] === "string" ? String(response.content[field.otherKey]) : "";
      if (other) labels.push(other);
      answerText = labels.join(", ");
    } else if (field.kind === "boolean") {
      if (typeof val === "boolean") answerText = val ? "Yes" : "No";
    } else if (val !== undefined) {
      answerText = String(val);
    }

    if (!answerText) continue;
    pieces.push(answerText);
    shown.push(field.kind === "boolean" ? (val ? "✓" : "✗") : answerText);
    const heading = field.title || field.key;
    lines.push(prompt.fields.length === 1 && !field.title ? answerText : `${heading}: ${answerText}`);
  }

  if (pieces.length === 0) {
    return { output: "Submitted." };
  }

  return { chose: clip(shown.join(", "), 60), output: lines.join("\n") };
}
