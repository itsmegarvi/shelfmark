import { firebaseConfig as fileConfig } from './firebase-config.js';
import { SOURCE_HINTS, allNovelIds, planNovelShare, planForNovel, chapterFromShare, shareKeyFor, detectSource, essayFilterOptions, earliestReadYm, showEssaysIntro, perDayReading, readingDays, essayRecap, normUrl, parseShare, planShare, newEssay, unlinkHighlights, relinkHighlights, readMinutes, essayMatches, sortEssays, highlightMatches, sortHighlights, historyRows } from './essays.js';
import { filterOptions, distinctOrders, toggleIn, collectTags, MEASURES, GROUPS, aggregate, chartHtml, formatValue, piePalette, liveCharts, effectiveDefault, nextOrder, chartName, periodLabel, BUILTIN_CHART, esc, pad, dayStr, parseDay, addDays, daysBetween, num, compact, PERIODS, hbars, perDayChapters, streakInfo, firstLogDay, rangeFor, weekStrip, streakNudge, monthCalendar, columnsSvg, seedStarters, mergeByUpdatedAt, isSupportedChart } from './stats.js';

/* Firebase config: file → setup link (#setup=…) → pasted in Settings (localStorage) */
const CFG_KEY = 'shelfmark:fbconfig';
function parseConfig(text) {
  if (!text) return null;
  try { const j = JSON.parse(text); if (j.apiKey) return j; } catch {}
  const out = {};
  for (const m of text.matchAll(/["']?(\w+)["']?\s*:\s*["']([^"']+)["']/g)) out[m[1]] = m[2];
  return out.apiKey && out.projectId ? out : null;
}
/* Setup link: #setup=<base64 config>&fetcher=<worker url>. Either part is optional. */
let pendingFetcher = null;
function loadConfig() {
  const m = location.hash.match(/setup=([^&]+)/);
  const f = location.hash.match(/fetcher=([^&]+)/);
  if (f) { try { pendingFetcher = decodeURIComponent(f[1]); } catch {} }
  if (m && !fileConfig?.apiKey) {
    try {
      const c = JSON.parse(decodeURIComponent(escape(atob(decodeURIComponent(m[1])))));
      if (c.apiKey) localStorage.setItem(CFG_KEY, JSON.stringify(c));
    } catch {}
  }
  if (m || f) history.replaceState(null, '', location.pathname + location.search);
  if (fileConfig?.apiKey) return fileConfig;
  try { return JSON.parse(localStorage.getItem(CFG_KEY)) || null; } catch { return null; }
}
const firebaseConfig = loadConfig();

const VERSION = '1.8.0';
const LS_KEY = 'shelfmark:v1';
const FIREBASE_V = '10.12.2';
const DEFAULT_SOURCES = ['AsuraNovels', 'WebNovel', 'LightWebNovelReads', 'NovelCodex', 'WuxiaWorld', 'AO3', 'Royal Road', 'ScribbleHub', 'Other'];
const STATUSES = [
  ['reading', 'Reading'], ['planned', 'Plan to read'], ['completed', 'Completed'],
  ['onhold', 'On hold'], ['dropped', 'Dropped'],
];
const STATUS_LABEL = Object.fromEntries(STATUSES);
// Theme colours: [light-mode shade, dark-mode shade]
const ACCENTS = {
  orange: ['#c2410c', '#fb923c'], rose: ['#be123c', '#fb7185'], violet: ['#6d28d9', '#a78bfa'],
  blue: ['#1d4ed8', '#60a5fa'], teal: ['#0f766e', '#2dd4bf'], green: ['#15803d', '#4ade80'], gold: ['#a16207', '#facc15'],
};
const darkMQ = matchMedia('(prefers-color-scheme: dark)');
function applyAccent() {
  const [light, dark] = ACCENTS[state.settings.accent] || ACCENTS.orange;
  const isDark = darkMQ.matches;
  const root = document.documentElement.style;
  root.setProperty('--accent', isDark ? dark : light);
  root.setProperty('--accent-ink', isDark ? '#14161c' : '#ffffff');
  root.setProperty('--bar', isDark ? dark : light);
}
darkMQ.addEventListener?.('change', () => { applyAccent(); render(); });
const KINDS = ['novels', 'logs', 'charts', 'essays', 'highlights'];

/* ---------------- utils ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const int = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : null; };
const clean = (o) => JSON.parse(JSON.stringify(o));
const prettyDay = (s) => parseDay(s).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: s.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric' });

/* ---------------- state ---------------- */
let state = load();
function load() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_KEY));
    if (s && s.novels && s.logs) {
      s.settings = { defaultWpc: 2000, sources: DEFAULT_SOURCES, updatedAt: 0, fetcherUrl: '', sampleSize: 20, ...(s.settings || {}) };
      for (const src of ['NovelCodex', 'WuxiaWorld']) if (!s.settings.sources.includes(src)) s.settings.sources = [...s.settings.sources.filter((x) => x !== 'Other'), src, 'Other'];
      s.charts ||= {};
      s.essays ||= {};
      s.highlights ||= {};
      return s;
    }
  } catch {}
  return { novels: {}, logs: {}, charts: {}, essays: {}, highlights: {}, settings: { defaultWpc: 2000, sources: DEFAULT_SOURCES, updatedAt: 0 } };
}
function persist() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
  catch (e) { toast('Could not save locally: ' + e.message); }
}
const novels = () => Object.values(state.novels).filter((n) => !n.deleted);
const logs = () => Object.values(state.logs).filter((l) => !l.deleted && state.novels[l.novelId] && !state.novels[l.novelId].deleted);
const wpcOf = (n) => n?.wpc || state.settings.defaultWpc || 2000;
const wordsOf = (l) => l.chapters * wpcOf(state.novels[l.novelId]);

function put(kind, obj, { silent } = {}) {
  obj.updatedAt = Date.now();
  state[kind][obj.id] = obj;
  persist();
  cloudPut(kind, obj);
  if (!silent) render();
}
function putSettings(patch) {
  state.settings = { ...state.settings, ...patch, updatedAt: Date.now() };
  persist();
  cloudPutSettings();
  render();
}

/* ---------------- domain actions ---------------- */
function logChapters(novelId, delta, day = dayStr(), { backfill = false } = {}) {
  const n = state.novels[novelId];
  if (!n || !delta) return null;
  if (delta > 0 && n.totalChapters) delta = Math.min(delta, n.totalChapters - (n.chaptersRead || 0));
  if (!delta) return null;
  const before = { ...n };
  const log = { id: newId(), novelId, day, chapters: delta, backfill, createdAt: Date.now() };
  put('logs', log, { silent: true });
  const upd = { ...n, chaptersRead: Math.max(0, (n.chaptersRead || 0) + delta) };
  if (!backfill) upd.lastReadAt = Date.now();
  if (delta > 0 && !upd.startedAt) upd.startedAt = day;
  if (delta > 0 && (upd.status === 'planned' || upd.status === 'onhold')) upd.status = 'reading';
  if (upd.totalChapters && upd.chaptersRead >= upd.totalChapters && upd.status === 'reading') {
    upd.status = 'completed';
    upd.finishedAt = upd.finishedAt || day;
  }
  put('novels', upd);
  return { log, before };
}
function undoLog(res) {
  if (!res) return;
  put('logs', { ...state.logs[res.log.id], deleted: true }, { silent: true });
  put('novels', { ...state.novels[res.before.id], chaptersRead: res.before.chaptersRead, status: res.before.status, finishedAt: res.before.finishedAt ?? null, startedAt: res.before.startedAt ?? null, lastReadAt: res.before.lastReadAt ?? null });
}
function deleteLog(id) {
  const l = state.logs[id];
  if (!l) return;
  const n = state.novels[l.novelId];
  put('logs', { ...l, deleted: true }, { silent: true });
  if (n) put('novels', { ...n, chaptersRead: Math.max(0, (n.chaptersRead || 0) - l.chapters) }, { silent: true });
  render();
}
function deleteNovel(id) {
  const n = state.novels[id];
  if (!n) return;
  Object.values(state.logs).filter((l) => l.novelId === id && !l.deleted).forEach((l) => put('logs', { ...l, deleted: true }, { silent: true }));
  put('novels', { ...n, deleted: true });
}

/* ---------------- UI: navigation ---------------- */
let currentView = 'library';
function show(view) {
  currentView = view;
  if (view === 'charts') chartTopId = null;
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  $('#fab').classList.toggle('hidden', view !== 'library');
  render();
  window.scrollTo({ top: 0 });
}
$$('.tabbar button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-action="add"]')) addForSide();
  if (e.target.closest('[data-close]')) e.target.closest('dialog').close();
});
$$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d) d.close(); }));

let toastTimer;
function toast(msg, actions) {
  const list = (Array.isArray(actions) ? actions : actions ? [actions] : []).filter(Boolean);
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>`;
  for (const action of list) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.onclick = () => { t.classList.remove('show'); hideToastLayer(t); action.fn(); };
    t.appendChild(b);
  }
  t.classList.add('show');
  // A manual popover lives in the top layer, so the toast shows above an open modal sheet. A modal dialog
  // makes everything outside it inert, so the toast is moved inside the open dialog to keep Undo clickable.
  // Re-showing it re-raises it above a dialog opened after it. Falls back to the plain fixed toast.
  try {
    if (t.matches(':popover-open')) t.hidePopover();
    const host = [...document.querySelectorAll('dialog[open]')].pop() || document.body;
    if (t.parentElement !== host) host.appendChild(t);
    t.showPopover();
  } catch { /* no popover support */ }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); hideToastLayer(t); }, list.length ? 5000 : 2600);
}
function hideToastLayer(t) {
  try { if (t.matches(':popover-open')) t.hidePopover(); } catch { /* no popover support */ }
}

/* ---------------- Library ---------------- */
const lib = { status: 'reading', source: 'all', q: '', sort: 'updated' };
let libSide = (() => { try { return localStorage.getItem('shelfmark:libSide') === 'essays' ? 'essays' : 'novels'; } catch { return 'novels'; } })();
let essayChip = 'toread';
function setLibSide(side, { stamp = true } = {}) {
  libSide = side === 'essays' ? 'essays' : 'novels';
  try { localStorage.setItem('shelfmark:libSide', libSide); } catch {}
  // Opening the Essays side counts as discovering it. Stamped here, on the user action, never during render.
  // The share flow passes stamp:false: it runs at boot, and a fresh settings.updatedAt would beat newer cloud settings.
  if (stamp && libSide === 'essays' && !state.settings.essaysIntroSeen) putSettings({ essaysIntroSeen: true });
  renderLibrary();
}
// The + button (and the empty-state buttons) add whatever the current side shows.
function addForSide() {
  if (libSide === 'essays') { if (essayChip === 'highlights') openHighlight(null); else openEssay(null); }
  else openNovel();
}
$('#essaysIntro').addEventListener('click', (e) => {
  const b = e.target.closest('[data-intro]');
  if (!b) return;
  if (b.dataset.intro === 'try') setLibSide('essays'); // stamps essaysIntroSeen
  else putSettings({ essaysIntroSeen: true });
});
$('#libSwitch').addEventListener('click', (e) => { const b = e.target.closest('[data-side]'); if (b) setLibSide(b.dataset.side); });
$('#search').addEventListener('input', (e) => { lib.q = e.target.value.trim().toLowerCase(); renderLibrary(); });
$('#sort').addEventListener('change', (e) => { lib.sort = e.target.value; renderLibrary(); });

const richDays = (ls) => perDayReading(ls, Object.values(state.essays || {}), (id) => wpcOf(state.novels[id]));

function renderStreakCard() {
  const card = $('#streakCard'), list = novels();
  card.classList.toggle('hidden', !list.length);
  if (!list.length) return;
  const today = dayStr(), rich = richDays(logs()), perDay = readingDays(rich);
  const info = streakInfo(perDay, today), nudge = streakNudge({ ...info, chaptersToday: Math.max(0, rich[today]?.chapters || 0), essaysToday: rich[today]?.essays || 0, hasEssays: hasEssays() });
  card.setAttribute('aria-label', `Reading streak: ${info.current} ${info.current === 1 ? 'day' : 'days'}. Open calendar`);
  card.innerHTML = `
    <span class="streak-row"><span><span class="streak-big">🔥 ${info.current}</span> <span class="streak-meta">day streak</span></span><span class="streak-meta">Best ${info.best} ›</span></span>
    <span class="week-strip">${weekStrip(perDay, today).map((d) => `<span class="${d.state}"><i></i>${d.letter}</span>`).join('')}</span>
    <span class="streak-nudge ${nudge.tone}">${esc(nudge.text)}</span>`;
}

function openStreakSheet(ym) {
  const all = logs(), today = dayStr(), rich = richDays(all);
  const info = streakInfo(readingDays(rich), today), nudge = streakNudge({ ...info, chaptersToday: Math.max(0, rich[today]?.chapters || 0), essaysToday: rich[today]?.essays || 0, hasEssays: hasEssays() });
  const cal = monthCalendar(rich, ym, today, earliestReadYm(firstLogDay(all), liveEssays()));
  $('#streakTitle').textContent = `🔥 ${info.current} day streak`;
  const cells = cal.cells.map((c) => {
    if (c.isFuture) return '<span class="future"></span>';
    const title = `${new Date(c.d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}: ${[c.chapters > 0 || !c.essays ? `${c.chapters} chapter${c.chapters === 1 ? '' : 's'}` : '', c.essays > 0 ? `${c.essays} essay${c.essays === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}`;
    return `<span class="${[c.level ? 'l' + c.level : '', c.isToday ? 'today' : ''].filter(Boolean).join(' ')}" title="${esc(title)}">${c.day}</span>`;
  });
  $('#streakBody').innerHTML = `
    <div class="streak-nudge ${nudge.tone}">${esc(nudge.text)}</div>
    <div class="cal-nav">
      <button type="button" class="ghost small" data-ym="${cal.prevYm || ''}" aria-label="Previous month" ${cal.prevYm ? '' : 'disabled'}>‹</button>
      <b>${esc(cal.label)}</b>
      <button type="button" class="ghost small" data-ym="${cal.nextYm || ''}" aria-label="Next month" ${cal.nextYm ? '' : 'disabled'}>›</button>
    </div>
    <div class="cal">${[...'MTWTFSS'].map((l) => `<em>${l}</em>`).join('')}${'<span class="pad"></span>'.repeat(cal.lead)}${cells.join('')}</div>
    <div class="stats">
      <div class="stat"><b>${info.best}</b><span>best streak</span></div>
      <div class="stat"><b>${cal.daysRead}</b><span>days read</span></div>
      <div class="stat"><b>${num(cal.wordsPerDay)}</b><span>words / day</span></div>
    </div>`;
  const dlg = $('#streakDialog');
  if (!dlg.open) dlg.showModal();
}
$('#streakCard').addEventListener('click', () => openStreakSheet(dayStr().slice(0, 7)));
$('#streakBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ym]');
  if (b && b.dataset.ym) openStreakSheet(b.dataset.ym);
});

