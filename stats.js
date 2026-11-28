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
