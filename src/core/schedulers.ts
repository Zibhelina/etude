// Schedulers other than FSRS. A scheduler decides when a card comes back and what state it keeps;
// like a grader it's a script, so anyone can write one that fits the practice (a daily drill, a
// Leitner box, "every Monday"). FSRS stays built into the engine and is the default.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SchedulerDef, SchedulerOption } from "./model.ts";
import { parse } from "./util.ts";
import { checkSyntax, runScript } from "./sandbox.ts";

export const FSRS = "fsrs";
export const SCHEDULER_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const OPTION_KINDS = new Set(["number", "boolean", "text"]);
export const SCHEDULE_PARAMS = ["card", "attempt", "options", "ctx"];
/** How many day starts a script gets in `ctx.day` (today is 0). */
export const DAY_HORIZON = 400;

/** What FSRS looks like in a list of schedulers, so the UI can offer it beside the scripts. */
export const FSRS_SUMMARY = {
  id: FSRS,
  name: "FSRS",
  description: "Spaced repetition: each card comes back right before you'd forget it. For things you want to remember.",
  ratings: true,
  options: [] as SchedulerOption[],
  stats: null,
  builtin: true,
  script: false,
};

/** A scheduler directory: `scheduler.json` plus `schedule.js` (which wins over a `schedule` key in the json). */
export function loadSchedulerDir(dir: string): SchedulerDef {
  const meta = JSON.parse(readFileSync(join(dir, "scheduler.json"), "utf8"));
  const file = join(dir, "schedule.js");
  return { ...meta, schedule: existsSync(file) ? readFileSync(file, "utf8") : meta.schedule };
}

export function loadBuiltinSchedulers(root: string): SchedulerDef[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, "scheduler.json")))
    .map((d) => loadSchedulerDir(join(root, d.name)))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function optionName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 256 && /^[A-Za-z_]\w*$/.test(name) && name !== "__proto__";
}

function groupPath(value: unknown): value is string {
  return typeof value === "string" && value.length <= 256 && /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(value);
}

function numericDefault(value: unknown, option: SchedulerOption): value is number {
  return typeof value === "number" && Number.isFinite(value) &&
    !(typeof option.min === "number" && value < option.min) && !(typeof option.max === "number" && value > option.max);
}

export function schedulerName(id: string, name: unknown): string {
  return typeof name === "string" && name.trim() ? name : id;
}

/** Only persisted rows may predate validation. Project the supported fields without rewriting the original. */
export function readScheduler(id: string, json: string): SchedulerDef {
  const raw = parse<Partial<SchedulerDef> | null>(json, null) ?? {};
  const def: SchedulerDef = { id, name: schedulerName(id, raw.name), schedule: typeof raw.schedule === "string" ? raw.schedule : "" };
  if (typeof raw.description === "string") def.description = raw.description;
  if (typeof raw.ratings === "boolean") def.ratings = raw.ratings;
  if (groupPath(raw.stats?.groupBy)) {
    def.stats = { groupBy: raw.stats.groupBy };
    if (typeof raw.stats.label === "string") def.stats.label = raw.stats.label;
  }
  if (Array.isArray(raw.options)) {
    const options = new Map<string, SchedulerOption>();
    for (const o of raw.options) {
      if (!optionName(o?.name) || !OPTION_KINDS.has(o.kind) || options.has(o.name)) continue;
      const option: SchedulerOption = { name: o.name, kind: o.kind };
      for (const key of ["label", "description", "suffix"] as const) {
        if (typeof o[key] === "string") option[key] = o[key];
      }
      if (o.kind === "number") {
        if (Number.isFinite(o.min)) option.min = o.min;
        if (o.max !== undefined && Number.isFinite(o.max) && (option.min === undefined || o.max >= option.min)) option.max = o.max;
        if (numericDefault(o.default, option)) option.default = o.default;
      } else if ((o.kind === "text" && typeof o.default === "string") || (o.kind === "boolean" && typeof o.default === "boolean")) {
        option.default = o.default;
      }
      options.set(o.name, option);
    }
    def.options = [...options.values()];
  }
  return def;
}

