// Settings → Privacy: the two anonymous telemetry toggles (src/core/telemetry.ts says what each sends), Activity (your
// own time and typing for Stats, kept on this device: src/core/activity.ts), and the Market authors you hid.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { api, invalidateApiCache, type ActivityStatus } from "@/lib/api";
import { fmtDate, useI18n } from "@/lib/i18n";
import { activityChanged } from "@/lib/activity";
import { cn } from "@/lib/utils";
import { BigSwitch, Block, Section } from "@/components/settings-ui";

type Prefs = { errorReports: boolean; usageStats: boolean };

export function PrivacySection() {
  const { t } = useI18n();
  const [saved, setSaved] = useState<Prefs | null>(null);
  const [pending, setPending] = useState<Partial<Prefs>[]>([]);
  const writes = useRef(Promise.resolve());
  const prefs = saved && pending.reduce<Prefs>((current, patch) => Object.assign(current, patch), { ...saved });
  const [active, setActive] = useState(true);
  const [resetting, setResetting] = useState(false);
  useEffect(() => {
    let live = true;
    api.telemetry().then(
      (res) => {
        if (!live) return;
        setSaved(res.prefs);
        setActive(res.active);
      },
      () => { if (live) setActive(false); },
    );
    return () => { live = false; };
  }, []);

  const set = (key: keyof Prefs, value: boolean) => {
    if (!prefs) return;
    const patch = { [key]: value };
    // Replay newer clicks over each server response, including changes from the CLI.
    setPending((edits) => [...edits, patch]);
    writes.current = writes.current.then(async () => {
      try {
        const next = await api.saveSettings({ privacy: patch });
        setSaved(next.privacy);
      } catch (e) {
        // Queue cleanup can fail after commit. Read settings directly without reopening the queue.
        invalidateApiCache("settings", "telemetry");
        try {
          const { privacy } = await api.settings({ fresh: true });
          setSaved(privacy);
          if (privacy[key] !== value) {
            toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
          } else if (!value) {
            toast.warning(t("settings.common.saved"), {
              description: t("settings.privacy.queueCleanupWarning"),
            });
          }
        } catch (refreshError) {
          toast.error(t("settings.common.couldNotSave"), { description: (refreshError as Error).message });
        }
      } finally {
        setPending((edits) => edits.slice(1));
      }
    });
  };

  const resetId = async () => {
    setResetting(true);
    try {
      const result = await api.telemetryResetId();
      if (result.reset) toast.success(t("settings.privacy.resetIdToast"));
      else {
        setSaved((current) => current && { ...current, usageStats: false });
        toast.info(t("settings.privacy.usageTitle"), { description: t("settings.common.off") });
      }
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setResetting(false);
    }
  };

  return (
    <Section id="privacy" title={t("settings.privacy.title")} description={t("settings.privacy.description")}>
      <Block
        title={<label htmlFor="privacy-errors">{t("settings.privacy.errorsTitle")}</label>}
        description={t("settings.privacy.errorsDescription")}
        aside={<BigSwitch id="privacy-errors" checked={prefs?.errorReports ?? true} disabled={!prefs || resetting} onCheckedChange={(v) => set("errorReports", v)} />}
      />
      <Block
        title={<label htmlFor="privacy-usage">{t("settings.privacy.usageTitle")}</label>}
        description={t("settings.privacy.usageDescription")}
        aside={<BigSwitch id="privacy-usage" checked={prefs?.usageStats ?? true} disabled={!prefs || resetting} onCheckedChange={(v) => set("usageStats", v)} />}
      />
      {prefs?.usageStats && (
        <Block
          title={t("settings.privacy.resetIdTitle")}
          description={t("settings.privacy.resetIdDescription")}
          stackAside="phone"
          aside={
            <Button size="sm" variant="outline" className="phone:h-10 h-8" disabled={resetting || pending.length > 0} onClick={() => void resetId()} data-telemetry-reset-id>
              <RotateCcw className="size-4" />
              {t("settings.privacy.resetIdAction")}
            </Button>
          }
        />
      )}
      {prefs && !active && (
        <Block description={t("settings.privacy.inactiveNote")} />
      )}
    </Section>
  );
}

const KEEP: { days: number; labelKey: string }[] = [
  { days: 30, labelKey: "settings.privacy.activity.keep30d" },
  { days: 90, labelKey: "settings.privacy.activity.keep90d" },
  { days: 365, labelKey: "settings.privacy.activity.keepYear" },
  { days: 0, labelKey: "settings.privacy.activity.keepForever" },
];

/**
 * Settings → Privacy → Activity: your own time and typing per page, file, chat and screen, for Stats. Off unless you
 * turn it on; kept in this collection on this device, never synced, shared or sent (src/core/activity.ts).
 */
