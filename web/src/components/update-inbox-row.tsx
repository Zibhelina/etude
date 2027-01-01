import { CircleArrowUp, Loader2, MailOpen, X } from "lucide-react";
import type { UpdateStatus } from "@/lib/api";
import { fmtDateTime, fmtNumber, fmtRelativeTime, t as translate, useI18n } from "@/lib/i18n";
import { desktopApp } from "@/lib/platform";
import {
  clearUpdateFromInbox,
  markUpdateRead,
  reopenUpdatePopup,
  type WebUpdateHandle,
} from "@/lib/update-notice";
import { cn } from "@/lib/utils";
import { openDownloadOutside, updateHeadline, useResolvedUpdateNotice } from "./update-bar";

export interface UpdateCopy {
  title: string;
  body: string;
  badge: string | null;
  actionLabel: string | null;
  actionHref: string | null;
  actionDisabled: boolean;
  onAction: (() => void) | null;
}

export function describeUpdate(
  st: UpdateStatus | null,
  webUpdate: WebUpdateHandle | null,
  busy: boolean,
  phase: "idle" | "checking" | "updating" | "restarting",
  runUpdate: (onDone?: () => void) => Promise<void>,
  onStarted?: () => void,
): UpdateCopy | null {
  if (webUpdate?.ready) {
    return {
      title: translate("shell.update.ready"),
      body: translate("shell.update.webReadyDetail"),
      badge: null,
      actionLabel: translate("shell.errorBoundary.reload"),
      actionHref: null,
      actionDisabled: false,
      onAction: () => {
        onStarted?.();
        webUpdate.apply();
      },
    };
  }
  if (!st || !("kind" in st) || !st.kind) return null;

  if (st.kind === "desktop") {
    const body =
      st.mode === "self"
        ? translate("shell.update.desktopSelfDetail")
        : st.mode === "system"
          ? translate("shell.update.desktopSystemDetail")
          : translate("shell.update.desktopLinkDetail");
    return {
      title: updateHeadline(st),
      body,
      badge: st.latest ? `v${st.latest}` : null,
      actionLabel: st.mode === "self" ? translate("shell.update.restartNow") : st.mode === "link" ? translate("shell.update.download") : null,
      actionHref: st.mode === "link" ? st.url : null,
      actionDisabled: false,
      onAction: st.mode === "self" ? () => void desktopApp()?.updates.restart() : null,
    };
  }

  if (st.kind === "package") {
    return {
      title: updateHeadline(st),
      body: translate("shell.update.packageDetail"),
      badge: st.latest ? `v${st.latest}` : null,
      actionLabel: translate("shell.update.openReleases"),
      actionHref: st.url,
      actionDisabled: false,
      onAction: null,
    };
  }

  if (st.kind === "git") {
    const keptCount = st.kept?.length ?? 0;
    const body =
      st.blocked ??
      (keptCount
        ? translate(st.canRestart ? "shell.update.gitKeptCanRestart" : "shell.update.gitKeptRestartAfter", { count: keptCount, n: fmtNumber(keptCount) })
        : translate(st.canRestart ? "shell.update.gitTakesMinute" : "shell.update.gitRestartAfter"));
    return {
      title: updateHeadline(st),
      body,
      badge: translate("shell.update.newCount", { count: st.behind, n: fmtNumber(st.behind) }),
      actionLabel: busy
        ? phase === "updating"
          ? translate("shell.update.updating")
          : translate("shell.update.restarting")
        : translate("shell.update.updateButton"),
      actionHref: null,
      actionDisabled: busy || !!st.blocked,
      onAction: () => void runUpdate(onStarted),
    };
  }

  return null;
}

function updateAge(checked: string | null | undefined, now: number) {
  const ts = checked ? Date.parse(checked) : NaN;
  const created = Number.isFinite(ts) ? ts : now;
  const minutes = Math.max(0, Math.floor((now - created) / 60000));
  const [amount, unit] =
    minutes < 60
      ? ([minutes, "minute"] as const)
      : minutes < 1440
        ? ([Math.floor(minutes / 60), "hour"] as const)
        : ([Math.floor(minutes / 1440), "day"] as const);
  return { created, label: fmtRelativeTime(-amount, unit, { numeric: "auto", style: "narrow" }) };
}

