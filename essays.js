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

// ---- Novel share routing ----

export const SOURCE_HINTS = [
  [/asura/i, 'AsuraNovels'],
  [/webnovel\.com/i, 'WebNovel'],
  [/lightwebnovel|lightnovel|novelreads/i, 'LightWebNovelReads'],
  [/archiveofourown|(^|\.)ao3\./i, 'AO3'],
  [/novelcodex/i, 'NovelCodex'],
  [/wuxiaworld/i, 'WuxiaWorld'],
  [/royalroad/i, 'Royal Road'],
  [/scribblehub/i, 'ScribbleHub'],
];

export function detectSource(url, hints = SOURCE_HINTS) {
  if (!url) return null;
  let host;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  const hit = hints.find(([re]) => re.test(host));
  if (hit) return hit[1];
  // Unknown site → name it after the domain, e.g. www.novelfire.net → "Novelfire"
  const core = host.replace(/^(www|m|read)\./, '').split('.').slice(0, -1).join('.') || host;
  return core.charAt(0).toUpperCase() + core.slice(1);
}

const hostOf = (u) => normUrl(u).split(/[/?]/)[0];
const pathSegs = (u) => { const k = normUrl(u).split('?')[0]; return k ? k.split('/').slice(1) : []; };
const pathOf = (u) => { try { return new URL(String(u || '').trim()).pathname; } catch { return ''; } };

// Chapter number from a share: title, then short text (sure), then URL slug (sure), then a /chapter/N segment (unsure).
export const chapterFromShare = ({ title, text, url, kind } = {}) => {
  const word = /\b(?:chapter|chap|ch|episode|ep)\.?\s*#?\s*(\d{1,5})\b/i;
  // A highlight's text is the reader's selected passage, not a page title: never scan it.
  const t = word.exec(String(title || '')) || (kind === 'highlight' ? null : word.exec(String(text || '').slice(0, 200)));
  if (t) return { n: +t[1], sure: true };
  const path = pathOf(url);
  const slug = /(?<![a-z])(?:chapter|chap|ch|episode|ep)[-_](\d{1,5})(?:\b|[-_])/i.exec(path);
  if (slug) return { n: +slug[1], sure: true };
  const seg = /\/(?:chapter|chapters|c)\/(\d{1,5})(?:\/|$)/i.exec(path);
  return seg ? { n: +seg[1], sure: false } : null;
};

const isPrefix = (p, k) => !!p && (k === p || k.startsWith(p + '/') || k.startsWith(p + '?'));

// The live novel whose page URL (or remembered share key) is the longest path-boundary prefix of the URL.
export const matchNovel = (url, novels) => {
  const key = normUrl(url);
  if (!key) return null;
  let best = null;
  let bestLen = 0;
  for (const n of novels || []) {
    if (!live(n)) continue;
    for (const p of [normUrl(n.url), ...(n.shareKeys || [])]) {
      if (isPrefix(p, key) && p.length > bestLen) { best = n; bestLen = p.length; }
    }
  }
  return best;
};

// Is this a web-novel site: a known host, a source the user tracks, or the host of a live novel?
export const novelSite = (url, { novels = [], sources = [], hints = SOURCE_HINTS } = {}) => {
  const host = hostOf(url);
  if (!host) return false;
  if (hints.some(([re]) => re.test(host))) return true;
  if (sources.includes(detectSource(url, hints))) return true;
  return novels.some((n) => live(n) && hostOf(n.url) === host);
};

const CHAPTERISH = /^(chapter|chapters|chap|ch|c|episode|ep)([-_]?\d+)?$/i;

// Novel-level key to remember for a chapter URL: the segments before the chapter part (null if none remain).
export const shareKeyFor = (url) => {
  const segs = pathSegs(url);
  let i = segs.findIndex((s) => CHAPTERISH.test(s) || /^chapter-/i.test(s));
  // No chapter-like segment: drop the last one, but only keep a key with 2+ segments (site.com/novel is too broad).
  if (i < 0) { i = segs.length - 1; if (i < 2) return null; }
  if (i < 1) return null;
  const kept = segs.slice(0, i);
  if (/^\d+$/.test(kept[kept.length - 1])) return null; // a date or ID-only tail (…/2024/05) matches other novels
  return hostOf(url) + '/' + kept.join('/');
};

const STATUS_ORDER = ['reading', 'planned', 'onhold', 'completed', 'dropped'];
const statusRank = (n) => { const i = STATUS_ORDER.indexOf(n.status); return i < 0 ? STATUS_ORDER.length : i; };
const byRecent = (a, b) => statusRank(a) - statusRank(b) || (b.lastReadAt || 0) - (a.lastReadAt || 0);

// Every live novel in picker order (status, then recency): the picker's "Show all novels" list.
export const allNovelIds = (novels) => (novels || []).filter(live).sort(byRecent).map((n) => n.id);

// What a share means for one specific novel: log | ahead | confirm | landing. Thresholds live here only.
export const planForNovel = (share, novel) => {
  const ch = chapterFromShare(share);
  const read = novel.chaptersRead || 0;
  if (!ch) return normUrl(share.url) === normUrl(novel.url)
    ? { action: 'landing', novelId: novel.id }
    : { action: 'confirm', novelId: novel.id, n: null };
  const within = ch.n <= read + 50 && (!novel.totalChapters || ch.n <= novel.totalChapters);
  if (ch.sure && ch.n <= read) return { action: 'ahead', novelId: novel.id, n: ch.n };
  if (ch.sure && within) return { action: 'log', novelId: novel.id, n: ch.n };
  // An unsure number outside read < n <= read + 50 (an ID like /chapter/45678) must not be pre-filled.
  if (!ch.sure && !(ch.n > read && within)) return { action: 'confirm', novelId: novel.id, n: null };
  return { action: 'confirm', novelId: novel.id, n: ch.n };
};

// What a share means for the library: a pure decision; the DOM flow just executes it.
// log | ahead | confirm | landing | pick | essay
export const planNovelShare = (share, { novels = [], sources = [], hints = SOURCE_HINTS } = {}) => {
  const novel = matchNovel(share.url, novels);
  if (novel) return planForNovel(share, novel);
  if (!novelSite(share.url, { novels, sources, hints })) return { action: 'essay' };
  const source = detectSource(share.url, hints);
  const liveNovels = novels.filter(live);
  let cands = liveNovels.filter((n) => n.source === source);
  if (!cands.length) cands = liveNovels.filter((n) => n.status === 'reading');
  return { action: 'pick', source, candidates: cands.sort(byRecent).map((n) => n.id) };
};
