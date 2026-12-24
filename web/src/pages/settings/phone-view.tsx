import { t as tr, useI18n } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Clock, Cloud, Database, Globe, Info, Palette, SearchX, Shield, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { MyAvatar } from "@/components/avatar";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";
import { useRevertibleSave } from "@/components/settings-appearance";
import { isPhone } from "@/lib/device";
import type { AccountStatus } from "@/lib/account";
import { useAccent } from "@/lib/theme";
import { BigSwitch, Card, PhoneRow } from "@/components/settings-ui";
import { playSound, setSounds, useSounds } from "@/lib/sounds";
import { haptic } from "@/lib/haptics";
import { GROUPS, type GroupId, type Hit, Marked, PHONE_HIDDEN_GROUPS, groupLabel, searchLabel } from "./search-index";
import { PhoneSettingsBar, PhoneSettingsState } from "./chrome";

export function PhoneSettingsView({
  rootRef,
  active,
  navDir,
  acct,
  signedIn,
  email,
  summary,
  studyTrailing,
  q,
  hits,
  goHit,
  search,
  backToList,
  open,
  sectionView,
  saveBar,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  active: GroupId | null;
  navDir: "push" | "pop" | null;
  acct: AccountStatus | null;
  signedIn: boolean;
  email: string | null | undefined;
  summary: Record<GroupId, string>;
  studyTrailing: string;
  q: string;
  hits: Hit[];
  goHit(h: Hit): void;
  search: React.ReactNode;
  backToList(): void;
  open(g: GroupId): void;
  sectionView(g: GroupId, headingLevel?: "h1" | "h2"): React.ReactNode;
  saveBar: React.ReactNode;
}) {
  const { t, locale, localeName } = useI18n();
  const soundsOn = useSounds();
  const monochrome = useAccent() === null;
  const [folded, setFolded] = useState(false);

  useEffect(() => {
    if (active) return;
    const update = () => {
      const collapse = Math.min(1, Math.max(0, window.scrollY / 56));
      rootRef.current?.style.setProperty("--phone-collapse", String(collapse));
      setFolded(collapse >= 0.85);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [active, rootRef]);

  const phoneGroups = useMemo(
    () => new Set(GROUPS.filter((g) => !isPhone() || !PHONE_HIDDEN_GROUPS.has(g.id)).map((g) => g.id)),
    [],
  );

  const soundSaver = useRevertibleSave(soundsOn, (v) => void setSounds(v, { save: false }));
  const toggleSounds = async (v: boolean) => {
    try {
      await soundSaver.save(v, () => setSounds(v));
      if (v) playSound("tick");
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    }
  };

  const syncActive = signedIn && Boolean(acct?.me?.sync.active);
  const bodyAnim = navDir === "push" ? "m-nav-push" : navDir === "pop" ? "m-nav-pop" : "";

  return (
    <div ref={rootRef} data-settings-mode="phone">
      <PhoneSettingsBar title={active ? groupLabel(active) : null} onBack={active ? backToList : undefined} folded={!!active || folded} />

      <div key={active ?? "__list"} className={bodyAnim}>
        <div className={cn("mx-auto w-full max-w-xl px-5 pb-[calc(2.5rem+env(safe-area-inset-bottom))]", active ? "pt-[calc(5.125rem+env(safe-area-inset-top))]" : "pt-[calc(55px+env(safe-area-inset-top))]")}>
          {active ? (
            sectionView(active, "h1")
          ) : (
            <>
              <div className="phone-collapse-title">
                <h1 className="text-[34px] leading-[1.06] font-[640] tracking-[-0.035em] text-foreground">
                  {tr("settings.page.settings_74a883")}
                </h1>
              </div>

              {search}
              {q.trim() ? (
                <PhoneSearchResults q={q} hits={hits} goHit={goHit} />
              ) : (
                <>
                  {/* Grouped inset surface card for the 52px-avatar Account row (matches 07-market-settings studio) */}
                  <button
                    type="button"
                    data-phone-settings-account
                    onClick={() => {
                      haptic("light");
                      open("account");
                    }}
                    className="phone-settings-account"
                  >
                    <MyAvatar
                      size={52}
                      initial={signedIn ? (acct?.me?.displayName || email || "").slice(0, 1).toUpperCase() : undefined}
                      className="shrink-0 bg-[var(--phone-wash-strong)]"
                    />
                    <span className="min-w-0 flex-1">
                      <strong className="block truncate text-[18px] leading-tight font-[620] tracking-[-0.02em] text-foreground">
                        {signedIn ? acct?.me?.displayName || tr("settings.page.account") : tr("settings.page.account")}
                      </strong>
                      <span className="mt-0.5 flex items-center gap-1.5 truncate text-[14px] text-[var(--phone-sub,var(--muted-foreground))]">
                        {syncActive && (
                          <span className="size-[7px] shrink-0 rounded-full bg-[var(--review,#5cc49a)]" aria-hidden="true" />
                        )}
                        <span className="truncate">
                          {signedIn
                            ? syncActive
                              ? tr("settings.page.emailSyncOn", { email: email ?? "" })
                              : email ?? ""
                            : tr("settings.page.notSignedIn")}
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="size-[17px] shrink-0 text-[var(--phone-muted,var(--muted-foreground))]" aria-hidden="true" />
                  </button>

                  <nav aria-label={tr("settings.page.sections_9bae91")} className="flex flex-col">
                    <PhoneSettingsSection title={t("settings.phone.group.workspace")}>
                      {phoneGroups.has("study") && (
                        <PhoneRow
                          onClick={() => open("study")}
                          icon={<Clock />}
                          title={groupLabel("study")}
                          value={studyTrailing}
                        />
                      )}
                      {phoneGroups.has("appearance") && (
                        <PhoneRow
                          onClick={() => open("appearance")}
                          icon={<Palette />}
                          title={groupLabel("appearance")}
                          value={
                        monochrome ? (
                          <span className="phone-settings-row-fit">
                            <span>{summary.appearance}</span>
                            <span>&nbsp;· {t("settings.phone.accent.monochrome")}</span>
                          </span>
                        ) : (
                          summary.appearance
                        )
                      }
                        />
                      )}
                      {phoneGroups.has("ai") && (
                        <PhoneRow
                          onClick={() => open("ai")}
                          icon={<Logo className="text-current" />}
                          title={groupLabel("ai")}
                          value={summary.ai}
                        />
                      )}
                    </PhoneSettingsSection>

                    <PhoneSettingsSection title={t("settings.phone.group.syncData")}>
                      <PhoneRow
                        onClick={() => open("account")}
                        icon={<Cloud />}
                        title={t("settings.phone.cloudSync")}
                        value={syncActive ? t("settings.appearance.reduceMotion.on") : t("settings.common.off")}
                      />
                      {phoneGroups.has("data") && (
                        <PhoneRow
                          onClick={() => open("data")}
                          icon={<Database />}
                          title={groupLabel("data")}
                        />
                      )}
                    </PhoneSettingsSection>

                    <PhoneSettingsSection title={t("settings.phone.group.preferences")}>
                      <div className="phone-settings-row" data-icon="">
                        <span className="phone-settings-row-icon"><Volume2 /></span>
                        <label htmlFor="phone-settings-sounds" className="phone-settings-row-copy">
                          <span className="phone-settings-row-title">{t("settings.appearance.sounds.title")}</span>
                        </label>
                        <BigSwitch
                          id="phone-settings-sounds"
                          checked={soundsOn}
                          onCheckedChange={(v) => void toggleSounds(v)}
                          aria-label={t("settings.appearance.sounds.title")}
                        />
                      </div>
                      {phoneGroups.has("appearance") && (
                        <PhoneRow
                          onClick={() => open("appearance")}
                          icon={<Globe />}
                          title={t("settings.language.title")}
                          value={localeName(locale)}
                        />
                      )}
                    </PhoneSettingsSection>

                    <PhoneSettingsSection title={t("settings.phone.group.app")}>
                      {phoneGroups.has("privacy") && (
                        <PhoneRow
                          onClick={() => open("privacy")}
                          icon={<Shield />}
                          title={groupLabel("privacy")}
                        />
                      )}
                      {phoneGroups.has("about") && (
                        <PhoneRow
                          onClick={() => open("about")}
                          icon={<Info />}
                          title={groupLabel("about")}
                          value={summary.about}
                        />
                      )}
                    </PhoneSettingsSection>
                  </nav>
                </>
              )}
            </>
          )}
          {saveBar}
        </div>
      </div>
    </div>
  );
}

function PhoneSettingsSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="phone-settings-group">
      <h2>{title}</h2>
      <Card>{children}</Card>
    </div>
  );
}

/** Live results for the phone search: matching rows, grouped under the section they live in. */
function PhoneSearchResults({ q, hits, goHit }: { q: string; hits: Hit[]; goHit(h: Hit): void }) {
  if (!hits.length) {
    return (
      <div data-settings-results>
        <PhoneSettingsState icon={<SearchX />} title={tr("settings.phone.search.emptyTitle")} text={tr("settings.page.noSearchResults", { query: q.trim() })} inline />
      </div>
    );
  }
  return (
    <nav aria-label={tr("settings.page.search_results_e978b0")} data-settings-results className="flex flex-col">
      {GROUPS.filter((g) => hits.some((h) => h.g === g.id)).map((g) => (
        <PhoneSettingsSection key={g.id} title={groupLabel(g.id)}>
          {hits.filter((h) => h.g === g.id).map((h) => (
            <PhoneRow key={h.label} icon={g.id === "ai" ? <Logo className="text-current" /> : <g.icon />} title={<Marked text={searchLabel(h.label)} q={q} />} onClick={() => goHit(h)} />
          ))}
        </PhoneSettingsSection>
      ))}
    </nav>
  );
}
