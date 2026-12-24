import type { AgentItem, AssistantContent, ContextUse, FileDiff, PlanEntry } from "./agent-types.ts";

/** Diffs kept per step, and the characters kept of each text. */
const MAX_DIFFS = 8;
const MAX_DIFF_CHARS = 60_000;

const PLAN_TOOL_RE = /^(?:run\s+|mcp\s+tool\s+)?(?:update_steps|todowrite|todo_write|update_plan|write_todos|create_plan|todo|plan)$/i;

function normalizePlanStatus(raw: unknown): PlanEntry["status"] {
  const s = String(raw ?? "").trim().toLowerCase().replaceAll("-", "_");
  if (s === "completed" || s === "done") return "completed";
  if (s === "in_progress" || s === "active" || s === "running") return "in_progress";
  if (s === "skipped") return "skipped";
  if (s === "failed" || s === "error") return "failed";
  return "pending";
}

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  if (!trimmed || (trimmed[0] !== "[" && trimmed[0] !== "{")) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return null;
  }
}

/** Whether an ACP tool call title or name represents a structured checklist/plan update. */
export function isPlanToolTitle(raw: unknown): boolean {
  const s = String(raw ?? "").trim();
  if (!s || s.length > 64) return false;
  return PLAN_TOOL_RE.test(s);
}

/** A plan as a model or an agent sent it, cleaned: at most 50 steps of at most 300 characters. */
export function cleanPlan(raw: unknown): PlanEntry[] {
  const parsed = typeof raw === "string" ? parseJsonValue(raw) : raw;
  if (!Array.isArray(parsed)) return [];
  const out: PlanEntry[] = [];
  for (const e of parsed.slice(0, 50)) {
    const content = String(e?.content ?? e?.title ?? e?.step ?? e?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!content) continue;
    const status = normalizePlanStatus(e?.status);
    const priority = e?.priority === "high" || e?.priority === "medium" || e?.priority === "low" ? e.priority : undefined;
    out.push({ content, status, ...(priority ? { priority } : {}) });
  }
  return out;
}

/** Extracts normalized plan entries from an ACP tool call carrying `rawInput` / `args` (e.g. TodoWrite, update_plan, update_steps). */
export function planEntriesFromToolCall(u: { title?: unknown; name?: unknown; rawInput?: unknown; args?: unknown }): PlanEntry[] | null {
  if (!isPlanToolTitle(u.name) && !isPlanToolTitle(u.title)) return null;
  const sources = [u.rawInput, u.args];
  for (const src of sources) {
    const parsed = parseJsonValue(src);
    if (!parsed) continue;
    if (Array.isArray(parsed)) {
      const entries = cleanPlan(parsed);
      if (entries.length) return entries;
      continue;
    }
    if (typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      for (const key of ["steps", "todos", "plan", "entries"]) {
        if (key in obj) {
          const entries = cleanPlan(obj[key]);
          if (entries.length) return entries;
        }
      }
    }
  }
  return null;
}

/** The reply's plan becomes `entries`: the one plan item is updated where it first appeared. */
export function setPlan(items: AgentItem[], entries: PlanEntry[]) {
  const it = items.find((i): i is Extract<AgentItem, { type: "plan" }> => i.type === "plan");
  if (it) it.entries = entries;
  else items.push({ type: "plan", entries });
}

/** The files an ACP tool call says it changed, kept small enough to save with the reply. */
export function diffsOf(content: unknown): FileDiff[] {
  const out: FileDiff[] = [];
  for (const c of Array.isArray(content) ? content : []) {
    if (c?.type !== "diff" || typeof c.path !== "string" || typeof c.newText !== "string" || out.length >= MAX_DIFFS) continue;
    let oldText = typeof c.oldText === "string" ? c.oldText : null;
    let newText = c.newText;
    let startLine: number | undefined;
    let cut = false;
    // For large files, trim unchanged leading/trailing lines first so edits late in the file still show up.
    if (oldText !== null && (oldText.length > MAX_DIFF_CHARS || newText.length > MAX_DIFF_CHARS)) {
      const a = oldText.split("\n");
      const b = newText.split("\n");
      let head = 0;
      while (head < a.length && head < b.length && a[head] === b[head]) head++;
      let tail = 0;
      while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
      const from = Math.max(0, head - 3);
      const aEnd = Math.min(a.length, a.length - tail + 3);
      const bEnd = Math.min(b.length, b.length - tail + 3);
      oldText = a.slice(from, aEnd).join("\n");
      newText = b.slice(from, bEnd).join("\n");
      if (from > 0) startLine = from + 1;
    }
    if (newText.length > MAX_DIFF_CHARS || (oldText?.length ?? 0) > MAX_DIFF_CHARS) {
      cut = true;
      oldText = oldText === null ? null : oldText.slice(0, MAX_DIFF_CHARS);
      newText = newText.slice(0, MAX_DIFF_CHARS);
    }
    out.push({ path: c.path, oldText, newText, ...(startLine ? { startLine } : {}), ...(cut ? { cut: true } : {}) });
  }
  return out;
}

/** A reply that ended leaves no tool running: what never finished counts as failed, or as denied when the reply was cut short. */
export function settleTools(items: AgentItem[], cut: boolean) {
  for (const it of items) {
    if (it.type === "tool" && (it.status === "running" || it.status === "waiting")) {
      delete it.question;
      it.status = cut ? "denied" : "error";
    }
  }
}

type ReplyParts = Pick<AssistantContent, "text" | "items" | "llm" | "model" | "ms" | "changed" | "modelRef"> & {
  changes?: AssistantContent["changes"];
  error?: string;
  stopped: boolean;
  cut: boolean;
  shown: Record<string, string>;
  usage?: ContextUse;
};

/** A reply as it is stored: only what applies to it is written. */
export function replyContent({ text, items, llm, model, ms, changed, modelRef, changes, error, stopped, cut, shown, usage }: ReplyParts): AssistantContent {
  return {
    text, items, llm, model, ms, changed, modelRef,
    ...(changes?.length ? { changes } : {}),
    ...(error ? { error } : {}),
    ...(stopped ? { stopped: true } : {}),
    ...(cut ? { cut: true } : {}),
    ...(Object.keys(shown).length ? { shown } : {}),
    ...(usage ? { usage } : {}),
  };
}
