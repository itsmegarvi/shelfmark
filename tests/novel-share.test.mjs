import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chapterFromShare, matchNovel, novelSite, shareKeyFor, planNovelShare, planForNovel, allNovelIds, detectSource, SOURCE_HINTS } from '../essays.js';

const A = { id: 'a', title: 'The Ninth Archive', url: 'https://www.royalroad.com/fiction/123/the-ninth', source: 'Royal Road', status: 'reading', chaptersRead: 10, totalChapters: 300, lastReadAt: 5 };
const B = { id: 'b', title: 'Other', url: 'https://www.royalroad.com/fiction/12/other', source: 'Royal Road', status: 'onhold', chaptersRead: 3, lastReadAt: 9 };
const C = { id: 'c', title: 'Tide', url: '', shareKeys: ['scribblehub.com/read/999-tide'], source: 'ScribbleHub', status: 'reading', chaptersRead: 54 };
const D = { id: 'd', title: 'Gone', url: 'https://asuracomic.net/novels/x', deleted: true, chaptersRead: 1 };
const E = { id: 'e', title: 'Book 1', url: 'https://site.com/novel', chaptersRead: 0, status: 'reading' };
const F = { id: 'f', title: 'Book 2', url: 'https://site.com/novel/book-2', chaptersRead: 0, status: 'planned' };
const RR = 'https://royalroad.com/fiction/123/the-ninth';
const ctx = { novels: [A, B, C, D, E, F], sources: ['Royal Road', 'ScribbleHub', 'Novelfire'] };
const share = (url, title = '', text = '', kind = 'essay') => ({ kind, url, title, text });

test('detectSource moved intact', () => {
  assert.ok(Array.isArray(SOURCE_HINTS));
  assert.equal(detectSource('https://www.royalroad.com/x'), 'Royal Road');
  assert.equal(detectSource('https://www.novelfire.net/book/x'), 'Novelfire');
  assert.equal(detectSource('nope'), null);
});

test('chapter: title', () => assert.deepEqual(chapterFromShare({ title: 'Chapter 124 – The Gate | Royal Road' }), { n: 124, sure: true }));
test('chapter: title Ch.', () => assert.deepEqual(chapterFromShare({ title: 'Ch. 12 - Foo' }), { n: 12, sure: true }));
test('chapter: title episode', () => assert.deepEqual(chapterFromShare({ title: 'Episode 7' }), { n: 7, sure: true }));
test('chapter: title chap', () => assert.deepEqual(chapterFromShare({ title: 'chap 3: x' }), { n: 3, sure: true }));
test('chapter: short text', () => assert.deepEqual(chapterFromShare({ title: '', text: 'Chapter 40 is great' }), { n: 40, sure: true }));
test('chapter: RR slug beats id', () => assert.deepEqual(chapterFromShare({ url: RR + '/chapter/1234567/chapter-12-title' }), { n: 12, sure: true }));
test('chapter: segment unsure', () => assert.deepEqual(chapterFromShare({ url: 'https://asuracomic.net/novels/x/chapter/124' }), { n: 124, sure: false }));
test('chapter: long id ignored', () => assert.equal(chapterFromShare({ url: 'https://archiveofourown.org/works/123/chapters/4567890' }), null));
test('chapter: no signal', () => assert.equal(chapterFromShare({ title: 'Notes on Attention', url: 'https://blog.example/post' }), null));

test('match: prefix', () => assert.equal(matchNovel(RR + '/chapter/1/chapter-1', ctx.novels).id, 'a'));
test('match: boundary', () => assert.equal(matchNovel('https://royalroad.com/fiction/12/other/chapter/5', ctx.novels).id, 'b'));
test('match: no false prefix', () => assert.equal(matchNovel('https://royalroad.com/fiction/1234/x', ctx.novels), null));
test('match: shareKeys', () => assert.equal(matchNovel('https://www.scribblehub.com/read/999-tide/chapter/55/', ctx.novels).id, 'c'));
test('match: deleted ignored', () => assert.equal(matchNovel('https://asuracomic.net/novels/x/chapter/2', ctx.novels), null));
test('match: longest wins', () => assert.equal(matchNovel('https://site.com/novel/book-2/chapter-3', ctx.novels).id, 'f'));

test('site: hint', () => assert.equal(novelSite('https://asuracomic.net/x', ctx), true));
test('site: user source', () => assert.equal(novelSite('https://novelfire.net/book/x', ctx), true));
test('site: tracked host', () => assert.equal(novelSite('https://site.com/other', ctx), true));
test('site: blog', () => assert.equal(novelSite('https://blog.example/post', ctx), false));

test('key: scribble', () => assert.equal(shareKeyFor('https://www.scribblehub.com/read/999-tide/chapter/55/'), 'scribblehub.com/read/999-tide'));
test('key: c-segment', () => assert.equal(shareKeyFor('https://novelsite.com/book/abc/c12'), 'novelsite.com/book/abc'));
test('key: no chapter seg', () => assert.equal(shareKeyFor('https://site.com/novel/some-title/42'), 'site.com/novel/some-title'));
test('key: too short', () => {
  assert.equal(shareKeyFor('https://site.com/chapter-5'), null);
  assert.equal(shareKeyFor('https://site.com/abc'), null);
});

