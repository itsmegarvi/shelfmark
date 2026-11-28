import { test } from 'node:test';
import assert from 'node:assert/strict';
import { essayFilterOptions, earliestReadYm, normUrl, parseShare, planShare, showEssaysIntro, essayReads, unlinkHighlights, relinkHighlights, newEssay, perDayReading, readingDays, highlightMatches, sortHighlights, historyRows } from '../essays.js';
import { perDayChapters } from '../stats.js';
import { log } from './fixtures.mjs';

test('normUrl strips noise', () => {
  assert.equal(normUrl('https://www.Example.com/post/?utm_source=x&id=3#:~:text=hi'), 'example.com/post?id=3');
});
test('normUrl ignores protocol', () => {
  assert.equal(normUrl('http://example.com/post'), 'example.com/post');
});
test('normUrl root', () => {
  assert.equal(normUrl('https://example.com/'), 'example.com');
});
test('normUrl bad input', () => {
  assert.equal(normUrl('not a url'), '');
});
test('share: url only', () => {
  assert.deepEqual(parseShare({ url: 'https://e.com/a' }), { kind: 'essay', url: 'https://e.com/a', text: '', title: '' });
});
test('share: url in text', () => {
  const r = parseShare({ text: 'https://e.com/a' });
  assert.equal(r.kind, 'essay');
  assert.equal(r.url, 'https://e.com/a');
});
test('share: title + url', () => {
  assert.equal(parseShare({ title: 'Notes on Attention', text: 'Notes on Attention\nhttps://e.com/a' }).kind, 'essay');
});
test('share: title — url', () => {
  assert.equal(parseShare({ title: 'Notes on Attention', text: 'Notes on Attention — https://e.com/a' }).kind, 'essay');
});
test('share: selection + url', () => {
  const r = parseShare({ text: '"Attention is the rarest form of generosity." https://e.com/a#:~:text=Attention' });
  assert.equal(r.kind, 'highlight');
  assert.equal(r.text, '"Attention is the rarest form of generosity."');
  assert.equal(r.url, 'https://e.com/a#:~:text=Attention');
});
test('share: selection only', () => {
  const r = parseShare({ text: 'Attention is the rarest form of generosity.' });
  assert.equal(r.kind, 'highlight');
  assert.equal(r.url, null);
});
test('share: too short', () => {
  assert.equal(parseShare({ text: 'too short' }).kind, 'none');
});
test('share: empty', () => {
  assert.equal(parseShare({}).kind, 'none');
});
test('intro rule', () => {
  assert.equal(showEssaysIntro({}, 0), true);
  assert.equal(showEssaysIntro({ essaysIntroSeen: true }, 0), false);
  assert.equal(showEssaysIntro({}, 2), false);
});
test('share: title kept in highlight text, only used to classify', () => {
  const r = parseShare({ title: 'Attention', text: 'Attention is the rarest form of generosity. https://e.com/a' });
  assert.equal(r.kind, 'highlight');
  assert.equal(r.text, 'Attention is the rarest form of generosity.');
});
test('share: trailing punctuation trimmed from url', () => {
  assert.equal(parseShare({ text: 'A long enough passage right here (https://e.com/a).' }).url, 'https://e.com/a');
});
test('share: whitespace collapsed where url removed', () => {
  assert.equal(parseShare({ text: 'one two https://e.com/a three four' }).text, 'one two three four');
});
test('essayReads', () => {
  const essays = [
    { id: 'e1', status: 'read', readDay: '2026-11-05', words: 5000 },
    { id: 'e2', status: 'read', readDay: '2026-11-27', words: null },
    { id: 'e3', status: 'toread', readDay: null },
    { id: 'e4', status: 'read', readDay: '2026-11-01', words: 9, deleted: true },
  ];
  assert.deepEqual(essayReads(essays), [{ essayId: 'e1', day: '2026-11-05', words: 5000 }, { essayId: 'e2', day: '2026-11-27', words: 0 }]);
});
test('unlinkHighlights', () => {
  const hs = [{ id: 'h1', essayId: 'e1' }, { id: 'h2', essayId: 'e2' }, { id: 'h3', essayId: 'e1', deleted: true }];
  assert.deepEqual(unlinkHighlights(hs, 'e1'), [{ id: 'h1', essayId: null }]);
  assert.equal(hs[0].essayId, 'e1');
});
test('relinkHighlights', () => {
  const hs = [{ id: 'h1', essayId: null }, { id: 'h2', essayId: null }];
  const out = relinkHighlights(hs, ['h1'], 'e1');
  assert.equal(out.find((h) => h.id === 'h1').essayId, 'e1');
  assert.equal(hs[0].essayId, null);
});
test('newEssay', () => {
  const e = newEssay({ url: 'https://www.blog.example/x' }, 5);
  assert.equal(e.site, 'blog.example');
  assert.equal(e.status, 'toread');
  assert.equal(e.addedAt, 5);
  assert.equal(e.fav, false);
  assert.equal(e.favAt, null);
});

