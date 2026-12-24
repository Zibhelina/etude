import { t } from "@/lib/i18n";
import type { DatabaseFilter } from "../../../../../src/core/database.ts";
import { dt, type DatabaseProperty } from "../shared";

export function copy(key: string, fallback: string, params?: Record<string, string | number>): string {
  const full = "notes.database." + key;
  const out = t(full, params);
  return out === full ? fallback : out;
}

const numericOps = ["=", "!=", ">", ">=", "<", "<="] as const;

const dateOps = ["is", "is_not", "before", "after", "on_or_before", "on_or_after", "is_within", "is_relative_to_today"] as const;

const textOps = ["contains", "does_not_contain", "is", "is_not", "starts_with", "ends_with"] as const;

export const noValueOps = new Set(["is_empty", "is_not_empty", "is_checked", "is_unchecked"]);

export const dated = (p: DatabaseProperty) => p.type === "date" || p.type === "created_time" || p.type === "last_edited_time";

export const isPersonProp = (p: DatabaseProperty) => p.type === "person" || p.type === "created_by" || p.type === "last_edited_by";

export function operators(p: DatabaseProperty): string[] {
  const preferred: readonly string[] =
    p.type === "number"
      ? numericOps
      : p.type === "checkbox"
        ? ["is_checked", "is_unchecked"]
        : dated(p)
          ? dateOps
          : p.type === "status"
            ? ["is", "is_not", "group_is", "group_is_not"]
            : p.type === "verification"
              ? ["is", "is_not"]
              : isPersonProp(p)
                ? ["contains", "does_not_contain", "is", "is_not"]
                : p.options || p.type === "relation"
                  ? ["is", "is_not", "contains", "does_not_contain"]
                  : p.type === "formula" || p.type === "rollup"
                    ? [...textOps, ...numericOps, ...dateOps.slice(2), "is_checked", "is_unchecked"]
                    : textOps;
  return [...preferred, "is_empty", "is_not_empty"];
}

export type FilterGroup = Extract<DatabaseFilter, { rules: unknown }>;

export type Leaf = Exclude<DatabaseFilter, FilterGroup>;

export const groupFilter = (filter?: DatabaseFilter): FilterGroup =>
  filter && "rules" in filter ? filter : { op: "and", rules: filter ? [filter] : [] };

export const ruleFor = (p: DatabaseProperty): Leaf => ({ propertyId: p.id, operator: operators(p)[0] });

export const countRules = (f: DatabaseFilter): number =>
  "rules" in f ? f.rules.reduce((n, x) => n + countRules(x), 0) : 1;

export const STATUS_GROUPS = ["todo", "in_progress", "complete"] as const;

export const VERIFICATION_STATES = ["verified", "expired", "unverified"] as const;

export const RELATIVE_DIRECTIONS = ["past", "this", "next"] as const;

export const RELATIVE_UNITS = ["day", "week", "month", "year"] as const;

export function parseRelativeInput(raw: string): { direction: "past" | "this" | "next"; count: number; unit: "day" | "week" | "month" | "year" } {
  const m = /^(past|this|next):(\d+):(day|week|month|year)$/i.exec(raw.trim());
  if (m) {
    return {
      direction: m[1].toLowerCase() as "past" | "this" | "next",
      count: Math.max(1, Number(m[2]) || 1),
      unit: m[3].toLowerCase() as "day" | "week" | "month" | "year",
    };
  }
  return { direction: "this", count: 1, unit: "week" };
}

export function formatRelativeLabel(raw: string): string {
  const p = parseRelativeInput(raw);
  const dirLabel = copy("rel." + p.direction, p.direction === "this" ? "This" : p.direction === "past" ? "Past" : "Next");
  if (p.direction === "this") return `${dirLabel} ${dt(p.unit)}`;
  return `${dirLabel} ${p.count} ${dt(p.unit)}`;
}

export function checklistRule(p: DatabaseProperty, rule: DatabaseFilter): Leaf[] | null {
  const supports = !!p.options || p.type === "relation" || isPersonProp(p) || p.type === "verification";
  if (!supports) return null;
  const rules = "rules" in rule ? rule.rules : [rule];
  if (!rules.length || ("rules" in rule && rule.op !== "or")) return null;
  return rules.every(
    (r): r is Leaf =>
      "propertyId" in r &&
      r.propertyId === p.id &&
      (r.operator === "is" || r.operator === "contains") &&
      !Array.isArray(r.value),
  )
    ? rules
    : null;
}
