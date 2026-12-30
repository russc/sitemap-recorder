/** Addresses: which site a page is on, and the key that identifies a page. */

const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_ga|_gl|igshid|yclid)$/i;

/**
 * The key of a page: its address without tracking parameters and without the
 * fragment, except for hash routes (`#/...`), which are different pages.
 */
export function pageKeyOf(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return url;
  }
  const pairs: [string, string][] = [];
  u.searchParams.forEach((v, k) => {
    if (!TRACKING.test(k)) pairs.push([k, v]);
  });
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const query = pairs.length ? '?' + pairs.map(([k, v]) => `${k}=${v}`).join('&') : '';
  const route = /^#!?\/.*/.test(u.hash) ? u.hash : '';
  return `${u.origin}${u.pathname.replace(/\/{2,}/g, '/')}${query}${route}`;
}

export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'about:' || u.origin === 'null' ? null : u.origin;
  } catch {
    return null;
  }
}
