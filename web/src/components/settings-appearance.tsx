// Settings → Appearance: pick a theme (applies at once, saved for every device), and make custom
// themes from CSS variables plus extra CSS, previewed live on the whole page while editing.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, Download, Gift, Loader2, Minus, MoreHorizontal, Paintbrush, Pencil, Plus, RotateCcw, Save, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CodeEditor } from "@/components/code-editor";
import { AccentWheel } from "@/components/accent-wheel";
import { BigSwitch, Block, Group, Section, rich } from "@/components/settings-ui";
import { HolidayBlock } from "@/components/holiday";
import { useMinimiFaces } from "@/components/minimi-faces";
import { useMinimiFace } from "@/lib/minimi-face";
import { setFunMode, useFunMode } from "@/lib/fun";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { getPhoneDeckHeaderStyle, setPhoneDeckHeaderStyle, type PhoneDeckHeaderStyle } from "@/lib/deck-skins";
import { playSound, setSounds, useSounds } from "@/lib/sounds";
import { setReduceMotion, useReduceMotion, type ReduceMotionPref } from "@/lib/reduce-motion";
import { openWinterGreeting, useComposerSnow } from "@/lib/winter";
import { APP_ZOOM_MAX, APP_ZOOM_MIN, APP_ZOOM_PRESETS, stepAppZoom, useAppZoom } from "@/lib/app-zoom";
import { AgendaIcon, AgentsIcon, HomeIcon, LibraryIcon, MarketIcon, NotesIcon } from "@/components/nav-icons";
import {
  SIDEBAR_ITEMS,
  SIDEBAR_ITEM_BY_ROUTE,
  WORKSPACE_HOME_CHOICES,
  WORKSPACE_PRESETS,
  WORKSPACE_PRESETS_BY_ID,
  applyWorkspacePreset,
  isDefaultSidebarLayout,
  resetSidebarItems,
  setCompactNavigation,
  setShowAllTools,
  setSidebarItemVisible,
  setWorkspaceHome,
  useCompactNavigation,
  useShowAllTools,
  useSidebarLayout,
  useSidebarPrefs,
  type SidebarRoute,
} from "@/lib/sidebar-prefs";
import { PSEUDO_LOCALE, fmtFixedPercent, fmtNumber, localeInfo, t as translate, useI18n, type LocalePreference, type TranslateFn } from "@/lib/i18n";
import {
  preloadSpellLanguages,
  retrySpellLanguage,
  useSpellManifest,
  useSpellStatuses,
} from "@/lib/spell-client";
import {
  IME_SPELL_LOCALES,
  LATIN_SPELL_LOCALES,
  SUPPORTED_SPELL_LOCALES,
  addIgnoredWord,
  addSpellLanguage,
  effectiveSpellLanguages,
  removeIgnoredWord,
  removeSpellLanguage,
  setSpellAuto,
  setSpellEnabled,
  setSpellSubToggle,
  useSpellPrefs,
} from "@/lib/spell-prefs";
import type { PlannedLocale } from "../../../src/i18n/locales.ts";
import { setMinimiHidden, useMinimiHidden } from "@/lib/minimi-hidden";
import { PHONE_THEMES, PhoneThemeSample, ThemeMiniature, ThemeSample, ThemeSwatches, phoneThemeLabel } from "@/components/settings-theme-preview";
import { api } from "@/lib/api";
import { ACCENTS, accentColor, applyTheme, currentTheme, resolveTheme, setAccent, setPreviewing, toHex, useAccent, useScheme, type Theme } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { MINIMI_MAX } from "../../../src/core/minimi.ts";
import { profilesApi } from "@/lib/agent-profiles";
import { BUILTIN_THEMES, MAX_THEME_CSS, accentText, THEME_GROUPS, exportTheme, freeThemeId, normalizeTheme, parseThemeFile, sanitizeCss } from "../../../src/core/themes.ts";
import { cn } from "@/lib/utils";
import { saveBlobFile } from "@/lib/local-url";
import { useRetainedValue } from "@/lib/motion-presence";
import { SmoothFold } from "@/components/ui/smooth-fold";

type ListedTheme = Theme & { builtin: boolean };

interface Editing {
  draft: Theme;
  /** Id of the custom theme being edited; null for a new one. */
  editId: string | null;
  /** The draft as opened, to tell whether anything changed. */
  initial: string;
}

const stripMeta = (t: Theme & { builtin?: boolean; selected?: boolean }): Theme => {
  const { builtin: _b, selected: _s, ...rest } = t;
  return rest;
};

function download(name: string, data: unknown) {
  void saveBlobFile(new Blob([JSON.stringify(data, null, 2) + "\n"], { type: "application/json" }), name).catch((e) => {
    toast.error(translate("media.download.saveFailed", { error: e instanceof Error ? e.message : String(e) }));
  });
}

