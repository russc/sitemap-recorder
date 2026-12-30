/**
 * The three things you can mark an element as, each with its own colour and icon.
 * The same definitions drive the on-page outlines, the naming box, the side panel
 * and the exported picture, so a kind always looks the same.
 */
import type { ElementKind } from './types';

export interface KindInfo {
  kind: ElementKind;
  /** what the kind is called, as a button label */
  label: string;
  color: string;
  /** a very light version of the colour for fills */
  tint: string;
  /**
   * Icon as SVG path data in a 24x24 box, drawn as an outline (stroke 2, round caps).
   * The panel and page use it inside an <svg>, the export draws it with Path2D.
   */
  icon: string;
}

export const KINDS: Record<ElementKind, KindInfo> = {
  area: {
    kind: 'area',
    label: 'Grouping',
    color: '#2563eb',
    tint: 'rgba(37, 99, 235, 0.08)',
    // rounded frame with a second box beside it (group of regions)
    icon: 'M3 7h8v10H3z M13 7h8v10h-8z',
  },
  component: {
    kind: 'component',
    label: 'Component',
    color: '#16a34a',
    tint: 'rgba(22, 163, 74, 0.10)',
    // a cube
    icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5',
  },
  property: {
    kind: 'property',
    label: 'Property',
    color: '#7c3aed',
    tint: 'rgba(124, 58, 237, 0.12)',
    // a tag
    icon: 'M3 12V4h8l10 10-8 8z M7.5 7.5h.01',
  },
};

export const KIND_ORDER: ElementKind[] = ['area', 'component', 'property'];

/** An inline <svg> of the kind's icon, in `color` (white on coloured badges). */
export function kindIconSvg(kind: ElementKind, size = 14, color = 'currentColor'): string {
  return (
    `<svg class="kind-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ` +
    `aria-hidden="true"><path d="${KINDS[kind].icon}"/></svg>`
  );
}
