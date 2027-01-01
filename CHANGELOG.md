# Changelog

## 3.12.3

- **Update Pop-up & Notification Inbox Flow:** Made new Etude releases impossible to miss across Desktop, Git, Package, and Web Edition — new updates open once as a native glass pop-up (bottom sheet on phones, suppressed during active study, games, or embeds), and dismissing them moves the update straight into the notification Inbox with an unread badge, relative timestamp, inline action pill (`Restart now`, `Update`, `Download`, or `Reload`), click-to-reopen details, and full read/clear support across all 18 languages.

## 3.12.2

- **Database Subpages Beside Ask / Etudex:** Kept database row subpages (full-page, side-peek, and center-peek) bounded to the main workspace so the docked Ask panel and sidebar stay visible and interactive while editing a row, added a parent database breadcrumb in full-page mode, hid desktop peek-mode icons on phones, and published the active database row to Ask context.
- **Notes, Decks & Desktop Fixes:** Eliminated full-page style recalculations when moving the cursor across blocks or scrolling long notes (`#233`), fixed deck titles squeezing to zero width on the Options tab without a cover (`#231`), installed multi-size Linux hicolor app icons (`16×16`–`1024×1024`, `#232`), opened `::open` note links cleanly as tabs when the Ask sidebar is open, and guarded Tiptap view DOM cleanup on unmount.
- **Fifteen New University Courses (`/courses`):** Bundled **Control Theory**, **Signal Processing**, **Biochemistry**, **Genetics**, **Real Analysis**, **Relativity**, **Fluid Mechanics**, **Abstract Algebra**, **Numerical Methods**, **Complex Analysis**, **Inorganic Chemistry**, **Solid-State Physics**, **Ecology**, **Number Theory**, and **Computer Graphics**, expanding Etude's built-in library to 46 courses.
- **Shanshui 3D Game & Games Hub (`/games`):** Added the **Shanshui** 3D Mandarin calligraphy game, added Mandarin and German lines to **Babel Express**, precached game hub covers for offline `/games`, and added software WebGL fallbacks for 3D worlds.
- **Mobile, Security & Site:** Added resilient remote-host reconnect and inline retry for Mobile Ask, prevented the mobile sidebar swipe from hijacking pan/zoom canvases, handled Capacitor iOS bundled course media responses, tightened framing/WebSocket origin/desktop port checks, and added the `/explain` video hub on the site.

## 3.12.1

- **Thirteen New University Flagship Courses (`/courses`):** Bundled **Astrophysics & Cosmology**, **Analytical Mechanics**, **Compilers & Interpreters**, **Computer Architecture**, **Differential Equations & Dynamical Systems**, **Financial Markets, Asset Pricing & Corporate Valuation**, **Information Theory, Compression & Channel Capacity**, **Macroeconomics, Money & Central Banking**, **Microeconomics & Game Theory**, **Molecular & Cell Biology**, **Music Theory, Acoustics & Functional Harmony**, **Organic Chemistry**, and **Quantum Mechanics** — adding 78 units, 234 lessons, 984 graded exercises, 306 interactive widgets, 39 HD Manim animations, 222 original covers and illustrations, and 78 unit spaced-repetition decks (950 flashcards), bringing Etude's built-in library to 31 full courses (194 quiz decks, 2,906 flashcards) ready for 1-click install on Desktop, iPad, iPhone, and Serverless Web Edition (`etude.study/app/`).

## 3.12.0

- **3D Living Worlds (`/games`):** Added three real-time Three.js + custom GLSL 3D interactive worlds — **Lumina Grove** (optics and beam geometry in a bioluminescent sanctuary), **Aether Drift** (aerodynamics, thermals, and vortex flight across sky archipelagos), and **Sonora** (underwater acoustics, harmonic intervals, and resonance chambers) — lazy-loaded to keep initial boot lean and localized across all 18 languages.
- **Five Educational Originals & Upgraded Games Hub (`/games`):** Shipped five Steam-indie educational games — **Exotherm** (chemistry chain reactions), **Slipstream** (calculus slope racing), **LYSIS** (immunology roguelite), **Overclock** (digital logic circuits), and **Babel Express** (writing-system deduction and syntax routing) — with shared worldwide Daily Challenges, score tracking, spoiler-free share cards, category filters, and offline `/games` hub precaching alongside Sinuca, Air Hockey, Impostor, and Charades, localized across all 18 languages.
- **Courses v3 Mastery Engine & Calculus I v3 (`/courses`):** Introduced the `course/3` guided mastery format featuring diagnostic placement, knowledge-graph skill dependencies, FIRe spaced-review credit propagation, worked-example fadeout, proof builders, symbolic math drills, interactive challenges, and mnemonic cards, launching with the rebuilt **Calculus I** v3 flagship while preserving full `course/2` compatibility.
- **Reliability & Quality Harness:** Added custom oxlint plugin rules and ratchets, architecture-invariant guardrails, property-based tests (FSRS, calendar query, fractional indexing), dead-code auditing (`knip`), mutation testing, and automated ship/GC/post-release bug-duty workflows.

## 3.11.2

- **Five New Applied STEM Flagship Courses (`/courses`):** Bundled **Convex Optimization**, **Discrete Mathematics & Proof**, **Thermal & Statistical Physics**, **Neuroscience**, and **Causal Inference** — adding 30 units, 90 lessons, 275 graded exercises, 20 lazy-loaded interactive laboratories, 10 playable mini-games, 20 HD Manim animations, 35 original covers and unit illustrations, and 30 unit spaced-repetition decks (480 flashcards), bringing Etude's built-in library to 18 full courses (116 quiz decks, 1,940 flashcards) ready for 1-click install on Desktop, iPad, iPhone, and Serverless Web Edition (`etude.study/app/`).

## 3.11.1

- **Five New University CS & ML Flagship Courses (`/courses`):** Bundled **Operating Systems**, **Computer Networking**, **Distributed Systems & Data Architecture**, **Statistical Learning & Data Science**, and **Modern Cryptography & Security** — adding 30 units, 90 lessons, 275 graded exercises, 20 lazy-loaded interactive laboratories, 10 playable mini-games, 20 HD Manim animations, 35 original covers and unit illustrations, and 30 unit spaced-repetition decks (480 flashcards) for 1-click install on Desktop, iPad, iPhone, and Serverless Web Edition (`etude.study/app/`).
- **Course Player Inline Code, Plot Ticks & Mobile Polish:** Added inline `` `code` `` tokenization inside `<InlineMathText>` for widget captions and callout headings, upgraded axis tick formatting to preserve exact quarter increments (`0.25`, `0.75`), and modularized the bundled course catalog.
- **Agents Cluster Graph Mobile & Touch Upgrades:** Enabled Cluster Graph (`/agents/graph`) on mobile over remote host CORS and SSE, and overhauled phone touch navigation with 1-finger momentum pan, 2-finger pinch-zoom, and phone-tuned Smart Fit.

## 3.11.0

- **Seven Flagship STEM Courses (`/courses`):** Expanded **Calculus I** and **General & High School Chemistry** to full textbook-replacing depth (24 lessons each) and bundled five brand-new university courses — **Linear Algebra**, **Algorithms & Data Structures**, **Electricity & Magnetism**, **Probability & Stochastic Processes**, and **Deep Learning & Neural Networks** — spanning 50 units, 150 lessons, 457 graded exercises, 33 interactive laboratories, 14 playable mini-games, 32 HD Manim animations, 56 original illustrations, and 50 unit spaced-repetition decks (800 flashcards) ready for 1-click install on Desktop, iPad, iPhone, and Serverless Web Edition (`etude.study/app/`).
- **Course Player Cross-Device & Rendering Upgrades:** Lazy-loaded per-course widget and mini-game chunks (`React.lazy` + skeleton fallbacks) to keep initial boot lean; added native declarative `etudim` widget specs inside `course/2` lessons; wrapped unit, lesson, and quiz-deck labels in KaTeX `<InlineMathText>`; added iOS `playsInline` video playback, 44 px touch targets, single-row horizontally scrollable widget tabs, horizontal-scroll display math on phones, sticky-header `scroll-margin-top`, and clean Inter prose hyphenation.

## 3.10.7

- **Etude Games Hub (`/games`):** Added a touch-first Games hub featuring **Sinuca** (WebGL2 ray-traced PBR balls and table, 480 Hz physics, spin/english, 8-Ball and Brazilian Sinuca rules, 2-player / vs Bot / Free Table), **Air Hockey** (multi-touch with Arcade power-ups), **Impostor**, and **Charades**.
- **BC Mortgage Services Mastery (2026) Course:** Bundled a 21-chapter independent BC Mortgage Services licensing exam-prep course (`course/2` format, 4 Manim math animations, 7 matte plates, and 6 FSRS flashcard decks totaling 180 cards) directly into `/courses` for 1-click install across Desktop, Phone, Tablet, and Web Edition.
- **Phone Navigation Drawer:** Added **Courses** and **Games** directly to the mobile navigation drawer for 1-tap access on phones and Web Edition.

## 3.10.6

- **Etude Signature Default Deck Skins & Expanded Art Library:** Added 63 new built-in 3-slot (`Card`, `Square`, and 16:9 `Banner`) deck covers across three new collections — **Etude** (22 grainy mineral-petrol × warm-peach editorial prints blended with transparent Manim & LaTeX overlays, now the default cover family), **Manim** (22 native mathematical visualization covers), and **Atelier** (19 dark studio still-life museum plates) — expanding Etude's built-in library to 129 skins across 10 collections, fully localized across all 18 languages.
- **Skin Picker scrolling & overlay polish:** Added smooth bounded scrolling (`max-height` + `grid-auto-rows: max-content`) to the Skin Picker grid so large art libraries keep crisp 3:4 thumbnails and the Save/Cancel footer visible on desktop, and turned off redundant Etudim overlays on default/Manim/Atelier covers while preserving them for Editorial landscapes and custom uploads.

## 3.10.5

- **Notebook Folder Explorer layout:** Centered Folder Explorer (`1064px` max-width with `36px` minimum side margins and a 4-column card grid) to match the Notebook Start card scale, keeping Quick Peek centered cleanly without double margins and relaxing folder card aspect ratios on narrow/touch screens.
- **PWA offline viewers & server performance:** Kept offline-first Notebook viewers and KaTeX fonts in the PWA service worker precache, batched background-task polling, coalesced TurnStreams notifications, and cleaned temporary test directories automatically.

## 3.10.4

- **Interactive Courses Hub & Showcase Courses:** Added a dedicated `/courses` hub and native `course/2` player with media storage, interactive widgets, mini-games, and bundled quiz decks, shipping **Calculus I** and **High School Chemistry** ready to install on Desktop and Web/PWA.
- **Web App (PWA), Offline & Sync hardening:** Prompt and activate waiting Service Worker updates cleanly on reload; fixed serverless `/app/` course media URL resolution; precached `kit/kit.js` and starter/course covers so offline `code` and `free` cards work reliably; added Safari 16–18 OPFS `createSyncAccessHandle` fallback; validated `etude-backup.json` + `PRAGMA quick_check` before overwriting the browser DB; cleared expired HTTP 401 Sync tokens without losing encryption keys; and added retries for transient `502`/`503`/`504` Sync responses.
- **Quick AI Connect & Settings reliability:** Enabled AI grading alongside the assistant on fresh-install Quick AI Connect; verified candidate API keys via SSRF-safe dry-run before saving so invalid keys never corrupt settings; synced Settings draft/saved state cleanly; and strictly anchored loopback URL validation to IPv4 `127.0.0.0/8` with redirect blocking.
- **Study, Anki, Notebook, Databases, Calendar, Stats, Market & Desktop hardening:** Fixed Anki media rollback safety, dotted filenames, LaTeX cloze brace handling, `[$$]` math rendering, and sparse cloze face limits; scoped Study Undo to the active deck/session; added escaped quote support and paren-depth caps in search; bundled custom deck skin media in pack exports; fixed local-file same-tick `mtime` overwrites and relink stamps; added 3-way merge on Database conflict retry, backwards-`mtime` detection, mounted full-page draft recovery, and safe URL allowlisting in HTML note exports; shifted recurring `RRULE` `UNTIL` bounds on moved series; kept Daily Planner blocks synced across edits/reschedules; cut `watchList`, `reviewForecast`, `/api/courses`, and cold `/start` boot overhead; namespaced Market installs by kind with local-deletion detection and streaming caps; awaited owned Desktop engine shutdown on auto-update quit and tightened `<webview>` trust boundaries; and fixed dark-mode `<Switch>` thumb contrast, Phone Ask composer clipping, Phone Card Types search placeholder, empty Notebook button alignment, Etudex PlanBar/PlanCard matte styling, and `/download.html` copy-button spacing.

## 3.10.3

