// Small helpers shared by the engine and its modules.

export const parse = <T>(s: string | null | undefined, fallback: T): T => {
  if (s == null) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

export const deckParts = (name: string) => name.split("::").map((s) => s.trim()).filter(Boolean);

/** Two Market author names are the same author whatever their case and spacing. */
export const sameAuthor = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toLowerCase() === b.replace(/\s+/g, " ").trim().toLowerCase();

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic JSON string with keys sorted lexicographically at every nesting level (handles own `__proto__` and `.toJSON()`). */
export function canonicalJson(value: unknown): string {
  const ser = (v: unknown): string | undefined => {
    if (v && typeof v === "object" && typeof (v as { toJSON?: unknown }).toJSON === "function") {
      v = (v as { toJSON(): unknown }).toJSON();
    }
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return `[${Array.from(v, (el) => ser(el) ?? "null").join(",")}]`;
    const o = v as Record<string, unknown>;
    const parts: string[] = [];
    for (const k of Object.keys(o).sort()) {
      const s = ser(o[k]);
      if (s !== undefined) parts.push(`${JSON.stringify(k)}:${s}`);
    }
    return `{${parts.join(",")}}`;
  };
  return ser(value) as string;
}

/** Two piles in one order that finishes both together, given how many of each were done already. Ties go to `a`. */
export function interleave<T>(a: T[], b: T[], doneA = 0, doneB = 0): T[] {
  const out: T[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    const takeA = j >= b.length || (i < a.length && (doneA + i) / (doneA + a.length) <= (doneB + j) / (doneB + b.length));
    out.push(takeA ? a[i++] : b[j++]);
  }
  return out;
}
