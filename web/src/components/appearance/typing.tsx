import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Loader2, Plus, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BigSwitch, Block } from "@/components/settings-ui";
import { fmtNumber, localeInfo, useI18n } from "@/lib/i18n";
import {
  preloadSpellLanguages,
  retrySpellLanguage,
  useSpellManifest,
  useSpellStatuses,
} from "@/lib/spell-client";
import {
  IME_SPELL_LOCALES,
  LATIN_SPELL_LOCALES,
  SUPPORTED_SPELL_LOCALES,
  addIgnoredWord,
  addSpellLanguage,
  effectiveSpellLanguages,
  removeIgnoredWord,
  removeSpellLanguage,
  setSpellAuto,
  setSpellEnabled,
  setSpellSubToggle,
  useSpellPrefs,
} from "@/lib/spell-prefs";
import type { PlannedLocale } from "../../../../src/i18n/locales.ts";
import { cn } from "@/lib/utils";
import { SmoothFold } from "@/components/ui/smooth-fold";

const foldFilter = (s: string) => s.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();

/** Device-local offline multilingual spelling & diacritic suggestions for the Ask composer. */
export function TypingSuggestionsBlock() {
  const { locale, t } = useI18n();
  const prefs = useSpellPrefs();
  const statuses = useSpellStatuses();
  const manifest = useSpellManifest();

  const effectiveLangs = useMemo(
    () => effectiveSpellLanguages(prefs, locale),
    [prefs, locale],
  );
  const effectiveLangsKey = effectiveLangs.join(",");
  const activeSet = useMemo(() => new Set<PlannedLocale>(effectiveLangs), [effectiveLangs]);
  const latinCount = useMemo(
    () => effectiveLangs.filter((id) => LATIN_SPELL_LOCALES.has(id)).length,
    [effectiveLangs],
  );

  useEffect(() => {
    if (prefs.enabled) preloadSpellLanguages(effectiveLangs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefs.enabled, effectiveLangsKey]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const [ignoredOpen, setIgnoredOpen] = useState(false);
  const [wordDraft, setWordDraft] = useState("");

  const remainingLocales = useMemo(
    () => SUPPORTED_SPELL_LOCALES.filter((id) => !activeSet.has(id)),
    [activeSet],
  );

  const filteredLocales = useMemo(() => {
    const q = foldFilter(query.trim());
    if (!q) return remainingLocales;
    return remainingLocales.filter((id) => {
      const info = localeInfo(id);
      if (!info) return id.toLowerCase().includes(q);
      return (
        foldFilter(info.nativeName).includes(q) ||
        foldFilter(info.englishName).includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [remainingLocales, query]);

  const matchingImeLocales = useMemo(() => {
    const q = foldFilter(query.trim());
    if (!q) return IME_SPELL_LOCALES;
    return IME_SPELL_LOCALES.filter((id) => {
      const info = localeInfo(id);
      if (!info) return false;
      return (
        foldFilter(info.nativeName).includes(q) ||
        foldFilter(info.englishName).includes(q) ||
        id.toLowerCase().includes(q)
      );
    });
  }, [query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query, pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-spell-opt="${activeIdx}"]`);
    item?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, pickerOpen]);

  const pickLanguage = (id: PlannedLocale) => {
    addSpellLanguage(id, locale);
    setPickerOpen(false);
    setQuery("");
  };

  const submitIgnored = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = wordDraft.trim();
    if (!trimmed) return;
    addIgnoredWord(trimmed);
    setWordDraft("");
  };

  return (
    <Block
      title={t("settings.spelling.title")}
      description={t("settings.spelling.description")}
      aside={
        <BigSwitch
          id="typing-suggestions"
          checked={prefs.enabled}
          onCheckedChange={setSpellEnabled}
          aria-label={t("settings.spelling.title")}
        />
      }
    >
      {prefs.enabled && (
        <div className="flex flex-col" data-typing-suggestions-settings>
          <div className="border-t border-[var(--et-hairline)] pt-3.5">
            <div className="flex min-h-7 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
                <span className="font-medium text-foreground">{t("settings.spelling.languagesLabel")}</span>
                {prefs.mode === "auto" && (
                  <span className="text-xs text-muted-foreground">· {t("settings.language.autoShort")}</span>
                )}
              </div>
              {prefs.mode === "custom" && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground"
                  onClick={setSpellAuto}
                >
                  <RotateCcw className="size-3" />
                  {t("settings.language.autoShort")}
                </Button>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {effectiveLangs.map((id) => {
                const info = localeInfo(id);
                const name = info?.nativeName ?? id;
                const st = statuses[id];
                const state = st?.status ?? "idle";
                return (
                  <span
                    key={id}
                    data-spell-lang={id}
                    data-spell-status={state}
                    className="inline-flex h-8 phone:h-9 items-center gap-1.5 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-2.5 text-[13px] font-medium text-foreground"
                  >
                    {state === "loading" ? (
                      <Loader2 className="size-3 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                    ) : state === "ready" ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-[var(--success)]/80"
                        title={t("settings.spelling.statusReady")}
                        aria-hidden="true"
                      />
                    ) : state === "error" ? (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-destructive"
                        title={st?.error || t("settings.spelling.statusError")}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40"
                        aria-hidden="true"
                      />
                    )}
                    <span>{name}</span>
                    {state === "error" && (
                      <button
                        type="button"
                        onClick={() => retrySpellLanguage(id)}
                        className="ml-0.5 rounded-xs text-xs font-medium text-destructive underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        {t("settings.spelling.retry")}
                      </button>
                    )}
                    {effectiveLangs.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeSpellLanguage(id, locale)}
                        aria-label={t("settings.spelling.removeLanguageAria", { language: name })}
                        className="-mr-1 inline-flex size-5 items-center justify-center rounded-[5px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <X className="size-3" />
                      </button>
                    )}
                  </span>
                );
              })}

              <Popover
                open={pickerOpen}
                onOpenChange={(open) => {
                  setPickerOpen(open);
                  if (!open) setQuery("");
                }}
              >
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    data-spell-add-trigger
                    className="inline-flex h-8 phone:h-9 items-center gap-1 rounded-full border border-dashed border-[var(--et-tile-border)] px-2.5 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:border-foreground/25 hover:bg-[var(--et-tile-elevated)]/60 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  >
                    <Plus className="size-3.5" />
                    {t("settings.spelling.add")}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[276px] p-2">
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" && filteredLocales.length > 0) {
                        e.preventDefault();
                        setActiveIdx((i) => (i + 1) % filteredLocales.length);
                      } else if (e.key === "ArrowUp" && filteredLocales.length > 0) {
                        e.preventDefault();
                        setActiveIdx((i) => (i - 1 + filteredLocales.length) % filteredLocales.length);
                      } else if (e.key === "Enter" && filteredLocales[activeIdx]) {
                        e.preventDefault();
                        pickLanguage(filteredLocales[activeIdx]);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        if (query) setQuery("");
                        else setPickerOpen(false);
                      }
                    }}
                    placeholder={t("settings.spelling.searchPlaceholder")}
                    aria-label={t("settings.spelling.searchPlaceholder")}
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    className="h-8 rounded-[10px] border-0 bg-foreground/[0.05] text-[13px] shadow-none focus-visible:ring-1 focus-visible:ring-foreground/20"
                  />
                  <div
                    ref={listRef}
                    role="listbox"
                    aria-label={t("settings.spelling.languagesLabel")}
                    className="mt-1.5 max-h-[216px] overflow-y-auto pb-1"
                  >
                    {filteredLocales.length > 0 ? (
                      filteredLocales.map((id, idx) => {
                        const info = localeInfo(id);
                        const nativeName = info?.nativeName ?? id;
                        const englishSub = info && info.englishName !== info.nativeName ? info.englishName : null;
                        const bytes = manifest[id]?.bytes ?? statuses[id]?.bytes;
                        const kb = bytes ? Math.max(1, Math.round(bytes / 1024)) : null;
                        const highlighted = idx === activeIdx;
                        return (
                          <button
                            key={id}
                            type="button"
                            role="option"
                            aria-selected={highlighted}
                            data-spell-opt={idx}
                            onMouseEnter={() => setActiveIdx(idx)}
                            onClick={() => pickLanguage(id)}
                            className={cn(
                              "flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 text-left outline-none transition-colors",
                              highlighted ? "bg-accent text-foreground" : "text-foreground/90 hover:bg-accent",
                            )}
                          >
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[13px] font-medium leading-tight">{nativeName}</span>
                              {englishSub && (
                                <span className="block truncate text-[11.5px] leading-tight text-muted-foreground">{englishSub}</span>
                              )}
                            </span>
                            {kb !== null && (
                              <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">
                                {t("settings.spelling.sizeKb", { kb: fmtNumber(kb) })}
                              </span>
                            )}
                          </button>
                        );
                      })
                    ) : (
                      <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                        {t("settings.spelling.noMatch")}
                      </p>
                    )}

                  </div>
                  {matchingImeLocales.length > 0 && (
                    <div className="mt-1 border-t border-[var(--et-hairline)] px-2.5 pt-2 pb-0.5">
                      <div className="text-[11px] font-medium text-muted-foreground/80">
                        {t("settings.spelling.imeHeading")}
                      </div>
                      <div className="mt-0.5 text-[11.5px] leading-relaxed text-muted-foreground/70">
                        {matchingImeLocales.map((id) => localeInfo(id)?.nativeName ?? id).join(" · ")}
                      </div>
                    </div>
                  )}
                </PopoverContent>
              </Popover>
            </div>

            {latinCount > 3 && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("settings.spelling.manyLatinHint")}
              </p>
            )}
            {activeSet.has("vi") && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t("settings.spelling.vietnameseHint")}
              </p>
            )}
          </div>

          <div className="mt-3.5 border-t border-[var(--et-hairline)]">
            <div className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <label htmlFor="spelling-accents" className="block cursor-pointer text-[13.5px] font-medium text-foreground">
                  {t("settings.spelling.accentsTitle")}
                </label>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {t("settings.spelling.accentsDesc")}
                </div>
              </div>
              <BigSwitch
                id="spelling-accents"
                checked={prefs.accents}
                onCheckedChange={(v) => setSpellSubToggle("accents", v)}
                aria-label={t("settings.spelling.accentsTitle")}
              />
            </div>

            <div className="flex items-center justify-between gap-4 border-t border-[var(--et-hairline)] py-3">
              <div className="min-w-0">
                <label htmlFor="spelling-typos" className="block cursor-pointer text-[13.5px] font-medium text-foreground">
                  {t("settings.spelling.typosTitle")}
                </label>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {t("settings.spelling.typosDesc")}
                </div>
              </div>
              <BigSwitch
                id="spelling-typos"
                checked={prefs.typos}
                onCheckedChange={(v) => setSpellSubToggle("typos", v)}
                aria-label={t("settings.spelling.typosTitle")}
              />
            </div>
          </div>

          <div className="border-t border-[var(--et-hairline)] pt-3">
            <button
              type="button"
              aria-expanded={ignoredOpen}
              onClick={() => setIgnoredOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-2 rounded-[8px] py-0.5 text-left text-[13.5px] font-medium text-foreground outline-none transition-colors hover:text-foreground/85 focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className="inline-flex items-center gap-1.5">
                <ChevronRight
                  className={cn(
                    "size-3.5 text-muted-foreground transition-transform duration-150",
                    ignoredOpen && "rotate-90",
                  )}
                />
                <span>{t("settings.spelling.ignoredTitle")}</span>
              </span>
              <span className="text-xs font-medium text-muted-foreground tabular-nums">
                {fmtNumber(prefs.ignored.length)}
              </span>
            </button>

            <SmoothFold open={ignoredOpen} unmountWhenClosed>
              <div className="mt-2.5 flex flex-col gap-2">
                <form onSubmit={submitIgnored} className="flex items-center gap-2">
                  <Input
                    value={wordDraft}
                    onChange={(e) => setWordDraft(e.target.value)}
                    placeholder={t("settings.spelling.ignoredPlaceholder")}
                    aria-label={t("settings.spelling.ignoredPlaceholder")}
                    spellCheck={false}
                    autoComplete="off"
                    className="h-8 phone:h-9 max-w-[260px] rounded-full text-[13px] shadow-none focus-visible:ring-1 focus-visible:ring-foreground/25"
                  />
                  <Button
                    type="submit"
                    variant="outline"
                    size="sm"
                    disabled={!wordDraft.trim()}
                    className="h-8 phone:h-9 rounded-full px-3 text-[13px]"
                  >
                    {t("settings.spelling.add")}
                  </Button>
                </form>

                {prefs.ignored.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t("settings.spelling.ignoredEmpty")}
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {prefs.ignored.map((word) => (
                      <span
                        key={word}
                        className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-2.5 text-xs font-medium text-foreground"
                      >
                        <span>{word}</span>
                        <button
                          type="button"
                          onClick={() => removeIgnoredWord(word)}
                          aria-label={t("settings.spelling.removeWordAria", { word })}
                          className="-mr-0.5 inline-flex size-4 items-center justify-center rounded-[4px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                        >
                          <X className="size-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </SmoothFold>
          </div>
        </div>
      )}
    </Block>
  );
}
