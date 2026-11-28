/* Demo data for manual checks. Paste into the page console (or run via a browser tool).
   Set window.SEED_TODAY = 'none' first to skip today's logs (default 'read' adds them).
   Set window.SEED_ESSAYS = false first to seed no essays or highlights.
   Replaces localStorage['shelfmark:v1'] and reloads. Test origins only. */
(() => {
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return fmt(d); };
  const mode = window.SEED_TODAY || 'read';
  const long = 'The Extraordinarily Long and Winding Chronicle of a Reluctant Hero Reborn Seven Times';
  const base = { url: '', wpc: 2000, totalWords: null, notes: '', cover: null, pubStatus: null, wpcNote: null, chaptersRead: 0, updatedAt: 1 };
  const N = (id, o) => ({ ...base, id, title: id, author: '', source: '', status: 'reading', rating: 0, tags: [], totalChapters: null, ...o });
  const novels = [
    N('n1', { title: 'Shadow Slave Demo', author: 'Guiltythree', source: 'WebNovel', status: 'reading', rating: 5, tags: ['Fantasy', 'Cultivation'], totalChapters: 2000 }),
    N('n2', { title: 'Beware of the Chicken', author: 'Casualfarmer', source: 'Royal Road', status: 'completed', rating: 4, tags: ['Cultivation', 'Fantasy'], totalChapters: 300 }),
    N('n3', { title: 'Heated Rivals Demo', author: 'Guiltythree', source: 'AO3', status: 'onhold', rating: 3, tags: ['Romance'], totalChapters: 80 }),
    N('n4', { title: 'Dungeon Delver Demo', author: '', source: 'ScribbleHub', status: 'reading', rating: 2, tags: ['LitRPG', 'Fantasy'], totalChapters: 500 }),
    N('n5', { title: long, author: 'Some Author', source: '', status: 'planned', rating: 0, tags: [], totalChapters: null }),
    N('n6', { title: 'Untagged Wanderer', author: 'Another Author', source: 'Royal Road', status: 'reading', rating: 1, tags: ['Romance', 'LitRPG'], totalChapters: 120 }),
  ];
  const logs = [];
  let seq = 0;
  const L = (novelId, day, chapters, backfill = false) => logs.push({ id: `seedlog${++seq}`, novelId, day, chapters, backfill, createdAt: 1, updatedAt: 1 });
  const gaps = new Set([12, 13, 33]); // 2-day gap + 1-day gap
  const ids = ['n1', 'n2', 'n4', 'n6', 'n1', 'n3'];
  for (let off = 1; off <= 60; off++) {
    if (gaps.has(off)) continue;
    L(ids[off % ids.length], ago(off), 1 + (off % 4));
    if (off % 5 === 0) L('n1', ago(off), 2);
  }
  L('n2', ago(5), 2); L('n2', ago(5), -2); // correction day (net unchanged, day stays read)
  L('n3', ago(90), 40, true);              // backfill log
  if (mode !== 'none') { L('n1', ago(0), 3); L('n4', ago(0), 2); }
  for (const l of logs) novels.find((n) => n.id === l.novelId).chaptersRead += l.chapters;
  const essays = {}, highlights = {};
  if (window.SEED_ESSAYS !== false) {
    const E = (id, o) => { essays[id] = { id, url: `https://${o.site}/${id}`, title: id, author: '', words: null, tags: [], notes: '', status: 'toread', readDay: null, fav: false, favAt: null, addedAt: 1, createdAt: 1, updatedAt: 1, ...o }; };
    E('e1', { title: 'Notes on Attention', author: 'Ada Writer', site: 'blog.example', words: 4200, tags: ['Fantasy', 'Romance'], status: 'read', readDay: mode !== 'none' ? ago(0) : ago(2), fav: true, favAt: 2 });
    E('e2', { title: 'Why Slow Stories Last', author: 'Ben Essayist', site: 'longreads.test', words: null, tags: ['Cultivation'], status: 'read', readDay: ago(3) });
    E('e3', { title: 'The Case for Boring Fiction', author: 'Cy Critic', site: 'mag.example', words: 6100, tags: ['LitRPG'], status: 'read', readDay: ago(9), fav: true, favAt: 3 });
    E('e4', { title: 'Worldbuilding Without Maps', author: 'Dee Author', site: 'notes.test', words: 2800, tags: ['Fantasy'] });
    E('e5', { title: 'A Short Defence of Cliffhangers', author: '', site: 'substack.example', words: 1500, tags: ['Romance', 'LitRPG'] });
    const H = (id, essayId, text, o = {}) => { highlights[id] = { id, essayId, text, note: '', url: null, createdAt: 1, updatedAt: 1, ...o }; };
    H('h1', 'e1', 'Attention is the rarest and purest form of generosity.', { note: 'for the quote wall' });
    H('h2', 'e1', 'You become what you give your attention to.');
    H('h3', 'e3', 'Boredom is the price of depth, and depth is the point.', { url: 'https://mag.example/e3' });
    H('h4', 'e3', 'A story that never slows down never lets you feel anything.');
    H('h5', 'e4', 'Every map is an argument about what matters.');
    H('h6', null, 'The best sentences read as if they were always there.', { url: 'https://elsewhere.test/post' });
  }
  const state = {
    novels: Object.fromEntries(novels.map((n) => [n.id, n])),
    logs: Object.fromEntries(logs.map((l) => [l.id, l])),
    charts: {}, essays, highlights,
    settings: { defaultWpc: 2000, sources: ['WebNovel', 'Royal Road', 'AO3', 'ScribbleHub', 'Other'], updatedAt: 0 },
  };
  localStorage.setItem('shelfmark:v1', JSON.stringify(state));
  location.reload();
})();
