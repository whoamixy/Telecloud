# DIAGNOSIS — Auralis / Telecloud Mini App (Phase 0)

> Per AGENT PROMPT §3. This document exists **before any fix**. Every E-item lists the
> responsible file/line, whether the hypothesis was confirmed, and how it was measured.
> Findings marked **[code]** are verified by reading the code at the commit below;
> **[measured]** numbers were produced by a command run in this workspace;
> **[pending]** could not be run here and says why.

- Repo: `whoamixy/Telecloud`, branch `arena/926b688b-telecloud`
- Diagnosed at commit: `8488c77` (main after PR #7)
- Date: 2026-12-18
- **Status: Phase 0 complete; PR 1 fixes landed (see §8 for what each E-item got
  and the before/after numbers).**

---

## 0. Measurement environment — what this sandbox can and cannot do

**Cannot (stated honestly, per §8):**

- No browser is installable here (Playwright CDN blocked, no root apt) → **no Chrome DevTools
  traces, no LCP/INP/long-task numbers, no Playwright E2E, no screenshots.** Front-end
  performance numbers in §5 are therefore code-derived, not trace-derived. They must be
  re-measured on a real device or in owner-provided DevTools traces; the harness for that is
  listed as [pending].
- No access to the production Railway instance, its logs, or the owner's Telegram channel.
  Backend baselines run only against the **fake Telegram transport** (the existing e2e mock
  on `127.0.0.1:8899`), which §3 explicitly allows.

**Can and did:**

- Read/trace every code path for E1–E12; git history (unshallowed) to date regressions.
- Unit/e2e test runs against a local throwaway PostgreSQL.
- Build output measurement (bundle size), code-derived request counts per screen.

---

## 1. Product identity: is the recording this repo? — **YES** (evidence)

The recording's Mini App is titled **"Auralis"**; the strings **"Auralis", "ZyrnSync",
"Melodia", "SonixFetch" appear nowhere in this repository** (grep over all source/docs).
However every observation in §2 maps **verbatim** to this repo's code:

| Recording observation | Repo evidence |
|---|---|
| E9 "Server configuration: Incomplete" | `src/views/Settings.tsx:155` renders exactly `Server configuration` → `Complete/Incomplete` |
| E9 "Bot API server: Cloud (20 MB read limit)" | `Settings.tsx:157` verbatim |
| E9 "Messages scanned / indexed 40 / 0" | `Settings.tsx:169` verbatim format |
| E9 "Files stored in Telegram 159 · 3.1 GB" | `Settings.tsx:125` `${storedFiles} · ${fmtBytes(storedBytes)}` |
| E8 chips All / বাংলা / English / हिन्दी | `src/views/Library.tsx:31-36` — exact same set, same labels |
| E10 "Not prepared / Prepare version" | `src/components/QualityOptions.tsx:17,66` |
| E1 greeting "GOOD MORNING" at 01:08 | `src/views/Home.tsx:10-15` (see E1) |
| E4 Quick play re-randomised | `src/app/api/home/route.ts:16` `orderBy(sql\`random()\`)` on every fetch |

Conclusion: **same product**; "Auralis" is the Telegram-side display name (bot/Mini App title
set in BotFather, not stored in the repo). Repo's own titles are "Personal Music Cloud"
(`src/app/layout.tsx:7`). *If the owner says otherwise, stop — this is the gate from §0.*

**Stack found (reality vs. the prompt's assumption):** the prompt assumes a **Python**
backend. This repo is **100 % TypeScript**:

- Front end + API: **Next.js (App Router)** — client views in `src/views/*`, API routes in
  `src/app/api/*`, UI in `src/components/*`, player in `src/player/*`.
- Bot: **custom Bot API client** (`src/lib/telegram.ts`, raw `fetch`, webhook-based) with
  handlers in `src/bot/*` — not grammY/telegraf, not Python.
- Audio: `src/audio_engine/*` (ffprobe/ffmpeg subprocesses), quality pipeline in `src/lib/jobs.ts`.
- Storage: **Telegram channel as file store** (`src/telegram_storage/*`) + **PostgreSQL**
  via Drizzle (`src/db/schema.ts`).
- Deploy: Railway, `Dockerfile` + `next.config.ts`; health at `/api/health`.
- Tests: `tests/*.test.ts` (node:test, 85 assertions) + `tests/e2e/e2e.mjs` (21 checks,
  fake Telegram transport).

Per §1.8 all work follows the TypeScript reality; the Python assumption is noted for the PR.

---

## 2. E1–E12: file, line, verdict, how measured

### E1 — "GOOD MORNING" at 01:08 (night) — **CONFIRMED [code]**
- `src/views/Home.tsx:10-15`: `if (h < 12) return "Good morning"` → 01:08 → "Good morning".
- The hypothesis "UTC/server time" is **wrong**: `new Date().getHours()` is device-local.
- Root cause is a **regression from the UI redesign (PR #5, `0623e62`)**: the pre-redesign
  greeting had a night branch (`h < 5 ? "Good night" : …`, visible at `a0cd10e`); the
  redesign dropped it. Git history is the measurement.
- Spec (§5.2) also needs 21:00-23:59 → Good night (old code only covered 00:00-04:59).
- Fix plan: exact ranges from §5.2, update on `visibilitychange` + every minute, fake-clock
  unit tests (01:08 + boundaries).

### E2 — Quality sheet over Now Playing looks like stacked layers — **PARTIALLY CONFIRMED [code]**
- Layer stack: mini-player `z-40` (`src/components/Player.tsx:33`), Now Playing full-screen
  `z-50` (`Player.tsx:212`), Sheet scrim `z-[60]` + panel `z-[61]` (`src/components/ui.tsx`).
  Order is correct. **Correction to the first draft of this document:** the Sheet already
  had a drag handle, drag-to-dismiss, spring settle and safe-area padding — that part of
  the hypothesis was wrong (verified by reading the component). What was genuinely missing
  and produced the "stacked layers" feel: no Escape/hardware-back close, no focus
  management, no `role="dialog"`, and the scrim over Now Playing's own translucent layers
  (`Player.tsx` blurred artwork + gradient at `-z-10`) with nothing signaling modality.
  **Fixed in PR 1:** Escape + Telegram `BackButton` close, focus moves into the panel and
  returns to the opener, `role/aria-modal` set.
- Quality sheet host: `TrackSheet.tsx:87` (`<Sheet tall>`), also inline at `Settings.tsx:92`.
- Visual confirmation pending (no browser) — but the component gaps above are objective.

### E3 — Theme flip flashes grey/pink — **CONFIRMED (mechanism) [code], visual pending**
- `src/app/layout.tsx:23` hard-codes `<html data-theme="obsidian">`; the saved theme is
  applied **only in an effect after first paint** (`src/components/App.tsx:208`
  `documentElement.dataset.theme = resolved`) → every cold load paints Obsidian first, then
  swaps → the flip seen at 0:30-0:40. No pre-paint inline script exists (grep: none).
- "Grey/washed-out cards + pink tint in Light": theme options are Automatic/Light/True
  Black/Charcoal (`Settings.tsx:103-111`); card colours are `var(--card)` driven — contrast
  audit of the Light palette is a code task in PR1; pixel proof [pending browser].

### E4 — Quick play re-randomised every mount — **CONFIRMED [code]**
- `src/app/api/home/route.ts:16`: `orderBy(sql\`random()\`)` runs on **every** `/api/home`
  request; Home refetches on every tab mount (see E5) → new order each time.
- Fix plan: stable-per-session pick (client keeps first result, or server uses a seeded/
  session-stable order).

### E5 — Skeletons on every tab open, seconds long — **CONFIRMED [code]**
- `src/components/App.tsx:341-349`: tabs are rendered **conditionally** → switching tabs
  **unmounts** the view; all state (including fetched data) is lost → refetch + skeleton
  every time. Home: `Home.tsx` `loading = !d` → `SkeletonShelf/SkeletonList` (`Home.tsx:87+`);
  Library: `Library.tsx:56-60` `SkeletonList` when `!items.length && loading`.
- No cache layer exists anywhere: grep for `serviceWorker`/`ETag`/`If-None-Match`/
  `navigator.onLine` → **zero hits**. `public/` has no service worker.
- This is the root cause of "reload takes long" (owner complaint) and of E4 being visible.
- Code-derived requests per Home visit: 1× `/api/home` + 1 artwork request **per visible
  card** (`Artwork` → `artworkUrl`) ≈ 15-20 image requests on a cold Home (8 quick-play +
  6 recent + continue) — an N+1 pattern [code]. True payload/LCP numbers [pending browser].

### E6 — Duplicate songs in Library — **HYPOTHESIS REJECTED at code level; needs ingest audit**
- Duplicate detection **exists**: (1) exact by Telegram `file_unique_id` **before download**
  (`src/bot/handlers/media.ts:64`); (2) near-duplicate by metadata — but **only when
  Telegram provided title hints** (`media.ts:79`); (3) content SHA-256 + near-dup guard at
  job time (`src/lib/jobs.ts:197,297,332`). e2e asserts dedupe (`e2e.mjs`: duplicates by
  file id and SHA-256; near-duplicates skipped).
- So the recording's duplicates are most likely: (a) tracks ingested **before** dedupe
  existed, (b) forwards where Telegram supplied no title hints (case 2 silently skips), or
  (c) a path not yet audited. PR2 (§5.7) audits all ingest paths + provides the dry-run
  cleanup for the existing library; the one-time report is mandatory before any deletion (§1.2).

### E7 — Grey music-note covers + "Unknown Album" — **CONFIRMED [code]**
- Placeholder: `src/components/ui.tsx:57` renders `I.Note` when `hasArtwork` is false.
- "Unknown Album" is a **schema default** (`src/db/schema.ts:27`) and metadata fallback
  (`src/audio_engine/metadata.ts:41,66`; also `caption.ts:105`, `jobs.ts:314`).
- Fix plan: §5.3 (hide the text when album is simply missing), §5.5 (cover flow), generated
  artwork for albums without covers.

### E8 — Language chips; classification likely by title script — **CONFIRMED [code]**
- `src/lib/language.ts:23-40` `detectLanguage()`: counts Bengali/Devanagari code units in
  **title/artist text only** → a Romanised Hindi title (*Kya Tujhe Ab Ye Dil Bataye*) is
  classified `en`. Exactly the failure the owner describes.
- Chips: `Library.tsx:31-36` (all/bn/en/hi). Filter plumbing: `src/lib/library.ts:22`.
- Fix plan: §5.4 precedence (manual → tags → artist rules → lyrics → script guess → unknown),
  `language`/`language_source`/`confidence` columns, bulk review UI, artist rules.

### E9 — "Server configuration: Incomplete" — **CONFIRMED; exact checker found [code]**
- `Settings.tsx:80`: `cfgOk = every entry except localBotApi is truthy` over
  `configStatus()` (`src/lib/env.ts:116-131`), served by `/api/backup/status` (`route.ts:22`).
- The seven boolean gates: **`botToken`, `ownerId`, `storageChannel`, `webhookSecret`,
  `sessionSecret`, `adminPasscode`, `publicUrl`**. `batchLimit`/`autoConvert`/
  `ffmpegTimeoutMs` are numeric/flag with safe defaults (`env.ts:49-55`: autoConvert
  defaults **true**), so they cannot cause "Incomplete".
- ⇒ At least one of those seven env vars is **empty in the production Railway service**.
  Which one cannot be determined from this sandbox (no `.env` exists in the workspace, no
  Railway access, no secrets may be read). **Owner action:** compare Railway variables
  against the list above; boot logs print URL-related problems (`src/instrumentation.ts`,
  added in PR #6). PR1 will also surface *which* key is missing in Settings (name only, no
  values) so "Incomplete" becomes actionable (§5.10 checklist).
- "Messages scanned / indexed 40 / 0": counters from the last recovery run
  (`Settings.tsx:169`, `src/telegram_storage/recovery.ts:158,205`) — 0 indexed while 40
  scanned means the last reindex found nothing new to index; not necessarily an error.
- "Cloud (20 MB read limit)": correct/honest — `env.ts:41` `isLocalApi` false → cloud;
  large-file failure mode surfaces at `src/lib/telegram.ts:251` (see §4).

### E10 — Quality sheet honesty — **KEEP AS IS [code]**
- Honest copy already exists: `QualityOptions.tsx:17` "Not prepared", `:66` "Prepare
  version", lossy-source warning in `QUALITY_COPY` (matches E10's wording). §5.9 will add
  verified `quality_class` badges and background auto-prepare **without weakening the honesty**.

### E11 — Gear icon thin/off-baseline — **CONFIRMED (inconsistency) [code], pixels pending**
- Gear: `src/components/ui.tsx:20` — inline SVG, thin stroke, rendered at **22 px** in the
  Home header (`Home.tsx:84`) while other header icons use 24/30 px; the icon set is ad-hoc
  (`ui.tsx:20-60`, mixed stroke widths e.g. `Note` uses `strokeWidth 1.2`). No shared grid.
- Fix plan: §5.2 one SVG set (24 px grid, `currentColor`, 44×44 hit target, baseline-aligned).

### E12 — Stepped Now Playing animation; compact title overlap — **PARTIALLY CONFIRMED [code]**
- Animation is framer-motion springs on **transform/opacity** (`Player.tsx:216,242`) —
  compositor-friendly in principle; "stepped" appearance cannot be profiled here [pending
  trace]. Suspected contributors visible in code: heavy content mounting at open + the
  full-screen `backdrop-filter` usage (`App.tsx:373` compact bar `backdropFilter: blur(20px)`)
  which §5.2 explicitly bans for animation paths.
- Compact title overlap at 0:22: `App.tsx:357-374` — the frosted compact bar (`z-20`,
  `fixed top-0`, appears on `scrolled`) floats **over** content by design; on slow devices
  the translate/opacity swap + blur makes it read as an overlap glitch. The blur cost also
  threatens 60 fps.
- Fix plan: scoped transitions (§5.2), remove/reduce backdrop-filter during motion, verify
  with a real trace before claiming frame rates.

---

## 3. Owner complaints → code

| Complaint | Where it lives | Status |
|---|---|---|
| Slow processing for many uploads | `src/lib/jobs.ts` (download→probe→hash→store→versions), `src/bot/handlers/media.ts` | batch + progress exist (PR #3/#5); **baseline 1/10/40 timing pending** on fake transport |
| App reloads for a long time | E5 (no cache, unconditional remount), no SW/ETag | confirmed, PR1 |
| Songs "not found" | see §4 | causes listed, log verification pending |
| More realistic sound | §5.9 (loudness, gapless, best-source playback) — none implemented yet (grep: no `loudnorm`/`ebur128`/gapless) | PR4 |
| Language categories | E8 — exists but script-only | PR3 |
| Cover images | E7 — only embedded artwork; no cover flow | PR3 |
| Duplicate removal | E6 — ingest dedupe exists; no library cleanup | PR2 (dry-run first) |
| Tidy inbox | auto-clean + `/clean` exist (e2e: "verified upload cleaned from the inbox") | audit in PR2 |

## 4. Songs "not found" — causes found in code (logs not accessible here)

1. **20 MB cloud limit**: `telegram.ts:250-251` — `getFile` returns no `file_path` for files
   too large for the cloud Bot API → explicit error (matches E9's "Cloud (20 MB read limit)").
   Affects FLAC/large uploads; §5.11 local Bot API is the real fix (opt-in, PR5).
2. **Missing/expired files**: `telegram.ts:333-334` maps Telegram `404` / `400 not found` →
   `"missing"`; stream path can 404 when the channel message was deleted.
3. **file_path caching**: `telegram.ts:253` caches `{path, size, at}` — TTL/staleness to be
   audited in PR5 (Telegram paths are long-lived but not guaranteed forever).
4. **Wrong token/base 404**: `telegram.ts:483-485` produces the explicit token error.
5. Production frequency of each: [pending — needs owner's Railway logs or a diagnostics
   endpoint; §5.10's "why can't I play this?" panel will answer it in-app].

## 5. Front-end baseline (what is measured vs pending)

| Metric | Value | How |
|---|---|---|
| Total JS in build output | **841,322 bytes across 10 chunks** (`find .next/static -name '*.js' \| xargs du -cb`) | [measured] 2026-12-18, commit `8488c77` |
| Static dir total | **885 KB** | [measured] |
| Service worker / offline cache | **none** | grep [measured] |
| API requests, cold Home | 1× `/api/home` + ~15-20 artwork requests (N+1) | [code] |
| ETag / conditional revalidation | **none anywhere** | grep [measured] |
| LCP, INP, long tasks, CLP, repeat-visit TTI | **not measured — no browser in sandbox** | [pending: DevTools on device, or owner-provided trace; Playwright harness blocked] |
| First-load JS **before PR1** | **825,856 B across 9 files** (HTML 7,327 B) | [measured] `next build` at `8488c77`, script `src` tags of `/` summed from `.next/static` |
| First-load JS **after PR1** | **825,885 B across 11 files** (HTML 9,044 B) | [measured] same method |
| Screens moved out of boot | Settings **8,837 B**, TrackSheet **6,133 B**, Detail **12,785 B** = **27,755 B** now load on first open only | [measured] content-grepped chunks, membership checked against the `/` script list |
| Interpretation | boot bytes are **flat**: the 27.7 KB split saving is offset by the new SWR/cache/offline/tagging code landing in the main graph (gzip would differ; measured uncompressed) | honest reading of the two numbers above |

## 6. Back-end baseline (method fixed now, run in PR1/PR2)

- Harness: existing fake Telegram transport (e2e mock at `127.0.0.1:8899`) — repeatable, no
  real Telegram. Workload: 1 / 10 / 40 audio messages, forwarded + uploaded, with/without
  `media_group_id`. Record wall time, peak RSS, per-stage time (download, probe, encode,
  upload, DB, progress edits) — instrumented inside `src/lib/jobs.ts`.
- [pending] Numbers go into PR1/PR2 descriptions as before/after. **No number will be
  claimed that was not produced by a run.**

## 7. Planned work order (per §6 PR plan)

1. **PR1** — `docs/DIAGNOSIS.md` (this file) + §5.1 cache/SWR + §5.2 visual fixes
   (E1, E2, E3, E11, E12) + §5.3 (minus language/cover features) + §5.10 front-end parts.
2. **PR2** — §5.6 ingest speed, §5.7 duplicates (dry-run first!), §5.8 tidy inbox.
3. **PR3** — §5.4 languages by sung language, §5.5 covers, dependent album UX.
4. **PR4** — §5.9 audio quality/playback honesty.
5. **PR5** — §5.11 Railway + optional local Bot API server + back-end §5.10.

Each PR: before/after numbers from the methods above, real test output, rollback note,
screenshots where the owner can supply them (this sandbox cannot render).

## 8. PR 1 fix status (what landed)

| Item | Fix | Verified by |
|---|---|---|
| E1 | `src/lib/greeting.ts` spec ranges + 30 s tick + visibilitychange; Home uses `useGreeting()` | `tests/greeting.test.ts` (01:08 + all boundaries) |
| E2 | Sheet: Escape + Telegram BackButton close, focus trap in/out, `role="dialog"` | code; visual pending (no browser) |
| E3 | Pre-paint inline theme script in `layout.tsx` + `pmc_theme` persisted; Settings on grouped bg in Light | code; visual pending |
| E4 | `stabilizeQuickPlay()` pins one order per session (server may still randomise) | `tests/quickplay.test.ts` |
| E5 | Keep-alive tabs (never unmount after first visit) + per-tab scroll memory + SWR via `useCachedFetch`/page-cached `useInfinite` + ETag/304 on 6 hot GETs | `tests/cache.test.ts`; e2e API suite |
| E7 | Generated gradient artwork for albums/artists without covers; "Unknown Album" hidden from rows | code |
| E9 | Settings lists the exact missing env **names** (never values) when Incomplete | code |
| E11 | One stroke weight (1.6), 24 px icons, 44×44 hit targets on every header gear | code |
| E12 | Compact bar: solid bg (blur removed); tab fade 160 ms; springs transform/opacity only; `prefers-reduced-motion` already global | code; frame profiling still pending |
| 5.1 | 8 s GET budget + jittered retry, offline banner, page/SWR cache, sized cover variants (sharp 96/256/512, WebP, ETag), lazy images kept, code-split Settings/TrackSheet/Detail, next-track prefetch (already present) | unit + build + measured chunks |
| 5.10 FE | timeouts/retry/Retry buttons everywhere, offline banner with Retry, precise Incomplete checklist, 8 s skeleton→error | unit + e2e |
| Skipped on purpose | Service worker (Telegram WebView support unverifiable here → HTTP caching + storage cache per §5.1's fallback), JS list windowing (kept native `content-visibility:auto` rows), backend diagnostics panel → PR5 | stated, not silently dropped |

## 9. Explicitly NOT verified (honesty list)

- Any pixel/visual claim (Light-theme tint, sheet look, icon baseline) — no browser here.
- Frame rates, LCP/INP, layout shifts, long tasks.
- Production Railway env values (which of the 7 keys is unset) and production logs.
- Whether the recording's duplicates predate dedupe (needs library `dedupe`-era audit).
- Real Android / iPhone device behaviour — impossible from this sandbox; owner testing needed.
