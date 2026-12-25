// Pure TypeScript FIRe (Fractional Implicit Repetition) & Mastery State Engine
// for Etude Courses v3. Zero DOM or backend dependencies so web and Node tests run it directly.

import { deriveCourseSkillGraph } from "./auto-chunk.ts";
import type {
  ComputedSkillState,
  ComputedSkillVisualStatus,
  CourseFsrsStatus,
  CourseLessonLike,
  CourseSkillNode,
  CourseV3ProgressState,
  NextBestStepRecommendation,
  RecommendableCourse,
  SkillMasteryRecord,
} from "./v3-types.ts";

export const DEFAULT_FIRE_WEIGHT = 0.35;
export const FIRE_DEPTH2_DECAY = 0.5;
export const FIRE_IMPLICIT_CREDIT_CAP = 0.85;
export const DEFAULT_REFRESH_THRESHOLD = 0.85;

export interface FireEncompassedEdge {
  skillId: string;
  weight: number;
}

function clamp01(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

function cloneRecord(rec: SkillMasteryRecord | undefined): SkillMasteryRecord {
  if (!rec) {
    return { status: "available", masteryScore: 0, lastPracticedAt: null, implicitCredit: 0, mnemonicCardIds: [] };
  }
  return {
    status: rec.status,
    masteryScore: Number.isFinite(rec.masteryScore) ? rec.masteryScore : 0,
    lastPracticedAt: rec.lastPracticedAt ?? null,
    implicitCredit: Number.isFinite(rec.implicitCredit) ? rec.implicitCredit : 0,
    mnemonicCardIds: Array.isArray(rec.mnemonicCardIds) ? [...rec.mnemonicCardIds] : [],
    ...(rec.needsRefresh ? { needsRefresh: true } : {}),
  };
}

function cloneProgressMap(map: Record<string, SkillMasteryRecord> | undefined): Record<string, SkillMasteryRecord> {
  const out: Record<string, SkillMasteryRecord> = {};
  if (map) {
    for (const [k, v] of Object.entries(map)) out[k] = cloneRecord(v);
  }
  return out;
}

function pickNewerIso(a: string | null, b: string): string {
  if (!a) return b;
  const ta = Date.parse(a);
  const tb = Date.parse(b);
  if (Number.isNaN(ta)) return b;
  if (Number.isNaN(tb)) return a;
  return tb >= ta ? b : a;
}

/**
 * Resolves FIRe downward edges for a skill: uses `fireEncompassings` if present,
 * otherwise falls back to `prerequisites` weighted by `skill.fireWeight` (default 0.35).
 */
export function getFireEncompassedEdges(skill: CourseSkillNode): FireEncompassedEdge[] {
  const defaultW = clamp01(skill.fireWeight ?? DEFAULT_FIRE_WEIGHT);
  const out: FireEncompassedEdge[] = [];
  if (Array.isArray(skill.fireEncompassings) && skill.fireEncompassings.length > 0) {
    for (const ref of skill.fireEncompassings) {
      if (typeof ref === "string") {
        if (ref && ref !== skill.id) out.push({ skillId: ref, weight: defaultW });
      } else if (ref?.skillId && ref.skillId !== skill.id) {
        out.push({ skillId: ref.skillId, weight: clamp01(ref.weight ?? defaultW) });
      }
    }
    return out;
  }
  for (const prereqId of skill.prerequisites ?? []) {
    if (prereqId && prereqId !== skill.id) out.push({ skillId: prereqId, weight: defaultW });
  }
  return out;
}

/** Returns all transitive prerequisite skill IDs of `skillId` (cycle-safe BFS, excludes self). */
export function getPrerequisiteClosure(skills: readonly CourseSkillNode[], skillId: string): string[] {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const root = byId.get(skillId);
  if (!root) return [];

  const visited = new Set<string>([skillId]);
  const closure: string[] = [];
  const queue = [...(root.prerequisites ?? [])];

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (!id || visited.has(id)) continue;
    const node = byId.get(id);
    if (!node) continue;
    visited.add(id);
    closure.push(id);
    for (const nextId of node.prerequisites ?? []) {
      if (nextId && !visited.has(nextId)) queue.push(nextId);
    }
  }
  return closure;
}

