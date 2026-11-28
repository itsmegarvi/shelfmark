let seq = 0;
export const novel = (o) => ({ title: o.id, author: '', source: '', status: 'reading', rating: 0, tags: [], ...o });
export const log = (novelId, day, chapters, o = {}) => ({ id: `log${++seq}`, novelId, day, chapters, backfill: false, ...o });
