import type { TranslateFn } from "../../../src/i18n/core.ts";

const UNAVAILABLE_HERE = "Runs on the computer where it's set up";

/** Translate the known Etude availability note; keep other agent-supplied notes intact. */
export function agentProfileNote(note: string | undefined, t: TranslateFn): string {
  return note === UNAVAILABLE_HERE ? t("agent.profile.unavailableHere") : note ?? "";
}