function renderLibrary() {
  const ess = libSide === 'essays';
  $$('#libSwitch button').forEach((b) => { const on = b.dataset.side === libSide; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  $('#novelsPane').hidden = ess;
  $('#essaysPane').hidden = !ess;
  $('#streakCard').hidden = ess;
  $('#essaysIntro').classList.toggle('hidden', ess || !showEssaysIntro(state.settings, liveEssays().length));
  $('#sort').hidden = ess;
  $('#search').placeholder = ess ? 'Search title, author, site, tag, highlight…' : 'Search title, author, tag…';
  $('#fab').setAttribute('aria-label', ess ? 'Add essay' : 'Add novel');
  if (ess) return renderEssays();
  renderStreakCard();
  const all = novels();
  const statusCounts = { all: all.length };
  all.forEach((n) => (statusCounts[n.status] = (statusCounts[n.status] || 0) + 1));
  $('#statusChips').innerHTML = [['all', 'All'], ...STATUSES]
    .map(([k, label]) => `<button class="chip ${lib.status === k ? 'active' : ''}" data-status="${k}">${label}<span class="n">${statusCounts[k] || 0}</span></button>`).join('');
  $$('#statusChips .chip').forEach((c) => (c.onclick = () => { lib.status = c.dataset.status; renderLibrary(); }));

  const srcs = [...new Set(all.map((n) => n.source).filter(Boolean))];
  $('#sourceChips').classList.toggle('hidden', srcs.length < 2);
  if (!srcs.includes(lib.source)) lib.source = 'all';
  $('#sourceChips').innerHTML = ['all', ...srcs]
    .map((s) => `<button class="chip ${lib.source === s ? 'active' : ''}" data-source="${esc(s)}">${s === 'all' ? 'All sources' : esc(s)}</button>`).join('');
  $$('#sourceChips .chip').forEach((c) => (c.onclick = () => { lib.source = c.dataset.source; renderLibrary(); }));

  let list = all.filter((n) =>
    (lib.status === 'all' || n.status === lib.status) &&
    (lib.source === 'all' || n.source === lib.source) &&
    (!lib.q || [n.title, n.author, n.source, ...(n.tags || [])].join(' ').toLowerCase().includes(lib.q)));
  const pct = (n) => (n.totalChapters ? n.chaptersRead / n.totalChapters : -1);
  const sorters = {
    updated: (a, b) => (b.lastReadAt || b.updatedAt || 0) - (a.lastReadAt || a.updatedAt || 0),
    title: (a, b) => a.title.localeCompare(b.title),
    progress: (a, b) => pct(b) - pct(a),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0),
  };
  list.sort(sorters[lib.sort]);

  $('#emptyLib').classList.toggle('hidden', all.length > 0);
  $('#novelList').innerHTML = list.length || !all.length ? list.map(novelCard).join('')
    : `<li class="empty">Nothing here${lib.q ? ' for that search' : ''}.</li>`;
}
function novelCard(n) {
  const total = n.totalChapters;
  const p = total ? Math.min(100, (n.chaptersRead / total) * 100) : 0;
  const stars = n.rating ? '★'.repeat(n.rating) : '';
  const words = (n.chaptersRead || 0) * wpcOf(n);
  return `<li class="novel" data-id="${n.id}">
    <div class="novel-main" data-edit="${n.id}">
      ${n.cover ? `<img class="cover" src="${esc(n.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}
      <div class="nm-text">
      <h3 class="novel-title">${esc(n.title)}</h3>
      <div class="novel-meta">
        ${n.source ? `<span class="badge">${esc(n.source)}</span>` : ''}
        ${lib.status === 'all' ? `<span class="badge status ${n.status}">${STATUS_LABEL[n.status] || ''}</span>` : ''}
        ${n.author ? `<span>${esc(n.author)}</span>` : ''}
        ${stars ? `<span>${stars}</span>` : ''}
        ${n.url ? `<a class="link-out" href="${esc(n.url)}" target="_blank" rel="noopener" data-stop>Open ↗</a>` : ''}
      </div>
      ${n.pubStatus || n.wpcNote ? `<div class="pub">${[n.pubStatus && n.pubStatus[0].toUpperCase() + n.pubStatus.slice(1), n.wpcNote && '~' + num(n.wpc) + ' w/ch (' + n.wpcNote + ')'].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
      </div>
    </div>
    <div class="novel-actions">
      <div class="split">
        <button class="plus main" data-plus="${n.id}" aria-label="Plus one chapter">+1</button>
        <button class="plus caret" data-more="${n.id}" aria-label="Log several chapters" aria-haspopup="menu">▾</button>
      </div>
    </div>
    <div class="progress">
      <div class="track ${total ? '' : 'unknown'}"><i style="width:${p}%"></i></div>
      <span class="progress-text">Ch ${num(n.chaptersRead || 0)}${total ? ' / ' + num(total) : ''} · ${compact(words)} words</span>
    </div>
  </li>`;
}
$('#novelList').addEventListener('click', (e) => {
  if (e.target.closest('[data-stop]')) return;
  const plus = e.target.closest('[data-plus]');
  if (plus) {
    const res = logChapters(plus.dataset.plus, 1);
    if (!res) return toast('Already on the last chapter — update total chapters if more are out');
    toast(`+1 chapter · ${state.novels[plus.dataset.plus].title}`, { label: 'Undo', fn: () => undoLog(res) });
    return;
  }
  const more = e.target.closest('[data-more]');
  if (more) return openQuickMenu(more.dataset.more, more);
  const log = e.target.closest('[data-log]');
  if (log) return openLog(log.dataset.log);
  const ed = e.target.closest('[data-edit]');
  if (ed) openNovel(ed.dataset.edit);
});

/* ---------------- Quick-add menu (+N) ---------------- */
const QUICK = [2, 3, 5, 10, 15, 20, 25, 50];
const qm = document.createElement('div');
qm.className = 'quick-menu hidden';
qm.setAttribute('role', 'menu');
document.body.appendChild(qm);
function closeQuickMenu() { qm.classList.add('hidden'); qm.dataset.id = ''; }
function openQuickMenu(id, anchor) {
  if (qm.dataset.id === id && !qm.classList.contains('hidden')) return closeQuickMenu();
  const n = state.novels[id];
  const left = n.totalChapters ? n.totalChapters - (n.chaptersRead || 0) : Infinity;
  qm.dataset.id = id;
  qm.innerHTML = `<div class="qm-title">Chapters read</div>
    <div class="qm-grid">${QUICK.map((q) => `<button role="menuitem" data-q="${q}" ${q > left ? 'disabled' : ''}>+${q}</button>`).join('')}</div>
    <button class="qm-custom" role="menuitem" data-q="custom">Custom / up to chapter… / other date</button>`;
  qm.classList.remove('hidden');
  const r = anchor.getBoundingClientRect();
  const w = qm.offsetWidth, h = qm.offsetHeight;
  qm.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
  const below = r.bottom + 6 + h < window.innerHeight - 80;
  qm.style.top = (below ? r.bottom + 6 : r.top - h - 6) + window.scrollY + 'px';
}
qm.addEventListener('click', (e) => {
  const b = e.target.closest('[data-q]');
  if (!b || b.disabled) return;
  const id = qm.dataset.id;
  closeQuickMenu();
  if (b.dataset.q === 'custom') return openLog(id);
  const res = logChapters(id, int(b.dataset.q));
  if (!res) return toast('Already on the last chapter — update total chapters if more are out');
  toast(`+${res.log.chapters} chapters · ${state.novels[id].title}`, { label: 'Undo', fn: () => undoLog(res) });
});
document.addEventListener('click', (e) => { if (!e.target.closest('.quick-menu, [data-more]')) closeQuickMenu(); });
window.addEventListener('scroll', closeQuickMenu, { passive: true });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeQuickMenu(); });

/* ---------------- Scope switch (Recap + Charts) ---------------- */
let scope = (() => { try { const v = localStorage.getItem('shelfmark:scope'); return v === 'novels' || v === 'essays' ? v : 'all'; } catch { return 'all'; } })();
const liveEssays = () => Object.values(state.essays || {}).filter((e) => !e.deleted);
const hasEssays = () => liveEssays().length > 0;
const effScope = () => (hasEssays() ? scope : 'novels'); // with no essays the feature is invisible
const titlesOn = () => effScope() !== 'novels'; // Titles / Title labels
function renderScopeSwitch() {
  const on = hasEssays(), cur = effScope();
  $$('.scope-switch').forEach((box) => {
    box.classList.toggle('hidden', !on);
    $$('button', box).forEach((b) => { const a = b.dataset.scope === cur; b.classList.toggle('active', a); b.setAttribute('aria-pressed', String(a)); });
  });
}
$$('.scope-switch').forEach((box) => box.addEventListener('click', (e) => {
  const b = e.target.closest('[data-scope]');
  if (!b) return;
  scope = b.dataset.scope;
  try { localStorage.setItem('shelfmark:scope', scope); } catch {}
  if (currentView === 'recap') renderRecap(); else if (currentView === 'charts') renderCharts();
}));

