// course/3 structural validation: skill DAG acyclicity (Kahn's topological sort),
// FIRe encompassing transitive-ancestor enforcement, beat/block validation, and static drill AST checks.
import { isRecord } from "../shared/guards.ts";
import { MAX_INT_CANDIDATES, isForbiddenMathIdent, parseConditionExpr, parseMathExpr } from "../shared/math-expr.ts";
import { ITEM_ID } from "./types.ts";

const VALID_BEAT_KINDS: ReadonlySet<string> = new Set([
  "hook", "discover", "concept", "challenge", "example", "drill", "mnemonic", "synthesis",
]);
const VALID_BEAT_GATES: ReadonlySet<string> = new Set(["none", "attempt", "master"]);
const VALID_MNEMONIC_TYPES: ReadonlySet<string> = new Set(["basic", "cloze", "choice"]);
const VALID_DRILL_ANSWER_KINDS: ReadonlySet<string> = new Set(["numeric", "expression", "mcq", "multi-input"]);

function stripTemplatePlaceholders(raw: string): string {
  // Replace `{{= expr }}` and `{{param}}` with safe numeric literal `1` for static expression syntax checks.
  return raw.replace(/\{\{(?!\{)\s*(=)?\s*([^{}]+?)\s*\}\}/g, "1");
}

function checkEmbeddedTemplateExprs(text: unknown, ctx: string, errors: string[]) {
  if (typeof text !== "string") return;
  const re = /\{\{(?!\{)\s*=\s*([^{}]+?)\s*\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const parsed = parseMathExpr(m[1]);
    if (!parsed.ok) errors.push(`${ctx}: invalid template expression "{{= ${m[1]} }}": ${parsed.error}`);
  }
}

function checkStaticMathExpr(raw: unknown, ctx: string, errors: string[]) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) errors.push(`${ctx}: numeric value must be finite`);
    return;
  }
  if (typeof raw !== "string" || !raw.trim()) {
    errors.push(`${ctx}: expression must be a non-empty string`);
    return;
  }
  checkEmbeddedTemplateExprs(raw, ctx, errors);
  const parsed = parseMathExpr(stripTemplatePlaceholders(raw));
  if (!parsed.ok) errors.push(`${ctx}: invalid math expression "${raw}": ${parsed.error}`);
}

