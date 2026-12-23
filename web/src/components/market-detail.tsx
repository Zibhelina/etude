// The Market's detail page layout, shared by free entries (pages/market.tsx) and paid decks (market-paid.tsx),
// in the App Store's order: the cover dissolving into the page behind the back link, who made it and the action, the
// entry's numbers, its previews, the long text, ratings, then the file's details.
// Every entry has a menu: Copy link, Report (an email to the team) and, for other people's, Hide everything from them.
import { useEffect, useRef } from "react";
import { Check, ChevronLeft, Eye, EyeOff, Flag, Link2, MoreHorizontal, Share } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { openMail } from "@/lib/account";
import { currentLocale, fmtDate, registerEnCatalog, t, useI18n } from "@/lib/i18n";
import { CONTACT_EMAIL, entryLink, reportMail } from "@/lib/contact";

// English for wording the locale files don't have yet. A translation added to them later wins over this.
const COPY = {
  "market.action.get": "Get",
  "market.action.tryOnShort": "Try on",
  "market.tryBar.trying": "Trying “{name}”",
  "market.tryBar.keepTheme": "Keep theme",
  "market.tryBar.revert": "Revert",
  "market.detail.preview": "Preview",
  "market.detail.creator": "Creator",
  "market.detail.category": "Category",
  "market.detail.compatibility": "Compatibility",
  "market.detail.ageRating": "Age rating",
  "market.detail.license": "License",
  "market.detail.licenseInFiles": "Stated in its files",
  "market.detail.licensePaid": "Personal, non-transferable",
  "market.reviews.title": "Ratings & Reviews",
  "market.reviews.ratings": "Ratings",
  "market.reviews.outOf5": "out of 5",
  "market.reviews.write": "Write a review",
};
registerEnCatalog(COPY);

/** `COPY` text; in a language that has no translation for it yet, the nearest wording that language does have. */
export function copy(key: keyof typeof COPY, near?: string, params?: { name: string }): string {
  const text = t(key, params);
  const untranslated = text === COPY[key].replace("{name}", params?.name ?? "");
  return near && untranslated && !currentLocale().startsWith("en") ? t(near, params) : text;
}

/** Renders a translated template where one placeholder was filled with `\0`, substituting a React node. */
export function withSlot(rendered: string, node: React.ReactNode): React.ReactNode {
  const i = rendered.indexOf("\0");
  if (i < 0) return rendered;
  return <>{rendered.slice(0, i)}{node}{rendered.slice(i + 1)}</>;
}

/** One fact under the action: a value over its label, like the App Store's ratings / age / size row. */
export type InfoCell = { label: string; value: React.ReactNode; key?: string };

/** Everything in the Market fits a 13+ rating, so every entry says so where the App Store shows its age. */
export const AGE_CELL: InfoCell = {
  key: "age",
  get label() {
    return t("market.detail.age");
  },
  value: <span data-age-rating>13+</span>,
};

type DetailLayoutProps = {
  onBack(): void;
  /** The cover behind the top of the page; without one, a gradient of `tint` (or the accent). */
  backdrop?: React.ReactNode;
  tint?: string;
  icon: React.ReactNode;
  head: React.ReactNode;
  actions: React.ReactNode;
  /** Small print under the action. */
  note?: React.ReactNode;
  info: InfoCell[];
  gallery: React.ReactNode;
  specs: InfoCell[];
  footer?: React.ReactNode;
  menu?: React.ReactNode;
  notice?: React.ReactNode;
  children: React.ReactNode;
};

