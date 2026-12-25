// Pure deterministic adapter lifting course/2 or course/3 lessons into Guided Flow beats,
// Reference View linear blocks, and a fallback Prerequisite Skill Graph.

import type {
  CourseBeat,
  CourseBeatKind,
  CourseLessonLike,
  CourseManifestLike,
  CourseSkillNode,
  CourseV3Block,
} from "./v3-types.ts";

const TARGET_MIN_WORDS = 180;
const TARGET_MAX_WORDS = 240;
const SHORT_CALLOUT_MAX_WORDS = 85;

/** Block types that always deserve their own focused Guided Flow beat. */
const DEDICATED_BEAT_TYPES = new Set<string>([
  "video",
  "widget",
  "interactive-challenge",
  "exercise",
  "practice",
  "quiz",
  "drill",
  "worked-example",
  "proof-builder",
  "game",
  "minigame",
  "mnemonic",
  "deck",
]);

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function readBlockMarkdown(block: CourseV3Block): string {
  if (typeof block.body === "string" && block.body.trim().length > 0) return block.body;
  if (typeof block.content === "string" && block.content.trim().length > 0) return block.content;
  return "";
}

function inferBeatKindForBlock(block: CourseV3Block, isFirstBeat: boolean): CourseBeatKind {
  switch (block.type) {
    case "interactive-challenge":
    case "game":
    case "minigame":
      return "challenge";
    case "widget":
      return "discover";
    case "worked-example":
    case "proof-builder":
      return "example";
    case "drill":
    case "exercise":
    case "practice":
    case "quiz":
      return "drill";
    case "mnemonic":
      return "mnemonic";
    case "deck":
      return "synthesis";
    case "video":
      return isFirstBeat ? "hook" : "concept";
    default:
      return isFirstBeat ? "hook" : "concept";
  }
}

function inferGateForBlock(block: CourseV3Block): CourseBeat["gate"] {
  switch (block.type) {
    case "interactive-challenge":
    case "drill":
    case "worked-example":
    case "proof-builder":
      return "master";
    case "exercise":
    case "practice":
    case "quiz":
    case "mnemonic":
      return "attempt";
    default:
      return "none";
  }
}

interface MarkdownSection {
  heading: string | null;
  text: string;
}

/**
 * Splits a Markdown string into atomic paragraph-like units without breaking
 * fenced code blocks (``` / ~~~) or multi-line display math ($$ ... $$).
 */
function splitAtomicUnits(markdown: string): string[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const units: string[] = [];
  let buf: string[] = [];
  let inCodeFence: string | null = null;
  let inDisplayMath = false;

  const flush = () => {
    const joined = buf.join("\n").trim();
    if (joined) units.push(joined);
    buf = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();

    if (inCodeFence) {
      buf.push(line);
      if (trimmed.startsWith(inCodeFence)) {
        inCodeFence = null;
      }
      continue;
    }

    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fenceMatch && !inDisplayMath) {
      inCodeFence = fenceMatch[1].slice(0, 3);
      buf.push(line);
      continue;
    }

    if (trimmed === "$$") {
      buf.push(line);
      inDisplayMath = !inDisplayMath;
      continue;
    }

    if (inDisplayMath) {
      buf.push(line);
      continue;
    }

    if (trimmed === "") {
      flush();
      continue;
    }

    // Start a fresh unit at ## or ### headings even without a blank line above.
    if (/^#{2,3}\s+/.test(trimmed) && buf.length > 0) {
      flush();
    }

    buf.push(line);
  }

  flush();
  return units;
}

function extractHeadingTitle(unit: string): string | null {
  const firstLine = unit.split("\n")[0]?.trim() ?? "";
  const match = /^#{2,3}\s+(.+?)\s*#*$/.exec(firstLine);
  return match ? match[1].trim() : null;
}

/**
 * Partitions markdown text into heading-bounded sections at `##`/`###`,
 * then subdivides long sections near the 180-240 word target on paragraph boundaries.
 */
