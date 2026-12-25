// Etude courses: both legacy self-contained HTML courses (course/1) and native structured courses
// (course/2: units, lessons, rich blocks, bundled quiz decks, and binary media in SQLite),
// with collection-backed progress persistence across desktop, mobile, and serverless browser builds.
import { EtudeError } from "./errors.ts";
import type { Etude } from "./engine.ts";
import type { Db, Row } from "./db.ts";
import {
  MAX_PROGRESS_BYTES,
  deriveCourseV2Lessons,
  isSafeCourseMediaName,
  isStructuredCourse,
  toUint8Array,
  type AnyCourseManifest,
  type CourseMediaAsset,
  type CourseMediaMap,
  type CoursePackage,
  type CourseProgress,
  type CourseStructuredManifest,
  type InstalledCourse,
} from "./courses-types.ts";
import { checkCourse, courseHash, normalizeCourseMedia, serializeCourseMedia } from "./courses-validate.ts";

export * from "./courses-types.ts";
export * from "./courses-validate.ts";
export * from "./courses-decks.ts";

// ------------------------------------------------------------------ database store

export function ensureCourseSchema(db: Db) {
  db.sql.exec(`
CREATE TABLE IF NOT EXISTS courses (
  id           TEXT PRIMARY KEY,
  manifest     TEXT NOT NULL,
  html         TEXT NOT NULL,
  bytes        INTEGER,
  hash         TEXT NOT NULL,
  source       TEXT NOT NULL DEFAULT 'local',
  installed_at TEXT NOT NULL,
  updated_at   TEXT NOT NULL,
  last_opened  TEXT
);
CREATE TABLE IF NOT EXISTS course_progress (
  course_id     TEXT PRIMARY KEY REFERENCES courses(id) ON DELETE CASCADE,
  state         TEXT NOT NULL DEFAULT '{}',
  done_count    INTEGER NOT NULL DEFAULT 0,
  total_count   INTEGER NOT NULL DEFAULT 0,
  mins_left     INTEGER,
  current_id    TEXT,
  current_title TEXT,
  updated_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS course_media (
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  mime      TEXT NOT NULL,
  data      BLOB NOT NULL,
  PRIMARY KEY (course_id, name)
);
`);
  const cols = (db.all("PRAGMA table_info(courses)") as { name: string }[]).map((c) => c.name);
  if (!cols.includes("bytes")) {
    db.sql.exec("ALTER TABLE courses ADD COLUMN bytes INTEGER");
  }
  if (db.get("SELECT 1 FROM courses WHERE bytes IS NULL LIMIT 1")) {
    db.sql.exec(
      "UPDATE courses SET bytes = length(CAST(html AS BLOB)) + COALESCE((SELECT SUM(length(m.data)) FROM course_media m WHERE m.course_id = courses.id), 0) WHERE bytes IS NULL",
    );
  }
}

/** Strips heavy lesson block/beat trees and bundled deck items from course/2 & course/3 manifests for list payloads. */
function summarizeStructuredCourse(manifest: CourseStructuredManifest): CourseStructuredManifest {
  const decks = manifest.decks
    ? manifest.decks.map((deck) => ({ ...deck, pack: { ...deck.pack, items: [] } }))
    : undefined;
  if (manifest.etude === "course/3") {
    return {
      ...manifest,
      units: manifest.units.map((u) => ({
        ...u,
        lessons: u.lessons.map(({ blocks: _blocks, beats: _beats, ...lesson }) => ({ ...lesson, blocks: [] })),
      })),
      ...(decks ? { decks } : {}),
      ...(manifest.diagnostic
        ? { diagnostic: { ...manifest.diagnostic, items: [], itemCount: manifest.diagnostic.items.length } }
        : {}),
    };
  }
  return {
    ...manifest,
    units: manifest.units.map((u) => ({
      ...u,
      lessons: u.lessons.map(({ blocks: _blocks, ...lesson }) => ({ ...lesson, blocks: [] })),
    })),
    ...(decks ? { decks } : {}),
  };
}

export class CourseStore {
  readonly db: Db;
  constructor(db: Db) {
    this.db = db;
    ensureCourseSchema(db);
  }

  private toView(row: Row, prog?: Row, opts?: { summary?: boolean }): InstalledCourse {
    const rawManifest = JSON.parse(row.manifest) as AnyCourseManifest;
    const withLessons: AnyCourseManifest =
      isStructuredCourse(rawManifest) && (!rawManifest.lessons || rawManifest.lessons.length === 0)
        ? { ...rawManifest, lessons: deriveCourseV2Lessons(rawManifest) }
        : rawManifest;
    const manifest: AnyCourseManifest =
      opts?.summary && isStructuredCourse(withLessons) ? summarizeStructuredCourse(withLessons) : withLessons;
    const totalFallback = manifest.lessons?.length ?? 0;
    const progress: CourseProgress = prog
      ? {
          state: JSON.parse(prog.state || "{}"),
          doneCount: Number(prog.done_count ?? 0),
          totalCount: Number(prog.total_count || totalFallback),
          minsLeft: prog.mins_left === null || prog.mins_left === undefined ? null : Number(prog.mins_left),
          currentId: prog.current_id ?? null,
          currentTitle: prog.current_title ?? null,
          updatedAt: prog.updated_at ?? null,
        }
      : {
          state: {},
          doneCount: 0,
          totalCount: totalFallback,
          minsLeft: null,
          currentId: manifest.lessons?.[0]?.id ?? null,
          currentTitle: manifest.lessons?.[0]?.title ?? null,
          updatedAt: null,
        };
    const source: InstalledCourse["source"] = row.source === "market" ? "market" : row.source === "bundled" ? "bundled" : "local";
    return {
      id: row.id,
      manifest,
      hash: row.hash,
      source,
      installedAt: row.installed_at,
      updatedAt: row.updated_at,
      lastOpened: row.last_opened ?? null,
      bytes: Number(row.bytes ?? 0),
      progress,
    };
  }