export function DetailLayout({ onBack, backdrop, tint, icon, head, actions, note, info, gallery, specs, footer, menu, notice, children }: DetailLayoutProps) {
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement>(null);
  // Ensure entering any detail page starts at the top in both window scroll and split-pane scroll containers.
  useEffect(() => {
    window.scrollTo(0, 0);
    const pane = rootRef.current?.closest<HTMLElement>(".note-pane-box");
    if (pane) pane.scrollTop = 0;
  }, []);
  return (
    <div ref={rootRef} className="mk-detail" data-market-detail>
      <div className="mk-backdrop" aria-hidden="true" style={tint ? ({ "--mk-tint": tint } as React.CSSProperties) : undefined}>{backdrop}</div>
      <div className="mk-wrap is-detail">
        <div className="mk-detail-bar">
          <button type="button" className="mk-back" onClick={onBack} data-market-back>
            <ChevronLeft className="size-[17px]" strokeWidth={2.2} />
            <span>Market</span>
          </button>
          <div className="mk-detail-orbs">{menu}</div>
        </div>
        {notice}
        <header className="mk-hero-id">
          {icon}
          <div className="mk-hero-text">{head}</div>
          <div className="mk-hero-actions">{actions}</div>
        </header>
        {note && <div className="mk-hero-note">{note}</div>}
        {info.length > 0 && (
          <dl className="mk-facts" data-market-info>
            {info.map((c) => (
              <div key={c.key ?? c.label}>
                <dt title={c.label}>{c.label}</dt>
                <dd>{c.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {gallery && (
          <section className="mk-section">
            <h2>{copy("market.detail.preview", "market.gallery.previews")}</h2>
            {gallery}
          </section>
        )}
        {children}
        <section className="mk-section" data-market-specs>
          <h2>{t("market.action.details")}</h2>
          <dl className="mk-details-grid">
            {specs.map((c) => (
              <div key={c.key ?? c.label}>
                <dt>{c.label}</dt>
                <dd>{c.value}</dd>
              </div>
            ))}
          </dl>
          {footer && <div className="mk-source">{footer}</div>}
        </section>
      </div>
    </div>
  );
}

/** The spec rows every entry shares, in the page's order. */
export function specRows({ creator, version, updated, category, size, platforms, license }: { creator: React.ReactNode; version?: string; updated?: string; category: string; size?: string; platforms?: string; license?: React.ReactNode }): InfoCell[] {
  const rows: (InfoCell | null)[] = [
    { label: copy("market.detail.creator"), value: creator },
    version ? { label: t("market.detail.version"), value: `v${version}` } : null,
    updated ? { label: t("market.detail.updated"), value: niceDate(updated) } : null,
    { label: copy("market.detail.category", "notes.database.initial.category"), value: category },
    size ? { label: t("market.detail.size"), value: size } : null,
    platforms ? { label: copy("market.detail.compatibility"), value: platforms } : null,
    { label: copy("market.detail.ageRating", "market.detail.age"), value: AGE_CELL.value },
    license ? { label: copy("market.detail.license"), value: license } : null,
  ];
  return rows.filter((r): r is InfoCell => r !== null);
}

/** The long description, with what's inside beside it as a checklist, or below as pills when there's a lot. */
export function About({ title, text, parts = [] }: { title: string; text: string; parts?: string[] }) {
  const { t } = useI18n();
  const list = parts.length > 1 && parts.length <= 8;
  return (
    <>
      <section id="market-about" className={list ? "mk-section mk-about has-list" : "mk-section mk-about"}>
        <div>
          <h2>{title}</h2>
          {paragraphs(text).map((x, i) => <p key={i}>{x}</p>)}
        </div>
        {list && (
          <div>
            <h2>{t("market.detail.whatsInside")}</h2>
            <ul className="mk-checklist">{parts.map((x, i) => <li key={i}><Check className="size-[15px]" /><span>{x}</span></li>)}</ul>
          </div>
        )}
      </section>
      {parts.length > 8 && (
        <section className="mk-section">
          <h2>{t("market.detail.whatsInside")}</h2>
          <div className="mk-parts">{parts.map((x, i) => <span key={i}>{x}</span>)}</div>
        </section>
      )}
    </>
  );
}

/** Where decks, courses, card types and themes run. */
export const ALL_PLATFORMS = "macOS, Windows, Linux, iOS";

/**
 * The entry's menu. `author` is set for entries other people made (not Etude's own): it offers to hide everything
 * from them, or to show it again when they're hidden.
 */
export function EntryMenu({ name, entryKey, author, hidden, onHide, onShow }: { name: string; entryKey: string; author?: string | null; hidden?: boolean; onHide?(): void; onShow?(): void }) {
  const { t } = useI18n();
  const copyLink = () =>
    navigator.clipboard.writeText(entryLink(entryKey)).then(
      () => toast.success(t("market.menu.linkCopied"), { description: t("market.menu.linkCopiedDesc") }),
      () => toast.error(t("market.menu.copyFailed"), { description: t("market.menu.copyFailedDesc") }),
    );
  const report = () => {
    openMail(reportMail({ name, key: entryKey }));
    toast(t("market.menu.reportToast"), { description: t("market.menu.reportToastDesc", { email: CONTACT_EMAIL }) });
  };
  return (
    <>
    <button type="button" className="mk-orb is-glass" aria-label={t("notes.share.share")} title={t("market.menu.copyLink")} onClick={() => void copyLink()} data-share-entry><Share className="size-4" /></button>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="mk-orb is-glass" aria-label={t("market.menu.moreOptions")} data-entry-menu><MoreHorizontal className="size-[18px]" /></button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => void copyLink()} data-copy-link><Link2 className="size-4" />{t("market.menu.copyLink")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={report} data-report-entry><Flag className="size-4" />{t("market.menu.report")}</DropdownMenuItem>
        {author && (
          <>
            <DropdownMenuSeparator />
            {hidden ? (
              <DropdownMenuItem onSelect={onShow} data-show-author><Eye className="size-4" />{t("market.menu.showAuthor", { author })}</DropdownMenuItem>
            ) : (
              <DropdownMenuItem onSelect={onHide} data-hide-author><EyeOff className="size-4" />{t("market.menu.hideAuthor", { author })}</DropdownMenuItem>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
    </>
  );
}

/** On the page of an author you hid (opened from a link or from Yours). */
export function HiddenNotice({ author, onShow }: { author: string; onShow(): void }) {
  const { t } = useI18n();
  return (
    <div className="mk-hidden-note" data-hidden-notice>
      <EyeOff className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{t("market.hidden.notice", { author })}</span>
      <button type="button" className="mk-link" onClick={onShow}>{t("market.hidden.showAgain")}</button>
    </div>
  );
}

/** Splits a long description into readable paragraphs: its own blank lines first, then about every 230 characters. */
export function paragraphs(text: string): string[] {
  const out: string[] = [];
  for (const block of text.split(/\n\s*\n/)) {
    let cur = "";
    for (const s of block.trim().split(/(?<=\.)\s+(?=[A-Z])/)) {
      cur += (cur ? " " : "") + s;
      if (cur.length > 230) (out.push(cur), (cur = ""));
    }
    if (cur) out.push(cur);
  }
  return out;
}

export function niceDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : fmtDate(d, { month: "short", day: "numeric", year: "numeric" });
}
