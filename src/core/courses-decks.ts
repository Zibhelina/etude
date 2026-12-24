// Bundled course quiz deck scope validation, status listing, and allowlisted deck installation.
import { EtudeError } from "./errors.ts";
import type { Etude } from "./engine.ts";
import type { Db } from "./db.ts";
import { isRecord } from "../shared/guards.ts";
import {
  isCourseV2,
  type AnyCourseManifest,
  type CourseBundledDeckPack,
  type CourseDeckInstallResult,
  type CourseDeckStatus,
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

/** Lists every bundled quiz deck declared by an installed course/2 with live collection counts. */
export function listCourseDecks(e: Etude, courseId: string): CourseDeckStatus[] {
  const manifest = getCourseManifest(e.db, courseId);
  if (!manifest) throw new EtudeError(`unknown course "${courseId}"`, 404);
  if (!isCourseV2(manifest) || !manifest.decks?.length) return [];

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
  if (!isCourseV2(manifest) || !manifest.decks?.length) {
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
