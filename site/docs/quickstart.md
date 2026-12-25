---
title: Quick Start
description: Start studying in Etude in under 60 seconds with zero coding or terminal setup — create your first deck, explore gamified interactive cards, use the optional built-in AI guide, open local Markdown notes, or import from Anki.
section: Start here
order: 2
schema: howto
last-updated: 2026-12-13
---

Install Etude on your computer or open it directly in the browser with no account, no coding, and no terminal required. Write your first card and finish a spaced-repetition review in under 60 seconds — with FSRS-6 already configured and your collection staying offline on your own device by default. Only want traditional flashcards? Hide Notebook, Calendar, Market, or Ask Etude from the sidebar and keep only what you use; if you want richer features and integrations later, they're already built in.

> [!TIP]
> **Prefer a visual walkthrough or guided help?** Watch our [9 short bilingual video tutorials](../tutorials), explore the built-in Notes tutorial inside the app, or press `Ctrl+J` (`⌘+J` on Mac) to let **Ask Etude** explain any feature or organize your first deck for you. CLI examples below are completely optional power-user shortcuts — everything can be done with clicks and typing.

**Let your AI agent install & set up Etude:** Already use Claude Code, Codex, Cursor, Gemini CLI, Hermes, or OpenClaw? Copy this prompt and let your agent handle the installation and optional setup for you:

```agent-prompt
Install and set up Etude on my computer using the official docs at https://etude.study/llms.txt and https://etude.study/docs/quickstart.md.

1. Detect my OS and architecture, then install Etude (prefer the latest desktop app release from https://github.com/Zibhelina/etude/releases/latest, or install the CLI with `npm install -g @zibhelina/etude` if I want terminal/browser mode on Node.js >= 24).
2. Verify the install (`etude --version` when the CLI is installed) and open Etude so it's ready to use.
3. Before modifying any existing files or settings, ask me which of these I want next:
   - Import existing Anki `.apkg` / `.colpkg` decks (preview with `--dry-run` first)
   - Open an existing local Markdown / Obsidian folder in Etude's Notebook (`etude folder open <path>`)
   - Connect Etude's local MCP server (`etude mcp`, docs: https://etude.study/docs/mcp.md) to this agent so you can help me build decks, notes, and study schedules
   - Stay 100% offline, or optionally configure AI grading / Ask Etude later

Keep all data local-first on my machine, and do not ask for or store any API keys unless I explicitly choose to enable AI features.
```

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

## 2. Make a card

On Home, write one question and its answer. Save the card, then review what you just made. You can start without choosing a workspace, creating an account or turning on AI. Use **Decks** when you want to organize cards by topic.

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

Click any deck in **Decks** to start studying its due queue.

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

- **In the app:** Click **Import** in Decks and select your `.apkg` or `.colpkg` file.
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
- **Bring your own API key (free on every plan):** Add a key for OpenRouter, OpenAI, Anthropic, Google Gemini, Groq, DeepSeek, xAI, or TrustedRouter in **Settings → AI → API keys**. Keys are stored locally in `~/.etude/.env` (mode `600`, never written to the SQLite database). From a terminal, pipe the key in so it stays out of shell history:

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
