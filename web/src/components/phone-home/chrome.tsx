import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Logo } from "@/components/logo";
import { PhoneAskButton, PhoneMenuButton } from "@/components/phone-shell";
import { cn } from "@/lib/utils";
import { AgendaPlaceholderRows, HomeEmblem } from "./shared";

export interface HomePathRow {
  id: string;
  icon: ReactNode;
  title: string;
  description?: string;
  onClick(): void;
}

/** Settings-style open hairline rows for Day-0 pathways and unactivated pillars. */
export function HomePathList({ rows }: { rows: HomePathRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="home-paths">
      {rows.map((row) => (
        <li key={row.id}>
          <button type="button" className="home-path" onClick={row.onClick}>
            <span className="home-path-ic">{row.icon}</span>
            <span className="min-w-0">
              <span className="home-path-t">{row.title}</span>
              {row.description && <span className="home-path-d">{row.description}</span>}
            </span>
            <ChevronRight className="home-path-ch size-4" strokeWidth={2} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function HomeTopBar({ children, folded = false, hidden }: {
  children: ReactNode;
  folded?: boolean;
  hidden?: boolean;
}) {
  return (
    <div
      hidden={hidden}
      data-folded={folded}
      data-collapse-driven="true"
      className="score-fold fixed inset-x-0 top-0 z-20 flex h-[calc(3.75rem+env(safe-area-inset-top))] items-end desktop:hidden"
    >
      <div className="relative z-10 flex h-[3.75rem] w-full items-center justify-between gap-2 px-4">
        {children}
      </div>
    </div>
  );
}

export function HomeLoadingSkeleton() {
  const { t } = useI18n();
  return (
    <div className="home-root home-phone-root min-h-dvh" role="status" aria-busy="true" aria-label={t("decks.common.loading")}>
      <HomeTopBar>
        <PhoneMenuButton className="-ml-2 opacity-60" />
        <div className="flex shrink-0 items-center gap-0 opacity-45 pointer-events-none" aria-hidden="true">
          <span className="m-glass-btn size-11 grid place-items-center">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[19px]">
              <path d="M4 7h4m4 0h8M4 17h10m4 0h2M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z" />
            </svg>
          </span>
          <span className="m-glass-btn -mr-2 size-11 grid place-items-center">
            <Logo className="size-[22px] text-current" />
          </span>
        </div>
      </HomeTopBar>
      <header className="home-p-pad pt-[calc(55px+env(safe-area-inset-top))]">
        <h1 className="home-p-h1">{t("shell.nav.home")}</h1>
      </header>
      <div className="home-s1-placeholder" aria-hidden="true">
        <div className="home-s1-sk-card">
          <div className="home-s1-sk-head">
            <span className="m-shimmer h-3 w-16 rounded-[4px]" />
            <span className="m-shimmer h-[26px] w-[186px] rounded-[7px]" />
            <span className="m-shimmer h-3.5 w-[118px] rounded-[5px]" />
          </div>
          <div className="home-s1-sk-foot">
            <span className="m-shimmer h-3.5 w-14 rounded-[4px]" />
            <span className="m-shimmer h-3.5 w-12 rounded-[4px]" />
          </div>
        </div>
      </div>
      <div className="home-s1-dots opacity-45" aria-hidden="true">
        <i className="is-on" />
        <i />
        <i />
        <i />
      </div>
      <div className="m-shimmer mx-auto my-3.5 h-[14px] w-44 rounded-[5px]" aria-hidden="true" />
      <div className="home-s1-sk-cta m-shimmer" aria-hidden="true" />
      <div className="home-p-mod">
        <div className="home-p-mod-head">
          <h2 className="opacity-55">{t("shell.nav.agenda")}</h2>
        </div>
        <div className="home-p-week" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="home-p-sk-day">
              <span className="m-shimmer h-2.5 w-6 rounded-[3px]" />
              <span className="m-shimmer size-8 rounded-full" />
            </div>
          ))}
        </div>
        <div className="home-p-agenda-list" aria-hidden="true">
          <AgendaPlaceholderRows />
        </div>
      </div>
    </div>
  );
}

/** Clean open-canvas recovery block when GET /api/home fails unexpectedly. */
export function HomeErrorBlock({
  onRetry,
  onOpenLibrary,
  onOpenNotebook,
  mobile = false,
}: {
  onRetry(): void;
  onOpenLibrary(): void;
  onOpenNotebook(): void;
  mobile?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div className={cn("home-root", mobile && "home-phone-root")}>
      {mobile && (
        <HomeTopBar>
          <PhoneMenuButton className="-ml-2" />
          <PhoneAskButton />
        </HomeTopBar>
      )}
      <div className={mobile ? "home-p-recovery" : "home-scroll"}>
        <div className={mobile ? "home-p-empty" : "home-col pt-10"} role="alert">
          <HomeEmblem kind="error" className={mobile ? undefined : "mb-4"} />
          <h1 id="home-error-heading" className="home-hero-h">
            {mobile ? t("home.phone.errorTitle") : t("home.error.title")}
          </h1>
          <p className="home-hero-body">{t("home.error.body")}</p>
          <div className="home-acts">
            <button type="button" className={mobile ? "home-p-cta" : "home-cta"} onClick={onRetry}>
              {t("home.error.tryAgain")}
            </button>
            <button type="button" className="home-tact" onClick={onOpenLibrary}>
              {mobile ? t("home.phone.openLibrary") : t("home.error.openLibrary")}
            </button>
            <button type="button" className="home-tact" onClick={onOpenNotebook}>
              {mobile ? t("home.phone.openNotebook") : t("home.error.openNotebook")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
