#!/usr/bin/env node
/**
 * Fast, scoped, AST-guided mutation testing runner for Node's native test runner.
 * Runs every mutant inside an isolated temp sandbox so the working tree is never modified.
 *
 * Usage:
 *   node scripts/mutate.mjs
 *   node scripts/mutate.mjs --files src/core/fractional-index.ts,src/core/query.ts
 *   node scripts/mutate.mjs --diff origin/main --min-score 75
 *   node scripts/mutate.mjs --json
 */
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const DEFAULT_TARGETS = [
  {
    file: "src/core/fractional-index.ts",
    tests: ["test/property-fractional-index.test.ts"],
  },
  {
    file: "src/core/calendar-time.ts",
    tests: ["test/property-calendar-query.test.ts"],
  },
  {
    file: "src/core/query.ts",
    tests: ["test/property-calendar-query.test.ts"],
  },
];

const EXTRA_TEST_MAP = new Map([
  ["src/core/fractional-index.ts", ["test/property-fractional-index.test.ts"]],
  ["src/core/calendar-time.ts", ["test/property-calendar-query.test.ts"]],
  ["src/core/calendar-recurrence.ts", ["test/property-calendar-query.test.ts"]],
  ["src/core/query.ts", ["test/property-calendar-query.test.ts"]],
  ["src/core/scheduler.ts", ["test/property-fsrs.test.ts"]],
]);

const COMPARISON_SWAPS = {
  "<": "<=",
  "<=": "<",
  ">": ">=",
  ">=": ">",
  "===": "!==",
  "!==": "===",
  "==": "!=",
  "!=": "==",
};

const LOGICAL_SWAPS = {
  "&&": "||",
  "||": "&&",
};

const ARITHMETIC_SWAPS = {
  "+": "-",
  "-": "+",
};

function parseArgs(argv) {
  const opts = {
    files: null,
    diff: null,
    minScore: null,
    json: false,
    concurrency: Math.max(1, Math.min(availableParallelism(), 8)),
    timeoutMs: 4000,
    maxMutantsPerFile: 0,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--files" && argv[i + 1]) opts.files = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--diff") {
      const next = argv[i + 1];
      opts.diff = next && !next.startsWith("-") ? argv[++i] : "origin/main";
    } else if (a === "--min-score" && argv[i + 1]) opts.minScore = Number(argv[++i]);
    else if (a === "--concurrency" && argv[i + 1]) opts.concurrency = Math.max(1, Number(argv[++i]) || 1);
    else if (a === "--timeout-ms" && argv[i + 1]) opts.timeoutMs = Math.max(1000, Number(argv[++i]) || 4000);
    else if (a === "--max-mutants" && argv[i + 1]) opts.maxMutantsPerFile = Math.max(0, Number(argv[++i]) || 0);
  }
  return opts;
}

