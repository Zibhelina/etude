// Single canonical TypeScript schema for Etude courses (course/1, course/2, and course/3).
// Shared across core engine, HTTP/WASM server, CLI, and web/mobile clients with zero drift.

export type CourseSchemaVersion = "course/1" | "course/2" | "course/3";

export interface CourseLessonOutline {
  id: string;
  title: string;
  unit?: string;
  minutes?: number;
}

export type CourseLessonOutlineInfo = CourseLessonOutline;

// ------------------------------------------------------------------ course/1 manifest

export interface CourseManifest {
  etude: "course/1";
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  author?: string;
  version: string;
  icon?: string;
  language?: string;
  tags?: string[];
  units?: string[];
  lessons?: CourseLessonOutline[];
  kit?: string;
}

export type CourseV1ManifestInfo = CourseManifest;

// ------------------------------------------------------------------ course/2 block primitives

export interface CourseVideoChapter {
  time: number;
  title: string;
  summary?: string;
}

export interface CourseMarkdownBlock {
  type: "markdown" | "explainer";
  id?: string;
  title?: string;
  body: string;
  [key: string]: unknown;
}

export interface CourseVideoBlock {
  type: "video";
  id?: string;
  title?: string;
  src: string;
  poster?: string;
  caption?: string;
  durationSeconds?: number;
  chapters?: CourseVideoChapter[];
  transcript?: string;
  [key: string]: unknown;
}

export interface CourseCalloutBlock {
  type: "callout";
  id?: string;
  variant?: "note" | "tip" | "warning" | "theorem" | "intuition" | "formula" | string;
  title?: string;
  body: string;
  [key: string]: unknown;
}

