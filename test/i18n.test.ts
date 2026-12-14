import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  APPROVED_LOCALES,
  PLANNED_LOCALES,
  PSEUDO_LOCALE,
  createTranslator,
  cardFallbackLocales,
  extractVariables,
  formatCurrency,
  formatDate,
  formatFixed,
  formatFixedPercent,
  formatHour,
  formatMessage,
  formatNumber,
  formatPercent,
  formatTime,
  formatUsd,
  pickCardStrings,
  pseudolocalize,
  requiredPluralCategories,
  resolveLocale,
  resolvePreference,
  translateError,
  type MessageCatalog,
  type MessageValue,
} from "../src/i18n/index.ts";
import { createDesktopI18n } from "../desktop/i18n.ts";
import { NATIVE_COPY } from "../web/src/lib/native-copy.ts";
import { storeSafeMessage } from "../web/src/lib/platform.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES_DIR = join(ROOT, "i18n", "locales");
const RULES_PATH = join(ROOT, "i18n", "rules.json");

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

function allTemplates(entry: MessageValue): string[] {
  if (typeof entry === "string") return [entry];
  return Object.values(entry).filter((v): v is string => typeof v === "string");
}

function validatePluralVariables(source: Record<string, string>, translated: Record<string, string>, label: string): void {
  const sourceForms = Object.values(source).map((template) => new Set(extractVariables(template)));
  const allowed = new Set(sourceForms.flatMap((variables) => [...variables]));
  const requiredInEveryForm = [...allowed].filter((variable) => sourceForms.every((variables) => variables.has(variable)));
  const used = new Set<string>();
  for (const [category, template] of Object.entries(translated)) {
    assert.equal(typeof template, "string", `${label}.${category} must be a string`);
    const variables = new Set(extractVariables(template));
    for (const variable of variables) {
      assert.ok(allowed.has(variable), `${label}.${category} has unexpected variable {${variable}}`);
      used.add(variable);
    }
    for (const variable of requiredInEveryForm) {
      assert.ok(variables.has(variable), `${label}.${category} missing variable {${variable}}`);
    }
  }
  for (const variable of allowed) assert.ok(used.has(variable), `${label} missing variable {${variable}}`);
}

