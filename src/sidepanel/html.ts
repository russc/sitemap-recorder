/** Tiny helpers for building the side panel markup. */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape a value for safe use in HTML text or attributes. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** A horizontal progress bar. */
export function progressBar(percent: number): string {
  return `<div class="bar"><i style="width:${Math.round(percent)}%"></i></div>`;
}

export function percentOf(part: number, total: number): number {
  return total ? (part / total) * 100 : 0;
}
