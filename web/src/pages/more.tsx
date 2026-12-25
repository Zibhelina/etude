// More destination: on phone renders grouped inset rows under the shared fading title bar;
// on desktop renders the grouped matte More tools & actions page.
import { useEffect, useRef, type ReactNode, type Ref } from "react";
import "./settings.css";
import { PageTitle } from "@/components/ui/workspace";
import { ChevronRight, CircleArrowUp, CircleHelp, CloudAlert, Search } from "lucide-react";
import { SettingsIcon } from "@/components/nav-icons";
import { useMoreTools } from "@/components/more-tools";
import { PhoneGlassButton, PhoneMenuButton, PhoneTitle } from "@/components/phone-shell";
import { HubTabIcon, PhoneImportIcon } from "@/components/phone-icons";
import { useUpdater } from "@/components/update-bar";
import { OPEN_EVENT } from "@/lib/agent-events";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { serverless } from "@/lib/native";
import { usePhone } from "@/lib/phone";
import {
  clearOpenedFromMore,
  HUB_ITEMS,
  markOpenedFromMore,
  openPhoneDrawer,
  setPhoneNavDir,
  setPhoneTransitionOrigin,
  type HubId,
} from "@/lib/phone-nav";
import { isNativeApp } from "@/lib/platform";
import { appPath, navigate } from "@/lib/router";
import { shellDestination } from "@/lib/shell-navigation";
import { useSidebarPrefs } from "@/lib/sidebar-prefs";
import { useSyncProblem } from "@/lib/use-sync-problem";

const HUB_GROUPS: { id: string; heading: string; items: HubId[] }[] = [
  { id: "study", heading: "shell.more.groupStudy", items: ["courses", "games", "study", "agenda", "stats"] },
  { id: "library", heading: "shell.more.groupLibrary", items: ["browse", "types", "market", "archive"] },
];

