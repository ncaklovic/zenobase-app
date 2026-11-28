// One render function per dashboard section: a period selector, then stat
// tiles, charts and the history list - all scoped to the selected period so
// the numbers always agree. Stats come from stats.js, charts from charts.js,
// building blocks (tiles, rows, paginated list, delete) from dashboard.js.

const DEFAULT_PERIOD = "12m";
const DAY = 86400000;

// Per-viewer convenience only: remember each section's period choice.
function savedPeriod(view, options) {
  try {
    const v = localStorage.getItem(`zenobase_period_${view}`);
    if (options.some((o) => o.id === v)) return v;
  } catch {
    // storage unavailable (private mode etc.) - fall through to default
  }
  return DEFAULT_PERIOD;
}
function savePeriod(view, period) {
  try {
    localStorage.setItem(`zenobase_period_${view}`, period);
  } catch {
    // not persisted - fine
  }
}

// Renders the period row and calls build(body, period) now and on change.
function periodSection(container, view, options, build) {
  const bar = el("div", "period-bar");
  const label = el("label", "period-select");
  label.appendChild(el("span", "period-label", "Period"));
  const select = el("select");
  for (const o of options) {
    const opt = el("option", "", o.label);
    opt.value = o.id;
    select.appendChild(opt);
  }
  let period = savedPeriod(view, options);
  select.value = period;
  label.appendChild(select);
  bar.appendChild(label);
  container.appendChild(bar);
  const body = el("div", "view-body");
  container.appendChild(body);
  const render = () => {
    hideTooltip();
    body.textContent = "";
    build(body, period);
  };
  select.addEventListener("change", () => {
    period = select.value;
    savePeriod(view, period);
    render();
  });
  render();
}

// ---------- Small helpers ----------

const bucketTitle = (period, noun) => `${noun} per ${period === "all" ? "year" : "month"}`;

function bucketTable(buckets, format, valueName) {
  return { columns: [buckets.length && buckets[0].key.length === 4 ? "Year" : "Month", valueName], rows: buckets.map((b) => [b.longLabel, format(b.value)]) };
}

function rankTable(rows, format, nameCol, valueName) {
  return { columns: [nameCol, valueName], rows: rows.map((r) => [r.sub ? `${r.label} (${r.sub})` : r.label, format(r.value)]) };
}

