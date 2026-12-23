// The Etude seal: entries made by the Etude team (João and Victor) carry it on their tiles, cards and pages.
// The catalog is reviewed by the two of them before anything merges, so an author line can't claim it unseen.

import { useI18n } from "@/lib/i18n";

const TEAM = /^(joao|joão|zibhelina|victor ?bonato|victorbonato)\b/i;

export function isOfficial(author?: string, soldBy?: string) {
  return soldBy === "etude" || TEAM.test((author ?? "").trim());
}

/** A quiet round check in the text's own color. `size` is in px. */
export function OfficialSeal({ size = 14, className }: { size?: number; className?: string }) {
  const { t } = useI18n();
  return (
    <svg className={`mk-seal${className ? ` ${className}` : ""}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={t("market.official.ariaLabel")} data-official>
      <title>{t("market.official.title")}</title>
      <circle cx="12" cy="12" r="9.5" />
      <path d="m8.6 12.2 2.2 2.2 4.8-4.9" />
    </svg>
  );
}
