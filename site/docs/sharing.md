---
title: Sharing Notes & Decks
description: Collaborate on Notebook folders and pages via end-to-end encrypted shared spaces with live cursors and block-level merging, or share decks, courses, and card types via JSON packs and Etude Market.
section: Sync & Sharing
order: 13
schema: article
last-updated: 2026-12-08
---

Etude supports two distinct sharing models: **end-to-end encrypted shared spaces** for live, multi-person collaboration on Notebook folders and pages, and **idempotent JSON packs / Etude Market entries** for sharing flashcard decks, custom card types, courses, plugins, and themes. Shared spaces require an active Etude Sync subscription only for the person who creates the share—invited viewers and editors only need a free Etude account.

## Sharing Notebook folders and pages

Right-click any Notebook folder or page and choose **Share…** (or click the **Share** button at the top of a page) to turn it into a shared space:

- **Invite by email:** Enter a collaborator's email address and choose **Can edit** or **Can view**. Owners and editors can invite additional members.
- **Accepting invites:** Pending invites appear at the top of the invited person's Notes sidebar as soon as they sign in with that email. Accepting places the shared folder at the top level of their Notebook or inside any folder they choose.
- **Roles and permissions:**
  - **Owner:** Full edit access, changes member roles, removes members, or stops sharing.
  - **Editor (`edit`):** Edits pages, canvases, files, PDFs, images, subfolders, and invites new members.
  - **Viewer (`view`):** Sees a read-only copy ("View only") enforced in the app, the CLI, and `etude mcp`.
- **Leaving or stopping a share:** When a member leaves (**Leave**) or the owner stops sharing (**Stop sharing**), the notes stay on each person's device as their own local copy—nothing is deleted from disk.
- **What stays personal:** Pins, your "Jump back in" list, and where you place the shared folder in your own Notebook tree stay local to you.

> [!NOTE]
> Shared spaces do not require a Sync password or manual key exchange. Signing in to your Etude account on any device automatically enrolls that device; another online device in the space wraps and delivers the space key within seconds ("Getting the key from another device…").

## Live presence, cursors & block-level merging

While two or more people work in the same shared space, Etude keeps everyone in step automatically:

- **Live cursors and awareness:** Each collaborator gets a stable color (chosen from 8 hues distinct from your accent). On a page, you see their caret and name tag (which shrinks to a dot when idle) plus selection highlights; on a canvas, you see their `(x, y)` cursor position. The top bar shows who is in the folder (with a ring around people on the current page), the sidebar puts a dot on pages others have open, and pages display `Edited by <name> · <time>`.
- **Faster sync while co-editing:** Normally a shared space syncs every 3 seconds while the app or `etude serve` is running. Whenever someone else is active on the page you have open, that space increases its sync cadence to every 1 second.
- **Activity strip:** The Share dialog (and `etude share activity`) displays each member's last seen time, last edit time, 7-day / 30-day / total edit counts, and a 14-day UTC activity strip.
- **Block-by-block merge:** Each device tracks the last common agreed state per note. Concurrent edits to the same page merge block by block; if two people edit the exact same block simultaneously, **both versions are preserved one after the other** so no work is ever silently overwritten. Concurrent deletes lose to concurrent edits.

## Cryptographic design of shared spaces

Shared spaces are end-to-end encrypted per device, similar to Signal/WhatsApp group keys:

1. **Per-device identity:** On first use, each signed-in device generates an **ECDH P-256** keypair and publishes only the public key to the server. The private key and unwrapped space keys live locally in `$ETUDE_HOME/share/<account-id>.json` (`0600`). Signing out deletes that device's public key and wrapped keys from the server.
2. **Per-epoch space keys:** Each space has a random 256-bit key per **epoch** (spaces rotate immediately to epoch 2 on creation so keys bind to the server-assigned space ID). The space key is wrapped individually for each member device using ECIES (ephemeral P-256 ECDH + HKDF with info `etude-space-key-v2:<space>:<epoch>:<device>` + AES-256-GCM with the same string as AAD).
3. **Key rotation on member removal:** When an owner removes someone, the owner's device rotates the space to a new epoch and wraps the new key only for remaining members' devices. Removed members keep a read-only local snapshot of what they already had and cannot decrypt anything written afterward.
4. **Encrypted content and presence:** Space names, root notes, note bodies, media blobs, and live presence payloads (`{ v: 1, note, kind, sel, block, typing, at }` with AAD `presence:<space>:<device>`) are all encrypted with AES-256-GCM under the space key. Presence entries are held in server memory for 40 seconds and expire automatically when a tab closes.

> [!IMPORTANT]
> **Current limits:** Events in a shared space are capped at **1 MiB** per note update, and each space holds **1 GiB** by default. Key-fingerprint verification between members is not yet implemented, and a newly signed-in device needs at least one other authorized device in the space to come online once to deliver the wrapped key.

## CLI workflow (`etude share`)

All `etude share` commands output JSON. While `etude serve` or the desktop app is running, shared spaces sync automatically in the background; headless scripts can trigger a pass explicitly with `etude share sync`.

```bash
# Create a shared space from a Notebook folder or page
etude share create "Algorithms"

# Invite collaborators (default role is edit; pass --role view for read-only)
etude share invite "Algorithms" alex@example.com --role view

# Inspect spaces, pending invites, and members
etude share list
etude share members "Algorithms"

# Accept or decline an invite (use the spc_... id from `etude share list`)
etude share accept spc_01abc... --parent "Courses"
etude share decline spc_01abc...

# Manage roles, membership, and lifecycle
etude share role "Algorithms" alex@example.com edit
etude share remove "Algorithms" alex@example.com
etude share leave "Algorithms"    # member leaves (keeps local copy)
etude share stop "Algorithms"     # owner deletes share on server (keeps local copy)

# Sync now, inspect live presence, and view 14-day activity
etude share sync
etude share who "Algorithms/Week 1"
etude share activity "Algorithms"
```

> [!NOTE]
> For safety, Ask Etude and `etude mcp` are blocked from running write commands under `etude share` (`create`, `invite`, `role`, `remove`, `accept`, `decline`, `leave`, `stop`) so prompt injection can never expose private notes.

## Sharing decks, courses & card types

Flashcard decks, custom card types, custom schedulers, courses, plugins, and themes are shared as portable files rather than live spaces:

- **Single-file JSON packs:** Export any deck or search query with `etude pack export --deck "Networks" -o networks.pack.json`. Packs bundle decks, presets, tag instructions, custom card types (with embedded base64 assets), custom schedulers, and items—without your personal review history. Recipients import with `etude pack import networks.pack.json` (idempotent updates preserve their own FSRS progress). See [JSON Packs Format](packs).
- **Etude Market (free & paid):** Publish decks, courses, card types, plugins, or themes to the community GitHub catalog (`Zibhelina/etude-market`), host your own private Market repository for a class or team, or sell paid decks on the hosted Market. See [Etude Market & Publishing](market).
- **Note exports:** Export individual Notebook pages as Markdown or HTML via the page menu or `GET /api/notes/:id/export`.

> [!TIP]
> Purchased decks from the paid Market are automatically withheld from `etude pack export` and `etude market publish` (your other devices receive them via [Etude Sync](sync) or your Market Library).

## Related docs

- [Etude Sync & End-to-End Encryption](sync) — syncing your own devices
- [Etude Market & Publishing](market) — publishing free and paid decks, courses, types, themes, and plugins
- [JSON Packs Format](packs) — portable single-file deck format
- [Local HTTP API & Embeds](http-api) — `/api/share/*` endpoints
