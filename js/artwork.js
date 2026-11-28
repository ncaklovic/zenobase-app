// Posters (TMDB) and book covers (Open Library) for list rows, loaded
// lazily - only when a row scrolls into view - and cached per browser in
// localStorage, including "nothing found", so each title is looked up at
// most once per device. The cache is a convenience: if storage is
// unavailable the art is simply fetched again (or not shown).
//
// Not done here on purpose: runtimes ("hours watched") would need every
// movie looked up up front; that wants a shared cache file in the data repo
// (undecided - see CLAUDE.md), not per-browser lazy loading.

const ART_CACHE_KEY = "zenobase_art_v1";
const TMDB_POSTER = "https://image.tmdb.org/t/p/w154";
const OL_COVER = (id) => `https://covers.openlibrary.org/b/id/${id}-M.jpg`;

let artCache = null;
function artCacheMap() {
  if (!artCache) {
    try {
      artCache = JSON.parse(localStorage.getItem(ART_CACHE_KEY) || "{}");
    } catch {
      artCache = {};
    }
  }
  return artCache;
}
let artSaveTimer = null;
function saveArtCacheSoon() {
  clearTimeout(artSaveTimer);
  artSaveTimer = setTimeout(() => {
    try {
      localStorage.setItem(ART_CACHE_KEY, JSON.stringify(artCacheMap()));
    } catch {
      // quota/unavailable - keep the in-memory copy only
    }
  }, 500);
}

// Max parallel lookups, so a fast scroll doesn't fire dozens at once.
const ART_CONCURRENCY = 4;
let artActive = 0;
const artQueue = [];
const artInflight = new Map();
function runArtQueue() {
  while (artActive < ART_CONCURRENCY && artQueue.length) {
    const job = artQueue.shift();
    artActive++;
    job().finally(() => {
      artActive--;
      runArtQueue();
    });
  }
}

// Resolves to an image URL or null. `lookup()` returns the URL or null;
// network errors aren't cached (so they're retried next time).
function resolveArt(key, lookup) {
  const cache = artCacheMap();
  if (key in cache) return Promise.resolve(cache[key] || null);
  if (artInflight.has(key)) return artInflight.get(key);
  const p = new Promise((resolve) => {
    artQueue.push(async () => {
      try {
        const url = await lookup();
        cache[key] = url || "";
        saveArtCacheSoon();
        resolve(url || null);
      } catch {
        resolve(null);
      } finally {
        artInflight.delete(key);
      }
    });
    runArtQueue();
  });
  artInflight.set(key, p);
  return p;
}

async function tmdbPosterLookup(kind, id) {
  const res = await fetch(`${TMDB_BASE}/${kind}/${id}?api_key=${getTmdbKey()}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  const d = await res.json();
  return d.poster_path ? TMDB_POSTER + d.poster_path : null;
}

async function bookCoverLookup(title, author) {
  const q = new URLSearchParams({ title: title.replace(/\s*\(.*?#\d+\)\s*$/, ""), author, limit: "1", fields: "cover_i" });
  const res = await fetch(`https://openlibrary.org/search.json?${q}`);
  if (!res.ok) throw new Error(`Open Library ${res.status}`);
  const d = await res.json();
  const id = d.docs && d.docs[0] && d.docs[0].cover_i;
  return id ? OL_COVER(id) : null;
}

// Art specs for listRow({ art }): { key, lookup, icon }.
function tvArt(showIds) {
  const id = showIds && showIds.tmdb;
  return id && getTmdbKey() ? { key: `tv:${id}`, lookup: () => tmdbPosterLookup("tv", id), icon: "tv" } : { icon: "tv" };
}
function movieArt(ids) {
  const id = ids && ids.tmdb;
  return id && getTmdbKey() ? { key: `movie:${id}`, lookup: () => tmdbPosterLookup("movie", id), icon: "movies" } : { icon: "movies" };
}
function bookArt(book) {
  if (!book.title) return { icon: "books" };
  return { key: `book:${book.title.toLowerCase()}|${book.author.toLowerCase()}`, lookup: () => bookCoverLookup(book.title, book.author), icon: "books" };
}

// A fixed-size art slot (icon placeholder) that fills in when visible.
const artObserver =
  typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          artObserver.unobserve(e.target);
          const load = e.target._artLoad;
          if (load) load();
        }
      }, { rootMargin: "200px" })
    : null;

function artSlot(spec) {
  const slot = document.createElement("div");
  slot.className = "item-art";
  slot.appendChild(icon(spec.icon));
  if (!spec.key) return slot;
  slot._artLoad = () =>
    resolveArt(spec.key, spec.lookup).then((url) => {
      if (!url) return;
      const img = new Image();
      img.alt = "";
      img.decoding = "async";
      img.onload = () => slot.replaceChildren(img);
      img.src = url;
    });
  if (artObserver) artObserver.observe(slot);
  else slot._artLoad();
  return slot;
}
