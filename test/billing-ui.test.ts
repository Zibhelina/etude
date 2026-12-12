import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasWebPortal, storageNote, storeManageNote } from "../web/src/lib/billing-ui.ts";

const sync = readFileSync(new URL("../web/src/components/settings-sync.tsx", import.meta.url), "utf8");

test("Sync storage: no fake 0 KB when the server gave no number", () => {
  assert.equal(storageNote({ offline: null }, false), "shown while Sync is active");
  assert.equal(storageNote({ offline: "ECONNREFUSED" }, false), "the server can't be reached right now");
  assert.equal(storageNote({ offline: null }, true), "the server didn't say how much is used");
  assert.doesNotMatch(sync, /st\.vault\?\.usedBytes \?\? 0/);
  assert.match(sync, /used == null \?/);
  assert.match(sync, /data-storage="unknown"/);
});

test("Manage subscription: only a website (Polar) subscription has a portal", () => {
  assert.equal(hasWebPortal({ source: "polar", status: "active" }), true);
  assert.equal(hasWebPortal({ source: "manual", status: "active" }), false);
  assert.equal(hasWebPortal({ source: "apple", status: "active" }), false);
  assert.equal(hasWebPortal({ source: "google", status: "active" }), false);
  assert.equal(hasWebPortal({ source: "stripe", status: "active" }), false);
  assert.equal(hasWebPortal({ source: null, status: null }), false);
  // A server from before App Store support sends no source; everything there was Polar.
  assert.equal(hasWebPortal({ status: "active" }), true);
  assert.equal(hasWebPortal(null), false);
  assert.match(sync, /purchases && hasWebPortal\(b\)/);
  assert.equal(storeManageNote({ source: "manual" }), null);
  assert.match(storeManageNote({ source: "apple" }) ?? "", /Apple account/);
});

