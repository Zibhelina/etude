#!/usr/bin/env node
/**
 * Entropy & garbage-collection audit for architectural ratchets, monoliths,
 * explicit-any ceilings, lint hygiene baselines, and CLI documentation staleness.
 *
 * Usage:
 *   node scripts/gc-audit.mjs
 *   node scripts/gc-audit.mjs --json
 */
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSync } from "vite";
import { DOC_PATH, MARKER, render } from "./gen-cli-docs.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const INVARIANTS_PATH = join(ROOT, "test/architecture-invariants.test.ts");
const BASELINE_PATH = join(ROOT, "scripts/oxlint-ratchet-baseline.json");

function extractNumberMap(source, constName) {
  const re = new RegExp(`const\\s+${constName}[^=]*=\\s*\\{([\\s\\S]*?)\\};`);
  const match = re.exec(source);
  if (!match) throw new Error(`Could not locate ${constName} in test/architecture-invariants.test.ts`);
  const map = {};
  for (const entry of match[1].matchAll(/"([^"]+)"\s*:\s*(\d+)/g)) {
    map[entry[1]] = Number(entry[2]);
  }
  return map;
}

function countAnyInFile(relPath) {
  const abs = join(ROOT, relPath);
  const parsed = parseSync(abs, readFileSync(abs, "utf8"));
  const serialized = JSON.stringify(parsed.program, (_, v) => (typeof v === "bigint" ? v.toString() : v));
  return (serialized.match(/"type":"TSAnyKeyword"/g) ?? []).length;
}