const ACCENT_LABEL_KEYS: Record<string, string> = {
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

const themeGroupTitle = (title: string, t: TranslateFn) => (THEME_GROUP_KEYS[title] ? t(THEME_GROUP_KEYS[title]) : title);
const themeVarLabel = (name: string, fallback: string, t: TranslateFn) => (THEME_VAR_KEYS[name] ? t(THEME_VAR_KEYS[name]) : fallback);

export function AppearanceSection({ deferred = false }: { deferred?: boolean }) {
  const { t } = useI18n();
  const phone = usePhone();
  const [themes, setThemes] = useState<ListedTheme[] | null>(null);
  const [selected, setSelected] = useState<string>(currentTheme().id);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [renaming, setRenaming] = useState<ListedTheme | null>(null);
  const [deleting, setDeleting] = useState<ListedTheme | null>(null);
  const shownDeleting = useRetainedValue(deleting);

  const load = useCallback(async () => {
    try {
      const r = await api.themes();
      setThemes(
        r.themes.map((item) => {
          const local = item.builtin ? BUILTIN_THEMES.find((b) => b.id === item.id) : null;
          return { ...stripMeta(local ?? item), builtin: item.builtin };
        }),
      );
      setSelected(r.selected);
      setLoadError(null);
      return r;
    } catch (e) {
      setLoadError((e as Error).message);
      return null;
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // Fetch the catalog up front so a search can land directly on a theme row.
  if (deferred) return null;

  const custom = themes?.filter((item) => !item.builtin) ?? [];
  const takenIds = custom.map((item) => item.id);

  const pick = async (theme: ListedTheme) => {
    if (theme.id === selected) return;
    const before = themes?.find((x) => x.id === selected);
    applyTheme(theme);
    setSelected(theme.id);
    try {
      await api.selectTheme(theme.id);
    } catch (e) {
      if (before) applyTheme(before);
      setSelected(before?.id ?? selected);
      toast.error(t("settings.appearance.switchFailed"), { description: (e as Error).message });
    }
  };

  const startEdit = (theme: ListedTheme, asCopy: boolean) => {
    const draft: Theme = asCopy
      ? { ...structuredClone(stripMeta(theme)), id: "", name: t("settings.appearance.copyName", { name: theme.name }), base: theme.builtin ? theme.id : theme.base }
      : structuredClone(stripMeta(theme));
    setEditing({ draft, editId: asCopy ? null : theme.id, initial: JSON.stringify(draft) });
  };

  const duplicate = async (theme: ListedTheme) => {
    const copy = { ...stripMeta(theme), id: freeThemeId(`${theme.id}-copy`, takenIds), name: t("settings.appearance.copyName", { name: theme.name }), base: theme.builtin ? theme.id : theme.base };
    try {
      await api.saveTheme(copy);
      await load();
      toast.success(t("settings.appearance.duplicated", { name: copy.name }));
    } catch (e) {
      toast.error(t("settings.appearance.duplicateFailed"), { description: (e as Error).message });
    }
  };

  const remove = async (theme: ListedTheme) => {
    try {
      const r = await api.deleteTheme(theme.id);
      if (selected === theme.id) applyTheme(BUILTIN_THEMES.find((b) => b.id === r.selected) ?? BUILTIN_THEMES[0]);
      await load();
      toast.success(t("settings.appearance.deleted", { name: theme.name }));
    } catch (e) {
      toast.error(t("settings.common.couldNotDelete"), { description: (e as Error).message });
    }
  };

  const rename = async (theme: ListedTheme, name: string) => {
    try {
      await api.saveTheme({ ...stripMeta(theme), name });
      await load();
      if (theme.id === selected) applyTheme({ ...stripMeta(theme), name });
    } catch (e) {
      toast.error(t("settings.appearance.renameFailed"), { description: (e as Error).message });
    }
  };

  const importFiles = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (!files.length) return;
      const taken = [...takenIds];
      let added = 0;
      for (const f of files) {
        try {
          let data: unknown;
          try {
            data = JSON.parse(await f.text());
          } catch {
            throw new Error(t("settings.appearance.notValidJson"));
          }
          const raw = parseThemeFile(data) as Record<string, unknown>;
          const want = typeof raw.id === "string" && raw.id ? raw.id : String(raw.name ?? f.name.replace(/\.(theme\.)?json$/i, ""));
          const id = freeThemeId(want, taken);
          const { theme, removed } = normalizeTheme({ ...raw, id });
          const r = await api.saveTheme(theme);
          taken.push(id);
          added++;
          const removedCount = removed.length || r.removed.length;
          if (removedCount) {
            toast.warning(t("settings.appearance.importRemovedRefs", { name: theme.name, count: removedCount, n: fmtNumber(removedCount) }));
          }
        } catch (e) {
          toast.error(t("settings.appearance.importFailed", { file: f.name }), { description: (e as Error).message });
        }
      }
      if (added) {
        await load();
        toast.success(t("settings.appearance.importedThemes", { count: added, n: fmtNumber(added) }));
      }
    };
    input.click();
  };

  const onSaved = async (theme: Theme) => {
    setEditing(null);
    await load();
    setSelected(theme.id);
  };

  const confirmDelete = (
    <AlertDialog open={Boolean(deleting)} onOpenChange={(o) => !o && setDeleting(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("settings.appearance.deleteDialog.title", { name: shownDeleting?.name ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {shownDeleting?.id === selected
              ? t("settings.appearance.deleteDialog.inUseDescription")
              : t("settings.appearance.deleteDialog.description")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("settings.common.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => deleting && remove(deleting)}>{t("settings.common.delete")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  if (phone) {
    const current = themes?.find((item) => item.id === selected);
    const shipped = PHONE_THEMES.flatMap((spec) => themes?.find((item) => item.id === spec.id && item.builtin) ?? []);
    // A theme picked on another device may not be one of the five; it stays listed while it's in use.
    if (current?.builtin && !shipped.includes(current)) shipped.push(current);
    const pickTheme = (item: ListedTheme) => {
      haptic("selection");
      void pick(item);
    };
    return (
      <Section id="appearance" title={t("settings.appearance.title")} bare>
        <div className="flex flex-col gap-6">
          <Group title={t("settings.appearance.theme.title")}>
            {loadError ? (
              <Block>
                <p className="text-sm text-destructive">{t("settings.appearance.loadError", { error: loadError })}</p>
                <Button variant="outline" size="sm" className="h-10 self-start" onClick={load}>{t("settings.common.tryAgain")}</Button>
              </Block>
            ) : (
              <div role="radiogroup" aria-label={t("settings.appearance.theme.title")} aria-busy={!themes} data-phone-theme-picker>
                {themes
                  ? shipped.map((item) => <PhoneThemeRow key={item.id} theme={item} active={item.id === selected} onUse={() => pickTheme(item)} />)
                  : PHONE_THEMES.map((spec) => (
                      <div key={spec.id} className="phone-settings-row" data-icon="" data-theme-row="">
                        <span className="m-shimmer h-9 w-11 shrink-0 rounded-[8px]" />
                        <span className="flex flex-1 flex-col gap-2">
                          <span className="m-shimmer h-3.5 w-24 rounded-[5px]" />
                          <span className="m-shimmer h-3 w-40 rounded-[5px]" />
                        </span>
                      </div>
                    ))}
              </div>
            )}
          </Group>
          {custom.length > 0 && (
            <Group title={t("settings.appearance.customThemes.title")}>
              <div role="radiogroup" aria-label={t("settings.appearance.customThemes.title")}>
                {custom.map((item) => (
                  <PhoneThemeRow key={item.id} theme={item} active={item.id === selected} onUse={() => pickTheme(item)} onDelete={() => setDeleting(item)} />
                ))}
              </div>
            </Group>
          )}
          {themes && <Group><AccentBlock theme={current ?? themes[0]} /></Group>}
          <Group><PhoneDeckHeaderBlock /></Group>
          <Group>
            <SoundsBlock />
            <ReduceMotionBlock />
          </Group>
          <Group>
            <LanguageBlock />
            <TypingSuggestionsBlock />
          </Group>
        </div>
        {confirmDelete}
      </Section>
    );
  }

  return (
    <Section
      id="appearance"
      title={t("settings.appearance.title")}
      description={t("settings.appearance.description")}
    >
      {loadError && (
        <Block>
          <p className="text-sm text-destructive">{t("settings.appearance.loadError", { error: loadError })}</p>
          <div>
            <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={load}>{t("settings.common.tryAgain")}</Button>
          </div>
        </Block>
      )}

      {!themes && !loadError && (
        <Block>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-[16/12] rounded-lg" />)}
          </div>
        </Block>
      )}

      {themes && editing && (
        <ThemeEditor
          key={editing.editId ?? "new"}
          editing={editing}
          takenIds={takenIds}
          restore={themes.find((item) => item.id === selected) ?? BUILTIN_THEMES[0]}
          onCancel={() => setEditing(null)}
          onSaved={onSaved}
        />
      )}

      {!editing && !phone && (
        <>
          <NavigationBlock />
          <WorkspaceSidebarBlock />
        </>
      )}

      {!editing && <SoundsBlock />}
      {!editing && <ReduceMotionBlock />}
      {!editing && <WinterComposerSnowBlock />}
      {!editing && <LanguageBlock />}
      {!editing && <TypingSuggestionsBlock />}
      {!editing && <ZoomBlock />}

      {themes && !editing && (
        <>
          <Block
            title={t("settings.appearance.theme.title")}
            description={t("settings.appearance.theme.description")}
            aside={
              <Button size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => startEdit(themes.find((item) => item.id === selected) ?? themes[0], true)}>
                <Plus className="size-4" />{t("settings.appearance.theme.newButton")}
              </Button>
            }
          >
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {themes.filter((item) => item.builtin).map((item) => (
                <ThemeTile key={item.id} theme={item} selected={item.id === selected} onUse={() => pick(item)} onCustomize={() => startEdit(item, true)} onDuplicate={() => duplicate(item)} onExport={() => download(`${item.id}.theme.json`, exportTheme(stripMeta(item)))} />
              ))}
            </div>
          </Block>

          <AccentBlock theme={themes.find((item) => item.id === selected) ?? themes[0]} />

          <Block
            title={t("settings.appearance.customThemes.title")}
            description={t("settings.appearance.customThemes.description")}
            aside={
              <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={importFiles}>
                <Upload className="size-4" />{t("settings.appearance.customThemes.import")}
              </Button>
            }
          >
            {custom.length === 0 ? (
              <button
                type="button"
                onClick={() => startEdit(themes.find((item) => item.id === selected) ?? themes[0], true)}
                className="flex min-h-24 flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground"
              >
                <Paintbrush className="size-5" />
                <span>{t("settings.appearance.customThemes.empty")}</span>
                <span className="text-xs">{t("settings.appearance.customThemes.makeFrom", { name: themeLabel(themes.find((item) => item.id === selected) ?? BUILTIN_THEMES.find((item) => item.id === "midnight")!, t) })}</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {custom.map((item) => (
                  <ThemeTile
                    key={item.id}
                    theme={item}
                    selected={item.id === selected}
                    onUse={() => pick(item)}
                    onCustomize={() => startEdit(item, false)}
                    onDuplicate={() => duplicate(item)}
                    onExport={() => download(`${item.id}.theme.json`, exportTheme(stripMeta(item)))}
                    onRename={() => setRenaming(item)}
                    onDelete={() => setDeleting(item)}
                  />
                ))}
              </div>
            )}
          </Block>
        </>
      )}

      <RenameDialog theme={renaming} onClose={() => setRenaming(null)} onRename={rename} />

      {confirmDelete}
    </Section>
  );
}

/** One theme in the phone list: sample, name, what it is, and a check on the one in use. */
function PhoneThemeRow({ theme, active, onUse, onDelete }: { theme: ListedTheme; active: boolean; onUse(): void; onDelete?(): void }) {
  const { t } = useI18n();
  const spec = theme.builtin ? PHONE_THEMES.find((item) => item.id === theme.id) : undefined;
  return (
    <div className="phone-settings-row" data-icon="" data-theme-row="">
      <button type="button" role="radio" aria-checked={active} onClick={onUse} className="flex min-w-0 flex-1 items-center gap-3.5 text-left outline-none">
        <PhoneThemeSample theme={theme} />
        <span className="phone-settings-row-copy">
          <span className="phone-settings-row-title">{phoneThemeLabel(theme, t)}</span>
          <span className="phone-settings-row-hint">{spec ? t(spec.hint) : t(theme.scheme === "dark" ? "settings.phone.theme.dark" : "settings.phone.theme.light")}</span>
        </span>
        <Check className={cn("size-[18px] shrink-0 text-foreground transition-opacity", !active && "opacity-0")} strokeWidth={2.2} aria-hidden="true" />
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={t("settings.common.delete")}
          onClick={onDelete}
          className="-mr-2 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors active:bg-[var(--phone-wash)] active:text-destructive"
        >
          <Trash2 className="size-4" strokeWidth={1.85} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

function ThemeTile({ theme, selected, onUse, onCustomize, onDuplicate, onExport, onRename, onDelete }: {
  theme: ListedTheme;
  selected: boolean;
  onUse(): void;
  onCustomize(): void;
  onDuplicate(): void;
  onExport(): void;
  onRename?(): void;
  onDelete?(): void;
}) {
  const { t } = useI18n();
  const name = themeLabel(theme, t);
  return (
    <div className={cn("group relative rounded-[18px] border bg-[var(--et-tile-bg)] p-2 transition-colors", selected ? "border-primary ring-1 ring-primary" : "border-[var(--et-tile-border)] hover:border-foreground/22")}>
      <button type="button" onClick={onUse} aria-pressed={selected} className="block w-full rounded-[12px] text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <ThemeMiniature theme={theme} />
        <div className="flex min-h-11 flex-col justify-center gap-1.5 pt-2 pr-10 pb-1 pl-0.5">
          <div className="truncate text-sm leading-tight font-medium">{name}</div>
          <div className="flex items-center gap-2">
            <span className="text-xs leading-none text-muted-foreground">{theme.scheme === "light" ? t("settings.appearance.scheme.light") : t("settings.appearance.scheme.dark")}</span>
            <ThemeSwatches theme={theme} className="hidden sm:flex" />
          </div>
        </div>
      </button>
      {selected && (
        <span className="pointer-events-none absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground ring-4 ring-background" aria-hidden="true">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="absolute right-1 bottom-1 size-10 text-muted-foreground hover:text-foreground" aria-label={t("settings.appearance.tile.optionsAria", { name })}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem onSelect={onCustomize}>
            {theme.builtin ? <Paintbrush className="size-4" /> : <Pencil className="size-4" />}
            {theme.builtin ? t("settings.appearance.tile.customizeCopy") : t("settings.appearance.tile.edit")}
          </DropdownMenuItem>
          {onRename && <DropdownMenuItem onSelect={onRename}><Pencil className="size-4" />{t("settings.appearance.tile.rename")}</DropdownMenuItem>}
          <DropdownMenuItem onSelect={onDuplicate}><Copy className="size-4" />{t("settings.appearance.tile.duplicate")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={onExport}><Download className="size-4" />{t("settings.appearance.tile.exportJson")}</DropdownMenuItem>
          {onDelete && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={onDelete}><Trash2 className="size-4" />{t("settings.common.delete")}</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Accent color: one tap repaints buttons, the selected tab, links and charts over any theme. Synced. */
function AccentBlock({ theme }: { theme: Theme }) {
  const { t } = useI18n();
  const phone = usePhone();
  const name = themeLabel(theme, t);
  const accent = useAccent();
  const scheme = useScheme();
  const own = resolveTheme(theme, scheme === "dark").vars["--highlight"];
  const custom = accent && !ACCENTS.some((a) => a.id === accent) ? accent : null;
  const timer = useRef<number | undefined>(undefined);
  const pick = (v: string | null, opts: { debounce?: boolean } = {}) => {
    const before = accent;
    const save = () =>
      setAccent(v)?.catch((e: Error) => {
        setAccent(before, { save: false });
        toast.error(t("settings.appearance.accent.saveFailed"), { description: e.message });
      });
    window.clearTimeout(timer.current);
    if (opts.debounce) {
      // Dragging in the color picker repaints live; it's saved once the hand stops.
      setAccent(v, { save: false });
      timer.current = window.setTimeout(save, 400);
    } else save();
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const wheel = <AccentWheel value={custom} fallback={accentColor(accent && !custom ? accent : "blue", scheme)!} onChange={(h) => pick(h, { debounce: true })} onCommit={(h) => pick(h)} />;
  if (phone) {
    // The shipped themes are neutral ink on neutral paper, so their own accent reads as Monochrome.
    const monochrome = t("settings.phone.accent.monochrome");
    const labelOf = (id: string, fallback: string) => (id === "teal" ? t("settings.phone.accent.oruTeal") : ACCENT_LABEL_KEYS[id] ? t(ACCENT_LABEL_KEYS[id]) : fallback);
    const preset = ACCENTS.find((a) => a.id === accent);
    return (
      <Block
        title={t("settings.appearance.accent.title")}
        aside={<span className="text-[14px] text-[var(--phone-muted)]" data-accent-name>{preset ? labelOf(preset.id, preset.name) : custom ? t("settings.phone.accent.custom") : monochrome}</span>}
      >
        <div role="radiogroup" aria-label={t("settings.appearance.accent.title")} className="phone-accent-grid">
          <Swatch label={monochrome} color={own} selected={accent === null} onSelect={() => pick(null)} />
          {ACCENTS.map((a) => (
            <Swatch key={a.id} label={labelOf(a.id, a.name)} color={accentColor(a.id, scheme)!} selected={accent === a.id} onSelect={() => pick(a.id)} />
          ))}
          {wheel}
        </div>
        <p className="text-muted-foreground">{t("settings.appearance.accent.description")}</p>
      </Block>
    );
  }
  return (
    <Block
      title={t("settings.appearance.accent.title")}
      description={t("settings.appearance.accent.description")}
      aside={
        <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={accent === null} onClick={() => pick(null)} title={t("settings.appearance.accent.resetTitle", { name })}>
          <RotateCcw className="size-4" />{t("settings.common.reset")}
        </Button>
      }
    >
      <div role="radiogroup" aria-label={t("settings.appearance.accent.title")} className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          role="radio"
          aria-checked={accent === null}
          onClick={() => pick(null)}
          title={t("settings.appearance.accent.themeOwnTitle", { name })}
          className={cn(
            "flex h-9 items-center gap-2 rounded-[var(--et-r-control)] pr-3.5 pl-1.5 text-[13px] font-medium outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
            accent === null ? "text-foreground ring-2 ring-foreground ring-offset-2 ring-offset-card" : "text-foreground ring-1 ring-foreground/15 hover:bg-accent",
          )}
        >
          <span className="size-6 rounded-full ring-1 ring-black/10" style={{ background: own }} aria-hidden="true" />
          {t("settings.appearance.accent.themeOwn")}
        </button>
        {ACCENTS.map((a) => (
          <Swatch key={a.id} label={ACCENT_LABEL_KEYS[a.id] ? t(ACCENT_LABEL_KEYS[a.id]) : a.name} color={accentColor(a.id, scheme)!} selected={accent === a.id} onSelect={() => pick(a.id)} />
        ))}
        {wheel}
      </div>
    </Block>
  );
}

function Swatch({ label, color, selected, onSelect }: { label: string; color: string; selected: boolean; onSelect(): void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      title={label}
      onClick={onSelect}
      className={cn(
        "flex size-9 items-center justify-center rounded-full outline-none transition-transform hover:scale-105 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected ? "ring-2 ring-foreground ring-offset-2 ring-offset-card" : "ring-1 ring-foreground/15",
      )}
      style={{ background: color }}
    >
      {selected && <Check className="size-4" style={{ color: accentText(toHex(color)?.slice(0, 7) ?? "#000000") }} strokeWidth={3} />}
    </button>
  );
}

/** Fun mode: Minimi in the corner instead of the plain ε. Saved with the collection. */
function FunBlock() {
  const phone = usePhone();
  const { t } = useI18n();
  const on = useFunMode();
  const face = useMinimiFace();
  const faces = useMinimiFaces();
  const hidden = useMinimiHidden();
  if (phone) return null;
  const flip = async (v: boolean) => {
    try {
      await setFunMode(v);
    } catch (e) {
      setFunMode(!v, { save: false });
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };
  return (
    <Block
      title={t("settings.appearance.fun.title")}
      description={t("settings.appearance.fun.description")}
      aside={
        <div className="flex items-center gap-3">
          {on && hidden && (
            <Button variant="outline" size="sm" onClick={() => setMinimiHidden(false)} className="phone:hidden">
              {t("settings.appearance.fun.showMinimi")}
            </Button>
          )}
          {on && (
            <button type="button" aria-label={t("settings.appearance.fun.changeFaceAria")} title={t("settings.appearance.fun.changeFaceTitle")} onClick={(e) => faces.openAt(e.currentTarget)} className="rounded-full outline-ring transition-transform hover:scale-105 focus-visible:outline-2 active:scale-95">
              <img src={face} alt="" className="size-9 rounded-full bg-muted object-cover" draggable={false} />
            </button>
          )}
          {faces.node}
          <BigSwitch id="fun-mode" checked={on} onCheckedChange={flip} aria-label={t("settings.appearance.fun.title")} />
        </div>
      }
    />
  );
}

const SIDEBAR_ROUTE_ICON: Record<SidebarRoute, React.ComponentType<{ className?: string }>> = {
  "/start": HomeIcon,
  "/": LibraryIcon,
  "/notes": NotesIcon,
  "/agents": AgentsIcon,
  "/agenda": AgendaIcon,
  "/market": MarketIcon,
};

const PHONE_DECK_HEADER_CHOICES: { id: PhoneDeckHeaderStyle; label: string }[] = [
  { id: "full-bleed", label: "settings.phone.deckHeader.poster" },
  { id: "aura-stack", label: "settings.phone.deckHeader.aura" },
];

/** Phone-only Deck Detail header style selector: Full bleed poster top vs Adaptive top aura + card stack. */
function PhoneDeckHeaderBlock() {
  const { t } = useI18n();
  const [style, setStyle] = useState<PhoneDeckHeaderStyle>(() => getPhoneDeckHeaderStyle());

  useEffect(() => {
    const sync = () => setStyle(getPhoneDeckHeaderStyle());
    window.addEventListener("etude:phone-deck-header-style", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("etude:phone-deck-header-style", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const choose = (next: PhoneDeckHeaderStyle) => {
    if (next === style) return;
    haptic("selection");
    setPhoneDeckHeaderStyle(next);
    setStyle(next);
  };

  return (
    <Block title={t("settings.phone.deckHeader.title")} description={t("settings.phone.deckHeader.description")}>
      <div role="radiogroup" aria-label={t("settings.phone.deckHeader.title")} data-phone-deck-header-style className="grid grid-cols-2 gap-3">
        {PHONE_DECK_HEADER_CHOICES.map((opt) => (
          <button key={opt.id} type="button" role="radio" aria-checked={style === opt.id} data-deck-header={opt.id} onClick={() => choose(opt.id)} className="phone-deck-header-choice">
            {/* A tiny deck screen: artwork, then the title, the button and two rows. */}
            <span className="phone-deck-header-art" aria-hidden="true">
              <i data-part="art" />
              <i data-part="title" />
              <i data-part="cta" />
              <i data-part="row" />
              <i data-part="row" />
            </span>
            <span className="phone-deck-header-label">
              {t(opt.label)}
              <Check className={cn("size-4 shrink-0 transition-opacity", style !== opt.id && "opacity-0")} strokeWidth={2.4} aria-hidden="true" />
            </span>
          </button>
        ))}
      </div>
    </Block>
  );
}

function NavigationBlock() {
  const { t } = useI18n();
  const compact = useCompactNavigation();
  const showAll = useShowAllTools();
  return (
    <>
      <Block
        title={<label id="navigation" className="scroll-mt-24" htmlFor="compact-navigation">{t("settings.appearance.navigation.compact")}</label>}
        description={t("settings.appearance.navigation.compactHint")}
        aside={<BigSwitch id="compact-navigation" checked={compact} onCheckedChange={setCompactNavigation} />}
      />
      <Block
        title={<label htmlFor="show-all-tools">{t("settings.appearance.navigation.showAll")}</label>}
        description={t("settings.appearance.navigation.showAllHint")}
        aside={<BigSwitch id="show-all-tools" checked={showAll} onCheckedChange={setShowAllTools} />}
      />
    </>
  );
}

/** Desktop sidebar presets, per-item visibility toggles, and default start screen. */
function WorkspaceSidebarBlock() {
  const { t } = useI18n();
  const prefs = useSidebarPrefs();
  const layout = useSidebarLayout();
  const hiddenSet = useMemo(() => new Set<SidebarRoute>(prefs.hidden), [prefs.hidden]);
  const visibleCount = SIDEBAR_ITEMS.length - hiddenSet.size;
  const layoutCustomized = !isDefaultSidebarLayout(layout);
  const isDefault = prefs.hidden.length === 0 && prefs.mode === "study" && prefs.home === "/start" && !layoutCustomized;
  const activePreset = prefs.mode === "custom" ? null : WORKSPACE_PRESETS_BY_ID[prefs.mode];
  const labelFor = (route: SidebarRoute) => {
    const meta = SIDEBAR_ITEM_BY_ROUTE[route];
    return meta.labelKey ? t(meta.labelKey) : meta.label;
  };
  const homeOptions: SidebarRoute[] = (WORKSPACE_HOME_CHOICES as readonly SidebarRoute[]).includes(prefs.home)
    ? [...WORKSPACE_HOME_CHOICES]
    : [...WORKSPACE_HOME_CHOICES, prefs.home];

  return (
    <Block
      title={
        <span className="inline-flex items-center gap-2">
          <span>{t("settings.appearance.workspace.title")}</span>
          {prefs.mode === "custom" && (
            <span className="inline-flex h-5 items-center rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-2 text-[11px] font-medium text-muted-foreground">
              {t("settings.appearance.workspace.custom")}
            </span>
          )}
        </span>
      }
      description={t("settings.appearance.workspace.intro")}
      stackAside
      aside={
        <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={isDefault} onClick={resetSidebarItems}>
          <RotateCcw className="size-3.5" />
          {layoutCustomized ? t("settings.appearance.workspace.reset") : t("settings.appearance.workspace.resetAll")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-workspace-sidebar-settings>
        <div className="flex flex-col gap-2">
          <div role="radiogroup" aria-label={t("settings.appearance.workspace.preset")} className="flex flex-wrap gap-1.5">
            {WORKSPACE_PRESETS.map((preset) => {
              const active = prefs.mode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => applyWorkspacePreset(preset.id)}
                  className={cn(
                    "h-8 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                    active
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] text-foreground hover:bg-[var(--et-tile-elevated)]",
                  )}
                >
                  {t(`settings.appearance.workspace.${preset.id}.name`)}
                </button>
              );
            })}
          </div>
          <p className="text-[12.5px] text-muted-foreground">
            {activePreset ? t(`settings.appearance.workspace.${activePreset.id}.description`) : t("settings.appearance.workspace.count", { visible: fmtNumber(visibleCount), total: fmtNumber(SIDEBAR_ITEMS.length) })}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label={t("settings.appearance.workspace.items")}>
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = SIDEBAR_ROUTE_ICON[item.route];
            const visible = !hiddenSet.has(item.route);
            const locked = visible && visibleCount <= 1;
            const label = labelFor(item.route);
            return (
              <label
                key={item.route}
                title={locked ? t("settings.appearance.workspace.locked") : undefined}
                className={cn(
                  "flex items-center justify-between gap-2.5 rounded-[14px] border border-[var(--et-tile-border)] px-3 py-2.5 text-[13.5px] transition-colors select-none",
                  visible ? "bg-[var(--et-tile-elevated)]/65 text-foreground" : "bg-[var(--et-tile-bg)] text-muted-foreground",
                  locked ? "cursor-not-allowed" : "cursor-pointer hover:border-foreground/20",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className={cn("size-4 shrink-0", visible ? "text-foreground opacity-85" : "text-muted-foreground opacity-70")} />
                  <span className="truncate font-medium">{label}</span>
                </span>
                <Switch
                  checked={visible}
                  disabled={locked}
                  aria-label={label}
                  onCheckedChange={(checked) => void setSidebarItemVisible(item.route, checked)}
                />
              </label>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--et-tile-border)]/70 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-foreground">{t("settings.appearance.workspace.home")}</div>
            <div className="text-[12.5px] text-muted-foreground">{t("settings.appearance.workspace.homeHint")}</div>
          </div>
          <Select value={prefs.home} onValueChange={(v) => void setWorkspaceHome(v as SidebarRoute)}>
            <SelectTrigger aria-label={t("settings.appearance.workspace.home")} className="w-[190px] max-w-full shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {homeOptions.map((route) => {
                const isHidden = hiddenSet.has(route);
                const label = labelFor(route);
                return (
                  <SelectItem key={route} value={route} disabled={isHidden}>
                    {isHidden ? t("settings.appearance.workspace.hidden", { label }) : label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <p className="text-[12.5px] text-muted-foreground">
          {t("settings.appearance.workspace.tip")}
        </p>
      </div>
    </Block>
  );
}

function WinterComposerSnowBlock() {
  const { t } = useI18n();
  const [enabled, setEnabled] = useComposerSnow();
  const title = t("settings.appearance.winter.composerSnowTitle");
  return (
    <Block
      title={title}
      description={t("settings.appearance.winter.composerSnowDescription")}
      aside={<BigSwitch id="winter-composer-snow" checked={enabled} onCheckedChange={setEnabled} aria-label={title} />}
    >
      <Button id="winter-open-greeting" variant="outline" size="sm" className="self-start" onClick={openWinterGreeting}>
        <Gift />{t("settings.appearance.winter.openGreeting")}
      </Button>
    </Block>
  );
}

/** Sounds: the pop when a to-do is ticked and the chime when a list is done. Saved with the collection. */
function SoundsBlock() {
  const { t } = useI18n();
  const on = useSounds();
  const flip = async (v: boolean) => {
    try {
      await setSounds(v);
      if (v) playSound("tick");
    } catch (e) {
      setSounds(!v, { save: false });
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };
  return (
    <Block
      title={t("settings.appearance.sounds.title")}
      description={t("settings.appearance.sounds.description")}
      aside={<BigSwitch id="sounds" checked={on} onCheckedChange={flip} aria-label={t("settings.appearance.sounds.title")} />}
    />
  );
}

/** Reduce motion: follow OS ("system"), force reduced ("on"), or keep full motion ("off"). Saved with the collection. */
function ReduceMotionBlock() {
  const { t } = useI18n();
  const phone = usePhone();
  const pref = useReduceMotion();
  const pick = async (next: ReduceMotionPref) => {
    if (next === pref) return;
    const prev = pref;
    try {
      await setReduceMotion(next);
    } catch (e) {
      setReduceMotion(prev, { save: false });
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };
  const opts: { id: ReduceMotionPref; label: string }[] = [
    { id: "system", label: t("settings.appearance.reduceMotion.system") },
    { id: "on", label: t("settings.appearance.reduceMotion.on") },
    { id: "off", label: t("settings.appearance.reduceMotion.off") },
  ];
  return (
    <Block
      title={t("settings.appearance.reduceMotion.title")}
      description={t("settings.appearance.reduceMotion.description")}
      stackAside={phone}
      aside={
        <div
          role="radiogroup"
          aria-label={t("settings.appearance.reduceMotion.title")}
          className={
            phone
              ? "inline-flex items-center gap-1.5"
              : "inline-flex items-center rounded-[var(--et-r-control)] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] p-0.5"
          }
        >
          {opts.map((o) => {
            const active = pref === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => void pick(o.id)}
                className={
                  phone
                    ? cn(
                        "h-9 rounded-[var(--et-r-control)] border-0 px-3.5 text-[13px] transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                        active
                          ? "bg-primary font-semibold text-primary-foreground"
                          : "bg-[var(--phone-wash,var(--secondary))] font-medium text-muted-foreground hover:text-foreground",
                      )
                    : cn(
                        "h-8 rounded-[var(--et-r-xs)] px-3 text-[12.5px] font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                        active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                      )
                }
              >
                {o.label}
              </button>
            );
          })}
        </div>
      }
    />
  );
}

/** Device-local interface language picker (Automatic follows system/browser locale). */
function LanguageBlock() {
  const { pref, systemLocale, setLocalePref, availableLocales, showPseudo, localeName, t } = useI18n();
  const autoLabel = t("settings.language.auto", { language: localeName(systemLocale) });
  return (
    <Block
      title={t("settings.language.title")}
      description={t("settings.language.description")}
      stackAside
      aside={
        <Select value={pref} onValueChange={(v) => setLocalePref(v as LocalePreference)}>
          <SelectTrigger aria-label={t("settings.language.ariaLabel")} className="w-full sm:w-[220px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="auto">{autoLabel}</SelectItem>
            {availableLocales.map((l) => (
              <SelectItem key={l.id} value={l.id}>
                {l.nativeName}
              </SelectItem>
            ))}
            {showPseudo && <SelectItem value={PSEUDO_LOCALE}>{t("settings.language.pseudo")}</SelectItem>}
          </SelectContent>
        </Select>
      }
    />
  );
}

const foldFilter = (s: string) => s.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();

/** Device-local offline multilingual spelling & diacritic suggestions for the Ask composer. */
function TypingSuggestionsBlock() {
  const { locale, t } = useI18n();
  const prefs = useSpellPrefs();
  const statuses = useSpellStatuses();
  const manifest = useSpellManifest();

  const effectiveLangs = useMemo(
    () => effectiveSpellLanguages(prefs, locale),
    [prefs, locale],
  );
  const effectiveLangsKey = effectiveLangs.join(",");
  const activeSet = useMemo(() => new Set<PlannedLocale>(effectiveLangs), [effectiveLangs]);
  const latinCount = useMemo(
    () => effectiveLangs.filter((id) => LATIN_SPELL_LOCALES.has(id)).length,
    [effectiveLangs],
  );

  useEffect(() => {
    if (prefs.enabled) preloadSpellLanguages(effectiveLangs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.enabled, effectiveLangsKey]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const [ignoredOpen, setIgnoredOpen] = useState(false);
  const [wordDraft, setWordDraft] = useState("");

  const remainingLocales = useMemo(
    () => SUPPORTED_SPELL_LOCALES.filter((id) => !activeSet.has(id)),
    [activeSet],
  );

  const filteredLocales = useMemo(() => {
    const q = foldFilter(query.trim());
    if (!q) return remainingLocales;
    return remainingLocales.filter((id) => {
      const info = localeInfo(id);
      if (!info) return id.toLowerCase().includes(q);
      return (
        foldFilter(info.nativeName).includes(q) ||
        foldFilter(info.englishName).includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [remainingLocales, query]);

  const matchingImeLocales = useMemo(() => {
    const q = foldFilter(query.trim());
    if (!q) return IME_SPELL_LOCALES;
    return IME_SPELL_LOCALES.filter((id) => {
      const info = localeInfo(id);
      if (!info) return false;
      return (
        foldFilter(info.nativeName).includes(q) ||
        foldFilter(info.englishName).includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-spell-opt="${activeIdx}"]`);
    item?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, pickerOpen]);

  const pickLanguage = (id: PlannedLocale) => {
    addSpellLanguage(id, locale);
    setPickerOpen(false);
    setQuery("");
  };

  const submitIgnored = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = wordDraft.trim();
    if (!trimmed) return;
    addIgnoredWord(trimmed);
    setWordDraft("");
  };

  return (
    <Block
      title={t("settings.spelling.title")}
      description={t("settings.spelling.description")}
      aside={
        <BigSwitch
          id="typing-suggestions"
          checked={prefs.enabled}
          onCheckedChange={setSpellEnabled}
          aria-label={t("settings.spelling.title")}
        />
      }
    >
      {prefs.enabled && (
        <div className="flex flex-col" data-typing-suggestions-settings>
          <div className="border-t border-[var(--et-hairline)] pt-3.5">
            <div className="flex min-h-7 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
                <span className="font-medium text-foreground">{t("settings.spelling.languagesLabel")}</span>
                {prefs.mode === "auto" && (
                  <span className="text-xs text-muted-foreground">· {t("settings.language.autoShort")}</span>
                )}
              </div>
              {prefs.mode === "custom" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={setSpellAuto}
                >
                  <RotateCcw className="size-3" />
                  {t("settings.language.autoShort")}
                </Button>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {effectiveLangs.map((id) => {
                const info = localeInfo(id);
                const name = info?.nativeName ?? id;
                const st = statuses[id];
                const state = st?.status ?? "idle";
                return (
                  <span
                    key={id}
                    data-spell-lang={id}
                    data-spell-status={state}
                    className="inline-flex h-8 phone:h-9 items-center gap-1.5 rounded-[9px] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-2.5 text-[13px] font-medium text-foreground"
                  >
                    {state === "loading" ? (
                      <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                    ) : state === "ready" ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-[var(--success)]/80"
                        title={t("settings.spelling.statusReady")}
                        aria-hidden="true"
                      />
                    ) : state === "error" ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-destructive"
                        title={st?.error || t("settings.spelling.statusError")}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40"
                        aria-hidden="true"
                      />
                    )}
                    <span>{name}</span>
                    {state === "error" && (
                      <button
                        type="button"
                        onClick={() => retrySpellLanguage(id)}
                        className="ml-0.5 rounded-xs text-xs font-medium text-destructive underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        {t("settings.spelling.retry")}
                      </button>
                    )}
                    {effectiveLangs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSpellLanguage(id, locale)}
                        aria-label={t("settings.spelling.removeLanguageAria", { language: name })}
                        className="-mr-1 inline-flex size-5 items-center justify-center rounded-[5px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </span>
                );
              })}

              <Popover
                open={pickerOpen}
                onOpenChange={(open) => {
                  setPickerOpen(open);
                  if (!open) setQuery("");
                }}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    data-spell-add-trigger
                    className="inline-flex h-8 phone:h-9 items-center gap-1 rounded-[9px] border border-dashed border-[var(--et-tile-border)] px-2.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:border-foreground/25 hover:bg-[var(--et-tile-elevated)]/60 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <Plus className="size-3.5" />
                    {t("settings.spelling.add")}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[276px] p-2">
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" && filteredLocales.length > 0) {
                        e.preventDefault();
                        setActiveIdx((i) => (i + 1) % filteredLocales.length);
                      } else if (e.key === "ArrowUp" && filteredLocales.length > 0) {
                        e.preventDefault();
                        setActiveIdx((i) => (i - 1 + filteredLocales.length) % filteredLocales.length);
                      } else if (e.key === "Enter" && filteredLocales[activeIdx]) {
                        e.preventDefault();
                        pickLanguage(filteredLocales[activeIdx]);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        if (query) setQuery("");
                        else setPickerOpen(false);
                      }
                    }}
                    placeholder={t("settings.spelling.searchPlaceholder")}
                    aria-label={t("settings.spelling.searchPlaceholder")}
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    className="h-8 rounded-[10px] border-0 bg-foreground/[0.05] text-[13px] shadow-none focus-visible:ring-1 focus-visible:ring-foreground/20"
                  />
                  <div
                    ref={listRef}
                    role="listbox"
                    aria-label={t("settings.spelling.languagesLabel")}
                    className="mt-1.5 max-h-[216px] overflow-y-auto pb-1"
                  >
                    {filteredLocales.length > 0 ? (
                      filteredLocales.map((id, idx) => {
                        const info = localeInfo(id);
                        const nativeName = info?.nativeName ?? id;
                        const englishSub = info && info.englishName !== info.nativeName ? info.englishName : null;
                        const bytes = manifest[id]?.bytes ?? statuses[id]?.bytes;
                        const kb = bytes ? Math.max(1, Math.round(bytes / 1024)) : null;
                        const highlighted = idx === activeIdx;
                        return (
                          <button
                            key={id}
                            type="button"
                            role="option"
                            aria-selected={highlighted}
                            data-spell-opt={idx}
                            onMouseEnter={() => setActiveIdx(idx)}
                            onClick={() => pickLanguage(id)}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-left outline-none transition-colors",
                              highlighted ? "bg-accent text-foreground" : "text-foreground/90 hover:bg-accent",
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium leading-tight">{nativeName}</span>
                              {englishSub && (
                                <span className="block truncate text-[11.5px] leading-tight text-muted-foreground">{englishSub}</span>
                              )}
                            </span>
                            {kb !== null && (
                              <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
                                {t("settings.spelling.sizeKb", { kb: fmtNumber(kb) })}
                              </span>
                            )}
                          </button>
                        );
                      })
                    ) : (
                      <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                        {t("settings.spelling.noMatch")}
                      </p>
                    )}

                  </div>
                  {matchingImeLocales.length > 0 && (
                    <div className="mt-1 border-t border-[var(--et-hairline)] px-2.5 pt-2 pb-0.5">
                      <div className="text-[11px] font-medium text-muted-foreground/80">
                        {t("settings.spelling.imeHeading")}
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground/70">
                        {matchingImeLocales.map((id) => localeInfo(id)?.nativeName ?? id).join(" · ")}
                      </div>
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>

            {latinCount > 3 && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("settings.spelling.manyLatinHint")}
              </p>
            )}
            {activeSet.has("vi") && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t("settings.spelling.vietnameseHint")}
              </p>
            )}
          </div>

          <div className="mt-3.5 border-t border-[var(--et-hairline)]">
            <div className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <label htmlFor="spelling-accents" className="block cursor-pointer text-[13.5px] font-medium text-foreground">
                  {t("settings.spelling.accentsTitle")}
                </label>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {t("settings.spelling.accentsDesc")}
                </div>
              </div>
              <BigSwitch
                id="spelling-accents"
                checked={prefs.accents}
                onCheckedChange={(v) => setSpellSubToggle("accents", v)}
                aria-label={t("settings.spelling.accentsTitle")}
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[var(--et-hairline)] py-3">
              <div className="min-w-0">
                <label htmlFor="spelling-typos" className="block cursor-pointer text-[13.5px] font-medium text-foreground">
                  {t("settings.spelling.typosTitle")}
                </label>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {t("settings.spelling.typosDesc")}
                </div>
              </div>
              <BigSwitch
                id="spelling-typos"
                checked={prefs.typos}
                onCheckedChange={(v) => setSpellSubToggle("typos", v)}
                aria-label={t("settings.spelling.typosTitle")}
              />
            </div>
          </div>

          <div className="border-t border-[var(--et-hairline)] pt-3">
            <button
              type="button"
              aria-expanded={ignoredOpen}
              onClick={() => setIgnoredOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-2 rounded-[8px] py-0.5 text-left text-[13.5px] font-medium text-foreground outline-none transition-colors hover:text-foreground/85 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="inline-flex items-center gap-1.5">
                <ChevronRight
                  className={cn(
                    "size-3.5 text-muted-foreground transition-transform duration-150",
                    ignoredOpen && "rotate-90",
                  )}
                />
                <span>{t("settings.spelling.ignoredTitle")}</span>
              </span>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {fmtNumber(prefs.ignored.length)}
              </span>
            </button>

            <SmoothFold open={ignoredOpen} unmountWhenClosed>
              <div className="mt-2.5 flex flex-col gap-2">
                <form onSubmit={submitIgnored} className="flex items-center gap-2">
                  <Input
                    value={wordDraft}
                    onChange={(e) => setWordDraft(e.target.value)}
                    placeholder={t("settings.spelling.ignoredPlaceholder")}
                    aria-label={t("settings.spelling.ignoredPlaceholder")}
                    spellCheck={false}
                    autoComplete="off"
                    className="h-8 phone:h-9 max-w-[260px] rounded-[9px] text-[13px] shadow-none focus-visible:ring-1 focus-visible:ring-foreground/25"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    disabled={!wordDraft.trim()}
                    className="h-8 phone:h-9 rounded-[9px] px-3 text-[13px]"
                  >
                    {t("settings.spelling.add")}
                  </Button>
                </form>

                {prefs.ignored.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("settings.spelling.ignoredEmpty")}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {prefs.ignored.map((word) => (
                      <span
                        key={word}
                        className="inline-flex h-7 items-center gap-1 rounded-[8px] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-2 text-xs font-medium text-foreground"
                      >
                        <span>{word}</span>
                        <button
                          type="button"
                          onClick={() => removeIgnoredWord(word)}
                          aria-label={t("settings.spelling.removeWordAria", { word })}
                          className="-mr-0.5 inline-flex size-4 items-center justify-center rounded-[4px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <X className="size-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </SmoothFold>
          </div>
        </div>
      )}
    </Block>
  );
}

/** Global zoom level: scales the whole app on this device (native WebContents zoom in desktop, CSS zoom in browsers). */
function ZoomBlock() {
  const phone = usePhone();
  const { t } = useI18n();
  const [zoom, setZoom] = useAppZoom();
  const pct = Math.round(zoom * 100);
  return (
    <Block
      title={t("settings.appearance.zoom.title")}
      description={
        phone
          ? "Scales the interface on this device."
          : t("settings.appearance.zoom.description")
      }
      stackAside={!phone}
      aside={
        <div className="flex items-center gap-1.5">
          {pct !== 100 && (
            <Button variant="ghost" size="sm" className={cn("h-8 gap-1 px-2 text-xs text-muted-foreground", phone && "rounded-full")} onClick={() => setZoom(1)}>
              <RotateCcw className="size-3.5" />{t("settings.common.reset")}
            </Button>
          )}
          <div className={cn("flex items-center rounded-full border p-0.5", phone ? "border-border/60 bg-foreground/[0.06] px-1" : "border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)]")}>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(phone ? "size-8 rounded-full" : "size-7")}
              aria-label={t("settings.appearance.zoom.outAria")}
              disabled={zoom <= APP_ZOOM_MIN + 0.005}
              onClick={() => setZoom(stepAppZoom(zoom, -1))}
            >
              <Minus className="size-3.5" />
            </Button>
            <span data-app-zoom-value className="min-w-[3.25rem] text-center text-xs font-semibold tabular-nums">
              {fmtFixedPercent(pct / 100, 0)}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(phone ? "size-8 rounded-full" : "size-7")}
              aria-label={t("settings.appearance.zoom.inAria")}
              disabled={zoom >= APP_ZOOM_MAX - 0.005}
              onClick={() => setZoom(stepAppZoom(zoom, 1))}
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <Slider
          aria-label={t("settings.appearance.zoom.sliderAria")}
          min={Math.round(APP_ZOOM_MIN * 100)}
          max={Math.round(APP_ZOOM_MAX * 100)}
          step={5}
          value={[pct]}
          onValueChange={([v]) => typeof v === "number" && setZoom(v / 100)}
        />
        <div className={cn(phone ? "grid grid-cols-6 gap-1.5" : "flex flex-wrap gap-1.5")}>
          {APP_ZOOM_PRESETS.map((p) => {
            const label = fmtFixedPercent(p, 0);
            const active = Math.abs(zoom - p) < 0.005;
            return (
              <button
                key={p}
                type="button"
                aria-pressed={active}
                onClick={() => setZoom(p)}
                className={cn(
                  "tabular-nums font-medium transition-colors rounded-full",
                  phone ? "h-8 text-[11.5px]" : "h-7 border px-3 text-xs",
                  active
                    ? phone
                      ? "bg-primary text-primary-foreground font-semibold"
                      : "border-primary bg-primary text-primary-foreground"
                    : phone
                      ? "bg-foreground/[0.06] text-foreground/85 active:bg-foreground/12"
                      : "border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] text-foreground hover:bg-[var(--et-tile-elevated)]",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </Block>
  );
}

/** Minimi's personality: empty keeps his usual one (hidden); text here replaces it. Saved with the collection. */
function PersonalityBlock() {
  const { t } = useI18n();
  const on = useFunMode();
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.settings().then((s: { minimi?: string }) => {
      setSaved(s.minimi ?? "");
      setText(s.minimi ?? "");
    }, () => setSaved(""));
  }, []);
  if (!on || saved === null) return null;
  const dirty = text.trim() !== saved.trim();
  const save = async (v: string) => {
    setBusy(true);
    try {
      const r = await api.saveSettings({ minimi: v.trim() });
      setSaved(r.minimi ?? v.trim());
      setText(r.minimi ?? v.trim());
      // The same text as Minimi's profile in AI → Agents.
      void profilesApi.load().catch(() => {});
      toast.success(v.trim() ? t("settings.appearance.personality.savedNew") : t("settings.appearance.personality.savedUsual"));
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Block
      title={t("settings.appearance.personality.title")}
      description={saved.trim() ? t("settings.appearance.personality.descriptionCustom") : t("settings.appearance.personality.descriptionDefault")}
    >
      <Textarea
        id="minimi-personality"
        value={text}
        maxLength={MINIMI_MAX}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("settings.appearance.personality.placeholder")}
        className="min-h-24 text-[14px] md:text-[14px]"
        aria-label={t("settings.appearance.personality.title")}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12px] text-muted-foreground tabular-nums">{text.length > MINIMI_MAX * 0.8 ? `${text.length} / ${MINIMI_MAX}` : ""}</span>
        <div className="flex gap-2">
          {saved.trim() && (
            <Button variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={busy} onClick={() => save("")}>
              <RotateCcw className="size-4" />{t("settings.appearance.personality.usualButton")}
            </Button>
          )}
          <Button size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!dirty || busy} onClick={() => save(text)}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{t("settings.common.save")}
          </Button>
        </div>
      </div>
    </Block>
  );
}

function RenameDialog({ theme, onClose, onRename }: { theme: ListedTheme | null; onClose(): void; onRename(t: ListedTheme, name: string): void }) {
  const { t } = useI18n();
  const shownTheme = useRetainedValue(theme);
  const [name, setName] = useState("");
  useEffect(() => {
    if (theme) setName(theme.name);
  }, [theme]);
  const ok = name.trim().length > 0;
  const submit = () => {
    if (!theme || !ok) return;
    onRename(theme, name.trim().slice(0, 60));
    onClose();
  };
  return (
    <Dialog open={Boolean(theme)} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("settings.appearance.renameDialog.title")}</DialogTitle>
          <DialogDescription>
            {rich(t("settings.appearance.renameDialog.description", { id: shownTheme?.id ?? "" }), {
              code: (c) => <code className="font-mono text-xs">{c}</code>,
            })}
          </DialogDescription>
        </DialogHeader>
        <Input autoFocus value={name} maxLength={60} className="h-10" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit()} />
        <DialogFooter>
          <Button variant="ghost" className="phone:h-10 h-9" onClick={onClose}>{t("settings.common.cancel")}</Button>
          <Button className="phone:h-10 h-9" disabled={!ok} onClick={submit}>{t("settings.appearance.tile.rename")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------ editor

/** A value the browser accepts for this kind of variable. */
function validValue(kind: "color" | "length" | "font" | undefined, v: string): boolean {
  if (!v.trim() || /[;{}<>\\]/.test(v) || /url\s*\(/i.test(v)) return false;
  if (kind === "length") return CSS.supports("border-radius", v);
  if (kind === "font") return CSS.supports("font-family", v);
  return CSS.supports("color", v);
}

const OPEN_GROUPS = new Set(["Surfaces", "Text", "Controls", "Accent and status"]);

function ThemeEditor({ editing, takenIds, restore, onCancel, onSaved }: {
  editing: Editing;
  takenIds: string[];
  /** The saved theme to put back if the edit is cancelled. */
  restore: Theme;
  onCancel(): void;
  onSaved(t: Theme): void;
}) {
  const { t, locale } = useI18n();
  const [draft, setDraft] = useState<Theme>(editing.draft);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("colors");
  const [open, setOpen] = useState<Set<string>>(() => new Set(OPEN_GROUPS));
  const savedRef = useRef(false);
  const top = useRef<HTMLDivElement>(null);
  const isNew = editing.editId === null;

  const dirty = JSON.stringify(draft) !== editing.initial || isNew;
  const css = draft.css ?? "";
  const sanitized = useMemo(() => {
    try {
      return { ...sanitizeCss(css), error: null as string | null };
    } catch (e) {
      return { css: "", removed: [] as string[], error: (e as Error).message };
    }
  }, [css]);

  const bad = useMemo(() => {
    const out: string[] = [];
    for (const g of THEME_GROUPS) for (const v of g.vars) if (!validValue(v.kind, draft.vars[v.name] ?? "")) out.push(themeVarLabel(v.name, v.label, t));
    return out;
  }, [draft.vars, t, locale]);
  const tooBig = css.length > MAX_THEME_CSS;
  const nameOk = draft.name.trim().length > 0;
  const canSave = nameOk && !bad.length && !tooBig && !sanitized.error && !saving;

  // Live preview on the whole page; put the saved theme back when leaving without saving.
  useEffect(() => {
    setPreviewing(true);
    return () => {
      setPreviewing(false);
      if (!savedRef.current) applyTheme(restore);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const valid: Record<string, string> = {};
    for (const [k, v] of Object.entries(draft.vars)) {
      const spec = THEME_GROUPS.flatMap((g) => g.vars).find((x) => x.name === k);
      valid[k] = !spec || validValue(spec.kind, v) ? v : (editing.draft.vars[k] ?? v);
    }
    applyTheme({ ...draft, id: draft.id || "draft", vars: valid, css: sanitized.css }, { persist: false, pure: true });
  }, [draft, sanitized.css, editing.draft.vars]);

  useEffect(() => {
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const id = isNew ? freeThemeId(draft.name, takenIds) : editing.editId!;
      const r = await api.saveTheme({ ...draft, id, name: draft.name.trim() });
      await api.selectTheme(id);
      savedRef.current = true;
      setPreviewing(false);
      applyTheme(r.theme);
      if (r.removed.length) {
        toast.warning(t("settings.appearance.editor.savedRemovedRefs", { count: r.removed.length, n: fmtNumber(r.removed.length) }), {
          description: r.removed.slice(0, 3).join("\n"),
        });
      } else {
        toast.success(isNew ? t("settings.appearance.editor.createdAndSwitched", { name: r.theme.name }) : t("settings.appearance.editor.saved", { name: r.theme.name }));
      }
      onSaved(r.theme);
    } catch (e) {
      toast.error(t("settings.appearance.editor.saveFailed"), { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }, [canSave, draft, isNew, editing.editId, takenIds, onSaved, t]);

  // Ctrl+S saves the theme, not the rest of the settings page.
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopImmediatePropagation();
        save();
      }
    };
    window.addEventListener("keydown", h, { capture: true });
    return () => window.removeEventListener("keydown", h, { capture: true });
  }, [save]);

  const setVar = (name: string, value: string) => setDraft((d) => ({ ...d, vars: { ...d.vars, [name]: value } }));
  const base = BUILTIN_THEMES.find((item) => item.id === draft.base);

  return (
    <div ref={top} className="scroll-mt-24">
      <Block>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label htmlFor="theme-name" className="text-xs font-medium text-muted-foreground">{isNew ? t("settings.appearance.theme.newButton") : t("settings.appearance.editor.editingLabel")}</label>
            <Input id="theme-name" value={draft.name} maxLength={60} aria-invalid={!nameOk} className="phone:h-10 text-base font-medium h-9" onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t("settings.appearance.editor.colorScheme")}</span>
            <ToggleGroup type="single" variant="outline" value={draft.scheme} onValueChange={(v) => v && setDraft({ ...draft, scheme: v as Theme["scheme"] })}>
              <ToggleGroupItem value="dark" className="phone:h-10 px-4 h-9">{t("settings.appearance.scheme.dark")}</ToggleGroupItem>
              <ToggleGroupItem value="light" className="phone:h-10 px-4 h-9">{t("settings.appearance.scheme.light")}</ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {base
            ? t("settings.appearance.editor.liveHelpBasedOn", { base: themeLabel(base, t) })
            : t("settings.appearance.editor.liveHelp")}
        </p>
      </Block>

      <Block className="pb-6">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Tabs value={tab} onValueChange={setTab} className="min-w-0">
            <TabsList className="w-full">
              <TabsTrigger value="colors" className="h-9 flex-1">{t("settings.appearance.editor.tabVariables")}</TabsTrigger>
              <TabsTrigger value="css" className="h-9 flex-1">{t("settings.appearance.editor.tabCss")}{css.trim() ? <span className="ml-1 size-1.5 rounded-full bg-highlight" /> : null}</TabsTrigger>
              <TabsTrigger value="preview" className="h-9 flex-1 lg:hidden">{t("settings.appearance.editor.tabPreview")}</TabsTrigger>
            </TabsList>

            <TabsContent value="colors" className="mt-4 flex flex-col gap-2">
              {THEME_GROUPS.map((g) => {
                const isOpen = open.has(g.title);
                return (
                  <div key={g.title} className="rounded-lg border">
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center gap-3 px-3.5 text-left text-sm font-medium"
                      aria-expanded={isOpen}
                      onClick={() => setOpen((s) => {
                        const n = new Set(s);
                        if (n.has(g.title)) n.delete(g.title);
                        else n.add(g.title);
                        return n;
                      })}
                    >
                      <span className="flex-1">{themeGroupTitle(g.title, t)}</span>
                      {!isOpen && (
                        <span className="flex -space-x-1" aria-hidden="true">
                          {g.vars.filter((v) => !v.kind).slice(0, 6).map((v) => <span key={v.name} className="size-3 rounded-full border border-black/15" style={{ background: draft.vars[v.name] }} />)}
                        </span>
                      )}
                      <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                    </button>
                    <SmoothFold open={isOpen} unmountWhenClosed>
                      <div className="grid gap-x-5 gap-y-3 border-t px-3.5 py-3.5 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2">
                        {g.vars.map((v) => (
                          <VarRow
                            key={v.name}
                            name={v.name}
                            label={themeVarLabel(v.name, v.label, t)}
                            kind={v.kind}
                            value={draft.vars[v.name] ?? ""}
                            original={editing.draft.vars[v.name]}
                            onChange={(val) => setVar(v.name, val)}
                          />
                        ))}
                      </div>
                    </SmoothFold>
                  </div>
                );
              })}
            </TabsContent>

            <TabsContent value="css" className="mt-4 flex flex-col gap-2">
              <CodeEditor
                lang="css"
                value={css}
                minHeight={240}
                placeholder={t("settings.appearance.editor.cssPlaceholder")}
                onChange={(v) => setDraft({ ...draft, css: v })}
              />
              <div className="flex flex-wrap items-start gap-x-4 gap-y-1 text-xs">
                <p className="min-w-0 flex-1 leading-relaxed text-muted-foreground">
                  {rich(t("settings.appearance.editor.cssNote"), {
                    c1: (c) => <code className="font-mono">{c}</code>,
                    c2: (c) => <code className="font-mono">{c}</code>,
                    c3: (c) => <code className="font-mono">{c}</code>,
                  })}
                </p>
                <span className={cn("tabular shrink-0", tooBig ? "text-destructive" : "text-muted-foreground")}>
                  {fmtNumber(css.length)} / {fmtNumber(MAX_THEME_CSS)}
                </span>
              </div>
              {sanitized.error && <p className="text-xs text-destructive">{sanitized.error}</p>}
              {sanitized.removed.length > 0 && (
                <div className="rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-xs">
                  <div className="text-warning">{t("settings.appearance.editor.willBeRemoved")}</div>
                  <ul className="mt-1 flex flex-col gap-0.5 font-mono text-[12px] text-foreground/80">
                    {sanitized.removed.map((r, i) => <li key={i} className="[overflow-wrap:anywhere]">{r}</li>)}
                  </ul>
                </div>
              )}
            </TabsContent>

            <TabsContent value="preview" className="mt-4 lg:hidden">
              <ThemeSample />
            </TabsContent>
          </Tabs>

          <div className="hidden lg:block">
            <div className="sticky top-20 flex flex-col gap-2 pb-16">
              <div className="text-xs font-medium text-muted-foreground">{t("settings.appearance.editor.tabPreview")}</div>
              <ThemeSample />
            </div>
          </div>
        </div>
      </Block>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-2 rounded-b-xl border-t bg-background/95 px-4 py-3 backdrop-blur phone:bottom-[calc(4rem+env(safe-area-inset-bottom))] sm:px-5">
        <span className="min-w-0 flex-1 truncate text-sm">
          {!nameOk ? <span className="text-destructive">{t("settings.validation.nameRequired")}</span>
            : bad.length ? <span className="text-destructive">{bad.length === 1 ? t("settings.appearance.editor.fixOne", { label: bad[0] }) : t("settings.appearance.editor.fixMany", { count: bad.length, n: fmtNumber(bad.length) })}</span>
            : tooBig ? <span className="text-destructive">{t("settings.appearance.editor.cssTooLong")}</span>
            : dirty ? <span className="text-muted-foreground">{isNew ? t("settings.appearance.editor.notSavedYet") : t("settings.appearance.editor.unsavedChanges")}</span>
            : <span className="text-muted-foreground">{t("settings.appearance.editor.noChanges")}</span>}
        </span>
        <Button variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={onCancel}>
          <RotateCcw className="size-4" />{t("settings.common.cancel")}
        </Button>
        <Button size="sm" className="phone:h-10 gap-1.5 h-8" onClick={save} disabled={!canSave || (!dirty && !isNew)}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{isNew ? t("settings.appearance.editor.saveAndUse") : t("settings.common.save")}
        </Button>
      </div>
    </div>
  );
}

function VarRow({ name, label, kind, value, original, onChange }: {
  name: string;
  label: string;
  kind?: "color" | "length" | "font";
  value: string;
  original?: string;
  onChange(v: string): void;
}) {
  const { t } = useI18n();
  const valid = validValue(kind, value);
  const hex = useMemo(() => (kind ? null : toHex(value)), [kind, value]);
  const changed = original !== undefined && original !== value;
  return (
    <div className="flex min-w-0 items-center gap-3">
      {kind ? (
        <div className="flex size-10 shrink-0 items-center justify-center rounded-md border text-[11px] text-muted-foreground" aria-hidden="true">
          {kind === "length" ? <span className="size-5 border-t-2 border-l-2 border-foreground/70" style={{ borderTopLeftRadius: valid ? value : 0 }} /> : <span style={{ fontFamily: valid ? value : undefined }} className="text-base text-foreground">Aa</span>}
        </div>
      ) : (
        <label className="relative size-10 shrink-0 cursor-pointer overflow-hidden rounded-md ring-1 ring-foreground/20" title={t("settings.appearance.editor.pickColorTitle", { label: label.toLowerCase() })} style={{ background: "repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 50% / 10px 10px" }}>
          <span className="absolute inset-0 rounded-md" style={{ background: valid ? value : "transparent" }} />
          <input
            type="color"
            aria-label={t("settings.appearance.editor.colorAria", { label })}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={hex ? hex.slice(0, 7) : "#000000"}
            onChange={(e) => onChange(e.target.value + (hex && hex.length === 9 ? hex.slice(7) : ""))}
          />
        </label>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-baseline gap-2 text-xs">
          <span className="truncate font-medium text-foreground/90">{label}</span>
          <code className="hidden truncate font-mono text-[11px] text-muted-foreground sm:inline">{name}</code>
          {changed && (
            <button type="button" className="ml-auto shrink-0 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline" onClick={() => onChange(original!)}>
              {t("settings.appearance.editor.varReset")}
            </button>
          )}
        </div>
        <Input
          value={value}
          spellCheck={false}
          autoComplete="off"
          aria-label={t("settings.appearance.editor.valueAria", { label })}
          aria-invalid={!valid}
          className="h-9 font-mono text-[13px] md:text-[13px]"
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}