test('parseShare tidies the gap left by the removed URL', () => {
  const r = parseShare({ text: 'A long enough passage right here (https://e.com/a).' });
  assert.equal(r.text, 'A long enough passage right here.');
  assert.equal(r.url, 'https://e.com/a');
});

const E = (id, readDay, words, o = {}) => ({ id, status: 'read', readDay, words, ...o });
test('perDayReading merges chapters, essays and words', () => {
  const logs = [log('a', '2026-11-27', 2), log('a', '2026-11-27', 40, { backfill: true })];
  assert.deepEqual(perDayReading(logs, [E('x', '2026-11-27', 3000), E('y', '2026-11-28', 500), E('z', '2026-11-28', 9, { deleted: true })], () => 1000),
    { '2026-11-27': { chapters: 2, essays: 1, words: 5000 }, '2026-11-28': { chapters: 0, essays: 1, words: 500 } });
});
test('unknown words still a reading day', () => {
  const rich = perDayReading([], [E('x', '2026-11-28', null)], () => 1000);
  assert.deepEqual(rich, { '2026-11-28': { chapters: 0, essays: 1, words: 0 } });
  assert.deepEqual(readingDays(rich), { '2026-11-28': 1 });
});
test('no essays: reading days equal chapter days', () => {
  const logs = [log('a', '2026-11-26', 1), log('a', '2026-11-27', 2), log('a', '2026-11-27', -2), log('a', '2026-11-28', 3), log('a', '2026-11-25', 9, { backfill: true })];
  const rd = readingDays(perDayReading(logs, [], () => 1000));
  const old = perDayChapters(logs);
  for (const d of Object.keys(old)) assert.equal(rd[d] || 0, old[d] > 0 ? 1 : 0, d);
});

import { readMinutes, essayMatches, sortEssays } from '../essays.js';
test('readMinutes: ceil(words/250), null when unknown', () => {
  assert.equal(readMinutes(3400), 14);
  assert.equal(readMinutes(250), 1);
  assert.equal(readMinutes(251), 2);
  assert.equal(readMinutes(null), null);
  assert.equal(readMinutes(0), null);
});
test('essayMatches: title, author, site, tags, highlight text; empty query matches', () => {
  const e = { title: 'Notes on Attention', author: 'M. Ortiz', site: 'essays.example', tags: ['focus'] };
  for (const q of ['attention', 'ortiz', 'essays.ex', 'focus', 'lantern']) assert.ok(essayMatches(e, q, ['A Lantern lit']), q);
  assert.ok(!essayMatches(e, 'zzz', ['a lantern']));
  assert.ok(essayMatches(e, '', []));
  assert.ok(essayMatches({ title: 'x' }, 'x', []));
});
test('sortEssays: read by readDay desc, others by addedAt desc; input untouched', () => {
  const a = { id: 'a', addedAt: 1, readDay: '2026-11-01' }, b = { id: 'b', addedAt: 3, readDay: '2026-10-01' }, c = { id: 'c', addedAt: 2, readDay: '2026-11-20' };
  const list = [a, b, c];
  assert.deepEqual(sortEssays(list, 'toread').map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(sortEssays(list, 'fav').map((x) => x.id), ['b', 'c', 'a']);
  assert.deepEqual(sortEssays(list, 'read').map((x) => x.id), ['c', 'a', 'b']);
  assert.deepEqual(list.map((x) => x.id), ['a', 'b', 'c']);
});
test('highlightMatches: quote, note, essay title; empty query matches', () => {
  const h = { text: 'Attention is generosity', note: 'use in talk' };
  assert.ok(highlightMatches(h, 'generosity', 'Some essay'));
  assert.ok(highlightMatches(h, 'in talk', ''));
  assert.ok(highlightMatches(h, 'some ess', 'Some essay'));
  assert.ok(!highlightMatches(h, 'zzz', 'Some essay'));
  assert.ok(highlightMatches({ text: 'x' }, '', undefined));
  assert.ok(!highlightMatches({ text: 'x' }, 'undefined', undefined));
});
test('sortHighlights: newest first, input untouched', () => {
  const list = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 3 }, { id: 'c' }];
  assert.deepEqual(sortHighlights(list).map((x) => x.id), ['b', 'a', 'c']);
  assert.deepEqual(list.map((x) => x.id), ['a', 'b', 'c']);
});

