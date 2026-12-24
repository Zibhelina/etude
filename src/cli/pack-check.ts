// Static checks for pack files: structure per built-in type, ids, and every generator over many seeds.
// Runs without a database; `etude pack check` and scripts/check-pack.ts both use it.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBuiltinTypes, validateType, ITEM_ID } from "../core/types.ts";
import { loadBuiltinSchedulers, validateScheduler } from "../core/schedulers.ts";
import { runScript } from "../core/sandbox.ts";
import { sigmoid, toLogit, type Learner } from "../core/learner.ts";
import { buildGraph, CONCEPT, NEEDS, under } from "../core/prereqs.ts";
import math from "../../runtime/mathexpr.js";

// Packs are written by hand or by other programs, so every value is checked before it's trusted.
type Json = Record<string, unknown>;
interface PackField { name: string; required?: boolean; default?: unknown }
interface PackType {
  id: string;
  fields?: PackField[];
  faces?: string[];
  facesWhen?: unknown;
  prepare?: unknown;
  skills?: Record<string, string>;
  variants?: { field: string; difficulty?: string; requires?: string };
}
interface PackItem { id?: unknown; deck?: unknown; type: string; tags?: unknown; fields?: Json }
interface PackDeck { id?: string; name?: string; preset?: string; config?: { scheduler?: string } }
interface PackFile {
  etude?: unknown;
  types?: PackType[];
  schedulers?: { id?: string }[];
  decks?: PackDeck[];
  presets?: PackDeck[];
  items?: PackItem[];
}

export interface PackCheck {
  file: string;
  ok: boolean;
  items: number;
  generated: number;
  types: Record<string, number>;
  errors: string[];
  warnings: string[];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRng(seed: number) {
  const next = mulberry32(seed);
  return {
    seed,
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    float: (min: number, max: number, d = 2) => Number((min + next() * (max - min)).toFixed(d)),
    pick: <T>(arr: T[]) => arr[Math.floor(next() * arr.length)],
    shuffle: <T>(arr: T[]) => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    },
    bool: (p = 0.5) => next() < p,
  };
}

const isStr = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const BUILTIN_TYPES = loadBuiltinTypes(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "types"));
const BUILTIN_SCHEDULER_IDS = loadBuiltinSchedulers(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "schedulers")).map((sc) => sc.id);
export const BUILTIN_TYPE_IDS = BUILTIN_TYPES.map((t) => t.id);

