import { ArrowUp, Inbox, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { dismissUpdatePopup } from "@/lib/update-notice";
import { openDownloadOutside, useResolvedUpdateNotice, versionOf } from "./update-bar";
import { describeUpdate } from "./update-inbox-row";

/** Floating modal pop-up when a new update arrives; dismissing moves it straight into the Inbox. */
export function UpdatePopup({ suppressed = false }: { suppressed?: boolean }) {
  const { t, fmtNumber: fmt } = useI18n();
  const { notice, st, webUpdate, busy, phase, update } = useResolvedUpdateNotice();

  if (suppressed || !notice.popup || !notice.key) return null;
  const copy = describeUpdate(st, webUpdate, busy, phase, update, () => {
    if (notice.key) dismissUpdatePopup(notice.key);
  });
  if (!copy) return null;

  const key = notice.key;
  const isGit = !webUpdate?.ready && st?.kind === "git";
  const extraCount = isGit ? Math.max(0, st.behind - st.incoming.length) : 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismissUpdatePopup(key);
      }}
    >
      <DialogContent
        data-update-popup
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="gap-4 p-6 desktop:max-w-[420px]"
      >
        <DialogHeader className="gap-3">
          <div className="flex items-center gap-2.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-foreground/[0.06] text-foreground">
              {busy ? <Loader2 className="size-5 animate-spin" strokeWidth={1.8} /> : <ArrowUp className="size-5" strokeWidth={1.9} />}
            </span>
            {copy.badge && (
              <span className="inline-flex items-center rounded-full bg-foreground/[0.06] px-2.5 py-0.5 text-xs font-medium text-foreground/80 tabular-nums">
                {copy.badge}
              </span>
            )}
          </div>
          <div className="space-y-1.5">
            <DialogTitle className="text-[17px] leading-6 font-semibold tracking-[-0.015em]">{copy.title}</DialogTitle>
            <DialogDescription className="text-[13.5px] leading-5 text-muted-foreground">{copy.body}</DialogDescription>
          </div>
        </DialogHeader>

        {isGit && st.incoming.length > 0 && (
          <div className="border-y border-[var(--et-hairline)] py-2">
            <div className="mb-1 text-[11.5px] font-medium text-muted-foreground">
              {t("shell.update.gitCommitsDetail", { count: st.behind, version: versionOf(st) })}
            </div>
            <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
              {st.incoming.map((c) => (
                <li key={c.sha} className="flex gap-2 py-0.5">
                  <span className="shrink-0 font-mono text-muted-foreground">{c.sha}</span>
                  <span className="min-w-0 flex-1 text-foreground/90">{c.subject}</span>
                </li>
              ))}
              {extraCount > 0 && (
                <li className="py-0.5 text-muted-foreground">
                  {t("shell.update.andMore", { count: extraCount, n: fmt(extraCount) })}
                </li>
              )}
            </ul>
          </div>
        )}

        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Inbox className="size-3.5 shrink-0" aria-hidden />
          <span>{t("shell.update.laterInInbox")}</span>
        </p>

        <DialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-update-dismiss
            className="rounded-full px-4"
            onClick={() => dismissUpdatePopup(key)}
          >
            {t("decks.options.notNow")}
          </Button>
          {copy.actionLabel &&
            (copy.actionHref ? (
              <Button size="sm" data-update-primary className="rounded-full px-4" asChild>
                <a
                  href={copy.actionHref}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => {
                    openDownloadOutside(e, copy.actionHref!);
                    dismissUpdatePopup(key);
                  }}
                >
                  {copy.actionLabel}
                </a>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                data-update-primary
                className="rounded-full px-4"
                disabled={copy.actionDisabled}
                onClick={() => copy.onAction?.()}
              >
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                {copy.actionLabel}
              </Button>
            ))}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
