import { useState } from 'preact/hooks';
/** Line icons drawn for Stella. Decorative unless given a label. */

export function Mark({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke={color} stroke-width="1.3" aria-hidden="true">
      <path d="M3 13L8 4l7 6" />
      <circle cx="3" cy="13" r="1.8" fill={color} />
      <circle cx="8" cy="4" r="1.8" fill={color} />
      <circle cx="15" cy="10" r="1.8" fill={color} />
    </svg>
  );
}

export function SearchIcon({ size = 14, color = 'currentColor' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" stroke={color} stroke-width="1.4" aria-hidden="true">
      <circle cx="6" cy="6" r="4.2" />
      <path d="M9.2 9.2L12.5 12.5" />
    </svg>
  );
}

export function Sliders({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
      <path d="M2 4h7M12 4h2M2 12h3M8 12h6" />
      <circle cx="10.5" cy="4" r="1.5" />
      <circle cx="6.5" cy="12" r="1.5" />
    </svg>
  );
}

export function Chevron({ size = 10 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
      <path d="M2 4l3 3 3-3" />
    </svg>
  );
}

export function Back({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
      <path d="M8.5 3L4.5 7l4 4" />
    </svg>
  );
}

/** The four-point star used as the wordmark on the new tab page. */
export function Star({ size = 64 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke="#fff" stroke-width="1.4" aria-hidden="true" class="glow">
      <path d="M32 2L37 27L62 32L37 37L32 62L27 37L2 32L27 27Z" />
      <path d="M32 14L35 29L50 32L35 35L32 50L29 35L14 32L29 29Z" />
      <path d="M14 14L28 28M50 14L36 28M50 50L36 36M14 50L28 36" stroke-width="1" />
    </svg>
  );
}

/**
 * The site's icon when the browser gives one. Otherwise, and if it fails to load, the first
 * letter of the site. Safari often gives none. No third-party icon services: they would learn
 * which sites you have open.
 */
export function Favicon({ url, page, size = 14 }: { url?: string; page?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const usable = url && !broken && !/^(chrome|brave|about|edge):/.test(url);
  if (usable) return <img class="fav" src={url} width={size} height={size} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setBroken(true)} />;
  return (
    <span class="fav fav-letter" style={{ width: size, height: size, fontSize: Math.round(size * 0.64) }} aria-hidden="true">
      {siteLetter(page)}
    </span>
  );
}

function siteLetter(page?: string): string {
  try {
    const host = new URL(page ?? '').hostname.replace(/^(www|m|mobile)\./, '');
    return (host[0] ?? '').toUpperCase();
  } catch {
    return '';
  }
}
