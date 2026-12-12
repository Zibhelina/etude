---
title: Computer science flashcards that run code
description: Use JavaScript tests, bug hunts, graph walks and regex challenges to practice the parts of a solution you keep missing.
kicker: Study guides
kicker-sub: computer science flashcards that run code
last-updated: 2026-12-12
---

# Computer science flashcards that run code

> Etude lets computer science students solve small problems inside a flashcard. Run JavaScript against tests, find the faulty line in a loop or visit graph nodes in breadth-first order. Keep derivations in Markdown with KaTeX, and schedule another attempt at the exact step you missed instead of rereading the solution.

## Turn a failed test into practice

1. Start with a function that should return the first index of a target. Include an empty array, a missing target and a duplicate in its tests.
2. Write the function on a `code` card. Check what happens when the target is at index zero.
3. In the [showcase pack](docs/card-types), use `bug-hunt` to isolate a bad line, `graph-walk` for BFS or DFS and `regex` to test patterns against hidden cases.

On desktop, keep the reasoning in a [Markdown folder](docs/local-folders). To reuse a problem set, version a [JSON pack](docs/packs) and import it with the [CLI](docs/cli). An [MCP client](docs/mcp) is optional.

## When another tool fits better

Use an IDE for a project with dependencies, a debugger and a full test suite. Keep [Obsidian](vs/obsidian) if your notes depend on its plugins.

[Open the web app](app/) · [Download Etude](download.html)

## FAQ

### Can I run Python tests?

The built-in code card runs JavaScript tests. Syntax highlighting for another language does not mean the card executes it.

### Do I need an AI key?

No. JavaScript tests and the showcase drills check your work locally.
