import { useEffect, useRef } from "react";
import "./settings.css";
import { PageTitle } from "@/components/ui/workspace";
import { ChevronRight, CircleArrowUp, CloudAlert } from "lucide-react";
import { SettingsIcon } from "@/components/nav-icons";
import { useMoreTools } from "@/components/more-tools";
import { useUpdater } from "@/components/update-bar";
import { OPEN_EVENT } from "@/lib/agent-events";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { appPath, navigate } from "@/lib/router";
import { shellDestination } from "@/lib/shell-navigation";
import { useSidebarPrefs } from "@/lib/sidebar-prefs";
import { useSyncProblem } from "@/lib/use-sync-problem";

/** A real destination, including for old bookmarks and independent screen tabs. */
export function MorePage() {
  const { t } = useI18n();
  const phone = usePhone();
  const { hidden } = useSidebarPrefs();
  const { behind } = useUpdater();
  const problem = useSyncProblem();
  const page = useRef<HTMLElement>(null);
  const { tools, actions, dialog, invoker } = useMoreTools(phone ? [] : hidden, (route) => {
    // Open the phone's existing Ask sheet over More, not a redirect through Decks.
    if (phone && route === "/agents") window.dispatchEvent(new Event(OPEN_EVENT));
    else navigate(shellDestination(route));
  });

  useEffect(() => {
    if (!phone || appPath() !== "/more") return;
    // Back from a tool restores its row. Direct links never pop the user out of Etude.
    const rows = page.current?.querySelectorAll<HTMLButtonElement>("[data-more-action]");
    const last = Array.from(rows ?? []).find((el) => el.dataset.moreAction === history.state?.moreAction);
    (last ?? page.current?.querySelector("h1"))?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || appPath() !== "/more") return;
      if (document.querySelector('[role=dialog], [role=alertdialog], [role=menu], [data-agent-panel]')) return;
      e.preventDefault();
      if (history.state?.fromDock) history.back();
      else navigate("/start", { replace: true });
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [phone]);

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
        {behind > 0 && (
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
