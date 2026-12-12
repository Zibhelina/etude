# Market

The **Market** tab lists themes, decks, card types, courses and plugins other people shared. The free catalog reads a public GitHub repository, [Zibhelina/etude-market](https://github.com/Zibhelina/etude-market) (`etude market list`), so browsing and installing need no account; paid creator decks live in the separate cloud catalog (`etude account market`, see [Account](account.md)).

## Installing

Open an entry and press **Install**:

- a **theme** becomes one of your custom themes (**Install and use** also selects it);
- a **deck** is imported as a pack, with the custom card types it uses;
- a **card type** is imported with a few example cards. Its detail page runs the card live first, so you can try it before installing;
- a **course** (`--kind course`) is imported into your Library as an interactive Course package (`etude course`);
- a **plugin** (`--kind plugin`) is verified and installed into **Settings → Plugins** (user-only; Ask Etude and `etude mcp` cannot install plugins).

Installing again updates the entry in place. Items match by id, so a deck update changes content and keeps your scheduling. When the market has a newer version, the entry shows **Update**.

With [Sync](sync.md), a deck you deleted, on this device or another, can't come back under the same item ids. The Market shows it as not installed once none of its items is left, and installing it again gives them fresh ids (`<id>.r1`, then `.r2` after another delete), the same on every device. The install record keeps the map, so later updates change those items, and `etude market install` lists them as `remap`. Without Sync nothing changes: a deleted deck still shows as installed, and installing it again brings back the same ids.

```sh
etude market list --kind type --sort popular     # popular | liked | new | name
etude market list --kind course --sort new
etude market show typing-test
etude market install typing-test --dry-run
etude market install typing-test
etude market installed
etude account market                             # paid creator listings (separate from the free catalog)
```

## Ratings, comments, hiding authors and feedback

Signed-in users can view stats (`etude market stats`), vote (`market vote`), comment (`market comments`, `market comment`, `market comment-edit`, `market comment-delete`), report entries (`market report`), or block accounts (`market block`, `market unblock`, `market blocks`). Locally, `etude market hide-author <author>` / `show-author` / `hidden-authors` hides an author's entries from your catalog (pass `--all` to `market list` to include hidden authors). To report a wrong or mistranslated Market card, an app bug, or an idea directly from the app or terminal, use `etude feedback send --kind content|translation|bug|idea`.

## Entry previews

Entry details open as a mini product page: a title and compact facts, a swipeable gallery, the description, and a persistent action bar. Descriptions support blank-line paragraph breaks. Card types retain their live, disposable preview beneath the description.

Add optional media in the catalog repository at `media/<themes|decks|types>/<id>/`. Use lowercase slug filenames, prefixed with numbers to set the order (`01-preview.mp4`, `02-front.webp`). `etude market index` discovers up to 12 files per entry, each at most 12 MiB. Supported formats: WebP, PNG, JPG, MP4 and WebM. Place a screenshot immediately after a clip to provide its poster. Clips start paused, play inline, and pause when you swipe away or close the detail page. The first screenshot also supplies the poster, so it should show the same activity as the clip.

The index exposes `media: string[]`, also returned by `etude market show`. The app serves indexed media through `/api/market/media/<kind>/<id>/<index>`; it accepts no arbitrary file path or external URL. Entries without media retain their cover or theme miniature.

Deck details count leaf topics separately from parent folders. A collection with 20 topics and 6 grouping folders displays **20 topics**.

## Coming soon

The Market can show decks that aren't ready yet on a **Coming soon** shelf, after Paid decks. Each one has a tile and a page like any other deck (cover, previews, description, facts, what's inside), with "Coming soon" where the price or the button would be. There is nothing to install, buy or sign up for, and they never count as installed. Search finds them and the **Decks** filter includes them. The iPhone and Android apps don't show them at all, like paid decks.

The list is `coming-soon.json` at the root of the catalog, written by hand. CI doesn't build or check it, so it needs no installable content:

```json
{
  "etude": "coming-soon/1",
  "entries": [
    {
      "id": "kanji-mage",
      "kind": "deck",
      "name": "Kanji Mage",
      "tagline": "One line for the tile.",
      "description": "The page's text. Blank lines start paragraphs.",
      "tags": ["japanese", "kanji"],
      "facts": [{ "value": "1,026", "label": "Kanji" }, { "value": "6", "label": "Grades" }],
      "parts": ["Grade 1", "Grade 2"],
      "cover": "covers/coming-soon/kanji-mage.webp",
      "media": ["media/coming-soon/kanji-mage/01-writing.webp"]
    }
  ]
}
```

- `id` is a lowercase slug, unique in the file. `kind` is `deck` (the only kind for now) and can be left out.
- `name` (up to 80 characters) is required. `tagline` (140), `description` (2000), `tags` (12 short words), `facts` (up to 6 `{ value, label }` pairs, 24 characters each; the tile shows the first two) and `parts` (up to 30 names) are optional.
- `cover` must be `covers/coming-soon/<id>.<webp|png|jpg>`, at most 600 KB (800×500 works best). `media` lists up to 12 files under `media/coming-soon/<id>/`, lowercase slug names, WebP, PNG, JPG, MP4 or WebM, at most 12 MiB each, shown in order after the cover.

An entry that breaks a rule is left out and the rest still show. A catalog without the file, or one the app can't read, has an empty shelf and the rest of the Market works as before. The app reads the file beside `index.json` with the same one-minute cache and refresh, and serves pictures by position only (`/api/market/coming-soon/<id>/cover`, `/api/market/coming-soon/<id>/<n>`), so a request never carries a path, and only paths that pass the rules above are read.

```sh
etude market coming-soon                    # { entries, problems } as JSON
etude market coming-soon --url ./my-market  # check a folder before you push it
```

## Publishing

**Market → Publish**, pick the deck, card type or theme, describe it and press **Open pull request**. Etude uses the GitHub CLI on the machine running the server (`gh auth login`): it forks the market repository when you can't push to it, adds the entry file on a new branch and opens the pull request. It goes live once a maintainer merges it.

Decks are shared without review history. Built-in themes and card types can't be published; publish a copy you changed.

A card type's [assets](types.md#assets) travel inside the entry as base64, with decks and card types alike, so an entry file can be up to 32 MiB. The index lists each type's asset count and size (`summary.types[].assets: { files, bytes }`), and `etude market check` and `etude market index` validate them like the rest of the type.

Without the GitHub CLI, **Save file** downloads the entry and **Add on GitHub** opens the repository's upload page.

```sh
etude market publish "Japanese::Kana" --kind deck --description "All 92 kana, both ways" --tag japanese
etude market publish my-theme --kind theme -o my-theme.json    # just write the file
etude market publish morse --kind type --dry-run               # check it, send nothing
```

## A market of your own

The market is a folder of entry files plus an `index.json`, so any repository or folder with the same layout works:

```sh
etude settings set market.url=https://raw.githubusercontent.com/you/your-market/main market.repo=you/your-market
etude market index ./your-market        # validate every entry and write index.json
```

`etude market index` dry-run imports every deck and card type into an empty collection before writing the index; the market repository runs it on every pull request and after every merge. The entry format is in the market repository's CONTRIBUTING.md.
