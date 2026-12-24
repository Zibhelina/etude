import { Action } from "@/components/ui/workspace";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronRight, Download, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { fmtList, fmtNumber, t, useI18n } from "@/lib/i18n";
import { themeStyle } from "@/components/settings-theme-preview";
import { api, type MarketEntry, type MarketFile } from "@/lib/api";
import { MarketGallery } from "@/components/market-gallery";
import { About, AGE_CELL, ALL_PLATFORMS, copy, DetailLayout, specRows, withSlot, type InfoCell } from "@/components/market-detail";
import { Reviews, socialCells, useEntryStats, Votes } from "@/components/market-social";
import { applyTheme } from "@/lib/theme";
import { useLocation } from "@/lib/router";
import { announceDataChange } from "@/lib/agent-events";
import { notifyPluginsChanged } from "@/lib/plugins";
import { OfficialSeal } from "@/components/market-official";
import { ABOUT_KIND_KEY, ALREADY_LATEST_KEY, graderWords, hasThemeSummary, kb, kindLabel, partsOf, summaryOf, type MarketItem } from "@/lib/market-helpers";
import { firstSentence, hasSeal, installDescription, official, openInstalledEntry } from "./model.ts";
import { CoverImage, EntryCover, ItemIcon } from "./cards.tsx";
import { TypePreview } from "./type-preview.tsx";

const RATING_KEYS = [["again", "settings.appearance.preview.ratingAgain"], ["hard", "settings.appearance.preview.ratingHard"], ["good", "settings.appearance.preview.ratingGood"], ["easy", "settings.appearance.preview.ratingEasy"]] as const;

/** A theme drawn three ways in its own colors: the app, its type and its review colors. */
function themePreviews(entry: MarketEntry): React.ReactNode[] {
  const style = themeStyle(summaryOf(entry).theme);
  return [
    <div className="mk-tm" style={style} aria-hidden="true">
      <div className="mk-tm-app">
        <div className="mk-tm-rail"><b /><i className="is-on" /><i /><i /></div>
        <div className="mk-tm-stage">
          <div className="mk-tm-card"><span>Aa</span><i /><i className="is-short" /></div>
          <div className="mk-tm-ratings">{RATING_KEYS.map(([k]) => <span key={k} style={{ background: `var(--${k})` }} />)}</div>
        </div>
      </div>
    </div>,
    <div className="mk-tm" style={style}><div className="mk-tm-type"><span>Aa</span><p>{firstSentence(entry.description, 80) || entry.name}</p></div></div>,
    <div className="mk-tm" style={style}>
      <div className="mk-tm-palette">{RATING_KEYS.map(([k, label]) => <div key={k}><span style={{ background: `var(--${k})` }} />{t(label)}</div>)}</div>
    </div>,
  ];
}

