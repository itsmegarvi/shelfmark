import { test } from 'node:test';
import assert from 'node:assert/strict';
import { perDayChapters, streakInfo, firstLogDay, addDays } from '../stats.js';
import { log } from './fixtures.mjs';
const T = '2026-11-28'; // a Saturday

test('perDayChapters nets corrections and ignores backfill', () => {
  assert.deepEqual(perDayChapters([log('a', '2026-11-27', 2), log('a', '2026-11-27', -2), log('a', T, 3), log('a', T, 50, { backfill: true })]),
    { '2026-11-27': 0, [T]: 3 });
});
test('read today: counts back from today', () =>
  assert.deepEqual(streakInfo({ '2026-11-26': 1, '2026-11-27': 2, [T]: 3 }, T), { current: 3, best: 3, readToday: true, chaptersToday: 3 }));
test('only yesterday read: streak survives until midnight', () =>
  assert.deepEqual(streakInfo({ '2026-11-26': 1, '2026-11-27': 1 }, T), { current: 2, best: 2, readToday: false, chaptersToday: 0 }));
test('gap resets current, best is all-time', () => {
  const pd = { '2026-10-01': 1, '2026-10-02': 1, '2026-10-03': 1, '2026-10-04': 1, '2026-10-05': 1, '2026-11-27': 1, [T]: 1 };
  assert.deepEqual(streakInfo(pd, T), { current: 2, best: 5, readToday: true, chaptersToday: 1 });
});
test('net-zero day breaks the streak', () =>
  assert.equal(streakInfo({ '2026-11-26': 1, '2026-11-27': 0, [T]: 1 }, T).current, 1));
test('no reading at all', () =>
  assert.deepEqual(streakInfo({}, T), { current: 0, best: 0, readToday: false, chaptersToday: 0 }));
test('firstLogDay skips backfill', () =>
  assert.equal(firstLogDay([log('a', '2026-01-05', 9, { backfill: true }), log('a', '2026-10-15', 1), log('a', T, 1)]), '2026-10-15'));
test('DST: streak and addDays across the US fall-back day', () => {
  const old = process.env.TZ; process.env.TZ = 'America/New_York';
  try {
    assert.equal(addDays('2026-11-01', 1), '2026-11-02');
    assert.equal(streakInfo({ '2026-10-31': 1, '2026-11-01': 1, '2026-11-02': 1 }, '2026-11-02').current, 3);
  } finally { process.env.TZ = old; }
});

import { weekStrip, streakNudge } from '../stats.js';
test('weekStrip: Saturday, not read yet', () => {
  const w = weekStrip({ '2026-11-23': 1, '2026-11-24': 2, '2026-11-25': 0, '2026-11-27': 4 }, '2026-11-28');
  assert.deepEqual(w.map((d) => d.state), ['read', 'read', 'none', 'none', 'read', 'today', 'future']);
  assert.equal(w.map((d) => d.letter).join(''), 'MTWTFSS');
  assert.equal(w[0].day, '2026-11-23');
});
test('weekStrip: Sunday still belongs to the week starting Monday', () =>
  assert.equal(weekStrip({}, '2026-11-29')[0].day, '2026-11-23'));
test('weekStrip: read today shows as read', () =>
  assert.equal(weekStrip({ '2026-11-28': 3 }, '2026-11-28')[5].state, 'read'));
test('nudges', () => {
  assert.deepEqual(streakNudge({ current: 3, readToday: true, chaptersToday: 1 }), { text: '✓ Read today · 1 chapter', tone: 'good' });
  assert.deepEqual(streakNudge({ current: 3, readToday: true, chaptersToday: 4 }), { text: '✓ Read today · 4 chapters', tone: 'good' });
  assert.deepEqual(streakNudge({ current: 12, readToday: false, chaptersToday: 0 }), { text: 'Read 1 chapter today to make it 13', tone: 'accent' });
  assert.deepEqual(streakNudge({ current: 0, readToday: false, chaptersToday: 0 }), { text: 'Read a chapter to start a streak', tone: 'accent' });
});

import { monthCalendar } from '../stats.js';
const pd = { '2026-11-02': 10, '2026-11-03': 5, '2026-11-04': 4, '2026-11-05': -1 };
test('current month layout, levels and stats', () => {
  const c = monthCalendar(pd, '2026-11', '2026-11-28', '2026-09');
  assert.equal(c.lead, 6);                 // 1 Nov 2026 is a Sunday
  assert.equal(c.cells.length, 30);
  assert.deepEqual(c.cells.slice(1, 5).map((x) => x.level), [2, 2, 1, 0]);
  assert.ok(c.cells[27].isToday && !c.cells[27].isFuture && c.cells[28].isFuture);
  assert.equal(c.daysRead, 3);
  assert.equal(c.chPerDay, 0.6);           // 18 / 28
  assert.equal(c.prevYm, '2026-10');
  assert.equal(c.nextYm, null);
});
test('past month: no future cells, full-month average, bounded prev', () => {
  const c = monthCalendar({ '2026-09-30': 3 }, '2026-09', '2026-11-28', '2026-09');
  assert.ok(c.cells.every((x) => !x.isFuture && !x.isToday));
  assert.equal(c.chPerDay, 0.1);           // 3 / 30
  assert.equal(c.prevYm, null);
  assert.equal(c.nextYm, '2026-10');
});
