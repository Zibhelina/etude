# AGENTS.md

Notes for coding agents. Two different jobs:

- **Using Etude** (making cards, quizzing someone, changing schedules): read [`skill/SKILL.md`](skill/SKILL.md) and use the `etude` CLI. Don't open the SQLite file yourself. The full reference is [`docs/cli.md`](docs/cli.md).
- **Working on Etude** (changing its code): the rest of this file.

## Layout

```
src/shared/    pure cross-layer utilities (guards.ts, html.ts, date.ts) with zero upward imports
src/core/      engine.ts (core operations), model.ts, scheduler.ts (FSRS-6, deadlines, Easy Days, load balance),
               schedulers.ts (script schedulers; built-ins in schedulers/), optimize.ts (FSRS weights from review
               history), query.ts (search language), sandbox.ts (QuickJS), ai.ts & ai-providers.ts (grading &
               model providers), types.ts (type loading/validation), adaptive.ts & learner.ts (adaptive decks),
               home.ts (Morning Desk snapshot & backlog spreading), notes.ts / notes-edit.ts / notes-md.ts /
               notes-schema.ts / kanban.ts / canvas-edit.ts / folders.ts (+ folder-*.ts) (Notebook & local disk folders),
               database.ts (+ database-*.ts), database-formula.ts (+ formula-*.ts) (Notebook Databases & Formula 2.0),
               calendar.ts (+ calendar-*.ts) & agenda.ts (Calendar & Agenda),
               agent.ts (+ agent-*.ts) / acp.ts (+ acp-*.ts) / claude-tasks.ts / hermes-tasks.ts (Ask Etude & ACP),
               plugins.ts / plugin-css.ts / plugin-layout.ts (sandboxed plugins & UI validators),
               widget-spec-schema.ts / widget-spec-eval.ts / widget-ui-guide.ts (declarative JSON widgets),
               courses.ts, market.ts, view-remote.ts, sync/, share/, anki/, util.ts
               Keep engine.ts and agent.ts as public entry points. Put domain rules in engine-{settings,themes,labels,retry,profiles,ai-access,schedulers,types,faces,decks,config,items,search,queue,grading,reviews}.ts,
               queue-source.ts, review-replay.ts, settings-patch.ts, settings-contract.ts, traffic.ts, speech.ts, speech-providers.ts, home-{decks,recent,timeline}.ts,
               calendar-recurrence.ts, note-operations.ts, market-entry.ts, and agent-{commands,controls,history,setup,steps,streams,tool-specs,storage,model-turn,acp-turn,tool-runner,command-adapter,attachments,context,models,tasks,turn}.ts;
               keep storage and session lifetimes in the entry points.
src/server/    app.ts (Hono app & security middleware), modular routes-*.ts (collection, study, settings, market,
               calendar, agent, chatgpt, extensions, speech, frames), frame.ts (+ frame-*.ts), account.ts, sync.ts,
               share.ts, folders.ts, ws.ts (RFC 6455 /api/ws), realtime.ts (live subscriptions & broadcasts), view-owner.ts
src/cli/       main.ts → run.ts (parsing, errors, dry run); registry.ts (command table);
               commands/<group>.ts (one file per noun, plus note-*.ts and mcp.ts → mcp-protocol.ts & mcp-tools*.ts, telemetry.ts); help.ts; pack-check.ts
src/browser/   serverless WebAssembly build (SQLite WASM + typed protocol.ts + lifecycle client.ts + commands.ts + worker-core.ts running the same Hono API)
web/           React + Tailwind + shadcn/ui (Vite). Styles in web/src/index.css importing ordered web/src/styles/*.css.
               App shell in web/src/App.tsx (+ web/src/app/*), sidebar in web/src/components/sidebar.tsx (+ sidebar/*),
               pages in web/src/pages (+ domain subfolders), modular API client in web/src/lib/api.ts (+ web/src/lib/api/*, traffic.ts).
               pages/notes.tsx owns the workspace, note-write-coordinator.ts owns failed-draft persistence and mutation gating,
               notes/note-pane.tsx owns one editor, use-note-saver.ts coordinates writes across pane lifetimes, and note-cache.ts owns draft snapshots.
               components/agent-panel.tsx hosts tabs and docks. agent/use-agent-chat.ts (backed by turn-reducer.ts, use-turn-stream.ts, use-chat-draft.ts, use-chat-controls.ts)
               owns one conversation; agent/composer.tsx renders its input. pages/study/ and components/sync/ own Study and Sync sub-flows. Import shared pieces from their owners, not back through the panel.
desktop/       the Electron app (own package.json): app.ts (startup & coordination), window-manager.ts, ipc-handlers.ts, menu.ts, engine.ts (runs
               `etude serve` in a utility process with a per-launch token), find.ts (reuse or start), shell-env.ts,
               updates.ts (electron-updater, or a link, or the system), command.ts (the etude command), integrate.ts,
               preload.cjs (window.etudeDesktop, top frame only), pages/ (starting and error screens), bin/ (the
               etude launchers), build.ts (stages the app, runs electron-builder), smoke.ts, build/, aur/PKGBUILD
runtime/       runtime.js, dock.js, audio.js, mathexpr.js, card.css and code.css loaded inside every card frame
types/         the 12 built-in card types, one directory each (same format as `etude type export`)
schedulers/    built-in script schedulers (drill, leitner)
i18n/          interface translations across 18 locales (i18n/locales/)
site/          public website (etude.study): build.ts, docs-build.ts, site/docs/, legal/, compare/, locales/, src/
docs/          architecture and feature guides, plus generated cli.md (see below)
skill/         the portable agent skill and references for using Etude
scripts/       check-pack.ts, gen-cli-docs.ts, oxlint-etude-plugin.mjs, mutate.mjs, ship-gate.mjs, gc-audit.mjs, bug-duty.mjs, install-git-hooks.mjs
test/          node:test unit & fast-check property suites (including architecture-invariants.test.ts) and Playwright E2E scripts (test/e2e/)
```

