import pomodoro from "../../../examples/plugins/pomodoro/plugin.json" with { type: "json" };
import type { TranslateFn } from "../../../src/i18n/core.ts";

// The API and CLI keep permission identifiers and their English descriptions stable.
const KNOWN_PERMISSIONS = new Set([
  "ui.commands", "ui.floating", "ui.sidebar", "ui.tab", "ui.block", "storage", "notify",
  "read.decks", "read.cards", "read.reviews", "read.notes", "write.cards", "write.notes", "events.review",
]);
const NETWORK = /^net:([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+)$/;

/** Translate recognized permission IDs; preserve unknown server-provided descriptions. */
export function pluginPermissionLabel(permission: string, fallback: string | undefined, t: TranslateFn): string {
  if (KNOWN_PERMISSIONS.has(permission)) return t(`settings.plugins.permission.${permission}`, permission === "ui.commands" ? { shortcut: "Ctrl/⌘K" } : undefined);
  const network = NETWORK.exec(permission);
  if (network) return t("settings.plugins.permission.network", { host: network[1] });
  return fallback ?? permission;
}

/** Only the unchanged, bundled example is app copy; plugin and Market content stays as authored. */
export function bundledPluginDescription(manifest: { id: string; description: string }, bundled: boolean, t: TranslateFn): string {
  return bundled && manifest.id === pomodoro.id && manifest.description === pomodoro.description
    ? t("settings.plugins.bundled.pomodoroDescription", { shortcut: "Ctrl/⌘K" })
    : manifest.description;
}
