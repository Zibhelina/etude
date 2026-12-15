import { checkSettingKey, DEFAULT_SETTINGS, type Settings, type SettingsPatch } from "./engine-settings.ts";
import { EtudeError } from "./errors.ts";

export { KNOWN_SETTINGS_KEYS, type SettingsPatch } from "./settings-contract.ts";

// Use the caller's guarded dotted paths without depending on the CLI.
interface SettingPaths {
  deepGet(source: object, path: string): unknown;
  deepSet(target: SettingsPatch, path: string, value: unknown): void;
  deepDelete(target: SettingsPatch, path: string): boolean;
}

export function createSettingsPatch(current: Settings, { deepGet, deepSet, deepDelete }: SettingPaths) {
  const patch: SettingsPatch = {};

  // A setting's presence triggers validation. Only copy a branch on its first nested edit.
  function prepare(path: string, operation: "set" | "reset") {
    const keys = path.split(".");
    const top = keys[0];
    if (operation === "set") checkSettingKey(top);
    // Copy only the unit the engine replaces, e.g. ai.feedback for ai.feedback.model.
    const depth = ["ai", "market", "onboarding", "privacy"].includes(top) ? 2 : 1;
    if (keys.length > depth) {
      const branch = keys.slice(0, depth).join(".");
      const existing = deepGet(current, branch);
      if (existing !== undefined && deepGet(patch, branch) === undefined) {
        deepSet(patch, branch, structuredClone(existing));
      }
    }
    return keys.slice(0, -1).join(".");
  }

  function set(path: string, value: unknown) {
    const parent = prepare(path, "set");
    if (parent && deepGet(patch, parent) === null) {
      // Re-enabling a provider that was null starts from its default.
      const def = deepGet(DEFAULT_SETTINGS, parent);
      if (def && typeof def === "object") deepSet(patch, parent, structuredClone(def));
    }
    deepSet(patch, path, value);
  }

  function reset(path: string, defaults: Settings) {
    prepare(path, "reset");
    // ai is merged. Omitting its optional URL would retain the previous server.
    const def = path === "ai.localUrl" ? "" : deepGet(defaults, path);
    if (path === "ai" && current.ai.localUrl !== undefined) {
      patch.ai = { ...structuredClone(defaults.ai), localUrl: "" };
      return;
    }
    if (def !== undefined) deepSet(patch, path, structuredClone(def));
    else if (!deepDelete(patch, path)) throw new EtudeError(`no setting "${path}"`, 404);
  }

  return { patch, set, reset };
}
