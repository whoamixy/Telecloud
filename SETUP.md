# Setup guide

## 1. Environment variables (`cp .env.example .env`)

| Variable | Needed | Value |
|---|---|---|
| `DATABASE_URL` | yes (also for `npm run build`) | `postgresql://USER:PASS@HOST:5432/app_db`. Docker Compose overrides it. |
| `TELEGRAM_BOT_TOKEN` | yes | From @BotFather → `/newbot`. Exact `<digits>:<secret>` value — no quotes or spaces. Press **Start** in your bot's chat afterwards. |
| `OWNER_TELEGRAM_ID` | yes | Your numeric id (ask @userinfobot). |
| `STORAGE_CHAT_ID` | yes | Private channel id, `-100…`. Bot must be admin: Post + Pin messages; Delete only if you want `/delete_track`. |
| `TELEGRAM_WEBHOOK_SECRET` | yes | `openssl rand -hex 32` |
| `SESSION_SECRET` | yes | `openssl rand -hex 32` (a different one) |
| `ADMIN_PASSCODE` | recommended | Passcode for destructive actions (bot `/delete_track`, `/purge`, `POST /api/recovery/reindex`). Unset = passcode layer disabled; typed confirmations still apply. |
| `BATCH_LIMIT` | `50` | Max ingest uploads queued+processing at once. Beyond it the bot replies with a clear “batch limit” message instead of queueing an unbounded backlog. |
| `AUTO_CONVERT` | `true` | `false` skips the automatic quality-version conversion after upload (on-demand preparation still works). A failed/timed-out conversion never breaks playback — streaming falls back to the stored original. |
| `FFMPEG_TIMEOUT_MS` | `1800000` | Hard cap for a single FFmpeg encode; the process is SIGKILLed beyond it so a stuck conversion can never stall the pipeline. |
| `PUBLIC_BASE_URL` | yes for bot + Mini App | Your public `https://…` URL, no trailing slash. Replace the example value. On Railway it can stay unset: `https://$RAILWAY_PUBLIC_DOMAIN` is used automatically. |
| `TELEGRAM_API_BASE` | optional | Local Bot API Server URL. Unset = cloud API. Compose sets it. |
| `TELEGRAM_LOCAL_FILES_DIR` | with local API | Folder shared with the Bot API server, same path in both. Compose sets it. |
| `TMP_PROCESSING_DIR` | optional | Temporary job folder. |
| `FFMPEG_PATH` | optional | Default `ffmpeg`. |
| `ALLOW_DEV_AUTH` | local UI only | `true` works only while the bot token is empty. |
| `MAX_DOWNLOAD_BYTES` | ignore | Read by `env.ts` but not used anywhere. |
| `TELEGRAM_API_ID`, `TELEGRAM_API_HASH` | Compose | From https://my.telegram.org |
| `POSTGRES_PASSWORD` | Compose | Letters/digits only; set before the first start. |

Finding `STORAGE_CHAT_ID` without a third-party bot (only before a webhook is set): post in the channel, then open
`https://api.telegram.org/bot<TOKEN>/getUpdates` and read `channel_post.chat.id`.

## 2. Install, migrate, verify (without Docker)

Needs Node 22, FFmpeg and PostgreSQL 16.

```bash
cp .env.example .env        # then edit it
docker run -d --name pmc-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=app_db \
  -p 127.0.0.1:5432:5432 postgres:16-alpine      # skip if you already have Postgres
npm ci
npx drizzle-kit push        # creates the 9 tables; rerun after schema changes
node --env-file=.env scripts/check-setup.mjs
npm run typecheck
npm run build
npm start                   # http://localhost:3000
```

## 3. Docker Compose (production)

1. Fill `.env`, including `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`, `POSTGRES_PASSWORD`.
2. Move the bot off the cloud API once: `curl "https://api.telegram.org/bot<TOKEN>/logOut"`
   (you cannot log back in to the cloud API for 10 minutes).
3. Start and check:

```bash
docker compose up -d --build
docker compose exec app node scripts/check-setup.mjs
docker compose logs -f app          # expect: [boot] Telegram bot configured
```
If it says `bot configuration failed` (Bot API server not ready yet): `docker compose restart app`.

4. Put HTTPS in front of port 3000, e.g. Caddy: `music.example.com { reverse_proxy 127.0.0.1:3000 }`.

`check-setup.mjs` must run inside the container here, because `telegram-bot-api` is not reachable from the host.

No `api_id`/`hash`? Delete the `telegram-bot-api` service, the two `TELEGRAM_API_*`/`TELEGRAM_LOCAL_*` lines under
`app.environment` and the `botapi` volume lines. You are then on the cloud API (see limits below).

Railway or similar: deploy the Dockerfile, add PostgreSQL, set the required variables, set the domain's target port to 3000,
and use that domain as `PUBLIC_BASE_URL` (or leave it unset — `https://$RAILWAY_PUBLIC_DOMAIN` is picked up automatically).
Leave `TELEGRAM_API_BASE` unset (cloud API).