export function splitMarkdownIntoChunks(markdown: string, fallbackTitle?: string): MarkdownSection[] {
  const units = splitAtomicUnits(markdown);
  if (units.length === 0) return [];

  // Step 1: Group atomic units by ## / ### headings.
  const headingSections: Array<{ heading: string | null; units: string[] }> = [];
  let current: { heading: string | null; units: string[] } = {
    heading: fallbackTitle?.trim() || null,
    units: [],
  };

  for (const unit of units) {
    const heading = extractHeadingTitle(unit);
    if (heading) {
      if (current.units.length > 0) {
        headingSections.push(current);
      }
      current = { heading, units: [unit] };
    } else {
      current.units.push(unit);
    }
  }
  if (current.units.length > 0) {
    headingSections.push(current);
  }

  // Step 2: Subdivide any section longer than TARGET_MAX_WORDS along paragraph boundaries.
  const chunks: MarkdownSection[] = [];
  for (const section of headingSections) {
    const fullText = section.units.join("\n\n");
    if (countWords(fullText) <= TARGET_MAX_WORDS) {
      chunks.push({ heading: section.heading, text: fullText });
      continue;
    }

    let bucket: string[] = [];
    let bucketWords = 0;
    let partIndex = 0;

    for (let i = 0; i < section.units.length; i++) {
      const unit = section.units[i];
      const unitWords = countWords(unit);
      const isHeadingOnly = extractHeadingTitle(unit) !== null && !unit.includes("\n");

      // Never flush right after a bare heading so headings stay paired with their body.
      if (
        bucket.length > 0 &&
        !(bucket.length === 1 && extractHeadingTitle(bucket[0]) !== null && !bucket[0].includes("\n")) &&
        (bucketWords + unitWords > TARGET_MAX_WORDS || (bucketWords >= TARGET_MIN_WORDS && !isHeadingOnly))
      ) {
        chunks.push({
          heading: partIndex === 0 ? section.heading : section.heading ? `${section.heading} (cont.)` : null,
          text: bucket.join("\n\n"),
        });
        partIndex++;
        bucket = [];
        bucketWords = 0;
      }

      bucket.push(unit);
      bucketWords += unitWords;
    }

    if (bucket.length > 0) {
      // Avoid tiny trailing orphan (< 45 words) when the previous chunk has headroom.
      const prev = chunks[chunks.length - 1];
      if (
        partIndex > 0 &&
        bucketWords < 45 &&
        prev &&
        countWords(prev.text) + bucketWords <= TARGET_MAX_WORDS + 35
      ) {
        prev.text = `${prev.text}\n\n${bucket.join("\n\n")}`;
      } else {
        chunks.push({
          heading: partIndex === 0 ? section.heading : section.heading ? `${section.heading} (cont.)` : null,
          text: bucket.join("\n\n"),
        });
      }
    }
  }

  return chunks;
}

function blockTitle(block: CourseV3Block): string | undefined {
  if (typeof block.title === "string" && block.title.trim()) return block.title.trim();
  return undefined;
}

function blockSkillIds(block: CourseV3Block, lessonSkills?: string[]): string[] | undefined {
  if (Array.isArray(block.skillIds) && block.skillIds.length > 0) {
    return block.skillIds.filter((s): s is string => typeof s === "string" && s.length > 0);
  }
  if (Array.isArray(lessonSkills) && lessonSkills.length > 0) {
    return [...lessonSkills];
  }
  return undefined;
}

/**
 * Lifts any course/2 or course/3 lesson into structured Guided Flow beats.
 * - If `lesson.beats` is already authored and non-empty, returns normalized beats directly.
 * - Otherwise deterministically splits long prose and isolates interactive/media/assessment blocks.
 */
