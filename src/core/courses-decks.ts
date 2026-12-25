// Bundled course quiz deck scope validation, status listing, allowlisted deck installation,
// and inline course/3 mnemonic FSRS-6 review & status helpers.
import { EtudeError } from "./errors.ts";
import type { Etude } from "./engine.ts";
import type { Db } from "./db.ts";
import type { CardRow } from "./model.ts";
import * as sched from "./scheduler.ts";
import { isRecord } from "../shared/guards.ts";
import {
  flattenLessonBlocks,
  isStructuredCourse,
  type AnyCourseManifest,
  type CourseBundledDeckPack,
  type CourseDeckInstallResult,
  type CourseDeckStatus,
  type CourseFsrsStatus,
  type CourseMnemonicBlock,
  type CourseMnemonicFsrsCardStatus,
  type CourseMnemonicReviewResult,
  type CourseStructuredManifest,
} from "./courses-types.ts";

export const BUNDLED_PACK_ALLOWED_KEYS: ReadonlySet<string> = new Set(["etude", "name", "decks", "items", "tags"]);

export function isValidDeckName(name: unknown): name is string {
  if (typeof name !== "string" || !name.trim() || name.length > 500 || name.includes("\0")) return false;
  const parts = name.split("::");
  return parts.length > 0 && parts.every((seg) => seg.trim().length > 0);
}

export function normalizeDeckName(name: string): string {
  return name
    .split("::")
    .map((s) => s.trim())
    .join("::")
    .toLowerCase();
}

export function isWithinDeckScope(candidate: string, scopeDeck: string): boolean {
  if (!isValidDeckName(candidate) || !isValidDeckName(scopeDeck)) return false;
  const c = normalizeDeckName(candidate);
  const s = normalizeDeckName(scopeDeck);
  return c === s || c.startsWith(`${s}::`);
}

function getCourseManifest(db: Db, courseId: string): AnyCourseManifest | null {
  const table = db.get<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'courses'");
  if (!table) return null;
  const row = db.get<{ manifest: string }>("SELECT manifest FROM courses WHERE id = ?", courseId);
  if (!row) return null;
  return JSON.parse(row.manifest) as AnyCourseManifest;
}

function sampleFrontOf(item: unknown): string {
  if (!isRecord(item) || !isRecord(item.fields)) return "";
  const f = item.fields;
  for (const key of ["front", "prompt", "question", "text", "title", "expression"]) {
    const v = f[key];
    if (typeof v === "string" && v.trim()) {
      return v.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 140);
    }
  }
  const first = Object.values(f).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  return first ? first.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim().slice(0, 140) : "";
}

function deckCardCount(db: Db, deckName: string): number {
  const prefix = `${deckName}::`;
  const row = db.get<{ n: number }>(
    `SELECT COUNT(c.id) AS n
     FROM cards c
     JOIN items i ON i.id = c.item_id
     JOIN decks d ON d.id = i.deck_id
     WHERE i.archived = 0
       AND (d.name = ? COLLATE NOCASE OR lower(substr(d.name, 1, length(?))) = lower(?))`,
    deckName,
    prefix,
    prefix,
  );
  return Number(row?.n ?? 0);
}

/** Lists every bundled quiz deck declared by an installed course/2 or course/3 with live collection counts. */
export function listCourseDecks(e: Etude, courseId: string): CourseDeckStatus[] {
  const manifest = getCourseManifest(e.db, courseId);
  if (!manifest) throw new EtudeError(`unknown course "${courseId}"`, 404);
  if (!isStructuredCourse(manifest) || !manifest.decks?.length) return [];

  const tree = e.deckTree();
  const byName = new Map(tree.map((node) => [node.name.toLowerCase(), node]));

  return manifest.decks.map((deck) => {
    const node = byName.get(deck.deckName.toLowerCase());
    const deckRow = e.db.get<{ id: number }>("SELECT id FROM decks WHERE name = ? COLLATE NOCASE", deck.deckName);
    const existingCards = node ? node.cards : deckCardCount(e.db, deck.deckName);
    const installed = deck.pack.items.length === 0 ? !!deckRow : existingCards > 0;
    const newCount = node?.new ?? 0;
    const learningCount = node?.learning ?? 0;
    const reviewCount = node?.review ?? 0;
    const dueCount = newCount + learningCount + reviewCount;
    const sampleCards = (deck.pack.items ?? []).slice(0, 3).map((item) => ({
      front: sampleFrontOf(item),
      type: isRecord(item) && typeof item.type === "string" ? item.type : "",
    }));

    return {
      id: deck.id,
      deckName: deck.deckName,
      title: deck.title,
      description: deck.description,
      ...(deck.unitId ? { unitId: deck.unitId } : {}),
      itemCount: deck.pack.items?.length ?? 0,
      installed,
      existingCards,
      dueCount,
      newCount,
      learningCount,
      reviewCount,
      sampleCards,
    };
  });
}

