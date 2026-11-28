# zenobase-app

A static personal media dashboard for TV, movies, books, music and podcasts:
an overview page, per-media statistics and charts (period selectable), full
searchable history with posters/covers, and entry forms for TV episodes,
movies and books. Works on phones (bottom icon bar) and desktop (sidebar),
light and dark mode. Plain HTML/CSS/JS, no build step, no chart library.

This repo is public and contains **no personal data** — it's app code only.
All actual history lives in the private `zenobase` repo and is read/written
at runtime through the GitHub API, authenticated with a token that stays in
your own browser's `localStorage`.

## Setup

1. **GitHub token**: create a [fine-grained personal access token](https://github.com/settings/personal-access-tokens/new)
   scoped to **only the `zenobase` repo** (not this one), with **Contents: Read and write** permission.
   Paste it into Settings on first load.
2. **TMDB API key**: register a free key at [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api),
   paste it into Settings. Used for movie/TV search and for posters - books use Open Library
   (search and covers), which needs no key. Posters/covers are fetched lazily and cached in
   the browser.
3. **GitHub Pages**: in this repo's Settings → Pages, set Source to "Deploy from a branch", branch `main`, folder `/ (root)`.

## Data model

- `data/trakt_full.json`, `data/lastfm_full.json`, `data/goodreads_reads_full.json`,
  `data/podcasts_full.csv` - owned by the `zenobase` repo (sync pipeline, scraper or
  manual export), read-only from this app.
- `data/manual_watched.json`, `data/manual_books.json` - owned by this app,
  created automatically on first entry saved. Same schema Trakt uses for
  `manual_watched.json` (`type: "movie" | "episode"`) so the dashboard can
  merge both sources transparently.

## Local preview

Run `py -m http.server 8000` in this folder and open `http://localhost:8000`.
Paste the token in Settings (browser storage is per address, so it isn't
shared with the published site). The local copy reads real data but is
**read-only**: saving and deleting are disabled when served from localhost.

## Why a separate repo

GitHub Pages can't be published from a private repository on the free plan,
and even on a paid plan the published site itself is still publicly
reachable by URL - only the source stays private. Since `zenobase` holds
real personal history, it stays private; this repo holds only app code, so
making it public (required for free Pages) exposes nothing.