/* ---------------- Charts ---------------- */
let chartTopId = null;
const chartCtx = () => ({ novels: novels(), logs: logs(), defaultWpc: state.settings.defaultWpc || 2000, today: dayStr(), statusLabel: STATUS_LABEL, scope: effScope(), essays: liveEssays() });
// One chart's markup. A Type chart needs the All scope; failures never take the screen down.
function safeChartHtml(c, ctx, colors, opts) {
  const note = (msg) => (opts?.mini ? `<div class="muted chart-empty">${msg}</div>` : `<div class="empty chart-empty">${msg}</div>`);
  if (!isSupportedChart(c)) return note('Needs a newer version of Shelfmark');
  if (c.groupBy === 'type' && ctx.scope !== 'all') return note('Switch to All to see this chart');
  if (ctx.scope === 'essays' && c.measure === 'chapters') return note("Essays don't have chapters — try Words or Titles");
  try { return chartHtml(c, aggregate(c, ctx), colors, { ...opts, titles: titlesOn() }); }
  catch (err) { console.error('chart render failed', c.id, err); return note("Couldn't draw this chart"); }
}
const chartColors = () => piePalette(ACCENTS, state.settings.accent || 'orange', darkMQ.matches);
// Customize sheet: edits a draft copy; nothing is stored until Save as new / Update.
let ccDraft = null, ccEditingId = null;
const ccChips = (items, isOn, attr) => items.map(([k, l]) => `<button type="button" class="chip ${isOn(k) ? 'active' : ''}" ${attr}="${esc(k)}">${esc(l)}</button>`).join('');
function ccRender({ keepName } = {}) {
  const d = ccDraft, dlg = $('#chartDialog');
  if (!d.nameEdited && !keepName) $('#ccName').value = chartName(d, dayStr(), { titles: titlesOn() });
  $('#ccPreview').innerHTML = safeChartHtml(d, chartCtx(), chartColors());
  const ti = titlesOn();
  $('#ccMeasure').innerHTML = ccChips(MEASURES.map(([k, l]) => [k, ti && k === 'novels' ? 'Titles' : l]), (k) => d.measure === k, 'data-v');
  // Type only splits the All scope; keep it listed if this chart already uses it
  $('#ccGroup').innerHTML = ccChips(GROUPS.filter(([k]) => k !== 'type' || effScope() === 'all' || d.groupBy === 'type').map(([k, l]) => [k, ti && k === 'novel' ? 'Title' : l]), (k) => d.groupBy === k, 'data-v');
  $('#ccPeriod').innerHTML = ccChips(PERIODS, (k) => d.period === k, 'data-v');
  $('#ccType').innerHTML = ccChips([['bar', 'Bar'], ['pie', 'Pie']], (k) => d.type === k, 'data-v');
  const pieChip = $('#ccType [data-v="pie"]'); // Month always draws columns, so Pie isn't offered for it
  if (pieChip) { pieChip.disabled = d.groupBy === 'month'; pieChip.title = pieChip.disabled ? 'Month is always drawn as columns' : ''; }
  $('#ccCustom').hidden = d.period !== 'custom';
  const tags = collectTags(novels());
  const eo = titlesOn() ? essayFilterOptions(liveEssays()) : { sites: [], tags: [] };
  const merge = (a, b) => [...new Set([...a, ...b])].sort((x, y) => x.localeCompare(y));
  const sources = titlesOn() ? merge(state.settings.sources, eo.sites) : state.settings.sources;
  const sets = { status: titlesOn() ? [...STATUSES, ['essay', 'Essay']] : STATUSES, source: sources.map((s) => [s, s]), tag: merge(tags, eo.tags).map((t) => [t, t]) };
  for (const [key, label] of [['status', 'Status'], ['source', 'Source'], ['tag', 'Tag']]) {
    const box = $('#cc' + label, dlg), sel = d.filters[key] || [];
    $('summary', box).textContent = `${label}: ${sel.length ? sel.length + ' selected' : 'any'}`;
    const opts = filterOptions(sets[key].map(([k]) => k), sel).map((k) => sets[key].find(([x]) => x === k) || [k, k]);
    $('.cc-chips', box).innerHTML = opts.length ? ccChips(opts, (k) => sel.includes(k), 'data-v') : '<span class="muted">No tags yet</span>';
  }
}
const CC_FIELDS = ['measure', 'groupBy', 'period', 'from', 'to', 'filters', 'type', 'nameEdited'];
const ccEditable = () => Object.fromEntries(CC_FIELDS.map((k) => [k, structuredClone(ccDraft[k])]));
function openChartEditor(chart) {
  if (chart && !isSupportedChart(chart)) return toast('Needs a newer version of Shelfmark to edit this chart');
  try { ccOpen(chart); } catch (err) { console.error('chart editor failed', err); toast("Couldn't open the chart editor"); }
}
function ccOpen(chart) {
  ccDraft = structuredClone(chart || BUILTIN_CHART);
  ccDraft.filters = { status: [], source: [], tag: [], ...(ccDraft.filters || {}) };
  ccEditingId = chart?.id && state.charts[chart.id] && !state.charts[chart.id].deleted ? chart.id : null;
  $('#ccName').value = ccDraft.nameEdited ? ccDraft.name : '';
  $('#ccFrom').value = ccDraft.from || ''; $('#ccTo').value = ccDraft.to || '';
  $('#ccUpdate').hidden = !ccEditingId;
  ccRender();
  $('#chartDialog').showModal();
}
function ccSave(id, base, over) {
  if (!id) return;
  if (ccDraft.period === 'custom') [ccDraft.from, ccDraft.to] = rangeFor(ccDraft, dayStr());
  const name = ccDraft.nameEdited ? ccDraft.name.trim() : chartName(ccDraft, dayStr());
  put('charts', { ...base, ...ccEditable(), ...over, id, name });
  chartTopId = id;
  $('#chartDialog').close();
  renderCharts();
}
$('#chartDialog').addEventListener('click', (e) => {
  const chip = e.target.closest('[data-v]');
  if (chip) {
    const v = chip.dataset.v, box = chip.closest('[id]'), d = ccDraft;
    const fkey = { ccStatus: 'status', ccSource: 'source', ccTag: 'tag' }[box.id];
    if (fkey) d.filters[fkey] = toggleIn(d.filters[fkey], v);
    else if (box.id === 'ccMeasure') d.measure = v;
    else if (box.id === 'ccGroup') { d.groupBy = v; if (v === 'month') d.type = 'bar'; }
    else if (box.id === 'ccPeriod') {
      d.period = v;
      if (v === 'custom' && (!d.from || !d.to)) {
        [d.from, d.to] = rangeFor(d, dayStr());
        $('#ccFrom').value = d.from; $('#ccTo').value = d.to;
      }
    }
    else if (box.id === 'ccType') { if (!(v === 'pie' && d.groupBy === 'month')) d.type = v; }
    return ccRender();
  }
  if (e.target.closest('#ccSaveNew')) return ccSave(newId(), {}, { order: nextOrder(state.charts), createdAt: Date.now(), deleted: false });
  if (e.target.closest('#ccUpdate')) {
    const cur = ccEditingId && state.charts[ccEditingId];
    if (!cur) return;
    if (cur.deleted) { $('#ccUpdate').hidden = true; ccEditingId = null; return toast('Deleted on another device. Use Save as new'); }
    return ccSave(ccEditingId, cur, {});
  }
});
$('#ccName').addEventListener('input', (e) => {
  const v = e.target.value.trim();
  ccDraft.nameEdited = !!v; ccDraft.name = e.target.value;
  ccRender({ keepName: !!v });
});
$('#ccFrom').addEventListener('change', (e) => { ccDraft.from = e.target.value || null; ccRender(); });
$('#ccTo').addEventListener('change', (e) => { ccDraft.to = e.target.value || null; ccRender(); });
// Default after a delete: what effectiveDefault's fallback would pick from the remaining live charts.
const defaultIdAfterDelete = () => liveCharts(state.charts)[0]?.id ?? null;
const chartTitle = (c) => (titlesOn() && !c.nameEdited ? chartName(c, dayStr(), { titles: true }) : c.name || chartName(c));
function topChart() {
  const t = chartTopId && state.charts[chartTopId];
  return t && !t.deleted ? t : effectiveDefault(state.charts, state.settings);
}
function gridCharts(top) { return liveCharts(state.charts).filter((c) => c.id !== top.id); }

function renderCharts() {
  const top = topChart(), isDef = top.id === effectiveDefault(state.charts, state.settings).id;
  const colors = chartColors(), ctx = chartCtx();
  renderScopeSwitch();
  const safeHtml = (c, opts) => safeChartHtml(c, ctx, colors, opts);
  const defId = effectiveDefault(state.charts, state.settings).id;
  const title = (isDef ? '★ ' : '') + chartTitle(top);
  const sub = top.nameEdited ? `<div class="sub muted">${esc(periodLabel(top, ctx.today))}</div>` : '<div class="sub"></div>';
  $('#chartTop').innerHTML = `<div class="card chart-top">
    <h3 title="${esc(title)}">${esc(title)}</h3>${sub}
    ${safeHtml(top)}
    <div class="actions">
      <button class="ghost" data-cedit>Customize</button>
      <button class="ghost more" data-cmenu="top" aria-label="Chart menu" aria-haspopup="menu">⋯</button>
    </div></div>`;
  $('#chartGrid').innerHTML = gridCharts(top).map((c) => `<div class="chart-mini" data-cshow="${esc(c.id)}">
      <div class="head"><h4 title="${esc(chartTitle(c))}">${c.id === defId ? '★ ' : ''}${esc(chartTitle(c))}</h4>
        <button class="more" data-cmenu="${esc(c.id)}" aria-label="Chart menu" aria-haspopup="menu">⋯</button></div>
      <div class="body">${safeHtml(c, { mini: true })}</div></div>`).join('')
    + '<button class="chart-new" data-cnew>＋ New chart</button>';
}

const cm = document.createElement('div');
cm.className = 'quick-menu chart-menu hidden';
cm.setAttribute('role', 'menu');
document.body.appendChild(cm);
function closeChartMenu() { cm.classList.add('hidden'); cm.dataset.key = ''; }
function openChartMenu(key, anchor) {
  if (cm.dataset.key === key && !cm.classList.contains('hidden')) return closeChartMenu();
  const top = topChart(), isTop = key === 'top';
  const c = isTop ? top : state.charts[key];
  if (!c) return;
  const isDef = c.id === effectiveDefault(state.charts, state.settings).id;
  const item = (act, label, extra = '') => `<button role="menuitem" data-act="${act}" ${extra}>${label}</button>`;
  let html;
  if (isTop && !top.id) html = item('save', 'Save as chart');
  else {
    const grid = isTop ? [] : gridCharts(top), i = grid.findIndex((g) => g.id === c.id);
    html = (isTop ? '' : item('top', 'Show on top'))
      + (isSupportedChart(c) ? item('edit', 'Edit') : '')
      + (isDef ? '' : item('default', '★ Make default'))
      + (isTop ? '' : item('up', 'Move up', i <= 0 ? 'disabled' : '') + item('down', 'Move down', i >= grid.length - 1 ? 'disabled' : ''))
      + item('delete', 'Delete', 'class="danger-item"');
  }
  cm.dataset.key = key;
  cm.dataset.id = c.id || '';
  cm.innerHTML = html;
  cm.classList.remove('hidden');
  const r = anchor.getBoundingClientRect(), w = cm.offsetWidth, h = cm.offsetHeight;
  cm.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
  const below = r.bottom + 6 + h < window.innerHeight - 80;
  cm.style.top = (below ? r.bottom + 6 : r.top - h - 6) + window.scrollY + 'px';
}
function deleteChart(c) {
  const wasDefault = c.id === effectiveDefault(state.charts, state.settings).id;
  if (chartTopId === c.id) chartTopId = null;
  put('charts', { ...c, deleted: true }); // clears chartTopId first so the re-render doesn't show a deleted chart
  if (wasDefault) putSettings({ defaultChartId: defaultIdAfterDelete() });
  toast('Chart deleted', { label: 'Undo', fn: () => put('charts', { ...c, deleted: false }) });
}
function moveChart(c, dir) {
  const grid = gridCharts(topChart()), i = grid.findIndex((g) => g.id === c.id), n = grid[i + dir];
  if (!n) return;
  for (const [x, o] of distinctOrders(grid)) { put('charts', { ...x, order: o }, { silent: true }); x.order = o; }
  const a = c.order, b = n.order;
  put('charts', { ...n, order: a }, { silent: true });
  put('charts', { ...c, order: b });
}
cm.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const c = state.charts[cm.dataset.id] || null, act = b.dataset.act;
  closeChartMenu();
  if (act === 'save') {
    const id = newId();
    put('charts', { ...BUILTIN_CHART, id, order: nextOrder(state.charts), name: chartName(BUILTIN_CHART), createdAt: Date.now() }, { silent: true });
    putSettings({ defaultChartId: id });
    return;
  }
  if (!c) return;
  if (act === 'top') { chartTopId = c.id; renderCharts(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  else if (act === 'edit') openChartEditor(c);
  else if (act === 'default') putSettings({ defaultChartId: c.id });
  else if (act === 'up') moveChart(c, -1);
  else if (act === 'down') moveChart(c, 1);
  else if (act === 'delete') deleteChart(c);
});
$('#view-charts').addEventListener('click', (e) => {
  const m = e.target.closest('[data-cmenu]');
  if (m) return openChartMenu(m.dataset.cmenu, m);
  if (e.target.closest('[data-cedit]')) return openChartEditor(topChart());
  if (e.target.closest('[data-cnew]')) return openChartEditor(null);
  const card = e.target.closest('[data-cshow]');
  if (card) { chartTopId = card.dataset.cshow; renderCharts(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});
document.addEventListener('click', (e) => { if (!e.target.closest('.chart-menu, [data-cmenu]')) closeChartMenu(); });
window.addEventListener('scroll', closeChartMenu, { passive: true });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeChartMenu(); });

/* ---------------- Novel dialog ---------------- */
const nd = $('#novelDialog');
const nf_ = $('#novelForm');
function fillSourceOptions(selected) {
  const opts = [...state.settings.sources];
  if (selected && !opts.includes(selected)) opts.push(selected);
  nf_.source.innerHTML = opts.map((s) => `<option ${s === selected ? 'selected' : ''}>${esc(s)}</option>`).join('');
}
function openNovel(id) {
  const n = id ? state.novels[id] : null;
  nf_.reset();
  $('#novelDialogTitle').textContent = n ? 'Edit novel' : 'Add novel';
  $('#deleteNovel').classList.toggle('hidden', !n);
  fillSourceOptions(n?.source || state.settings.sources[0]);
  nf_.id.value = n?.id || '';
  nf_.url.value = n?.url || '';
  nf_.title.value = n?.title || '';
  nf_.author.value = n?.author || '';
  nf_.status.value = n?.status || 'reading';
  nf_.rating.value = String(n?.rating || 0);
  nf_.chaptersRead.value = n?.chaptersRead ?? 0;
  nf_.totalChapters.value = n?.totalChapters ?? '';
  nf_.wpc.value = n?.wpc || state.settings.defaultWpc;
  nf_.totalWords.value = n?.totalWords ?? '';
  nf_.tags.value = (n?.tags || []).join(', ');
  nf_.notes.value = n?.notes || '';
  nf_.cover.value = n?.cover || '';
  fetched = { pubStatus: n?.pubStatus || null, wpcNote: n?.wpcNote || null };
  $('#fetchStatus').textContent = '';
  showCover();
  updateFetchBtn();
  updateNovelHints();
  updateShareKeysRow();
  nd.showModal();
  if (!n) nf_.url.focus();
}
function updateNovelHints() {
  const editing = !!nf_.id.value;
  $('#backfillHint').textContent = editing
    ? 'Changing "Chapters read" logs the difference as today\'s reading.'
    : (int(nf_.chaptersRead.value) > 0 ? 'Chapters already read count toward all-time totals, not this week/month.' : '');
  const tw = int(nf_.totalWords.value), tc = int(nf_.totalChapters.value);
  $('#wpcHint').textContent = tw && tc ? `Words/chapter set from total words ÷ total chapters.` : '';
}
nf_.url.addEventListener('input', () => {
  const s = detectSource(nf_.url.value);
  if (s) { fillSourceOptions(s); nf_.source.value = s; }
  updateFetchBtn();
});
nf_.wpc.addEventListener('input', () => { fetched.wpcNote = null; });

