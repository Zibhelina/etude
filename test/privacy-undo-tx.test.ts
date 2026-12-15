import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run } from "../src/cli/run.ts";
import { agentFor } from "../src/core/agent.ts";
import { createSnapshot } from "../src/core/agent-snapshots.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-privacy-"));
  const e = await Etude.open(join(home, "collection.db"), { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

test("Ask undo restores normal settings but keeps device permissions and both revocation generations", async (t) => {
  const e = await collection(t);
  const agent = agentFor(e);
  const chat = agent.createConversation();
  e.updateSettings({ sounds: true, privacy: { errorReports: true, usageStats: true } });
  const file = createSnapshot(e.db.sql, agent.snapshotDir, chat.id);
  agent.store.saveReply(chat.id, { text: "Changed", items: [], llm: [], model: "test", ms: 1, changed: true }, file);
  e.updateSettings({ sounds: false, privacy: { errorReports: false, usageStats: false } });
  e.updateSettings({ privacy: { usageStats: false } });
  assert.equal(e.settings().sounds, false);
  agent.undo(chat.id);
  assert.equal(e.settings().sounds, true);
  assert.deepEqual(e.settings().privacy, { errorReports: false, usageStats: false });
  assert.deepEqual(e.db.setting("telemetry_revocations", null), { errors: 1, usage: 2 });
});

for (const source of ["HTTP", "CLI"]) {
  test(`${source} settings edit keeps a second writer's usage opt-out`, async (t) => {
    const e = await collection(t);
    const other = await Etude.open(e.path, { home: e.home });
    try {
      const app = createApp(e);
      assert.equal(e.settings().privacy.usageStats, true);
      // Commit immediately before the first writer acquires its lock, or before an unprotected write.
      let committed = false;
      const revoke = () => {
        if (committed) return;
        other.updateSettings({ privacy: { usageStats: false } });
        committed = true;
      };
      const tx = e.db.tx.bind(e.db);
      t.mock.method(e.db, "tx", <T>(fn: () => T) => {
        revoke();
        return tx(fn);
      });
      const write = e.db.setSetting.bind(e.db);
      t.mock.method(e.db, "setSetting", (key: string, value: unknown) => {
        if (!e.db.sql.isTransaction) revoke();
        write(key, value);
      });
      if (source === "HTTP") {
        const res = await app.request("/api/settings", {
          method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ sounds: false }),
        });
        assert.equal(res.status, 200);
        assert.equal(e.settings().sounds, false);
      } else {
        const update = t.mock.method(e, "updateSettings");
        let err = "";
        const code = await run(["settings", "set", "privacy.errorReports=false"], {
          stdout() {}, stderr: (s) => { err += s; }, stdin: () => "", isTTY: false, env: {},
        }, { etude: e });
        assert.equal(code, 0, err);
        assert.deepEqual(update.mock.calls[0].arguments[0], { privacy: { errorReports: false } });
      }
      assert.equal(committed, true);
      assert.deepEqual(other.settings().privacy, { errorReports: source === "HTTP", usageStats: false });
      assert.deepEqual(e.db.setting("telemetry_revocations", null), { errors: source === "HTTP" ? 0 : 1, usage: 1 });
    } finally {
      other.close();
    }
  });
}
