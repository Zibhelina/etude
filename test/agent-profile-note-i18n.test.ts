import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";
import { agentProfileNote } from "../web/src/lib/agent-profile-note.ts";

const catalog = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as MessageCatalog;
const en = createTranslator({ locale: "en", catalog });
const pseudo = createTranslator({ locale: "en-XA", catalog });

test("the built-in agent availability explanation is localized and other notes are preserved", () => {
  const note = "Runs on the computer where it's set up";
  assert.equal(agentProfileNote(note, en), note);
  assert.match(agentProfileNote(note, pseudo), /^\[/);
  assert.equal(agentProfileNote("An agent-provided detail", pseudo), "An agent-provided detail");
  assert.equal(agentProfileNote(undefined, pseudo), "");
});
