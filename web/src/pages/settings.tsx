import { Action, SearchField, PageTitle } from "@/components/ui/workspace";
import { t as tr, useI18n } from "@/lib/i18n";
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ArrowRight, Loader2, RotateCcw, Save, WifiOff } from "lucide-react";
import { toast } from "sonner";
import "./settings.css";
import { ProfileHeader } from "@/components/profile-header";
import { api, peekSettings } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { settingsChanges } from "@/components/settings-changes";
import { AiSection } from "@/components/settings-ai";
import { AppearanceSection } from "@/components/settings-appearance";
import { DataSection } from "@/components/settings-data";
import { CleanupSection } from "@/components/settings-cleanup";
import { ShortcutsSection } from "@/components/settings-shortcuts";
import { SyncSection } from "@/components/settings-sync";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { STOREKIT_EVENT } from "@/lib/storekit";
import { ActivitySection, HiddenAuthorsSection, PrivacySection } from "@/components/settings-privacy";
import { PluginsSection } from "@/components/settings-plugins";
import { usePhone } from "@/lib/device";
import { useLocation, ReplaceRouteContext } from "@/lib/router";
import { account, peekAccountStatus, type AccountStatus } from "@/lib/account";
import { currentTheme, THEME_EVENT } from "@/lib/theme";
import { themeLabel } from "@/lib/theme-label";
import { phoneThemeLabel } from "@/components/settings-theme-preview";
import { Card, GroupLabel, REVEAL_EVENT, RowsSkeleton, SettingsPageContext, rich } from "@/components/settings-ui";
import { draftOf, matchPreset, type AiSettings, type SettingsDraft, type SettingsResponse } from "@/components/settings-model";
import { ANCHOR_GROUP, DEFERRED_HEIGHT, GROUPS, type GroupId, type Hit, INDEX, Marked, PROFILE_HITS, RAIL_BREAKS, findRow, groupIndex, groupLabel, isGroup, searchHits, searchLabel } from "./settings/search-index";
import { PhoneSettingsView } from "./settings/phone-view";
import { PhoneSettingsBar, PhoneSettingsSkeleton, PhoneSettingsState, SectionBody } from "./settings/chrome";
import { mergeCommittedAiIntoDraft, mergeSettingsDraft } from "./settings/use-settings-draft";
import { StudySection, hour12 } from "./settings/study-section";
import { AboutSection, PhoneAbout } from "./settings/about-views";

// Desktop shows every section on one scrolling page beside a rail that follows it; iPad (or a narrow window) shows
// the same rail beside one section; a phone shows the list, and a tap opens the section on its own page.
type Mode = "page" | "split" | "phone";

function useMode(ref: React.RefObject<HTMLElement | null>): Mode {
  // A phone gets the list → section flow; a desktop at any width gets the split or, with room, the one page.
  const phone = usePhone();
  const [wide, setWide] = useState(() => window.innerWidth >= 1280);
  useLayoutEffect(() => {
    // Measure the page's container: it stays put while this page swaps layouts inside it.
    const el = ref.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 1000));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return phone ? "phone" : wide ? "page" : "split";
}

/** Scroll so `el` sits a little below the top, then flash its row. */
function land(el: Element | null, smooth = true) {
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 96;
  window.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  const row = el.closest("[data-settings-row]") ?? el;
  row.classList.remove("settings-flash");
  void (row as HTMLElement).offsetWidth;
  row.classList.add("settings-flash");
}

const NO_ERRORS: ReturnType<typeof settingsChanges>["errors"] = {};

