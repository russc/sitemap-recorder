/** A tiny element builder, so that no text is ever parsed as HTML. */
type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) {
    if (child) node.append(child);
  }
  return node;
}

/** Trusted markup (our own icons) as an element. */
export function svgIcon(markup: string): HTMLElement {
  const holder = document.createElement('span');
  holder.className = 'icon';
  holder.innerHTML = markup;
  return holder;
}

export const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