/**
 * Sets `masteredSkillId` to `"mastered"` (`masteryScore = 1.0`) and propagates weighted FIRe
 * fractional credit down encompassed prerequisites (depth 1 at weight, bounded depth 2 with
 * 0.5 decay, capped at 0.85), bumping `implicitCredit` and refreshing `lastPracticedAt`.
 */
export function applyFireMasteryCredit(
  skills: readonly CourseSkillNode[],
  progressSkills: Record<string, SkillMasteryRecord> | undefined,
  masteredSkillId: string,
  nowIso: string = new Date().toISOString(),
): Record<string, SkillMasteryRecord> {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const next = cloneProgressMap(progressSkills);

  const masteredRec = cloneRecord(next[masteredSkillId]);
  masteredRec.status = "mastered";
  masteredRec.masteryScore = 1.0;
  masteredRec.lastPracticedAt = pickNewerIso(masteredRec.lastPracticedAt, nowIso);
  delete masteredRec.needsRefresh;
  next[masteredSkillId] = masteredRec;

  const masteredNode = byId.get(masteredSkillId);
  if (!masteredNode) return next;

  const creditBySkill = new Map<string, number>();
  for (const edge1 of getFireEncompassedEdges(masteredNode)) {
    const target1 = byId.get(edge1.skillId);
    if (!target1 || edge1.weight <= 0) continue;

    const sum1 = Math.min(FIRE_IMPLICIT_CREDIT_CAP, round4((creditBySkill.get(edge1.skillId) ?? 0) + edge1.weight));
    creditBySkill.set(edge1.skillId, sum1);

    // Bounded depth-2 decay (0.5): stops strictly at depth 2.
    for (const edge2 of getFireEncompassedEdges(target1)) {
      if (edge2.skillId === masteredSkillId || edge2.skillId === edge1.skillId) continue;
      if (!byId.has(edge2.skillId) || edge2.weight <= 0) continue;
      const delta2 = round4(Math.min(edge1.weight, edge2.weight) * FIRE_DEPTH2_DECAY);
      if (delta2 <= 0) continue;
      const sum2 = Math.min(FIRE_IMPLICIT_CREDIT_CAP, round4((creditBySkill.get(edge2.skillId) ?? 0) + delta2));
      creditBySkill.set(edge2.skillId, sum2);
    }
  }

  for (const [targetId, delta] of creditBySkill.entries()) {
    if (delta <= 0) continue;
    const rec = cloneRecord(next[targetId]);
    rec.implicitCredit = Math.min(FIRE_IMPLICIT_CREDIT_CAP, round4(rec.implicitCredit + delta));
    rec.lastPracticedAt = pickNewerIso(rec.lastPracticedAt, nowIso);
    delete rec.needsRefresh;
    if (rec.status !== "mastered" && rec.status !== "placed-out") {
      rec.masteryScore = Math.max(rec.masteryScore, Math.min(FIRE_IMPLICIT_CREDIT_CAP, rec.implicitCredit));
      if (rec.status === "locked") rec.status = "available";
    }
    next[targetId] = rec;
  }

  return next;
}

/**
 * Flags a weak prerequisite for surgical refresh after a diagnostic miss or misconception,
 * with zero punitive negative XP and without wiping earned mastery to zero.
 */