export function checkDrillBlockStatic(blk: Record<string, unknown>, ctx: string, errors: string[]) {
  if (typeof blk.id !== "string" || !blk.id.trim()) {
    errors.push(`${ctx}: drill block requires non-empty id`);
  }
  if (!Array.isArray(blk.templates) || blk.templates.length === 0) {
    errors.push(`${ctx}: drill block requires a non-empty templates array`);
    return;
  }
  for (let ti = 0; ti < blk.templates.length; ti++) {
    const tpl = blk.templates[ti];
    const tCtx = `${ctx}.templates[${ti}]`;
    if (!isRecord(tpl)) {
      errors.push(`${tCtx} must be an object`);
      continue;
    }
    if (typeof tpl.id !== "string" || !tpl.id.trim()) errors.push(`${tCtx}.id is required`);
    if (typeof tpl.prompt !== "string" || !tpl.prompt.trim()) errors.push(`${tCtx}.prompt is required`);
    else checkEmbeddedTemplateExprs(tpl.prompt, `${tCtx}.prompt`, errors);

    if (typeof tpl.answerKind !== "string" || !VALID_DRILL_ANSWER_KINDS.has(tpl.answerKind)) {
      errors.push(`${tCtx}.answerKind must be numeric, expression, mcq, or multi-input`);
    }

    if (!Array.isArray(tpl.params)) {
      errors.push(`${tCtx}.params must be an array`);
    } else {
      for (let pi = 0; pi < tpl.params.length; pi++) {
        const p = tpl.params[pi];
        const pCtx = `${tCtx}.params[${pi}]`;
        if (!isRecord(p) || typeof p.name !== "string" || !p.name.trim()) {
          errors.push(`${pCtx} must be an object with a non-empty name`);
          continue;
        }
        if (isForbiddenMathIdent(p.name)) {
          errors.push(`${pCtx}: forbidden parameter name "${p.name}"`);
          continue;
        }
        if (p.kind === "int") {
          const min = p.min;
          const max = p.max;
          const step = p.step ?? 1;
          if (typeof min !== "number" || typeof max !== "number" || !Number.isFinite(min) || !Number.isFinite(max) || min > max) {
            errors.push(`${pCtx}: int param requires finite min <= max`);
          } else if (typeof step !== "number" || !Number.isFinite(step) || step <= 0) {
            errors.push(`${pCtx}: int param step must be > 0`);
          } else {
            const span = Math.floor((max - min) / step) + 1;
            if (!Number.isFinite(span) || span <= 0 || span > MAX_INT_CANDIDATES) {
              errors.push(`${pCtx}: int param range exceeds maximum of ${MAX_INT_CANDIDATES} candidates`);
            } else {
              const excl = new Set(Array.isArray(p.exclude) ? p.exclude.filter((v): v is number => typeof v === "number") : []);
              let count = 0;
              for (let k = 0; k < span; k++) {
                const v = min + k * step;
                if (!excl.has(v)) { count++; break; }
              }
              if (count === 0) errors.push(`${pCtx}: int param has no valid candidate values`);
            }
          }
        } else if (p.kind === "pick") {
          if (!Array.isArray(p.values) || p.values.length === 0) {
            errors.push(`${pCtx}: pick param requires a non-empty values array`);
          } else if (p.values.some((v) => !((typeof v === "number" && Number.isFinite(v)) || typeof v === "string"))) {
            errors.push(`${pCtx}: pick param values must be finite numbers or strings`);
          }
        } else if (p.kind === "computed") {
          checkStaticMathExpr(p.expr, `${pCtx}.expr`, errors);
        } else {
          errors.push(`${pCtx}: param kind must be int, pick, or computed`);
        }
      }
    }

    if (tpl.where !== undefined) {
      if (typeof tpl.where !== "string" || !tpl.where.trim()) {
        errors.push(`${tCtx}.where must be a non-empty string`);
      } else {
        const cond = parseConditionExpr(tpl.where);
        if (!cond.ok) errors.push(`${tCtx}.where is invalid: ${cond.error}`);
      }
    }

    if (tpl.answerKind === "numeric" || tpl.answerKind === "expression") {
      checkStaticMathExpr(tpl.answer, `${tCtx}.answer`, errors);
    } else if (tpl.answerKind === "mcq") {
      if (!Array.isArray(tpl.options) || tpl.options.length < 2) {
        errors.push(`${tCtx}.options must contain at least 2 options`);
      } else {
        for (let oi = 0; oi < tpl.options.length; oi++) {
          const o = tpl.options[oi];
          if (isRecord(o)) {
            checkEmbeddedTemplateExprs(o.label, `${tCtx}.options[${oi}].label`, errors);
            checkEmbeddedTemplateExprs(o.feedback, `${tCtx}.options[${oi}].feedback`, errors);
          }
        }
      }
    } else if (tpl.answerKind === "multi-input") {
      if (!Array.isArray(tpl.inputs) || tpl.inputs.length === 0) {
        errors.push(`${tCtx}.inputs must be a non-empty array`);
      } else {
        for (let ii = 0; ii < tpl.inputs.length; ii++) {
          const inp = tpl.inputs[ii];
          if (!isRecord(inp) || typeof inp.id !== "string" || !inp.id.trim()) {
            errors.push(`${tCtx}.inputs[${ii}] must have a non-empty id`);
            continue;
          }
          checkStaticMathExpr(inp.answer, `${tCtx}.inputs[${ii}].answer`, errors);
        }
      }
    }

    if (Array.isArray(tpl.diagnostics)) {
      for (let di = 0; di < tpl.diagnostics.length; di++) {
        const diag = tpl.diagnostics[di];
        if (!isRecord(diag)) { errors.push(`${tCtx}.diagnostics[${di}] must be an object`); continue; }
        if (diag.matchExpr !== undefined) checkStaticMathExpr(diag.matchExpr, `${tCtx}.diagnostics[${di}].matchExpr`, errors);
        checkEmbeddedTemplateExprs(diag.feedback, `${tCtx}.diagnostics[${di}].feedback`, errors);
      }
    }
    if (Array.isArray(tpl.hints)) {
      for (let hi = 0; hi < tpl.hints.length; hi++) checkEmbeddedTemplateExprs(tpl.hints[hi], `${tCtx}.hints[${hi}]`, errors);
    }
    checkEmbeddedTemplateExprs(tpl.solution, `${tCtx}.solution`, errors);
  }
}

