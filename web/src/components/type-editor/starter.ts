// Starting points and small helpers for authoring card types.
import { Fragment, createElement, type ReactNode } from "react";
import type { CardType, TypeSummary } from "@/lib/api";
import { t as defaultT, type TranslateParams } from "@/lib/i18n";
import { saveBlobFile } from "@/lib/local-url";

export const TYPE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const FIELD_NAME = /^[A-Za-z_]\w*$/;

export const BUILTIN_TYPE_IDS = new Set([
  "basic",
  "cloze",
  "code",
  "draw",
  "free",
  "match",
  "math",
  "mcq",
  "numeric",
  "occlusion",
  "order",
  "typed",
]);

type TranslateLike = (key: string, params?: TranslateParams) => string;

/** A replacement can keep a shipped ID but change everything, including the grader. */
export function isStockType(type: { builtin?: boolean; edited?: boolean }) {
  return type.builtin === true && !type.edited;
}

export function typeOrigin(type: TypeSummary, t: TranslateLike = defaultT) {
  if (type.edited) return t("editor.typeEditor.kind.editedBuiltin");
  return isStockType(type) ? t("editor.types.builtIn") : t("editor.typeEditor.kind.custom");
}

export function checkingLabel(type: TypeSummary, t: TranslateLike = defaultT) {
  switch (type.grader) {
    case "self": return t("cardGrouping.self");
    case "script": return isStockType(type) && type.id === "occlusion" ? t("cardGrouping.labels") : t("cardGrouping.local");
    case "ai": return t("cardGrouping.ai");
    case "hybrid": return isStockType(type) && type.id === "code" ? t("cardGrouping.tests") : t("cardGrouping.hybrid");
    default: return type.grader ?? "";
  }
}

/** Same order and claims in the composer and the gallery. Never sort the caller's array. */
export function cardTypeGroups(types: TypeSummary[], t: TranslateLike = defaultT) {
  const stock = new Map(types.filter(isStockType).map((type) => [type.id, type]));
  const yours = types.filter((type) => !isStockType(type)).sort((a, b) => b.items - a.items || a.name.localeCompare(b.name));
  const take = (...ids: string[]) => ids.flatMap((id) => {
    const type = stock.get(id);
    stock.delete(id);
    return type ? [type] : [];
  });
  const local = (types: TypeSummary[]) => types.every((type) => type.grader === "self" || type.grader === "script") ? t("cardGrouping.noAi") : undefined;
  const core = take("basic", "cloze", "mcq", "occlusion", "typed");
  const stem = take("match", "order", "numeric", "math");
  const open = take("free", "draw");
  const code = take("code");
  return [
    { key: "core", title: t("cardGrouping.core"), sub: local(core), types: core },
    { key: "stem", title: t("cardGrouping.stem"), sub: local(stem), types: stem },
    { key: "open", title: t("cardGrouping.open"), sub: open.every((type) => type.grader === "ai" || type.grader === "hybrid") ? t("cardGrouping.aiAvailable") : undefined, types: open },
    { key: "code", title: t("editor.builtinType.code.name"), types: code },
    { key: "other", title: t("editor.types.builtIn"), types: [...stock.values()] },
    { key: "yours", title: t("editor.types.yours"), types: yours },
  ].filter((group) => group.types.length);
}

export function builtinTypeName(
  type: { id: string; name: string; builtin?: boolean; edited?: boolean },
  translate: TranslateLike = defaultT,
): string {
  if (BUILTIN_TYPE_IDS.has(type.id) && isStockType(type)) {
    if (type.id === "cloze") return translate("cardGrouping.cloze");
    if (type.id === "typed") return translate("cardGrouping.typed");
    return translate(`editor.builtinType.${type.id}.name`);
  }
  return type.name;
}

export function cardTypeExample(type: { id: string; builtin?: boolean; edited?: boolean }, t: TranslateLike = defaultT) {
  if (!isStockType(type)) return "";
  switch (type.id) {
    case "basic": return t("cardGrouping.basicExample");
    case "cloze": return t("cardGrouping.clozeExample");
    case "mcq": return t("cardGrouping.mcqExample");
    case "occlusion": return t("cardGrouping.occlusionExample");
    case "typed": return t("cardGrouping.typedExample");
    default: return "";
  }
}

export function builtinTypeDesc(
  type: { id: string; description?: string; builtin?: boolean; edited?: boolean },
  translate: TranslateLike = defaultT,
): string {
  if (BUILTIN_TYPE_IDS.has(type.id) && isStockType(type)) {
    if (type.id === "free") return translate("cardGrouping.freeDescription");
    if (type.id === "draw") return translate("cardGrouping.drawDescription");
    if (type.id === "code") return translate("cardGrouping.codeDescription");
    return cardTypeExample(type, translate) || translate(`editor.builtinType.${type.id}.description`);
  }
  return type.description ?? "";
}

