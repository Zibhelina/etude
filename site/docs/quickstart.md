---
title: Quick Start
description: Install Etude on macOS, Windows, Linux, the web, or from source, create your first deck and cards, run a review session, open local Markdown notes, and optionally enable AI grading.
section: Start here
order: 2
schema: howto
last-updated: 2026-12-12
---

Install Etude on your computer or open it directly in the browser with no account required, create a deck, and finish your first spaced-repetition review in under two minutes. Your collection stays offline on your own device by default.

## 1. Install Etude

Pick whichever setup fits your machine — desktop apps, the browser app, and source builds all run the same core engine and support the same decks and notes.

- **Desktop app (recommended):** Download the latest installer from the [Download page](../download.html) or [GitHub Releases](https://github.com/Zibhelina/etude/releases/latest):
  - **macOS:** Apple Silicon (`Etude-mac-apple-silicon.dmg`) or Intel (`Etude-mac-intel.dmg`)
  - **Windows:** Installer (`Etude-windows-setup.exe`, auto-updates)
  - **Linux:** `.deb` (`Etude-linux-amd64.deb`), `.rpm` (`Etude-linux-x86_64.rpm`), or `AppImage` (`Etude-linux-x86_64.AppImage`, auto-updates)
- **Web app (zero install, offline PWA):** Open [etude.study/app/](../app/). The full engine runs locally in WebAssembly inside your browser, works offline, and installs to iOS or Android home screens via your browser's **Add to Home Screen** menu.
- **From source (Node.js >= 24):** Node runs Etude's TypeScript server directly with no server compile step:

```sh
git clone https://github.com/Zibhelina/etude.git
cd etude
npm install
npm run build        # builds the web UI into web/dist
npm start            # starts the server on http://127.0.0.1:4610
```

To install the `etude` command globally on your `PATH`, either use **Settings → Desktop app → Install the etude command** (in the desktop app), run `npm link` inside a source checkout, or install the npm package with `npm install -g @zibhelina/etude`.

> [!TIP]
> Want to explore all 32 card types right away (12 built-in + 20 interactive showcase types)? Import the bundled showcase pack:
> ```sh
> etude pack import examples/showcase.pack.json
> ```
> It opens in **Watch mode**, letting you step through graded examples before turning on scheduling.

## 2. Choose your workspace & create your first deck

On first launch, Etude lets you pick a **workspace preset** (`study` Full Study, `flashcards` Simple Flashcards, `notes` Note-Taking, `calendar` Calendar, or `agents` AI Agents) and a **comfort level** (*Simple*, *Standard*, or *Tinker*) — every step is skippable. The desktop sidebar holds **10 customizable items** starting with **Home / Morning Desk (`/start`)** (showing today's due/overdue/warm-up counts, Jump Back In recents, and 7-day upcoming schedule), and you can pick any of **5 startup home screens** (`/start`, `/`, `/notes`, `/agents`, or `/agenda`) or right-click any sidebar screen to hide or restore it non-destructively. You can also switch between **18 interface languages**, **9 built-in themes** (`midnight` default, `system`, `snow`, `night`, `graphite`, `dusk`, `contrast`, `daylight`, `paper`), custom CSS, or declarative UI plugins (**Interface Studio**, with `Ctrl+Shift+Alt+0` Safe Mode) in **Settings → Appearance**.

In the app, open **Library**, click **New deck** (use `::` for subdecks, such as `Spanish::Basics` or `Networks::Delay`), then click **Add** to create a card. Pick any of the 12 built-in [card types](card-types) — for example `basic` (front/back), `cloze` (fill-in-the-blank), `numeric` (auto-graded numbers with units), `math` (algebraic equivalence), or `code`.

From the CLI, `etude item add` creates the deck automatically if it does not exist yet:

```sh
# Create a deck with an optional description
etude deck create "Networks::Delay" --description "Packet switching and link delay calculations."

# Add a classic front/back card
etude item add \
  --deck "Networks::Delay" \
  --front "What is the formula for transmission delay?" \
  --back '$d_{\text{trans}} = \frac{L}{R}$ (packet length divided by link rate)' \
  -t net::delay

# Add an auto-graded numeric card with units and 1% default tolerance
etude item add \
  --type numeric \
  --deck "Networks::Delay" \
  --id net.dtrans-1 \
  --prompt "A 1,500-byte packet on a 10 Mbps link. Transmission delay in ms?" \
  --answer 1.2 \
  --unit ms
```

To bulk-import a structured deck from JSON, write a `pack/1` file and run `etude pack import my-deck.pack.json` (see [JSON Packs](packs)).

## 3. Run your first review session

Click any deck in **Library** to start studying its due queue.

- **Self-graded cards (`basic`, unlabeled `occlusion`):** Think of the answer, reveal the back, and rate your recall (**Again**, **Hard**, **Good**, or **Easy**).
- **Script- and AI-graded cards (`typed`, `cloze`, `numeric`, `math`, `mcq`, `code`, `free`, `draw`, and interactive types):** Submit your answer inside the card. Etude computes a score from `0` to `1`, displays feedback, and highlights a suggested rating based on the deck's `autoRate` thresholds (`Good >= 0.95`, `Hard >= 0.50`, else `Again`). Confirm or override the rating to schedule the card with **FSRS-6**.

You can also inspect or run reviews from the terminal:

```sh
etude study counts --deck "Networks::Delay"
etude study next --deck "Networks::Delay"
```

## 4. Open a Notebook page or local Markdown folder

Click **Notebook** in the sidebar to keep lecture notes, diagrams, boards, and PDFs alongside your decks:

- **Create rich pages inside your collection:** Click **New page** (or press `/` inside any page) to insert headings, tri-state to-dos (`- [/]` partial), callouts, toggles, tables, side-by-side columns (drag any block beside another), resizable & alignable images (`![alt|320](src)`), KaTeX equations, runnable Python/JS code, numbered pseudocode, Excalidraw canvases, Kanban boards, PDFs, or live embedded flashcards (`/cards` and `/create-card`). Fresh collections include a guided tutorial folder (re-addable anytime with `etude note tutorial`).
- **Plan your week in Local Calendar:** Open **Calendar** (`/agenda`) for Day/Week/Month/Year views, recurring RFC 5545 events with IANA timezones, daily FSRS due-card forecasts, and `.ics` import/export.
- **Open an existing folder from disk (desktop & `etude serve`):** Right-click **Notebook** → **Open a folder from this computer…** or run:

```sh
etude folder open ~/Notes
```

Etude opens Markdown (`.md`), code, PDFs, HTML, and native `.etude` files directly in place without copying or importing — so you can open an existing Obsidian vault and edit the same files side by side. See [Local Folders & Plain Files](local-folders).

## 5. Import existing Anki decks (optional)

Already have `.apkg` decks or a `.colpkg` collection from Anki? Bring them straight into Etude with media, tags, image occlusion, and review history preserved:

- **In the app:** Click **Import** on the Library page and select your `.apkg` or `.colpkg` file.
- **From the CLI:** Preview changes safely first with `--dry-run`, then import:

```sh
etude anki import spanish.apkg --dry-run
etude anki import spanish.apkg
```

For full details on what converts, image occlusion handling, and re-importing safely, see [Migrating from Anki](anki-migration).

## 6. Configure AI grading or stay 100% offline

AI is **off by default**. Without AI, every self-graded and script-graded card type (`basic`, `typed`, `cloze`, `numeric`, `math`, `mcq`, `match`, `order`, `occlusion`, JavaScript `code` tests, and all 20 showcase types) works completely offline with zero network calls.

Whenever you want AI grading on open-ended `free` answers, non-JS `code` solutions, handwritten `draw` cards, or the in-app **Ask** panel (`Ctrl+J` / `⌘+J`), open **Settings → AI** and choose any option:

- **ChatGPT Plus or Pro plan:** Click **Continue with ChatGPT** (or run `etude settings chatgpt login`) to use your existing plan's included usage without an API key.
- **Bring your own API key (free on every plan):** Add a key for OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, DeepSeek, or xAI in **Settings → AI → API keys**. Keys are stored locally in `~/.etude/.env` (mode `600`, never written to the SQLite database). From a terminal, pipe the key in so it stays out of shell history:

```sh
printf %s "$OPENROUTER_KEY" | etude settings key set OPENROUTER_API_KEY
etude settings test-ai
```

- **Local models (offline AI):** Point **Settings → AI** at any local OpenAI-compatible server such as Ollama, llama.cpp, or LM Studio.
- **Etude AI credits:** Free Etude accounts include 1,000 welcome AI credits plus 100 credits/month, or optional [Sync + AI plans](../sync) and prepaid credit packs.

## Next steps

- Learn how decks, items, cards, types, and schedulers fit together in [Core Concepts & Architecture](concepts).
- Tune collection-wide FSRS-6 defaults, Easy Days, and exam dates in [Spaced Repetition (FSRS-6) & Exam Deadlines](scheduling).
- Connect Claude Code, Codex, Cursor, or another MCP client with the 19-tool [MCP Server](mcp).