function checkFields(err: (m: string) => void, warn: (m: string) => void, type: string, f: Json, customTypes: Map<string, PackType>, knownTypes: Set<string>) {
  const need = (k: string, ok: (v: unknown) => boolean, what: string) => {
    if (!ok(f[k])) err(`field "${k}" must be ${what}`);
  };
  switch (type) {
    case "basic":
      need("front", isStr, "markdown");
      need("back", isStr, "markdown");
      break;
    case "typed":
      need("prompt", isStr, "markdown");
      if (!Array.isArray(f.answers) || !f.answers.length || !f.answers.every(isStr)) err(`"answers" must be a non-empty string array`);
      if (f.match === "regex") for (const a of (f.answers ?? []) as string[]) try { new RegExp(a); } catch { err(`bad regex ${a}`); }
      break;
    case "numeric":
      need("prompt", isStr, "markdown");
      if (Array.isArray(f.parts)) {
        if (!f.parts.length) err("parts is empty");
        (f.parts as Json[]).forEach((p, i) => {
          if (!isStr(p.label)) err(`parts[${i}].label missing`);
          if (!isNum(p.answer)) err(`parts[${i}].answer must be a finite number (got ${p.answer})`);
        });
      } else if (!isNum(f.answer)) err(`"answer" must be a finite number (got ${f.answer})`);
      break;
    case "mcq": {
      need("prompt", isStr, "markdown");
      if (!Array.isArray(f.options) || f.options.length < 2) { err("options needs 2+ entries"); break; }
      const options = f.options as (Json | null)[];
      if (!options.every((o) => isStr(o?.text))) err("every option needs text");
      if (f.multiple !== undefined && typeof f.multiple !== "boolean") err("multiple must be a boolean");
      if (options.some((o) => o?.correct !== undefined && typeof o.correct !== "boolean")) err("option.correct must be a boolean");
      const correct = options.filter((o) => o?.correct === true).length;
      if (!correct) err("no option is marked correct");
      if (correct > 1 && f.multiple === false) err("multiple is false but more than one option is marked correct");
      break;
    }
    case "order":
      need("prompt", isStr, "markdown");
      if (!Array.isArray(f.steps) || f.steps.length < 3 || !f.steps.every(isStr)) err("steps needs 3+ markdown strings");
      if (new Set(f.steps as string[]).size !== (f.steps as string[] | undefined)?.length) err("steps must be distinct");
      break;
    case "match":
      need("prompt", isStr, "markdown");
      if (!Array.isArray(f.pairs) || f.pairs.length < 3) err("pairs needs 3+ [left, right]");
      else if (!f.pairs.every((p: unknown) => Array.isArray(p) && p.length === 2 && isStr(p[0]) && isStr(p[1]))) err("each pair is [left, right] strings");
      else if (new Set((f.pairs as [string, string][]).map((p) => p[1])).size !== f.pairs.length) err("right sides must be distinct");
      break;
    case "cloze": {
      need("text", isStr, "markdown");
      // Only check for a blank here. A single closing brace may be part of a TeX answer.
      const text = String(f.text ?? "");
      const start = text.indexOf("{{");
      const end = text.indexOf("}}", start + 2);
      if (start < 0 || end < 0 || !text.slice(start + 2, end).split("::", 1)[0].split("|").some(isStr)) err("cloze text has no {{blanks}}");
      break;
    }
    case "free":
      need("prompt", isStr, "markdown");
      need("reference", isStr, "markdown");
      if (!isStr(f.rubric)) warn("free item without a rubric grades less consistently");
      break;
    case "draw":
      need("prompt", isStr, "markdown");
      need("reference", isStr, "markdown");
      break;
    case "math":
      need("prompt", isStr, "markdown");
      if (!Array.isArray(f.answers) || !f.answers.length || !f.answers.every(isStr)) err(`"answers" must be a non-empty string array`);
      else
        for (const a of f.answers) {
          try {
            math.parse(a);
          } catch (e) {
            err(`answer ${JSON.stringify(a)} can't be read: ${(e as Error).message}`);
          }
        }
      if (f.form !== undefined && !["any", "exact", "same"].includes(f.form as string)) err(`"form" must be any, exact or same`);
      break;
    case "code": {
      need("prompt", isStr, "markdown");
      if (f.tests === undefined) {
        if (!isStr(f.rubric) && !isStr(f.reference)) warn("code item without tests needs a reference or rubric for the AI grader");
        break;
      }
      if (!Array.isArray(f.tests) || !f.tests.length || !f.tests.every((t: unknown) => Array.isArray(t) && t.length === 2 && isStr(t[0]))) {
        err(`"tests" must be [["expression", expected], ...]`);
        break;
      }
      const lang = String(f.language ?? "python").toLowerCase();
      if (!["js", "javascript", "node", "mjs", "ecmascript"].includes(lang)) warn(`tests only run for JavaScript; this ${lang} item will be graded by AI`);
      else if (isStr(f.reference)) {
        // The reference solution has to pass its own tests.
        const def = BUILTIN_TYPES.find((t) => t.id === "code")!;
        try {
          const out = runScript<{ score?: number; feedback?: string }>((def.grader as { code: string }).code, {
            params: ["answer", "view", "key", "fields"],
            args: { answer: f.reference, view: { language: f.language }, key: { tests: f.tests }, fields: f },
            where: "code/grade",
            timeoutMs: 2000,
          });
          if (out?.score !== 1) err(`the reference fails its tests: ${out?.feedback ?? "no result"}`);
        } catch (e) {
          err(`the reference couldn't be tested: ${(e as Error).message}`);
        }
      } else warn("add a reference solution so the tests can be checked against it");
      break;
    }
    default: {
      const builtin = BUILTIN_TYPES.find((t) => t.id === type);
      if (builtin) {
        for (const spec of builtin.fields) if (spec.required && (f[spec.name] === undefined || f[spec.name] === null || f[spec.name] === "")) err(`missing field "${spec.name}"`);
        break;
      }
      const def = customTypes.get(type);
      if (def) {
        for (const spec of def.fields ?? []) if (spec.required && (f[spec.name] === undefined || f[spec.name] === null || f[spec.name] === "")) err(`missing field "${spec.name}"`);
      } else if (!knownTypes.has(type)) err(`unknown type "${type}"`);
    }
  }
}

