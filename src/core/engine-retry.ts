import { EtudeError } from "./errors.ts";
import type { CardTypeDef, RetrySpec } from "./model.ts";

/** Checks what prepare returned as `retry`. */
export function retrySpec(def: Pick<CardTypeDef, "id" | "fields">, raw: unknown): RetrySpec {
  const bad = (why: string) => new EtudeError(`${def.id}/prepare: retry ${why}`);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw bad("must be an object");
  const r = raw as Record<string, unknown>;
  const out: RetrySpec = {};
  if (r.when != null) {
    if (typeof r.when !== "string" || !r.when.trim() || r.when.length > 4000) throw bad("when must be text of up to 4000 characters");
    out.when = r.when.trim();
  }
  if (r.conceal != null) {
    const list = Array.isArray(r.conceal) ? r.conceal : [r.conceal];
    if (!list.every((x) => typeof x === "string")) throw bad("conceal must be text or a list of text");
    out.conceal = [...new Set((list as string[]).map((x) => x.trim()).filter(Boolean))];
  }
  if (r.format != null) {
    if (typeof r.format !== "string" || !r.format.includes("{hint}")) throw bad("format must be text containing {hint}");
    out.format = r.format;
  }
  if (r.hintField != null) {
    const f = def.fields.find((f) => f.name === r.hintField);
    if (!f || !["text", "markdown"].includes(f.kind) || f.required) throw bad("hintField must name an optional text field");
    out.hintField = f.name;
  }
  return out;
}

/** A grader's hint as shown: concealed text (with or without accents, any case) becomes "…", then the type's format applies. */
export function retryHint(hint: string, spec: RetrySpec | undefined): string {
  let safe = hint.trim().normalize("NFC");
  for (const text of spec?.conceal ?? []) {
    const t = text.normalize("NFC");
    for (const variant of new Set([t, t.normalize("NFD").replace(/\p{M}/gu, "")])) {
      const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      safe = safe.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"), "…");
    }
  }
  return (spec?.format ?? "{hint}").replace("{hint}", () => safe);
}
