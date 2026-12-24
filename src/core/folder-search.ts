import fs from "node:fs";
import { sep } from "node:path";
import { databaseTasks } from "./agenda.ts";
import { EtudeError } from "./errors.ts";
import { statOrNull } from "./folder-io.ts";
import { distance, endsWithName, fold, HEAVY, HERE, key, MARKDOWN, MAX_NATIVE_BYTES, parentRel } from "./folder-paths.ts";
import { grep, MAX_MENTION_BYTES, mentioning, mentioningAsync, stream, walk } from "./folder-scan.ts";
import { type FileMove, type FoldersHost, followMoves, fsId, type LocalFolder, type LocalSummary, PAGE, PAGE_EXT } from "./folder-types.ts";

export function markedFiles(host: FoldersHost, which: "pinned" | "opened", limit = 50): LocalSummary[] {
  if (!HERE) return [];
  host.schema();
  const rows = host.db.all(`SELECT id FROM local_marks WHERE ${which} IS NOT NULL ORDER BY ${which} ${which === "opened" ? "DESC" : "ASC"} LIMIT ?`, Math.max(1, Math.min(200, limit)));
  const out: LocalSummary[] = [];
  for (const r of rows) {
    try {
      out.push(host.summary(String(r.id)));
    } catch {
      // Gone from disk, or its folder was closed: it comes back if the file does.
    }
  }
  return out;
}

export async function resolveLink(host: FoldersHost, fromId: string, target: string): Promise<string | null> {
  const { folder, rel } = host.at(fromId);
  let t = String(target ?? "").trim().split("|")[0].split("#")[0].trim();
  try {
    t = decodeURIComponent(t);
  } catch {}
  t = t.trim().replace(/\\/g, "/");
  if (!t) return fromId;
  if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return null;
  const here = parentRel(rel);
  const tries: string[] = [];
  const add = (p: string) => {
    const parts: string[] = [];
    for (const s of p.split("/")) {
      if (s === "" || s === ".") continue;
      if (s === "..") {
        if (!parts.length) return;
        parts.pop();
      } else parts.push(s);
    }
    const clean = parts.join("/");
    if (clean) tries.push(clean, `${clean}.md`, `${clean}${PAGE_EXT}`);
  };
  if (!t.startsWith("/")) add(here ? `${here}/${t}` : t);
  add(t.replace(/^\/+/, ""));
  const linked = host.linkedFile(folder);
  for (const p of tries) if (linked(p)) return fsId(folder.id, p);
  const want = key(t.replace(/^\/+/, ""));
  let best: string | null = null;
  let bestScore = Infinity;
  for (const f of await host.files(folder)) {
    // The path ends with the name asked for (or that name + .md), at a folder boundary. Only the tail is compared.
    const ext = f.charCodeAt(f.length - 3) === 46 ? 3 : f.charCodeAt(f.length - 6) === 46 ? 6 : 0;
    const hit = endsWithName(f, want) || (ext > 0 && f.length > ext && /\.(md|etude)$/i.test(f) && endsWithName(f.slice(0, -ext), want));
    if (!hit) continue;
    // Nearest first: the same folder, then the fewest steps away, then the shortest path.
    const score = (parentRel(f) === here ? 0 : 1000 + distance(here, parentRel(f)) * 10) + f.length / 1000;
    if (score < bestScore) (best = f), (bestScore = score);
  }
  return best ? fsId(folder.id, best) : null;
}

export function mediaMentions(host: FoldersHost, needles: string[], read: (text: string) => void): boolean {
  if (!HERE || !needles.length) return true;
  let complete = true;
  for (const folder of host.list()) {
    if (folder.elsewhere) continue;
    if (folder.missing) {
      complete = false;
      continue;
    }
    const found = mentioning(folder, needles);
    if (!found) {
      complete = false;
      continue;
    }
    for (const rel of found) {
      try {
        const full = host.listedPath(folder, rel);
        if (fs.statSync(full).size <= MAX_MENTION_BYTES) read(fs.readFileSync(full, "utf8"));
      } catch {}
    }
  }
  return complete;
}

