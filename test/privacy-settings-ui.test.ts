import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { rolldown } from "rolldown";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { telemetryQueuePath } from "../src/core/privacy-effects.ts";
import { createApp } from "../src/server/app.ts";

test("Privacy shows a committed opt-out when queue cleanup fails, then accepts another edit", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "etude-privacy-ui-"));
  const e = await Etude.open(join(home, "collection.db"), { home });
  const app = createApp(e);
  const { window } = new JSDOM("<main></main>");
  Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(window.document.querySelector("main")!);
  t.after(() => {
    React.act(() => root.unmount());
    window.close();
    e.close();
    rmSync(home, { recursive: true, force: true });
  });

  const notices: string[] = [];
  const statuses: number[] = [];
  const services = {
    api: {
      telemetry: async () => ({ active: true, prefs: e.settings().privacy }),
      async settings(opts: { fresh?: boolean }) {
        assert.equal(opts.fresh, true);
        return (await app.request("/api/settings")).json();
      },
      async saveSettings(patch: unknown) {
        const res = await app.request("/api/settings", {
          method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
        });
        statuses.push(res.status);
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        return body;
      },
    },
    invalidateApiCache() {},
    toast: {
      warning: (key: string, opts: { description: string }) => notices.push(key + " " + opts.description),
      error: (key: string) => notices.push(key),
    },
    useI18n: () => ({ t: String, locale: "en" }),
    Section: ({ children }: { children: React.ReactNode }) => children,
    Block: ({ aside }: { aside: React.ReactNode }) => aside,
    Button: () => null,
    BigSwitch: ({ id, checked, onCheckedChange }: { id: string; checked: boolean; onCheckedChange(value: boolean): void }) =>
      React.createElement("button", { id, "aria-checked": checked, onClick: () => onCheckedChange(!checked) }),
  };
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/components/settings-privacy.tsx", import.meta.url)),
    external: (id) => !id.endsWith(".tsx"),
    transform: { jsx: { runtime: "automatic" } },
  });
  t.after(() => bundle.close());
  const { output } = await bundle.generate({ format: "cjs" });
  const exports = {} as { PrivacySection: React.ComponentType };
  new Function("exports", "require", output[0].code)(exports, (id: string) =>
    id === "react" ? React : id === "react/jsx-runtime" ? jsx : services);
  await React.act(async () => root.render(React.createElement(exports.PrivacySection)));
  const toggle = window.document.getElementById("privacy-usage")!;
  assert.equal(toggle.getAttribute("aria-checked"), "true");
  const lock = telemetryQueuePath(home) + ".lock";
  rmSync(lock, { force: true });
  mkdirSync(lock);
  const logged = t.mock.method(console, "error", (error: unknown) => assert.ok(error instanceof AggregateError));
  await React.act(async () => toggle.click());
  assert.equal(logged.mock.callCount(), 1);
  logged.mock.restore();
  assert.deepEqual(statuses, [500]);
  assert.equal(e.settings().privacy.usageStats, false);
  assert.equal(toggle.getAttribute("aria-checked"), "false");
  assert.match(notices.join(" "), /settings.common.saved.*queue/i);
  rmSync(lock, { recursive: true });
  await React.act(async () => toggle.click());
  assert.deepEqual(statuses, [500, 200]);
  assert.equal(toggle.getAttribute("aria-checked"), "true");

  t.mock.method(e, "updateSettings", () => { throw new EtudeError("rejected"); }, { times: 1 });
  await React.act(async () => toggle.click());
  assert.deepEqual(statuses, [500, 200, 400]);
  assert.equal(toggle.getAttribute("aria-checked"), "true");
  assert.equal(notices.at(-1), "settings.common.couldNotSave");
});
