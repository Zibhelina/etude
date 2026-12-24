// Plugins and courses: installing, permissions, storage and progress.
import type { Hono } from "hono";
import { EtudeError, type Etude } from "../core/engine.ts";
import { bundledPlugin, bundledPlugins, describePermission, pluginsFor, type PluginPackage } from "../core/plugins.ts";
import { coursesFor, packageFromHtml, type CoursePackage } from "../core/courses.ts";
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
  app.get("/api/courses", (c) => c.json({ courses: courses.list() }));
  app.get("/api/courses/:id", (c) => {
    const found = courses.get(c.req.param("id"));
    if (!found) throw new EtudeError(`unknown course "${c.req.param("id")}"`, 404);
    return c.json(found);
  });
  app.post("/api/courses/import", async (c) => {
    const b = await body<Record<string, unknown> & { package?: Partial<CoursePackage>; content?: Partial<CoursePackage>; manifest?: CoursePackage["manifest"] }>(c);
    let pkg: CoursePackage;
    if (b.package && typeof b.package === "object" && b.package.manifest && typeof b.package.html === "string") {
      pkg = b.package as CoursePackage;
    } else if (b.etudeMarket === 1 && b.kind === "course" && b.content?.manifest && typeof b.content?.html === "string") {
      pkg = b.content as CoursePackage;
    } else if (b.manifest && typeof b.html === "string") {
      pkg = { manifest: b.manifest, html: b.html };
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
    } else {
      throw new EtudeError("expected a course/1 package ({ manifest, html }) or { html }", 400);
    }
    return c.json(courses.install(pkg, { source: b.source === "market" ? "market" : "local" }));
  });
  app.get("/api/courses/:id/export", (c) => {
    const pkg = courses.packageOf(c.req.param("id"));
    if (!pkg) throw new EtudeError(`unknown course "${c.req.param("id")}"`, 404);
    return c.json({ manifest: pkg.manifest, html: pkg.html });
  });
  app.delete("/api/courses/:id", (c) => c.json(courses.remove(c.req.param("id"))));
  app.get("/api/courses/:id/progress", (c) => c.json(courses.getProgress(c.req.param("id"))));
  app.put("/api/courses/:id/progress", async (c) => {
    const b = await body(c);
    return c.json(courses.saveProgress(c.req.param("id"), b));
  });
  app.delete("/api/courses/:id/progress", (c) => c.json(courses.resetProgress(c.req.param("id"))));
}
