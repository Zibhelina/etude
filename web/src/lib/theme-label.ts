import { builtinTheme, type Theme } from "../../../src/core/themes.ts";
import type { TranslateFn } from "../../../src/i18n/core.ts";

/** Translate shipped names only; a custom or renamed theme keeps its own name. */
export function themeLabel(theme: Pick<Theme, "id" | "name"> & { builtin?: boolean }, t: TranslateFn): string {
  const builtin = builtinTheme(theme.id);
  return theme.builtin !== false && builtin?.name === theme.name ? t(`settings.appearance.builtinTheme.${theme.id}`) : theme.name;
}
