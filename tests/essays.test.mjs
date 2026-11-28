import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normUrl, parseShare, showEssaysIntro } from '../essays.js';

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
