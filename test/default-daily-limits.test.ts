import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, Etude, EtudeError } from "../src/core/engine.ts";
import { DEFAULT_PRESET } from "../src/core/model.ts";
import { AGENT_SETTINGS, agentSettingRefusal } from "../src/core/agent-guard.ts";
import { SCHEDULING, drain, receive, type Change } from "../src/core/sync/log.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { project, projectChanges } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";
import { draftOf, validate, type SettingsDraft } from "../web/src/components/settings-model.ts";
import { DEFAULT_AI } from "../src/core/ai.ts";

function tempDir(prefix: string) {
  return mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
}

function cli(dir: string) {
  return async (args: string[]) => {
    let out = "", err = "";
    const code = await run(args, {
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
      stdin: () => "",
      isTTY: false,
      env: { ETUDE_HOME: dir },
    });
    let json: any = null;
    try {
      json = JSON.parse(out);
    } catch {}
    return { code, out, err, json };
  };
}

test("default daily limits start at 20/200 and flow through configFor, deck(), queue, deckTree, defaultPreset, and /api/defaults", async (t) => {
  const dir = tempDir("etude-limits-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  assert.equal(DEFAULT_PRESET.newPerDay, 20);
  assert.equal(DEFAULT_PRESET.reviewsPerDay, 200);
  assert.equal(DEFAULT_SETTINGS.newPerDay, 20);
  assert.equal(DEFAULT_SETTINGS.reviewsPerDay, 200);
  assert.equal(e.settings().newPerDay, 20);
  assert.equal(e.settings().reviewsPerDay, 200);
  assert.equal(e.defaultPreset().newPerDay, 20);
  assert.equal(e.defaultPreset().reviewsPerDay, 200);

  for (let i = 0; i < 10; i++) {
    e.upsertItem({ id: `n${i}`, deck: "Biology", type: "basic", fields: { front: `Q${i}`, back: `A${i}` }, tags: [] });
  }
  // Make 6 cards due reviews in a second deck
  for (let i = 0; i < 6; i++) {
    e.upsertItem({ id: `r${i}`, deck: "History", type: "basic", fields: { front: `HQ${i}`, back: `HA${i}` }, tags: [] });
    const cid = e.item(`r${i}`).cards[0].id;
    e.rate(cid, 4, { at: new Date(Date.now() - 5 * 86400_000) });
    e.setDue([cid], new Date(Date.now() - 3600_000));
  }

  // Prime deckTree cache before updating settings
  assert.equal(e.deckTree().find((d) => d.name === "Biology")!.new, 10);
  assert.equal(e.deckTree().find((d) => d.name === "History")!.review, 6);

  const app = createApp(e);
  const beforeDefaults = await (await app.request("/api/defaults")).json();
  assert.equal(beforeDefaults.newPerDay, 20);
  assert.equal(beforeDefaults.reviewsPerDay, 200);

  e.updateSettings({ newPerDay: 4, reviewsPerDay: 3 });

  assert.equal(e.settings().newPerDay, 4);
  assert.equal(e.settings().reviewsPerDay, 3);
  assert.equal(e.defaultPreset().newPerDay, 4);
  assert.equal(e.defaultPreset().reviewsPerDay, 3);
  assert.equal(e.configFor("Biology").newPerDay, 4);
  assert.equal(e.configFor("Biology").reviewsPerDay, 3);

  const bio = e.deck("Biology");
  assert.equal(bio.resolved.newPerDay, 4);
  assert.equal(bio.inherited.newPerDay, 4);
  assert.equal(bio.presetBase.newPerDay, 4);
  assert.equal(bio.resolved.reviewsPerDay, 3);
  assert.equal(bio.inherited.reviewsPerDay, 3);
  assert.equal(bio.presetBase.reviewsPerDay, 3);

  assert.equal(e.counts({ deck: "Biology" }).new, 4);
  assert.equal(e.counts({ deck: "History" }).review, 3);
  assert.equal(e.deckTree().find((d) => d.name === "Biology")!.new, 4);
  assert.equal(e.deckTree().find((d) => d.name === "History")!.review, 3);

  const afterDefaults = await (await app.request("/api/defaults")).json();
  assert.equal(afterDefaults.newPerDay, 4);
  assert.equal(afterDefaults.reviewsPerDay, 3);

  // Zero is allowed and pauses new cards / reviews by default
  e.updateSettings({ newPerDay: 0, reviewsPerDay: 0 });
  assert.equal(e.counts({ deck: "Biology" }).new, 0);
  assert.equal(e.counts({ deck: "History" }).review, 0);
  assert.equal(e.deckTree().find((d) => d.name === "Biology")!.new, 0);
  assert.equal(e.deckTree().find((d) => d.name === "History")!.review, 0);
});

test("inheritance precedence: deck override > preset > parent deck > global settings default", async (t) => {
  const dir = tempDir("etude-limits-prec-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.updateSettings({ newPerDay: 12, reviewsPerDay: 90 });
  e.ensureDeck("Root");
  e.ensureDeck("Root::Child");
  e.ensureDeck("Root::Child::Leaf");
  e.savePreset({ id: "cram", name: "Cram", config: { newPerDay: 40 } });

  // Plain inheritance from global settings
  assert.equal(e.configFor("Root::Child::Leaf").newPerDay, 12);
  assert.equal(e.configFor("Root::Child::Leaf").reviewsPerDay, 90);

  // Parent deck overrides global settings
  e.updateDeck("Root", { config: { newPerDay: 25, reviewsPerDay: 150 } });
  assert.equal(e.configFor("Root::Child").newPerDay, 25);
  assert.equal(e.configFor("Root::Child").reviewsPerDay, 150);

  // Child preset overrides parent for newPerDay, inherits parent's reviewsPerDay
  e.updateDeck("Root::Child", { presetId: "cram" });
  const child = e.deck("Root::Child");
  assert.equal(child.presetBase.newPerDay, 25);
  assert.equal(child.inherited.newPerDay, 40);
  assert.equal(child.resolved.newPerDay, 40);
  assert.equal(child.resolved.reviewsPerDay, 150);

  // Deck's own override wins over preset and parent
  e.updateDeck("Root::Child", { config: { newPerDay: 5 } });
  assert.equal(e.configFor("Root::Child").newPerDay, 5);
  assert.equal(e.configFor("Root::Child::Leaf").newPerDay, 5);

  // Top-level deck with preset that doesn't set reviewsPerDay inherits global settings default
  e.ensureDeck("Solo");
  e.updateDeck("Solo", { presetId: "cram" });
  const solo = e.deck("Solo");
  assert.equal(solo.presetBase.newPerDay, 12);
  assert.equal(solo.resolved.newPerDay, 40);
  assert.equal(solo.resolved.reviewsPerDay, 90);
});

test("validation rejects negative, fractional, NaN, and non-numeric daily limits in engine and settings-model", async (t) => {
  const dir = tempDir("etude-limits-val-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "20" as any, null as any]) {
    assert.throws(
      () => e.updateSettings({ newPerDay: bad }),
      (err: unknown) => err instanceof EtudeError && /newPerDay must be a whole number, 0 or more/.test(err.message),
    );
    assert.throws(
      () => e.updateSettings({ reviewsPerDay: bad }),
      (err: unknown) => err instanceof EtudeError && /reviewsPerDay must be a whole number, 0 or more/.test(err.message),
    );
  }

  // settings-model draftOf fallback + validate
  const fallbackDraft = draftOf({ ai: DEFAULT_AI as any, dayStartHour: 4, learnAheadMinutes: 20 } as any);
  assert.equal(fallbackDraft.newPerDay, 20);
  assert.equal(fallbackDraft.reviewsPerDay, 200);
  assert.deepEqual(validate(fallbackDraft), {});

  const invalidDraft: SettingsDraft = { ...fallbackDraft, newPerDay: -3, reviewsPerDay: 2.5 };
  assert.deepEqual(validate(invalidDraft), {
    newPerDay: "A whole number, 0 or more",
    reviewsPerDay: "A whole number, 0 or more",
  });
  assert.deepEqual(validate({ ...fallbackDraft, newPerDay: Number.NaN, reviewsPerDay: 0 }), {
    newPerDay: "A whole number, 0 or more",
  });
});

test("CLI settings set/get/unset and preset defaults + agent guard", async (t) => {
  const dir = tempDir("etude-limits-cli-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runCli = cli(dir);

  const def0 = await runCli(["preset", "defaults"]);
  assert.equal(def0.code, 0, def0.err);
  assert.equal(def0.json.newPerDay, 20);
  assert.equal(def0.json.reviewsPerDay, 200);

  const set = await runCli(["settings", "set", "newPerDay=35", "reviewsPerDay=120"]);
  assert.equal(set.code, 0, set.err);
  assert.equal((await runCli(["settings", "get", "newPerDay"])).json.value, 35);
  assert.equal((await runCli(["settings", "get", "reviewsPerDay"])).json.value, 120);

  const def1 = await runCli(["preset", "defaults"]);
  assert.equal(def1.code, 0, def1.err);
  assert.equal(def1.json.newPerDay, 35);
  assert.equal(def1.json.reviewsPerDay, 120);

  const bad = await runCli(["settings", "set", "newPerDay=-5"]);
  assert.notEqual(bad.code, 0);

  const unset = await runCli(["settings", "unset", "newPerDay", "reviewsPerDay"]);
  assert.equal(unset.code, 0, unset.err);
  assert.equal((await runCli(["settings", "get", "newPerDay"])).json.value, 20);
  assert.equal((await runCli(["settings", "get", "reviewsPerDay"])).json.value, 200);

  // Agent guard allows both keys
  assert.ok(AGENT_SETTINGS.includes("newPerDay"));
  assert.ok(AGENT_SETTINGS.includes("reviewsPerDay"));
  assert.equal(agentSettingRefusal("newPerDay"), null);
  assert.equal(agentSettingRefusal("reviewsPerDay"), null);
});

test("Sync replicates newPerDay and reviewsPerDay between engines and ignores invalid remote values", async (t) => {
  const dir = tempDir("etude-limits-sync-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "home-a") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "home-b") });
  t.after(() => {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Daily limits must not trigger full scheduling replay in SCHEDULING
  assert.ok(!SCHEDULING.settings.includes("/value/newPerDay"));
  assert.ok(!SCHEDULING.settings.includes("/value/reviewsPerDay"));

  const shared = join(dir, "shared");
  syncFor(a).setup({ folder: shared });
  syncFor(b).setup({ folder: shared });

  const deliver = (from: Etude, to: Etude) => {
    drain(from.db);
    for (const r of from.db.all("SELECT id,body FROM sync_events ORDER BY id")) {
      receive(to.db, r.id, JSON.parse(r.body) as Change);
    }
    projectChanges(to);
  };

  a.updateSettings({ newPerDay: 45, reviewsPerDay: 150 });
  deliver(a, b);
  assert.equal(b.settings().newPerDay, 45);
  assert.equal(b.settings().reviewsPerDay, 150);
  assert.equal(b.defaultPreset().newPerDay, 45);
  assert.equal(b.defaultPreset().reviewsPerDay, 150);

  // Invalid remote values (negative, float, string) must be ignored during projection
  receive(b.db, "bad-limits-1", {
    v: 1,
    table: "settings",
    key: "settings",
    stamp: [Date.now() + 60_000, 0, "zz"],
    fields: {
      "/value/newPerDay": -10,
      "/value/reviewsPerDay": 12.5,
    },
  });
  project(b);
  assert.equal(b.settings().newPerDay, 45);
  assert.equal(b.settings().reviewsPerDay, 150);

  receive(b.db, "bad-limits-2", {
    v: 1,
    table: "settings",
    key: "settings",
    stamp: [Date.now() + 120_000, 0, "zz"],
    fields: {
      "/value/newPerDay": "50",
      "/value/reviewsPerDay": null,
    },
  });
  project(b);
  assert.equal(b.settings().newPerDay, 45);
  assert.equal(b.settings().reviewsPerDay, 150);
});
