// The card types that ship with Etude, and their translated names.
import { t as defaultT, type TranslateParams } from "./i18n";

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
