// Client for /api/account/*: the Etude account, Sync plan, purchased decks and selling.
import type { MarketInstallReport } from "./api";
import { failureOf } from "./api/failure";
import { jsonFetch } from "./http";
import { desktopApp, isNativeApp } from "./platform";
import { fmtCurrency, fmtNumber, localizedStoreSafeMessage, t, translateApiError } from "./i18n";

/** Fired after sign-in changes so Sidebar and Settings → Sync can pick up the shared device. */
export const ACCOUNT_EVENT = "etude:account";

export class AccountApiError extends Error {
  status: number;
  /** The Sync server's error code when there is one (sync_required, apple_other_account…). */
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const { res, data } = await jsonFetch<T>(method, path, body);
  if (!res.ok) {
    const { message, code } = failureOf(data);
    throw new AccountApiError(translateApiError(localizedStoreSafeMessage(message ?? (res.statusText || t("sync.error.requestFailed")), code), code), res.status, code);
  }
  return data as T;
}

export type SyncTier = "basic" | "plus" | "max";
export type CreditPackId = "pack_10k" | "pack_50k";

export interface CatalogPlan {
  id: "free" | SyncTier;
  name: string;
  sync: boolean;
  quotaBytes: number;
  monthlyCredits: number;
  welcomeCredits: number;
  webPrice: { monthly: number; yearly: number };
  storePrice: { monthly: number; yearly: number };
  webAvailable?: { monthly: boolean; yearly: boolean };
}

export interface CatalogCreditPack {
  id: CreditPackId;
  name: string;
  credits: number;
  webPrice: number;
  storePrice: number;
  webAvailable?: boolean;
}

export interface PlanCatalog {
  currency: string;
  creditUnitUsd: number;
  plans: CatalogPlan[];
  creditPacks: CatalogCreditPack[];
}

export interface AiWallet {
  plan: "free" | SyncTier;
  monthlyTotal?: number;
  monthlyQuota?: number;
  monthlyUsed: number;
  monthlyRemaining: number;
  purchasedBalance: number;
  totalRemaining: number;
  periodStart?: string;
  periodEnd?: string;
  resetsAt?: string;
  warning80?: boolean;
  welcomeClaimed?: boolean;
  welcomeGranted?: boolean;
  welcomeCredits?: number;
}

export interface AiChatModel {
  id: string;
  name: string;
  vision?: boolean;
}

export const walletQuota = (w: AiWallet) => w.monthlyTotal ?? w.monthlyQuota ?? 0;
export const walletWarning80 = (w: AiWallet | null | undefined) => {
  if (!w) return false;
  if (typeof w.warning80 === "boolean") return w.warning80;
  const q = walletQuota(w);
  return q > 0 && w.monthlyUsed >= q * 0.8;
};
export const chatModelsOf = (list: (string | AiChatModel)[] | undefined): AiChatModel[] =>
  (list ?? []).flatMap((m) => (typeof m === "string" ? (m ? [{ id: m, name: m }] : []) : m?.id ? [{ id: m.id, name: m.name || m.id, vision: m.vision }] : []));

export interface AiStatus {
  enabled: boolean;
  creditUnitUsd: number;
  autoFeedbackPolicy: "wrong_or_partial";
  wallet: AiWallet;
  models: { decision: string; feedback: string; chat: (string | AiChatModel)[] };
}

export interface Offering {
  billing: boolean;
  market: boolean;
  quotaBytes: number;
  passkeys: { rpId: string };
  catalog?: PlanCatalog;
  ai?: { enabled: boolean; creditUnitUsd: number; autoFeedbackPolicy?: string; models?: { decision: string; feedback: string; chat: (string | AiChatModel)[] } };
  /** App Store product ids for Sync, when the server takes App Store purchases. */
  appleProducts?: string[];
  /** Product id → tier. The server sends the bare tier ("plus"); older builds read an object. */
  appleProductTiers?: Record<string, SyncTier | { tier: SyncTier; interval: "monthly" | "yearly" }>;
  /** Pack → product id, as the server sends it ({ pack_10k: "study.etude.credits.10k" }). */
  appleCreditPacks?: Record<string, string>;
  /** Public list of App Store non-consumable deck listings so signed-out iOS users can discover them. */
  appleDecks?: { listing: string; productId: string }[];
  /** Google Play subscription and base plans for Sync, when the server takes Google Play purchases. */
  googleProducts?: { productIds: string[]; basePlans: string[] };
  googleBasePlanTiers?: Record<string, SyncTier | { tier: SyncTier; interval: "monthly" | "yearly" }>;
  googleCreditPacks?: Record<string, string>;
  marketRules?: { minPrice: number; feeBps: number; currency: string; buyerCountries: string[]; immediateAccess?: { version: string; text: string } };
}
export type ServerInfo = Offering;

