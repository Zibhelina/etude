export interface CourseLessonOutlineInfo {
  id: string;
  title: string;
  unit?: string;
  minutes?: number;
}

export interface CourseV1ManifestInfo {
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
  lessons?: CourseLessonOutlineInfo[];
  kit?: string;
}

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
  kind?: "mcq" | "numeric" | "short" | "match" | "order" | string;
  options?: Array<string | { id?: string; label: string; explanation?: string }>;
  answer?: unknown;
  tolerance?: number;
  hint?: string;
  explanation?: string;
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
  lessons?: CourseLessonOutlineInfo[];
  kit?: string;
}

export type CourseManifestInfo = CourseV1ManifestInfo | CourseV2Manifest;

export interface CourseProgressInfo {
  state: Record<string, unknown>;
  doneCount: number;
  totalCount: number;
  minsLeft: number | null;
  currentId: string | null;
  currentTitle: string | null;
  updatedAt: string | null;
}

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

export interface InstalledCourseInfo {
  id: string;
  manifest: CourseManifestInfo;
  hash: string;
  source: "local" | "market" | "bundled";
  installedAt: string;
  updatedAt: string;
  lastOpened: string | null;
  bytes: number;
  progress: CourseProgressInfo;
  decksStatus?: CourseDeckStatus[];
}

export interface CourseExportPackage {
  manifest: CourseManifestInfo;
  html: string;
  media?: Record<string, { mime: string; base64: string }>;
}
