import { createPortal } from "react-dom";
import { lazy, Suspense, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Check, CheckCheck, ChevronsLeft, CircleAlert, CircleCheck, Inbox, Info, ListFilter, MailOpen, Trash2, TriangleAlert, X } from "lucide-react";
import { api } from "@/lib/api";
import { fmtDateTime, fmtNumber, fmtRelativeTime, useI18n } from "@/lib/i18n";
import { openNotification, refreshInbox, updateInbox, useInbox, useUnread, type InboxNotification } from "@/lib/notifications";
import { clearUpdateFromInbox, markUpdateRead } from "@/lib/update-notice";
import { badgeNumber } from "@/lib/workbench-status";
import { cn } from "@/lib/utils";
import { useResolvedUpdateNotice } from "./update-bar";
const LazyInboxUpdateRow = lazy(() => import("./update-inbox-row").then((m) => ({ default: m.InboxUpdateRow })));

export const countBadge = "pointer-events-none inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-foreground px-1 text-[10.5px] font-semibold leading-none text-background tabular-nums";
export const railBadge = countBadge + " absolute -top-px -right-px ring-1 ring-sidebar";

export function InboxTrigger({ phone = false, expanded = false }: { phone?: boolean; expanded?: boolean }) {
  const { t } = useI18n();
  const inboxUnread = useUnread();
  const { notice: updateNotice } = useResolvedUpdateNotice();
  const unread = inboxUnread + (updateNotice.inInbox && updateNotice.unread ? 1 : 0);
  const [open, setOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const label = unread ? t("inbox.count", { n: fmtNumber(unread) }) : t("inbox.title");
  return (
    <>
      <button type="button" data-inbox-trigger aria-haspopup="dialog" aria-expanded={open}
        aria-label={label} title={label} onClick={(e) => { setOffset(e.currentTarget.closest<HTMLElement>("[data-shell-sidebar]")?.offsetWidth ?? 0); setOpen(true); }}
        className={cn("relative flex shrink-0 items-center justify-center text-muted-foreground outline-ring hover:bg-sidebar-accent hover:text-foreground focus-visible:outline-2",
          phone ? "size-12 rounded-full border bg-card" : "sb-item size-9 rounded-lg")}>
        <Inbox className="size-5" />
        {expanded && <span className="truncate">{t("inbox.title")}</span>}
        {unread > 0 && <span data-inbox-unread aria-hidden className={expanded ? cn("ml-auto", countBadge) : railBadge}>{badgeNumber(unread)}</span>}
      </button>
      {open && createPortal(<NotificationCenter offset={offset} close={() => setOpen(false)} />, document.body)}
    </>
  );
}

function age(created: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - created) / 60000));
  const [amount, unit] = minutes < 60 ? [minutes, "minute"] as const
    : minutes < 1440 ? [Math.floor(minutes / 60), "hour"] as const : [Math.floor(minutes / 1440), "day"] as const;
  return fmtRelativeTime(-amount, unit, { numeric: "auto", style: "narrow" });
}

function Action({ label, title = label, children, onClick, disabled, pressed }: {
  label: string; title?: string; children: ReactNode; onClick(): void; disabled?: boolean; pressed?: boolean;
}) {
  return <button type="button" aria-label={label} aria-pressed={pressed} title={title} disabled={disabled} onClick={onClick}
    className="relative flex size-8 shrink-0 items-center justify-center rounded-[6px] text-foreground/70 outline-foreground transition-colors duration-150 ease-out enabled:hover:bg-foreground/[0.06] enabled:hover:text-foreground enabled:active:bg-foreground/10 focus-visible:outline-2 disabled:text-foreground/50 aria-pressed:bg-foreground/10 aria-pressed:text-foreground motion-reduce:transition-none pointer-coarse:size-11 [&_svg]:size-4">
    {children}
  </button>;
}