/**
 * The box a buyer ticks before the first download of a deck sold by Etude. In the EU and the UK it's what ends the
 * 14-day right to cancel once the deck is delivered. The server sends its own copy (marketRules.immediateAccess); this one is the fallback and
 * matches its version 2026-11-09.
 */
export const IMMEDIATE_ACCESS_TEXT = "I want the deck delivered right away. I understand that once it's delivered, I can no longer cancel this purchase where the law allows that (as in the EU and the UK).";
export interface Me {
  id: string;
  email: string;
  displayName: string;
  created: string;
  device?: Device;
  sync: { active: boolean; reason: string; plan?: "free" | SyncTier; quotaBytes?: number; monthlyCredits?: number };
  ai?: AiWallet;
  creator: { country: string; chargesEnabled: boolean; payoutsEnabled: boolean } | null;
  admin: boolean;
}
export interface Billing { active: boolean; reason: string; plan?: "free" | SyncTier; quotaBytes?: number; monthlyCredits?: number; source?: "polar" | "apple" | "google" | "manual" | null; status: string | null; expires: string | null; graceUntil: string | null; billing: boolean }
export interface Vault { plan?: "free" | SyncTier; quotaBytes: number; usedBytes: number; warning80?: boolean; events: number; blobs: number; hasKeys: boolean }
export interface AccountStatus { server: string; offering: Offering | null; offline: string | null; signedIn: boolean; email: string | null; me: Me | null; billing: Billing | null; vault: Vault | null; ai?: AiStatus | null }
export interface Device { id: string; name: string; via: string; created: string; lastSeen: string; current: boolean }
export interface Passkey { id: string; name: string; credentialId: string; deviceType: string; backedUp: boolean; created: string; lastUsed: string | null }
/** What the server counted in a paid deck. */
export interface PaidSummary { decks?: string[]; items?: number; cards?: number }
/** A sample card shown before buying. */
export interface PaidSample { type?: string; fields?: Record<string, unknown> }
export interface PaidEntry {
  id: string;
  kind: "deck";
  name: string;
  description: string;
  author: string;
  tags: string[];
  version: string;
  updated: string;
  bytes: number;
  cover?: string;
  summary: PaidSummary | null;
  price: number;
  currency: string;
  listing: string;
  preview: PaidSample[];
  /** "etude" for decks Etude sells itself through Polar (every country); absent for creators' decks on Stripe. */
  soldBy?: "etude";
  /** null = every country (decks sold by Etude); creators' decks follow the server's marketRules. */
  buyerCountries?: string[] | null;
  owned: boolean;
  /** Owned, sold by Etude and not downloaded yet: the first install asks for the immediate-delivery confirmation. */
  needsDeliveryConfirmation?: boolean;
  installed: "installed" | "update" | null;
}
/** A deck no longer on the account (refunded or disputed); its cards leave the collection until it's bought again. */
export interface RevokedItem { listing: string; slug: string; name: string; cover: string | null; reason: "refunded" | "disputed" | "revoked"; at: string | null }
export interface LibraryItem { listing: string; slug: string; name: string; cover: string | null; version: string | null; bytes: number | null; changelog: string; ownedSince: string; installed: "installed" | "update" | null; installedVersion: string | null; /** A deck sold by Etude not downloaded yet: confirm immediate delivery before the first install. */ needsDeliveryConfirmation?: boolean }
export interface Listing {
  id: string;
  slug: string;
  name: string;
  description: string;
  tags: string[];
  cover: string | null;
  price: number;
  currency: string;
  status: "draft" | "review" | "live" | "rejected" | "hidden";
  version: string | null;
  updated: string;
  reviewNotes?: string | null;
  /** When it first went on sale; from then on, page edits wait for review as `revision`. */
  liveAt?: string | null;
  versions?: { version: string; status: string; bytes: number; changelog: string; created: string; reviewNotes?: string; reviewed?: string | null }[];
  pending?: string[];
  /** Page changes waiting for review (`pending`), or the last ones turned down (`rejected`, with the reviewer's notes). */
  revision?: ListingRevision | null;
  creator?: string;
}
export interface ListingRevision {
  id: string;
  status: "pending" | "rejected";
  name: string;
  description: string;
  tags: string[];
  price: number;
  cover: string | null;
  changed: ("name" | "description" | "tags" | "preview" | "price" | "cover")[];
  reviewNotes: string;
  updated: string;
  reviewed: string | null;
}
/** `setupRequired`: the creator set up selling before Etude moved to direct charges and has to set up again (their
 *  old Stripe account can't take sales; `stripeAccount` is then null and the three flags false). */
