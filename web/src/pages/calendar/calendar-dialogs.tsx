// Compact supporting dialogs: create/edit calendar, subscribe to .ics/webcal URL,
// recurring drag/resize scope prompt, and delete calendar confirmation.
import { Action, Field } from "@/components/ui/workspace";
import { useEffect, useState, type ReactNode } from "react";
import { Check, Globe } from "lucide-react";
import { useSheetDetent } from "@/components/phone-shell";
import { isPhone } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { CalendarEditScope, CalendarInfo } from "@/lib/api";
import { CALENDAR_SWATCHES } from "./calendar-utils";
import { useRetainedValue } from "@/lib/motion-presence";

/* ----------------------------------------------------- Shared shell */

/** A centred dialog on the desktop; a docked sheet with a Cancel / title / action bar on the phone. */
export function CalDialog({
  open,
  busy = false,
  title,
  icon,
  description,
  className,
  formId,
  submitLabel,
  tall,
  onClose,
  children,
}: {
  open: boolean;
  busy?: boolean;
  title: string;
  icon?: ReactNode;
  description?: ReactNode;
  className?: string;
  /** The form the phone bar submits. */
  formId?: string;
  submitLabel?: string;
  /** Phone: fill the sheet height instead of hugging the content. */
  tall?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const phone = isPhone();
  const close = () => { if (!busy) onClose(); };
  const sheet = useSheetDetent({ open: phone && open, onClose: close, expandable: false });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      {phone ? (
        <DialogContent
          ref={sheet.ref}
          showCloseButton={false}
          className="cal-dialog cal-dialog-sheet"
          data-tall={tall || undefined}
          aria-describedby={description ? undefined : ""}
          {...sheet.handlers}
        >
          <div data-grab className="cal-p-sheet-grab" aria-hidden="true" />
          {/* Keep the field focused while the bar is tapped, or the closing keyboard moves the button away first */}
          <header data-grab className="cal-p-sheet-bar" onMouseDown={(e) => e.preventDefault()}>
            <span>
              <button type="button" className="cal-p-text-btn" disabled={busy} onClick={onClose}>
                {t("editor.common.cancel")}
              </button>
            </span>
            <DialogTitle>{title}</DialogTitle>
            <span>
              {formId && (
                <button type="submit" form={formId} className="cal-p-text-btn is-strong" disabled={busy}>
                  {submitLabel}
                </button>
              )}
            </span>
          </header>
          <div className="cal-p-sheet-body">
            {description && <DialogDescription>{description}</DialogDescription>}
            {children}
          </div>
        </DialogContent>
      ) : (
        <DialogContent showCloseButton={!busy} className={cn("cal-dialog", className)}>
          <DialogHeader>
            <DialogTitle className={cn("text-base font-semibold", icon && "flex items-center gap-2")}>
              {icon}
              {title}
            </DialogTitle>
            {description && <DialogDescription className="text-xs">{description}</DialogDescription>}
          </DialogHeader>
          {children}
        </DialogContent>
      )}
    </Dialog>
  );
}

/* ----------------------------------------------------- Create / Edit Calendar */

interface CalendarFormDialogProps {
  open: boolean;
  editing: CalendarInfo | null;
  onClose: () => void;
  onSubmit: (data: { name: string; color: string; description: string; isDefault?: boolean }) => Promise<void>;
}

