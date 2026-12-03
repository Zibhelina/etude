import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { StartupError, startupErrorMessage } from "../desktop/startup-error.ts";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";

const catalog = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as MessageCatalog;
const en = createTranslator({ locale: "en", catalog });
const pseudo = createTranslator({ locale: "en-XA", catalog });

test("known desktop startup errors are localized without changing the English log detail", () => {
  const errors = [
    new StartupError("webNotBuilt", "The web app isn't built yet. Run `npm run build` in /tmp/example, then try again.", { command: "`npm run build`", root: "/tmp/example" }),
    new StartupError("engineExited", "the engine stopped (exit code 7)", { code: 7 }),
    new StartupError("engineTimeout", "the engine didn't answer within 30 seconds"),
  ];
  for (const error of errors) {
    assert.equal(startupErrorMessage(error, en), error.message);
    assert.match(startupErrorMessage(error, pseudo), /^\[/);
  }
  assert.ok(startupErrorMessage(errors[0], pseudo).includes("`npm run build`"));
  assert.ok(startupErrorMessage(errors[0], pseudo).includes("/tmp/example"));
  assert.equal(startupErrorMessage(new Error("OS-specific detail"), pseudo), "OS-specific detail");
});
