---
title: Self-Hosting Etude Sync
description: Step-by-step guide to self-hosting etude-cloud (AGPL-3.0) with Docker Compose, Tailscale, Synology NAS, file-based verification codes without SMTP, and syncing Windows/macOS/Linux desktop apps with Android & iOS mobile PWAs.
section: Sync & Sharing
order: 12.5
schema: howto
last-updated: 2026-12-23
---

Etude works completely offline with zero account required. When you want encrypted multi-device sync without a subscription, you can self-host the open-source **`etude-cloud`** server ([Zibhelina/etude-cloud-public](https://github.com/Zibhelina/etude-cloud-public), AGPL-3.0) for free, or sync desktop collections through an accountless shared folder.

## Supported platforms & capabilities

| Capability | Self-hosted `etude-cloud` | Shared-folder sync |
|---|---|---|
| **Windows, macOS & Linux desktop** | Supported | Supported |
| **CLI (`etude sync`)** | Supported | Supported |
| **Android & iOS mobile PWAs (`etude.study/app`)** | Supported (over HTTPS + `ETUDE_CLOUD_ORIGINS`) | Not available (browser sandbox) |
| **Native iOS & Android apps** | Supported | Not available |
| **End-to-end encryption (AES-256-GCM + Argon2id)** | Yes (with Sync password) | Yes (always) |
| **Multiple accounts (e.g. family)** | Yes (separate encrypted vaults + optional shared spaces) | One vault per shared folder |
| **Verification codes without SMTP** | Yes (`ETUDE_CLOUD_MAILER=file` writes codes to `data/outbox/`) | No sign-in required |
| **Storage limits** | Your disk (configurable via `ETUDE_CLOUD_QUOTA_BYTES`) | Your shared folder |

## 1. Clone `etude-cloud-public`

The public self-hosting repository is **[github.com/Zibhelina/etude-cloud-public](https://github.com/Zibhelina/etude-cloud-public)** (AGPL-3.0):

```sh
git clone https://github.com/Zibhelina/etude-cloud-public.git etude-cloud
cd etude-cloud
```

> [!NOTE]
> **Docker images:** There is no prebuilt registry image yet. Both included Compose files (`compose.proxy.yaml` and `compose.yaml`) build the container cleanly from the repository's `Dockerfile` (`node:26-slim`, zero build step, unprivileged `uid 1000`).

## 2. Configure `.env`

```sh
cp .env.example .env
```

Update these settings in `.env`:

| Variable | Recommended value | Why |
|---|---|---|
| `ETUDE_CLOUD_BILLING` | `off` | Grants Sync to every account on your server. **Keep set to `off`** (the code's fallback default is `on`). |
| `ETUDE_CLOUD_MARKET` | `off` | Disables paid Market routes. **Keep set to `off`.** |
| `ETUDE_CLOUD_PUBLIC_URL` | `https://<machine>.<tailnet>.ts.net` or `https://sync.example.com` | Base HTTPS URL of your server. |
| `ETUDE_CLOUD_RP_ID` | `<machine>.<tailnet>.ts.net` or `sync.example.com` | Hostname only (no scheme, no port) for passkeys. |
| `ETUDE_CLOUD_ORIGINS` | `https://<your-host>,https://etude.study,capacitor://localhost,https://localhost` | Allowed browser CORS origins. **Include `https://etude.study`** so web and mobile PWAs on Android and iOS can connect. |
| `ETUDE_CLOUD_MAILER` | `file` (default), `smtp`, or `resend` | How 6-digit sign-in codes are delivered. |
| `ETUDE_CLOUD_TRUST_PROXY` | `on` | Set `on` behind Tailscale Serve, Caddy, Synology Reverse Proxy, Nginx, or Traefik. |
| `ETUDE_CLOUD_PROXY_HOPS` | `1` | Number of reverse proxies in front of `etude-cloud`. |
| `ETUDE_CLOUD_QUOTA_BYTES` | `1073741824` (1 GB) or higher | Storage limit per account in bytes (e.g. `10737418240` for 10 GB). |

### File-based verification codes without SMTP

Private and family deployments do **not** need an external SMTP server.

With `ETUDE_CLOUD_MAILER=file` (the default), nothing leaves your server. Every sign-in writes a JSON file to `data/outbox/` containing the 6-digit verification code (`meta.code`) and magic-link URL. Read the newest code directly on the host or NAS:

```sh
ls -t data/outbox/*.json | head -1 | xargs grep -o '"code": "[0-9]*"'
```

If you want codes emailed automatically instead, set `ETUDE_CLOUD_MAILER=smtp` with `ETUDE_CLOUD_SMTP_URL=smtps://user:password@smtp.example.com:465` and `ETUDE_CLOUD_MAIL_FROM=Etude <etude@example.com>`, or `ETUDE_CLOUD_MAILER=resend` with `ETUDE_CLOUD_RESEND_API_KEY`.

## 3. Deploy the server

### Option A: Docker Compose behind Tailscale or an existing reverse proxy (Synology NAS, Nginx, Traefik)

Use `compose.proxy.yaml` when ports 80/443 are already used (such as on a Synology NAS) or when exposing the server privately over Tailscale:

```sh
mkdir -p data && sudo chown 1000:1000 data
docker compose -f compose.proxy.yaml --env-file .env up -d --build
```

Expose over HTTPS inside your Tailscale tailnet with zero public ports:

```sh
tailscale serve --bg --https=443 http://127.0.0.1:4800
curl -s https://<machine>.<tailnet>.ts.net/v1/health
```

Verify the health JSON reports `"ok":true,"billing":false,"market":false`.

> [!TIP]
> **Synology NAS checklist:**
> - Ensure `data/` is owned by `uid 1000` (`chown 1000:1000 data`) — the container runs as unprivileged `node` (`uid 1000`) with a read-only root filesystem.
> - Enable **MagicDNS** and **HTTPS Certificates** in Tailscale so `tailscale serve` provisions valid TLS certificates automatically.
> - If routing through Synology DSM's **Control Panel → Login Portal → Advanced → Reverse Proxy**, forward HTTPS to `http://127.0.0.1:4800` (or set `ETUDE_BIND_ADDR=0.0.0.0` in `.env` if proxying across a container bridge).

### Option B: Docker Compose with a public domain (automatic HTTPS via Caddy)

Point your domain's DNS record at your host, open ports 80 and 443, and add to `.env`:

```sh
ETUDE_ENV_FILE=.env
ETUDE_DOMAIN=sync.example.com
ETUDE_ACME_EMAIL=you@example.com
```

Then start both the app and Caddy:

```sh
mkdir -p data && sudo chown 1000:1000 data
docker compose --env-file .env up -d --build
curl -s https://sync.example.com/v1/health
```

### Option C: Without Docker (Node.js 26+)

```sh
npm ci --omit=dev --ignore-scripts
mkdir -p data
node --env-file=.env src/main.ts
```

Use `node --env-file=.env` rather than `source .env` in bash because `ETUDE_CLOUD_MAIL_FROM` contains `<…>` angle brackets.

## 4. Connect Windows desktop, mobile PWAs, and CLI

1. **Windows, macOS & Linux desktop app:**
   - Open **Settings → Sync** (or **Settings → Account → Etude server**).
   - Under **Turn on Etude Sync**, enter your server URL (e.g. `https://<machine>.<tailnet>.ts.net` or `https://sync.example.com`), enter your email, and click **Send code**.
   - Type the 6-digit code (from `data/outbox/` with `MAILER=file`, or your email inbox).
   - Choose a Sync password on the first device and save the recovery key shown once.
2. **Android & iOS mobile PWAs:**
   - Connect your phone to Tailscale (for private servers) and verify `https://etude.study` is listed in `ETUDE_CLOUD_ORIGINS`.
   - Open [`https://etude.study/app/`](../app/) (or install it to your home screen as a PWA).
   - Open **Settings → Sync** (or **Settings → Account → Etude server**), enter your HTTPS server URL, sign in with the 6-digit code, and unlock with the same Sync password.
3. **CLI:**
   ```sh
   etude sync setup --server https://sync.example.com
   etude sync signin --email you@example.com
   etude sync verify <code>
   etude sync unlock < password-file
   etude sync now
   ```

With `ETUDE_CLOUD_BILLING=off`, **Settings → Sync** shows **"Included on this server"** and never prompts for paid plans.

## 5. Backups & upgrades

Server data lives in `data/etude-cloud.db` (SQLite) and `data/blobs/` (already encrypted by your devices).

Create a consistent online snapshot while the server runs:

```sh
docker compose -f compose.proxy.yaml exec app node src/tools/snapshot.ts /data /data/backup.db
```

Copy `data/backup.db` (as `etude-cloud.db`) and `data/blobs/` to off-host storage. To upgrade, take a snapshot first, then pull and rebuild:

```sh
git pull
docker compose -f compose.proxy.yaml --env-file .env up -d --build
```

## Accountless shared-folder sync (desktop & CLI)

If you only need desktop-to-desktop sync over Syncthing, Dropbox, iCloud Drive, or a mounted NAS folder, no server is needed:

```sh
etude sync setup --folder ~/Sync/Etude
etude sync unlock < password-file
etude sync now
```

## Related docs

- [Etude Sync & End-to-End Encryption](sync) — HLC event log, conflict resolution, snapshots, and encryption details
- [Sharing Notes & Decks](sharing) — E2E-encrypted collaborative Notebook spaces across accounts on your server
- [Security, Privacy & Data Flow](security) — full network matrix and trust model
- [etude-cloud-public on GitHub](https://github.com/Zibhelina/etude-cloud-public) — server source code, `Dockerfile`, Compose files, and API reference
