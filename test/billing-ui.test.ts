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