test('planShare: none does nothing', () => {
  assert.deepEqual(planShare({ kind: 'none', url: null, text: '', title: '' }, []), { action: 'none' });
});
test('planShare: essay already saved (www, slash, tracking ignored)', () => {
  const es = [{ id: 'a', url: 'https://blog.example/new-post' }];
  assert.deepEqual(planShare({ kind: 'essay', url: 'http://www.blog.example/new-post/?utm_source=x', text: '', title: '' }, es), { action: 'open', essayId: 'a' });
});
test('planShare: essay not saved -> create; deleted essays do not count', () => {
  const es = [{ id: 'a', url: 'https://blog.example/p', deleted: true }];
  assert.deepEqual(planShare({ kind: 'essay', url: 'https://blog.example/p', text: '', title: '' }, es), { action: 'create' });
});
test('planShare: highlight on a known essay', () => {
  const es = [{ id: 'a', url: 'https://essays.example/attention' }];
  assert.deepEqual(planShare({ kind: 'highlight', url: 'https://essays.example/attention#:~:text=A', text: 'x y z', title: '' }, es), { action: 'highlight', essayId: 'a' });
});
test('planShare: highlight with a new url creates the essay; without a url stays unlinked', () => {
  assert.deepEqual(planShare({ kind: 'highlight', url: 'https://e.com/n', text: 'x y z', title: '' }, []), { action: 'create-highlight' });
  assert.deepEqual(planShare({ kind: 'highlight', url: null, text: 'x y z', title: '' }, []), { action: 'unlinked' });
});
test('planShare: unparseable url counts as no match, still creates', () => {
  assert.deepEqual(planShare({ kind: 'essay', url: 'ftp://x', text: '', title: '' }, [{ id: 'a', url: '' }]), { action: 'create' });
});

import { essayRecap } from '../essays.js';
const R1 = { id: 'e1', status: 'read', readDay: '2026-11-05', words: 5000, site: 'essays.example', tags: ['Craft'], favAt: new Date(2026, 10, 3).getTime() };
const R2 = { id: 'e2', status: 'read', readDay: '2026-11-27', words: 2000, site: 'blog.example', tags: ['Fantasy'] };
const R3 = { id: 'e3', status: 'toread', readDay: null, words: 900 };
const hl = (id, y, m, d, o = {}) => ({ id, text: 'x', createdAt: new Date(y, m, d).getTime(), ...o });
test('essayRecap: reads, words, favourites, highlights, sites and tags in range', () => {
  const r = essayRecap([R1, R2, R3], [hl('h1', 2026, 10, 4), hl('h2', 2026, 9, 30), hl('h3', 2026, 10, 5, { deleted: true })], '2026-11-01', '2026-11-28');
  assert.equal(r.count, 2);
  assert.equal(r.words, 7000);
  assert.equal(r.read[0].id, 'e2');
  assert.equal(r.favAdded, 1);
  assert.equal(r.highlightsSaved, 1);
  assert.deepEqual(r.bySite, { 'essays.example': 5000, 'blog.example': 2000 });
  assert.deepEqual(r.tags, { Craft: 1, Fantasy: 1 });
});
test('essayRecap: out-of-range, deleted and unread essays are ignored; empty is all zero', () => {
  const r = essayRecap([R1, { ...R2, deleted: true }], [], '2026-11-10', '2026-11-28');
  assert.deepEqual(r, { read: [], count: 0, words: 0, favAdded: 0, highlightsSaved: 0, bySite: {}, tags: {} });
});

