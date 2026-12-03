<p align="center">
  <img src="docs/assets/icon.png" width="88" alt="Xiaoya" />
</p>

<h1 align="center">Xiaoya · Baby Journal</h1>

<p align="center">
  <b>A Chinese-first, mobile-first, self-hosted baby care journal.</b><br />
  Designed to be usable one-handed at 3 a.m.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-ef6248.svg"></a>
  <a href="https://github.com/xgd16/baby-records/releases"><img alt="Latest release" src="https://img.shields.io/github/v/release/xgd16/baby-records?display_name=tag&sort=semver"></a>
  <img alt="Go 1.25+" src="https://img.shields.io/badge/Go-1.25%2B-00ADD8?logo=go&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=000">
  <img alt="PWA" src="https://img.shields.io/badge/PWA-offline-5A0FC8?logo=pwa&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-self--hosted-003B57?logo=sqlite&logoColor=white">
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <b>English</b>
</p>

![Xiaoya · Today](docs/screenshots/desktop.webp)

<p align="center"><sub>Screenshots use a fresh demo database. No real family data is shown.</sub></p>

---

## Why Xiaoya

- **Your data stays yours**: one SQLite file plus a local photo folder. No telemetry, no third-party cloud account.
- **Usable at 3 a.m.**: large tap targets, one-handed flows, long-press to log instantly, undo after saving.
- **Chinese-first UX**: dates, units, medicine names, and copy are designed for Chinese-speaking families.
- **Works offline**: PWA + Service Worker queue new entries while offline and sync when the network returns.
- **Built for the whole family**: owner / caregiver / viewer roles, with independent album permissions.
- **Easy to self-host**: a single Go binary plus static assets; runs on a mini PC, NAS, or Raspberry Pi.
- **Ready out of the box**: automatic schema creation; demo data for local development, empty instance in production.

## Screens

<p align="center">
  <img src="docs/screenshots/today.webp" width="24%" alt="Today" />
  <img src="docs/screenshots/timeline.webp" width="24%" alt="Timeline" />
  <img src="docs/screenshots/stats.webp" width="24%" alt="Reports" />
  <img src="docs/screenshots/family.webp" width="24%" alt="Family" />
</p>
<p align="center">
  <img src="docs/screenshots/album.webp" width="24%" alt="Album" />
  <img src="docs/screenshots/today-night.webp" width="24%" alt="Night mode" />
</p>

## Features

| Module | What it does |
| --- | --- |
| **Logging** | Nine entry types: feeding, diaper, sleep, tummy time, pumping, medicine, note, measurement, bath. Edit, trash, and undo are supported. |
| **Timers** | Feed / sleep / tummy-time / pumping timers. Stopping a timer creates the matching entry, and you can correct the actual end time. |
| **AI quick log** | Parse one sentence into an entry draft. Uses DeepSeek when configured, with a local rule-based parser as fallback. |
| **Reports** | Today / yesterday / 7 / 30 / 90 days / custom range. Feeding, sleep, diaper, tummy-time, pumping and medicine trends, plus CSV export. |
| **Growth** | WHO weight / height / head-circumference percentiles and Z-scores, corrected age for preterm babies, outlier protection. |
| **Album** | Photo timeline by capture date, search, multi-select, slideshow, ten collage layouts, server-side AVIF compression. |
| **Family** | Three roles, invite codes, access expiry, album permissions, breastfeeding-estimate toggle. |
| **Data** | JSON import / export, online SQLite backups, offline write queue. |
| **PWA** | Install to home screen, offline app shell, network-first caching, day / night themes. |

## Tech stack

| Layer | Choice |
| --- | --- |
| Backend | Go + Gin + GORM v2 |
| Database | SQLite via `github.com/glebarez/sqlite` (pure Go, no cgo) |
| Frontend | Vite 8 · React 19 · TypeScript · Tailwind CSS v4 · antd v6 · antd-mobile · motion |
| Icons | RemixIcon (`@remixicon/react`) |
| AI | DeepSeek (optional); local rule-based parser when no key is configured |
| HTTPS | Auto-generated local CA and server certificate on first start |
| Deployment | One Go binary + static assets, with a systemd unit and Docker Compose |

