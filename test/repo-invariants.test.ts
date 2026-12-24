import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { COMMANDS } from "../src/cli/registry.ts";
import "../src/cli/commands/index.ts";
import { cssParts } from "./helpers/read-css.ts";

const root = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const line = (source: string, index: number) => source.slice(0, index).split("\n").length;

test("CLI preview and confirmation require write classification; Notebook commands document output", () => {
  for (const cmd of COMMANDS) {
    const fix = (cmd.dryRun || cmd.confirm) && !cmd.writes ? "add writes: true so read-only MCP blocks writes"
      : cmd.name.startsWith("note ") && !cmd.output?.trim() ? "declare output and run node scripts/gen-cli-docs.ts" : null;
    if (!fix) continue;
    const dir = "src/cli/commands";
    for (const name of readdirSync(join(root, dir)).filter((n) => n.endsWith(".ts"))) {
      const file = `${dir}/${name}`, source = read(file);
      const index = source.indexOf(`name: "${cmd.name}"`);
      if (index >= 0) assert.fail(`${file}:${line(source, index)} etude ${cmd.name}: ${fix}`);
    }
    assert.fail(`src/cli/registry.ts:1 generated command etude ${cmd.name}: ${fix}`);
  }
});

test("the card host keeps every template iframe opaque, including srcDoc previews", () => {
  const file = "web/src/components/card-frame.tsx", source = read(file);
  const frames = [...source.matchAll(/<iframe\b[\s\S]*?\/>/g)];
  assert.ok(frames.length, `${file}:1 locate the card iframe and check its sandbox`);
  for (const frame of frames) {
    const tag = frame[0].replace(/\/\/[^\n]*/g, "");
    const fix = `${file}:${line(source, frame.index)} use sandbox="allow-scripts" only; no prop spreads or extra permissions`;
    assert.match(tag, /\ssandbox\s*=\s*(["'])allow-scripts\1/, fix);
    assert.doesNotMatch(tag, /\{\s*\.\.\./, fix);
  }
});

test("Notebook quotes and callouts use hairlines, not left accent bars", () => {
  const sheets = [...cssParts(), ...cssParts(join(root, "web/src/components/note-start.css"))];
  assert.ok(sheets.length > 2, "web/src/index.css:1 the app stylesheet's parts were not found");
  for (const sheet of sheets) {
    const file = relative(root, sheet.file).replaceAll("\\", "/");
    const css = sheet.css.replace(/\/\*[\s\S]*?\*\//g, (s) => s.replace(/[^\n]/g, " "));
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!rule[1].split(",").some((s) => /(?:\bblockquote|\.(?:ns|note)-callout)(?:\[[^\]]+\])*\s*$/.test(s))) continue;
      for (const decl of rule[2].matchAll(/\bborder-(?:left|inline-start)(?:-width)?\s*:[^;}]+/gi)) {
        const width = decl[0].match(/\b(\d+(?:\.\d+)?)px\b/i);
        if (width && Number(width[1]) > 1) {
          const at = rule.index + rule[1].length + 1 + decl.index;
          assert.fail(`${file}:${line(css, at)} replace ${decl[0]} with border: 1px solid var(--border)`);
        }
      }
    }
  }
});

test("Widget component rules use defined tokens rather than literal hex colors", () => {
  const file = "src/shared/widget-ui-css.ts", source = read(file);
  const defined = new Set([...source.matchAll(/(--ew-[\w-]+)\s*:/g)].map((m) => m[1]));
  for (const ref of source.matchAll(/var\(\s*(--ew-[\w-]+)\s*\)/g)) {
    assert.ok(defined.has(ref[1]), `${file}:${line(source, ref.index)} define ${ref[1]} in the widget palette or supply a fallback`);
  }
  // The theme palette and var() fallbacks also support standalone widgets without an app host.
  const rules = [...source.matchAll(/\.ew-[^{}]*\{([^{}]*)\}/g)];
  assert.ok(rules.length, `${file}:1 locate the Widget UI component rules`);
  for (const rule of rules) {
    const body = rule[1].replace(/var\(\s*--[\w-]+\s*,\s*#[\da-f]{3,8}\s*\)/gi, (s) => " ".repeat(s.length));
    const hex = /#[\da-f]{3,4}(?:[\da-f]{3,4})?\b/i.exec(body);
    if (hex) assert.fail(`${file}:${line(source, rule.index + rule[0].indexOf("{") + 1 + hex.index)} replace ${hex[0]} with a semantic var(--ew-…) token`);
  }
});
