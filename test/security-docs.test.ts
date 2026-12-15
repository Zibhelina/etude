import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("the documented QuickJS stack limit matches the runtime", () => {
  const sandbox = readFileSync(new URL("../src/core/sandbox.ts", import.meta.url), "utf8");
  const limit = sandbox.match(/runtime\.setMaxStackSize\((\d+)\s*\*\s*1024\)/);
  assert.ok(limit);
  for (const file of ["security.md", "custom-card-types.md"]) {
    const docs = readFileSync(new URL(`../site/docs/${file}`, import.meta.url), "utf8");
    assert.ok(docs.split("\n").some(line => line.includes("QuickJS") && line.includes(`**${limit[1]} KiB stack**`)), file);
  }
});