function hasProductName(text: string, term: string): boolean {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{Script=Latin}\\p{M}\\p{N}_])${escaped}(?![\\p{Script=Latin}\\p{M}\\p{N}_])`, "u").test(text);
}

function validateProductNames(source: MessageValue, translated: MessageValue, terms: string[], label: string): void {
  const forms = typeof translated === "string" ? [["", translated]] : Object.entries(translated);
  for (const [category, text] of forms) {
    if (typeof text !== "string") continue;
    const original = typeof source === "string" ? source : source[category as keyof typeof source] ?? source.other;
    if (typeof original !== "string") continue;
    for (const term of terms) {
      if (hasProductName(original, term)) assert.ok(hasProductName(text, term), `${label}${category ? `.${category}` : ""} must keep product term "${term}" verbatim`);
    }
  }
}

function collectFiles(dir: string, out: string[] = [], extensions = [".ts", ".tsx"]): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) collectFiles(full, out, extensions);
    else if (extensions.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

describe("i18n locale resolution", () => {
  it("maps regional and script variants to the closest planned locale", () => {
    const all = PLANNED_LOCALES;
    assert.equal(resolveLocale("es-MX", all), "es");
    assert.equal(resolveLocale("es-419", all), "es");
    assert.equal(resolveLocale("es-ES", all), "es");
    assert.equal(resolveLocale("zh-HK", all), "zh-TW");
    assert.equal(resolveLocale("zh-MO", all), "zh-TW");
    assert.equal(resolveLocale("zh-Hant", all), "zh-TW");
    assert.equal(resolveLocale("zh-Hant-TW", all), "zh-TW");
    assert.equal(resolveLocale("zh-Hans", all), "zh-CN");
    assert.equal(resolveLocale("zh-SG", all), "zh-CN");
    assert.equal(resolveLocale("zh", all), "zh-CN");
    assert.equal(resolveLocale("pt-PT", all), "pt-BR");
    assert.equal(resolveLocale("pt_BR", all), "pt-BR");
    assert.equal(resolveLocale("fr-CA", all), "fr");
    assert.equal(resolveLocale("de-CH", all), "de");
    assert.equal(resolveLocale("it-CH", all), "it");
    assert.equal(resolveLocale("nl-BE", all), "nl");
    assert.equal(resolveLocale("pl-PL", all), "pl");
    assert.equal(resolveLocale("ru-RU", all), "ru");
    assert.equal(resolveLocale("uk-UA", all), "uk");
    assert.equal(resolveLocale("tr-TR", all), "tr");
    assert.equal(resolveLocale("id-ID", all), "id");
    assert.equal(resolveLocale("in-ID", all), "id");
    assert.equal(resolveLocale("vi-VN", all), "vi");
    assert.equal(resolveLocale("hi-IN", all), "hi");
    assert.equal(resolveLocale("ja-JP", all), "ja");
    assert.equal(resolveLocale("ko-KR", all), "ko");
    assert.equal(resolveLocale("sv-SE", all), "en");
  });

  it("ships a catalog file for every approved locale", () => {
    for (const locale of APPROVED_LOCALES) {
      assert.ok(existsSync(join(LOCALES_DIR, `${locale}.json`)), `missing catalog for approved locale ${locale}`);
    }
  });

  it("picks the first matching language from a preference list and falls back to en", () => {
    assert.equal(resolveLocale(["sv-SE", "pt-PT", "es-MX"], ["en", "pt-BR", "es"]), "pt-BR");
    assert.equal(resolveLocale(["sv-SE", "nb-NO"], ["en", "pt-BR"]), "en");
    assert.equal(resolveLocale(undefined, ["en", "pt-BR"]), "en");
  });

  it("gates en-XA behind includePseudo", () => {
    assert.equal(resolvePreference(PSEUDO_LOCALE, ["en-US"], ["en"], false), "en");
    assert.equal(resolvePreference(PSEUDO_LOCALE, ["en-US"], ["en"], true), PSEUDO_LOCALE);
    assert.equal(resolvePreference("auto", ["pt-BR"], ["en", "pt-BR"], false), "pt-BR");
  });
});

describe("i18n message formatting and plurals", () => {
  it("interpolates variables and selects plural categories across scripts", () => {
    const enEntry: MessageValue = { one: "{count} card", other: "{count} cards" };
    assert.equal(formatMessage(enEntry, "en", { count: 1 }), "1 card");
    assert.equal(formatMessage(enEntry, "en", { count: 0 }), "0 cards");
    assert.equal(formatMessage(enEntry, "en", { count: 5 }), "5 cards");

    const jaEntry: MessageValue = { other: "{count}枚のカード" };
    assert.equal(formatMessage(jaEntry, "ja", { count: 1 }), "1枚のカード");
    assert.equal(formatMessage(jaEntry, "ja", { count: 12 }), "12枚のカード");
    assert.deepEqual(requiredPluralCategories("ja"), ["other"]);
    assert.deepEqual(requiredPluralCategories("ko"), ["other"]);
    assert.deepEqual(requiredPluralCategories("zh-CN"), ["other"]);
    assert.deepEqual(requiredPluralCategories("zh-TW"), ["other"]);
    assert.deepEqual(requiredPluralCategories("id"), ["other"]);
    // ICU 79 added a distinct category for Vietnamese singulars.
    const vi = new Intl.PluralRules("vi");
    assert.deepEqual(requiredPluralCategories("vi"), vi.select(1) === "one" ? ["one", "other"] : ["other"]);
    assert.equal(formatMessage({ one: "one", other: "other" }, "vi", { count: 1 }), vi.select(1));
    assert.equal(formatMessage({ other: "{count} thẻ" }, "vi", { count: 2 }), "2 thẻ");
    assert.deepEqual(requiredPluralCategories("ru"), ["one", "few", "many", "other"]);
    assert.deepEqual(requiredPluralCategories("pl"), ["one", "few", "many", "other"]);
    assert.deepEqual(requiredPluralCategories("uk"), ["one", "few", "many", "other"]);

    const ruEntry: MessageValue = { one: "{count} карточка", few: "{count} карточки", many: "{count} карточек", other: "{count} карточки" };
    assert.equal(formatMessage(ruEntry, "ru", { count: 1 }), "1 карточка");
    assert.equal(formatMessage(ruEntry, "ru", { count: 2 }), "2 карточки");
    assert.equal(formatMessage(ruEntry, "ru", { count: 5 }), "5 карточек");
    assert.equal(formatMessage(ruEntry, "ru", { count: 21 }), "21 карточка");

    const withZero: MessageValue = { zero: "No cards", one: "1 card", other: "{count} cards" };
    assert.equal(formatMessage(withZero, "en", { count: 0 }), "No cards");
  });

  it("falls back to source catalog when a key is missing in the active locale", () => {
    const en: MessageCatalog = { "a.one": "Hello {name}", "a.two": "Fallback" };
    const pt: MessageCatalog = { "a.one": "Olá {name}" };
    const t = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(t("a.one", { name: "Ana" }), "Olá Ana");
    assert.equal(t("a.two"), "Fallback");
  });

  it("uses English plural rules for missing translations while keeping translated rules", () => {
    const en: MessageCatalog = { "card.count": { one: "{count} card", other: "{count} cards" }, "card.other": { one: "one", other: "many" } };
    const pt: MessageCatalog = { "card.other": { one: "um", other: "vários" } };
    const t = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(t("card.count", { count: 0 }), "0 cards");
    assert.equal(t("card.count", { count: 1 }), "1 card");
    assert.equal(t("card.other", { count: 0 }), "um");
    assert.deepEqual(cardFallbackLocales(pt, en), { "card.count": "en" });
  });

  it("pseudolocalizes with brackets, accents and length padding while preserving placeholders and tags", () => {
    const out = pseudolocalize("Show {count} <b>cards</b>");
    assert.ok(out.startsWith("[") && out.endsWith("]"), `expected brackets: ${out}`);
    assert.ok(out.includes("{count}"), `placeholder corrupted: ${out}`);
    assert.ok(out.includes("<b>") && out.includes("</b>"), `HTML tags corrupted: ${out}`);
    assert.ok(out.includes("~"), `expected padding tildes: ${out}`);

    const t = createTranslator({ locale: PSEUDO_LOCALE, catalog: {}, fallbackCatalog: { k: "Hello {name}" } });
    const rendered = t("k", { name: "Victor" });
    assert.ok(rendered.startsWith("[") && rendered.endsWith("]"));
    assert.ok(rendered.includes("Victor"), `interpolated value should not be accented: ${rendered}`);
  });

  it("picks and pseudolocalizes card-prefixed strings for sandboxed frames", () => {
    const en: MessageCatalog = { "card.pen": "Pen", "other.x": "Other" };
    const picked = pickCardStrings(PSEUDO_LOCALE, {}, en, "card.");
    assert.deepEqual(Object.keys(picked), ["card.pen"]);
    assert.ok(typeof picked["card.pen"] === "string" && picked["card.pen"].startsWith("["));
  });

  it("translates known error codes and falls back to original message", () => {
    const en = readJson<MessageCatalog>(join(LOCALES_DIR, "en.json"));
    const t = createTranslator({ locale: "en", catalog: en });
    assert.equal(translateError(t, "raw", "unauthorized"), "Sign in to continue.");
    assert.equal(translateError(t, "Your session expired; sign in again.", "unauthorized", "en"), "Your session expired; sign in again.");
    assert.equal(translateError(t, "Your session expired; sign in again.", "unauthorized", "pt-BR"), "Sign in to continue.");
    assert.equal(translateError(t, "Custom server error", "unknown_code"), "Custom server error");
    assert.equal(translateError(t, "Plain error"), "Plain error");
  });
});

describe("i18n formatters", () => {
  it("formats numbers, dates, times, currency and hours in the requested locale without crashing on en-XA", () => {
    assert.equal(formatFixed("en", 1234.5, 2), "1234.50");
    assert.equal(formatFixed("en-XA", 1234.5, 2), "1234.50");
    assert.equal(formatFixed("pt-BR", 1234.5, 2), "1234,50");
    assert.equal(formatFixedPercent("en", 0.125, 1), "12.5%");
    assert.equal(formatFixedPercent("fr", 0.125, 1), new Intl.NumberFormat("fr", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, useGrouping: false }).format(0.125));
    assert.match(formatFixedPercent("pt-BR", 0.125, 1), /12,5\s*%/);
    assert.equal(formatUsd("en", 5, 0), "US$5");
    assert.equal(formatUsd("en-XA", 0.05, 2, "$"), "$0.05");
    assert.match(formatUsd("pt-BR", 5.5, 2), /US\$\s*5,50/);
    assert.equal(formatNumber("en", 1234), "1,234");
    assert.equal(formatNumber("pt-BR", 1234), "1.234");
    assert.match(formatNumber("pt-BR", 1200, { notation: "compact", maximumFractionDigits: 1 }), /1,2\s*mil/);
    assert.equal(formatNumber("en-XA", 1234), "1,234");
    assert.ok(formatPercent("en", 0.85).includes("85"));
    assert.ok(formatCurrency("en", 5, "usd").includes("5"));
    assert.ok(formatDate("pt-BR", "2026-12-02T12:00:00Z", { year: "numeric" }).includes("2026"));
    assert.ok(formatTime("en", "2026-12-02T15:30:00Z").length > 0);
    assert.ok(formatHour("en", 0).length > 0);
    assert.ok(formatHour("pt-BR", 14).length > 0);
  });
});

describe("desktop i18n helper", () => {
  it("loads i18n/locales/en.json and supports switching to en-XA", () => {
    const d = createDesktopI18n({ root: ROOT, systemLocales: () => ["en-US"], allowPseudo: true });
    assert.equal(d.locale(), "en");
    assert.equal(d.t("desktop.menu.file"), "File");
    d.setPref(PSEUDO_LOCALE);
    assert.equal(d.locale(), PSEUDO_LOCALE);
    assert.equal(d.langAttr(), "en");
    assert.ok(d.t("desktop.menu.file").startsWith("["));
  });
});

describe("i18n catalog integrity", () => {
  const en = readJson<MessageCatalog>(join(LOCALES_DIR, "en.json"));
  const context = readJson<Record<string, { description?: string; kind?: string; maxChars?: number; vars?: Record<string, string> }>>(
    join(LOCALES_DIR, "en.context.json"),
  );
  const rules = readJson<{
    keepExact: string[];
    forbiddenByLocale: Record<string, { whenSourceContains: string; forbid: string; reason: string }[]>;
  }>(RULES_PATH);

  const enKeys = Object.keys(en);

  it("localizes desktop workspace presets and sidebar state in Brazilian Portuguese", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const t = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    const prefix = "settings.appearance.workspace.";
    assert.equal(t(prefix + "home"), "Tela inicial padrão");
    assert.equal(t(prefix + "hidden", { label: "Market" }), "Market (oculto)");
    assert.equal(t(prefix + "count", { visible: 2, total: 6 }), "Seleção personalizada · 2 de 6 itens visíveis.");
    for (const id of ["study", "agents", "calendar", "flashcards", "notes"]) {
      assert.ok(pt[prefix + id + ".name"]);
      assert.ok(pt[prefix + id + ".description"]);
    }
  });

  it("keeps English percentage labels while allowing locale-specific placement", () => {
    const translate = createTranslator({ locale: "en", catalog: en });
    assert.equal(translate("stats.curve.avgRecall", { pct: formatFixedPercent("en", 0.925, 1) }), "92.5% average recall");
    assert.equal(translate("agent.context.pctHint", { pct: formatFixedPercent("en", 0.5, 0) }), "50% of the context window");
  });

  it("keeps archive actions distinct and formats mobile new-card labels in pt-BR", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const english = createTranslator({ locale: "en", catalog: en });
    const portuguese = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(english("decks.common.archive"), "Archive");
    assert.equal(english("decks.common.archiveAction"), "Archive");
    assert.equal(portuguese("decks.common.archive"), "Arquivados");
    assert.equal(portuguese("decks.common.archiveAction"), "Arquivar");
    assert.equal(portuguese("decks.common.stateNewLower", { count: 1 }), "novo");
    assert.equal(portuguese("decks.common.stateNewLower", { count: 2 }), "novos");
  });

  it("formats deck settings units for zero, one and multiple values", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const english = createTranslator({ locale: "en", catalog: en });
    const portuguese = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    for (const [count, days, cards] of [[0, "dias", "cards"], [1, "dia", "card"], [2, "dias", "cards"]] as const) {
      assert.equal(portuguese("decks.options.suffixDays", { count }), days);
      assert.equal(portuguese("decks.options.suffixCards", { count }), cards);
      assert.equal(english("decks.options.suffixDays", { count }), "days");
      assert.equal(english("decks.options.suffixCards", { count }), "cards");
      assert.equal(portuguese("decks.options.suffixHours", { count }), count === 1 ? "hora" : "horas");
      assert.equal(portuguese("decks.options.suffixConcepts", { count }), count === 1 ? "conceito" : "conceitos");
      assert.equal(portuguese("decks.options.suffixRightInRow", { count }), count === 1 ? "acerto" : "acertos");
      assert.equal(english("decks.options.suffixHours", { count }), "hours");
      assert.equal(english("decks.options.suffixConcepts", { count }), "concepts");
      assert.equal(english("decks.options.suffixRightInRow", { count }), "right in a row");
    }
  });

  it("formats archived item counts without incorrect singular agreement", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const translate = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(translate("editor.typeEditor.viewArchived", { n: "1" }), "Ver Arquivados (1)");
    assert.equal(translate("editor.typeEditor.viewArchived", { n: "2" }), "Ver Arquivados (2)");
    const text = translate("editor.typeEditor.deleteDescSomeArchived", { count: 2, n: "2", archived: "1", cards: "4 cards", reviews: "9 revisões" });
    assert.match(text, /2 items usam este tipo \(1 em Arquivados\)/);
    assert.match(text, /não é possível desfazer/);
  });

  it("formats leftover-card warnings for independent card and review counts", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const translate = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    for (const cards of [1, 2]) for (const reviews of [1, 2]) {
      const reviewCount = translate("editor.common.reviewCount", { count: reviews, n: String(reviews) });
      const warning = translate("editor.typeEditor.pruneDescReviews", { count: cards, reviews: reviewCount });
      assert.ok(warning.includes(`O histórico (${reviewCount}) será excluído com ${cards === 1 ? "ele" : "eles"}.`));
    }
  });

  it("formats the Portuguese heatmap summary with a natural week count and day plurals", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const translate = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(translate("stats.heatmap.aria", { weeks: "26", total: "0", count: 0, days: "0" }), "Respostas por dia nas últimas 26 semanas: 0 em 0 dias");
    assert.equal(translate("stats.heatmap.aria", { weeks: "26", total: "1", count: 1, days: "1" }), "Respostas por dia nas últimas 26 semanas: 1 em 1 dia");
    assert.equal(translate("stats.heatmap.aria", { weeks: "16", total: "12", count: 4, days: "4" }), "Respostas por dia nas últimas 16 semanas: 12 em 4 dias");
  });

  it("names the first and last practice runs for singular and plural counts", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const translate = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(translate("stats.practice.lastVsFirst", { count: 1, n: "1" }), "Última / primeira (1)");
    assert.equal(translate("stats.practice.lastVsFirst", { count: 3, n: "3" }), "Últimas 3 / primeiras 3");
  });

  it("formats the start action for one and at least ten new cards", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const translate = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(translate("stats.unstudied.learnFirst", { count: 1, n: "1" }), "Estudar 1 card novo");
    assert.equal(translate("stats.unstudied.learnFirst", { count: 10, n: "10" }), "Estudar cards novos (10 ou mais)");
  });

  it("formats month and year intervals with locale-specific plurals", () => {
    const pt = readJson<MessageCatalog>(join(LOCALES_DIR, "pt-BR.json"));
    const english = createTranslator({ locale: "en", catalog: en });
    const portuguese = createTranslator({ locale: "pt-BR", catalog: pt, fallbackCatalog: en });
    assert.equal(portuguese("time.interval.months", { count: 1, n: "1" }), "1 mês");
    assert.equal(portuguese("time.interval.months", { count: 2, n: "2" }), "2 meses");
    assert.equal(portuguese("time.interval.years", { count: 1, n: "1" }), "1 ano");
    assert.equal(portuguese("time.interval.years", { count: 2, n: "2" }), "2 anos");
    assert.equal(portuguese("editor.time.months", { count: 1, value: "1" }), "1 mês");
    assert.equal(portuguese("editor.time.months", { count: 1.5, value: "1,5" }), "1,5 mês");
    assert.equal(portuguese("editor.time.months", { count: 2, value: "2" }), "2 meses");
    assert.equal(portuguese("editor.time.years", { count: 1, value: "1" }), "1 ano");
    assert.equal(portuguese("editor.time.years", { count: 2, value: "2" }), "2 anos");
    assert.equal(english("editor.time.months", { count: 2, value: "2" }), "2 mo");
    assert.equal(english("time.interval.months", { count: 1, n: "1" }), "1mo");
    assert.equal(english("time.interval.years", { count: 2, n: "2" }), "2y");
  });

  it("keeps the English credit pack price wording while allowing the currency to move", () => {
    const translate = createTranslator({ locale: "en", catalog: en });
    assert.equal(translate("settings.ai.etude.buyPack", { count: 10000, credits: "10,000", price: formatUsd("en", 5, 0) }), "Buy 10,000 credits · US$5");
  });

  it("localizes store-safe account messages without exposing purchase instructions", () => {
    const english = createTranslator({ locale: "en", catalog: en });
    const pseudo = createTranslator({ locale: "en-XA", catalog: en, fallbackCatalog: en });
    const cases = [
      ["Buy a plan to sync", "sync_required", "Sync isn't active on this account. Your local data is untouched."],
      ["Buy a plan", "no_subscription", "Sync isn't active on this account."],
      ["Buy a plan", "already_subscribed", "Sync is already active on this account."],
      ["Buy a deck", "not_owned", "This deck isn't on your account."],
      ["Subscription paused", null, "Sync is paused on this account. Your local data is untouched."],
      ["Buy a deck", null, "This isn't available on this account."],
    ] as const;
    for (const [raw, code, expected] of cases) {
      assert.equal(storeSafeMessage(raw, code, true, english), expected);
      assert.match(storeSafeMessage(raw, code, true, pseudo), /^\[/);
      assert.equal(storeSafeMessage(raw, code, false, pseudo), raw);
    }
    assert.equal(storeSafeMessage("Apple detail", "apple_error", true, pseudo), "Apple detail");
    assert.equal(storeSafeMessage("Buy a deck", null, true, (key) => key), "This isn't available on this account.");
  });

  it("keeps first-run privacy copy aligned with the source wording", () => {
    assert.equal(en["settings.onboarding.privacyUsageTitle"], NATIVE_COPY.privacyOnboarding);
    assert.equal(en["settings.onboarding.privacyUsageHint"], NATIVE_COPY.privacyOnboardingHint);
  });

  it("preserves the English move notifications for one and multiple Notes pages", () => {
    const tr = createTranslator({ locale: "en", catalog: en });
    assert.equal(tr("notes.drag.movedOne", { name: "Draft" }), "Moved “Draft”");
    assert.equal(tr("notes.drag.movedOneTop", { name: "Draft" }), "Moved “Draft” to the top level");
    assert.equal(tr("notes.drag.movedOneInside", { name: "Draft", parent: "Work" }), "Moved “Draft” inside “Work”");
    assert.equal(tr("notes.drag.movedMany", { count: 2, n: "2" }), "Moved 2 pages");
    assert.equal(tr("notes.drag.movedManyTop", { count: 2, n: "2" }), "Moved 2 pages to the top level");
    assert.equal(tr("notes.drag.movedManyInside", { count: 2, n: "2", parent: "Work" }), "Moved 2 pages inside “Work”");
    assert.equal(tr("notes.drag.manyIndicator", { count: 2, n: "2", name: "Draft" }), "Draft and 2 more");
  });

  it("includes the literal Notes editor translation keys used by the UI", () => {
    const missing: string[] = [];
    for (const file of collectFiles(join(ROOT, "web", "src", "editor"))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/["'](notes\.editor\.[A-Za-z0-9.]+)["']/g)) {
        if (!(match[1] in en)) missing.push(`${file}: ${match[1]}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  it("includes translation keys used by completed settings and folder sections", () => {
    const files = ["settings-privacy.tsx", "settings-desktop.tsx", "settings-shortcuts.tsx", "settings-agents.tsx", "settings-ai.tsx", "settings-appearance.tsx", "local-files.tsx", "note-graph.tsx", "note-share.tsx", "note-start.tsx", "place-picker.tsx"];
    const missing: string[] = [];
    for (const file of files) {
      const source = readFileSync(join(ROOT, "web", "src", "components", file), "utf8");
      for (const match of source.matchAll(/["']((?:settings|notes)\.[A-Za-z0-9.]+)["']/g)) {
        if (!(match[1] in en)) missing.push(`${file}: ${match[1]}`);
      }
    }
    for (const unit of ["b", "kb", "mb", "gb", "tb"]) {
      if (!(`notes.local.size.${unit}` in en)) missing.push(`notes.local.size.${unit}`);
    }
    for (const color of ["gray", "blue", "red", "yellow", "green", "pink", "purple", "orange"]) {
      for (const prefix of ["notes.tabs.color.", "notes.tabs.groupColor."]) {
        if (!(prefix + color in en)) missing.push(prefix + color);
      }
    }
    assert.deepEqual(missing, []);
  });

  it("includes keys for dynamically selected built-in labels", () => {
    const missing: string[] = [];
    const keys = (file: string, start: string, end: string, pattern: RegExp, prefix: string, suffixes = [""]) => {
      const source = readFileSync(join(ROOT, file), "utf8");
      const from = source.indexOf(start);
      assert.ok(from >= 0, `missing ${start} in ${file}`);
      const to = source.indexOf(end, from);
      assert.ok(to > from, `unterminated ${start} in ${file}`);
      const ids = [...source.slice(from, to).matchAll(pattern)].map((match) => match[1]);
      assert.ok(ids.length > 0, `no identifiers found for ${start} in ${file}`);
      for (const id of ids) for (const suffix of suffixes) {
        const key = `${prefix}${id}${suffix}`;
        if (!(key in en)) missing.push(key);
      }
    };
    keys("web/src/lib/deck-icons.ts", "export const DECK_ART", "];", /\bid:\s*["']([\w-]+)["']/g, "decks.icon.art.");
    keys("web/src/components/type-editor/acts.ts", "export const ACTS", "];", /\bid:\s*["']([\w-]+)["']/g, "editor.act.", [".title", ".sub"]);
    keys("web/src/editor/note-card.tsx", "const KINDS", "];", /\bid:\s*["']([\w-]+)["']/g, "notes.editor.card.kind.", ["", "Hint"]);
    keys("web/src/editor/note-kanban.tsx", "const TEMPLATES", "];", /\bid:\s*["']([\w-]+)["']/g, "notes.editor.kanban.tpl.", ["Name", "Hint"]);
    for (const [name, prefix] of [["COLORS", "color"], ["FONTS", "font"], ["SIZES", "size"]]) {
      keys("web/src/editor/note-style.ts", `export const ${name}`, "] as const", /\bid:\s*["']([\w-]+)["']/g, `notes.editor.format.${prefix}.`);
    }
    keys("web/src/editor/note-callout.tsx", "export const CALLOUTS", "] as const", /\bkind:\s*["']([\w-]+)["']/g, "notes.editor.callout.kind.");
    keys("web/src/lib/minimi-face.ts", "export const FACES", "] as const", /["']([\w-]+)["']/g, "agent.minimi.face.");
    keys("web/src/components/type-editor/starter.ts", "export const BUILTIN_TYPE_IDS", "]);", /["']([\w-]+)["']/g, "editor.builtinType.", [".name", ".description"]);
    keys("web/src/components/type-editor/starter.ts", "const GRADER_KINDS", "]);", /["']([\w-]+)["']/g, "editor.grader.", [".title", ".text"]);
    keys("web/src/components/item-memory.tsx", "const KNOWN_VERDICTS", "]);", /["']([\w-]+)["']/g, "editor.verdict.");
    keys("web/src/pages/browse.tsx", "const COLS =", "] as const", /\[\s*["']([\w-]+)["']/g, "editor.browse.sortBy.");
    keys("web/src/components/item-editor.tsx", "export const ORDERS", "] as const", /\[\s*["']([\w-]+)["']/g, "editor.order.");
    keys("web/src/lib/api.ts", "export const KANBAN_COLORS", "];", /["']([\w-]+)["']/g, "notes.editor.kanban.color.");
    assert.deepEqual(missing, []);
  });

  it("includes literal translation keys referenced in web source", () => {
    const missing: string[] = [];
    for (const file of collectFiles(join(ROOT, "web", "src"))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/\b(?:t|tr|translate)\(\s*["']([a-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)["']/g)) {
        if (!(match[1] in en)) missing.push(`${file}: ${match[1]}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  it("includes literal translation keys used by built-in card scripts and templates", () => {
    const missing: string[] = [];
    for (const file of collectFiles(join(ROOT, "types"), [], [".js", ".html"])) {
      const source = readFileSync(file, "utf8");
      const keys = /(?:data-i18n(?:-slots|-title|-aria-label|-placeholder|-alt|-msg)?\s*=\s*["']|\betude\.t\(\s*["'])(card\.[\w.]+)/g;
      for (const match of source.matchAll(keys)) {
        if (!(match[1] in en)) missing.push(`${file}: ${match[1]}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  it("en.json has matching context entries in en.context.json", () => {
    assert.ok(enKeys.length > 0, "en.json should not be empty");
    const missingCtx = enKeys.filter((k) => !(k in context));
    assert.deepEqual(missingCtx, [], `keys missing from en.context.json: ${missingCtx.join(", ")}`);
    const extraCtx = Object.keys(context).filter((k) => !(k in en));
    assert.deepEqual(extraCtx, [], `orphan keys in en.context.json: ${extraCtx.join(", ")}`);
    for (const key of enKeys) {
      const c = context[key];
      assert.ok(c.description && c.description.trim().length > 0, `context.${key} needs a non-empty description`);
      assert.ok(c.kind && c.kind.trim().length > 0, `context.${key} needs a kind`);
      if (c.maxChars !== undefined) {
        assert.ok(typeof c.maxChars === "number" && c.maxChars > 0, `context.${key}.maxChars must be positive`);
      }
      const vars = new Set(allTemplates(en[key]).flatMap(extractVariables));
      for (const v of vars) {
        assert.ok(c.vars && v in c.vars, `context.${key}.vars must document {${v}}`);
      }
    }
  });

  it("keeps protected product names in each matching plural form", () => {
    const source = { one: "One FSRS card", other: "{n} FSRS cards" };
    assert.doesNotThrow(() => validateProductNames(source, { one: "Um card FSRS", other: "{n} cards FSRS" }, ["FSRS"], "fixture"));
    assert.throws(() => validateProductNames(source, { one: "Um card FSRS", other: "{n} cards" }, ["FSRS"], "fixture"), /fixture.other must keep/);
    assert.doesNotThrow(() => validateProductNames("Marketplace item", "Item", ["Market"], "fixture"));
    assert.throws(() => validateProductNames("Open Market", "Abrir Marketplace", ["Market"], "fixture"), /must keep/);
    assert.doesNotThrow(() => validateProductNames("Open Market", "Marketで開く", ["Market"], "fixture"));
  });

  it("preserves plural variables while allowing categories to differ by language", () => {
    const source = { one: "{count} card", other: "{count} cards" };
    assert.doesNotThrow(() => validatePluralVariables(source, { one: "{count} card", other: "{count} cards" }, "fixture"));
    assert.throws(() => validatePluralVariables(source, { one: "um card", other: "{count} cards" }, "fixture"), /fixture.one missing variable/);
    assert.throws(() => validatePluralVariables(source, { one: "{count} card {extra}" }, "fixture"), /unexpected variable/);
    const literalOne = { one: "One card", other: "{count} cards" };
    assert.doesNotThrow(() => validatePluralVariables(literalOne, { one: "{count} card", other: "{count} cards" }, "fixture"));
    assert.doesNotThrow(() => validatePluralVariables(literalOne, { one: "Um card", other: "{count} cards" }, "fixture"));
    assert.throws(() => validatePluralVariables(literalOne, { one: "Um card", other: "Vários cards" }, "fixture"), /fixture missing variable/);
    assert.doesNotThrow(() => validatePluralVariables(source, { many: "{count} cards" }, "fixture"));
  });

  it("validates every translated locale file against en.json, placeholders, plurals and rules", () => {
    const localeFiles = readdirSync(LOCALES_DIR).filter(
      (f) => f.endsWith(".json") && f !== "en.json" && f !== "en.context.json" && !f.endsWith(".pending.json") && !f.endsWith(".review.json"),
    );

    for (const file of localeFiles) {
      const locale = file.replace(/\.json$/, "");
      const catalog = readJson<MessageCatalog>(join(LOCALES_DIR, file));
      const pendingPath = join(LOCALES_DIR, `${locale}.pending.json`);
      const pending = new Set<string>(existsSync(pendingPath) ? readJson<string[]>(pendingPath) : []);

      // 1. No missing keys (unless listed in <locale>.pending.json)
      const missing = enKeys.filter((k) => !(k in catalog) && !pending.has(k));
      assert.deepEqual(missing, [], `${file} is missing keys: ${missing.join(", ")}`);

      // 2. No extra keys not in en.json
      const extra = Object.keys(catalog).filter((k) => !(k in en));
      assert.deepEqual(extra, [], `${file} has unknown keys not in en.json: ${extra.join(", ")}`);

      const requiredCats = requiredPluralCategories(locale);
      const localeRules = rules.forbiddenByLocale[locale] ?? [];

      for (const [key, value] of Object.entries(catalog)) {
        const source = en[key];
        const sourceVars = new Set(allTemplates(source).flatMap(extractVariables));
        const sourceIsPlural = typeof source === "object";

        if (sourceIsPlural) {
          assert.equal(typeof value, "object", `${file}:${key} must be a plural object`);
          const forms = value as Record<string, string>;
          for (const cat of requiredCats) {
            assert.equal(typeof forms[cat], "string", `${file}:${key} missing required plural category "${cat}" for ${locale}`);
          }
          validatePluralVariables(source as Record<string, string>, forms, `${file}:${key}`);
        } else {
          assert.equal(typeof value, "string", `${file}:${key} must be a string`);
          const gotVars = extractVariables(value as string);
          assert.deepEqual(gotVars, [...sourceVars].sort(), `${file}:${key} variables mismatch`);
        }

        const srcTexts = allTemplates(source);
        const dstTexts = allTemplates(value);

        // Check each translated form; a protected name in one form does not cover another.
        validateProductNames(source, value, rules.keepExact, `${file}:${key}`);

        // Locale-specific forbidden translation checks
        for (const rule of localeRules) {
          const srcRe = new RegExp(rule.whenSourceContains);
          const forbidRe = new RegExp(rule.forbid, "i");
          if (srcTexts.some((s) => srcRe.test(s))) {
            for (const d of dstTexts) {
              assert.ok(!forbidRe.test(d), `${file}:${key} violates rule (${rule.reason}): "${d}"`);
            }
          }
        }
      }
    }
  });

  it("web/src uses locale-aware helpers instead of raw toLocale* calls", () => {
    const webSrc = join(ROOT, "web", "src");
    const offenders: string[] = [];
    const re = /\.(toLocaleString|toLocaleDateString|toLocaleTimeString)\s*\(/;
    for (const file of collectFiles(webSrc)) {
      const content = readFileSync(file, "utf8");
      if (re.test(content)) offenders.push(file.slice(ROOT.length + 1));
    }
    assert.deepEqual(offenders, [], `raw toLocale* calls found in web/src: ${offenders.join(", ")}`);
  });
});