export function ActivitySection() {
  const { t } = useI18n();
  const [s, setS] = useState<ActivityStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = () => api.activity().then(setS, () => setS(null));
  useEffect(() => void load(), []);

  const save = async (p: { on?: boolean; keepDays?: number; deleteAll?: boolean }, done?: string) => {
    setBusy(true);
    try {
      const r = await api.saveActivity(p);
      if (p.on !== undefined) await activityChanged(r.on);
      await load();
      if (done) toast.success(done);
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const clear = async () => {
    setBusy(true);
    try {
      const r = await api.clearActivity();
      await load();
      toast.success(r.deleted ? t("settings.privacy.activity.deletedToast") : t("settings.privacy.activity.nothingToDelete"));
    } catch (e) {
      toast.error(t("settings.common.couldNotDelete"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const toggle = (v: boolean) => {
    if (v) return void save({ on: true }, t("settings.privacy.activity.turnedOnToast"));
    // Off: keep what's there, or delete it too.
    if (s?.rows) setAsking(true);
    else void save({ on: false });
  };

  return (
    <Section id="activity" title={t("settings.privacy.activity.title")} description={t("settings.privacy.activity.description")}>
      <Block
        title={<label htmlFor="privacy-activity">{t("settings.privacy.activity.trackTitle")}</label>}
        description={t("settings.privacy.activity.trackDescription")}
        aside={<BigSwitch id="privacy-activity" checked={s?.on ?? false} disabled={!s || busy} onCheckedChange={toggle} />}
      />
      {s && (s.on || s.rows > 0) && (
        <Block
          title={t("settings.privacy.activity.keepTitle")}
          description={s.rows ? t("settings.privacy.activity.keepSince", { date: fmtDate(s.since!, { month: "short", day: "numeric", year: "numeric" }) }) : t("settings.privacy.activity.keepDropped")}
          stackAside
          aside={
            <span className="inline-flex flex-wrap items-center gap-0.5 rounded-[10px] border border-border bg-background/60 p-[3px] phone:gap-1.5 phone:border-0 phone:bg-transparent phone:p-0" role="radiogroup" aria-label={t("settings.privacy.activity.keepAria")}>
              {KEEP.map((k) => {
                const active = s.keepDays === k.days;
                return (
                  <button
                    key={k.days}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={busy}
                    data-activity-keep={k.days}
                    onClick={() => void save({ keepDays: k.days })}
                    className={cn(
                      "h-8 phone:h-9 rounded-[8px] px-2.5 phone:rounded-[var(--et-r-control)] phone:px-3.5 text-[12.5px] phone:text-[13px] transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50",
                      active ? "bg-primary font-semibold text-primary-foreground" : "font-medium text-muted-foreground hover:text-foreground phone:bg-[var(--phone-wash)]",
                    )}
                  >
                    {t(k.labelKey)}
                  </button>
                );
              })}
            </span>
          }
        />
      )}
      {s && s.rows > 0 && (
        <Block
          title={t("settings.privacy.activity.deleteTitle")}
          description={t("settings.privacy.activity.deleteDescription")}
          stackAside="phone"
          aside={<Button size="sm" variant="outline" className="phone:h-10 h-8" disabled={busy} onClick={() => void clear()} data-activity-delete><Trash2 className="size-4" />{t("settings.common.delete")}</Button>}
        />
      )}
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("settings.privacy.activity.stopDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("settings.privacy.activity.stopDialogDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("settings.common.cancel")}</AlertDialogCancel>
            <Button variant="outline" data-activity-off-keep onClick={() => { setAsking(false); void save({ on: false }, t("settings.privacy.activity.offKeepToast")); }}>{t("settings.privacy.activity.turnOffKeep")}</Button>
            <Button variant="destructive" data-activity-off-delete onClick={() => { setAsking(false); void save({ on: false, deleteAll: true }, t("settings.privacy.activity.offDeleteToast")); }}>{t("settings.privacy.activity.turnOffDelete")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Section>
  );
}

/** Authors hidden from the Market (an entry's menu → Hide everything from…). Kept in your settings and synced. */
export function HiddenAuthorsSection() {
  const { t } = useI18n();
  const [list, setList] = useState<{ author: string; since: string }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    api.hiddenAuthors().then((r) => setList(r.hiddenAuthors), () => setList([]));
  }, []);
  const show = async (author: string) => {
    setBusy(author);
    try {
      const r = await api.showAuthor(author);
      setList((l) => l?.filter((h) => r.hiddenAuthors.includes(h.author)) ?? null);
      toast.success(t("settings.privacy.hiddenAuthors.shownToast", { author }));
    } catch (e) {
      toast.error(t("settings.privacy.hiddenAuthors.showFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Section id="market-hidden" title={t("settings.privacy.marketTitle")} description={t("settings.privacy.marketDescription")}>
      <Block
        title={t("settings.privacy.hiddenAuthors.title")}
        description={
          list?.length
            ? t("settings.privacy.hiddenAuthors.descriptionSome")
            : t("settings.privacy.hiddenAuthors.descriptionEmpty")
        }
      >
        {!!list?.length && (
          <ul className="flex flex-col gap-2" data-hidden-authors>
            {list.map((h) => (
              <li key={h.author} className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm">{h.author}</span>
                <Button size="sm" variant="outline" className="phone:h-10 h-8" disabled={busy === h.author} onClick={() => void show(h.author)} data-show-author={h.author}>{t("settings.privacy.hiddenAuthors.showAgain")}</Button>
              </li>
            ))}
          </ul>
        )}
      </Block>
    </Section>
  );
}
