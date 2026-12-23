# Self-Hosting Etude Sync

Etude works completely offline on a single device with zero account required. When you want encrypted multi-device sync without paying for hosted Etude Sync, you have two free options:

1. **Self-hosted `etude-cloud` (AGPL-3.0):** Run your own private Sync server from [Zibhelina/etude-cloud-public](https://github.com/Zibhelina/etude-cloud-public). Syncs **Windows, macOS, and Linux desktop apps**, the **CLI**, **mobile PWAs on Android and iOS** (`https://etude.study/app/`), and native mobile apps. Supports multiple accounts (e.g. family members) with separate end-to-end encrypted vaults, optional shared Notebook spaces, and file-based verification codes with zero SMTP setup.
2. **Accountless shared-folder sync (desktop & CLI):** Exchange encrypted event files through any folder already mirrored by Syncthing, Dropbox, iCloud Drive, or a NAS — no server and no account at all.

---

## Option 1: Self-host `etude-cloud`

**Source repository:** [https://github.com/Zibhelina/etude-cloud-public](https://github.com/Zibhelina/etude-cloud-public) (AGPL-3.0)

### Requirements

- **Host:** Linux server, home server, NAS with Docker (such as a Synology NAS with Container Manager), Raspberry Pi 4+, or small VPS.
- **Runtime:** Docker with Compose v2 (builds directly from the included `Dockerfile` — there is no prebuilt registry image yet) or Node.js 26+.
- **HTTPS:** Required for remote devices, WebAuthn passkeys, and mobile PWAs (`https://etude.study/app/`). Desktop and CLI also accept plain `http://localhost` for local testing. You can get automatic HTTPS with either:
  - **[Tailscale](https://tailscale.com)** (`tailscale serve --bg --https=443 http://127.0.0.1:4800`) for a private `https://<machine>.<tailnet>.ts.net` endpoint with no open internet ports, or
  - Your own domain with the included Caddy reverse proxy (or an existing Nginx / Traefik / Synology reverse proxy).

### 1. Clone the repository

```sh
git clone https://github.com/Zibhelina/etude-cloud-public.git etude-cloud
cd etude-cloud
```

### 2. Create `.env`

```sh
cp .env.example .env
```

Edit these variables in `.env`:

| Variable | Recommended value | Purpose |
|---|---|---|
| `ETUDE_CLOUD_BILLING` | `off` | Grants Sync to every account on your server. **Must be set to `off`** (the code's fallback default is `on`). |
| `ETUDE_CLOUD_MARKET` | `off` | Disables paid Market endpoints. **Must be set to `off`.** |
| `ETUDE_CLOUD_PUBLIC_URL` | `https://<machine>.<tailnet>.ts.net` or `https://sync.example.com` | Public/tailnet HTTPS base URL of your server. |
| `ETUDE_CLOUD_RP_ID` | `<machine>.<tailnet>.ts.net` or `sync.example.com` | Hostname only (no scheme, no port) for passkeys. |
| `ETUDE_CLOUD_ORIGINS` | `https://<your-host>,https://etude.study,capacitor://localhost,https://localhost` | Allowed browser CORS origins. **Include `https://etude.study`** so web and mobile PWAs (Android & iOS) can talk to your server. |
| `ETUDE_CLOUD_MAILER` | `file` (default), `smtp`, or `resend` | Delivery mode for 6-digit verification codes. |
| `ETUDE_CLOUD_TRUST_PROXY` | `on` | Trust `X-Forwarded-For` from Tailscale Serve, Caddy, Synology Reverse Proxy, Nginx, or Traefik. Set `off` only without a proxy. |
| `ETUDE_CLOUD_PROXY_HOPS` | `1` | Number of reverse proxies in front of `etude-cloud`. |
| `ETUDE_CLOUD_QUOTA_BYTES` | `1073741824` (1 GB) or higher | Per-account storage quota in bytes (e.g. `10737418240` for 10 GB). |

### File-based verification codes (no SMTP required)

Yes — private deployments do **not** need an external SMTP service.

With `ETUDE_CLOUD_MAILER=file` (the default), nothing is sent over the network. Each sign-in writes a JSON message into `data/outbox/` containing the 6-digit verification code (`meta.code`) and magic-link URL. Read the latest code on your server or NAS with:

```sh
ls -t data/outbox/*.json | head -1 | xargs grep -o '"code": "[0-9]*"'
```

If you prefer emailed codes for family members, switch to `ETUDE_CLOUD_MAILER=smtp` with `ETUDE_CLOUD_SMTP_URL=smtps://user:password@smtp.example.com:465` and `ETUDE_CLOUD_MAIL_FROM=Etude <etude@example.com>`, or `ETUDE_CLOUD_MAILER=resend` with `ETUDE_CLOUD_RESEND_API_KEY`.

### 3. Deploy

#### A. Docker Compose behind Tailscale or an existing reverse proxy (Synology NAS, Nginx, Traefik)

Use `compose.proxy.yaml`, which runs only the `etude-cloud` container on `127.0.0.1:4800` and never binds ports 80 or 443:

```sh
mkdir -p data && sudo chown 1000:1000 data
docker compose -f compose.proxy.yaml --env-file .env up -d --build
```

Expose over HTTPS inside your Tailscale tailnet:

```sh
tailscale serve --bg --https=443 http://127.0.0.1:4800
curl -s https://<machine>.<tailnet>.ts.net/v1/health
```

You should get `{"ok":true,...,"billing":false,"market":false,...}`.

**Synology NAS notes:**
- The container runs as the unprivileged `node` user (`uid 1000`) with a read-only root filesystem, so ensure `data/` is writable by `uid 1000` (`chown 1000:1000 data`).
- Enable **MagicDNS** and **HTTPS Certificates** in your Tailscale admin console so `tailscale serve` automatically serves valid TLS certificates.
- If using Synology DSM's built-in **Control Panel → Login Portal → Advanced → Reverse Proxy** instead of `tailscale serve`, point the reverse proxy at `http://127.0.0.1:4800` (or set `ETUDE_BIND_ADDR=0.0.0.0` in `.env` if the proxy connects over a Docker bridge).

#### B. Docker Compose with your own public domain (automatic HTTPS via Caddy)

Point your domain's DNS record at your server, open ports 80 and 443, and add to `.env`:

```sh
ETUDE_ENV_FILE=.env
ETUDE_DOMAIN=sync.example.com
ETUDE_ACME_EMAIL=you@example.com
```

Then start the stack:

```sh
mkdir -p data && sudo chown 1000:1000 data
docker compose --env-file .env up -d --build
curl -s https://sync.example.com/v1/health
```

#### C. Without Docker (Node.js 26+)

```sh
npm ci --omit=dev --ignore-scripts
mkdir -p data
node --env-file=.env src/main.ts
```

Use `node --env-file=.env` rather than `source .env` (angle brackets in `ETUDE_CLOUD_MAIL_FROM` are shell syntax in bash).

### 4. Connect desktop, mobile PWAs, and CLI

Self-hosted Sync is supported across **Windows, macOS, and Linux desktop apps**, **mobile PWAs on Android and iOS** (`https://etude.study/app/`), native mobile apps, and the **CLI**:

- **Windows / macOS / Linux desktop app:** Open **Settings → Sync** (or **Settings → Account → Etude server**), enter your server URL (for example `https://<machine>.<tailnet>.ts.net`), enter your email, click **Send code**, type the 6-digit verification code, and set a Sync password. Save the recovery key shown once on vault creation.
- **Android & iOS mobile PWAs:** Connect the phone to your Tailscale tailnet (for private deployments), ensure `https://etude.study` is in `ETUDE_CLOUD_ORIGINS` on your server, open `https://etude.study/app/` (or its home-screen PWA), open **Settings → Sync** (or **Settings → Account → Etude server**), enter the same HTTPS server URL, sign in, and unlock with the same Sync password.
- **CLI:**
  ```sh
  etude sync setup --server https://sync.example.com
  etude sync signin --email you@example.com
  etude sync verify <code>
  etude sync unlock < password-file
  etude sync now
  ```

### 5. Backups & upgrades

All server state lives in `data/etude-cloud.db` (SQLite) and `data/blobs/` (already end-to-end encrypted by your devices).

Take an online consistent snapshot before upgrading or as a daily backup:

```sh
docker compose -f compose.proxy.yaml exec app node src/tools/snapshot.ts /data /data/backup.db
```

Copy `data/backup.db` (as `etude-cloud.db`) and `data/blobs/` off the host. To upgrade, pull the latest commits and rebuild:

```sh
git pull
docker compose -f compose.proxy.yaml --env-file .env up -d --build
```

For full server internals, encryption details, and S3 blob storage options, see [docs/self-host.md](https://github.com/Zibhelina/etude-cloud-public/blob/main/docs/self-host.md) and [docs/crypto.md](https://github.com/Zibhelina/etude-cloud-public/blob/main/docs/crypto.md) in `etude-cloud-public`.

---

## Option 2: Accountless shared-folder sync (desktop & CLI)

If you only sync desktop machines (Windows, macOS, Linux) and already use Syncthing, Dropbox, iCloud Drive, or a mounted NAS share, you do not need any server:

```sh
etude sync setup --folder ~/Sync/Etude
etude sync unlock < password-file
etude sync now
```

Etude writes `keys.json`, per-device encrypted event files, and encrypted blobs into that folder, protected by your Sync password. (Browser PWAs cannot mount local folders directly, so use Option 1 when syncing with Android or iOS PWAs.)