export function validateScheduler(def: unknown): string[] {
  const e: string[] = [];
  const s = def as Partial<SchedulerDef>;
  if (!s || typeof s !== "object" || Array.isArray(s)) return ["scheduler must be an object"];
  if (typeof s.id !== "string" || !SCHEDULER_ID.test(s.id)) e.push("id must be a lowercase slug (a-z, 0-9, -)");
  else if (s.id === FSRS) e.push('"fsrs" is the built-in scheduler and can\'t be replaced');
  if (typeof s.name !== "string" || !s.name.trim()) e.push("name is required");
  const text = (field: string, value: unknown, max = 256) => {
    if (value !== undefined && (typeof value !== "string" || value.length > max || value.includes("\0"))) {
      e.push(`${field} must be text of at most ${max} characters without NUL`);
    }
  };
  text("name", s.name);
  text("description", s.description, 4096);
  if (s.ratings !== undefined && typeof s.ratings !== "boolean") e.push("ratings must be true or false");
  if (s.stats !== undefined) {
    const st = s.stats as Partial<SchedulerDef["stats"] & object>;
    if (!st || typeof st !== "object" || Array.isArray(st)) e.push("stats must be an object");
    else {
      if (!groupPath(st.groupBy)) e.push("stats.groupBy must name a value in the state, e.g. \"box\"");
      text("stats.label", st.label);
    }
  }
  if (s.options !== undefined) {
    if (!Array.isArray(s.options) || s.options.length > 256) e.push("options must be an array of at most 256 entries");
    else {
      const seen = new Set<string>();
      for (const [i, o] of s.options.entries()) {
        const path = `options[${i}]`;
        if (!o || typeof o !== "object" || Array.isArray(o)) {
          e.push(`${path} must be an object`);
          continue;
        }
        if (!optionName(o.name)) e.push(`${path}.name must be an identifier`);
        else if (seen.has(o.name)) e.push(`option ${o.name} is defined twice`);
        else seen.add(o.name);
        text(`${path}.label`, o.label);
        text(`${path}.description`, o.description, 4096);
        text(`${path}.suffix`, o.suffix);
        if (!OPTION_KINDS.has(o.kind)) e.push(`${path}.kind must be number, boolean or text`);
        for (const key of ["min", "max"] as const) {
          if (o[key] !== undefined && (o.kind !== "number" || !Number.isFinite(o[key]))) e.push(`${path}.${key} must be a finite bound on a number option`);
        }
        if (o.kind === "number") {
          if (typeof o.min === "number" && typeof o.max === "number" && o.min > o.max) e.push(`${path}.min exceeds max`);
          if (o.default !== undefined && !numericDefault(o.default, o)) {
            e.push(`${path}.default must be a finite number within bounds`);
          }
        } else if (o.kind === "boolean" && o.default !== undefined && typeof o.default !== "boolean") {
          e.push(`${path}.default must be true or false`);
        } else if (o.kind === "text") text(`${path}.default`, o.default, 4096);
      }
    }
  }
  if (typeof s.schedule !== "string" || !s.schedule.trim()) e.push("schedule (the script) is required");
  else {
    const err = checkSyntax(s.schedule, SCHEDULE_PARAMS, `${typeof s.id === "string" ? s.id : "scheduler"}/schedule`);
    if (err) e.push(err);
  }
  return e;
}

/** The deck's option values over the scheduler's defaults, coerced to each option's kind. */
export function resolveOptions(def: SchedulerDef, given: Record<string, unknown> | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const o of def.options ?? []) {
    let v = given && o.name in given ? given[o.name] : o.default;
    if (o.kind === "number") {
      v = Number(v);
      if (!Number.isFinite(v)) v = Number(o.default ?? 0);
      if (o.min !== undefined) v = Math.max(o.min, v as number);
      if (o.max !== undefined) v = Math.min(o.max, v as number);
    } else if (o.kind === "boolean") v = v === true || v === "true" || v === 1;
    else v = v == null ? "" : String(v);
    out[o.name] = v;
  }
  return out;
}

/** What a scheduler script sees about the card. */
export interface ScriptCard {
  /** The scheduler's own state from last time (whatever it returned), null before the first review. */
  state: unknown;
  /** Reviews so far, not counting this one. */
  reps: number;
  due: string;
  lastReview: string | null;
  created: string;
}

/** What a scheduler script sees about this answer. */
export interface ScriptAttempt {
  /** 1-4 when the scheduler asks for ratings, else null. */
  rating: number | null;
  /** The grader's score 0..1, null when self-rated or not graded. */
  score: number | null;
  verdict: string | null;
  /** Whatever the grader put in `details` (WPM, accuracy, per-part marks...). */
  details: unknown;
  /** Time spent on the card, ms. */
  ms: number | null;
  at: string;
}

export interface ScriptCtx {
  now: string;
  /** `day[n]`: the start of the study day n days from today, in the learner's time zone (`day[0]` is today). */
  day: string[];
  /** Reviews of this card since today started, not counting this one. */
  doneToday: number;
  /** Earlier results for this card, oldest first (at most 50). */
  history: { at: string; rating: number | null; score: number | null }[];
}

export class SchedulerError extends Error {}

/** FNV-1a over the UTF-16 code units: the same 32 bits in every JavaScript engine. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/**
 * Runs a scheduler script. Returns the next due date (ISO) and the state to keep. The script's
 * Math.random is seeded by the card's key (`cardKey`) and the number of this review, so cards
 * answered alike draw differently and every device draws the same; without a key, by the number alone.
 */
export function runSchedule(def: SchedulerDef, card: ScriptCard, attempt: ScriptAttempt, options: Record<string, unknown>, ctx: ScriptCtx, key?: string): { due: string; state: unknown } {
  const out = runScript<{ due?: unknown; state?: unknown }>(def.schedule, {
    params: SCHEDULE_PARAMS,
    args: { card, attempt, options, ctx },
    clock: ctx.now,
    seed: key === undefined ? card.reps + 1 : hash32(`${key}:${card.reps + 1}`),
    where: `${def.id}/schedule`,
    timeoutMs: 500,
  });
  if (!out || typeof out !== "object") throw new SchedulerError(`${def.id}/schedule must return { due, state }`);
  let due: Date;
  if (typeof out.due === "number") due = new Date(out.due);
  else if (typeof out.due === "string") due = new Date(out.due);
  else if (out.due == null) due = new Date(ctx.now);
  else throw new SchedulerError(`${def.id}/schedule: due must be an ISO date or a timestamp`);
  if (Number.isNaN(due.getTime())) throw new SchedulerError(`${def.id}/schedule: due "${String(out.due)}" isn't a date`);
  return { due: due.toISOString(), state: out.state === undefined ? null : out.state };
}
