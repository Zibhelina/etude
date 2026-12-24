// Settings → Appearance: pick a theme (applies at once, saved for every device), and make custom
// themes from CSS variables plus extra CSS, previewed live on the whole page while editing.
import { useCallback, useEffect, useState } from "react";
import { Paintbrush, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Block, Card, Group, GroupLabel, Section } from "@/components/settings-ui";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { PHONE_THEMES } from "@/components/settings-theme-preview";
import { api } from "@/lib/api";
import { applyTheme, currentTheme, type Theme } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { BUILTIN_THEMES, exportTheme, freeThemeId, normalizeTheme, parseThemeFile } from "../../../src/core/themes.ts";
import { useRetainedValue } from "@/lib/motion-presence";
import { type Editing, type ListedTheme, download, stripMeta, useRevertibleSave } from "./appearance/theme-model.ts";
export { useRevertibleSave } from "./appearance/theme-model.ts";
import { PhoneThemeRow, RenameDialog, ThemeTile } from "./appearance/theme-tiles.tsx";
import { AccentGroup } from "./appearance/accent.tsx";
import { NavigationBlock, WorkspaceSidebarBlock } from "./appearance/workspace.tsx";
import { LanguageBlock, PhoneDeckHeaderBlock, ReduceMotionBlock, SoundsBlock, WinterComposerSnowBlock, ZoomBlock } from "./appearance/preferences.tsx";
import { TypingSuggestionsBlock } from "./appearance/typing.tsx";
import { ThemeEditor } from "./appearance/theme-editor.tsx";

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

  const themeSaver = useRevertibleSave(selected, (id) => {
    const theme = themes?.find((x) => x.id === id);
    if (theme) applyTheme(theme);
    setSelected(id);
  });

  // Fetch the catalog up front so a search can land directly on a theme row.
  if (deferred) return null;

  const custom = themes?.filter((item) => !item.builtin) ?? [];
  const takenIds = custom.map((item) => item.id);

  const pick = async (theme: ListedTheme) => {
    if (theme.id === selected) return;
    applyTheme(theme);
    setSelected(theme.id);
    try {
      await themeSaver.save(theme.id, () => api.selectTheme(theme.id));
    } catch (e) {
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
          {themes && <AccentGroup theme={current ?? themes[0]} />}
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

  // The sidebar isn't on phones.
  const navigation = !editing && !phone && (
    <>
      <NavigationBlock />
      <WorkspaceSidebarBlock />
    </>
  );
  return (
    <Section
      id="appearance"
      title={t("settings.appearance.title")}
      description={t("settings.appearance.description")}
      bare
    >
      <div className="flex flex-col gap-6">
      {loadError && (
        <Card><Block>
          <p className="text-sm text-destructive">{t("settings.appearance.loadError", { error: loadError })}</p>
          <div>
            <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={load}>{t("settings.common.tryAgain")}</Button>
          </div>
        </Block></Card>
      )}

      {!themes && !loadError && (
        <div>
          <GroupLabel>{t("settings.appearance.theme.title")}</GroupLabel>
          <div className="et-sk-plate settings-themes px-[18px] py-4" aria-hidden="true">
            <div>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <div key={i} className="flex flex-col gap-2.5 p-2">
                  <span className="et-shimmer block h-[74px] rounded-[8px]" />
                  <span className="et-shimmer block h-3 w-3/5 rounded-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {themes && editing && (
        <Card>
          <ThemeEditor
            key={editing.editId ?? "new"}
            editing={editing}
            takenIds={takenIds}
            restore={themes.find((item) => item.id === selected) ?? BUILTIN_THEMES[0]}
            onCancel={() => setEditing(null)}
            onSaved={onSaved}
          />
        </Card>
      )}

      {themes && !editing && (
        <>
          <Group
            title={t("settings.appearance.theme.title")}
            landmark
            aside={
              <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => startEdit(themes.find((item) => item.id === selected) ?? themes[0], true)}>
                <Plus className="size-4" />{t("settings.appearance.theme.newButton")}
              </Button>
            }
          >
            <Block className="py-4">
              <div className="settings-themes">
                <div role="group" aria-label={t("settings.appearance.theme.title")}>
                  {themes.filter((item) => item.builtin).map((item) => (
                    <ThemeTile key={item.id} theme={item} selected={item.id === selected} onUse={() => pick(item)} onCustomize={() => startEdit(item, true)} onDuplicate={() => duplicate(item)} onExport={() => download(`${item.id}.theme.json`, exportTheme(stripMeta(item)))} />
                  ))}
                </div>
              </div>
            </Block>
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
                  className="flex items-center gap-3 rounded-[12px] bg-foreground/[0.04] px-3.5 py-3 text-left text-[13px] text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground"
                >
                  <Paintbrush className="size-4 shrink-0" />
                  <span>
                    <span className="block">{t("settings.appearance.customThemes.empty")}</span>
                    <span className="block text-xs">{t("settings.appearance.customThemes.makeFrom", { name: themeLabel(themes.find((item) => item.id === selected) ?? BUILTIN_THEMES.find((item) => item.id === "midnight")!, t) })}</span>
                  </span>
                </button>
              ) : (
                <div className="settings-themes">
                  <div>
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
                </div>
              )}
            </Block>
          </Group>
          <AccentGroup theme={themes.find((item) => item.id === selected) ?? themes[0]} />
        </>
      )}

      {!editing && (
        <Card>
          <LanguageBlock />
          <ZoomBlock />
          <ReduceMotionBlock />
          <SoundsBlock />
          <WinterComposerSnowBlock />
          <TypingSuggestionsBlock />
        </Card>
      )}
      {navigation && <Group title={t("settings.page.navigation")}>{navigation}</Group>}
      </div>

      <RenameDialog theme={renaming} onClose={() => setRenaming(null)} onRename={rename} />

      {confirmDelete}
    </Section>
  );
}