test("Checkout flow: opens tab synchronously via openOutsideAsync in Settings and keeps subscriptions out of onboarding", () => {
  const onboarding = readFileSync(new URL("../web/src/components/onboarding.tsx", import.meta.url), "utf8");
  const en = JSON.parse(readFileSync(new URL("../i18n/locales/en.json", import.meta.url), "utf8")) as Record<string, string>;
  assert.match(sync, /openOutsideAsync\(/);
  assert.match(sync, /data-checkout-link/);
  assert.match(sync, /canShowPurchases\(\)[\s\S]{0,200}sync\.setup\.leadWithPricing/);
  assert.match(en["sync.setup.leadWithPricing"] ?? "", /US\$5\/month or US\$40\/year/);
  assert.doesNotMatch(onboarding, /account\.checkout\(/);
  assert.doesNotMatch(onboarding, /AppStorePlans/);
});

test("Store plans: read the server's tier and credit-pack maps as it sends them", async () => {
  const { storePlan, storeCreditPacks } = await import("../web/src/lib/billing-ui.ts");
  const apple = { "study.etude.sync.monthly": "basic", "study.etude.sync.yearly": "basic", "study.etude.sync.plus.yearly": "plus", "study.etude.sync.max.monthly": "max" } as const;
  assert.deepEqual(storePlan(apple, "study.etude.sync.yearly"), { tier: "basic", interval: "yearly" });
  assert.deepEqual(storePlan(apple, "study.etude.sync.plus.yearly"), { tier: "plus", interval: "yearly" });
  assert.deepEqual(storePlan(apple, "study.etude.sync.max.monthly"), { tier: "max", interval: "monthly" });
  const google = { monthly: "basic", "plus-yearly": "plus", "max-monthly": "max" } as const;
  assert.deepEqual(storePlan(google, "etude_sync:plus-yearly"), { tier: "plus", interval: "yearly" });
  assert.deepEqual(storePlan(google, "etude_sync:monthly"), { tier: "basic", interval: "monthly" });
  assert.deepEqual(storePlan({ x: { tier: "max", interval: "yearly" } }, "x"), { tier: "max", interval: "yearly" });
  assert.deepEqual(storePlan(undefined, "study.etude.sync.plus.monthly"), { tier: "plus", interval: "monthly" });
  assert.deepEqual(storeCreditPacks({ pack_10k: "study.etude.credits.10k", pack_50k: "study.etude.credits.50k" }), [
    { productId: "study.etude.credits.10k", pack: "pack_10k" },
    { productId: "study.etude.credits.50k", pack: "pack_50k" },
  ]);
  assert.deepEqual(storeCreditPacks({ "etude_credits_10k": "pack_10k" }), [{ productId: "etude_credits_10k", pack: "pack_10k" }]);
});

test("App Store review invariants: no external AI purchase steering, iOS restore & credits, clean native surfaces", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const onboarding = read("web/src/components/onboarding.tsx");
  const agents = read("web/src/components/settings-agents.tsx");
  const chatgpt = read("web/src/components/settings-chatgpt.tsx");
  const account = read("web/src/components/settings-account.tsx");
  const plans = read("web/src/components/app-store-plans.tsx");
  const paid = read("web/src/components/market-paid.tsx");
  const storekit = read("web/src/lib/storekit.ts");
  const notes = read("web/src/pages/notes.tsx");
  const settings = read("web/src/pages/settings.tsx");
  const ai = read("web/src/components/settings-ai.tsx");
  const voice = read("web/src/components/voice-dictation-dialog.tsx");
  const app = read("web/src/App.tsx");
  const appearance = read("web/src/components/settings-appearance.tsx");
  const shortcuts = read("web/src/components/settings-shortcuts.tsx");

  // 1. No external AI purchase steering or coupon/perk Discord links on store apps
  assert.match(onboarding, /if \(purchases\) \{\s*return \(\s*<GuidedOpenRouter/);
  assert.match(onboarding, /\{purchases && \(\s*<Note>[\s\S]*openRouterCost[\s\S]*openAiCost/);
  assert.match(onboarding, /!result\?\.ok && purchases \? <Ghost href=/);
  assert.match(onboarding, /onNext=\{!syncOnly && canShowPurchases\(\) \? \(\) => go\("community"\) : undefined\}/);
  assert.match(onboarding, /step === "community" && canShowPurchases\(\) && <CommunityStep/);
  assert.match(agents, /\{canShowPurchases\(\) && \([\s\S]*settings\.agents\.providers\.getKey/);
  assert.match(chatgpt, /signedIn && status && canShowPurchases\(\) \?/);

  // 2. Paid deck discovery while signed out, restore counts decks, re-drain on sign-in, always-underlined legal links
  assert.match(storekit, /account\.serverInfo\(\)/);
  assert.match(storekit, /Array\.isArray\(info\?\.appleDecks\)/);
  assert.match(storekit, /if \(res\.deck\) restoredDecks\+\+;/);
  assert.match(storekit, /window\.addEventListener\("etude:account", drain\)/);
  assert.match(plans, /else if \(r\.restoredDecks > 0\)/);
  assert.doesNotMatch(plans, /hover:underline/);
  assert.match(paid, /window\.addEventListener\(ACCOUNT_EVENT, onChange\)/);
  assert.ok((paid.match(/data-restore-purchases/g) ?? []).length >= 3, "Restore Purchases in PaidDetail (with & without product) and LibraryView");

  // 3. Free accounts can buy AI credits in Account & Sync (without duplicating SyncSection for active subscribers),
  // Selling decks is hidden on native apps, and iOS account deletion always reminds about Apple subscriptions.
  assert.match(account, /!active && isNativeApp\(\) && storePacks\.length > 0 && \(\s*<AppStoreCreditPacks/);
  assert.match(account, /st\.offering\?\.market && !isNativeApp\(\) && <SellingLink \/>/);
  assert.match(account, /st\.billing\?\.source === "apple" \|\| \(isIOSApp\(\) && !st\.billing\?\.source\)/);

  // 4. No beta disclaimer in Notes
  assert.doesNotMatch(notes, /notes\.empty\.betaNote/);

  // 5. Desktop leaks hidden on native/phone + AI consent in settings-agents + visible theme export errors
  assert.match(app, /if \(phone && isEtudexPath\(path\)\) navigate\("\/ask", \{ replace: true \}\)/);
  assert.match(appearance, /!editing && !phone && <WorkspaceSidebarBlock \/>/);
  assert.doesNotMatch(appearance, /saveBlobFile[\s\S]{0,120}\.catch\(\(\) => \{\}\)/);
  assert.match(appearance, /saveBlobFile[\s\S]{0,160}toast\.error\(/);
  assert.match(shortcuts, /g\.id !== "anywhere"/);
  assert.match(settings, /canShowPurchases\(\) \|\| e\.label !== "Selling decks"/);
  assert.match(ai, /\(!isNativeApp\(\) \|\| p\.id !== "local"\)/);
  assert.match(agents, /!isNativeApp\(\) && <LocalProviderRow/);
  assert.match(agents, /consent\.confirm\(\["chatgpt"\]/);
  assert.match(agents, /consent\.confirm\(\[row\.host\]/);
  assert.match(voice, /const allowLocal = !isNativeApp\(\);/);
});

test("StoreKit / Play Billing transactions invalidate the account.status() cache and refresh Settings views", () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  const accountClient = read("web/src/lib/account.ts");
  const settings = read("web/src/pages/settings.tsx");

  assert.match(accountClient, /window\.addEventListener\("etude:storekit", invalidateAccountStatusCache\);/);
  assert.match(accountClient, /appleTransaction: \(jws: string\) => mutate<import\("\.\/storekit"\)\.AppleResult>\("POST", "\/api\/account\/billing\/apple\/transaction", \{ jws \}\)/);
  assert.match(accountClient, /googlePurchase: \(purchaseToken: string\) => mutate<import\("\.\/storekit"\)\.GoogleResult>\("POST", "\/api\/account\/billing\/google\/purchase", \{ purchaseToken \}\)/);
  assert.match(accountClient, /googleCredits: \(productId: string, purchaseToken: string\) => mutate<[\s\S]{0,160}>\("POST", "\/api\/account\/billing\/google\/credits", \{ productId, purchaseToken \}\)/);
  assert.match(sync, /window\.addEventListener\(ACCOUNT_EVENT, h\);\s*window\.addEventListener\(STOREKIT_EVENT, h\);/);
  assert.match(settings, /window\.addEventListener\(ACCOUNT_EVENT, onChange\);\s*window\.addEventListener\(STOREKIT_EVENT, onChange\);/);
});
