import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toggleIn, collectTags } from '../stats.js';

test('toggleIn adds a missing value and removes a present one without mutating', () => {
  const a = ['x'];
  assert.deepEqual(toggleIn(a, 'y'), ['x', 'y']);
  assert.deepEqual(toggleIn(a, 'x'), []);
  assert.deepEqual(a, ['x']);
  assert.deepEqual(toggleIn(undefined, 'y'), ['y']);
});

test('collectTags de-duplicates tags of live novels and sorts them', () => {
  const novels = [{ tags: ['Fantasy', 'action'] }, { tags: ['Fantasy', 'Zen'] }, { }, { tags: [] }];
  assert.deepEqual(collectTags(novels), ['action', 'Fantasy', 'Zen']);
  assert.deepEqual(collectTags([]), []);
});
