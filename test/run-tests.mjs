#!/usr/bin/env node
/**
 * Runs Node's built-in test runner inside a single per-run temp directory and
 * removes it completely on exit or signal so tests never leak `etude-*` folders
 * into RAM-backed `/tmp`.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const rawArgs = process.argv.slice(2);
const hasPositional = rawArgs.some((a) => !a.startsWith("-"));
const testArgs = hasPositional ? rawArgs : [...rawArgs, "test/**/*.test.ts"];

const runTmp = mkdtempSync(join(tmpdir(), "etude-testrun-"));
let cleaned = false;
const cleanup = () => {
  if (cleaned) return;
  cleaned = true;
  try {
    rmSync(runTmp, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup on exit.
  }
};

const child = spawn(process.execPath, ["--test", ...testArgs], {
  stdio: "inherit",
  env: { ...process.env, TMPDIR: runTmp, TEMP: runTmp, TMP: runTmp },
});

for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => {
    try {
      child.kill(sig);
    } catch {}
    cleanup();
  });
}

child.on("exit", (code, signal) => {
  cleanup();
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 1);
});

child.on("error", (err) => {
  cleanup();
  console.error(err);
  process.exit(1);
});
