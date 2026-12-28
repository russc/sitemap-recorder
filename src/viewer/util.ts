const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape a value for safe use inside HTML/SVG markup. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}

/** Shorten text to `max` characters, adding an ellipsis. */
export function truncate(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '\u2026' : text;
}

/** Escape text for use inside a quoted CSS attribute selector. */
export function cssAttr(value: string): string {
  return value.replace(/["\\]/g, '\\$&');
}

/** pathname + query (+ hash route) of a URL, for compact display. */
export function shortPath(href: string): string {
  try {
    const url = new URL(href);
    const hashRoute = /^#!?\//.test(url.hash) ? url.hash : '';
    return url.pathname + url.search + hashRoute;
  } catch {
    return href;
  }
}
