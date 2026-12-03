// Where creators' decks can be sold. Stripe Checkout can't limit the billing country, so the server refunds a payment
// from anywhere else on its own; the app asks before opening checkout so nobody pays just to be refunded.

/** What the server sells creators' decks to when it doesn't say (its default for MARKET_BUYER_COUNTRIES). */
export const DEFAULT_BUYER_COUNTRIES = ["CA", "US"];

const WITH_THE = new Set(["US", "GB", "NL", "AE", "CZ", "PH", "DO", "BS", "GM"]);

function displayLocale(locale: string): string {
  return locale === "en-XA" ? "en" : locale;
}

/** "Canada", "the United States": a country's localized name, as it reads inside a sentence. */
export function countryName(code: string, locale = "en"): string {
  const c = code.toUpperCase();
  const tag = displayLocale(locale);
  let name = c;
  try { name = new Intl.DisplayNames([tag], { type: "region" }).of(c) ?? c; } catch {}
  return tag.toLowerCase().startsWith("en") && WITH_THE.has(c) ? `the ${name}` : name;
}

/** "Canada and the United States", or with `or` "Canada or the United States" (one address is in one country). */
export function countryList(codes: string[], join: "and" | "or" = "and", locale = "en"): string {
  const tag = displayLocale(locale);
  const names = codes.map((c) => countryName(c, tag));
  try { return new Intl.ListFormat(tag, { style: "long", type: join === "or" ? "disjunction" : "conjunction" }).format(names); } catch { return names.join(", "); }
}

/** The countries a paid deck is sold to, or null when it's sold everywhere (decks Etude sells itself). */
export function buyerCountriesFor(entry: { soldBy?: "etude"; buyerCountries?: string[] | null }, serverRule?: string[] | null): string[] | null {
  if (entry.soldBy === "etude" || entry.buyerCountries === null) return null;
  const list = entry.buyerCountries?.length ? entry.buyerCountries : serverRule?.length ? serverRule : DEFAULT_BUYER_COUNTRIES;
  return list.map((c) => c.toUpperCase());
}