export function autoChunkLessonToBeats(lesson: CourseLessonLike): CourseBeat[] {
  if (Array.isArray(lesson.beats) && lesson.beats.length > 0) {
    return lesson.beats.map((beat, idx) => ({
      ...beat,
      id: typeof beat.id === "string" && beat.id.trim() ? beat.id : `${lesson.id}::beat-${idx + 1}`,
      blocks: Array.isArray(beat.blocks) ? [...beat.blocks] : [],
      ...(Array.isArray(beat.reveal) && beat.reveal.length > 0 ? { reveal: [...beat.reveal] } : {}),
    }));
  }

  const blocks = Array.isArray(lesson.blocks) ? lesson.blocks : [];
  if (blocks.length === 0) return [];

  const beats: CourseBeat[] = [];
  let pendingVisuals: CourseV3Block[] = [];
  let beatCounter = 0;

  const pushBeat = (spec: Omit<CourseBeat, "id">) => {
    beatCounter++;
    beats.push({
      id: `${lesson.id}::auto-${beatCounter}`,
      ...spec,
    });
  };

  for (const block of blocks) {
    if (!block || typeof block.type !== "string") continue;

    if (block.type === "image" || block.type === "figure") {
      // Pair a leading visual with the immediately following prose beat when possible.
      pendingVisuals.push(block);
      continue;
    }

    if (block.type === "markdown" || block.type === "explainer") {
      const md = readBlockMarkdown(block);
      const chunks = splitMarkdownIntoChunks(md, blockTitle(block));
      if (chunks.length === 0) {
        if (pendingVisuals.length > 0) {
          const visuals = pendingVisuals;
          pendingVisuals = [];
          pushBeat({
            kind: beats.length === 0 ? "hook" : "concept",
            title: blockTitle(visuals[0]) ?? lesson.title,
            blocks: visuals,
            gate: "none",
          });
        }
        continue;
      }

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const chunkBlock: CourseV3Block = {
          ...block,
          id: block.id ? (chunks.length === 1 ? block.id : `${block.id}::p${i + 1}`) : undefined,
          body: chunk.text,
        };
        // Strip legacy duplicated `content` key on derived chunks to keep payloads clean.
        if ("content" in chunkBlock) {
          delete chunkBlock.content;
        }

        const beatBlocks: CourseV3Block[] = [];
        if (i === 0 && pendingVisuals.length > 0) {
          beatBlocks.push(...pendingVisuals);
          pendingVisuals = [];
        }
        beatBlocks.push(chunkBlock);

        pushBeat({
          kind: beats.length === 0 ? "hook" : "concept",
          title: chunk.heading ?? (beats.length === 0 ? lesson.title : undefined),
          blocks: beatBlocks,
          gate: "none",
        });
      }
      continue;
    }

    // Flush any pending figures before dedicated interactive / callout beats.
    if (pendingVisuals.length > 0) {
      const visuals = pendingVisuals;
      pendingVisuals = [];
      pushBeat({
        kind: beats.length === 0 ? "hook" : "concept",
        title: blockTitle(visuals[0]) ?? (beats.length === 0 ? lesson.title : undefined),
        blocks: visuals,
        gate: "none",
      });
    }

    if (block.type === "callout") {
      const body = readBlockMarkdown(block);
      const words = countWords(body);
      const prevBeat = beats[beats.length - 1];
      const prevOnlyProse =
        prevBeat &&
        prevBeat.gate === "none" &&
        prevBeat.blocks.every((b) => b.type === "markdown" || b.type === "explainer" || b.type === "figure" || b.type === "image");

      if (prevBeat && prevOnlyProse && words <= SHORT_CALLOUT_MAX_WORDS) {
        const prevWords = prevBeat.blocks.reduce((sum, b) => sum + countWords(readBlockMarkdown(b)), 0);
        if (prevWords + words <= TARGET_MAX_WORDS) {
          prevBeat.blocks.push(block);
          continue;
        }
      }

      pushBeat({
        kind: "concept",
        title: blockTitle(block),
        blocks: [block],
        gate: "none",
      });
      continue;
    }

    if (DEDICATED_BEAT_TYPES.has(block.type)) {
      const kind = inferBeatKindForBlock(block, beats.length === 0);
      const gate = inferGateForBlock(block);
      const skillIds = blockSkillIds(block, lesson.skillIds);
      pushBeat({
        kind,
        title: blockTitle(block),
        ...(skillIds ? { skillIds } : {}),
        blocks: [block],
        gate,
      });
      continue;
    }

    // Any unknown/custom block gets its own clean beat so nothing is dropped.
    pushBeat({
      kind: beats.length === 0 ? "hook" : "concept",
      title: blockTitle(block),
      blocks: [block],
      gate: "none",
    });
  }

  if (pendingVisuals.length > 0) {
    pushBeat({
      kind: beats.length === 0 ? "hook" : "concept",
      title: blockTitle(pendingVisuals[0]),
      blocks: pendingVisuals,
      gate: "none",
    });
  }

  return beats;
}

