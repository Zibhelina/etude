import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";
import { localizedModelControl } from "../web/src/lib/agent-control-labels.ts";

const catalog = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as MessageCatalog;
const en = createTranslator({ locale: "en", catalog });
const pseudo = createTranslator({ locale: "en-XA", catalog });

test("model effort labels follow the UI locale without changing values or external-agent controls", () => {
  const control = { id: "effort", name: "Reasoning effort", category: "thought_level", currentValue: "low", options: ["default", "minimal", "low", "medium", "high"].map((value) => ({ value, name: value })) };
  assert.deepEqual(localizedModelControl(control, false, en), control);
  const translated = localizedModelControl(control, false, pseudo);
  assert.match(translated.name, /^\[/);
  assert.deepEqual(translated.options.map((o) => o.value), control.options.map((o) => o.value));
  for (const option of translated.options) assert.match(option.name, /^\[/);
  assert.equal(localizedModelControl(control, true, pseudo), control);
  const custom = { ...control, options: [{ value: "low", name: "Provider-specific label" }, { value: "extra", name: "extra" }] };
  assert.deepEqual(localizedModelControl(custom, false, pseudo).options, custom.options);
});