/** Installs a course's bundled quiz deck into Etude's Deck Library via importPack(). */
export function installCourseDeck(e: Etude, courseId: string, deckId: string): CourseDeckInstallResult {
  const manifest = getCourseManifest(e.db, courseId);
  if (!manifest) throw new EtudeError(`unknown course "${courseId}"`, 404);
  if (!isStructuredCourse(manifest) || !manifest.decks?.length) {
    throw new EtudeError(`course "${courseId}" has no bundled decks`, 404);
  }
  const bundled = manifest.decks.find((d) => d.id === deckId);
  if (!bundled) {
    throw new EtudeError(`unknown bundled deck "${deckId}" in course "${courseId}"`, 404);
  }
  if (!isValidDeckName(bundled.deckName)) {
    throw new EtudeError(`invalid bundled deckName "${String(bundled.deckName)}"`, 400);
  }
  const rawPack = bundled.pack as unknown;
  if (!isRecord(rawPack) || rawPack.etude !== "pack/1" || !Array.isArray(rawPack.decks) || !Array.isArray(rawPack.items)) {
    throw new EtudeError(`bundled deck "${deckId}" has an invalid pack/1 payload`, 400);
  }

  const decks: CourseBundledDeckPack["decks"] = [];
  for (let i = 0; i < rawPack.decks.length; i++) {
    const dk = rawPack.decks[i];
    if (!isRecord(dk) || !isValidDeckName(dk.name)) {
      throw new EtudeError(`bundled deck "${deckId}" has invalid pack.decks[${i}]`, 400);
    }
    if (!isWithinDeckScope(dk.name, bundled.deckName)) {
      throw new EtudeError(`bundled deck "${deckId}" targets deck "${dk.name}" outside "${bundled.deckName}"`, 400);
    }
    decks.push({
      name: dk.name,
      ...(typeof dk.description === "string" ? { description: dk.description } : {}),
      ...(typeof dk.instructions === "string" ? { instructions: dk.instructions } : {}),
      ...(dk.preset === null || typeof dk.preset === "string" ? { preset: dk.preset } : {}),
      ...(isRecord(dk.config) ? { config: JSON.parse(JSON.stringify(dk.config)) as Record<string, unknown> } : {}),
    });
  }
  if (decks.length === 0) {
    decks.push({ name: bundled.deckName, description: bundled.description });
  }

  const courseTag = `course::${courseId}`;
  const items: Array<CourseBundledDeckPack["items"][number] & { archived: false }> = [];
  for (let i = 0; i < rawPack.items.length; i++) {
    const item = rawPack.items[i];
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      !item.id.trim() ||
      typeof item.type !== "string" ||
      !item.type.trim() ||
      !isRecord(item.fields)
    ) {
      throw new EtudeError(`bundled deck "${deckId}" has invalid pack.items[${i}]`, 400);
    }
    const targetDeck = typeof item.deck === "string" && item.deck.trim() ? item.deck : bundled.deckName;
    if (!isWithinDeckScope(targetDeck, bundled.deckName)) {
      throw new EtudeError(`bundled deck "${deckId}" item "${item.id}" targets deck "${targetDeck}" outside "${bundled.deckName}"`, 400);
    }
    const existing = e.db.get<{ deck_name: string }>(
      `SELECT d.name AS deck_name
       FROM items i
       JOIN decks d ON d.id = i.deck_id
       WHERE i.id = ?`,
      item.id,
    );
    if (existing && !isWithinDeckScope(existing.deck_name, bundled.deckName)) {
      throw new EtudeError("course deck item conflicts with an existing card in another deck", 409);
    }
    const existingTags = Array.isArray(item.tags) ? item.tags.map(String) : [];
    const tags = existingTags.includes(courseTag) ? existingTags : [...existingTags, courseTag];
    items.push({
      id: item.id,
      type: item.type,
      deck: targetDeck,
      fields: JSON.parse(JSON.stringify(item.fields)) as Record<string, unknown>,
      tags,
      ...(typeof item.source === "string" ? { source: item.source } : {}),
      ...(typeof item.notes === "string" ? { notes: item.notes } : {}),
      archived: false,
    });
  }

  // Allowlisted pack/1 payload only — strips presets, types, schedulers, and mediaFiles.
  const cleanPack: Record<string, unknown> = {
    etude: "pack/1",
    ...(typeof rawPack.name === "string" ? { name: rawPack.name } : {}),
    decks,
    items,
    ...(Array.isArray(rawPack.tags) ? { tags: JSON.parse(JSON.stringify(rawPack.tags)) } : {}),
  };

  const report = e.importPack(cleanPack);
  const totalCards = deckCardCount(e.db, bundled.deckName);
  return {
    deckName: bundled.deckName,
    installed: true,
    created: report.items.created,
    updated: report.items.updated,
    unchanged: report.items.unchanged,
    totalCards,
  };
}

