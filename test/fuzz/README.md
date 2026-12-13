# Offline UI exploration

Run `npm run build`, then `BOMBADIL=/path/to/bombadil npm run test:fuzz`. This opt-in check uses the standalone [Bombadil 0.8.1 Linux release](https://github.com/antithesishq/bombadil/releases/tag/v0.8.1) with its built-in spec loader, Chromium (`/usr/bin/chromium` by default), Bash and Bubblewrap with user namespaces. No npm package or browser profile is required. The launcher assumes a Linux filesystem with `/usr`, `/lib64` and `/etc/ssl/certs/ca-certificates.crt`. Use a clean worktree with local dependencies, not symlinks into other checkouts.

```sh
# Run just two entry points with the phone shell. Both binaries should be on PATH.
FUZZ_SECONDS=20 FUZZ_WIDTHS=390 npm run test:fuzz -- study notes
# See the per-state actions, observations and embedded screenshots.
bombadil trace /path/to/study-390.bin --json --state 10..15 --screenshots /path/to/shots
```

The defaults are 15 seconds per entry point per viewport (1440×900 desktop, 390×844 with `?device=phone`, not touch emulation). The starting screen is not a fence: navigation and editing continue across screens. Use `FUZZ_OUT` for an existing output parent outside the repo; otherwise the launcher uses the temporary directory. Keep the printed trace directory and terminal log together. Runs are random, not seeded replays. The CLI's printed `/out` paths are inside the namespace. Don't run its standalone reproduction command against a host port.

Each run gets a private loopback, PID namespace, temporary home and CLI-seeded collection. The Hono listener binds before the browser starts and is the only Etude instance in the namespace. The checkout is read-only. Update checks and remote Market listings/stats return offline fixtures; other local API calls use the real app. No external network, real accounts, sync peers or agent services are available.

The run fails on uncaught exceptions, unhandled rejections, `console.error`, document HTTP errors, unrecognized routes or origins, the root error screen, blank root for three seconds, or a dialog/sheet backdrop without a dialog for two seconds. The server also fails the run on any API 5xx or unsuccessful Study rating, including a duplicate attempt. Not every 4xx is a bug: random form input can fail validation. The backdrop check cannot diagnose every focus trap. A failure at the end of a trace may not have time to exceed a temporal threshold.

For the deterministic Study regression, run `PLAYWRIGHT_FROM=/path/to/project-with-playwright-core node test/e2e/study-handoff.ts`. It exercises both a second rating and an iframe answer queued during Undo, without requiring Bombadil.

## Browser build exploration

The Chromium runner uses a disposable browser profile for each of three viewports. It snapshots the local WASM build before launch, blocks external HTTP requests and service workers, and uses pointer and touch input. It does not exercise Electron, Capacitor or native keyboards.

```sh
npm run build:browser
export PLAYWRIGHT_FROM=/path/to/project-with-playwright-core
export CHROMIUM=/usr/bin/chromium
SHOTS=$(mktemp -d) node test/e2e/browser-routes.mjs
SHOTS=$(mktemp -d) node test/e2e/browser-review.mjs
FUZZ_STEPS=440 FUZZ_SEED=13 FUZZ_LOCALE=pt-BR node test/fuzz/browser.mjs
FUZZ_POPULATED=1 FUZZ_STEPS=1100 FUZZ_STRIDE=50 FUZZ_SEED=151 node test/fuzz/browser.mjs
```

The route check verifies destination-specific content in an empty collection, including Market offline, and visits tools through More and Back. Set SHOTS to save PNGs and JSON inventories. Control labels can repeat or change. A visible label alone does not establish action coverage.

The review check creates a card, reveals its answer, rates it Easy, closes the browser and reopens the same temporary profile. It verifies both the card and its rating survive the restart. For either check, choose BROWSER_ENGINE=webkit or BROWSER_ENGINE=firefox with matching Playwright browsers installed. Firefox runs only the desktop profile. The phone and tablet profiles emulate touch and viewport size in a desktop engine.

Set FUZZ_COMPACT=1 for a dark color preference and alternate browser viewports of 1024×640, 320×568 and 768×1024. Set FUZZ_POPULATED=1 to add five cards, nested decks, a note, a Kanban board and a database in each disposable profile. This adds 11 starting points before the 11 empty-state routes. Set FUZZ_STRIDE to change how many steps to take on each before navigating again.

Set FUZZ_PAUSE_MS to change the delay after each action (default 100 ms). With the default stride of 20, each viewport needs 220 steps for the initial routes or 440 for the populated run. It favors controls with fewer visits on the current path. The seed controls selection among the available controls, but rendering, timestamps and collection state can change the sequence. The printed output directory contains one JSONL trace per viewport and a screenshot on failure when the renderer is available. Action counts include touch, mouse, keyboard and text input. They exclude the scripted jumps between starting routes. Review the trace and reproduce each failure in a focused test before attributing it to the product.

## Navigation and calendar checks

Run against the browser build at the root path. Each script keeps a disposable browser profile per width and writes JSONL records with the control, route and observed result. Set `BROWSER_ENGINE` to chromium, webkit or firefox and optionally restrict the run with `ACTION_WIDTH`. Firefox runs at 1440 px only.

```sh
node test/fuzz/navigation.mjs browse notes agenda study
node test/fuzz/calendar.mjs
```

Omit the route names to check navigation from every starting screen. The test follows sidebar and phone dock buttons, checks the destination content, and exercises folding the sidebar and opening the More menu. It tries browser history before reloading the original route. The calendar test checks the dates rendered after selecting days, switching periods, returning to today and changing views on both Agenda and Calendar. It also opens a Saturday with weekends hidden, checks a phone month selection, opens the editor by button and shortcut, saves a timed event and finds it on the selected date after reloading.

Run `node test/fuzz/closing.mjs` to pause a local write while the user keeps editing a card, then leave Notes while a final sentence is still saving. The test checks the reload warning during the write, its removal on completion and the persisted text after reopening. The course test in `test/e2e/browser-course.mjs` also delays a lesson, completes the next one and exits to the library before releasing the write. Both tests cancel a real browser reload in Chromium. In WebKit and Firefox they check that the app cancels a dispatched beforeunload event.

## Action inventory

For a census of controls on the initial screen of each destination, run the action sweep after building the browser app. Pass route names to split the work into batches, or omit them for the full list.

```sh
node test/fuzz/actions.mjs more browse stats notes
node test/fuzz/actions.mjs browse/filter deck/manage deck/cards deck/options notes/options kanban/options kanban/column
ACTION_LABELS="More|Import notes" node test/fuzz/actions.mjs notes
ACTION_WIDTH=1440 node test/fuzz/actions.mjs agenda
node test/fuzz/actions.mjs filled/library filled/deck filled/home filled/browse filled/type
node test/fuzz/actions.mjs filled/study filled/watch filled/embed filled/note filled/board filled/database
node test/fuzz/actions.mjs agenda/calendar agenda/event agenda/subscribe
node test/fuzz/actions.mjs start '?library=1' archive
BROWSER_ENGINE=webkit ACTION_LABELS="Suspend|Archive" node test/fuzz/actions.mjs card/more
BROWSER_ENGINE=firefox ACTION_LIMIT=0 node test/fuzz/actions.mjs
```

The action sweep defaults to Chromium. WebKit uses the same desktop, phone and tablet viewports. Firefox runs the desktop viewport only. Install the Playwright browser builds matching your playwright-core version for these two engines. Each attempt gets a disposable profile. Keep inventories separate per engine and width. Any attempted control that fails to activate, reports an error or disappears on replay makes the command fail. Activation alone does not verify the saved result.

To exercise the editor across two synced browser profiles, build the web app and point ETUDE_CLOUD_DIR at a local etude-cloud checkout with its dependencies installed. The test starts a loopback server with a temporary file mailer. It checks reconnects with a draft open in Deck and Browse, conflicting edits and changes saved on both devices before going online. Only synthetic data is used. Set SYNC_MANUAL=1 to click Sync now during the initial transfer. The draft scenarios always use automatic reconnect.

```sh
ETUDE_CLOUD_DIR=../etude-cloud SHOTS=$(mktemp -d) node test/e2e/browser-sync.mjs
```

For larger panels, ACTION_OFFSET and ACTION_LIMIT select a slice of the enabled controls per destination and viewport. Use ACTION_LIMIT=0 to record the inventory alone. Before combining slices, compare the ordered keys and excluded controls in the traces. Count each activated control just once.

Set `ACTION_PLAN` to a JSON file to retry specific controls. Each engine and width has a `pending` array of pairs containing a route and the exact `key` from an inventory trace. Specify the routes on the command line as usual. The sweep fails if a requested key disappears from a visited route. Label filters and offsets apply within the plan.

```json
{"webkit-390":{"pending":[["types","[\"INPUT\",\"Search types\",0]"]]}}
```

The sweep starts a new local collection per attempt. It records the route, role, label and occurrence, then checks for a trusted click on that control or a trusted pointer press followed by expansion of its menu or focus in a search field. The three signals are recorded separately. Disabled and external controls are listed separately. A file chooser counts as opening the picker only. Inspect missing activations, errors and changed controls in the JSONL traces. The panel targets with a slash first seed the collection, open the menu or tab and restrict the inventory to that panel. A click by itself does not verify a workflow or enumerate controls inside newly opened dialogs.

Run `node test/e2e/browser-pack.mjs` to download one deck and its subdeck and verify the four cards after import in a separate profile. The other deck and its image must be absent from the export. The test checks the restored image by hash and opens its preview after a reload. Run `node test/e2e/browser-course.mjs` against the root build to import an HTML course through the file picker, complete and resume a lesson, visit Interface Studio and navigate back to Browse through the Dashboard. BROWSER_ENGINE and SHOTS work as in browser-review.mjs.

On Linux, run `npm run build` and `node test/e2e/desktop-pack.ts` with Electron installed in desktop/. The test saves a real download under a temporary directory, opens another app profile and imports the file. It verifies the card label and image after reloading. It interrupts the test engine twice, checking automatic restart and recovery through Try again with the same card and image.

Run `node test/e2e/browser-backup.mjs` to download a ZIP from Settings after a cold start, cancel a restore, reject a truncated ZIP and restore into a different disposable profile. After restarting the browser it checks the cards, media, note text, settings and a review. The defaults are 2,501 generated cards and 64 images. Set `QA_CARDS` and `QA_IMAGES` to adjust the volume.

The first two tests for the installable web build shut down the preview server after installation so the service worker cannot silently reach the network. The first visits the initial screens. The second restarts Chromium twice with a disposable collection and checks translations, notes, study ratings, equations, code, drawings and PDF import. It uses mouse and keyboard for the canvas at every width. The update test serves a mismatched page, an unavailable entry module and an HTML fallback for a missing chunk. It checks that the old build survives offline and that a complete update takes over on restart with the same notes and cards.

```sh
export ETUDE_BROWSER_OUT="$(mktemp -d)"
VITE_APP_BASE=/app npm run build:browser
node test/e2e/browser-offline.mjs
node test/e2e/browser-restart.mjs
node test/e2e/browser-update.mjs
```

Run `node test/e2e/browser-volume.mjs` against the root build to import 2,501 cards through the file picker, search for three specific cards, edit the last answer and check it after a reload. Set `QA_CARDS` to change the size (at least 201 cards) or `SHOTS` to save screenshots.

Run `node test/e2e/browser-drafts.mjs` to check cancelling, discarding and saving edits in Browse and a deck. It types into an unsaved answer across viewport changes, checks the Save button stays on screen and compares the entire answer after saving and reloading. On a wide screen it also checks tab changes and closing Browse inside Notebook, and verifies that a bulk move, undo, tags and archiving survive saving an open draft. The panel sweep accepts `card/edit card/memory card/history card/more card/select card/bulk card/bulk-menu card/move card/tags`. Each action uses a new disposable collection.

Run `node test/e2e/browser-calendar.mjs` against the root build to check recurring events, changes to a single occurrence, deletion of future occurrences and the series, calendar management, slow writes and retries. It also checks the subscription form with a simulated rejection before saving the feed. Use BROWSER_ENGINE to choose Chromium, WebKit or Firefox as a lowercase name. Each run uses fresh browser profiles.

The Notes explorer starts with a single plain paragraph in a disposable collection. It compares text insertions, line breaks and deletions against a separate text model, waits for the saved document, reloads and compares it again. CHECK_UNLOAD also attempts to reload during a pending edit, dismisses the browser warning and verifies that the edit survived. Run against the root browser build.

```sh
CHECK_UNLOAD=1 FUZZ_SEED=2 FUZZ_STEPS=120 node test/fuzz/editor.mjs
```

Run `node test/fuzz/tables.mjs` on the root browser build. Create a row, rename the database, leave while saving and verify the data on return. A rejected update must be recoverable with Retry. The test also opens the six database views and checks the row after returning to Table.

Run `node test/fuzz/preview.mjs` to hold the Browse preview request and aim at the Memory tab. The test clicks or taps the original coordinates after the short card appears and verifies that the tab opens.