test('plan: log', () => assert.deepEqual(planNovelShare(share(RR + '/chapter/999/chapter-12-x', 'Chapter 12 - x'), ctx), { action: 'log', novelId: 'a', n: 12 }));
test('plan: ahead', () => assert.deepEqual(planNovelShare(share(RR + '/chapter/999/chapter-12-x', 'Chapter 8'), ctx), { action: 'ahead', novelId: 'a', n: 8 }));
test('plan: big jump', () => assert.deepEqual(planNovelShare(share(RR + '/chapter/999/chapter-12-x', 'Chapter 70'), ctx), { action: 'confirm', novelId: 'a', n: 70 }));
test('plan: over total', () => {
  const c2 = { ...ctx, novels: [{ ...A, chaptersRead: 290 }, ...ctx.novels.slice(1)] };
  assert.deepEqual(planNovelShare(share(RR + '/chapter/999/chapter-12-x', 'Chapter 301'), c2), { action: 'confirm', novelId: 'a', n: 301 });
});
test('plan: unsure', () => assert.deepEqual(planNovelShare(share(RR + '/chapter/15'), ctx), { action: 'confirm', novelId: 'a', n: 15 }));
test('plan: landing', () => assert.deepEqual(planNovelShare(share(RR, 'The Ninth Archive | Royal Road'), ctx), { action: 'landing', novelId: 'a' }));
test('plan: no chapter', () => assert.deepEqual(planNovelShare(share(RR + '/reviews', 'Reviews'), ctx), { action: 'confirm', novelId: 'a', n: null }));
test('plan: pick', () => assert.deepEqual(planNovelShare(share('https://royalroad.com/fiction/777/new-one/chapter/1/chapter-1'), ctx), { action: 'pick', source: 'Royal Road', candidates: ['a', 'b'] }));
test('plan: essay', () => assert.deepEqual(planNovelShare(share('https://blog.example/post', 'Notes'), ctx), { action: 'essay' }));
test('plan: text share from novel', () => assert.deepEqual(planNovelShare(share(RR + '/chapter/9/chapter-13-y', 'Chapter 13', 'some long selected passage here', 'highlight'), ctx), { action: 'log', novelId: 'a', n: 13 }));

test('chapter: slug guard, "Much 12 things" is not a chapter', () => assert.equal(chapterFromShare({ title: 'Much 12 things' }), null));
test('chapter: slug guard, "much-12" is not a chapter', () => assert.equal(chapterFromShare({ url: 'https://x.com/read/much-12' }), null));
test('chapter: long id is not a chapter number', () => assert.equal(chapterFromShare({ url: 'https://x.com/s/chapter-123456-x' }), null));

test('forNovel: log', () => assert.deepEqual(planForNovel(share('https://x.com/s/1/chapter/12/', 'Chapter 12'), A), { action: 'log', novelId: 'a', n: 12 }));
test('forNovel: ahead', () => assert.deepEqual(planForNovel(share('https://x.com/s/1/chapter/8/', 'Chapter 8'), A), { action: 'ahead', novelId: 'a', n: 8 }));
test('forNovel: big jump confirms', () => assert.deepEqual(planForNovel(share('https://x.com/s/1', 'Chapter 70'), A), { action: 'confirm', novelId: 'a', n: 70 }));
test('forNovel: unsure confirms', () => assert.deepEqual(planForNovel(share('https://x.com/s/1/chapter/15'), A), { action: 'confirm', novelId: 'a', n: 15 }));
test('forNovel: no chapter confirms', () => assert.deepEqual(planForNovel(share('https://x.com/s/1/reviews', 'Reviews'), A), { action: 'confirm', novelId: 'a', n: null }));
test('forNovel: novel page itself is landing', () => assert.deepEqual(planForNovel(share(A.url, 'x'), A), { action: 'landing', novelId: 'a' }));

// ---- final-review fixes ----
test('forNovel: unsure ID-like chapter is not pre-filled (ScribbleHub)', () =>
  assert.deepEqual(planForNovel(share('https://www.scribblehub.com/read/12345-x/chapter/45678/'), A), { action: 'confirm', novelId: 'a', n: null }));
test('forNovel: unsure ID-like chapter is not pre-filled (old Royal Road)', () =>
  assert.deepEqual(planForNovel(share('https://www.royalroad.com/fiction/1/x/chapter/45678/1-intro'), { ...A, totalChapters: 0 }), { action: 'confirm', novelId: 'a', n: null }));
test('forNovel: unsure number inside the window keeps n', () =>
  assert.deepEqual(planForNovel(share('https://asuracomic.net/novels/x/chapter/124'), { ...A, chaptersRead: 120, totalChapters: 0 }), { action: 'confirm', novelId: 'a', n: 124 }));
test('forNovel: unsure number at or below read is not pre-filled', () =>
  assert.deepEqual(planForNovel(share('https://x.com/s/1/chapter/5'), A), { action: 'confirm', novelId: 'a', n: null }));
test('key: date-like tail is not remembered', () => assert.equal(shareKeyFor('https://translator.com/2024/05/novel-a-chapter-12/'), null));
test('key: single-segment fallback is not remembered', () => assert.equal(shareKeyFor('https://site.com/novel/98765'), null));
test('chapter: highlight text is not scanned', () =>
  assert.equal(chapterFromShare({ kind: 'highlight', title: 'Some page', text: 'as foretold in chapter 3 of the old book', url: 'https://x.com/a' }), null));
test('chapter: essay-kind short text still scanned', () =>
  assert.deepEqual(chapterFromShare({ kind: 'essay', title: '', text: 'Chapter 3', url: 'https://x.com/a' }), { n: 3, sure: true }));
test('plan: highlight text mentioning a chapter does not log', () =>
  assert.deepEqual(planNovelShare(share(RR, 'The Ninth Archive', 'as foretold in chapter 3 of the old book, they rose', 'highlight'), ctx), { action: 'landing', novelId: 'a' }));
test('allNovelIds: live novels in status/recency order', () =>
  assert.deepEqual(allNovelIds([A, B, C, D, E, F]), ['a', 'c', 'e', 'f', 'b']));