// ------------------------------------------------------------------ inline mnemonic FSRS-6 integration

interface LocatedMnemonic {
  block: CourseMnemonicBlock;
  unitNumber: number;
  lessonId: string;
}

function sanitizeDeckSegment(raw: string): string {
  const cleaned = raw.replaceAll("::", " - ").replaceAll("\0", "").trim();
  return cleaned || "Course";
}

function isMnemonicBlock(blk: unknown): blk is CourseMnemonicBlock {
  return isRecord(blk) && blk.type === "mnemonic" && typeof blk.id === "string" && typeof blk.prompt === "string";
}

function collectLessonBlocks(lesson: { blocks?: unknown[]; beats?: Array<{ blocks?: unknown[]; reveal?: unknown[] }> }): unknown[] {
  const out: unknown[] = [...flattenLessonBlocks(lesson as Parameters<typeof flattenLessonBlocks>[0])];
  if (Array.isArray(lesson.beats) && lesson.beats.length > 0 && Array.isArray(lesson.blocks) && lesson.blocks.length > 0) {
    out.push(...lesson.blocks);
  }
  return out;
}

function locateCourseMnemonic(manifest: CourseStructuredManifest, mnemonicId: string): LocatedMnemonic | null {
  for (const unit of manifest.units ?? []) {
    for (const lesson of unit.lessons ?? []) {
      for (const blk of collectLessonBlocks(lesson)) {
        if (isMnemonicBlock(blk) && blk.id === mnemonicId) {
          return { block: blk, unitNumber: unit.number, lessonId: lesson.id };
        }
      }
    }
  }
  return null;
}

function normalizeClozePrompt(raw: string): string {
  // Normalize `{{hidden|hint}}` shorthand to standard `{{c1::hidden::hint}}` without touching existing `{{cN::...}}`.
  return raw.replace(/\{\{(?!c\d+::)((?:(?!\{\{|\}\}).)+?)\}\}/g, (full, inner: string) => {
    if (inner.includes("::")) return full;
    const pipe = inner.indexOf("|");
    if (pipe < 0) return full;
    const hidden = inner.slice(0, pipe).trim();
    const hint = inner.slice(pipe + 1).trim();
    return hint ? `{{c1::${hidden}::${hint}}}` : `{{c1::${hidden}}}`;
  });
}

