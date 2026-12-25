#!/usr/bin/env node
/**
 * Post-release bug-duty harness.
 * Runs builds, browser/desktop E2E & fuzz journeys, and core mutation checks,
 * writing a structured `bug-duty-report.json` with failing routes, logs,
 * screenshot/evidence paths, and copy-paste reproduction commands.
 *
 * Usage:
 *   node scripts/bug-duty.mjs
 *   node scripts/bug-duty.mjs --out /tmp/etude-bug-duty/bug-duty-report.json
 *   node scripts/bug-duty.mjs --skip-e2e
 *   node scripts/bug-duty.mjs --dry-run
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, globSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const EVIDENCE_PREFIXES = ["etude-navigation-", "etude-date-controls-", "etude-editor-", "etude-explore-", "etude-actions-"];

function parseArgs(argv) {
  const opts = {
    out: join(tmpdir(), "etude-bug-duty", "bug-duty-report.json"),
    skipE2e: argv.includes("--skip-e2e"),
    skipMutate: argv.includes("--skip-mutate"),
    dryRun: argv.includes("--dry-run"),
    minMutationScore: 70,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--out" && argv[i + 1]) opts.out = resolve(argv[++i]);
    else if (argv[i] === "--min-mutation-score" && argv[i + 1]) opts.minMutationScore = Number(argv[++i]) || 70;
  }
  return opts;
}

function collectScreenshots(dir) {
  if (!dir || !existsSync(dir)) return [];
  return globSync("**/*.{png,jpg,jpeg,webp}", { cwd: dir }).map((f) => join(dir, f)).sort();
}

function listTempEvidenceDirs(baseTmp) {
  if (!baseTmp || !existsSync(baseTmp)) return new Set();
  const found = new Set();
  for (const entry of readdirSync(baseTmp, { withFileTypes: true })) {
    if (entry.isDirectory() && EVIDENCE_PREFIXES.some((p) => entry.name.startsWith(p))) {
      found.add(join(baseTmp, entry.name));
    }
  }
  return found;
}

function parseEvidencePaths(output) {
  const found = [];
  for (const m of (output ?? "").matchAll(/\bEvidence\s+(\S+)/g)) {
    if (existsSync(m[1])) found.push(m[1]);
  }
  return found;
}

function tail(str, maxLines = 40) {
  const lines = (str ?? "").trim().split(/\r?\n/).filter(Boolean);
  return lines.slice(-maxLines).join("\n");
}

function buildPlan(opts, shotsDir) {
  const notesShots = join(shotsDir, "notes-find-delete");
  const jobs = [
    {
      id: "build:web",
      category: "build",
      route: null,
      cmd: NPM,
      args: ["run", "build"],
      repro: "npm run build",
    },
    {
      id: "build:browser",
      category: "build",
      route: null,
      cmd: NPM,
      args: ["run", "build:browser"],
      repro: "npm run build:browser",
    },
  ];

  if (!opts.skipE2e) {
    jobs.push(
      {
        id: "e2e:browser-routes",
        category: "e2e-browser",
        route: "/start, /decks, /browse, /notes, /calendar, /stats, /settings",
        cmd: process.execPath,
        args: ["test/e2e/browser-routes.mjs"],
        repro: "node test/e2e/browser-routes.mjs",
        env: { SHOTS: join(shotsDir, "browser-routes") },
      },
      {
        id: "e2e:browser-review",
        category: "e2e-browser",
        route: "/study",
        cmd: process.execPath,
        args: ["test/e2e/browser-review.mjs"],
        repro: "node test/e2e/browser-review.mjs",
        env: { SHOTS: join(shotsDir, "browser-review") },
      },
      {
        id: "e2e:browser-calendar",
        category: "e2e-browser",
        route: "/calendar",
        cmd: process.execPath,
        args: ["test/e2e/browser-calendar.mjs"],
        repro: "node test/e2e/browser-calendar.mjs",
        env: { SHOTS: join(shotsDir, "browser-calendar") },
      },
      {
        id: "e2e:desktop-first-review",
        category: "e2e-desktop",
        route: "/study",
        cmd: process.execPath,
        args: ["test/e2e/first-review.ts"],
        repro: "node test/e2e/first-review.ts",
        env: { SHOTS: join(shotsDir, "first-review") },
      },
      {
        id: "e2e:desktop-notes",
        category: "e2e-desktop",
        route: "/notes",
        cmd: process.execPath,
        args: ["test/e2e/notes-find-delete.ts", notesShots],
        repro: `node test/e2e/notes-find-delete.ts ${notesShots}`,
        env: { SHOTS: notesShots },
      },
      {
        id: "fuzz:navigation",
        category: "fuzz",
        route: "browse, notes, agenda, study",
        cmd: process.execPath,
        args: ["test/fuzz/navigation.mjs", "browse", "notes", "agenda", "study"],
        repro: "node test/fuzz/navigation.mjs browse notes agenda study",
        env: { SHOTS: join(shotsDir, "fuzz-navigation") },
      },
      {
        id: "fuzz:calendar",
        category: "fuzz",
        route: "/calendar",
        cmd: process.execPath,
        args: ["test/fuzz/calendar.mjs"],
        repro: "node test/fuzz/calendar.mjs",
        env: { SHOTS: join(shotsDir, "fuzz-calendar") },
      },
      {
        id: "fuzz:editor",
        category: "fuzz",
        route: "/notes",
        cmd: process.execPath,
        args: ["test/fuzz/editor.mjs"],
        repro: "CHECK_UNLOAD=1 FUZZ_SEED=7 FUZZ_STEPS=120 node test/fuzz/editor.mjs",
        env: { CHECK_UNLOAD: "1", FUZZ_SEED: "7", FUZZ_STEPS: "120", SHOTS: join(shotsDir, "fuzz-editor") },
      },
    );
  }

  if (!opts.skipMutate) {
    jobs.push({
      id: "mutation:core",
      category: "mutation",
      route: null,
      cmd: process.execPath,
      args: ["scripts/mutate.mjs", "--min-score", String(opts.minMutationScore), "--json"],
      repro: `node scripts/mutate.mjs --min-score ${opts.minMutationScore}`,
    });
  }

  return jobs;
}

