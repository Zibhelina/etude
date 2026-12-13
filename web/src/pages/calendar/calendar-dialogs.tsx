// Compact supporting dialogs: create/edit calendar, subscribe to .ics/webcal URL,
// recurring drag/resize scope prompt, and delete calendar confirmation.
import { useEffect, useState } from "react";
import { Check, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { CalendarEditScope, CalendarInfo } from "@/lib/api";
import { CALENDAR_SWATCHES } from "./calendar-utils";
import { useRetainedValue } from "@/lib/motion-presence";

/* ----------------------------------------------------- Create / Edit Calendar */

interface CalendarFormDialogProps {
  open: boolean;
  editing: CalendarInfo | null;
  onClose: () => void;
  onSubmit: (data: { name: string; color: string; description: string; isDefault?: boolean }) => Promise<void>;
}

export function CalendarFormDialog({ open, editing, onClose, onSubmit }: CalendarFormDialogProps) {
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
      setError("Calendar name is required.");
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
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent showCloseButton={!busy} className="cal-dialog sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            {editing ? "Edit calendar" : "New calendar"}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} inert={busy} aria-busy={busy} className="flex flex-col gap-3.5 pt-1">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-form-name" className="text-xs text-muted-foreground">Name</Label>
            <Input
              id="cal-form-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Classes, Work, Study"
              className="h-9 text-sm"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Color</Label>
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
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-form-desc" className="text-xs text-muted-foreground">Description (optional)</Label>
            <Input
              id="cal-form-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short note about this calendar"
              className="h-9 text-xs"
            />
          </div>

          {(!editing || (editing.source === "local" && !editing.isDefault)) && (
            <div className="flex items-center justify-between">
              <Label htmlFor="cal-form-default" className="text-xs text-muted-foreground">
                Default for new events
              </Label>
              <Switch id="cal-form-default" checked={isDefault} onCheckedChange={setIsDefault} />
            </div>
          )}

          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" size="sm" className="h-8 text-xs" disabled={busy}>
              {busy ? "Saving…" : editing ? "Save" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ----------------------------------------------------- Subscribe via .ics URL */

interface SubscribeDialogProps {
  open: boolean;
  onClose: () => void;
  onSubscribe: (data: { url: string; name: string; color: string }) => Promise<void>;
}

export function SubscribeDialog({ open, onClose, onSubscribe }: SubscribeDialogProps) {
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
      setError("Paste an .ics or webcal:// URL.");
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
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent showCloseButton={!busy} className="cal-dialog sm:max-w-[430px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <Globe className="size-4 text-muted-foreground" />
            Subscribe to calendar
          </DialogTitle>
          <DialogDescription className="text-xs">
            Add a read-only feed from Apple iCloud (<code>webcal://</code>), Google Calendar, Outlook, or Canvas.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(e) => void handleSubmit(e)} inert={busy} aria-busy={busy} className="flex flex-col gap-3.5 pt-1">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-sub-url" className="text-xs text-muted-foreground">Feed URL</Label>
            <Input
              id="cal-sub-url"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://… or webcal://…"
              className="h-9 text-xs"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cal-sub-name" className="text-xs text-muted-foreground">Name (optional)</Label>
            <Input
              id="cal-sub-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Defaults to feed title or host"
              className="h-9 text-xs"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs text-muted-foreground">Color</Label>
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
          </div>

          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" size="sm" className="h-8 text-xs" disabled={busy}>
              {busy ? "Subscribing…" : "Subscribe & sync"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------- Recurring Scope Prompt */

interface ScopeDialogProps {
  open: boolean;
  title: string;
  description: string;
  onCancel: () => void;
  onChoose: (scope: CalendarEditScope) => void;
}

export function ScopeDialog({ open, title, description, onCancel, onChoose }: ScopeDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onCancel()}>
      <DialogContent className="cal-dialog sm:max-w-[360px]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">{title}</DialogTitle>
          <DialogDescription className="text-xs">{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5 pt-1">
          <Button variant="ghost" size="sm" className="h-9 justify-start text-xs" onClick={() => onChoose("this")}>
            This event
          </Button>
          <Button variant="ghost" size="sm" className="h-9 justify-start text-xs" onClick={() => onChoose("following")}>
            This and following
          </Button>
          <Button variant="ghost" size="sm" className="h-9 justify-start text-xs" onClick={() => onChoose("all")}>
            All events
          </Button>
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onCancel}>
            Cancel
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------- Delete Calendar Confirm */

interface DeleteCalendarDialogProps {
  calendar: CalendarInfo | null;
  onCancel: () => void;
  onConfirm: (cal: CalendarInfo) => Promise<void>;
}

export function DeleteCalendarDialog({ calendar, onCancel, onConfirm }: DeleteCalendarDialogProps) {
  const shownCal = useRetainedValue(calendar);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setError(null); }, [calendar]);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={Boolean(calendar)} onOpenChange={(v) => !v && !busy && onCancel()}>
      <DialogContent showCloseButton={!busy} className="cal-dialog sm:max-w-[380px]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">Delete “{shownCal?.name ?? ""}”?</DialogTitle>
          <DialogDescription className="text-xs">
            This removes the calendar and all of its events from your local collection.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            className="h-8 text-xs"
            disabled={busy}
            onClick={async () => {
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
            }}
          >
            {busy ? "Deleting…" : "Delete"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
