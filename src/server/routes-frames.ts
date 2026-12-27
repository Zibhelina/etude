// Sandboxed card/plugin/course frames, preview docs, runtime/vendor/type-asset/media serving, and SPA fallback.
// Mounted LAST so the SPA catch-all `*` route never shadows any API or asset route.
import type { Hono } from "hono";
import { realpathSync, statSync, type Stats } from "node:fs";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { createRequire } from "node:module";
import { EtudeError } from "../core/engine.ts";
import type { CardTypeDef } from "../core/model.ts";
import { mediaType } from "../core/media.ts";
import { ASSET_NAME, assetMime } from "../core/assets.ts";
import { pluginsFor } from "../core/plugins.ts";
import { coursesFor } from "../core/courses.ts";
import { runFrameHtml } from "../core/run-frame.ts";
import { cardFrame, courseCsp, courseFrame, deckHomeFrame, frameDocCsp, pluginControllerFrame, pluginCsp, pluginViewFrame } from "./frame.ts";
import { pyodideFile } from "./pyodide.ts";
import { body } from "./http.ts";
import { FRAME_HEADERS, MIME, publicBase, ROOT, sendFile, type RouteContext } from "./route-ctx.ts";

const require = createRequire(import.meta.url);

/** Third-party files the card runtime imports, served from node_modules so nothing is vendored. */
function vendorPath(name: string): string | null {
  const katexDist = dirname(require.resolve("katex/package.json")) + "/dist";
  if (name === "marked.js") return join(dirname(require.resolve("marked/package.json")), "lib", "marked.esm.js");
  if (name === "katex.js") return join(katexDist, "katex.mjs");
  if (name === "katex.css") return join(katexDist, "katex.min.css");
  if (name.startsWith("fonts/") && /^fonts\/[\w.-]+$/.test(name)) return join(katexDist, name);
  return null;
}