const kinds = {
  info: { Icon: Info, label: "editor.typeEditor.tab.info", color: "text-muted-foreground" },
  done: { Icon: CircleCheck, label: "decks.common.done", color: "text-[color-mix(in_oklab,var(--success)_32%,var(--muted-foreground))]" },
  warn: { Icon: TriangleAlert, label: "notes.editor.callout.kind.warning", color: "text-[color-mix(in_oklab,var(--warning)_32%,var(--muted-foreground))]" },
  error: { Icon: CircleAlert, label: "notes.editor.code.error", color: "text-[color-mix(in_oklab,var(--danger)_32%,var(--muted-foreground))]" },
};

function InboxRow({ item, now, close }: { item: InboxNotification; now: number; close(): void }) {
  const { t } = useI18n();
  const unread = item.readAt === null;
  const { Icon, color, label } = kinds[item.kind];
  return (
    <li data-inbox-row={item.id} className="group relative transition-colors duration-150 ease-out hover:bg-foreground/[0.045] focus-within:bg-foreground/[0.045] motion-reduce:transition-none">
      <button type="button" className={cn("flex w-full items-start gap-2.5 px-3 text-start -outline-offset-2 outline-foreground focus-visible:outline-2",
        item.body ? "py-2.5" : "py-3 pointer-coarse:py-4")}
        onClick={() => { close(); openNotification(item); }}>
        <span className="relative mt-0.5 ms-2 shrink-0">
          {unread && <span className="absolute -start-3 top-[5px] size-1.5 rounded-full bg-new"><span className="sr-only">{t("inbox.unread")}</span></span>}
          <Icon aria-hidden className={cn("size-4", unread ? color : "text-muted-foreground")} />
          <span className="sr-only">{t(label)}</span>
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className={cn("line-clamp-2 text-[13.5px] leading-5", unread ? "font-semibold" : "font-medium text-foreground/85")}>{item.title}</span>
          {item.body && <span className="mt-0.5 line-clamp-2 text-[13px] leading-[18px] text-foreground/75">{item.body}</span>}
        </span>
        <time className={cn("max-w-[38%] shrink-0 pe-1 text-end text-[11.5px] leading-5 text-foreground/[0.83] tabular-nums [overflow-wrap:anywhere]",
          item.body ? "min-w-16 pb-7 pointer-coarse:min-w-22 pointer-coarse:pb-10" : "not-pointer-coarse:min-w-16 not-pointer-coarse:group-hover:opacity-0 not-pointer-coarse:group-focus-within:opacity-0 pointer-coarse:me-22")}
          dateTime={new Date(item.created).toISOString()} title={fmtDateTime(item.created)}>{age(item.created, now)}</time>
      </button>
      <div className={cn("pointer-events-none absolute end-3 flex opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100",
        item.body ? "bottom-1.5 transition-opacity duration-150 ease-out motion-reduce:transition-none" : "top-1/2 -translate-y-1/2")}>
        {unread && <Action label={t("editor.common.done")} onClick={() => void updateInbox(() => api.notifications.read(item.id))}><MailOpen /></Action>}
        <Action label={t("editor.common.dismiss")} onClick={() => void updateInbox(() => api.notifications.dismiss(item.id))}><X /></Action>
      </div>
    </li>
  );
}

