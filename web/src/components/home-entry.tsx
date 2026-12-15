import { lazy, Suspense, useEffect, useRef, useState, type Ref } from "react";
import { ArrowRight, Compass } from "lucide-react";
import type { ItemReceipt } from "@/lib/api";
import type { HomeSummary } from "@/lib/home";
import { useI18n } from "@/lib/i18n";
import { openOnboardingTour } from "@/lib/onboarding-tour";
import { navigate } from "@/lib/router";
import { KEYBOARD_LIFT_EVENT } from "@/lib/device";
import { STATUS_EVENT, syncStatus } from "@/lib/sync";
import { AnkiImportButton } from "./anki-import-button";
import type { ComposerHandle } from "./card-composer";
import { Wordmark } from "./logo";
import type { SyncStatus } from "./settings-sync";

const CompactComposer = lazy(() => import("./card-composer").then((m) => ({ default: m.CompactComposer })));

/** Read only the local status. Opening Home must not start an account or Sync request to the cloud. */
function HomeSync({ summary }: { summary: HomeSummary }) {
  const { t, fmtNumber, fmtDateTime } = useI18n();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  useEffect(() => {
    let revision = 0;
    const read = () => {
      const current = ++revision;
      void syncStatus().then((s) => { if (current === revision) setStatus(s as SyncStatus | null); });
    };
    const receive = (ev: Event) => {
      const detail = (ev as CustomEvent).detail as SyncStatus | undefined;
      if (typeof detail?.configured === "boolean") {
        revision++;
        setStatus(detail);
      } else {
        read();
      }
    };
    read();
    window.addEventListener(STATUS_EVENT, receive);
    return () => { revision++; window.removeEventListener(STATUS_EVENT, receive); };
  }, [summary]);
  const invite = status && !summary.accountSignedIn && !status.signedIn && !status.configured;
  const label = !status ? t("sync.title")
    : !status.configured ? t("shell.sync.off")
    : status.error || status.media?.error ? t("shell.sync.needsLook")
    : status.kind === "cloud" && !status.signedIn ? t("shell.sync.signedOut")
    : !status.unlocked ? t("shell.sync.locked")
    : status.busy || status.media?.active ? t("sync.state.syncing")
    : status.pending > 0 ? t("sync.state.pendingChanges", { count: status.pending, n: fmtNumber(status.pending) })
    : status.lastSync ? t("shell.sync.syncedOnDate", { date: fmtDateTime(status.lastSync) })
    : t("sync.state.notSyncedYet");
  return (
    <button type="button" className="home-entry-sync" onClick={() => navigate(status?.configured ? "/settings#sync" : "/settings#account")}>
      {invite ? <><span>{t("home.entry.existing")} · </span>{t("home.entry.sync")}</> : label}
    </button>
  );
}

/** Leave space for the software keyboard without shrinking the fields. Scroll only on focus or
 * viewport changes (not each keystroke) and put the page back when the keyboard goes away. */
function useEntryKeyboard(phone: boolean) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!phone || !el) return;
    const vv = window.visualViewport;
    let frame = 0;
    let start: { y: number; height: number } | null = null;
    function place() {
      if (!el) return;
      const field = document.activeElement?.closest<HTMLElement>(".live-md, textarea, input");
      const nativeLift = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--keyboard-lift")) || 0;
      const height = Math.min(vv?.height ?? window.innerHeight, window.innerHeight - nativeLift);
      const focused = field && el.contains(field);
      if (focused) start ??= { y: window.scrollY, height: Math.max(window.innerHeight, height) };
      if (!start) return;
      const lift = Math.max(0, start.height - height);
      if (!focused || lift < 90) {
        if (el.style.getPropertyValue("--home-lift")) {
          el.style.removeProperty("--home-lift");
          window.scrollTo(0, start.y);
        }
        if (!focused) start = null;
        return;
      }
      el.style.setProperty("--home-lift", `${lift}px`);
      const actions = el.querySelector(".cc-inline .cc-actions");
      if (!actions) return;
      const top = field.getBoundingClientRect().top - (vv?.offsetTop ?? 0) - 12;
      const bottom = actions.getBoundingClientRect().bottom - (vv?.offsetTop ?? 0) +
        (parseFloat(getComputedStyle(el).scrollMarginBottom) || 16);
      const delta = Math.min(top, Math.max(0, bottom - height));
      if (Math.abs(delta) > 1) window.scrollBy(0, delta);
    }
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
    el.addEventListener("focusin", schedule);
    el.addEventListener("focusout", schedule);
    (vv ?? window).addEventListener("resize", schedule);
    window.addEventListener(KEYBOARD_LIFT_EVENT, schedule);
    return () => {
      cancelAnimationFrame(frame);
      el.style.removeProperty("--home-lift");
      el.removeEventListener("focusin", schedule);
      el.removeEventListener("focusout", schedule);
      (vv ?? window).removeEventListener("resize", schedule);
      window.removeEventListener(KEYBOARD_LIFT_EVENT, schedule);
    };
  }, [phone]);
  return host;
}

export function HomeEntry({ summary, phone, composer, onSessionChange, onFinish, onNote }: {
  summary: HomeSummary;
  phone: boolean;
  composer: Ref<ComposerHandle>;
  onSessionChange(active: boolean): void;
  onFinish(saved: ItemReceipt[]): void;
  onNote(): void;
}) {
  const { t } = useI18n();
  const host = useEntryKeyboard(phone);
  const { count, soleName } = summary.writableEmptyDecks;
  const heading = soleName ? t("home.entry.addTo", { deck: soleName })
    : count || summary.hasHistory || summary.lead !== "entry" ? t("wave1.makeCard") : t("home.entry.first");
  return (
    <div ref={host} className="home-entry-column">
      <header>
        {phone ? (
          <Wordmark withMark className="text-xl" markClassName="size-6" />
        ) : (
          <button type="button" className="home-entry-tour" onClick={openOnboardingTour}>
            <Compass size={14} aria-hidden="true" />
            {t("home.entry.quickTour")}
          </button>
        )}
        <HomeSync summary={summary} />
      </header>
      <h1>{heading}</h1>
      <p>{t("home.entry.intro")}</p>
      <Suspense fallback={<p role="status">{t("decks.common.loading")}</p>}>
        <CompactComposer ref={composer} destinationRevision={`${count}:${soleName ?? ""}`}
          onSessionChange={onSessionChange} onFinish={onFinish} />
      </Suspense>
      <div className="home-entry-paths">
        <button type="button" onClick={() => navigate("/market?kind=deck&filter=free")}>
          <span>{t("home.entry.free")}</span><ArrowRight size={15} aria-hidden="true" />
        </button>
        <AnkiImportButton className="home-entry-import">
          <span>{t("home.blank.pathImportTitle")}</span><ArrowRight size={15} aria-hidden="true" />
        </AnkiImportButton>
        <button type="button" onClick={onNote} aria-keyshortcuts="N">
          <span>{t("home.entry.write")}</span><ArrowRight size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