export async function referringFiles(host: FoldersHost, needles: string[]): Promise<string[]> {
  const want = [...new Set(needles.filter((n) => n.length >= 8))];
  if (!HERE || !want.length) return [];
  const out: string[] = [];
  for (const folder of host.list().filter((f) => !f.missing)) {
    const trashTop = folder.trash.split("/")[0];
    const found: string[] = [];
    // ripgrep takes a few hundred patterns at once; a file that has several is still listed once.
    let listed = true;
    for (let i = 0; i < want.length && listed; i += 200) {
      const args = ["-l", "-F", "--no-ignore", "--no-messages", ...(folder.hidden ? ["--hidden", "-g", "!.git"] : []), ...HEAVY.flatMap((h) => ["-g", `!${h}`]), "-g", `!/${trashTop}`, "--iglob", `*${PAGE_EXT}`, ...want.slice(i, i + 200).flatMap((n) => ["-e", n]), "."];
      const r = await stream("rg", args, { cwd: folder.path, ms: 30_000, split: "\n" }, (line) => {
        const rel = line.trim().split(sep).join("/").replace(/^\.\//, "");
        if (rel) found.push(rel);
      });
      if (!r || r.cut) listed = false;
    }
    if (!listed) {
      found.length = 0;
      for (const rel of (await walk(folder)).files) {
        if (!PAGE.test(rel)) continue;
        try {
          const path = host.listedPath(folder, rel);
          if (fs.statSync(path).size > MAX_NATIVE_BYTES) continue;
          const text = fs.readFileSync(path, "utf8");
          if (want.some((n) => text.includes(n))) found.push(rel);
        } catch {}
      }
    }
    for (const rel of new Set(found)) out.push(fsId(folder.id, rel));
  }
  return out;
}

function refreshAgendaFiles(host: FoldersHost, folder: LocalFolder) {
  if (host.pendingAgendaRefresh.has(folder.id)) return;
  const gen = host.agendaGen.get(folder.id) ?? 0;
  host.pendingAgendaRefresh.add(folder.id);
  mentioningAsync(folder, ['"database"'], true)
    .then((found) => {
      if ((host.agendaGen.get(folder.id) ?? 0) !== gen) return;
      const prev = host.agendaFiles.get(folder.id);
      if (!prev) return;
      if (!found) {
        prev.at = Date.now();
        return;
      }
      const files = new Map<string, { mtime: number; items: ReturnType<typeof databaseTasks> }>();
      for (const rel of found) {
        const id = fsId(folder.id, rel);
        files.set(id, prev.files.get(id) ?? { mtime: -1, items: [] });
      }
      host.agendaFiles.set(folder.id, { at: Date.now(), files });
    })
    .catch(() => {})
    .finally(() => {
      host.pendingAgendaRefresh.delete(folder.id);
    });
}

export function localDatabaseTasks(host: FoldersHost): ReturnType<typeof databaseTasks> {
  if (!HERE || !host.db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='local_folders'")) return [];
  const ctx = host.makeCtx();
  const out: ReturnType<typeof databaseTasks> = [];
  for (const folder of ctx.all) {
    if (folder.elsewhere || folder.missing) continue;
    let cache = host.agendaFiles.get(folder.id);
    if (!cache) {
      const found = mentioning(folder, ['"database"'], true);
      const files = new Map<string, { mtime: number; items: ReturnType<typeof databaseTasks> }>();
      for (const rel of found ?? []) {
        const id = fsId(folder.id, rel);
        files.set(id, { mtime: -1, items: [] });
      }
      cache = { at: Date.now(), files };
      host.agendaFiles.set(folder.id, cache);
    } else if (Date.now() - cache.at >= 30_000) {
      refreshAgendaFiles(host, folder);
    }
    for (const [id, entry] of cache.files) {
      try {
        const st = statOrNull(host.at(id, false, ctx).full);
        if (!st || !st.isFile() || st.size > MAX_NATIVE_BYTES) continue;
        if (entry.mtime !== st.mtimeMs) {
          const n = host.get(id);
          entry.items = n.database ? databaseTasks({ id, title: n.local.pageTitle || n.title }, n.database) : [];
          entry.mtime = st.mtimeMs;
        }
        for (const item of entry.items) out.push({ ...item });
      } catch (error) {
        // A file may have moved or become unavailable since the directory was listed.
        if (!(error instanceof EtudeError)) throw error;
      }
    }
  }
  return out;
}

export function followDatabaseMove(host: FoldersHost, moves: readonly FileMove[]) {
  const needles = moves.map(([from]) => JSON.stringify(from).slice(1, -1));
  for (const folder of host.list()) {
    if (folder.elsewhere || folder.missing) continue;
    const found = new Set<string>();
    // A command line only holds so many patterns.
    for (let i = 0; i < needles.length; i += 200) for (const rel of mentioning(folder, needles.slice(i, i + 200), true) ?? []) found.add(rel);
    for (const rel of found) {
      const id = fsId(folder.id, rel);
      try {
        const n = host.get(id);
        const patch = followMoves(n, moves);
        if (patch) host.writePage(id, patch, { base: n.updated, relocating: true });
      } catch (error) {
        // A path may already have changed again or be unavailable. Never overwrite it.
        if (!(error instanceof EtudeError)) throw error;
      }
    }
  }
}

export async function localDatabases(host: FoldersHost): Promise<LocalSummary[]> {
  if (!HERE) return [];
  const ctx = host.makeCtx();
  const rows: LocalSummary[] = [];
  let count = 0;
  for (const folder of ctx.all) {
    if (folder.missing || folder.elsewhere) continue;
    for (const rel of await host.files(folder)) {
      if (!PAGE.test(rel)) continue;
      if (++count % 200 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      try {
        const { full } = host.at(fsId(folder.id, rel), false, ctx);
        const st = statOrNull(full);
        if (!st?.isFile()) continue;
        const row = host.row(folder, rel, st, rows.length);
        if (row.kind === "database") rows.push(row);
      } catch (error) {
        // A cached path can disappear or point outside the folder between enumeration and inspection.
        if (!(error instanceof EtudeError)) throw error;
      }
    }
  }
  return host.withMarks(rows, ctx);
}

export async function searchFiles(host: FoldersHost, q: string, limit = 20): Promise<(LocalSummary & { snippet: string })[]> {
  const query = String(q ?? "").trim();
  if (!HERE || !query) return [];
  const max = Math.max(1, Math.min(100, Math.floor(Number(limit) || 20)));
  const words = fold(query).split(/\s+/).filter(Boolean);
  const out: (LocalSummary & { snippet: string })[] = [];
  const seen = new Set<string>();
  const push = (folder: LocalFolder, rel: string, snippet: string) => {
    const id = fsId(folder.id, rel);
    if (seen.has(id) || out.length >= max) return;
    const st = statOrNull(host.listedPath(folder, rel));
    if (!st || st.isDirectory()) return;
    seen.add(id);
    out.push({ ...host.row(folder, rel, st, out.length), snippet });
  };
  const folders = host.list().filter((f) => !f.missing);
  for (const folder of folders) {
    const hits: { rel: string; score: number }[] = [];
    for (const rel of await host.files(folder)) {
      const name = key(rel.slice(rel.lastIndexOf("/") + 1));
      if (!name.includes(words[0]) || !words.every((w) => name.includes(w))) continue;
      hits.push({ rel, score: (name.startsWith(words[0]) ? 0 : 1) + (MARKDOWN.test(name) ? 0 : 0.5) + name.length / 200 + rel.length / 2000 });
    }
    hits.sort((a, b) => a.score - b.score);
    // A name match has no line to show: where the file is says enough.
    for (const h of hits.slice(0, max)) push(folder, h.rel, "");
  }
  if (out.length < max && query.length >= 2) {
    for (const folder of folders) for (const h of await grep(folder, query, (max - out.length) * 3)) push(folder, h.rel, h.line);
  }
  return host.withMarks(out);
}
