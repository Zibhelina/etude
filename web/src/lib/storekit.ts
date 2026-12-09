// Etude Sync bought inside the store apps: Apple In-App Purchase on iOS
// (ios/App/App/EtudeStorePlugin.swift, StoreKit 2) and Google Play Billing on Android
// (android/app/src/main/java/study/etude/app/EtudeStorePlugin.kt). Both plugins have the same shape;
// src/browser/native-shell.ts exposes the one for this platform as globalThis.__etudeStoreKit, so
// this module doesn't import Capacitor. On Android a plan id is "etude_sync:monthly" (product and
// base plan), a credit pack's is bare ("etude_credits_10k"), the purchase token stands in for the JWS,
// and "finish" means acknowledge (a subscription) or consume (a credit pack).
//
// Flow: load the products (localized prices from the App Store), buy with the appAccountToken the
// Sync server gives for the signed-in account, send the signed transaction to the server, and finish
// it only once the server gave a definite answer. Renewals and late approvals arrive through the
// `transaction` event and the unfinished list, and go the same way.
import { account, AccountApiError, type AiWallet, type CreditPackId, type Offering } from "./account";
import { fmtNumber, t } from "./i18n";
import { isAndroidApp, isIOSApp } from "./platform";
import { storeCreditPacks } from "./billing-ui";

export interface StoreProduct {
  id: string;
  displayName: string;
  description: string;
  /** Localized by the App Store, with currency ("$9.99", "R$ 54,90"). */
  displayPrice: string;
  period?: { unit: "day" | "week" | "month" | "year" | "unknown"; value: number };
  introOffer?: { displayPrice: string; periodValue: number; paymentMode: string };
}
export interface StoreTransaction {
  jws: string;
  verified: boolean;
  transactionId: string;
  originalTransactionId: string;
  productId: string;
  expires?: string;
  revoked?: string;
  /** Google Play: a one-time credit pack, consumed once the server took it. */
  consumable?: boolean;
}
type Unpaid = { status: "pending" | "cancelled" | "unknown" };
export type PurchaseOutcome = { status: "purchased"; sync: AppleResult["sync"] } | Unpaid;
export interface AppleResult {
  ok: boolean;
  result: string;
  /** Unset for a Google Play credit pack. */
  sync?: { active: boolean; reason: string; source: string | null };
  subscription?: { productId: string; status: string; expires: string | null; environment: string };
  /** Set instead of `subscription` for a deck (non-consumable). */
  deck?: { listing: string; slug: string; name: string };
  /** Set instead of `subscription` for a prepaid AI credit pack (consumable). */
  pack?: CreditPackId;
  credits?: number;
  wallet?: AiWallet;
}
export interface GoogleResult { ok: boolean; result: string; acknowledge: boolean; sync: AppleResult["sync"]; subscription: { productId: string; basePlanId: string; status: string; expires: string | null; test: boolean } }

interface StorePlugin {
  getProducts(o: { ids: string[] }): Promise<{ products: StoreProduct[] }>;
  purchase(o: { productId: string; appAccountToken: string }): Promise<{ status: string } & Partial<StoreTransaction>>;
  finish(o: { transactionId: string; consume?: boolean }): Promise<{ finished: boolean }>;
  unfinished(): Promise<{ transactions: StoreTransaction[] }>;
  currentEntitlements(): Promise<{ transactions: StoreTransaction[] }>;
  restore(): Promise<{ cancelled: boolean; transactions: StoreTransaction[] }>;
  manageSubscriptions(): Promise<void>;
  addListener(event: "transaction", fn: (t: StoreTransaction) => void): Promise<{ remove(): Promise<void> }> | { remove(): Promise<void> };
}

const plugin = (): StorePlugin | undefined => (globalThis as { __etudeStoreKit?: StorePlugin }).__etudeStoreKit;

/** The in-app purchase path: the iOS app (StoreKit) or the Android app (Play Billing) with its plugin loaded. */
export const storeKit = (): StorePlugin | undefined => (isIOSApp() || isAndroidApp() ? plugin() : undefined);
export const canBuyInApp = () => !!storeKit();

/** Whose store this app sells through, and the entitlement `source` that purchase gives. */
export const storeSource = (): "apple" | "google" | null => (!storeKit() ? null : isAndroidApp() ? "google" : "apple");
export const storeName = () => (storeSource() === "google" ? "Google Play" : t("sync.storekit.theAppStore"));

