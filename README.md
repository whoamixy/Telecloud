# Personal Music Cloud

A private, single-owner music backup and streaming system. **Telegram is the only permanent music storage.**
Send or forward songs to your bot → the untouched original is saved to a private Telegram storage channel → stream everything in a premium iPhone-friendly Mini App.

> **Honesty notes.** This project does not claim unlimited or free Telegram storage — Telegram's file-size limits, rate limits and account policies apply, and your server costs money. Deletion protection is *application-level*: it cannot stop the Telegram account/channel owner, compromised credentials, or Telegram itself from removing content. Files deleted from Telegram cannot be recovered by this app.

---

## 0. Stack note (read first)

The brief asked for Python (aiogram + FastAPI) and React/Vite. This repository was built inside a **Next.js (App Router) + PostgreSQL/Drizzle** runtime, so every component is implemented in **TypeScript** with the *same architecture and module boundaries*:

| Requested | Implemented as |
|---|---|
| aiogram bot (`bot/`) | `src/bot/` — webhook-driven handlers, commands, owner middleware (`/api/telegram/webhook`) |
| FastAPI (`backend/`) | Next.js route handlers in `src/app/api/**`, auth in `src/lib/auth.ts` |
| `audio_engine/` (FFmpeg, Mutagen) | `src/audio_engine/` — FFmpeg for conversion, `music-metadata` (Mutagen equivalent) for tags/format/artwork |
| `telegram_storage/` | `src/telegram_storage/` — `uploader.ts`, `recovery.ts`, `indexer.ts`, `caption.ts` |
| React + Vite + Tailwind + Framer Motion | React 19 + Next + Tailwind 4 + Framer Motion in `src/components`, `src/views`, `src/player` |
| PostgreSQL index | Drizzle ORM (`src/db/schema.ts`) |

Behaviour, security model, endpoints and bot commands follow the spec.

## 1. Architecture

```
iPhone (Telegram Mini App) ──HTTPS──▶ Next.js server ──▶ Telegram Bot API (cloud or Local Bot API Server)
        ▲  initData → session            │  │                    │
        │  /api/stream (Range proxy)     │  └─ PostgreSQL (index only, rebuildable)
        │                                └──── FFmpeg (temp files, deleted after each job)
Owner ──▶ Bot (webhook) ── audio ──▶ job queue ──▶ private storage channel (originals + quality versions + artwork + pinned catalog snapshot)
```

* **Originals** are re-sent into the storage channel by `file_id` (identical bytes, independent message). Deleting your chat with the bot never touches them.
* **Quality versions** are separate messages. The original is never overwritten or replaced.
* **Captions** in the storage channel are human- *and* machine-readable (`SONG / ARTIST / ALBUM / FORMAT / QUALITY / DATE ADDED / TRACK ID / BACKUP STATUS` + `VERSION, SPEC, SRC, SHA256…`). Status flips to `VERIFIED` only after Telegram confirmed the message.
* **Streaming** is an authenticated proxy (`/api/stream/{id}`) with HTTP Range support. The bot token and Telegram ids never reach the browser. No audio is cached on disk.

### Recovery (and a Telegram limitation)
The Bot API **cannot list a channel's history**. The closest reliable alternative:
1. A **catalog snapshot** (`catalog-snapshot.json`) is kept **pinned** in the storage channel and edited in place (never deleted).
2. Every stored message has a parseable caption.
3. **Re-index** (`/recovery`, Settings → Recovery, or automatically at boot when the index is empty) restores the snapshot, then probes message ids after the last known one (forward → parse caption → remove the temporary forward).

Also: interrupted jobs resume after a restart, failed jobs retry 3× automatically (then `/backup → Retry failed`), and an hourly background check re-verifies stored files (`verified` / `missing` — missing files are shown as *Recovery needed*, never as available).

## 2. Audio quality engine

| Tier | Result | Rules |
|---|---|---|
| **Low** | AAC 128 kbps | sources already ≤128 kbps keep the original |
| **High** | AAC 320 kbps from lossless; lossy sources keep their original encode | never re-encodes lossy audio just to "upgrade" it (OGG/Opus etc. are converted for iPhone without raising bitrate) |
| **Lossless** | FLAC 16-bit / 44.1 kHz | genuine only from lossless sources; FLAC already ≤16/44.1 is reused; lossy sources are labelled **“converted from lossy — not true lossless”** |
| **Hi-Fi** | FLAC up to 24-bit at the source's rate (≤192 kHz) | 24-bit only when the source really is >16-bit; 16-bit sources are labelled **source-limited**, nothing is upscaled |

Source codec, bitrate, sample rate, bit depth, channels are detected on ingest. Each stored version records its `authenticity` (genuine-lossless, lossy-derived, transcoded-lossy, lossy-source, source-limited).

## 3. Setup

### 3.1 Create the bot
1. Talk to **@BotFather** → `/newbot` → copy the token into `TELEGRAM_BOT_TOKEN` (never publish it).
2. BotFather → `/mybots` → your bot → *Bot Settings → Menu Button / Configure Mini App* → URL = your `PUBLIC_BASE_URL`. (The app also sets the menu button for the owner automatically on boot.)

### 3.2 Owner ID
Message **@userinfobot**, copy your **numeric** id into `OWNER_TELEGRAM_ID`. Usernames are never used for authorization.

### 3.3 Private storage channel
1. Create a **private** channel (or supergroup) used only for music.
2. Add the bot as **administrator** with only: *Post messages*, *Pin messages* (catalog snapshot), and *Delete messages* (needed **only** for `/delete_track`; omit it if you never want the bot able to delete).
3. Get the id (e.g. forward a channel post to @userinfobot, or use `https://api.telegram.org/bot<TOKEN>/getUpdates` after posting). It looks like `-100xxxxxxxxxx` → `STORAGE_CHAT_ID`.