export interface Creator { country: string; displayName: string; stripeAccount: string | null; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean; setupRequired?: boolean }
export interface Sales { sales: { order: string; listing: string; amount: number; fee: number; earnings: number; currency: string; country: string; status: string; at: string }[]; totals: { count: number; gross: number; earnings: number } }

type SignedIn = { reauth: boolean; email: string };
export type SecondStepInput = { code?: string; recoveryCode?: string };
/** Two-step sign-in on the account: an authenticator app, and one-time recovery codes. */
export interface TwoFactor { enabled: boolean; since: string | null; authenticator: boolean; authenticatorAdded: string | null; recoveryCodesLeft: number; passkeys: number }

let statusInflight: Promise<AccountStatus> | null = null;
let statusCache: { at: number; value: AccountStatus } | null = null;

export function invalidateAccountStatusCache() {
  statusCache = null;
  statusInflight = null;
}

export function peekAccountStatus(): AccountStatus | null {
  return statusCache?.value ?? null;
}

if (typeof window !== "undefined") {
  window.addEventListener("etude:account", invalidateAccountStatusCache);
  window.addEventListener("etude:storekit", invalidateAccountStatusCache);
}

function mutate<T>(method: string, path: string, body?: unknown): Promise<T> {
  return call<T>(method, path, body).then((r) => {
    invalidateAccountStatusCache();
    return r;
  });
}