export function CalendarFormDialog({ open, editing, onClose, onSubmit }: CalendarFormDialogProps) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(CALENDAR_SWATCHES[0].hex);
  const [description, setDescription] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    if (editing) {
      setName(editing.name);
      setColor(editing.color);
      setDescription(editing.description);
      setIsDefault(editing.isDefault);
    } else {
      setName("");
      setColor(CALENDAR_SWATCHES[1].hex);
      setDescription("");
      setIsDefault(false);
    }
  }, [open, editing]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("calendar.error.name"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({
        name: trimmed,
        color,
        description: description.trim(),
        isDefault: editing?.source === "ics" ? undefined : isDefault,
      });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <CalDialog
      open={open}
      busy={busy}
      title={editing ? t("calendar.list.edit") : t("calendar.list.new")}
      className="max-w-[400px]"
      formId="cal-form"
      submitLabel={editing ? t("editor.common.save") : t("editor.common.create")}
      onClose={onClose}
    >
        <form id="cal-form" onSubmit={(e) => void handleSubmit(e)} inert={busy} aria-busy={busy} className="flex flex-col gap-3.5 pt-1">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-form-name" className="text-xs text-muted-foreground">{t("editor.common.name")}</Label>
            <Field
              id="cal-form-name"
              autoFocus={!isPhone() || !editing}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("calendar.form.namePlaceholder")}
            />
          </div>

          {!isPhone() && <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">{t("calendar.form.color")}</Label>
            <div className="cal-swatches">
              {CALENDAR_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  className="cal-swatch-btn"
                  aria-pressed={color.toLowerCase() === s.hex}
                  style={{ "--swatch": s.hex } as React.CSSProperties}
                  onClick={() => setColor(s.hex)}
                  aria-label={s.name}
                  title={s.name}
                >
                  {color.toLowerCase() === s.hex && <Check className="size-3 stroke-[3] text-white" />}
                </button>
              ))}
            </div>
          </div>}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-form-desc" className="text-xs text-muted-foreground">{t("calendar.form.description")}</Label>
            <Field
              id="cal-form-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("calendar.form.descriptionPlaceholder")}
            />
          </div>

          {(!editing || (editing.source === "local" && !editing.isDefault)) && (
            <div className="flex items-center justify-between">
              <Label htmlFor="cal-form-default" className="text-xs text-muted-foreground">
                {t("calendar.form.default")}
              </Label>
              <Switch id="cal-form-default" checked={isDefault} onCheckedChange={setIsDefault} />
            </div>
          )}

          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          {!isPhone() && <DialogFooter>
            <Action type="button" variant="ghost" onClick={onClose} disabled={busy}>
              {t("editor.common.cancel")}
            </Action>
            <Action type="submit" disabled={busy}>
              {busy ? t("notes.editor.common.saving") : editing ? t("editor.common.save") : t("editor.common.create")}
            </Action>
          </DialogFooter>}
        </form>
    </CalDialog>
  );
}

/* ----------------------------------------------------- Subscribe via .ics URL */

interface SubscribeDialogProps {
  open: boolean;
  onClose: () => void;
  onSubscribe: (data: { url: string; name: string; color: string }) => Promise<void>;
}

export function SubscribeDialog({ open, onClose, onSubscribe }: SubscribeDialogProps) {
  const { t } = useI18n();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(CALENDAR_SWATCHES[5].hex);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setUrl("");
    setName("");
    setColor(CALENDAR_SWATCHES[5].hex);
    setBusy(false);
    setError(null);
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const cleaned = url.trim();
    if (!cleaned) {
      setError(t("calendar.error.feedUrl"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubscribe({ url: cleaned, name: name.trim(), color });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <CalDialog
      open={open}
      busy={busy}
      title={t("calendar.list.subscribe")}
      icon={<Globe className="size-4 text-muted-foreground" />}
      description={t("calendar.subscribe.body")}
      className="max-w-[430px]"
      formId="cal-sub-form"
      submitLabel={t("editor.common.add")}
      onClose={onClose}
    >
        <form id="cal-sub-form" onSubmit={(e) => void handleSubmit(e)} inert={busy} aria-busy={busy} className="flex flex-col gap-3.5 pt-1">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-sub-url" className="text-xs text-muted-foreground">{t("calendar.subscribe.url")}</Label>
            <Field
              id="cal-sub-url"
              autoFocus
              type="url"
              autoCapitalize="none"
              autoCorrect="off"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://… or webcal://…"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-sub-name" className="text-xs text-muted-foreground">{t("calendar.subscribe.name")}</Label>
            <Field
              id="cal-sub-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("calendar.subscribe.namePlaceholder")}
            />
          </div>

          {!isPhone() && <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">{t("calendar.form.color")}</Label>
            <div className="cal-swatches">
              {CALENDAR_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  className="cal-swatch-btn"
                  aria-pressed={color === s.hex}
                  style={{ "--swatch": s.hex } as React.CSSProperties}
                  onClick={() => setColor(s.hex)}
                  aria-label={s.name}
                  title={s.name}
                >
                  {color === s.hex && <Check className="size-3 stroke-[3] text-white" />}
                </button>
              ))}
            </div>
          </div>}

          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          {!isPhone() && <DialogFooter>
            <Action type="button" variant="ghost" onClick={onClose} disabled={busy}>
              {t("editor.common.cancel")}
            </Action>
            <Action type="submit" disabled={busy}>
              {busy ? t("calendar.subscribe.busy") : t("calendar.subscribe.action")}
            </Action>
          </DialogFooter>}
        </form>
    </CalDialog>
  );
}