/* ---------------- Auto-fetch (Cloudflare Worker) ---------------- */
let fetched = { pubStatus: null, wpcNote: null };
let fetching = false;
const fetcher = () => (state.settings.fetcherUrl || '').replace(/\/+$/, '');
function updateFetchBtn() {
  $('#fetchInfo').classList.toggle('hidden', !/^https?:\/\//i.test(nf_.url.value.trim()));
}
function showCover() {
  const img = $('#coverPreview');
  img.classList.toggle('hidden', !nf_.cover.value);
  if (nf_.cover.value) img.src = nf_.cover.value; else img.removeAttribute('src');
}
async function fetchJson(path) {
  const r = await fetch(fetcher() + path);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
$('#fetchInfo').addEventListener('click', async () => {
  if (fetching) return;
  const url = nf_.url.value.trim();
  const st = $('#fetchStatus');
  if (!fetcher()) { st.textContent = 'Add your Worker URL first: Settings → Auto-fetch → Fetcher URL → Save.'; return; }
  const btn = $('#fetchInfo');
  fetching = true; btn.disabled = true;
  try {
    st.textContent = 'Reading novel page…';
    const m = await fetchJson('/meta?url=' + encodeURIComponent(url));
    if (m.title && !nf_.title.value.trim()) nf_.title.value = m.title;
    if (m.author && !nf_.author.value.trim()) nf_.author.value = m.author;
    if (m.cover) { nf_.cover.value = m.cover; showCover(); }
    if (m.totalChapters) nf_.totalChapters.value = m.totalChapters;
    if (m.genres?.length) {
      const cur = nf_.tags.value.split(',').map((t) => t.trim()).filter(Boolean);
      nf_.tags.value = [...new Set([...cur, ...m.genres.map((g) => g.toLowerCase())])].join(', ');
    }
    fetched.pubStatus = m.status || null;
    if (m.avgWords) {
      nf_.wpc.value = m.avgWords;
      if (m.totalWords) nf_.totalWords.value = m.totalWords;
      fetched.wpcNote = `exact, ${m.publishedChapters} ch`;
      st.textContent = `Done · ${num(m.totalWords)} words over ${m.publishedChapters} chapters.`;
    } else if (m.firstChapter) {
      const want = int(state.settings.sampleSize) || 20;
      const counts = [];
      let next = m.firstChapter;
      while (next && counts.length < want) {
        st.textContent = `Counting words · chapter ${counts.length + 1}–${Math.min(counts.length + 5, want)} of ${want}…`;
        const res = await fetchJson('/walk?n=' + Math.min(5, want - counts.length) + '&u=' + encodeURIComponent(next));
        counts.push(...res.counts);
        next = res.next;
        if (!res.counts.length) break;
      }
      const good = counts.filter((c) => c > 100);
      if (good.length) {
        const avg = Math.round(good.reduce((x, y) => x + y, 0) / good.length);
        nf_.wpc.value = avg;
        fetched.wpcNote = `avg of ${good.length} ch`;
        st.textContent = `Done · ~${num(avg)} words/chapter (average of first ${good.length} chapters).`;
      } else st.textContent = 'Got details, but couldn\'t count words on this site — set words/chapter yourself.';
    } else if (m.chapterUrls?.length) {
      const urls = m.chapterUrls.slice(0, int(state.settings.sampleSize) || 20);
      const counts = [];
      for (let i = 0; i < urls.length; i += 5) {
        st.textContent = `Counting words · chapter ${i + 1}–${Math.min(i + 5, urls.length)} of ${urls.length}…`;
        const q = urls.slice(i, i + 5).map((u) => 'u=' + encodeURIComponent(u)).join('&');
        const res = await fetchJson('/words?' + q);
        counts.push(...res.counts.filter((c) => c > 100));
      }
      if (counts.length) {
        const avg = Math.round(counts.reduce((a, b) => a + b, 0) / counts.length);
        nf_.wpc.value = avg;
        fetched.wpcNote = `avg of ${counts.length} ch`;
        st.textContent = `Done · ~${num(avg)} words/chapter (average of first ${counts.length} chapters).`;
      } else st.textContent = 'Got details, but couldn\'t count words on this site — set words/chapter yourself.';
    } else {
      st.textContent = 'Got details. ' + (m.note || 'This site doesn\'t expose chapters, so words/chapter stays as is.');
    }
    updateNovelHints();
  } catch (e) {
    st.textContent = 'Fetch failed: ' + e.message;
  } finally { fetching = false; btn.disabled = false; }
});
['totalWords', 'totalChapters'].forEach((k) => nf_[k].addEventListener('input', () => {
  const tw = int(nf_.totalWords.value), tc = int(nf_.totalChapters.value);
  if (tw && tc) nf_.wpc.value = Math.round(tw / tc);
  updateNovelHints();
}));
nf_.chaptersRead.addEventListener('input', updateNovelHints);
nf_.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = nf_.id.value;
  const prev = id ? state.novels[id] : null;
  const title = nf_.title.value.trim();
  if (!title) return nf_.title.focus();
  const data = {
    id: id || newId(),
    title,
    author: nf_.author.value.trim(),
    url: nf_.url.value.trim(),
    source: nf_.source.value,
    status: nf_.status.value,
    rating: int(nf_.rating.value) || 0,
    totalChapters: int(nf_.totalChapters.value) || null,
    wpc: int(nf_.wpc.value) || state.settings.defaultWpc,
    totalWords: int(nf_.totalWords.value) || null,
    tags: nf_.tags.value.split(',').map((t) => t.trim()).filter(Boolean),
    notes: nf_.notes.value.trim(),
    cover: nf_.cover.value || null,
    pubStatus: fetched.pubStatus || null,
    wpcNote: fetched.wpcNote || null,
  };
  if (data.source && !state.settings.sources.includes(data.source)) {
    const list = state.settings.sources.filter((x) => x !== 'Other');
    putSettings({ sources: [...list, data.source, 'Other'] });
  }
  const targetRead = Math.max(0, int(nf_.chaptersRead.value) || 0);
  const today = dayStr();
  if (prev) {
    const merged = { ...prev, ...data };
    if (merged.status === 'completed' && prev.status !== 'completed') merged.finishedAt = merged.finishedAt || today;
    if (merged.status !== 'completed') merged.finishedAt = null;
    put('novels', merged, { silent: true });
    const delta = targetRead - (prev.chaptersRead || 0);
    if (delta) logChapters(prev.id, delta, today);
  } else {
    const created = { ...data, chaptersRead: 0, createdAt: Date.now(), startedAt: data.status === 'planned' ? null : today, finishedAt: data.status === 'completed' ? today : null };
    put('novels', created, { silent: true });
    if (targetRead) logChapters(created.id, targetRead, today, { backfill: true });
    if (lib.status !== 'all' && lib.status !== created.status) lib.status = created.status;
  }
  nd.close();
  render();
  toast(prev ? 'Saved' : 'Added to your shelf');
});
$('#deleteNovel').addEventListener('click', () => {
  const id = nf_.id.value;
  if (!id || !confirm(`Delete "${state.novels[id].title}" and its reading log?`)) return;
  deleteNovel(id);
  nd.close();
  toast('Deleted');
});

/* ---------------- Essays ---------------- */
const liveHighlights = () => Object.values(state.highlights).filter((h) => !h.deleted);
const ESSAY_CHIPS = [['toread', 'To read'], ['read', 'Read'], ['fav', '★ Favourites'], ['highlights', 'Highlights']];
const ESSAY_EMPTY = {
  toread: 'Nothing to read yet. Tap + to save an essay.',
  read: 'Essays you finish show up here.',
  fav: 'Star an essay to keep it here.',
  highlights: 'Select a passage in Chrome, tap Share → Shelfmark, and it lands here. You can also add highlights inside any essay.',
};
function renderEssays() {
  const all = liveEssays(), hls = liveHighlights();
  const counts = { toread: all.filter((e) => e.status !== 'read').length, highlights: hls.length };
  $('#essayChips').innerHTML = ESSAY_CHIPS.map(([k, label]) =>
    `<button class="chip ${essayChip === k ? 'active' : ''}" data-chip="${k}">${label}${k in counts ? `<span class="n">${counts[k]}</span>` : ''}</button>`).join('');
  const hl = essayChip === 'highlights';
  // On the Highlights chip its own empty line wins; the two-way empty state is for the other chips.
  const none = !hl && !all.length && !hls.length;
  $('#essayEmpty').hidden = !none;
  $('#essayList').hidden = none || hl;
  $('#highlightList').hidden = none || !hl;
  if (none) return;
  const textsOf = {};
  for (const h of hls) if (h.essayId) (textsOf[h.essayId] ||= []).push(h.text || '');
  if (hl) {
    $('#highlightList').innerHTML = renderHighlights(hls);
    return;
  }
  const inChip = all.filter((e) => (essayChip === 'toread' ? e.status !== 'read' : essayChip === 'read' ? e.status === 'read' : e.fav));
  const list = sortEssays(inChip.filter((e) => essayMatches(e, lib.q, textsOf[e.id])), essayChip);
  $('#essayList').innerHTML = list.length ? list.map(essayCard).join('')
    : `<li class="empty">${esc(lib.q && inChip.length ? 'Nothing here for that search.' : ESSAY_EMPTY[essayChip])}</li>`;
}
const dayLabel = (ms) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');
const essayOf = (h) => { const e = h.essayId && state.essays[h.essayId]; return e && !e.deleted ? e : null; };
function renderHighlights(hls = liveHighlights()) {
  const shown = sortHighlights(hls.filter((h) => highlightMatches(h, lib.q, essayOf(h)?.title)));
  if (!shown.length) return `<li class="empty">${esc(hls.length ? 'Nothing here for that search.' : ESSAY_EMPTY.highlights)}</li>`;
  return shown.map((h) => `<li class="essay-card hl-item" data-id="${h.id}">
    <div class="hl-main" data-hopen="${h.id}">
      <blockquote class="hl-quote">${esc(h.text)}</blockquote>
      <div class="novel-meta"><span>${esc(essayOf(h)?.title || 'Not linked')}</span>${h.createdAt ? `<span>${esc(dayLabel(h.createdAt))}</span>` : ''}</div>
      ${h.note ? `<div class="hl-note">${esc(h.note)}</div>` : ''}
    </div>
    <button class="hl-more" data-hmore="${h.id}" aria-label="More" aria-haspopup="menu">⋯</button>
  </li>`).join('');
}
function essayCard(e) {
  const min = readMinutes(e.words);
  const meta = [e.author, e.site, e.words > 0 ? `${num(e.words)} words` : '', min ? `${min} min` : ''].filter(Boolean).map(esc).join(' · ');
  return `<li class="essay-card" data-id="${e.id}">
    <div class="essay-main" data-eopen="${e.id}">
      <h3 class="novel-title">${esc(e.title)}</h3>
      ${meta ? `<div class="novel-meta">${meta}</div>` : ''}
    </div>
    <button class="essay-star" data-fav="${e.id}" aria-pressed="${!!e.fav}" aria-label="${e.fav ? 'Remove from favourites' : 'Add to favourites'}">${e.fav ? '★' : '☆'}</button>
    ${e.status === 'read' ? '' : `<div class="essay-foot"><button class="ghost small" data-read="${e.id}">✓ Read</button></div>`}
  </li>`;
}
$('#essayChips').addEventListener('click', (e) => {
  const c = e.target.closest('[data-chip]');
  if (c) { essayChip = c.dataset.chip; renderLibrary(); }
});
$('#highlightList').addEventListener('click', (e) => {
  const more = e.target.closest('[data-hmore]');
  if (more) return openHighlightMenu(more.dataset.hmore, more);
  const op = e.target.closest('[data-hopen]');
  if (!op) return;
  const h = state.highlights[op.dataset.hopen];
  if (!h) return;
  if (essayOf(h)) openEssay(h.essayId); else openHighlight(h.id);
});
$('#essayList').addEventListener('click', (e) => {
  const fav = e.target.closest('[data-fav]');
  if (fav) return toggleFav(fav.dataset.fav);
  const rd = e.target.closest('[data-read]');
  if (rd) return markRead(rd.dataset.read);
  const op = e.target.closest('[data-eopen]');
  if (op) openEssay(op.dataset.eopen);
});

function markRead(id, day = dayStr()) {
  const e = state.essays[id];
  if (!e || e.deleted) return;
  const before = { status: e.status, readDay: e.readDay };
  put('essays', { ...e, status: 'read', readDay: day });
  toast(`Marked read · ${e.title}`, { label: 'Undo', fn: () => put('essays', { ...state.essays[id], ...before }) });
}
function toggleFav(id) {
  const e = state.essays[id];
  if (!e || e.deleted) return;
  put('essays', { ...e, fav: !e.fav, favAt: e.fav ? null : Date.now() });
}
function deleteEssay(id) {
  const e = state.essays[id];
  if (!e || e.deleted) return;
  const unlinked = unlinkHighlights(Object.values(state.highlights), id);
  const ids = unlinked.map((h) => h.id);
  unlinked.forEach((h) => put('highlights', h, { silent: true }));
  put('essays', { ...e, deleted: true });
  toast('Essay deleted', {
    label: 'Undo',
    fn: () => {
      relinkHighlights(Object.values(state.highlights), ids, id).forEach((h) => put('highlights', h, { silent: true }));
      const { deleted, ...rest } = state.essays[id];
      put('essays', rest);
    },
  });
}