function diffCoreFiles(baseRef) {
  try {
    const out = execFileSync("git", ["diff", "--name-only", "--diff-filter=AM", `${baseRef}...HEAD`], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((f) => /^src\/core\/.*\.ts$/.test(f) && existsSync(join(ROOT, f)));
  } catch {
    // Fall back to uncommitted changes when the base ref does not exist in shallow clones.
    const out = execFileSync("git", ["diff", "--name-only", "--diff-filter=AM", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((f) => /^src\/core\/.*\.ts$/.test(f) && existsSync(join(ROOT, f)));
  }
}

function discoverTestsForFile(fileRel) {
  if (EXTRA_TEST_MAP.has(fileRel)) return EXTRA_TEST_MAP.get(fileRel);
  const stem = basename(fileRel, ".ts");
  const allTests = globSync("test/*.test.ts", { cwd: ROOT }).map((f) => f.replaceAll("\\", "/")).sort();
  const matched = [];
  for (const t of allTests) {
    if (t === "test/architecture-invariants.test.ts") continue;
    const text = readFileSync(join(ROOT, t), "utf8");
    if (text.includes(`/${stem}.ts`) || text.includes(`/${stem}"`) || text.includes(`/${stem}'`)) {
      matched.push(t);
    }
  }
  if (matched.length) return matched.slice(0, 4);
  const direct = `test/${stem}.test.ts`;
  if (existsSync(join(ROOT, direct))) return [direct];
  return ["test/engine.test.ts"];
}

function containsStringLike(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "TemplateLiteral") return true;
  if (node.type === "Literal" && typeof node.value === "string") return true;
  if (node.type === "BinaryExpression" && node.operator === "+") {
    return containsStringLike(node.left) || containsStringLike(node.right);
  }
  return false;
}

function lineNumberAt(src, offset) {
  let line = 1;
  for (let i = 0; i < offset; i++) if (src.charCodeAt(i) === 10) line++;
  return line;
}

function lineTextAt(src, offset) {
  const start = src.lastIndexOf("\n", offset - 1) + 1;
  const end = src.indexOf("\n", offset);
  return src.slice(start, end === -1 ? src.length : end);
}

/**
 * Extracts deterministic AST-guided mutations while skipping imports, type annotations,
 * comments, string literals, and string concatenations.
 */
function collectMutants(fileRel, source) {
  const parsed = parseSync(join(ROOT, fileRel), source);
  const mutants = [];

  const findOperatorOffset = (leftEnd, rightStart, op) => {
    const gap = source.slice(leftEnd, rightStart);
    const idx = gap.indexOf(op);
    return idx >= 0 ? leftEnd + idx : -1;
  };

  function walk(node, parent) {
    if (!node || typeof node !== "object") return;
    if (
      node.type === "ImportDeclaration" ||
      node.type === "ExportAllDeclaration" ||
      node.type?.startsWith("TS")
    ) {
      return;
    }

    if (node.type === "BinaryExpression") {
      const op = node.operator;
      if (Object.hasOwn(COMPARISON_SWAPS, op)) {
        const pos = findOperatorOffset(node.left.end, node.right.start, op);
        if (pos >= 0) {
          mutants.push({
            file: fileRel,
            kind: "comparison",
            from: op,
            to: COMPARISON_SWAPS[op],
            start: pos,
            end: pos + op.length,
            line: lineNumberAt(source, pos),
          });
        }
      } else if (Object.hasOwn(ARITHMETIC_SWAPS, op)) {
        const lineText = lineTextAt(source, node.start);
        const looksString =
          op === "+" && (containsStringLike(node.left) || containsStringLike(node.right) || /["'`]/.test(lineText));
        if (!looksString) {
          const pos = findOperatorOffset(node.left.end, node.right.start, op);
          if (pos >= 0) {
            mutants.push({
              file: fileRel,
              kind: "arithmetic",
              from: op,
              to: ARITHMETIC_SWAPS[op],
              start: pos,
              end: pos + op.length,
              line: lineNumberAt(source, pos),
            });
          }
        }
      }
    } else if (node.type === "LogicalExpression" && Object.hasOwn(LOGICAL_SWAPS, node.operator)) {
      const op = node.operator;
      const pos = findOperatorOffset(node.left.end, node.right.start, op);
      if (pos >= 0) {
        mutants.push({
          file: fileRel,
          kind: "logical",
          from: op,
          to: LOGICAL_SWAPS[op],
          start: pos,
          end: pos + op.length,
          line: lineNumberAt(source, pos),
        });
      }
    } else if (
      node.type === "Literal" &&
      typeof node.value === "boolean" &&
      parent?.type !== "TSLiteralType"
    ) {
      const from = node.value ? "true" : "false";
      const to = node.value ? "false" : "true";
      if (source.slice(node.start, node.end) === from) {
        mutants.push({
          file: fileRel,
          kind: "boolean",
          from,
          to,
          start: node.start,
          end: node.end,
          line: lineNumberAt(source, node.start),
        });
      }
    }

    for (const [k, v] of Object.entries(node)) {
      if (k === "typeAnnotation" || k === "returnType" || k === "typeParameters" || k === "typeArguments") continue;
      if (Array.isArray(v)) {
        for (const child of v) walk(child, node);
      } else if (v && typeof v.type === "string") {
        walk(v, node);
      }
    }
  }

  walk(parsed.program, null);
  return mutants;
}

function topLevelTestSupportFiles() {
  const testDir = join(ROOT, "test");
  if (!existsSync(testDir)) return [];
  return readdirSync(testDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && !/\.test\.[^.]+$/.test(entry.name))
    .map((entry) => `test/${entry.name}`);
}

function createSandbox(rootTmp, idx, testFiles, supportFiles) {
  const dir = join(rootTmp, `worker-${idx}`);
  const workerTmp = join(rootTmp, `tmp-${idx}`);
  mkdirSync(dir, { recursive: true });
  mkdirSync(workerTmp, { recursive: true });

  cpSync(join(ROOT, "src"), join(dir, "src"), { recursive: true });
  mkdirSync(join(dir, "test"), { recursive: true });
  if (existsSync(join(ROOT, "test/helpers"))) {
    cpSync(join(ROOT, "test/helpers"), join(dir, "test/helpers"), { recursive: true });
  }
  if (existsSync(join(ROOT, "test/fixtures"))) {
    cpSync(join(ROOT, "test/fixtures"), join(dir, "test/fixtures"), { recursive: true });
  }
  for (const sf of supportFiles) {
    cpSync(join(ROOT, sf), join(dir, sf));
  }
  for (const tf of testFiles) {
    const dst = join(dir, tf);
    mkdirSync(dirname(dst), { recursive: true });
    cpSync(join(ROOT, tf), dst);
  }

  for (const linkName of ["node_modules", "package.json", "types", "schedulers", "runtime", "i18n", "docs", "skill", "web", "scripts"]) {
    const srcPath = join(ROOT, linkName);
    if (existsSync(srcPath)) {
      symlinkSync(srcPath, join(dir, linkName));
    }
  }
  return { dir, workerTmp };
}

function killChildTree(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform !== "win32" && typeof child.pid === "number" && child.pid > 0) {
    try {
      process.kill(-child.pid, "SIGKILL");
      return;
    } catch {
      // Fall back to direct child kill if process group already exited.
    }
  }
  try {
    child.kill("SIGKILL");
  } catch {
    // Process already exited.
  }
}

function runTestsInSandbox(sandbox, tests, timeoutMs, activeChildren, captureOutput = false) {
  return new Promise((resolveRun) => {
    const t0 = Date.now();
    let settled = false;
    const chunks = [];
    const child = spawn(
      process.execPath,
      ["--test", "--test-isolation=none", "--test-concurrency=1", ...tests],
      {
        cwd: sandbox.dir,
        detached: process.platform !== "win32",
        stdio: captureOutput ? ["ignore", "pipe", "pipe"] : "ignore",
        env: { ...process.env, TMPDIR: sandbox.workerTmp, TEMP: sandbox.workerTmp, TMP: sandbox.workerTmp },
      },
    );
    activeChildren.add(child);
    if (captureOutput) {
      child.stdout?.on("data", (d) => chunks.push(d));
      child.stderr?.on("data", (d) => chunks.push(d));
    }

    const finish = (ok, timedOut) => {
      clearTimeout(timer);
      activeChildren.delete(child);
      if (settled) return;
      settled = true;
      resolveRun({
        ok,
        timedOut,
        durationMs: Date.now() - t0,
        output: captureOutput ? Buffer.concat(chunks).toString("utf8") : "",
      });
    };

    const timer = setTimeout(() => {
      killChildTree(child);
      finish(false, true);
    }, timeoutMs);

    child.on("exit", (code) => finish(code === 0, false));
    child.on("error", () => finish(false, false));
  });
}

async function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv.slice(2));

  let targetSpecs;
  if (opts.files) {
    targetSpecs = opts.files.map((f) => ({
      file: f.replaceAll("\\", "/"),
      tests: discoverTestsForFile(f.replaceAll("\\", "/")),
    }));
  } else if (opts.diff !== null) {
    const changed = diffCoreFiles(opts.diff);
    targetSpecs = changed.map((f) => ({ file: f, tests: discoverTestsForFile(f) }));
  } else {
    targetSpecs = DEFAULT_TARGETS;
  }

  if (targetSpecs.length === 0) {
    const emptyReport = {
      score: 100,
      killed: 0,
      survived: 0,
      timeouts: 0,
      total: 0,
      durationMs: Date.now() - startedAt,
      files: [],
      survivors: [],
    };
    if (opts.json) console.log(JSON.stringify(emptyReport, null, 2));
    else console.log("No target files to mutate.");
    return;
  }

  const allTests = [...new Set(targetSpecs.flatMap((t) => t.tests))];
  const supportFiles = topLevelTestSupportFiles();
  const originals = new Map();
  const queue = [];
  const fileStats = new Map();

  for (const spec of targetSpecs) {
    const abs = join(ROOT, spec.file);
    if (!existsSync(abs)) {
      console.error(`Target file not found: ${spec.file}`);
      process.exitCode = 1;
      return;
    }
    const source = readFileSync(abs, "utf8");
    originals.set(spec.file, source);
    let mutants = collectMutants(spec.file, source);
    if (opts.maxMutantsPerFile > 0 && mutants.length > opts.maxMutantsPerFile) {
      mutants = mutants.slice(0, opts.maxMutantsPerFile);
    }
    fileStats.set(spec.file, { file: spec.file, tests: spec.tests, total: mutants.length, killed: 0, survived: 0, timeouts: 0 });
    for (const m of mutants) queue.push({ mutant: m, tests: spec.tests });
  }

  const rootTmp = mkdtempSync(join(tmpdir(), "etude-mutate-"));
  const activeChildren = new Set();
  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    for (const child of activeChildren) killChildTree(child);
    activeChildren.clear();
    try {
      rmSync(rootTmp, { recursive: true, force: true });
    } catch {
      // Best-effort temp cleanup.
    }
  };
  const onSignal = () => {
    cleanup();
    process.exit(130);
  };
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, onSignal);

  try {
    const workerCount = Math.min(opts.concurrency, Math.max(1, queue.length));
    const sandboxes = Array.from({ length: workerCount }, (_, i) => createSandbox(rootTmp, i, allTests, supportFiles));

    // Verify baseline tests pass in an unmutated sandbox and calibrate mutant timeout dynamically.
    const baseline = await runTestsInSandbox(
      sandboxes[0],
      allTests,
      Math.max(opts.timeoutMs * 5, 30_000),
      activeChildren,
      true,
    );
    if (!baseline.ok) {
      console.error("Baseline tests failed in isolated sandbox; aborting mutation run.");
      if (baseline.output.trim()) {
        console.error(baseline.output.trim().split(/\r?\n/).slice(-40).join("\n"));
      }
      process.exitCode = 1;
      return;
    }

    const mutantTimeoutMs = Math.max(opts.timeoutMs, Math.ceil(baseline.durationMs * 4));

    let cursor = 0;
    const survivors = [];

    const worker = async (sandbox) => {
      while (cursor < queue.length) {
        const job = queue[cursor++];
        const { mutant, tests } = job;
        const original = originals.get(mutant.file);
        const mutated = original.slice(0, mutant.start) + mutant.to + original.slice(mutant.end);
        const targetAbs = join(sandbox.dir, mutant.file);
        writeFileSync(targetAbs, mutated, "utf8");
        try {
          const res = await runTestsInSandbox(sandbox, tests, mutantTimeoutMs, activeChildren, false);
          const stat = fileStats.get(mutant.file);
          if (res.ok) {
            stat.survived++;
            survivors.push({
              file: mutant.file,
              line: mutant.line,
              kind: mutant.kind,
              from: mutant.from,
              to: mutant.to,
              snippet: lineTextAt(original, mutant.start).trim(),
            });
          } else {
            stat.killed++;
            if (res.timedOut) stat.timeouts++;
          }
        } finally {
          writeFileSync(targetAbs, original, "utf8");
        }
      }
    };

    await Promise.all(sandboxes.map(worker));

    const files = [...fileStats.values()].map((s) => ({
      ...s,
      score: s.total ? Number(((s.killed / s.total) * 100).toFixed(1)) : 100,
    }));
    const killed = files.reduce((a, f) => a + f.killed, 0);
    const survived = files.reduce((a, f) => a + f.survived, 0);
    const timeouts = files.reduce((a, f) => a + f.timeouts, 0);
    const total = killed + survived;
    const score = total ? Number(((killed / total) * 100).toFixed(1)) : 100;
    const report = {
      score,
      killed,
      survived,
      timeouts,
      total,
      baselineMs: baseline.durationMs,
      mutantTimeoutMs,
      durationMs: Date.now() - startedAt,
      files,
      survivors: survivors.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line),
    };

    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(`Mutation score: ${score}% (${killed}/${total} killed, ${survived} survived, ${timeouts} timeouts) in ${(report.durationMs / 1000).toFixed(1)}s`);
      for (const f of files) {
        console.log(`  ${f.file}: ${f.score}% (${f.killed}/${f.total} killed, ${f.survived} survived)`);
      }
      if (report.survivors.length) {
        console.log("\nTop surviving mutants:");
        for (const s of report.survivors.slice(0, 15)) {
          console.log(`  ${s.file}:${s.line} [${s.kind}] ${s.from} -> ${s.to} | ${s.snippet}`);
        }
        if (report.survivors.length > 15) {
          console.log(`  ... and ${report.survivors.length - 15} more`);
        }
      }
    }

    if (opts.minScore !== null && score < opts.minScore) {
      console.error(`Mutation score ${score}% is below --min-score ${opts.minScore}%`);
      process.exitCode = 1;
    }
  } finally {
    for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.off(sig, onSignal);
    cleanup();
  }
}

await main();
