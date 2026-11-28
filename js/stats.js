// Pure statistics helpers for the dashboard: no DOM, no fetching, so they
// can be smoke-tested with node against the real data files. Items are the
// normalized shapes from data-service.js; callers pass a getDate(item)
// accessor so the same helpers work for watchedAt / dateRead / listenedAt.
//
// Date quality (see dateQuality in data-service.js):
//   "unknown"  - bulk-import placeholder; excluded from everything
//                time-based, counted only in all-time totals
//   "dateOnly" - real day, no time of day; excluded from hour charts
//   "full"     - real timestamp

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_MS = 86400000;

const validDate = (d) => d instanceof Date && !isNaN(d);
// Items whose date can be placed on a calendar.
const hasCalendarDate = (item, getDate) => validDate(getDate(item)) && item.dateQuality !== "unknown";
// Items whose time of day is meaningful too.
const hasTimeOfDay = (item, getDate) => hasCalendarDate(item, getDate) && item.dateQuality !== "dateOnly";

// ---------- Periods ----------

// Period selector options for a data set: All time, Last 12 months, then
// each calendar year that has data, newest first.
function periodOptions(items, getDate) {
  const years = new Set();
  for (const it of items) if (hasCalendarDate(it, getDate)) years.add(getDate(it).getFullYear());
  return [
    { id: "all", label: "All time" },
    { id: "12m", label: "Last 12 months" },
    ...[...years].sort((a, b) => b - a).map((y) => ({ id: String(y), label: String(y) })),
  ];
}

// Start of the month 11 months before `now` - "last 12 months" means the
// current month plus the 11 full months before it.
function last12Start(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth() - 11, 1);
}

function inPeriod(item, getDate, period, now = new Date()) {
  if (period === "all") return true;
  if (!hasCalendarDate(item, getDate)) return false;
  const d = getDate(item);
  if (period === "12m") return d >= last12Start(now) && d <= now;
  return d.getFullYear() === Number(period);
}

function filterPeriod(items, getDate, period, now = new Date()) {
  return period === "all" ? items : items.filter((it) => inPeriod(it, getDate, period, now));
}

function periodLabel(period) {
  if (period === "all") return "all time";
  if (period === "12m") return "the last 12 months";
  return period;
}

// ---------- Time buckets ----------

// Column-chart buckets for a period: one per year for "all", one per month
// otherwise. `weight(item)` defaults to 1 (a count); pass e.g. hours.
// Returns [{ key, label, longLabel, value }], oldest first, zero-filled.
function timeBuckets(items, getDate, period, weight = () => 1, now = new Date()) {
  const dated = items.filter((it) => hasCalendarDate(it, getDate));
  const buckets = [];
  if (period === "all") {
    if (!dated.length) return [];
    let min = Infinity;
    let max = -Infinity;
    for (const it of dated) {
      const y = getDate(it).getFullYear();
      if (y < min) min = y;
      if (y > max) max = y;
    }
    for (let y = min; y <= max; y++) buckets.push({ key: String(y), label: String(y), longLabel: String(y), value: 0 });
    const idx = new Map(buckets.map((b, i) => [b.key, i]));
    for (const it of dated) buckets[idx.get(String(getDate(it).getFullYear()))].value += weight(it);
    return buckets;
  }
  let start;
  if (period === "12m") start = last12Start(now);
  else start = new Date(Number(period), 0, 1);
  for (let i = 0; i < 12; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    const short = MONTH_NAMES[d.getMonth()];
    buckets.push({ key, label: short, longLabel: `${short} ${d.getFullYear()}`, value: 0 });
  }
  const idx = new Map(buckets.map((b, i) => [b.key, i]));
  for (const it of dated) {
    const d = getDate(it);
    const i = idx.get(`${d.getFullYear()}-${d.getMonth()}`);
    if (i !== undefined) buckets[i].value += weight(it);
  }
  return buckets;
}

// ---------- Rankings ----------

// Top `n` groups by summed weight. keyFn groups, labelFn/subFn describe a
// group from its first item. Ties break by most recent activity.
function topGroups(items, { keyFn, labelFn, subFn, weight = () => 1, getDate, n = 10 }) {
  const groups = new Map();
  for (const it of items) {
    const k = keyFn(it);
    if (k == null || k === "") continue;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { key: k, first: it, value: 0, count: 0, last: 0 }));
    g.value += weight(it);
    g.count++;
    if (getDate) {
      const d = getDate(it);
      if (validDate(d) && d.getTime() > g.last) g.last = d.getTime();
    }
  }
  return [...groups.values()]
    .sort((a, b) => b.value - a.value || b.last - a.last)
    .slice(0, n)
    .map((g) => ({ label: labelFn(g.first), sub: subFn ? subFn(g.first, g) : "", value: g.value, count: g.count }));
}

