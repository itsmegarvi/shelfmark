import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, chartHtml, rangeFor, chartName, periodLabel, BUILTIN_CHART, MEASURES, GROUPS, STARTER_CHARTS, seedStarters, liveCharts, effectiveDefault, nextOrder, mergeByUpdatedAt, filterOptions, distinctOrders, isSupportedChart } from '../stats.js';
import { novel, log } from './fixtures.mjs';
const T = '2026-11-28'; // a Saturday
const A = novel({ id: 'a', title: 'The Ninth Archive', author: 'K. Vale', source: 'Royal Road', status: 'reading', rating: 5, tags: ['Fantasy', 'Romance'], wpc: 2000 });
const B = novel({ id: 'b', title: 'Lord of Ash', source: 'WebNovel', status: 'completed', tags: ['Fantasy'], wpc: 1000 });
const C = novel({ id: 'c', title: 'Moonlit Forge', author: 'K. Vale', source: '', status: 'onhold', rating: 3 });
const logs = [
  log('a', '2026-11-02', 4), log('a', '2026-11-03', 3), log('b', '2026-11-03', 6),
  log('c', '2026-11-27', 1), log('c', '2026-11-27', -1),
  log('b', '2026-10-15', 3), log('a', '2026-01-05', 10, { backfill: true }),
];
const statusLabel = { reading: 'Reading', completed: 'Completed', onhold: 'On hold' };
const ctx = { novels: [A, B, C], logs, defaultWpc: 2000, today: T, statusLabel };
const agg = (o, c = ctx) => aggregate({ ...BUILTIN_CHART, ...o }, c);
const withLogs = (...extra) => ({ ...ctx, logs: [...logs, ...extra] });
const nf = { status: [], source: [], tag: [] };

test('exports lists', () => {
  assert.equal(MEASURES.length, 4);
  assert.equal(GROUPS.length, 9);
});
test('chapters by novel, month', () =>
  assert.deepEqual(agg({}), [{ key: 'a', label: 'The Ninth Archive', value: 7 }, { key: 'b', label: 'Lord of Ash', value: 6 }]));
test('words by source', () =>
  assert.deepEqual(agg({ measure: 'words', groupBy: 'source' }), [{ key: 'Royal Road', label: 'Royal Road', value: 14000 }, { key: 'WebNovel', label: 'WebNovel', value: 6000 }]));
test('time is words/250/60', () =>
  assert.ok(Math.abs(agg({ measure: 'time', groupBy: 'source' })[0].value - 14000 / 15000) < 1e-9));
test('novels by author, ties by label', () =>
  assert.deepEqual(agg({ measure: 'novels', groupBy: 'author' }), [{ key: 'K. Vale', label: 'K. Vale', value: 1 }, { key: 'Unknown', label: 'Unknown', value: 1 }]));
test('tag split double-counts', () =>
  assert.deepEqual(agg({ groupBy: 'tag' }), [{ key: 'Fantasy', label: 'Fantasy', value: 13 }, { key: 'Romance', label: 'Romance', value: 7 }]));
test('tag filter limits tag split', () =>
  assert.deepEqual(agg({ groupBy: 'tag', filters: { ...nf, tag: ['Fantasy'] } }), [{ key: 'Fantasy', label: 'Fantasy', value: 13 }]));
test('untagged bucket', () =>
  assert.deepEqual(agg({ groupBy: 'tag' }, withLogs(log('c', T, 2))).find((g) => g.key === 'Untagged'), { key: 'Untagged', label: 'Untagged', value: 2 }));
test('status uses labels', () =>
  assert.deepEqual(agg({ groupBy: 'status' }), [{ key: 'reading', label: 'Reading', value: 7 }, { key: 'completed', label: 'Completed', value: 6 }]));
test('rating labels', () =>
  assert.deepEqual(agg({ groupBy: 'rating' }), [{ key: 5, label: '★★★★★', value: 7 }, { key: 0, label: 'Unrated', value: 6 }]));