const ed = $('#essayDialog');
const ef = $('#essayForm');
const hostOf = (u) => { try { return new URL(u).host.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const isHttp = (u) => /^https?:\/\//i.test(u.trim());
function setEssayFav(on) {
  const b = $('#essayFav');
  b.setAttribute('aria-pressed', String(on));
  b.textContent = on ? '★' : '☆';
  b.setAttribute('aria-label', on ? 'Remove from favourites' : 'Add to favourites');
}
function updateEssayLinks() {
  const u = ef.url.value.trim();
  $('#essayFetch').hidden = !(fetcher() && isHttp(u));
  const a = $('#essayOpen');
  a.hidden = !isHttp(u);
  $('#essayLinkRow').hidden = $('#essayFetch').hidden && a.hidden;
  if (isHttp(u)) a.href = u; else a.removeAttribute('href');
}
function updateEssayReadRow() {
  const read = ef.status.value === 'read';
  $('#essayReadDayRow').hidden = !read;
  if (read && !ef.readDay.value) ef.readDay.value = dayStr();
}
function openEssay(id) {
  const e = id ? state.essays[id] : null;
  ef.reset();
  $('#essayDialogTitle').textContent = e ? 'Edit essay' : 'Add essay';
  $('#deleteEssay').hidden = !e;
  ef.id.value = e?.id || '';
  ef.url.value = e?.url || '';
  ef.title.value = e?.title || '';
  ef.author.value = e?.author || '';
  ef.site.value = e?.site || '';
  ef.words.value = e?.words ?? '';
  ef.status.value = e?.status || 'toread';
  ef.readDay.value = e?.readDay || '';
  ef.readDay.max = dayStr();
  ef.tags.value = (e?.tags || []).join(', ');
  ef.notes.value = e?.notes || '';
  setEssayFav(!!e?.fav);
  $('#essayFetchStatus').textContent = '';
  updateEssayReadRow();
  updateEssayLinks();
  renderEssayHighlights();
  if (!ed.open) ed.showModal();
  if (!e) ef.url.focus();
}
ef.url.addEventListener('input', updateEssayLinks);
ef.status.addEventListener('change', updateEssayReadRow);
$('#essayFav').addEventListener('click', () => setEssayFav($('#essayFav').getAttribute('aria-pressed') !== 'true'));
// Shared by the sheet's Fetch info button and the share-target background fetch. Throws if the page can't be
// read; a failed word count only leaves words null. apply(info) is called after each stage with what we have so far.
async function fetchEssayInfo(url, { onStatus = () => {}, apply = () => {} } = {}) {
  onStatus('Reading page…');
  const m = await fetchJson('/meta?url=' + encodeURIComponent(url));
  const info = { title: m.title || '', author: m.author || '', site: hostOf(url) || m.source || '', words: null };
  apply(info);
  onStatus('Counting words…');
  try {
    const w = await fetchJson('/words?u=' + encodeURIComponent(url));
    const n = w.counts?.[0];
    if (n > 0) info.words = n;
  } catch { /* words stay null */ }
  apply(info);
  return info;
}
let essayFetching = false;
$('#essayFetch').addEventListener('click', async () => {
  if (essayFetching) return;
  const url = ef.url.value.trim(), st = $('#essayFetchStatus'), btn = $('#essayFetch');
  if (!fetcher()) { st.textContent = 'Add your Worker URL first: Settings → Auto-fetch → Fetcher URL → Save.'; return; }
  essayFetching = true; btn.disabled = true;
  try {
    const info = await fetchEssayInfo(url, {
      onStatus: (s) => { st.textContent = s; },
      apply: (i) => {
        if (i.title && !ef.title.value.trim()) ef.title.value = i.title;
        if (i.author && !ef.author.value.trim()) ef.author.value = i.author;
        if (!ef.site.value.trim()) ef.site.value = i.site;
        if (i.words && !ef.words.value.trim()) ef.words.value = i.words;
      },
    });
    st.textContent = info.words ? `Done · ${num(info.words)} words.` : 'Got the details, but couldn\'t count words: type them in if you want a time estimate.';
  } catch (err) {
    st.textContent = 'Fetch failed: ' + err.message;
  } finally { essayFetching = false; btn.disabled = false; }
});
function saveEssay() {
  const id = ef.id.value;
  const prev = id ? state.essays[id] : null;
  const url = ef.url.value.trim();
  const title = ef.title.value.trim() || url;
  if (!title) return ef.title.focus();
  const key = normUrl(url);
  const dupe = key && liveEssays().find((x) => x.id !== id && normUrl(x.url) === key);
  if (dupe) {
    ed.close();
    openEssay(dupe.id);
    toast('Already saved');
    return;
  }
  const words = int(ef.words.value);
  const read = ef.status.value === 'read';
  const fav = $('#essayFav').getAttribute('aria-pressed') === 'true';
  const data = {
    url, title, author: ef.author.value.trim(), site: ef.site.value.trim() || hostOf(url),
    words: words > 0 ? words : null,
    tags: ef.tags.value.split(',').map((t) => t.trim()).filter(Boolean),
    notes: ef.notes.value.trim(),
    status: read ? 'read' : 'toread',
    readDay: read ? (ef.readDay.value || dayStr()) : null,
    fav, favAt: fav ? (prev?.favAt || Date.now()) : null,
  };
  const rec = prev ? { ...prev, ...data } : { ...newEssay(data), ...data, id: newId() };
  ed.close();
  if (!prev && essayChip !== 'fav') essayChip = rec.status;
  put('essays', rec);
  toast(prev ? 'Saved' : 'Essay saved');
}
ef.addEventListener('submit', (e) => { e.preventDefault(); saveEssay(); });
$('#deleteEssay').addEventListener('click', () => {
  const id = ef.id.value;
  if (!id) return;
  ed.close();
  deleteEssay(id);
});

/* ---- Share target: Android "Share" -> ./?title=&text=&url= ---- */
// A new To read essay from a shared link. Title is the share's (or the host); a Worker, if set, fills the rest quietly.
function createSharedEssay(url, title, { silent } = {}) {
  const created = title || hostOf(url) || url;
  const rec = { ...newEssay({ url, title: created }), id: newId() };
  essayChip = 'toread';
  put('essays', rec, { silent });
  if (fetcher() && isHttp(url)) {
    fetchEssayInfo(url).then((info) => {
      const cur = state.essays[rec.id];
      if (!cur || cur.deleted) return;
      // Only fill gaps; the title only if the user hasn't edited it since the share created it.
      const patch = {};
      if (info.title && !title && cur.title === created) patch.title = info.title;
      if (info.author && !cur.author) patch.author = info.author;
      if (info.site && !cur.site) patch.site = info.site;
      if (info.words && !cur.words) patch.words = info.words;
      // The sheet may be open on this essay: fill its empty fields too, or a later Save would blank the fetched values.
      if (ed.open && ef.id.value === rec.id) {
        if (patch.title && ef.title.value.trim() === created) ef.title.value = patch.title;
        if (info.author && !ef.author.value.trim()) ef.author.value = info.author;
        if (info.site && !ef.site.value.trim()) ef.site.value = info.site;
        if (info.words && !ef.words.value.trim()) ef.words.value = info.words;
      }
      if (Object.keys(patch).length) put('essays', { ...cur, ...patch });
    }).catch(() => {});
  }
  return rec;
}
async function handleShare() {
  const q = new URLSearchParams(location.search);
  if (!['title', 'text', 'url'].some((k) => q.has(k))) return;
  try { await runShare(q); } catch (err) { console.error('share failed', err); toast("Couldn't save the shared item"); }
}
async function runShare(q) {
  const share = parseShare({ title: q.get('title'), text: q.get('text'), url: q.get('url') });
  history.replaceState(null, '', './'); // a reload must never re-import
  if (share.kind === 'none') return toast('Nothing to save from that share');
  // Signed-in users may have this page on another device: let the first sync land (max 4 s) before deciding.
  await Promise.race([syncReady, new Promise((r) => setTimeout(r, 4000))]);
  // No settings writes anywhere in here: this runs at boot, and a fresh settings.updatedAt would beat newer cloud settings.
  const plan = share.url
    ? planNovelShare(share, { novels: Object.values(state.novels || {}).filter((n) => !n.deleted), sources: state.settings.sources })
    : { action: 'essay' };
  handleNovelPlan(share, plan);
}
// Executes a share plan; the picker re-enters here with a plan for the chosen novel.
function handleNovelPlan(share, plan, { revert } = {}) {
  const novel = plan.novelId ? state.novels[plan.novelId] : null;
  if (plan.action === 'log' && novel) {
    setLibSide('novels', { stamp: false });
    const res = logChapters(novel.id, plan.n - (novel.chaptersRead || 0));
    toast(`Now on chapter ${plan.n} · ${novel.title}`, [
      { label: 'Undo', fn: () => { undoLog(res); revert?.(); } },
      { label: 'Save as essay instead', fn: () => { undoLog(res); revert?.(); saveShareAsEssaySafe(share); } },
    ]);
  } else if (plan.action === 'ahead' && novel) {
    setLibSide('novels', { stamp: false });
    toast(`Already at chapter ${novel.chaptersRead || 0} · ${novel.title}`, { label: 'Open', fn: () => openLog(novel.id) });
  } else if (plan.action === 'confirm' && novel) {
    setLibSide('novels', { stamp: false });
    openLog(novel.id);
    const read = novel.chaptersRead || 0;
    lf.upTo.value = plan.n != null && plan.n > read ? plan.n : read + 1; // never lowers progress
    lf.upTo.dispatchEvent(new Event('input', { bubbles: true }));
  } else if (plan.action === 'landing' && novel) {
    setLibSide('novels', { stamp: false });
    toast(`${novel.title} is already in your library`, { label: 'Log reading', fn: () => openLog(novel.id) });
  } else {
    if (plan.action === 'pick') openNovelPicker(share, plan);
    else saveShareAsEssay(share);
  }
}
// For buttons: a throw must toast, not vanish into an unhandled rejection.
function saveShareAsEssaySafe(share) {
  try { saveShareAsEssay(share); } catch (err) { console.error('share failed', err); toast("Couldn't save the shared item"); }
}
function saveShareAsEssay(share) {
  // No settings stamp: this runs at boot, before the first sync. A saved essay already hides the intro card.
  setLibSide('essays', { stamp: false });
  const plan = planShare(share, liveEssays());
  if (plan.action === 'open') {
    openEssay(plan.essayId);
    toast('Already saved');
  } else if (plan.action === 'create') {
    const rec = createSharedEssay(share.url, share.title);
    toast('Saved to To read', { label: 'Edit', fn: () => openEssay(rec.id) });
  } else if (plan.action === 'highlight' || plan.action === 'create-highlight') {
    const essayId = plan.essayId || createSharedEssay(share.url, share.title, { silent: true }).id;
    const h = { id: newId(), url: share.url, text: share.text, note: '', essayId, createdAt: Date.now() };
    put('highlights', h);
    toast('Highlight saved', { label: 'Add note', fn: () => openHighlight(h.id) });
  } else if (plan.action === 'unlinked') {
    const h = { id: newId(), url: null, text: share.text, note: '', essayId: null, createdAt: Date.now() };
    put('highlights', h);
    openHighlight(h.id); // the sheet's essay picker; leaving it unlinked is fine
    toast('Highlight saved');
  }
}

/* ---- Highlights: sheet, in-essay section, menu ---- */
const hd = $('#highlightDialog');
const hf = $('#highlightForm');
function openHighlight(id, { essayId = null, text = '' } = {}) {
  const h = id ? state.highlights[id] : null;
  const linked = h ? essayOf(h) : (essayId && state.essays[essayId] && !state.essays[essayId].deleted ? state.essays[essayId] : null);
  hf.reset();
  $('#highlightDialogTitle').textContent = h ? 'Edit highlight' : 'Add highlight';
  $('#deleteHighlight').hidden = !h;
  hf.id.value = h?.id || '';
  hf.essayId.value = linked?.id || '';
  hf.text.value = h ? h.text : text;
  hf.note.value = h?.note || '';
  $('#hlEssayLine').textContent = linked ? `From ${linked.title}` : '';
  $('#hlPickRow').hidden = !!linked;
  if (!linked) {
    const opts = sortEssays(liveEssays(), 'toread').map((e) => `<option value="${e.id}">${esc(e.title + (e.site ? ' · ' + e.site : ''))}</option>`);
    hf.pick.innerHTML = `<option value="">Leave unlinked</option>${opts.join('')}`;
    hf.pick.value = '';
  }
  if (!hd.open) hd.showModal();
  if (!h) hf.text.focus();
}
function saveHighlight() {
  const id = hf.id.value;
  const prev = id ? state.highlights[id] : null;
  const text = hf.text.value.trim();
  if (!text) return hf.text.focus();
  const essayId = (!$('#hlPickRow').hidden ? hf.pick.value : hf.essayId.value) || null;
  const data = { text, note: hf.note.value.trim(), essayId };
  const rec = prev ? { ...prev, ...data } : { id: newId(), url: null, createdAt: Date.now(), ...data };
  hd.close();
  put('highlights', rec);
  renderEssayHighlights();
  if (!ed.open) toast(prev ? 'Saved' : 'Highlight saved');
}
hf.addEventListener('submit', (e) => { e.preventDefault(); saveHighlight(); });
$('#deleteHighlight').addEventListener('click', () => {
  const id = hf.id.value;
  if (!id) return;
  hd.close();
  deleteHighlight(id);
});
// Soft delete with undo (the toast shows above the essay sheet too).
function deleteHighlight(id) {
  const h = state.highlights[id];
  if (!h || h.deleted) return;
  put('highlights', { ...h, deleted: true });
  renderEssayHighlights();
  toast('Highlight deleted', { label: 'Undo', fn: () => undeleteHighlight(id) });
}
function undeleteHighlight(id) {
  const h = state.highlights[id];
  if (!h) return;
  const { deleted, ...rest } = h;
  put('highlights', rest);
  renderEssayHighlights();
}
async function copyHighlight(id) {
  const h = state.highlights[id];
  if (!h) return;
  try { await navigator.clipboard.writeText(h.text); toast('Copied'); } catch { toast('Copy failed'); }
}
// The essay sheet's own list: this essay's highlights plus + Add highlight. Hidden until the essay exists.
function renderEssayHighlights() {
  const id = ef.id.value;
  $('#essayHighlights').hidden = !id;
  if (!id) return;
  const list = sortHighlights(liveHighlights().filter((h) => h.essayId === id));
  $('#essayHlList').innerHTML = list.map((h) => `<li>
    <div class="hl-main" data-hedit="${h.id}">
      <blockquote class="hl-quote">${esc(h.text)}</blockquote>
      ${h.note ? `<div class="hl-note">${esc(h.note)}</div>` : ''}
    </div>
    <div class="hl-row-actions"><button type="button" data-hcopy="${h.id}">Copy</button><button type="button" class="danger" data-hdel="${h.id}">Delete</button></div>
  </li>`).join('');
}
$('#essayHlList').addEventListener('click', (e) => {
  const t = (a) => e.target.closest(`[${a}]`)?.getAttribute(a);
  if (t('data-hcopy')) return copyHighlight(t('data-hcopy'));
  if (t('data-hdel')) return deleteHighlight(t('data-hdel'));
  if (t('data-hedit')) openHighlight(t('data-hedit'));
});
$('#addEssayHl').addEventListener('click', () => { if (ef.id.value) openHighlight(null, { essayId: ef.id.value }); });

// The ⋯ menu on a Highlights row: Copy, Delete. Same pattern as the chart and +1 menus.
const hm = document.createElement('div');
hm.className = 'quick-menu chart-menu hidden';
hm.setAttribute('role', 'menu');
document.body.appendChild(hm);
function closeHighlightMenu() { hm.classList.add('hidden'); hm.dataset.id = ''; }
function openHighlightMenu(id, anchor) {
  if (hm.dataset.id === id && !hm.classList.contains('hidden')) return closeHighlightMenu();
  hm.dataset.id = id;
  hm.innerHTML = '<button role="menuitem" data-act="copy">Copy</button><button role="menuitem" data-act="delete" class="danger-item">Delete</button>';
  hm.classList.remove('hidden');
  const r = anchor.getBoundingClientRect(), w = hm.offsetWidth, h = hm.offsetHeight;
  hm.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + 'px';
  const below = r.bottom + 6 + h < window.innerHeight - 80;
  hm.style.top = (below ? r.bottom + 6 : r.top - h - 6) + window.scrollY + 'px';
}
hm.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const id = hm.dataset.id;
  closeHighlightMenu();
  if (b.dataset.act === 'copy') copyHighlight(id); else deleteHighlight(id);
});
document.addEventListener('click', (e) => { if (!e.target.closest('.quick-menu, [data-hmore]')) closeHighlightMenu(); });
window.addEventListener('scroll', closeHighlightMenu, { passive: true });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeHighlightMenu(); });