  list(): InstalledCourse[] {
    const rows = this.db.all(
      `SELECT c.id, c.manifest, c.hash, c.source, c.installed_at, c.updated_at, c.last_opened,
              COALESCE(c.bytes, 0) AS bytes,
              p.state, p.done_count, p.total_count, p.mins_left, p.current_id, p.current_title, p.updated_at AS p_updated_at
       FROM courses c LEFT JOIN course_progress p ON p.course_id = c.id
       ORDER BY COALESCE(c.last_opened, c.updated_at) DESC, c.id ASC`,
    );
    return rows.map((r) =>
      this.toView(
        r,
        r.p_updated_at
          ? {
              state: r.state,
              done_count: r.done_count,
              total_count: r.total_count,
              mins_left: r.mins_left,
              current_id: r.current_id,
              current_title: r.current_title,
              updated_at: r.p_updated_at,
            }
          : undefined,
        { summary: true },
      ),
    );
  }

  get(id: string): InstalledCourse | null {
    const row = this.db.get(
      `SELECT c.id, c.manifest, c.hash, c.source, c.installed_at, c.updated_at, c.last_opened,
              COALESCE(c.bytes, 0) AS bytes
       FROM courses c WHERE c.id = ?`,
      id,
    );
    if (!row) return null;
    const prog = this.db.get("SELECT * FROM course_progress WHERE course_id = ?", id);
    return this.toView(row, prog);
  }

  packageOf(id: string): { manifest: AnyCourseManifest; html: string; media?: CourseMediaAsset[]; hash: string } | null {
    const row = this.db.get("SELECT manifest, html, hash FROM courses WHERE id = ?", id);
    if (!row) return null;
    const mediaRows = this.db.all("SELECT name, mime, data FROM course_media WHERE course_id = ? ORDER BY name ASC", id);
    const media: CourseMediaAsset[] = mediaRows.map((m) => ({
      name: String(m.name),
      mime: String(m.mime),
      data: toUint8Array(m.data),
    }));
    return {
      manifest: JSON.parse(row.manifest) as AnyCourseManifest,
      html: String(row.html ?? ""),
      ...(media.length ? { media } : {}),
      hash: String(row.hash),
    };
  }

  exportPackage(id: string): { manifest: AnyCourseManifest; html: string; media?: CourseMediaMap } | null {
    const pkg = this.packageOf(id);
    if (!pkg) return null;
    if (isStructuredCourse(pkg.manifest)) {
      return {
        manifest: pkg.manifest,
        html: pkg.html,
        ...(pkg.media?.length ? { media: serializeCourseMedia(pkg.media) } : {}),
      };
    }
    return { manifest: pkg.manifest, html: pkg.html };
  }

  getMedia(courseId: string, name: string): CourseMediaAsset | null {
    if (!isSafeCourseMediaName(name)) return null;
    const row = this.db.get("SELECT name, mime, data FROM course_media WHERE course_id = ? AND name = ?", courseId, name);
    if (!row) return null;
    return {
      name: String(row.name),
      mime: String(row.mime),
      data: toUint8Array(row.data),
    };
  }

  listMedia(courseId: string): Array<{ name: string; mime: string; bytes: number }> {
    return this.db
      .all("SELECT name, mime, length(data) AS bytes FROM course_media WHERE course_id = ? ORDER BY name ASC", courseId)
      .map((r) => ({ name: String(r.name), mime: String(r.mime), bytes: Number(r.bytes ?? 0) }));
  }

