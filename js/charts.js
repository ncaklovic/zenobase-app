// Hand-rolled SVG/HTML charts (no library - user's call). All colors come
// from CSS (classes + the section's --media accent), so light/dark mode and
// the per-section hue need nothing here. Specs follow the dataviz skill:
// bars <= 24px with a 4px rounded data end and square baseline, hairline
// solid gridlines, one selective direct label, a hover/focus tooltip on
// every mark, and a table view for every chart (chartCard's toggle).

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, cls) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (cls) e.setAttribute("class", cls);
  return e;
}

// ---------- Tooltip (one shared element) ----------

let tooltipEl = null;
function tooltip() {
  if (!tooltipEl) {
    tooltipEl = document.createElement("div");
    tooltipEl.className = "chart-tooltip hidden";
    tooltipEl.setAttribute("role", "status");
    document.body.appendChild(tooltipEl);
    window.addEventListener("scroll", hideTooltip, { passive: true });
  }
  return tooltipEl;
}

// Value leads (strong), label follows. Text only via textContent.
function showTooltip(x, y, value, label) {
  const t = tooltip();
  t.textContent = "";
  const v = document.createElement("strong");
  v.textContent = value;
  const l = document.createElement("span");
  l.textContent = label;
  t.append(v, l);
  t.classList.remove("hidden");
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  const left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8);
  const top = y - h - 12 < 8 ? y + 16 : y - h - 12;
  t.style.left = `${left}px`;
  t.style.top = `${top}px`;
}

function hideTooltip() {
  if (tooltipEl) tooltipEl.classList.add("hidden");
}

// Wires hover, touch and keyboard focus on a hit target to the tooltip and
// a "hovered" class on its mark.
function bindTooltip(target, mark, valueText, label) {
  const show = (e) => {
    mark?.classList.add("is-hover");
    if (e && e.clientX !== undefined && e.pointerType !== undefined) {
      showTooltip(e.clientX, e.clientY, valueText, label);
    } else {
      const r = (mark || target).getBoundingClientRect();
      showTooltip(r.left + r.width / 2, r.top, valueText, label);
    }
  };
  const hide = () => {
    mark?.classList.remove("is-hover");
    hideTooltip();
  };
  target.addEventListener("pointermove", show);
  target.addEventListener("pointerdown", show);
  target.addEventListener("pointerleave", hide);
  target.addEventListener("focus", () => show(null));
  target.addEventListener("blur", hide);
  target.setAttribute("tabindex", "0");
  target.setAttribute("aria-label", `${label}: ${valueText}`);
}

// ---------- Scales ----------

// A "nice" axis maximum and step: steps of 1/2/2.5/5 x 10^k, ~4 ticks.
function niceScale(max, ticks = 4) {
  if (max <= 0) return { max: 1, step: 1 };
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  return { max: Math.ceil(max / step) * step, step };
}

function compactTick(v) {
  if (v >= 10000) return `${+(v / 1000).toFixed(1)}K`;
  return Number.isInteger(v) ? v.toLocaleString("en-US") : String(+v.toFixed(1));
}

// Re-render on width change (also covers a hidden section becoming visible:
// width goes 0 -> N). `draw(width)` rebuilds the chart's contents.
function responsive(container, draw) {
  let lastW = -1;
  const ro = new ResizeObserver(() => {
    const w = Math.floor(container.clientWidth);
    if (w > 0 && w !== lastW) {
      lastW = w;
      draw(w);
    }
  });
  ro.observe(container);
}

// ---------- Column chart ----------

