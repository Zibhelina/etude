import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buyerCountriesFor, countryList, countryName, DEFAULT_BUYER_COUNTRIES } from "../web/src/lib/market-region.ts";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("decks Etude sells go everywhere; creators' decks follow the server's countries, Canada and the US by default", () => {
  assert.equal(buyerCountriesFor({ soldBy: "etude", buyerCountries: null }, ["CA", "US"]), null);
  assert.equal(buyerCountriesFor({ buyerCountries: null }), null);
  assert.deepEqual(buyerCountriesFor({}, ["us", "ca", "gb"]), ["US", "CA", "GB"]);
  assert.deepEqual(buyerCountriesFor({}, null), DEFAULT_BUYER_COUNTRIES);
  assert.deepEqual(buyerCountriesFor({}, []), DEFAULT_BUYER_COUNTRIES);
});

test("countries read as part of a sentence", () => {
  assert.equal(countryName("ca"), "Canada");
  assert.equal(countryName("US"), "the United States");
  assert.equal(countryList(["CA", "US"]), "Canada and the United States");
  assert.equal(countryList(["CA", "US", "GB"]), "Canada, the United States, and the United Kingdom");
  assert.equal(countryList(["CA", "US"], "or"), "Canada or the United States");
  assert.equal(countryName("US", "pt-BR"), "Estados Unidos");
  assert.equal(countryList(["CA", "US"], "or", "pt-BR"), "Canadá ou Estados Unidos");
});

test("buying a creator's deck asks for the billing country before checkout, and somewhere else never opens it", () => {
  const src = read("web/src/components/market-paid.tsx");
  const en = JSON.parse(read("i18n/locales/en.json")) as Record<string, string>;
  assert.match(src, /if \(regions && !regionConfirmed\) return setAskingRegion\(true\);/);
  assert.ok(src.includes("<BuyerRegionDialog open={Boolean(askingRegion && regions)} name={entry.name} countries={regions} onClose={() => setAskingRegion(false)} onContinue={() => void buy(true)} />"));
  assert.match(src, /<SelectItem value="other">\{t\("market\.paid\.regionOther"\)\}<\/SelectItem>/);
  assert.equal(en["market.paid.regionOther"], "Somewhere else");
  assert.match(src, /disabled=\{!where \|\| outside\}/);
  assert.match(src, /t\("market\.paid\.regionOutside"/);
  assert.match(en["market.paid.regionOutside"] ?? "", /is refunded automatically and you don't get the deck/);
});
