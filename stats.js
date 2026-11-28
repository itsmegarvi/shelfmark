/* Pure helpers and stats maths — no DOM, no localStorage. */
import { essayReads } from './essays.js'; // essays.js must not import stats.js (that would be a cycle)
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pad = (n) => String(n).padStart(2, '0');
export const dayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return dayStr(d); };
export const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 86400000);
const nf = new Intl.NumberFormat();
export const num = (n) => nf.format(Math.round(n || 0));
export const compact = (n) => new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);

export const PERIODS = [
  ['week', 'This week'], ['month', 'This month'], ['lastmonth', 'Last month'],
  ['30d', 'Last 30 days'], ['year', 'This year'], ['all', 'All time'], ['custom', 'Custom'],
];

export function hbars(entries, fmt, { mini = false } = {}) {
  const shown = mini ? entries.slice(0, 5) : entries;
  const max = Math.max(1, ...shown.map((e) => e[1]));
  const track = (v) => `<div class="track"><i style="width:${(v / max) * 100}%"></i></div>`;
  if (mini) return `<div class="hbars mini">${shown.map(([, v]) => `<div class="hbar">${track(v)}</div>`).join('')}</div>`;
  return `<div class="hbars">${shown.map(([name, v]) => `<div class="hbar"><span class="name">${esc(name)}</span><span class="val">${fmt(v)}</span>${track(v)}</div>`).join('')}</div>`;
}

/* ---------------- streak ---------------- */
// Net chapters per day over non-backfill logs (callers pass already-live logs).
export function perDayChapters(logs) {
  const out = {};
  for (const l of logs) if (!l.backfill) out[l.day] = (out[l.day] || 0) + l.chapters;
  return out;
}

// A day counts as read when its net chapters are > 0. The current streak counts
// back from today, or from yesterday if today is not read yet (it survives until midnight).
export function streakInfo(perDay, today) {
  const read = (d) => (perDay[d] || 0) > 0;
  const days = Object.keys(perDay).filter(read).sort();
  let best = 0, run = 0;
  days.forEach((d, i) => {
    run = i && daysBetween(days[i - 1], d) === 1 ? run + 1 : 1;
    if (run > best) best = run;
  });
  const readToday = read(today);
  let current = 0;
  for (let d = readToday ? today : addDays(today, -1); read(d); d = addDays(d, -1)) current++;
  return { current, best, readToday, chaptersToday: readToday ? perDay[today] : 0 };
}

// Earliest non-backfill log day.
export function firstLogDay(logs) {
  let first = null;
  for (const l of logs) if (!l.backfill && (first === null || l.day < first)) first = l.day;
  return first;
}

// The 7 days Mon→Sun of today's week. 'today' only while today is not yet read.
export function weekStrip(perDay, today) {
  const mon = addDays(today, -((parseDay(today).getDay() + 6) % 7));
  return [...'MTWTFSS'].map((letter, i) => {
    const day = addDays(mon, i);
    const state = day > today ? 'future' : (perDay[day] || 0) > 0 ? 'read' : day === today ? 'today' : 'none';
    return { day, letter, state };
  });
}

export function streakNudge({ current, readToday, chaptersToday, essaysToday = 0, hasEssays = true }) {
  if (readToday) {
    const parts = [];
    if (chaptersToday > 0) parts.push(`${chaptersToday} chapter${chaptersToday === 1 ? '' : 's'}`);
    if (essaysToday > 0) parts.push(`${essaysToday} essay${essaysToday === 1 ? '' : 's'}`);
    return { text: ['✓ Read today', ...parts].join(' · '), tone: 'good' };
  }
  // A user who never saved an essay sees the v1.6.0 copy.
  if (!hasEssays) return { text: current ? `Read 1 chapter today to make it ${current + 1}` : 'Read a chapter to start a streak', tone: 'accent' };
  return { text: current ? `Read a chapter or an essay today to make it ${current + 1}` : 'Read something to start a streak', tone: 'accent' };
}

