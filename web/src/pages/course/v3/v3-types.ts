// Structural course/3 types for Wave 1A v3 modules (auto-chunk, FIRe engine, Mastery Map, Diagnostic).
// Mirrors `04-etude-courses-engine-audit-and-v3-ux.md` Part 3 so Wave 1B can switch imports to
// `src/shared/courses-schema.ts` with zero structural friction.

export type CourseSchemaVersion = "course/1" | "course/2" | "course/3";

// ------------------------------------------------------------------ 1. Knowledge Graph & Skills

export interface CourseSkillFireEncompassing {
  skillId: string;
  /** Fractional credit weight pushed to this encompassed prerequisite (0..1, default 0.35). */
  weight?: number;
}

export type CourseSkillFireRef = string | CourseSkillFireEncompassing;

export interface CourseSkillNode {
  /** Stable lowercase slug unique within the course (e.g. "calc1.tangent-slope"). */
  id: string;
  title: string;
  /** Short 1-line summary shown in Knowledge Graph inspector. */
  summary?: string;
  unitId: string;
  /** Primary lesson teaching this skill. */
  lessonId: string;
  /** Direct prerequisite skill IDs (acyclic DAG). */
  prerequisites?: string[];
  /** Explicit FIRe encompassed prerequisite targets (falls back to prerequisites + fireWeight). */
  fireEncompassings?: CourseSkillFireRef[];
  /** Default FIRe fractional implicit repetition credit (0..1, default 0.35). */
  fireWeight?: number;
  /** Pedagogical gate for initial skill acquisition. */
  interactivityGate?: "micro-pf" | "direct-med";
  /** Optional explicit grid hint for hand-tuned editorial graph layout. */
  layout?: { col: number; row: number };
}

// ------------------------------------------------------------------ 2. Blocks & Beats

export interface CourseBlockBase {
  type: string;
  id?: string;
  title?: string;
  body?: string;
  content?: string;
  skillIds?: string[];
  [key: string]: unknown;
}

export interface CoursePracticeOption {
  id?: string;
  label?: string;
  text?: string;
  correct?: boolean;
  feedback?: string;
  explanation?: string;
}

export interface CoursePracticeBlock extends CourseBlockBase {
  type: "practice" | "exercise" | "quiz";
  prompt?: string;
  kind?: "mcq" | "numeric" | "expression" | "short" | "match" | "order" | string;
  options?: Array<string | CoursePracticeOption>;
  correctOptionId?: string;
  answer?: unknown;
  variables?: string[];
  tolerance?: number;
  unit?: string;
  placeholder?: string;
  hint?: string;
  hints?: string[];
  explanation?: string;
  solution?: string;
}

export interface CourseInteractiveChallengeBlock extends CourseBlockBase {
  type: "interactive-challenge";
  id: string;
  widget: string;
  prompt: string;
  config: Record<string, unknown>;
  goal: {
    mode: string;
    target?: number | number[] | Record<string, unknown>;
    tolerance?: number;
    label: string;
  };
  hints?: string[];
  explanation?: string;
  diagnostics?: Record<string, string>;
}

export interface CourseMnemonicBlock extends CourseBlockBase {
  type: "mnemonic";
  id: string;
  cardId?: string;
  deckId?: string;
  cardType: "basic" | "cloze" | "choice";
  prompt: string;
  answer?: string;
  options?: Array<{ id: string; label: string; correct?: boolean; feedback?: string }>;
  extra?: string;
  tags?: string[];
}

export type DrillParamSpec =
  | { name: string; kind: "int"; min: number; max: number; step?: number; exclude?: number[] }
  | { name: string; kind: "pick"; values: Array<number | string> }
  | { name: string; kind: "computed"; expr: string };

export interface DrillMisconceptionRule {
  id: string;
  matchExpr?: string;
  matchPattern?: "sign-flip" | "off-by-constant" | "reciprocal" | "missing-negative";
  feedback: string;
}

