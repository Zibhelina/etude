import { useMemo, useRef } from "react";
import { toast } from "sonner";
import { t as translate, type TranslateFn } from "@/lib/i18n";
import type { Theme } from "@/lib/theme";
import { saveBlobFile } from "@/lib/local-url";

export type ListedTheme = Theme & { builtin: boolean };

export interface Editing {
  draft: Theme;
  /** Id of the custom theme being edited; null for a new one. */
  editId: string | null;
  /** The draft as opened, to tell whether anything changed. */
  initial: string;
}

export const stripMeta = (t: Theme & { builtin?: boolean; selected?: boolean }): Theme => {
  const { builtin: _b, selected: _s, ...rest } = t;
  return rest;
};

export function download(name: string, data: unknown) {
  void saveBlobFile(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }), name).catch((e) => {
    toast.error(translate("media.download.saveFailed", { error: e instanceof Error ? e.message : String(e) }));
  });
}

export const ACCENT_LABEL_KEYS: Record<string, string> = {
  green: "settings.appearance.accent.color.green",
  teal: "settings.appearance.accent.color.teal",
  blue: "settings.appearance.accent.color.blue",
  violet: "settings.appearance.accent.color.violet",
  pink: "settings.appearance.accent.color.pink",
  red: "settings.appearance.accent.color.red",
  orange: "settings.appearance.accent.color.orange",
  amber: "settings.appearance.accent.color.amber",
  graphite: "settings.appearance.accent.color.graphite",
};

const THEME_GROUP_KEYS: Record<string, string> = {
  Surfaces: "settings.appearance.themeGroup.surfaces",
  Text: "settings.appearance.themeGroup.text",
  Controls: "settings.appearance.themeGroup.controls",
  "Accent and status": "settings.appearance.themeGroup.accentAndStatus",
  Ratings: "settings.appearance.themeGroup.ratings",
  "Card states": "settings.appearance.themeGroup.cardStates",
  Charts: "settings.appearance.themeGroup.charts",
  Sidebar: "settings.appearance.themeGroup.sidebar",
  "Shape and type": "settings.appearance.themeGroup.shapeAndType",
};

const THEME_VAR_KEYS: Record<string, string> = {
  "--background": "settings.appearance.themeVar.background",
  "--card": "settings.appearance.themeVar.card",
  "--popover": "settings.appearance.themeVar.popover",
  "--muted": "settings.appearance.themeVar.muted",
  "--secondary": "settings.appearance.themeVar.secondary",
  "--accent": "settings.appearance.themeVar.accent",
  "--foreground": "settings.appearance.themeVar.foreground",
  "--card-foreground": "settings.appearance.themeVar.cardForeground",
  "--popover-foreground": "settings.appearance.themeVar.popoverForeground",
  "--muted-foreground": "settings.appearance.themeVar.mutedForeground",
  "--secondary-foreground": "settings.appearance.themeVar.secondaryForeground",
  "--accent-foreground": "settings.appearance.themeVar.accentForeground",
  "--border": "settings.appearance.themeVar.border",
  "--input": "settings.appearance.themeVar.input",
  "--ring": "settings.appearance.themeVar.ring",
  "--destructive": "settings.appearance.themeVar.destructive",
  "--highlight": "settings.appearance.themeVar.highlight",
  "--card-highlight": "settings.appearance.themeVar.cardHighlight",
  "--success": "settings.appearance.themeVar.success",
  "--warning": "settings.appearance.themeVar.warning",
  "--danger": "settings.appearance.themeVar.danger",
  "--again": "settings.appearance.themeVar.again",
  "--hard": "settings.appearance.themeVar.hard",
  "--good": "settings.appearance.themeVar.good",
  "--easy": "settings.appearance.themeVar.easy",
  "--new": "settings.appearance.themeVar.new",
  "--learn": "settings.appearance.themeVar.learn",
  "--review": "settings.appearance.themeVar.review",
  "--chart-1": "settings.appearance.themeVar.chart1",
  "--chart-2": "settings.appearance.themeVar.chart2",
  "--chart-3": "settings.appearance.themeVar.chart3",
  "--chart-4": "settings.appearance.themeVar.chart4",
  "--chart-5": "settings.appearance.themeVar.chart5",
  "--sidebar": "settings.appearance.themeVar.sidebar",
  "--sidebar-foreground": "settings.appearance.themeVar.sidebarForeground",
  "--sidebar-accent": "settings.appearance.themeVar.sidebarAccent",
  "--sidebar-accent-foreground": "settings.appearance.themeVar.sidebarAccentForeground",
  "--sidebar-border": "settings.appearance.themeVar.sidebarBorder",
  "--sidebar-primary": "settings.appearance.themeVar.sidebarPrimary",
  "--sidebar-primary-foreground": "settings.appearance.themeVar.sidebarPrimaryForeground",
  "--sidebar-ring": "settings.appearance.themeVar.sidebarRing",
  "--radius": "settings.appearance.themeVar.radius",
  "--font-sans": "settings.appearance.themeVar.fontSans",
  "--font-mono": "settings.appearance.themeVar.fontMono",
};

export const themeGroupTitle = (title: string, t: TranslateFn) => (THEME_GROUP_KEYS[title] ? t(THEME_GROUP_KEYS[title]) : title);
export const themeVarLabel = (name: string, fallback: string, t: TranslateFn) => (THEME_VAR_KEYS[name] ? t(THEME_VAR_KEYS[name]) : fallback);

/** Saves a choice that already shows. If it fails, the last saved one comes back, unless a newer choice was made since. */
export function useRevertibleSave<T>(value: T, show: (saved: T) => void) {
  const latest = useRef({ show });
  latest.current = { show };
  const s = useRef({ confirmed: value, seq: 0, savedSeq: 0, open: 0, held: false, reverted: false }).current;
  if (!s.open && !s.held) s.confirmed = value;
  return useMemo(() => ({
    /** A choice is showing that isn't being saved yet. */
    hold() {
      s.held = true;
      s.seq++;
    },
    /** Resolves once saved; rejects with the reason after putting things back. */
    async save(next: T, write: () => unknown) {
      const mine = ++s.seq;
      s.open++;
      s.reverted = false;
      try {
        const writing = write();
        s.held = false;
        await writing;
        if (mine < s.savedSeq) return;
        s.savedSeq = mine;
        s.confirmed = next;
        // A newer choice failed first and went back to what was saved before this one.
        if (s.reverted) latest.current.show(next);
      } catch (e) {
        s.held = false;
        if (mine === s.seq) {
          s.reverted = true;
          latest.current.show(s.confirmed);
        }
        throw e;
      } finally {
        s.open--;
      }
    },
  }), [s]);
}
