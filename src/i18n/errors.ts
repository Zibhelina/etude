// Maps known backend/engine/sync error codes to i18n keys, with safe fallback to the original message.

import type { TranslateFn } from "./core.ts";
import { SOURCE_LOCALE } from "./locales.ts";

export const ERROR_CODE_KEYS: Readonly<Record<string, string>> = {
  sync_required: "error.syncRequired",
  no_subscription: "error.noSubscription",
  already_subscribed: "error.alreadySubscribed",
  not_owned: "error.notOwned",
  unauthorized: "error.unauthorized",
  forbidden: "error.forbidden",
  not_found: "error.notFound",
  conflict: "error.conflict",
  rate_limited: "error.rateLimited",
  invalid_code: "error.invalidCode",
  network_error: "error.network",
};

export function translateError(t: TranslateFn, message: string, code?: string | null, locale?: string): string {
  if (locale === SOURCE_LOCALE) return message;
  if (code) {
    const key = ERROR_CODE_KEYS[code];
    if (key) {
      const translated = t(key);
      if (translated && translated !== key) return translated;
    }
  }
  return message;
}