function checkV3Block(blk: unknown, ctx: string, courseId: string, errors: string[]) {
  if (!isRecord(blk) || typeof blk.type !== "string" || !blk.type.trim()) {
    errors.push(`${ctx} must be an object with a non-empty type`);
    return;
  }
  if (blk.type === "drill") {
    checkDrillBlockStatic(blk, ctx, errors);
  } else if (blk.type === "mnemonic") {
    if (typeof blk.id !== "string" || !blk.id.trim()) {
      errors.push(`${ctx}: mnemonic block requires non-empty id`);
    } else if (courseId) {
      const stableId = `course-mnem::${courseId}::${blk.id}`;
      if (!ITEM_ID.test(stableId)) {
        errors.push(`${ctx}: mnemonic id "${blk.id}" produces invalid card ID "${stableId}"`);
      }
    }
    if (typeof blk.cardType !== "string" || !VALID_MNEMONIC_TYPES.has(blk.cardType)) {
      errors.push(`${ctx}: mnemonic cardType must be basic, cloze, or choice`);
    }
    if (typeof blk.prompt !== "string" || !blk.prompt.trim()) {
      errors.push(`${ctx}: mnemonic prompt is required`);
    }
  } else if (blk.type === "worked-example") {
    if (Array.isArray(blk.steps)) {
      for (let si = 0; si < blk.steps.length; si++) {
        const st = blk.steps[si];
        if (!isRecord(st) || !isRecord(st.check)) continue;
        if (st.check.kind === "numeric" || st.check.kind === "expression") {
          checkStaticMathExpr(st.check.answer, `${ctx}.steps[${si}].check.answer`, errors);
        }
        if (Array.isArray(st.check.diagnostics)) {
          for (let di = 0; di < st.check.diagnostics.length; di++) {
            const d = st.check.diagnostics[di];
            if (isRecord(d) && d.matchExpr !== undefined) {
              checkStaticMathExpr(d.matchExpr, `${ctx}.steps[${si}].check.diagnostics[${di}].matchExpr`, errors);
            }
          }
        }
      }
    }
  }
}

export function checkCourseV3LessonBlocks(
  lesson: Record<string, unknown>,
  ctx: string,
  courseId: string,
  errors: string[],
) {
  const hasBlocks = Array.isArray(lesson.blocks);
  const hasBeats = Array.isArray(lesson.beats);
  if (!hasBlocks && !hasBeats) {
    errors.push(`${ctx} must provide a blocks array or a beats array`);
    return;
  }
  let totalBlocks = 0;

  if (hasBlocks) {
    const blocks = lesson.blocks as unknown[];
    if (!hasBeats) totalBlocks += blocks.length;
    for (let bi = 0; bi < blocks.length; bi++) {
      checkV3Block(blocks[bi], `${ctx}.blocks[${bi}]`, courseId, errors);
    }
  }

  if (hasBeats) {
    const beats = lesson.beats as unknown[];
    if (beats.length === 0 && !hasBlocks) {
      errors.push(`${ctx}.beats must not be empty when blocks is omitted`);
    }
    const beatIds = new Set<string>();
    for (let bti = 0; bti < beats.length; bti++) {
      const beat = beats[bti];
      const bCtx = `${ctx}.beats[${bti}]`;
      if (!isRecord(beat)) {
        errors.push(`${bCtx} must be an object`);
        continue;
      }
      if (typeof beat.id !== "string" || !beat.id.trim()) errors.push(`${bCtx}.id must be a non-empty string`);
      else if (beatIds.has(beat.id)) errors.push(`${bCtx}: duplicate beat id "${beat.id}"`);
      else beatIds.add(beat.id);

      if (beat.kind !== undefined && (typeof beat.kind !== "string" || !VALID_BEAT_KINDS.has(beat.kind))) {
        errors.push(`${bCtx}.kind "${String(beat.kind)}" is not a valid beat kind`);
      }
      if (beat.gate !== undefined && (typeof beat.gate !== "string" || !VALID_BEAT_GATES.has(beat.gate))) {
        errors.push(`${bCtx}.gate "${String(beat.gate)}" must be none, attempt, or master`);
      }
      if (!Array.isArray(beat.blocks) || beat.blocks.length === 0) {
        errors.push(`${bCtx}.blocks must be a non-empty array`);
      } else {
        totalBlocks += beat.blocks.length;
        for (let bi = 0; bi < beat.blocks.length; bi++) {
          checkV3Block(beat.blocks[bi], `${bCtx}.blocks[${bi}]`, courseId, errors);
        }
      }
      if (beat.reveal !== undefined) {
        if (!Array.isArray(beat.reveal)) {
          errors.push(`${bCtx}.reveal must be an array`);
        } else {
          totalBlocks += beat.reveal.length;
          for (let ri = 0; ri < beat.reveal.length; ri++) {
            checkV3Block(beat.reveal[ri], `${bCtx}.reveal[${ri}]`, courseId, errors);
          }
        }
      }
    }
  }

  if (totalBlocks > 200) {
    errors.push(`${ctx} exceeds maximum of 200 total blocks`);
  }
}

