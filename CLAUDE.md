# zenobase-app

Static personal media dashboard + entry forms (movies, TV, books; music and
podcasts are read-only). The visible app name is **"Č"** (sidebar brand, tab
titles); "zenobase" was the working name and survives only internally -
see "Naming" below. Public repo, GitHub Pages, **zero personal data
ever committed here** - all real history lives in the private
`ncaklovic/zenobase` repo and is read/written at runtime via the GitHub
API.

## Why two repos

`zenobase` (data) must stay private. GitHub Pages can't publish from a
private repo on the free plan, and even on a paid plan the *published site*
is still publicly reachable by URL regardless of source-repo privacy - only
GitHub Enterprise Cloud can restrict that. So: this repo holds only app
code (safe to be public, free Pages), and the data repo stays private,
accessed at runtime through an authenticated API call using a token that
lives only in the browser's `localStorage`.

## How reads/writes actually work

No backend. Everything goes through `api.github.com`'s Contents API,
authenticated with a fine-grained PAT the user pastes into Settings.

- **Reads** use `Accept: application/vnd.github.raw+json` on the Contents
  GET endpoint - required because the default JSON response omits `content`
  for files over ~1MB (trakt_full.json and lastfm_full.json both exceed
  that). `raw.githubusercontent.com` was tried first and rejected: its CORS
  preflight returns 403 with no `Access-Control-Allow-Headers`, so it can't
  actually accept an `Authorization` header from browser JS - confirmed
  empirically, not assumed. `api.github.com` was verified to properly
  support authenticated cross-origin requests (CORS preflight returns
  `Access-Control-Allow-Origin: *` + `Authorization` in allowed headers).
- **Writes** (`ghPutFile` in `js/github-api.js`) require the caller to pass
  the exact `sha` the write is based on. `ghGetFileWithSha` fetches
  content + sha in *one* atomic request specifically so this holds - an
  earlier version fetched them as two separate calls, which meant a
  concurrent edit (two tabs, a double-click) could silently overwrite
  whatever changed in between. Now GitHub rejects a stale write with 409,
  and `appendToManualFile` (in `js/manual-entries.js`) automatically
  re-reads and retries up to 5 times (also on 5xx / non-JSON proxy errors). Don't reintroduce a two-call read/write split.

## Data ownership - who writes which file

| File | Owner | This app's access |
|---|---|---|
| `data/trakt_full.json` | `zenobase`'s cron (`main.py`) | read-only |
| `data/lastfm_full.json` | `zenobase`'s cron (`main.py`) | read-only |
| `data/goodreads_reads_full.json` | manual, `zenobase`'s `scripts/scrape_goodreads_reads.py` | read-only |
| `data/podcasts_full.csv` | manual export from the podcast app, dropped into `zenobase/data` by hand | read-only |
| `data/manual_watched.json` | **this app** | read + write |
| `data/manual_books.json` | **this app** | read + write |

Manual movie/episode entries use the *same shape* Trakt's API returns
(`type: "movie" | "episode"`, `movie{}`/`episode{}`+`show{}`) so
`data-service.js`'s `normalizeTraktItem` can merge both sources without
caring which one an item came from. Keep that shape if you touch the entry
schema.

### Trakt archive vs manual entries - no overlap, don't merge (2026-11)

