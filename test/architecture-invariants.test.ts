// Permanent architectural guardrails: acyclic runtime imports, strict layer direction,
// explicit-any ratchets, heavy-library boot isolation, and monolith LOC ratchets.
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rel = (p: string) => relative(ROOT, p).replaceAll("\\", "/");

// Ratchet ceilings: numbers may only move downward as future cleanups land.
const ANY_CEILING_BY_DIR: Record<string, number> = {
  "src/shared": 0,
  "src/i18n": 0,
  "src/cli": 0,
  "src/server": 0,
  "src/browser": 0,
  "desktop": 0,
  "scripts": 0,
  "web/src/components": 0,
  "web/src/pages": 0,
  "web/src/lib": 1,
  "src/core": 2,
  "web/src/editor": 21,
};

const ZERO_ANY_GLOBS = [
  "src/core/{engine-*,queue-source,review-replay}.ts",
  "src/shared/**/*.ts",
  "src/i18n/**/*.ts",
  "src/cli/**/*.ts",
  "src/server/**/*.ts",
  "src/browser/**/*.ts",
  "desktop/*.ts",
  "scripts/*.ts",
];

// Any TS/TSX file not listed here is capped at NEW_FILE_MAX_LOC.
const NEW_FILE_MAX_LOC = 800;
const GRANDFATHERED_MAX_LOC: Record<string, number> = {
  "web/src/pages/agent-graph.tsx": 3707,
  "web/src/lib/composer-spellcheck.ts": 1786,
  "web/src/lib/spell-engine.ts": 1749,
  "src/server/routes-agent-hub.ts": 1633,
  "web/src/components/deck-options.tsx": 1423,
  "web/src/components/study-shell.tsx": 1419,
  "web/src/components/phone-drawer.tsx": 1404,
  "web/src/editor/note-embed.tsx": 1397,
  "src/core/database-query.ts": 1390,
  "src/core/widget-spec-schema.ts": 1339,
  "web/src/editor/database/index.tsx": 1331,
  "web/src/editor/note-editor.tsx": 1271,
  "src/core/notes.ts": 1251,
  "web/src/editor/note-image.tsx": 1228,
  "src/core/engine.ts": 1226,
  "web/src/pages/study.tsx": 1217,
  "src/core/share/client.ts": 1229,
  "web/src/components/deck-finder-panel.tsx": 1184,
  "web/src/components/market-paid.tsx": 1163,
  "web/src/components/agent-controls.tsx": 1152,
  "web/src/editor/kanban-board.tsx": 1144,
  "web/src/editor/database/row-peek.tsx": 1139,
  "web/src/components/agent/message-list.tsx": 1156,
  "src/core/chatgpt.ts": 1126,
  "web/src/components/agent-panel.tsx": 1112,
  "src/core/database-structure.ts": 1094,
  "web/src/components/type-editor/editor.tsx": 1057,
  "web/src/components/agent/composer-editor.tsx": 1040,
  "web/src/editor/database/dates.tsx": 1019,
  "web/src/pages/calendar/calendar-utils.ts": 1017,
  "web/src/components/chat-sidebar.tsx": 1014,
  "src/core/market.ts": 999,
  "src/core/sync/folder-files.ts": 998,
  "web/src/components/settings-sync.tsx": 987,
  "web/src/editor/image-resize-math.ts": 950,
  "web/src/components/settings-account.tsx": 946,
  "web/src/components/note-start.tsx": 940,
  "web/src/components/note-graph.tsx": 933,
  "web/src/editor/note-handle.ts": 921,
  "web/src/components/settings-ai.tsx": 916,
  "web/src/components/item-editor.tsx": 906,
  "src/core/telemetry.ts": 899,
  "web/src/editor/database/feed-view.tsx": 885,
  "web/src/components/plugin-host.tsx": 882,
  "web/src/pages/calendar/event-dialog.tsx": 880,
  "src/core/database-store.ts": 879,
  "web/src/pages/notes.tsx": 874,
  "web/src/components/voice-dictation-dialog.tsx": 871,
  "src/core/anki/convert.ts": 860,
  "web/src/pages/notes/note-pane.tsx": 854,
  "src/core/calendar-ics.ts": 844,
  "src/core/sync/client.ts": 821,
  "web/src/components/card-frame.tsx": 807,
};

const HEAVY_LIBS = [
  "@excalidraw/",
  "pdfjs-dist",
  "@codemirror/",
  "@uiw/react-codemirror",
  "@replit/codemirror-vim",
  "@tiptap/",
  "@xterm/",
  "manim",
  "shiki",
];

