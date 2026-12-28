import type { Rules } from './types';

const TRACKING = /^(utm_.*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_ga|_gl|igshid|yclid)$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function autoSegment(seg: string): string {
  if (/^\d+$/.test(seg) || UUID.test(seg) || /^[0-9a-f]{12,}$/i.test(seg)) return ':id';
  return seg;
}

function matchTemplate(segs: string[], template: string): string[] | null {
  const t = template.split('/').filter(Boolean);
  if (t.length !== segs.length) return null;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '*' || t[i].startsWith(':')) continue;
    if (t[i] !== segs[i]) return null;
  }
  return t.map((s, i) => (s === '*' ? segs[i] : s));
}

function templatePath(path: string, rules: Rules): string {
  const segs = path.split('/').filter(Boolean);
  for (const tpl of rules.templates) {
    const m = matchTemplate(segs, tpl.trim());
    if (m) return '/' + m.join('/');
  }
  const out = rules.autoTemplate ? segs.map(autoSegment) : segs;
  return '/' + out.join('/');
}

function cleanParams(params: URLSearchParams, rules: Rules): string {
  if (rules.ignoreQuery) return '';
  const ignored = new Set(rules.ignoredParams.map((p) => p.trim().toLowerCase()).filter(Boolean));
  const pairs: [string, string][] = [];
  params.forEach((v, k) => {
    if (TRACKING.test(k) || ignored.has(k.toLowerCase())) return;
    pairs.push([k, v]);
  });
  pairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  if (!pairs.length) return '';
  return '?' + pairs.map(([k, v]) => `${k}=${v}`).join('&');
}

/**
 * Normalizes a URL into a stable "route" key: path (templated), cleaned query,
 * and the hash only when it is a hash-route (`#/...` or `#!/...`).
 */
export function normalizeUrl(url: string, rules: Rules, base?: string): string {
  let u: URL;
  try {
    u = new URL(url, base);
  } catch {
    return url;
  }
  let path = u.pathname.replace(/\/{2,}/g, '/');
  path = templatePath(path, rules);
  let route = path + cleanParams(u.searchParams, rules);
  const m = /^#!?(\/[^?]*)(\?.*)?$/.exec(u.hash);
  if (m) {
    const hp = templatePath(m[1], rules);
    const hq = m[2] ? cleanParams(new URLSearchParams(m[2]), rules) : '';
    route += '#' + hp + hq;
  }
  return route;
}

export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'about:' || u.origin === 'null' ? null : u.origin;
  } catch {
    return null;
  }
}

export function normalizeLabel(label: string): string {
  return label.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 80);
}