export function applyFireKnockdown(
  skills: readonly CourseSkillNode[],
  progressSkills: Record<string, SkillMasteryRecord> | undefined,
  failedSkillId: string,
  misconceptionSkillId?: string,
  nowIso?: string,
): Record<string, SkillMasteryRecord> {
  const byId = new Map(skills.map((s) => [s.id, s]));
  const next = cloneProgressMap(progressSkills);

  const flagForRefresh = (skillId: string) => {
    const rec = cloneRecord(next[skillId]);
    const wasStrong = rec.status === "mastered" || rec.status === "placed-out" || rec.masteryScore >= 0.7;
    rec.status = "in-progress";
    rec.masteryScore = wasStrong
      ? Math.max(0.55, Math.min(rec.masteryScore, 0.65))
      : Math.max(0, Math.min(rec.masteryScore, 0.65));
    rec.implicitCredit = round4(rec.implicitCredit * 0.5);
    rec.needsRefresh = true;
    if (nowIso && !rec.lastPracticedAt) rec.lastPracticedAt = nowIso;
    next[skillId] = rec;
  };

  if (misconceptionSkillId && byId.has(misconceptionSkillId)) {
    flagForRefresh(misconceptionSkillId);
    if (failedSkillId !== misconceptionSkillId && byId.has(failedSkillId)) {
      const failedRec = cloneRecord(next[failedSkillId]);
      if (failedRec.status !== "mastered") {
        failedRec.status = "in-progress";
        failedRec.masteryScore = Math.max(0, Math.min(failedRec.masteryScore, 0.65));
      }
      next[failedSkillId] = failedRec;
    }
    return next;
  }

  const failedNode = byId.get(failedSkillId);
  if (!failedNode) return next;

  const failedRec = cloneRecord(next[failedSkillId]);
  failedRec.status = "in-progress";
  failedRec.masteryScore = Math.max(0, Math.min(failedRec.masteryScore, 0.65));
  next[failedSkillId] = failedRec;

  const directPrereqs = (failedNode.prerequisites ?? []).filter((id) => byId.has(id));
  if (directPrereqs.length === 0) {
    failedRec.needsRefresh = true;
    return next;
  }

  let weakestId = directPrereqs[0];
  let weakestScore = next[weakestId]?.masteryScore ?? 0;
  let weakestTime = Date.parse(next[weakestId]?.lastPracticedAt ?? "") || 0;
  for (let i = 1; i < directPrereqs.length; i++) {
    const id = directPrereqs[i];
    const score = next[id]?.masteryScore ?? 0;
    const time = Date.parse(next[id]?.lastPracticedAt ?? "") || 0;
    if (score < weakestScore || (score === weakestScore && time < weakestTime)) {
      weakestId = id;
      weakestScore = score;
      weakestTime = time;
    }
  }
  flagForRefresh(weakestId);
  return next;
}

/**
 * Classifies every skill node into `"mastered" | "in-progress" | "fsrs-due" | "available" |
 * "prereq-recommended" | "placed-out"`, flagging `fsrs-due` on live FSRS due count > 0,
 * retrievability < `refreshThreshold` (default 0.85), or surgical FIRe refresh, while
 * surfacing explicit-FSRS (0 incoming FIRe) skills with highest priority.
 */
