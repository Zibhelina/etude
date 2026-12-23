---
title: Etude Sync & End-to-End Encryption
description: How Etude Sync keeps your local SQLite collection, Notebook notes, media, and optional local folders in step across devices with AES-256-GCM encryption, Argon2id key derivation, plans, mobile subscriptions, and free self-hosting.
section: Sync & Sharing
order: 12
schema: article
last-updated: 2026-12-08
---

Etude Sync keeps a full local collection on every device so you can study and write offline, then merges encrypted events through `sync.etude.study`, a self-hosted AGPL-3.0 `etude-cloud` server, or a shared local folder (Syncthing, Dropbox, or a network drive). With a Sync password enabled, everything leaves your device encrypted with AES-256-GCM and a key wrapped by Argon2id—the server stores only ciphertext and never sees your cards, notes, answers, or deck names.

## How local event logs and identities work

Enabling Sync installs SQLite triggers inside your collection database. Every insert, update, and delete runs inside the engine's normal transaction and advances a persisted hybrid logical clock (SQLite wall time, logical counter, and a random device ID). Rolled-back writes produce no events. Sync drains raw changes into field-level registers and an append-only event log.

- **Stable identities:** Decks, attempts, and reviews carry stable random sync IDs alongside their local integer handles. Cards derive their identity from their initial `(item, face)` pair, which stays stable even if a face is renamed. Items, presets, card types, and schedulers reuse their existing stable IDs.
- **Deterministic conflict resolution:** Field registers compare `(wall time, logical counter, device id)`. JSON object leaves merge independently; arrays merge as a single field; item tag membership merges per tag.
- **Deletions and Market re-installs:** Entity deletions record permanent tombstones. If you delete a Market deck and later reinstall it, Sync deterministically assigns fresh item IDs (`<id>.r1`, `<id>.r2`, …) based on the pack and tombstones so every device picks the same IDs and merges cleanly.
- **Offline review replay:** Reviews and attempts carry independent IDs, so simultaneous offline reviews on two devices both survive. After merging, Etude replays only affected cards in timestamp order (breaking ties by stable review ID) using UTC study-day boundaries and a deterministic fuzz seed derived from the card key and review number. Review undo records a retraction tombstone for that device's own latest review only.
- **Incremental projection and snapshots:** Changed keys are tracked in `sync_dirty` so normal syncs rebuild only the affected rows. New devices joining a cloud vault download a chunked, gzip-compressed, AES-256-GCM encrypted snapshot (50,000 registers per part) written periodically by desktop/CLI clients rather than replaying the full historical log.

> [!NOTE]
> Snapshot-based Ask Etude undo (`etude agent undo`) is disabled on synced collections because restoring a whole SQLite file would overwrite sync identity and causality. Use normal edits or review undo instead.

## What syncs (and what stays local)

Sync runs in two phases: **collection data first** (events, card-type assets, and incremental projection), followed by **media files in the background**. Reviews and edits appear immediately without waiting for large audio or image transfers; missing images display a placeholder until their blob finishes downloading.

| Category | Synced across devices | Stays local to each device |
| --- | --- | --- |
| **Flashcards & study** | Decks (names, hierarchy, descriptions, instructions, presets, order, archive state), presets, items & individual JSON fields, tags & tag metadata, custom card types & assets, custom schedulers, attempts, graded answers, reviews, card suspension/burial/reset/due overrides | Local SQLite integer handles, sync cursors, pending outbox state |
| **Notebook & media** | Pages, folders, canvases, Kanban boards, PDFs, files, web files, tree positions, titles, icons, styling, pins, collection media files (`files/<sha256>.<ext>`), and opted-in local folders | "Jump back in" recent-open timestamps, unshared local disk folders, notes inside E2E [shared spaces](sharing) (which sync via their own space log) |
| **Settings & appearance** | `dayStartHour`, `learnAheadMinutes`, active theme & custom themes, display name, avatar & banner, Minimi appearance/personality, agent profiles & default profile, card type preferences, Vim keys, sounds, holiday options | All AI provider URLs, model selections, language, env-key names, API keys (`$ETUDE_HOME/.env`), ChatGPT OAuth tokens, external ACP agent commands (`ai.agents`), per-provider AI consent, Market catalog URL, window/sidebar state, Ask Etude chats & attachments, account/Sync tokens & vault keys |