## Quick start

### Requirements

- Go 1.25+
- Node.js 20.19+ / 22.12+
- Optional: `ffmpeg` with `libsvtav1` for background AVIF conversion; uploads stay in their original format without it

### One command

```bash
git clone https://github.com/xgd16/baby-records.git baby-records
cd baby-records/apps/web && npm install && cd ../..
make dev
```

Open <http://localhost:3000>. The development seed creates demo data:

```
Username: admin
Password: admin123
```

> These credentials are for local development only. A device deployment starts as an
> empty instance and shows the setup page on first visit.

### Prebuilt binaries

No Go or Node install needed. Download the archive for your platform from
[Releases](https://github.com/xgd16/baby-records/releases):

| Platform | File |
| --- | --- |
| Linux x86_64 | `baby-records_*_linux_amd64.tar.gz` |
| Linux ARM64 | `baby-records_*_linux_arm64.tar.gz` |
| macOS Intel | `baby-records_*_darwin_amd64.tar.gz` |
| macOS Apple Silicon | `baby-records_*_darwin_arm64.tar.gz` |
| Windows x86_64 | `baby-records_*_windows_amd64.zip` |

```bash
tar -xzf baby-records_1.0.0_linux_amd64.tar.gz
cd baby-records_1.0.0_linux_amd64
cp .env.example .env
# At minimum, change APP_SECRET
./baby-records
```

Open `http://<IP>:8095`; the first start generates HTTPS certificates under `data/tls`.

Install as a systemd service (Linux):

```bash
sudo mkdir -p /opt/baby-records
sudo cp -R . /opt/baby-records/
sudo cp deploy/baby-records.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now baby-records
```

### Docker Compose

Requires Docker 24+ and Compose v2.

```bash
cp docker.env.example .env
# Set APP_SECRET in .env, for example: openssl rand -hex 32
docker compose up -d --build
```

- App: `http://<host-ip>:8095`
- HTTPS: `https://<host-ip>:8443`; certificates are generated on first start under `tls/` in the volume
- SQLite, photos, and certificates live in the `baby-records-data` named volume
- Logs: `docker compose logs -f`
- Upgrade: `git pull && docker compose up -d --build`
- Change ports: edit `APP_PORT` / `TLS_PORT` in `.env`

The container runs as the non-root user `app` (UID 10001). If you switch to a bind mount
(for example `./data:/data`), give the host directory to that UID first:

```bash
mkdir -p data && sudo chown -R 10001:10001 data
```

### Run separately

```bash
# Terminal 1: API
cd apps/api
cp .env.example .env   # optional; defaults work without it
go run ./cmd/api

# Terminal 2: Web
cd apps/web
npm run dev
```

To enable DeepSeek, set in `apps/api/.env`:

```bash
DEEPSEEK_API_KEY=sk-...
```

### Reset demo data

```bash
rm -rf apps/api/data
```

## Configuration

### Service

| Variable | Default | Description |
| --- | --- | --- |
| `APP_ENV` | `development` | `production` enables Gin release mode |
| `APP_ADDR` | `:8080` | HTTP listen address |
| `APP_DB` | `data/app.db` | SQLite database path |
| `APP_UPLOAD_DIR` | `data/uploads` | Photo upload directory |
| `APP_WEB_DIR` | empty | Static frontend directory; leave empty when using Vite |
| `APP_TIMEZONE` | `Asia/Shanghai` | Family timezone used to assign entries to the correct day |
| `APP_SECRET` | dev default | Token signing secret; set a long random value in production |
| `APP_SEED_DEMO` | `true` | Seed demo data; set to `false` for real use |
| `APP_ADMIN_USER` / `APP_ADMIN_PASSWORD` | `admin` / `admin123` | Development seed only |
| `APP_TOKEN_TTL` | `720h` | Login token lifetime |
| `APP_PHOTO_AVIF` | `true` | Convert JPEG / PNG uploads to AVIF in the background |

### HTTPS / PWA

| Variable | Default | Description |
| --- | --- | --- |
| `APP_TLS_ADDR` | empty | Set to `:8443` to enable HTTPS; required for offline PWA installation |
| `APP_TLS_DIR` | `data/tls` | Directory for the auto-generated CA and server certificate |
| `APP_TLS_HOSTS` | empty | Extra DNS names / IPs for the certificate SAN, comma-separated |
| `APP_TLS_CERT` / `APP_TLS_KEY` / `APP_TLS_CA` | empty | Use manually managed certificates instead |

### AI (optional)

| Variable | Default | Description |
| --- | --- | --- |
| `DEEPSEEK_API_KEY` | empty | Without a key, the local rule-based parser is used |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | DeepSeek-compatible API base URL |
| `DEEPSEEK_MODEL` | `deepseek-chat` | Model name |

## Deploy to a LAN device

Xiaoya runs as static frontend + one Go process, with no Node.js on the device. Keep private
values such as the device address in `deploy/local.env` (ignored by `.gitignore`):

```bash
cp deploy/local.env.example deploy/local.env
# Edit deploy/local.env and set HOST=root@<device-ip>
SSHPASS='device root password' ./deploy/deploy-pmos.sh
```

The script:

1. builds the frontend and a `linux/arm64` backend binary;
2. uploads the binary, static assets, and systemd unit;
3. generates a random `APP_SECRET` and `baby-records.env` on first deploy;
4. restarts the service and checks HTTP / HTTPS health.

A fresh deployment is an **empty instance**: no account, no baby, no sample records.
The first visit shows the setup page; setup is only available while the user table is empty.

- App: `http://<device-ip>:8095`
- Offline PWA: `https://<device-ip>:8443` (install the local CA first)
- Data directory: `data/` (database, photos, generated certificates)
- Service: `systemctl status baby-records`
- Later deploys only replace the binary and frontend; device data and env stay untouched

## Offline use on a phone (HTTPS)

Browsers only register a Service Worker on **HTTPS or localhost**. Plain HTTP on the LAN
(`http://<device-ip>:8095`) works online, but the installed home-screen icon will show a
blank page when offline.

On first start the service generates a **random local CA and server certificate** under
`APP_TLS_DIR` (default `data/tls`). Every deployment gets different keys. The server
certificate automatically includes the device's LAN IPs, `127.0.0.1`, and hostname, and is
valid for 397 days.

1. On the phone, open `http://<device-ip>:8095/ca.crt` and download the root certificate.
2. iPhone: Settings → General → VPN & Device Management → install, then General → About →
   Certificate Trust Settings → enable full trust.
   Android: Settings → Security → Encryption & credentials → Install a certificate → CA certificate.
3. Open `https://<device-ip>:8443`, confirm the address bar is secure, then add the site to
   the home screen again.
4. Remove the old HTTP home-screen icon. The new one registers the Service Worker and opens offline.

Notes:

- The CA private key lives at `data/tls/ca.key` (directory 0700, file 0600). Never commit it.
- If the device IP or hostname changes, restarting the service re-issues the server certificate
  with the same CA; phones do not need to reinstall the root certificate.
- Deleting `data/tls` and restarting creates a brand-new CA; every phone must install `/ca.crt` again.
- To use your own certificates, set `APP_TLS_CERT` / `APP_TLS_KEY` / `APP_TLS_CA`.
- Add extra hostnames or fixed IPs with `APP_TLS_HOSTS` (comma-separated).

## Test and build

```bash
make test        # go test (tests live in apps/api/tests) + TypeScript type check
make build-local # binary for the current platform
make build       # linux/arm64 cross-compile
make lint        # go vet + oxlint

# Build one release package locally (requires apps/web/dist)
./scripts/package-release.sh 1.0.0 linux amd64
```

Publishing a `v*` tag and a GitHub Release triggers Actions to build
Linux / macOS / Windows packages and upload them to the Release.

## Project layout

```text
baby-records/
├── apps/
│   ├── api/                 # Go API
│   │   ├── cmd/api/         # entrypoint
│   │   ├── internal/        # ai / auth / config / database / handler / middleware / model / router / tlsgen
│   │   ├── tests/           # centralized backend tests
│   │   └── data/            # runtime data (gitignored)
│   └── web/                 # React + Vite PWA
│       ├── components/      # today, timeline, album, reports, family, quick log, AI
│       ├── lib/             # API client, cache, formatting, photo helpers
│       └── public/          # manifest, Service Worker, icons, AVIF wasm
├── .github/workflows/       # release workflow: multi-platform build + upload
├── deploy/                  # systemd unit, deploy scripts, local config examples
├── Dockerfile               # multi-stage build (frontend + Go + runtime)
├── docker-compose.yml       # one-command startup with a named data volume
├── docs/                    # screenshots, API reference
├── scripts/                 # release packaging script
├── Makefile
├── LICENSE
└── README.md
```

## Data and privacy

- All entries, baby profiles, and photos live under your `APP_DB` and `APP_UPLOAD_DIR`.
- There is no telemetry, analytics, or tracking, and the app does not contact third parties on its own.
- **DeepSeek is optional**: only when `DEEPSEEK_API_KEY` is set and you use AI quick log is the
  text you typed sent to your configured `DEEPSEEK_BASE_URL`. Photos, reports, and backups are
  never uploaded.
- JSON exports and SQLite backups contain baby names and family records. Store them safely.
- The HTTPS CA private key stays in `data/tls/ca.key` on the device; never commit or share it.
- README screenshots use a fresh demo database and contain no real family data.

## API

All protected endpoints require `Authorization: Bearer <token>`. The full endpoint table,
permission rules, and request examples are in **[docs/API.md](docs/API.md)** (descriptions are
in Chinese; paths and payloads are language-neutral).

## Limitations

- DeepSeek is integrated; without a key the local parser only covers common Chinese phrasings.
- WHO growth charts currently cover weight / height / head circumference by age. Length-for-age
  and BMI charts are not included.
- Reports are aggregate views with CSV export; there is no PDF export yet.
- Breastfeeding volume is estimated from baby age and feeding minutes (roughly 1.5–5 ml/min,
  capped at 240 ml per session). Use it for trends, not as a substitute for medical advice.
- Offline mode queues **new entries** only. Editing, deleting, timers, AI parsing, and photo
  uploads require a network connection.
- JSON export / import and SQLite backups do not include photo files. Back up
  `uploads/photos/` together with the database.
- Photo upload uses browser WebAssembly. Modern Safari and Chrome work; desktop Chrome cannot
  decode HEIC directly.
- PWA installation and Service Worker require HTTPS (localhost is exempt). The device build
  provides auto-generated HTTPS on `:8443` and a CA download page.
- `AutoMigrate` is used for fast iteration; back up before destructive schema changes.
- Single-family model; no multi-tenancy.
- Tokens are stored in localStorage, which suits local self-hosting; HttpOnly cookies are planned.

## Roadmap

- SSE realtime sync for multiple devices
- HttpOnly cookie auth
- PDF reports / growth reports
- One-click backup of photos + database
- More WHO charts (length-for-age, BMI)
- UI internationalization (the UI is Chinese-first today)

## License

[MIT License](LICENSE), Copyright © 2026 xgd.

## Acknowledgements

- Feature inspiration: [Baby Buddy](https://github.com/babybuddy/babybuddy)
- Growth reference data: [WHO Child Growth Standards](https://www.who.int/tools/child-growth-standards)
- Icons: [RemixIcon](https://remixicon.com/)
- Components and motion: Ant Design, antd-mobile, Tailwind CSS, Motion