export function computeSkillStates(
  skills: readonly CourseSkillNode[],
  progress: CourseV3ProgressState | undefined | null,
  fsrsStatus?: CourseFsrsStatus | null,
  options?: { refreshThreshold?: number },
): Record<string, ComputedSkillState> {
  const refreshThreshold = clamp01(options?.refreshThreshold ?? DEFAULT_REFRESH_THRESHOLD);
  const byId = new Map(skills.map((s) => [s.id, s]));

  const incomingFire = new Map<string, number>(skills.map((s) => [s.id, 0]));
  for (const s of skills) {
    const seen = new Set<string>();
    for (const edge of getFireEncompassedEdges(s)) {
      if (edge.weight > 0 && byId.has(edge.skillId) && !seen.has(edge.skillId)) {
        seen.add(edge.skillId);
        incomingFire.set(edge.skillId, (incomingFire.get(edge.skillId) ?? 0) + 1);
      }
    }
  }

  const fsrsBySkill = new Map<string, { dueCount: number; retrievability: number | null }>();
  for (const [skillId, dueCount] of Object.entries(fsrsStatus?.dueBySkill ?? {})) {
    fsrsBySkill.set(skillId, {
      dueCount: Math.max(0, dueCount ?? 0),
      retrievability: null,
    });
  }
  for (const [skillId, st] of Object.entries(fsrsStatus?.skills ?? {})) {
    fsrsBySkill.set(skillId, {
      dueCount: Math.max(0, st.dueCount ?? 0),
      retrievability: typeof st.retrievability === "number" && Number.isFinite(st.retrievability) ? st.retrievability : null,
    });
  }
  for (const mnem of Object.values(fsrsStatus?.mnemonics ?? {})) {
    for (const skillId of mnem.skillIds ?? []) {
      if (fsrsStatus?.skills && skillId in fsrsStatus.skills) continue;
      const cur = fsrsBySkill.get(skillId) ?? { dueCount: 0, retrievability: null };
      if (mnem.due) cur.dueCount += 1;
      if (typeof mnem.retrievability === "number" && Number.isFinite(mnem.retrievability)) {
        cur.retrievability = cur.retrievability === null ? mnem.retrievability : Math.min(cur.retrievability, mnem.retrievability);
      }
      fsrsBySkill.set(skillId, cur);
    }
  }

  const placedOutSet = new Set(progress?.diagnostic?.placedOutSkills ?? []);
  const completedLessons = progress?.completedLessons ?? {};
  const savedSkills = progress?.skills ?? {};

  const satisfied = new Set<string>();
  const masteredMap = new Map<string, boolean>();
  const placedMap = new Map<string, boolean>();
  for (const skill of skills) {
    const rec = savedSkills[skill.id];
    const mastered =
      rec?.status === "mastered" ||
      (rec !== undefined && rec.masteryScore >= 1) ||
      (rec === undefined && completedLessons[skill.lessonId] === true);
    const placedOut = !mastered && (rec?.status === "placed-out" || placedOutSet.has(skill.id));
    masteredMap.set(skill.id, mastered);
    placedMap.set(skill.id, placedOut);
    if (mastered || placedOut) satisfied.add(skill.id);
  }

  const result: Record<string, ComputedSkillState> = {};
  for (const skill of skills) {
    const rec = savedSkills[skill.id];
    const fsrs = fsrsBySkill.get(skill.id) ?? { dueCount: 0, retrievability: null };
    const incomingCount = incomingFire.get(skill.id) ?? 0;
    const isExplicitFsrs = incomingCount === 0;
    const mastered = masteredMap.get(skill.id) ?? false;
    const placedOut = placedMap.get(skill.id) ?? false;
    const needsRefresh = Boolean(rec?.needsRefresh);
    const unmetPrerequisites = (skill.prerequisites ?? []).filter((id) => byId.has(id) && !satisfied.has(id));
    const decayed = fsrs.retrievability !== null && fsrs.retrievability < refreshThreshold;

    let status: ComputedSkillVisualStatus;
    if (fsrs.dueCount > 0 || decayed || needsRefresh) status = "fsrs-due";
    else if (placedOut) status = "placed-out";
    else if (mastered) status = "mastered";
    else if (rec?.status === "in-progress" || (rec !== undefined && rec.masteryScore > 0) || progress?.currentLessonId === skill.lessonId) {
      status = "in-progress";
    } else if (unmetPrerequisites.length === 0) status = "available";
    else status = "prereq-recommended";

    const masteryScore = mastered ? 1.0 : placedOut ? Math.max(rec?.masteryScore ?? 0.9, 0.9) : clamp01(rec?.masteryScore ?? 0);
    const priorityScore =
      status === "fsrs-due"
        ? (isExplicitFsrs ? 100 : 20) +
          fsrs.dueCount * 10 +
          (decayed && fsrs.retrievability !== null ? (refreshThreshold - fsrs.retrievability) * 50 : 0) +
          (needsRefresh ? 15 : 0)
        : status === "in-progress"
          ? 50 + masteryScore * 10
          : status === "available"
            ? 30
            : 0;

    result[skill.id] = {
      skillId: skill.id,
      status,
      masteryScore: round4(masteryScore),
      implicitCredit: round4(clamp01(rec?.implicitCredit ?? 0)),
      lastPracticedAt: rec?.lastPracticedAt ?? null,
      dueCount: fsrs.dueCount,
      retrievability: fsrs.retrievability,
      incomingFireCount: incomingCount,
      isExplicitFsrs,
      unmetPrerequisites,
      needsRefresh,
      priorityScore: round4(priorityScore),
    };
  }
  return result;
}

