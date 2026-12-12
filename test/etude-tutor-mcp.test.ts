import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import { Etude } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { installBundledSkill, listBundledSkills, readBundledSkill, resolveSkillInstallDir, tutorPromptText } from "../src/core/skills.ts";
import { etudimGuide, renderEtudimHtml, validateEtudimSpec } from "../src/core/etudim.ts";
import { parseInvocation, run } from "../src/cli/run.ts";

const CLI = join(import.meta.dirname, "..", "src", "cli", "main.ts");

function runCli(argv: string[], opts: { home: string; stdin?: string; env?: Record<string, string | undefined> }) {
  let out = "";
  let err = "";
  const io = {
    stdout: (s: string) => (out += s),
    stderr: (s: string) => (err += s),
    stdin: () => opts.stdin ?? "",
    isTTY: false,
    env: { ...process.env, ETUDE_HOME: opts.home, ...opts.env },
  };
  return run(argv, io).then((code) => ({ code, out, err }));
}

function runMcp(home: string, db: string, flags: string[], messages: object[]) {
  const res = spawnSync(process.execPath, [CLI, "--db", db, "mcp", ...flags], {
    input: messages.map((m) => JSON.stringify(m)).join("\n") + "\n",
    encoding: "utf8",
    env: { ...process.env, ETUDE_HOME: home },
    timeout: 30_000,
  });
  assert.equal(res.status, 0, res.stderr);
  return res.stdout
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("bundled skills discovery, frontmatter stripping, and safe installation", (t) => {
  const skills = listBundledSkills();
  const names = skills.map((s) => s.name);
  assert.ok(names.includes("etude"), "bundled skills must include etude");
  assert.ok(names.includes("etude-tutor"), "bundled skills must include etude-tutor");

  const tutor = readBundledSkill("etude-tutor");
  assert.ok(tutor);
  assert.equal(tutor.name, "etude-tutor");
  assert.ok(tutor.description.length > 20);
  assert.match(tutor.raw, /^---\nname: etude-tutor\n/);

  const prompt = tutorPromptText();
  assert.ok(!prompt.startsWith("---"), "tutorPromptText must strip YAML frontmatter");
  assert.match(prompt, /Etudim/);
  assert.match(prompt, /```widget/);
  assert.match(prompt, /```answer/);

  // Path traversal and unknown names are rejected cleanly.
  assert.equal(readBundledSkill("../package.json"), null);
  assert.equal(readBundledSkill("does-not-exist"), null);

  const dir = mkdtempSync(join(tmpdir(), "etude-skill-inst-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const destTutor = join(dir, "custom", "etude-tutor");
  const installed = installBundledSkill("etude-tutor", destTutor);
  assert.equal(installed.name, "etude-tutor");
  assert.deepEqual(installed.files, ["SKILL.md"]);
  assert.equal(readFileSync(join(destTutor, "SKILL.md"), "utf8"), tutor.raw);

  // Refuses overwrite without --force, succeeds with force: true.
  assert.throws(() => installBundledSkill("etude-tutor", destTutor), /already installed/);
  const forced = installBundledSkill("etude-tutor", destTutor, { force: true });
  assert.deepEqual(forced.files, ["SKILL.md"]);

  // Installing `etude` copies SKILL.md and references/.
  const destEtude = join(dir, "etude");
  const instEtude = installBundledSkill("etude", destEtude);
  assert.ok(instEtude.files.includes("SKILL.md"));
  assert.ok(instEtude.files.includes("references/notes.md"));
  assert.ok(existsSync(join(destEtude, "references", "notes.md")));

  // Symlink protection: refuse to overwrite a symlinked SKILL.md or target dir even with force: true.
  const externalFile = join(dir, "outside-secret.md");
  writeFileSync(externalFile, "ORIGINAL_SECRET_CONTENT", "utf8");
  const symlinkDir = join(dir, "sym-skill");
  mkdirSync(symlinkDir, { recursive: true });
  symlinkSync(externalFile, join(symlinkDir, "SKILL.md"));
  assert.throws(() => installBundledSkill("etude-tutor", symlinkDir, { force: true }), /symbolic link/i);
  assert.equal(readFileSync(externalFile, "utf8"), "ORIGINAL_SECRET_CONTENT");

  const linkedTargetDir = join(dir, "linked-dir");
  symlinkSync(destTutor, linkedTargetDir);
  assert.throws(() => installBundledSkill("etude-tutor", linkedTargetDir, { force: true }), /symbolic link/i);

  // Named target resolution.
  assert.equal(resolveSkillInstallDir("claude", "etude-tutor", dir), join(dir, ".claude", "skills", "etude-tutor"));
  assert.equal(resolveSkillInstallDir("codex", "etude-tutor", dir), join(dir, ".codex", "skills", "etude-tutor"));
  assert.equal(resolveSkillInstallDir("hermes", "etude-tutor", dir), join(dir, ".hermes", "skills", "etude-tutor"));
  assert.equal(resolveSkillInstallDir("antigravity", "etude-tutor", dir), join(dir, ".gemini", "antigravity", "skills", "etude-tutor"));
  assert.equal(resolveSkillInstallDir("agents", "etude-tutor", dir), join(dir, ".agents", "skills", "etude-tutor"));
});

test("CLI: etude skill list, show, and install (plus user-only guard)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-skill-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const listed = await runCli(["skill", "list"], { home: dir });
  assert.equal(listed.code, 0, listed.err);
  const parsedList = JSON.parse(listed.out) as { skills: { name: string }[] };
  assert.ok(parsedList.skills.some((s) => s.name === "etude-tutor"));

  const shownJson = await runCli(["skill", "show", "etude-tutor"], { home: dir });
  assert.equal(shownJson.code, 0, shownJson.err);
  const shown = JSON.parse(shownJson.out);
  assert.equal(shown.name, "etude-tutor");
  assert.match(shown.content, /Etude Tutor/);

  const shownRaw = await runCli(["skill", "show", "etude-tutor", "--raw"], { home: dir });
  assert.equal(shownRaw.code, 0, shownRaw.err);
  assert.match(shownRaw.out, /^---\nname: etude-tutor/);

  const customTarget = join(dir, "my-skills");
  const inst = await runCli(["skill", "install", "etude-tutor", "--target", customTarget], { home: dir });
  assert.equal(inst.code, 0, inst.err);
  const instJson = JSON.parse(inst.out);
  assert.equal(instJson.installed, true);
  assert.equal(instJson.dir, join(customTarget, "etude-tutor"));
  assert.ok(existsSync(join(customTarget, "etude-tutor", "SKILL.md")));

  // Installing again without --force fails with conflict (exit 5); with --force succeeds.
  const again = await runCli(["skill", "install", "etude-tutor", "--target", customTarget], { home: dir });
  assert.equal(again.code, 5);
  const forced = await runCli(["skill", "install", "etude-tutor", "--target", customTarget, "--force"], { home: dir });
  assert.equal(forced.code, 0, forced.err);

  // Named target uses HOME.
  const fakeHome = join(dir, "fake-home");
  const claudeInst = await runCli(["skill", "install", "etude-tutor", "--target", "claude"], {
    home: dir,
    env: { HOME: fakeHome },
  });
  assert.equal(claudeInst.code, 0, claudeInst.err);
  assert.ok(existsSync(join(fakeHome, ".claude", "skills", "etude-tutor", "SKILL.md")));

  // Security guard: Ask Etude and MCP allow `skill list`/`skill show`, refuse `skill install`.
  const invList = parseInvocation(["skill", "list"])!;
  const invShow = parseInvocation(["skill", "show", "etude-tutor"])!;
  const invInstall = parseInvocation(["skill", "install", "etude-tutor", "--target", "claude"])!;
  assert.equal(agentRefusal({ cmd: invList.cmd, values: invList.values, named: invList.named, attachmentDir: dir }), null);
  assert.equal(agentRefusal({ cmd: invShow.cmd, values: invShow.values, named: invShow.named, attachmentDir: dir }), null);
  assert.ok(agentRefusal({ cmd: invInstall.cmd, values: invInstall.values, named: invInstall.named, attachmentDir: dir }));
  assert.equal(mcpRefusal(invList.cmd, invList.values, invList.named), null);
  assert.equal(mcpRefusal(invShow.cmd, invShow.values, invShow.named), null);
  assert.ok(mcpRefusal(invInstall.cmd, invInstall.values, invInstall.named));
});

test("etudim core + CLI: guide, validate, render (etude-hosted, standalone, script, --out, --note)", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-etudim-"));
  const db = join(dir, "etude.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  assert.match(etudimGuide("all"), /Etudim/);
  assert.match(etudimGuide("scene"), /EtudeManimWidgets/);
  assert.match(etudimGuide("scene"), /EtudeWidgets/);

  const validManim = validateEtudimSpec({
    kind: "equation",
    title: "Euler </script> <title>",
    steps: [{ latex: "e^{i\\pi} + 1 = 0" }],
  });
  assert.deepEqual(validManim, { ok: true, kind: "equation", engine: "manim", errors: [] });

  const validBase = validateEtudimSpec({
    kind: "tree",
    title: "BST",
    root: { label: "8", children: [{ label: "3" }, { label: "10" }] },
  });
  assert.deepEqual(validBase, { ok: true, kind: "tree", engine: "base", errors: [] });

  const invalid = validateEtudimSpec({ kind: "equation", title: "Bad", steps: [] });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.engine, "manim");
  assert.ok(invalid.errors.length >= 1);

  // Hosted Manim render is compact, includes prefers-color-scheme light accents, and properly escapes </script and title HTML.
  const hosted = renderEtudimHtml({
    spec: { kind: "equation", title: "Euler </script><img onerror=1>", steps: [{ latex: "a^2+b^2=c^2" }] },
    mode: "etude-hosted",
  });
  assert.equal(hosted.mode, "etude-hosted");
  assert.equal(hosted.engine, "manim");
  assert.equal(hosted.kind, "equation");
  assert.ok(hosted.bytes < 6000, `expected compact hosted HTML (<6KB), got ${hosted.bytes}`);
  assert.match(hosted.html, /<script src="\/etude-widgets\/manim-runtime\.js"><\/script>/);
  assert.match(hosted.html, /@media\(prefers-color-scheme:light\)[\s\S]*--ew-blue:#2563a8/);
  assert.match(hosted.html, /<title>Euler &lt;\/script&gt;&lt;img onerror=1&gt;<\/title>/);
  assert.doesNotMatch(hosted.html, /Euler <\/script>/);

  // Hosted base engine (trace / tree / plot) includes full buildWidgetLookCss (.ew-code-line, .ew-stepper, --ew-blue-bg).
  const hostedTrace = renderEtudimHtml({
    spec: {
      kind: "trace",
      title: "Swap",
      code: ["let t = a;", "a = b;"],
      steps: [{ line: 1, state: [{ key: "t", value: 1, tone: "blue" }] }],
    },
    mode: "etude-hosted",
  });
  assert.equal(hostedTrace.engine, "base");
  assert.ok(hostedTrace.html.includes('id="etude-widget-ui-kit"'));
  assert.ok(hostedTrace.html.includes(".ew-code-line"));
  assert.ok(hostedTrace.html.includes(".ew-stepper"));
  assert.ok(hostedTrace.html.includes("--ew-blue-bg"));

  // Standalone base render inlines buildWidgetLookCss + ETUDE_WIDGETS_RUNTIME_JS and contains valid JS.
  const standaloneBase = renderEtudimHtml({
    spec: { kind: "tree", title: "Heap", root: { label: "1" } },
    mode: "standalone",
  });
  assert.equal(standaloneBase.mode, "standalone");
  assert.equal(standaloneBase.engine, "base");
  assert.ok(standaloneBase.html.includes('id="etude-widget-ui-kit"'));
  assert.ok(standaloneBase.html.includes("EtudeWidgets"));

  // Standalone Manim render inlines manim-runtime.js.
  const standaloneManim = renderEtudimHtml({
    spec: { kind: "equation", title: "Euler", steps: [{ latex: "e^{i\\pi}+1=0" }] },
    mode: "standalone",
  });
  assert.equal(standaloneManim.engine, "manim");
  assert.ok(standaloneManim.bytes > 500_000, "standalone Manim HTML should inline manim-runtime.js");
  assert.ok(standaloneManim.html.includes("EtudeManimWidgets"));

  // Custom script render safely JSON-encodes script source so HTML5 double-escaped states (<!-- <script></script>) cannot break out.
  const custom = renderEtudimHtml({
    script: 'const x = "<!-- <script></script>"; root.textContent = x;',
    title: "Custom",
    mode: "etude-hosted",
    engine: "base",
  });
  assert.equal(custom.kind, "custom");
  const bootMatch = /<script>((?:(?!<\/script>)[\s\S])*)<\/script><\/body>/.exec(custom.html);
  assert.ok(bootMatch);
  assert.doesNotMatch(bootMatch[1], /<!--/);
  assert.doesNotMatch(bootMatch[1], /<script/i);
  assert.doesNotMatch(bootMatch[1], /<\/script/i);
  assert.doesNotThrow(() => new vm.Script(bootMatch[1]));

  // CLI rejects `--out -` and whitespace-only `--out` without creating any file.
  const dashOut = await runCli(["--db", db, "etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", "-"], { home: dir });
  assert.equal(dashOut.code, 2);
  const blankOut = await runCli(["--db", db, "etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", "   "], { home: dir });
  assert.equal(blankOut.code, 2);

  // Ask Etude pre-flight guard rejects `--out -`, `--out " "`, and `--script /outside/file`, while allowing inline JS with HTML tags.
  const invAskDash = parseInvocation(["etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", "-"])!;
  assert.ok(agentRefusal({ cmd: invAskDash.cmd, values: invAskDash.values, named: invAskDash.named, attachmentDir: dir }));
  const invAskBlank = parseInvocation(["etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", " "])!;
  assert.ok(agentRefusal({ cmd: invAskBlank.cmd, values: invAskBlank.values, named: invAskBlank.named, attachmentDir: dir }));
  const invAskOutsideScript = parseInvocation(["etudim", "render", "--script", "/outside/secret.js"])!;
  assert.ok(agentRefusal({ cmd: invAskOutsideScript.cmd, values: invAskOutsideScript.values, named: invAskOutsideScript.named, attachmentDir: dir }));
  const invAskInlineJs = parseInvocation(["etudim", "render", "--script", 'root.innerHTML = "<div class=ew-frame>ok</div>";'])!;
  assert.equal(agentRefusal({ cmd: invAskInlineJs.cmd, values: invAskInlineJs.values, named: invAskInlineJs.named, attachmentDir: dir }), null);

  // CLI: guide, validate, render (--out and --note).
  const g = await runCli(["etudim", "guide", "--section", "scene", "--raw"], { home: dir });
  assert.equal(g.code, 0, g.err);
  assert.match(g.out, /EtudeManimWidgets/);

  const vOk = await runCli(["etudim", "validate", '{"kind":"plot","title":"Cost","mark":"line","series":[{"name":"A","data":[{"x":1,"y":2}]}]}'], { home: dir });
  assert.equal(vOk.code, 0, vOk.err);
  assert.deepEqual(JSON.parse(vOk.out), { ok: true, kind: "plot", engine: "base", errors: [] });

  const vBad = await runCli(["etudim", "validate", '{"kind":"tree","title":""}'], { home: dir });
  assert.equal(vBad.code, 4);
  assert.equal(JSON.parse(vBad.out).ok, false);

  // Render to disk with --out using a spec file.
  const specFile = join(dir, "eq.json");
  const outHtml = join(dir, "out", "eq.html");
  writeFileSync(specFile, JSON.stringify({ kind: "equation", title: "Pythagoras", steps: [{ latex: "a^2+b^2=c^2" }] }));
  const rOut = await runCli(["--db", db, "etudim", "render", specFile, "--out", outHtml], { home: dir });
  assert.equal(rOut.code, 0, rOut.err);
  assert.ok(existsSync(outHtml));
  assert.match(readFileSync(outHtml, "utf8"), /manim-runtime\.js/);

  // Render directly into Notebook web file with --note and --parent.
  const e0 = await Etude.open(db, { home: dir });
  const folder = e0.notes.create({ title: "Visuals", kind: "folder" });
  e0.close();

  const rNote = await runCli(
    ["--db", db, "etudim", "render", specFile, "--note", "Pythagoras Interactive", "--parent", "Visuals"],
    { home: dir },
  );
  assert.equal(rNote.code, 0, rNote.err);
  const noteOut = JSON.parse(rNote.out);
  assert.equal(noteOut.note.title, "Pythagoras Interactive");
  assert.equal(noteOut.note.kind, "web");
  assert.equal(noteOut.note.parentId, folder.id);

  const e1 = await Etude.open(db, { home: dir });
  try {
    const saved = e1.notes.resolve("Visuals/Pythagoras Interactive");
    assert.equal(saved.kind, "web");
    assert.match(saved.content ?? "", /manim-runtime\.js/);
  } finally {
    e1.close();
  }
});

test("MCP stdio: etudim tool, prompts/list+get, resources/list+read, read-only & security guards", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-mcp-tutor-"));
  const db = join(dir, "etude.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const e = await Etude.open(db, { home: dir });
  e.close();

  const replies = runMcp(dir, db, [], [
    { jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
    { jsonrpc: "2.0", id: 1, method: "prompts/list", params: {} },
    { jsonrpc: "2.0", id: 2, method: "prompts/get", params: { name: "etude-tutor" } },
    { jsonrpc: "2.0", id: 3, method: "prompts/get", params: { name: "etude-tutor", arguments: { topic: "Eigenvalues", level: "intro", deck: "Linear Algebra" } } },
    { jsonrpc: "2.0", id: 4, method: "prompts/get", params: { name: "no-such-prompt" } },
    { jsonrpc: "2.0", id: 5, method: "resources/list", params: {} },
    { jsonrpc: "2.0", id: 6, method: "resources/read", params: { uri: "etude://skills/etude-tutor" } },
    { jsonrpc: "2.0", id: 7, method: "resources/read", params: { uri: "etude://skills/etude" } },
    { jsonrpc: "2.0", id: 8, method: "resources/read", params: { uri: "etude://etudim/guide" } },
    { jsonrpc: "2.0", id: 9, method: "resources/read", params: { uri: "etude://skills/nope" } },
    { jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "etudim", arguments: { action: "guide", section: "scene" } } },
    { jsonrpc: "2.0", id: 11, method: "tools/call", params: { name: "etudim", arguments: { action: "validate", spec: { kind: "surface3d", title: "Saddle", expr: "x^2 - y^2" } } } },
    { jsonrpc: "2.0", id: 12, method: "tools/call", params: { name: "etudim", arguments: { action: "render", spec: { kind: "equation", title: "Euler", steps: [{ latex: "e^{i\\pi}+1=0" }] } } } },
    { jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "etudim", arguments: { action: "render", spec: { kind: "equation", title: "Euler", steps: [{ latex: "e^{i\\pi}+1=0" }] }, save_note: { title: "Euler Visual" } } } },
    { jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "etudim", arguments: { action: "render", script: "root.textContent='x'", out: join(dir, "nope.html") } } },
    { jsonrpc: "2.0", id: 15, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["skill", "install", "etude-tutor", "--target", dir] } } },
    { jsonrpc: "2.0", id: 16, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", join(dir, "nope2.html")] } } },
    { jsonrpc: "2.0", id: 17, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["skill", "list"] } } },
  ]);

  // Capabilities + instructions
  assert.deepEqual(replies[0].result.capabilities, {
    tools: { listChanged: false },
    prompts: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
  });
  assert.match(replies[0].result.instructions, /\betudim\b/);
  assert.match(replies[0].result.instructions, /\betude-tutor\b/);

  // prompts/list + prompts/get
  assert.equal(replies[1].result.prompts.length, 1);
  assert.equal(replies[1].result.prompts[0].name, "etude-tutor");
  assert.equal(replies[2].result.messages[0].role, "user");
  assert.equal(replies[2].result.messages[0].content.text, tutorPromptText());
  assert.match(replies[3].result.messages[0].content.text, /Topic: Eigenvalues/);
  assert.match(replies[3].result.messages[0].content.text, /Level: intro/);
  assert.match(replies[3].result.messages[0].content.text, /Deck: Linear Algebra/);
  assert.equal(replies[4].error.code, -32602);

  // resources/list + resources/read
  const uris = replies[5].result.resources.map((r: { uri: string }) => r.uri);
  assert.deepEqual(uris, ["etude://skills/etude-tutor", "etude://skills/etude", "etude://etudim/guide"]);
  assert.equal(replies[6].result.contents[0].mimeType, "text/markdown");
  assert.match(replies[6].result.contents[0].text, /name: etude-tutor/);
  assert.match(replies[7].result.contents[0].text, /name: etude/);
  assert.match(replies[8].result.contents[0].text, /Etudim/);
  assert.equal(replies[9].error.code, -32602);

  // etudim tool calls
  assert.equal(replies[10].result.isError, false);
  assert.match(replies[10].result.content[0].text, /EtudeManimWidgets/);

  assert.equal(replies[11].result.isError, false);
  assert.deepEqual(JSON.parse(replies[11].result.content[0].text), { ok: true, kind: "surface3d", engine: "manim", errors: [] });

  assert.equal(replies[12].result.isError, false);
  const rendered = JSON.parse(replies[12].result.content[0].text);
  assert.equal(rendered.mode, "etude-hosted");
  assert.equal(rendered.engine, "manim");
  assert.match(rendered.html, /manim-runtime\.js/);

  assert.equal(replies[13].result.isError, false, replies[13].result.content[0].text);
  const savedRes = JSON.parse(replies[13].result.content[0].text);
  assert.equal(savedRes.saved, true);
  assert.equal(savedRes.note.title, "Euler Visual");
  assert.equal(savedRes.note.kind, "web");

  // Disk writes & skill install refused over MCP; skill list allowed.
  assert.equal(replies[14].result.isError, true);
  assert.equal(replies[15].result.isError, true);
  assert.equal(replies[16].result.isError, true);
  assert.equal(replies[17].result.isError, false);
  assert.ok(!existsSync(join(dir, "nope.html")));
  assert.ok(!existsSync(join(dir, "nope2.html")));

  // Verify saved web note exists in SQLite.
  const e2 = await Etude.open(db, { home: dir });
  try {
    const n = e2.notes.resolve("Euler Visual");
    assert.equal(n.kind, "web");
    assert.match(n.content ?? "", /manim-runtime\.js/);
  } finally {
    e2.close();
  }

  // --read-only refuses etudim save_note, `--out " "`, and local file reads via `--script` / `--script-file` / `<source>` even with `--dry-run`.
  const secretFile = join(dir, "top-secret.txt");
  writeFileSync(secretFile, "SUPER_SECRET_LEAK_TOKEN_98765", "utf8");
  const ro = runMcp(dir, db, ["--read-only"], [
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "etudim", arguments: { action: "validate", spec: { kind: "tree", title: "T", root: { label: "A" } } } } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "etudim", arguments: { action: "render", spec: { kind: "tree", title: "T", root: { label: "A" } } } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "etudim", arguments: { action: "render", spec: { kind: "tree", title: "T", root: { label: "A" } }, save_note: { title: "Blocked" } } } },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["etudim", "render", "--dry-run", "--script", secretFile] } } },
    { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["etudim", "render", "--dry-run", "--script-file", secretFile] } } },
    { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["etudim", "validate", secretFile] } } },
    { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", " "] } } },
    { jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "etude_run", arguments: { argv: ["etudim", "render", '{"kind":"tree","title":"T","root":{"label":"A"}}', "--out", "-"] } } },
  ]);
  assert.equal(ro[0].result.isError, false);
  assert.equal(ro[1].result.isError, false);
  assert.equal(ro[2].result.isError, true);
  assert.match(ro[2].result.content[0].text, /read-only/);
  for (const idx of [3, 4, 5, 6, 7]) {
    assert.equal(ro[idx].result.isError, true, `expected MCP refusal for request index ${idx}: ${ro[idx].result.content[0].text}`);
    assert.doesNotMatch(ro[idx].result.content[0].text, /SUPER_SECRET_LEAK_TOKEN_98765/);
  }
});

