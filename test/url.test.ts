import { describe, expect, it } from 'vitest';
import { aliasFor, baseDomain, contentType, hostOf, matchUrlPattern, normalizeForDedupe, searchQuery, shortTitle, siteName } from '../src/core/url';

describe('hostOf', () => {
  it('strips www., m. and mobile.', () => {
    expect(hostOf('https://www.nytimes.com/a')).toBe('nytimes.com');
    expect(hostOf('https://m.wikipedia.org/wiki/X')).toBe('wikipedia.org');
    expect(hostOf('https://mobile.twitter.com/')).toBe('twitter.com');
  });
  it('returns empty for junk', () => expect(hostOf('not a url')).toBe(''));
});

describe('baseDomain', () => {
  it('handles two-part suffixes', () => {
    expect(baseDomain('news.bbc.co.uk')).toBe('bbc.co.uk');
    expect(baseDomain('a.b.example.com')).toBe('example.com');
  });
});

describe('aliases', () => {
  it('treats Docs and Drive as one group', () => {
    expect(aliasFor('https://docs.google.com/document/d/1')).toBe('Google Docs');
    expect(aliasFor('https://drive.google.com/drive/my-drive')).toBe('Google Docs');
  });
  it('falls back to the base domain', () => {
    expect(siteName('https://blog.example.com/post')).toBe('example.com');
    expect(siteName('https://en.wikipedia.org/wiki/Star')).toBe('Wikipedia');
  });
});

describe('matchUrlPattern', () => {
  it('matches path patterns, ignoring scheme and www', () => {
    expect(matchUrlPattern('github.com/tsk78/*', 'https://github.com/Tsk78/Stella/pull/4')).toBe(true);
    expect(matchUrlPattern('github.com/tsk78/*', 'https://www.github.com/tsk78')).toBe(true);
    expect(matchUrlPattern('github.com/tsk78/*', 'https://github.com/other/repo')).toBe(false);
  });
  it('treats a bare host as the whole site', () => {
    expect(matchUrlPattern('arxiv.org', 'https://arxiv.org/abs/1706.03762')).toBe(true);
    expect(matchUrlPattern('arxiv.org', 'https://notarxiv.org/')).toBe(false);
  });
  it('supports a leading wildcard for subdomains', () => {
    expect(matchUrlPattern('*.atlassian.net/*', 'https://acme.atlassian.net/browse/X-1')).toBe(true);
  });
});

describe('searchQuery', () => {
  it('reads the query from common engines', () => {
    expect(searchQuery('https://www.google.com/search?q=lisbon+tram')).toBe('lisbon tram');
    expect(searchQuery('https://search.brave.com/search?q=wxt')).toBe('wxt');
    expect(searchQuery('https://duckduckgo.com/?q=inter+font')).toBe('inter font');
    expect(searchQuery('https://www.google.com/maps')).toBeNull();
  });
});

describe('contentType', () => {
  it('spots videos and shopping from the URL', () => {
    expect(contentType('https://www.youtube.com/watch?v=abc')).toBe('Videos');
    expect(contentType('https://www.youtube.com/@channel')).toBeNull();
    expect(contentType('https://www.amazon.co.uk/dp/B000')).toBe('Shopping');
    expect(contentType('https://shop.example.com/cart')).toBe('Shopping');
  });
});

describe('normalizeForDedupe', () => {
  it('ignores hash, tracking params, trailing slash and param order', () => {
    expect(normalizeForDedupe('https://www.a.com/x/?b=2&a=1&utm_source=z#top')).toBe(normalizeForDedupe('https://a.com/x?a=1&b=2'));
  });
});

describe('shortTitle', () => {
  it('keeps the first part of a title', () => {
    expect(shortTitle('Thesis ch. 2 - Google Docs')).toBe('Thesis ch. 2');
    expect(shortTitle('A very long title that goes on and on forever', 12)).toBe('A very long…');
  });
});
