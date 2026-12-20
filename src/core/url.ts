/** URL helpers. Pure functions, no browser APIs. */

const STRIP_PREFIXES = ['www.', 'm.', 'mobile.'];

export function parseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** Browser-owned pages Stella never sorts or parks. */
export function isInternal(url: string): boolean {
  return /^(chrome|brave|edge|about|chrome-extension|chrome-search|devtools|view-source|file):/i.test(url) || url === '';
}

/** Lowercase host with www., m. and mobile. removed. */
export function hostOf(url: string): string {
  const u = parseUrl(url);
  if (!u) return '';
  let host = u.hostname.toLowerCase();
  for (const p of STRIP_PREFIXES) {
    if (host.startsWith(p)) host = host.slice(p.length);
  }
  return host;
}

const SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'ne', 'or']);

/** example.co.uk from a.b.example.co.uk. Good enough without the public suffix list. */
export function baseDomain(host: string): string {
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const tld = parts[parts.length - 1];
  const sld = parts[parts.length - 2];
  const take = tld.length === 2 && SECOND_LEVEL.has(sld) ? 3 : 2;
  return parts.slice(-take).join('.');
}

export interface Alias {
  name: string;
  hosts: string[];
}

/** Hosts that belong together even though plain domain matching would split them. */
export const DEFAULT_ALIASES: Alias[] = [
  { name: 'Google Docs', hosts: ['docs.google.com', 'drive.google.com', 'sheets.google.com', 'slides.google.com'] },
  { name: 'Gmail', hosts: ['mail.google.com'] },
  { name: 'Calendar', hosts: ['calendar.google.com', 'outlook.live.com/calendar'] },
  { name: 'YouTube', hosts: ['youtube.com', 'youtu.be', 'music.youtube.com'] },
  { name: 'GitHub', hosts: ['github.com', 'gist.github.com', 'docs.github.com'] },
  { name: 'Notion', hosts: ['notion.so', 'notion.site'] },
  { name: 'Figma', hosts: ['figma.com'] },
  { name: 'Reddit', hosts: ['reddit.com', 'old.reddit.com', 'redd.it'] },
  { name: 'X', hosts: ['x.com', 'twitter.com'] },
  { name: 'Wikipedia', hosts: ['wikipedia.org'] },
  { name: 'Stack Overflow', hosts: ['stackoverflow.com', 'stackexchange.com', 'superuser.com', 'serverfault.com'] },
  { name: 'Amazon', hosts: ['amazon.com', 'amazon.co.uk', 'amazon.in', 'amazon.de', 'amazon.fr', 'amazon.es', 'amazon.it', 'amazon.ca'] },
];

function hostMatches(host: string, pattern: string): boolean {
  return host === pattern || host.endsWith('.' + pattern);
}

export function aliasFor(url: string, aliases: Alias[] = DEFAULT_ALIASES): string | null {
  const host = hostOf(url);
  if (!host) return null;
  const u = parseUrl(url);
  const path = u ? u.pathname : '/';
  for (const a of aliases) {
    for (const h of a.hosts) {
      const slash = h.indexOf('/');
      if (slash === -1) {
        if (hostMatches(host, h)) return a.name;
      } else if (host === h.slice(0, slash) && path.startsWith(h.slice(slash))) {
        return a.name;
      }
    }
  }
  return null;
}

/** Group name for the domain layer: an alias if one fits, otherwise the base domain. */
export function siteName(url: string, aliases: Alias[] = DEFAULT_ALIASES): string {
  return aliasFor(url, aliases) ?? baseDomain(hostOf(url));
}

function escapeRegex(s: string): string {
  return s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Matches patterns like `github.com/tsk78/*`, `*.example.com/docs*` or a full
 * `https://...` URL. The scheme and www. are optional on both sides. `*` is any run of characters.
 */
export function matchUrlPattern(pattern: string, url: string): boolean {
  const p = pattern.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/^www\./, '');
  if (!p) return false;
  const u = parseUrl(url);
  if (!u) return false;
  const target = (hostOf(url) + u.pathname + u.search).toLowerCase();
  const body = p.split('*').map(escapeRegex).join('.*');
  // A bare host such as `github.com` matches every page on it.
  const re = p.includes('/') ? new RegExp('^' + body + '$') : new RegExp('^' + body + '(/.*)?$');
  if (re.test(target)) return true;
  // `github.com/tsk78/*` should match github.com/tsk78 itself.
  if (p.endsWith('/*')) {
    const base = p.slice(0, -2);
    return new RegExp('^' + base.split('*').map(escapeRegex).join('.*') + '/?$').test(target);
  }
  return false;
}

const SEARCH_ENGINES: { host: string; path: RegExp; param: string }[] = [
  { host: 'google.', path: /^\/search/, param: 'q' },
  { host: 'bing.com', path: /^\/search/, param: 'q' },
  { host: 'duckduckgo.com', path: /^\/$/, param: 'q' },
  { host: 'search.brave.com', path: /^\/search/, param: 'q' },
  { host: 'kagi.com', path: /^\/search/, param: 'q' },
  { host: 'ecosia.org', path: /^\/search/, param: 'q' },
];

/** The query if `url` is a search results page, else null. */
export function searchQuery(url: string): string | null {
  const u = parseUrl(url);
  if (!u) return null;
  const host = hostOf(url);
  for (const e of SEARCH_ENGINES) {
    if ((host.startsWith(e.host) || host.includes('.' + e.host) || host === e.host) && e.path.test(u.pathname)) {
      const q = u.searchParams.get(e.param)?.trim();
      if (q) return q;
    }
  }
  return null;
}

/** Content type found from the URL alone, without reading the page. */
export function contentType(url: string): string | null {
  const u = parseUrl(url);
  if (!u) return null;
  const host = hostOf(url);
  const path = u.pathname;
  if ((hostMatches(host, 'youtube.com') && path === '/watch') || host === 'youtu.be') return 'Videos';
  if (hostMatches(host, 'vimeo.com') && /^\/\d+/.test(path)) return 'Videos';
  if (hostMatches(host, 'twitch.tv') && /^\/videos\//.test(path)) return 'Videos';
  if (/^amazon\./.test(baseDomain(host)) && /\/(dp|gp\/product|gp\/cart|cart)\b/.test(path)) return 'Shopping';
  if (hostMatches(host, 'ebay.com') && path.startsWith('/itm/')) return 'Shopping';
  if (hostMatches(host, 'etsy.com') && path.startsWith('/listing/')) return 'Shopping';
  if (/\/(cart|checkout|basket)(\/|$)/.test(path)) return 'Shopping';
  return null;
}

const TRACKING = /^(utm_|fbclid$|gclid$|mc_|ref$|ref_src$)/;

/** Same page, ignoring hash, tracking params, trailing slash and www. Used for duplicate finding. */
export function normalizeForDedupe(url: string): string {
  const u = parseUrl(url);
  if (!u) return url;
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  const q = params.length ? '?' + params.map(([k, v]) => `${k}=${v}`).join('&') : '';
  const path = u.pathname.replace(/\/+$/, '') || '/';
  return `${u.protocol}//${hostOf(url)}${path}${q}`;
}

/** First part of a page title, so "Thesis ch. 2 - Google Docs" reads "Thesis ch. 2". */
export function shortTitle(title: string, max = 28): string {
  const first = title.split(/\s[-–—|·:]\s/)[0].trim() || title.trim();
  return first.length > max ? first.slice(0, max - 1).trimEnd() + '…' : first;
}