// Ratchet ceilings for lint/TS suppressions in production & scripts code (may only move downward).
const GRANDFATHERED_SUPPRESSIONS: Record<string, number> = {
  "src/browser/app-main.ts": 1,
  "src/core/agent-llm.ts": 1,
  "web/src/components/accent-wheel.tsx": 1,
  "web/src/components/agent-rich.tsx": 1,
  "web/src/components/agent/composer-editor.tsx": 1,
  "web/src/components/agent/composer.tsx": 1,
  "web/src/components/agent/use-turn-stream.ts": 1,
  "web/src/components/appearance/theme-editor.tsx": 1,
  "web/src/components/appearance/typing.tsx": 1,
  "web/src/components/chat-sidebar.tsx": 3,
  "web/src/components/live-editor.tsx": 1,
  "web/src/components/note-graph.tsx": 2,
  "web/src/components/phone-market/gallery.tsx": 1,
  "web/src/components/place-picker.tsx": 1,
  "web/src/components/settings-ui.tsx": 1,
  "web/src/editor/canvas-board.tsx": 1,
  "web/src/editor/note-embed.tsx": 1,
  "web/src/editor/note-portal.tsx": 1,
  "web/src/lib/lazy-pages.ts": 1,
  "web/src/pages/calendar/time-grid.tsx": 1,
  "web/src/pages/notes/file-view.tsx": 1,
  "web/src/pages/notes/note-tabs.tsx": 1,
  "web/src/pages/notes/page-view.tsx": 1,
  "web/src/pages/notes/use-notebook-tree.ts": 1,
  "web/src/pages/notes/use-notebook-view.ts": 1,
  "web/src/pages/notes/web-view.tsx": 1,
  "web/src/pages/settings.tsx": 2,
};

const MAX_THICK_LEFT_ACCENT_BARS = 0;

function resolveLocal(fromAbs: string, spec: string): string | null {
  const clean = spec.split("?")[0];
  let base: string;
  if (clean.startsWith("@/")) base = join(ROOT, "web/src", clean.slice(2));
  else if (clean.startsWith(".")) base = resolve(dirname(fromAbs), clean);
  else return null;
  for (const c of [base, base + ".ts", base + ".tsx", base + ".js", join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(c) && statSync(c).isFile()) return rel(c);
  }
  return null;
}

function parseEdges(files: string[]) {
  const runtime = new Map<string, Set<string>>();
  const allStatic = new Map<string, Set<string>>();
  const externalStatic = new Map<string, Set<string>>();
  const programs = new Map<string, ReturnType<typeof parseSync>["program"]>();
  const comments = new Map<string, ReturnType<typeof parseSync>["comments"]>();
  for (const r of files) {
    const abs = join(ROOT, r);
    const parsed = parseSync(abs, readFileSync(abs, "utf8"));
    assert.deepEqual(parsed.errors, [], `parse error in ${r}`);
    programs.set(r, parsed.program);
    comments.set(r, parsed.comments);
    const rt = new Set<string>();
    const st = new Set<string>();
    const ext = new Set<string>();
    for (const node of parsed.program.body) {
      if (node.type !== "ImportDeclaration" && node.type !== "ExportNamedDeclaration" && node.type !== "ExportAllDeclaration") continue;
      const spec = node.source?.value;
      if (!spec) continue;
      const isType =
        (node.type === "ImportDeclaration" && (node.importKind === "type" || (node.specifiers.length > 0 && node.specifiers.every((s) => s.type === "ImportSpecifier" && s.importKind === "type")))) ||
        (node.type === "ExportAllDeclaration" && node.exportKind === "type") ||
        (node.type === "ExportNamedDeclaration" && (node.exportKind === "type" || (node.specifiers.length > 0 && node.specifiers.every((s) => s.type === "ExportSpecifier" && s.exportKind === "type"))));
      const target = resolveLocal(abs, spec);
      if (!target) {
        if (!isType) ext.add(spec);
        continue;
      }
      st.add(target);
      if (!isType) rt.add(target);
    }
    runtime.set(r, rt);
    allStatic.set(r, st);
    externalStatic.set(r, ext);
  }
  return { runtime, allStatic, externalStatic, programs, comments };
}

function findRuntimeCycles(nodes: Iterable<string>, edges: Map<string, Set<string>>): string[][] {
  let idx = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const sccs: string[][] = [];
  const nodeSet = new Set(nodes);
  function visit(v: string) {
    index.set(v, idx);
    low.set(v, idx);
    idx++;
    stack.push(v);
    onStack.add(v);
    for (const w of edges.get(v) ?? []) {
      if (!nodeSet.has(w)) continue;
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!));
      }
    }
    if (low.get(v) === index.get(v)) {
      const scc: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1 || edges.get(v)?.has(v)) sccs.push(scc.sort());
    }
  }
  for (const n of [...nodeSet].sort()) if (!index.has(n)) visit(n);
  return sccs;
}

