// Overview (home) section: year-to-date totals per media type, a combined
// activity calendar, recently watched shows and a recent-activity feed.
// Media types are told apart by icon + label, never by color alone (the
// per-media accents fail colorblind separation from each other - see
// CLAUDE.md), so the calendar uses one hue and the feed rows carry icons.

const MEDIA = {
  tv: { label: "TV", unit: ["episode", "episodes"] },
  movies: { label: "Movies", unit: ["movie", "movies"] },
  books: { label: "Books", unit: ["book", "books"] },
  music: { label: "Music", unit: ["scrobble", "scrobbles"] },
  podcasts: { label: "Podcasts", unit: ["podcast hour", "podcast hours"] },
};

// [start, end] of "this year so far" and the same span last year.
function ytdRanges(now = new Date()) {
  const y = now.getFullYear();
  const sameDayLastYear = new Date(y - 1, now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());
  return { cur: [new Date(y, 0, 1), now], prev: [new Date(y - 1, 0, 1), sameDayLastYear], year: y };
}

function sumInRange(items, getDate, [start, end], weight = () => 1) {
  let s = 0;
  for (const it of items) {
    if (!hasCalendarDate(it, getDate)) continue;
    const d = getDate(it);
    if (d >= start && d <= end) s += weight(it);
  }
  return s;
}

function deltaText(cur, prev, prevYear) {
  if (!prev) return cur ? `none by this time in ${prevYear}` : "";
  const pct = Math.round(((cur - prev) / prev) * 100);
  if (pct === 0) return `same as ${prevYear} so far`;
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct)}% vs ${prevYear} so far`;
}

function overviewTile(container, view, value, unitText, sub) {
  const a = el("a", "tile tile-link");
  a.href = `#/${view}`;
  a.style.setProperty("--media", `var(--c-${view})`);
  const head = el("div", "tile-head");
  const ic = el("span", "tile-icon");
  ic.appendChild(icon(view));
  head.append(ic, el("span", "tile-kind", MEDIA[view].label));
  a.appendChild(head);
  a.appendChild(el("div", "tile-value", value));
  a.appendChild(el("div", "tile-label", unitText));
  if (sub) a.appendChild(el("div", "tile-sub", sub));
  container.appendChild(a);
}

const relDays = (d, now = new Date()) => {
  const n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (n === 0) return "Today";
  if (n === 1) return "Yesterday";
  if (n < 7) return `${n} days ago`;
  return fmtDateDisplay(d);
};

const epCode = (e) =>
  e.season != null && e.number != null ? `S${String(e.season).padStart(2, "0")}E${String(e.number).padStart(2, "0")}` : "";

function feedRow(view, primary, secondary, date, link, secondaryLink) {
  const li = el("li", "item-row feed-row");
  li.style.setProperty("--media", `var(--c-${view})`);
  const ic = el("span", "feed-icon");
  ic.appendChild(icon(view));
  ic.title = MEDIA[view].label;
  ic.setAttribute("aria-label", MEDIA[view].label);
  li.appendChild(ic);
  const main = el("div", "item-main");
  main.appendChild(rowText("item-primary", primary, link));
  if (secondary) main.appendChild(rowText("item-secondary", secondary, secondaryLink));
  li.appendChild(main);
  const meta = el("div", "item-meta");
  meta.appendChild(el("span", "item-date", relDays(date)));
  li.appendChild(meta);
  return li;
}