/**
 * Returns the course's explicit `skills` DAG when authored, or synthesizes a clean
 * unit/lesson prerequisite chain so every existing course/2 bundle gets a working
 * Mastery Map on day 1.
 */
export function deriveCourseSkillGraph(manifest: CourseManifestLike): CourseSkillNode[] {
  if (Array.isArray(manifest.skills) && manifest.skills.length > 0) {
    return manifest.skills.map((skill) => ({
      ...skill,
      prerequisites: Array.isArray(skill.prerequisites) ? [...skill.prerequisites] : [],
      ...(Array.isArray(skill.fireEncompassings)
        ? { fireEncompassings: [...skill.fireEncompassings] }
        : {}),
      ...(skill.layout ? { layout: { col: skill.layout.col, row: skill.layout.row } } : {}),
    }));
  }

  const units = Array.isArray(manifest.units) ? manifest.units : [];
  if (units.length === 0) return [];

  // Collect all valid lesson IDs first so declared lesson.prerequisites can be validated.
  const allLessonIds = new Set<string>();
  for (const unit of units) {
    for (const lesson of unit.lessons ?? []) {
      if (lesson?.id) allLessonIds.add(lesson.id);
    }
  }

  const nodes: CourseSkillNode[] = [];
  let prevLessonId: string | null = null;

  for (let uIdx = 0; uIdx < units.length; uIdx++) {
    const unit = units[uIdx];
    const lessons = Array.isArray(unit.lessons) ? unit.lessons : [];
    for (let lIdx = 0; lIdx < lessons.length; lIdx++) {
      const lesson = lessons[lIdx];
      if (!lesson?.id) continue;

      const explicitPrereqs = Array.isArray(lesson.prerequisites)
        ? lesson.prerequisites.filter((id) => id !== lesson.id && allLessonIds.has(id))
        : [];

      const prerequisites =
        explicitPrereqs.length > 0
          ? explicitPrereqs
          : prevLessonId
            ? [prevLessonId]
            : [];

      nodes.push({
        id: lesson.id,
        title: lesson.title,
        summary: lesson.subtitle ?? lesson.summary,
        unitId: unit.id,
        lessonId: lesson.id,
        prerequisites,
        fireWeight: 0.35,
      });

      prevLessonId = lesson.id;
    }
  }

  return nodes;
}

/**
 * Flattens either a beats-based (course/3) or blocks-based (course/2) lesson into
 * a linear block stream for Reference / Textbook View.
 */
export function flattenLessonBlocks(lesson: CourseLessonLike): CourseV3Block[] {
  if (Array.isArray(lesson.beats) && lesson.beats.length > 0) {
    const out: CourseV3Block[] = [];
    for (const beat of lesson.beats) {
      if (Array.isArray(beat.blocks)) {
        out.push(...beat.blocks);
      }
      if (Array.isArray(beat.reveal)) {
        out.push(...beat.reveal);
      }
    }
    return out;
  }
  return Array.isArray(lesson.blocks) ? [...lesson.blocks] : [];
}