export function checkCourseV3Skills(
  skills: unknown,
  unitIds: ReadonlySet<string>,
  lessonIds: ReadonlySet<string>,
  errors: string[],
): Set<string> {
  const skillIds = new Set<string>();
  if (skills === undefined) return skillIds;
  if (!Array.isArray(skills) || skills.length > 512) {
    errors.push("manifest.skills must be an array of up to 512 skill nodes");
    return skillIds;
  }

  interface ParsedSkill {
    id: string;
    prereqs: string[];
    fireEncompassings: Array<{ skillId: string; weight: number }>;
  }
  const parsed: ParsedSkill[] = [];

  for (let i = 0; i < skills.length; i++) {
    const s = skills[i];
    const ctx = `manifest.skills[${i}]`;
    if (!isRecord(s)) { errors.push(`${ctx} must be an object`); continue; }
    if (typeof s.id !== "string" || !s.id.trim() || s.id.length > 100) {
      errors.push(`${ctx}.id must be a non-empty string`);
      continue;
    }
    if (skillIds.has(s.id)) {
      errors.push(`duplicate skill id "${s.id}"`);
      continue;
    }
    skillIds.add(s.id);

    if (typeof s.title !== "string" || !s.title.trim() || s.title.length > 160) {
      errors.push(`${ctx}.title is required (1-160 chars)`);
    }
    if (typeof s.unitId !== "string" || !unitIds.has(s.unitId)) {
      errors.push(`${ctx}.unitId "${String(s.unitId)}" does not match any declared unit`);
    }
    if (typeof s.lessonId !== "string" || !lessonIds.has(s.lessonId)) {
      errors.push(`${ctx}.lessonId "${String(s.lessonId)}" does not match any declared lesson`);
    }
    if (s.fireWeight !== undefined && (typeof s.fireWeight !== "number" || !Number.isFinite(s.fireWeight) || s.fireWeight < 0 || s.fireWeight > 1)) {
      errors.push(`${ctx}.fireWeight must be a number in [0, 1]`);
    }
    if (s.interactivityGate !== undefined && s.interactivityGate !== "micro-pf" && s.interactivityGate !== "direct-med") {
      errors.push(`${ctx}.interactivityGate must be "micro-pf" or "direct-med"`);
    }

    const prereqs: string[] = [];
    if (s.prerequisites !== undefined) {
      if (!Array.isArray(s.prerequisites)) errors.push(`${ctx}.prerequisites must be an array`);
      else {
        for (const p of s.prerequisites) {
          if (typeof p !== "string" || !p.trim()) errors.push(`${ctx}.prerequisites entries must be non-empty strings`);
          else prereqs.push(p);
        }
      }
    }

    const fireEncompassings: Array<{ skillId: string; weight: number }> = [];
    if (s.fireEncompassings !== undefined) {
      if (!Array.isArray(s.fireEncompassings)) errors.push(`${ctx}.fireEncompassings must be an array`);
      else {
        for (let fi = 0; fi < s.fireEncompassings.length; fi++) {
          const fe = s.fireEncompassings[fi];
          if (!isRecord(fe) || typeof fe.skillId !== "string" || !fe.skillId.trim()) {
            errors.push(`${ctx}.fireEncompassings[${fi}].skillId must be a non-empty string`);
            continue;
          }
          if (typeof fe.weight !== "number" || !Number.isFinite(fe.weight) || fe.weight <= 0 || fe.weight > 1) {
            errors.push(`${ctx}.fireEncompassings[${fi}].weight must be a finite number in (0, 1]`);
            continue;
          }
          fireEncompassings.push({ skillId: fe.skillId, weight: fe.weight });
        }
      }
    }

    parsed.push({ id: s.id, prereqs, fireEncompassings });
  }

  // Validate prerequisite references + build adjacency for Kahn's topological sort (prereq -> dependent).
  const dependents = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const directPrereqs = new Map<string, string[]>();
  for (const s of parsed) {
    dependents.set(s.id, []);
    inDegree.set(s.id, 0);
    directPrereqs.set(s.id, []);
  }

  for (const s of parsed) {
    const seenPrereqs = new Set<string>();
    for (const p of s.prereqs) {
      if (!skillIds.has(p)) {
        errors.push(`skill "${s.id}" references unknown prerequisite "${p}"`);
        continue;
      }
      if (p === s.id) {
        errors.push(`skill "${s.id}" cannot list itself as a prerequisite (cycle)`);
        continue;
      }
      if (seenPrereqs.has(p)) continue;
      seenPrereqs.add(p);
      dependents.get(p)!.push(s.id);
      directPrereqs.get(s.id)!.push(p);
      inDegree.set(s.id, (inDegree.get(s.id) ?? 0) + 1);
    }
  }

  // Kahn's topological sort to guarantee skill DAG acyclicity.
  const queue: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) queue.push(id);
  }
  const topoOrder: string[] = [];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    topoOrder.push(cur);
    for (const dep of dependents.get(cur) ?? []) {
      const nextDeg = (inDegree.get(dep) ?? 1) - 1;
      inDegree.set(dep, nextDeg);
      if (nextDeg === 0) queue.push(dep);
    }
  }

  if (topoOrder.length !== parsed.length) {
    const cyclic = parsed.filter((s) => (inDegree.get(s.id) ?? 0) > 0).map((s) => s.id);
    errors.push(`manifest.skills prerequisite graph contains a cycle involving: ${cyclic.join(", ")}`);
    return skillIds;
  }

  // Compute transitive prerequisite ancestor closure in topological order.
  const ancestors = new Map<string, Set<string>>();
  for (const id of topoOrder) {
    const anc = new Set<string>();
    for (const p of directPrereqs.get(id) ?? []) {
      anc.add(p);
      for (const a of ancestors.get(p) ?? []) anc.add(a);
    }
    ancestors.set(id, anc);
  }

  // Enforce every FIRe encompassing edge points strictly downward to a transitive prerequisite ancestor.
  for (const s of parsed) {
    const anc = ancestors.get(s.id) ?? new Set<string>();
    for (const fe of s.fireEncompassings) {
      if (!skillIds.has(fe.skillId)) {
        errors.push(`skill "${s.id}" fireEncompassings references unknown skill "${fe.skillId}"`);
      } else if (!anc.has(fe.skillId)) {
        errors.push(
          `skill "${s.id}" fireEncompassings target "${fe.skillId}" must be a transitive prerequisite ancestor (upward/lateral/self FIRe edges are forbidden)`,
        );
      }
    }
  }

  return skillIds;
}