`trakt_full.json` stops at 2026-09-07 (Trakt's API access broke - see
`zenobase`'s CLAUDE.md); `manual_watched.json` starts 2026-09-09 and is the
record from then on. `loadWatched()` simply concatenates the two files with
**no de-duplication**, so they must not overlap: don't merge newer Trakt
history into `trakt_full.json` (every episode would show twice) unless
`loadWatched()` first learns to dedupe.

The user still logs to Trakt in parallel, so the two can be cross-checked.
On 2026-11-28 recent Trakt history was captured with `zenobase`'s
browser-session workaround (the SPA's own `apiz.trakt.tv/users/me/history`
responses) and compared to `manual_watched.json`, matching on show tmdb id +
season + number (movies: tmdb id) and pairing rewatches by closest
`watched_at`. After corrections the two match 1:1 (125 entries, 2026-09-09
to 2026-11-28). The corrections were: 12 entries 24h early (the local-date
bug below), one wrong season, one missing episode, one duplicate, and two
small time differences.

Music and podcasts have no entry form on purpose - Last.fm scrobbling and
the podcast app's own listening history already cover them automatically,
so there was nothing to duplicate.

### Podcasts (added 2026-09)

Source is a raw CSV export from the podcast app (filename shape
`Listening_report_<timestamp>.csv`, one row per episode listen) - there's
no conversion script like Goodreads has, so it's uploaded to
`zenobase/data/podcasts_full.csv` by hand, renamed from whatever timestamped
name the app gives it each time (overwrite in place; no history is lost
since each export is the full listening history, not a delta). Columns
used: `podcast_name`, `episode_name`, `listening_start_at`
(`"YYYY-MM-DD HH:MM:SS"`, no `T` - `loadPodcasts()` in `js/data-service.js`
inserts one before parsing as a `Date`), `listened_duration` (`"HH:MM:SS"`),
`fully_listened` (`"true"`/`"false"` string). This is why `js/csv.js` (an
RFC4180 parser - podcast/episode names routinely contain quoted commas)
exists again after being dead code post-Goodreads-scrape-switch; it's only
loaded by `index.html`, not `add.html`, matching music's read-only-no-entry-
form pattern.

The rows are really listening *sessions*, not listens: an episode heard
over several sittings appears as several `fully_listened=false` rows plus
the one where it finished. `collapsePodcastSessions()` (in
`js/data-service.js`, added 2026-11-28) turns them into one entry per
episode (podcast name + episode name). A finished episode is dated at its
*first* finished session; later stray rows don't move it, e.g. one export
had a 1-second "finished" re-tap weeks later. An unfinished episode is
dated at its latest session and stays "partial". `durationSeconds` is
summed over all sessions. Do this in the loader, never by editing the CSV:
the next export replaces the whole file anyway.

Export refreshed 2026-11-28 (221 session rows -> 185 episodes, through
2026-11-27). Newer exports added `episode_url`, `favorite` and `rating`
columns. `parseCsv` keys rows by header name, so extra or reordered
columns are harmless; `favorite`/`rating` are unused so far and could
feed stats.

### Goodreads switched from the CSV export to a full reread-history scrape (2026-09)

`data/goodreads_library_export.csv` (Goodreads' own export) only ever
carries one `Date Read` per book, so a book reread 3 times looked like a
single read. `zenobase` (the data repo) now has
`scripts/scrape_goodreads_reads.py`, a manual/local-only Playwright tool
that scrapes the actual "read" shelf page (which server-renders the full
per-read date list) into `data/goodreads_reads_full.json` - one row per
book with a `read_events` array. `loadBooks()` in `js/data-service.js` was
updated to read that file and flatten it: **one dashboard entry per read
event**, not per book, so a 3-times-reread book now produces 3 rows. See
`zenobase`'s own `CLAUDE.md` for how/when that scrape gets refreshed - it's
not tied to the nightly cron, so this file's freshness lags behind
`trakt`/`lastfm`.

`js/csv.js` (the RFC4180 CSV parser used for that export) briefly became
dead code at this point - its `<script>` tag was removed from `index.html`
- but was reintroduced (rewritten from scratch; the original was deleted)
when podcasts were added, since that source is also a raw CSV export. See
"Podcasts" below.

## Metadata sources (both CORS-verified, not assumed)

- **TMDB** (`js/tmdb.js`) - movies/TV search on the add page, and posters
  on the dashboard (`js/artwork.js`); needs a free API key the user
  supplies. Their key-request form asks for address/phone as part of the
  standard "Developer" (free) plan application - that's normal, not a
  commercial upsell.
- **Open Library** (`js/openlibrary.js`) - book search on the add page, and
  covers on the dashboard (`js/artwork.js`, search by title + author); no
  key needed at all. Note this means browsing the Books history sends book
  titles/authors to Open Library.

## Outbound title links (added 2026-11-29)

History rows, "Watching lately" and the Overview feed link their titles
out (`externalLinks` + `rowText()` in `js/dashboard.js`, via
`listRow({ link, secondaryLink })`). Only the text is the link, not the
row, so the delete button stays a separate tap target.
- Movies, shows and episodes go to IMDb by `ids.imdb`. Every Trakt and
  manual entry has one, except 33 old Trakt episodes, which fall back to
  TMDB's episode page.
- Goodreads books go to `goodreads.com/book/show/{book_id}`.
  `loadBooks()` keeps the scrape's `book_id` as `goodreadsId` for this.
- Manual books come from Open Library and have no Goodreads id, so they
  link to a Goodreads search on title + author.
- Music and podcasts have no links.

## Gotchas hit while building this (don't repeat them)

- **Shared script dependencies must be included on every page that uses
  them.** `settings.js` is loaded by both `index.html` and `add.html`
  because both show the Settings panel, and it calls `getTmdbKey()`/
  `setTmdbKey()` from `tmdb.js`. Forgetting to include `tmdb.js` in
  `index.html` caused an uncaught `ReferenceError` inside the same
  `DOMContentLoaded` handler that calls `loadAndRenderDashboard()` - which
  silently killed data loading with no visible error tied to the real
  cause ("dashboard is empty" turned out to be a missing `<script>` tag,
  not a data/auth problem). If you add a new shared dependency, check both
  HTML files' script lists. Current order (globals, no modules - later
  files use earlier ones):
  - `index.html`: config, icons, github-api, manual-entries, tmdb, csv,
    data-service, settings, stats, charts, artwork, router, dashboard,
    sections, overview.
  - `add.html`: config, icons, github-api, manual-entries, data-service,
    tmdb, openlibrary, settings, entry.
- **A PAT scoped to the wrong repo returns a plain 404, not 403.** GitHub
  does this deliberately (so a token can't be used to probe for private
  repos it doesn't have access to). If the dashboard loads but everything
  shows 0, check the PAT's repository access is actually `zenobase` (the
  data repo), not `zenobase-app` (this repo) - that exact mix-up happened
  once already.
- **GitHub Pages caches for 10 minutes** (`Cache-Control: max-age=600`).
  After pushing a fix, a hard refresh (Ctrl+Shift+R) may be needed to see
  it live - don't assume a fix "isn't working" without ruling this out
  first. Hit this concretely once: after the Goodreads scrape switch
  (below), the live site threw `JSON.parse: unexpected character at line
  1 column 1` and showed a stale book count - not a real bug, just Pages
  serving the old `data-service.js` for longer than expected (needed more
  than one hard refresh). To confirm it's *this* and not a real bug,
  fetch the same file from `raw.githubusercontent.com/<owner>/<repo>/main/...`
  (always current) and compare against `https://<user>.github.io/<repo>/...`
  (what's actually being served) - if they differ, it's cache, not code.
- **Dashboard lists need real pagination, not a hard slice.** The tabs
  used to silently truncate to their first 100-150 items with nothing
  indicating more existed. Every history list now goes through the shared
  `renderPaginatedList()` in `js/dashboard.js` (search box, page size
  10-100, Prev/Next) - reuse it for any new list rather than writing
  another one-off slice.
- **Never use `toISOString().slice(0, 10)` for a user-facing date.** That
  gives the *UTC* date, which between local midnight and the UTC offset
  (00:00-01:59 in Croatia) is still yesterday. The add form's default date
  did exactly this while taking the time from local hours/minutes, so
  every entry logged just after midnight was saved 24h early. This went
  unnoticed for 2.5 months and was only caught by cross-checking against
  Trakt. Use `localDateStr(d)` from `js/data-service.js`, loaded on both
  pages. It's used for the add form default, the Continue watching tooltip
  and the dashboard's `fmtDate()`. The same trap exists in reverse for
  parsing: `new Date("YYYY-MM-DD")` is UTC midnight, so book dates go
  through `parseLocalDate()` in `data-service.js` instead.
- Settings saving a *working* token must trigger a dashboard reload
  (`document.dispatchEvent(new CustomEvent("zenobase:settings-saved"))`) -
  the initial page load fires before the user has had a chance to enter a
  token, so nothing re-fetches automatically otherwise.

## Local dev notes (this machine specifically)

- No `node` on PATH; a working install exists at
  `C:\dev\tools\node-v20.11.1-win-x64\node.exe` - useful for
  `node --check file.js` syntax validation and quick logic smoke tests
  against real data before pushing.
- This network sits behind a TLS-inspecting corporate proxy
  (ReversingLabs). Tools that don't read the Windows certificate store
  (git's http backend, npm/node, Playwright's own downloader) will fail
  with cert errors unless pointed at an exported CA bundle. Same root
  cause as some of the Firefox/Trakt debugging done in the `zenobase`
  session - not specific to this repo, just this machine. For git,
  `git -c http.sslBackend=schannel fetch/pull` uses the Windows
  certificate store and works. `gh` isn't on PATH in the bash shell.
- The user pushes both repos themselves: commit locally, don't push.
- Python's `urllib`/`requests` also fail on the proxy's certificate
  (`Basic Constraints of CA cert not marked critical`). To check an
  external API from this machine, `fetch()` it from a Playwright Chromium
  page instead (Chromium trusts the Windows store).
- Python launched with `-I` ignores `PYTHONIOENCODING`, so printing "Č" or
  Croatian titles then crashes on cp1252 - use `-X utf8` instead.

## Naming

The app was renamed to **"Č"** on 2026-11-28, but only where it's visible:
the sidebar brand in `index.html`, the `<title>`s, and `document.title` in
`js/router.js` ("TV · Č"). Everything internal keeps "zenobase" **on
purpose**:
- the localStorage keys (`zenobase_gh_pat`, `zenobase_tmdb_key`,
  `zenobase_period_<view>`, `zenobase_art_v1`) - renaming them would log
  the user out of the token/TMDB key on every device
- the `zenobase:settings-saved` event
- the repo names (`zenobase` data repo, `zenobase-app`), which are real.

## Config

`js/config.js` hardcodes the data repo as `ncaklovic/zenobase` on branch
`main`. Update there if either ever changes.

## Dashboard redesign (2026-11-28) - done, pushed

All five phases shipped the same day (commits `e9cabd0`..`eac745c`, then
`c099e64` for the rename). The one open item is runtimes - see phase 5.

Constraints that held and should keep holding:
- Static GitHub Pages site, no build step, vanilla JS, no chart library.
- Data is read and written at runtime via the GitHub API.
- The `entry.js` / `manual-entries.js` write logic (sha check + retry)
  was left untouched.
- Works on a phone (no sideways scroll) and in dark mode.

Structure:
- One page with hash routes: `#/overview` (default, "Home"), `#/tv`,
  `#/movies`, `#/books`, `#/music`, `#/podcasts`.
- Phone: bottom nav bar of **icons** (user's call: icons wherever text
  labels don't fit; labels hide below 380px), plus a floating "+" button
  that opens the add page preset to the current section (hidden on
  Music/Podcasts, which have no form).
- Desktop: sidebar with an "Add entry" button.
- Each media section = period selector, then stat tiles, charts and the
  history list, all scoped to the selected period.

User decisions:
- Charts are hand-rolled SVG, no chart library.
- Posters/covers: yes. Runtimes: cache location still undecided.
- The add page stays a separate page (`add.html`), restyled.
- Local preview is display-only: writes are blocked on localhost.

What each section shows:
- TV: episodes, shows, longest streak, busiest day; episodes per
  month/year, top shows, weekday x hour heatmap.
- Movies: watches, distinct movies, rewatches, per-month average; per
  month/year, release decades, most watched, time of day.
- Books: reads, distinct books, rereads, median days to finish; per
  month/year, top authors, time-to-finish histogram.
- Music: scrobbles, artists, new artists (or distinct tracks for all
  time), per day; per month/year, top artists/albums/tracks, time of day.
- Podcasts: hours, episodes, % finished, distinct podcasts; hours per
  month/year, top podcasts by hours, weekday x hour heatmap.
- Overview: see phase 3.

Data gotcha for author stats: Goodreads authors are "Last, First" ("Asimov,
Isaac") but manual entries come from Open Library as "First Last" -
normalize before grouping by author.

Data gotcha for time-based stats: every Trakt movie before mid-2017 is
stamped exactly midnight UTC. Two different cases hide in that:
- **95 movies dated 2017-07-11T00:00:00Z** are the bulk backlog import:
  no real date at all.
- The 1999-2014 dates are spread over ordinary days: real days, no time.

`markWatchedDateQuality()` in `data-service.js` encodes this as
`item.dateQuality`:
- `"unknown"`: a timestamp shared by >= 20 items. Counted in all-time
  totals only; the history list shows "Date unknown" + "imported".
- `"dateOnly"`: exactly midnight UTC. OK for day/month/year stats, left
  out of hour-of-day charts.
- `"full"`: everything else.

Books are `"dateOnly"`; music and podcasts are `"full"`. `js/stats.js`
honors the field everywhere (`hasCalendarDate` / `hasTimeOfDay`).

Phases (each tested, then committed on its own):
1. Foundation: layout, nav, router, visual restyle, existing lists moved
   into sections. No functionality lost. **Done.** The pieces:
   - `js/router.js` handles hash routes and sets `body[data-view]`, which
     picks the per-media accent `--media` from the `--c-<view>` tokens in
     `css/style.css`.
   - `js/icons.js` is an inline SVG set (`data-icon="name"` + `fillIcons()`,
     or `icon(name)`), loaded on both pages.
   - `dashboard.js` has `renderTiles()`, `card()` and `listRow()` as
     building blocks.
   - `fmtDate()` stays ISO, because search and `bookMatchPredicate` depend
     on it. Display dates use `fmtDateDisplay()` ("28 Nov 2026").
   - `add.html#tv|movie|book` preselects a tab; the + button and the
     sidebar "Add entry" link point there.
   - The "manual" badge was dropped: almost every row since 2026-09 is
     manual, so it carried no information. Delete buttons still mark
     manual rows on the live site.
2. Per-section stats + SVG charts (TV/Movies first), with the period
   selector. **Done.**
   - `js/stats.js` holds pure functions (periods, time buckets, rankings,
     weekday x hour, streaks, histogram). It runs under node too, which
     is how it was smoke-tested against the real data.
   - `js/charts.js` has the SVG column chart, the weekday x hour heatmap
     and HTML ranked bars. It provides one shared tooltip (hover, touch
     and keyboard focus) and `chartCard()`, which gives every chart a
     Table toggle. Charts re-render on width change via ResizeObserver,
     which also covers a hidden section becoming visible.
   - `js/sections.js` has one `render<X>Section()` per media type. A
     period selector (default: last 12 months, remembered per section
     in localStorage) scopes the tiles, charts *and* history list.
   - The loaders gained `parseLocalDate()` (book dates are local days,
     not UTC midnight), `normalizeAuthor()` (keeps `authorRaw` for
     delete matching) and per-read `startedAt` from Goodreads
     `started_events`, which feeds the days-to-finish stats.
   - The per-media accent colors pass contrast against the surfaces in
     both themes but FAIL colorblind separation from each other
     (dataviz validator). Never put two media types in one chart as
     color-only series; use icons or labels as well (relevant for the
     Overview).
   - The podcast export's `favorite`/`rating` columns are all false/0 so
     far, so nothing uses them.
3. Overview page. **Done.**
   - `js/overview.js` builds the home page (`#/overview`, now the default
     route and the first nav item).
   - Year-to-date tiles per media type, each with % vs the same point
     last year, linking to their section.
   - A GitHub-style activity calendar (`calendarHeatmap()` in
     `charts.js`), shaded by *how many kinds* of media were used that
     day, so scrobble counts don't drown out everything else. It's one
     hue, since media types never get color-only series. As many recent
     weeks are shown as fit: ~22 on a phone, 53 on desktop.
   - "Watching lately": shows with episodes in the last 30 days.
   - A recent-activity feed. Rows carry the media icon; music collapses
     to one row per day.
4. Restyled add page; the + button presets the media type; return to the
   section after saving. **Done.**
   - A successful save shows "✓ Saved: X · View in <Section>". It
     deliberately doesn't auto-redirect, since logging several episodes
     in a row is common.
   - The back arrow follows the active form to its dashboard section.
   - Search results show the title plus a muted year/author.
   - The write logic is untouched. Tested end to end by serving the app
     as a fake non-localhost host (so saving is enabled) with every
     GitHub/TMDB/Open Library call mocked and the PUT captured.
5. Posters/covers/runtimes from TMDB/Open Library, with a cache.
   **Posters/covers done; runtimes not.**
   - `js/artwork.js`: `listRow({ art })` adds a fixed 38x56 slot showing
     the media icon until the image arrives.
   - Lookups are lazy: an IntersectionObserver fires only for rows near
     the viewport, at most 4 in parallel, deduped per show/movie/book.
   - Results are cached per browser in localStorage
     (`zenobase_art_v1`), including "no art found", so nothing is looked
     up twice. 10 TV rows took 4 TMDB lookups; a reload took 0.
   - TV/movie posters: TMDB `/tv|movie/{id}` -> `poster_path`. Needs the
     TMDB key; without it the icon placeholder stays.
   - Book covers: Open Library `search.json?title&author&fields=cover_i`.
     The Goodreads "(Series, #3)" suffix is stripped first, because
     Goodreads rows carry no Open Library id, so it's a best match.
   - **Open decision: runtimes / "hours watched".** They need every
     movie and show looked up up front (~1,400 movies), which only makes
     sense with a shared cache file, e.g. in `zenobase/data`, written
     once by a script or by the app. The user hasn't decided where that
     cache should live, so it isn't built.

Local preview:
- Run `py -m http.server 8000` in this repo and open
  `http://localhost:8000`.
- Paste the token in Settings once. localStorage is per-origin, so
  localhost doesn't share the github.io token.
- It reads the real data repo, but `ghPutFile` refuses to write when the
  page is served from localhost/127.0.0.1/[::1] (`isLocalPreview()` in
  `github-api.js`). Delete buttons are hidden there and a "read-only"
  pill shows in the header, so local runs are display-only by design.

How the redesign was tested (the scripts lived in a session scratchpad
and are gone - recreate from this):
- **UI sweep (Playwright):** serve with `http.server` and inject the token
  via `add_init_script` into localStorage. Route
  `https://api.github.com/**` to the local `../zenobase/data` files: raw
  body when the Accept header contains "raw", otherwise
  `{content: base64, sha}`. Visit every `#/view` at 390px (dpr 2) and
  1280px, light and dark. Fail on console errors, page errors, or
  `scrollWidth > innerWidth`. Also exercise search, paging, the period
  selector, a chart tooltip and the Table toggle.
- **Save flow:** serve the app under a fake host
  (`http://zenobase.test/**` routed to the repo files) so it isn't "local
  preview" and saving is enabled. Mock TMDB / Open Library, and capture
  the GitHub `PUT` instead of letting it out. Check the captured entry
  shape.
- **Artwork:** mock `/3/movie|tv/{id}` and `search.json`, serve SVG
  placeholders for `image.tmdb.org` / `covers.openlibrary.org`. Count the
  lookups (lazy and deduped), then reload and expect 0 new lookups
  (cache).
- **Stats:** `eval` `csv.js` + `data-service.js` + `stats.js` in node with
  `ghGetRawText` stubbed to read the local files. `stats.js` exports via
  `module.exports` when `module` exists. Run with `TZ=Europe/Zagreb`.