function HubRow({ icon, title, sub, onClick, ref, ...rest }: {
  icon: ReactNode;
  title: string;
  sub?: string;
  onClick(el: HTMLElement): void;
  ref?: Ref<HTMLButtonElement>;
  "data-hub-tile"?: HubId;
  "data-more-action"?: string;
}) {
  return (
    <button
      type="button"
      ref={ref}
      className="m-more-row"
      onClick={(e) => {
        haptic("light");
        onClick(e.currentTarget);
      }}
      {...rest}
    >
      {icon}
      <span className="m-more-row-text">
        <strong>{title}</strong>
        {sub && <small>{sub}</small>}
      </span>
      <ChevronRight className="m-more-row-go" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

/** A real destination, including for old bookmarks and independent screen tabs. */
export function MorePage() {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  const { st, behind } = useUpdater();
  const showUpdate = !isNativeApp() && !serverless() && behind > 0;
  const { hidden } = useSidebarPrefs();
  const problem = useSyncProblem();
  const page = useRef<HTMLElement>(null);
  const { tools, actions, dialog, invoker } = useMoreTools(phone ? [] : hidden, (route) => {
    if (phone && route === "/agents") window.dispatchEvent(new Event(OPEN_EVENT));
    else navigate(shellDestination(route));
  });

  useEffect(() => {
    if (!phone) return;
    clearOpenedFromMore();
    if (appPath() !== "/more") return;
    const rows = page.current?.querySelectorAll<HTMLButtonElement>("[data-more-action]");
    const last = Array.from(rows ?? []).find((el) => el.dataset.moreAction === history.state?.moreAction);
    (last ?? page.current?.querySelector("h1"))?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || appPath() !== "/more") return;
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], [data-agent-panel]")) return;
      e.preventDefault();
      if (history.state?.fromDock) history.back();
      else navigate("/start", { replace: true });
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [phone]);

  if (phone) {
    const open = (to: string, el?: HTMLElement) => {
      if (el) setPhoneTransitionOrigin(el);
      markOpenedFromMore();
      setPhoneNavDir("push");
      navigate(to);
    };
    const row = (id: HubId) => {
      const item = HUB_ITEMS.find((x) => x.id === id)!;
      const actionKey = id === "settings" ? "settings" : item.to;
      return (
        <HubRow
          key={id}
          data-hub-tile={id}
          data-more-action={actionKey}
          icon={<HubTabIcon id={id} />}
          title={t(item.labelKey)}
          sub={t(item.subKey)}
          onClick={(el) => open(item.to, el)}
        />
      );
    };
    const importAction = actions.find((action) => action.id === "import");
    // Help links out to the website, so it stays off the native apps.
    const helpAction = isNativeApp() ? undefined : actions.find((action) => action.id === "help");
    return (
      <section
        ref={page}
        data-phone-more
        data-more-page
        className="min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom))]"
        onClickCapture={(event) => {
          const id = (event.target as Element).closest<HTMLElement>("[data-more-action]")?.dataset.moreAction;
          if (id) history.replaceState({ ...history.state, moreAction: id }, "");
        }}
      >
        <PhoneTitle
          title={t("shell.more.title")}
          menu={<PhoneMenuButton className="-ml-2" dot={showUpdate} />}
          actions={
            <PhoneGlassButton
              label={t("shell.phone.searchAria")}
              data-more-search-btn
              className="-mr-2"
              onClick={() => openPhoneDrawer("search")}
            >
              <Search className="size-[20px]" strokeWidth={1.75} />
            </PhoneGlassButton>
          }
        />
        <div className="m-more-groups">
          {(problem || showUpdate) && (
            <div className="m-more-card">
              {problem && (
                <HubRow data-more-action="sync" icon={<CloudAlert strokeWidth={1.75} />} title={t(problem)} onClick={() => open("/settings#sync")} />
              )}
              {showUpdate && st && (
                <HubRow
                  data-more-action="update"
                  icon={<CircleArrowUp strokeWidth={1.75} />}
                  title={st.kind === "git"
                    ? t("shell.more.updateGit", { count: behind, n: fmtNumber(behind) })
                    : t("shell.update.versionOut", { version: st.latest ?? "" })}
                  onClick={() => open("/settings#about")}
                />
              )}
            </div>
          )}
          {HUB_GROUPS.map(({ id, heading, items }) => (
            <section key={id} aria-labelledby={`more-${id}`}>
              <h2 id={`more-${id}`} className="m-more-heading">{t(heading)}</h2>
              <div className="m-more-card">{items.map(row)}</div>
            </section>
          ))}
          <div className="m-more-card">
            {importAction && (
              <HubRow data-more-action="import" icon={<PhoneImportIcon />} title={t("home.blank.pathImportTitle")} onClick={importAction.select} />
            )}
            {row("settings")}
            {helpAction && (
              <HubRow ref={invoker} data-more-action="help" icon={<CircleHelp strokeWidth={1.75} />} title={helpAction.label} onClick={helpAction.select} />
            )}
          </div>
        </div>
        {dialog}
      </section>
    );
  }

  return (
    <section ref={page} className="more-page" data-more-page>
      <PageTitle tabIndex={-1} className="outline-none">{t("shell.more.title")}</PageTitle>
      <nav aria-label={t("shell.more.title")} onClickCapture={(event) => {
        const id = (event.target as Element).closest<HTMLElement>("[data-more-action]")?.dataset.moreAction;
        if (id && phone) history.replaceState({ ...history.state, moreAction: id }, "");
      }}>
        {tools.length > 0 && <div className="more-group">{tools.map(({ id, label, icon, hint, select }) => (
          <button type="button" key={id} data-more-action={id} className="more-row" onClick={select} aria-label={label} aria-description={hint ?? undefined}>
            {icon}<span className="flex-1">{label}{hint && <small>{hint}</small>}</span><ChevronRight />
          </button>
        ))}</div>}
        <div className="more-group">
        {actions.map(({ id, label, icon, select }) => (
          <button type="button" key={id} ref={id === "help" ? invoker : undefined} data-more-action={id} className="more-row" onClick={select}>
            {icon}<span className="flex-1">{label}</span><ChevronRight />
          </button>
        ))}
        <button type="button" className="more-row" data-more-action="settings" onClick={() => navigate("/settings")}>
          <SettingsIcon className="size-5" /><span className="flex-1">{t("shell.nav.settings")}</span><ChevronRight />
        </button>
        {problem && (
          <button type="button" className="more-row" data-more-action="sync" onClick={() => navigate("/settings#sync")}>
            <CloudAlert /><span className="flex-1">{t(problem)}</span><ChevronRight />
          </button>
        )}
        {showUpdate && (
          <button type="button" className="more-row" data-more-action="update" onClick={() => navigate("/settings#about")}>
            <CircleArrowUp /><span className="flex-1">{t("shell.more.updateReady")}</span><ChevronRight />
          </button>
        )}
        </div>
      </nav>
      {dialog}
    </section>
  );
}