// Learners a type has to cope with: none (adaptation off), a new card, a struggling and a strong learner, a practice session.
const SAMPLE_LEARNERS = [
  { label: "a new card", goal: "teach", ability: 0, known: 0.5, seen: 0, card: { state: "new", reps: 0, lapses: 0, stability: 0, retrievability: null, scores: [] } },
  { label: "a struggling learner", goal: "measure", ability: -2, known: 0.3, seen: 3, card: { state: "relearning", reps: 6, lapses: 4, stability: 1.5, retrievability: 0.6, scores: [0, 0.5, 0] } },
  { label: "a strong learner", goal: "measure", ability: 2, known: 1, seen: 1, card: { state: "review", reps: 9, lapses: 0, stability: 60, retrievability: 0.95, scores: [1, 1, 1] } },
  { label: "a practice session", goal: "practice", ability: 1, known: 1, seen: 2, card: { state: "review", reps: 4, lapses: 1, stability: 12, retrievability: 0.9, scores: [1, 0.5, 1] } },
] as const;

function sampleLearner(s: (typeof SAMPLE_LEARNERS)[number], skill: string): Learner {
  return {
    asOf: "2026-01-01T00:00:00.000Z",
    goal: s.goal,
    target: 0.9,
    skill,
    ability: { [skill]: s.ability },
    success: { [skill]: sigmoid(s.ability) },
    answers: { [skill]: 40 },
    level: null,
    card: { ...s.card, scores: [...s.card.scores] },
    placement: false,
    quickCheck: false,
  };
}

/** A custom type's prepare must work without a learner and with any learner: run it on a few items, every face they have. */
function checkPrepare(err: (m: string) => void, def: PackType, f: Json) {
  if (!isStr(def.prepare)) return;
  const fields: Json = { ...Object.fromEntries((def.fields ?? []).filter((x) => x.default !== undefined).map((x) => [x.name, x.default])), ...f };
  let faces: string[] = def.faces?.length ? def.faces : ["main"];
  try {
    if (isStr(def.facesWhen)) {
      const out = runScript<unknown>(def.facesWhen, { params: ["fields"], args: { fields }, where: `${def.id}/facesWhen` });
      if (Array.isArray(out) && out.length) faces = out.map(String);
    }
    for (const face of faces) {
      for (const sample of [null, ...SAMPLE_LEARNERS]) {
        const skill = def.skills?.[face] ?? "general";
        let given = fields;
        const v = def.variants;
        const entries = v && fields[v.field];
        if (sample && v && Array.isArray(entries))
          given = {
            ...fields,
            [v.field]: entries.map((e: unknown) => {
              if (!e || typeof e !== "object") return e;
              const level = (e as Json)[v.difficulty ?? "difficulty"];
              const d = typeof level === "number" ? level : 0.5;
              return { ...e, _p: sigmoid(sample.ability - toLogit(d)), _known: sample.known, _seen: sample.seen, _difficulty: d, _offset: d - 0.5 };
            }),
          };
        try {
          const out = runScript<Json | null>(def.prepare, { params: ["fields", "face", "rng", "learner"], args: { fields: given, face, learner: sample ? sampleLearner(sample, skill) : null }, seed: 1, where: `${def.id}/prepare` });
          if (!out || typeof out !== "object" || typeof out.view !== "object") throw new Error("prepare must return { view, key }");
        } catch (e) {
          err(`prepare fails on face ${face} ${sample ? `for ${sample.label}` : "without a learner (adaptation off)"}: ${(e as Error).message}`);
          return;
        }
      }
    }
  } catch (e) {
    // Without the sandbox (a bare checkPack call) there is nothing to run.
    if (!/sandbox not initialised/.test((e as Error).message)) err(`facesWhen fails: ${(e as Error).message}`);
  }
}

