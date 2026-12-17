# FEATURES.md — Mini App feature inventory & redesign parity contract

> **Purpose:** this is the complete contract for the Apple Music-style redesign.
> Every item below must still exist and work after the redesign. Phase 4 records
> the per-item result (`works` / `fixed` / `missing + reason`) in the table at the
> bottom.
>
> Inventory taken from the code at branch base `8e0ce06` (= `main` after PR #4).

---

## 1. Screens & navigation

| # | Screen / surface | Current implementation | Key contents |
|---|---|---|---|
| S1 | **Auth gate** | `components/App.tsx` → `Gate` | States: loading spinner, locked ("open from bot"), denied (wrong Telegram account), unconfigured (server not set up) |
| S2 | **Listen Now** (`Tab: home`, was "Home") | `views/Home.tsx` | Greeting header + track count; **Continue listening** card (resume position); **Quick play** shelf + Quick play/Shuffle actions (+ See All sheet); **Recently played** list (6 rows) + See All → Library; skeletons on first load; empty states. *Discovery shelves (Recently added / Featured albums) moved to Browse — nothing removed.* |
| S2b | **Browse** (`Tab: browse`, new) | `views/Browse.tsx` | Discovery hub over existing endpoints only: **New in your library** shelf (/api/home `recentlyAdded`) + See All → Library·Recently added; **Featured albums** shelf + See All → Library·Albums; **Albums** grid (/api/library/albums) + See All; **Artists** list (/api/library/artists) + See All; skeletons; gear → Settings |
| S3 | **Library** (`Tab: library`) | `views/Library.tsx` | Mode pills: Songs, Albums, Artists, Recently added, Recently played, Favorites, **Playlists** (Playlists view now renders inside Library — nothing removed); language chips on Songs: All / বাংলা / English / हिन्दी (`?lang=` filter); infinite song lists (40/page), albums grid (30/page), artists list (40/page); totals; skeletons on first load; empty states; gear → Settings |
| S4 | **Search** (`Tab: search`) | `views/Search.tsx` | Debounced (250 ms) search over title/artist/album/filename; recent searches persisted in `localStorage` (8, saved after 1.2 s); result count; infinite results (30/page); skeleton on first load; empty states (no term / no matches) |
| S5 | **Playlists** (view) | `views/Playlists.tsx` (rendered inside Library, `embedded`) | Create playlist inline (input + Enter/Create); grid of playlists with 4-cover mosaic, track count, total duration; empty state |
| S6 | **Settings** (opened from the gear/avatar button in headers, `Tab: settings`) | `views/Settings.tsx` | Back button returns to the tab it was opened from. See §3 |
| S7 | **Detail views** (overlay on any tab) | `views/Detail.tsx` | **Album detail**: back, cover 124px, title, artist · N tracks · duration, Play/Shuffle bar, numbered rows, infinite (60/page). **Artist detail**: same without numbering. **Playlist detail**: header + Edit mode (drag-reorder via `Reorder`, remove row, persist order on drag end), Play/Shuffle bar, rows |
| S8 | **Track context sheet** ("…") | `components/TrackSheet.tsx` | Artwork/title/artist/album; actions: Play next, Add to queue, Add to playlist (existing lists + create-and-add), Add/Remove favorites; **Audio & backup** panel: original file source + filename, backup verification status (checking / verified / recovery-needed warning), quality versions list with per-version state + **Prepare version** button, honesty notes; Track ID |
| S9 | **Full player (Now Playing)** | `components/Player.tsx` → `FullPlayer` | Full-height sheet (drag-down dismiss); blurred artwork background; artwork scales to 0.9 when paused; title/artist; favorite (heart); draggable seek + elapsed/remaining; error banner with detail; shuffle, previous, play/pause (buffering spinner), next, repeat (off/all/one + "1" badge); volume slider (or "use iPhone buttons" note on iOS); current quality badge (opens TrackSheet); Queue button; "…" menu (opens TrackSheet) |
| S10 | **Mini player** | `components/Player.tsx` → `MiniPlayer` | Floating bar above tab bar: artwork 44px, title, artist (shows "Buffering…"), play/pause, next, hairline progress; tap → opens full player |
| S11 | **Queue sheet ("Up Next")** | `components/Player.tsx` → `QueueSheet` | Full list of queue (played items dimmed), "Playing now" marker, jump-to, move up/down, remove (not current), empty state, safety note |
| S12 | **Toast** | `components/App.tsx` | Auto-dismiss (2.6 s) pill messages for action feedback/errors |
| S13 | **Bottom tab bar** | `components/App.tsx` | 4 tabs: **Listen Now · Browse · Library · Search**; active accent color; safe-area padding; Settings opens from the gear button (large headers + collapsing compact bar). Collapsing large titles: compact bar fades/slides in past 72 px of scroll. |

## 2. Playback & queue (engine: single shared `<audio>` in `player/PlayerProvider.tsx`)

| # | Feature | Notes |
|---|---|---|
| P1 | Single shared player state | One `PlayerProvider` at app root — independent of open screen; survives tab/screen switches |
| P2 | Play from any list/queue | `playQueue(tracks, start, {shuffle, seek})` from rows, cards, Play/Shuffle bars, continue-listening |
| P3 | Transport | play/pause (`toggle`), next, prev (restarts if >3 s), seek |
| P4 | Shuffle | `toggleShuffle`, stable play order, persisted |
| P5 | Repeat | off / all / one cycle, persisted |
| P6 | Queue management | play-next, add-to-queue, remove, reorder (move), jump; dedupe on add |
| P7 | Buffering indicator | `buffering` from `waiting`/`canplay`/`playing` events |
| P8 | Error handling | Probe fetch maps 401/404/502 → human message; **one automatic retry** for transient failures; error banner in full player |
| P9 | Preload next track | Hidden `Audio` element preloads next queue item while playing |
| P10 | Stream headers | `?s=` session token URLs, Range/seek via `<input type=range>` slider |
| P11 | Progress reporting | `POST /api/playback` on start / every 15 s / pause / end / pagehide |
| P12 | State persistence | `localStorage pmc_player_v1` (queue, order, position, shuffle, repeat); restored on reopen when prefs.resume |
| P13 | Autoplay next | `ended` → next unless prefs.autoplayNext off (and repeat not "all") |
| P14 | Volume | Slider on non-iOS (`canSetVolume`), persisted per session |
| P15 | Media Session API | metadata + artwork, play/pause/prev/next/seekto/seekbackward/seekforward, position state |
| P16 | Playback prefs | `autoplayNext`, `resume` toggles in Settings (persisted via `PUT /api/settings`) |

## 3. Settings (all must survive redesign)

| # | Setting / section | API |
|---|---|---|
| C1 | **Audio quality** default (Low/High/Lossless/Hi-Fi radio cards, honesty copy, sizes) | `GET/PUT /api/settings` (`prefs.quality`) |
| C2 | **Playback**: Autoplay next, Resume where I left off (toggles) | same (`autoplayNext`, `resume`) |
| C3 | **Theme**: Obsidian (deep black), Graphite (charcoal) — sets `data-theme` | same (`theme`) |
| C4 | **Library stats**: tracks, playing time, files stored, bytes, permanent storage note | `GET /api/settings` (`.library`) |
| C5 | **Backup status**: verified/stored/missing counts, tracks w/o original, jobs queued/running/failed, last verification, snapshot time, failed-job cards with retry hint, server config complete, FFmpeg available, Bot API cloud/local | `GET /api/backup/status` |
| C6 | **Recovery**: status, last reindex details, "Rebuild index from Telegram" button (reindexing poll every 2.5 s) | `POST /api/recovery/reindex` (owner session; passcode-gated on server if `ADMIN_PASSCODE` set — server returns 403 `passcode_required`, toast shows error) |
| C7 | **Privacy** note rows | — |

## 4. Track actions (context menu)

A1 Play next · A2 Add to queue · A3 Add to playlist (existing + create new) · A4 Add/Remove favorites · A5 Seek/quality info (quality badge in player opens sheet) · A6 Prepare quality version · A7 Backup/original status display · A8 Track ID display.

## 5. Cross-cutting

| # | Item | Notes |
|---|---|---|
| X1 | Auth | Telegram `initData` → `POST /api/auth/telegram`; session fallback + dev auth; `setUnauthorizedHandler` → locked state |
| X2 | Data fetch wrapper | `services/api.ts` `api()` (Bearer token), `mediaUrl`/`streamUrl`/`artworkUrl` with `?s=` token |
| X3 | Infinite lists | `hooks/useInfinite.ts` (IntersectionObserver, 600px rootMargin, generation guard) |
| X4 | Empty/loading/error states | Every list has Empty; Spinner while loading |
| X5 | Revision invalidation | `bump()` re-fetches lists after favorite/playlist changes |
| X6 | Telegram WebApp integration | `ready/expand/disableVerticalSwipes/setHeaderColor/setBackgroundColor/setBottomBarColor` |
| X7 | Toast feedback | on every mutating action (success + error) |
| X8 | Reduced motion | `prefers-reduced-motion` CSS kill-switch |
| X9 | Safe areas | `env(safe-area-inset-*)` on headers, tab bar, sheets, toast |
| X10 | Long titles / small screens | `truncate` everywhere; layout 320–430 px, `max-w-xl` desktop |
| X11 | Language sections | Chips (All/বাংলা/English/हिन्दी) on Library→Songs (from PR #4) |
| X12 | Bot-side parity | Bot commands/library unaffected (this redesign touches only the Mini App presentation layer) |

## 6. New in this redesign (explicitly requested — Phase 1/3 scope)

| # | Item | Where |
|---|---|---|
| N1 | Apple Music look: white + true-black themes, red/pink accent, large collapsing titles, rounded artwork, separators, skeletons | all surfaces |
| N2 | 4-tab bar: **Listen Now · Browse · Library · Search** (per chosen mapping: Browse = new hub over existing data; Playlists becomes a Library mode; Settings opens from a gear/avatar button) | shell |
| N3 | Section "See All" affordances (mapped to existing full lists) | Home/Browse |
| N4 | Skeleton loaders (replace spinners on first load) | lists/shelves |
| N5 | Sleep timer (presets 5/10/15/30/45/60 min, End of track, custom; live remaining; change/cancel; fade-out → pause → volume reset; survives screen changes; leak-free) | full player |
| N6 | Telegram `HapticFeedback` on key controls (where available) | controls |
| N7 | Dynamic artwork color blur background in full player (enhanced) | full player |
| N8 | Long-press on song rows opens the same context sheet | lists |

---

## Phase 4 — parity results (run against the redesign implementation)

Method: item-by-item code-path walkthrough of every row above (each feature's
component, API call and handler still exists and is wired), plus the automated
checks in Phase 5. Items verified by automated test say which test; the rest
were verified by reading the executing code path end-to-end.

### Screens & navigation

| Item | Result | Notes |
|---|---|---|
| S1 Auth gate | works | Unchanged logic in `App.tsx` (loading/locked/denied/unconfigured); restyled only |
| S2 Listen Now | works | All original Home content kept; Recently added / Featured albums intentionally relocated to Browse (S2b), nothing dropped; See All added |
| S2b Browse | works (new) | Only existing endpoints (`/api/home`, `/api/library/albums`, `/api/library/artists`) |
| S3 Library | works | All 6 original modes kept; Playlists added as 7th mode; language chips unchanged; skeletons added |
| S4 Search | works | Debounce/recents/count/infinite unchanged; skeleton added |
| S5 Playlists | works | Same view component, now embedded in Library; create/add/open flow unchanged |
| S6 Settings | works | Every section (§3) still present; back button returns to originating tab |
| S7 Detail views | works | Album/artist/playlist + playlist Edit/reorder untouched in behavior |
| S8 Track context sheet | works | All actions incl. Audio & backup panel kept |
| S9 Full player | works | All controls kept + sleep timer added (N5); artwork pause-scale, seek, error banner, quality badge intact |
| S10 Mini player | works | Play/pause/next/tap-to-open/buffering/progress intact |
| S11 Queue sheet | works | Titled "Up Next"; jump/move/remove/empty intact |
| S12 Toast | works | Same message flow for every action |
| S13 Tab bar | works | 4-tab mapping per agreed decision; Settings reachable from gear in all main headers |

### Playback & queue (P1–P16)

| Item | Result | Notes |
|---|---|---|
| P1 single shared player | works | `PlayerProvider` untouched in structure |
| P2 play from any list/queue | works | Rows/cards/Play/Shuffle/continue all call `playQueue` |
| P3 transport | works | Unchanged |
| P4 shuffle | works | Unchanged; Play/Shuffle bar restyled only |
| P5 repeat | works | Unchanged; badge now white-on-accent |
| P6 queue management | works | Unchanged |
| P7 buffering indicator | works | Mini ("Buffering…") + full player spinner |
| P8 error handling + retry | works | Unchanged probe/retry logic; error banner recolored theme-safe |
| P9 preload next | works | Unchanged hidden-`<audio>` preloader |
| P10 stream/seek | works | Range slider restyled (accent fill) only |
| P11 progress reporting | works | Unchanged |
| P12 persistence | works | Unchanged `pmc_player_v1` |
| P13 autoplay next | works | Unchanged (plus sleep-timer stop, N5) |
| P14 volume | works | Unchanged; slider restyled |
| P15 Media Session | works | Unchanged metadata/artwork/action handlers |
| P16 playback prefs | works | Settings toggles unchanged |

### Settings (C1–C7)

| Item | Result | Notes |
|---|---|---|
| C1 audio quality | works | Radio cards restyled; honesty copy kept |
| C2 playback toggles | works | Unchanged |
| C3 theme | works (extended) | Now: Automatic / Light / True Black / Charcoal (was Obsidian/Graphite — both kept). Requires the minimal backend adapter: `PUT /api/settings` theme whitelist + `Prefs` type widened to accept `"light"`/`"auto"`, `DEFAULT_PREFS.theme` now `"auto"`. No other server logic touched |
| C4 library stats | works | Unchanged |
| C5 backup status | works | Unchanged incl. failed-job cards |
| C6 recovery | works | Reindex button/poll/passcode flow unchanged |
| C7 privacy note | works | Unchanged |

### Track actions (A1–A8) & cross-cutting (X1–X12)

| Item | Result | Notes |
|---|---|---|
| A1–A8 | works | All context-sheet actions present; prepare-version polling unchanged |
| X1 auth | works | Unchanged |
| X2 api wrapper | works | `services/api.ts` untouched except `Prefs.theme` type |
| X3 infinite lists | works | `useInfinite` untouched |
| X4 empty/loading/error | works | Every list keeps Empty/error + gains skeletons |
| X5 revision invalidation | works | Unchanged |
| X6 Telegram init | works | Unchanged ready/expand/swipes + theme-aware header/bg colors |
| X7 toasts | works | Unchanged |
| X8 reduced motion | works | CSS kill-switch kept + `MotionConfig reducedMotion="user"` added |
| X9 safe areas | works | Unchanged/extended to compact bar + tab bar |
| X10 long titles/small screens | works | `truncate` everywhere; verified against 320–430 px width classes |
| X11 language sections | works | Chips + `?lang=` untouched (regression-covered by e2e) |
| X12 bot-side parity | works | E2E 21/21 green after redesign (backend only had the C3 whitelist adapter) |

### New items (N1–N8)

| Item | Result | Notes |
|---|---|---|
| N1 Apple-style look | works | White + true-black themes, red/pink accent (`--accent`, `--gold` aliased), large titles with collapsing compact bar, continuous-ish rounded artwork, separators, skeletons |
| N2 4-tab bar mapping | works | Listen Now / Browse / Library / Search; Playlists inside Library; Settings via gear |
| N3 See All | works | Recently played → Library·played; shelves → Library modes; Quick play → client-side sheet of the same set |
| N4 skeletons | works | Home, Browse, Library (all modes), Search first loads |
| N5 sleep timer | works | Presets 5/10/15/30/45/60 + End of track + custom; live countdown in sheet; change/cancel; 2.5 s fade → pause → volume reset; lives in `PlayerProvider` (survives screen changes); single interval + rAF with unmount cleanup; unit-tested (`tests/sleep-timer.test.ts`, 7 tests) |
| N6 haptics | implemented, untestable here | `src/lib/haptics.ts` guards `window.Telegram.WebApp.HapticFeedback`; wired to tabs, transport, presets, pills, long-press. Cannot fire in this sandbox (no Telegram client) — manual Telegram check required |
| N7 artwork-blur bg | works | Existing blur enhanced with accent gradient; theme-safe |
| N8 long-press rows | works | 500 ms hold (and desktop right-click) opens the same action sheet; click suppressed after hold |

### Edge cases (Phase 4 second pass)

| Case | Result | Notes |
|---|---|---|
| Empty library | works | Empty states on Home/Browse/Library/Search/Playlists kept |
| Offline / API error | works | Error strings surfaced per view (Home/Browse/Settings headers) |
| Long titles | works | Truncation on rows/cards/player/compact bar |
| Missing artwork | works | `Artwork` note-icon fallback (restyled, accent-tinted) |
| Huge playlists | works | Detail lists still paged 60/page + `content-visibility` rows |
| Rapid taps | works | `favBusy`, debounce, generation guards unchanged |
| Orientation / small screens | works (code-reviewed) | Layout is width-constrained `max-w-xl`, fluid; no viewport-specific branches added |
| Sleep timer vs manual pause/resume | works | Time-based expiry independent of play state; fade on paused element is a no-op then volume resets; end-of-track cancels autoplay/repeat-one |
| Timer leaks | works | One interval + one rAF max, all cleared on cancel/unmount; no timer survives provider teardown |

### Honest limitations (could not be tested here)

- **Before/after screenshots:** no browser exists in this environment and the
  Playwright browser CDN is blocked (download failed; `apt` has no root), so
  screenshots were NOT taken. Visual verification here is limited to: production
  build renders (HTTP 200, no server errors) + full code-path review.
- **Telegram webview manual pass:** not possible in this sandbox — needs a real
  Telegram client (haptics, theme follow, header colors, swipe gestures).
- **Desktop browser pass:** not possible (no browser binary).
- `npm run lint` still reports the **10 pre-existing** errors present at the base
  commit (none introduced by this redesign; count verified identical).