/* ---------------- Log dialog ---------------- */
const ld = $('#logDialog');
const lf = $('#logForm');
function openLog(id) {
  const n = state.novels[id];
  lf.reset();
  lf.novelId.value = id;
  $('#logDialogTitle').textContent = n.title;
  lf.chapters.value = 1;
  lf.upTo.value = (n.chaptersRead || 0) + 1;
  lf.date.value = dayStr();
  lf.date.max = dayStr();
  updateLogHint();
  ld.showModal();
}
function updateLogHint() {
  const n = state.novels[lf.novelId.value];
  const c = int(lf.chapters.value) || 0;
  $('#logHint').textContent = n ? `${c >= 0 ? '+' : ''}${c} chapters ≈ ${num(c * wpcOf(n))} words · currently on ch ${num(n.chaptersRead || 0)}` : '';
}
lf.addEventListener('click', (e) => {
  const n = state.novels[lf.novelId.value];
  const step = e.target.closest('[data-step]');
  const set = e.target.closest('[data-set]');
  if (!step && !set) return;
  const c = set ? int(set.dataset.set) : (int(lf.chapters.value) || 0) + int(step.dataset.step);
  lf.chapters.value = c;
  lf.upTo.value = (n.chaptersRead || 0) + c;
  updateLogHint();
});
lf.chapters.addEventListener('input', () => {
  const n = state.novels[lf.novelId.value];
  lf.upTo.value = (n.chaptersRead || 0) + (int(lf.chapters.value) || 0);
  updateLogHint();
});
lf.upTo.addEventListener('input', () => {
  const n = state.novels[lf.novelId.value];
  const u = int(lf.upTo.value);
  if (u !== null) lf.chapters.value = u - (n.chaptersRead || 0);
  updateLogHint();
});
lf.addEventListener('submit', (e) => {
  e.preventDefault();
  const c = int(lf.chapters.value) || 0;
  if (!c) return ld.close();
  const res = logChapters(lf.novelId.value, c, lf.date.value || dayStr());
  ld.close();
  if (!res) return toast('Already on the last chapter — update total chapters if more are out');
  toast(`${c > 0 ? '+' : ''}${res.log.chapters} chapters logged`, { label: 'Undo', fn: () => undoLog(res) });
});

/* ---------------- Recap ---------------- */
let period = 'month';
const periodRange = (p) => rangeFor({ period: p, from: $('#rangeFrom').value || null, to: $('#rangeTo').value || null }, dayStr(), firstLogDay(logs()));
$('#rangeFrom').addEventListener('change', renderRecap);
$('#rangeTo').addEventListener('change', renderRecap);

function computeRecap(from, to, allTime) {
  const inRange = logs().filter((l) => l.day >= from && l.day <= to && !l.backfill);
  const backfill = allTime ? logs().filter((l) => l.backfill) : [];
  const counted = [...inRange, ...backfill];
  const chapters = counted.reduce((s, l) => s + l.chapters, 0);
  const words = counted.reduce((s, l) => s + wordsOf(l), 0);
  const backfillCh = backfill.reduce((s, l) => s + l.chapters, 0);

  const perNovel = {};
  counted.forEach((l) => {
    const p = (perNovel[l.novelId] ||= { chapters: 0, words: 0 });
    p.chapters += l.chapters; p.words += wordsOf(l);
  });
  const top = Object.entries(perNovel).filter(([, v]) => v.chapters > 0)
    .map(([id, v]) => ({ n: state.novels[id], ...v })).sort((a, b) => b.chapters - a.chapters);

  const bySource = {};
  top.forEach((t) => (bySource[t.n.source || 'Other'] = (bySource[t.n.source || 'Other'] || 0) + t.words));
  const tags = {};
  top.forEach((t) => (t.n.tags || []).forEach((g) => (tags[g] = (tags[g] || 0) + t.chapters)));

  const perDay = {};
  inRange.forEach((l) => (perDay[l.day] = (perDay[l.day] || 0) + l.chapters));
  const activeDays = Object.keys(perDay).filter((d) => perDay[d] > 0).sort();
  let longest = 0, run = 0, prev = null;
  activeDays.forEach((d) => { run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; });

  const ns = novels();
  const completed = ns.filter((n) => n.finishedAt && n.finishedAt >= from && n.finishedAt <= to && n.status === 'completed');
  const started = ns.filter((n) => n.startedAt && n.startedAt >= from && n.startedAt <= to);
  const spanDays = Math.max(1, daysBetween(from, to < dayStr() ? to : dayStr()) + 1);

  return { from, to, chapters, words, backfillCh, top, bySource, tags, perDay, activeDays, longest, completed, started, spanDays, inRangeCh: chapters - backfillCh };
}
const currentStreak = () => streakInfo(readingDays(richDays(logs())), dayStr()).current;
function chartSvg(r) { return timeSvg(r.from, r.to, r.perDay, (v) => v + ' ch', 'Chapters over time'); }
function timeSvg(from, to, perDay, fmt, label) {
  const span = daysBetween(from, to) + 1;
  let buckets = [];
  if (span <= 62) {
    for (let i = 0; i < span; i++) { const d = addDays(from, i); buckets.push({ k: d, v: perDay[d] || 0, label: String(parseDay(d).getDate()) }); }
  } else {
    const map = {};
    Object.entries(perDay).forEach(([d, v]) => (map[d.slice(0, 7)] = (map[d.slice(0, 7)] || 0) + v));
    let cur = new Date(parseDay(from).getFullYear(), parseDay(from).getMonth(), 1);
    const end = parseDay(to);
    while (cur <= end) {
      const k = `${cur.getFullYear()}-${pad(cur.getMonth() + 1)}`;
      buckets.push({ k, v: map[k] || 0, label: cur.toLocaleDateString(undefined, { month: 'short' }) + (cur.getMonth() === 0 ? ` ’${String(cur.getFullYear()).slice(2)}` : '') });
      cur.setMonth(cur.getMonth() + 1);
    }
    if (buckets.length > 36) buckets = buckets.slice(-36);
  }
  return columnsSvg(buckets.map((b) => ({ key: b.k, label: b.label, value: b.v })), fmt, { label });
}
function renderRecap() {
  renderScopeSwitch();
  const sc = effScope();
  $('#periodChips').innerHTML = PERIODS.map(([k, l]) => `<button class="chip ${period === k ? 'active' : ''}" data-p="${k}">${l}</button>`).join('');
  $$('#periodChips .chip').forEach((c) => (c.onclick = () => { period = c.dataset.p; renderRecap(); }));
  $('#customRange').classList.toggle('hidden', period !== 'custom');
  let [from, to] = periodRange(period);
  if (period === 'custom') { $('#rangeFrom').value = from; $('#rangeTo').value = to; }
  if (sc !== 'novels' && period === 'all') { // all time reaches back to the first essay read, even before the first log
    const first = liveEssays().filter((e) => e.status === 'read' && e.readDay).map((e) => e.readDay).sort()[0];
    if (first && first < from) from = first;
  }
  const r = computeRecap(from, to, period === 'all');
  const label = PERIODS.find((p) => p[0] === period)[1];
  const rangeTxt = `${prettyDay(from)} – ${prettyDay(to)}`;

  if (sc === 'novels' && !novels().length) { $('#recapBody').innerHTML = `<div class="empty">Add a novel and log some chapters to see your recap.</div>`; return; }
  if (sc !== 'novels') return renderScopedRecap(r, sc, label, rangeTxt);

  const hours = r.words / 250 / 60; // ~250 wpm
  $('#recapBody').innerHTML = `
    <div class="recap-hero">
      <div class="label">${esc(label)} · ${esc(rangeTxt)}</div>
      <div class="big">${num(r.words)}</div>
      <div class="sub">words across ${num(r.chapters)} chapters${period === 'all' && r.backfillCh ? ` (incl. ${num(r.backfillCh)} read before tracking)` : ''}</div>
    </div>
    <div class="stats">
      <div class="stat"><b>${r.top.length}</b><span>novels read</span></div>
      <div class="stat"><b>${r.completed.length}</b><span>completed</span></div>
      <div class="stat"><b>${r.started.length}</b><span>started</span></div>
      <div class="stat"><b>${r.activeDays.length}</b><span>reading days</span></div>
      <div class="stat"><b>${(r.inRangeCh / r.spanDays).toFixed(1)}</b><span>chapters / day</span></div>
      <div class="stat"><b>${hours >= 10 ? Math.round(hours) : hours.toFixed(1)}h</b><span>est. reading time</span></div>
      <div class="stat"><b>${r.longest}</b><span>best streak (days)</span></div>
      <div class="stat"><b>${currentStreak()}</b><span>current streak</span></div>
      <div class="stat"><b>${r.top[0] ? num(r.top[0].chapters) : 0}</b><span>most in one novel</span></div>
    </div>
    ${r.activeDays.length ? `<div class="card"><h3>Chapters over time</h3>${chartSvg(r)}</div>` : ''}
    ${r.top.length ? `<div class="card"><h3>Top novels</h3>${hbars(r.top.slice(0, 8).map((t) => [t.n.title, t.chapters]), (v) => num(v) + ' ch')}</div>` : ''}
    ${Object.keys(r.bySource).length ? `<div class="card"><h3>By source</h3>${hbars(Object.entries(r.bySource).sort((a, b) => b[1] - a[1]), (v) => compact(v) + ' words')}</div>` : ''}
    ${Object.keys(r.tags).length ? `<div class="card"><h3>Top tags</h3>${hbars(Object.entries(r.tags).sort((a, b) => b[1] - a[1]).slice(0, 8), (v) => num(v) + ' ch')}</div>` : ''}
    ${r.completed.length ? `<div class="card"><h3>Finished</h3>${r.completed.map((n) => `<div>${esc(n.title)} <span class="muted">· ${n.rating ? '★'.repeat(n.rating) : 'unrated'}</span></div>`).join('')}</div>` : ''}
    <div class="recap-actions">
      <button class="primary" id="copyRecap">Copy recap</button>
      ${navigator.share ? '<button class="ghost" id="shareRecap">Share</button>' : ''}
    </div>`;
  const text = recapText(r, label, rangeTxt);
  $('#copyRecap').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Recap copied'); } catch { toast('Copy failed'); } };
  const sh = $('#shareRecap');
  if (sh) sh.onclick = () => navigator.share({ title: 'Reading recap', text }).catch(() => {});
}
function recapText(r, label, rangeTxt, x) {
  if (x) return scopedRecapText(r, label, rangeTxt, x);
  const lines = [
    `📚 Reading recap — ${label} (${rangeTxt})`,
    `${num(r.words)} words · ${num(r.chapters)} chapters · ${r.top.length} novels`,
    `${r.completed.length} completed · ${r.activeDays.length} reading days · best streak ${r.longest}d`,
  ];
  if (r.top.length) { lines.push('', 'Top reads:'); r.top.slice(0, 5).forEach((t, i) => lines.push(`${i + 1}. ${t.n.title} — ${num(t.chapters)} ch (${t.n.source || '—'})`)); }
  if (r.completed.length) { lines.push('', 'Finished:'); r.completed.forEach((n) => lines.push(`• ${n.title}${n.rating ? ' ' + '★'.repeat(n.rating) : ''}`)); }
  return lines.join('\n');
}

