// Pure persisted progress-state parser for course/2 & course/3 players (React-free for direct testing).

import type {
  ChallengeProgressRecord,
  CourseV3ProgressState,
  DrillProgressRecord,
  SkillMasteryRecord,
} from "./v3-types.ts";

export interface ExerciseResult {
  passed: boolean;
  attempts: number;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function parseCourseState(raw: Record<string, unknown> | undefined | null): CourseV3ProgressState {
  const completedLessons: Record<string, boolean> = {};
  const exercises: Record<string, ExerciseResult> = {};
  const games: Record<string, number> = {};
  let currentLessonId: string | null = null;
  let lens: "guided" | "reference" | undefined;
  const currentBeatByLesson: Record<string, number> = {};
  const completedBeats: Record<string, boolean> = {};
  const challenges: Record<string, ChallengeProgressRecord> = {};
  const drills: Record<string, DrillProgressRecord> = {};
  const workedExamples: Record<string, { completedSteps: string[]; mastered: boolean }> = {};
  const proofs: Record<string, { solved: boolean; attempts: number }> = {};
  const mnemonics: Record<string, { cardId: string; lastRatedAt: string; lastRating: 1 | 2 | 3 | 4 }> = {};
  const skills: Record<string, SkillMasteryRecord> = {};
  let diagnostic: CourseV3ProgressState["diagnostic"];

  if (isRecord(raw)) {
    if (isRecord(raw.completedLessons)) {
      for (const [k, v] of Object.entries(raw.completedLessons)) {
        if (v === true) completedLessons[k] = true;
      }
    }
    if (isRecord(raw.exercises)) {
      for (const [k, v] of Object.entries(raw.exercises)) {
        if (isRecord(v)) {
          exercises[k] = {
            passed: v.passed === true,
            attempts: typeof v.attempts === "number" && Number.isFinite(v.attempts) ? v.attempts : 0,
          };
        }
      }
    }
    if (isRecord(raw.games)) {
      for (const [k, v] of Object.entries(raw.games)) {
        if (typeof v === "number" && Number.isFinite(v)) games[k] = v;
      }
    }
    if (typeof raw.currentLessonId === "string" && raw.currentLessonId.trim()) {
      currentLessonId = raw.currentLessonId.trim();
    }
    if (raw.lens === "guided" || raw.lens === "reference") {
      lens = raw.lens;
    }
    if (isRecord(raw.currentBeatByLesson)) {
      for (const [k, v] of Object.entries(raw.currentBeatByLesson)) {
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) currentBeatByLesson[k] = Math.floor(v);
      }
    }
    if (isRecord(raw.completedBeats)) {
      for (const [k, v] of Object.entries(raw.completedBeats)) {
        if (v === true) completedBeats[k] = true;
      }
    }
    if (isRecord(raw.challenges)) {
      for (const [k, v] of Object.entries(raw.challenges)) {
        if (isRecord(v)) {
          challenges[k] = {
            passed: v.passed === true,
            attempts: typeof v.attempts === "number" && Number.isFinite(v.attempts) ? v.attempts : 0,
            ...(isRecord(v.snapshot) ? { snapshot: v.snapshot } : {}),
          };
        }
      }
    }
    if (isRecord(raw.drills)) {
      for (const [k, v] of Object.entries(raw.drills)) {
        if (isRecord(v)) {
          const hit: Record<string, number> = {};
          if (isRecord(v.misconceptionsHit)) {
            for (const [mk, mv] of Object.entries(v.misconceptionsHit)) {
              if (typeof mv === "number" && Number.isFinite(mv)) hit[mk] = mv;
            }
          }
          drills[k] = {
            mastered: v.mastered === true,
            streak: typeof v.streak === "number" && Number.isFinite(v.streak) ? v.streak : 0,
            points: typeof v.points === "number" && Number.isFinite(v.points) ? v.points : 0,
            seedOffset: typeof v.seedOffset === "number" && Number.isFinite(v.seedOffset) ? v.seedOffset : 0,
            attempts: typeof v.attempts === "number" && Number.isFinite(v.attempts) ? v.attempts : 0,
            misconceptionsHit: hit,
          };
        }
      }
    }
    if (isRecord(raw.workedExamples)) {
      for (const [k, v] of Object.entries(raw.workedExamples)) {
        if (isRecord(v)) {
          workedExamples[k] = {
            completedSteps: Array.isArray(v.completedSteps)
              ? v.completedSteps.filter((s): s is string => typeof s === "string")
              : [],
            mastered: v.mastered === true,
          };
        }
      }
    }
    if (isRecord(raw.proofs)) {
      for (const [k, v] of Object.entries(raw.proofs)) {
        if (isRecord(v)) {
          proofs[k] = {
            solved: v.solved === true,
            attempts: typeof v.attempts === "number" && Number.isFinite(v.attempts) ? v.attempts : 0,
          };
        }
      }
    }
    if (isRecord(raw.mnemonics)) {
      for (const [k, v] of Object.entries(raw.mnemonics)) {
        if (isRecord(v) && typeof v.cardId === "string" && typeof v.lastRatedAt === "string") {
          const r = v.lastRating;
          if (r === 1 || r === 2 || r === 3 || r === 4) {
            mnemonics[k] = { cardId: v.cardId, lastRatedAt: v.lastRatedAt, lastRating: r };
          }
        }
      }
    }
    if (isRecord(raw.skills)) {
      for (const [k, v] of Object.entries(raw.skills)) {
        if (isRecord(v)) {
          const st = v.status;
          const validStatus =
            st === "locked" || st === "available" || st === "in-progress" || st === "mastered" || st === "placed-out"
              ? st
              : "available";
          skills[k] = {
            status: validStatus,
            masteryScore: typeof v.masteryScore === "number" && Number.isFinite(v.masteryScore) ? v.masteryScore : 0,
            lastPracticedAt: typeof v.lastPracticedAt === "string" ? v.lastPracticedAt : null,
            implicitCredit:
              typeof v.implicitCredit === "number" && Number.isFinite(v.implicitCredit) ? v.implicitCredit : 0,
            mnemonicCardIds: Array.isArray(v.mnemonicCardIds)
              ? v.mnemonicCardIds.filter((s): s is string => typeof s === "string")
              : [],
            ...(v.needsRefresh === true ? { needsRefresh: true } : {}),
          };
        }
      }
    }
    if (isRecord(raw.diagnostic) && typeof raw.diagnostic.completedAt === "string") {
      diagnostic = {
        completedAt: raw.diagnostic.completedAt,
        placedOutSkills: Array.isArray(raw.diagnostic.placedOutSkills)
          ? raw.diagnostic.placedOutSkills.filter((s): s is string => typeof s === "string")
          : [],
        recommendedLessonId:
          typeof raw.diagnostic.recommendedLessonId === "string" ? raw.diagnostic.recommendedLessonId : null,
      };
    }
  }

  return {
    completedLessons,
    exercises,
    games,
    currentLessonId,
    ...(lens ? { lens } : {}),
    ...(Object.keys(currentBeatByLesson).length > 0 ? { currentBeatByLesson } : {}),
    ...(Object.keys(completedBeats).length > 0 ? { completedBeats } : {}),
    ...(Object.keys(challenges).length > 0 ? { challenges } : {}),
    ...(Object.keys(drills).length > 0 ? { drills } : {}),
    ...(Object.keys(workedExamples).length > 0 ? { workedExamples } : {}),
    ...(Object.keys(proofs).length > 0 ? { proofs } : {}),
    ...(Object.keys(mnemonics).length > 0 ? { mnemonics } : {}),
    ...(Object.keys(skills).length > 0 ? { skills } : {}),
    ...(diagnostic ? { diagnostic } : {}),
  };
}