/**
 * Checks one parsed pack. `knownTypes`: type ids that exist outside the pack (e.g. custom types
 * already in the collection), so items using them aren't flagged.
 */
export function checkPack(input: unknown, file = "pack", opts: { knownTypes?: string[]; seeds?: number } = {}): PackCheck {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seeds = opts.seeds ?? 200;
  const out: PackCheck = { file, ok: false, items: 0, generated: 0, types: {}, errors, warnings };
  if (!input || typeof input !== "object") {
    errors.push(`${file}: not a JSON object`);
    return out;
  }
  const pack: PackFile = input;
  if (pack.etude !== "pack/1") errors.push(`${file}: "etude" must be "pack/1"`);
  const customTypes = new Map((pack.types ?? []).map((t) => [t?.id, t]));
  for (const t of pack.types ?? []) for (const e of validateType(t)) errors.push(`${file} type ${t?.id ?? "?"}: ${e}`);
  for (const sc of pack.schedulers ?? []) for (const e of validateScheduler(sc)) errors.push(`${file} scheduler ${sc?.id ?? "?"}: ${e}`);
  const knownSchedulers = new Set(["fsrs", ...BUILTIN_SCHEDULER_IDS, ...(pack.schedulers ?? []).map((sc) => sc?.id)]);
  for (const d of [...(pack.decks ?? []), ...(pack.presets ?? [])]) {
    const id = d?.config?.scheduler;
    if (id && !knownSchedulers.has(id)) warnings.push(`${file} ${d.name ? `deck ${d.name}` : `preset ${d.id}`}: scheduler "${id}" isn't built in or in this pack (it must already exist where you import)`);
  }
  const known = new Set([...BUILTIN_TYPE_IDS, ...(opts.knownTypes ?? [])]);
  const presetIds = new Set((pack.presets ?? []).map((p) => p?.id));
  for (const d of pack.decks ?? []) {
    if (!isStr(d?.name)) errors.push(`${file}: a deck has no name`);
    if (d?.preset && !presetIds.has(d.preset)) warnings.push(`${file} deck ${d.name}: preset "${d.preset}" isn't in this pack (it must already exist where you import)`);
  }
  const ids = new Set<unknown>();
  const packIds = new Set<unknown>((pack.items ?? []).map((x) => x?.id));
  const prepared = new Map<string, number>();
  for (const [i, item] of (pack.items ?? []).entries()) {
    const where = `${file} item ${item?.id ?? `#${i}`}`;
    const err = (m: string) => errors.push(`${where}: ${m}`);
    const warn = (m: string) => warnings.push(`${where}: ${m}`);
    if (!isStr(item.id) || !ITEM_ID.test(item.id)) err("id must start with a letter or digit and use only letters, digits and . _ : - (200 characters at most)");
    if (ids.has(item.id)) err("duplicate id");
    ids.add(item.id);
    if (!isStr(item.deck)) err("deck missing");
    if (item.tags && !(Array.isArray(item.tags) && item.tags.every(isStr))) err("tags must be strings");
    out.types[item.type] = (out.types[item.type] ?? 0) + 1;
    const f = item.fields ?? {};
    checkFields(err, warn, item.type, f, customTypes, known);
    const def = customTypes.get(item.type);
    if (def && f.generator === undefined && (prepared.get(item.type) ?? 0) < 20) {
      prepared.set(item.type, (prepared.get(item.type) ?? 0) + 1);
      checkPrepare(err, def, f);
    }
    if (def?.variants && Array.isArray(f[def.variants.field])) {
      const missing = new Set<string>();
      const requires = def.variants.requires ?? "requires";
      for (const e of f[def.variants.field] as (Json | null)[]) {
        const needed = e?.[requires];
        for (const id of Array.isArray(needed) ? needed : []) if (!packIds.has(id)) missing.add(String(id));
      }
      if (missing.size) warn(`variants rely on ${missing.size} item id${missing.size === 1 ? "" : "s"} that aren't in this pack (they must already exist where you import): ${[...missing].slice(0, 3).join(", ")}${missing.size > 3 ? ", …" : ""}`);
    }
    if (f.generator !== undefined) {
      out.generated++;
      let fn: (rng: ReturnType<typeof makeRng>, learner: Learner | null) => unknown;
      try {
        fn = new Function("rng", "learner", f.generator as string) as typeof fn;
      } catch (e) {
        err(`generator does not compile: ${(e as Error).message}`);
        continue;
      }
      const seen = new Set<string>();
      for (let seed = 1; seed <= seeds; seed++) {
        let res: unknown;
        try {
          res = fn(makeRng(seed), null);
        } catch (e) {
          err(`generator threw on seed ${seed}: ${(e as Error).message}`);
          break;
        }
        if (!res || typeof res !== "object") {
          err(`generator returned ${typeof res} on seed ${seed}`);
          break;
        }
        const merged: Json = { ...f, ...res };
        delete merged.generator;
        const before = errors.length;
        checkFields((m) => errors.push(`${where} (seed ${seed}): ${m}`), () => {}, item.type, merged, customTypes, known);
        if (errors.length > before) break;
        seen.add(JSON.stringify(res));
      }
      if (seen.size < 5) warn(`generator produced only ${seen.size} distinct variants in ${seeds} seeds`);
      // On adaptive decks generators also get a learner.
      for (const sample of SAMPLE_LEARNERS)
        try {
          const res = fn(makeRng(1), sampleLearner(sample, "general"));
          if (!res || typeof res !== "object") throw new Error(`returned ${typeof res}`);
        } catch (e) {
          err(`generator fails for ${sample.label}: ${(e as Error).message}`);
          break;
        }
    }
  }
  checkPrereqs(pack.items ?? [], file, warnings);
  out.items = ids.size;
  out.ok = !errors.length;
  return out;
}

