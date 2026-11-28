// Loads and normalizes all four data sources into consistent shapes the
// dashboard can render without caring where each item came from.

async function loadJsonFile(path) {
  const text = await ghGetRawText(path);
  if (text === null) return [];
  return JSON.parse(text);
}

// "HH:MM:SS" -> total seconds. listened_duration/episode_duration in the
// podcast export are always this shape (no days component seen in practice).
function parseHmsToSeconds(hms) {
  const [h, m, s] = hms.split(":").map(Number);
  return h * 3600 + m * 60 + s;
}

// Date -> "YYYY-MM-DD" in the browser's local timezone. Don't use
// toISOString().slice(0, 10) for this: that's the UTC date, which between
// local midnight and the UTC offset (00:00-01:59 in Croatia) is still
// yesterday - that bug pre-filled the add form with the previous day's
// date and saved late-night entries exactly 24h early. Loaded on both
// index.html and add.html.
function localDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function normalizeTraktItem(raw, source) {
  const base = {
    id: String(raw.id),
    watchedAt: new Date(raw.watched_at),
    type: raw.type,
    source,
  };
  if (raw.type === "episode") {
    return {
      ...base,
      title: raw.episode?.title || "",
      season: raw.episode?.season ?? null,
      number: raw.episode?.number ?? null,
      showTitle: raw.show?.title || "",
      showIds: raw.show?.ids || {},
      year: raw.show?.year ?? null,
      ids: raw.episode?.ids || {},
    };
  }
  return {
    ...base,
    title: raw.movie?.title || "",
    year: raw.movie?.year ?? null,
    ids: raw.movie?.ids || {},
  };
}

async function loadWatched() {
  const [trakt, manual] = await Promise.all([
    loadJsonFile(CONFIG.paths.trakt),
    loadJsonFile(CONFIG.paths.manualWatched),
  ]);
  const items = [
    ...trakt.map((r) => normalizeTraktItem(r, "trakt")),
    ...manual.map((r) => normalizeTraktItem(r, "manual")),
  ];
  markWatchedDateQuality(items);
  items.sort((a, b) => b.watchedAt - a.watchedAt);
  return items;
}

