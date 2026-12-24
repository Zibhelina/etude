import { type Budget, isDateRange, isFormulaRichText, isFormulaRowRef, richPlainText, type RuntimeValue, spend } from "./formula-types.ts";

export const isEmpty = (v: RuntimeValue): boolean => {
  if (v == null || v === "") return true;
  if (Array.isArray(v)) return !v.length;
  if (isFormulaRichText(v)) return richPlainText(v) === "";
  return false;
};

export const text = (v: RuntimeValue, budget: Budget, pos: number): string => {
  if (isFormulaRichText(v)) return richPlainText(v);
  if (isFormulaRowRef(v)) return v.title;
  if (isDateRange(v)) return v.start + (v.end ? " → " + v.end : "");
  if (Array.isArray(v)) {
    return v.map((item) => {
      spend(budget, 1, pos);
      const s = text(item, budget, pos);
      if (!Array.isArray(item)) spend(budget, s.length, pos);
      return s;
    }).join(", ");
  }
  return String(v ?? "");
};

export function valuesEqual(a: RuntimeValue, b: RuntimeValue, budget: Budget, pos: number): boolean {
  if (a === b) return true;
  if (isFormulaRowRef(a) && isFormulaRowRef(b)) return a.id === b.id && a.title === b.title;
  if (isFormulaRowRef(a) && typeof b === "string") return a.title === b;
  if (typeof a === "string" && isFormulaRowRef(b)) return a === b.title;
  if (isFormulaRichText(a) && isFormulaRichText(b)) {
    return a.segments.length === b.segments.length && JSON.stringify(a.segments) === JSON.stringify(b.segments);
  }
  if (isFormulaRichText(a) && typeof b === "string") return richPlainText(a) === b;
  if (typeof a === "string" && isFormulaRichText(b)) return a === richPlainText(b);
  if (isDateRange(a) && isDateRange(b)) return a.start === b.start && (a.end ?? null) === (b.end ?? null);
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, idx) => {
      spend(budget, 1, pos);
      return valuesEqual(item, b[idx], budget, pos);
    });
  }
  return false;
}

interface SortKey { value: RuntimeValue; empty: boolean; text: string }

/** Read once per item, so a sort doesn't walk a list again for each comparison. */
export const sortKey = (value: RuntimeValue, budget: Budget, pos: number): SortKey =>
  ({ value, empty: isEmpty(value), text: isDateRange(value) ? value.start : text(value, budget, pos) });

export function compareSortKeys(a: SortKey, b: SortKey): number {
  if (a.empty || b.empty) return a.empty && b.empty ? 0 : a.empty ? 1 : -1;
  if (typeof a.value === "number" && typeof b.value === "number") return a.value - b.value;
  if (typeof a.value === "boolean" && typeof b.value === "boolean") return Number(a.value) - Number(b.value);
  return a.text < b.text ? -1 : a.text > b.text ? 1 : 0;
}
