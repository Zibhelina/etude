import pomodoro from "../../../examples/plugins/pomodoro/plugin.json" with { type: "json" };
import interfaceStudio from "../../../examples/plugins/interface-studio/plugin.json" with { type: "json" };
import type { TranslateFn } from "../../../src/i18n/core.ts";

// The API and CLI keep permission identifiers and their English descriptions stable.
const KNOWN_PERMISSIONS = new Set([
  "ui.commands", "ui.floating", "ui.sidebar", "ui.tab", "ui.block",
  "ui.style", "ui.layout", "ui.screen",
  "storage", "notify",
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

/** Only unchanged, bundled examples are app copy; plugin and Market content stays as authored. */
export function bundledPluginDescription(manifest: { id: string; description: string }, bundled: boolean, t: TranslateFn): string {
  if (!bundled) return manifest.description;
  if (manifest.id === pomodoro.id && manifest.description === pomodoro.description) {
    return t("settings.plugins.bundled.pomodoroDescription", { shortcut: "Ctrl/⌘K" });
  }
  if (manifest.id === interfaceStudio.id && manifest.description === interfaceStudio.description) {
    return t("settings.plugins.bundled.interfaceStudioDescription");
  }
  return manifest.description;
}
