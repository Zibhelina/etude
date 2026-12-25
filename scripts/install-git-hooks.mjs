#!/usr/bin/env node
/**
 * Installs a repository pre-commit hook combining optional privacy scanning
 * (`etude-privacy-guard --staged`, when available in PATH or ETUDE_PRIVACY_GUARD)
 * with fast Oxlint checks on staged JS/TS files.
 *
 * Refuses to overwrite an existing non-Etude pre-commit hook unless `--force` is passed.
 *
 * Usage:
 *   node scripts/install-git-hooks.mjs
 *   node scripts/install-git-hooks.mjs --dry-run
 *   node scripts/install-git-hooks.mjs --force
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MANAGED_MARKER = "# etude-managed-pre-commit";

const HOOK_CONTENT = `#!/usr/bin/env sh
${MANAGED_MARKER}
set -eu

# 1. Optional privacy guard when installed on the developer workstation.
GUARD_BIN="\${ETUDE_PRIVACY_GUARD:-}"
if [ -z "$GUARD_BIN" ] && command -v etude-privacy-guard >/dev/null 2>&1; then
  GUARD_BIN="$(command -v etude-privacy-guard)"
fi
if [ -n "$GUARD_BIN" ] && [ -x "$GUARD_BIN" ]; then
  "$GUARD_BIN" --staged
fi

# 2. Fast Oxlint check on staged JS/TS files (NUL-delimited for space-safe paths; ignores excluded files cleanly).
node -e '
const { execFileSync } = require("node:child_process");
const raw = execFileSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACM", "-z"]);
const files = raw
  .toString("utf8")
  .split("\\0")
  .filter((f) => f && /\\.(ts|tsx|js|jsx|mjs|cjs)$/.test(f));
if (!files.length) process.exit(0);
const npx = process.platform === "win32" ? "npx.cmd" : "npx";
execFileSync(npx, ["--no-install", "oxlint", "--deny-warnings", "--no-error-on-unmatched-pattern", "--", ...files], {
  stdio: "inherit",
});
'
`;

function main() {
  const dryRun = process.argv.includes("--dry-run");
  const force = process.argv.includes("--force");
  const hooksDirRaw = execFileSync("git", ["rev-parse", "--git-path", "hooks"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
  const hooksDir = resolve(ROOT, hooksDirRaw);
  const hookPath = join(hooksDir, "pre-commit");

  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, "utf8");
    if (!existing.includes(MANAGED_MARKER) && !force) {
      console.error(
        `Refusing to overwrite existing custom pre-commit hook at ${hookPath}. Re-run with --force to replace it or chain the checks manually.`,
      );
      process.exit(1);
    }
  }

  if (dryRun) {
    console.log(`Would write executable pre-commit hook to: ${hookPath}`);
    console.log("---");
    console.log(HOOK_CONTENT);
    return;
  }

  mkdirSync(hooksDir, { recursive: true });
  writeFileSync(hookPath, HOOK_CONTENT, "utf8");
  chmodSync(hookPath, 0o755);
  console.log(`Installed pre-commit hook at ${hookPath}`);
}

main();
