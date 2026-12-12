---
title: Etude Market & Publishing
description: Browse, preview, install, and publish decks, interactive courses, custom card types, plugins, and themes in the Etude Market, sell paid decks via Stripe direct charges, or host your own private catalog.
section: Sync & Sharing
order: 14
schema: article
last-updated: 2026-12-12
---

Etude Market is the built-in catalog for discovering and installing community **decks**, **courses**, **card types**, **plugins**, and **themes**. The free catalog is a public GitHub repository ([Zibhelina/etude-market](https://github.com/Zibhelina/etude-market)) requiring no account to browse or install; signed-in accounts can also like, comment, purchase paid decks, and sell their own decks.

## The five catalog kinds

Every Market entry has a `kind` corresponding to its folder in the catalog repository (`entries/<kind>s/<id>.json`, up to 32 MiB per file):

| Kind | Catalog path | What installing does |
| --- | --- | --- |
| `deck` | `entries/decks/<id>.json` | Imports a `pack/1` deck with its presets, tag instructions, custom schedulers, and any custom card types (plus assets). Re-installing updates content in place while preserving your review history. |
| `course` | `entries/courses/<id>.json` | Installs a self-contained interactive HTML/CSS/JS course (verified by SHA-256 hash) into your collection with local progress persistence. |
| `type` | `entries/types/<id>.json` | Imports a custom card type (plus base64 assets and sample items). Its detail page renders a live, disposable interactive preview before you install. |
| `plugin` | `entries/plugins/<id>.json` | Installs a desktop/web sandboxed plugin (verified by SHA-256 hash). Permissions must be explicitly reviewed and approved before the plugin runs. |
| `theme` | `entries/themes/<id>.json` | Adds a custom theme to your collection (`--use` or **Install and use** also activates it immediately). |

## Browsing, previews & one-click installation

In the app, open the **Market** tab to search, filter by kind or free-only (`?filter=free`, which strictly excludes paid listings), or sort by **Popular** (downloads, the default), **Liked**, **New** (latest update), or **Name** (`popular|liked|new|name`). Each entry opens a product detail page with compact metadata, a swipeable screenshot/video gallery (up to 12 WebP/PNG/JPG/MP4/WebM files per entry, max 12 MiB each), full description, community likes/comments, and an **Install** or **Update** button.

- **Idempotent updates:** Items match by stable ID, so updating an installed deck refreshes card content and keeps every FSRS review and schedule intact.
- **Reinstalling deleted decks with Sync:** If you delete a Market deck on a synced collection, Etude marks it as not installed once its items are gone. Reinstalling assigns deterministic remapped IDs (`<id>.r1`, `<id>.r2`, …) recorded in the install receipt so later updates still apply cleanly and every synced device agrees.
- **Hiding authors:** Hide entries from any author across the UI and CLI with `etude market hide-author "<author>"` (synced with your settings; undo with `etude market show-author`).
- **Coming soon shelf:** Catalogs can include an optional `coming-soon.json` to showcase upcoming decks with covers, facts, and previews before they are installable (`etude market coming-soon`).

### CLI workflow (`etude market`)

```bash
# Browse and search the catalog
etude market list
etude market list --kind course --sort new
etude market list --kind plugin
etude market list --kind deck -q "japanese"

# Inspect an entry and preview an installation
etude market show typing-test
etude market show typing-test --content
etude market install typing-test --dry-run

# Install from the catalog or from a local entry JSON file
etude market install typing-test
etude market install dusk-rose --kind theme --use
etude market install --file ./my-deck.json

# Manage installed entries, community feedback, and card/app reports
etude market installed
etude market forget typing-test              # stop tracking updates; keeps local content
etude market stats deck/countries-of-the-world
etude market vote deck/countries-of-the-world like
etude market comments deck/countries-of-the-world
etude market comment deck/countries-of-the-world "Clear examples!"
etude feedback send --kind translation --card 812 "Clarify the secondary meaning on the back"
```

## Publishing free community entries

You can submit your own decks, courses, card types, plugins, or themes to `Zibhelina/etude-market` directly from **Market → Publish** or the CLI:

1. **With GitHub CLI (`gh auth login`):** Etude validates the entry, forks `Zibhelina/etude-market` if needed, commits `entries/<kind>s/<id>.json` on a new branch, and opens a pull request automatically. Once merged, CI rebuilds `index.json` and the entry goes live.
2. **Without GitHub CLI:** Use **Save file** (or `-o <file>`) to write the validated JSON entry and upload it via GitHub's web UI.

```bash
# Publish via PR (requires `gh auth login`)
etude market publish "Japanese::Kana" --kind deck \
  --description "All 92 kana, both ways" --tag japanese --version 1.0.0

# Dry-run or write the entry JSON locally without opening a PR
etude market publish morse --kind type --dry-run
etude market publish my-theme --kind theme -o my-theme.json

# Validate entry files locally before submitting
etude market check entries/decks/*.json
```

> [!NOTE]
> - Decks are always exported without personal review history, and purchased paid decks cannot be re-published.
> - Built-in themes and card types cannot be published unchanged—publish a modified copy with a new ID.
> - Card type `assets/` are bundled as base64 inside the entry JSON (up to 32 MiB total).
> - Plugin entries in the official Market are free, run automated static safety and SHA-256 hash checks in CI, and require manual maintainer review before merging.

## Paid Market & selling decks

Signed-in users on desktop and web can browse paid decks in **Market → Browse** (alongside the free catalog), manage owned purchases in **Market → Library**, and sell their own decks in **Market → Selling**:

- **Buying & updates:** Purchased decks install through the standard idempotent pack importer, so approved creator updates preserve your scheduling. On iOS and Android apps, owned decks appear in your Library without external store links.
- **Refunds & revocation:** If a purchase is refunded or disputed, Etude reconciles entitlements automatically and removes the revoked deck's items, cards, exclusive card types, and unused media from the collection.
- **Creator setup (Stripe direct charges):** In **Market → Selling** (or `etude account sell --country US --name "Your Name"`), creators onboard their own Stripe account. Every sale is a **direct charge** on the creator's Stripe account: the creator is the seller of record (handling refunds, disputes, Stripe processing fees, and applicable sales tax), and Etude retains a **20% application fee**. Payouts follow your Stripe Dashboard schedule.
- **Listing & review lifecycle:**
  1. Create a draft listing from a local deck (minimum price **US$5**), description, tags, and cover (`.webp`, `.png`, or `.jpg`). Etude uploads the exported pack as version `1.0.0`.
  2. Submit for review (`Draft` → `In review` → `Live`, `Rejected` with reviewer notes, or `Hidden`).
  3. Push deck updates as new versions with changelogs, or edit page metadata/pricing. Once a listing has been on sale, every new version and page edit waits for review while buyers continue seeing the currently approved page and price.

```bash
# Browse, buy, and install paid decks
etude account market
etude account buy lst_01abc...
etude account library
etude account install lst_01abc...

# Creator workflow
etude account sell --country US --name "Jane Doe"
etude account list-deck "Organic Chemistry" --price 12 --description "Reaction mechanisms" --cover ./cover.webp
etude account submit lst_01abc...
etude account update-listing lst_01abc... "Organic Chemistry" --changelog "Added stereochemistry unit"
etude account edit-listing lst_01abc... --price 15
etude account withdraw-changes lst_01abc...
etude account listings
etude account sales
```

## Hosting a private or custom Market catalog

Any Git repository, static HTTPS server, or local directory with an `entries/` tree and an `index.json` works as an Etude Market catalog—ideal for university courses, labs, or teams:

```bash
# Validate every entry (including dry-run importing decks and card types) and generate index.json
etude market index ./my-market --repo org/my-market

# Point Etude at your custom catalog
etude settings set \
  market.url=https://raw.githubusercontent.com/org/my-market/main \
  market.repo=org/my-market

# Or query a custom catalog once without changing settings
etude market list --url ./my-market
```

Optional preview galleries live at `media/<themes|decks|types|plugins|courses>/<id>/` using numbered lowercase slug filenames (`01-demo.mp4`, `02-front.webp`). Place a screenshot immediately after a video clip to serve as its poster frame; `etude market index` discovers up to 12 files per entry automatically.

## Related docs

- [JSON Packs Format](packs) — deck and item JSON schema
- [Building Custom Card Types](custom-card-types) — creating publishable interactive cards
- [Plugins](plugins) — building and packaging Market plugins
- [Sharing Notes & Decks](sharing) — live Notebook collaboration
