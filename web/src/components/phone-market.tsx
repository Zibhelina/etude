// iOS 26 Apple App Store-inspired mobile Market & detail experience (phone-only, theme-driven).
// Keeps desktop Market 100% untouched while giving phones:
// - App Store Browse: large title, search, category pills, a peeking featured carousel and full-width rows
//   (48px icons, compact Get/Open)
// - App Store Detail: full-bleed hero artwork, floating Liquid Glass back/more chrome that folds into a
//   centered mini-icon + floating action button on scroll, 96px squircle header, scrollable hairline
//   metadata strip, snap-scrolling preview carousel, expandable description, ratings/votes, and full
//   App Store Information table + action links.
export type { PhoneMarketFilter, PhoneMarketTab, PhoneMarketItem, PhoneSoonItem, PhoneMarketAnyItem } from "./phone-market/model.ts";
export { PhoneMarketState, PhoneDetailSkeleton } from "./phone-market/states.tsx";
export { PhoneMarketBrowse } from "./phone-market/browse.tsx";
export type { DetailMetric, DetailInfoRow } from "./phone-market/detail-shell.tsx";
export { PhoneFreeEntryDetail } from "./phone-market/free-detail.tsx";
export { PhonePaidEntryDetail } from "./phone-market/paid-detail.tsx";
export { PhoneSoonEntryDetail } from "./phone-market/soon-detail.tsx";
import "./phone-market-rework.css";
