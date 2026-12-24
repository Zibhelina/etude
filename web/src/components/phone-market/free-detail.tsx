import { useMemo, useState } from "react";
import { Check, ChevronRight, Loader2, RefreshCw, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { ThemeMiniature } from "@/components/settings-theme-preview";
import { mediaForDevice } from "@/components/market-gallery";
import { niceDate } from "@/components/market-detail";
import { approval, Comments, useEntryStats, Votes } from "@/components/market-social";
import { compact } from "@/lib/market-social";
import { isOfficial } from "@/components/market-official";
import { PhoneSampleCards } from "@/components/phone-market-samples";
import { api, type MarketEntry } from "@/lib/api";
import { applyTheme } from "@/lib/theme";
import { haptic } from "@/lib/haptics";
import { isIOSApp } from "@/lib/platform";
import { announceDataChange } from "@/lib/agent-events";
import { notifyPluginsChanged } from "@/lib/plugins";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { ABOUT_KIND_KEY, ALREADY_LATEST_KEY, graderWord, graderWords, kb, kindLabel, partsOf, summaryOf } from "@/lib/market-helpers";
import { type PhoneMarketItem, openInstalledEntry } from "./model.ts";
import { MarketCover } from "./art.tsx";
import { PhonePreviewGallery, type PhonePreviewSlide } from "./gallery.tsx";
import { type DetailInfoRow, type DetailMetric, PhoneDetailShell, WhatsInsideChips } from "./detail-shell.tsx";

// ============================================================================
// FREE ENTRY DETAIL (DECK / PLUGIN / COURSE / CARD TYPE / THEME)
// ============================================================================

export function PhoneFreeEntryDetail({
  entry,
  all,
  repo,
  inUse,
  trying,
  signedIn,
  notice,
  authorToHide,
  authorHidden,
  onHideAuthor,
  onShowAuthor,
  onTry,
  onKeep,
  onBack,
  onOpen,
  onInstalled,
  typePreview,
}: {
  entry: MarketEntry;
  all: MarketEntry[];
  repo: string;
  inUse: boolean;
  trying: boolean;
  signedIn: boolean;
  notice: React.ReactNode;
  authorToHide: string | null;
  authorHidden: boolean;
  onHideAuthor(): void;
  onShowAuthor(): void;
  onTry(): void;
  onKeep(): void;
  onBack(): void;
  onOpen(e: MarketEntry): void;
  onInstalled(): void;
  typePreview?: React.ReactNode;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<null | "install" | "use">(null);
  const s = summaryOf(entry);
  const sKey = `${entry.kind}/${entry.id}`;
  const [stats, setStats] = useEntryStats(sKey);

  const install = async (use = false) => {
    setBusy(use ? "use" : "install");
    try {
      const r = await api.marketInstall(entry.id, entry.kind, { use });
      if (entry.kind === "theme" && use) {
        const themesRes = await api.themes();
        const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
        if (sel) applyTheme(sel);
      }
      if (entry.kind === "plugin") notifyPluginsChanged();
      if (entry.kind === "deck") announceDataChange();
      haptic("success");
      toast.success(
        r.result === "unchanged"
          ? t(ALREADY_LATEST_KEY[entry.kind])
          : r.result === "updated"
            ? t("market.toast.updatedEntry", { name: entry.name })
            : t("market.toast.installedEntry", { name: entry.name }),
        {
          description:
            entry.kind === "theme"
              ? use
                ? t("market.toast.themeOnNow")
                : t("market.toast.themePickSettings")
              : entry.kind === "course"
                ? t("market.toast.courseInLibrary")
                : entry.kind === "plugin"
                  ? t(r.report?.pausedForPermissions ? "market.toast.pluginPaused" : "market.toast.pluginManage")
                  : t("market.paid.installReport", {
                      created: fmtNumber(r.report.items.created),
                      updated: fmtNumber(r.report.items.updated),
                    }),
        },
      );
      onInstalled();
    } catch (e) {
      haptic("error");
      toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const item: PhoneMarketItem = { paid: false, key: sKey, e: entry };
  const isOfficialEntry = entry.kind !== "theme" && isOfficial(entry.author);

  // Primary & Compact Header CTAs
  let primaryCta: React.ReactNode;
  let secondaryCta: React.ReactNode = null;
  let compactCta: React.ReactNode;

  const pillCls =
    "pmk-pill-primary inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-6 text-[14.5px] font-bold tracking-[-0.01em] transition-transform active:scale-95 disabled:opacity-55";
  const secCls =
    "pmk-pill-surface inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-55";

  if (entry.kind === "theme") {
    if (inUse) {
      primaryCta = (
        <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-foreground/[0.09] px-4 text-[14px] font-semibold text-foreground/75">
          <Check className="size-4" strokeWidth={2.6} /> {t("market.state.inUse")}
        </span>
      );
      compactCta = (
        <span className="m-glass-pill inline-flex h-9 items-center rounded-full px-3.5 text-[13px] font-semibold text-foreground/80">
          {t("market.state.inUse")}
        </span>
      );
    } else if (trying) {
      primaryCta = (
        <button type="button" onClick={onKeep} className={pillCls} data-keep-detail>
          {t("market.tryBar.keep")}
        </button>
      );
      compactCta = (
        <button type="button" onClick={onKeep} className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95">
          {t("market.tryBar.keep")}
        </button>
      );
    } else {
      primaryCta = (
        <button type="button" onClick={onTry} className={pillCls} data-try-on={entry.id}>
          {t("market.action.tryOn")}
        </button>
      );
      secondaryCta = (
        <button type="button" disabled={!!busy} onClick={() => void install(true)} className={secCls}>
          {busy === "use" ? <Loader2 className="size-4 animate-spin" /> : t("market.action.use")}
        </button>
      );
      compactCta = (
        <button type="button" onClick={onTry} className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95">
          {t("market.action.tryIt")}
        </button>
      );
    }
  } else if (entry.installed === "installed") {
    primaryCta = (
      <button type="button" onClick={() => openInstalledEntry(entry)} className={secCls}>
        {t("market.action.open")}
      </button>
    );
    compactCta = (
      <button type="button" onClick={() => openInstalledEntry(entry)} className="m-glass-pill inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold text-foreground active:scale-95">
        {t("market.action.open")}
      </button>
    );
  } else if (entry.installed === "update") {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className={pillCls}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-3.5" />}
        {t("market.action.update")}
      </button>
    );
    secondaryCta = (
      <button type="button" onClick={() => openInstalledEntry(entry)} className={secCls}>
        {t("market.action.open")}
      </button>
    );
    compactCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : t("market.action.update")}
      </button>
    );
  } else {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className={pillCls}
        data-install={entry.id}
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : t("market.action.getIt")}
      </button>
    );
    compactCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void install(false)}
        className="pmk-pill-primary inline-flex h-[34px] items-center rounded-full px-4 text-[13.5px] font-bold active:scale-95"
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : t("market.action.getIt")}
      </button>
    );
  }

  // Balanced 3-column metadata strip (Primary stat · Size · Ratings)
  const share = approval(stats);
  const totalVotes = (stats?.likes ?? 0) + (stats?.dislikes ?? 0);
  const metrics: DetailMetric[] = [];

  if (entry.kind === "deck") {
    const count = Number(s.items ?? 0);
    metrics.push({ key: "cards", top: t("market.detail.cardsLabel", { count }), value: fmtNumber(count), sub: t("market.kind.deck") });
  } else if (entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0) {
    const count = Number(s.course!.lessons);
    metrics.push({ key: "lessons", top: t("market.detail.lessonsLabel", { count }), value: fmtNumber(count), sub: t("market.kind.course") });
  } else if (entry.kind === "plugin") {
    const perms = s.plugin?.permissions?.length ?? 0;
    metrics.push({ key: "perms", top: t("market.detail.permissions"), value: fmtNumber(perms), sub: t("market.kind.plugin") });
  } else if (entry.kind === "theme") {
    metrics.push({ key: "look", top: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark"), sub: t("market.kind.theme") });
  } else if (entry.kind === "type") {
    metrics.push({ key: "grader", top: t("market.detail.checks"), value: graderWord(s.types?.[0]?.grader ?? "self"), sub: t("market.kind.type") });
  } else {
    metrics.push({ key: "kind", top: t("market.phone.category"), value: kindLabel(entry.kind), sub: t("market.state.free") });
  }

  metrics.push({
    key: "size",
    top: t("market.detail.size"),
    value: kb(entry.bytes),
    sub: `v${entry.version}`,
  });

  metrics.push({
    key: "rating",
    top: totalVotes ? t("market.social.votes", { count: totalVotes, n: compact(totalVotes) }) : t("market.phone.ratings"),
    value: share ? (
      <>
        <ThumbsUp className="size-4 text-foreground" strokeWidth={2.2} />
        <span>{share}</span>
      </>
    ) : (
      "—"
    ),
    sub: totalVotes ? t("market.phone.approval") : t("market.social.noVotesYet"),
  });

  const p = partsOf(entry.kind === "deck" ? s.decks : []);
  const deckTypes: { id: string; name: string }[] = entry.kind === "deck" ? s.types ?? [] : [];
  const courseParts: string[] =
    entry.kind === "course" ? (s.course?.units?.length ? s.course.units : s.course?.lessonTitles ?? []) : [];
  const pluginPerms: string[] = entry.kind === "plugin" ? s.plugin?.permissions ?? [] : [];

  const heroMedia =
    entry.kind === "theme" ? (
      <ThemeMiniature theme={s.theme} />
    ) : entry.cover ? (
      <MarketCover src={api.marketCoverUrl(entry.kind, entry.id)} className="size-full object-cover object-center" />
    ) : undefined;

  const infoRows: DetailInfoRow[] = [
    { label: t("market.phone.creator"), value: isOfficialEntry ? "Etude" : entry.author },
    { label: t("market.detail.version"), value: `v${entry.version}` },
    ...(entry.updated ? [{ label: t("market.detail.updated"), value: niceDate(entry.updated) }] : []),
    { label: t("market.phone.category"), value: kindLabel(entry.kind) },
    ...(entry.kind === "deck" ? [{ label: t("market.detail.cardsLabel", { count: Number(s.items ?? 0) }), value: fmtNumber(Number(s.items ?? 0)) }] : []),
    ...(entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0
      ? [{ label: t("market.detail.lessonsLabel", { count: Number(s.course!.lessons) }), value: fmtNumber(Number(s.course!.lessons)) }]
      : []),
    ...(entry.kind === "type"
      ? [{ label: t("market.detail.checks"), value: graderWords(s.types) }]
      : []),
    ...(entry.kind === "theme" ? [{ label: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark") }] : []),
    ...(stats && stats.downloads > 0 ? [{ label: t("market.social.downloads"), value: compact(stats.downloads) }] : []),
    { label: t("market.detail.size"), value: kb(entry.bytes) },
    { label: t("market.phone.compatibility"), value: t(isIOSApp() ? "market.phone.compatibilityApple" : "market.phone.compatibilityAll") },
    { label: t("market.detail.age"), value: <span data-age-rating>13+</span> },
    { label: t("market.phone.price"), value: t("market.state.free") },
  ];

  const entryMedia = (entry as MarketEntry & { media?: string[] }).media ?? [];
  const freeSlides: PhonePreviewSlide[] = useMemo(() => {
    const out: PhonePreviewSlide[] = [];
    const deviceMedia = mediaForDevice(entryMedia);
    if (deviceMedia.length === 0) {
      if (entry.kind === "theme") {
        out.push({ kind: "node", node: <ThemeMiniature theme={s.theme} /> });
      } else if (entry.cover) {
        out.push({ kind: "image", src: api.marketCoverUrl(entry.kind, entry.id), own: true });
      }
    }
    const base = api.marketCoverUrl(entry.kind, entry.id);
    for (const i of deviceMedia) {
      const u = new URL(base, location.origin);
      u.pathname = u.pathname.replace("/cover/", "/media/") + `/${i}`;
      const src = u.pathname + u.search;
      if (/\.(mp4|webm)$/.test(entryMedia[i])) out.push({ kind: "video", src });
      else out.push({ kind: "image", src, own: true });
    }
    return out;
  }, [entry.kind, entry.id, entry.cover, entryMedia, s.theme]);

  return (
    <PhoneDetailShell
      item={item}
      title={entry.name}
      subtitle={isOfficialEntry ? "Etude" : t("market.detail.by", { author: entry.author })}
      aboutHeading={t(ABOUT_KIND_KEY[entry.kind])}
      officialBadge={isOfficialEntry}
      heroMedia={heroMedia}
      primaryCta={primaryCta}
      secondaryCta={secondaryCta}
      compactCta={compactCta}
      metrics={metrics}
      whatsNew={
        entry.updated
          ? {
              version: String(entry.version),
              date: niceDate(entry.updated),
              note:
                entry.installed === "update"
                  ? t("market.phone.updateNote")
                  : t("market.phone.latestRelease", { name: entry.name }),
            }
          : null
      }
      previewSection={freeSlides.length > 0 ? <PhonePreviewGallery name={entry.name} slides={freeSlides} /> : undefined}
      description={entry.description}
      extraSections={
        <>
          {entry.kind === "deck" && <PhoneSampleCards entry={entry} size={kb(entry.bytes)} />}
          {p.length > 1 && <WhatsInsideChips key={sKey} title={t("market.detail.whatsInside")} items={p} />}
          {courseParts.length > 0 && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.detail.whatsInside")}</h2>
              <div className="divide-y divide-[var(--pmk-rule)] overflow-hidden rounded-[var(--et-r-lg)] bg-[var(--phone-surface)]">
                {courseParts.map((x, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-3 text-[14.5px]">
                    <span className="text-[12.5px] font-semibold text-muted-foreground tabular-nums">{i + 1}</span>
                    <span className="min-w-0 flex-1 text-foreground">{x}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {deckTypes.length > 0 && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.detail.comesWithTypes", { count: deckTypes.length, n: fmtNumber(deckTypes.length) })}</h2>
              <div className="flex flex-wrap gap-2">
                {deckTypes.map((ty) => {
                  const m = all.find((x) => x.kind === "type" && summaryOf(x).types?.[0]?.id === ty.id);
                  return m ? (
                    <button
                      key={ty.id}
                      type="button"
                      onClick={() => onOpen(m)}
                      className="inline-flex items-center gap-1 rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 text-[13.5px] font-semibold text-foreground active:scale-95"
                    >
                      <span>{ty.name}</span>
                      <ChevronRight className="size-3.5 text-muted-foreground" />
                    </button>
                  ) : (
                    <span key={ty.id} className="rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 text-[13.5px] font-medium text-foreground">
                      {ty.name}
                    </span>
                  );
                })}
              </div>
            </section>
          )}
          {pluginPerms.length > 0 && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.detail.permissions")}</h2>
              <div className="flex flex-wrap gap-2">
                {pluginPerms.map((perm) => (
                  <span key={perm} className="rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 font-mono text-[12.5px] text-foreground/90">
                    {perm}
                  </span>
                ))}
              </div>
            </section>
          )}
          {entry.kind === "type" && typePreview && (
            <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
              <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.action.tryIt")}</h2>
              {typePreview}
            </section>
          )}
        </>
      }
      ratingsSection={
        <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.ratingsAndFeedback")}</h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {share
                  ? t("market.phone.positiveSummary", { share, votes: t("market.social.votes", { count: totalVotes, n: fmtNumber(totalVotes) }) })
                  : t("market.phone.rateFirst")}
              </p>
            </div>
            <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          </div>
          <Comments
            k={sKey}
            signedIn={signedIn}
            stats={stats}
            setStats={setStats}
          />
        </section>
      }
      infoRows={infoRows}
      sourceUrl={repo ? `https://github.com/${repo}/blob/main/${entry.path}` : null}
      entryKey={sKey}
      authorToHide={authorToHide}
      authorHidden={authorHidden}
      onHideAuthor={onHideAuthor}
      onShowAuthor={onShowAuthor}
      notice={notice}
      onBack={onBack}
    />
  );
}