export function EntryDetail({ entry, all, repo, inUse, trying, signedIn, menu, notice, onTry, onKeep, onBack, onOpen, onInstalled }: { entry: MarketEntry; all: MarketEntry[]; repo: string; inUse: boolean; trying: boolean; signedIn: boolean; menu: React.ReactNode; notice: React.ReactNode; onTry(): void; onKeep(): void; onBack(): void; onOpen(e: MarketEntry): void; onInstalled(): void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<MarketFile | null>(null);
  const [busy, setBusy] = useState<null | "install" | "use">(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const { params } = useLocation();
  const starter = entry.kind === "deck" && params.get("filter") === "free";
  const actionsRef = useRef<HTMLDivElement>(null);
  const s = summaryOf(entry);
  const sKey = `${entry.kind}/${entry.id}`;
  const [stats, setStats] = useEntryStats(sKey);

  useEffect(() => {
    if (entry.kind === "type") api.marketEntry(entry.kind, entry.id).then(setFile).catch((e) => toast.error(t("market.detail.loadTypeFailed"), { description: (e as Error).message }));
  }, [entry.kind, entry.id, t]);

  const install = async (use = false) => {
    if (busy) return;
    const from = location.href;
    setBusy(use ? "use" : "install");
    try {
      const r = await api.marketInstall(entry.id, entry.kind, { use });
      if (entry.kind === "theme" && use) {
        const themesRes = await api.themes();
        const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
        if (sel) applyTheme(sel);
      }
      if (entry.kind === "plugin") notifyPluginsChanged();
      toast.success(r.result === "unchanged" ? t(ALREADY_LATEST_KEY[entry.kind]) : r.result === "updated" ? t("market.toast.updatedEntry", { name: entry.name }) : t("market.toast.installedEntry", { name: entry.name }), {
        description: installDescription(entry.kind, r.report, use),
      });
      setInstallError(null);
      if (entry.kind === "deck") announceDataChange();
      // Respect a Back while downloading. Deck Overview decides whether to offer Study or Watch.
      if (starter && location.href === from && actionsRef.current?.isConnected) {
        openInstalledEntry({ ...entry, installedIds: r.ids });
      } else {
        onInstalled();
      }
    } catch (e) {
      if (starter) setInstallError((e as Error).message || t("market.error.requestFailed"));
      else toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const goTo = () => openInstalledEntry(entry);

  const spin = <Loader2 className="size-4 animate-spin" />;
  let actions: React.ReactNode;
  if (starter && installError) {
    actions = (
      <>
        <p role="alert" className="basis-full text-sm text-danger [overflow-wrap:anywhere]">{t("market.toast.installFailed")} {installError}</p>
        <Action disabled={!!busy} onClick={() => install(false)}>{busy && spin}{t("market.action.retry")}</Action>
        <Action variant="ghost" onClick={onBack}>{t("market.action.back")}</Action>
      </>
    );
  } else if (entry.kind === "theme") {
    actions = (
      <>
        {inUse ? (
          <Button className="mk-big gap-1.5" disabled><Check className="size-4" />{t("market.state.inUse")}</Button>
        ) : trying ? (
          <Button className="mk-big" onClick={onKeep} data-keep-detail>{copy("market.tryBar.keepTheme", "market.tryBar.keep")}</Button>
        ) : (
          <Button className="mk-big" onClick={onTry} data-try-on={entry.id}>{copy("market.action.tryOnShort", "market.action.tryOn")}</Button>
        )}
        {!inUse && (
          <Button variant="outline" className="mk-big gap-1.5" disabled={!!busy} onClick={() => install(true)}>
            {busy === "use" ? spin : <Download className="size-4" />}
            {entry.installed === "installed" ? t("market.action.use") : entry.installed === "update" ? t("market.action.updateAndUse") : t("market.action.installAndUse")}
          </Button>
        )}
      </>
    );
  } else if (entry.installed === "installed") {
    actions = <Button className="mk-big" onClick={goTo}>{entry.kind === "deck" ? t("market.action.openInLibrary") : entry.kind === "course" ? t("market.action.openCourse") : t("market.action.open")}</Button>;
  } else if (entry.installed === "update") {
    actions = (
      <>
        <Button className="mk-big gap-1.5" disabled={!!busy} onClick={() => install(false)}>{busy ? spin : <RefreshCw className="size-4" />}{t("market.action.updateToVersion", { version: entry.version })}</Button>
        <Button variant="outline" className="mk-big" onClick={goTo}>{t("market.action.open")}</Button>
      </>
    );
  } else {
    actions = (
      <Button className="mk-big gap-2" disabled={!!busy} onClick={() => install(false)} data-install={entry.id}>
        {busy ? spin : <Download className="size-4" />}{starter ? t("market.action.install") : copy("market.action.get", "market.action.getIt")}
      </Button>
    );
  }

  const p = partsOf(entry.kind === "deck" ? s.decks : []);
  const types: { id: string; name: string }[] = entry.kind === "deck" ? (s.types ?? []) : [];
  // The numbers row, App Store style: what people think first, then what you get, then the file facts.
  const info: InfoCell[] = [...socialCells(stats), AGE_CELL];
  // Parts and card types have their own sections below; keep item vs card counts explicit when multi-face types apply.
  if (entry.kind === "deck" && typeof s.items === "number" && Number.isFinite(s.items)) {
    const itemsCount = s.items;
    const cardsCount = typeof s.cards === "number" && Number.isFinite(s.cards) && s.cards > 0 ? s.cards : null;
    if (cardsCount != null && cardsCount !== itemsCount) {
      info.push({ label: t("market.detail.included"), value: t("editor.common.itemCount", { count: itemsCount, n: fmtNumber(itemsCount) }) });
      info.push({ label: t("market.detail.cardsLabel", { count: cardsCount }), value: fmtNumber(cardsCount) });
    } else if (types.length > 0) {
      info.push({ label: t("market.detail.included"), value: t("editor.common.itemCount", { count: itemsCount, n: fmtNumber(itemsCount) }) });
    } else {
      info.push({ label: t("market.detail.cardsLabel", { count: itemsCount }), value: fmtNumber(itemsCount) });
    }
  }
  if (entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0) info.push({ label: t("market.detail.lessonsLabel", { count: Number(s.course!.lessons) }), value: fmtNumber(Number(s.course!.lessons)) });
  if (entry.kind === "type") {
    const checks = graderWords(s.types);
    if (checks) info.push({ label: t("market.detail.checks"), value: checks });
  }
  if (entry.kind === "theme" && hasThemeSummary(entry)) info.push({ label: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark") });
  const item: MarketItem = { paid: false, key: sKey, e: entry };
  const source = `https://github.com/${repo}/blob/main/${entry.path}`;
  const platforms: string = entry.kind === "plugin" ? fmtList((s.plugin?.platforms ?? []).map((x: string) => x.charAt(0).toUpperCase() + x.slice(1))) : ALL_PLATFORMS;
  const contents: string[] = entry.kind === "course" ? (s.course?.units?.length ? s.course.units : s.course?.lessonTitles ?? []) : p;

  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      notice={notice}
      backdrop={entry.cover ? <CoverImage it={item} /> : null}
      tint={entry.kind === "theme" && hasThemeSummary(entry) ? s.theme.vars["--highlight"] ?? s.theme.vars["--primary"] : undefined}
      icon={<ItemIcon it={item} />}
      head={
        <>
          <h1>{entry.name}{hasSeal(item) && <OfficialSeal size={18} />}</h1>
          <div className="mk-byline">
            <span>{withSlot(t("market.detail.by", { author: "\0" }), <b>{official(entry.author) ? "Etude" : entry.author}</b>)}</span>
            <span>{kindLabel(entry.kind)}</span>
            {entry.installed && <b>{t(entry.installed === "update" ? "market.state.update" : "market.state.installed")}</b>}
          </div>
          {entry.description && <p className="mk-tagline">{firstSentence(entry.description, 110)}</p>}
        </>
      }
      actions={
        <>
          <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          <div className="mk-hero-cta">
            <div ref={actionsRef} className="mk-actions">{actions}</div>
            {!entry.installed && !installError && <small>{t("market.state.free")}</small>}
          </div>
        </>
      }
      note={entry.kind === "theme" && (
        <>
          {t("market.detail.themeTryNote")}{" "}
          {!entry.installed && <button type="button" className="mk-link" disabled={!!busy} onClick={() => install(false)}>{t("market.detail.installThemeQuiet")}</button>}
        </>
      )}
      info={info}
      gallery={<MarketGallery entry={entry} cover={<EntryCover entry={entry} />} lead={entry.kind === "theme" && hasThemeSummary(entry) ? themePreviews(entry) : undefined} />}
      specs={specRows({
        creator: official(entry.author) ? "Etude" : entry.author,
        version: entry.version,
        updated: entry.updated,
        category: kindLabel(entry.kind),
        size: kb(entry.bytes),
        platforms,
        // The catalog doesn't carry a license field; each entry's own files are where its author states one.
        license: <a className="mk-link" href={source} target="_blank" rel="noreferrer">{copy("market.detail.licenseInFiles", "market.detail.seeFilesOnGithub")}</a>,
      })}
      footer={
        <>
          <a className="mk-link" href={source} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" />{t("market.detail.seeFilesOnGithub")}</a>
          {entry.tags.length > 0 && <span>{entry.tags.slice(0, 6).map((tag) => `#${tag}`).join(" ")}</span>}
        </>
      }
    >
      <About title={t(ABOUT_KIND_KEY[entry.kind])} text={entry.description || t("market.detail.noDescription")} parts={contents} />
      {types.length > 0 && (
        <section className="mk-section">
          <h2>{t("market.detail.comesWithTypes", { count: types.length, n: fmtNumber(types.length) })}</h2>
          <div className="mk-parts">
            {types.map((ty) => {
              const m = all.find((x) => x.kind === "type" && summaryOf(x).types?.[0]?.id === ty.id);
              return m ? <button key={ty.id} type="button" onClick={() => onOpen(m)}>{ty.name}<ChevronRight className="size-3.5" /></button> : <span key={ty.id}>{ty.name}</span>;
            })}
          </div>
        </section>
      )}
      {entry.kind === "plugin" && (s.plugin?.permissions?.length ?? 0) > 0 && (
        <section className="mk-section">
          <h2>{t("market.detail.permissions")}</h2>
          <div className="mk-parts">{s.plugin!.permissions!.map((perm: string) => <span key={perm}>{perm}</span>)}</div>
        </section>
      )}
      {entry.kind === "type" && (
        <section className="mk-section">
          <h2>{t("market.action.tryIt")}</h2>
          <TypePreview file={file} />
        </section>
      )}
      <Reviews k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
    </DetailLayout>
  );
}