/** Orders `"fsrs-due"` skills with explicit-FSRS (0 incoming FIRe) first, then highest due count. */
export function getPrioritizedFsrsDueSkills(
  skills: readonly CourseSkillNode[],
  states: Record<string, ComputedSkillState>,
): ComputedSkillState[] {
  const indexById = new Map(skills.map((s, i) => [s.id, i]));
  return Object.values(states)
    .filter((st) => st.status === "fsrs-due")
    .sort((a, b) => {
      if (a.isExplicitFsrs !== b.isExplicitFsrs) return a.isExplicitFsrs ? -1 : 1;
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
      if (b.dueCount !== a.dueCount) return b.dueCount - a.dueCount;
      const ra = a.retrievability ?? 1;
      const rb = b.retrievability ?? 1;
      if (ra !== rb) return ra - rb;
      return (indexById.get(a.skillId) ?? 0) - (indexById.get(b.skillId) ?? 0);
    });
}

function recencyMs(course: RecommendableCourse): number {
  const t = Date.parse(course.lastOpened ?? course.updatedAt ?? "");
  return Number.isNaN(t) ? 0 : t;
}

function findLessonById(course: RecommendableCourse, lessonId: string): CourseLessonLike | null {
  for (const unit of course.manifest.units ?? []) {
    for (const lesson of unit.lessons ?? []) {
      if (lesson.id === lessonId) return lesson;
    }
  }
  return null;
}

function countCourseDue(fsrs: CourseFsrsStatus | undefined, states: Record<string, ComputedSkillState>): number {
  if (typeof fsrs?.dueCount === "number" && fsrs.dueCount > 0) return fsrs.dueCount;
  let count = 0;
  for (const m of Object.values(fsrs?.byMnemonic ?? {})) if (m.isDue) count++;
  if (count > 0) return count;
  for (const m of Object.values(fsrs?.mnemonics ?? {})) if (m.due) count++;
  if (count > 0) return count;
  for (const st of Object.values(states)) count += st.dueCount;
  return count > 0 ? count : Object.values(states).filter((st) => st.status === "fsrs-due").length;
}

function isCourseUntouched(
  progress: CourseV3ProgressState | undefined,
  states: Record<string, ComputedSkillState>,
): boolean {
  if (!progress) return true;
  if (progress.currentLessonId) return false;
  if (Object.values(progress.completedLessons ?? {}).some(Boolean)) return false;
  if (Object.values(progress.completedBeats ?? {}).some(Boolean)) return false;
  return !Object.values(states).some((s) => s.status === "mastered" || s.status === "in-progress" || s.status === "placed-out");
}

/**
 * Deterministic daily recommender for `/courses` Hub prioritizing:
 * (1) FSRS refresh due (>= 1 due inline mnemonic or decayed skill; explicit-FSRS first),
 * (2) Resume active lesson/beat,
 * (3) Start 5-min placement check for untouched course/3 with diagnostic,
 * (4) Start next available frontier skill on the DAG.
 */