**Troubleshooting `[boot] bot configuration failed: …`:** the message names the failing Telegram method and the variable
to check. `404 Not Found` means Telegram did not recognize the request URL: almost always a wrong `TELEGRAM_BOT_TOKEN`
(paste the exact `<digits>:<secret>` — stray quotes/spaces are stripped automatically, but a wrong value cannot be guessed)
or a `TELEGRAM_API_BASE` that is not the Bot API. `fetch failed` means the server cannot reach Telegram (network or
`TELEGRAM_API_BASE` pointing at a Bot API server that is not running). The webhook is registered first at boot, so once
the variables are correct a restart logs `[boot] Telegram bot configured` and the bot starts replying.

## 4. How the parts fit

```
You → bot → POST /api/telegram/webhook → src/bot/main.ts → commands / media handler
                                                              ↓ job queue (src/lib/jobs.ts)
                                      src/telegram_storage/* → private channel + pinned catalog snapshot
                                                              ↓ index rows in PostgreSQL
Mini App (src/components, src/views) → src/player/PlayerProvider → GET /api/stream/{id} → Telegram file
```
- The bot is **webhook only** (no polling). The app registers webhook, command menu and menu button at boot.
- `uploader.ts` stores, `caption.ts` writes machine-readable captions, `indexer.ts` indexes, `recovery.ts` snapshots, reindexes and verifies.
- `POST /api/recovery/reindex` starts a background rebuild (202). `GET /api/backup/status` reports counts, jobs, config and FFmpeg.
- The player signs in with Telegram `initData`, then streams with a session token and HTTP Range.

## 5. Testing

**UI only:** leave `TELEGRAM_BOT_TOKEN` empty, set `ALLOW_DEV_AUTH=true`, `npm run dev`. Playback needs a real bot.

**Full bot locally:** use a separate test bot and test channel, otherwise your local run takes over the production webhook.
```bash
cloudflared tunnel --url http://localhost:3000     # put the https URL in PUBLIC_BASE_URL
npm run build && npm start
```

**Smoke test (local or production):**
```bash
BASE=https://your-domain
curl $BASE/api/health                                   # {"ok":true}
curl -i $BASE/api/backup/status                         # 401
curl -i -X POST $BASE/api/telegram/webhook              # 403
```

**Authenticated API calls** (run where `.env` lives; token lasts 1 hour; keep it private):
```bash
TOKEN=$(node --env-file=.env -e 'const c=require("crypto"),e=process.env;const k=c.createHash("sha256").update(`pmc-session|${e.SESSION_SECRET}|${e.TELEGRAM_BOT_TOKEN}|${e.OWNER_TELEGRAM_ID}`).digest();const p=Buffer.from(JSON.stringify({u:e.OWNER_TELEGRAM_ID,exp:Math.floor(Date.now()/1000)+3600})).toString("base64url");console.log(p+"."+c.createHmac("sha256",k).update(p).digest("base64url"))')
curl -H "authorization: Bearer $TOKEN" $BASE/api/backup/status
curl -X POST -H "authorization: Bearer $TOKEN" $BASE/api/recovery/reindex
curl -H "authorization: Bearer $TOKEN" -H "range: bytes=0-1023" -o /dev/null -D - $BASE/api/stream/MC-XXXXXXXX   # 206
```

**In Telegram:** send an MP3 → note the Track ID → `/library`, `/search`, `/backup`, `/app` and play → `/recovery`.

**Automated tests:**
```bash
npx tsx --test tests/*.test.ts
npm run build && DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/app_db node tests/e2e/e2e.mjs
```
WARNING: the end-to-end test **erases every table** in that `app_db`. Use a throwaway database server. It needs `psql`.

## 6. Limits to know
- Cloud Bot API: the bot can only download files up to 20 MB. Larger ones are stored by reference but cannot be converted or streamed.
- Keep the same bot: stored Telegram file ids belong to it.
- Recovery scans stop after 40 consecutive missing message ids.
- Files deleted from Telegram cannot be restored.

## 7. Changes made to the uploaded project
- `drizzle.config.json` → `drizzle.config.ts`, so migrations use `DATABASE_URL` (the old file always used 127.0.0.1).
- Added `package-lock.json` (the Dockerfile requires it).
- Added `.dockerignore` and `.gitignore` (keeps `.env` out of images and git).
- `.env.example`: added the Compose variables.
- `/api/stream/[id]`: a "file is too big" error no longer marks the copy as missing.
- `tests/e2e/fake-ffmpeg.sh`: restored the executable bit.

## 8. Playback diagnostics & deletion protection

### Playback troubleshooting (`[stream]` logs)

The server logs one line per streaming attempt — never the bot token or full file ids:

- `[stream] track=… attempt=1/3 quality=original file=AgACAA…(52) failed: 400 Bad Request: file is too big`
  → the cloud Bot API cannot download files above 20 MB. The proxy automatically falls back to a
  smaller stored copy; the response header `x-served-quality` shows which copy served the request.
- `[stream] all N candidates failed track=…: quality:code:message | …` → every stored copy failed; the
  joined Telegram error codes identify the cause (`404` = file deleted from Telegram → run `/recovery`
  or re-upload; `fetch failed` = the server cannot reach `api.telegram.org`).
