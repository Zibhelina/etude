// Market list order, shared by the web app and `etude market list`. No Node imports: the web bundle uses it too.

export const MARKET_SORTS = ["popular", "liked", "new", "name"] as const;
export type MarketSort = (typeof MARKET_SORTS)[number];
export const DEFAULT_MARKET_SORT: MarketSort = "popular";

export const isMarketSort = (s: unknown): s is MarketSort => MARKET_SORTS.includes(s as MarketSort);

export interface MarketSortView {
  name: string;
  updated?: string;
  downloads?: number;
  likes?: number;
}

/**
 * popular: most downloads, then most likes. liked: most likes, then most downloads. new: latest `updated` first.
 * name: A to Z. The sort is stable, so ties keep the order the list came in (the curated one, in the app).
 */
export function sortMarket<T>(list: readonly T[], by: MarketSort, view: (x: T) => MarketSortView): T[] {
  const rows = list.map((x) => ({ x, v: view(x) }));
  const n = (v?: number) => v ?? 0;
  const cmp: Record<MarketSort, (a: MarketSortView, b: MarketSortView) => number> = {
    popular: (a, b) => n(b.downloads) - n(a.downloads) || n(b.likes) - n(a.likes),
    liked: (a, b) => n(b.likes) - n(a.likes) || n(b.downloads) - n(a.downloads),
    new: (a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""),
    name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }),
  };
  return rows.sort((a, b) => cmp[by](a.v, b.v)).map((r) => r.x);
}