/** The plan ids this app can sell, from what the Sync server offers ([] when it takes none from this store). */
export function inAppProductIds(o: Offering | null | undefined): string[] {
  const src = storeSource();
  if (src === "apple") return o?.appleProducts ?? [];
  if (src === "google") {
    const g = o?.googleProducts;
    return g ? g.productIds.flatMap((p) => (g.basePlans.length ? g.basePlans.map((b) => `${p}:${b}`) : [])) : [];
  }
  return [];
}

/** Prepaid AI credit pack product ids offered by the server for this store ([] when none). */
export function inAppCreditPackIds(o: Offering | null | undefined): { productId: string; pack: CreditPackId }[] {
  const src = storeSource();
  const map = src === "apple" ? o?.appleCreditPacks : src === "google" ? o?.googleCreditPacks : undefined;
  return storeCreditPacks(map);
}

/** Fired after the server accepted an App Store transaction, so account views can refresh. */
export const STOREKIT_EVENT = "etude:storekit";

export async function loadProducts(ids: string[]): Promise<StoreProduct[]> {
  const p = storeKit();
  if (!p || !ids.length) return [];
  return (await p.getProducts({ ids })).products;
}

/** A definite answer from the Sync server (accepted, or refused for good): the transaction can be finished. */
const definite = (e: unknown) => e instanceof AccountApiError && [409, 422].includes(e.status);

/**
 * Google Play: the server checks the token with Google. Finish only when it says so: a pending
 * purchase can't be acknowledged yet, and one the server refused is left for Play to refund.
 */
async function submitGoogle(t: StoreTransaction): Promise<AppleResult> {
  const p = storeKit();
  if (t.consumable) {
    const c = await account.googleCredits(t.productId, t.jws);
    if (c.consume) await p?.finish({ transactionId: t.transactionId, consume: true }).catch(() => {});
    window.dispatchEvent(new Event(STOREKIT_EVENT));
    return { ok: c.ok, result: c.result, pack: c.pack, credits: c.credits, wallet: c.wallet };
  }
  const r = await account.googlePurchase(t.jws);
  if (r.acknowledge) await p?.finish({ transactionId: t.transactionId }).catch(() => {});
  window.dispatchEvent(new Event(STOREKIT_EVENT));
  return { ok: r.ok, result: r.result, sync: r.sync, subscription: { productId: r.subscription.productId, status: r.subscription.status, expires: r.subscription.expires, environment: r.subscription.test ? "Test" : "Production" } };
}

/** Sends one signed transaction to the Sync server, then finishes it in StoreKit. */
export async function submitTransaction(t: StoreTransaction): Promise<AppleResult> {
  if (storeSource() === "google") return submitGoogle(t);
  const p = storeKit();
  try {
    const r = await account.appleTransaction(t.jws);
    await p?.finish({ transactionId: t.transactionId }).catch(() => {});
    window.dispatchEvent(new Event(STOREKIT_EVENT));
    return r;
  } catch (e) {
    if (definite(e)) await p?.finish({ transactionId: t.transactionId }).catch(() => {});
    throw e;
  }
}

/**
 * Asks this app's store to buy `productId` for the signed-in Etude account (Google Play's
 * obfuscatedAccountId plays the part of Apple's appAccountToken); the transaction once it's paid.
 */
async function purchase(productId: string, only?: "apple"): Promise<{ status: "purchased"; t: StoreTransaction } | Unpaid> {
  const p = storeKit();
  const src = storeSource();
  if (!p || !src || (only && src !== only)) throw new Error(t(only ? "sync.storekit.appStoreUnavailable" : "sync.storekit.inAppUnavailable"));
  const appAccountToken = src === "google" ? (await account.googleInfo()).obfuscatedAccountId : (await account.appleInfo()).appAccountToken;
  const r = await p.purchase({ productId, appAccountToken });
  if (r.status !== "purchased" || !r.jws) return { status: (r.status as Unpaid["status"]) ?? "unknown" };
  return { status: "purchased", t: r as StoreTransaction };
}

/** Buys a plan for the signed-in Etude account. */
export async function buy(productId: string): Promise<PurchaseOutcome> {
  const r = await purchase(productId);
  if (r.status !== "purchased") return r;
  return { status: "purchased", sync: (await submitTransaction(r.t)).sync };
}