// Essays and All: the Novels recap above is left alone; this adds the essay parts around the same numbers.
const longestRun = (days) => { let longest = 0, run = 0, prev = null; days.forEach((d) => { run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = d; }); return longest; };
const plural = (n, one, many) => `${num(n)} ${n === 1 ? one : many}`;
const hoursText = (h) => (h >= 10 ? Math.round(h) : h.toFixed(1));
function scopedRecapData(r, sc) {
  const er = essayRecap(liveEssays(), Object.values(state.highlights || {}).filter((h) => !h.deleted), r.from, r.to);
  const withNovels = sc !== 'essays';
  const days = [...new Set([...(withNovels ? r.activeDays : []), ...er.read.map((e) => e.readDay)])].sort();
  const words = (withNovels ? r.words : 0) + er.words;
  const perDay = {};
  if (withNovels) logs().filter((l) => l.day >= r.from && l.day <= r.to && !l.backfill).forEach((l) => (perDay[l.day] = (perDay[l.day] || 0) + wordsOf(l)));
  er.read.forEach((e) => (perDay[e.readDay] = (perDay[e.readDay] || 0) + (e.words || 0)));
  Object.keys(perDay).forEach((d) => (perDay[d] = Math.max(0, perDay[d])));
  return { er, withNovels, days, longest: longestRun(days), words, perDay, hours: words / 250 / 60 };
}
function renderScopedRecap(r, sc, label, rangeTxt) {
  const x = scopedRecapData(r, sc), { er } = x;
  const stat = (v, l) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`;
  const novelTiles = x.withNovels && novels().length;
  const parts = [];
  if (x.withNovels && r.chapters) parts.push(`${num(r.chapters)} chapters${period === 'all' && r.backfillCh ? ` (incl. ${num(r.backfillCh)} read before tracking)` : ''}`);
  if (er.count) parts.push(plural(er.count, 'essay', 'essays'));
  if (x.words > 0) parts.push(`~${hoursText(x.hours)} h`);
  const tagUnit = sc === 'all' ? (v) => compact(v) + ' words' : (v) => plural(v, 'essay', 'essays');
  const tags = {};
  if (sc === 'all') { r.top.forEach((t) => (t.n.tags || []).forEach((g) => (tags[g] = (tags[g] || 0) + t.words))); er.read.forEach((e) => (e.tags || []).forEach((g) => (tags[g] = (tags[g] || 0) + (e.words || 0)))); }
  else Object.assign(tags, er.tags);
  const bySource = { ...(x.withNovels ? r.bySource : {}) };
  Object.entries(er.bySite).forEach(([k, v]) => (bySource[k] = (bySource[k] || 0) + v));
  const shown = er.read.slice(0, 10);
  $('#recapBody').innerHTML = `
    <div class="recap-hero">
      <div class="label">${esc(label)} · ${esc(rangeTxt)}</div>
      <div class="big">${num(x.words)}</div>
      <div class="sub">${esc(parts.join(' · ') || 'words')}</div>
    </div>
    <div class="stats">
      ${novelTiles ? stat(r.top.length, 'novels read') + stat(r.completed.length, 'completed') + stat(r.started.length, 'started') : ''}
      ${stat(er.count, 'essays read') + stat(er.favAdded, 'favourites added') + stat(er.highlightsSaved, 'highlights saved')}
      ${stat(x.days.length, 'reading days')}
      ${novelTiles ? stat((r.inRangeCh / r.spanDays).toFixed(1), 'chapters / day') : ''}
      ${stat(hoursText(x.hours) + 'h', 'est. reading time')}
      ${stat(x.longest, 'best streak (days)')}
      ${stat(currentStreak(), 'current streak')}
      ${novelTiles ? stat(r.top[0] ? num(r.top[0].chapters) : 0, 'most in one novel') : ''}
    </div>
    ${Object.values(x.perDay).some((v) => v > 0) ? `<div class="card"><h3>Words over time</h3>${timeSvg(r.from, r.to, x.perDay, (v) => compact(v) + ' w', 'Words over time')}</div>` : ''}
    ${sc === 'all' && r.top.length ? `<div class="card"><h3>Top novels</h3>${hbars(r.top.slice(0, 8).map((t) => [t.n.title, t.chapters]), (v) => num(v) + ' ch')}</div>` : ''}
    ${shown.length ? `<div class="card"><h3>Essays read</h3>${shown.map((e) => `<div>${esc(e.title || e.url || 'Untitled')} <span class="muted">· ${esc(e.site || '—')}${e.words ? ' · ' + compact(e.words) + 'w' : ''}</span></div>`).join('')}${er.read.length > shown.length ? `<div class="muted">and ${num(er.read.length - shown.length)} more</div>` : ''}</div>` : ''}
    ${Object.keys(bySource).length ? `<div class="card"><h3>By source</h3>${hbars(Object.entries(bySource).sort((a, b) => b[1] - a[1]), (v) => compact(v) + ' words')}</div>` : ''}
    ${Object.keys(tags).length ? `<div class="card"><h3>Top tags</h3>${hbars(Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 8), tagUnit)}</div>` : ''}
    ${sc === 'all' && r.completed.length ? `<div class="card"><h3>Finished</h3>${r.completed.map((n) => `<div>${esc(n.title)} <span class="muted">· ${n.rating ? '★'.repeat(n.rating) : 'unrated'}</span></div>`).join('')}</div>` : ''}
    <div class="recap-actions">
      <button class="primary" id="copyRecap">Copy recap</button>
      ${navigator.share ? '<button class="ghost" id="shareRecap">Share</button>' : ''}
    </div>`;
  const text = recapText(r, label, rangeTxt, { sc, ...x });
  $('#copyRecap').onclick = async () => { try { await navigator.clipboard.writeText(text); toast('Recap copied'); } catch { toast('Copy failed'); } };
  const sh = $('#shareRecap');
  if (sh) sh.onclick = () => navigator.share({ title: 'Reading recap', text }).catch(() => {});
}
function scopedRecapText(r, label, rangeTxt, x) {
  const { er, sc } = x, all = sc === 'all';
  const head = [`${num(x.words)} words`];
  if (x.withNovels) head.push(`${num(r.chapters)} chapters`, `${r.top.length} novels`);
  head.push(plural(er.count, 'essay', 'essays'));
  const lines = [
    `📚 Reading recap — ${label} (${rangeTxt})`,
    head.join(' · '),
    `${x.withNovels ? r.completed.length + ' completed · ' : ''}${x.days.length} reading days · best streak ${x.longest}d`,
  ];
  if (all && r.top.length) { lines.push('', 'Top reads:'); r.top.slice(0, 5).forEach((t, i) => lines.push(`${i + 1}. ${t.n.title} — ${num(t.chapters)} ch (${t.n.source || '—'})`)); }
  if (er.read.length) { lines.push('', 'Essays read:'); er.read.slice(0, 5).forEach((e, i) => lines.push(`${i + 1}. ${e.title || e.url || 'Untitled'} — ${e.site || '—'}${e.words ? ` (${compact(e.words)}w)` : ''}`)); }
  if (all && r.completed.length) { lines.push('', 'Finished:'); r.completed.forEach((n) => lines.push(`• ${n.title}${n.rating ? ' ' + '★'.repeat(n.rating) : ''}`)); }
  return lines.join('\n');
}

/* ---------------- History ---------------- */
let historyLimit = 60;
function renderHistory() {
  const all = historyRows(logs(), liveEssays());
  const shown = all.slice(0, historyLimit);
  let html = '', lastDay = null;
  shown.forEach((r) => {
    if (r.day !== lastDay) { html += `<li class="history-day">${esc(prettyDay(r.day))}</li>`; lastDay = r.day; }
    if (r.kind === 'essay') {
      const e = state.essays[r.id];
      html += `<li class="history-item"><span class="t">📄 ${esc(e.title || e.url)}</span>
      ${e.words > 0 ? `<span class="c">${compact(e.words)}w</span>` : ''}
      <button data-unreadessay="${e.id}" aria-label="Mark unread">×</button></li>`;
      return;
    }
    const l = state.logs[r.id];
    const n = state.novels[l.novelId];
    html += `<li class="history-item"><span class="t">${esc(n.title)}${l.backfill ? ' <span class="muted">· starting point</span>' : ''}</span>
      <span class="c">${l.chapters > 0 ? '+' : ''}${num(l.chapters)} ch · ${compact(wordsOf(l))}w</span>
      <button data-dellog="${l.id}" aria-label="Delete entry">×</button></li>`;
  });
  $('#historyList').innerHTML = html || '<li class="empty">No reading logged yet.</li>';
  $('#moreHistory').classList.toggle('hidden', all.length <= historyLimit);
}
$('#moreHistory').addEventListener('click', () => { historyLimit += 100; renderHistory(); });
$('#historyList').addEventListener('click', (e) => {
  const u = e.target.closest('[data-unreadessay]');
  if (u) {
    const ess = state.essays[u.dataset.unreadessay];
    const before = { status: ess.status, readDay: ess.readDay };
    put('essays', { ...ess, status: 'toread', readDay: null });
    return toast('Marked unread', { label: 'Undo', fn: () => put('essays', { ...state.essays[ess.id], ...before }) });
  }
  const b = e.target.closest('[data-dellog]');
  if (!b) return;
  if (confirm('Delete this entry? The novel\'s chapter count will be adjusted.')) { deleteLog(b.dataset.dellog); toast('Entry deleted'); }
});

/* ---------------- Settings ---------------- */
function renderSettings() {
  const cur = state.settings.accent || 'orange';
  $('#swatches').innerHTML = Object.entries(ACCENTS).map(([k, [l, d]]) =>
    `<button class="swatch ${k === cur ? 'active' : ''}" data-accent="${k}" style="--sw:${darkMQ.matches ? d : l}" aria-label="${k}" title="${k}"></button>`).join('');
  $('#defaultWpc').value = state.settings.defaultWpc;
  $('#sourcesInput').value = state.settings.sources.join(', ');
  $('#fetcherUrl').value = state.settings.fetcherUrl || '';
  $('#sampleSize').value = String(state.settings.sampleSize || 20);
  $('#versionInfo').textContent = `Shelfmark v${VERSION} · ${novels().length} novels · ${logs().length} log entries`;
  const signedIn = !!fb?.user;
  $('#accountInfo').textContent = !firebaseConfig?.apiKey
    ? 'Cloud sync isn\'t set up yet. Your library is stored on this device only. Paste your Firebase config below to enable sign-in and sync.'
    : signedIn ? `Signed in as ${fb.user.email}. Your library syncs across devices.` : 'Sign in with Google to sync your library across devices.';
  $('#settingsSignIn').classList.toggle('hidden', signedIn || !firebaseConfig?.apiKey);
  $('#settingsSignOut').classList.toggle('hidden', !signedIn);
  $('#emailAuth').classList.toggle('hidden', signedIn || !firebaseConfig?.apiKey);
  const fromFile = !!fileConfig?.apiKey;
  $('#setupCard').classList.toggle('hidden', fromFile);
  $('#cfgLink').classList.toggle('hidden', !firebaseConfig?.apiKey);
  $('#cfgClear').classList.toggle('hidden', !firebaseConfig?.apiKey);
  $('#setupInfo').innerHTML = firebaseConfig?.apiKey
    ? `Connected to Firebase project <b>${esc(firebaseConfig.projectId)}</b>. Use "Copy setup link" to set up another device in one tap.`
    : 'Paste the <code>firebaseConfig</code> from your Firebase console (Project settings → Your apps → Web app). Saved on this device only.';
  $('#cfgInput').classList.toggle('hidden', !!firebaseConfig?.apiKey);
  $('#cfgSave').classList.toggle('hidden', !!firebaseConfig?.apiKey);
}
$('#cfgSave').addEventListener('click', () => {
  const c = parseConfig($('#cfgInput').value);
  if (!c) return toast('Could not read that config — paste the whole firebaseConfig block');
  localStorage.setItem(CFG_KEY, JSON.stringify(c));
  location.reload();
});
$('#cfgLink').addEventListener('click', async () => {
  let link = location.origin + location.pathname + '#setup=' + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(firebaseConfig)))));
  if (fetcher()) link += '&fetcher=' + encodeURIComponent(fetcher());
  try { await navigator.clipboard.writeText(link); toast('Setup link copied — open it on your other device'); } catch { prompt('Copy this link', link); }
});
$('#cfgClear').addEventListener('click', async () => {
  if (!confirm('Remove cloud config from this device? Your library stays here.')) return;
  if (fb?.user) await fb.A.signOut(fb.auth);
  localStorage.removeItem(CFG_KEY);
  location.reload();
});
async function emailAuth(create) {
  if (!fb) return toast('Cloud sync not ready');
  const email = $('#authEmail').value.trim(), pass = $('#authPass').value;
  if (!email || pass.length < 6) return toast('Enter email and a 6+ character password');
  try {
    await (create ? fb.A.createUserWithEmailAndPassword : fb.A.signInWithEmailAndPassword)(fb.auth, email, pass);
    toast(create ? 'Account created' : 'Signed in');
  } catch (e) { toast('Sign-in failed: ' + e.code); }
}
$('#emailSignIn').addEventListener('click', () => emailAuth(false));
$('#emailSignUp').addEventListener('click', () => emailAuth(true));
$('#saveSettings').addEventListener('click', () => {
  const sources = [...new Set($('#sourcesInput').value.split(',').map((s) => s.trim()).filter(Boolean))];
  putSettings({ defaultWpc: int($('#defaultWpc').value) || 2000, sources: sources.length ? sources : DEFAULT_SOURCES });
  toast('Settings saved');
});
$('#swatches').addEventListener('click', (e) => {
  const b = e.target.closest('[data-accent]');
  if (b) putSettings({ accent: b.dataset.accent });
});
$('#saveFetcher').addEventListener('click', () => {
  let u = $('#fetcherUrl').value.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  $('#fetcherUrl').value = u;
  putSettings({ fetcherUrl: u, sampleSize: int($('#sampleSize').value) || 20 });
  toast('Auto-fetch saved');
});
$('#testFetcher').addEventListener('click', async () => {
  let u = $('#fetcherUrl').value.trim().replace(/\/+$/, '');
  if (!u) return toast('Enter the Worker URL first');
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { const j = await fetch(u).then((r) => r.json()); toast(j.service ? 'Worker is reachable ✓' : 'Unexpected reply from that URL'); }
  catch (e) { toast('Could not reach Worker: ' + e.message); }
});
$('#exportBtn').addEventListener('click', () => {
  const data = { app: 'shelfmark', version: VERSION, exportedAt: new Date().toISOString(), settings: state.settings, novels: Object.values(state.novels), logs: Object.values(state.logs), charts: Object.values(state.charts), essays: Object.values(state.essays), highlights: Object.values(state.highlights) };
  download(`shelfmark-${dayStr()}.json`, JSON.stringify(data, null, 2), 'application/json');
});
$('#exportCsvBtn').addEventListener('click', () => {
  const cols = ['title', 'author', 'source', 'status', 'chaptersRead', 'totalChapters', 'wpc', 'wordsRead', 'rating', 'tags', 'startedAt', 'finishedAt', 'url', 'notes'];
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = novels().map((n) => cols.map((c) => q(c === 'wordsRead' ? (n.chaptersRead || 0) * wpcOf(n) : c === 'tags' ? (n.tags || []).join('; ') : n[c])).join(','));
  download(`shelfmark-${dayStr()}.csv`, [cols.join(','), ...rows].join('\n'), 'text/csv');
});
$('#importFile').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.novels) || !Array.isArray(data.logs)) throw new Error('Not a Shelfmark export');
    let changed = 0;
    KINDS.forEach((k) => mergeByUpdatedAt(state[k], data[k]).forEach((o) => { cloudPut(k, o); changed++; }));
    if (data.settings && (data.settings.updatedAt || 0) > (state.settings.updatedAt || 0)) { state.settings = { ...state.settings, ...data.settings }; cloudPutSettings(); }
    persist(); render();
    toast(`Imported ${changed} records`);
  } catch (err) { toast('Import failed: ' + err.message); }
  e.target.value = '';
});
function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ---------------- Firebase sync ---------------- */
let fb = null; // { auth, db, api, user, unsubs }
// Resolves when the first sync merge is done, or straight away when there is nothing to wait for (no Firebase,
// signed out, or sync failed). handleShare awaits it (with a timeout) before its duplicate check.
let syncDone;
const syncReady = new Promise((r) => { syncDone = r; });
function setSync(s) {
  const dot = $('#syncState');
  dot.className = 'sync-dot ' + (s || '');
  dot.title = s === 'on' ? 'Synced' : s === 'busy' ? 'Syncing…' : 'Local only';
}
function renderAccount() {
  const btn = $('#accountBtn');
  btn.classList.remove('hidden');
  if (!firebaseConfig?.apiKey) { btn.textContent = 'Set up sync'; return; }
  btn.textContent = fb?.user ? (fb.user.displayName?.split(' ')[0] || 'Account') : 'Sign in';
}
async function initFirebase() {
  if (!firebaseConfig?.apiKey) { syncDone(); return; }
  try {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_V}`;
    const [app, auth, fs] = await Promise.all([import(`${base}/firebase-app.js`), import(`${base}/firebase-auth.js`), import(`${base}/firebase-firestore.js`)]);
    const fapp = app.initializeApp(firebaseConfig);
    fb = { auth: auth.getAuth(fapp), db: fs.getFirestore(fapp), A: auth, F: fs, user: null, unsubs: [] };
    auth.getRedirectResult(fb.auth).catch((e) => toast('Sign-in failed: ' + e.code));
    auth.onAuthStateChanged(fb.auth, (user) => {
      fb.user = user;
      renderAccount(); renderSettings();
      if (user) startSync(); else { stopSync(); syncDone(); }
    });
  } catch (e) {
    console.error(e);
    syncDone();
    toast('Cloud sync unavailable (offline?) — working locally');
  }
}
async function signIn() {
  if (!fb) return toast('Cloud sync not ready');
  const provider = new fb.A.GoogleAuthProvider();
  try { await fb.A.signInWithPopup(fb.auth, provider); }
  catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) await fb.A.signInWithRedirect(fb.auth, provider);
    else if (e.code !== 'auth/popup-closed-by-user') toast('Sign-in failed: ' + e.code);
  }
}
async function signOutNow() {
  if (!fb?.user) return;
  if (!confirm('Sign out? Your library stays on this device.')) return;
  await fb.A.signOut(fb.auth);
}
const colRef = (kind) => fb.F.collection(fb.db, 'users', fb.user.uid, kind);
const settingsRef = () => fb.F.doc(fb.db, 'users', fb.user.uid, 'meta', 'settings');

