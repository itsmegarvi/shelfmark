/* Pure helpers and stats maths — no DOM, no localStorage. */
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

export function hbars(entries, fmt) {
  const max = Math.max(1, ...entries.map((e) => e[1]));
  return `<div class="hbars">${entries.map(([name, v]) => `<div class="hbar"><span class="name">${esc(name)}</span><span class="val">${fmt(v)}</span><div class="track"><i style="width:${(v / max) * 100}%"></i></div></div>`).join('')}</div>`;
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

export function streakNudge({ current, readToday, chaptersToday }) {
  if (readToday) return { text: `✓ Read today · ${chaptersToday} chapter${chaptersToday === 1 ? '' : 's'}`, tone: 'good' };
  return { text: current ? `Read 1 chapter today to make it ${current + 1}` : 'Read a chapter to start a streak', tone: 'accent' };
}

// Month grid for the streak sheet. Monday-first; `lead` blanks precede the 1st.
export function monthCalendar(perDay, ym, today, minYm) {
  const [y, m] = ym.split('-').map(Number);
  const first = `${ym}-01`;
  const lead = (parseDay(first).getDay() + 6) % 7;
  const count = new Date(y, m, 0).getDate();
  const chapters = (d) => perDay[d] || 0;
  const max = Math.max(0, ...Array.from({ length: count }, (_, i) => chapters(`${ym}-${pad(i + 1)}`)));
  let net = 0, daysRead = 0;
  const cells = Array.from({ length: count }, (_, i) => {
    const day = i + 1, d = `${ym}-${pad(day)}`, ch = chapters(d);
    net += ch;
    if (ch > 0) daysRead++;
    return { day, d, chapters: ch, level: ch <= 0 ? 0 : ch >= max / 2 ? 2 : 1, isToday: d === today, isFuture: d > today };
  });
  const todayYm = today.slice(0, 7);
  const elapsed = ym === todayYm ? Number(today.slice(8)) : count;
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
  return {
    ym, lead, cells, daysRead,
    label: parseDay(first).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    chPerDay: Math.round((Math.max(0, net) / elapsed) * 10) / 10,
    prevYm: minYm && ym > minYm ? shift(-1) : null,
    nextYm: ym < todayYm ? shift(1) : null,
  };
}

/* ---------------- Charts: aggregation ---------------- */
export const MEASURES = [['chapters', 'Chapters'], ['words', 'Words'], ['time', 'Reading time'], ['novels', 'Novels']];
export const GROUPS = [['novel', 'Novel'], ['source', 'Source'], ['tag', 'Tag'], ['status', 'Status'], ['author', 'Author'], ['rating', 'Rating'], ['month', 'Month'], ['weekday', 'Weekday']];
export const BUILTIN_CHART = { id: null, name: '', nameEdited: false, measure: 'chapters', groupBy: 'novel', period: 'month', from: null, to: null, filters: { status: [], source: [], tag: [] }, type: 'bar' };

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

export function chartName(spec) {
  const label = (list, k) => list.find(([id]) => id === k)?.[1] ?? k;
  let when = label(PERIODS, spec.period);
  if (spec.period === 'custom') {
    const [from, to] = rangeFor(spec, dayStr(), null);
    const f = (s) => parseDay(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    when = `${f(from)} – ${f(to)}`;
  }
  return `${label(MEASURES, spec.measure)} by ${label(GROUPS, spec.groupBy).toLowerCase()} · ${when}`;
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
    case 'novel': return [{ key: n.id, label: n.title }];
    case 'source': { const s = n.source || 'Other'; return [{ key: s, label: s }]; }
    case 'tag': {
      const sel = spec.filters?.tag || [];
      const tags = (n.tags || []).filter((t) => !sel.length || sel.includes(t));
      return (tags.length ? tags : ['Untagged']).map((t) => ({ key: t, label: t }));
    }
    case 'status': return [{ key: n.status, label: statusLabel?.[n.status] || n.status }];
    case 'author': { const a = n.author || 'Unknown'; return [{ key: a, label: a }]; }
    case 'rating': { const r = n.rating || 0; return [{ key: r, label: r ? '★'.repeat(r) : 'Unrated' }]; }
    case 'month': return [{ key: l.day.slice(0, 7) }];
    default: return [{ key: WEEKDAYS[(parseDay(l.day).getDay() + 6) % 7] }];
  }
}

function measure(m, perNovel) {
  const ids = Object.keys(perNovel);
  if (m === 'novels') return ids.filter((id) => perNovel[id].ch > 0).length;
  const words = ids.reduce((s, id) => s + perNovel[id].ch * perNovel[id].wpc, 0);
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

// ctx = { novels, logs, defaultWpc, today, statusLabel }. Returns [{ key, label, value }].
export function aggregate(spec, ctx) {
  const byId = Object.fromEntries(ctx.novels.map((n) => [n.id, n]));
  const [from, to] = rangeFor(spec, ctx.today, firstLogDay(ctx.logs));
  const groups = new Map(); // key -> { label, perNovel: { id: { ch, wpc } } }
  for (const l of selectLogs(spec, ctx.logs, from, to)) {
    const n = byId[l.novelId];
    if (!n || !passesFilters(n, spec.filters)) continue;
    for (const { key, label } of groupsOf(spec, n, l, ctx.statusLabel)) {
      const g = groups.get(key) || groups.set(key, { label, perNovel: {} }).get(key);
      (g.perNovel[n.id] ||= { ch: 0, wpc: n.wpc || ctx.defaultWpc }).ch += l.chapters;
    }
  }
  const valueOf = (key) => measure(spec.measure, groups.get(key)?.perNovel || {});

  if (spec.groupBy === 'month') {
    if (!groups.size) return [];
    return monthKeys(from, to).map((key) => ({ key, label: monthLabel(key), value: Math.max(0, valueOf(key)) }));
  }
  if (spec.groupBy === 'weekday') {
    if (!groups.size) return [];
    return WEEKDAYS.map((key) => ({ key, label: key, value: valueOf(key) }));
  }
  const list = [...groups].map(([key, g]) => ({ key, label: g.label, value: valueOf(key) })).filter((g) => g.value > 0)
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  return fold(list, FOLD_AT[spec.type] ?? FOLD_AT.bar);
}