function main() {
  const asJson = process.argv.includes("--json");
  const invSrc = readFileSync(INVARIANTS_PATH, "utf8");
  const maxLocCaps = extractNumberMap(invSrc, "GRANDFATHERED_MAX_LOC");
  const anyCeilings = extractNumberMap(invSrc, "ANY_CEILING_BY_DIR");
  const suppressionCaps = extractNumberMap(invSrc, "GRANDFATHERED_SUPPRESSIONS");

  // 1. Monolith LOC audit
  const monoliths = [];
  for (const [file, cap] of Object.entries(maxLocCaps)) {
    const abs = join(ROOT, file);
    if (!existsSync(abs)) {
      monoliths.push({ file, liveLoc: 0, cap, delta: -cap, status: "deleted" });
      continue;
    }
    const liveLoc = readFileSync(abs, "utf8").split("\n").length;
    const delta = liveLoc - cap;
    const status = delta > 0 ? "breach" : delta < 0 ? "can-tighten" : "at-cap";
    monoliths.push({ file, liveLoc, cap, delta, status });
  }
  const tightenableMonoliths = monoliths
    .filter((m) => m.status === "can-tighten" || m.status === "deleted")
    .sort((a, b) => a.delta - b.delta);
  const breachedMonoliths = monoliths.filter((m) => m.status === "breach");
  const topReductionTargets = [...monoliths]
    .filter((m) => m.liveLoc > 0)
    .sort((a, b) => b.liveLoc - a.liveLoc)
    .slice(0, 10);

  // 2. docs/cli.md staleness check
  const cliDocCurrent = readFileSync(DOC_PATH, "utf8");
  const cliDocsUpToDate = cliDocCurrent.includes(MARKER) && render(cliDocCurrent) === cliDocCurrent;

  // 3. Explicit-any audit vs ceilings
  const prodFiles = globSync("{src,web/src,desktop}/**/*.{ts,tsx}", {
    cwd: ROOT,
    exclude: ["**/gen/**", "**/dist/**", "**/node_modules/**"],
  }).map((f) => f.replaceAll("\\", "/")).sort();

  const anyTotals = {};
  for (const dir of Object.keys(anyCeilings)) anyTotals[dir] = 0;
  for (const f of prodFiles) {
    const parts = f.split("/");
    const dir = parts[0] === "web" ? parts.slice(0, 3).join("/") : parts[0] === "desktop" ? "desktop" : parts.slice(0, 2).join("/");
    if (dir in anyTotals) anyTotals[dir] += countAnyInFile(f);
  }
  const anyAudit = Object.entries(anyCeilings).map(([dir, cap]) => ({
    dir,
    live: anyTotals[dir] ?? 0,
    cap,
    status: (anyTotals[dir] ?? 0) > cap ? "breach" : (anyTotals[dir] ?? 0) < cap ? "can-tighten" : "at-cap",
  }));

  // 4. Suppressions & oxlint baseline summary
  const allCode = globSync("{src,web/src,desktop,scripts}/**/*.{ts,tsx,js,mjs}", {
    cwd: ROOT,
    exclude: ["**/gen/**", "**/dist/**", "**/node_modules/**"],
  }).map((f) => f.replaceAll("\\", "/"));
  const supRe = /^(?:\*|\s|\/)*(?:oxlint-disable|eslint-disable|@ts-expect-error|@ts-ignore|@ts-nocheck)\b/m;
  let liveSuppressions = 0;
  for (const f of allCode) {
    const parsed = parseSync(join(ROOT, f), readFileSync(join(ROOT, f), "utf8"));
    for (const c of parsed.comments) {
      if (supRe.test(c.value)) liveSuppressions++;
    }
  }
  const suppressionCapTotal = Object.values(suppressionCaps).reduce((a, b) => a + b, 0);

  const baseline = existsSync(BASELINE_PATH)
    ? JSON.parse(readFileSync(BASELINE_PATH, "utf8"))
    : { noEmptyCatch: {}, noHardcodedTimeoutHack: {} };
  const emptyCatchCapTotal = Object.values(baseline.noEmptyCatch ?? {}).reduce((a, b) => a + b, 0);
  const timeoutZeroCapTotal = Object.values(baseline.noHardcodedTimeoutHack ?? {}).reduce((a, b) => a + b, 0);

  const scorecard = {
    cliDocs: { upToDate: cliDocsUpToDate, file: "docs/cli.md" },
    monoliths: {
      tracked: monoliths.length,
      breaches: breachedMonoliths,
      canTighten: tightenableMonoliths,
      topReductionTargets,
    },
    explicitAny: {
      totalLive: anyAudit.reduce((a, r) => a + r.live, 0),
      totalCap: anyAudit.reduce((a, r) => a + r.cap, 0),
      byDir: anyAudit,
    },
    hygieneRatchets: {
      suppressions: { live: liveSuppressions, cap: suppressionCapTotal },
      emptyCatchBaseline: { files: Object.keys(baseline.noEmptyCatch ?? {}).length, totalCap: emptyCatchCapTotal },
      timeoutZeroBaseline: { files: Object.keys(baseline.noHardcodedTimeoutHack ?? {}).length, totalCap: timeoutZeroCapTotal },
    },
  };

  if (asJson) {
    console.log(JSON.stringify(scorecard, null, 2));
    return;
  }

  const lines = [
    "# Etude GC & Entropy Audit",
    "",
    `- **CLI docs (\`docs/cli.md\`)**: ${cliDocsUpToDate ? "up to date" : "STALE — run `node scripts/gen-cli-docs.ts`"}`,
    `- **Grandfathered monoliths**: ${monoliths.length} tracked, ${breachedMonoliths.length} breached, ${tightenableMonoliths.length} ready to tighten`,
    `- **Explicit \`any\`**: ${scorecard.explicitAny.totalLive} live / ${scorecard.explicitAny.totalCap} cap`,
    `- **Lint/TS suppressions**: ${liveSuppressions} live / ${suppressionCapTotal} cap`,
    `- **Empty-catch ratchet**: ${emptyCatchCapTotal} grandfathered across ${scorecard.hygieneRatchets.emptyCatchBaseline.files} files`,
    `- **setTimeout(0) ratchet**: ${timeoutZeroCapTotal} grandfathered across ${scorecard.hygieneRatchets.timeoutZeroBaseline.files} files`,
    "",
    "## Top Monolith Reduction Targets",
    "",
    "| File | Live LOC | Cap | Status |",
    "| --- | ---: | ---: | --- |",
    ...topReductionTargets.map((m) => `| \`${m.file}\` | ${m.liveLoc} | ${m.cap} | ${m.status} |`),
  ];

  if (tightenableMonoliths.length) {
    lines.push(
      "",
      "## Monoliths Ready to Tighten",
      "",
      "| File | Live LOC | Cap | Savings |",
      "| --- | ---: | ---: | ---: |",
      ...tightenableMonoliths.slice(0, 15).map((m) => `| \`${m.file}\` | ${m.liveLoc} | ${m.cap} | ${Math.abs(m.delta)} LOC |`),
    );
  }

  const nonZeroAny = anyAudit.filter((a) => a.live > 0 || a.cap > 0);
  if (nonZeroAny.length) {
    lines.push(
      "",
      "## Explicit `any` Ceilings (Non-Zero)",
      "",
      "| Directory | Live | Cap | Status |",
      "| --- | ---: | ---: | --- |",
      ...nonZeroAny.map((a) => `| \`${a.dir}\` | ${a.live} | ${a.cap} | ${a.status} |`),
    );
  }

  console.log(lines.join("\n"));
}

main();
