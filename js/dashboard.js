// Dashboard building blocks (formatting, tiles, cards, history rows, the
// paginated list, manual-entry delete) and page wiring. The per-section
// renderers live in sections.js, charts in charts.js, stats in stats.js,
// section switching in router.js.

// ISO "YYYY-MM-DD" (local). Used for search text and for matching
// manual book rows (bookMatchPredicate) - keep it ISO, not display-styled.
function fmtDate(d) {
  if (!d || isNaN(d)) return "";
  return localDateStr(d);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DISPLAY_TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

// "28 Nov 2026" - what the user sees.
function fmtDateDisplay(d) {
  if (!d || isNaN(d)) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

const NUMBER_FMT = new Intl.NumberFormat("en-US");
const fmtNum = (n) => NUMBER_FMT.format(n);

function formatDuration(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// ---------- Building blocks ----------

// Row of headline numbers: [{ label, value, sub? }].
function renderTiles(container, tiles) {
  const grid = el("div", "tiles");
  for (const t of tiles) {
    const tile = el("div", "tile");
    tile.appendChild(el("div", "tile-value", t.value));
    tile.appendChild(el("div", "tile-label", t.label));
    if (t.sub) tile.appendChild(el("div", "tile-sub", t.sub));
    grid.appendChild(tile);
  }
  container.appendChild(grid);
}

// A titled card; returns the body element to render into.
function card(container, title) {
  const c = el("section", "card");
  if (title) c.appendChild(el("h2", "card-title", title));
  container.appendChild(c);
  return c;
}

// Outbound title links: IMDb for movies/shows/episodes, Goodreads for
// books. Each returns { href, site } or null. Every Trakt and manual item
// carries IMDb ids already; a few old Trakt episodes don't, so those fall
// back to TMDB's episode page. Manual books have no Goodreads id (they come
// from Open Library), so they get a Goodreads search instead.
const externalLinks = {
  imdb: (id) => (id ? { href: `https://www.imdb.com/title/${encodeURIComponent(id)}/`, site: "IMDb" } : null),
  tmdb: (path) => ({ href: `https://www.themoviedb.org/${path}`, site: "TMDB" }),
  movie(m) {
    return externalLinks.imdb(m.ids?.imdb) || (m.ids?.tmdb ? externalLinks.tmdb(`movie/${m.ids.tmdb}`) : null);
  },
  show(e) {
    return externalLinks.imdb(e.showIds?.imdb) || (e.showIds?.tmdb ? externalLinks.tmdb(`tv/${e.showIds.tmdb}`) : null);
  },
  episode(e) {
    const imdb = externalLinks.imdb(e.ids?.imdb);
    if (imdb) return imdb;
    if (e.showIds?.tmdb && e.season != null && e.number != null) {
      return externalLinks.tmdb(`tv/${e.showIds.tmdb}/season/${e.season}/episode/${e.number}`);
    }
    return null;
  },
  book(b) {
    if (b.goodreadsId) return { href: `https://www.goodreads.com/book/show/${encodeURIComponent(b.goodreadsId)}`, site: "Goodreads" };
    const q = [b.title, b.author].filter(Boolean).join(" ");
    return q ? { href: `https://www.goodreads.com/search?q=${encodeURIComponent(q)}`, site: "Goodreads" } : null;
  },
};

// Text element for a row line, as an outbound link when `link` is given.
// Only the text is a link (not the whole row), so the delete button and
// the rest of the row stay separate tap targets.
function rowText(className, text, link) {
  const wrap = el("div", className);
  if (!link) {
    wrap.textContent = text;
    return wrap;
  }
  const a = el("a", "item-link", text);
  a.href = link.href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.title = `${text} on ${link.site}`;
  wrap.appendChild(a);
  return wrap;
}

// One history row: bold primary line, muted secondary line, date + badges
// on the right. Long text is truncated with an ellipsis; `tooltip` holds
// the full text. `link` / `secondaryLink` ({ href, site }, see
// externalLinks) turn the primary / secondary text into outbound links.
// dateQuality (see data-service.js): "unknown" dates (bulk-import
// placeholders) show as "Date unknown" + an "imported" badge; the time of
// day is offered as a tooltip only when it's real ("full").
// `art` (artwork.js: tvArt/movieArt/bookArt) adds a lazy poster/cover slot.
function listRow({ primary, secondary, date, dateQuality = "full", badges = [], tooltip, art, link, secondaryLink }) {
  const li = el("li", "item-row");
  if (art) li.appendChild(artSlot(art));
  const main = el("div", "item-main");
  main.appendChild(rowText("item-primary", primary, link));
  if (secondary) main.appendChild(rowText("item-secondary", secondary, secondaryLink));
  li.appendChild(main);
  const meta = el("div", "item-meta");
  const unknown = dateQuality === "unknown";
  const dateEl = el("span", "item-date", unknown ? "Date unknown" : fmtDateDisplay(date));
  if (unknown) {
    badges = [...badges, { text: "imported", kind: "badge-muted" }];
    dateEl.title = `Bulk-imported into Trakt on ${fmtDateDisplay(date)}; the real watch date isn't known`;
  } else if (dateQuality === "full" && date && !isNaN(date)) {
    dateEl.title = `${fmtDateDisplay(date)}, ${DISPLAY_TIME.format(date)}`;
  }
  meta.appendChild(dateEl);
  if (badges.length) {
    const b = el("span", "item-badges");
    for (const badge of badges) b.appendChild(el("span", `badge ${badge.kind || ""}`.trim(), badge.text));
    meta.appendChild(b);
  }
  li.appendChild(meta);
  li.title = tooltip || [primary, secondary].filter(Boolean).join(" - ");
  return li;
}

const PAGE_SIZE = 10;
const PAGE_SIZE_OPTIONS = [10, 15, 25, 50, 100];

// Renders `items` as a searchable <ul class="item-list"> with Prev/Next
// paging. `renderItem` builds one <li> per item; `searchText(item)` returns
// the string a query is matched against (case-insensitive, every
// whitespace-separated term must appear).
function renderPaginatedList(container, items, renderItem, searchText) {
  let page = 0;
  let pageSize = PAGE_SIZE;
  let filtered = items;

  const controls = el("div", "list-controls");
  const searchWrap = el("label", "search-field");
  searchWrap.appendChild(icon("search"));
  const search = el("input", "list-search");
  search.type = "search";
  search.placeholder = "Search...";
  search.setAttribute("aria-label", "Search this list");
  searchWrap.appendChild(search);
  const sizeSelect = el("select", "page-size");
  sizeSelect.title = "Rows per page";
  sizeSelect.setAttribute("aria-label", "Rows per page");
  for (const n of PAGE_SIZE_OPTIONS) {
    const opt = el("option", "", `${n} / page`);
    opt.value = n;
    opt.selected = n === pageSize;
    sizeSelect.appendChild(opt);
  }
  controls.appendChild(searchWrap);
  controls.appendChild(sizeSelect);

  const list = el("ul", "item-list");
  const pager = el("div", "pager");
  container.appendChild(controls);
  container.appendChild(list);
  container.appendChild(pager);

  const haystack = items.map((i) => searchText(i).toLowerCase());

  search.addEventListener("input", () => {
    const terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    filtered = terms.length
      ? items.filter((_, idx) => terms.every((t) => haystack[idx].includes(t)))
      : items;
    page = 0;
    render();
  });
  sizeSelect.addEventListener("change", () => {
    pageSize = Number(sizeSelect.value);
    page = 0;
    render();
  });

  function pagerButton(iconName, label, disabled, onClick) {
    const b = el("button", "pager-btn btn-secondary");
    b.type = "button";
    b.appendChild(icon(iconName));
    b.setAttribute("aria-label", label);
    b.title = label;
    b.disabled = disabled;
    b.addEventListener("click", onClick);
    return b;
  }

  function render() {
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    list.innerHTML = "";
    const start = page * pageSize;
    for (const item of filtered.slice(start, start + pageSize)) {
      list.appendChild(renderItem(item));
    }

    pager.innerHTML = "";
    if (filtered.length === 0) {
      pager.appendChild(el("span", "pager-info", items.length ? "No matches" : "Nothing here yet"));
      return;
    }
    const info =
      filtered.length !== items.length
        ? `${fmtNum(filtered.length)} of ${fmtNum(items.length)} match`
        : `${fmtNum(items.length)} total`;
    pager.appendChild(el("span", "pager-info pager-count", info));
    if (totalPages <= 1) return;

    const nav = el("div", "pager-nav");
    nav.appendChild(pagerButton("chevronLeft", "Previous page", page === 0, () => { page--; render(); }));
    nav.appendChild(el("span", "pager-info", `${page + 1} / ${totalPages}`));
    nav.appendChild(pagerButton("chevronRight", "Next page", page >= totalPages - 1, () => { page++; render(); }));
    pager.appendChild(nav);
  }

  render();
}

// ---------- Deleting manual entries ----------

// Manual movie/episode entries always have an `id` (makeManualId(), set
// unconditionally by entry.js) - match on that alone.
function watchedMatchPredicate(item) {
  return (raw) => String(raw.id) === item.id;
}

// Manual book entries only got an `id` once entry.js started setting one
// (2026-09) - older rows in manual_books.json don't have it. Fall back to
// matching on the fields the dashboard actually shows; two entries with
// identical title/author/date/rating are indistinguishable duplicates
// anyway, so removing either one is the correct behavior for "delete this
// duplicate".
function bookMatchPredicate(book) {
  if (book.id) {
    return (raw) => String(raw.id) === book.id;
  }
  const dateStr = book.dateRead ? fmtDate(book.dateRead) : null;
  return (raw) =>
    !raw.id &&
    raw.title === book.title &&
    raw.author === (book.authorRaw ?? book.author) &&
    (raw.date_read || null) === dateStr &&
    (raw.rating ?? null) === (book.rating ?? null);
}

// Appends a "delete this manual entry" button to `li`. On confirm, removes
// the matching raw entry from `path` (via removeFromManualFile, in
// manual-entries.js) and reloads the whole dashboard - simplest way to
// keep every section's data consistent after a write. Not shown in local
// preview, which is read-only (see isLocalPreview in github-api.js).
function addDeleteButton(li, { path, predicate, label }) {
  if (isLocalPreview()) return;
  const btn = el("button", "icon-btn delete-btn");
  btn.type = "button";
  btn.appendChild(icon("trash"));
  btn.title = `Delete "${label}"`;
  btn.setAttribute("aria-label", `Delete "${label}"`);
  btn.addEventListener("click", async () => {
    if (!confirm(`Delete "${label}"? This can't be undone.`)) return;
    btn.disabled = true;
    try {
      const removed = await removeFromManualFile(path, predicate, `Delete manual entry: ${label}`);
      if (!removed) {
        alert("Couldn't find that entry - it may have already been deleted elsewhere.");
      }
      loadAndRenderDashboard();
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
      btn.disabled = false;
    }
  });
  li.appendChild(btn);
}

// ---------- Page wiring ----------

const SECTION_IDS = ["view-overview", "view-tv", "view-movies", "view-books", "view-music", "view-podcasts"];

async function loadAndRenderDashboard() {
  const statusEl = document.getElementById("dashboard-status");

  if (!hasGitHubToken()) {
    statusEl.textContent = "Add your GitHub token in Settings to load data.";
    return;
  }

  statusEl.textContent = "Loading...";
  document.body.classList.add("is-loading");

  for (const id of SECTION_IDS) {
    document.getElementById(id).innerHTML = "";
  }

  try {
    const [watched, books, music, podcasts] = await Promise.all([
      loadWatched(),
      loadBooks(),
      loadMusic(),
      loadPodcasts(),
    ]);

    const episodes = watched.filter((w) => w.type === "episode");
    const movies = watched.filter((w) => w.type === "movie");
    renderOverviewSection(document.getElementById("view-overview"), { episodes, movies, books, music, podcasts });
    renderTvSection(document.getElementById("view-tv"), episodes);
    renderMoviesSection(document.getElementById("view-movies"), movies);
    renderBooksSection(document.getElementById("view-books"), books);
    renderMusicSection(document.getElementById("view-music"), music);
    renderPodcastsSection(document.getElementById("view-podcasts"), podcasts);

    statusEl.textContent = "";
  } catch (e) {
    statusEl.textContent = `Failed to load data: ${e.message}`;
    console.error(e);
  } finally {
    document.body.classList.remove("is-loading");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  fillIcons();
  initRouter();
  if (isLocalPreview()) document.getElementById("local-badge").classList.remove("hidden");
  initSettingsPanel();
  loadAndRenderDashboard();
});

// Settings saving a working token after the initial (token-less) load
// should actually load the data, not leave the page looking empty.
document.addEventListener("zenobase:settings-saved", loadAndRenderDashboard);
