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
