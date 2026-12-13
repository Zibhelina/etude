// Desktop main-process i18n: loads locale catalogs from i18n/locales and resolves against OS locale.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  APPROVED_LOCALES,
  PSEUDO_LOCALE,
  SOURCE_LOCALE,
  createTranslator,
  intlLocale,
  isLocalePreference,
  resolvePreference,
  type LocaleId,
  type LocalePreference,
  type MessageCatalog,
  type TranslateParams,
} from "../src/i18n/index.ts";

export interface DesktopI18n {
  pref(): LocalePreference;
  locale(): LocaleId;
  langAttr(): string;
  setPref(next: string): { pref: LocalePreference; locale: LocaleId };
  t(key: string, params?: TranslateParams): string;
}

function readCatalog(dir: string, locale: string): MessageCatalog {
  const path = join(dir, `${locale}.json`);
  if (!existsSync(path)) return {};
  try {
    const catalog = JSON.parse(readFileSync(path, "utf8"));
    return catalog && typeof catalog === "object" && !Array.isArray(catalog) ? catalog : {};
  } catch {
    return {};
  }
}

export function createDesktopI18n(opts: {
  root: string;
  systemLocales: () => readonly string[];
  allowPseudo: boolean;
  initialPref?: string;
}): DesktopI18n {
  const dir = join(opts.root, "i18n", "locales");
  const en = readCatalog(dir, SOURCE_LOCALE);
  const cache = new Map<string, MessageCatalog>([[SOURCE_LOCALE, en]]);

  let pref: LocalePreference = opts.initialPref && isLocalePreference(opts.initialPref, opts.allowPseudo)
    ? opts.initialPref
    : "auto";
  let active: LocaleId = resolvePreference(pref, opts.systemLocales(), APPROVED_LOCALES, opts.allowPseudo);

  const catalogFor = (locale: LocaleId): MessageCatalog => {
    if (locale === SOURCE_LOCALE || locale === PSEUDO_LOCALE) return en;
    let cat = cache.get(locale);
    if (!cat) {
      cat = readCatalog(dir, locale);
      cache.set(locale, cat);
    }
    return cat;
  };

  let translate = createTranslator({ locale: active, catalog: catalogFor(active), fallbackCatalog: en });

  const rebuild = () => {
    active = resolvePreference(pref, opts.systemLocales(), APPROVED_LOCALES, opts.allowPseudo);
    translate = createTranslator({ locale: active, catalog: catalogFor(active), fallbackCatalog: en });
  };

  return {
    pref: () => pref,
    locale: () => active,
    langAttr: () => intlLocale(active),
    setPref(next: string) {
      pref = isLocalePreference(next, opts.allowPseudo) ? next : "auto";
      rebuild();
      return { pref, locale: active };
    },
    t: (key: string, params?: TranslateParams) => translate(key, params),
  };
}
