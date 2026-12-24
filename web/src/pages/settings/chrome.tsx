import { t as tr } from "@/lib/i18n";
import { memo } from "react";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { PhoneAskButton, PhoneMenuButton } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";

/** A section's content, drawn again only when something it reads changes (not for each letter of a search). */
export const SectionBody = memo(
  function SectionBody({ render }: { reads: readonly unknown[]; render(): React.ReactNode }) {
    return render();
  },
  (a, b) => a.reads.length === b.reads.length && a.reads.every((v, i) => Object.is(v, b.reads[i])),
);

/** The top bar every phone Settings screen shares: menu (or ‹ Settings) on the left, the centred title, Ask on the right. */
export function PhoneSettingsBar({ title, onBack, folded }: { title: string | null; onBack?: () => void; folded: boolean }) {
  return (
    <div
      data-collapse-driven={onBack ? undefined : "true"}
      data-folded={folded ? "true" : "false"}
      className="phone-settings-bar fixed inset-x-0 top-0 z-20 flex h-[calc(3.75rem+env(safe-area-inset-top))] items-end"
    >
      <div className="relative z-10 flex h-[3.75rem] w-full items-center justify-between gap-2 px-4">
        <div className="shrink-0">
          {onBack ? (
            <button
              type="button"
              data-phone-back=""
              aria-label={tr("settings.phone.back")}
              onClick={() => {
                haptic("light");
                onBack();
              }}
              className="-ml-2 inline-flex min-h-[44px] items-center gap-0.5 rounded-[12px] pr-2.5 pl-0.5 text-[16px] font-[520] text-[var(--phone-sub,var(--muted-foreground))] transition-colors active:bg-[var(--phone-wash)] active:text-foreground"
            >
              <ChevronLeft className="size-[21px] shrink-0" strokeWidth={2} aria-hidden="true" />
              <span>{tr("settings.page.settings_74a883")}</span>
            </button>
          ) : (
            <PhoneMenuButton className="-ml-2" />
          )}
        </div>
        <span
          key={title ?? "__root"}
          aria-hidden={!folded}
          className={cn(
            "pointer-events-none absolute inset-y-0 left-1/2 max-w-[46%] -translate-x-1/2 truncate text-[17px] leading-[3.75rem] font-[620] tracking-[-0.018em] text-foreground",
            !onBack && "phone-collapse-nav-title",
          )}
        >
          {title ?? tr("settings.page.settings_74a883")}
        </span>
        <PhoneAskButton />
      </div>
    </div>
  );
}

/** One centred message on the open canvas: nothing found, or Settings couldn't load. */
export function PhoneSettingsState({ icon, title, text, action, inline }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode; inline?: boolean }) {
  return (
    <div className="phone-settings-state" data-inline={inline ? "" : undefined} role="status">
      <span className="phone-settings-state-icon" aria-hidden="true">{icon}</span>
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

/** The shape of the page while settings load: the root list, or a section's cards. */
export function PhoneSettingsSkeleton({ section }: { section: boolean }) {
  const rows = (n: number) => (
    <div className="phone-settings-skeleton-card">
      {Array.from({ length: n }, (_, i) => (
        <div key={i}>
          <span className="m-shimmer size-5 shrink-0 rounded-[6px]" />
          <span className="m-shimmer h-3.5 rounded-[5px]" style={{ width: `${34 + ((i * 17) % 28)}%` }} />
        </div>
      ))}
    </div>
  );
  return (
    <div
      role="status"
      aria-label={tr("settings.phone.loading")}
      className={cn("m-reveal mx-auto flex w-full max-w-xl flex-col gap-6 px-5 pb-12", section ? "pt-[calc(5.125rem+env(safe-area-inset-top))]" : "pt-[calc(55px+env(safe-area-inset-top))]")}
    >
      {!section && (
        <div className="flex flex-col gap-4">
          <span className="m-shimmer h-9 w-36 rounded-[8px]" />
          <span className="m-shimmer h-[42px] w-full rounded-full" />
          <div className="phone-settings-account" aria-hidden="true">
            <span className="m-shimmer size-[52px] shrink-0 rounded-full" />
            <span className="flex flex-1 flex-col gap-2">
              <span className="m-shimmer h-4 w-32 rounded-[5px]" />
              <span className="m-shimmer h-3 w-44 rounded-[5px]" />
            </span>
          </div>
        </div>
      )}
      {rows(3)}
      {rows(2)}
      {section && rows(3)}
    </div>
  );
}