## Commands

```sh
npm run lint                              # Oxlint across the repo (includes custom etude/* rules); warnings fail CI
npm test                                  # node --test "test/**/*.test.ts"
npm run typecheck                         # tsc for the server/CLI, web/, and src/browser/
npm run ship-gate                         # sequential release gate (--fast skips wasm/browser build; --mutate adds mutation; --json)
npm run test:mutate                       # isolated AST-guided mutation testing on core logic (--files, --diff, --min-score, --json)
npm run gc:audit                          # monolith LOC, explicit-any, CLI docs staleness, and hygiene ratchet scorecard (--json)
npm run check:dead-code                   # knip dead-file and dependency audit
node scripts/install-git-hooks.mjs        # install pre-commit hook (optional etude-privacy-guard + staged oxlint)
node src/cli/main.ts <group> <verb> ...   # the CLI from source (Node runs .ts directly)
node scripts/gen-cli-docs.ts              # regenerate docs/cli.md after changing any command
npm run site                              # build the public website & docs (runs site/build.ts & site/docs-build.ts)
ETUDE_HOME=$(mktemp -d) node src/cli/main.ts ...   # scratch collection
npm run desktop                           # the desktop app from source (installs Electron into desktop/ once)
npm --prefix desktop run typecheck        # the desktop code needs Electron's types, so it's checked apart
node desktop/build.ts && node desktop/smoke.ts   # installers for this system in desktop/dist/out, then test them
```

## Conventions

- **New operations go in the engine** (`src/core/engine.ts`) and are exposed by the server and the CLI. Anything the UI can do needs a CLI command. Add it to `src/cli/commands/<group>.ts` with a summary, args, flags, examples, `writes`/`dryRun`/`confirm` and an `output` shape, then regenerate `docs/cli.md` with `node scripts/gen-cli-docs.ts` (`test/cli-docs.test.ts` fails when the docs are stale). When changing public website docs under `site/docs/`, rebuild with `npm run site` (`site/docs-build.ts` compiles the docs pages).
- Custom `etude/*` lint rules (`scripts/oxlint-etude-plugin.mjs`) enforce `etude/no-empty-catch` (handle errors or explain why ignoring is safe), `etude/no-main-in-renderer` (use `web/src/lib/api/` or `window.etudeDesktop` instead of importing `desktop/**`, `src/server/**`, or `node:*` in renderer/browser code), and `etude/no-hardcoded-timeout-hack` (no new `setTimeout(..., 0)` hacks in `web/src/**`). Ratchets in `test/architecture-invariants.test.ts` also freeze lint/TS suppressions and forbid thick `border-left: 3px`/`4px` accent bars.
- CLI output is JSON with stable keys. Errors are `CliError` with a code (`usage`, `not_found`, `validation`, `conflict`, `external`, `sync_required`). Don't print anything else on stdout.
- Keep dependencies light: use the Node stdlib (`node:sqlite`, `util.parseArgs`, `node:test`) before adding a package.
- Card templates run in sandboxed iframes (`allow-scripts`, opaque origin) and user scripts run in QuickJS. Don't give either more access. Private fields stay on the server until an answer is submitted.
- Test against temp databases, never a real collection.
- No AI or tool attribution in commits, code comments or docs. Keep comments brief and only where they add something.
- Markdown paragraphs are one line each (no hard wrapping).
