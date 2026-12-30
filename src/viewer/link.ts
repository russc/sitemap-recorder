/** Links that open the canvas on one card: `canvas.html#card=<id>`. */

const PREFIX = 'card=';

/** The card a URL points at, or null when it points at none. */
export function cardIdFromHash(hash: string): string | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw.startsWith(PREFIX)) return null;
  try {
    const id = decodeURIComponent(raw.slice(PREFIX.length)).trim();
    return id || null;
  } catch {
    return null;
  }
}

export const cardHash = (id: string) => `#${PREFIX}${encodeURIComponent(id)}`;

/** The address of this canvas, pointed at one card (`?c=` when not the default viewer URL). */
export function cardUrl(href: string, canvasId: string, cardId: string): string {
  const url = new URL(href);
  if (canvasId) url.searchParams.set('c', canvasId);
  url.hash = `${PREFIX}${encodeURIComponent(cardId)}`;
  return url.href;
}

/** Puts the link on the clipboard. False when the browser will not allow it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
