import { ArrowUp, ChevronRight, Mic } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Logo } from "@/components/logo";
import { PhoneAgendaIcon, PhoneCardGlyph, PhoneImportIcon, PhonePenIcon } from "@/components/phone-icons";
import type { HomeRecentItem } from "@/lib/home";
import { PHONE_HOME_VIEW_OPTIONS, type PhoneHomeCaptureView, type PhoneHomeEtudexView } from "./layout";
import { PhoneSectionViewPicker } from "./view-picker";
import { useRelativeShort } from "./shared";

/** Monochrome inline Etudex bar + recent thread + prefill-only starter chips (never auto-sends). */
export function PhoneEtudexModule({
  chatItem,
  view,
  onChangeView,
  onPrefillAsk,
}: {
  chatItem: Extract<HomeRecentItem, { kind: "chat" }> | null;
  view: PhoneHomeEtudexView;
  onChangeView(next: PhoneHomeEtudexView): void;
  onPrefillAsk(prompt: string, opts?: { convId?: string | null }): void;
}) {
  const { t } = useI18n();
  const formatWhen = useRelativeShort();
  return (
    <section className="home-p-mod" aria-label={t("shell.nav.agents")}>
      <div className="home-p-mod-head">
        <h2>{t("shell.nav.agents")}</h2>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={t("shell.nav.agents")}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.etudex}
            onChange={onChangeView}
          />
          <button type="button" className="home-p-mod-link" onClick={() => onPrefillAsk("")}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <button type="button" className="home-p-ask-bar" onClick={() => onPrefillAsk("")}>
        <Logo className="size-5 shrink-0 text-current" />
        <span className="home-p-ask-ph">{t("home.phone.askPlaceholder")}</span>
        <Mic className="size-[17px] shrink-0 text-[var(--phone-sub)]" strokeWidth={1.75} aria-hidden="true" />
        <span className="home-p-ask-pill" aria-hidden="true">
          <ArrowUp className="size-[15px]" strokeWidth={2.2} />
        </span>
      </button>
      {view !== "minimal" && !chatItem && (
        <p className="my-3 text-[14px] leading-[1.5] text-[var(--phone-sub)]">{t("home.phone.askHint")}</p>
      )}
      {view !== "minimal" && chatItem && (
        <button
          type="button"
          className="home-p-ask-thread"
          onClick={() => onPrefillAsk("", { convId: chatItem.id })}
        >
          <span className="home-p-ask-dot" aria-hidden="true" />
          <span className="home-p-ask-resume">
            <strong>{chatItem.title}</strong>
            {` · ${formatWhen(chatItem.updatedAt)}`}
          </span>
          <ChevronRight className="size-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
      {view === "starters" && (
        <div className="home-p-ask-chips" data-no-swipe="">
          <button
            type="button"
            className="home-p-ask-chip"
            onClick={() => onPrefillAsk(t("agent.starter.quizWeak"))}
          >
            {t("agent.starter.quizWeakShort")}
          </button>
          <button
            type="button"
            className="home-p-ask-chip"
            onClick={() => onPrefillAsk(t("agent.starter.notesToCards"))}
          >
            {t("agent.starter.notesToCardsShort")}
          </button>
          <button
            type="button"
            className="home-p-ask-chip"
            onClick={() => onPrefillAsk(t("agent.starter.explainVisual"))}
          >
            {t("agent.starter.explainVisualShort")}
          </button>
        </div>
      )}
    </section>
  );
}

/** Optional Quick Capture module toggled from Customize Today: 4-tile Strip or compact Pills. */
export function PhoneQuickCaptureModule({
  view,
  onChangeView,
  onCard,
  onNote,
  onAgenda,
  onImport,
}: {
  view: PhoneHomeCaptureView;
  onChangeView(next: PhoneHomeCaptureView): void;
  onCard(): void;
  onNote(): void;
  onAgenda(): void;
  onImport(): void;
}) {
  const { t } = useI18n();
  const title = t("home.phone.capture");
  const actions = [
    { id: "card", Icon: PhoneCardGlyph, tile: "home.actions.card", row: "home.phone.newCard", onClick: onCard },
    { id: "note", Icon: PhonePenIcon, tile: "home.actions.note", row: "home.notesOnly.newNote", onClick: onNote },
    { id: "agenda", Icon: PhoneAgendaIcon, tile: "shell.nav.agenda", row: "home.phone.newEvent", onClick: onAgenda },
    { id: "import", Icon: PhoneImportIcon, tile: "decks.common.import", row: "home.blank.pathImportTitle", onClick: onImport },
  ];
  return (
    <section className="home-p-mod" aria-label={title}>
      <div className="home-p-mod-head">
        <h2>{title}</h2>
        <div className="home-p-head-right">
          <PhoneSectionViewPicker
            sectionLabel={title}
            value={view}
            options={PHONE_HOME_VIEW_OPTIONS.capture}
            onChange={onChangeView}
          />
        </div>
      </div>
      {view === "pills" ? (
        <div className="home-p-quick-list">
          {actions.map(({ id, Icon, row, onClick }) => (
            <button key={id} type="button" className="home-p-quick-row" onClick={onClick}>
              <Icon />
              <span>{t(row)}</span>
              <ChevronRight className="size-[15px] shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : (
        <div className="home-p-quick-strip">
          {actions.map(({ id, Icon, tile, onClick }) => (
            <button key={id} type="button" onClick={onClick}>
              <Icon className="size-[18px]" />
              <span>{t(tile)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