- **Multi-format Deck Skin Bundles:** Added dedicated card (`3:4`), square (`1:1`), and banner (`16:9`) cover bundles across built-in skins, engine, CLI, and Deck Detail / Decks UI, with improved top-edge text legibility.
- **Etudex 1-Click Quick AI Connect & Live Milestone Checklists:** Added a 1-click **Quick AI Connect** panel in Settings → AI and the unconfigured Etudex/Ask stage (covering detected local agents, Etude AI, ChatGPT sign-in, direct API keys with provider auto-detection, and Ollama/LM Studio, with custom profiles tucked under Advanced), plus live multi-step milestone checklists (`PlanBar` / `PlanCard`) for ACP and Antigravity turns.
- **Agenda Lightweight Daily Planner:** Added a toggleable Daily Planner panel (`Today Plan`) in Agenda with task planning, a rollover-aware due-reviews bridge, move-to-tomorrow tasks, and 30m/60m time-block scheduling on desktop and mobile.
- **Agents Cluster Graph navigation & website examples:** Upgraded Cluster Graph (`/agents/graph`) with native trackpad two-finger panning, pinch-to-zoom, Space/middle-click hand pan, cluster header dragging, and keyboard zoom/pan shortcuts (`+`/`-`/`0`/`F`/`C`/Arrow/WASD), and polished interactive playable examples on `etude.study` across Dark, Light, Paper, mobile, and pt-BR.

## 3.10.2

- **Notebook, Study, Home & Ask polish:** Added recursive folder timestamps, square note cards, and a resizable Quick Peek drawer in Notebook; removed the duplicate back button in Folder Explorer; unified back navigation buttons and rounded search bars across Desktop; made the Desktop Home month calendar fill its section span; removed subtext captions from flashcard rating buttons in Study; and added a Copy button on desktop and tablet Ask code blocks.
- **Agents Cluster Graph:** Added a Cluster Graph view to Agents with a responsive command bar for inspecting multi-agent rooms and runs.
- **Sync, Share, Desktop & Core reliability:** Prevented reverse-proxy ETag loops on Sync snapshots, hardened the Desktop engine watchdog and Electron webviews, cut idle SQLite churn, included query strings in the server's immutable gzip cache key, hardened SQLite transactions, calendar recurrence, formulas, local folders, symlink/agent-guard/route validation, and database/note concurrent merges, timeline windowing, and canvas recovery.
- **Performance & codebase modularization:** Trimmed the initial JS/CSS boot graph, isolated lazy-load error boundaries, fixed bfcache realtime teardown, resolved draft/dictation/settings races, optimized deck/calendar/spellcheck hot paths, modularized core/server/CLI/UI/CSS monoliths with stricter lint and TypeScript checks (`no-unused-vars`, zero explicit `any` across UI pages/components, server, and CLI), and added architecture invariant checks.

## 3.10.1

- **Desktop Deck Detail — full-bleed Poster view & inline Stats tab:** Added a full-bleed **Poster** header layout to Desktop Deck Detail (`Poster | Card | Split`) with edge-to-edge artwork, frosted topbar controls, and smooth dark/light fades; moved **Stats** directly into the Deck Detail tab bar (`Overview · Cards · Stats · Options · Manage`) and removed it from the `···` menu; quieted secondary hero actions (`+ Add cards`, `Custom study`) so `Study · N` stays the clear focal point; and refined the Card Stack radial backdrop and pill controls.
- **Studio built-in deck skins:** Added a new **Studio** cover collection with 7 illustrated covers (*Night Sky*, *Botanical Atlas*, *Impressionist Harbor*, *Jazz Brass*, *Anatomical Heart*, *Walnut Knight*, and *Kyoto Autumn*) localized across all 18 languages.

## 3.10.0

- **Desktop UI overhaul:** Reworked **Home**, **Study**, **Decks**, **Deck Detail**, **Browse**, **Stats**, **Market**, **Notebook Start**, and **Settings** around a calm pure-neutral design system (`Midnight` / `Snow` defaults plus opt-in `Paper` and `High contrast` themes), unified pixel-locked 4-tab Flashcards navigation (`Decks`, `Browse`, `Stats`, `Card types`), persisted `Square | Card` deck cover shapes, floating play action on the highlighted Home deck alongside `Warm up` + `Review all`, a Mobile-inspired Deck Detail Card Stack hero (`Card | Split` and `1:1 | 3:4`), coverless Decks and subdecks lists, split `Preview | Edit` card inspection in Browse, a reworked Notebook Start page with root folders/files, 3-mode Folder Explorer with Quick Peek, and circular Back navigation, a traditional rectangular right-click menu, Market ratings & details, and calm Veil sweep skeletons.
- **Mobile UI rework & editorial deck skins:** Shipped the full phone UI overhaul across Home, Decks, Deck Detail, Browse, Card Inspector/Editor, Study, Stats, Notebook, Calendar, Market, and Settings, paired with editorial deck skins, pure-neutral themes (`Obsidian`, `Snow`, `Cotton Paper`, `OLED`), and 18-locale localization.
- **Website overhaul, offline PWA & stability:** Refreshed `etude.study` with illustrated Japanese editorial print artwork, pure-neutral + Paper theme switching, and updated Desktop Studio showcases; added offline service-worker precaching for the new desktop chunks and backdrop assets; scoped the seasonal Winter Greeting strictly to calm launches; and tightened cross-browser and desktop packaging checks.

## 3.9.7

- **Notebook Databases — Chart, Form & Feed views:** Added **Chart** (Column, Bar, Line, Donut, and Number KPI with drilldown and SVG/PNG export including titles and legends), **Form** (Edit and Fill modes with conditional field visibility and validation), and **Feed** views alongside polished Table (multi-column freeze, multi-sort badges, bulk edit), Board (collapsed rails, colored columns), Calendar (week view and event drag), and Timeline (SVG dependency arrows with auto-shift and viewport-tracking header) views.
- **Formula 2.0, new property types & structure:** Added **Person**, **Created by**, **Last edited by**, **Button** (multi-step actions with confirmation), and **Verification** (expiry tracking and banners) properties; upgraded Formula 2.0 with `let`/`lets`, lambdas, lists, `style()`/`link()`, two-hop relations, and an interactive autocomplete catalog; and added **Sub-items** (with cycle prevention), **Dependencies**, **Conditional Colors**, **Local Automations** (with undoable deletion), deleted-property value restore, Row Peek layout customization, and global undo/redo.
- **Portability, security & performance:** Added lossless JSON export/import (Merge and Replace with external-relation warnings), lossless CSV Verification expiry round-trip, Markdown export, upgraded Notion `.zip` import, Inline ↔ Full-page conversion, a 16 MB `.etude` database limit, 18-locale translation sync with lazy database locale splitting to keep web startup lean, and fail-closed dangling-symlink protection in agent attachment guards.

## 3.9.6

