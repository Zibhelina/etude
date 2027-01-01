import { Button } from "@/components/ui/button";
import type { UpdateStatus } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { desktopApp } from "@/lib/platform";
import { openDownloadOutside, updateHeadline, versionOf } from "./update-bar";

function DesktopDetails({ st }: { st: Extract<UpdateStatus, { kind: "desktop" }> }) {
  const { t } = useI18n();
  const text =
    st.mode === "self"
      ? t("shell.update.desktopSelfDetail")
      : st.mode === "system"
        ? t("shell.update.desktopSystemDetail")
        : t("shell.update.desktopLinkDetail");
  return (
    <div className="px-4 py-3 text-sm">
      <div className="font-medium">{updateHeadline(st)}</div>
      <div className="mt-1 text-xs text-muted-foreground">{text}</div>
      {st.mode === "self" ? (
        <Button size="sm" className="mt-3" onClick={() => void desktopApp()?.updates.restart()}>
          {t("shell.update.restartNow")}
        </Button>
      ) : st.mode === "link" ? (
        <Button size="sm" className="mt-3" asChild>
          <a href={st.url} target="_blank" rel="noreferrer" onClick={(e) => openDownloadOutside(e, st.url)}>
            {t("shell.update.download")}
          </a>
        </Button>
      ) : null}
    </div>
  );
}

export function UpdateDetails({ st, onUpdate }: { st: UpdateStatus; onUpdate(): void }) {
  const { t, fmtNumber } = useI18n();
  const version = versionOf(st);
  if (st.kind === "desktop") return <DesktopDetails st={st} />;
  if (st.kind !== "git")
    return (
      <div className="px-4 py-3 text-sm">
        <div className="font-medium">{t("shell.update.versionOut", { version: st.latest ?? "" })}</div>
        <div className="mt-1 text-xs text-muted-foreground">{t("shell.update.packageDetail")}</div>
        <Button size="sm" className="mt-3" asChild>
          <a href={st.url} target="_blank" rel="noreferrer" onClick={(e) => openDownloadOutside(e, st.url)}>
            {t("shell.update.openReleases")}
          </a>
        </Button>
      </div>
    );
  const keptCount = st.kept?.length ?? 0;
  const gitNote =
    st.blocked ??
    (keptCount
      ? t(st.canRestart ? "shell.update.gitKeptCanRestart" : "shell.update.gitKeptRestartAfter", { count: keptCount, n: fmtNumber(keptCount) })
      : t(st.canRestart ? "shell.update.gitTakesMinute" : "shell.update.gitRestartAfter"));
  const extraCount = st.behind - st.incoming.length;
  return (
    <>
      <div className="border-b px-4 py-3">
        <div className="text-sm font-medium">
          {t("shell.update.gitCommitsHeader", { count: st.behind, n: fmtNumber(st.behind), upstream: st.upstream })}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {t("shell.update.gitCommitsDetail", { count: st.behind, version })}
        </div>
      </div>
      <ul className="max-h-56 overflow-y-auto px-4 py-2 text-xs">
        {st.incoming.map((c) => (
          <li key={c.sha} className="flex gap-2 py-1">
            <span className="shrink-0 font-mono text-muted-foreground">{c.sha}</span>
            <span className="min-w-0 flex-1">{c.subject}</span>
          </li>
        ))}
        {extraCount > 0 && <li className="py-1 text-muted-foreground">{t("shell.update.andMore", { count: extraCount, n: fmtNumber(extraCount) })}</li>}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t px-4 py-3">
        <span className="text-xs text-muted-foreground">{gitNote}</span>
        <Button size="sm" className="shrink-0" disabled={!!st.blocked} onClick={onUpdate}>
          {t("shell.update.updateButton")}
        </Button>
      </div>
    </>
  );
}
