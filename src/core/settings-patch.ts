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
  // Dotted edits materialize whole branches for the engine, including the four mergeable groups.
  const patch: SettingsPatch<"complete"> = {};

  // A setting's presence triggers validation. Only copy a branch on its first nested edit.
  function prepare(path: string, operation: "set" | "reset") {
    const keys = path.split(".");
    const top = keys[0];
    if (operation === "set") checkSettingKey(top);
    if (keys.length > 1 && !Object.hasOwn(patch, top) && Object.hasOwn(current, top)) {
      deepSet(patch, top, structuredClone(deepGet(current, top)));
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
    const def = deepGet(defaults, path);
    if (def !== undefined) deepSet(patch, path, structuredClone(def));
    else if (!deepDelete(patch, path)) throw new EtudeError(`no setting "${path}"`, 404);
  }

  return { patch, set, reset };
}
