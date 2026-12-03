// Phone only: the fifth tab. The places you visit less (card types, the Market, Settings) plus the
// import and the update, so the tab bar can stay at four tabs and the ε.
import { useEffect } from "react";
import { Blocks, ChevronRight, CircleArrowUp, Settings, Store } from "lucide-react";
import { navigate } from "@/lib/router";
import { usePhone } from "@/lib/phone";
import { PhoneTitle } from "@/components/phone-shell";
import { Logo, Wordmark } from "@/components/logo";
import { useUpdater } from "@/components/update-bar";
import { ImportButton } from "@/pages/decks";
import { useI18n } from "@/lib/i18n";

export function MorePage() {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  // The phone's last tab is You now (Settings with your profile on top), Card types sit in Browse and the
  // Market has its own tab, so an old link to /more lands on Settings everywhere.
  useEffect(() => {
    navigate("/settings", { replace: true });
  }, [phone]);
  const { st, behind } = useUpdater();
  const rows = [
    { icon: Blocks, label: t("shell.nav.cardTypes"), sub: t("shell.more.cardTypesSub"), to: "/types" },
    { icon: Store, label: "Market", sub: t("shell.more.marketSub"), to: "/market" },
    { icon: Settings, label: t("shell.nav.settings"), sub: behind ? t("shell.more.updateReady") : t("shell.more.settingsSub"), to: "/settings", dot: behind > 0 },
  ];
  return (
    <div className="pb-6">
      <PhoneTitle title={t("shell.more.title")} />
      <div className="score-list">
        {rows.map((r) => (
          <button key={r.to} onClick={() => navigate(r.to)} className="flex min-h-[4.25rem] w-full items-center gap-4 px-5 text-left">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border bg-card"><r.icon className="size-[18px] text-muted-foreground" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px]">{r.label}</span>
              <span className="block truncate text-[13px] text-muted-foreground">{r.sub}</span>
            </span>
            {r.dot && <span className="size-2 rounded-full bg-highlight" aria-label={t("shell.update.availableAria")} />}
            <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" />
          </button>
        ))}
      </div>

      <div className="mt-8 px-5">
        <div className="score-kicker mb-3">{t("shell.more.importHeading")}</div>
        <ImportButton onDone={() => navigate("/")} phone />
        <p className="mt-2 text-[13px] text-muted-foreground">{t("shell.more.importHelp")}</p>
      </div>

      {behind > 0 && st && (
        <button onClick={() => navigate("/settings")} className="mx-5 mt-8 flex w-[calc(100%-2.5rem)] items-center gap-3 rounded-2xl border bg-card px-4 py-3.5 text-left">
          <CircleArrowUp className="size-5 shrink-0 text-highlight" />
          <span className="min-w-0 flex-1 text-[15px]">{st.kind === "git" ? t("shell.more.updateGit", { count: behind, n: fmtNumber(behind) }) : t("shell.update.versionOut", { version: st.latest ?? "" })}</span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      )}

      <div className="mt-12 flex items-center gap-3 px-5 text-muted-foreground">
        <Logo tile className="size-9 shrink-0 rounded-[9px]" />
        <div className="min-w-0 text-[13px] leading-snug">
          <Wordmark className="text-[1.05rem] text-foreground" />
          <div>{st?.version ? t("shell.more.version", { version: st.version }) : t("shell.more.tagline")}</div>
        </div>
      </div>
    </div>
  );
}

