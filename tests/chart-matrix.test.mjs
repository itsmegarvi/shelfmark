import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, chartHtml, piePalette, MEASURES, GROUPS, BUILTIN_CHART } from '../stats.js';
import { novel, log } from './fixtures.mjs';

const ACC = { orange: ['#c2410c', '#fb923c'], rose: ['#be123c', '#fb7185'], violet: ['#6d28d9', '#a78bfa'], blue: ['#1d4ed8', '#60a5fa'], teal: ['#0f766e', '#2dd4bf'], green: ['#15803d', '#4ade80'], gold: ['#a16207', '#facc15'] };
const colors = piePalette(ACC, 'orange', false);
const today = '2026-11-28';
const statuses = ['reading', 'completed', 'onhold', 'dropped'];
const sources = ['Royal Road', 'WebNovel', 'Scribble Hub', 'Wuxiaworld', 'Other', '', 'Kindle', 'AO3'];
const novels = Array.from({ length: 20 }, (_, i) => novel({
  id: `n${i}`, title: `Novel ${i}`, author: `Author ${i % 9}`, source: sources[i % sources.length], status: statuses[i % 4],
  rating: i % 6, tags: i % 3 ? [`Tag ${i % 10}`, `Tag ${(i + 3) % 10}`] : [], wpc: 800 + i * 100,
}));
const logs = [];
for (let m = 0; m < 40; m++) { // 40 months ending Nov 2026
  const d = new Date(2026, 10 - m, 1);
  const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  for (let k = 0; k < 4; k++) logs.push(log(`n${(m * 4 + k) % 20}`, `${ym}-${String(3 + k * 6).padStart(2, '0')}`, 1 + ((m + k) % 7)));
}
const ctx = { novels, logs, defaultWpc: 2000, today, statusLabel: { reading: 'Reading', completed: 'Completed', onhold: 'On hold', dropped: 'Dropped' } };

for (const [measure] of MEASURES) for (const [groupBy] of GROUPS) for (const type of ['bar', 'pie']) {
  test(`matrix: ${measure} x ${groupBy} x ${type}`, () => {
    const spec = { ...BUILTIN_CHART, measure, groupBy, type, period: 'all' };
    const groups = aggregate(spec, ctx);
    assert.ok(groups.length > 0);
    const html = chartHtml(spec, groups, colors);
    assert.ok(html.length > 0);
    if (html.includes('class="slice"')) {
      const fills = [...html.matchAll(/class="slice"[^>]*?(?:fill|stroke)="([^"]+)"/g)].map((m) => m[1]);
      assert.ok(fills.length > 0);
      assert.equal(new Set(fills).size, fills.length, 'pie repeats a slice colour');
    }
    if (groupBy !== 'month' && groupBy !== 'weekday') assert.ok(groups.length <= 13, `${groups.length} groups`);
  });
}