export function isEmbedRoute(reqUrl: string): boolean {
  try {
    if (new URL(reqUrl).pathname !== "/embed") return false;
    const m = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]+([^?#]*)/i.exec(reqUrl);
    return m?.[1] === "/embed";
  } catch {
    return false;
  }
}

function withAppCsp(res: Response, filePath: string, reqUrl: string, appCsp: string, embedAppCsp: string): Response {
  if (/\.html?$/i.test(filePath)) {
    if (isEmbedRoute(reqUrl)) {
      res.headers.set("Content-Security-Policy", embedAppCsp);
    } else {
      res.headers.set("Content-Security-Policy", appCsp);
      res.headers.set("X-Frame-Options", "DENY");
    }
  }
  return res;
}

/** Vite emits content-hashed static files under `assets/`; handle both POSIX `/` and Windows `\`. */
export function isImmutableAssetRel(rel: string, pathSep = sep): boolean {
  return rel.startsWith("assets/") || rel.startsWith(`assets${pathSep}`);
}

function statFile(full: string): Stats | null {
  try {
    const st = statSync(full);
    return st.isFile() ? st : null;
  } catch {
    return null;
  }
}

/** The real path of `full` when it's inside `root` with every symlink followed, else null. */
function realInside(root: string, full: string): string | null {
  try {
    const base = realpathSync(root);
    const real = realpathSync(full);
    return real.startsWith(base.endsWith(sep) ? base : base + sep) ? real : null;
  } catch {
    return null;
  }
}

/** Unsaved previews kept in memory: how many, and how much text in all (two bytes a character). */
const DOCS_MAX = 64;
const DOCS_MAX_BYTES = 64 * 1024 * 1024;

export function frameRoutes(app: Hono, ctx: RouteContext) {
  const { etude, opts, appCsp } = ctx;
  const embedAppCsp = ctx.embedAppCsp ?? appCsp.replace(/;\s*frame-ancestors\s+[^;]+/i, "");
  const plugins = pluginsFor(etude);
  const courses = coursesFor(etude);

  // --------------------------------------------- card frames and runtime
  const frameAssets = (id: string) => ({ type: id, files: etude.typeAssets(id) });
  // Runs code from a note's code blocks (src/core/run-frame.ts): sandboxed, no access to the app.
  app.get("/frame/run", (c) => c.body(runFrameHtml(publicBase(c, opts.allowHosts)), 200, FRAME_HEADERS));
  app.get("/frame/:type", (c) => {
    const def = etude.type(c.req.param("type"));
    const base = publicBase(c, opts.allowHosts);
    // `?v=` carries def.updated (which moves on template or asset edits); versioned URLs are immutable.
    const versioned = !!def.updated && c.req.query("v") === def.updated;
    return c.body(cardFrame(def as CardTypeDef, base, frameAssets(def.id)), 200, {
      ...FRAME_HEADERS,
      "Cache-Control": versioned ? "private, max-age=31536000, immutable" : "no-cache",
    });
  });
  app.get("/frame-home/:name", (c) => {
    let deckName: string;
    try {
      deckName = decodeURIComponent(new URL(c.req.url).pathname.split("/").at(-1)!);
    } catch {
      return c.text("invalid deck name encoding", 400);
    }
    const tpl = etude.deckHomeTemplate(deckName);
    if (!tpl) return c.text("this deck has no custom home", 404);
    const base = publicBase(c, opts.allowHosts);
    return c.body(deckHomeFrame(tpl.template, base, tpl.typeId ? frameAssets(tpl.typeId) : undefined), 200, FRAME_HEADERS);
  });
  app.get("/frame-plugin/:id/main", (c) => {
    const pkg = plugins.packageOf(c.req.param("id"));
    if (!pkg || !pkg.enabled) return c.text("plugin not enabled", 404);
    const mainJs = pkg.files[pkg.manifest.main];
    if (typeof mainJs !== "string") return c.text("plugin entry missing", 404);
    return c.body(pluginControllerFrame(pkg.manifest.id, mainJs, pkg.granted), 200, {
      ...FRAME_HEADERS,
      "Content-Security-Policy": `sandbox allow-scripts; ${pluginCsp(pkg.granted)}`,
    });
  });
  app.get("/frame-plugin/:id/view/:view", (c) => {
    const pkg = plugins.packageOf(c.req.param("id"));
    if (!pkg || !pkg.enabled) return c.text("plugin not enabled", 404);
    const viewId = c.req.param("view");
    const rel = pkg.manifest.views?.[viewId];
    if (!rel || typeof pkg.files[rel] !== "string") return c.text("plugin view not found", 404);
    return c.body(pluginViewFrame(pkg.manifest.id, viewId, pkg.files[rel], pkg.granted), 200, {
      ...FRAME_HEADERS,
      "Content-Security-Policy": `sandbox allow-scripts; ${pluginCsp(pkg.granted)}`,
    });
  });
  app.get("/frame-course/:id", (c) => {
    const id = c.req.param("id");
    const pkg = courses.packageOf(id);
    if (!pkg) return c.text("course not found", 404);
    courses.touchOpened(id);
    const origin = new URL(publicBase(c, opts.allowHosts)).origin;
    return c.body(courseFrame(pkg.manifest.id, pkg.html, origin), 200, {
      ...FRAME_HEADERS,
      "Content-Security-Policy": `sandbox allow-scripts allow-pointer-lock; ${courseCsp(origin)}`,
    });
  });

  // Unsaved previews (type editor, Market) as a served document: a srcdoc frame would inherit the
  // app page's Content-Security-Policy, which doesn't allow a card's inline scripts.
  const docs = new Map<string, string>();
  let docsBytes = 0;
  app.post("/api/frame-doc", async (c) => {
    const b = await body(c);
    if (typeof b.html !== "string" || b.html.length > 8 * 1024 * 1024) throw new EtudeError("html must be text under 8 MiB");
    const id = globalThis.crypto.randomUUID();
    docs.set(id, b.html);
    docsBytes += b.html.length * 2;
    while (docs.size > 1 && (docs.size > DOCS_MAX || docsBytes > DOCS_MAX_BYTES)) {
      const [oldest, html] = docs.entries().next().value!;
      docs.delete(oldest);
      docsBytes -= html.length * 2;
    }
    return c.json({ url: `/frame-doc/${id}` });
  });
  app.get("/frame-doc/:id", (c) => {
    const id = c.req.param("id");
    const html = docs.get(id);
    if (html !== undefined) {
      // The ones in use are the last to go.
      docs.delete(id);
      docs.set(id, html);
    }
    return html === undefined
      ? c.text("not found", 404)
      : c.body(html, 200, {
          ...FRAME_HEADERS,
          "Content-Security-Policy": frameDocCsp(publicBase(c, opts.allowHosts)),
        });
  });
  // The type editor previews unsaved code: it posts the definition and gets a frame back.
  app.post("/api/frame", async (c) => {
    const b = await body<{ def?: Partial<CardTypeDef> }>(c);
    const def = b?.def;
    if (
      !def ||
      typeof def !== "object" ||
      Array.isArray(def) ||
      !def.template ||
      typeof def.template !== "object" ||
      Array.isArray(def.template) ||
      typeof def.template.html !== "string" ||
      (def.template.css != null && typeof def.template.css !== "string") ||
      (def.template.js != null && typeof def.template.js !== "string") ||
      (def.id != null && typeof def.id !== "string")
    ) {
      throw new EtudeError("def must be a card type definition object with template.html", 400);
    }
    const base = publicBase(c, opts.allowHosts);
    // An unsaved edit of a stored type still reaches the stored assets.
    const id = typeof def.id === "string" ? def.id : "";
    return c.json({ html: cardFrame(def as CardTypeDef, base, frameAssets(id)) });
  });

  // ----------------------------------------- runtime, type assets, media
  // Python for code blocks. Pyodide's own files come with Etude; packages (numpy, matplotlib…) are fetched the
  // first time a block imports them, checked against Pyodide's list of hashes, and kept in $ETUDE_HOME.
  // pdf.js's fonts, character maps and decoders, for PDFs in Notes (the app loads pdf.js itself).
  app.get("/runtime/pdfjs/:dir/:file", (c) => {
    const dir = c.req.param("dir");
    const f = c.req.param("file");
    if (!["standard_fonts", "cmaps", "wasm"].includes(dir) || !/^[\w.-]+$/.test(f)) return c.text("not found", 404);
    let root: string;
    try {
      root = dirname(require.resolve("pdfjs-dist/package.json"));
    } catch {
      return c.text("not found", 404);
    }
    return sendFile(c, join(root, dir, f), { cache: "public, max-age=604800" });
  });
  app.get("/runtime/pyodide/:file", async (c) => {
    const f = await pyodideFile(c.req.param("file"), etude.home);
    if (!f) return c.text("not found", 404, { "Access-Control-Allow-Origin": "*" });
    return sendFile(c, f, { cors: true, cache: "public, max-age=604800" });
  });
  app.get("/runtime/vendor/*", (c) => {
    const name = c.req.path.slice("/runtime/vendor/".length);
    const p = vendorPath(name);
    return p ? sendFile(c, p, { cors: true, cache: "public, max-age=86400" }) : c.text("not found", 404);
  });
  // The editor kit is built with the web app (web/dist/kit) and loaded by card frames on demand.
  app.get("/runtime/kit/:file", (c) => {
    const f = c.req.param("file");
    if (!/^[\w.-]+\.js$/.test(f) || !opts.kitDir) return c.text("not found", 404);
    const file = realInside(opts.kitDir, join(opts.kitDir, f));
    if (!file) return c.text("not found", 404);
    return sendFile(c, file, { mime: MIME[".js"], cors: true, cache: f === "kit.js" ? "no-cache" : "public, max-age=31536000, immutable" });
  });
  app.get("/runtime/:file", (c) => {
    const f = c.req.param("file");
    if (!/^[\w.-]+$/.test(f)) return c.text("not found", 404);
    return sendFile(c, join(ROOT, "runtime", f), { cors: true, etag: true });
  });
  // A type's asset files. `?h=` is the content hash `etude.asset()` puts in the URL: when it matches,
  // the file can be cached for good, and a changed asset gets a new URL.
  app.get("/type-assets/:type/:name", (c) => {
    const name = c.req.param("name");
    const asset = ASSET_NAME.test(name) ? etude.typeAsset(c.req.param("type"), name) : undefined;
    const headers: Record<string, string> = {
      "Access-Control-Allow-Origin": "*",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Content-Type-Options": "nosniff",
    };
    if (!asset) return c.text("not found", 404, headers);
    headers["Content-Type"] = assetMime(name);
    headers["Cache-Control"] = c.req.query("h") === asset.hash ? "public, max-age=31536000, immutable" : "no-cache";
    headers["ETag"] = `"${asset.hash}"`;
    if (c.req.header("if-none-match") === headers.ETag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(asset.bytes), 200, headers);
  });
  app.get("/media/*", (c) => {
    const rel = normalize(c.req.path.slice("/media/".length));
    const full = resolve(etude.mediaDir, rel);
    if (!full.startsWith(resolve(etude.mediaDir) + sep)) return c.text("not found", 404);
    c.header("Content-Security-Policy", "default-src 'none'; sandbox");
    c.header("X-Content-Type-Options", "nosniff");
    // A file that isn't here may still be on its way from another device: never keep the miss.
    const file = realInside(etude.mediaDir, full);
    const st = file ? statFile(file) : null;
    if (!file || !st) return c.text("not found", 404, { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
    // Card frames have an opaque origin, and @font-face needs CORS even for same-origin paths.
    let mime = mediaType(full)?.mime;
    if (!mime && /^files[/\\][a-f0-9]{64}\.[a-z0-9]{1,10}$/.test(rel)) {
      mime = "application/octet-stream";
      c.header("Content-Disposition", "attachment");
    }
    return sendFile(c, file, { cors: true, mime: mime ?? MIME[extname(full)], cache: rel.startsWith(`files${sep}`) ? "public, max-age=31536000, immutable" : undefined, stat: st });
  });

  // ----------------------------------------------------------- web app
  if (opts.webDist) {
    const dist = opts.webDist;
    const resolvedDistPrefix = resolve(dist) + sep;
    app.get("*", (c) => {
      if (c.req.path === "/api" || c.req.path.startsWith("/api/")) {
        return c.json({ error: "not found" }, 404);
      }
      const rel = normalize(c.req.path).replace(/^[\\/]+/, "");
      const full = resolve(dist, rel);
      if (rel && full.startsWith(resolvedDistPrefix)) {
        const file = realInside(dist, full);
        const st = file ? statFile(file) : null;
        if (file && st) {
          return withAppCsp(
            sendFile(c, file, {
              mime: MIME[extname(full)],
              cors: /\.(woff2?|ttf|otf)$/i.test(full),
              cache: isImmutableAssetRel(rel) ? "public, max-age=31536000, immutable" : "no-cache",
              stat: st,
            }),
            full,
            c.req.url,
            appCsp,
            embedAppCsp,
          );
        }
      }
      return withAppCsp(sendFile(c, join(dist, "index.html")), "index.html", c.req.url, appCsp, embedAppCsp);
    });
  }
}