const GRADER_KINDS = new Set(["self", "script", "ai", "hybrid"]);

export function graderLabel(kind: string, translate: TranslateLike = defaultT): string {
  if (GRADER_KINDS.has(kind)) return translate(`editor.grader.${kind}.title`);
  return GRADER_LABEL[kind] ?? kind;
}

/** Translates a message containing named `{slot}` placeholders and splices React elements into those slots. */
export function renderRich(
  translate: TranslateLike,
  key: string,
  params: TranslateParams,
  slots: Record<string, ReactNode>,
): ReactNode {
  const full: TranslateParams = { ...params };
  for (const name of Object.keys(slots)) full[name] = `\u0001${name}\u0002`;
  const text = translate(key, full);
  const parts = text.split(/(\u0001[A-Za-z0-9_]+\u0002)/g);
  return parts.map((part, i) => {
    if (part.startsWith("\u0001") && part.endsWith("\u0002")) {
      const name = part.slice(1, -1);
      if (name in slots) return createElement(Fragment, { key: i }, slots[name]);
    }
    return part ? createElement(Fragment, { key: i }, part) : null;
  });
}

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

/** A small type that works end to end: a prompt, a typed answer checked by script, an explanation. */
export function blankType(id: string, name: string): CardType {
  return {
    id,
    name,
    description: "",
    fields: [
      { name: "prompt", kind: "markdown", required: true },
      { name: "answer", kind: "text", required: true, private: true },
      { name: "explanation", kind: "markdown", private: true },
    ],
    template: {
      html: `<div class="prose">{{md:prompt}}</div>
<input class="e-input" id="answer" autocomplete="off" spellcheck="false" placeholder="Your answer" autofocus>
<template data-on="result">
  <div class="e-reveal">
    <div class="e-answer">{{answer}}</div>
    {{#explanation}}<div class="prose e-muted">{{md:explanation}}</div>{{/explanation}}
  </div>
</template>
`,
      css: "",
      js: `const input = etude.$("#answer");
etude.getAnswer(() => input.value);
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); etude.submit(); }
});
etude.onResult(({ grade }) => {
  input.disabled = true;
  input.classList.add(grade.score >= 1 ? "is-correct" : "is-wrong");
});
`,
    },
    grader: { kind: "script", code: "return { score: std.looseEqual(answer, key.answer) ? 1 : 0 };\n" },
  };
}

export const BLANK_SAMPLE = { prompt: "What is the capital of **France**?", answer: "Paris", explanation: "Paris has been the capital since 987." };

export const PREPARE_EXAMPLE = `// Runs on the server before the card is shown. Whatever goes in \`view\` reaches the card;
// \`key\` stays on the server until the answer is graded.
return {
  view: { prompt: fields.prompt },
  key: { answer: fields.answer, explanation: fields.explanation ?? "" },
};
`;

export const GRADE_EXAMPLE = `// Return a score from 0 to 1. \`details\` reaches the card's onResult handler.
return { score: std.looseEqual(answer, key.answer) ? 1 : 0 };
`;

export { cleanField, exportShape } from "./shape";

export function fieldDefaults(def: CardType): Record<string, unknown> {
  return Object.fromEntries(def.fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default]));
}

export async function download(name: string, data: unknown): Promise<void> {
  const blob = new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" });
  await saveBlobFile(blob, name);
}

/** A type that hasn't been saved yet travels from the "new" dialog to the editor through sessionStorage, so a reload keeps it. */
export interface PendingType {
  def: CardType;
  sample?: Record<string, unknown>;
  /** The type it was copied from, used to pick sample data. */
  from?: string;
  /** Types-page folder to file it in once it's saved. */
  folder?: string;
}
const pendingKey = (id: string) => `etude.pendingType.${id}`;
export function stashPending(p: PendingType, routeId = p.def.id) {
  // The editable id can change while reload and discard still use the original route.
  sessionStorage.setItem(pendingKey(routeId), JSON.stringify(p));
}
export function readPending(id: string): PendingType | null {
  try {
    const raw = sessionStorage.getItem(pendingKey(id));
    return raw ? (JSON.parse(raw) as PendingType) : null;
  } catch {
    return null;
  }
}
export function clearPending(id: string) {
  sessionStorage.removeItem(pendingKey(id));
}

export const GRADER_LABEL: Record<string, string> = { self: "Self-rated", script: "Script", ai: "AI", hybrid: "Hybrid" };

/** Pulls card types out of a dropped file: one type, a list of types, or a pack with `types`. */
export function typesFromJson(data: unknown): CardType[] {
  if (Array.isArray(data)) return data.filter(isTypeLike);
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    if (Array.isArray(o.types)) return o.types.filter(isTypeLike);
    if (isTypeLike(o)) return [o as unknown as CardType];
  }
  return [];
}

function isTypeLike(x: unknown): boolean {
  return !!x && typeof x === "object" && typeof (x as any).id === "string" && typeof (x as any).template === "object";
}