### Syncing local folders

Desktop folders opened in the Notebook can be opted into file-by-file Sync (`etude folder sync ...` or folder settings). Each file is hashed and synchronized with a three-way comparison between local disk, synced registers, and the last agreed state (`local_sync_files`). Replaced or removed file blobs are cleaned up automatically once no synced folder references them.

## End-to-end encryption architecture

Etude Sync implements `etude-cloud`'s version-1 cryptographic scheme:

- **Vault key:** A random 256-bit key generated on the first device. Subkeys for events, blobs, and snapshots are derived via HKDF (for example, `etude-snapshots-v1` for snapshot parts).
- **Cipher & authentication:** Every event, media blob, and snapshot part is encrypted client-side with **AES-256-GCM**. Event AAD binds the event ID; snapshot AAD binds `etude-snapshot:v1:<id>:<seq>:<part>` so the server cannot reorder, drop, or mix parts.
- **Content-addressed ciphertext:** Encrypted media blobs are named by the SHA-256 hash of their ciphertext. Plaintext hashes and filenames travel only inside encrypted events.
- **Password wrapping & recovery key:** Your Sync password is stretched with **Argon2id** (64 MiB memory, 3 passes, 1 lane) to wrap the 256-bit vault key. Setup also wraps the vault key with a checksummed **240-bit recovery key**, displayed once with an explicit confirmation prompt. Neither your password nor your recovery key is ever saved to disk or sent to the server.

### Two vault modes

When using a cloud server, `etude sync status` reports `mode` as one of two values:

- **`password` (end-to-end encrypted):** Unlocking a new device requires your Sync password or recovery key. The server never possesses the vault key. Shared-folder sync always uses this mode.
- **`server` (no Sync password, optional):** If you skip creating a Sync password, the server stores a server-wrapped copy of the vault key and releases it to devices that signed in within the last 10 minutes. Data still travels and rests as ciphertext, but this mode is **not** zero-knowledge—the server operator or someone who compromises your email account can read your collection.

You can upgrade from `server` to `password` at any time with **Settings → Sync → Add a Sync password** (`etude sync protect`), which wraps the vault key with your new password and recovery key and deletes the server's copy in the same atomic write.

> [!WARNING]
> With a Sync password enabled, Etude cannot reset your password or recover your vault if you lose both your Sync password and your recovery key. Your local devices keep their full collections untouched, and you can reset and re-sync from an existing device.

### Local credential storage

On desktop and CLI, device tokens and the unwrapped vault key are stored per collection under `$ETUDE_HOME/sync/` (directory `0700`, files `0600`). Account tokens live in `$ETUDE_HOME/account.json` (`0600`). In the browser edition (`etude.study/app`), credentials live in the worker's OPFS-backed store. Remember that your local SQLite database and media cache remain plaintext on your own devices.

## Plans, AI credits & mobile subscriptions

Etude itself is free and open source (AGPL-3.0) with no limits on decks, cards, notes, or local folder sync. Paid plans cover hosted cloud Sync storage and optional hosted Etude AI credits (see [../sync](../sync) for full billing details):

| Plan | Monthly | Yearly | Encrypted Sync storage | Included Etude AI credits |
| --- | --- | --- | --- | --- |
| **Free** | US$0 | US$0 | Local / folder / self-hosted | 1,000 welcome credits + 100 / month |
| **Basic** | US$5 / mo | US$40 / yr | 2 GB | 5,000 / month |
| **Plus** | US$10 / mo | US$80 / yr | 20 GB | 20,000 / month |
| **Max** | US$20 / mo | US$160 / yr | 100 GB | 60,000 / month |

- **Prepaid AI credit packs (no subscription, never expire):** **10,000 credits for US$5** or **50,000 credits for US$20** on the web (also available as one-time in-app purchases on iOS and Android). Bring-your-own API keys, ChatGPT Plus/Pro OAuth, and local models stay free on every tier.
- **Desktop & web checkout:** Subscriptions and credit packs on desktop and web are billed through Polar (merchant of record) via `etude.study` or `etude account subscribe` / `etude account credits --buy 10k|50k`.
- **iOS & Android in-app subscriptions:** The iOS and Android apps support subscribing to Basic, Plus, and Max (monthly or yearly) and buying prepaid AI credit packs directly through Apple App Store (StoreKit) and Google Play Billing, with localized store pricing and restore-purchases support inside **Settings → Sync**.
- **Canceling:** Your local collections are never affected. Hosted Sync remains active until the end of the billing period, after which encrypted server data is retained for 90 days before deletion.