// How much a watched_at can be trusted, for stats (see js/stats.js):
// - "unknown": a timestamp shared by >= 20 items is a bulk-import
//   placeholder, not a real watch date (95 movies sit on
//   2017-07-11T00:00:00Z - the Trakt backlog import)
// - "dateOnly": exactly midnight UTC - the pre-2017 movie history was
//   imported with real days but no time of day, so it's fine for per-day/
//   month/year stats but not for hour-of-day ones
// - "full": everything else
const BULK_IMPORT_MIN = 20;
function markWatchedDateQuality(items) {
  const counts = new Map();
  for (const it of items) {
    const k = it.watchedAt.getTime();
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  for (const it of items) {
    const t = it.watchedAt.getTime();
    if (isNaN(t) || counts.get(t) >= BULK_IMPORT_MIN) it.dateQuality = "unknown";
    else if (t % 86400000 === 0) it.dateQuality = "dateOnly";
    else it.dateQuality = "full";
  }
}

// "YYYY-MM-DD" -> local midnight of that day (new Date("YYYY-MM-DD") would
// be UTC midnight, i.e. the previous evening west of UTC).
function parseLocalDate(iso) {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// Goodreads authors are "Last, First"; Open Library (manual entries) gives
// "First Last". Normalize so the same author groups together and reads
// naturally. Only a single comma is flipped - anything else is left as is.
function normalizeAuthor(name) {
  if (!name) return "";
  const parts = name.split(",").map((p) => p.trim());
  return parts.length === 2 && parts[0] && parts[1] ? `${parts[1]} ${parts[0]}` : name.trim();
}

async function loadMusic() {
  // Source file is already sorted newest-first; not re-sorting here since
  // this list can be large and the source order is trustworthy.
  const scrobbles = await loadJsonFile(CONFIG.paths.lastfm);
  return scrobbles.map((s) => ({
    name: s.name,
    artist: s.artist,
    album: s.album || null,
    uts: Number(s.uts),
    watchedAt: new Date(Number(s.uts) * 1000),
    dateQuality: "full",
  }));
}

async function loadBooks() {
  const [goodreadsRaw, manual] = await Promise.all([
    loadJsonFile(CONFIG.paths.goodreads),
    loadJsonFile(CONFIG.paths.manualBooks),
  ]);

  // One row per book with a read_events list - a reread book contributes
  // one dashboard entry per past read, not just its latest date.
  // Each read is paired with the latest "started" date after the previous
  // read and on/before this one, for days-to-finish stats.
  const goodreadsBooks = goodreadsRaw.flatMap((b) => {
    const reads = b.read_events.map((e) => parseLocalDate(e.date_iso));
    const starts = (b.started_events || []).map((e) => parseLocalDate(e.date_iso)).filter(Boolean);
    const sortedReads = reads.filter(Boolean).sort((x, y) => x - y);
    return reads.map((dateRead) => {
      let startedAt = null;
      if (dateRead) {
        const prev = sortedReads.filter((r) => r < dateRead).pop() || null;
        for (const s of starts) {
          if (s <= dateRead && (!prev || s > prev) && (!startedAt || s > startedAt)) startedAt = s;
        }
      }
      return {
        title: b.title,
        author: normalizeAuthor(b.author),
        rating: null, // never populated in the source data
        dateRead,
        startedAt,
        dateQuality: "dateOnly",
        source: "goodreads",
        goodreadsId: b.book_id ?? null, // for the title link (externalLinks.book)
      };
    });
  });

  const manualBooks = manual.map((b) => ({
    id: b.id || null, // older entries predate ids - see bookMatchPredicate in dashboard.js
    title: b.title,
    author: normalizeAuthor(b.author),
    authorRaw: b.author, // exact on-disk value, for bookMatchPredicate
    rating: b.rating ?? null,
    dateRead: parseLocalDate(b.date_read),
    startedAt: null,
    dateQuality: "dateOnly",
    source: "manual",
    ids: b.ids || {},
  }));

  const all = [...goodreadsBooks, ...manualBooks];
  all.sort((a, b) => (b.dateRead || 0) - (a.dateRead || 0));
  return all;
}

async function loadPodcasts() {
  const text = await ghGetRawText(CONFIG.paths.podcasts);
  if (text === null) return [];
  const rows = parseCsv(text);
  const sessions = rows.map((r) => ({
    podcastName: r.podcast_name,
    episodeName: r.episode_name,
    // Source timestamps are "YYYY-MM-DD HH:MM:SS" (no "T") - Date can't
    // reliably parse that form across browsers without it.
    listenedAt: new Date(r.listening_start_at.replace(" ", "T")),
    durationSeconds: parseHmsToSeconds(r.listened_duration),
    fullyListened: r.fully_listened === "true",
    favorite: r.favorite === "true",
    dateQuality: "full",
  }));
  const items = collapsePodcastSessions(sessions);
  items.sort((a, b) => b.listenedAt - a.listenedAt);
  return items;
}

// The export has one row per listening *session*, so an episode heard over
// several sittings shows up as several "partial" rows plus the one where it
// was finished. Collapse to one entry per episode:
// - finished: dated at the session where it was first finished (later
//   stray rows, e.g. a 1-second re-tap, don't move it)
// - never finished: dated at the latest session, still marked partial
// durationSeconds is the sum over all of the episode's sessions, so it
// reflects total time listened rather than just the last sitting.
function collapsePodcastSessions(sessions) {
  const byEpisode = new Map();
  for (const s of sessions) {
    const key = `${s.podcastName}\u0000${s.episodeName}`;
    if (!byEpisode.has(key)) byEpisode.set(key, []);
    byEpisode.get(key).push(s);
  }
  return [...byEpisode.values()].map((list) => {
    list.sort((a, b) => a.listenedAt - b.listenedAt);
    const finished = list.find((s) => s.fullyListened);
    const pick = finished || list[list.length - 1];
    return {
      ...pick,
      durationSeconds: list.reduce((sum, s) => sum + s.durationSeconds, 0),
      sessions: list.length,
    };
  });
}