function distinctCount(items, keyFn) {
  const s = new Set();
  for (const it of items) {
    const k = keyFn(it);
    if (k != null && k !== "") s.add(k);
  }
  return s.size;
}

// ---------- Time-of-day / calendar patterns ----------

// 7x24 matrix [weekday Mon..Sun][hour 0..23] of summed weight, local time.
function weekdayHourMatrix(items, getDate, weight = () => 1) {
  const m = Array.from({ length: 7 }, () => new Array(24).fill(0));
  for (const it of items) {
    if (!hasTimeOfDay(it, getDate)) continue;
    const d = getDate(it);
    m[(d.getDay() + 6) % 7][d.getHours()] += weight(it);
  }
  return m;
}

function hourOfDay(items, getDate, weight = () => 1) {
  const h = new Array(24).fill(0);
  for (const it of items) if (hasTimeOfDay(it, getDate)) h[getDate(it).getHours()] += weight(it);
  return h;
}

// Local-calendar day number (days since epoch in local time), so streaks
// and "same day" follow the user's days, not UTC days.
function localDayNumber(d) {
  return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / DAY_MS);
}

// Inverse of localDayNumber: local midnight of that calendar day.
function dayNumberToDate(n) {
  const d = new Date(n * DAY_MS);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

// Busiest single day, longest run of consecutive active days, active days.
function dayStats(items, getDate, weight = () => 1) {
  const perDay = new Map();
  for (const it of items) {
    if (!hasCalendarDate(it, getDate)) continue;
    const n = localDayNumber(getDate(it));
    perDay.set(n, (perDay.get(n) || 0) + weight(it));
  }
  if (!perDay.size) return { activeDays: 0, busiest: null, streak: null };
  let busiest = null;
  for (const [n, v] of perDay) if (!busiest || v > busiest.value || (v === busiest.value && n > busiest.day)) busiest = { day: n, value: v };
  const days = [...perDay.keys()].sort((a, b) => a - b);
  let best = { length: 1, start: days[0], end: days[0] };
  let runStart = days[0];
  for (let i = 1; i < days.length; i++) {
    if (days[i] !== days[i - 1] + 1) runStart = days[i];
    const len = days[i] - runStart + 1;
    if (len > best.length || (len === best.length && days[i] > best.end)) best = { length: len, start: runStart, end: days[i] };
  }
  const toDate = dayNumberToDate;
  return {
    activeDays: perDay.size,
    busiest: { date: toDate(busiest.day), value: busiest.value },
    streak: { length: best.length, start: toDate(best.start), end: toDate(best.end) },
  };
}

// Keys (from keyFn) whose first-ever appearance across `allItems` falls in
// `period` - e.g. artists discovered this year.
function newKeysInPeriod(allItems, getDate, keyFn, period, now = new Date()) {
  const first = new Map();
  for (const it of allItems) {
    if (!hasCalendarDate(it, getDate)) continue;
    const k = keyFn(it);
    const t = getDate(it).getTime();
    if (!first.has(k) || t < first.get(k).t) first.set(k, { t, it });
  }
  let n = 0;
  for (const { it } of first.values()) if (inPeriod(it, getDate, period, now)) n++;
  return n;
}

// Months spanned by a period, for "per month" averages.
function periodMonths(items, getDate, period, now = new Date()) {
  if (period === "12m") return 12;
  if (period !== "all") {
    const y = Number(period);
    return y === now.getFullYear() ? now.getMonth() + 1 : 12;
  }
  const dated = items.filter((it) => hasCalendarDate(it, getDate));
  if (!dated.length) return 0;
  let min = Infinity;
  for (const it of dated) min = Math.min(min, getDate(it).getTime());
  const s = new Date(min);
  return (now.getFullYear() - s.getFullYear()) * 12 + now.getMonth() - s.getMonth() + 1;
}

// Ordinal histogram: buckets = [{ label, max }] with ascending `max`
// (exclusive upper bound; last may be Infinity).
function histogram(values, buckets) {
  const out = buckets.map((b) => ({ label: b.label, longLabel: b.longLabel || b.label, value: 0 }));
  for (const v of values) {
    const i = buckets.findIndex((b) => v < b.max);
    if (i >= 0) out[i].value++;
  }
  return out;
}

if (typeof module !== "undefined") {
  module.exports = {
    MONTH_NAMES, WEEKDAY_NAMES, periodOptions, inPeriod, filterPeriod, periodLabel, timeBuckets,
    topGroups, distinctCount, weekdayHourMatrix, hourOfDay, dayStats, newKeysInPeriod, periodMonths,
    histogram, last12Start, hasCalendarDate, hasTimeOfDay, localDayNumber, dayNumberToDate,
  };
}
