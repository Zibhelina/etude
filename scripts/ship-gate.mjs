#!/usr/bin/env node
/**
 * Deterministic sequential ship-gate runner.
 * Executes repository quality, architecture, test, build, and dead-code gates in order.
 *
 * Usage:
 *   node scripts/ship-gate.mjs
 *   node scripts/ship-gate.mjs --fast
 *   node scripts/ship-gate.mjs --fast --json
 *   node scripts/ship-gate.mjs --mutate
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";

function parseArgs(argv) {
  return {
    fast: argv.includes("--fast"),
    mutate: argv.includes("--mutate"),
    json: argv.includes("--json"),
  };
}

function buildSteps(opts) {
  const desktopInstalled = existsSync(join(ROOT, "desktop/node_modules"));
  const steps = [
    {
      id: "lint",
      cmd: NPM,
      args: ["run", "lint"],
      command: "npm run lint",
      remediation: "Fix reported Oxlint warnings/errors without adding suppressions.",
    },
    {
      id: "typecheck",
      cmd: NPM,
      args: ["run", "typecheck"],
      command: "npm run typecheck",
      remediation: "Resolve TypeScript compiler errors in tsconfig.json, web/tsconfig.json, or src/browser/tsconfig.json.",
    },
    {
      id: "desktop-typecheck",
      cmd: NPM,
      args: ["--prefix", "desktop", "run", "typecheck"],
      command: "npm --prefix desktop run typecheck",
      skipReason: desktopInstalled ? null : "desktop/node_modules not installed (run `npm --prefix desktop ci` to enable)",
      remediation: "Run `npm --prefix desktop ci` if Electron types are missing, then fix TypeScript errors under desktop/.",
    },
    {
      id: "architecture-invariants",
      cmd: process.execPath,
      args: ["test/run-tests.mjs", "test/architecture-invariants.test.ts"],
      command: "node test/run-tests.mjs test/architecture-invariants.test.ts",
      remediation: "Resolve import cycles, layer violations, explicit-any leaks, monolith caps, or hygiene ratchets.",
    },
    {
      id: "test",
      cmd: NPM,
      args: ["test"],
      command: "npm test",
      remediation: "Re-run the failing test file directly with `node test/run-tests.mjs <file>` and fix the root cause.",
    },
  ];

  if (!opts.fast) {
    steps.push({
      id: "test:wasm",
      cmd: NPM,
      args: ["run", "test:wasm"],
      command: "npm run test:wasm",
      remediation: "Fix SQLite WASM parity regressions under `ETUDE_SQL=wasm`.",
    });
  }

  steps.push({
    id: "build",
    cmd: NPM,
    args: ["run", "build"],
    command: "npm run build",
    remediation: "Fix Vite bundling errors in web/vite.config.ts or web/vite.kit.config.ts.",
  });

  if (!opts.fast) {
    steps.push({
      id: "build:browser",
      cmd: NPM,
      args: ["run", "build:browser"],
      command: "npm run build:browser",
      remediation: "Fix browser serverless bundle errors in src/browser/tools/build-frame.mjs or src/browser/vite.config.ts.",
    });
  }

  steps.push({
    id: "check:dead-code",
    cmd: NPM,
    args: ["run", "check:dead-code"],
    command: "npm run check:dead-code",
    remediation: "Remove unused files/dependencies or register genuine entry points in knip.json.",
  });

  if (opts.mutate) {
    steps.push({
      id: "test:mutate",
      cmd: NPM,
      args: ["run", "test:mutate"],
      command: "npm run test:mutate",
      remediation: "Add targeted unit or property tests to kill surviving core mutants.",
    });
  }

  return steps;
}

function tailText(str, maxLines = 30, maxChars = 4000) {
  const lines = str.trim().split(/\r?\n/).filter(Boolean);
  return lines.slice(-maxLines).join("\n").slice(-maxChars);
}

function main() {
  const startedAt = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const steps = buildSteps(opts);
  const results = [];
  let failedStep = null;

  for (const step of steps) {
    if (step.skipReason) {
      results.push({
        id: step.id,
        status: "skipped",
        durationMs: 0,
        command: step.command,
        reason: step.skipReason,
      });
      if (!opts.json) console.log(`[SKIP] ${step.id}: ${step.skipReason}`);
      continue;
    }

    const t0 = Date.now();
    if (!opts.json) process.stdout.write(`[RUN ] ${step.id} (${step.command})...\n`);
    const run = spawnSync(step.cmd, step.args, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: opts.json ? ["ignore", "pipe", "pipe"] : "inherit",
      maxBuffer: 32 * 1024 * 1024,
    });
    const durationMs = Date.now() - t0;

    if (run.status === 0) {
      results.push({ id: step.id, status: "passed", durationMs, command: step.command });
      if (!opts.json) console.log(`[PASS] ${step.id} (${(durationMs / 1000).toFixed(1)}s)`);
    } else {
      const combined = `${run.stdout ?? ""}\n${run.stderr ?? ""}`;
      failedStep = {
        id: step.id,
        status: "failed",
        exitCode: run.status ?? 1,
        durationMs,
        command: step.command,
        remediation: step.remediation,
        ...(opts.json ? { outputTail: tailText(combined) } : {}),
      };
      results.push(failedStep);
      if (!opts.json) {
        console.error(`[FAIL] ${step.id} (exit ${failedStep.exitCode}, ${(durationMs / 1000).toFixed(1)}s)`);
        console.error(`       Remediation: ${step.remediation}`);
      }
      break;
    }
  }

  const report = {
    ok: failedStep === null,
    mode: opts.fast ? "fast" : "full",
    mutate: opts.mutate,
    durationMs: Date.now() - startedAt,
    steps: results,
    failedStep,
  };

  if (opts.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`\nship-gate ${report.ok ? "PASSED" : "FAILED"} in ${(report.durationMs / 1000).toFixed(1)}s`);
  }

  process.exit(report.ok ? 0 : 1);
}

main();