- `[verify] … transient Telegram/network error — status left as "stored"` → hourly backup verification
  hit a rate limit or network blip and deliberately did **not** mark the file missing.
- `[verify] … file is gone on Telegram — marked missing` → Telegram confirmed the file is really gone.

In the player, errors surface the server's `detail`: `401` session expired, `404` (missing **or in the
Trash**, with recovery hint), `502` Telegram error. Streaming supports HTTP Range (seeking) and returns
`accept-ranges: bytes` + `content-range` on `206`; audio is same-origin so no CORS headers are needed.

### Deletion protection

| Step | Command / endpoint | Gate |
|---|---|---|
| Move ONE track to Trash (soft delete) | bot `/delete_track` | owner-only + optional `ADMIN_PASSCODE` + review + typed `DELETE <id>` |
| List the Trash | bot `/trash` | owner-only |
| Restore from Trash | bot `/restore <id>` | owner-only, non-destructive |
| Permanent erase | bot `/purge <id>` | track must be in Trash + optional `ADMIN_PASSCODE` + typed `PURGE <id>` |
| Rebuild index | `POST /api/recovery/reindex` | owner session + `x-admin-passcode` header when `ADMIN_PASSCODE` is set |

Soft delete hides the track from every listing (app + bot) but leaves its Telegram messages untouched;
only an explicit `/purge` erases them. Every step — including denied passcodes (`access.denied`) — is
written to `audit_logs` (actor, action, target id, details).

### Realistic Telegram channel protection

Telegram channels have no in-channel password prompt — a channel owner/admin can always delete messages
manually. What this system does instead:

1. **Tight bot rights** — grant the bot only what it needs: *Post* + *Pin messages*; grant *Delete
   messages* only if you want `/purge` (without it, purge reports failures and keeps the index entry).
2. **Automated mirror & verification** — every stored file carries a machine-readable caption; a pinned
   **catalog snapshot** mirrors the whole index inside the channel; `verifyBackups` (hourly + `/backup`
   → *Verify now*) checks reachability and only marks a copy missing when Telegram confirms it is gone.
3. **Recovery / re-sync** — `/recovery` (or `POST /api/recovery/reindex`, passcode-gated) restores from
   the snapshot and re-scans storage messages; the database is only a rebuildable index.
4. **Soft-delete + audit** — nothing is erased immediately: Trash → passcode + typed confirmation →
   purge, with a full audit trail.

## 9. Upload pipeline, language sections & playback smoothness

**Upload pipeline (root causes fixed):**
- The job worker used to be a single FIFO loop — one slow download or a long FFmpeg encode blocked
  every queued upload. Jobs now run in **lanes**: 2 parallel ingest workers + 1 convert worker, with
  atomic claim (`FOR UPDATE SKIP LOCKED`) so nothing is ever processed twice.
- The status message is **animated**: spinner frames, step counter (1/4…4/4) and live download bytes
  (`12.4 MB / 38.2 MB`) edited at most every ~1.4s.
- **Inbox hygiene:** once a file is stored *and* indexed (or proven byte-identical to an existing
  copy), the original incoming message is deleted from the owner chat. The ✅ report message stays.
  Nothing in the storage channel is ever touched, and a failed job never deletes anything.
- **Batch limit:** `BATCH_LIMIT` (default 50) caps in-flight ingest jobs; further uploads get a clear
  reply instead of an unbounded queue.
- **Duplicates:** three layers — Telegram `file_unique_id` (before download), SHA-256 (after
  download), and normalized title+artist+duration (`src/lib/dedup.ts`, needs ≥2 matching signals).
  Each skip replies with the existing Track ID.
- **Size/timeouts:** downloads stream to disk with live progress; `FFMPEG_TIMEOUT_MS` caps encodes;
  files >20 MB on the cloud Bot API are stored by reference with an explicit note (quality versions
  need a Local Bot API Server). `AUTO_CONVERT=false` disables automatic quality conversion.

**Language sections (Bangla / English / Hindi):**
- `tracks.language` is script-detected at ingest from title/artist/album/filename
  (`src/lib/language.ts`: Bengali → `bn`, Devanagari → `hi`, Latin → `en`, else `other`), written
  into storage captions (`LANG:`) so reindexing preserves it, and backfilled for old rows at boot.
- The Library's **Songs** view gains a chip row — **All · বাংলা · English · हिन्दी** — backed by
  `GET /api/library?lang=bn|en|hi`. Every other view, mode, bot command, search and the home page
  are untouched; `other`-language tracks simply stay in the main list.

**Playback smoothness:**
- The player **preloads the next queue item** into a hidden audio element while playing (best-effort),
  stream responses are briefly cacheable (`private, max-age=60`) so warm bytes serve instant track
  switches and re-seeks, and `<audio preload="auto">` buffers ahead.
- Transient stream failures (network blip, Telegram 5xx) get **one automatic retry**; definitive
  errors (401 session / 404 gone) still surface immediately with the mapped message from §8.
- Range/seek behavior is unchanged: `206 Partial Content` + `content-range`, with emulation when the
  Telegram file host ignores `Range`.
