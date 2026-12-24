// Update, live-reload build check, and Market catalog/install/publish routes.
import type { Hono } from "hono";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { Etude } from "../core/engine.ts";
import { pingFreeInstall } from "../core/account.ts";
import { applyUpdate, updateStatus } from "../core/update.ts";
import { DEFAULT_MARKET, buildSubmission, fetchPaidMedia, fetchComingSoon, fetchComingSoonAsset, fetchMarketMedia, fetchCover, fetchEntry, fetchIndex, findInstalled, ghStatus, installEntry, installState, installedEntries, manualPublishUrl, marketSettings, type SubmissionInput, publishFileAsync, summarize, entryPath, entryJson, forgetInstall, type MarketKind } from "../core/market.ts";
import { isMarketKind } from "../core/market-entry.ts";
import { body } from "./http.ts";
import type { AppOptions } from "./route-ctx.ts";

/** Catalog pictures and clips are data: opened on their own, they never run as a page of the app. */
const MEDIA_HEADERS = { "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" };

export function marketRoutes(app: Hono, etude: Etude, opts: AppOptions = {}) {
  // ------------------------------------------------------------- update
  // Which web app this server is handing out right now: the entry script index.html loads (its name carries a hash of
  // the build). An open window compares it with its own and reloads itself on a new build (web/src/lib/live-reload.ts).
  let built: { at: number; entry: string | null } = { at: 0, entry: null };
  app.get("/api/app-build", (c) => {
    if (!opts.webDist) return c.json({ entry: null }, 200, { "Cache-Control": "no-store" });
    const index = join(opts.webDist, "index.html");
    try {
      const at = statSync(index).mtimeMs;
      if (at !== built.at) built = { at, entry: /<script[^>]+src="([^"]*\/assets\/[^"]+\.js)"/.exec(readFileSync(index, "utf8"))?.[1] ?? null };
    } catch {
      built = { at: 0, entry: null };
    }
    return c.json({ entry: built.entry }, 200, { "Cache-Control": "no-store" });
  });
  // `?check=1` asks the remote (at most every 10 min unless `force=1`); without it, the last known state.
  app.get("/api/update", async (c) =>
    c.json({ ...(await updateStatus({ fetch: c.req.query("check") === "1", force: c.req.query("force") === "1" })), canRestart: !!opts.onRestart }),
  );
  app.post("/api/update", async (c) => {
    const out = await applyUpdate();
    const restarting = out.result === "updated" && !!opts.onRestart;
    // Answer first, then restart on the new code.
    if (restarting) setTimeout(() => opts.onRestart!(), 250);
    return c.json({ ...out, restarting });
  });

  // ------------------------------------------------------------- market
  app.get("/api/market", async (c) => {
    const cfg = marketSettings(etude);
    const refresh = c.req.query("refresh") === "1";
    const [index, soon] = await Promise.all([fetchIndex(cfg.url, { refresh }), fetchComingSoon(cfg.url, { refresh })]);
    const installed = installedEntries(etude);
    // Every entry, with the authors you hid: the lists leave theirs out, Yours and a direct link still reach them.
    return c.json({
      ...cfg,
      generated: index.generated,
      comingSoon: soon.entries,
      entries: index.entries.map((x) => {
        const installedState = installState(etude, x, installed);
        return { ...x, installed: installedState, installedIds: installedState ? (findInstalled(installed, x.kind, x.id)?.ids ?? []) : [] };
      }),
      selectedTheme: etude.currentTheme().id,
      hiddenAuthors: etude.hiddenAuthors().map((h) => h.author),
    });
  });
  app.get("/api/market/hidden-authors", (c) => c.json({ hiddenAuthors: etude.hiddenAuthors() }));
  app.post("/api/market/hide-author", async (c) => c.json(etude.hideAuthor((await body(c)).author)));
  app.post("/api/market/show-author", async (c) => c.json(etude.showAuthor((await body(c)).author)));
  app.get("/api/market/entry/:kind/:id", async (c) => {
    const kind = c.req.param("kind") as MarketKind;
    const file = await fetchEntry(marketSettings(etude).url, { kind, id: c.req.param("id"), path: entryPath(kind, c.req.param("id")) });
    return c.json(file);
  });
  app.get("/api/market/cover/:kind/:id", async (c) => {
    const url = marketSettings(etude).url;
    const index = await fetchIndex(url);
    const hit = index.entries.find((x) => x.kind === c.req.param("kind") && x.id === c.req.param("id"));
    if (!hit?.cover) return c.json({ error: "no cover" }, 404);
    // A redraw keeps its path. Only the public catalog's current versioned URL can skip revalidation.
    const revision = typeof index.generated === "string" && index.generated.length <= 64 ? index.generated : "";
    const versioned = url === DEFAULT_MARKET.url && revision && c.req.query("v") === revision;
    const { body, type } = await fetchCover(url, hit.cover, revision);
    const etag = `"${createHash("sha1").update(body).digest("hex")}"`;
    const headers = { "Cache-Control": versioned ? "private, max-age=300" : "no-cache", Vary: "Authorization", ETag: etag, ...MEDIA_HEADERS };
    if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(body), 200, { ...headers, "Content-Type": type });
  });
  app.get("/api/market/media/:kind/:id/:index", async (c) => {
    const url = marketSettings(etude).url;
    const hit = (await fetchIndex(url)).entries.find((x) => x.kind === c.req.param("kind") && x.id === c.req.param("id"));
    const slot = c.req.param("index");
    const path = /^\d+$/.test(slot) ? hit?.media?.[Number(slot)] : undefined;
    if (!path) return c.json({ error: "no media" }, 404);
    const { body, type } = await fetchMarketMedia(url, path);
    const etag = `"${createHash("sha1").update(body).digest("hex")}"`;
    const headers = { "Cache-Control": "public, max-age=3600", ETag: etag, ...MEDIA_HEADERS };
    if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(body), 200, { ...headers, "Content-Type": type });
  });
  // Coming soon: decks being made, listed in the catalog's coming-soon.json. Pictures only by slot, never by path.
  app.get("/api/market/coming-soon", async (c) => c.json(await fetchComingSoon(marketSettings(etude).url, { refresh: c.req.query("refresh") === "1" })));
  app.get("/api/market/coming-soon/:id/:slot{cover|[0-9]+}", async (c) => {
    const url = marketSettings(etude).url;
    const hit = (await fetchComingSoon(url)).entries.find((x) => x.id === c.req.param("id"));
    const slot = c.req.param("slot");
    const path = slot === "cover" ? hit?.cover : hit?.media[Number(slot)];
    if (!path) return c.json({ error: slot === "cover" ? "no cover" : "no media" }, 404);
    const { body, type } = await fetchComingSoonAsset(url, path);
    return c.body(new Uint8Array(body), 200, { "Content-Type": type, "Cache-Control": "max-age=600", ...MEDIA_HEADERS });
  });
  // A paid deck's gallery, from the public catalog's media/paid/<slug>/ (its pack stays on the sync server).
  app.get("/api/market/paid-media/:slug", async (c) => c.json({ media: await fetchPaidMedia(marketSettings(etude).url, c.req.param("slug")) }));
  app.get("/api/market/paid-media/:slug/:i{[0-9]+}", async (c) => {
    const url = marketSettings(etude).url;
    const path = (await fetchPaidMedia(url, c.req.param("slug")))[Number(c.req.param("i"))];
    if (!path) return c.json({ error: "no media" }, 404);
    const { body, type } = await fetchMarketMedia(url, path);
    const etag = `"${createHash("sha1").update(body).digest("hex")}"`;
    const headers = { "Cache-Control": "public, max-age=3600", ETag: etag, ...MEDIA_HEADERS };
    if (c.req.header("if-none-match") === etag) return c.body(null, 304, headers);
    return c.body(new Uint8Array(body), 200, { ...headers, "Content-Type": type });
  });
  app.post("/api/market/install", async (c) => {
    const b = await body<Record<string, unknown> & { kind?: MarketKind }>(c);
    const out = await installEntry(etude, String(b.id ?? ""), { kind: b.kind, dryRun: !!b.dryRun });
    if (b.use && out.entry.kind === "theme" && !b.dryRun) etude.selectTheme(out.ids[0]);
    // The anonymous download count: not awaited, and a server that's down never fails the install.
    void pingFreeInstall(etude, out, marketSettings(etude).url);
    return c.json(out);
  });
  app.post("/api/market/forget", async (c) => {
    const b = await body<{ id?: unknown; kind?: unknown }>(c);
    return c.json({ forgot: forgetInstall(etude, String(b.id ?? ""), isMarketKind(b.kind) ? b.kind : undefined) });
  });
  app.get("/api/market/publish/status", (c) => c.json({ ...ghStatus(), repo: marketSettings(etude).repo }));
  app.post("/api/market/publish", async (c) => {
    const b = await body<SubmissionInput & { dryRun?: unknown; full?: unknown }>(c);
    const repo = marketSettings(etude).repo;
    const gh = b.dryRun ? null : ghStatus();
    const file = buildSubmission(etude, { ...b, author: b.author || (gh?.ok ? gh.login : undefined) });
    const preview = { path: entryPath(file.kind, file.id), bytes: Buffer.byteLength(entryJson(file)), entry: { ...file, content: undefined }, summary: summarize(file), manualUrl: manualPublishUrl(repo, file), repo };
    if (b.dryRun) return c.json({ dryRun: true, ...preview, ...(b.full ? { file } : {}) });
    if (!gh?.ok) return c.json({ error: gh?.reason ?? "gh isn't available", ...preview }, 424);
    return c.json({ ...(await publishFileAsync(file, { repo })), ...preview });
  });
}
