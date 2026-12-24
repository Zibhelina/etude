import type { MarketKind, MarketListing, MarketFile, PublishInput, PublishResult, MarketInstallResult } from "./types/market";
import { call, qs, invalidateApiCache } from "./client";
import { apiToken } from "../transport";

/** The catalog index the Market last read (its `generated` time), for the cover URLs. */
let marketRev = "";

export const marketApi = {
  market: (refresh = false) => call<MarketListing>("GET", `/api/market${refresh ? "?refresh=1" : ""}`).then((d) => ((marketRev = d.generated || marketRev), d)),
  marketEntry: (kind: MarketKind, id: string) => call<MarketFile>("GET", `/api/market/entry/${kind}/${encodeURIComponent(id)}`),
  marketInstall: (id: string, kind: MarketKind, opts: { use?: boolean; dryRun?: boolean } = {}) =>
    call<MarketInstallResult>("POST", "/api/market/install", { id, kind, ...opts }).then((r) => {
      if (!opts.dryRun && kind === "theme") invalidateApiCache("themes", "settings");
      if (!opts.dryRun && kind === "plugin") invalidateApiCache("plugins");
      return r;
    }),
  /** An <img> can't send the bearer token, so it rides in the query. */
  /** `v` is when the catalog's index was built, so a new cover shows at once instead of a cached old one. */
  marketCoverUrl: (kind: MarketKind, id: string) => `/api/market/cover/${kind}/${encodeURIComponent(id)}${qs({ v: marketRev || undefined, token: apiToken() || undefined })}`,
  /** Coming soon pictures: "cover" or a preview's position. */
  comingSoonUrl: (id: string, slot: "cover" | number) => `/api/market/coming-soon/${encodeURIComponent(id)}/${slot}${apiToken() ? `?token=${encodeURIComponent(apiToken()!)}` : ""}`,
  /** A paid deck's gallery: the catalog paths, and a URL for each by position. */
  paidMedia: (slug: string) => call<{ media: string[] }>("GET", `/api/market/paid-media/${encodeURIComponent(slug)}`),
  paidMediaUrl: (slug: string, i: number) => `/api/market/paid-media/${encodeURIComponent(slug)}/${i}${apiToken() ? `?token=${encodeURIComponent(apiToken()!)}` : ""}`,
  marketForget: (id: string) => call<{ forgot: boolean }>("POST", "/api/market/forget", { id }),
  /** Authors whose entries you hid: kept in your settings and synced. */
  hiddenAuthors: () => call<{ hiddenAuthors: { author: string; since: string }[] }>("GET", "/api/market/hidden-authors"),
  hideAuthor: (author: string) => call<{ author: string; hidden: boolean; hiddenAuthors: string[] }>("POST", "/api/market/hide-author", { author }),
  showAuthor: (author: string) => call<{ author: string; hidden: boolean; hiddenAuthors: string[] }>("POST", "/api/market/show-author", { author }),
  publishStatus: () => call<{ ok: boolean; login?: string; reason?: string; repo: string }>("GET", "/api/market/publish/status"),
  publish: (input: PublishInput & { dryRun?: boolean; full?: boolean }) => call<PublishResult>("POST", "/api/market/publish", input),
};