export function recommendNextBestStep(
  courses: readonly RecommendableCourse[],
  progressByCourse: Record<string, CourseV3ProgressState | undefined>,
  fsrsByCourse?: Record<string, CourseFsrsStatus | undefined>,
): NextBestStepRecommendation | null {
  if (courses.length === 0) return null;

  const analyzed = courses.map((course, idx) => {
    const skills = deriveCourseSkillGraph(course.manifest);
    const progress = progressByCourse[course.id];
    const fsrs = fsrsByCourse?.[course.id];
    const states = computeSkillStates(skills, progress, fsrs, {
      refreshThreshold: course.manifest.masteryPolicy?.refreshThreshold,
    });
    const dueSkills = getPrioritizedFsrsDueSkills(skills, states);
    return {
      course,
      idx,
      recency: recencyMs(course),
      skills,
      skillMap: new Map(skills.map((s) => [s.id, s])),
      progress,
      states,
      dueSkills,
      totalDue: countCourseDue(fsrs, states),
    };
  });

  // 1. FSRS refresh due
  const dueList = analyzed
    .filter((a) => a.totalDue >= 1)
    .sort((a, b) => {
      const expDiff = (b.dueSkills[0]?.isExplicitFsrs ? 1 : 0) - (a.dueSkills[0]?.isExplicitFsrs ? 1 : 0);
      return expDiff || b.totalDue - a.totalDue || b.recency - a.recency || a.idx - b.idx;
    });
  if (dueList.length > 0) {
    const best = dueList[0];
    const topSkill = best.dueSkills[0] ? best.skillMap.get(best.dueSkills[0].skillId) : undefined;
    const mins = Math.max(2, Math.ceil(best.totalDue * 0.75));
    return {
      kind: "fsrs-refresh",
      courseId: best.course.id,
      courseName: best.course.manifest.name,
      title: `Refresh ${best.totalDue === 1 ? "1 concept" : `${best.totalDue} concepts`} in ${best.course.manifest.name}`,
      subtitle: topSkill ? `Start with ${topSkill.title} · ~${mins} min` : `Spaced repetition review ready · ~${mins} min`,
      actionLabel: `Refresh ${best.totalDue} due`,
      ...(topSkill ? { skillId: topSkill.id, lessonId: topSkill.lessonId } : {}),
      dueCount: best.totalDue,
      estimatedMinutes: mins,
    };
  }

  // 2. Resume active lesson / beat
  const resumeList = analyzed
    .map((a) => {
      const curId = a.progress?.currentLessonId ?? null;
      const activeId =
        curId && !a.progress?.completedLessons?.[curId]
          ? curId
          : a.skills.find((s) => a.states[s.id]?.status === "in-progress")?.lessonId ?? null;
      const lesson = activeId ? findLessonById(a.course, activeId) : null;
      return lesson ? { a, lesson, beatIndex: a.progress?.currentBeatByLesson?.[lesson.id] ?? 0 } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((x, y) => y.a.recency - x.a.recency || x.a.idx - y.a.idx);
  if (resumeList.length > 0) {
    const { a, lesson, beatIndex } = resumeList[0];
    const mins = lesson.minutes ?? 10;
    return {
      kind: "resume-beat",
      courseId: a.course.id,
      courseName: a.course.manifest.name,
      title: `Continue ${a.course.manifest.name}`,
      subtitle: `${lesson.title}${beatIndex > 0 ? ` · Beat ${beatIndex + 1}` : ""} · ~${mins} min`,
      actionLabel: "Continue lesson",
      lessonId: lesson.id,
      beatIndex,
      estimatedMinutes: mins,
    };
  }

  // 3. Untouched course/3 with placement diagnostic
  const diagList = analyzed
    .filter((a) => {
      const d = a.course.manifest.diagnostic;
      const hasItems =
        (Array.isArray(d?.items) && d.items.length > 0) ||
        (typeof d?.itemCount === "number" && d.itemCount > 0);
      return (
        a.course.manifest.etude === "course/3" &&
        d?.enabled === true &&
        hasItems &&
        !a.progress?.diagnostic?.completedAt &&
        isCourseUntouched(a.progress, a.states)
      );
    })
    .sort((a, b) => b.recency - a.recency || a.idx - b.idx);
  if (diagList.length > 0) {
    const best = diagList[0];
    const mins = best.course.manifest.diagnostic?.estimatedMinutes ?? 5;
    return {
      kind: "diagnostic-placement",
      courseId: best.course.id,
      courseName: best.course.manifest.name,
      title: `Skip what you already know in ${best.course.manifest.name}`,
      subtitle: `Adaptive placement check · ~${mins} min`,
      actionLabel: `Start ${mins}-min check`,
      estimatedMinutes: mins,
    };
  }

  // 4. Next available frontier skill on the DAG
  const frontierList = analyzed
    .map((a) => {
      const skill = a.skills.find((s) => a.states[s.id]?.status === "available");
      return skill ? { a, skill } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((x, y) => y.a.recency - x.a.recency || x.a.idx - y.a.idx);
  if (frontierList.length > 0) {
    const { a, skill } = frontierList[0];
    const mins = findLessonById(a.course, skill.lessonId)?.minutes ?? 10;
    return {
      kind: "frontier-skill",
      courseId: a.course.id,
      courseName: a.course.manifest.name,
      title: `Start ${skill.title}`,
      subtitle: `${a.course.manifest.name} · ~${mins} min`,
      actionLabel: "Start next skill",
      skillId: skill.id,
      lessonId: skill.lessonId,
      estimatedMinutes: mins,
    };
  }

  return null;
}