### 3.4 Local Bot API Server (recommended)
The cloud Bot API reads files ≤ 20 MB and uploads ≤ 50 MB. The **Local Bot API Server** raises this to 2 GB (needed for FLAC/WAV/Hi-Fi).
1. Get `api_id`/`api_hash` at <https://my.telegram.org>.
2. `docker-compose.yml` already contains the `telegram-bot-api` service (`TELEGRAM_API_ID`, `TELEGRAM_API_HASH` in `.env`). The app reads its files through a shared volume (`TELEGRAM_LOCAL_FILES_DIR`).
3. Switching an existing bot: call `https://api.telegram.org/bot<TOKEN>/logOut` once, then start the stack.

Without it the app still works on the cloud API: larger files are backed up by reference (original preserved) but cannot be converted, and the bot says so.

### 3.5 Configure & run
```bash
cp .env.example .env              # fill in the values; secrets: openssl rand -hex 32
docker compose up -d --build      # app + postgres + local bot api
node --env-file=.env scripts/check-setup.mjs   # verifies token, admin rights, webhook
```
Database tables are created automatically on container start (`drizzle-kit push`). Without Docker: Node 22, PostgreSQL, FFmpeg, then `npm ci && npx drizzle-kit push && npm run build && npm start`.

### 3.6 HTTPS for the Mini App
Telegram requires HTTPS. Put Caddy / nginx / Cloudflare Tunnel in front of port 3000 (e.g. Caddy: `music.example.com { reverse_proxy 127.0.0.1:3000 }`) and set `PUBLIC_BASE_URL`. On boot the app registers the webhook (with `TELEGRAM_WEBHOOK_SECRET`), an **owner-only** command menu (strangers see no commands) and the Mini App menu button.

### 3.7 Tests you should run once
1. **First backup:** forward an MP3 to the bot → "Backed up to private storage" → the original and (if needed) a version appear in the channel.
2. **Streaming:** `/app` → play it. On iPhone lock the screen: lock-screen controls come from the Media Session API.
3. **Recovery:** `/recovery` (or Settings → Rebuild index). To simulate loss: `TRUNCATE tracks, track_versions … CASCADE;` then restart — the index rebuilds itself.
4. **Security:** open the Mini App URL in a normal browser → locked; ask someone else to message the bot → "private music cloud"; `/delete_track` is invisible/inert for them.

## 4. Bot commands (owner only)
`/start` `/app` `/upload` `/quality` `/library` `/search` `/backup` `/recovery` `/stats` `/delete_track` `/help`

**`/delete_track`** — verifies your numeric ID → asks for the **exact Track ID** → shows the track and every Telegram message that will go (including the protected original) → first confirmation button → **second confirmation: type `DELETE <TRACK-ID>`** → deletes only those messages → updates the index → writes an audit-log entry → returns a report. There is no delete-all, and **no delete UI or HTTP endpoint exists in the Mini App/API** (the playlist "remove" action only removes a track from a playlist).

## 5. API (all require authentication)
`GET /api/library` · `/library/recent` · `/library/albums` · `/library/artists` · `GET /api/search` · `GET /api/track/{id}` · `GET /api/stream/{id}` · `GET|POST /api/playlists` · `POST /api/playlists/{id}/tracks` (+`PUT` reorder, `DELETE` remove-from-playlist) · `GET /api/backup/status` · `POST /api/recovery/reindex` · `GET|PUT /api/settings`
plus `/api/home`, `/api/artwork/{id}`, `/api/playback`, `/api/track/{id}/favorite`, `/api/track/{id}/versions` (prepare a quality), `/api/auth/*`, and the secret-guarded `/api/telegram/webhook`.

## 6. Security model
* Mini App `initData` HMAC-validated (24 h freshness) → owner **numeric ID** must match → signed 12 h session (cookie / bearer; `?s=` only for `<audio>`/`<img>`).
* Webhook protected by `X-Telegram-Bot-Api-Secret-Token`; in-memory rate limiting on all endpoints; audit log for auth denials, settings, recovery, deletions.
* API responses never contain Telegram message ids or file ids; bot token is server-side only.
* `ALLOW_DEV_AUTH` exists only for local UI development and switches itself off whenever a bot token is configured.

## 7. Tests
```bash
npx tsx --test tests/*.test.ts       # quality engine, captions/recovery format, metadata, auth/security
npm run build && node tests/e2e/e2e.mjs   # end-to-end against a mock Telegram Bot API server
```
The e2e run covers: owner vs stranger, original byte-identical backup, caption verification, duplicate detection (file id + SHA-256), quality versions, Range streaming, search, playlists, forged/non-owner auth, total index loss → recovery, restart → auto-recovery, chat deletion independence, protected deletion and absence of delete endpoints. (A test double replaces FFmpeg there; unit tests cover the real conversion plans. Real FFmpeg encoding and real iPhone playback must be verified on your deployment with the steps in §3.7.)

## 8. Layout
```
src/bot/               commands, handlers, middleware, webhook dispatcher
src/audio_engine/      quality.ts (plans) · metadata.ts · processor.ts (FFmpeg) · artwork.ts
src/telegram_storage/  uploader.ts · recovery.ts · indexer.ts · caption.ts
src/lib/               auth, telegram client, job queue, env
src/app/api/           REST API · src/components, src/views, src/player — Mini App
tests/  scripts/  Dockerfile  docker-compose.yml  .env.example
```