function buildMnemonicItemPayload(block: CourseMnemonicBlock): { type: string; fields: Record<string, unknown> } {
  const combinedExplanation = [block.answer, block.extra].filter((s): s is string => typeof s === "string" && s.trim().length > 0).join("\n\n");
  if (block.cardType === "cloze") {
    return {
      type: "cloze",
      fields: {
        text: normalizeClozePrompt(block.prompt),
        ...(combinedExplanation ? { explanation: combinedExplanation } : {}),
      },
    };
  }
  if (block.cardType === "choice" && Array.isArray(block.options) && block.options.length > 0) {
    return {
      type: "mcq",
      fields: {
        prompt: block.prompt,
        options: block.options.map((o) => ({
          text: o.label,
          correct: Boolean(o.correct),
          ...(o.feedback ? { why: o.feedback } : {}),
        })),
        ...(combinedExplanation ? { explanation: combinedExplanation } : {}),
      },
    };
  }
  return {
    type: "basic",
    fields: {
      front: block.prompt,
      back: block.answer?.trim() || "(See lesson)",
      ...(block.extra ? { extra: block.extra } : {}),
    },
  };
}

function computeIntervalDays(scheduledDays: number, dueIso: string, nowMs: number): number {
  if (scheduledDays > 0) return scheduledDays;
  const deltaDays = (new Date(dueIso).getTime() - nowMs) / 86400_000;
  return deltaDays > 0 ? Number(deltaDays.toFixed(4)) : 0;
}

/**
 * Lazily enrolls a single course mnemonic card into `Courses::<Course Title>::Unit <N>`,
 * runs native Etude FSRS-6 review, and returns live scheduling telemetry.
 */
export function reviewCourseMnemonic(
  e: Etude,
  courseId: string,
  mnemonicId: string,
  rating: 1 | 2 | 3 | 4,
  durationMs?: number,
): CourseMnemonicReviewResult {
  if (![1, 2, 3, 4].includes(rating)) {
    throw new EtudeError("rating must be 1 (again), 2 (hard), 3 (good), or 4 (easy)", 400);
  }
  if (durationMs !== undefined && (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0)) {
    throw new EtudeError("durationMs must be a non-negative number", 400);
  }
  const manifest = getCourseManifest(e.db, courseId);
  if (!manifest) throw new EtudeError(`unknown course "${courseId}"`, 404);
  if (!isStructuredCourse(manifest)) {
    throw new EtudeError(`course "${courseId}" does not support inline mnemonics`, 400);
  }

  const found = locateCourseMnemonic(manifest, mnemonicId);
  if (!found) {
    throw new EtudeError(`unknown mnemonic "${mnemonicId}" in course "${courseId}"`, 404);
  }

  const courseRootDeck = `Courses::${sanitizeDeckSegment(manifest.name)}`;
  const deckName = `${courseRootDeck}::Unit ${found.unitNumber}`;
  const itemId = `course-mnem::${courseId}::${mnemonicId}`;

  const skillTags = (found.block.skillIds ?? []).filter(Boolean).map((s) => `skill::${s}`);
  const extraTags = (found.block.tags ?? []).filter((t): t is string => typeof t === "string" && t.trim().length > 0);
  const tags = [...new Set([`course::${courseId}`, `lesson::${found.lessonId}`, ...skillTags, ...extraTags])];
  const payload = buildMnemonicItemPayload(found.block);

  const dbCardId = e.db.tx(() => {
    const existing = e.db.get<{ deck_name: string }>(
      `SELECT d.name AS deck_name
       FROM items i
       JOIN decks d ON d.id = i.deck_id
       WHERE i.id = ?`,
      itemId,
    );
    if (existing && !isWithinDeckScope(existing.deck_name, courseRootDeck)) {
      throw new EtudeError("course mnemonic conflicts with an existing card in another deck", 409);
    }

    e.ensureDeck(deckName);
    e.upsertItem({
      id: itemId,
      type: payload.type,
      deck: deckName,
      fields: payload.fields,
      tags,
      source: `course:${courseId}:${found.lessonId}`,
      archived: false,
    });

    const cardRow = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ? ORDER BY id ASC LIMIT 1", itemId);
    if (!cardRow) {
      throw new EtudeError(`failed to materialize FSRS card for mnemonic "${mnemonicId}"`, 500);
    }
    return cardRow.id;
  });

  e.rate(dbCardId, rating, durationMs !== undefined ? { durationMs } : {});

  const cardRow = e.db.get<CardRow>("SELECT * FROM cards WHERE id = ?", dbCardId);
  const schedule = e.cardSchedule(dbCardId);
  const intervalDays = computeIntervalDays(cardRow?.scheduled_days ?? 0, schedule.due, Date.now());

  return {
    cardId: itemId,
    deckName,
    due: schedule.due,
    intervalDays,
    state: schedule.state,
    retrievability: schedule.retrievability,
    rating,
  };
}

