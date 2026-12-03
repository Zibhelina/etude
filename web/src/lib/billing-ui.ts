// Small rules for Settings → Sync, kept free of imports so the tests can load them.

/** Settings → Sync storage when the server gave no number (it only answers while Sync is active). */
export function storageNote(st: { offline: string | null }, active: boolean): string {
  if (st.offline) return "the server can't be reached right now";
  return active ? "the server didn't say how much is used" : "shown while Sync is active";
}

/**
 * Whether "Manage subscription" (the Polar portal) applies. Only a website subscription has a
 * portal. A Sync granted by hand ("manual"), or bought in a store app, has nothing to manage there.
 * Servers before the App Store support didn't send `source`; everything there was Polar.
 */
export function hasWebPortal(b: { source?: string | null; status: string | null } | null | undefined): boolean {
  if (!b?.status) return false;
  return b.source === "polar" || b.source === undefined;
}

/** On desktop and the web: where to manage a Sync bought in a store app (there's no portal for it). */
export function storeManageNote(b: { source?: string | null } | null | undefined): string | null {
  if (b?.source === "apple") return "Bought in the iPhone or iPad app. Manage it in your Apple account's subscriptions.";
  if (b?.source === "google") return "Bought in the Android app. Manage it in the Play Store's subscriptions.";
  return null;
}

type Tier = "basic" | "plus" | "max";

/**
 * Which tier and billing period a store product sells. `map` is the server's appleProductTiers or
 * googleBasePlanTiers: it sends the bare tier ("plus"); an object with the period is read too. A Google
 * id is "etude_sync:plus-monthly", keyed by its base plan. Without an entry, the id itself tells.
 */
export function storePlan(map: Record<string, Tier | { tier: Tier; interval: "monthly" | "yearly" }> | undefined, id: string): { tier: Tier; interval: "monthly" | "yearly" } {
  const basePlan = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
  const known = map?.[id] ?? map?.[basePlan];
  const interval = /year/.test(basePlan) ? "yearly" : "monthly";
  if (typeof known === "string") return { tier: known, interval };
  if (known) return known;
  return { tier: /max/.test(basePlan) ? "max" : /plus/.test(basePlan) ? "plus" : "basic", interval };
}

/** The credit packs a store sells. The server keys the map by pack ({ pack_10k: productId }); the other way round is read too. */
export function storeCreditPacks(map: Record<string, string> | undefined): { productId: string; pack: "pack_10k" | "pack_50k" }[] {
  if (!map) return [];
  return Object.entries(map).map(([k, v]) => (k.startsWith("pack_") ? { productId: v, pack: k as "pack_10k" } : { productId: k, pack: v as "pack_10k" }));
}