  install(
    pkg: CoursePackage,
    opts: { source?: "local" | "market" | "bundled"; expectedHash?: string } = {},
  ): { course: InstalledCourse; status: "installed" | "updated" | "unchanged" } {
    const errors = checkCourse(pkg);
    if (errors.length) throw new EtudeError(`invalid course: ${errors.join("; ")}`, 400);
    const hash = courseHash(pkg);
    if (opts.expectedHash && opts.expectedHash !== hash) {
      throw new EtudeError(`course "${pkg.manifest.id}" hash mismatch: expected ${opts.expectedHash.slice(0, 12)}, got ${hash.slice(0, 12)}`, 400);
    }
    const existing = this.db.get("SELECT id, hash, source FROM courses WHERE id = ?", pkg.manifest.id);
    const now = new Date().toISOString();
    const html = pkg.html ?? "";
    const media = normalizeCourseMedia(pkg.media);
    const totalBytes = Buffer.byteLength(html, "utf8") + media.reduce((sum, asset) => sum + asset.data.byteLength, 0);

    const writeMedia = () => {
      this.db.run("DELETE FROM course_media WHERE course_id = ?", pkg.manifest.id);
      for (const asset of media) {
        this.db.run(
          "INSERT INTO course_media (course_id, name, mime, data) VALUES (?, ?, ?, ?)",
          pkg.manifest.id,
          asset.name,
          asset.mime,
          asset.data,
        );
      }
    };

    if (!existing) {
      this.db.tx(() => {
        this.db.run(
          "INSERT INTO courses (id, manifest, html, bytes, hash, source, installed_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          pkg.manifest.id,
          JSON.stringify(pkg.manifest),
          html,
          totalBytes,
          hash,
          opts.source ?? "local",
          now,
          now,
        );
        writeMedia();
      });
      return { course: this.get(pkg.manifest.id)!, status: "installed" };
    }
    if (existing.hash === hash) {
      return { course: this.get(pkg.manifest.id)!, status: "unchanged" };
    }
    this.db.tx(() => {
      this.db.run(
        "UPDATE courses SET manifest = ?, html = ?, bytes = ?, hash = ?, source = ?, updated_at = ? WHERE id = ?",
        JSON.stringify(pkg.manifest),
        html,
        totalBytes,
        hash,
        opts.source ?? existing.source,
        now,
        pkg.manifest.id,
      );
      writeMedia();
    });
    return { course: this.get(pkg.manifest.id)!, status: "updated" };
  }

  touchOpened(id: string): void {
    this.db.run("UPDATE courses SET last_opened = ? WHERE id = ?", new Date().toISOString(), id);
  }

  getProgress(id: string): CourseProgress {
    const c = this.get(id);
    if (!c) throw new EtudeError(`unknown course "${id}"`, 404);
    return c.progress;
  }

  saveProgress(
    id: string,
    input: {
      state?: Record<string, unknown>;
      doneCount?: number;
      totalCount?: number;
      minsLeft?: number | null;
      currentId?: string | null;
      currentTitle?: string | null;
    },
  ): CourseProgress {
    const c = this.get(id);
    if (!c) throw new EtudeError(`unknown course "${id}"`, 404);
    const state = input.state && typeof input.state === "object" && !Array.isArray(input.state) ? input.state : c.progress.state;
    const rawState = JSON.stringify(state);
    if (Buffer.byteLength(rawState, "utf8") > MAX_PROGRESS_BYTES) throw new EtudeError("course progress state too large", 400);
    const doneCount = typeof input.doneCount === "number" && Number.isFinite(input.doneCount) ? Math.max(0, Math.floor(input.doneCount)) : c.progress.doneCount;
    const totalCount = typeof input.totalCount === "number" && Number.isFinite(input.totalCount) ? Math.max(0, Math.floor(input.totalCount)) : c.progress.totalCount;
    const minsLeft = input.minsLeft === null ? null : typeof input.minsLeft === "number" && Number.isFinite(input.minsLeft) ? Math.max(0, Math.round(input.minsLeft)) : c.progress.minsLeft;
    const currentId = input.currentId === undefined ? c.progress.currentId : input.currentId ? String(input.currentId).slice(0, 120) : null;
    const currentTitle = input.currentTitle === undefined ? c.progress.currentTitle : input.currentTitle ? String(input.currentTitle).slice(0, 200) : null;
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO course_progress (course_id, state, done_count, total_count, mins_left, current_id, current_title, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(course_id) DO UPDATE SET
         state = excluded.state,
         done_count = excluded.done_count,
         total_count = excluded.total_count,
         mins_left = excluded.mins_left,
         current_id = excluded.current_id,
         current_title = excluded.current_title,
         updated_at = excluded.updated_at`,
      id,
      rawState,
      doneCount,
      totalCount,
      minsLeft,
      currentId,
      currentTitle,
      now,
    );
    this.db.run("UPDATE courses SET last_opened = ? WHERE id = ?", now, id);
    return this.getProgress(id);
  }

  resetProgress(id: string): { reset: string } {
    if (!this.get(id)) throw new EtudeError(`unknown course "${id}"`, 404);
    this.db.run("DELETE FROM course_progress WHERE course_id = ?", id);
    return { reset: id };
  }

  remove(id: string): { removed: string } {
    const res = this.db.tx(() => {
      this.db.run("DELETE FROM course_media WHERE course_id = ?", id);
      return this.db.run("DELETE FROM courses WHERE id = ?", id);
    });
    if (!res.changes) throw new EtudeError(`unknown course "${id}"`, 404);
    return { removed: id };
  }
}

const stores = new WeakMap<Etude, CourseStore>();
export function coursesFor(e: Etude): CourseStore {
  let s = stores.get(e);
  if (!s) {
    s = new CourseStore(e.db);
    stores.set(e, s);
  }
  return s;
}
