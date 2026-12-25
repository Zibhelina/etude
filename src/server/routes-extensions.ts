// Plugins and courses: installing, permissions, storage and progress.
import type { Hono } from "hono";
import { EtudeError, type Etude } from "../core/engine.ts";
import { bundledPlugin, bundledPlugins, describePermission, pluginsFor, type PluginPackage } from "../core/plugins.ts";
import {
  ALLOWED_COURSE_MEDIA_MIMES,
  coursesFor,
  getCourseFsrsStatus,
  installCourseDeck,
  isSafeCourseMediaName,
  isStructuredCourse,
  listCourseDecks,
  packageFromHtml,
  reviewCourseMnemonic,
  type AnyCourseManifest,
  type CourseMediaAsset,
  type CourseMediaMap,
  type CoursePackage,
  type CourseStructuredManifest,
} from "../core/courses.ts";
import { installAllBundledCourses, installBundledCourse, listBundledCourses } from "../core/bundled-courses.ts";
import { isRecord } from "../shared/guards.ts";
import { body } from "./http.ts";

export function extensionRoutes(app: Hono, etude: Etude) {
  // ------------------------------------------------------------- plugins
  const plugins = pluginsFor(etude);
  app.get("/api/plugins", (c) => {
    const installed = plugins.list();
    const installedIds = new Set(installed.map((p) => p.id));
    const bundled = bundledPlugins().map((b) => ({
      id: b.manifest.id,
      manifest: b.manifest,
      hash: b.hash,
      installed: installedIds.has(b.manifest.id),
      permissionLabels: Object.fromEntries(b.manifest.permissions.map((p) => [p, describePermission(p)])),
    }));
    return c.json({
      plugins: installed.map((p) => ({
        ...p,
        permissionLabels: Object.fromEntries(p.manifest.permissions.map((perm) => [perm, describePermission(perm)])),
      })),
      bundled,
    });
  });
  app.post("/api/plugins/install-bundled", async (c) => {
    const b = await body(c);
    const id = String(b.id ?? "");
    const found = bundledPlugin(id);
    if (!found) throw new EtudeError(`unknown bundled plugin "${id}"`, 404);
    const grant = Array.isArray(b.grant) ? b.grant.map(String) : found.manifest.permissions;
    const res = plugins.install({ manifest: found.manifest, files: found.files }, { source: "bundled", expectedHash: found.hash, enable: b.enable !== false, grant });
    return c.json(res);
  });
  app.post("/api/plugins/install", async (c) => {
    const b = await body(c);
    const pkg = b.package as PluginPackage | undefined;
    if (!pkg || typeof pkg !== "object") throw new EtudeError("package is required", 400);
    const grant = Array.isArray(b.grant) ? b.grant.map(String) : undefined;
    const res = plugins.install(pkg, {
      source: b.source === "market" ? "market" : "local",
      expectedHash: typeof b.expectedHash === "string" ? b.expectedHash : undefined,
      enable: b.enable !== false,
      grant,
    });
    return c.json(res);
  });
  app.patch("/api/plugins/:id", async (c) => {
    const id = c.req.param("id");
    const b = await body(c);
    let out = plugins.get(id);
    if (!out) throw new EtudeError(`unknown plugin "${id}"`, 404);
    if (Array.isArray(b.granted)) out = plugins.setPermissions(id, b.granted.map(String));
    if (typeof b.enabled === "boolean") out = plugins.setEnabled(id, b.enabled);
    return c.json(out);
  });
  app.delete("/api/plugins/:id", (c) => c.json(plugins.uninstall(c.req.param("id"))));
  app.get("/api/plugins/:id/styles", (c) => c.json(plugins.manifestStyles(c.req.param("id"))));
  app.get("/api/plugins/:id/kv", (c) => c.json({ kv: plugins.kvGetAll(c.req.param("id")) }));
  app.get("/api/plugins/:id/kv/:key", (c) => c.json({ key: c.req.param("key"), value: plugins.kvGet(c.req.param("id"), c.req.param("key")) }));
  app.put("/api/plugins/:id/kv/:key", async (c) => {
    const b = await body(c);
    return c.json(plugins.kvSet(c.req.param("id"), c.req.param("key"), b.value));
  });
  app.get("/api/plugins/:id/events", (c) => {
    const kind = c.req.query("kind") || undefined;
    const after = c.req.query("after") ? Number(c.req.query("after")) : undefined;
    const limit = c.req.query("limit") ? Number(c.req.query("limit")) : undefined;
    return c.json({ events: plugins.listEvents(c.req.param("id"), { kind, after, limit }) });
  });
  app.post("/api/plugins/:id/events", async (c) => {
    const b = await body(c);
    return c.json(plugins.appendEvent(c.req.param("id"), String(b.kind ?? ""), b.payload));
  });

  // ------------------------------------------------------------- courses
  const courses = coursesFor(etude);
  app.get("/api/courses", (c) => {
    const installed = courses.list();
    const installedIds = new Set(installed.map((x) => x.id));
    return c.json({ courses: installed, bundled: listBundledCourses(installedIds) });
  });
  app.get("/api/courses/bundled", (c) => {
    const installedIds = new Set(courses.list().map((x) => x.id));
    return c.json({ bundled: listBundledCourses(installedIds) });
  });
  app.post("/api/courses/install-bundled", async (c) => {
    const b = await body(c);
    if (b.all === true) {
      const installed = await installAllBundledCourses(etude);
      return c.json({ installed });
    }
    if (typeof b.id === "string" && b.id.trim()) {
      const res = await installBundledCourse(etude, b.id.trim());
      return c.json({ installed: [res.course], status: res.status });
    }
    throw new EtudeError("expected { id } or { all: true }", 400);
  });
  app.post("/api/courses/import", async (c) => {
    const b = await body<
      Record<string, unknown> & {
        package?: Partial<CoursePackage>;
        content?: Partial<CoursePackage>;
        manifest?: AnyCourseManifest;
        media?: CourseMediaAsset[] | CourseMediaMap;
      }
    >(c);
    const asPackage = (obj: Partial<CoursePackage>): CoursePackage | null => {
      if (!obj || !isRecord(obj.manifest)) return null;
      if (obj.manifest.etude === "course/2" || obj.manifest.etude === "course/3") {
        return {
          manifest: obj.manifest as CourseStructuredManifest,
          html: typeof obj.html === "string" ? obj.html : "",
          ...(obj.media !== undefined ? { media: obj.media } : {}),
        };
      }
      if (typeof obj.html === "string") {
        return { manifest: obj.manifest as AnyCourseManifest, html: obj.html };
      }
      return null;
    };

    let pkg: CoursePackage | null = null;
    if (b.package && typeof b.package === "object") {
      pkg = asPackage(b.package);
    } else if (b.etudeMarket === 1 && b.kind === "course" && b.content && typeof b.content === "object") {
      pkg = asPackage(b.content);
    } else if (b.manifest && isRecord(b.manifest)) {
      pkg = asPackage({ manifest: b.manifest, html: typeof b.html === "string" ? b.html : undefined, media: b.media });
    } else if (b.etude === "course/2" || b.etude === "course/3") {
      const { media: bodyMedia, source: _source, ...manifestFields } = b;
      pkg = {
        manifest: manifestFields as unknown as CourseStructuredManifest,
        html: "",
        ...(bodyMedia !== undefined ? { media: bodyMedia } : {}),
      };
    } else if (typeof b.html === "string") {
      pkg = packageFromHtml(b.html, {
        id: typeof b.id === "string" ? b.id : undefined,
        name: typeof b.name === "string" ? b.name : undefined,
        subtitle: typeof b.subtitle === "string" ? b.subtitle : undefined,
        description: typeof b.description === "string" ? b.description : undefined,
        author: typeof b.author === "string" ? b.author : undefined,
        version: typeof b.version === "string" ? b.version : undefined,
        icon: typeof b.icon === "string" ? b.icon : undefined,
        fallbackName: typeof b.filename === "string" ? b.filename.replace(/\.html?$/i, "") : undefined,
      });
    }
    if (!pkg) {
      throw new EtudeError("expected a course/1 ({ manifest, html }), course/2 or course/3 ({ manifest, media? }), or { html } payload", 400);
    }
    const source = b.source === "market" ? "market" : b.source === "bundled" ? "bundled" : "local";
    return c.json(courses.install(pkg, { source }));
  });
  app.get("/api/courses/:id", (c) => {
    const id = c.req.param("id");
    const found = courses.get(id);
    if (!found) throw new EtudeError(`unknown course "${id}"`, 404);
    if (isStructuredCourse(found.manifest) && found.manifest.decks?.length) {
      return c.json({ ...found, decksStatus: listCourseDecks(etude, id) });
    }
    return c.json(found);
  });
  app.get("/api/courses/:id/decks", (c) => c.json({ decks: listCourseDecks(etude, c.req.param("id")) }));
  app.post("/api/courses/:id/decks/:deckId/install", (c) =>
    c.json(installCourseDeck(etude, c.req.param("id"), c.req.param("deckId"))),
  );
  app.post("/api/courses/:id/mnemonics/:mnemonicId/review", async (c) => {
    const b = await body(c);
    if (typeof b.rating !== "number" || !Number.isInteger(b.rating) || b.rating < 1 || b.rating > 4) {
      throw new EtudeError("rating must be 1 (again), 2 (hard), 3 (good), or 4 (easy)", 400);
    }
    if (b.durationMs !== undefined && (typeof b.durationMs !== "number" || !Number.isFinite(b.durationMs) || b.durationMs < 0)) {
      throw new EtudeError("durationMs must be a non-negative number", 400);
    }
    return c.json(
      reviewCourseMnemonic(
        etude,
        c.req.param("id"),
        c.req.param("mnemonicId"),
        b.rating as 1 | 2 | 3 | 4,
        b.durationMs,
      ),
    );
  });
  app.get("/api/courses/:id/fsrs-status", (c) => c.json(getCourseFsrsStatus(etude, c.req.param("id"))));
  app.get("/api/courses/:id/media/:name", (c) => {
    const id = c.req.param("id");
    const name = c.req.param("name");
    if (!isSafeCourseMediaName(name)) return c.text("invalid media name", 400);
    const asset = courses.getMedia(id, name);
    if (!asset) return c.text("media not found", 404);

    const data = asset.data;
    const size = data.byteLength;
    const contentType = ALLOWED_COURSE_MEDIA_MIMES.has(asset.mime.trim().toLowerCase())
      ? asset.mime
      : "application/octet-stream";
    const versioned = Boolean(c.req.query("v")?.trim());
    const baseHeaders: Record<string, string> = {
      "Content-Type": contentType,
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    };
    const headers: Record<string, string> = {
      ...baseHeaders,
      "Cache-Control": versioned ? "private, max-age=31536000, immutable" : "private, max-age=300",
    };
    const rangeErrorHeaders: Record<string, string> = {
      ...baseHeaders,
      "Cache-Control": "no-store",
      "Content-Range": `bytes */${size}`,
    };

    // Per RFC 9110 §14.1.2, ignore unsupported range units and multi-range headers (serve 200 full body).
    const rangeHeader = c.req.header("range")?.trim();
    if (rangeHeader && /^bytes=/i.test(rangeHeader) && !rangeHeader.includes(",")) {
      const m = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
      if (!m || (!m[1] && !m[2]) || size === 0) {
        return c.body(null, 416, rangeErrorHeaders);
      }
      let start: number;
      let end: number;
      if (!m[1]) {
        const suffix = Number(m[2]);
        if (!Number.isSafeInteger(suffix) || suffix <= 0) {
          return c.body(null, 416, rangeErrorHeaders);
        }
        start = Math.max(0, size - suffix);
        end = size - 1;
      } else {
        start = Number(m[1]);
        const rawEnd = m[2] ? Number(m[2]) : size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(rawEnd) || start < 0 || start >= size || rawEnd < start) {
          return c.body(null, 416, rangeErrorHeaders);
        }
        end = Math.min(rawEnd, size - 1);
      }
      const chunk = new Uint8Array(data.subarray(start, end + 1));
      return c.body(chunk, 206, {
        ...headers,
        "Content-Range": `bytes ${start}-${end}/${size}`,
        "Content-Length": String(chunk.byteLength),
      });
    }

    const full = new Uint8Array(data);
    return c.body(full, 200, { ...headers, "Content-Length": String(size) });
  });
  app.get("/api/courses/:id/export", (c) => {
    const pkg = courses.exportPackage(c.req.param("id"));
    if (!pkg) throw new EtudeError(`unknown course "${c.req.param("id")}"`, 404);
    return c.json(pkg);
  });
  app.delete("/api/courses/:id", (c) => c.json(courses.remove(c.req.param("id"))));
  app.get("/api/courses/:id/progress", (c) => c.json(courses.getProgress(c.req.param("id"))));
  app.put("/api/courses/:id/progress", async (c) => {
    const b = await body(c);
    return c.json(courses.saveProgress(c.req.param("id"), b));
  });
  app.delete("/api/courses/:id/progress", (c) => c.json(courses.resetProgress(c.req.param("id"))));
}