async function startSync() {
  setSync('busy');
  const { F } = fb;
  try {
    const toPush = [];
    for (const kind of KINDS) {
      const snap = await F.getDocs(colRef(kind));
      const remote = {};
      snap.forEach((d) => (remote[d.id] = d.data()));
      Object.entries(remote).forEach(([id, r]) => { const l = state[kind][id]; if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) state[kind][id] = r; });
      Object.entries(state[kind]).forEach(([id, l]) => { const r = remote[id]; if (!r || (l.updatedAt || 0) > (r.updatedAt || 0)) toPush.push([kind, l]); });
    }
    const sSnap = await F.getDoc(settingsRef());
    const rs = sSnap.exists() ? sSnap.data() : null;
    if (rs && (rs.updatedAt || 0) > (state.settings.updatedAt || 0)) state.settings = { ...state.settings, ...rs };
    else if (state.settings.updatedAt) await F.setDoc(settingsRef(), clean(state.settings));
    for (let i = 0; i < toPush.length; i += 400) {
      const batch = F.writeBatch(fb.db);
      toPush.slice(i, i + 400).forEach(([k, o]) => batch.set(F.doc(colRef(k), o.id), clean(o)));
      await batch.commit();
    }
    persist(); render();
    syncDone();
    fb.unsubs = KINDS.map((kind) => F.onSnapshot(colRef(kind), (snap) => {
      let changed = false;
      snap.docChanges().forEach((ch) => {
        const r = ch.doc.data(), l = state[kind][ch.doc.id];
        if (!l || (r.updatedAt || 0) > (l.updatedAt || 0)) { state[kind][ch.doc.id] = r; changed = true; }
      });
      if (changed) { persist(); render(); }
    }));
    fb.unsubs.push(F.onSnapshot(settingsRef(), (d) => {
      const r = d.data();
      if (r && (r.updatedAt || 0) > (state.settings.updatedAt || 0)) { state.settings = { ...state.settings, ...r }; persist(); render(); }
    }));
    setSync('on');
    if (toPush.length) toast(`Synced ${toPush.length} local changes`);
  } catch (e) {
    console.error(e);
    syncDone();
    setSync('');
    toast('Sync failed: ' + (e.code || e.message));
  }
}
function stopSync() {
  fb?.unsubs.forEach((u) => u());
  if (fb) fb.unsubs = [];
  setSync('');
}
function cloudPut(kind, obj) {
  if (!fb?.user) return;
  fb.F.setDoc(fb.F.doc(colRef(kind), obj.id), clean(obj)).catch((e) => toast('Cloud save failed: ' + e.code));
}
function cloudPutSettings() {
  if (!fb?.user) return;
  fb.F.setDoc(settingsRef(), clean(state.settings)).catch((e) => toast('Cloud save failed: ' + e.code));
}
$('#accountBtn').addEventListener('click', () => (fb && !fb.user ? signIn() : show('settings')));
$('#settingsSignIn').addEventListener('click', signIn);
$('#settingsSignOut').addEventListener('click', signOutNow);

/* ---------------- render + boot ---------------- */
function render() {
  applyAccent();
  if (currentView === 'library') renderLibrary();
  if (currentView === 'recap') renderRecap();
  if (currentView === 'charts') renderCharts();
  if (currentView === 'history') renderHistory();
  if (currentView === 'settings') renderSettings();
}
window.addEventListener('storage', (e) => { if (e.key === LS_KEY) { state = load(); render(); } });

if (pendingFetcher) {
  let u = pendingFetcher.trim().replace(/\/+$/, '');
  if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u;
  if (/^https:\/\//i.test(u)) { state.settings = { ...state.settings, fetcherUrl: u, updatedAt: Date.now() }; persist(); setTimeout(() => toast('Auto-fetch set up from link'), 600); }
}
if (!novels().some((n) => n.status === 'reading')) lib.status = 'all';
seedStarters(state.charts, state.settings) && persist();
renderAccount();
render();
/* ---------------- Which novel is this? ---------------- */
const pd = $('#pickNovelDialog');
let pickShare = null, pickPlan = null, pickChose = false;
function renderPickList(ids) {
  const rows = ids.map((id) => state.novels[id]).filter((n) => n && !n.deleted);
  $('#pickNovelList').innerHTML = rows.map((n) =>
    `<button type="button" data-novel="${esc(n.id)}"><span class="pick-title">${esc(n.title)}</span><span class="pick-meta">${esc(n.source || '')} · Ch ${esc(n.chaptersRead || 0)}</span></button>`).join('');
  return rows.length;
}
function openNovelPicker(share, plan) {
  pickShare = share; pickPlan = plan; pickChose = false;
  const shown = renderPickList(plan.candidates);
  $('#pickNovelEmpty').textContent = `No ${plan.source || 'matching'} novels yet`;
  $('#pickNovelEmpty').hidden = shown > 0;
  const total = allNovelIds(Object.values(state.novels || {})).length;
  $('#pickShowAll').hidden = total <= shown;
  setLibSide('novels', { stamp: false });
  pd.showModal();
}
function pickDone() { pickChose = true; pd.close(); }
$('#pickShowAll').addEventListener('click', () => {
  const shown = renderPickList(allNovelIds(Object.values(state.novels || {})));
  $('#pickNovelEmpty').hidden = shown > 0;
  $('#pickShowAll').hidden = true;
});
$('#pickNovelList').addEventListener('click', (e) => {
  const b = e.target.closest('[data-novel]');
  const novel = b && state.novels[b.dataset.novel];
  if (!novel) return;
  const share = pickShare;
  // Remember only real chapter links: a non-chapter URL's key can be too broad (site.com/novel).
  const k = chapterFromShare(share) ? shareKeyFor(share.url) : null;
  const prevKeys = novel.shareKeys;
  const chosen = k ? { ...novel, shareKeys: [...(novel.shareKeys || []).filter((x) => x !== k), k].slice(-5) } : novel;
  if (k) put('novels', chosen);
  pickDone();
  // Undo / "Save as essay instead" on the log toast must also forget the key this pick just added.
  const revert = k ? () => { const cur = state.novels[novel.id]; if (cur) put('novels', { ...cur, shareKeys: prevKeys || [] }); } : null;
  handleNovelPlan(share, planForNovel(share, chosen), { revert });
});
$('#pickAddNew').addEventListener('click', () => {
  const share = pickShare;
  pickDone();
  openNovel(null);
  nf_.url.value = share.url || '';
  nf_.url.dispatchEvent(new Event('input', { bubbles: true }));
  nf_.title.value = share.title || '';
});
$('#pickEssay').addEventListener('click', () => { const share = pickShare; pickDone(); saveShareAsEssaySafe(share); });
pd.addEventListener('close', () => {
  if (pickChose || !pickShare) return;
  const share = pickShare;
  toast('Share discarded', { label: 'Save as essay', fn: () => saveShareAsEssaySafe(share) });
});


initFirebase();
handleShare();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Novel sheet: remembered share links
$('#forgetShareKeys').addEventListener('click', () => {
  const n = state.novels[nf_.id.value];
  if (!n || !(n.shareKeys || []).length) return;
  const prev = n.shareKeys;
  put('novels', { ...n, shareKeys: [] });
  updateShareKeysRow();
  toast('Forgot share links', { label: 'Undo', fn: () => {
    const cur = state.novels[n.id];
    if (cur) put('novels', { ...cur, shareKeys: prev });
    if (nf_.id.value === n.id && nd.open) updateShareKeysRow();
  } });
});
function updateShareKeysRow() {
  const keys = state.novels[nf_.id.value]?.shareKeys || [];
  $('#shareKeysRow').classList.toggle('hidden', !keys.length);
  $('#shareKeysText').textContent = `Remembered share links: ${keys.length} ·`;
}