function renderOverviewSection(container, { episodes, movies, books, music, podcasts }) {
  const now = new Date();
  const wd = (x) => x.watchedAt;
  const bd = (b) => b.dateRead;
  const pd = (p) => p.listenedAt;
  const hours = (p) => p.durationSeconds / 3600;
  const { cur, prev, year } = ytdRanges(now);

  // ---- This year so far ----
  container.appendChild(el("h2", "section-heading", `${year} so far`));
  const tiles = el("div", "tiles overview-tiles");
  container.appendChild(tiles);
  const sources = [
    ["tv", episodes, wd, undefined],
    ["movies", movies, wd, undefined],
    ["books", books, bd, undefined],
    ["music", music, wd, undefined],
    ["podcasts", podcasts, pd, hours],
  ];
  for (const [view, items, gd, weight] of sources) {
    const c = sumInRange(items, gd, cur, weight);
    const p = sumInRange(items, gd, prev, weight);
    const value = view === "podcasts" ? fmtHours(c) : fmtNum(c);
    const unit = MEDIA[view].unit[Math.round(c) === 1 ? 0 : 1];
    overviewTile(tiles, view, value, unit, deltaText(Math.round(c * 10), Math.round(p * 10), year - 1));
  }

  // ---- Activity calendar ----
  const perDay = new Map(); // local day number -> { tv: n, movies: n, ... }
  const addDay = (view, items, gd, weight = () => 1) => {
    for (const it of items) {
      if (!hasCalendarDate(it, gd)) continue;
      const n = localDayNumber(gd(it));
      let rec = perDay.get(n);
      if (!rec) perDay.set(n, (rec = {}));
      rec[view] = (rec[view] || 0) + weight(it);
    }
  };
  for (const [view, items, gd, weight] of sources) addDay(view, items, gd, weight);
  const grid = el("div", "chart-grid");
  container.appendChild(grid);
  chartCard(grid, {
    title: "Activity",
    subtitle: "Each day shaded by how many kinds of media you used",
    wide: true,
    draw: (b) =>
      calendarHeatmap(b, perDay, {
        levels: 5,
        level: (rec) => Object.keys(rec).length,
        describe: (rec) =>
          Object.keys(MEDIA)
            .filter((v) => rec[v])
            .map((v) => {
              const n = rec[v];
              const shown = v === "podcasts" ? fmtHours(n) : fmtNum(n);
              return `${shown} ${MEDIA[v].unit[Math.round(n) === 1 ? 0 : 1]}`;
            })
            .join(" · "),
        legend: ["1 kind", "5 kinds"],
      }),
    table: {
      columns: ["Week starting", "Active days", "Kinds of media"],
      rows: weeklySummary(perDay, now),
    },
  });

  // ---- Recently watched shows ----
  const since = new Date(now.getTime() - 30 * 86400000);
  const recentShows = new Map();
  for (const e of episodes) {
    if (!hasCalendarDate(e, wd) || e.watchedAt < since) continue;
    const k = e.showIds?.tmdb || e.showTitle;
    const r = recentShows.get(k);
    if (!r) recentShows.set(k, { last: e, count: 1 });
    else {
      r.count++;
      if (e.watchedAt > r.last.watchedAt) r.last = e;
    }
  }
  const shows = [...recentShows.values()].sort((a, b) => b.last.watchedAt - a.last.watchedAt).slice(0, 8);
  const showsCard = card(grid, "Watching lately");
  showsCard.style.setProperty("--media", "var(--c-tv)");
  showsCard.appendChild(el("p", "card-subtitle card-subtitle-gap", "Shows with episodes in the last 30 days"));
  if (!shows.length) showsCard.appendChild(el("p", "chart-empty", "No episodes in the last 30 days"));
  else {
    const ul = el("ul", "item-list");
    for (const s of shows) {
      const li = listRow({
        primary: s.last.showTitle,
        secondary: `Last: ${[epCode(s.last), s.last.title].filter(Boolean).join(" · ")}`,
        date: s.last.watchedAt,
        badges: [{ text: plural(s.count, "episode", "episodes"), kind: "badge-muted" }],
        art: tvArt(s.last.showIds),
        link: externalLinks.show(s.last),
        secondaryLink: externalLinks.episode(s.last),
      });
      ul.appendChild(li);
    }
    showsCard.appendChild(ul);
    const more = el("a", "card-link", "Log the next episode");
    more.href = "add.html#tv";
    showsCard.appendChild(more);
  }

  // ---- Recent activity feed ----
  const feed = [];
  const recent = (items, gd, n) =>
    items.filter((it) => hasCalendarDate(it, gd)).sort((a, b) => gd(b) - gd(a)).slice(0, n);
  for (const e of recent(episodes, wd, 12)) feed.push({ view: "tv", date: e.watchedAt, primary: e.showTitle, secondary: [epCode(e), e.title].filter(Boolean).join(" · "), link: externalLinks.show(e), secondaryLink: externalLinks.episode(e) });
  for (const m of recent(movies, wd, 12)) feed.push({ view: "movies", date: m.watchedAt, primary: m.title, secondary: m.year ? String(m.year) : "", link: externalLinks.movie(m) });
  for (const b of recent(books, bd, 12)) feed.push({ view: "books", date: b.dateRead, primary: b.title, secondary: b.author, link: externalLinks.book(b) });
  for (const p of recent(podcasts, pd, 12)) feed.push({ view: "podcasts", date: p.listenedAt, primary: p.episodeName, secondary: p.podcastName });
  // Music collapses to one row per day ("12 scrobbles · Artist, Artist")
  // so a single listening session doesn't flood the feed.
  const musicDays = new Map();
  for (const s of recent(music, wd, 400)) {
    const n = localDayNumber(s.watchedAt);
    if (!musicDays.has(n)) musicDays.set(n, []);
    musicDays.get(n).push(s);
  }
  for (const list of musicDays.values()) {
    const artists = [...new Set(list.map((s) => s.artist))];
    feed.push({
      view: "music",
      date: list[0].watchedAt,
      primary: plural(list.length, "scrobble", "scrobbles"),
      secondary: artists.slice(0, 3).join(", ") + (artists.length > 3 ? ` +${artists.length - 3}` : ""),
    });
  }
  feed.sort((a, b) => b.date - a.date);
  const feedCard = card(grid, "Recent activity");
  const ul = el("ul", "item-list");
  for (const f of feed.slice(0, 10)) ul.appendChild(feedRow(f.view, f.primary, f.secondary, f.date, f.link, f.secondaryLink));
  feedCard.appendChild(ul);
}

// Table twin for the calendar: one row per week (newest first).
function weeklySummary(perDay, now) {
  const today = localDayNumber(now);
  const rows = [];
  const mondayOffset = (now.getDay() + 6) % 7;
  for (let w = 0; w < 53; w++) {
    const start = today - mondayOffset - w * 7;
    let active = 0;
    const kinds = new Set();
    for (let d = start; d < start + 7 && d <= today; d++) {
      const rec = perDay.get(d);
      if (rec) {
        active++;
        Object.keys(rec).forEach((k) => kinds.add(MEDIA[k].label));
      }
    }
    rows.push([fmtDateDisplay(dayNumberToDate(start)), String(active), [...kinds].join(", ")]);
  }
  return rows;
}