// Month grid for the streak sheet. Monday-first; `lead` blanks precede the 1st.
// `rich` is perDayReading's { [day]: { chapters, essays, words } }.
export function monthCalendar(rich, ym, today, minYm) {
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const lead = (parseDay(first).getDay() + 6) % 7;
  const count = new Date(y, m, 0).getDate();
  const at = (d) => rich[d] || { chapters: 0, essays: 0, words: 0 };
  const isRead = (v) => v.chapters > 0 || v.essays > 0;
  const max = Math.max(0, ...Array.from({ length: count }, (_, i) => at(`${ym}-${pad(i + 1)}`).words));
  let monthWords = 0, daysRead = 0;
  const cells = Array.from({ length: count }, (_, i) => {
    const day = i + 1, d = `${ym}-${pad(day)}`, v = at(d), read = isRead(v);
    monthWords += v.words;
    if (read) daysRead++;
    return { day, d, chapters: v.chapters, essays: v.essays, words: v.words, level: !read ? 0 : max > 0 && v.words >= max / 2 ? 2 : 1, isToday: d === today, isFuture: d > today };
  });
  const todayYm = today.slice(0, 7);
  const elapsed = ym === todayYm ? Number(today.slice(8)) : count;
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  return {
    ym, lead, cells, daysRead,
    label: parseDay(first).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    wordsPerDay: Math.round(Math.max(0, monthWords) / elapsed),
    prevYm: minYm && ym > minYm ? shift(-1) : null,
    nextYm: ym < todayYm ? shift(1) : null,
  };
}

/* ---------------- Charts: aggregation ---------------- */
export const MEASURES = [['chapters', 'Chapters'], ['words', 'Words'], ['time', 'Reading time'], ['novels', 'Novels']];
export const GROUPS = [['novel', 'Novel'], ['source', 'Source'], ['tag', 'Tag'], ['status', 'Status'], ['author', 'Author'], ['rating', 'Rating'], ['month', 'Month'], ['weekday', 'Weekday'], ['type', 'Type']];
export const BUILTIN_CHART = { id: null, name: '', nameEdited: false, measure: 'chapters', groupBy: 'novel', period: 'month', from: null, to: null, filters: { status: [], source: [], tag: [] }, type: 'bar' };

// False for charts this version can't draw (values written by a newer version): callers refuse to render or edit them.
export function isSupportedChart(c) {
  const known = (list, k) => list.some(([id]) => id === k);
  return !!c && known(MEASURES, c.measure) && known(GROUPS, c.groupBy) && known(PERIODS, c.period) && (c.type === 'bar' || c.type === 'pie');
}

// [from, to] for a spec's period. firstDay = earliest non-backfill log day (or null).
export function rangeFor(spec, today, firstDay) {
  const d = parseDay(today);
  switch (spec.period) {
    case 'week': return [addDays(today, -((d.getDay() + 6) % 7)), today];
    case 'month': return [`${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`, today];
    case 'lastmonth': return [dayStr(new Date(d.getFullYear(), d.getMonth() - 1, 1)), dayStr(new Date(d.getFullYear(), d.getMonth(), 0))];
    case '30d': return [addDays(today, -29), today];
    case 'year': return [`${d.getFullYear()}-01-01`, today];
    case 'custom': return [spec.from || addDays(today, -6), spec.to || today];
    default: return [firstDay ?? today, today];
  }
}