export interface CourseWidgetBlock {
  type: "widget";
  id?: string;
  widget: string;
  title?: string;
  caption?: string;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CoursePracticeBlock {
  type: "practice" | "exercise" | "quiz";
  id?: string;
  title?: string;
  prompt?: string;
  kind?: "mcq" | "numeric" | "expression" | "short" | "match" | "order" | string;
  options?: Array<string | { id?: string; label: string; correct?: boolean; feedback?: string; explanation?: string }>;
  answer?: unknown;
  variables?: string[];
  tolerance?: number;
  hint?: string;
  hints?: string[];
  explanation?: string;
  solution?: string;
  questions?: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface CourseGameBlock {
  type: "game" | "minigame";
  id?: string;
  game: string;
  title?: string;
  description?: string;
  config?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface CourseDeckBlock {
  type: "deck";
  id?: string;
  deckId: string;
  title?: string;
  description?: string;
  [key: string]: unknown;
}

export interface CourseFigureBlock {
  type: "image" | "figure";
  id?: string;
  src: string;
  alt?: string;
  caption?: string;
  [key: string]: unknown;
}

export interface CourseCustomBlock {
  type: string;
  id?: string;
  [key: string]: unknown;
}

export type CourseBlock =
  | CourseMarkdownBlock
  | CourseVideoBlock
  | CourseCalloutBlock
  | CourseWidgetBlock
  | CoursePracticeBlock
  | CourseGameBlock
  | CourseDeckBlock
  | CourseFigureBlock
  | CourseCustomBlock;

// ------------------------------------------------------------------ course/2 hierarchy & bundled decks

export interface CourseLesson {
  id: string;
  title: string;
  subtitle?: string;
  summary?: string;
  minutes?: number;
  objectives?: string[];
  deckId?: string;
  blocks: CourseBlock[];
}

export interface CourseUnit {
  id: string;
  number: number;
  title: string;
  summary: string;
  deckId?: string;
  lessons: CourseLesson[];
}

export interface CourseBundledDeckPack {
  etude: "pack/1";
  name?: string;
  decks: Array<{
    name: string;
    description?: string;
    instructions?: string;
    preset?: string | null;
    config?: Record<string, unknown>;
  }>;
  items: Array<{
    id: string;
    type: string;
    deck: string;
    fields: Record<string, unknown>;
    tags?: string[];
    source?: string;
    notes?: string;
  }>;
  types?: Array<Record<string, unknown>>;
  presets?: Array<Record<string, unknown>>;
  tags?: Array<string | { name: string; description?: string; instructions?: string }>;
}

export interface CourseBundledDeck {
  id: string;
  deckName: string;
  title: string;
  description: string;
  unitId?: string;
  tags?: string[];
  pack: CourseBundledDeckPack;
}

export interface CourseV2Manifest {
  etude: "course/2";
  id: string;
  name: string;
  subtitle?: string;
  description?: string;
  subject?: string;
  level?: string;
  author?: string;
  version: string;
  icon?: string;
  cover?: string;
  accent?: string;
  language?: string;
  tags?: string[];
  estimatedMinutes?: number;
  units: CourseUnit[];
  decks?: CourseBundledDeck[];
  lessons?: CourseLessonOutline[];
  kit?: string;
}

// ------------------------------------------------------------------ course/3 knowledge graph & diagnostic

export interface CourseSkillNode {
  /** Stable lowercase slug unique within the course (e.g. "calc1.tangent-slope"). */
  id: string;
  title: string;
  /** Short 1-line summary shown in Knowledge Graph hover/inspector. */
  summary?: string;
  unitId: string;
  /** Primary lesson teaching this skill. */
  lessonId: string;
  /** Direct prerequisite skill IDs (must form an acyclic DAG). */
  prerequisites?: string[];
  /** Explicit downward FIRe encompassing edges to transitive prerequisite skills. */
  fireEncompassings?: Array<{ skillId: string; weight: number }>;
  /** Default FIRe fractional implicit repetition credit pushed to prerequisites on mastery (0..1, default 0.35). */
  fireWeight?: number;
  /** Pedagogical entry gate: productive-failure micro-puzzle vs direct worked-example mediation. */
  interactivityGate?: "micro-pf" | "direct-med";
  /** Optional explicit grid hint { col, row } for hand-tuned editorial graph layout. */
  layout?: { col: number; row: number };
}

export interface CourseDiagnosticItem {
  id: string;
  /** Skill tested by this probe; passing can place out its prerequisite closure. */
  skillId: string;
  /** Difficulty tier (1 = foundational, 2 = core, 3 = synthesis) for adaptive probing. */
  tier: 1 | 2 | 3;
  /** Reuses any interactive assessment block (drill, exercise, or interactive-challenge). */
  block: CourseDrillBlock | CoursePracticeBlock | CourseInteractiveChallengeBlock;
}

export interface CourseDiagnosticConfig {
  enabled: boolean;
  title?: string;
  subtitle?: string;
  estimatedMinutes?: number;
  /** Max probes asked per placement run (default 10). */
  maxQuestions?: number;
  /** Preserved item count on summarized list payloads where `items` is stripped. */
  itemCount?: number;
  items: CourseDiagnosticItem[];
}

// ------------------------------------------------------------------ course/3 beats & interactive telemetry

export type CourseBeatKind =
  | "hook"
  | "discover"
  | "concept"
  | "challenge"
  | "example"
  | "drill"
  | "mnemonic"
  | "synthesis";

export interface WidgetGoalTelemetry {
  /** 0..1 continuous proximity to goal. */
  progress: number;
  /** True when the learner's current manipulation satisfies the mathematical target. */
  satisfied: boolean;
  /** Concise live numeric/symbolic readout shown on the stage. */
  readout?: string;
  /** Optional misconception code detected from the learner's manipulation. */
  misconceptionId?: string;
  /** Machine-readable snapshot persisted in course progress for resume/review. */
  snapshot?: Record<string, unknown>;
}

// ------------------------------------------------------------------ course/3 new block primitives

export interface CourseInteractiveChallengeBlock {
  type: "interactive-challenge";
  id: string;
  /** Registered course widget ID (e.g. "limit-zoom", "derivative-tangent") or "etudim". */
  widget: string;
  title?: string;
  /** Crisp 1-2 sentence goal prompt shown directly above the stage. */
  prompt: string;
  /** Widget configuration (initial state, custom math expression/domain, presets). */
  config: Record<string, unknown>;
  /** Machine-checkable success target evaluated by the widget or Etudim bridge. */
  goal: {
    mode: string;
    target?: number | number[] | Record<string, unknown>;
    tolerance?: number;
    label: string;
  };
  hints?: string[];
  explanation?: string;
  diagnostics?: Record<string, string>;
  skillIds?: string[];
  [key: string]: unknown;
}

export interface CourseMnemonicBlock {
  type: "mnemonic";
  id: string;
  /** Stable globally-scoped card ID (defaults to `course-mnem::${courseId}::${id}`). */
  cardId?: string;
  /** Optional target bundled deck ID. */
  deckId?: string;
  cardType: "basic" | "cloze" | "choice";
  prompt: string;
  answer?: string;
  options?: Array<{ id: string; label: string; correct?: boolean; feedback?: string }>;
  extra?: string;
  skillIds?: string[];
  tags?: string[];
  [key: string]: unknown;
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

export interface CourseDrillBlock {
  type: "drill";
  id: string;
  title?: string;
  subtitle?: string;
  mastery?: {
    mode: "streak" | "points";
    target: number;
  };
  templates: DrillTemplate[];
  skillIds?: string[];
  [key: string]: unknown;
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

export interface CourseWorkedExampleBlock {
  type: "worked-example";
  id: string;
  title: string;
  statement: string;
  steps: WorkedExampleStep[];
  takeaway?: string;
  skillIds?: string[];
  [key: string]: unknown;
}

export interface ProofStepItem {
  id: string;
  content: string;
  justification?: string;
  dependsOn?: string[];
  distractor?: boolean;
  feedback?: string;
}

export interface CourseProofBuilderBlock {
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
  skillIds?: string[];
  [key: string]: unknown;
}

export type CourseV3Block =
  | CourseBlock
  | CourseInteractiveChallengeBlock
  | CourseMnemonicBlock
  | CourseDrillBlock
  | CourseWorkedExampleBlock
  | CourseProofBuilderBlock;

export interface CourseBeat {
  id: string;
  kind?: CourseBeatKind;
  title?: string;
  skillIds?: string[];
  blocks: CourseV3Block[];
  reveal?: CourseV3Block[];
  gate?: "none" | "attempt" | "master";
}

// ------------------------------------------------------------------ course/3 lesson, unit & manifest

export interface CourseV3Lesson extends Omit<CourseLesson, "blocks"> {
  beats?: CourseBeat[];
  blocks?: CourseV3Block[];
  skillIds?: string[];
  prerequisites?: string[];
  defaultLens?: "guided" | "reference";
}

export interface CourseV3Unit extends Omit<CourseUnit, "lessons"> {
  lessons: CourseV3Lesson[];
}

export interface CourseV3Manifest extends Omit<CourseV2Manifest, "etude" | "units"> {
  etude: "course/3";
  units: CourseV3Unit[];
  skills?: CourseSkillNode[];
  diagnostic?: CourseDiagnosticConfig;
  masteryPolicy?: {
    autoCompleteLesson?: boolean;
    refreshThreshold?: number;
  };
}

export type CourseStructuredManifest = CourseV2Manifest | CourseV3Manifest;
export type AnyCourseManifest = CourseManifest | CourseV2Manifest | CourseV3Manifest;
export type CourseManifestInfo = AnyCourseManifest;

// ------------------------------------------------------------------ progress & FSRS state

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
  diagnostic?: {
    completedAt: string;
    placedOutSkills: string[];
    recommendedLessonId: string | null;
  };
}

export interface CourseProgress {
  state: Record<string, unknown>;
  doneCount: number;
  totalCount: number;
  minsLeft: number | null;
  currentId: string | null;
  currentTitle: string | null;
  updatedAt: string | null;
}

export type CourseProgressInfo = CourseProgress;

export interface CourseDeckStatus {
  id: string;
  deckName: string;
  title: string;
  description: string;
  unitId?: string;
  itemCount: number;
  installed: boolean;
  existingCards: number;
  dueCount: number;
  newCount: number;
  learningCount: number;
  reviewCount: number;
  sampleCards: Array<{ front: string; type: string }>;
}

export interface CourseDeckInstallResult {
  deckName: string;
  installed: true;
  created: number;
  updated: number;
  unchanged: number;
  totalCards: number;
}

export interface CourseMnemonicReviewResult {
  cardId: string;
  deckName: string;
  due: string;
  intervalDays: number;
  state: number;
  retrievability: number | null;
  rating: 1 | 2 | 3 | 4;
}

export interface CourseMnemonicFsrsCardStatus {
  cardId: string;
  due: string;
  isDue: boolean;
  intervalDays: number;
  retrievability: number | null;
  state: number;
}

export interface CourseFsrsStatus {
  totalEnrolled: number;
  dueCount: number;
  byMnemonic: Record<string, CourseMnemonicFsrsCardStatus>;
  dueBySkill: Record<string, number>;
}

export interface BundledCourseSummary {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  subject: string;
  level: string;
  icon: string;
  accent: string;
  cover?: string;
  tags: string[];
  estimatedMinutes: number;
  unitCount: number;
  lessonCount: number;
  deckCount: number;
  version: string;
  installed: boolean;
  available: boolean;
}

// ------------------------------------------------------------------ pure schema helpers

/** True for both course/2 and its strict superset course/3 (preserves full v2 caller compatibility). */
export function isCourseV2(manifest: AnyCourseManifest): manifest is CourseV2Manifest {
  return manifest.etude === "course/2" || manifest.etude === "course/3";
}

export function isCourseV3(manifest: AnyCourseManifest): manifest is CourseV3Manifest {
  return manifest.etude === "course/3";
}

export function isStructuredCourse(manifest: AnyCourseManifest): manifest is CourseStructuredManifest {
  return manifest.etude === "course/2" || manifest.etude === "course/3";
}

/** Flattens a lesson's beat blocks (and reveals) when present, otherwise returns its flat blocks array. */
export function flattenLessonBlocks(lesson: Pick<CourseV3Lesson, "blocks" | "beats">): CourseV3Block[] {
  if (Array.isArray(lesson.beats) && lesson.beats.length > 0) {
    const out: CourseV3Block[] = [];
    for (const beat of lesson.beats) {
      if (Array.isArray(beat.blocks)) out.push(...beat.blocks);
      if (Array.isArray(beat.reveal)) out.push(...beat.reveal);
    }
    return out;
  }
  return Array.isArray(lesson.blocks) ? [...lesson.blocks] : [];
}

/** True when a parsed JSON import payload represents a course/1, course/2, course/3, or Market course package. */
export function isCourseImportPayload(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const obj = parsed as Record<string, unknown>;
  const manifest = obj.manifest && typeof obj.manifest === "object" ? (obj.manifest as Record<string, unknown>) : null;
  const pkg = obj.package && typeof obj.package === "object" ? (obj.package as Record<string, unknown>) : null;
  const pkgManifest = pkg?.manifest && typeof pkg.manifest === "object" ? (pkg.manifest as Record<string, unknown>) : null;
  const isStructuredVersion = (v: unknown) => v === "course/2" || v === "course/3";
  return (
    (manifest?.etude === "course/1" && typeof obj.html === "string") ||
    isStructuredVersion(manifest?.etude) ||
    isStructuredVersion(obj.etude) ||
    (pkgManifest?.etude === "course/1" && typeof pkg?.html === "string") ||
    isStructuredVersion(pkgManifest?.etude) ||
    (obj.etudeMarket === 1 && obj.kind === "course")
  );
}

/** Derives a flat lesson outline list from a course/2 or course/3 unit hierarchy. */
export function deriveCourseLessons(manifest: Pick<CourseStructuredManifest, "units">): CourseLessonOutline[] {
  const out: CourseLessonOutline[] = [];
  for (const unit of manifest.units ?? []) {
    const unitLabel = Number.isFinite(unit.number) ? `Unit ${unit.number} · ${unit.title}` : unit.title;
    for (const lesson of unit.lessons ?? []) {
      out.push({
        id: lesson.id,
        title: lesson.title,
        ...(unitLabel ? { unit: unitLabel } : {}),
        ...(typeof lesson.minutes === "number" && Number.isFinite(lesson.minutes) ? { minutes: lesson.minutes } : {}),
      });
    }
  }
  return out;
}