export function SettingsPage() {
  const { locale } = useI18n();
  const initialSettings = useMemo(() => peekSettings<SettingsResponse>(), []);
  const [saved, setSaved] = useState<SettingsResponse | null>(initialSettings);
  const [draft, setDraft] = useState<SettingsDraft | null>(() => (initialSettings ? draftOf(initialSettings) : null));
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acct, setAcct] = useState<AccountStatus | null>(() => peekAccountStatus());
  const [theme, setTheme] = useState(() => currentTheme());

  const rootRef = useRef<HTMLDivElement>(null);
  const mode = useMode(rootRef);
  const themeName = mode === "phone" ? phoneThemeLabel(theme, tr) : themeLabel(theme, tr);
  const { hash, params } = useLocation();
  const replaceInPane = useContext(ReplaceRouteContext);
  const initial = safeDecodeURIComponent(hash.slice(1));
  const initialGroup: GroupId | null = isGroup(initial) ? initial : Object.hasOwn(ANCHOR_GROUP, initial) ? ANCHOR_GROUP[initial] : null;
  const localJump = useRef<GroupId | null>(null);
  // Opening Account in the list is exploratory; a sign-in link is an explicit request.
  const directAccount = initialGroup === "account" && (replaceInPane ? localJump.current !== "account" : history.state?.settings !== "account");
  // The section shown in split and phone mode (null on a phone: the list), and the one under the TOC on desktop.
  const [active, setActive] = useState<GroupId | null>(initialGroup);
  const [phoneNavDir, setPhoneNavDir] = useState<"push" | "pop" | null>(null);
  const [spy, setSpy] = useState<GroupId>(initialGroup ?? "study");
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  // Results replace the sections on wide layouts, so leaving a search returns to where it began.
  const searching = !!q && mode !== "phone";
  const beforeSearch = useRef<number | null>(null);
  const changeQuery = (next: string) => {
    if (!q && next) beforeSearch.current = window.scrollY;
    setQ(next);
  };
  useLayoutEffect(() => {
    const y = beforeSearch.current;
    if (y === null) return;
    if (!searching) {
      beforeSearch.current = null;
      window.scrollTo(0, y);
      return;
    }
    const grid = rootRef.current?.querySelector(".settings-grid");
    if (grid) window.scrollTo(0, Math.min(y, Math.max(0, grid.getBoundingClientRect().top + window.scrollY - 20)));
  }, [searching]);
  const loadVersion = useRef(0);
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const openSignInRef = useRef(() => {});

  // Mount through the destination, never back out: earlier sections must have
  // their real heights before a jump, and visited editors keep their drafts.
  const [through, setThrough] = useState(() => groupIndex(initialGroup ?? "study"));
  const defer = mode === "page" && typeof IntersectionObserver !== "undefined";
  const ready = !!saved && !!draft;
  useEffect(() => {
    if (!ready || !defer) return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = entry.target.getAttribute("data-group");
        if (id && isGroup(id)) setThrough((prev) => Math.max(prev, groupIndex(id)));
      }
    }, { rootMargin: "320px 0px" });
    rootRef.current?.querySelectorAll("[data-deferred]").forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [ready, defer, through]);

  // Native focus traversal, scrollIntoView and fold listeners need the DOM
  // before the initiating event returns, not on the next observer delivery.
  const mountThrough = (index: number) => {
    if (defer && through < index) flushSync(() => setThrough((prev) => Math.max(prev, index)));
  };

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const s = (await api.settings({ fresh: true })) as SettingsResponse;
      if (version !== loadVersion.current) return;
      const baseline = savedRef.current && draftOf(savedRef.current);
      setSaved(s);
      setDraft((current) => mergeSettingsDraft(s, baseline, current));
      setLoadError(null);
    } catch (e) {
      if (version === loadVersion.current && !savedRef.current) setLoadError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const applyCommittedAi = useCallback((nextAi: AiSettings) => {
    const prev = savedRef.current;
    if (!prev) return;
    const nextSaved: SettingsResponse = { ...prev, ai: structuredClone(nextAi) };
    savedRef.current = nextSaved;
    setSaved(nextSaved);
    setDraft((d) => (d ? mergeCommittedAiIntoDraft(prev.ai, nextAi, d) : d));
  }, []);
  useEffect(() => {
    const h = (e: Event) => {
      const detail = (e as CustomEvent<{ ai?: AiSettings; localUrl?: string } | null>).detail;
      if (!detail) return;
      if (detail.ai) applyCommittedAi(detail.ai);
      else if (detail.localUrl !== undefined && savedRef.current) applyCommittedAi({ ...savedRef.current.ai, localUrl: detail.localUrl });
      else return;
      void load();
    };
    window.addEventListener("etude:ai-settings-changed", h);
    return () => window.removeEventListener("etude:ai-settings-changed", h);
  }, [applyCommittedAi, load]);

  // Only for the opening sentence and the phone's account row; the Account section loads its own.
  useEffect(() => {
    let read = 0;
    const get = (fresh = false) => {
      const mine = ++read;
      const take = (st: AccountStatus | null) => {
        if (mine === read) setAcct(st);
      };
      return account.status({ fresh }).then(take, () => take(null));
    };
    void get(false);
    const onChange = () => void get(true);
    window.addEventListener(ACCOUNT_EVENT, onChange);
    window.addEventListener(STOREKIT_EVENT, onChange);
    return () => {
      read++;
      window.removeEventListener(ACCOUNT_EVENT, onChange);
      window.removeEventListener(STOREKIT_EVENT, onChange);
    };
  }, []);
  useEffect(() => {
    const h = () => setTheme(currentTheme());
    window.addEventListener(THEME_EVENT, h);
    return () => window.removeEventListener(THEME_EVENT, h);
  }, []);

  const changes = useMemo(() => saved && draft ? settingsChanges(saved, draft) : null, [saved, draft]);
  const { dirty = false, invalid = false, studyOnly = false, errors = {} } = changes ?? {};

  const save = useCallback(async () => {
    if (!changes || !saved || !draft || !dirty || saving) return;
    if (invalid) {
      toast.error(tr("settings.page.fixHighlighted"));
      return;
    }
    ++loadVersion.current;
    setSaving(true);
    try {
      await api.saveSettings(changes.patch);
      // Reload so key status covers any new variable names. It's saved either way.
      const { ai, ...rest } = changes.patch;
      const s = await (api.settings() as Promise<SettingsResponse>).catch((): SettingsResponse => ({ ...saved, ...rest, ai: { ...saved.ai, ...ai } }));
      setSaved(s);
      const submitted = studyOnly ? { ...draftOf(saved), ...changes.patch } : draft;
      setDraft((current) => mergeSettingsDraft(s, submitted, current));
      toast.success(tr("settings.page.saved"), studyOnly ? { description: tr("settings.page.aiUnsaved") } : undefined);
    } catch (e) {
      toast.error(tr("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }, [changes, saved, draft, dirty, invalid, saving, studyOnly]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  // Split mode always shows a section; a phone starts on the list unless a link named one.
  useEffect(() => {
    if (mode === "split" && !active) setActive(spy);
  }, [mode, active, spy]);

  // A phone opens a section as a new history entry, so the system back gesture returns to the list.
  useEffect(() => {
    if (replaceInPane) return;
    const h = () => {
      const id = safeDecodeURIComponent(location.hash.slice(1));
      const g = isGroup(id) ? id : Object.hasOwn(ANCHOR_GROUP, id) ? ANCHOR_GROUP[id] : null;
      localJump.current = null;
      if (mode === "phone") setPhoneNavDir(g ? "push" : "pop");
      setActive((cur) => (mode === "phone" ? g : g ?? cur));
    };
    window.addEventListener("popstate", h);
    return () => window.removeEventListener("popstate", h);
  }, [mode, replaceInPane]);

  // Only step back through history when this page added the entry; a deep link just returns to the list.
  const pushed = useRef(false);
  const push = (g: GroupId) => {
    history.pushState({ settings: g }, "", `#${g}`);
    pushed.current = true;
  };
  const backToList = () => {
    setPhoneNavDir("pop");
    if (replaceInPane) {
      replaceInPane(`/settings${params.size ? `?${params}` : ""}`);
      setActive(null);
    } else if (pushed.current && history.state?.settings) {
      pushed.current = false;
      history.back();
    } else {
      history.replaceState(null, "", location.pathname + location.search);
      setActive(null);
    }
  };

  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || rootRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
    if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], dialog[open]")) return;
    const target = e.target instanceof Element ? e.target : document.activeElement;
    const typing = !!target?.closest("input, textarea, select, [contenteditable=true], [role=textbox], .cm-editor, iframe");
    if (typing && !rootRef.current?.contains(target)) return;
    if (e.key === "Tab" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) {
      mountThrough(GROUPS.length - 1);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      void save();
      return;
    }
    if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      searchRef.current?.focus();
    } else if (e.key === "Escape" && !typing && mode === "phone" && active) {
      backToList();
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const remember = (g: GroupId) => {
    localJump.current = g;
    if (replaceInPane) replaceInPane(`/settings${params.size ? `?${params}` : ""}#${g}`);
    else if (mode === "phone") push(g);
    else history.replaceState({ settings: g }, "", `#${g}`);
    mountThrough(groupIndex(g));
  };
  const open = (g: GroupId) => {
    beforeSearch.current = null;
    setQ("");
    remember(g);
    if (mode === "page") {
      setSpy(g);
      jumping.current = window.setTimeout(() => (jumping.current = null), 900);
      rootRef.current?.querySelector(`[data-group="${g}"]`)?.scrollIntoView({ block: "start" });
      return;
    }
    if (mode === "phone") setPhoneNavDir("push");
    setActive(g);
    setSpy(g);
    window.scrollTo(0, 0);
  };

  const pending = useRef<Hit | null>(null);
  const goHit = (h: Hit) => {
    beforeSearch.current = null;
    setQ("");
    searchRef.current?.blur();
    if (PROFILE_HITS.has(h.label)) {
      if (mode === "phone") setActive(null);
      requestAnimationFrame(() => land(rootRef.current?.querySelector("[data-profile-header]") ?? null));
      return;
    }
    remember(h.g);
    if (h.fold) window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: h.fold }));
    if (mode === "page") {
      setSpy(h.g);
      jumping.current = window.setTimeout(() => (jumping.current = null), 900);
      requestAnimationFrame(() => land(findRow(rootRef.current, h.g, searchLabel(h.label))));
      return;
    }

    if (active === h.g) {
      requestAnimationFrame(() => land(findRow(rootRef.current, h.g, searchLabel(h.label)), false));
      return;
    }
    if (mode === "phone" && active !== h.g) setPhoneNavDir("push");
    pending.current = h;
    setActive(h.g);
    setSpy(h.g);
  };
  // After a search hit opens its section: the fold is revealed on mount, then land on the row.
  useEffect(() => {
    const h = pending.current;
    if (!h || active !== h.g) return;
    pending.current = null;
    if (h.fold) window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: h.fold }));
    const t = window.setTimeout(() => land(findRow(rootRef.current, h.g, searchLabel(h.label)), false), 60);
    // A fold is still opening then, and the page too short to reach a row near its end: settle once it's open.
    const settle = h.fold && mode === "phone" ? window.setTimeout(() => land(findRow(rootRef.current, h.g, searchLabel(h.label)), false), 420) : undefined;
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(settle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  // Desktop: highlight the section at the top of the window in the table of contents.
  const jumping = useRef<number | null>(null);
  useEffect(() => {
    if (!saved || mode !== "page") return;
    const measure = () => {
      if (jumping.current || rootRef.current?.querySelector("[data-settings-results]")) return;
      let cur: GroupId = GROUPS[0].id;
      for (const g of GROUPS) {
        const el = rootRef.current?.querySelector(`[data-group="${g.id}"]`);
        if (el && el.getBoundingClientRect().top <= 180) cur = g.id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = GROUPS[GROUPS.length - 1].id;
      setSpy(cur);
    };
    let frame = 0;
    const onScroll = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, [saved, mode]);

  // /settings#sync or /settings#ai-agents: open that section and scroll to it once rendered. Sections above it load on
  // their own and push it down, so follow it until the page settles or the user scrolls.
  useEffect(() => {
    // A click/search already positions the row. A reload of the same URL still
    // needs to restore the section, even when history.state survived the reload.
    if (!initialGroup || localJump.current === initial) return;
    localJump.current = null;
    setActive(initialGroup);
    setSpy(initialGroup);
    if (mode === "page") setThrough((prev) => Math.max(prev, groupIndex(initialGroup)));
    if (!saved) return;
    let userScrolled = false;
    const stop = () => (userScrolled = true);
    window.addEventListener("pointerdown", stop, { passive: true, once: true });
    window.addEventListener("keydown", stop, { once: true });
    window.addEventListener("wheel", stop, { passive: true, once: true });
    window.addEventListener("touchmove", stop, { passive: true, once: true });
    const go = () => {
      if (userScrolled) return;
      const group = rootRef.current?.querySelector(`[data-group="${initialGroup}"]`);
      // When the assistant is off its agent editor is absent. Land on the AI
      // switches instead, without implicitly enabling anything.
      const el = isGroup(initial) ? group : group?.querySelector(`#${CSS.escape(initial)}`) ?? group;
      if (mode === "page" || !isGroup(initial)) el?.scrollIntoView({ block: "start" });
    };
    const timers = [0, 250, 600, 1200, 2000].map((ms) => window.setTimeout(go, ms));
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("pointerdown", stop);
      window.removeEventListener("keydown", stop);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!saved, initial, mode]);

  // Older providers can be incomplete. Only flag errors in edits being saved.
  const shown = dirty ? errors : NO_ERRORS;

  if (!saved || !draft) {
    if (mode === "phone") {
      return (
        <div ref={rootRef} data-settings-mode="phone">
          <PhoneSettingsBar title={active ? groupLabel(active) : null} onBack={active ? backToList : undefined} folded={!!active} />
          {loadError ? (
            <PhoneSettingsState
              icon={<WifiOff />}
              title={tr("settings.phone.loadErrorTitle")}
              text={tr("settings.page.loadError", { error: loadError })}
              action={<Action variant="outline" onClick={load}>{tr("settings.page.try_again_d8b839")}</Action>}
            />
          ) : (
            <PhoneSettingsSkeleton section={!!active} />
          )}
        </div>
      );
    }
    if (loadError) {
      return (
        <div ref={rootRef} data-settings-mode={mode} className="mx-auto w-full max-w-[1070px] px-8 pb-10 ui-page max-sm:px-5">
          <PageTitle className="mb-6">{tr("settings.page.settings_74a883")}</PageTitle>
          <div className="rounded-[16px] bg-[var(--et-matte)] px-[18px] py-4 text-sm">
            <p className="text-destructive">{tr("settings.page.loadError", { error: loadError })}</p>
            <Action variant="outline" className="mt-4" onClick={load}>{tr("settings.page.try_again_d8b839")}</Action>
          </div>
        </div>
      );
    }
    return (
      <div ref={rootRef} data-settings-mode={mode} aria-busy="true">
        <ProfileHeader acct={acct} inner="max-w-[1070px] px-8 max-sm:px-5" onSignIn={() => open("account")} />
        <div className="mx-auto w-full max-w-[1070px] px-8 pb-10 ui-page-after-cover max-sm:px-5">
          <div className="settings-frame">
            <div className="settings-grid">
              <div className="settings-rail">
                <div className="settings-rail-head"><PageTitle>{tr("settings.page.settings_74a883")}</PageTitle></div>
                <span aria-hidden="true" className="et-shimmer mb-4 block h-9 shrink-0 rounded-full" />
                <div aria-hidden="true" className="phone:hidden">
                  {GROUPS.map((g, i) => <span key={g.id} className="et-shimmer mx-2.5 my-3 block h-3 rounded-full" style={{ width: `${[38, 56, 64, 44][i % 4]}%` }} />)}
                </div>
              </div>
              <div className="flex min-w-0 flex-col gap-6">
                <div className="flex flex-col gap-2.5 phone:hidden" aria-hidden="true">
                  <span className="et-shimmer block h-6 w-36 rounded-full" />
                  <span className="et-shimmer block h-[13px] w-80 max-w-full rounded-full" />
                </div>
                <RowsSkeleton />
                <RowsSkeleton />
                <RowsSkeleton rows={2} />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const signedIn = !!acct?.signedIn && !!acct.me;
  const email = acct?.me?.email ?? acct?.email ?? null;
  const preset = matchPreset(draft.ai, saved.defaults?.ai);
  const gradingOff = draft.ai.gradingEnabled === false || !draft.ai.feedback;
  const day = draft.dayStartHour;
  const dayOk = typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 23;

  openSignInRef.current = () => goHit({ g: "account", label: "Sign in or create an account", words: "", fold: "signin" });
  const openSignIn = () => openSignInRef.current();

  const intro: Record<GroupId, React.ReactNode> = {
    account: null,
    study: dayOk ? rich(tr(day > 0 && day < 7 ? "settings.page.introStudyEarly" : "settings.page.introStudy", { hour: hour12(day) })) : tr("settings.page.introStudyDefault"),
    ai: gradingOff ? rich(tr("settings.page.introAiOff")) : preset ? rich(tr("settings.page.introAiPreset", { provider: tr(`settings.page.provider.${preset}`) })) : tr("settings.page.introAiCustom"),
    appearance: mode === "phone" ? null : rich(tr("settings.page.introAppearance", { theme: themeName })),
    plugins: tr("settings.page.introPlugins"),
    data: serverless() ? (mode === "phone" ? null : tr("settings.page.introDataBrowser")) : tr(mode === "phone" ? "settings.phone.dataIntro" : "settings.page.introDataLocal"),
    privacy: tr("settings.page.introPrivacy"),
    keys: tr("settings.page.introKeyboard"),
    about: rich(tr("settings.page.introAbout", { version: saved.version ?? "" })),
  };

  const summary: Record<GroupId, string> = {
    account: signedIn ? email ?? tr("settings.page.signedIn") : tr("settings.page.accountSummary"),
    study: dayOk ? tr("settings.page.dayStarts", { hour: hour12(day) }) : tr("settings.page.dayStartSummary"),
    ai: gradingOff ? tr(draft.ai.assistantEnabled !== false ? "shell.nav.agents" : "settings.common.off") : preset ? tr(`settings.page.providerSummary.${preset}`) : tr("settings.page.customSetup"),
    appearance: themeName,
    plugins: tr("settings.page.pluginsSummary"),
    data: tr("settings.page.dataSummary"),
    privacy: tr("settings.page.privacySummary"),
    keys: tr("settings.page.keyboardSummary"),
    about: tr("settings.page.version", { version: saved.version ?? "" }).trim(),
  };

  const body = (g: GroupId, deferred: boolean) => {
    if (deferred && g !== "appearance") return null;
    switch (g) {
      case "account":
        return (
          <SettingsPageContext.Provider value="account-sync">
            {mode === "phone" && (
              <div className="phone-settings-profile">
                <ProfileHeader acct={acct} inner="max-w-xl px-5" onSignIn={openSignIn} />
              </div>
            )}
            <SyncSection direct={directAccount} />
          </SettingsPageContext.Provider>
        );
      case "study":
        return (
          <StudySection draft={draft} setDraft={setDraft} shown={shown} />
        );
      case "ai":
        return (
          <AiSection
            ai={draft.ai}
            saved={saved}
            errors={shown}
            onChange={(ai) => setDraft((d) => d && { ...d, ai })}
            onConnected={() => {
              // The connection is already saved. Sync assistantEnabled when not already applied (e.g. local agents) and refresh server state.
              if (savedRef.current && savedRef.current.ai.assistantEnabled !== true) {
                applyCommittedAi({ ...savedRef.current.ai, assistantEnabled: true });
              }
              void load();
            }}
          />
        );
      case "appearance":
        return <AppearanceSection deferred={deferred} />;
      case "plugins":
        return <PluginsSection />;
      case "data":
        return (
          <>
            <DataSection dbPath={saved.dbPath} mediaDir={saved.mediaDir} />
            <CleanupSection />
          </>
        );
      case "privacy":
        return (
          <>
            <PrivacySection />
            <ActivitySection />
            <HiddenAuthorsSection />
          </>
        );
      case "keys":
        return <ShortcutsSection />;
      case "about":
        if (mode === "phone") {
          return (
            <PhoneAbout saved={saved} />
          );
        }
        return (
          <AboutSection saved={saved} />
        );
    }
  };

  /** Everything `body` takes from this page. */
  const reads = (g: GroupId, deferred: boolean): unknown[] => [
    g, deferred, mode, locale, saved,
    ...(g === "study" || g === "ai" ? [draft, shown] : g === "account" ? [acct, directAccount] : []),
  ];

  const sectionView = (g: GroupId, headingLevel: "h1" | "h2" = "h2") => {
    const H = headingLevel === "h1" ? PageTitle : "h2";
    const height = defer && groupIndex(g) > through ? DEFERRED_HEIGHT[g] : undefined;
    return (
      <section key={g} data-group={g} data-deferred={height ? "" : undefined} aria-labelledby={`settings-h-${g}`} className="scroll-mt-6">
        <H
          id={`settings-h-${g}`}
          data-settings-heading
          className={
            mode === "phone"
              ? "px-2 text-[31px] leading-[1.08] font-bold tracking-[-0.03em] text-foreground"
              : headingLevel === "h2"
                ? "settings-heading"
                : undefined
          }
        >
          {groupLabel(g)}
        </H>
        {intro[g] && (
          <p
            data-settings-intro
            className={
              mode === "phone"
                ? "mt-2 mb-6 max-w-[600px] px-2 text-[15px] leading-normal text-pretty text-muted-foreground [&_b]:font-semibold [&_b]:text-foreground"
                : "settings-intro"
            }
          >
            {intro[g]}
          </p>
        )}
        <SettingsPageContext.Provider value={g}>
          <div className="flex flex-col gap-6" style={height ? { height } : undefined}><SectionBody reads={reads(g, !!height)} render={() => body(g, !!height)} /></div>
        </SettingsPageContext.Provider>
      </section>
    );
  };

  const hits = searchHits(q, mode === "phone" ? 40 : INDEX.length);
  const searchBox = (placeholder: string, containerClassName?: string) => (
    <SearchField
      containerClassName={containerClassName}
      ref={searchRef}
      value={q}
      onChange={(e) => changeQuery(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && hits[0]) {
          e.preventDefault();
          goHit(hits[0]);
        } else if (e.key === "Escape") {
          setQ("");
          (e.target as HTMLInputElement).blur();
        }
      }}
      placeholder={placeholder}
      aria-label={tr("settings.page.search_settings_255b07")}
      autoComplete="off"
      spellCheck={false}
      clear={q ? { label: tr("settings.page.clear_search_3b7ea5"), run: () => setQ("") } : undefined}
    />
  );

  const hitGroups = GROUPS.map((g) => ({ g, rows: hits.filter((h) => h.g === g.id) })).filter((x) => x.rows.length);
  const resultsPage = (
    <div className="settings-results">
      <h2 className="settings-heading">{tr("settings.page.search_results_e978b0")}</h2>
      <div role="listbox" aria-label={tr("settings.page.search_results_e978b0")} data-settings-results className="flex flex-col gap-5">
        {hitGroups.map(({ g, rows }) => (
          <div key={g.id} role="group" aria-label={groupLabel(g.id)}>
            <GroupLabel>{groupLabel(g.id)}</GroupLabel>
            <Card>
              {rows.map((h) => (
                <button key={h.label} type="button" role="option" aria-selected={h === hits[0]} onMouseDown={(e) => e.preventDefault()} onClick={() => goHit(h)} className="settings-hit">
                  <span className="min-w-0"><Marked text={searchLabel(h.label)} q={q} /></span>
                  <ArrowRight aria-hidden />
                </button>
              ))}
            </Card>
          </div>
        ))}
      </div>
      {!hits.length && (
        <Card className="settings-empty">
          <p role="status">{tr("settings.page.noSearchResults", { query: q })}</p>
          <Action variant="outline" onClick={() => setQ("")}>{tr("settings.page.clear_search_3b7ea5")}</Action>
        </Card>
      )}
    </div>
  );

  const rail = (current: GroupId) => (
    <div className="settings-rail">
      <div className="settings-rail-head">
        <PageTitle>{tr("settings.page.settings_74a883")}</PageTitle>
        {saved.version && <span>v{saved.version}</span>}
      </div>
      <div className="settings-search">
        {searchBox(tr("settings.page.search_settings_255b07"))}
        {!q && <kbd aria-hidden="true">/</kbd>}
      </div>
      <nav aria-label={tr("settings.page.sections_9bae91")}>
        {GROUPS.map((g) => (
          <Fragment key={g.id}>
            {RAIL_BREAKS.has(g.id) && <hr />}
            <a
              href={`#${g.id}`}
              data-id={g.id}
              aria-current={!searching && current === g.id ? (mode === "page" ? "true" : "page") : undefined}
              onClick={(e) => {
                e.preventDefault();
                open(g.id);
              }}
              className="settings-rail-item"
            >
              <g.icon strokeWidth={1.8} />
              {groupLabel(g.id)}
            </a>
          </Fragment>
        ))}
      </nav>
    </div>
  );

  const saveBar = (
    <div
      className={cn(
        "et-glass-popover sticky bottom-4 phone:bottom-[max(1rem,env(safe-area-inset-bottom))] z-10 mt-10 flex items-center gap-2 rounded-full phone:rounded-[var(--et-r-md)] px-5 py-2.5 transition-opacity",
        dirty ? "opacity-100" : "pointer-events-none opacity-0",
      )}
      aria-hidden={!dirty}
    >
      <span className="min-w-0 truncate text-sm">{invalid ? <span className="text-destructive">{tr("settings.page.some_fields_need_fixing_ecc2a1")}</span> : <span className="text-muted-foreground">{tr("settings.page.unsaved_changes_a710c2")}</span>}</span>
      <div className="flex-1" />
      <Action variant="ghost" disabled={saving} onClick={() => setDraft(draftOf(saved))} tabIndex={dirty ? 0 : -1}>
        <RotateCcw className="size-4" />{tr("settings.page.discard")}
      </Action>
      <Action onClick={save} disabled={saving || invalid} tabIndex={dirty ? 0 : -1}>
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{tr(studyOnly ? "settings.page.saveStudy" : "settings.common.save")}
      </Action>
    </div>
  );

  if (mode === "phone") {
    return (
      <PhoneSettingsView
        rootRef={rootRef}
        active={active}
        navDir={phoneNavDir}
        acct={acct}
        signedIn={signedIn}
        email={email}
        summary={summary}
        studyTrailing={dayOk ? hour12(day) : tr("settings.page.dayStartSummary")}
        q={q}
        hits={hits}
        goHit={goHit}
        search={searchBox(tr("settings.page.search_settings_255b07"), "phone-settings-search")}
        backToList={backToList}
        open={open}
        sectionView={sectionView}
        saveBar={saveBar}
      />
    );
  }

  const current = mode === "split" ? active ?? spy : spy;
  return (
    <div ref={rootRef} data-settings-mode={mode}>
      <ProfileHeader acct={acct} inner="max-w-[1070px] px-8 max-sm:px-5" onSignIn={openSignIn} />
      <div className="mx-auto w-full max-w-[1070px] px-8 pb-10 ui-page-after-cover max-sm:px-5">
        <div className="settings-frame">
          <div className="settings-grid">
            {rail(current)}
            <div className="min-w-0">
              {searching && resultsPage}
              {/* Hidden, not unmounted: open editors keep their drafts through a search. */}
              <div hidden={searching} className="flex flex-col gap-[54px]">
                {mode === "split" ? sectionView(current) : GROUPS.map((g) => sectionView(g.id))}
              </div>
              {saveBar}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