export function periodLabel(spec, today = dayStr()) {
  if (spec.period === 'custom') {
    const [from, to] = rangeFor(spec, today, null);
    const f = (s) => parseDay(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return `${f(from)} – ${f(to)}`;
  }
  return PERIODS.find(([id]) => id === spec.period)?.[1] ?? spec.period;
}

export function chartName(spec, today = dayStr(), { titles = false } = {}) {
  const label = (list, k) => list.find(([id]) => id === k)?.[1] ?? k;
  const measureLabel = titles && spec.measure === 'novels' ? 'Titles' : label(MEASURES, spec.measure);
  const groupLabel = titles && spec.groupBy === 'novel' ? 'title' : label(GROUPS, spec.groupBy).toLowerCase();
  return `${measureLabel} by ${groupLabel} · ${periodLabel(spec, today)}`;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_MONTHS = 36;
const FOLD_AT = { pie: 6, bar: 12 };

// Logs that count for this spec: in range and non-backfill, plus backfill only for all-time categorical splits.
function selectLogs(spec, logs, from, to) {
  const withBackfill = spec.period === 'all' && spec.groupBy !== 'month' && spec.groupBy !== 'weekday';
  return logs.filter((l) => (l.backfill ? withBackfill : l.day >= from && l.day <= to));
}

function passesFilters(n, f) {
  const { status = [], source = [], tag = [] } = f || {};
  if (status.length && !status.includes(n.status)) return false;
  if (source.length && !source.includes(n.source || 'Other')) return false;
  if (tag.length && !(n.tags || []).some((t) => tag.includes(t))) return false;
  return true;
}

// The groups ({ key, label }) one log falls into.
function groupsOf(spec, n, l, statusLabel) {
  switch (spec.groupBy) {
    case 'type': return [n.isEssay ? { key: 'essays', label: 'Essays' } : { key: 'novels', label: 'Novels' }];
    case 'novel': return [{ key: n.id, label: n.title }];
    case 'source': { const s = n.source || 'Other'; return [{ key: s, label: s }]; }
    case 'tag': {
      const sel = spec.filters?.tag || [];
      const tags = (n.tags || []).filter((t) => !sel.length || sel.includes(t));
      return (tags.length ? tags : ['Untagged']).map((t) => ({ key: t, label: t }));
    }
    case 'status': return [{ key: n.status || 'unknown', label: n.isEssay ? 'Essay' : statusLabel?.[n.status] || n.status || 'Unknown' }];
    case 'author': { const a = n.author || 'Unknown'; return [{ key: a, label: a }]; }
    case 'rating': { const r = n.rating || 0; return [{ key: r, label: r ? '★'.repeat(r) : 'Unrated' }]; }
    case 'month': return [{ key: l.day.slice(0, 7) }];
    case 'weekday': return [{ key: WEEKDAYS[(parseDay(l.day).getDay() + 6) % 7] }];
    default: return []; // unknown split (e.g. written by a newer version): draw nothing rather than guess
  }
}

// perNovel: id -> { ch, wpc, words } (essays carry fixed `words`, no chapters, and count as a title once read).
function measure(m, perNovel) {
  const ids = Object.keys(perNovel);
  if (m === 'novels') return ids.filter((id) => perNovel[id].ch > 0 || perNovel[id].essay).length;
  const words = ids.reduce((s, id) => s + perNovel[id].ch * perNovel[id].wpc + (perNovel[id].words || 0), 0);
  if (m === 'words') return words;
  if (m === 'time') return words / 250 / 60;
  return ids.reduce((s, id) => s + perNovel[id].ch, 0);
}

function monthKeys(from, to) {
  const keys = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const last = to.slice(0, 7);
  for (let k = `${y}-${pad(m)}`; k <= last; k = `${y}-${pad(m)}`) {
    keys.push(k);
    if (++m > 12) { m = 1; y++; }
  }
  return keys.slice(-MAX_MONTHS);
}

function monthLabel(ym) {
  const d = parseDay(`${ym}-01`);
  return `${d.toLocaleDateString(undefined, { month: 'short' })} ’${pad(d.getFullYear() % 100)}`;
}

function fold(list, cap) {
  if (list.length <= cap) return list;
  const rest = list.slice(cap);
  return [...list.slice(0, cap), { key: '__more', label: `${rest.length} more`, value: rest.reduce((s, g) => s + g.value, 0) }];
}

// Read essays shaped like a novel (plus isEssay) so grouping and filtering treat them uniformly.
const essayItem = (e) => ({ id: e.id, title: e.title, author: e.author, source: e.site, tags: e.tags, status: 'essay', rating: 0, isEssay: true });

// ctx = { novels, logs, defaultWpc, today, statusLabel, scope?: 'novels' | 'essays' | 'all', essays? }. Returns [{ key, label, value }].
export function aggregate(spec, ctx) {
  const scope = ctx.scope || 'novels';
  const reads = scope === 'novels' || spec.measure === 'chapters' ? [] : essayReads(ctx.essays || []); // essays have no chapters
  const logs = scope === 'essays' ? [] : ctx.logs;
  const byId = Object.fromEntries(ctx.novels.map((n) => [n.id, n]));
  const essayById = Object.fromEntries((ctx.essays || []).map((e) => [e.id, essayItem(e)]));
  const firstDay = [firstLogDay(logs), ...reads.map((r) => r.day)].filter(Boolean).sort()[0] ?? null;
  const [from, to] = rangeFor(spec, ctx.today, firstDay);
  const groups = new Map(); // key -> { label, perNovel: { id: { ch, wpc, words?, essay? } } }
  const slot = (g, id, init) => g.perNovel[id] ||= init;
  for (const l of selectLogs(spec, logs, from, to)) {
    const n = byId[l.novelId];
    if (!n || !passesFilters(n, spec.filters)) continue;
    for (const { key, label } of groupsOf(spec, n, l, ctx.statusLabel)) {
      const g = groups.get(key) || groups.set(key, { label, perNovel: {} }).get(key);
      slot(g, n.id, { ch: 0, wpc: n.wpc || ctx.defaultWpc }).ch += l.chapters;
    }
  }
  for (const r of reads) {
    const e = essayById[r.essayId];
    if (r.day < from || r.day > to || !passesFilters(e, spec.filters)) continue;
    for (const { key, label } of groupsOf(spec, e, { day: r.day }, ctx.statusLabel)) {
      const g = groups.get(key) || groups.set(key, { label, perNovel: {} }).get(key);
      slot(g, `essay:${e.id}`, { ch: 0, wpc: 0, words: 0, essay: true }).words += r.words;
    }
  }
  const valueOf = (key) => measure(spec.measure, groups.get(key)?.perNovel || {});

  if (spec.groupBy === 'month') {
    if (!groups.size) return [];
    return monthKeys(from, to).map((key) => ({ key, label: monthLabel(key), value: Math.max(0, valueOf(key)) }));
  }
  if (spec.groupBy === 'weekday') {
    if (!groups.size) return [];
    return WEEKDAYS.map((key) => ({ key, label: key, value: Math.max(0, valueOf(key)) }));
  }
  const list = [...groups].map(([key, g]) => ({ key, label: g.label, value: valueOf(key) })).filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  return fold(list, FOLD_AT[spec.type] ?? FOLD_AT.bar);
}

/* ---------------- Charts: drawing ---------------- */
export function formatValue(m, v) {
  if (m === 'words') return compact(v) + ' words';
  if (m === 'time') return (v >= 10 ? Math.round(v) + 'h' : v.toFixed(1) + 'h');
  if (m === 'novels') return num(v);
  return num(v) + ' ch';
}

export const PIE_ORDER = ['blue', 'gold', 'green', 'violet', 'rose', 'teal', 'orange'];
// accents = { key: [light, dark] }. Slice 1 is the accent, the rest follow PIE_ORDER.
export function piePalette(accents, accentKey, isDark) {
  const key = accents[accentKey] ? accentKey : 'orange';
  return [key, ...PIE_ORDER.filter((k) => k !== key)].map((k) => accents[k][isDark ? 1 : 0]);
}

// groups = [{ key, label, value }]. fmt(v) formats a value for tooltips and the axis max.
export function columnsSvg(groups, fmt, { mini = false, label = 'Chart' } = {}) {
  const W = 600, H = mini ? 90 : 160, padB = mini ? 2 : 20, padT = mini ? 2 : 14;
  const max = Math.max(1, ...groups.map((g) => g.value));
  const bw = W / groups.length;
  const every = Math.ceil(groups.length / 12);
  const bars = groups.map((g, i) => {
    const h = (g.value / max) * (H - padB - padT);
    const x = i * bw + bw * 0.15;
    return `<rect class="bar" x="${x.toFixed(1)}" y="${(H - padB - h).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${Math.max(g.value ? 2 : 0, h).toFixed(1)}" rx="2"><title>${esc(g.key)}: ${esc(fmt(g.value))}</title></rect>` +
      (!mini && i % every === 0 ? `<text class="axis" x="${(i * bw + bw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle">${esc(g.label)}</text>` : '');
  }).join('');
  return `<svg class="chart${mini ? ' mini' : ''}" viewBox="0 0 ${W} ${H}"${mini ? ' preserveAspectRatio="none"' : ''} role="img" aria-label="${esc(label)}">
    <line class="grid" x1="0" x2="${W}" y1="${H - padB}" y2="${H - padB}"/>
    ${mini ? '' : `<text class="axis" x="0" y="10">${esc(fmt(max))}</text>`}${bars}</svg>`;
}

const PIE_C = 80, PIE_R = 70, PIE_IN = 42;
const polar = (r, deg) => { const a = (deg * Math.PI) / 180; return [(PIE_C + r * Math.cos(a)).toFixed(2), (PIE_C + r * Math.sin(a)).toFixed(2)]; };

export function pieSvg(groups, colors, fmt, { mini = false, footnote = '' } = {}) {
  const list = groups.filter((g) => g.value > 0);
  const total = list.reduce((s, g) => s + g.value, 0);
  if (!total) return '';
  let ci = 0;
  const fills = list.map((g) => (g.key === '__more' ? 'var(--muted)' : colors[ci++ % colors.length]));
  let slices;
  if (list.length === 1) {
    slices = `<circle class="slice" cx="${PIE_C}" cy="${PIE_C}" r="${(PIE_R + PIE_IN) / 2}" fill="none" stroke="${fills[0]}" stroke-width="${PIE_R - PIE_IN}"><title>${esc(list[0].label)}: ${esc(fmt(list[0].value))} · 100%</title></circle>`;
  } else {
    let start = -90;
    slices = list.map((g, i) => {
      const sweep = (g.value / total) * 360, end = start + sweep, large = sweep > 180 ? 1 : 0;
      const [x1, y1] = polar(PIE_R, start), [x2, y2] = polar(PIE_R, end), [x3, y3] = polar(PIE_IN, end), [x4, y4] = polar(PIE_IN, start);
      const d = `M${x1} ${y1} A${PIE_R} ${PIE_R} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${PIE_IN} ${PIE_IN} 0 ${large} 0 ${x4} ${y4} Z`;
      start = end;
      return `<path class="slice" d="${d}" fill="${fills[i]}"><title>${esc(g.label)}: ${esc(fmt(g.value))} · ${Math.round((g.value / total) * 100)}%</title></path>`;
    }).join('');
  }
  const svg = `<svg class="pie${mini ? ' mini' : ''}" viewBox="0 0 160 160" role="img" aria-label="Pie chart">${slices}</svg>`;
  if (mini) return svg;
  const legend = list.map((g, i) => `<li><i style="background:${fills[i]}"></i><span class="name">${esc(g.label)}</span><span class="val">${esc(fmt(g.value))} · ${Math.round((g.value / total) * 100)}%</span></li>`).join('');
  return `${svg}<ul class="pie-legend">${legend}</ul>${footnote ? `<p class="hint">${esc(footnote)}</p>` : ''}`;
}

const TAG_FOOTNOTE = (titles) => `${titles ? 'Titles' : 'Novels'} with several tags count once per tag.`;
export function chartHtml(spec, groups, colors, { mini = false, titles = false } = {}) {
  if (!groups.some((g) => g.value > 0)) return mini ? '<div class="muted chart-empty">No data</div>' : '<div class="empty chart-empty">Nothing logged for this chart yet</div>';
  const fmt = (v) => formatValue(spec.measure, v);
  if (spec.type === 'pie' && spec.groupBy !== 'month') return pieSvg(groups, colors, fmt, { mini, footnote: spec.groupBy === 'tag' ? TAG_FOOTNOTE(titles) : '' });
  if (spec.groupBy === 'month' || spec.groupBy === 'weekday') return columnsSvg(groups, fmt, { mini });
  return hbars(groups.map((g) => [g.label, g.value]), fmt, { mini });
}

/* ---------------- saved charts: starters, default, merge ---------------- */
const starter = (id, order, spec) => ({ id, order, ...spec, from: null, to: null, filters: { status: [], source: [], tag: [] }, nameEdited: false, name: chartName(spec), createdAt: 0, updatedAt: 0 });
export const STARTER_CHARTS = [
  starter('starter-novels-month', 1, { measure: 'chapters', groupBy: 'novel', period: 'month', type: 'bar' }),
  starter('starter-source-year', 2, { measure: 'words', groupBy: 'source', period: 'year', type: 'pie' }),
  starter('starter-weekday-all', 3, { measure: 'chapters', groupBy: 'weekday', period: 'all', type: 'bar' }),
  starter('starter-month-year', 4, { measure: 'words', groupBy: 'month', period: 'year', type: 'bar' }),
];
export function seedStarters(chartsMap, settings) {
  let changed = false;
  for (const c of STARTER_CHARTS) if (!(c.id in chartsMap)) { chartsMap[c.id] = JSON.parse(JSON.stringify(c)); changed = true; }
  if (settings.defaultChartId === undefined) { settings.defaultChartId = 'starter-novels-month'; changed = true; }
  return changed;
}
export const liveCharts = (chartsMap) => Object.values(chartsMap).filter((c) => !c.deleted).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0));
export function effectiveDefault(chartsMap, settings) {
  const live = liveCharts(chartsMap);
  return live.find((c) => c.id === settings.defaultChartId) || live[0] || BUILTIN_CHART;
}
export const nextOrder = (chartsMap) => Math.max(0, ...Object.values(chartsMap).map((c) => c.order || 0)) + 1;
export function mergeByUpdatedAt(target, incoming = []) {
  const replaced = [];
  const list = Array.isArray(incoming) ? incoming : [];
  for (const o of list) {
    if (!o?.id) continue;
    const cur = target[o.id];
    if (!cur || (o.updatedAt || 0) > (cur.updatedAt || 0)) { target[o.id] = o; replaced.push(o); }
  }
  return replaced;
}

// Filter chips = available options plus any selected values that no longer exist (so they can be deselected).
export const filterOptions = (available, selected) => [...available, ...(selected || []).filter((v) => !available.includes(v))];
// Given charts in display order, return [chart, newOrder] pairs that make `order` strictly ascending
// (only when two neighbours tie; otherwise nothing changes).
export function distinctOrders(charts) {
  if (!charts.some((c, i) => i && c.order === charts[i - 1].order)) return [];
  const base = Math.min(...charts.map((c) => c.order || 0));
  return charts.map((c, i) => [c, base + i]).filter(([c, o]) => c.order !== o);
}

// Chart editor helpers: toggle a value in a filter list; all distinct tags (sorted) across novels.
export const toggleIn = (arr, v) => ((arr || []).includes(v) ? arr.filter((x) => x !== v) : [...(arr || []), v]);
export const collectTags = (novels) => [...new Set(novels.flatMap((n) => n.tags || []))].sort((a, b) => a.localeCompare(b));