- **Editor & Database fixes:** Fixed trackpad and wheel scrolling inside the editor `/` slash menu and `[[` page-link menu when opened inside modal dialogs such as database row peek, and fixed horizontal table scrolling in full-page databases so scrolled columns no longer peek out to the left of the pinned primary column.
- **Ask sidebar & interactive questions (#222):** Unified the compact Ask sidebar composer and contextual shortcuts across all desktop pages, and added inline interactive question cards so Ask can clarify choices directly in chat.

## 3.9.5

- **First-contact onboarding & quick tour:** Promoted **Market** directly into the primary sidebar, refreshed initial onboarding and empty-state screens to match Etude's crisp hairline styling, added an instant inline Oru boot loader for web startup, and introduced a skippable 4-step spotlight quick tour localized across all 18 languages.
- **Faster manual card creation (no AI needed):** `Tab` in the Single card modal now jumps straight from Question to Answer, Paste list waits until submit or blur before flagging an empty Back field, and Home/Decks now report consistent learn-ahead counts while clearing the first-card banner right after review.
- **Market, Calendar, Snow theme & note icons:** Market cards and install toasts now clearly distinguish items vs. generated cards, clicking a Calendar due badge opens due-only study (`/study?noNew=1`) or filtered Browse with a pre-rollover study-day notice across views, Snow light-theme contrast is sharper on `Get it` and due badges, and invalid non-emoji note icons fall back cleanly without overflowing tabs or headers.

## 3.9.4

- **Etudex:** Simplified the composer and unified the small Oru icons. The animated Oru stays on the main Etudex screen.
- **Notebook:** New sidebar shortcuts help you schedule a task, summarize or translate a page, and find key insights. Model and reasoning controls stay visible, with attachments and more options under **+**.
- **Zoom:** Command+0 or Ctrl+0 now resets just the active pane, even right after a trackpad pinch or a click in the sidebar.

## 3.9.3

- **Notification Inbox, Agents badge & completion bell:** added a device-local Notification Inbox across Engine, HTTP, WebSocket, CLI (`etude notify`), MCP (`notify`), and Desktop Electron IPC, paired with a Notion-style Tonal Sheet Inbox drawer, a finished-threads numeric badge (`1`–`9+`) on the Etudex rail icon, and a top-right per-chat "Notify when done" bell.
- **Built-in Desktop Etudex Terminal:** added a lazy-loaded `@xterm/xterm` terminal with a zero-native-addon PTY backend (and clean background-job reaping), dockable in the Etudex sidebar from the top-right `>_` button or reachable anywhere as a floating panel via `Ctrl+\`` / Command Palette, with zero terminal UI or locale bytes shipped in serverless `/app` web builds and loopback/`app://etude` security by default (`ETUDE_ALLOW_PROXIED_TERMINAL=1` opt-in for private same-origin proxies).
- **Calendar, Etudex sidebar, Workspace controls & Lecture Capture:** shipped the Calendar redesign, Etudex chat sidebar and short titles, unified Workspace controls, discreet scrollbars and rAF-coalesced pane zoom, compact Ask steps and external background-task tracking, and Lecture Capture with Notebook audio blocks across all 18 locales.
- **Desktop Web & PWA `/app` performance:** cut PWA `/app` startup from 160 to 10 initial chunks (deferring the 756 KB frame runtime and keeping Desktop Web at 8 initial chunks), optimized Archive, Global Study, Library Stats, Browse, Home, and bounded historical streak SQL queries (<1 ms on 200k reviews), multiplexed realtime updates over a single `/api/ws` per window, suspended hidden/inactive Database renders, Graph timelapse, and 10 presentation clocks, and cached desktop deck and Notebook table drag geometry.
- **Core, Sync, SQLite & privacy hardening:** enforced `base`-revision optimistic concurrency and localized 404/409/503 recovery across Document, Markdown, Canvas, Kanban, Web, Database, and Course editors; moved Sync projection drains and reads inside `BEGIN IMMEDIATE` with established kind/tombstone protection and bounded rejected-note status diagnostics; aligned native and WASM SQLite `RETURNING`, signed 64-bit rowid bounds, rollback-aware lazy stores, and nested `dryRunTx` previews; expanded telemetry path/filename redaction; and normalized legacy persisted scheduler metadata at the shared read boundary.

## 3.9.2

- **Cross-platform performance & responsiveness:** batched telemetry queue writes and cached traffic config, cached collection settings and static assets (fixing Windows immutable asset caching and adding `ETag`/`304`), consolidated initial startup chunks with offline service-worker precaching for lazy modals/editors, scoped radial-menu pointer listeners to right-click holds, and rAF-coalesced radial, Calendar, and Sidebar drags.
- **Lower idle GPU/CPU & smoother interactions:** capped Winter composer snowfall DPR/frame rate with immediate typing-thaw and blur pausing, paused offscreen and resting deck-skin animations while removing SVG `drop-shadow` filters, dropped full-viewport modal backdrop blurs and switched the Studio Rail flyout to a matte surface, suppressed in-app Study iframe focus-refetch storms, debounced view-state updates, unified sync-status caching, moved local-folder agenda scans to background stale-while-revalidate, added SQLite composite indexes and `cache_size`/`temp_store` PRAGMAs, and memoized Ask, Notebook, Study, and i18n hot paths.
- **Desktop crash recovery & Windows stability (#219, #220):** automatically reloads a crashed local Electron renderer once without interrupting the engine or other windows (prompting before a second retry within a minute), fixed long Markdown saves and Unicode filenames, handled fresh Windows profiles and Unicode shortcuts cleanly during installer checks, capped macOS/Linux login-shell environment startup waits, and switched resize/move window-state writes to debounced atomic async saves.
- **Localization & visual polish (#220):** localized workspace presets and sidebar settings across all 18 locales, updated Vietnamese plural rules across ICU versions, and restyled the Winter Oru emblem to matte frosted ice-blue.

## 3.9.1

- **Database retry guard & cross-platform CI stability:** preserved failed Database draft error alerts across `beforeunload` instead of silently clearing them before an explicit Retry, normalized Windows module paths in frontend contract tests, handled transient Windows `DevToolsActivePort` locks in packaged desktop restart checks, and verified in-flight draft text on immediate phone Notebook reopen.

## 3.9.0

- **Studio Rail & Notebook UI polish:** added the monochrome six-triangle Oru stencil brand mark at the top of the 52 px Studio Rail, replaced Etudex chat tab avatars with active/idle status dots and a processing spinner, refined the Notebook start search bar pill and action strip, modernized Notebook cover/find/picker controls, and introduced a compact radial right-click context menu.
- **Core architecture & domain boundaries:** decomposed the main engine (`engine.ts`), Ask agent (`agent.ts`), Notebook workspace (`notes.tsx`), Ask panel (`agent-panel.tsx`, `use-agent-chat.ts`), Sync settings (`settings-sync.tsx`), Study (`study.tsx`), Home, Calendar recurrence, Speech, MCP, and Desktop app into cohesive domain modules with zero static runtime cycles across engine domains, zero upward core dependencies, and typed browser RPC contracts.
- **Persistence, concurrency & data-loss fixes:** added a shared pre-handoff persistence barrier across Notebook, Database, Portal, Canvas (including picture preparation), Kanban (including unblurred card titles), and Course editors with `base` revision conflict protection and an accessible recovery bar for failed detached drafts; made Ask message edits atomic inside SQLite transactions; isolated nested Pack and Anki dry runs with rollback-only savepoints; and guarded `/btw` draft ownership and reopened working-folder reconciliation.
- **Privacy, telemetry & traffic classification:** added local-first traffic classification (`production`, `internal`, `test`) via `etude telemetry status`, `etude telemetry internal on|off`, `etude telemetry reset-id`, and `?etude_internal=1|0` across telemetry, Market, Sync, account, and billing requests; enforced durable per-category revocation generations and installation-scoped flush leases; hardened error scrubbing against private filenames, paths, IPs, and hostnames; and added CLI parity for `etude speech` alongside unified settings validation and Linux WASM CI coverage.

## 3.8.25

- **52 px Studio Rail sidebar:** replaced the expandable desktop sidebar panel with a permanent 52 px Studio Rail featuring portrait flashcards iconography and solid accent rail indicators, and removed redundant tab open animations on Notes and Etudex page entry or reload.
- **Morning Desk Home polish:** restored the card-top Morning Desk Home layout (`Welcome back.` beside the date, fanned deck covers on top, and `Continue session` / `Start studying` CTA) and brought the study rings, inline session duration, and tick progress bar (visible from 0 reviewed today) to the returning warm-up state as well.
- **Metallic origami Oru by default in Etudex:** gave the default Etudex Oru emblem the shared metallic origami shader, bevelled creases, cursor-tracking facet lighting, and interactive unfold/refold physics in neutral silver-graphite across dark and light themes (with winter frosted styling layered cleanly on top).
- **SmoothFold focus, Settings contrast (#215) & CI reliability:** removed the opening-frame `inert` block on `SmoothFold` so typing right after `Ctrl/⌘+H` in Notes Find & Replace focuses the replace field cleanly without dropping keystrokes into Find, fixed low contrast on the Settings → Privacy → Activity retention segmented control on dark and mobile themes (#215), and updated the `first-review` and `direct-entry` browser E2E checks for the Studio Rail Home layout.
- **Website, README & docs (`etude.study`):** added an official current-UI screenshot gallery with Image Sitemap and refreshed README captures, a one-click AI agent install prompt on `/docs/quickstart`, automated IndexNow notifications on deploy, Discord/community and local-first privacy highlights, and clearer messaging that every tool is opt-out so Etude can be as simple or as deep as you want.

## 3.8.24

- **Winter greeting launch guard & offline asset precaching:** scoped the automatic Winter Edition reveal modal to calm landing launches (cancelling auto-open on direct subpage navigation, active clicks/typing, or card editing) and precached the seasonal winter WebP textures in the offline Web Edition service worker.

## 3.8.23

- **Animated Winter & Mythic deck skins:** added 8 seasonal Winter deck skins (*Glacial engraving*, *Diamond Oru*, *Scarlet prism*, *Crimson crest*, *Cryo core*, *Liquid chrome*, *Frostfire*, and *Glacier throne*) and 8 evergreen Mythic collector skins (*Event horizon*, *Neon ronin*, *Solar eclipse*, *Void nexus*, *Overdrive core*, *Jade dragon*, *Prism wave*, and *Astral Oru*) with artwork-aligned living interior animations, 3D foil tilt, reduced-motion support, frameless skin picker previews, and full 18-locale translations across the skin picker, deck header, Home fan, and Decks session hand.
- **Winter Edition reveal pack:** added a gamified holiday booster-pack reveal modal with an interactive tear seam, celebratory deal cascade, one-click deck equipping, and replay access from Settings → Appearance.
- **Etudex winter composer & interactive origami Oru:** replaced the Etudex empty-state coin with a background-toned Oru logo and wordmark, added interactive 3D click-to-paper origami unfold/refold physics (with frosted smoked-glass Santa-hat styling during winter), and dressed the Etudex composer with a subtle snow cap, glow-free snowfall, gentle typing thaw and inactivity refreeze, and a ridge-only **hide snow** hover control.

## 3.8.22

- **Flashcards subpages & streamlined sidebar navigation:** moved Browse, Stats, and Card types inside Flashcards/Decks as subpages to keep the top-level sidebar focused, scoped sidebar hover previews strictly to the active Notebook or Etudex room, and fixed collapsed rail tooltips so previews dismiss cleanly when moving across other icons.
- **Ask side panel polish & per-page state:** simplified the docked Ask side panel header, added a left/right side swap toggle with localized labels across all 18 locales, and isolated the Ask AI sidebar open state per page so opening or closing it in one workspace does not spill into others.
- **Cross-platform stability & offline protection (#218):** hardened local edit saving against interruptions, stabilized navigation, review, calendar interactions, media transfer, and offline workflows, refreshed Linux launcher integration, and expanded browser, fuzz, and packaged Electron desktop regression checks.
- **Etudim multi-layer widgets:** updated Etudim and widget documentation to guide hybrid multi-layer interactive stages.

## 3.8.21

- **Ask panel scroll containment:** kept wheel and overscroll inside the docked Ask panel (including its tab bar, composer, chat sidebar, and QueryRail edge) from chaining into the adjacent Note or page, and forwarded QueryRail wheel scrolling to the chat log whenever the rail track itself does not scroll.
- **Browse split-screen rows & phone navigation (#217):** removed `colSpan` from virtualized Browse table spacers so narrow and split-screen layouts render rows at full width without ghost columns, and kept Notes visible in the phone bottom bar regardless of desktop sidebar settings.
- **Etudim widget controls & Linux desktop icons:** aligned Etudim interactive widget buttons and controls with the workspace UI library, and refreshed stale or missing AppImage icons on Linux.

## 3.8.20

- **Notebook databases & Notion ZIP import:** added embedded Notebook databases with Table, Board, Gallery, List, Calendar, and Timeline views, relations, rollups, formulas, Agenda integration for dated rows, CSV/JSON/Markdown export and CSV import, CLI (`etude note db`, `etude note import-notion`), and the `notes_database` MCP tool—complete with solid dialogs, popovers, and peek panels, custom select menus, clean focus states, Notion ZIP import, and room-safe suggestion popups.
- **Flashcards, Decks, Browse & Home workspace polish:** illustrated daily progress and aligned study counts on Decks, moved archived decks inline below the Flashcards library (retiring the standalone Archive page), grouped note previews by folder with viewport-lazy gallery loading and card actions, unified Browse, Notebook, and Settings search controls, simplified Home and Card types, and kept the page stationary when opening Search in WebKit.
- **Sidebar, Ask & Study games:** scoped docked Notebook and Etudex drawers to their own pages with an expand toggle when collapsed and squared collapsed-rail navigation buttons; removed docked Ask close lag, clipped the inline chat drawer, and added a compact default with a stepped size slider for the floating Ask button; gave Study games the full available stage with host-managed fullscreen; and added stale chunk import recovery after web updates.
- **Bilingual tutorial library, video walkthroughs & docs (`etude.study`):** published a bilingual tutorial library with nine captioned video walkthroughs, localized widescreen covers, a sample deck, expandable illustrated homepage tutorial panels, updated film poster artwork, and workspace UI component library docs with an interactive dev catalogue.

## 3.8.19

- **Sync destination switching before vault unlock (#214):** allowed switching between Cloud Sync and Folder Sync (or another server or folder) directly or after `etude sync off` whenever a collection has not yet opened a vault or recorded sync history, exposed **Other sync options** during unfinished setup in Settings → Sync, preserved queued local edits across the switch, cleared prior destination credentials without signing out the shared account, and guarded against stale cloud responses overwriting a newly chosen destination.
- **Core, SQLite, scheduling & import stability:** preserved SQLite commits, WASM transaction state, and sync data through failed writes and concurrent edits; rolled back media on failed imports and kept hidden files intact during partial local folder moves with cross-platform rename fallbacks; aligned deck operations, study limits, and review forecasts with study-day boundaries and review history; and kept private answers out of Deck Home.
- **Notebook, Calendar, Ask, Study & Desktop reliability:** preserved Notebook edits during conflict reads, completed pending canvas uploads, and released offscreen PDF bitmaps; fixed calendar recurrence exceptions, overrides, and drags across clock changes; kept Ask chat streams, attachments, approvals, dates, and undo tied to their conversation; guarded held keys, shell focus, and card grading handoffs in Study; and hardened desktop engine recovery and installed CLI startup.

## 3.8.18

- **Notebook & Etudex Tonal Sheet drawers:** redesigned the Notebook and Etudex drawers with the Tonal Sheet layout across docked and hover-peek modes, added an Active section for running and open-tab chats with dynamic time-window grouping, simplified the collapse control and chat rows (hover timestamps and deduplicated consecutive agent avatars), adapted the Etudex agent roster and Notebook quick-create tiles to drawer width, and replaced the Library sidebar glyph with a layered flashcards deck icon.
- **Screen startup, Home/Stats & heavy Ask chat performance:** sped up screen startup and Home/Stats queries with shared per-request deck read snapshots, cached `/api/stats` and per-deck FSRS recall engines, and lightweight `/api/study/due-badge` and `/api/collection/activity` endpoints; added opt-in compact Ask history (`?compact=1`) with on-demand work disclosure, lazy widget mounting, and a placeholder while HTML sandboxes load so tall frames no longer displace replies; and windowed offscreen Library rows and wide Settings sections while coalescing auto-sync boot pulls and preloaded lazy routes.
- **Study reliability, ACP/MCP & website updates:** guarded stale card handoff callbacks after rapid Undo and rating actions (with a new Bombadil UI fuzz harness), sent the ACP rendering guide once per retained Ask session, slimmed MCP tool discovery with `structuredContent` and guarded batches, added an Oxlint lint gate and repo invariant tests to CI, and updated `etude.study` with streamlined top navigation and Ko-fi support placements.

## 3.8.17

- **Market top bar polish:** aligned the Market heading, search pill (with `/` shortcut hint and full-pill focus), utility actions, tabular count badge, and editorial underline category rail across desktop, tablet, and phone while keeping the hero carousel and shelves intact.
- **Card types gallery upgrade:** moved Import and New type inline with the editorial heading (keeping New type as the sole primary accent CTA), introduced underline scope tabs and a neutral grouping control, refreshed matte specimen cards with hairline-separated previews and clean metadata footers, and fixed mouse swipe scrolling cancelling native drag-and-drop in Folder view.
- **Archive upgrade:** integrated Sort and Select into the editorial header bar, replaced flat bars with 24-tick recall meters, added two-line deck titles and clean fallback artwork, and redesigned the Archive detail drawer and phone sheet with a refined forgetting curve and hairline vitals.
- **Home agenda clock:** passed the reference clock to the agenda builder when assembling the upcoming timeline on Home.

## 3.8.16

- **Ask & Etudex empty state:** restored the decluttered One Question empty chat layout (68 px agent coin with primary accent ring, single centered prompt, and quiet dot-separated starter links below the composer) with updated translations across all 18 locales.
- **Agent coin wrap-around:** skipped unconfigured profiles when cycling via the empty-state agent coin or banner so clicking past the last configured agent wraps smoothly back to the first ready agent instead of opening the AI setup launchpad.
- **Settings profile header:** restored the full-bleed banner, overlapping profile picture, inline editable display name, and live sync status at the top of Settings across desktop, split, and phone layouts while keeping Study first.

## 3.8.15

- **Desktop packaging fix:** bundled `skill/` and the Etudim widget CSS/runtime modules (`web/src/lib/widget-ui-css.ts`, `web/src/lib/etude-widgets-runtime.ts`) into packaged desktop installers and added a packaged skill smoke check.

## 3.8.14

- **Direct-entry onboarding & frictionless no-AI flashcard composer:** redesigned the Day-1 experience so new users can build and review real cards immediately without configuring AI, added guided card, cloze, image-occlusion, and paste-list editors with scoped first-review queues, removed automatic tutorial deck imports, and refreshed the early-user invite card.
- **Home, Stats & Browse redesigns:** upgraded Home with the Morning Desk collector deck fan, MiniMonth calendar, and Notebook preview shelf; rebuilt Stats on an open editorial canvas with tick recall scales and refined charts; and redesigned Browse with a catalogue layout, recall tick meters, and a split inspector.
- **Deck skins & customizable sidebar:** added optional deck skins featuring 12 muted engraved styles, 20 stylized artworks, and custom image upload across all 18 locales, alongside customizable desktop sidebar ordering, labels, and spacing with separate Notebook and Etudex rooms.
- **Local ACP agent detection, Etude Tutor & CLI/MCP controls:** added one-click desktop local agent auto-detection and ACP connect in Etudex and Settings, shipped the optional `etude-tutor` skill, `Etudim` tool, MCP prompts/resources, and `home`/warmup CLI controls, and fixed Ask agent coin interactions and warm ACP session deduplication.
- **Notebook, Calendar & performance optimizations:** added interactive image resizing, free-crop, 1:1 pan, flexible column widths, resizable math/code/callout blocks, refined Calendar popovers, folding origami crane loading screens, and faster server/web performance via optimized SQLite queries, gzip, GPU-composited sidebars, lazy Ask tabs, and route code-splitting.
- **Hardening & website redesign (`etude.study`):** hardened security guards, CSP, Electron frame isolation, FSRS scheduling, CRDT/OPFS sync, and 18-locale parity, and redesigned `etude.study` across desktop, tablet, and mobile with interactive demos, rotary theme dial, and Market preview.

## 3.8.13

- **New Home screen (`/start`) & local study summary engine:** added a unified open-canvas Home screen across desktop, web, and mobile powered by a local `/api/home` summary engine, featuring a single-click session hero and progress tick bar, keyboard-hinted utility bar (`N`, `C`, `Ctrl/⌘+J`), non-destructive FSRS backlog spreading with undo, a 15-card warmup study queue, real pinned and recent Notebook previews, dwell-based visit tracking, sidebar preset migration, and English and Brazilian Portuguese translations (with 18-locale key parity).
- **Onboarding, Market & Ask polish:** added an empty Library launchpad, `?filter=free` Market filtering, refined onboarding copy, Ask starter chips, and mobile Home navigation (split floating dock, omni-search drawer, and `/ask` exit chrome).
- **Website overhaul (`etude.study`):** redesigned the English and Brazilian Portuguese landing pages with a refreshed practice desk, interactive FSRS memory demo, upgraded mini-games, a live workspace preview mirroring Etude's modern Home UI and themes, and a revamped Market gallery.

## 3.8.12

- **Ask live-markdown composer & fullscreen editor mode:** upgraded the Ask prompt input to Etude's live CodeMirror 6 Markdown engine (inline formatting, headings, lists, code blocks, callouts, and live KaTeX math as you type), added an automatic expand button and `Ctrl/⌘+Shift+E` shortcut for a distraction-free centered fullscreen editor with floating glass controls, and wired mobile-friendly keyboard and touch handling across desktop, web, and mobile.
- **Ask `/btw` side chats, message editing & background task tracking (#211, #212, #213):** added `/btw <question>` to spin up a context-aware side chat beside an active or idle conversation without interrupting it, copy/edit actions on your own messages that rewind the thread cleanly, and incremental tracking of Claude Code background commands, watchers/monitors, and async subagents.

## 3.8.11

- **Eliminated desktop/browser infinite loading hangs (HTTP/1.1 connection pool starvation):** multiplexed live agent turns, external-agent background tasks, and window remote view commands over a single zero-dependency RFC 6455 WebSocket (`/api/ws`) per window with safe non-blocking HTTP fallbacks, keeping Chromium's 6-connection HTTP/1.1 pool completely free even with many open chat tabs, multiple windows, and parallel streaming replies.
- **Command palette & Notebook responsiveness:** added stale-while-revalidate caching and request abort/timeout handling to the command palette (`Ctrl/⌘K`) so matched commands and pages render immediately instead of blocking behind "Loading your decks…", added in-flight guards to Notebook tree/folder and chat-list pollers, consolidated server background-task polling into one batched pass, and skipped server view polling in serverless browser/mobile builds.

## 3.8.10

- **Etude AI onboarding, default model & Free-tier polish (#207, #208, #210):** set the default hosted Etude AI chat model to `meta/muse-ember-1.1`, added a highlighted **Etude AI (recommended)** onboarding path with integrated account sign-in, hid raw credit counts on the Free tier while surfacing a compact out-of-quota toast linking to Plans in Settings, and added an end-of-setup Settings note and desktop/web community invite step.
- **Web app storage check (#209):** checked browser private storage (OPFS) before starting the web core so Firefox private windows and browsers with blocked site data show a clear explanation instead of cascading storage errors.
- **Mobile App Store billing, StoreKit restore & native export polish:** discovered StoreKit-linked Market decks directly from public server metadata, restored both non-consumable decks and Sync subscriptions cleanly (with instant account cache invalidation and unfinished transaction settlement on sign-in), exposed prepaid AI credit packs on free accounts under **Settings → Account & Sync**, and routed mobile backups and exports through the native Share Sheet.
- **Mobile UI & AI consent hardening:** enforced explicit per-provider AI consent on speech-to-text, text-to-speech, Etude AI onboarding, and custom remote hosts (with full review and withdrawal in **Settings → AI grading**), hid desktop-only sidebar/harness/local-server controls and external purchase/coupon links on native mobile apps, redirected phone `/agents` cleanly to `/ask`, removed the Notebook empty-state beta note, and allowed `capacitor://localhost` in card frame `base-uri` CSP while preserving strict sandbox isolation.

## 3.8.9

- **Seamless Ask widget UI & full-width auto-height:** stopped declarative widget specs from locking the outer iframe to their inner canvas height (eliminating clipped controls and inner scrollbars), removed the 640px width cap so widgets fill the chat/note column edge-to-edge, matched Manim WebGL2 canvas backgrounds seamlessly to the active theme's `--background`, and refreshed default widget chrome with Etude pill segmented tabs, filled `--primary` range sliders, rounded matte control docks, and zero stacked horizontal borders.
- **Reliable Computer Modern & inline math formatting:** inlined KaTeX Computer Modern `.woff2` fonts in the Widget UI Kit (plus CORS headers on static font assets) so opaque sandboxed iframes always load real Computer Modern instead of falling back to system serif, and formatted inline equations, subscripts, superscripts, primes, and SVG axis ticks (`10^6`, `log10`, `f'(x0)`, `z = a sin(kx) cos(ky)`) cleanly across all widget kinds.

## 3.8.8

- **Zero-setup declarative Ask widgets & Manim-TS WebGL2 engine:** added built-in declarative JSON widget rendering across desktop, web edition, and mobile (`tree`, `graph`, `plane`, `trace`, `plot`, `surface3d`, `equation`, and `manim`), pairing a lightweight lazy runtime for trees, DAGs, code traces, and charts with an on-demand Manim-TS WebGL2 runtime featuring GPU Bezier curves, interactive 2D planes and sliders, offline MathJax vector equation morphs (`TransformMatchingTex` + `FlashAround`), and interactive two-pass translucent 3D surfaces (`Surface3D` + `SurfaceMesh`) with automatic dark/light theme sync and `widget_ui` schema validation.
- **Frameless Widget UI Kit refinement:** flattened nested card surfaces automatically, tightened `.ew-frame` / `.ew-tabs` / `.ew-props` editorial spacing, and aligned light and dark contrast tokens.
- **Study queue & tall card ergonomics (#205, #206):** included learn-ahead learning cards in the Study remaining count and pinned card questions to the top while scrolling tall flashcards.

## 3.8.7

- **Study header back button polish:** replaced the elevated pill back button in the Study header with a flat, borderless ghost control that aligns cleanly with the subdeck breadcrumb and action icons across desktop and mobile.
- **Notebook tab scroll preservation:** preserved per-pane scroll and viewport positions across tab switches for Markdown/rich notes, CodeMirror files, PDF notes, Kanban boards, Excalidraw canvases, and screen tabs without jumping on remount.

## 3.8.6

- **Collection-wide FSRS & study defaults in Settings:** expanded **Settings → Study** with configurable collection defaults for desired retention, learning/relearning steps, new/review ordering, sibling burying, `New cards ignore review limit`, leeches, max answer timer, and card audio autoplay (all cascading to decks without overrides and indexed in Settings search).
- **Review screen & accessibility controls:** added toggles in **Settings → Study** for showing next review intervals on rating buttons, showing remaining card counts, live elapsed card timer, Spacebar/Enter answer gating, interrupting audio on answer, and minimal review chrome, plus a **Reduce motion** (`System` / `On` / `Off`) control in **Settings → Appearance** and the `R` audio replay shortcut.
- **Easy Days, Load Balance, Leeches, Today-only limits & FSRS history filter:** added per-weekday **Easy Days** (`Normal` / `Reduced` / `Minimum`) and **Load Balance** in Deck Options (with deterministic Sync replay & reschedule support), **Today only** temporary daily limits (UI + `etude deck set/unset --today`), **Leech detection** (`Tag only` or `Suspend`, with undo restore and review toasts), `Maximum answer timer` clamping for accurate study stats, `Ignore reviews before` for the FSRS optimizer, `Newest first` / `Highest recall first` queue orders, and full CLI, MCP, Sync, and 18-locale support.

## 3.8.5

- **Default daily limits in Settings (#204):** moved global **New cards per day** (default `20`) and **Maximum reviews per day** (default `200`) into **Settings → Study → Default daily limits**, wired through `etude settings`, `/api/defaults`, Sync, and all 18 locales so every deck without its own override or preset inherits your collection defaults automatically.
- **Offline 18-locale Ask typing suggestions:** added a native offline spelling and diacritic corrector to the Ask composer with 14 compact dictionary packs, per-language controls in Settings, and inline Tab-accept suggestions.
- **Notebook, sidebar & motion polish:** aligned Notebook page header breadcrumbs, addons, and vertical rhythm; cached opened Notebook tabs and displayed `.etude` page titles in tabs; preserved sidebar flyout menus over nested menus; capped zoomed chat height; and added smooth Genie-shrink animations and hover-reveal query rail transitions.
- **Website & docs:** expanded learner Q&A and AI discovery guides on `etude.study` and centered FAQ toggle icons.

## 3.8.4

- **Clean Ask KaTeX copy-paste & Reply quoting:** copying rendered math from Ask messages now extracts clean LaTeX from KaTeX annotations instead of duplicated visual spans, and selecting text in an Ask reply surfaces a Reply action that quotes the selection cleanly into the composer.
- **Built-in Widget UI Kit & `widget_ui` MCP guide:** every Ask widget iframe and embedded web portal now receives Etude's `--ew-*` design tokens, `.ew-*` component classes, and 3-tier typography system (Inter UI chrome, Computer Modern `.ew-math`/`.ew-var`/`.ew-tuple` math, and monospace code) automatically with zero imports, alongside the read-only `widget_ui` MCP tool and `etude_help("widget")` guide.
- **UI, CI & community polish:** tightened Notebook and Ask chat tab corners to squarish rounded rectangles, eliminated a jsdom `MutationObserver` timer race in `card-dock.test.ts`, and added `CODE_OF_CONDUCT.md`, `ACCESSIBILITY.md`, and structured GitHub issue templates.

## 3.8.3

- **Static Ask chat tabs & widgets:** kept background Ask chat tabs mounted in their Notebook panes and side panel so embedded widgets no longer reload or jump into view on tab switches, preserved each chat's scroll position when returning to the same conversation, ignored hidden `0px` resize reports, and cached widget heights and file HTML for instant remounts.
- **Reliable Notebook list shortcuts:** caught DOM-inserted and fast-batched bullet (`- `, `* `, `+ `) and ordered (`1. `, `1) `) list prefixes after Return (such as Wayland/IME typing) alongside to-dos, while leaving paste, `Ctrl+Z` undo, deletions, and inline code untouched.
- **UI & Settings polish:** eliminated 8-bit gradient and dark shadow banding, prevented stroke-overlap brightening on translucent icons, moved sidebar nav icon hover animations onto GPU-composited layers with smooth cubic-bezier spring timing and zero exit delay, kept the Ask top scroll fade below the Notebook split-pane divider, deduplicated/cached Settings boot requests while keeping the Settings page mounted across data bumps, and fixed a Windows CI cleanup race in the batched Hermes tasks test.

## 3.8.2

- **Faster Notebook portals & embedded canvases:** web portals now verify their server stamp before refetching on window focus/visibility changes (preserving iframe identity when unchanged) and lazy-load off-screen widgets as you scroll near them, while off-screen embedded canvases pause background polling until scrolled into view.
- **Batched Ask chat list background-task check:** `GET /api/agent/conversations` now inspects live background tasks across conversations in a single batched pass instead of per-conversation lookups, removing periodic server stalls on large chat histories.
- **Ask & Sync shown-file resilience:** preserved shown file pointers across Sync and surfaced real filenames when a shown file fails to load.

## 3.8.1

- **Unified `Ctrl/⌘K` command palette:** redesigned the finder into a single palette searching decks, Notebook pages, plugins, and commands simultaneously without requiring a `>` prefix, with clickable `All` / `Decks` / `Pages` / `Commands` scope tabs (`Alt+1–4`), shortcut keycaps, direct Plugins access, plugin quick actions above the fold, and ARIA combobox accessibility.
- **Interface Studio enabled by default:** bundled **Interface Studio** is now pre-installed and enabled automatically on first open via a one-time tombstone (`default_plugin:interface-studio`), respecting explicit uninstall or disable choices across reopens.
- **Website, docs & discovery polish:** added onboarding, UI customization, and local-ownership documentation across `etude.study` (EN and `pt-BR`), comparison pages, `/llms.txt`, FAQ, and `README.md`, shipped multi-resolution raster favicons (`favicon.ico`, `48x48`, `192x192`, `apple-touch-icon`, `icon-512`), and linked Wikidata (`Q142410076`) and AlternativeTo in structured `Organization` metadata.

## 3.8.0

- **Local-first Calendar & unified Agenda:** added a full local SQLite Calendar (`/calendar` and `/agenda`) with Day, Week, Month, Year, and Agenda views, drag-to-create/move/resize, overlap column packing, RFC 5545 `RRULE` recurrence with scoped `this`/`following`/`all` edits, `.ics` import/export, live time indicator, container-query responsive layout for split panes and mobile, `etude calendar` CLI commands, and `calendar_read`/`calendar_write` MCP tools.
- **UI customization plugins & Interface Studio:** plugins can now declare sanitized CSS (`ui.style`), declarative layout overrides (`ui.layout`), and full plugin screens (`ui.screen`) with fullscreen support, Safe Mode (`Ctrl+Shift+Alt+0` or `?safe-ui=1`), the bundled **Interface Studio** starter plugin, and the `plugins_info` MCP tool.
- **Customizable sidebar, workspace presets & onboarding:** right-click sidebar items to hide, reorder, or reset navigation; save and switch workspace presets via UI, `etude view`, and MCP; and choose a tailored setup in the redesigned multi-audience onboarding flow.
- **Ask & Notebook polish:** added the Ask query-navigation dot rail for jumping across prompts in long threads, fixed Ask work-folding so partial replies before tool calls stay visible, added tri-state partial to-dos (`[~]`) in Markdown and rich Notebook pages, tightened the selection toolbar radius, and enabled Ask chat sync with preserved remote settings on first sync.
- **Documentation portal (`etude.study/docs/`):** launched the full user and developer documentation portal with 3-column navigation, `⌘K` client-side search, live auto-generated per-group CLI references, companion `.md` mirrors on every page, `/llms-full.txt`, `/docs/sitemap.md`, and structured JSON-LD.

## 3.7.1

- **Ask composer layout:** redesigned the Ask composer into a cleaner two-tier layout — a full-width prompt card with attach, agent, model, voice dictation, and send inside, and a quiet session status rail underneath for harness, reasoning effort, mode, and working folder with horizontal scroll, edge fade, and pinned permission and context indicators.

## 3.7.0

- **Per-chat working folder for Ask agents:** choose or enter a specific local working directory per conversation with external ACP agents via the new composer folder picker (native OS picker on desktop, manual path input, recent folders, and open Notebook folders), session details display, `--cwd` on `etude agent ask`, and `etude agent cwd`.
- **Ask inline Markdown & LaTeX answer cards:** render rich inline Markdown and KaTeX math answer cards directly inside Ask replies.
- **In-app feedback reporting:** report issues with Market cards, bugs, or feature ideas directly from Study, Settings, and the `etude feedback` CLI command.
- **Local-folder notes, canvases & exports:** added CLI and MCP support for local-folder notes and batch canvas edits, live reload for embedded canvases without phantom saves on mount, sanitized disk note titles for native and web files, and server token attachment on raw folder file and export URLs.
- **Adaptive level-check gating & Telemetry v2:** gated adaptive level-check cards until all cards in the level have been seen and are ready, and added structured Telemetry v2 usage tracking across web, desktop, mobile, and programmable decks.

## 3.6.1

- **Windows reserved port fallback:** the desktop app now falls back to another free port when Windows reserves the default port (`4610`, e.g., for Hyper-V, WSL, or Docker) with `EACCES`, and shows the actual error line instead of a stack frame (`at emitErrorNT`) on startup failure.
- **Ask agent parity & local-model preload:** added slash commands, mode picker, live plans, file diffs, conversation compaction, and agent working folder selection in Ask; turned the context ring into a live local-model preload and prefill ETA indicator; added contextual welcome messages by holiday, weekday, and time of day; and stamped the page CSP nonce on sandboxed `HtmlFrame` scripts in Ask and Notes.
- **Market sorting, shared links & Settings:** added Market sorting (most downloaded first by default), fixed shared links so first-time visits open directly at the linked target, and placed Account above Sync when signed out with a single email sign-in flow.
- **Site & docs:** added comparison pages, sitemap, `robots.txt`, `llms.txt`, and JSON-LD to `etude.study`, plus a side-by-side comparison table in the README.

## 3.6.0

- **Direct API & local AI providers:** added native Direct API providers (Anthropic, OpenAI, Gemini, Groq, DeepSeek, xAI) and local OpenAI-compatible model providers alongside OpenRouter and ChatGPT across Ask and AI grading.
- **Multi-provider & local offline voice dictation:** expanded desktop speech-to-text with local offline `voxtype`, Groq, OpenAI, and Gemini Direct API backends in addition to OpenRouter, tightened waveform pill spacing, and refined the dictation setup modal and monochrome glass toast actions.
- **Market & Browse flat matte redesign:** updated Market to an App Store-style layout with ghost-pill controls, seamless spotlight cards, opaque navigation arrows, showcase preview caching/prefetching with 1-up loading skeletons, and no horizontal dividers; aligned Browse to the same flat matte layout and synced screen-tab routes cleanly with the router.
- **Compact Library deck tree & starter shelf:** redesigned desktop Library and subdeck rows into compact single-line rows with right-aligned metadata, tabular counts, typographic depth hierarchy, chevron-only hover highlights, and no tree elbow lines; added a compact starter session card and onboarding shelf in Library, and tightened Notebook sidebar tree margins and nesting.
- **Ask AgentCoin & popover motion:** clicking the empty-state agent avatar spins it like a coin with pointer-tracking tilt to cycle agent profiles (with stabilized rapid-click spins and debounced control warming), and added liquid-spring morph animations and scrollbar alignment to Ask popovers.
- **Settings, Desktop branding & Docs:** grouped Settings → Sync status, plan quotas, encryption, and account into clear rows; updated desktop starting and error pages to Origami Tsuru branding; launched the redesigned dark-first `etude.study` website with interactive card showcases, mini-games, and tour player; and refreshed README desktop and showcase card screenshots.

## 3.5.5

- **macOS microphone prompt & avatar ring:** allow `"not-determined"` macOS microphone status and `"unknown"` mediaType in Electron's permission check so the native macOS microphone prompt fires on first click; added a crisp primary accent ring around the enlarged empty-state agent avatar.

## 3.5.4

- **Copy & Read aloud on desktop:** added monochrome **Copy response** and **Read aloud** (OpenRouter TTS via `/api/agent/tts/models` & `/api/agent/tts/speak`, plus built-in device voice and a Liquid Glass voice/model setup dialog on right-click or first use) under every assistant reply.
- **Ask & tab polish:** made the user message launch animation one-shot so switching tabs never replays it; enlarged the empty-state agent avatar (`72px`); switched split-pane drop-zone previews to a smooth critically-damped curve (`cubic-bezier(0.22, 1, 0.36, 1)`) with zero rebound overshoot.

## 3.5.3

- **Desktop microphone permission:** allow audio-only microphone access for Etude's own top frame in Electron (requesting native macOS microphone permission via `systemPreferences.askForMediaAccess`), and add `com.apple.security.device.audio-input` and `NSMicrophoneUsageDescription` to the macOS bundle so voice dictation works inside the desktop app.
- **Secondary sidebar morph:** cross-morph the Notebook and Agents secondary drawers in place with directional spring glide and optical blur instead of remounting when switching between them.
- **Instant chat switching:** removed the bouncy `agent-rise` entrance animation when switching between agent chats and tabs, also fixing the brief horizontal avatar shift caused by transient scrollbars on empty chat tabs.

## 3.5.2

- **Desktop voice dictation (OpenRouter STT):** wired the Ask composer microphone to real `MediaRecorder` 16 kHz WAV recording and `/api/agent/stt/transcribe` (matching mobile), with a live scrolling 36-bar waveform pill (`×` cancel, `■` stop to composer, `↑` instant send) and an OpenRouter STT model & API-key setup modal.
- **Ask composer & steering:** show `Steer <Agent>…` while a reply is streaming, keep the **Thinking Level** picker usable during streaming (queueing the change to apply as soon as the turn finishes), and clear pre-chat control picks once consumed so subsequent changes never snap back.
- **Notebook & sidebar polish:** widened the Notebook start-page search bar (`760px`) to match the action row below and removed its drop shadow on dark themes; fixed the running-reply spinner and pin icon overlapping `···` on hover in the chat sidebar.

## 3.5.1

- **Ask empty state & passive composer:** redesigned the blank Ask chat screen with a centered Quiet Presence layout (display sans heading, subtle avatar glow, centered composer, and three borderless quick actions below) and replaced the passive agent pill with an inline **Thinking Level** picker, microphone dictation button, and idle send button.
- **Sidebar & Agents polish:** clicking **Notebook** or **Agents** navigates directly to each screen's main page while hover opens its secondary drawer; fixed the active agent checkmark overlapping `+` on hover, rounded the collapsed rail profile highlight, and put deck counts on the left with concentric activity rings on the right in Library.
- **Chat switching & notifications:** switching chat tabs or conversations now stays pinned to the bottom as media settles and keeps empty composers passive by default; added a top-right close (`×`) button to all toast notifications.

## 3.5.0

- **Desktop UI overhaul & Origami Tsuru branding:** refreshed the entire desktop app with the Midnight default palette (`#7db0b3` accent), Origami Tsuru app icon and lowercase `etude` wordmark, redesigned Library activity rings, tabbed Stats readiness dashboard, sliding-lens Market navigation, clean sidebar icon hover animations, and collapsible Notebook breadcrumbs.
- **Notebook & Agents drawers:** hovering **Notebook** or **Agents** opens a floating glass peek below the tab strip protected by a safe-triangle corridor (switching smoothly between the two without closing on diagonal sweeps); clicking docks either drawer side-by-side without overlapping tabs, with a draggable right-edge resize handle remembered across sessions.
- **Fluid desktop motion & shortcuts:** added smooth Notebook tab open/close animations, morphing split-pane drop zones, `⌘/Ctrl+1–9` tab switching across panes and web tabs, a unified morphing composer action button, a compact morphing background-tasks orb, and smooth animated folds for chat Thoughts and tool steps.
- **Renderer performance:** switched folded chat Thoughts and tool steps to lazy-mounted animated folds (cutting DOM nodes by ~96% in long conversations), coalesced SSE streaming and drag/resize updates to display frames, memoized chat turns and sidebar rows, shared media listeners with lazy image decoding, and removed idle GPU blur layers.
- **18 languages:** full internationalization runtime, locale picker, formatters, and catalogs for English, Brazilian Portuguese, and 16 additional languages.
- **Study, Sync, Agenda & Ask upgrades:** added `.ics` export for Agenda deadlines, independent **Bury review siblings** deck option, passwordless Sync option and password change in Settings → Sync, upgraded native Ask charts (splines, area gradients, tooltips, combo, horizontal bars), local `file://` links in Ask, and the redesigned `etude.study` website with auto-locale routing.

## 3.4.2

- **ChatGPT sign-in UX:** replace terminal-command auth errors in the UI with a clear re-authentication prompt and inline **Sign in with ChatGPT** button across Ask, Study, Settings, and Onboarding, plus **Cancel** and **Reopen sign-in** controls (`POST /api/chatgpt/cancel` and `restart` support) for in-flight sign-ins. CLI commands keep their terminal hint.

## 3.4.1

- **Study tab scroll:** keep the bottom action bar pinned inside desktop Notebook Study tabs while scrolling tall cards and retry banners, routing programmatic scrolling, glide transitions, and leaving-card positioning through the tab container.
- **Hosted Etude AI & Sync plans polish:** display hosted AI test cost in credits (not USD) and refresh the balance immediately after running a test; align `monthlyTotal`/`monthlyQuota` wallet fields and string/object `models.chat` across Settings and Ask Etude; add a **Plan and AI credits** card in Settings → Account and an inline **Change plan** control in Settings → Sync.
- **Onboarding:** remove subscription plan selection and checkout from first-run onboarding so new accounts start on the Free plan by default and can subscribe anytime in Settings.

## 3.4.0

- **Etude AI & Sync plans:** added the hosted Etude AI provider, tiered Sync storage plans, and prepaid AI credit packs.
- **Agenda:** view all deck exam deadlines and Kanban card due dates together in one read-only Agenda view (page, API, and `etude agenda list`).
- **Notebook Pseudocode mode:** code blocks now support a Pseudocode mode (`/pseudocode` or language picker) with numbered lines, inline KaTeX math (`$...$`), click-to-edit lines, and keyboard navigation.
- **Notebook reliability & polish:** serialized autosaves with automatic background retries to eliminate self-409 duplicates and stuck "Saving…" states, fixed Excalidraw/resize/embed/Kanban/occlusion coordinates under pane zoom, kept table row/column controls steady across hover gaps, preloaded ancestor directories when opening disk notes, scoped split-pane `/image` inserts to the active editor, gated read-only shared notes across editors/Kanban, and improved PDF memory cleanup and resize performance.
- **Security & stability hardening:** enforced strict JSON MIME and same-origin (`Origin: null`) checks on local mutating APIs, moved plugin and course Content-Security-Policy enforcement into HTTP headers, tightened `agent-guard`/MCP file-access rules and manifest hashing (`pluginHash`/`courseHash`), fixed SQLite transaction recovery on `SQLITE_BUSY`, empty Sync snapshot rejection, shared-folder missing-key cursor handling, 2FA re-auth loops, card preference promise cycles, Market comment/block requests, serverless Courses, and browser-worker SSE cancellation.
- **Desktop updater:** initialized the desktop updater before boot, checked releases in link/system mode, and opened update downloads externally.

## 3.3.0

- **Courses:** import standalone HTML or Course Kit packages (`course/1`) into your Library alongside decks, run them in a sandboxed viewer with live Etude theme and accent sync, save progress locally per collection, publish and install courses on the Market, and manage them with `etude course`. Embedded HTML blocks in Notebook pages now receive live theme updates without reloading.
- **Desktop screens as tabs:** Library, Browse, Stats, Archive, Market, Settings, study sessions, deck pages and courses now open as tabs inside the Notebook's panes on desktop (Ctrl/⌘-click or middle-click opens a new tab, Shift+Ctrl/⌘-click opens to the side, and right-click picks where to open). Fixed bottom margin gaps and pane-zoom height scaling across Library, Browse and Courses.
- **Agents & Ask chat sidebar:** clicking **Agents** in the sidebar opens directly into a clean chat tab with its own collapsible chat list (`≡`), keeping existing chats open while you switch to Library or Notebook. Simplified the chat sidebar layout (seamless edge, header actions, tucked zero-chat agents, bottom scroll fade) and fixed the Agents settings button to jump straight to Settings → AI → Agents.
- **Library zoom alignment:** scale deck-tree connector elbows, drag-drop indicator lines and dragged deck labels by CSS zoom so they stay aligned under app and pane zoom.

## 3.2.1

- **Web edition & Market covers:** fix `Unknown encoding: base64url` in the browser crypto shim so Market cover images load on `etude.study/app`, and make canvas element IDs browser-safe.
- **Sync & Market checkout:** open payment tabs synchronously on click so browser popup blockers don't block Polar/Stripe checkout, show a direct **Open checkout** fallback link while waiting, and show Etude Sync pricing (and free folder/self-host options) before sign-in in Settings → Sync.
- **Notebook:** fix an infinite render loop in the Notebook tab bar overflow check that could pin CPU usage.
- **Global zoom & dark themes:** add app zoom controls in Settings → Appearance (50%–200%, synced with desktop zoom shortcuts) and drop ambient shadows on Ask and Notebook start surfaces in dark themes.
- **Web MIDI in cards:** bridge non-sysex Web MIDI from the host page into sandboxed card and embed frames.
- **Market:** decks in a grid, cover title overlays across tiles and galleries, desktop/phone gallery screenshots, and ETag revalidation for redrawn covers.
- **Ask Etude:** first-class Claude Code, Codex and Gemini CLI harnesses with steering, conversation-scoped background tasks bar, and clean handling when an external agent CLI isn't installed on `PATH`.

## 3.2.0

- **Adaptive drills hold steady.** A card type can say what score passes (`passAt`, such as 4 stars in a typing test). Adaptive decks then judge every run by it and predict the chance of passing, so a run picked to fit you passes about as often as the deck's target success, instead of about half the time; cards get held, levels open and the pace stops sinking. Placement probes and quick checks show a version of the usual difficulty on drills too, the pace holds a drill's young runs to the target success instead of the desired retention, and deck options have a **Target success** field.
- **Notes is called Notebook**, and it grew a lot.
  - **Sharing:** right-click a folder or page → Share…, type someone's email and pick Can edit or Can view. They get an email and a card at the top of their Notebook; once they accept, the folder shows up in their tree and edits go both ways within seconds, two people's edits to different blocks merge, and an open page shows the other person's cursor. You see who's in a shared folder, where, and who changed each page last. It's end-to-end encrypted with no setup: every device makes its own keys, each shared folder has its own key, and the server only ever stores ciphertext (not even the folder's name). It works without a Sync plan. Viewers get read-only pages; removing someone changes the key; stopping sharing or leaving keeps a private copy. The Share button is a lock while a page is only yours and a people icon once it's shared.
  - **Kanban boards**, like Trello: /kanban in a page or New kanban anywhere. Filters by text, label and due day, drag cards and columns, column colours, limits and done columns, and each card opens a sheet whose body is a real page. A board exports as Markdown that Obsidian's Kanban plugin opens.
  - **Web files and portals:** your own HTML, CSS and JavaScript (sandboxed) opens full with its code beside it, and a portal shows a web file, a canvas or a board inside any page (/portal).
  - **To-dos feel good to tick:** a bounce, a ring and a line across the text, parents tick when their last sub-item does and show n/m, Ctrl/⌘+Enter toggles, with a soft marimba note on each tick and a kalimba run when a list is done (Settings → Appearance → Sounds).
  - **Blocks:** every list item has its own grip; select across lines to indent, outdent (Tab, Shift+Tab), move (Ctrl/⌘+Shift+↑/↓) or drag several blocks at once. The / menu shows a small picture of each block, in your accent colour.
  - **Outside edits arrive live:** a page changed elsewhere (the CLI, an agent, another window) merges into the open editor block by block instead of being overwritten.
  - **Sync carries your Notebook:** pages, folders, canvases, boards, PDFs and files reach every device of your account, encrypted like the rest. Shared folders keep their own merge.
  - **Find and replace in a page:** Ctrl/⌘+F finds (match case, Enter and Shift+Enter to move), Ctrl+H (⌘+Shift+H on a Mac) replaces one match or all of them in one undo step, keeping their formatting. Also in the page's ⋯ menu. Ctrl+H works in code and Markdown files too.
  - **Delete a page for good:** right-click → Delete… (or several selected), asked first, with the pages inside it. Archive still keeps them.
  - Canvas: Excalidraw's style panel waits behind a swatch button beside the ☰ menu instead of covering the drawing. The tab bar takes the page's colour.
- **Talk to your own agents in Ask.** Settings → AI → Agents has one card per agent, Minimi first, each with a picture, a corner body and a personality. A brain is a model (ChatGPT, OpenRouter, Custom) or an agent on your computer over the Agent Client Protocol: Hermes, Antigravity (`agy acp`), Gemini CLI, Claude Code, Codex or any command. Etude starts it, hands it your open collection, streams its replies and tool steps, supports mid-turn Steer (both Hermes `/steer` and Antigravity concurrent prompts), shows live background processes running after a turn ends, and shows permission requests as buttons. External profiles can also switch between **Hermes** and **Antigravity** harnesses right in the chat box.
- **Plugins (Desktop & Web).** Sandboxed extensions with explicit, revocable permissions, strict Content-Security-Policy (`connect-src 'none'` unless `net:<host>` is granted), isolated storage, `etude plugin` CLI, Settings → Plugins, Market support, and **Pomodoro** shipped as the first free bundled plugin.
- **Deck Home & replayable card progress.** Any deck or subdeck at any depth can define its own Deck Home (built-in catalog or sandboxed `home.html`), and cards receive `etude.progress` and `etude.record()` for replayable scheduler state.
- **Activity (opt-in).** Local-only time and typing stats per page, file, chat and screen, shown in Stats (off by default, never synced, controlled in Settings → Privacy or `etude activity`).
- **Desktop remote mode.** Point the desktop app at another computer's Etude (`remote` in `desktop.json` or `ETUDE_REMOTE`) with automatic local fallback, plus cross-machine `etude view`.
- **LaTeX cloze fix (#50).** Cloze blanks inside inline and display LaTeX formulas now render as interactive inputs instead of `ETUDEBLANK0X`.
- **Security hardening.** Closed Ask Etude and MCP local-file and user-only command guard gaps, added symlink containment and pre-write dotfile checks in local folders and folder sync, prevented share invite root collisions, hardened rich widget URL/origin checks, and added `nosniff` / `sandbox` headers.
- **Notebook for agents:** `etude mcp` serves your notes to Claude Code, Codex, Cursor and other agents (Settings → Desktop app → Use with an AI agent has the lines to paste). Notes can be found by path or the start of their id, and `etude note patch`, `append`, `block`, `canvas` and `kanban` change them the way you would in the app, keeping portals, columns and colours.
- **Prerequisites:** a deck can hold new cards until the concepts they need (`needs::` tags) are mastered (`concept::` tags), and bring them in in order. Stats shows the concept map, Study shows the locked cards and what unlocks them, and `pack check` warns about needs nothing teaches.
- **Sidebar in three modes:** Ctrl/⌘+[ folds it to its icons, Ctrl/⌘+] opens it wide, Ctrl/⌘+< switches between the icons and no sidebar. Etude has its own right-click menu.
- **Minimi:** right-click him → Resize (60% to 250%, saved per device). From Dec 1 to Jan 6 he wears a Santa hat and scarf, reads a book in the corner and looks up when you point at him, with an optional garland, glow and snow (Settings → Appearance → Holidays).
- **A refunded or disputed deck leaves your collection:** its cards, their history, its own card types and its pictures go, instead of staying there suspended. Buying it again installs it afresh.
- Browse: the fields stay put when you start editing a card and when you save it; the "Showing your unsaved edits" note no longer pushes them down.
- **Typing an answer on a phone:** a card with one field to type in has it at the bottom of the screen, where Check was, in Etude's purple with Check inside it, so it's always in view; a hint too long to fit sits just above it. Check works with the field empty, for when you don't know. On the iPhone the field comes up with the keyboard instead of half a second after it. While you type, the card's question is pinned at the top with a button that puts the keyboard away, and its picture (a 3D model, say) fills the screen down to the field; a card without a picture shows whole from its top. This works for any card type with one field, including the maps (countries, German states), German vocabulary and short answers; a blank in a sentence, a field with a unit beside it, cards with several fields and typing games keep theirs.
- Cards on a phone: the field you type in stays on screen above the keyboard.
- Sync: uploading or downloading hundreds of media files no longer stops with "fetch failed".

## 3.1.2

- **Decks sold by Etude.** The paid Market now has decks Etude makes and sells itself, starting with Human Anatomy (3D): bought on the website through Polar, in every country, with tax handled at checkout. Creators' decks still sell through Stripe in Canada and the US.
- **Before the first download** of a deck sold by Etude, you confirm that you want it delivered now; until then you can still cancel where the law gives you that right (EU, UK). You get an email with a copy of the confirmation.
- **A refunded or disputed deck is locked:** its cards are suspended, with your progress kept, and come back as they were if you buy it again. The Market's Bought list shows it as refunded.
- **Bought decks stay out of exports,** Market publishing and selling; the export says how many items it left out.
- **Sync:** a new device starts from the vault's snapshot and pulls only what changed after it, instead of replaying the whole history, and Settings → Sync shows one plain phrase per step in a progress box that keeps its height.
- Phone apps and the web edition: a card's images, sounds and fonts load from its type's assets even when the card was made elsewhere, and media keeps syncing and showing after iOS restarts WebKit's network process.
- The folded sidebar is narrower (58 px), and Notes pages and titles no longer get spellcheck, autocorrect or automatic capitals.
- Terms, Refund Policy and Privacy Policy describe decks sold by Etude: paid decks are final sales, refunded where the law gives a right (EU and UK until the first download, Brazil within 7 days) or when something went wrong on our side.

## 3.1.1

- **The Notes tutorial comes with Etude.** The first time you open Notes, it has a Notes showcase folder: Start here and nine pages (writing basics; links, tags and the graph; math, tables and callouts; look and layout; cards in a page; code you can run, with a forgetting-curve widget and a reaction game; pictures, video and PDFs; canvases; tabs, split view and the sidebar), each ending with a short Try it yourself, plus a canvas, a PDF, two code files and six cards in Notes::Notes showcase. It's added once: archive or delete it and it stays gone. Right-click Notes → Notes tutorial (or the button on an empty Notes) adds a fresh copy any time, and so does `etude note tutorial`.
- Web edition: pictures in a page show (they could come up broken), and YouTube and Vimeo blocks play, as on the desktop.

## 3.1.0

- **Notes (beta).** A Notes tab, so your notes can live next to the cards they turn into. Pages, folders, canvases, PDFs and code files hang under Notes in the sidebar; drag them to move them, Shift+click to pick several, right-click for New page, folder, canvas or file, Import and View graph. Notes is on the computer for now: it doesn't sync yet and isn't in the phone apps.
  - **Pages** edit like Notion or Obsidian: the / menu, Markdown shortcuts, to-dos, quotes, code with highlighting, equations (`$x^2$` or a `$$` block), tables, callouts, toggles, images, two or three columns, text colours, highlights and fonts, and a ⋮⋮ handle to move any block. Each page can have an icon, a cover and its own width, font and text size.
  - **Cards in a page:** /cards puts a study block from a deck or a search in the page, graded and scheduled like Study, and /create-card writes a new card right there and lets you answer it in place.
  - **Code that runs:** Python (with numpy and matplotlib plots) and JavaScript blocks run in the page, and an HTML block holds your own widgets and mini games. Video (files, YouTube, Vimeo) and PDF blocks read in the page.
  - **Links:** `[[` links to another page (or makes it), backlinks under each page, #tags, and a graph of your pages with colours by folder or tag, forces you can tune and a timelapse of how it grew. Pages show up in Ctrl/⌘K.
  - **Canvases:** an Excalidraw board as its own note or as a block in a page, full screen, exported as PNG, SVG or .excalidraw.
  - **PDFs** open as their own notes, with the page count and zoom in the top bar and the PDF's chapters or its pages as thumbnails beside it. **Code and text files** (.py, .tex, .m, …) open in a plain editor highlighted by their extension and kept exactly as written; Vim keys are in Settings → Keyboard.
  - **Tabs and split view:** open pages in tabs (right-click, Ctrl/⌘+click or middle click), and drag a tab or a page from the sidebar to a side to see up to four at once. A New tab is a start page: search or make a page, the things you can make with their keys, pinned pages and Jump back in.
  - **Import and export:** bring in an Obsidian vault or Markdown files (folders, front matter, images, links and PDFs come along), and export a page as Markdown or HTML. `etude note` does all of it from the command line.
- **Your profile:** a picture (one of 18 characters, an emoji or your own photo), your name and a banner at the top of Settings, all synced. First-run setup asks "Who's studying?" at the end, with a Surprise me slot machine.
- **Setup is open on the page:** one question at a time in one column, the steps morphing into each other, and Skip on Sync takes you to the face step instead of skipping it.
- **Minimi** wears the new design and has twelve faces: hold him on a phone (or pick in Settings → Appearance) and they fan out around him. In Fun mode Ask Etude answers as Minimi, and Settings → Appearance lets you write his personality yourself. Right-click him to hide him, right-click an empty spot to call him back. The mini chat is floating balloons over a frosted blur, and the Ask Etude panel uses the same balloons, with an empty chat that offers a plan for today's cards.
- **Accent color** in Settings → Appearance: the theme's own, nine presets or any color from a wheel, over any theme.
- **Ctrl/⌘K finds a deck** from anywhere (and pages, with Notes), with today's decks as suggestions; the Library's search opens it too.
- **Library:** decks without an icon get three count rings (new, learning, due) that turn into a green check when you're done for the day, and Change icon offers None, Default, Emoji, your own Image or an Illustration. Archive is a line at the bottom of the page. On a phone, the session card leads with what you've done today, then what's left.
- **Phone tabs** are Library, Stats, Market and your picture, which opens Settings. The Library's magnifier opens Browse, with Cards and Card types.
- **A phone is a phone, a computer is a computer:** a narrow desktop window keeps the desktop layout with an icon rail instead of turning into the phone app. When a window gets too small for even that, Minimi squishes to fill it.
- **Motion:** the sidebar folds to its rail in one move, changing tabs fades the old screen out and the new one in, Browse rows arrive one by one, and Minimi on the feedback bubble swings his legs and looks around.
- **Review cards are due by study day**, from Settings' "Day starts at", like Anki. Learning cards keep their exact time.
- **Sync without a password**, once the Sync server offers it: new devices only need to sign in, and a Sync password stays the end-to-end option, added or removed in Settings → Sync or with `etude sync protect` / `unprotect`. Selling on the Market says where to turn on two-step sign-in, which sellers will need.
- **The iPhone app is built and sent to TestFlight by CI** on every push to main.
- Fixes: free answer and code cards load their editor again in the web edition and the phone apps; tooltips open only when you point at something or Tab to it; Market rows hide ‹ on the first card and fade the edge that cuts a card; Settings' "On this page" lines up with the title.

## 3.0.3

- **Pages open faster on a big collection.** The deck list, which every page shows, counts every deck from one read of the collection and is kept until something changes (or for half a minute, as cards come due); statistics read the day's start once instead of once per review; and the account part of Settings asks the Sync server in two steps instead of four, once for the whole page.
- **The web edition opens in a moment, however much media you have.** It used to read every media file into memory as it opened (seconds, and as much memory as the files take); now it lists them and reads each one when it's needed. A page no longer waits while media files from a sync are written, and opening the app no longer makes Sync hash every media file again.
- The web edition's Settings → Data → Clean up lists media in subfolders too.
- **Undo takes your own last review.** After a sync, Undo (and Previous card in Study) could take back a rating that had just arrived from another device instead of the one you made here. It now takes the last review made on this device, and says there's nothing to undo when there isn't one.
- **Editing a card in Browse keeps your place.** Typing in a field no longer scrolls the card panel back to the top or takes the cursor out of the field while the preview follows your edit.
- **Anki cloze notes to Etude's cloze type:** `etude anki cloze` rewrites Anki's `{{c1::answer::hint}}` as Etude's `{{answer::hint}}` and keeps every hint, also one that repeats the answer (the base form a drill asks you to change). `--slash-alternatives` makes `in/into` accept either.

## 3.0.2

- **Card sounds keep playing from card to card.** Since 3.0.1, in Study a card's sound could stop a moment in and every later card stay silent until you left the deck, in the desktop app, Chrome and Edge (a Chromium bug). Card sound now plays through the card's own audio output, so it keeps going; card types can also play a sound with `etude.play(url)`.
- **Sync takes time in proportion to what changed, not to the size of the collection.** Only the cards, items and decks that changed are written, and only the cards whose history or settings changed are rescheduled. With 5,000 cards and 50,000 reviews, syncing a review made on another device takes about 0.1 s instead of 19 s, a sync with nothing new about 0.1 s instead of 1.6 s, and a new device's first sync about 14 s instead of 40 s. The first sync after updating rebuilds the collection once.
- **Fuzz works with Sync.** The deck's Fuzz option spreads the cards you learn together over a few days again, also when you sync; Sync used to turn it off, so those cards came back together and a date changed minutes after the session, when the sync ran. The spread now depends on the card and how many times it has been reviewed, not on the moment, so every device gives a card the same date and the rating buttons show the date the card then gets (they could differ by a day before). Dates move once, at the first sync after you update. Until all your devices are updated, one still on the older version can show different dates for the same cards; what syncs doesn't change, so they agree again once all are updated. A scheduler script's `Math.random()` now differs between cards too, and Reschedule in a synced collection starts a reset card from its reset.
- **Sync shows your collection first.** Decks, cards and history from your other devices appear as soon as they arrive, and your own reviews go up right away; pictures and sounds follow in the background, with their own progress in Settings → Sync. Until a picture arrives, a card shows "Image on its way" in its place instead of a broken image, and swaps in the picture as soon as it's here, without reloading. A media file that fails no longer stops the sync: the collection is up to date and the file is tried again next time. `etude sync now` still waits for the media before it exits.
- Sync: closing the app in the middle of a download no longer leaves half a file, which could have been sent to your other devices as an edit.
- Sync: media files are looked at only when something changed (and every ten minutes, for a file edited in place), files Etude stored aren't read to check them, and media are no longer copied into the collection database: the copy made by earlier versions is removed when you update. A sync folder's event files are read once each.
- **Two-step sign-in, ready in the app.** Once Etude's Sync server offers it, Settings → Account turns it on with an authenticator app, and signing in by email then also asks for a code from the app or a recovery code. Until then nothing changes.
- **Security:**
  - On a Mac or Linux computer shared with other users, your collection, its media and the assistant's files can be read only by you.
  - A card type whose script called itself without end could stop every grading script until you restarted Etude; now only that script fails.
  - A card's script errors no longer go out in error reports, a card in the web edition and the phone apps reads only its own type's files, and in the desktop app a card can't send its frame to another site.
  - In the iPhone app, a card can no longer reach the app's own functions.
  - The privacy policy now covers Market comments, likes and dislikes, reports and blocks.

## 3.0.1

- **Cards move like the Design Lab ones.** A self-rated card turns over to its back in one continuous turn, in Study and in Watch (the Showcase used to just swap). When you check an answer, the card glides into its result: what stays moves to its new place, what's new fades up in turn. Between cards the one you rated flies off and the next rises from the deck, in Watch too. Any card type gets this; games with their own result screen keep theirs, and a type can turn it off with `etude.morph = false`.
- **The built-in types have the Etude 3 look:** a big serif question on basic cards; typed and numeric answers with what you wrote struck through when it's wrong; choices lettered A, B, C; cloze blanks typed inside the sentence; math as a work-it-out card with one Answer field, help behind ?, a scratchpad on a computer or tablet and I'm stuck; code with a flat editor, the pass count and Your code / Reference tabs; drawing with a pen that follows pressure and your drawing beside the reference.
- **Showcase:** the map is a rounded sheet with a faint grid and one zoom pill, and flies to the answer; Morse has one key you tap for a dot and hold for a dash; Work it out keeps its scratchpad behind a switch and shows the solution in two steps.

## 3.0.0

- **Etude 3: every screen is new.** A white Snow theme by day and a neutral grey Night by dark (System follows the device and is the default for new installs), a green that only marks the main button, the εtude wordmark in ink, and a scrollbar that shows only while you scroll.
- **Minimi**, Etude's little wizard cat, sits in the corner. Drag him anywhere; tap him (or ⌘J) for a small chat with Ask Etude beside him. On AI-graded answers he's the one giving feedback, and you can ask him about your answer. Settings → Appearance → Fun mode turns him off, and the ε button comes back.
- **Sidebar:** Study and Make groups, you and Sync at the bottom; `[` or ⌘B folds it to a rail. On a phone, a tab island with labels and a separate Ask circle.
- **Studying:** a fixed shell (‹ back to the deck, a small progress bar), cards on paper that flip to show the answer, the rating buttons with a ring on the one Etude suggests, and the rated card flying off as the next one rises from the deck. When you check an answer, the card morphs into its result instead of jumping. The path above the card shows where it sits inside what you opened. Watch uses the same shell.
- **Card types look like Etude 3:** the question in a serif, no rule before the answer, underline inputs, cloze blanks as soft chips, rounder choices. Cards keep their pink accent for targets, so a green app no longer paints them the colour of correct.
- **Library:** today's session on top, with where the cards come from; a compact panel when you're done and a celebration every fifth day of a streak. Decks get an icon (one of 72 illustrations, an emoji or none), subdecks hang off faint rounded lines, and the ⋯ menu is a right-click.
- **Archive** is its own page: archived decks as boxes, each with how much you still remember; a box opens its forgetting curve, Restore with Undo and Delete for good.
- **Browse** is a sortable table (card, deck, type, next, interval, recall, misses, edited). The card you pick opens in a drawer you can drag wider; it has a live preview that flips and follows unsaved edits, Memory with the card's forgetting curve, and History. Select mode does bulk changes with Undo. Search sorts by title, type, interval and recall, and `--reverse` flips any order.
- **Stats** asks a question per section and answers it in a sentence, with the chart under it: memory and today first, then streak and heatmap, forecast, forgetting curve and your weak subdecks.
- **Settings** is one page with a table of contents on a computer, a section list on an iPad, and one section at a time on a phone. Every section opens with one plain sentence, search finds any row, and AI models and endpoints fold away until you need them.
- **Card types** is a gallery of live cards grouped by what you do. Each type has a page: its card, how it's checked, where it's used deck by deck (`etude type decks`) and its files. New type starts from a description, a copy or a blank.
- **Market:** a Featured row, shelves for decks, paid decks, card types and themes, and a Coming soon shelf. Every entry has its own page with a gallery, the live card preview, and likes, dislikes, downloads and comments (an account to vote or comment, downloads counted anonymously; `etude market vote`, `comment`, `report`, `block` and friends). Themes can be tried on across the whole app before you keep them. Rows that scroll sideways get arrows with a mouse and a fade on touch. Mate in one has the new look, with three new mates.
- **Showcase** has map, worked-math, Morse and Flippy Bit cards.
- **Security**, thanks to Victor Bonato: the web edition and the phone apps run only their own scripts (a per-load nonce); the server token leaves the address bar once the app has it, and no page sends a Referer; an older sign-in has to confirm the same device again before unlocking Sync.

## 2.6.0

- **Etude on the web**, at [etude.study/app](https://etude.study/app/): the whole app in the browser, on a computer, phone or tablet, with nothing to install. The collection is kept in the browser (SQLite in its private storage) and the app keeps working offline after the first visit. On a phone, Add to Home Screen opens it like an app. Market installs, Anki import, AI grading with an OpenRouter or OpenAI key, Ask Etude and Etude Sync work there too; ChatGPT sign-in, folder sync and publishing to the Market stay in the desktop app.
- **Sync runs on its own.** Changes on this device go up within about ten seconds, changes from your other devices come down every 30 seconds and as soon as you come back to Etude, and the screen updates when they arrive. No more pressing Sync now. During a study session it waits and syncs when the session ends.
- Settings → Sync is one card that walks through it: your email and the code, then the plan (yearly or monthly, side by side; the card waits for the payment and moves on by itself), then the sync password, which it now asks for only once Sync is active. After that it shows what Sync is doing: last sync, plan, storage and account. The first sync starts right after the password, and the old "needs an active subscription" error goes away once the plan is active. Your own server or a sync folder is under **Your own server or a folder**.
- Settings: Account and Sync come first and About last, and clicking a tab lands on its section (it used to stop on the one before).
- In the browser, Settings → Data downloads a backup of the whole collection (cards, review history, settings and media in one zip) and restores it, here or in another browser.
- In the browser, Etude opens in one tab at a time: a second tab offers **Use it here**, and the first one steps aside.
- Market covers and screenshots, drawings in Browse, Ask Etude attachments and the Export buttons work without a server (the browser build and the phone apps).
- In Safari, the web edition started its engine twice and opened the collection twice; it now starts once.
- Settings → Sync: without an active Sync, Storage shows a dash and says it appears once Sync is active, instead of "0 KB of 1 GB". **Manage subscription** shows only for a subscription bought on the website; a Sync given to an account by hand showed it too. An ended plan reads "Ended · Nov 3, 2026" instead of "Ended · Ended …".
- `etude sync now` exits 7 (`sync_required`) with a clear message when Sync isn't active on the account. It used to exit 1, the code for a bug.
- The terms, refunds and privacy pages cover Sync bought in the iPhone and iPad app: Apple sells, bills and refunds it, and Apple's Standard EULA applies to the App Store copy.
- **Anonymous error reports and usage counts.** When something breaks, the app sends Etude's server an anonymous report (the error and where in Etude's code it happened, scrubbed of paths, emails and anything quoted, never your cards); turn it off in Settings → Privacy. Daily counts of which features you use are off unless you tick **Help improve Etude** in setup or turn on **Share usage stats**. Neither is linked to your account, the `etude` command and agents never send either, and `ETUDE_TELEMETRY=0` turns both off.

## 2.5.0

- **Etude for desktop**: a real app for Mac, Windows and Linux, with nothing else to install. Mac: a .dmg for Apple Silicon or Intel (the 2.4.0 and 2.4.1 Mac downloads didn't start; this replaces them). Windows: an installer that needs no administrator. Linux: .deb, .rpm or AppImage. The collection stays in `~/.etude`, shared with the `etude` command and agents; the app reuses an `etude serve` already running for the same collection, and the engine it starts answers only its own window. Windows and the AppImage update themselves (in the background, installing when you restart or quit); the Mac app and the .deb and .rpm show a link to the new version for now. Settings → Desktop app installs the `etude` command (the Linux packages install it as `/usr/bin/etude`), running the app's own engine. Thanks to Victor Bonato.
- Much faster with a big collection. Decks, Stats and Card types load several times faster, and Settings opens at once: Clean up checks when you press **Check now**. Sync no longer freezes the app every few minutes: it rebuilds the collection only when another device sent changes, and reads only media files that changed. Thanks to Victor Bonato.
- Windows fixes: the app's scripts, styles and card media load, folder sync writes its files (their names had colons, which Windows forbids; they now use `~` everywhere, so a device on 2.4 sees files from 2.5 only after updating), and a git install updates itself. Thanks to Victor Bonato.
- `etude serve --token` works on every screen (Sync, account and onboarding didn't send the token), and a server on localhost refuses foreign host names even with a token.
- In the desktop app, Sync's folder field has a **Choose…** button.

## 2.4.1

- Etude is now licensed under the GNU AGPL-3.0 (it was MIT up to 2.4.0). A commercial license is available at hello@etude.study; contributions are made under the CLA in CLA.md, and the name and logo follow TRADEMARK.md.
- First-run setup: choose how much you want to tinker, whether to use AI and which accounts you have (ChatGPT sign-in, OpenRouter or OpenAI key with a live test), how to sync, and a first deck. Existing collections skip it.
- Etude Sync signs in with a 6-digit code from the email (onboarding, Settings, CLI); the link in the email still works. Subscribing (yearly or monthly) happens inside the setup, and Etude moves on by itself once Sync is active.
- Sync waits out 429 Too Many Requests instead of failing, shows progress, transfers media in parallel, syncs media edits both ways, handles media names with spaces and accents, and Settings → Sync shows a single error.
- Decks: right-click a deck row for its menu (Move to, Rename, Archive, Delete).

## 2.4.0

- Etude Sync: end-to-end encrypted sync across your devices, as a subscription (US$5 a month or US$40 a year, 1 GB) bought on etude.study and handled by Polar. Settings → Account signs you in by email link; Settings → Sync sets up the vault (password and recovery key), pushes and pulls in the background, and merges changes from several devices without losing reviews. A shared folder works as a free transport, and the server is open source for self-hosting.
- Etude runs entirely in the browser (SQLite in WebAssembly, saved on the device) and as phone apps for iOS and Android.
- Score, a phone layout of its own: a floating tab bar with Ask Etude beside it, thumb-reach study controls, focus mode that gives the card the whole screen, and a + menu beside Check with a scratchpad you can draw on over the card, with pinch zoom.
- Adaptive decks (optional): card types can adapt each showing to the learner, with adaptive pace, levels, placement ("Find my level") and per-skill estimates, without confusing FSRS. Thanks to Victor Bonato.
- A grader can ask for another try with a hint instead of marking the answer wrong. Thanks to Victor Bonato.
- A card type can pick its own scheduler for decks that don't set one (a typing test runs as a drill anywhere). Thanks to Victor Bonato.
- Card preferences: card types can remember small settings per type (etude.prefs, etude.setPref). Thanks to Victor Bonato.
- Market product pages with a screenshot and video gallery; account, Library and Selling screens for the paid Market (opening later).
- Deck archive, confirmed deck deletion, daily new-card limits per face, deleting a type together with its items, and cleaning up leftover cards and unused media.
- Security: Markdown sanitized with DOMPurify, Content-Security-Policy on the app and card frames, foreign Host headers refused, Anki decompression capped, and Ask Etude can't redirect AI providers or write files.
- Faster saves (SQLite synchronous NORMAL with WAL).

## 2.3.0

- Image occlusion, a built-in card type. Drop, paste or pick an image (a diagram, a slide, an atlas page), drag boxes over the parts to hide and name them; every box, or group of boxes, becomes its own card. On the card you type the name under the image and the box opens with its name; small typos pass, another box's name never does (the feedback tells you which part you named), and an empty answer shows it. Pinch, Ctrl + scroll or double-click zooms big images. The editor has move, resize, duplicate, nudge, group, undo and redo, and works with touch. Boxes without a label are revealed and self-graded. Anki imports convert the built-in Image Occlusion notetype and the Image Occlusion Enhanced add-on (as self-graded boxes: Anki doesn't store names). CLI: `etude occlusion add <image> --box "x,y,w,h=Label" [--px]`; API: `POST /api/occlusion`. The Showcase gains a Gray's Anatomy heart.
- Packs can carry their own images: an item field holding a base64 `data:` URL is copied into media on import.
- Search that finds the card you meant. Lists show a readable title for every item (a type can pick it with **List title**, `titleField`), free text ignores case in every script (über finds Über) and skips markup, field names and media file names, `name:value` searches one field (`name:` alone finds it empty), and a new **Best match** order, now the default in Browse, the deck page and `etude search`, puts items whose title is the word first. Existing collections are indexed on first open. Thanks to Victor Bonato.
- Suspend while practicing, as in Anki: `@` suspends the current card, `!` its whole note, with Undo in the toast and a ⏸ menu in the header. Undo leaves cards that were already suspended alone. CLI: `etude card suspend|unsuspend --note`. Thanks to Victor Bonato.
- ← and → move between cards in Watch even when focus is inside the card.
- Fix: saving a type in the type editor no longer drops its demo, metrics, verdict setting or field languages.

## 2.2.0

- **Ask Etude**, an assistant inside the app. The round button in the bottom-right corner (or Ctrl/⌘+J) opens a chat on the right that can do anything the CLI can: make a deck from attached notes or PDFs, move and rename decks, switch or install themes, import Anki packages. It uses your configured AI (ChatGPT plan, OpenRouter or a custom endpoint) and you pick the model per chat. Deletes and other destructive commands wait for **Allow**, and every reply that changed something has **Undo these changes**. CLI: `etude agent ask|list|show|undo|delete|models`; API: `/api/agent/*`. See docs/agent.md.
- Pluggable schedulers. FSRS stays the default, and a deck can pick another scheduler in its Options (or `etude deck set "Deck" scheduler=drill`). **Drill** is for skills you train and measure: no rating buttons, the card comes back as many times a day as you set, **Go again** starts another run, and Stats charts every result (WPM, accuracy… from the type's new `metrics`). **Leitner boxes** ship too, and you can write your own as a small `schedule.js` that gets the grade's details and returns the next due date. Switching schedulers replays the review history. CLI: `etude scheduler list|show|export|import|validate|reset|delete`; API: `/api/schedulers`. See docs/schedulers.md.
- Updates have a clearer home. When this install is behind, an **Update Etude** button appears at the bottom of the sidebar (an icon with a dot when the sidebar is collapsed, a dot on Settings on phones) and opens the list of changes with **Update**. When it's current the corner stays empty. Settings now opens with **About**: version, update status, **Check for updates** and links. The corner pill from 2.1.0 is gone.
- Move a deck anywhere: drag it onto another deck or between rows, or use **Move to…**, **Move up a level** and **Make it a deck of its own** from its ⋯ menu; a toast offers Undo. CLI: `etude deck move <deck> <parent>|--top`; API: `POST /api/decks/move`.
- Card types can ship asset files (3D meshes, data) once with the type instead of inside every card: `assets/` in a type folder, `etude.asset(name)` in card code, served from `/type-assets/` with long caching. Packs, the Market and type export/import carry them.
- A card type can hide the verdict and feedback after an answer (Grader tab, **Show the verdict and feedback**), for skill cards like typing tests; the score is still recorded.
- Stats follow each deck's scheduler: retention and the forecast count FSRS cards, drill runs are counted apart, and a **By scheduler** panel summarises each one.
- Decks shows each deck's total card count, and **Study** is now **Practice** throughout.
- Fixes: an Anki template gated on a media-only field still makes its card; `etude market check` starts the sandbox before checking card types.

## 2.1.0

- Update from GitHub in one click. A small control in the bottom-right corner of Decks shows a check mark when Etude is current and a pink **N updates** when the repository has new commits; its popover lists them and **Update** pulls, reinstalls dependencies when they changed, rebuilds the app and restarts it. It refuses when the checkout has local changes or commits of its own. Installs that aren't a git checkout (the Mac app, npm) show the latest release with a link instead. CLI: `etude update`, `etude update --check`; API: `GET/POST /api/update`.
- Study ahead: a deck with nothing due gets **Ahead** on Decks and **Study ahead** on its page and on the All done screen. Every card in scope, soonest due first, no daily limits; ratings count as real reviews. CLI: `etude study next --ahead`; API: `?ahead=1`.
- Optimize FSRS weights from your own review history (optional `fsrs-rs` dependency).
- Bury with `=` and `-` during study, and undo works after you've moved to the next card.
- **Edit for me** and **Suggest changes**: describe a change and AI proposes the edited card for you to accept.
- Pasted media is copied into the collection, so cards keep working when the original file moves.
- A richer Stats page: recall against your target, a forgetting curve if you stopped today, memory strength, a study clock and card-state donuts.
- Drag decks by their grip to reorder them (mouse, touch or arrow keys). CLI: `etude deck reorder`.
- Market entries can have a cover picture.
- Dusk, a lighter slate dark theme for panels that crush near-black.
- Typing fields get focus before other controls; changing an item's type keeps its cards' history; AI features no longer use a sparkles icon.
- The Market: a new tab to browse and install themes, decks and card types other people shared, read from the public [etude-market](https://github.com/Zibhelina/etude-market) repository. Card types run live in their detail page before you install them; reinstalling updates in place and keeps your scheduling; entries with a newer version show Update. **Publish** opens a pull request with your GitHub CLI, forking the repository when needed; decks go without review history. CLI: `etude market list|show|install|installed|forget|publish|check|index`. See docs/market.md.
- Watch mode, for tour decks. A deck set to `mode: watch` shows a Watch button instead of Study and plays its cards in order: each card has **Show an answer**, which fills in an example answer and grades it the way a real one would be, then **Next card**. You can still try a card yourself; nothing is scheduled or recorded, and watch decks stay out of study queues. Example answers come from a type's new optional `demo.js` (every built-in and showcase type has one) or an item's `fields.demo`; AI-graded items can ship a recorded grade (`fields.demoGrade`). CLI: `etude study watch`.
- The Etude Showcase is now a tour of one card for each of the 27 card types, in six groups (Recall, Calculate, Arrange, Code, Play and listen, Draw and write), in watch mode. The website's repertoire keeps the extra variants in `site/variants.json`.
- Folders for card types. The Types page groups custom types in nested folders (`Courses::Networks::DNS`) that you can create, rename, move and delete, with drag and drop or a Move dialog that works on phones. Deleting a folder never deletes a type; its contents move up. A built-in can be filed too and stays unedited. A search box finds a type by name, id or description. CLI: `etude type move`, `etude type folder list|create|rename|delete`.

## 2.0.0

The first public release of Etude 2, a rewrite of the original Python app.

- Programmable card types: HTML, CSS and JavaScript in a sandboxed frame, with optional `prepare`, `grade` and generator scripts running in QuickJS. Built-in types: basic, typed answer, cloze, numeric, multiple choice, matching, ordering, free answer, math (graded by equivalence), code and drawing.
- FSRS-6 scheduling with presets that inherit down the deck tree, and exam deadlines that adapt intervals so cards are ready on the day.
- Optional AI grading: a decision model returns the verdict, a language model writes feedback, and images (drawings, photos) can be graded too. Providers are configurable.
- Search language over decks, tags, types, ids, states and review history.
- Packs: plain JSON files with decks, presets, types and items, imported idempotently.
- A command-line interface covering every action in the app, with JSON output, for scripts and agents.
- Web app with Decks, Browse, a card type editor, deck options, statistics with a review heatmap and a deadline forecast, themes, and a phone layout.
- Import from Anki: `.apkg` and `.colpkg` packages with their notetypes, decks, media, deck options and review history (`etude anki import`, or the Import button on Decks).
- Grade with your ChatGPT Plus or Pro plan through Sign in with ChatGPT, with no API key (Settings → AI grading, or `etude settings chatgpt login`).
- An embeddable study view (`/embed`).
