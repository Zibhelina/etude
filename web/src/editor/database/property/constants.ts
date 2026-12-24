import { DATE_FORMATS, TIME_FORMATS } from "../../../../../src/core/database.ts";
import type { FormulaCatalogCategory } from "../../../../../src/core/database-formula.ts";
import { dt, type DatabaseProperty, type PropertyType } from "../shared";

export const ADDABLE_TYPES: readonly PropertyType[] = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "date",
  "person",
  "files",
  "checkbox",
  "url",
  "email",
  "phone",
  "formula",
  "relation",
  "rollup",
  "button",
  "verification",
  "unique_id",
  "created_time",
  "created_by",
  "last_edited_time",
  "last_edited_by",
];

export const NEEDS_CONFIG_TYPES: ReadonlySet<PropertyType> = new Set(["relation", "rollup", "formula", "button"]);

export const STATUS_GROUPS = ["todo", "in_progress", "complete"] as const;

export const DATE_FORMAT_LABELS: Record<(typeof DATE_FORMATS)[number], string> = {
  full: "Full date (December 18, 2026)",
  short: "Short (Dec 18, 2026)",
  month_day_year: "MM/DD/YYYY",
  day_month_year: "DD/MM/YYYY",
  year_month_day: "YYYY-MM-DD",
  relative: "Relative (Today, Tomorrow)",
};

export const TIME_FORMAT_LABELS: Record<(typeof TIME_FORMATS)[number], string> = {
  "12_hour": "12-hour",
  "24_hour": "24-hour",
  hidden: "Hidden",
};

export const COMMON_TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Australia/Sydney",
] as const;

export const VERIFY_DEFAULT_OPTIONS = [
  { value: "", key: "indefinitely" },
  { value: "7", key: "days7" },
  { value: "30", key: "days30" },
  { value: "90", key: "days90" },
  { value: "180", key: "months6" },
  { value: "365", key: "year1" },
] as const;

export const FORMULA_CATEGORIES: readonly { id: "all" | FormulaCatalogCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "property", label: "Properties" },
  { id: "logic", label: "Logic" },
  { id: "math", label: "Math" },
  { id: "text", label: "Text" },
  { id: "date", label: "Date" },
  { id: "list", label: "List" },
  { id: "style", label: "Style" },
  { id: "people", label: "People" },
];

export const ZERO_ARG_FUNCTIONS = new Set(["now", "today", "pi", "e", "id"]);

export const foldText = (s: string) => s.normalize("NFC").toLowerCase();

export const typeLabel = (type: PropertyType) => dt(type === "files" ? "filesMedia" : type === "unique_id" ? "id" : type);

export type Props = { p: DatabaseProperty; patch: (data: Partial<DatabaseProperty>) => void };