/** A deck Etude sells itself that this iPhone app can sell (an App Store non-consumable), with the App Store's product. */
export interface AppleDeck { listing: string; productId: string; product: StoreProduct | null }

/** The decks this iPhone app sells, with their App Store price ([] outside the iPhone app or when none are set up). */
export async function appleDecks(): Promise<AppleDeck[]> {
  if (storeSource() !== "apple") return [];
  const info = await account.serverInfo().catch(() => null);
  let decks: { listing: string; productId: string }[];
  if (Array.isArray(info?.appleDecks)) {
    decks = info.appleDecks;
  } else {
    // Fallback for older servers that only return decks on the authenticated `/v1/billing/apple` route.
    decks = (await account.appleInfo().catch(() => ({ decks: [] }))).decks ?? [];
  }
  if (!decks.length) return [];
  const products = await loadProducts(decks.map((d) => d.productId)).catch(() => [] as StoreProduct[]);
  return decks.map((d) => ({ listing: d.listing, productId: d.productId, product: products.find((p) => p.id === d.productId) ?? null }));
}

/** Buys a prepaid AI credit pack (consumable) through the App Store or Google Play. */
export async function buyCreditPack(productId: string): Promise<{ status: "purchased"; credits?: number; wallet?: AiWallet } | Unpaid> {
  const r = await purchase(productId);
  if (r.status !== "purchased") return r;
  const res = await submitTransaction(storeSource() === "google" ? { ...r.t, consumable: true } : r.t);
  return { status: "purchased", credits: res.credits, wallet: res.wallet };
}

/** Buys a deck through the App Store for the signed-in Etude account; the server puts it in the library. */
export async function buyDeck(productId: string): Promise<{ status: "purchased"; deck?: AppleResult["deck"] } | Unpaid> {
  const r = await purchase(productId, "apple");
  if (r.status !== "purchased") return r;
  return { status: "purchased", deck: (await submitTransaction(r.t)).deck };
}

/** Restore Purchases: the App Store's current subscriptions and decks for this Apple ID, sent to the Sync server. */
export async function restore(): Promise<{ cancelled: boolean; found: number; active: boolean; restoredDecks: number; errors: string[] }> {
  const p = storeKit();
  if (!p) throw new Error(t("sync.storekit.appStoreUnavailable"));
  const r = await p.restore();
  let active = false;
  let restoredDecks = 0;
  const errors: string[] = [];
  for (const tx of r.transactions) {
    try {
      const res = await submitTransaction(tx);
      if (res.sync?.active) active = true;
      if (res.deck) restoredDecks++;
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  return { cancelled: r.cancelled, found: r.transactions.length, active, restoredDecks, errors };
}

export const manageSubscriptions = () => storeKit()?.manageSubscriptions();

/** Play Billing's own errors when the device can't buy (no Play Store, not signed in, a build not installed from Play). */
export const unavailableHere = (e: unknown) => (e as { code?: string })?.code === "unavailable";

let started = false;
/** On launch and sign-in: send transactions StoreKit still holds unfinished, and every new one as it arrives. */
export function startStoreKit() {
  const p = storeKit();
  if (!p || started) return;
  started = true;
  const send = (t: StoreTransaction) => void submitTransaction(t).catch(() => {});
  const drain = () => void p.unfinished().then((r) => r.transactions.forEach(send)).catch(() => {});
  void Promise.resolve(p.addListener("transaction", send)).catch(() => {});
  drain();
  // Re-drain when ACCOUNT_EVENT fires so Ask-to-Buy / interrupted transactions settle immediately on sign-in.
  if (typeof window !== "undefined") window.addEventListener("etude:account", drain);
}

/** { unit: "year", value: 1 } → "year", { unit: "month", value: 3 } → "3 months". */
export function periodLabel(p?: StoreProduct["period"]): string {
  if (!p) return "";
  if (p.unit === "day" || p.unit === "week" || p.unit === "month" || p.unit === "year") {
    return t(`sync.storekit.period.${p.unit}`, { count: p.value, n: fmtNumber(p.value) });
  }
  return p.value === 1 ? p.unit : `${fmtNumber(p.value)} ${p.unit}`;
}