function NotificationCenter({ offset, close }: { offset: number; close(): void }) {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const focusedRow = useRef(-1);
  const { items, unread: inboxUnread, status } = useInbox();
  const { notice: updateNotice } = useResolvedUpdateNotice();
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [now, setNow] = useState(Date.now);
  const rows = onlyUnread ? items.filter((n) => n.readAt === null) : items;
  const showUpdateRow = updateNotice.inInbox && (!onlyUnread || updateNotice.unread);
  const unread = inboxUnread + (updateNotice.inInbox && updateNotice.unread ? 1 : 0);
  const hasAny = items.length > 0 || updateNotice.inInbox;

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    sheet.current!.focus({ preventScroll: true });
    void refreshInbox();
    let timer: number | undefined;
    function syncClock() {
      clearInterval(timer);
      if (!document.hidden) {
        setNow(Date.now());
        timer = window.setInterval(() => setNow(Date.now()), 60000);
      }
    }
    syncClock();
    document.addEventListener("visibilitychange", syncClock);
    return () => {
      el.close();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", syncClock);
    };
  }, []);

  // A read or dismiss can remove the focused control after the refreshed list arrives.
  useLayoutEffect(() => {
    if (document.activeElement !== document.body || !dialog.current?.open) return;
    const rows = sheet.current!.querySelectorAll<HTMLElement>("[data-inbox-row]");
    const next = rows[Math.min(focusedRow.current, rows.length - 1)]?.querySelector<HTMLButtonElement>("button");
    (next ?? sheet.current!.querySelector<HTMLButtonElement>("header button"))?.focus();
  }, [items, status, showUpdateRow, updateNotice.unread]);

  return (
    <dialog ref={dialog} aria-labelledby="inbox-heading" data-notification-center onCancel={close}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
      className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-transparent p-0 text-foreground backdrop:bg-transparent">
      <section ref={sheet} tabIndex={-1} className="sb-dock-card flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] outline-none"
        onFocusCapture={(e) => {
          const row = e.target.closest("[data-inbox-row]");
          focusedRow.current = row ? Array.prototype.indexOf.call(row.parentElement!.children, row) : -1;
        }}
        style={{ marginInlineStart: offset, width: offset ? `min(372px, calc(100% - ${offset}px))` : "100%" }}>
        <header className="drawer-head border-b border-[var(--et-hairline)]">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <h2 id="inbox-heading" className="truncate" aria-label={unread ? t("inbox.count", { n: fmtNumber(unread) }) : undefined}>{t("inbox.title")}</h2>
            {unread > 0 && <span aria-hidden className="text-xs font-medium text-foreground/[0.83] tabular-nums">{fmtNumber(unread)}</span>}
          </div>
          <Action label={`${t("notes.database.filter")} · ${t("inbox.unread")}`} pressed={onlyUnread}
            title={onlyUnread ? t("decks.common.all") : t("inbox.unread")} onClick={() => setOnlyUnread(!onlyUnread)}>
            <ListFilter />
            {onlyUnread && <span aria-hidden className="absolute end-1 top-1 size-1.5 rounded-full bg-new" />}
          </Action>
          <Action label={t("inbox.markAll")} disabled={!unread} onClick={() => {
            if (updateNotice.inInbox && updateNotice.unread && updateNotice.key) markUpdateRead(updateNotice.key);
            if (inboxUnread > 0) void updateInbox(api.notifications.readAll);
          }}><CheckCheck /></Action>
          <Action label={t("inbox.clear")} disabled={!hasAny} onClick={() => {
            if (updateNotice.inInbox && updateNotice.key) clearUpdateFromInbox(updateNotice.key);
            if (items.length > 0) void updateInbox(api.notifications.clear);
          }}><Trash2 /></Action>
          <Action label={t("editor.common.close")} onClick={close}><ChevronsLeft /></Action>
        </header>
        {status === "failed" && <div role="alert" className="flex flex-wrap items-center justify-center gap-x-2 border-b border-[var(--et-hairline)] px-3 py-1 text-[13px]">
          {t("inbox.error")}
          <button type="button" className="min-h-8 px-1 font-medium underline underline-offset-4 outline-foreground focus-visible:outline-2 pointer-coarse:min-h-11" onClick={() => void refreshInbox()}>{t("compose.retry")}</button>
        </div>}
        {rows.length === 0 && !showUpdateRow ? status !== "failed" && (
          <div role="status" className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-sm text-foreground/75">
            <span className="grid size-10 place-items-center rounded-full bg-foreground/[0.055] text-muted-foreground">
              {status === "ready" ? <Check className="size-5" /> : <Inbox className="size-5" />}
            </span>
            {status === "ready" ? t("inbox.empty") : t("decks.common.loading")}
          </div>
        ) : (
          <ul className="min-h-0 flex-1 divide-y divide-[var(--et-hairline)] overflow-y-auto overscroll-contain">
            {showUpdateRow && (
              <Suspense fallback={null}>
                <LazyInboxUpdateRow now={now} close={close} />
              </Suspense>
            )}
            {rows.map((item) => <InboxRow key={item.id} item={item} now={now} close={close} />)}
          </ul>
        )}
      </section>
    </dialog>
  );
}
