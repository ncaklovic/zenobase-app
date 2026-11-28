// Renders the dashboard sections (TV, Movies, Books, Music, Podcasts) from
// the normalized data loaded by data-service.js. Section switching lives
// in router.js.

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

// One history row: bold primary line, muted secondary line, date + badges
// on the right. Long text is truncated with an ellipsis; `tooltip` holds
// the full text.
function listRow({ primary, secondary, date, dateTitle, badges = [], tooltip }) {
  const li = el("li", "item-row");
  const main = el("div", "item-main");
  main.appendChild(el("div", "item-primary", primary));
  if (secondary) main.appendChild(el("div", "item-secondary", secondary));
  li.appendChild(main);
  const meta = el("div", "item-meta");
  const dateEl = el("span", "item-date", fmtDateDisplay(date));
  if (dateTitle) dateEl.title = dateTitle;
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
    raw.author === book.author &&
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

const thisYear = () => new Date().getFullYear();
const inYear = (d, y) => d && !isNaN(d) && d.getFullYear() === y;

// ---------- Sections ----------

function renderTv(container, watched) {
  const episodes = watched.filter((w) => w.type === "episode");
  const shows = new Set(episodes.map((e) => e.showTitle));
  const y = thisYear();
  renderTiles(container, [
    { label: "Episodes", value: fmtNum(episodes.length) },
    { label: "Shows", value: fmtNum(shows.size) },
    { label: `In ${y}`, value: fmtNum(episodes.filter((e) => inYear(e.watchedAt, y)).length) },
  ]);
  renderPaginatedList(card(container, "History"), episodes, (e) => {
    const code =
      e.season != null && e.number != null
        ? `S${String(e.season).padStart(2, "0")}E${String(e.number).padStart(2, "0")}`
        : "";
    const li = listRow({
      primary: e.showTitle,
      secondary: [code, e.title].filter(Boolean).join(" · "),
      date: e.watchedAt,
      dateTitle: DISPLAY_TIME.format(e.watchedAt),
    });
    if (e.source === "manual") {
      addDeleteButton(li, {
        path: CONFIG.paths.manualWatched,
        predicate: watchedMatchPredicate(e),
        label: `${e.showTitle} ${code} - ${e.title}`,
      });
    }
    return li;
  }, (e) => `${e.showTitle} ${e.title} ${fmtDate(e.watchedAt)}`);
}

function renderMovies(container, watched) {
  const movies = watched.filter((w) => w.type === "movie");
  const unique = new Set(movies.map((m) => m.ids?.tmdb || m.ids?.trakt || `${m.title}|${m.year}`));
  const y = thisYear();
  renderTiles(container, [
    { label: "Watches", value: fmtNum(movies.length) },
    { label: "Movies", value: fmtNum(unique.size) },
    { label: `In ${y}`, value: fmtNum(movies.filter((m) => inYear(m.watchedAt, y)).length) },
  ]);
  renderPaginatedList(card(container, "History"), movies, (m) => {
    const label = `${m.title}${m.year ? ` (${m.year})` : ""}`;
    const li = listRow({
      primary: m.title,
      secondary: m.year ? String(m.year) : "",
      date: m.watchedAt,
      dateTitle: DISPLAY_TIME.format(m.watchedAt),
    });
    if (m.source === "manual") {
      addDeleteButton(li, {
        path: CONFIG.paths.manualWatched,
        predicate: watchedMatchPredicate(m),
        label,
      });
    }
    return li;
  }, (m) => `${m.title} ${m.year || ""} ${fmtDate(m.watchedAt)}`);
}

function renderBooks(container, books) {
  const unique = new Set(books.map((b) => `${b.title}|${b.author}`));
  const y = thisYear();
  renderTiles(container, [
    { label: "Reads", value: fmtNum(books.length) },
    { label: "Books", value: fmtNum(unique.size) },
    { label: `In ${y}`, value: fmtNum(books.filter((b) => inYear(b.dateRead, y)).length) },
  ]);
  renderPaginatedList(card(container, "History"), books, (b) => {
    const badges = [];
    if (b.rating) badges.push({ text: `★ ${b.rating}`, kind: "badge-rating" });
    const li = listRow({ primary: b.title, secondary: b.author, date: b.dateRead, badges });
    if (b.source === "manual") {
      addDeleteButton(li, {
        path: CONFIG.paths.manualBooks,
        predicate: bookMatchPredicate(b),
        label: `${b.title} - ${b.author}`,
      });
    }
    return li;
  }, (b) => `${b.title} ${b.author} ${fmtDate(b.dateRead)}`);
}

function renderMusic(container, scrobbles) {
  const artists = new Set(scrobbles.map((s) => s.artist));
  const y = thisYear();
  renderTiles(container, [
    { label: "Scrobbles", value: fmtNum(scrobbles.length) },
    { label: "Artists", value: fmtNum(artists.size) },
    { label: `In ${y}`, value: fmtNum(scrobbles.filter((s) => inYear(s.watchedAt, y)).length) },
  ]);
  renderPaginatedList(card(container, "History"), scrobbles, (s) =>
    listRow({
      primary: s.name,
      secondary: [s.artist, s.album].filter(Boolean).join(" · "),
      date: s.watchedAt,
      dateTitle: DISPLAY_TIME.format(s.watchedAt),
    }),
  (s) => `${s.artist} ${s.name} ${s.album || ""} ${fmtDate(s.watchedAt)}`);
}

function renderPodcasts(container, podcasts) {
  const totalSeconds = podcasts.reduce((sum, p) => sum + p.durationSeconds, 0);
  const y = thisYear();
  renderTiles(container, [
    { label: "Episodes", value: fmtNum(podcasts.length) },
    { label: "Hours", value: fmtNum(Math.round(totalSeconds / 3600)) },
    { label: `In ${y}`, value: fmtNum(podcasts.filter((p) => inYear(p.listenedAt, y)).length) },
  ]);
  renderPaginatedList(card(container, "History"), podcasts, (p) => {
    const badges = [{ text: formatDuration(p.durationSeconds) }];
    if (!p.fullyListened) badges.push({ text: "partial", kind: "badge-muted" });
    return listRow({
      primary: p.episodeName,
      secondary: p.podcastName,
      date: p.listenedAt,
      dateTitle: DISPLAY_TIME.format(p.listenedAt),
      badges,
    });
  }, (p) => `${p.podcastName} ${p.episodeName} ${fmtDate(p.listenedAt)}`);
}

// ---------- Page wiring ----------

const SECTION_IDS = ["view-tv", "view-movies", "view-books", "view-music", "view-podcasts"];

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

    renderTv(document.getElementById("view-tv"), watched);
    renderMovies(document.getElementById("view-movies"), watched);
    renderBooks(document.getElementById("view-books"), books);
    renderMusic(document.getElementById("view-music"), music);
    renderPodcasts(document.getElementById("view-podcasts"), podcasts);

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
