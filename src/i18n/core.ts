// Lightweight message catalog formatter with Intl.PluralRules and `{name}` interpolation.

import { PSEUDO_LOCALE, SOURCE_LOCALE, intlLocale } from "./locales.ts";
import { pseudolocalize } from "./pseudo.ts";

export type PluralCategory = Intl.LDMLPluralRule;
export type PluralForms = Partial<Record<PluralCategory, string>>;
export type MessageValue = string | PluralForms;
export type MessageCatalog = Record<string, MessageValue>;
export type TranslateParams = Record<string, string | number | boolean | null | undefined>;
export type TranslateFn = (key: string, params?: TranslateParams) => string;

const pluralRulesCache = new Map<string, Intl.PluralRules>();

function pluralRulesFor(locale: string): Intl.PluralRules {
  const tag = intlLocale(locale);
  let rules = pluralRulesCache.get(tag);
  if (!rules) {
    rules = new Intl.PluralRules(tag);
    pluralRulesCache.set(tag, rules);
  }
  return rules;
}

export function requiredPluralCategories(locale: string): PluralCategory[] {
  return pluralRulesFor(locale).resolvedOptions().pluralCategories as PluralCategory[];
}

export function extractVariables(template: string): string[] {
  const vars = new Set<string>();
  const re = /\{([A-Za-z0-9_]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(template)) !== null) vars.add(m[1]);
  return [...vars].sort();
}

function resolvePluralCount(params?: TranslateParams): number {
  if (!params) return 0;
  if (typeof params.count === "number" && Number.isFinite(params.count)) return params.count;
  if (typeof params.n === "number" && Number.isFinite(params.n)) return params.n;
  for (const v of Object.values(params)) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return 0;
}

function selectPluralTemplate(forms: PluralForms, locale: string, params?: TranslateParams): string {
  const count = resolvePluralCount(params);
  if (count === 0 && typeof forms.zero === "string") return forms.zero;
  const cat = pluralRulesFor(locale).select(count);
  return forms[cat] ?? forms.other ?? Object.values(forms).find((v): v is string => typeof v === "string") ?? "";
}

function interpolate(template: string, params?: TranslateParams): string {
  if (!params) return template;
  return template.replace(/\{([A-Za-z0-9_]+)\}/g, (whole, name: string) => {
    if (!Object.hasOwn(params, name)) return whole;
    const value = params[name];
    return value == null ? "" : String(value);
  });
}

export function formatMessage(entry: MessageValue, locale: string, params?: TranslateParams): string {
  const raw = typeof entry === "string" ? entry : selectPluralTemplate(entry, locale, params);
  const template = locale === PSEUDO_LOCALE ? pseudolocalize(raw) : raw;
  return interpolate(template, params);
}

export interface TranslatorOptions {
  locale: string;
  catalog: MessageCatalog;
  fallbackCatalog?: MessageCatalog;
}

export function createTranslator(opts: TranslatorOptions): TranslateFn {
  const { locale, catalog, fallbackCatalog } = opts;
  return (key: string, params?: TranslateParams): string => {
    const local = Object.hasOwn(catalog, key) ? catalog[key] : undefined;
    const fallback = fallbackCatalog && Object.hasOwn(fallbackCatalog, key) ? fallbackCatalog[key] : undefined;
    const entry = locale === PSEUDO_LOCALE ? fallback ?? local : local ?? fallback;
    if (entry === undefined) return locale === PSEUDO_LOCALE ? pseudolocalize(key) : key;
    const isFallback = locale !== PSEUDO_LOCALE && local == null;
    return formatMessage(entry, isFallback ? SOURCE_LOCALE : locale, params);
  };
}

/** Extracts a subset of translated plain-string keys by prefix (e.g. for sandboxed card frames). */
export function pickCardStrings(
  locale: string,
  catalog: MessageCatalog,
  fallbackCatalog: MessageCatalog,
  prefix = "card.",
): Record<string, MessageValue> {
  const out: Record<string, MessageValue> = {};
  const keys = new Set([...Object.keys(fallbackCatalog), ...Object.keys(catalog)]);
  for (const key of keys) {
    if (!key.startsWith(prefix)) continue;
    const entry = locale === PSEUDO_LOCALE
      ? (fallbackCatalog[key] ?? catalog[key])
      : (catalog[key] ?? fallbackCatalog[key]);
    if (entry === undefined) continue;
    if (locale === PSEUDO_LOCALE) {
      if (typeof entry === "string") out[key] = pseudolocalize(entry);
      else {
        const mapped: PluralForms = {};
        for (const [k, v] of Object.entries(entry)) {
          if (typeof v === "string") mapped[k as PluralCategory] = pseudolocalize(v);
        }
        out[key] = mapped;
      }
    } else {
      out[key] = entry;
    }
  }
  return out;
}

/** Tell sandboxed cards which missing plural messages are in the source language. */
export function cardFallbackLocales(catalog: MessageCatalog, fallbackCatalog: MessageCatalog, prefix = "card."): Record<string, string> {
  const locales: Record<string, string> = {};
  for (const [key, entry] of Object.entries(fallbackCatalog)) {
    if (key.startsWith(prefix) && catalog[key] === undefined && typeof entry === "object") locales[key] = SOURCE_LOCALE;
  }
  return locales;
}