/* ------------------------------------------------- Recurring Scope Prompt */

interface ScopeDialogProps {
  open: boolean;
  title: string;
  description: string;
  danger?: boolean;
  onCancel: () => void;
  onChoose: (scope: CalendarEditScope) => void;
}

export function ScopeDialog({ open, title, description, danger, onCancel, onChoose }: ScopeDialogProps) {
  const { t } = useI18n();
  return (
    <CalDialog open={open} title={title} description={description} className="max-w-[360px]" onClose={onCancel}>
      <div className="cal-p-confirm flex flex-col gap-1.5 pt-1">
        {(["this", "following", "all"] as const).map((scope) =>
          isPhone() ? (
            <button key={scope} type="button" className={cn("cal-p-btn", danger && "is-danger")} onClick={() => onChoose(scope)}>
              {t(`calendar.scope.${scope}`)}
            </button>
          ) : (
            <Action key={scope} variant="ghost" className="justify-start" onClick={() => onChoose(scope)}>
              {t(`calendar.scope.${scope}`)}
            </Action>
          ),
        )}
      </div>
      {!isPhone() && (
        <DialogFooter>
          <Action variant="ghost" onClick={onCancel}>
            {t("editor.common.cancel")}
          </Action>
        </DialogFooter>
      )}
    </CalDialog>
  );
}

/* ------------------------------------------------- Delete Event Confirm (phone) */

export function DeleteEventDialog({ open, title, onCancel, onConfirm }: {
  open: boolean;
  title: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  return (
    <CalDialog open={open} title={t("calendar.event.delete")} description={title} onClose={onCancel}>
      <div className="cal-p-confirm">
        <p>{t("calendar.event.deleteBody")}</p>
        <button type="button" className="cal-p-btn is-danger" onClick={onConfirm}>
          {t("editor.common.delete")}
        </button>
      </div>
    </CalDialog>
  );
}

/* ------------------------------------------------- Delete Calendar Confirm */

interface DeleteCalendarDialogProps {
  calendar: CalendarInfo | null;
  onCancel: () => void;
  onConfirm: (cal: CalendarInfo) => Promise<void>;
}

export function DeleteCalendarDialog({ calendar, onCancel, onConfirm }: DeleteCalendarDialogProps) {
  const { t } = useI18n();
  const shownCal = useRetainedValue(calendar);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setError(null); }, [calendar]);
  const [busy, setBusy] = useState(false);
  const confirm = async () => {
    if (!calendar || busy) return;
    setError(null);
    setBusy(true);
    try {
      await onConfirm(calendar);
      onCancel();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <CalDialog
      open={Boolean(calendar)}
      busy={busy}
      title={t("calendar.list.deleteTitle", { name: shownCal?.name ?? "" })}
      description={t("calendar.list.deleteBody")}
      className="max-w-[380px]"
      onClose={onCancel}
    >
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {isPhone() ? (
        <div className="cal-p-confirm">
          <button type="button" className="cal-p-btn is-danger" disabled={busy} onClick={() => void confirm()}>
            {busy ? t("calendar.deleting") : t("editor.common.delete")}
          </button>
        </div>
      ) : (
        <DialogFooter>
          <Action variant="ghost" onClick={onCancel} disabled={busy}>
            {t("editor.common.cancel")}
          </Action>
          <Action variant="destructive" disabled={busy} onClick={() => void confirm()}>
            {busy ? t("calendar.deleting") : t("editor.common.delete")}
          </Action>
        </DialogFooter>
      )}
    </CalDialog>
  );
}
