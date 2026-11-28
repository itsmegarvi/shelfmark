import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatValue, piePalette, pieSvg, columnsSvg, chartHtml, hbars, num, BUILTIN_CHART } from '../stats.js';
const ACC = { orange: ['#c2410c', '#fb923c'], rose: ['#be123c', '#fb7185'], violet: ['#6d28d9', '#a78bfa'], blue: ['#1d4ed8', '#60a5fa'], teal: ['#0f766e', '#2dd4bf'], green: ['#15803d', '#4ade80'], gold: ['#a16207', '#facc15'] };
const g = (label, value, key = label) => ({ key, label, value });
const fmt = (v) => v + ' ch';

test('formatValue', () => {
  assert.equal(formatValue('chapters', 1234), num(1234) + ' ch');
  assert.equal(formatValue('time', 14000 / 15000), '0.9h');
  assert.equal(formatValue('time', 12.4), '12h');
  assert.equal(formatValue('novels', 3), '3');
});

test('piePalette', () => {
  const p = piePalette(ACC, 'green', false);
  assert.equal(p.length, 7);
  assert.equal(p[0], '#15803d');
  assert.equal(p[1], '#1d4ed8');
  assert.equal(new Set(p).size, 7);
  const d = piePalette(ACC, 'blue', true);
  assert.equal(d[0], '#60a5fa');
  assert.equal(d.filter((c) => c === '#60a5fa').length, 1);
  assert.equal(piePalette(ACC, 'nope', false)[0], '#c2410c');
});

test('pieSvg escapes labels', () => {
  const s = pieSvg([g('<b>x</b>', 1), g('y', 1)], ['#111', '#222'], fmt);
  assert.ok(s.includes('&lt;b&gt;'));
  assert.ok(!s.includes('<b>x'));
});

test('pieSvg single slice is a ring at 100%', () => {
  const s = pieSvg([g('a', 5)], ['#111'], fmt);
  assert.ok(s.includes('<circle'));
  assert.ok(s.includes('100%'));
});

test('pieSvg colours in order, more is muted', () => {
  const colors = ['#aaa111', '#bbb222', '#ccc333'];
  const s = pieSvg([g('a', 3), g('b', 2), g('2 more', 1, '__more')], colors, fmt);
  const paths = s.match(/<path class="slice"[^>]*>/g);
  assert.equal(paths.length, 3);
  assert.equal((s.match(/class="slice"/g) || []).length, 3);
  assert.ok(paths[0].includes(colors[0]));
  assert.ok(paths[1].includes(colors[1]));
  assert.ok(paths[2].includes('var(--muted)'));
  assert.ok(s.includes('pie-legend'));
});

test('chartHtml empty groups', () => {
  assert.ok(chartHtml(BUILTIN_CHART, [], [], {}).includes('Nothing logged for this chart yet'));
  assert.ok(chartHtml(BUILTIN_CHART, [], [], { mini: true }).includes('No data'));
});

test('chartHtml tag pie footnote, mini has no legend', () => {
  const spec = { ...BUILTIN_CHART, groupBy: 'tag', type: 'pie' };
  const groups = [g('Fantasy', 3), g('Romance', 2)];
  const full = chartHtml(spec, groups, ['#111', '#222'], {});
  assert.ok(full.includes('pie-legend'));
  assert.ok(full.includes('class="hint"'));
  const mini = chartHtml(spec, groups, ['#111', '#222'], { mini: true });
  assert.ok(!mini.includes('pie-legend'));
  assert.ok(!mini.includes('class="hint"'));
});

test('chartHtml bar routing', () => {
  const groups = [g('2026-11', 3), g('2026-12', 2)];
  assert.ok(chartHtml({ ...BUILTIN_CHART, groupBy: 'month' }, groups, [], {}).includes('class="chart"'));
  assert.ok(chartHtml({ ...BUILTIN_CHART, groupBy: 'weekday' }, groups, [], {}).includes('class="chart"'));
  assert.ok(chartHtml({ ...BUILTIN_CHART, groupBy: 'novel' }, groups, [], {}).includes('class="hbars"'));
});

test('columnsSvg mini has no text; full has axis text and tooltips', () => {
  const groups = [g('a', 3), g('b', 0)];
  const mini = columnsSvg(groups, fmt, { mini: true });
  assert.ok(!mini.includes('<text'));
  assert.ok(mini.includes('preserveAspectRatio="none"'));
  assert.ok(!columnsSvg(groups, fmt).includes('preserveAspectRatio'));
  const full = columnsSvg(groups, fmt);
  assert.ok(full.includes('<text'));
  assert.ok(full.includes('<title>a: 3 ch</title>'));
});

test('hbars mini: first 5 tracks, no names or values', () => {
  const entries = Array.from({ length: 8 }, (_, i) => [`n${i}`, 8 - i]);
  const s = hbars(entries, fmt, { mini: true });
  assert.equal((s.match(/class="track"/g) || []).length, 5);
  assert.ok(!s.includes('class="name"') && !s.includes('class="val"'));
  assert.ok(hbars(entries, fmt).includes('class="name"'));
});

test('chartHtml treats all-zero groups as empty', () => {
  const zero = [g('Mon', 0), g('Tue', 0)];
  assert.ok(chartHtml({ ...BUILTIN_CHART, groupBy: 'weekday', type: 'pie' }, zero, ACC.orange).includes('Nothing logged for this chart yet'));
  assert.ok(chartHtml({ ...BUILTIN_CHART, groupBy: 'weekday', type: 'pie' }, zero, ACC.orange, { mini: true }).includes('No data'));
  assert.ok(chartHtml(BUILTIN_CHART, zero, []).includes('Nothing logged for this chart yet'));
});

test('chartHtml never draws a pie for month: it draws columns', () => {
  const groups = [g('Jan', 3, '2026-01'), g('Feb', 5, '2026-02'), g('Mar', 2, '2026-03')];
  const html = chartHtml({ ...BUILTIN_CHART, groupBy: 'month', type: 'pie' }, groups, ['#111', '#222'], {});
  assert.ok(html.includes('class="chart"'));
  assert.ok(!html.includes('class="slice"'));
});
