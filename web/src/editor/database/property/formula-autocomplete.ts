import { FORMULA_CATALOG, type FormulaCatalogEntry } from "../../../../../src/core/database-formula.ts";
import type { DatabaseProperty } from "../shared";
import { ZERO_ARG_FUNCTIONS, foldText, typeLabel } from "./constants";

interface AutocompleteItem {
  id: string;
  kind: "property" | "function" | "method";
  label: string;
  detail: string;
  insertText: string;
  cursorOffset: number;
  replaceStart: number;
  replaceEnd: number;
  entry?: FormulaCatalogEntry;
  prop?: DatabaseProperty;
}

export function propInsertString(dbProperties: readonly DatabaseProperty[], target: DatabaseProperty): string {
  const ambiguousId = dbProperties.some((other) => other.id === target.name && other.id !== target.id);
  return `prop(${JSON.stringify(ambiguousId ? target.id : target.name)})`;
}

export function fnInsertSpec(name: string, isMethod = false): { text: string; offset: number } {
  if (name === "prop") {
    return isMethod ? { text: 'prop("")', offset: 6 } : { text: 'prop("")', offset: 6 };
  }
  if (ZERO_ARG_FUNCTIONS.has(name)) {
    return { text: `${name}()`, offset: name.length + 2 };
  }
  return { text: `${name}()`, offset: name.length + 1 };
}

export function computeFormulaAutocomplete(
  formula: string,
  caret: number,
  properties: readonly DatabaseProperty[],
  selfId: string,
): AutocompleteItem[] {
  const before = formula.slice(0, caret);

  // 1. Inside prop("... or .prop("...
  const propQuoteMatch = /(?:^|[^\w$])prop\(\s*(["'])([^"']*)$/.exec(before);
  if (propQuoteMatch) {
    const quote = propQuoteMatch[1];
    const query = foldText(propQuoteMatch[2]);
    const replaceStart = caret - propQuoteMatch[2].length;
    const afterChar = formula[caret];
    const closeSuffix = afterChar === quote ? "" : `${quote})`;
    return properties
      .filter((x) => x.id !== selfId && (!query || foldText(x.name).includes(query)))
      .slice(0, 10)
      .map((x) => {
        const text = x.name + closeSuffix;
        return {
          id: `prop:${x.id}`,
          kind: "property",
          label: x.name,
          detail: typeLabel(x.type),
          insertText: text,
          cursorOffset: text.length,
          replaceStart,
          replaceEnd: caret,
          prop: x,
        };
      });
  }

  // 2. Dot-chained method after `.`
  const dotMatch = /\.([A-Za-z_0-9]*)$/.exec(before);
  if (dotMatch) {
    const query = dotMatch[1].toLowerCase();
    const replaceStart = caret - dotMatch[1].length;
    return FORMULA_CATALOG.filter((entry) => entry.method && (!query || entry.name.toLowerCase().includes(query)))
      .slice(0, 10)
      .map((entry) => {
        const spec = fnInsertSpec(entry.name, true);
        return {
          id: `method:${entry.name}`,
          kind: "method",
          label: `.${entry.name}()`,
          detail: entry.signature,
          insertText: spec.text,
          cursorOffset: spec.offset,
          replaceStart,
          replaceEnd: caret,
          entry,
        };
      });
  }

  // 3. Bare identifier word
  const wordMatch = /(?:^|[^.\w"'])([A-Za-z_][A-Za-z_0-9]*)$/.exec(before);
  if (wordMatch) {
    const token = wordMatch[1];
    const query = foldText(token);
    const replaceStart = caret - token.length;
    const matchedProps: AutocompleteItem[] = properties
      .filter((x) => x.id !== selfId && foldText(x.name).includes(query))
      .slice(0, 5)
      .map((x) => {
        const text = propInsertString(properties, x);
        return {
          id: `p:${x.id}`,
          kind: "property",
          label: x.name,
          detail: typeLabel(x.type),
          insertText: text,
          cursorOffset: text.length,
          replaceStart,
          replaceEnd: caret,
          prop: x,
        };
      });
    const matchedFns: AutocompleteItem[] = FORMULA_CATALOG.filter((entry) =>
      entry.name.toLowerCase().startsWith(query) || entry.name.toLowerCase().includes(query),
    )
      .sort((a, b) => {
        const aStarts = a.name.toLowerCase().startsWith(query) ? 0 : 1;
        const bStarts = b.name.toLowerCase().startsWith(query) ? 0 : 1;
        return aStarts - bStarts || a.name.localeCompare(b.name);
      })
      .slice(0, 8)
      .map((entry) => {
        const spec = fnInsertSpec(entry.name);
        return {
          id: `fn:${entry.name}`,
          kind: "function",
          label: entry.name,
          detail: entry.signature,
          insertText: spec.text,
          cursorOffset: spec.offset,
          replaceStart,
          replaceEnd: caret,
          entry,
        };
      });
    return [...matchedProps, ...matchedFns].slice(0, 10);
  }

  return [];
}
