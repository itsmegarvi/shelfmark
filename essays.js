// Pure helpers for essays/blogs, highlights and share-target parsing. No DOM, no storage.

const NOISE = (k) => /^utm_/i.test(k) || /^(fbclid|gclid|ref)$/i.test(k);

// Comparison key for a URL: no protocol, no www., no trailing slash, no tracking params, no fragment.
export const normUrl = (u) => {
  let url;
  try { url = new URL(String(u || '').trim()); } catch { return ''; }
  if (!/^https?:$/.test(url.protocol)) return '';
  const host = url.host.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  const q = [...url.searchParams].filter(([k]) => !NOISE(k))
    .map(([k, v]) => (v === '' ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)).join('&');
  return host + path + (q ? '?' + q : '');
};

const wordCount = (s) => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;

// Trailing punctuation is not part of a URL; a closing ")" only is when the URL's own parentheses are unbalanced.
const trimUrl = (u) => {
  for (;;) {
    const t = /\)$/.test(u) && (u.match(/\)/g) || []).length > (u.match(/\(/g) || []).length ? u.slice(0, -1) : u.replace(/[\].,;!?'"]+$/, '');
    if (t === u) return u;
    u = t;
  }
};

// Android share-target payload -> what to create.
export const parseShare = ({ title, text, url } = {}) => {
  const t = String(title || '').trim();
  const raw = String(text || '');
  // Chrome appends the page URL at the end, so the last link is the page; earlier ones belong to the quote.
  const all = [...raw.matchAll(/https?:\/\/\S+/g)];
  const last = all.length ? all[all.length - 1] : null;
  const foundUrl = last ? trimUrl(last[0]) : '';
  const given = String(url || '').trim();
  const u = given || foundUrl;
  // Only the page URL comes out of the text; the title is stripped just to classify the share.
  const strip = last && (!given || normUrl(given) === normUrl(foundUrl));
  const cut = strip ? raw.slice(0, last.index) + ' ' + raw.slice(last.index + foundUrl.length) : raw;
  const body = cut
    .replace(/\(\s*\)|\[\s*\]/g, ' ').replace(/[ \t]+([.,;:!?])/g, '$1').replace(/[ \t]+/g, ' ')
    .replace(/ ?\r?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const flat = body.replace(/\s+/g, ' ');
  const rest = t ? flat.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ') : flat;
  if (wordCount(rest) >= 3) return { kind: 'highlight', url: u || null, text: body, title: t };
  if (u) return { kind: 'essay', url: u, text: '', title: t };
  return { kind: 'none', url: null, text: '', title: t };
};

// Source / Tag options for the chart editor: the novels' values plus live essays' sites and tags, deduplicated and sorted.
export const essayFilterOptions = (essays) => {
  const sort = (a) => [...new Set(a)].sort((x, y) => x.localeCompare(y));
  const ls = essays.filter(live);
  return { sites: sort(ls.map((e) => e.site).filter(Boolean)), tags: sort(ls.flatMap((e) => e.tags || [])) };
};

// Earliest YYYY-MM among the first non-backfill log day and essay read days (null if none).
export const earliestReadYm = (firstLog, essays) => {
  const days = [firstLog, ...essays.filter((e) => live(e) && e.status === 'read' && e.readDay).map((e) => e.readDay)].filter(Boolean).sort();
  return days.length ? days[0].slice(0, 7) : null;
};

// Local-day string; kept here so essays.js imports nothing (stats.js imports this file).
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const live = (o) => !o.deleted;

// What to do with a parsed share, given the current essays: a pure decision, the DOM flow just executes it.
// none | open (essayId: already saved) | create | highlight (essayId) | create-highlight | unlinked
export const planShare = (share, essays) => {
  if (share.kind === 'none') return { action: 'none' };
  const key = normUrl(share.url);
  const hit = key && essays.find((e) => live(e) && normUrl(e.url) === key);
  if (share.kind === 'essay') return hit ? { action: 'open', essayId: hit.id } : { action: 'create' };
  if (hit) return { action: 'highlight', essayId: hit.id };
  return share.url ? { action: 'create-highlight' } : { action: 'unlinked' };
};

// One entry per live essay that has been read: feeds the shared stats.
export const essayReads = (essays) => essays
  .filter((e) => live(e) && e.status === 'read' && e.readDay)
  .map((e) => ({ essayId: e.id, day: e.readDay, words: e.words || 0 }));

// Deleting an essay unlinks (never deletes) its live highlights. New objects; the input is untouched.
export const unlinkHighlights = (highlights, essayId) => highlights
  .filter((h) => live(h) && h.essayId === essayId)
  .map((h) => ({ ...h, essayId: null }));

// Undo of the above: point the given highlights back at the essay.
export const relinkHighlights = (highlights, ids, essayId) => highlights
  .filter((h) => ids.includes(h.id))
  .map((h) => ({ ...h, essayId }));

export const newEssay = ({ url, title, author, site, words } = {}, now = Date.now()) => ({
  url: url || '', title: title || '', author: author || '',
  site: site || (() => { try { return new URL(url).host.toLowerCase().replace(/^www\./, ''); } catch { return ''; } })(),
  words: words ?? null, tags: [], notes: '',
  status: 'toread', readDay: null, fav: false, favAt: null,
  addedAt: now, createdAt: now, updatedAt: now,
});

export const showEssaysIntro = (settings, essaysCount) => !(settings && settings.essaysIntroSeen) && essaysCount === 0;

// Chapters, essays and words per day. Chapters are net over non-backfill logs; words = chapters x wpc + essay words.
// wpcOf(novelId) -> words per chapter.
export const perDayReading = (logs, essays, wpcOf) => {
  const out = {};
  const at = (day) => (out[day] ||= { chapters: 0, essays: 0, words: 0 });
  for (const l of logs) if (!l.backfill) { const e = at(l.day); e.chapters += l.chapters; e.words += l.chapters * wpcOf(l.novelId); }
  for (const r of essayReads(essays)) { const e = at(r.day); e.essays++; e.words += r.words; }
  return out;
};

// 1 when the day has a net chapter or an essay read, else 0. Feeds streakInfo / weekStrip.
export const readingDays = (rich) => Object.fromEntries(Object.entries(rich).map(([d, v]) => [d, v.chapters > 0 || v.essays > 0 ? 1 : 0]));

// Minutes to read at 250 wpm, rounded up; null when the length is unknown.
export const readMinutes = (words) => (words > 0 ? Math.ceil(words / 250) : null);

// Search on the Essays side. q is already lower-cased; texts are the essay's highlight texts.
export const essayMatches = (e, q, texts = []) => !q
  || [e.title, e.author, e.site, ...(e.tags || []), ...texts].join(' ').toLowerCase().includes(q);

// Newest first: by readDay on the Read chip, by addedAt otherwise. Returns a new array.
export const sortEssays = (list, chip) => [...list].sort(chip === 'read'
  ? (a, b) => String(b.readDay || '').localeCompare(String(a.readDay || '')) || (b.addedAt || 0) - (a.addedAt || 0)
  : (a, b) => (b.addedAt || 0) - (a.addedAt || 0));

// Search on the Highlights chip. q is already lower-cased; matches the quote, the note and the essay's title.
export const highlightMatches = (h, q, essayTitle = '') => !q
  || [h.text, h.note, essayTitle].filter(Boolean).join(' ').toLowerCase().includes(q);

// Newest first. Returns a new array.
export const sortHighlights = (list) => [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

// Essay side of the Recap for the inclusive day range [from, to]. read: newest readDay first.
export const essayRecap = (essays, highlights, from, to) => {
  const inR = (d) => d >= from && d <= to;
  const read = essays.filter((e) => live(e) && e.status === 'read' && e.readDay && inR(e.readDay))
    .sort((a, b) => b.readDay.localeCompare(a.readDay) || (b.addedAt || 0) - (a.addedAt || 0));
  const bySite = {}, tags = {};
  let words = 0;
  for (const e of read) {
    words += e.words || 0;
    if (e.site) bySite[e.site] = (bySite[e.site] || 0) + (e.words || 0);
    for (const t of e.tags || []) tags[t] = (tags[t] || 0) + 1;
  }
  const favAdded = essays.filter((e) => live(e) && e.favAt && inR(dayOf(new Date(e.favAt)))).length;
  const highlightsSaved = highlights.filter((h) => live(h) && h.createdAt && inR(dayOf(new Date(h.createdAt)))).length;
  return { read, count: read.length, words, favAdded, highlightsSaved, bySite, tags };
};

// Log tab rows: chapter logs plus read essays, newest day first, then newest timestamp first
// (createdAt for logs, updatedAt for essays). Logs are passed in already filtered.
export const historyRows = (logs, essays) => [
  ...logs.map((l) => ({ kind: 'log', day: l.day, sortKey: l.createdAt, id: l.id })),
  ...essays.filter((e) => live(e) && e.status === 'read' && e.readDay)
    .map((e) => ({ kind: 'essay', day: e.readDay, sortKey: e.updatedAt || 0, id: e.id })),
].sort((a, b) => b.day.localeCompare(a.day) || b.sortKey - a.sortKey);