/** Native Inbox row for a dismissed update; matches InboxRow typography, unread dot, and hover actions. */
export function InboxUpdateRow({ now, close }: { now: number; close(): void }) {
  const { t } = useI18n();
  const { notice, st, webUpdate, busy, phase, update } = useResolvedUpdateNotice();

  if (!notice.inInbox || !notice.key) return null;
  const copy = describeUpdate(st, webUpdate, busy, phase, update);
  if (!copy) return null;

  const key = notice.key;
  const unread = notice.unread;
  const checkedAt = st && "checked" in st ? st.checked : null;
  const when = updateAge(checkedAt, now);

  return (
    <li
      data-inbox-row="etude-update"
      data-inbox-update
      className="group relative transition-colors duration-150 ease-out hover:bg-foreground/[0.045] focus-within:bg-foreground/[0.045] motion-reduce:transition-none"
    >
      <div className="flex w-full items-start gap-2.5 px-3 py-2.5 text-start">
        <span className="relative mt-0.5 ms-2 shrink-0">
          {unread && (
            <span className="absolute -start-3 top-[5px] size-1.5 rounded-full bg-new">
              <span className="sr-only">{t("inbox.unread")}</span>
            </span>
          )}
          {busy ? (
            <Loader2 aria-hidden className="size-4 animate-spin text-foreground" />
          ) : (
            <CircleArrowUp
              aria-hidden
              className={cn("size-4", unread ? "text-foreground" : "text-muted-foreground")}
            />
          )}
        </span>
        <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <button
            type="button"
            className="block w-full text-start outline-foreground focus-visible:outline-2"
            onClick={() => {
              close();
              reopenUpdatePopup(key);
            }}
          >
            <span className={cn("line-clamp-2 text-[13.5px] leading-5", unread ? "font-semibold text-foreground" : "font-medium text-foreground/85")}>
              {copy.title}
            </span>
            <span className="mt-0.5 line-clamp-2 block text-[13px] leading-[18px] text-foreground/75">{copy.body}</span>
          </button>
          {copy.actionLabel && (
            <div className="mt-2 flex items-center gap-2">
              {copy.actionHref ? (
                <a
                  href={copy.actionHref}
                  target="_blank"
                  rel="noreferrer"
                  data-inbox-update-action
                  onClick={(e) => {
                    openDownloadOutside(e, copy.actionHref!);
                    markUpdateRead(key);
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  {copy.actionLabel}
                </a>
              ) : (
                <button
                  type="button"
                  data-inbox-update-action
                  disabled={copy.actionDisabled}
                  onClick={() => {
                    markUpdateRead(key);
                    copy.onAction?.();
                  }}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-foreground px-3 text-xs font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  {busy && <Loader2 className="size-3 animate-spin" />}
                  {copy.actionLabel}
                </button>
              )}
            </div>
          )}
        </div>
        <time
          className="min-w-16 max-w-[38%] shrink-0 pe-1 pb-7 text-end text-[11.5px] leading-5 text-foreground/[0.83] tabular-nums [overflow-wrap:anywhere] pointer-coarse:min-w-22 pointer-coarse:pb-10"
          dateTime={new Date(when.created).toISOString()}
          title={fmtDateTime(when.created)}
        >
          {when.label}
        </time>
      </div>
      <div className="pointer-events-none absolute end-3 bottom-1.5 flex opacity-0 transition-opacity duration-150 ease-out group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100 motion-reduce:transition-none">
        {unread && (
          <button
            type="button"
            aria-label={t("editor.common.done")}
            title={t("editor.common.done")}
            onClick={() => markUpdateRead(key)}
            className="relative flex size-8 shrink-0 items-center justify-center rounded-[6px] text-foreground/70 outline-foreground transition-colors duration-150 ease-out hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 pointer-coarse:size-11 [&_svg]:size-4"
          >
            <MailOpen />
          </button>
        )}
        <button
          type="button"
          aria-label={t("editor.common.dismiss")}
          title={t("editor.common.dismiss")}
          data-inbox-update-dismiss
          onClick={() => clearUpdateFromInbox(key)}
          className="relative flex size-8 shrink-0 items-center justify-center rounded-[6px] text-foreground/70 outline-foreground transition-colors duration-150 ease-out hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-2 pointer-coarse:size-11 [&_svg]:size-4"
        >
          <X />
        </button>
      </div>
    </li>
  );
}