describe("architecture invariants", () => {
  const prodFiles = globSync("{src,web/src,desktop}/**/*.{ts,tsx}", {
    cwd: ROOT,
    exclude: ["**/gen/**", "**/dist/**", "**/node_modules/**"],
  }).map((f) => f.replaceAll("\\", "/")).sort();
  const { runtime, allStatic, externalStatic, programs, comments } = parseEdges(prodFiles);

  it("enforces 0 static runtime import cycles across src/, web/src/, and desktop/", () => {
    for (const prefix of ["src/", "web/src/", "desktop/"]) {
      const group = prodFiles.filter((f) => f.startsWith(prefix));
      assert.deepEqual(findRuntimeCycles(group, runtime), [], `runtime cycle(s) detected in ${prefix}`);
    }
  });

  it("enforces zero upward layer imports across src/ and web/src/lib/", () => {
    const violations: string[] = [];
    for (const f of prodFiles) {
      for (const t of allStatic.get(f) ?? []) {
        if (f.startsWith("src/shared/") && !t.startsWith("src/shared/")) violations.push(`${f} -> ${t}`);
        if (f.startsWith("src/i18n/") && !t.startsWith("src/i18n/")) violations.push(`${f} -> ${t}`);
        if (f.startsWith("src/core/") && /^(src\/(cli|server|browser)|web|desktop)\//.test(t)) violations.push(`${f} -> ${t}`);
        if (f.startsWith("src/server/") && /^(src\/(cli|browser)|web|desktop)\//.test(t)) violations.push(`${f} -> ${t}`);
        if (f.startsWith("web/src/lib/") && f !== "web/src/lib/lazy-pages.ts" && /^web\/src\/(components|editor|pages)\//.test(t)) {
          violations.push(`${f} -> ${t}`);
        }
        if (f.startsWith("web/src/editor/") && t.startsWith("web/src/pages/")) violations.push(`${f} -> ${t}`);
      }
    }
    assert.deepEqual(violations, []);
  });

  it("enforces 0 explicit any on protected domains and strict per-directory ceilings elsewhere", () => {
    const countAny = (r: string) => {
      const program = programs.get(r) ?? parseSync(join(ROOT, r), readFileSync(join(ROOT, r), "utf8")).program;
      const serialized = JSON.stringify(
        program,
        (_, v) => (typeof v === "bigint" ? v.toString() : v),
      );
      return (serialized.match(/"type":"TSAnyKeyword"/g) ?? []).length;
    };
    for (const pat of ZERO_ANY_GLOBS) {
      for (const f of globSync(pat, { cwd: ROOT, exclude: ["**/gen/**", "**/dist/**", "**/node_modules/**"] })) {
        const norm = f.replaceAll("\\", "/");
        assert.equal(countAny(norm), 0, `explicit any forbidden in ${norm}`);
      }
    }
    const totals: Record<string, number> = {};
    for (const f of prodFiles) {
      const parts = f.split("/");
      const dir = parts[0] === "web" ? parts.slice(0, 3).join("/") : parts[0] === "desktop" ? "desktop" : parts.slice(0, 2).join("/");
      if (dir in ANY_CEILING_BY_DIR) totals[dir] = (totals[dir] ?? 0) + countAny(f);
    }
    for (const [dir, ceiling] of Object.entries(ANY_CEILING_BY_DIR)) {
      assert.ok((totals[dir] ?? 0) <= ceiling, `${dir} explicit any count ${totals[dir]} exceeded ceiling ${ceiling}`);
    }
  });

  it("isolates heavy route-only libraries from the eager boot closure of web/src/main.tsx", () => {
    const eager = new Set<string>();
    const queue = ["web/src/main.tsx"];
    while (queue.length) {
      const cur = queue.pop()!;
      if (eager.has(cur)) continue;
      eager.add(cur);
      for (const dep of runtime.get(cur) ?? []) queue.push(dep);
    }
    const leaks: string[] = [];
    for (const f of eager) {
      for (const ext of externalStatic.get(f) ?? []) {
        if (HEAVY_LIBS.some((h) => ext.includes(h))) leaks.push(`${f} -> ${ext}`);
      }
    }
    assert.deepEqual(leaks, [], "heavy library leaked into eager main.tsx boot closure");
    const indexHtml = join(ROOT, "web/dist/index.html");
    if (existsSync(indexHtml)) {
      const preloads = readFileSync(indexHtml, "utf8").match(/rel="modulepreload"|<script type="module"/g) ?? [];
      assert.ok(preloads.length <= 15, `web/dist initial chunks ${preloads.length} > 15`);
    }
  });

  it("enforces monolith file-size ratchet (new files <= 800 LOC, existing monoliths never grow)", () => {
    const breaches: string[] = [];
    for (const f of prodFiles) {
      const lines = readFileSync(join(ROOT, f), "utf8").split("\n").length;
      const cap = GRANDFATHERED_MAX_LOC[f] ?? NEW_FILE_MAX_LOC;
      if (lines > cap) breaches.push(`${f}: ${lines} LOC > cap ${cap}`);
    }
    assert.deepEqual(breaches, []);
  });

  it("enforces lint and TypeScript suppression ratchet (zero new suppressions without tightening baseline)", () => {
    const files = globSync("{src,web/src,desktop,scripts}/**/*.{ts,tsx,js,mjs}", {
      cwd: ROOT,
      exclude: ["**/gen/**", "**/dist/**", "**/node_modules/**"],
    }).map((f) => f.replaceAll("\\", "/")).sort();
    const suppressionRe = /^(?:\*|\s|\/)*(?:oxlint-disable|eslint-disable|@ts-expect-error|@ts-ignore|@ts-nocheck)\b/m;
    const breaches: string[] = [];
    for (const f of files) {
      const fileComments = comments.get(f) ?? parseSync(join(ROOT, f), readFileSync(join(ROOT, f), "utf8")).comments;
      let count = 0;
      for (const c of fileComments) {
        if (suppressionRe.test(c.value)) count++;
      }
      const cap = GRANDFATHERED_SUPPRESSIONS[f] ?? 0;
      if (count > cap) breaches.push(`${f}: ${count} suppression(s) > cap ${cap}`);
    }
    assert.deepEqual(breaches, [], "new lint/TS suppressions are forbidden; fix the underlying issue instead");
  });

  it("enforces CSS accent-bar hygiene (no new thick 3px/4px border-left accent bars in app or card CSS)", () => {
    const cssFiles = [
      ...globSync("web/src/styles/**/*.css", { cwd: ROOT }).map((f) => f.replaceAll("\\", "/")),
      "runtime/card.css",
    ].sort();
    const hits: string[] = [];
    for (const f of cssFiles) {
      const cleaned = readFileSync(join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const m of cleaned.matchAll(/\bborder-(?:left|inline-start)(?:-width)?\s*:[^;}]+/gi)) {
        if (/(?:^|[\s:])(?:3|4)px\b/i.test(m[0])) {
          hits.push(`${f}: ${m[0].trim()}`);
        }
      }
    }
    assert.ok(
      hits.length <= MAX_THICK_LEFT_ACCENT_BARS,
      `thick 3px/4px left accent bars exceeded cap ${MAX_THICK_LEFT_ACCENT_BARS}:\n${hits.join("\n")}`,
    );
  });

  it("enforces zero new setTimeout(..., 0) timing hacks in web/src/**", () => {
    const baseline = JSON.parse(readFileSync(join(ROOT, "scripts/oxlint-ratchet-baseline.json"), "utf8")) as {
      noHardcodedTimeoutHack: Record<string, number>;
    };
    const webFiles = prodFiles.filter((f) => f.startsWith("web/src/"));
    const breaches: string[] = [];
    const walk = (node: unknown, cb: (n: Record<string, unknown>) => void) => {
      if (!node || typeof node !== "object") return;
      const rec = node as Record<string, unknown>;
      cb(rec);
      for (const v of Object.values(rec)) {
        if (Array.isArray(v)) v.forEach((c) => walk(c, cb));
        else if (v && typeof v === "object" && "type" in v) walk(v, cb);
      }
    };
    for (const f of webFiles) {
      const program = programs.get(f) ?? parseSync(join(ROOT, f), readFileSync(join(ROOT, f), "utf8")).program;
      let count = 0;
      walk(program, (n) => {
        if (n.type !== "CallExpression") return;
        const callee = n.callee as Record<string, unknown> | undefined;
        const prop = callee?.property as Record<string, unknown> | undefined;
        const isST =
          (callee?.type === "Identifier" && callee.name === "setTimeout") ||
          (callee?.type === "MemberExpression" && !callee.computed && prop?.type === "Identifier" && prop.name === "setTimeout");
        const args = n.arguments as Record<string, unknown>[] | undefined;
        const isImplicitZero = isST && args?.length === 1;
        const isExplicitZero = isST && args && args.length >= 2 && args[1]?.type === "Literal" && args[1].value === 0;
        if (isImplicitZero || isExplicitZero) count++;
      });
      const cap = baseline.noHardcodedTimeoutHack[f] ?? 0;
      if (count > cap) breaches.push(`${f}: ${count} setTimeout(..., 0) call(s) > cap ${cap}`);
    }
    assert.deepEqual(breaches, [], "new setTimeout(..., 0) timing hacks are forbidden in web/src/**");
  });
});