test("AgentProfile tutor flag: persistence, CLI --tutor/--no-tutor, systemPrompt & acpContext injection", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-tutor-profile-"));
  const db = join(dir, "etude.db");
  const e = await Etude.open(db, { home: dir });
  let closed = false;
  t.after(() => {
    if (!closed) e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Off by default and omitted on stored profiles.
  assert.equal("tutor" in e.agentProfile("minimi"), false);
  const plain = e.addAgentProfile({ name: "Plain" });
  assert.equal("tutor" in plain, false);

  // Validation rejects non-boolean tutor.
  assert.throws(() => e.addAgentProfile({ name: "Bad", tutor: "yes" as any }), /tutor must be true or false/);

  // Persists true and omits when turned back to false.
  const tutor = e.addAgentProfile({ name: "Socrates", tutor: true });
  assert.equal(tutor.tutor, true);
  assert.equal(e.agentProfile("socrates").tutor, true);

  const dup = e.duplicateAgentProfile("socrates");
  assert.equal(dup.tutor, true);

  const turnedOff = e.editAgentProfile("socrates", { tutor: false });
  assert.equal("tutor" in turnedOff, false);
  assert.equal("tutor" in e.agentProfile("socrates"), false);

  // CLI --tutor / --no-tutor.
  const addCli = await runCli(["--db", db, "agents", "add", "Mentor", "--tutor"], { home: dir });
  assert.equal(addCli.code, 0, addCli.err);
  assert.equal(JSON.parse(addCli.out).tutor, true);

  const editOff = await runCli(["--db", db, "agents", "edit", "mentor", "--no-tutor"], { home: dir });
  assert.equal(editOff.code, 0, editOff.err);
  assert.equal("tutor" in JSON.parse(editOff.out), false);

  const editOn = await runCli(["--db", db, "agents", "edit", "mentor", "--tutor"], { home: dir });
  assert.equal(editOn.code, 0, editOn.err);
  assert.equal(JSON.parse(editOn.out).tutor, true);

  const bothErr = await runCli(["--db", db, "agents", "edit", "mentor", "--tutor", "--no-tutor"], { home: dir });
  assert.equal(bothErr.code, 2);

  // systemPrompt and acpContext injection checks.
  const a = agentFor(e) as any;
  const plainProfile = e.agentProfile("plain");
  const mentorProfile = e.agentProfile("mentor");

  const sysPlain: string = await a.systemPrompt(undefined, "custom:m", plainProfile);
  assert.doesNotMatch(sysPlain, /<etude-tutor>/);

  const sysTutor: string = await a.systemPrompt(undefined, "custom:m", mentorProfile);
  assert.match(sysTutor, /<etude-tutor>/);
  assert.ok(sysTutor.includes(tutorPromptText()));

  const acpPlain: string = a.acpContext(undefined, "etude", plainProfile, undefined, undefined, true);
  assert.doesNotMatch(acpPlain, /<etude-tutor>/);
  assert.doesNotMatch(acpPlain, /Etude Tutor mode is active/);

  const acpFresh: string = a.acpContext(undefined, "etude", mentorProfile, undefined, undefined, true);
  assert.match(acpFresh, /<etude-tutor>/);
  assert.ok(acpFresh.includes(tutorPromptText()));

  const acpFollowUp: string = a.acpContext(undefined, "etude", mentorProfile, undefined, undefined, false);
  assert.doesNotMatch(acpFollowUp, /<etude-tutor>/);
  assert.match(acpFollowUp, /Etude Tutor mode is active for this profile\./);

  // Session-aware acpContext: sends full <etude-tutor> on the first non-slash turn even when fresh=false (e.g. turn 1 was a slash command or tutor was toggled mid-session), then short reminder after.
  const sidSlash = "acp-sess-after-slash";
  const afterSlash: string = a.acpContext(undefined, "etude", mentorProfile, undefined, undefined, { fresh: false, sessionId: sidSlash });
  assert.match(afterSlash, /<etude-tutor>/);
  const laterTurn: string = a.acpContext(undefined, "etude", mentorProfile, undefined, undefined, { fresh: false, sessionId: sidSlash });
  assert.doesNotMatch(laterTurn, /<etude-tutor>/);
  assert.match(laterTurn, /Etude Tutor mode is active for this profile\./);

  const sidMidToggle = "acp-sess-mid-toggle";
  const beforeToggle: string = a.acpContext(undefined, "etude", plainProfile, undefined, undefined, { fresh: true, sessionId: sidMidToggle });
  assert.doesNotMatch(beforeToggle, /<etude-tutor>/);
  const afterToggle: string = a.acpContext(undefined, "etude", mentorProfile, undefined, undefined, { fresh: false, sessionId: sidMidToggle });
  assert.match(afterToggle, /<etude-tutor>/);
  const afterToggle2: string = a.acpContext(undefined, "etude", mentorProfile, undefined, undefined, { fresh: false, sessionId: sidMidToggle });
  assert.doesNotMatch(afterToggle2, /<etude-tutor>/);
  assert.match(afterToggle2, /Etude Tutor mode is active for this profile\./);

  // Minimi `tutor: true` persists cleanly across closing and reopening the collection.
  e.editAgentProfile("minimi", { tutor: true });
  assert.equal(e.agentProfile("minimi").tutor, true);
  e.close();
  closed = true;
  const reopened = await Etude.open(db, { home: dir });
  try {
    assert.equal(reopened.agentProfile("minimi").tutor, true);
    reopened.editAgentProfile("minimi", { tutor: false });
    assert.equal("tutor" in reopened.agentProfile("minimi"), false);
  } finally {
    reopened.close();
  }
});