## Account security: passkeys, 2FA & devices

An Etude account uses passwordless sign-in (6-digit one-time email codes valid for 15 minutes) or WebAuthn passkeys:

- **Passkeys:** Register and manage passkeys in **Settings → Account** (supported on `etude.study` and `localhost`). Passkeys can sign in on their own.
- **Two-step sign-in (TOTP 2FA):** Add an authenticator app (`etude account authenticator --qr etude-qr.svg`, confirm with `etude account authenticator-confirm <code>`, then enable with `etude account two-factor-on`). Enabling 2FA generates 10 single-use recovery codes displayed once. Subsequent email sign-ins require a second factor via `etude account second-factor` (or `etude sync second-factor`).
- **Device management:** View, rename, or revoke signed-in devices in **Settings → Account** or via `etude account devices` and `etude account revoke <device-id>`. Sensitive actions (revoking another device, changing email, enabling/disabling 2FA, unlocking a cloud vault, or deleting your account) require a sign-in within the last 10 minutes.
- **Data export & account deletion:** Export all server-side account records as JSON (`etude account export -o account.json`) or delete your cloud account (`etude account delete --confirm you@example.com --yes`). Deleting your account removes server devices, passkeys, vault data, and entitlements while leaving local collections intact.

## CLI workflow

```bash
# 1. Connect to hosted or self-hosted Sync
etude sync setup --server https://sync.etude.study

# 2. Sign in by email (add `etude sync second-factor <code>` if 2FA is enabled)
etude sync signin --email you@example.com
etude sync verify "482 913"

# 3. Create or unlock an E2E-encrypted vault (password read from stdin, never argv)
etude sync unlock < password-file
# Or unlock with your recovery key:
etude sync unlock --recovery < recovery-file

# 4. Sync now (waits for both collection and media) and inspect status
etude sync now
etude sync status

# 5. Manage Sync password protection
etude sync protect < new-password-file       # upgrade server-key vault to E2E
etude sync password < current-and-new-lines  # rotate Sync password (2 lines on stdin)
etude sync unprotect --yes                   # drop Sync password (server holds key)
etude sync off                               # sign out & remove local Sync key
```

## Free self-hosting & shared-folder sync

You never have to pay for Sync if you prefer to run your own infrastructure:

- **Self-hosted `etude-cloud` (AGPL-3.0):** Run the open-source Sync server from [Zibhelina/etude-cloud-public](https://github.com/Zibhelina/etude-cloud-public) on your own machine, NAS, or VPS with no storage limits beyond your disk — including Docker Compose, Tailscale, and file-based verification codes without SMTP. See the full [Self-Hosting Etude Sync guide](self-hosting). Point Etude at it via **Settings → Account → Server**, `etude account server https://sync.example.com`, `etude sync setup --server https://sync.example.com`, or the `ETUDE_CLOUD_URL` environment variable (a saved server choice takes precedence over the env var). HTTPS is required for all non-localhost URLs, and browser/PWA clients need their exact origin (`https://etude.study`) listed in the server's `ETUDE_CLOUD_ORIGINS`.
- **Accountless shared folder (desktop & CLI):** Sync through any directory mirrored by Syncthing, Dropbox, iCloud Drive, or a NAS—no account and no server required:

```bash
etude sync setup --folder ~/Sync/Etude
etude sync unlock < password-file
etude sync now
```

The folder stores `keys.json`, per-device encrypted event files, and encrypted blobs—always protected by your Sync password.

## Related docs

- [Self-Hosting Etude Sync](self-hosting) — Docker Compose, Tailscale, Synology NAS, file-based verification codes, and connecting desktop + mobile PWAs
- [Sharing Notes & Decks](sharing) — E2E-encrypted collaborative spaces, JSON packs, and Market publishing
- [Security, Privacy & Data Flow](security) — full network matrix and cryptographic trust model
- [Local HTTP API & Embeds](http-api) — `/api/sync/*` and `/api/account/*` endpoints