test('historyRows interleaves logs and essay reads, day desc then timestamp desc', () => {
  const logs = [log('n1', '2026-11-27', 2, { createdAt: 100 }), log('n1', '2026-11-28', 1, { createdAt: 50 }), log('n1', '2026-11-28', 1, { createdAt: 300 })];
  const essays = [
    { id: 'e1', status: 'read', readDay: '2026-11-28', updatedAt: 200 },
    { id: 'e2', status: 'read', readDay: '2026-11-26', updatedAt: 999 },
    { id: 'e3', status: 'toread', readDay: null, updatedAt: 1 },
    { id: 'e4', status: 'read', readDay: '2026-11-28', updatedAt: 5, deleted: true },
  ];
  const rows = historyRows(logs, essays);
  assert.deepEqual(rows.map((r) => [r.kind, r.day, r.sortKey]), [
    ['log', '2026-11-28', 300], ['essay', '2026-11-28', 200], ['log', '2026-11-28', 50],
    ['log', '2026-11-27', 100], ['essay', '2026-11-26', 999]]);
  assert.equal(rows[1].id, 'e1');
});
test('historyRows with no essays keeps the v1.6.0 order', () => {
  const logs = [log('n', '2026-01-01', 1, { createdAt: 1 }), log('n', '2026-01-02', 1, { createdAt: 2 })];
  assert.deepEqual(historyRows(logs, []).map((r) => r.id), [logs[1].id, logs[0].id]);
});

test('parseShare: the last URL is the page; links inside the quote stay', () => {
  const r = parseShare({ text: 'See https://other.com/x for why attention matters so much.\nhttps://e.com/a' });
  assert.equal(r.kind, 'highlight');
  assert.equal(r.url, 'https://e.com/a');
  assert.equal(r.text, 'See https://other.com/x for why attention matters so much.');
});
test('parseShare: a closing paren is trimmed only when unbalanced', () => {
  assert.equal(parseShare({ url: 'https://en.wikipedia.org/wiki/Mercury_(planet)' }).url, 'https://en.wikipedia.org/wiki/Mercury_(planet)');
  assert.equal(parseShare({ text: 'https://en.wikipedia.org/wiki/Mercury_(planet)' }).url, 'https://en.wikipedia.org/wiki/Mercury_(planet)');
  assert.equal(parseShare({ text: 'Some long enough passage here (https://e.com/a_(b)).' }).url, 'https://e.com/a_(b)');
  assert.equal(parseShare({ text: 'Some long enough passage here (https://e.com/a).' }).url, 'https://e.com/a');
});
test('parseShare: highlight keeps line breaks, collapses runs of spaces and 3+ newlines', () => {
  const r = parseShare({ text: 'First   line of\tthe passage\n\n\n\nSecond line goes here\nhttps://e.com/a' });
  assert.equal(r.text, 'First line of the passage\n\nSecond line goes here');
});
test('essayFilterOptions: live essays only, deduped, sorted', () => {
  const es = [
    { site: 'b.com', tags: ['x', 'a'] }, { site: 'a.com', tags: ['a'] }, { site: 'b.com', tags: [] },
    { site: 'gone.com', tags: ['zz'], deleted: true }, { site: '', tags: [] },
  ];
  assert.deepEqual(essayFilterOptions(es), { sites: ['a.com', 'b.com'], tags: ['a', 'x'] });
  assert.deepEqual(essayFilterOptions([]), { sites: [], tags: [] });
});
test('earliestReadYm: earliest of first log and essay read days', () => {
  const es = [{ status: 'read', readDay: '2026-03-04' }, { status: 'toread', readDay: null }, { status: 'read', readDay: '2026-01-09', deleted: true }];
  assert.equal(earliestReadYm('2026-05-02', es), '2026-03');
  assert.equal(earliestReadYm('2026-02-02', es), '2026-02');
  assert.equal(earliestReadYm(null, es), '2026-03');
  assert.equal(earliestReadYm(null, []), null);
});