/** `needs::` tags no `concept::` in the pack teaches, and concepts that need each other. Warnings only. */
function checkPrereqs(items: PackItem[], file: string, warnings: string[]) {
  const norm = (t: string) => t.trim().replace(/\s+/g, "-").split("::").filter(Boolean).join("::");
  const concepts = new Map<string, string[]>(), needs = new Map<string, string[]>();
  for (const [i, item] of items.entries()) {
    if (!Array.isArray(item?.tags)) continue;
    const id = isStr(item.id) ? item.id : `#${i}`;
    for (const raw of item.tags) {
      if (!isStr(raw)) continue;
      const t = norm(raw);
      for (const [prefix, m] of [[CONCEPT, concepts], [NEEDS, needs]] as const)
        if (t.startsWith(prefix) && t.length > prefix.length) (m.get(id) ?? m.set(id, []).get(id)!).push(t.slice(prefix.length));
    }
  }
  if (!needs.size) return;
  const all = [...new Set([...concepts.values()].flat())];
  const dangling = new Set<string>();
  for (const list of needs.values()) for (const n of list) if (!all.some((c) => under(c, n))) dangling.add(n);
  for (const n of [...dangling].sort())
    warnings.push(`${file}: needs::${n} has no matching concept:: in this pack (it may exist in the collection where you import; if not, it's treated as met)`);
  for (const cycle of buildGraph(concepts, needs).cycles) warnings.push(`${file}: concepts need each other (${cycle.join(" ↔ ")}); prerequisites treat these needs as met`);
}
