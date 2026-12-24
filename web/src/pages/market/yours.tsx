import { useState } from "react";
import { ChevronRight, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { fmtList, fmtNumber, useI18n } from "@/lib/i18n";
import { api, type MarketEntry } from "@/lib/api";
import { applyTheme, currentTheme } from "@/lib/theme";
import { navigate } from "@/lib/router";
import { announceDataChange } from "@/lib/agent-events";
import { cn } from "@/lib/utils";
import { LibraryView, RowBones } from "@/components/market-paid";
import { isNativeApp } from "@/lib/platform";
import { notifyPluginsChanged } from "@/lib/plugins";
import { OfficialSeal } from "@/components/market-official";
import { summaryOf, type MarketItem } from "@/lib/market-helpers";
import { featRank, hasSeal, metaLine } from "./model.ts";
import { bone } from "./skeletons.tsx";
import { ItemIcon, cardProps } from "./cards.tsx";

// ------------------------------------------------------------------ yours

export function Yours({ data, error, onRetry, showBought, onOpen, onChanged, onThemes }: { data: { selectedTheme: string; entries: MarketEntry[] } | null; error: string | null; onRetry(): void; showBought: boolean; onOpen(e: MarketEntry): void; onChanged(): void; onThemes(): void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) {
    return (
      <div data-yours>
        {showBought && <LibraryView />}
        {error ? (
          <section className="mk-empty is-compact">
            <h2>{t("market.error.offlineTitle")}</h2>
            <p role="alert">{t("market.error.offlineBody", { error })}</p>
            <button type="button" className="mk-pill is-primary" onClick={onRetry}>{t("market.action.retry")}</button>
          </section>
        ) : (
          <section className="mk-shelf" aria-busy="true"><div className="mk-shelf-head">{bone(180, 20)}</div><div className="mk-list"><RowBones n={5} /></div></section>
        )}
      </div>
    );
  }
  const inst = [...data.entries.filter((e) => e.installed && e.kind !== "theme")].sort((a, b) => featRank(a.id, false, a.kind) - featRank(b.id, false, b.kind));
  const themes = data.entries.filter((e) => e.installed && e.kind === "theme");
  const ups = inst.filter((e) => e.installed === "update");
  const install = async (list: MarketEntry[], key: string, use = false) => {
    setBusy(key);
    try {
      for (const e of list) {
        const r = await api.marketInstall(e.id, e.kind, { use });
        if (e.kind === "plugin") notifyPluginsChanged();
        if (e.kind === "deck") announceDataChange();
        if (use && e.kind === "theme") {
          const themesRes = await api.themes();
          const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
          if (sel) applyTheme(sel);
        }
      }
      toast.success(use ? t("market.toast.themeOn", { name: list[0].name }) : list.length > 1 ? t("market.yours.updatedMultiple", { count: list.length, n: fmtNumber(list.length) }) : t("market.toast.updatedEntry", { name: list[0].name }), use ? undefined : { description: t("market.yours.reviewsPreserved") });
      onChanged();
    } catch (e) {
      toast.error(t("market.toast.failed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const goTo = (e: MarketEntry) => {
    const s = summaryOf(e);
    if (e.kind === "deck") navigate(`/deck?name=${encodeURIComponent(e.installedIds[0] ?? s.decks![0])}`);
    else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
    else if (e.kind === "plugin") navigate("/settings#plugins");
    else navigate(`/types/${encodeURIComponent(s.types![0].id)}`);
  };
  const rowOf = (e: MarketEntry, sub: React.ReactNode, action: React.ReactNode) => {
    const it: MarketItem = { paid: false, key: `${e.kind}/${e.id}`, e };
    return (
      <article key={it.key} className="mk-row" {...cardProps(it, () => onOpen(e))}>
        <ItemIcon it={it} />
        <div className="mk-row-body">
          <h3><button type="button" className="mk-name">{e.name}</button>{hasSeal(it) && <OfficialSeal size={13} />}</h3>
          <p>{sub}{e.installed === "update" && <em> · {t("market.yours.newVersion")}</em>}</p>
        </div>
        <div className="mk-row-acts" onClick={(x) => x.stopPropagation()}>{action}</div>
      </article>
    );
  };
  const spinner = <Loader2 className="size-3.5 animate-spin" />;
  return (
    <div data-yours>
      {showBought && <LibraryView />}
      <section className={cn("mk-shelf", !showBought && "is-first")}>
        <div className="mk-shelf-head">
          <h2>{t("market.yours.installedHeading")}{inst.length > 0 && <i>{fmtNumber(inst.length)}</i>}</h2>
          {ups.length > 0 && (
            <button type="button" className="mk-pill is-sm is-primary" disabled={!!busy} title={t("market.yours.updatesSummary", { names: fmtList(ups.map((e) => e.name)) })} onClick={() => void install(ups, "all")} data-updates>
              {busy === "all" && spinner}{t("market.yours.updateAll")} ({fmtNumber(ups.length)})
            </button>
          )}
        </div>
        <div className="mk-list">
          {inst.length === 0 && <div className="mk-list-note">{isNativeApp() ? t("market.yours.emptyNative") : t("market.yours.emptyWeb")}</div>}
          {inst.map((e) => rowOf(e, `${metaLine(e)} · v${e.version}`, e.installed === "update" ? (
            <button type="button" className="mk-pill is-sm is-primary" disabled={!!busy} onClick={() => void install([e], e.id)}>{busy === e.id ? spinner : t("market.action.update")}</button>
          ) : (
            <button type="button" className="mk-pill is-sm is-tonal" onClick={() => goTo(e)}>{t("market.action.open")}</button>
          )))}
        </div>
      </section>
      <section className="mk-shelf">
        <div className="mk-shelf-head">
          <h2>{t("market.filter.themes")}{themes.length > 0 && <i>{fmtNumber(themes.length)}</i>}</h2>
          <button type="button" className="mk-pill is-quiet is-sm mk-see-all" onClick={onThemes}>{t("market.yours.browseThemes")}<ChevronRight className="size-3.5" /></button>
        </div>
        <div className="mk-list">
          {themes.length === 0 && <div className="mk-list-note">{t("market.yours.noThemes", { name: currentTheme().name })}</div>}
          {themes.map((e) => {
            const inUse = e.installedIds[0] === data.selectedTheme;
            return rowOf(e, metaLine(e), <button type="button" className="mk-pill is-sm is-tonal" disabled={inUse || !!busy} onClick={() => void install([e], e.id, true)}>{busy === e.id ? spinner : inUse ? t("market.state.inUse") : t("market.action.use")}</button>);
          })}
        </div>
      </section>
    </div>
  );
}