// buckets: [{ label, longLabel, value }]. opts.format(value) -> text.
function columnChart(container, buckets, opts = {}) {
  const format = opts.format || ((v) => v.toLocaleString("en-US"));
  const wrap = document.createElement("div");
  wrap.className = "chart chart-columns";
  container.appendChild(wrap);
  const max = Math.max(0, ...buckets.map((b) => b.value));
  if (!buckets.length || max === 0) {
    wrap.appendChild(Object.assign(document.createElement("p"), { className: "chart-empty", textContent: "No data in this period" }));
    return;
  }
  const scale = niceScale(max);
  const H = opts.height || 180;
  const AXIS_X = 22;
  const TOP = 18; // room for the direct label above the tallest bar
  responsive(wrap, (W) => {
    wrap.textContent = "";
    const axisW = Math.max(26, compactTick(scale.max).length * 7 + 8);
    const plotW = W - axisW;
    const band = plotW / buckets.length;
    const barW = Math.max(2, Math.min(24, band * 0.72));
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H + AXIS_X}`, width: W, height: H + AXIS_X, role: "img" });
    svg.setAttribute("aria-label", opts.ariaLabel || "Column chart");
    const y = (v) => TOP + (H - TOP) * (1 - v / scale.max);

    for (let v = 0; v <= scale.max + 1e-9; v += scale.step) {
      svg.appendChild(svgEl("line", { x1: axisW, x2: W, y1: y(v), y2: y(v) }, v === 0 ? "axis-line" : "grid-line"));
      const t = svgEl("text", { x: axisW - 6, y: Math.round(y(v) + 4), "text-anchor": "end" }, "tick");
      t.textContent = compactTick(v);
      svg.appendChild(t);
    }

    const labelEvery = Math.max(1, Math.ceil((Math.max(...buckets.map((b) => b.label.length)) * 7 + 6) / band));
    let maxIdx = 0;
    buckets.forEach((b, i) => { if (b.value > buckets[maxIdx].value) maxIdx = i; });

    buckets.forEach((b, i) => {
      const cx = axisW + band * i + band / 2;
      if (b.value > 0) {
        const top = y(b.value);
        const h = y(0) - top;
        const r = Math.min(4, h, barW / 2);
        const x0 = cx - barW / 2;
        const x1 = cx + barW / 2;
        const d = `M${x0},${y(0)} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x1 - r} Q${x1},${top} ${x1},${top + r} V${y(0)} Z`;
        const bar = svgEl("path", { d }, "bar");
        svg.appendChild(bar);
        const hit = svgEl("rect", { x: axisW + band * i, y: TOP - 4, width: band, height: H - TOP + 4 }, "hit");
        svg.appendChild(hit);
        bindTooltip(hit, bar, format(b.value), b.longLabel || b.label);
        if (i === maxIdx) {
          const lbl = svgEl("text", { x: cx, y: top - 5, "text-anchor": "middle" }, "value-label");
          lbl.textContent = format(b.value);
          svg.appendChild(lbl);
        }
      }
      if (i % labelEvery === 0 || (i === buckets.length - 1 && (buckets.length - 1) % labelEvery > labelEvery / 2)) {
        const t = svgEl("text", { x: Math.round(cx), y: H + 15, "text-anchor": "middle" }, "tick");
        t.textContent = b.label;
        svg.appendChild(t);
      }
    });
    wrap.appendChild(svg);
  });
}

// ---------- Ranked bars (HTML) ----------

// rows: [{ label, sub, value }]; values printed, so no tooltip needed.
function rankList(container, rows, opts = {}) {
  const format = opts.format || ((v) => v.toLocaleString("en-US"));
  if (!rows.length) {
    container.appendChild(Object.assign(document.createElement("p"), { className: "chart-empty", textContent: opts.empty || "No data in this period" }));
    return;
  }
  const max = Math.max(...rows.map((r) => r.value));
  const ol = document.createElement("ol");
  ol.className = "rank-list";
  for (const r of rows) {
    const li = document.createElement("li");
    const head = document.createElement("div");
    head.className = "rank-head";
    const name = document.createElement("span");
    name.className = "rank-name";
    name.textContent = r.label;
    name.title = r.sub ? `${r.label} - ${r.sub}` : r.label;
    const val = document.createElement("span");
    val.className = "rank-value";
    val.textContent = format(r.value);
    head.append(name, val);
    li.appendChild(head);
    if (r.sub) {
      const sub = document.createElement("div");
      sub.className = "rank-sub";
      sub.textContent = r.sub;
      li.appendChild(sub);
    }
    const bar = document.createElement("div");
    bar.className = "rank-bar";
    const fill = document.createElement("span");
    fill.style.width = `${Math.max(1.5, (r.value / max) * 100)}%`;
    bar.appendChild(fill);
    li.appendChild(bar);
    ol.appendChild(li);
  }
  container.appendChild(ol);
}

// ---------- Weekday x hour heatmap ----------

// Sequential single hue: the --media accent at 5 opacity steps (quantile
// bins over non-zero cells); empty cells are a neutral step.
const HEAT_STEPS = [0.16, 0.34, 0.52, 0.74, 1];

function heatBins(values) {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!nz.length) return [];
  return HEAT_STEPS.slice(0, -1).map((_, i) => nz[Math.floor(((i + 1) / HEAT_STEPS.length) * (nz.length - 1))]);
}
function heatLevel(v, bins) {
  if (v <= 0) return -1;
  let i = 0;
  while (i < bins.length && v > bins[i]) i++;
  return i;
}

function heatmap(container, matrix, opts = {}) {
  const rowLabels = opts.rowLabels || WEEKDAY_NAMES;
  const format = opts.format || ((v) => v.toLocaleString("en-US"));
  const wrap = document.createElement("div");
  wrap.className = "chart chart-heatmap";
  container.appendChild(wrap);
  const flat = matrix.flat();
  if (!flat.some((v) => v > 0)) {
    wrap.appendChild(Object.assign(document.createElement("p"), { className: "chart-empty", textContent: "No data in this period" }));
    return;
  }
  const bins = heatBins(flat);
  responsive(wrap, (W) => {
    wrap.textContent = "";
    const labelW = 34;
    const cols = matrix[0].length;
    const cell = (W - labelW) / cols;
    const cellH = Math.min(Math.max(cell, 14), 22);
    const AXIS = 18;
    const H = cellH * matrix.length + AXIS;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img" });
    svg.setAttribute("aria-label", opts.ariaLabel || "Heatmap");
    matrix.forEach((row, r) => {
      const t = svgEl("text", { x: 0, y: Math.round(r * cellH + cellH / 2 + 4) }, "tick");
      t.textContent = rowLabels[r];
      svg.appendChild(t);
      row.forEach((v, c) => {
        const lvl = heatLevel(v, bins);
        const rect = svgEl("rect", {
          x: labelW + c * cell + 1, y: r * cellH + 1,
          width: Math.max(1, cell - 2), height: Math.max(1, cellH - 2), rx: 2,
        }, lvl < 0 ? "heat-cell heat-empty" : "heat-cell");
        if (lvl >= 0) rect.style.fillOpacity = HEAT_STEPS[lvl];
        svg.appendChild(rect);
        const hh = String(c).padStart(2, "0");
        bindTooltip(rect, rect, format(v), `${rowLabels[r]} ${hh}:00–${hh}:59`);
      });
    });
    for (const h of [0, 6, 12, 18]) {
      const t = svgEl("text", { x: Math.round(labelW + h * cell + 1), y: Math.round(H - 4) }, "tick");
      t.textContent = `${String(h).padStart(2, "0")}:00`;
      svg.appendChild(t);
    }
    wrap.appendChild(svg);
    const legend = document.createElement("div");
    legend.className = "heat-legend";
    legend.append(Object.assign(document.createElement("span"), { textContent: "Less" }));
    for (const op of HEAT_STEPS) {
      const sw = document.createElement("i");
      sw.style.opacity = op;
      legend.appendChild(sw);
    }
    legend.append(Object.assign(document.createElement("span"), { textContent: "More" }));
    wrap.appendChild(legend);
  });
}

// ---------- Card with a chart/table toggle ----------

// spec: { title, subtitle?, wide?, draw(body), table: { columns, rows } }
// rows are arrays of cell text. Every chart gets a table twin.
function chartCard(container, spec) {
  const c = document.createElement("section");
  c.className = `card chart-card${spec.wide ? " span-2" : ""}`;
  const head = document.createElement("div");
  head.className = "card-head";
  const titles = document.createElement("div");
  const h = document.createElement("h2");
  h.className = "card-title";
  h.textContent = spec.title;
  titles.appendChild(h);
  if (spec.subtitle) {
    const s = document.createElement("p");
    s.className = "card-subtitle";
    s.textContent = spec.subtitle;
    titles.appendChild(s);
  }
  head.appendChild(titles);
  const body = document.createElement("div");
  body.className = "chart-body";
  if (spec.table && spec.table.rows.length) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-secondary table-toggle";
    btn.textContent = "Table";
    btn.setAttribute("aria-pressed", "false");
    btn.addEventListener("click", () => {
      const showTable = btn.getAttribute("aria-pressed") !== "true";
      btn.setAttribute("aria-pressed", String(showTable));
      btn.textContent = showTable ? "Chart" : "Table";
      body.classList.toggle("hidden", showTable);
      tableWrap.classList.toggle("hidden", !showTable);
    });
    head.appendChild(btn);
  }
  c.appendChild(head);
  c.appendChild(body);
  const tableWrap = document.createElement("div");
  tableWrap.className = "table-wrap hidden";
  if (spec.table) {
    const table = document.createElement("table");
    table.className = "data-table";
    const thead = table.createTHead().insertRow();
    for (const col of spec.table.columns) {
      const th = document.createElement("th");
      th.textContent = col;
      thead.appendChild(th);
    }
    const tbody = table.createTBody();
    for (const row of spec.table.rows) {
      const tr = tbody.insertRow();
      for (const cell of row) tr.insertCell().textContent = cell;
    }
    tableWrap.appendChild(table);
  }
  c.appendChild(tableWrap);
  container.appendChild(c);
  spec.draw(body);
  return c;
}

// ---------- Calendar heatmap (GitHub-style, weeks as columns) ----------

// perDay: Map(localDayNumber -> record). opts.level(record) -> 1..levels,
// opts.describe(record) -> tooltip text. Shows as many recent weeks as fit
// (cells >= 11px), up to 53, Monday-first rows.
function calendarHeatmap(container, perDay, opts) {
  const levels = opts.levels || 5;
  const steps = Array.from({ length: levels }, (_, i) => 0.2 + (0.8 * i) / Math.max(1, levels - 1));
  const wrap = document.createElement("div");
  wrap.className = "chart chart-calendar";
  container.appendChild(wrap);
  responsive(wrap, (W) => {
    wrap.textContent = "";
    const labelW = 30;
    const TOP = 16;
    const weeks = Math.min(53, Math.max(8, Math.floor((W - labelW) / 13)));
    const cell = (W - labelW) / weeks;
    const cellH = Math.min(cell, 16);
    const H = TOP + cellH * 7;
    const now = new Date();
    const today = localDayNumber(now);
    const firstDay = today - ((now.getDay() + 6) % 7) - (weeks - 1) * 7; // a Monday
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img" });
    svg.setAttribute("aria-label", `Activity calendar, last ${weeks} weeks`);
    ["Mon", "Wed", "Fri"].forEach((name, i) => {
      const t = svgEl("text", { x: 0, y: Math.round(TOP + (i * 2) * cellH + cellH / 2 + 4) }, "tick");
      t.textContent = name;
      svg.appendChild(t);
    });
    let lastMonth = -1;
    for (let w = 0; w < weeks; w++) {
      const weekStart = dayNumberToDate(firstDay + w * 7);
      if (weekStart.getMonth() !== lastMonth && w < weeks - 1) {
        if (lastMonth !== -1 || weekStart.getDate() <= 7) {
          const t = svgEl("text", { x: Math.round(labelW + w * cell), y: 11 }, "tick");
          t.textContent = MONTH_NAMES[weekStart.getMonth()];
          svg.appendChild(t);
        }
        lastMonth = weekStart.getMonth();
      }
      for (let r = 0; r < 7; r++) {
        const day = firstDay + w * 7 + r;
        if (day > today) continue;
        const rec = perDay.get(day);
        const lvl = rec ? Math.min(levels, Math.max(1, opts.level(rec))) : 0;
        const rect = svgEl("rect", {
          x: labelW + w * cell + 1, y: TOP + r * cellH + 1,
          width: Math.max(1, cell - 2), height: Math.max(1, cellH - 2), rx: 2,
        }, lvl ? "heat-cell" : "heat-cell heat-empty");
        if (lvl) rect.style.fillOpacity = steps[lvl - 1];
        svg.appendChild(rect);
        bindTooltip(rect, rect, rec ? opts.describe(rec) : "Nothing logged", fmtDateDisplay(dayNumberToDate(day)));
      }
    }
    wrap.appendChild(svg);
    const legend = document.createElement("div");
    legend.className = "heat-legend";
    legend.append(Object.assign(document.createElement("span"), { textContent: opts.legend ? opts.legend[0] : "Less" }));
    for (const op of steps) {
      const sw = document.createElement("i");
      sw.style.opacity = op;
      legend.appendChild(sw);
    }
    legend.append(Object.assign(document.createElement("span"), { textContent: opts.legend ? opts.legend[1] : "More" }));
    wrap.appendChild(legend);
  });
}
