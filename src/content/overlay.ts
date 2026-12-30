/**
 * The extension's drawing surface on top of the page: outlines, a small hint
 * bar and the naming popover. It lives in a closed shadow root so page styles
 * cannot affect it, and everything except the popover ignores the mouse.
 */
import { HEATMAP_HOST_ID } from './dom';
import css from './overlay.css';
import type { ElementKind } from '../shared/types';
import { kindIconSvg } from '../shared/kinds';
import { Popover } from './popover';

export type BoxKind =
  | 'hover'
  | 'suggestion'
  | 'focus'
  | 'similar'
  | 'highlight'
  /** marked elements, coloured by what they were marked as */
  | ElementKind;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  kind: BoxKind;
  /** small caption above the box (the name, "Card?", the tag...) */
  label?: string;
  /** shows this kind's icon in front of the caption */
  icon?: ElementKind;
}

export class Overlay {
  readonly popover: Popover;
  private host: HTMLElement;
  private layer: HTMLElement;
  private hud: HTMLElement;
  private pool: HTMLElement[] = [];

  constructor() {
    this.host = document.createElement('div');
    this.host.id = HEATMAP_HOST_ID;
    this.host.style.cssText =
      'all:initial;position:fixed;inset:0;z-index:2147483646;pointer-events:none;';
    const root = this.host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = css;
    this.layer = document.createElement('div');
    this.layer.className = 'layer';
    this.hud = document.createElement('div');
    this.hud.className = 'hud';
    this.hud.hidden = true;
    root.append(style, this.layer, this.hud);
    this.popover = new Popover(root);
  }

  /** Events that started inside the overlay (the popover) must reach it untouched. */
  isOwn(target: EventTarget | null | undefined): boolean {
    return target === this.host || (target instanceof Node && this.host.contains(target));
  }

  setEnabled(on: boolean) {
    if (on) {
      if (!this.host.isConnected) document.documentElement.appendChild(this.host);
    } else {
      this.popover.close();
      this.draw([]);
      this.setHud(null);
      this.host.remove();
    }
  }

  /** Hide for screenshots without losing state. */
  setHidden(hidden: boolean) {
    this.host.style.visibility = hidden ? 'hidden' : 'visible';
    if (!hidden) this.popover.refocus(); // hidden elements lose the cursor
  }

  // ---------------------------------------------------------------- outlines

  draw(boxes: Box[]) {
    while (this.pool.length < boxes.length) {
      const div = document.createElement('div');
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.append(document.createElement('span'), document.createElement('span'));
      (badge.firstElementChild as HTMLElement).className = 'ico';
      (badge.lastElementChild as HTMLElement).className = 'txt';
      div.append(badge);
      this.layer.appendChild(div);
      this.pool.push(div);
    }
    this.pool.forEach((div, index) => {
      const box = boxes[index];
      if (!box) {
        div.style.display = 'none';
        return;
      }
      div.className = `box ${box.kind}`;
      div.style.cssText = `display:block;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;`;
      const badge = div.firstElementChild as HTMLElement;
      const ico = badge.firstElementChild as HTMLElement;
      const txt = badge.lastElementChild as HTMLElement;
      txt.textContent = box.label ?? '';
      ico.innerHTML = box.icon ? kindIconSvg(box.icon, 12, '#fff') : '';
      ico.style.display = box.icon ? 'inline-block' : 'none';
      badge.style.display = box.label || box.icon ? 'block' : 'none';
    });
  }

  // ---------------------------------------------------------------- hint bar

  setHud(html: string | null) {
    this.hud.hidden = html === null;
    if (html !== null) this.hud.innerHTML = html;
  }
}
