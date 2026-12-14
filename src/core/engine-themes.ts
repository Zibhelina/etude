import { EtudeError } from "./errors.ts";
import { BUILTIN_THEMES, DEFAULT_THEME, MAX_CUSTOM_THEMES, ThemeError, builtinTheme, normalizeTheme, type Theme } from "./themes.ts";

interface ThemeSettings {
  theme: string;
  themes: Theme[];
}

/** Keep settings reads lazy: built-in lookups and invalid saves don't need the collection. */
interface ThemeStore {
  settings(): ThemeSettings;
  updateSettings(patch: Partial<ThemeSettings>): void;
}

function checkedTheme(input: unknown) {
  try {
    return normalizeTheme(input);
  } catch (e) {
    throw new EtudeError(e instanceof ThemeError ? e.message : String(e));
  }
}

export function findTheme(id: string, custom: Theme[]): Theme | undefined {
  return structuredClone(builtinTheme(id) ?? custom.find((t) => t.id === id));
}

export function checkThemes(list: unknown, restore = false): Theme[] {
  if (!Array.isArray(list)) {
    if (restore) return [];
    throw new EtudeError("themes must be a list");
  }
  if (!restore && list.length > MAX_CUSTOM_THEMES) throw new EtudeError(`at most ${MAX_CUSTOM_THEMES} custom themes`);
  const themes = new Map<string, Theme>();
  for (const raw of list) {
    try {
      const t = checkedTheme(raw).theme;
      if (builtinTheme(t.id)) throw new EtudeError(`"${t.id}" is a built-in theme id; pick another`, 409);
      if (themes.has(t.id)) throw new EtudeError(`two themes share the id "${t.id}"`, 409);
      themes.set(t.id, t);
      if (themes.size === MAX_CUSTOM_THEMES) break;
    } catch (e) {
      if (!restore || !(e instanceof EtudeError)) throw e;
    }
  }
  return [...themes.values()];
}

export function listThemes(s: ThemeSettings) {
  // System and Snow share their canonical variables, so clone each theme separately.
  const entry = (t: Theme, builtin: boolean) => ({ ...structuredClone(t), builtin, selected: t.id === s.theme });
  return [...BUILTIN_THEMES.map((t) => entry(t, true)), ...s.themes.map((t) => entry(t, false))];
}

export function theme(store: Pick<ThemeStore, "settings">, id: string): Theme & { builtin: boolean } {
  const b = builtinTheme(id);
  if (b) return { ...structuredClone(b), builtin: true };
  const t = store.settings().themes.find((x) => x.id === id);
  if (!t) throw new EtudeError(`unknown theme "${id}"`, 404);
  return { ...structuredClone(t), builtin: false };
}

export function currentTheme(s: ThemeSettings): Theme {
  return findTheme(s.theme, s.themes) ?? structuredClone(builtinTheme(DEFAULT_THEME)!);
}

export function saveTheme(store: ThemeStore, input: unknown, opts: { create?: boolean }) {
  const res = checkedTheme(input);
  if (builtinTheme(res.theme.id)) throw new EtudeError(`"${res.theme.id}" is a built-in theme; save a copy under another id`, 409);
  const list = store.settings().themes;
  const i = list.findIndex((t) => t.id === res.theme.id);
  if (i >= 0 && opts.create) throw new EtudeError(`theme "${res.theme.id}" already exists`, 409);
  const next = i >= 0 ? list.map((t, j) => (j === i ? res.theme : t)) : [...list, res.theme];
  store.updateSettings({ themes: next });
  return { ...res, created: i < 0 };
}

export function deleteTheme(store: ThemeStore, id: string) {
  if (builtinTheme(id)) throw new EtudeError(`"${id}" is built in and can't be deleted`, 409);
  const s = store.settings();
  if (!s.themes.some((t) => t.id === id)) throw new EtudeError(`unknown theme "${id}"`, 404);
  const selected = s.theme === id ? DEFAULT_THEME : s.theme;
  store.updateSettings({ themes: s.themes.filter((t) => t.id !== id), theme: selected });
  return { deleted: id, selected };
}
