// Pure helpers for essays/blogs, highlights and share-target parsing. No DOM, no storage.

const NOISE = (k) => /^utm_/i.test(k) || /^(fbclid|gclid|ref)$/i.test(k);

// Comparison key for a URL: no protocol, no www., no trailing slash, no tracking params, no fragment.
export const normUrl = (u) => {
  let url;
  try { url = new URL(String(u || '').trim()); } catch { return ''; }
  if (!/^https?:$/.test(url.protocol)) return '';
  const host = url.host.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.replace(/\/+$/, '');
  const q = [...url.searchParams].filter(([k]) => !NOISE(k))
    .map(([k, v]) => (v === '' ? encodeURIComponent(k) : `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)).join('&');
  return host + path + (q ? '?' + q : '');
};

const wordCount = (s) => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;

// Android share-target payload -> what to create.
export const parseShare = ({ title, text, url } = {}) => {
  const t = String(title || '').trim();
  let body = String(text || '');
  const found = body.match(/https?:\/\/\S+/);
  const u = String(url || '').trim() || (found ? found[0] : '');
  if (found) body = body.replace(found[0], ' ');
  if (t) body = body.replace(new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ');
  const rest = body.trim();
  if (wordCount(rest) >= 3) return { kind: 'highlight', url: u || null, text: rest, title: t };
  if (u) return { kind: 'essay', url: u, text: '', title: t };
  return { kind: 'none', url: null, text: '', title: t };
};

export const showEssaysIntro = (settings, essaysCount) => !(settings && settings.essaysIntroSeen) && essaysCount === 0;