export const account = {
  status: (opts?: { fresh?: boolean }) => {
    if (!opts?.fresh && statusCache && Date.now() - statusCache.at < 3000) return Promise.resolve(statusCache.value);
    if (!opts?.fresh && statusInflight) return statusInflight;
    const p = call<AccountStatus>("GET", "/api/account")
      .then((value) => {
        if (statusInflight === p) statusCache = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        if (statusInflight === p) statusInflight = null;
      });
    statusInflight = p;
    return p;
  },
  /** Public server capabilities (`GET /v1/server`), backed by the cached `/api/account` status. */
  serverInfo: () => account.status().then((st) => st.offering),
  /** The name shown beside your Market comments. */
  setName: (displayName: string) => mutate<Me>("PATCH", "/api/account/me", { displayName }),
  setServer: (server: string) => mutate<{ server: string }>("PUT", "/api/account/server", { server }),
  signin: (email: string) => mutate<{ ok: boolean; email: string }>("POST", "/api/account/signin", { email }),
  /** `email` is the address the code was sent to (the server falls back to the last sign-in it started). */
  verify: (code: string, email?: string) => mutate<SignedIn & { secondStep?: { methods: string[] } }>("POST", "/api/account/verify", { code, email }),
  /** The second step of an email sign-in with two-step sign-in on: the authenticator code, or a recovery code. */
  secondStep: (input: SecondStepInput) => mutate<SignedIn>("POST", "/api/account/second-factor", input),
  twoFactor: () => call<TwoFactor>("GET", "/api/account/two-factor"),
  authenticatorStart: () => call<{ secret: string; uri: string; qrSvg: string; expiresIn: number }>("POST", "/api/account/authenticator"),
  authenticatorConfirm: (code: string) => mutate<TwoFactor>("POST", "/api/account/authenticator/confirm", { code }),
  /** On returns 10 recovery codes, shown once; off removes the authenticator and the codes. */
  setTwoFactor: (enabled: boolean) => mutate<TwoFactor & { recoveryCodes: string[] | null }>("PUT", "/api/account/two-factor", { enabled }),
  newRecoveryCodes: () => call<TwoFactor & { recoveryCodes: string[] }>("POST", "/api/account/recovery-codes"),
  signout: () => mutate<{ signedIn: false }>("POST", "/api/account/signout"),
  devices: () => call<{ devices: Device[] }>("GET", "/api/account/devices"),
  renameDevice: (id: string, name: string) => call<Device>("PATCH", `/api/account/devices/${encodeURIComponent(id)}`, { name }),
  revokeDevice: (id: string) => call<{ ok: boolean }>("DELETE", `/api/account/devices/${encodeURIComponent(id)}`),
  passkeys: () => call<{ passkeys: Passkey[] }>("GET", "/api/account/passkeys"),
  removePasskey: (id: string) => call<{ ok: boolean }>("DELETE", `/api/account/passkeys/${encodeURIComponent(id)}`),
  passkeyRegisterOptions: () => call<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>("POST", "/api/account/passkeys/register/options"),
  passkeyRegisterVerify: (b: { challengeId: string; response: unknown; name?: string }) => call<{ id: string }>("POST", "/api/account/passkeys/register/verify", b),
  passkeyLoginOptions: () => call<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>("POST", "/api/account/passkeys/login/options"),
  passkeyLoginVerify: (b: { challengeId: string; response: unknown }) => call<{ reauth: boolean; email: string }>("POST", "/api/account/passkeys/login/verify", b),
  emailPending: () => call<{ pending: { email: string; created: string; expires: string } | null }>("GET", "/api/account/email"),
  emailStart: (email: string) => call<{ ok: boolean }>("POST", "/api/account/email/start", { email }),
  emailVerify: (code: string) => call<{ ok: boolean; email: string }>("POST", "/api/account/email/verify", { code }),
  emailCancel: () => call<{ ok: boolean }>("DELETE", "/api/account/email"),
  exportData: () => call<unknown>("GET", "/api/account/export"),
  deleteAccount: (confirm: string) => call<{ ok: boolean }>("POST", "/api/account/delete", { confirm }),
  checkout: (plan: "monthly" | "yearly" = "yearly", tier: SyncTier = "basic") => call<{ url: string; id?: string; plan?: string; tier?: SyncTier }>("POST", "/api/account/billing/checkout", { plan, tier }),
  creditsCheckout: (pack: CreditPackId) => call<{ url: string; id?: string; pack: CreditPackId; credits: number }>("POST", "/api/account/billing/credits/checkout", { pack }),
  portal: () => call<{ url: string }>("POST", "/api/account/billing/portal"),
  aiStatus: () => call<AiStatus>("GET", "/api/account/ai/status"),
  aiHistory: (opts?: { limit?: number; before?: string }) => {
    const q = new URLSearchParams();
    if (opts?.limit) q.set("limit", String(opts.limit));
    if (opts?.before) q.set("before", opts.before);
    const qs = q.toString();
    return call<{ entries: { id: string; kind: string; purpose: string | null; model: string | null; credits: number; costUsd: number; created: string }[] }>("GET", `/api/account/ai/history${qs ? `?${qs}` : ""}`);
  },
  /** iOS app: the App Store products and the appAccountToken to buy them with. */
  appleInfo: () => call<{ productIds: string[]; productTiers?: Record<string, { tier: SyncTier; interval: "monthly" | "yearly" }>; creditPacks?: Record<string, CreditPackId>; appAccountToken: string; decks?: { listing: string; slug: string; name: string; productId: string }[] }>("GET", "/api/account/billing/apple"),
  /** iOS app: hands a signed App Store transaction (JWS) to the Sync server. */
  appleTransaction: (jws: string) => mutate<import("./storekit").AppleResult>("POST", "/api/account/billing/apple/transaction", { jws }),
  /** Android app: the Play subscription, base plans and the obfuscatedAccountId to buy with. */
  googleInfo: () => call<{ productIds: string[]; basePlans: string[]; basePlanTiers?: Record<string, { tier: SyncTier; interval: "monthly" | "yearly" }>; creditPacks?: Record<string, CreditPackId>; obfuscatedAccountId: string }>("GET", "/api/account/billing/google"),
  /** Android app: hands a Play purchase token to the Sync server, which checks it with Google. */
  googlePurchase: (purchaseToken: string) => mutate<import("./storekit").GoogleResult>("POST", "/api/account/billing/google/purchase", { purchaseToken }),
  /** Android app: hands a consumable credit pack purchase token to the Sync server. */
  googleCredits: (productId: string, purchaseToken: string) => mutate<{ ok: boolean; result: string; consume: boolean; pack: CreditPackId; credits: number; wallet?: AiWallet }>("POST", "/api/account/billing/google/credits", { productId, purchaseToken }),
  market: () => call<{ entries: PaidEntry[]; server: string }>("GET", "/api/account/market"),
  buy: (listing: string) => call<{ url: string; price: number; fee: number }>("POST", "/api/account/market/checkout", { listing }),
  library: () => call<{ library: LibraryItem[]; revoked?: RevokedItem[]; changes?: { removed: string[]; unlocked: string[] } }>("GET", "/api/account/library"),
  install: (listing: string, immediateAccess = false) => call<{ result: string; ids: string[]; report: MarketInstallReport }>("POST", "/api/account/library/install", { listing, ...(immediateAccess ? { immediateAccess: true } : {}) }),
  creator: () => call<{ creator: Creator | null }>("GET", "/api/account/creator"),
  becomeCreator: (country: string, displayName?: string) => call<Creator>("POST", "/api/account/creator", { country, displayName }),
  onboarding: () => call<{ url: string }>("POST", "/api/account/creator/onboarding"),
  dashboard: () => call<{ url: string }>("POST", "/api/account/creator/dashboard"),
  sales: () => call<Sales>("GET", "/api/account/creator/sales"),
  listings: () => call<{ listings: Listing[] }>("GET", "/api/account/listings"),
  createListing: (b: { deck: string; name?: string; description?: string; price: number; tags?: string[]; cover?: { type: string; data: string } }) => call<Listing>("POST", "/api/account/listings", b),
  updateListing: (id: string, b: { price?: number; tags?: string[]; name?: string; description?: string }) => call<Listing>("PATCH", `/api/account/listings/${encodeURIComponent(id)}`, b),
  setCover: (id: string, cover: { type: string; data: string }) => call<{ cover: string; status: string; revision: string | null }>("PUT", `/api/account/listings/${encodeURIComponent(id)}/cover`, cover),
  withdrawChanges: (id: string) => call<Listing>("DELETE", `/api/account/listings/${encodeURIComponent(id)}/revision`),
  newVersion: (id: string, b: { deck: string; changelog?: string }) => call<Listing>("POST", `/api/account/listings/${encodeURIComponent(id)}/versions`, b),
  submit: (id: string) => call<Listing>("POST", `/api/account/listings/${encodeURIComponent(id)}/submit`),
  hide: (id: string) => call<Listing>("POST", `/api/account/listings/${encodeURIComponent(id)}/hide`),
  review: () => call<{ queue: Listing[] }>("GET", "/api/account/review"),
  approve: (id: string, notes?: string) => call<Listing>("POST", `/api/account/review/${encodeURIComponent(id)}/approve`, { notes }),
  reject: (id: string, notes: string) => call<Listing>("POST", `/api/account/review/${encodeURIComponent(id)}/reject`, { notes }),
};

