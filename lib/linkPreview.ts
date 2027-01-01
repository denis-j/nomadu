/**
 * The picture a page names for its own preview, as a messenger shows it under
 * a link. Asked for once per link somebody saved, and nothing else on the page
 * is read. Pure except for the one request, so the tests can hold it to this.
 */

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', '#39': "'", '#x27': "'", '#x2F': '/', '#47': '/' };
const NAMES = ['og:image:secure_url', 'og:image', 'twitter:image'];
const PATIENCE_MS = 12000;

/** The preview picture a page's head names; only one that loads over https. */
export function previewImage(html: string): string | null {
  const found = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attr = (name: string) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined);
    const key = (attr('property') ?? attr('name'))?.toLowerCase();
    const value = attr('content')?.trim();
    if (key && value && NAMES.includes(key) && !found.has(key)) found.set(key, value.replace(/&([a-z]+|#x?[0-9a-f]+);/gi, (all, e: string) => ENTITIES[e] ?? all));
  }
  return NAMES.map((n) => found.get(n)).find((url) => !!url && /^https:\/\/[^\s"'<>]+$/.test(url)) ?? null;
}

/** Null when the page has none. Throws without a connection, so that one is asked again. */
export async function fetchPreviewImage(url: string): Promise<string | null> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PATIENCE_MS);
  try {
    // The picture is the same for everyone: no cookies, and always the same
    // language, or Airbnb sends a German phone from .com to .de through a page without one.
    const response = await fetch(url, { signal: stop.signal, credentials: 'omit', headers: { Accept: 'text/html', 'Accept-Language': 'en' } });
    return response.ok ? previewImage(await response.text()) : null;
  } finally {
    clearTimeout(timer);
  }
}