export interface DrillTemplate {
  id: string;
  params: DrillParamSpec[];
  where?: string;
  prompt: string;
  answerKind: "numeric" | "expression" | "mcq" | "multi-input";
  answer?: string | number;
  variables?: string[];
  tolerance?: number;
  probeDomain?: [number, number];
  options?: Array<{ id: string; label: string; correct?: boolean; feedback?: string }>;
  inputs?: Array<{ id: string; label: string; answer: string | number; unit?: string; kind?: "numeric" | "expression" }>;
  diagnostics?: DrillMisconceptionRule[];
  hints?: string[];
  solution?: string;
}

export interface CourseDrillBlock extends CourseBlockBase {
  type: "drill";
  id: string;
  subtitle?: string;
  mastery?: {
    mode: "streak" | "points";
    target: number;
  };
  templates: DrillTemplate[];
}

export interface WorkedExampleStep {
  id: string;
  label: string;
  mode: "shown" | "faded";
  content: string;
  check?: {
    kind: "numeric" | "expression" | "mcq";
    answer?: string | number;
    variables?: string[];
    tolerance?: number;
    options?: Array<{ id: string; label: string; correct?: boolean; feedback?: string }>;
    diagnostics?: DrillMisconceptionRule[];
  };
  hint?: string;
}

export interface CourseWorkedExampleBlock extends CourseBlockBase {
  type: "worked-example";
  id: string;
  title: string;
  statement: string;
  steps: WorkedExampleStep[];
  takeaway?: string;
}

export interface ProofStepItem {
  id: string;
  content: string;
  justification?: string;
  dependsOn?: string[];
  distractor?: boolean;
  feedback?: string;
}

export interface CourseProofBuilderBlock extends CourseBlockBase {
  type: "proof-builder";
  id: string;
  title: string;
  theorem: string;
  mode: "order" | "fill-gaps";
  steps?: ProofStepItem[];
  template?: string;
  gaps?: Array<{
    id: string;
    prompt?: string;
    options: Array<{ id: string; label: string; correct?: boolean; feedback?: string }>;
  }>;
  hints?: string[];
  explanation?: string;
}

export type CourseV3Block =
  | CourseBlockBase
  | CoursePracticeBlock
  | CourseInteractiveChallengeBlock
  | CourseMnemonicBlock
  | CourseDrillBlock
  | CourseWorkedExampleBlock
  | CourseProofBuilderBlock;

export type CourseBeatKind =
  | "hook"
  | "discover"
  | "concept"
  | "challenge"
  | "example"
  | "drill"
  | "mnemonic"
  | "synthesis";

export interface CourseBeat {
  id: string;
  kind?: CourseBeatKind;
  title?: string;
  skillIds?: string[];
  blocks: CourseV3Block[];
  reveal?: CourseV3Block[];
  gate?: "none" | "attempt" | "master";
}

// ------------------------------------------------------------------ 3. Diagnostic, Lesson, Unit, Manifest

export interface CourseDiagnosticItem {
  id: string;
  skillId: string;
  tier: 1 | 2 | 3;
  block: CourseDrillBlock | CoursePracticeBlock | CourseInteractiveChallengeBlock;
}

export interface CourseDiagnosticConfig {
  enabled: boolean;
  title?: string;
  subtitle?: string;
  estimatedMinutes?: number;
  maxQuestions?: number;
  itemCount?: number;
  items: CourseDiagnosticItem[];
}

export interface CourseLessonLike {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  minutes?: number;
  objectives?: string[];
  deckId?: string;
  beats?: CourseBeat[];
  blocks?: CourseV3Block[];
  skillIds?: string[];
  prerequisites?: string[];
  defaultLens?: "guided" | "reference";
}

export interface CourseUnitLike {
  id: string;
  number: number;
  title: string;
  summary?: string;
  deckId?: string;
  lessons: CourseLessonLike[];
}

export interface CourseManifestLike {
  etude: CourseSchemaVersion;
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  version?: string;
  estimatedMinutes?: number;
  units?: CourseUnitLike[];
  skills?: CourseSkillNode[];
  diagnostic?: CourseDiagnosticConfig;
  masteryPolicy?: {
    autoCompleteLesson?: boolean;
    refreshThreshold?: number;
  };
}