function main() {
  const startedAt = new Date().toISOString();
  const tStart = Date.now();
  const opts = parseArgs(process.argv.slice(2));
  const outDir = dirname(opts.out);
  const shotsDir = process.env.SHOTS ? resolve(process.env.SHOTS) : join(outDir, "shots");
  const evidenceOutDir = join(outDir, "evidence");
  const baseTmp = process.env.TMPDIR || tmpdir();
  mkdirSync(outDir, { recursive: true });
  const plan = buildPlan(opts, shotsDir);

  if (opts.dryRun) {
    const dryReport = {
      ok: true,
      dryRun: true,
      startedAt,
      durationMs: 0,
      jobs: plan.map((j) => ({ id: j.id, category: j.category, route: j.route, status: "planned", repro: j.repro })),
      failures: [],
    };
    writeFileSync(opts.out, JSON.stringify(dryReport, null, 2) + "\n", "utf8");
    console.log(`Dry-run report written to ${opts.out} (${plan.length} planned jobs).`);
    return;
  }

  const results = [];
  const failures = [];
  const collectedEvidenceDirs = [];
  let mutationSummary = null;

  for (const job of plan) {
    const jobShots = job.env?.SHOTS;
    if (jobShots) mkdirSync(jobShots, { recursive: true });
    const beforeEvidence = listTempEvidenceDirs(baseTmp);

    const t0 = Date.now();
    console.log(`[bug-duty] running ${job.id} (${job.repro})`);
    const res = spawnSync(job.cmd, job.args, {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, ...(job.env ?? {}) },
      maxBuffer: 32 * 1024 * 1024,
    });
    const durationMs = Date.now() - t0;
    const combinedOutput = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
    const ok = res.status === 0;

    // Collect newly created fuzz evidence directories and explicit `Evidence <dir>` paths.
    const afterEvidence = listTempEvidenceDirs(baseTmp);
    const jobEvidenceSources = new Set(parseEvidencePaths(combinedOutput));
    for (const dir of afterEvidence) {
      if (!beforeEvidence.has(dir)) jobEvidenceSources.add(dir);
    }
    const jobEvidenceCopies = [];
    for (const srcDir of jobEvidenceSources) {
      const dstDir = join(evidenceOutDir, `${job.id.replace(/[^a-z0-9_-]/gi, "_")}-${basename(srcDir)}`);
      mkdirSync(evidenceOutDir, { recursive: true });
      try {
        cpSync(srcDir, dstDir, { recursive: true });
        jobEvidenceCopies.push(dstDir);
        collectedEvidenceDirs.push(dstDir);
      } catch {
        // Keep original path if copy fails.
        jobEvidenceCopies.push(srcDir);
      }
    }

    const screenshots = [
      ...collectScreenshots(jobShots),
      ...jobEvidenceCopies.flatMap((d) => collectScreenshots(d)),
    ];

    if (job.id === "mutation:core" && res.stdout) {
      try {
        mutationSummary = JSON.parse(res.stdout);
      } catch {
        // Non-JSON output already captured in logs.
      }
    }

    const entry = {
      id: job.id,
      category: job.category,
      route: job.route,
      status: ok ? "passed" : "failed",
      exitCode: res.status ?? 1,
      durationMs,
      repro: job.repro,
      screenshots,
      evidenceDirs: jobEvidenceCopies,
      logTail: ok ? undefined : tail(combinedOutput),
    };
    results.push(entry);
    if (!ok) {
      failures.push(entry);
      console.error(`[bug-duty] FAILED ${job.id} (exit ${entry.exitCode})`);
    } else {
      console.log(`[bug-duty] PASSED ${job.id} (${(durationMs / 1000).toFixed(1)}s)`);
    }
  }

  const report = {
    ok: failures.length === 0,
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - tStart,
    releaseTag: process.env.GITHUB_REF_NAME ?? null,
    commitSha: process.env.GITHUB_SHA ?? null,
    mutationSummary,
    evidenceDirs: collectedEvidenceDirs,
    jobs: results,
    failures,
  };

  writeFileSync(opts.out, JSON.stringify(report, null, 2) + "\n", "utf8");
  console.log(`[bug-duty] wrote ${opts.out} (${results.length - failures.length}/${results.length} passed)`);
  process.exit(report.ok ? 0 : 1);
}

main();
