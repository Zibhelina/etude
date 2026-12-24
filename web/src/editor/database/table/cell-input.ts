import type { DatabaseProperty, CellValue } from "../shared";

export const PRINTABLE_INLINE_TYPES = new Set(["title", "text", "number", "url", "email", "phone"]);

export const BULK_DRAFT_TYPES = new Set(["title", "text", "number", "url", "email", "phone"]);

export function pasteValue(p: DatabaseProperty, text: string): CellValue {
  const trimmed = text.trim();
  if (!trimmed) return p.type === "title" ? "" : null;
  if (p.options) {
    const options = p.options;
    const match = (v: string) => options.find((o) => o.name.toLowerCase() === v.toLowerCase())?.id ?? v;
    return p.type === "multi_select" ? trimmed.split(/,\s*/).filter(Boolean).map(match) : match(trimmed);
  }
  switch (p.type) {
    case "checkbox":
      return /^(true|1|yes|✓)$/i.test(trimmed);
    case "number": {
      const cleaned = trimmed.replace(/[, $%€£]/g, "");
      if (!cleaned) return null;
      const num = Number(cleaned);
      return Number.isFinite(num) ? num : null;
    }
    case "date": {
      const [start, end] = trimmed.split(" → ");
      return end ? { start, end } : { start };
    }
    case "files":
    case "relation":
    case "multi_select":
    case "person":
      return trimmed.split(/,\s*/).filter(Boolean);
    default:
      return text;
  }
}

export function clearedCellValue(p: DatabaseProperty): CellValue {
  switch (p.type) {
    case "checkbox":
      return false;
    case "multi_select":
    case "relation":
    case "files":
    case "person":
      return [];
    case "verification":
      return { state: "unverified" };
    default:
      return null;
  }
}