export const money = (cents: number, currency = "usd") => fmtCurrency(cents / 100, currency);
export const bytes = (b: number) =>
  b < 1024 ** 2
    ? t("sync.size.kb", { value: fmtNumber(Math.max(0, Math.round(b / 1024))) })
    : b < 1024 ** 3
      ? t("sync.size.mb", { value: fmtNumber(b / 1024 ** 2, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })
      : t("sync.size.gb", { value: fmtNumber(b / 1024 ** 3, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) });

/** Opens a page outside Etude (checkout, billing, Stripe onboarding) in the browser. */
export function openOutside(url: string) {
  return Boolean(window.open(url, "_blank", "noopener,noreferrer"));
}

/**
 * Opens an external URL fetched asynchronously (checkout, billing portal, Stripe onboarding).
 * In a web browser, calling `window.open` after an `await` loses user activation and gets blocked by popup
 * blockers (Safari, Firefox, Chrome). Opening a blank tab synchronously during the click keeps activation alive,
 * then navigates it once the URL arrives; desktop (Electron) and phone apps hand URLs to the system browser directly.
 */
export async function openOutsideAsync(getUrl: () => Promise<string>): Promise<{ url: string; opened: boolean }> {
  const popup = !isNativeApp() && !desktopApp() ? window.open("", "_blank") : null;
  if (popup) popup.opener = null;
  try {
    const url = await getUrl();
    if (popup && !popup.closed) {
      popup.location.replace(url);
      return { url, opened: true };
    }
    const opened = Boolean(openOutside(url) || isNativeApp() || desktopApp());
    return { url, opened };
  } catch (e) {
    if (popup && !popup.closed) popup.close();
    throw e;
  }
}

/**
 * Opens a mailto: link in the email app. The phone apps (Capacitor) and the desktop app (its window-open handler) hand
 * a new window's address to the system; a browser opens the email app from the page itself, with no empty tab.
 */
export function openMail(url: string) {
  if (isNativeApp() || desktopApp()) openOutside(url);
  else window.location.href = url;
}

// ── WebAuthn: the options JSON from the server ↔ the browser's binary API ──
const b64uToBuf = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out.buffer;
};
const bufToB64u = (buf: ArrayBuffer | null | undefined) => {
  if (!buf) return undefined;
  let s = "";
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** WebAuthn only works when this page's host is the server's passkey RP id or under it. */
export function passkeysHere(rpId: string | undefined): boolean {
  if (!rpId || typeof PublicKeyCredential === "undefined" || !window.isSecureContext) return false;
  const h = location.hostname;
  return h === rpId || h.endsWith("." + rpId);
}

export async function createPasskey(options: PublicKeyCredentialCreationOptionsJSON) {
  const publicKey = {
    ...options,
    challenge: b64uToBuf(options.challenge),
    user: { ...options.user, id: b64uToBuf(options.user.id) },
    excludeCredentials: (options.excludeCredentials ?? []).map((c) => ({ ...c, id: b64uToBuf(c.id) }) as PublicKeyCredentialDescriptor),
  } as PublicKeyCredentialCreationOptions;
  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error(t("sync.account.passkeys.noneCreated"));
  const r = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id,
    rawId: bufToB64u(cred.rawId),
    type: cred.type,
    clientExtensionResults: {},
    response: { clientDataJSON: bufToB64u(r.clientDataJSON), attestationObject: bufToB64u(r.attestationObject), transports: r.getTransports?.() ?? [] },
  };
}

export async function getPasskey(options: PublicKeyCredentialRequestOptionsJSON) {
  const publicKey = {
    ...options,
    challenge: b64uToBuf(options.challenge),
    allowCredentials: (options.allowCredentials ?? []).map((c) => ({ ...c, id: b64uToBuf(c.id) }) as PublicKeyCredentialDescriptor),
  } as PublicKeyCredentialRequestOptions;
  const cred = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null;
  if (!cred) throw new Error(t("sync.account.passkeys.noneChosen"));
  const r = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id,
    rawId: bufToB64u(cred.rawId),
    type: cred.type,
    clientExtensionResults: {},
    response: { clientDataJSON: bufToB64u(r.clientDataJSON), authenticatorData: bufToB64u(r.authenticatorData), signature: bufToB64u(r.signature), userHandle: bufToB64u(r.userHandle) },
  };
}
