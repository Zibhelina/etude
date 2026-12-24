import fs from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { join, resolve, sep } from "node:path";
import { isDir } from "./folder-io.ts";
import { HEAVY, HERE, MARKDOWN } from "./folder-paths.ts";
import { type LocalFolder, PAGE } from "./folder-types.ts";

/**
 * Runs a program and hands its output over piece by piece (split on `split`), so a long list never sits in memory
 * whole. `each` returns false to stop early. Resolves null when the program isn't there.
 */
export function stream(cmd: string, args: string[], opts: { cwd: string; ms: number; split: string }, each: (piece: string) => boolean | void): Promise<{ cut: boolean; code: number | null } | null> {
  return new Promise((done) => {
    // ETUDE_RG=off: as on a computer without ripgrep.
    if (process.env.ETUDE_RG === "off") return done(null);
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(cmd, args, { cwd: opts.cwd, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return done(null);
    }
    let rest = "";
    let cut = false;
    let over = false;
    const stop = () => {
      cut = true;
      child.kill();
    };
    const timer = setTimeout(stop, opts.ms);
    timer.unref?.();
    child.stdout!.setEncoding("utf8");
    child.stdout!.on("data", (d: string) => {
      if (cut) return;
      const parts = (rest + d).split(opts.split);
      rest = parts.pop() ?? "";
      for (const p of parts) if (p && each(p) === false) return stop();
    });
    const end = (ok: boolean, code: number | null = null) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (ok && !cut && rest) each(rest);
      done(ok ? { cut, code } : null);
    };
    child.on("error", () => end(false));
    child.on("close", (code) => end(true, code));
  });
}

const MAX_LISTED = 600_000;

/** Kinds of file whose text can show the collection's media: pages, Markdown and web files. */
const MENTIONING = /\.(etude|md|markdown|html?)$/i;

export const MAX_MENTION_BYTES = 32 * 1024 * 1024;

/**
 * The files of a folder (pages, Markdown, web files) with one of `needles` in them, the trash included, or null when
 * they couldn't all be read (ripgrep and the walk both gave up). Synchronous: `media prune` asks while it decides.
 */