// ------------------------------------------------------------------ 4. Progress & Live FSRS Status

export interface SkillMasteryRecord {
  status: "locked" | "available" | "in-progress" | "mastered" | "placed-out";
  masteryScore: number;
  lastPracticedAt: string | null;
  implicitCredit: number;
  mnemonicCardIds: string[];
  /** Set softly by FIRe knockdown when a prerequisite needs surgical refresh. */
  needsRefresh?: boolean;
}

export interface DrillProgressRecord {
  mastered: boolean;
  streak: number;
  points: number;
  seedOffset: number;
  attempts: number;
  misconceptionsHit: Record<string, number>;
}

export interface ChallengeProgressRecord {
  passed: boolean;
  attempts: number;
  snapshot?: Record<string, unknown>;
}

export interface CourseDiagnosticProgress {
  completedAt: string;
  placedOutSkills: string[];
  recommendedLessonId: string | null;
}

export interface CourseV3ProgressState {
  completedLessons: Record<string, boolean>;
  exercises: Record<string, { passed: boolean; attempts: number }>;
  games: Record<string, number>;
  currentLessonId: string | null;
  lens?: "guided" | "reference";
  currentBeatByLesson?: Record<string, number>;
  completedBeats?: Record<string, boolean>;
  challenges?: Record<string, ChallengeProgressRecord>;
  drills?: Record<string, DrillProgressRecord>;
  workedExamples?: Record<string, { completedSteps: string[]; mastered: boolean }>;
  proofs?: Record<string, { solved: boolean; attempts: number }>;
  mnemonics?: Record<string, { cardId: string; lastRatedAt: string; lastRating: 1 | 2 | 3 | 4 }>;
  skills?: Record<string, SkillMasteryRecord>;
  diagnostic?: CourseDiagnosticProgress;
}

export interface CourseFsrsMnemonicStatus {
  mnemonicId: string;
  cardId: string;
  skillIds?: string[];
  lessonId?: string;
  due: boolean;
  retrievability: number | null;
  intervalDays?: number | null;
}

export interface CourseFsrsSkillStatus {
  skillId: string;
  dueCount: number;
  retrievability: number | null;
  totalCards?: number;
}

export interface CourseFsrsStatus {
  totalEnrolled?: number;
  dueCount?: number;
  byMnemonic?: Record<
    string,
    {
      cardId: string;
      due: string;
      isDue: boolean;
      intervalDays: number;
      retrievability: number | null;
      state: number;
    }
  >;
  dueBySkill?: Record<string, number>;
  skills?: Record<string, CourseFsrsSkillStatus>;
  mnemonics?: Record<string, CourseFsrsMnemonicStatus>;
}

// ------------------------------------------------------------------ 5. Computed Graph & Recommender Output

export type ComputedSkillVisualStatus =
  | "mastered"
  | "in-progress"
  | "fsrs-due"
  | "available"
  | "prereq-recommended"
  | "placed-out";

export interface ComputedSkillState {
  skillId: string;
  status: ComputedSkillVisualStatus;
  masteryScore: number;
  implicitCredit: number;
  lastPracticedAt: string | null;
  dueCount: number;
  retrievability: number | null;
  incomingFireCount: number;
  /** True when zero downstream skills implicitly refresh this skill via FIRe. */
  isExplicitFsrs: boolean;
  unmetPrerequisites: string[];
  needsRefresh: boolean;
  priorityScore: number;
}

export interface RecommendableCourse {
  id: string;
  manifest: CourseManifestLike;
  lastOpened?: string | null;
  updatedAt?: string | null;
}

export type NextBestStepKind =
  | "fsrs-refresh"
  | "resume-beat"
  | "diagnostic-placement"
  | "frontier-skill";

export interface NextBestStepRecommendation {
  kind: NextBestStepKind;
  courseId: string;
  courseName: string;
  title: string;
  subtitle: string;
  actionLabel: string;
  lessonId?: string;
  beatIndex?: number;
  skillId?: string;
  dueCount?: number;
  estimatedMinutes?: number;
}