test('status filter', () =>
  assert.deepEqual(agg({ filters: { ...nf, status: ['completed'] } }), [{ key: 'b', label: 'Lord of Ash', value: 6 }]));
test('missing fields: source "" is Other', () =>
  assert.deepEqual(agg({ groupBy: 'source', period: 'all' }, withLogs(log('c', T, 2))).find((g) => g.key === 'Other'), { key: 'Other', label: 'Other', value: 2 }));
test('stale filter matches nothing', () =>
  assert.deepEqual(agg({ filters: { ...nf, source: ['Gone'] } }), []));
test('empty context', () =>
  assert.deepEqual(agg({}, { ...ctx, novels: [], logs: [] }), []));
test('month split, year, zero-filled', () => {
  const r = agg({ groupBy: 'month', period: 'year' });
  assert.equal(r.length, 11);
  assert.deepEqual(r.map((g) => g.key), ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  assert.deepEqual(r.map((g) => g.value), [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 13]);
});
test('negative month clamps to 0', () => {
  const r = agg({ groupBy: 'month', period: 'year' }, withLogs(log('a', '2026-02-01', -5)));
  assert.equal(r.find((g) => g.key === '2026-02').value, 0);
});
test('weekday split, all time, no backfill', () => {
  const r = agg({ groupBy: 'weekday', period: 'all' });
  assert.deepEqual(r.map((g) => g.key), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.deepEqual(r.map((g) => g.value), [4, 9, 0, 3, 0, 0, 0]);
});
test('all-time novel split includes backfill', () =>
  assert.deepEqual(agg({ period: 'all' }), [{ key: 'a', label: 'The Ninth Archive', value: 17 }, { key: 'b', label: 'Lord of Ash', value: 9 }]));
test('pie folds to 6 + n more', () => {
  const ns = Array.from({ length: 9 }, (_, i) => novel({ id: `n${i}` }));
  const ls = ns.map((n, i) => log(n.id, T, 9 - i));
  const r = agg({ type: 'pie' }, { ...ctx, novels: ns, logs: ls });
  assert.equal(r.length, 7);
  assert.deepEqual(r[6], { key: '__more', label: '3 more', value: 6 });
});
test('bar folds to 12 + n more', () => {
  const ns = Array.from({ length: 15 }, (_, i) => novel({ id: `n${i}` }));
  const ls = ns.map((n, i) => log(n.id, T, 15 - i));
  const r = agg({ type: 'bar' }, { ...ctx, novels: ns, logs: ls });
  assert.equal(r.length, 13);
  assert.deepEqual(r[12], { key: '__more', label: '3 more', value: 6 });
});
test('month split caps at 36', () => {
  const r = agg({ groupBy: 'month', period: 'all' }, withLogs(log('a', '2022-01-10', 1)));
  assert.equal(r.length, 36);
  assert.equal(r[0].key, '2023-12');
});
test('rangeFor every period', () => {
  const r = (period, first = '2026-10-15') => rangeFor({ ...BUILTIN_CHART, period }, T, first);
  assert.deepEqual(r('week'), ['2026-11-23', T]);
  assert.deepEqual(r('month'), ['2026-11-01', T]);
  assert.deepEqual(r('lastmonth'), ['2026-10-01', '2026-10-31']);
  assert.deepEqual(r('30d'), ['2026-10-30', T]);
  assert.deepEqual(r('year'), ['2026-01-01', T]);
  assert.deepEqual(r('all'), ['2026-10-15', T]);
  assert.deepEqual(r('all', null), [T, T]);
  assert.deepEqual(rangeFor({ ...BUILTIN_CHART, period: 'custom', from: '2026-11-01', to: '2026-11-10' }, T, null), ['2026-11-01', '2026-11-10']);
  assert.deepEqual(rangeFor({ ...BUILTIN_CHART, period: 'custom' }, T, null), ['2026-11-22', T]);
});
test('periodLabel', () => {
  assert.equal(periodLabel({ ...BUILTIN_CHART, period: 'year' }), 'This year');
  const d = (n) => new Date(2026, 10, n).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  assert.equal(periodLabel({ ...BUILTIN_CHART, period: 'custom', from: '2026-11-01', to: '2026-11-10' }), `${d(1)} – ${d(10)}`);
});
test('chartName', () => {
  assert.equal(chartName(BUILTIN_CHART), 'Chapters by novel · This month');
  assert.equal(chartName({ ...BUILTIN_CHART, measure: 'time', groupBy: 'weekday', period: 'all' }), 'Reading time by weekday · All time');
  const d = (n) => new Date(2026, 10, n).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  assert.equal(chartName({ ...BUILTIN_CHART, period: 'custom', from: '2026-11-01', to: '2026-11-10' }), `Chapters by novel · ${d(1)} – ${d(10)}`);
});

test('status split: missing status falls back to Unknown without throwing', () => {
  const U = novel({ id: 'u', title: 'No Status', status: undefined });
  const r = agg({ groupBy: 'status' }, { ...ctx, novels: [A, B, C, U], logs: [...logs, log('u', '2026-11-05', 2)] });
  assert.ok(r.some((x) => x.key === 'unknown' && x.label === 'Unknown' && x.value === 2));
});

test('weekday buckets clamp at 0', () => {
  const r = agg({ groupBy: 'weekday', period: 'all' }, { ...ctx, logs: [log('a', '2026-11-02', 4), log('a', '2026-11-03', -3)] });
  assert.equal(r.find((x) => x.key === 'Tue').value, 0);
});

test('chartName uses an explicit today for custom defaults', () => {
  const d = (n) => new Date(2026, 5, n).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  assert.equal(chartName({ ...BUILTIN_CHART, period: 'custom' }, '2026-06-10'), `Chapters by novel · ${d(4)} – ${d(10)}`);
});

test('seed fills an empty map', () => {
  const charts = {}, settings = { updatedAt: 123 };
  assert.equal(seedStarters(charts, settings), true);
  assert.equal(Object.keys(charts).length, 4);
  assert.ok(Object.values(charts).every((c) => c.updatedAt === 0));
  assert.equal(settings.defaultChartId, 'starter-novels-month');
  assert.equal(settings.updatedAt, 123);
  assert.equal(seedStarters(charts, settings), false);
});
test('seed keeps tombstones', () => {
  const charts = { 'starter-source-year': { id: 'starter-source-year', deleted: true, updatedAt: 5 } };
  seedStarters(charts, {});
  assert.equal(charts['starter-source-year'].deleted, true);
  assert.equal(charts['starter-source-year'].updatedAt, 5);
  assert.equal(Object.keys(charts).length, 4);
});
test('seed respects an existing default', () => {
  const a = { defaultChartId: 'x' }, b = { defaultChartId: null };
  seedStarters({}, a); seedStarters({}, b);
  assert.equal(a.defaultChartId, 'x');
  assert.equal(b.defaultChartId, null);
});
test('seed adds deep copies', () => {
  const charts = {};
  seedStarters(charts, {});
  charts['starter-novels-month'].filters.tag.push('x');
  assert.deepEqual(STARTER_CHARTS[0].filters.tag, []);
});
test('effectiveDefault', () => {
  const charts = {};
  seedStarters(charts, {});
  assert.equal(effectiveDefault(charts, { defaultChartId: 'starter-weekday-all' }).id, 'starter-weekday-all');
  charts['starter-weekday-all'].deleted = true;
  charts['starter-novels-month'].deleted = true;
  assert.equal(effectiveDefault(charts, { defaultChartId: 'starter-weekday-all' }).id, 'starter-source-year');
  assert.equal(effectiveDefault({}, {}), BUILTIN_CHART);
  assert.deepEqual(liveCharts(charts).map((c) => c.order), [2, 4]);
});
test('nextOrder counts deleted charts', () => {
  assert.equal(nextOrder({ a: { order: 2 }, b: { order: 7, deleted: true } }), 8);
  assert.equal(nextOrder({}), 1);
});
test('mergeByUpdatedAt tolerates missing kind', () => {
  assert.deepEqual(mergeByUpdatedAt({}, undefined), []);
  const t = { x: { id: 'x', updatedAt: 5 } };
  const r = mergeByUpdatedAt(t, [{ id: 'x', updatedAt: 3 }, { id: 'y', updatedAt: 1 }, {}]);
  assert.deepEqual(r.map((o) => o.id), ['y']);
  assert.equal(t.x.updatedAt, 5);
});
test('mergeByUpdatedAt ignores null and non-array', () => {
  assert.deepEqual(mergeByUpdatedAt({}, null), []);
  assert.deepEqual(mergeByUpdatedAt({}, { a: 1 }), []);
});
test('filterOptions appends selected values that no longer exist', () => {
  assert.deepEqual(filterOptions(['a', 'b'], ['b', 'Gone']), ['a', 'b', 'Gone']);
  assert.deepEqual(filterOptions(['a'], undefined), ['a']);
});
test('distinctOrders renumbers only when neighbours tie', () => {
  assert.deepEqual(distinctOrders([{ order: 1 }, { order: 2 }]), []);
  const a = { id: 'a', order: 3 }, b = { id: 'b', order: 3 }, c = { id: 'c', order: 3 };
  assert.deepEqual(distinctOrders([a, b, c]).map(([x, o]) => [x.id, o]), [['b', 4], ['c', 5]]);
});

test('isSupportedChart rejects unknown measure, groupBy, period and type', () => {
  assert.equal(isSupportedChart({ ...BUILTIN_CHART, measure: 'pages' }), false);
  assert.equal(isSupportedChart({ ...BUILTIN_CHART, groupBy: 'genre' }), false);
  assert.equal(isSupportedChart({ ...BUILTIN_CHART, period: 'quarter' }), false);
  assert.equal(isSupportedChart({ ...BUILTIN_CHART, type: 'line' }), false);
});
test('isSupportedChart accepts the builtin and every starter chart', () => {
  assert.equal(isSupportedChart(BUILTIN_CHART), true);
  for (const c of STARTER_CHARTS) assert.equal(isSupportedChart(c), true, c.id);
});
test('aggregate with an unknown groupBy returns no groups', () =>
  assert.deepEqual(agg({ groupBy: 'genre' }), []));

/* ---------------- scope: novels / essays / all ---------------- */
const e1 = { id: 'e1', title: 'Notes on Attention', author: 'M. Ortiz', site: 'essays.example', words: 5000, tags: ['Craft'], status: 'read', readDay: '2026-11-05' };
const e2 = { id: 'e2', title: 'Why Serial Fiction Works', author: 'K. Vale', site: 'blog.example', words: 2000, tags: ['Fantasy'], status: 'read', readDay: '2026-11-27' };
const e3 = { id: 'e3', title: 'Unread', status: 'toread', readDay: null, words: 900 };
const sc = (scope, o = {}, extra = {}) => agg(o, { ...ctx, essays: [e1, e2, e3], scope, ...extra });
const row = (key, label, value) => ({ key, label, value });
const novelsResult = [row('a', 'The Ninth Archive', 7), row('b', 'Lord of Ash', 6)];

test('scope novels unchanged', () => assert.deepEqual(sc('novels'), novelsResult));
test('missing scope = novels', () => assert.deepEqual(agg({}, { ...ctx, essays: [e1, e2, e3] }), novelsResult));
test('essays words by title', () =>
  assert.deepEqual(sc('essays', { measure: 'words' }), [row('e1', 'Notes on Attention', 5000), row('e2', 'Why Serial Fiction Works', 2000)]));
test('all words by type', () =>
  assert.deepEqual(sc('all', { measure: 'words', groupBy: 'type' }), [row('novels', 'Novels', 20000), row('essays', 'Essays', 7000)]));
test('essays add no chapters', () => assert.deepEqual(sc('all'), novelsResult));
test('all titles by author', () =>
  assert.deepEqual(sc('all', { measure: 'novels', groupBy: 'author' }), [row('K. Vale', 'K. Vale', 2), row('M. Ortiz', 'M. Ortiz', 1), row('Unknown', 'Unknown', 1)]));
test('all words by source', () =>
  assert.deepEqual(sc('all', { measure: 'words', groupBy: 'source' }), [row('Royal Road', 'Royal Road', 14000), row('WebNovel', 'WebNovel', 6000), row('essays.example', 'essays.example', 5000), row('blog.example', 'blog.example', 2000)]));
test('all words by tag', () =>
  assert.deepEqual(sc('all', { measure: 'words', groupBy: 'tag' }), [row('Fantasy', 'Fantasy', 22000), row('Romance', 'Romance', 14000), row('Craft', 'Craft', 5000)]));
test('all words by status', () =>
  assert.deepEqual(sc('all', { measure: 'words', groupBy: 'status' }), [row('reading', 'Reading', 14000), row('essay', 'Essay', 7000), row('completed', 'Completed', 6000)]));
test('essay status filter', () =>
  assert.deepEqual(sc('all', { measure: 'words', filters: { ...nf, status: ['essay'] } }), [row('e1', 'Notes on Attention', 5000), row('e2', 'Why Serial Fiction Works', 2000)]));
test('essays weekday, all time', () =>
  assert.deepEqual(sc('essays', { measure: 'words', groupBy: 'weekday', period: 'all' }).map((g) => g.value), [0, 0, 0, 5000, 2000, 0, 0]));
test('essays chapters empty', () => assert.deepEqual(sc('essays'), []));
test('type outside all', () =>
  assert.deepEqual(sc('novels', { measure: 'words', groupBy: 'type' }), [row('novels', 'Novels', 20000)]));
test('essay with null words counts as a title', () =>
  assert.deepEqual(sc('essays', { measure: 'novels' }, { essays: [{ ...e2, words: null }] }), [row('e2', 'Why Serial Fiction Works', 1)]));
test('essay rating is Unrated', () =>
  assert.deepEqual(sc('essays', { measure: 'words', groupBy: 'rating' }), [row(0, 'Unrated', 7000)]));
test('essays by month, all time, spans essay months', () =>
  assert.deepEqual(sc('essays', { measure: 'words', groupBy: 'month', period: 'all' }, { logs: [] }).map((g) => g.value), [7000]));
test('all scope with zero essays equals novels', () => {
  for (const o of [{}, { measure: 'words', groupBy: 'source' }, { measure: 'novels', groupBy: 'author' }, { groupBy: 'tag' }, { groupBy: 'status' }, { groupBy: 'rating' }, { groupBy: 'month', period: 'year' }, { groupBy: 'weekday', period: 'all' }, { groupBy: 'source', period: 'all' }])
    assert.deepEqual(sc('all', o, { essays: [] }), sc('novels', o), JSON.stringify(o));
});
test('chartName titles', () =>
  assert.equal(chartName({ ...BUILTIN_CHART, measure: 'novels' }, T, { titles: true }), 'Titles by title · This month'));
test('type supported', () => assert.equal(isSupportedChart({ ...BUILTIN_CHART, groupBy: 'type' }), true));

test('early essay: novels scope month keys ignore it; all scope starts at the essay month', () => {
  const early = { ...e1, id: 'e0', readDay: '2025-12-10' };
  const keys = (scope, essays) => agg({ period: 'all', groupBy: 'month', measure: 'words' }, { ...ctx, essays, scope }).map((g) => g.key);
  assert.deepEqual(keys('novels', [early]), keys('novels', []));
  assert.equal(keys('all', [early])[0], '2025-12');
});
test('tag pie footnote follows the Titles label', () => {
  const g = [{ key: 'a', label: 'A', value: 2 }, { key: 'b', label: 'B', value: 1 }];
  const spec = { measure: 'chapters', groupBy: 'tag', type: 'pie' };
  assert.ok(chartHtml(spec, g, ['#111', '#222']).includes('Novels with several tags count once per tag.'));
  assert.ok(chartHtml(spec, g, ['#111', '#222'], { titles: true }).includes('Titles with several tags count once per tag.'));
});