function escapeLike(s: string): string {
  return s.replaceAll("\\", "\\\\").replaceAll("%", "\\%").replaceAll("_", "\\_");
}

/** Reads native FSRS-6 state for all enrolled `course-mnem::<courseId>::*` cards. */
export function getCourseFsrsStatus(e: Etude, courseId: string): CourseFsrsStatus {
  const manifest = getCourseManifest(e.db, courseId);
  if (!manifest) throw new EtudeError(`unknown course "${courseId}"`, 404);

  const prefix = `course-mnem::${courseId}::`;
  const likePattern = `${escapeLike(prefix)}%`;

  type JoinedCardRow = CardRow & { item_type: string; item_tags: string; deck_name: string };
  const rows = e.db.all<JoinedCardRow>(
    `SELECT c.id, c.item_id, c.face, c.state, c.due, c.stability, c.difficulty,
            c.elapsed_days, c.scheduled_days, c.reps, c.lapses, c.learning_steps,
            c.last_review, c.suspended, c.buried_until, c.sched_state,
            i.type AS item_type, i.tags AS item_tags, d.name AS deck_name
     FROM cards c
     JOIN items i ON i.id = c.item_id
     JOIN decks d ON d.id = i.deck_id
     WHERE i.archived = 0
       AND c.suspended = 0
       AND i.id LIKE ? ESCAPE '\\'
     ORDER BY c.id ASC`,
    likePattern,
  );

  // Build optional manifest lookup for skillIds fallback.
  const manifestSkillsByMnemonic = new Map<string, string[]>();
  if (isStructuredCourse(manifest)) {
    for (const unit of manifest.units ?? []) {
      for (const lesson of unit.lessons ?? []) {
        for (const blk of flattenLessonBlocks(lesson)) {
          if (isMnemonicBlock(blk) && blk.skillIds?.length) {
            manifestSkillsByMnemonic.set(blk.id, blk.skillIds);
          }
        }
      }
    }
  }

  const nowDate = new Date();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const byMnemonic: Record<string, CourseMnemonicFsrsCardStatus> = {};
  const dueBySkill: Record<string, number> = {};
  let totalEnrolled = 0;
  let dueCount = 0;

  for (const row of rows) {
    if (!row.item_id.startsWith(prefix)) continue;
    const mnemonicId = row.item_id.slice(prefix.length);
    if (Object.hasOwn(byMnemonic, mnemonicId)) continue;

    const cfg = e.cardConfig(row.deck_name, row.item_type);
    const retrievability = sched.retrievability(row, nowDate, cfg);
    const isBuried = Boolean(row.buried_until && row.buried_until > nowIso);
    const isDue = !isBuried && new Date(row.due).getTime() <= nowMs;
    const intervalDays = computeIntervalDays(row.scheduled_days, row.due, nowMs);

    byMnemonic[mnemonicId] = {
      cardId: row.item_id,
      due: row.due,
      isDue,
      intervalDays,
      retrievability,
      state: row.state,
    };
    totalEnrolled++;

    if (isDue) {
      dueCount++;
      const skillIds = new Set<string>(manifestSkillsByMnemonic.get(mnemonicId) ?? []);
      try {
        const parsedTags = JSON.parse(row.item_tags) as unknown;
        if (Array.isArray(parsedTags)) {
          for (const t of parsedTags) {
            if (typeof t === "string" && t.startsWith("skill::") && t.length > 7) {
              skillIds.add(t.slice(7));
            }
          }
        }
      } catch {
        // Ignore malformed tag JSON.
      }
      for (const sid of skillIds) {
        dueBySkill[sid] = (dueBySkill[sid] ?? 0) + 1;
      }
    }
  }

  return { totalEnrolled, dueCount, byMnemonic, dueBySkill };
}