function heatTable(matrix, format) {
  return {
    columns: ["Day", ...Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"))],
    rows: matrix.map((row, i) => [WEEKDAY_NAMES[i], ...row.map((v) => (v ? format(v) : ""))]),
  };
}

function hourBuckets(hours) {
  return hours.map((v, h) => {
    const hh = String(h).padStart(2, "0");
    return { key: hh, label: hh, longLabel: `${hh}:00–${hh}:59`, value: v };
  });
}

function chartGrid(body) {
  const g = el("div", "chart-grid");
  body.appendChild(g);
  return g;
}

const fmtHours = (h) => (h >= 100 ? fmtNum(Math.round(h)) : (Math.round(h * 10) / 10).toLocaleString("en-US"));
const plural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;

function rangeText(start, end) {
  return start.getTime() === end.getTime() ? fmtDateDisplay(start) : `${fmtDateDisplay(start)} – ${fmtDateDisplay(end)}`;
}

function historyCard(body, items, period, renderItem, searchText) {
  const c = card(body, period === "all" ? "History" : `History · ${periodLabel(period)}`);
  renderPaginatedList(c, items, renderItem, searchText);
}

// ---------- TV ----------

function renderTvSection(container, episodes) {
  const gd = (e) => e.watchedAt;
  periodSection(container, "tv", periodOptions(episodes, gd), (body, period) => {
    const items = filterPeriod(episodes, gd, period);
    const ds = dayStats(items, gd);
    renderTiles(body, [
      { label: "Episodes", value: fmtNum(items.length) },
      { label: "Shows", value: fmtNum(distinctCount(items, (e) => e.showTitle)) },
      { label: "Longest streak", value: ds.streak ? plural(ds.streak.length, "day", "days") : "–", sub: ds.streak ? rangeText(ds.streak.start, ds.streak.end) : "" },
      { label: "Busiest day", value: ds.busiest ? plural(ds.busiest.value, "episode", "episodes") : "–", sub: ds.busiest ? fmtDateDisplay(ds.busiest.date) : "" },
    ]);
    const grid = chartGrid(body);
    const buckets = timeBuckets(episodes, gd, period);
    chartCard(grid, {
      title: bucketTitle(period, "Episodes"), wide: true,
      draw: (b) => columnChart(b, buckets, { ariaLabel: bucketTitle(period, "Episodes") }),
      table: bucketTable(buckets, fmtNum, "Episodes"),
    });
    const top = topGroups(items, { keyFn: (e) => e.showIds?.tmdb || e.showTitle, labelFn: (e) => e.showTitle, getDate: gd });
    chartCard(grid, {
      title: "Top shows", subtitle: "Episodes watched",
      draw: (b) => rankList(b, top),
      table: rankTable(top, fmtNum, "Show", "Episodes"),
    });
    const matrix = weekdayHourMatrix(items, gd);
    chartCard(grid, {
      title: "When you watch", subtitle: "Episodes by weekday and hour, local time",
      draw: (b) => heatmap(b, matrix, { ariaLabel: "Episodes by weekday and hour" }),
      table: heatTable(matrix, fmtNum),
    });
    historyCard(body, items, period, (e) => {
      const code =
        e.season != null && e.number != null
          ? `S${String(e.season).padStart(2, "0")}E${String(e.number).padStart(2, "0")}`
          : "";
      const li = listRow({
        primary: e.showTitle,
        secondary: [code, e.title].filter(Boolean).join(" · "),
        date: e.watchedAt,
        dateQuality: e.dateQuality,
        art: tvArt(e.showIds),
        link: externalLinks.show(e),
        secondaryLink: externalLinks.episode(e),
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
  });
}

// ---------- Movies ----------

const movieKey = (m) => m.ids?.tmdb || m.ids?.trakt || `${m.title}|${m.year}`;

function renderMoviesSection(container, movies) {
  const gd = (m) => m.watchedAt;
  periodSection(container, "movies", periodOptions(movies, gd), (body, period) => {
    const items = filterPeriod(movies, gd, period);
    const distinct = distinctCount(items, movieKey);
    const undated = items.filter((m) => m.dateQuality === "unknown").length;
    const dated = items.length - undated;
    const months = periodMonths(movies, gd, period);
    renderTiles(body, [
      { label: "Watches", value: fmtNum(items.length), sub: undated ? `${fmtNum(undated)} without a date` : "" },
      { label: "Movies", value: fmtNum(distinct) },
      { label: "Rewatches", value: fmtNum(items.length - distinct) },
      { label: "Per month", value: months ? (Math.round((dated / months) * 10) / 10).toLocaleString("en-US") : "–", sub: "average" },
    ]);
    const grid = chartGrid(body);
    const buckets = timeBuckets(movies, gd, period);
    chartCard(grid, {
      title: bucketTitle(period, "Movies"), wide: true,
      subtitle: period === "all" && undated ? `${fmtNum(undated)} movies imported without a real date are left out` : "",
      draw: (b) => columnChart(b, buckets, { ariaLabel: bucketTitle(period, "Movies") }),
      table: bucketTable(buckets, fmtNum, "Movies"),
    });

    const years = items.map((m) => m.year).filter((y) => Number.isInteger(y) && y > 1800);
    let decades = [];
    if (years.length) {
      const lo = Math.floor(Math.min(...years) / 10) * 10;
      const hi = Math.floor(Math.max(...years) / 10) * 10;
      for (let d = lo; d <= hi; d += 10) decades.push({ key: String(d), label: `${d}s`, longLabel: `${d}s`, value: 0 });
      for (const y of years) decades[(Math.floor(y / 10) * 10 - lo) / 10].value++;
    }
    chartCard(grid, {
      title: "Release decades", subtitle: "Watches by the movie's release year",
      draw: (b) => columnChart(b, decades, { ariaLabel: "Watches by release decade", height: 160 }),
      table: { columns: ["Decade", "Watches"], rows: decades.map((d) => [d.longLabel, fmtNum(d.value)]) },
    });

    const rewatched = topGroups(items, {
      keyFn: movieKey, labelFn: (m) => m.title, subFn: (m) => (m.year ? String(m.year) : ""), getDate: gd, n: 50,
    }).filter((r) => r.value > 1).slice(0, 10);
    chartCard(grid, {
      title: "Most watched", subtitle: "Movies watched more than once",
      draw: (b) => rankList(b, rewatched, { empty: "No rewatches in this period" }),
      table: rankTable(rewatched, fmtNum, "Movie", "Watches"),
    });

    const hours = hourBuckets(hourOfDay(items, gd));
    chartCard(grid, {
      title: "Time of day", subtitle: "Watches by starting hour, local time (where the time is known)",
      draw: (b) => columnChart(b, hours, { ariaLabel: "Movies by hour of day", height: 160 }),
      table: { columns: ["Hour", "Watches"], rows: hours.map((h) => [h.longLabel, fmtNum(h.value)]) },
    });

    historyCard(body, items, period, (m) => {
      const label = `${m.title}${m.year ? ` (${m.year})` : ""}`;
      const li = listRow({
        primary: m.title,
        secondary: m.year ? String(m.year) : "",
        date: m.watchedAt,
        dateQuality: m.dateQuality,
        art: movieArt(m.ids),
        link: externalLinks.movie(m),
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
  });
}

// ---------- Books ----------

const bookKey = (b) => `${b.title.toLowerCase()}|${b.author.toLowerCase()}`;

const FINISH_BUCKETS = [
  { label: "<1 wk", longLabel: "Under a week", max: 7 },
  { label: "1–2 wk", longLabel: "1–2 weeks", max: 14 },
  { label: "2–4 wk", longLabel: "2–4 weeks", max: 28 },
  { label: "1–3 mo", longLabel: "1–3 months", max: 91 },
  { label: "3 mo+", longLabel: "3 months or more", max: Infinity },
];

function renderBooksSection(container, books) {
  const gd = (b) => b.dateRead;
  // A read is a reread when the same book has an earlier dated read.
  const byBook = new Map();
  for (const b of books) {
    if (!byBook.has(bookKey(b))) byBook.set(bookKey(b), []);
    byBook.get(bookKey(b)).push(b);
  }
  for (const reads of byBook.values()) {
    reads.sort((x, y) => (x.dateRead || 0) - (y.dateRead || 0));
    reads.forEach((r, i) => { r.isReread = i > 0; });
  }

  periodSection(container, "books", periodOptions(books, gd), (body, period) => {
    const items = filterPeriod(books, gd, period);
    const undated = items.filter((b) => !b.dateRead).length;
    const days = items
      .filter((b) => b.startedAt && b.dateRead)
      .map((b) => Math.max(0, Math.round((b.dateRead - b.startedAt) / DAY)))
      .sort((a, b) => a - b);
    const median = days.length ? days[Math.floor(days.length / 2)] : null;
    renderTiles(body, [
      { label: "Reads", value: fmtNum(items.length), sub: undated ? `${fmtNum(undated)} without a date` : "" },
      { label: "Books", value: fmtNum(distinctCount(items, bookKey)) },
      { label: "Rereads", value: fmtNum(items.filter((b) => b.isReread).length), sub: "books read before" },
      { label: "Days to finish", value: median === null ? "–" : plural(median, "day", "days"), sub: days.length ? `median of ${plural(days.length, "read", "reads")}` : "no start dates" },
    ]);
    const grid = chartGrid(body);
    const buckets = timeBuckets(books, gd, period);
    chartCard(grid, {
      title: bucketTitle(period, "Books"), wide: true,
      draw: (b) => columnChart(b, buckets, { ariaLabel: bucketTitle(period, "Books") }),
      table: bucketTable(buckets, fmtNum, "Books"),
    });
    const authors = topGroups(items, { keyFn: (b) => b.author.toLowerCase(), labelFn: (b) => b.author, getDate: gd });
    chartCard(grid, {
      title: "Top authors", subtitle: "Books read, rereads included",
      draw: (b) => rankList(b, authors),
      table: rankTable(authors, fmtNum, "Author", "Reads"),
    });
    const hist = histogram(days, FINISH_BUCKETS);
    chartCard(grid, {
      title: "Time to finish", subtitle: "Days from starting to finishing, where Goodreads has a start date",
      draw: (b) => columnChart(b, hist, { ariaLabel: "Reads by time to finish", height: 160 }),
      table: { columns: ["Time to finish", "Reads"], rows: hist.map((h) => [h.longLabel, fmtNum(h.value)]) },
    });
    historyCard(body, items, period, (b) => {
      const badges = [];
      if (b.rating) badges.push({ text: `★ ${b.rating}`, kind: "badge-rating" });
      if (b.isReread) badges.push({ text: "reread", kind: "badge-muted" });
      const li = listRow({ primary: b.title, secondary: b.author, date: b.dateRead, dateQuality: b.dateQuality, badges, art: bookArt(b), link: externalLinks.book(b) });
      if (b.source === "manual") {
        addDeleteButton(li, {
          path: CONFIG.paths.manualBooks,
          predicate: bookMatchPredicate(b),
          label: `${b.title} - ${b.author}`,
        });
      }
      return li;
    }, (b) => `${b.title} ${b.author} ${fmtDate(b.dateRead)}`);
  });
}

// ---------- Music ----------

function renderMusicSection(container, scrobbles) {
  const gd = (s) => s.watchedAt;
  periodSection(container, "music", periodOptions(scrobbles, gd), (body, period) => {
    const items = filterPeriod(scrobbles, gd, period);
    const months = periodMonths(scrobbles, gd, period);
    renderTiles(body, [
      { label: "Scrobbles", value: fmtNum(items.length) },
      { label: "Artists", value: fmtNum(distinctCount(items, (s) => s.artist)) },
      period === "all"
        ? { label: "Tracks", value: fmtNum(distinctCount(items, (s) => `${s.artist}|${s.name}`)) }
        : { label: "New artists", value: fmtNum(newKeysInPeriod(scrobbles, gd, (s) => s.artist, period)), sub: "first heard in this period" },
      { label: "Per day", value: months ? fmtNum(Math.round(items.length / (months * 30.44))) : "–", sub: "average" },
    ]);
    const grid = chartGrid(body);
    const buckets = timeBuckets(scrobbles, gd, period);
    chartCard(grid, {
      title: bucketTitle(period, "Scrobbles"), wide: true,
      draw: (b) => columnChart(b, buckets, { ariaLabel: bucketTitle(period, "Scrobbles") }),
      table: bucketTable(buckets, fmtNum, "Scrobbles"),
    });
    const artists = topGroups(items, { keyFn: (s) => s.artist, labelFn: (s) => s.artist, getDate: gd });
    chartCard(grid, { title: "Top artists", subtitle: "Scrobbles", draw: (b) => rankList(b, artists), table: rankTable(artists, fmtNum, "Artist", "Scrobbles") });
    const albums = topGroups(items, { keyFn: (s) => (s.album ? `${s.artist}|${s.album}` : null), labelFn: (s) => s.album, subFn: (s) => s.artist, getDate: gd });
    chartCard(grid, { title: "Top albums", subtitle: "Scrobbles", draw: (b) => rankList(b, albums), table: rankTable(albums, fmtNum, "Album", "Scrobbles") });
    const tracks = topGroups(items, { keyFn: (s) => `${s.artist}|${s.name}`, labelFn: (s) => s.name, subFn: (s) => s.artist, getDate: gd });
    chartCard(grid, { title: "Top tracks", subtitle: "Scrobbles", draw: (b) => rankList(b, tracks), table: rankTable(tracks, fmtNum, "Track", "Scrobbles") });
    const hours = hourBuckets(hourOfDay(items, gd));
    chartCard(grid, {
      title: "Time of day", subtitle: "Scrobbles by hour, local time", wide: true,
      draw: (b) => columnChart(b, hours, { ariaLabel: "Scrobbles by hour of day", height: 160 }),
      table: { columns: ["Hour", "Scrobbles"], rows: hours.map((h) => [h.longLabel, fmtNum(h.value)]) },
    });
    historyCard(body, items, period, (s) =>
      listRow({
        primary: s.name,
        secondary: [s.artist, s.album].filter(Boolean).join(" · "),
        date: s.watchedAt,
        dateQuality: s.dateQuality,
      }),
    (s) => `${s.artist} ${s.name} ${s.album || ""} ${fmtDate(s.watchedAt)}`);
  });
}

// ---------- Podcasts ----------

function renderPodcastsSection(container, podcasts) {
  const gd = (p) => p.listenedAt;
  const hoursOf = (p) => p.durationSeconds / 3600;
  periodSection(container, "podcasts", periodOptions(podcasts, gd), (body, period) => {
    const items = filterPeriod(podcasts, gd, period);
    const hours = items.reduce((sum, p) => sum + hoursOf(p), 0);
    const finished = items.filter((p) => p.fullyListened).length;
    renderTiles(body, [
      { label: "Hours", value: fmtHours(hours) },
      { label: "Episodes", value: fmtNum(items.length) },
      { label: "Finished", value: items.length ? `${Math.round((finished / items.length) * 100)}%` : "–", sub: `${fmtNum(finished)} of ${fmtNum(items.length)}` },
      { label: "Podcasts", value: fmtNum(distinctCount(items, (p) => p.podcastName)) },
    ]);
    const grid = chartGrid(body);
    const buckets = timeBuckets(podcasts, gd, period, hoursOf);
    chartCard(grid, {
      title: bucketTitle(period, "Hours"), wide: true,
      draw: (b) => columnChart(b, buckets, { ariaLabel: bucketTitle(period, "Listening hours"), format: (v) => `${fmtHours(v)} h` }),
      table: bucketTable(buckets, (v) => fmtHours(v), "Hours"),
    });
    const top = topGroups(items, {
      keyFn: (p) => p.podcastName, labelFn: (p) => p.podcastName, weight: hoursOf, getDate: gd,
      subFn: (p, g) => plural(g.count, "episode", "episodes"),
    });
    chartCard(grid, {
      title: "Top podcasts", subtitle: "Hours listened",
      draw: (b) => rankList(b, top, { format: (v) => `${fmtHours(v)} h` }),
      table: rankTable(top, fmtHours, "Podcast", "Hours"),
    });
    const matrix = weekdayHourMatrix(items, gd);
    chartCard(grid, {
      title: "When you listen", subtitle: "Episodes by weekday and hour, local time",
      draw: (b) => heatmap(b, matrix, { ariaLabel: "Podcast episodes by weekday and hour" }),
      table: heatTable(matrix, fmtNum),
    });
    historyCard(body, items, period, (p) => {
      const badges = [{ text: formatDuration(p.durationSeconds) }];
      if (!p.fullyListened) badges.push({ text: "partial", kind: "badge-muted" });
      return listRow({
        primary: p.episodeName,
        secondary: p.podcastName,
        date: p.listenedAt,
        dateQuality: p.dateQuality,
        badges,
      });
    }, (p) => `${p.podcastName} ${p.episodeName} ${fmtDate(p.listenedAt)}`);
  });
}
