import { useEffect, useState } from "react";
import { Check, Copy, Download, MoreHorizontal, Paintbrush, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { rich } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { PHONE_THEMES, PhoneThemeSample, ThemePlate, phoneThemeLabel } from "@/components/settings-theme-preview";
import { resolveTheme } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { cn } from "@/lib/utils";
import { useRetainedValue } from "@/lib/motion-presence";
import type { ListedTheme } from "./theme-model.ts";

/** One theme in the phone list: sample, name, what it is, and a check on the one in use. */
export function PhoneThemeRow({ theme, active, onUse, onDelete }: { theme: ListedTheme; active: boolean; onUse(): void; onDelete?(): void }) {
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

export function ThemeTile({ theme, selected, onUse, onCustomize, onDuplicate, onExport, onRename, onDelete }: {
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
    <div className="settings-theme" data-selected={selected}>
      <button type="button" onClick={onUse} aria-pressed={selected}>
        <ThemePlate themes={theme.pair ? [resolveTheme(theme, false), resolveTheme(theme, true)] : [theme]} />
        <span className="settings-theme-name">
          <span className="truncate">{name}</span>
          {selected && <i aria-hidden="true"><Check className="size-[11px]" strokeWidth={3} /></i>}
        </span>
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" className="settings-theme-menu" aria-label={t("settings.appearance.tile.optionsAria", { name })}>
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

export function RenameDialog({ theme, onClose, onRename }: { theme: ListedTheme | null; onClose(): void; onRename(t: ListedTheme, name: string): void }) {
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
