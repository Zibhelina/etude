// Course validation, media normalization/serialization, deterministic hashing, HTML metadata extraction, and disk loading.
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { EtudeError } from "./errors.ts";
import { canonicalJson } from "./util.ts";
import { isRecord } from "../shared/guards.ts";
import { BUNDLED_PACK_ALLOWED_KEYS, isValidDeckName, isWithinDeckScope } from "./courses-decks.ts";
import {
  ALLOWED_COURSE_MEDIA_MIMES,
  COURSE_ID,
  MAX_COURSE_BYTES,
  MAX_COURSE_MEDIA_ASSET_BYTES,
  MAX_COURSE_MEDIA_TOTAL_BYTES,
  courseMediaMime,
  deriveCourseV2Lessons,
  isSafeCourseMediaName,
  isStructuredCourse,
  slugify,
  toUint8Array,
  type AnyCourseManifest,
  type CourseLessonOutline,
  type CourseManifest,
  type CourseMediaAsset,
  type CourseMediaMap,
  type CoursePackage,
  type CourseStructuredManifest,
} from "./courses-types.ts";
import { checkCourseV3Diagnostic, checkCourseV3LessonBlocks, checkCourseV3Skills } from "./courses-v3-validate.ts";

/** Normalizes either an array of CourseMediaAsset or a base64 map into name-sorted CourseMediaAsset[]. */
export function normalizeCourseMedia(media: CourseMediaAsset[] | CourseMediaMap | undefined): CourseMediaAsset[] {
  if (!media) return [];
  const out: CourseMediaAsset[] = [];
  if (Array.isArray(media)) {
    for (const item of media) {
      out.push({ name: item.name, mime: item.mime, data: toUint8Array(item.data) });
    }
  } else if (isRecord(media)) {
    for (const [name, entry] of Object.entries(media)) {
      if (!isRecord(entry) || typeof entry.mime !== "string" || typeof entry.base64 !== "string") continue;
      out.push({ name, mime: entry.mime, data: new Uint8Array(Buffer.from(entry.base64, "base64")) });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Serializes binary course media assets into a deterministic base64 map for JSON export/transfer. */
export function serializeCourseMedia(assets: readonly CourseMediaAsset[]): CourseMediaMap {
  const out: CourseMediaMap = {};
  const sorted = [...assets].sort((a, b) => a.name.localeCompare(b.name));
  for (const a of sorted) {
    out[a.name] = { mime: a.mime, base64: Buffer.from(a.data.buffer, a.data.byteOffset, a.data.byteLength).toString("base64") };
  }
  return out;
}

/** Deterministic SHA-256 over course contents, for Market integrity & update checks. */
export function courseHash(pkg: CoursePackage): string {
  const h = createHash("sha256");
  const sortedManifest = canonicalJson(pkg.manifest);
  if (pkg.manifest.etude === "course/2" || pkg.manifest.etude === "course/3") {
    h.update(`${pkg.manifest.etude}\0manifest\0`);
    h.update(sortedManifest);
    for (const asset of normalizeCourseMedia(pkg.media)) {
      const bytesHash = createHash("sha256").update(asset.data).digest("hex");
      h.update("\0media\0");
      h.update(asset.name);
      h.update("\0");
      h.update(asset.mime);
      h.update("\0");
      h.update(bytesHash);
    }
    return h.digest("hex");
  }
  // Legacy course/1 hash format — preserved byte-for-byte.
  h.update("manifest\0");
  h.update(sortedManifest);
  h.update("\0html\0");
  h.update(pkg.html ?? "");
  return h.digest("hex");
}

/** The parts of a Course Kit `course.json` that describe the course. */
interface CourseConfig extends Partial<Pick<CourseManifest, "id" | "subtitle" | "description" | "author" | "version" | "icon" | "tags">> {
  etude?: unknown;
  output?: unknown;
  title?: unknown;
  summary?: string;
}

function checkLessonOutline(lessons: unknown, errors: string[]) {
  if (!Array.isArray(lessons) || lessons.length > 256) {
    errors.push("manifest.lessons must be a list of up to 256 lessons");
    return;
  }
  for (const l of lessons) {
    if (!l || typeof l !== "object" || typeof l.id !== "string" || !l.id.trim() || typeof l.title !== "string" || !l.title.trim()) {
      errors.push("each lesson in manifest.lessons needs non-empty id and title");
      break;
    }
  }
}

export function checkCourseMedia(media: unknown, errors: string[]) {
  if (media === undefined) return;
  const seen = new Set<string>();
  let totalBytes = 0;

  const inspectAsset = (name: unknown, mime: unknown, byteLength: number) => {
    if (typeof name !== "string" || !isSafeCourseMediaName(name)) {
      errors.push(`invalid course media asset name "${String(name)}"`);
      return;
    }
    if (seen.has(name)) {
      errors.push(`duplicate course media asset "${name}"`);
      return;
    }
    seen.add(name);
    if (typeof mime !== "string" || !ALLOWED_COURSE_MEDIA_MIMES.has(mime.trim().toLowerCase())) {
      errors.push(`unsupported MIME type "${String(mime)}" for course media asset "${name}"`);
    }
    if (byteLength > MAX_COURSE_MEDIA_ASSET_BYTES) {
      errors.push(`course media asset "${name}" exceeds max size (${MAX_COURSE_MEDIA_ASSET_BYTES / 1024 / 1024} MiB)`);
    }
    totalBytes += byteLength;
  };

  if (Array.isArray(media)) {
    for (const item of media) {
      if (!isRecord(item)) {
        errors.push("course media array entries must be objects { name, mime, data }");
        break;
      }
      if (!(item.data instanceof Uint8Array)) {
        errors.push(`course media asset "${String(item.name ?? "?")}" data must be a Uint8Array`);
        continue;
      }
      inspectAsset(item.name, item.mime, item.data.byteLength);
    }
  } else if (isRecord(media)) {
    for (const [name, entry] of Object.entries(media)) {
      if (!isRecord(entry) || typeof entry.base64 !== "string") {
        errors.push(`course media map entry "${name}" must be { mime, base64 }`);
        continue;
      }
      const clean = entry.base64.replace(/\s+/g, "");
      if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) {
        errors.push(`course media asset "${name}" has invalid base64 data`);
        continue;
      }
      const bytes = Buffer.byteLength(clean, "base64");
      inspectAsset(name, entry.mime, bytes);
    }
  } else {
    errors.push("media must be an array of assets or a map of { mime, base64 }");
  }

  if (totalBytes > MAX_COURSE_MEDIA_TOTAL_BYTES) {
    errors.push(`course media total exceeds max size (${MAX_COURSE_MEDIA_TOTAL_BYTES / 1024 / 1024} MiB)`);
  }
}

export function checkCourseV2(m: Record<string, unknown>, html: unknown, media: unknown, errors: string[]) {
  const isV3 = m.etude === "course/3";
  const courseId = typeof m.id === "string" ? m.id : "";
  if (m.subject !== undefined && (typeof m.subject !== "string" || m.subject.length > 80)) errors.push("manifest.subject must be text (up to 80 chars)");
  if (m.level !== undefined && (typeof m.level !== "string" || m.level.length > 80)) errors.push("manifest.level must be text (up to 80 chars)");
  if (m.cover !== undefined && (typeof m.cover !== "string" || !isSafeCourseMediaName(m.cover))) errors.push("manifest.cover must be a safe media asset name");
  if (m.accent !== undefined && (typeof m.accent !== "string" || m.accent.length > 40)) errors.push("manifest.accent must be short text");
  if (m.estimatedMinutes !== undefined && (typeof m.estimatedMinutes !== "number" || !Number.isFinite(m.estimatedMinutes) || m.estimatedMinutes < 0)) {
    errors.push("manifest.estimatedMinutes must be a non-negative number");
  }

  const unitIds = new Set<string>();
  const lessonIds = new Set<string>();
  if (!Array.isArray(m.units) || m.units.length === 0 || m.units.length > 64) {
    errors.push("manifest.units must be a non-empty array of up to 64 units");
  } else {
    let totalLessons = 0;
    for (let ui = 0; ui < m.units.length; ui++) {
      const u = m.units[ui];
      if (!isRecord(u)) {
        errors.push(`manifest.units[${ui}] must be an object`);
        continue;
      }
      if (typeof u.id !== "string" || !u.id.trim() || u.id.length > 80) {
        errors.push(`manifest.units[${ui}].id must be a non-empty string`);
      } else if (unitIds.has(u.id)) {
        errors.push(`duplicate unit id "${u.id}"`);
      } else {
        unitIds.add(u.id);
      }
      if (typeof u.number !== "number" || !Number.isInteger(u.number) || u.number < 0) {
        errors.push(`manifest.units[${ui}].number must be a non-negative integer`);
      }
      if (typeof u.title !== "string" || !u.title.trim() || u.title.length > 160) {
        errors.push(`manifest.units[${ui}].title is required (1-160 chars)`);
      }
      if (typeof u.summary !== "string" || u.summary.length > 2000) {
        errors.push(`manifest.units[${ui}].summary must be text (up to 2000 chars)`);
      }
      if (u.deckId !== undefined && (typeof u.deckId !== "string" || !u.deckId.trim())) {
        errors.push(`manifest.units[${ui}].deckId must be a non-empty string`);
      }
      if (!Array.isArray(u.lessons) || u.lessons.length === 0 || u.lessons.length > 128) {
        errors.push(`manifest.units[${ui}].lessons must be a non-empty array`);
        continue;
      }
      for (let li = 0; li < u.lessons.length; li++) {
        const l = u.lessons[li];
        totalLessons++;
        if (!isRecord(l)) {
          errors.push(`manifest.units[${ui}].lessons[${li}] must be an object`);
          continue;
        }
        if (typeof l.id !== "string" || !l.id.trim() || l.id.length > 80) {
          errors.push(`manifest.units[${ui}].lessons[${li}].id must be a non-empty string`);
        } else if (lessonIds.has(l.id)) {
          errors.push(`duplicate lesson id "${l.id}"`);
        } else {
          lessonIds.add(l.id);
        }
        if (typeof l.title !== "string" || !l.title.trim() || l.title.length > 160) {
          errors.push(`manifest.units[${ui}].lessons[${li}].title is required (1-160 chars)`);
        }
        if (l.minutes !== undefined && (typeof l.minutes !== "number" || !Number.isFinite(l.minutes) || l.minutes < 0)) {
          errors.push(`manifest.units[${ui}].lessons[${li}].minutes must be a non-negative number`);
        }
        if (isV3) {
          checkCourseV3LessonBlocks(l, `manifest.units[${ui}].lessons[${li}]`, courseId, errors);
        } else if (!Array.isArray(l.blocks) || l.blocks.length > 200) {
          errors.push(`manifest.units[${ui}].lessons[${li}].blocks must be an array (up to 200 blocks)`);
        } else {
          for (let bi = 0; bi < l.blocks.length; bi++) {
            const blk = l.blocks[bi];
            if (!isRecord(blk) || typeof blk.type !== "string" || !blk.type.trim()) {
              errors.push(`manifest.units[${ui}].lessons[${li}].blocks[${bi}] must be an object with a non-empty type`);
              break;
            }
          }
        }
      }
    }
    if (totalLessons > 256) errors.push(`${isV3 ? "course/3" : "course/2"} may contain at most 256 lessons`);
  }

  if (isV3) {
    const skillIds = checkCourseV3Skills(m.skills, unitIds, lessonIds, errors);
    checkCourseV3Diagnostic(m.diagnostic, skillIds, courseId, errors);
  }

  if (m.decks !== undefined) {
    if (!Array.isArray(m.decks) || m.decks.length > 64) {
      errors.push("manifest.decks must be an array of up to 64 bundled decks");
    } else {
      const deckIds = new Set<string>();
      for (let di = 0; di < m.decks.length; di++) {
        const d = m.decks[di];
        if (!isRecord(d)) {
          errors.push(`manifest.decks[${di}] must be an object`);
          continue;
        }
        if (typeof d.id !== "string" || !d.id.trim()) errors.push(`manifest.decks[${di}].id is required`);
        else if (deckIds.has(d.id)) errors.push(`duplicate bundled deck id "${d.id}"`);
        else deckIds.add(d.id);
        const validDeckName = isValidDeckName(d.deckName);
        if (!validDeckName) {
          errors.push(`manifest.decks[${di}].deckName must be a valid non-empty deck path (<= 500 chars, no NUL or empty "::" segments)`);
        }
        if (typeof d.title !== "string" || !d.title.trim()) errors.push(`manifest.decks[${di}].title is required`);
        if (typeof d.description !== "string") errors.push(`manifest.decks[${di}].description must be text`);
        if (!isRecord(d.pack) || d.pack.etude !== "pack/1" || !Array.isArray(d.pack.decks) || !Array.isArray(d.pack.items)) {
          errors.push(`manifest.decks[${di}].pack must be a pack/1 object with decks and items arrays`);
          continue;
        }
        const disallowedKeys = Object.keys(d.pack).filter((k) => !BUNDLED_PACK_ALLOWED_KEYS.has(k));
        if (disallowedKeys.length > 0) {
          errors.push(`manifest.decks[${di}].pack contains disallowed keys: ${disallowedKeys.join(", ")}`);
        }
        for (let pdi = 0; pdi < d.pack.decks.length; pdi++) {
          const dk = d.pack.decks[pdi];
          if (!isRecord(dk) || !isValidDeckName(dk.name)) {
            errors.push(`manifest.decks[${di}].pack.decks[${pdi}] must be an object with a valid non-empty name`);
            continue;
          }
          if (validDeckName && !isWithinDeckScope(dk.name, d.deckName as string)) {
            errors.push(`manifest.decks[${di}].pack.decks[${pdi}].name "${dk.name}" must stay within "${d.deckName}"`);
          }
        }
        for (let pii = 0; pii < d.pack.items.length; pii++) {
          const it = d.pack.items[pii];
          if (
            !isRecord(it) ||
            typeof it.id !== "string" ||
            !it.id.trim() ||
            typeof it.type !== "string" ||
            !it.type.trim() ||
            !isValidDeckName(it.deck) ||
            !isRecord(it.fields)
          ) {
            errors.push(`manifest.decks[${di}].pack.items[${pii}] must be an object with non-empty id, type, valid deck, and fields object`);
            continue;
          }
          if (validDeckName && !isWithinDeckScope(it.deck, d.deckName as string)) {
            errors.push(`manifest.decks[${di}].pack.items[${pii}].deck "${it.deck}" must stay within "${d.deckName}"`);
          }
        }
      }
    }
  }

  if (m.lessons !== undefined) checkLessonOutline(m.lessons, errors);

  if (html !== undefined && html !== "") {
    if (typeof html !== "string") errors.push("html must be a string when provided");
    else if (Buffer.byteLength(html, "utf8") > MAX_COURSE_BYTES) {
      errors.push(`course HTML exceeds max size (${MAX_COURSE_BYTES / 1024 / 1024} MiB)`);
    }
  }

  checkCourseMedia(media, errors);
}

/** Validates a course package shape, size, and metadata. Returns a list of errors (empty = valid). */
export function checkCourse(pkg: unknown): string[] {
  const errors: string[] = [];
  if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) return ["course package must be an object { manifest, html }"];
  const { manifest: m, html, media } = pkg as { manifest?: unknown; html?: unknown; media?: unknown };
  if (!isRecord(m)) return ["manifest must be an object"];
  if (m.etude !== "course/1" && m.etude !== "course/2" && m.etude !== "course/3") {
    errors.push('manifest.etude must be "course/1", "course/2", or "course/3"');
  }
  if (typeof m.id !== "string" || !COURSE_ID.test(m.id)) errors.push("manifest.id must be a lowercase slug (2-64 chars: a-z, 0-9, -)");
  if (typeof m.name !== "string" || !m.name.trim() || m.name.length > 120) errors.push("manifest.name is required (1-120 chars)");
  if (typeof m.version !== "string" || !m.version.trim() || m.version.length > 32) errors.push("manifest.version is required (1-32 chars)");
  if (m.subtitle !== undefined && (typeof m.subtitle !== "string" || m.subtitle.length > 160)) errors.push("manifest.subtitle must be text (up to 160 chars)");
  if (m.description !== undefined && (typeof m.description !== "string" || m.description.length > 2000)) errors.push("manifest.description must be text (up to 2000 chars)");
  if (m.author !== undefined && (typeof m.author !== "string" || m.author.length > 80)) errors.push("manifest.author must be text (up to 80 chars)");
  if (m.icon !== undefined && (typeof m.icon !== "string" || m.icon.length > 16)) errors.push("manifest.icon must be short text/emoji");
  if (m.language !== undefined && (typeof m.language !== "string" || m.language.length > 16)) errors.push("manifest.language must be short text");
  if (m.tags !== undefined && (!Array.isArray(m.tags) || m.tags.length > 12 || m.tags.some((t: unknown) => typeof t !== "string" || t.length > 32))) {
    errors.push("manifest.tags must be up to 12 short strings");
  }

  if (m.etude === "course/2" || m.etude === "course/3") {
    checkCourseV2(m, html, media, errors);
    return errors;
  }

  if (m.units !== undefined && (!Array.isArray(m.units) || m.units.length > 64 || m.units.some((u: unknown) => typeof u !== "string" || u.length > 120))) {
    errors.push("manifest.units must be up to 64 short strings");
  }
  if (m.lessons !== undefined) checkLessonOutline(m.lessons, errors);
  if (typeof html !== "string" || !html.trim()) {
    errors.push("html must be a non-empty HTML string");
  } else if (Buffer.byteLength(html, "utf8") > MAX_COURSE_BYTES) {
    errors.push(`course HTML exceeds max size (${MAX_COURSE_BYTES / 1024 / 1024} MiB)`);
  }
  return errors;
}

/** Extracts Course Kit metadata embedded in a built HTML file (`window.COURSE = {...};`), if present. */
export function extractEmbeddedCourseMeta(html: string): Partial<CourseManifest> {
  const out: Partial<CourseManifest> = {};
  const gen = /<meta\s+name=["']generator["']\s+content=["']([^"']+)["']/i.exec(html);
  if (gen) out.kit = gen[1].trim();
  const titleMatch = /<title>([^<]+)<\/title>/i.exec(html);
  if (titleMatch) out.name = titleMatch[1].trim();
  const descMatch = /<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i.exec(html);
  if (descMatch) out.description = descMatch[1].trim();

  // Look for Course Kit payload: `window.COURSE = { ... };\nwindow.COURSE_KIT_MINIMI`
  const marker = "window.COURSE = ";
  const start = html.indexOf(marker);
  if (start >= 0) {
    const jsonStart = start + marker.length;
    const endMarker = html.indexOf(";\nwindow.COURSE_KIT_MINIMI", jsonStart);
    const slice = endMarker > jsonStart ? html.slice(jsonStart, endMarker) : "";
    if (slice) {
      try {
        const parsed = JSON.parse(slice.replace(/<\\\/script/gi, "</script"));
        if (typeof parsed.id === "string" && COURSE_ID.test(slugify(parsed.id))) out.id = slugify(parsed.id);
        if (typeof parsed.title === "string" && parsed.title.trim()) out.name = parsed.title.replace(/<[^>]+>/g, "").trim();
        if (typeof parsed.subtitle === "string" && parsed.subtitle.trim()) out.subtitle = parsed.subtitle.trim();
        if (typeof parsed.summary === "string" && parsed.summary.trim()) out.description = parsed.summary.trim();
        if (typeof parsed.ui === "string" && parsed.ui.trim()) out.language = parsed.ui.trim();
        if (Array.isArray(parsed.units)) {
          const units: string[] = [];
          const lessons: CourseLessonOutline[] = [];
          for (const u of parsed.units) {
            const unitTitle = [u.label, u.title].filter(Boolean).join(" · ") || String(u.title ?? u.id ?? "");
            if (unitTitle) units.push(unitTitle);
            if (Array.isArray(u.lessons)) {
              for (const l of u.lessons) {
                if (typeof l?.id === "string" && typeof (l?.short || l?.title) === "string") {
                  lessons.push({
                    id: l.id,
                    title: String(l.short || l.title).replace(/<[^>]+>/g, "").trim(),
                    ...(unitTitle ? { unit: unitTitle } : {}),
                    ...(typeof l.minutes === "number" ? { minutes: l.minutes } : {}),
                  });
                }
              }
            }
          }
          if (units.length) out.units = units;
          if (lessons.length) out.lessons = lessons;
        }
      } catch {
        // Ignore unparseable script fragments; fall back to <title> and options.
      }
    }
  }
  return out;
}

/** Builds a valid CoursePackage from raw HTML plus optional overrides (used for plain HTML imports). */
export function packageFromHtml(
  html: string,
  opts: { id?: string; name?: string; subtitle?: string; description?: string; author?: string; version?: string; icon?: string; tags?: string[]; fallbackName?: string } = {},
): CoursePackage & { manifest: CourseManifest; html: string } {
  const detected = extractEmbeddedCourseMeta(html);
  const name = (opts.name?.trim() || detected.name || opts.fallbackName || "Untitled course").slice(0, 120);
  const rawId = opts.id?.trim() || detected.id || slugify(name) || "course";
  const id = COURSE_ID.test(rawId) ? rawId : slugify(rawId).padEnd(2, "0");
  const manifest: CourseManifest = {
    etude: "course/1",
    id,
    name,
    version: opts.version?.trim() || "1.0.0",
    author: opts.author?.trim() || "You",
    ...(opts.subtitle?.trim() || detected.subtitle ? { subtitle: opts.subtitle?.trim() || detected.subtitle } : {}),
    ...(opts.description?.trim() || detected.description ? { description: opts.description?.trim() || detected.description } : {}),
    ...(opts.icon?.trim() ? { icon: opts.icon.trim() } : {}),
    ...(detected.language ? { language: detected.language } : {}),
    ...(opts.tags?.length ? { tags: opts.tags } : {}),
    ...(detected.units?.length ? { units: detected.units } : {}),
    ...(detected.lessons?.length ? { lessons: detected.lessons } : {}),
    ...(detected.kit ? { kit: detected.kit } : {}),
  };
  return { manifest, html };
}

type CourseOverrides = {
  id?: string;
  name?: string;
  subtitle?: string;
  description?: string;
  author?: string;
  version?: string;
  icon?: string;
  tags?: string[];
};

function applyOverrides<T extends AnyCourseManifest>(manifest: T, overrides: CourseOverrides): T {
  const merged = {
    ...manifest,
    ...(overrides.id ? { id: overrides.id } : {}),
    ...(overrides.name ? { name: overrides.name } : {}),
    ...(overrides.subtitle ? { subtitle: overrides.subtitle } : {}),
    ...(overrides.description ? { description: overrides.description } : {}),
    ...(overrides.author ? { author: overrides.author } : {}),
    ...(overrides.version ? { version: overrides.version } : {}),
    ...(overrides.icon ? { icon: overrides.icon } : {}),
    ...(overrides.tags ? { tags: overrides.tags } : {}),
  } as T;
  if (isStructuredCourse(merged) && (!merged.lessons || merged.lessons.length === 0)) {
    merged.lessons = deriveCourseV2Lessons(merged);
  }
  return merged;
}

function insideDir(target: string, base: string): boolean {
  return target.startsWith(base.endsWith(sep) ? base : base + sep);
}

export function loadMediaFolder(courseRoot: string): CourseMediaAsset[] {
  const mediaDir = join(courseRoot, "media");
  try {
    lstatSync(mediaDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return [];
    throw new EtudeError(`course media folder is unreadable: ${(err as Error).message}`, 400);
  }

  let realRoot: string;
  let realMediaDir: string;
  try {
    realRoot = realpathSync(courseRoot);
    realMediaDir = realpathSync(mediaDir);
  } catch {
    throw new EtudeError("course media folder is unreadable or a broken symlink", 400);
  }

  if (!insideDir(realMediaDir, realRoot)) {
    throw new EtudeError("course media folder must stay inside the course folder", 400);
  }

  let dirStat;
  try {
    dirStat = statSync(realMediaDir);
  } catch {
    throw new EtudeError("course media folder is unreadable", 400);
  }
  if (!dirStat.isDirectory()) return [];

  const entries = readdirSync(realMediaDir).map(String).sort();
  const assets: CourseMediaAsset[] = [];
  let totalBytes = 0;

  for (const name of entries) {
    if (!isSafeCourseMediaName(name)) continue;
    const full = resolve(realMediaDir, name);
    if (!insideDir(full, realMediaDir)) continue;

    try {
      lstatSync(full);
    } catch {
      throw new EtudeError(`course media file "${name}" is unreadable`, 400);
    }

    let realFull: string;
    let st;
    try {
      realFull = realpathSync(full);
      st = statSync(realFull);
    } catch {
      throw new EtudeError(`course media file "${name}" is a broken or unreadable symlink`, 400);
    }

    if (!insideDir(realFull, realMediaDir)) {
      throw new EtudeError(`course media file "${name}" must stay inside the media folder`, 400);
    }
    if (!st.isFile()) continue;

    if (st.size > MAX_COURSE_MEDIA_ASSET_BYTES) {
      throw new EtudeError(`course media asset "${name}" exceeds max size (${MAX_COURSE_MEDIA_ASSET_BYTES / 1024 / 1024} MiB)`, 400);
    }
    if (totalBytes + st.size > MAX_COURSE_MEDIA_TOTAL_BYTES) {
      throw new EtudeError(`course media total exceeds max size (${MAX_COURSE_MEDIA_TOTAL_BYTES / 1024 / 1024} MiB)`, 400);
    }

    const raw = readFileSync(realFull);
    if (raw.byteLength > MAX_COURSE_MEDIA_ASSET_BYTES) {
      throw new EtudeError(`course media asset "${name}" exceeds max size (${MAX_COURSE_MEDIA_ASSET_BYTES / 1024 / 1024} MiB)`, 400);
    }
    if (totalBytes + raw.byteLength > MAX_COURSE_MEDIA_TOTAL_BYTES) {
      throw new EtudeError(`course media total exceeds max size (${MAX_COURSE_MEDIA_TOTAL_BYTES / 1024 / 1024} MiB)`, 400);
    }
    totalBytes += raw.byteLength;
    assets.push({ name, mime: courseMediaMime(name), data: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) });
  }
  return assets;
}

/**
 * Loads a course package from a local folder (course/2 `course.json` + optional `media/`, or course/1
 * `course.json` + `index.html`), a `.json` package / Market entry / raw `course/2` manifest file,
 * or a standalone `.html` file.
 */
export function loadCourseSource(source: string, overrides: CourseOverrides = {}): CoursePackage {
  const p = resolve(source);
  if (!existsSync(p)) throw new EtudeError(`no course folder or file at "${source}"`, 404);
  const st = statSync(p);
  if (st.isDirectory()) {
    const cfgPath = join(p, "course.json");
    let cfg: (CourseConfig & Partial<CourseStructuredManifest>) | null = null;
    if (existsSync(cfgPath)) {
      try {
        cfg = JSON.parse(readFileSync(cfgPath, "utf8"));
      } catch (e) {
        throw new EtudeError(`course.json is invalid JSON: ${(e as Error).message}`, 400);
      }
    }
    if (cfg && (cfg.etude === "course/2" || cfg.etude === "course/3")) {
      const manifest = applyOverrides(cfg as CourseStructuredManifest, overrides);
      const media = loadMediaFolder(p);
      return { manifest, html: "", ...(media.length ? { media } : {}) };
    }
    const htmlName = typeof cfg?.output === "string" ? cfg.output : "index.html";
    const root = resolve(p);
    const htmlPath = resolve(root, htmlName);
    if (!insideDir(htmlPath, root)) throw new EtudeError(`course.json output "${htmlName}" must stay inside the course folder`, 400);
    if (!existsSync(htmlPath)) throw new EtudeError(`no ${htmlName} in ${source} (build it first, e.g. with course-kit build)`, 400);
    try {
      if (!insideDir(realpathSync(htmlPath), realpathSync(root))) {
        throw new EtudeError(`course.json output "${htmlName}" must stay inside the course folder`, 400);
      }
    } catch (e) {
      if (e instanceof EtudeError) throw e;
    }
    const html = readFileSync(htmlPath, "utf8");
    return packageFromHtml(html, {
      id: overrides.id ?? cfg?.id,
      name: overrides.name ?? (typeof cfg?.title === "string" ? cfg.title.replace(/<[^>]+>/g, "") : undefined),
      subtitle: overrides.subtitle ?? cfg?.subtitle,
      description: overrides.description ?? cfg?.summary ?? cfg?.description,
      author: overrides.author ?? cfg?.author,
      version: overrides.version ?? cfg?.version,
      icon: overrides.icon ?? cfg?.icon,
      tags: overrides.tags ?? cfg?.tags,
      fallbackName: basename(p),
    });
  }
  const ext = extname(p).toLowerCase();
  const raw = readFileSync(p, "utf8");
  if (ext === ".html" || ext === ".htm") {
    return packageFromHtml(raw, { ...overrides, fallbackName: basename(p, ext) });
  }
  let parsed: (Partial<CoursePackage> & { etude?: unknown; etudeMarket?: unknown; kind?: unknown; content?: Partial<CoursePackage> }) | null;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw new EtudeError(`course file isn't valid JSON or HTML: ${(e as Error).message}`, 400);
  }
  const pkg = (parsed?.etudeMarket === 1 && parsed?.kind === "course" && parsed?.content ? parsed.content : parsed) as
    | (Partial<CoursePackage> & { etude?: unknown })
    | null;
  if (pkg && isRecord(pkg) && (pkg.etude === "course/2" || pkg.etude === "course/3")) {
    const manifest = applyOverrides(pkg as unknown as CourseStructuredManifest, overrides);
    const media = loadMediaFolder(dirname(p));
    return { manifest, html: "", ...(media.length ? { media } : {}) };
  }
  if (pkg?.manifest && isRecord(pkg.manifest)) {
    if (pkg.manifest.etude === "course/2" || pkg.manifest.etude === "course/3") {
      const manifest = applyOverrides(pkg.manifest as CourseStructuredManifest, overrides);
      return {
        manifest,
        html: typeof pkg.html === "string" ? pkg.html : "",
        ...(pkg.media !== undefined ? { media: pkg.media } : {}),
      };
    }
    if (typeof pkg.html === "string") {
      const merged = applyOverrides(pkg.manifest as CourseManifest, overrides);
      return { manifest: merged, html: pkg.html };
    }
  }
  throw new EtudeError("unrecognized course file format (expected .html, course/1, course/2, or course/3 JSON, or Market course entry)", 400);
}