export function checkCourseV3Diagnostic(
  diagnostic: unknown,
  skillIds: ReadonlySet<string>,
  courseId: string,
  errors: string[],
) {
  if (diagnostic === undefined) return;
  if (!isRecord(diagnostic)) {
    errors.push("manifest.diagnostic must be an object");
    return;
  }
  if (typeof diagnostic.enabled !== "boolean") errors.push("manifest.diagnostic.enabled must be a boolean");
  if (!Array.isArray(diagnostic.items)) {
    errors.push("manifest.diagnostic.items must be an array");
    return;
  }
  const itemIds = new Set<string>();
  for (let i = 0; i < diagnostic.items.length; i++) {
    const item = diagnostic.items[i];
    const ctx = `manifest.diagnostic.items[${i}]`;
    if (!isRecord(item)) { errors.push(`${ctx} must be an object`); continue; }
    if (typeof item.id !== "string" || !item.id.trim()) errors.push(`${ctx}.id is required`);
    else if (itemIds.has(item.id)) errors.push(`${ctx}: duplicate diagnostic item id "${item.id}"`);
    else itemIds.add(item.id);

    if (typeof item.skillId !== "string" || !item.skillId.trim()) {
      errors.push(`${ctx}.skillId is required`);
    } else if (skillIds.size > 0 && !skillIds.has(item.skillId)) {
      errors.push(`${ctx}.skillId "${item.skillId}" does not match any declared skill`);
    }
    if (item.tier !== 1 && item.tier !== 2 && item.tier !== 3) {
      errors.push(`${ctx}.tier must be 1, 2, or 3`);
    }
    checkV3Block(item.block, `${ctx}.block`, courseId, errors);
  }
}