export function mentioning(folder: LocalFolder, needles: string[], nativeOnly = false): string[] | null {
  const timeout = nativeOnly ? 2000 : 60_000;
  const root = resolve(folder.path);
  const trash = folder.trash.split("/")[0];
  const paths = ["."];
  // ripgrep skips dot-names unless asked, so a hidden trash is named on its own.
  if (!nativeOnly && !folder.hidden && trash.startsWith(".") && isDir(join(root, trash))) paths.push(trash);
  const r = spawnSync("rg", ["-l", "-F", "--no-ignore", "--no-messages", ...(folder.hidden ? ["--hidden", "-g", "!.git"] : []), ...HEAVY.flatMap((h) => ["-g", `!${h}`]),
    ...(nativeOnly ? ["--iglob", "*.etude", "-g", `!/${trash}`] : ["--iglob", "*.{etude,md,markdown,html,htm}"]), ...needles.flatMap((n) => ["-e", n]), "--", ...paths], { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout });
  // 0: found some; 1: found none; 2: some files couldn't be read (they can't be read here either).
  if (!r.error && r.signal === null && (r.status === 0 || r.status === 1 || (r.status === 2 && r.stdout))) {
    const out = new Set<string>();
    for (const line of r.stdout.split("\n")) {
      const rel = line.trim().split(sep).join("/").replace(/^\.\//, "");
      if (rel) out.add(rel);
    }
    return [...out];
  }
  if (r.error && (r.error as NodeJS.ErrnoException).code !== "ENOENT") return null;
  // No ripgrep: walk it, the same way the tree shows it, plus the trash.
  const out: string[] = [];
  const todo = [""];
  const started = Date.now();
  while (todo.length) {
    if (Date.now() - started > timeout) return null;
    const rel = todo.pop()!;
    let ents: fs.Dirent[];
    try {
      ents = fs.readdirSync(rel ? join(root, ...rel.split("/")) : root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of ents) {
      const name = String(d.name);
      if ((nativeOnly && !rel && name === trash) || name === ".git" || HEAVY.includes(name) || (!folder.hidden && name.startsWith(".") && !(!rel && name === trash))) continue;
      const p = rel ? `${rel}/${name}` : name;
      if (d.isDirectory()) todo.push(p);
      else if (d.isFile() && (nativeOnly ? PAGE : MENTIONING).test(name)) {
        try {
          const full = join(root, ...p.split("/"));
          if (fs.statSync(full).size <= MAX_MENTION_BYTES) {
            const text = fs.readFileSync(full, "utf8");
            if (needles.some((n) => text.includes(n))) out.push(p);
          }
        } catch {}
      }
    }
  }
  return out;
}

/** Async counterpart to `mentioning()`, used for stale-while-revalidate refreshes without blocking the event loop. */
export async function mentioningAsync(folder: LocalFolder, needles: string[], nativeOnly = false): Promise<string[] | null> {
  if (!HERE) return null;
  const timeout = nativeOnly ? 2000 : 60_000;
  const root = resolve(folder.path);
  const trash = folder.trash.split("/")[0];
  const paths = ["."];
  if (!nativeOnly && !folder.hidden && trash.startsWith(".") && isDir(join(root, trash))) paths.push(trash);
  const args = [
    "-l",
    "-F",
    "--no-ignore",
    "--no-messages",
    ...(folder.hidden ? ["--hidden", "-g", "!.git"] : []),
    ...HEAVY.flatMap((h) => ["-g", `!${h}`]),
    ...(nativeOnly ? ["--iglob", "*.etude", "-g", `!/${trash}`] : ["--iglob", "*.{etude,md,markdown,html,htm}"]),
    ...needles.flatMap((n) => ["-e", n]),
    "--",
    ...paths,
  ];
  const found = new Set<string>();
  const r = await stream("rg", args, { cwd: root, ms: timeout, split: "\n" }, (line) => {
    const rel = line.trim().split(sep).join("/").replace(/^\.\//, "");
    if (rel) found.add(rel);
  });
  if (r) {
    if (r.cut) return null;
    if (r.code === 0 || r.code === 1 || (r.code === 2 && found.size > 0)) return [...found];
    return null;
  }
  const fsp = fs.promises;
  if (!fsp) return null;
  const out: string[] = [];
  const todo = [""];
  const started = Date.now();
  while (todo.length) {
    if (Date.now() - started > timeout) return null;
    const rel = todo.pop()!;
    let ents: fs.Dirent[];
    try {
      ents = await fsp.readdir(rel ? join(root, ...rel.split("/")) : root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of ents) {
      const name = String(d.name);
      if ((nativeOnly && !rel && name === trash) || name === ".git" || HEAVY.includes(name) || (!folder.hidden && name.startsWith(".") && !(!rel && name === trash))) continue;
      const p = rel ? `${rel}/${name}` : name;
      if (d.isDirectory()) todo.push(p);
      else if (d.isFile() && (nativeOnly ? PAGE : MENTIONING).test(name)) {
        try {
          const full = join(root, ...p.split("/"));
          if ((await fsp.stat(full)).size <= MAX_MENTION_BYTES) {
            const text = await fsp.readFile(full, "utf8");
            if (needles.some((n) => text.includes(n))) out.push(p);
          }
        } catch {}
      }
    }
  }
  return out;
}

export async function listFiles(folder: LocalFolder): Promise<{ files: string[]; partial: boolean }> {
  const trashTop = folder.trash.split("/")[0];
  const args = ["--files", "--no-ignore", "--no-messages", "--null", ...(folder.hidden ? ["--hidden", "-g", "!.git"] : []), ...HEAVY.flatMap((h) => ["-g", `!${h}`]), "-g", `!/${trashTop}`];
  const files: string[] = [];
  const r = await stream("rg", args, { cwd: folder.path, ms: 20_000, split: "\0" }, (f) => {
    files.push((sep === "\\" ? f.split(sep).join("/") : f).replace(/^\.\//, ""));
    return files.length < MAX_LISTED;
  });
  // ripgrep answered (an empty answer only counts for an empty folder): use it.
  if (r && (files.length || !fs.readdirSync(folder.path).length)) return { files, partial: r.cut };
  return walk(folder);
}

/** Without ripgrep: every file, folder by folder, giving the server a breath between batches. */
export async function walk(folder: LocalFolder): Promise<{ files: string[]; partial: boolean }> {
  const root = resolve(folder.path);
  const files: string[] = [];
  const todo = [""];
  const trashTop = folder.trash.split("/")[0];
  let n = 0;
  while (todo.length) {
    const rel = todo.pop()!;
    let ents: fs.Dirent[];
    try {
      ents = fs.readdirSync(rel ? join(root, ...rel.split("/")) : root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of ents) {
      const name = String(d.name);
      if ((!folder.hidden && name.startsWith(".")) || name === ".git" || HEAVY.includes(name) || (!rel && name === trashTop)) continue;
      const p = rel ? `${rel}/${name}` : name;
      if (d.isDirectory()) todo.push(p);
      else if (d.isFile()) files.push(p);
      if (files.length >= MAX_LISTED) return { files, partial: true };
    }
    if (++n % 200 === 0) await new Promise((r) => setTimeout(r, 0));
  }
  return { files, partial: false };
}

/** The line a search matched, as it reads: in a page's file the words sit in JSON (`"text": "…"`), shown without it. */
function snippetOf(rel: string, line: string): string {
  let t = line.trim();
  if (PAGE.test(rel)) {
    const m = /^"text":\s*("(?:[^"\\]|\\.)*")/.exec(t);
    if (m) {
      try {
        t = String(JSON.parse(m[1]));
      } catch {}
    }
  }
  return t.slice(0, 240);
}

/** Markdown and text files with the words in them, one line each. ripgrep when it's there; else the Markdown files are read, for a moment at most. */
export async function grep(folder: LocalFolder, query: string, limit: number): Promise<{ rel: string; line: string }[]> {
  const trashTop = folder.trash.split("/")[0];
  const args = ["--json", "-i", "-F", "--max-count", "1", "--max-columns", "400", "--max-filesize", "2M", "--no-ignore", "--no-messages", ...(folder.hidden ? ["--hidden", "-g", "!.git"] : []), ...HEAVY.flatMap((h) => ["-g", `!${h}`]), "-g", `!/${trashTop}`, "-g", "*.{md,markdown,txt,org,tex,rst,etude}", "-e", query, "."];
  const out: { rel: string; line: string }[] = [];
  const r = await stream("rg", args, { cwd: folder.path, ms: 4000, split: "\n" }, (row) => {
    if (!row.startsWith('{"type":"match"')) return;
    try {
      const m = JSON.parse(row).data;
      const rel = String(m.path?.text ?? "").split(sep).join("/").replace(/^\.\//, "");
      if (rel) out.push({ rel, line: snippetOf(rel, String(m.lines?.text ?? "")) });
    } catch {}
    return out.length < limit;
  });
  if (r) return out;
  const { files } = await walk(folder);
  const needle = query.toLowerCase();
  const until = Date.now() + 1500;
  for (const rel of files) {
    if (out.length >= limit || Date.now() > until) break;
    if (!MARKDOWN.test(rel) && !PAGE.test(rel)) continue;
    try {
      const full = resolve(folder.path, ...rel.split("/"));
      if (fs.statSync(full).size > 2 * 1024 * 1024) continue;
      const text = fs.readFileSync(full, "utf8");
      const at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      const from = text.lastIndexOf("\n", at) + 1;
      const to = text.indexOf("\n", at);
      out.push({ rel, line: snippetOf(rel, text.slice(from, to < 0 ? undefined : to)) });
    } catch {}
  }
  return out;
}
