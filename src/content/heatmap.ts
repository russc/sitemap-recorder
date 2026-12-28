import type { Coverage, ElementStatus } from '../shared/types';
import { HEATMAP_HOST_ID, boxOf } from './dom';
import heatmapCss from './heatmap.css';
import type { ScannedElement } from './scanner';

export type HeatAction =
  | 'ignore'
  | 'unignore'
  | 'covered'
  | 'uncovered'
  | 'interrupt-consent'
  | 'interrupt-login'
  | 'interrupt-other';

type Visual = ElementStatus | 'pending';

/** Colour, icon and name used for each coverage state. The icon keeps it readable without colour vision. */
const COLORS: Record<Visual, { color: string; icon: string; name: string }> = {
  covered: { color: '#16a34a', icon: '\u2713', name: 'Covered' },
  unseen: { color: '#dc2626', icon: '!', name: 'Not clicked' },
  noop: { color: '#6b7280', icon: '\u2013', name: 'No effect' },
  external: { color: '#6b7280', icon: '\u2197', name: 'External' },
  ignored: { color: '#9ca3af', icon: '\u2205', name: 'Ignored' },
  blocked: { color: '#2563eb', icon: '\u26BF', name: 'Blocked / auth' },
  pending: { color: '#f59e0b', icon: '\u2026', name: 'Resolving' },
};

export class Heatmap {
  private host: HTMLElement;
  private root: ShadowRoot;
  private layer: HTMLElement;
  private legend: HTMLElement;
  private hover: HTMLElement;
  private menu: HTMLElement | null = null;
  private pool: HTMLElement[] = [];
  private items: ScannedElement[] = [];
  private coverage: Coverage | null = null;
  private pending = new Map<string, number>();
  private enabled = false;
  private hiddenForShot = false;
  private raf = 0;

  constructor(private onAction: (action: HeatAction, item: ScannedElement) => void) {
    this.host = document.createElement('div');
    this.host.id = HEATMAP_HOST_ID;
    this.host.style.cssText =
      'all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647;';
    this.root = this.host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = heatmapCss;
    this.layer = document.createElement('div');
    this.layer.className = 'layer';
    this.legend = document.createElement('div');
    this.legend.className = 'legend';
    this.hover = document.createElement('div');
    this.hover.className = 'hover';
    this.hover.style.display = 'none';
    this.layer.append(this.legend, this.hover);
    this.root.append(style, this.layer);

    const schedule = () => this.schedule();
    window.addEventListener('scroll', schedule, { capture: true, passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    window.addEventListener('mousemove', (e) => this.onMove(e), { passive: true });
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (this.menu && e.target !== this.host) this.closeMenu();
      },
      true,
    );
    setInterval(() => {
      if (this.visible()) this.render();
    }, 500);
  }

  private visible() {
    return this.enabled && !this.hiddenForShot;
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    this.sync();
  }

  setHidden(hidden: boolean) {
    this.hiddenForShot = hidden;
    this.sync();
  }

  private sync() {
    if (this.visible()) {
      if (!this.host.isConnected) document.documentElement.appendChild(this.host);
      this.render();
    } else {
      this.host.remove();
      this.closeMenu();
    }
  }

  setItems(items: ScannedElement[]) {
    this.items = items;
    this.schedule();
  }

  setCoverage(c: Coverage | null) {
    this.coverage = c;
    this.pending.clear();
    this.schedule();
  }

  markPending(fp: string) {
    this.pending.set(fp, Date.now());
    setTimeout(() => {
      if (this.pending.delete(fp)) this.schedule();
    }, 4000);
    this.schedule();
  }

  private schedule() {
    if (!this.visible() || this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private visualOf(fp: string): Visual {
    if (this.pending.has(fp)) return 'pending';
    return this.coverage?.entries[fp]?.status ?? 'unseen';
  }

  /** Redraw every box, the legend, and keep positions in sync with the page. */
  private render() {
    if (!this.visible()) return;

    const idsByState: Record<string, Set<string>> = {};
    let boxesUsed = 0;

    for (const item of this.items) {
      const fp = item.input.fp;
      const state = this.visualOf(fp);
      (idsByState[state] ??= new Set()).add(fp);

      const rect = this.visibleRect(item.el);
      if (!rect) continue;
      this.drawBox(boxesUsed++, rect, state, this.coverage?.entries[fp]?.inherited ?? false);
    }
    // hide pooled boxes we did not need this frame
    for (let i = boxesUsed; i < this.pool.length; i++) this.pool[i].style.display = 'none';

    this.renderLegend(idsByState);
  }

  /** The element's on-screen rectangle, or null if it is detached or outside the viewport. */
  private visibleRect(el: Element): DOMRect | null {
    if (!el.isConnected) return null;
    const rect = boxOf(el);
    const tooSmall = rect.width < 2 || rect.height < 2;
    const offscreen =
      rect.bottom < 0 ||
      rect.right < 0 ||
      rect.top > window.innerHeight ||
      rect.left > window.innerWidth;
    return tooSmall || offscreen ? null : rect;
  }

  private drawBox(slot: number, rect: DOMRect, state: Visual, inherited: boolean) {
    let box = this.pool[slot];
    if (!box) {
      box = document.createElement('div');
      box.className = 'box';
      box.appendChild(Object.assign(document.createElement('span'), { className: 'tag' }));
      this.layer.appendChild(box);
      this.pool.push(box);
    }

    const { color, icon } = COLORS[state];
    Object.assign(box.style, {
      display: 'block',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      borderColor: color,
      background: `${color}1f`, // 12% tint
    });

    const tag = box.firstChild as HTMLElement;
    tag.style.background = color;
    tag.textContent = icon + (inherited ? '*' : '');
  }

  private renderLegend(idsByState: Record<string, Set<string>>) {
    const rows = (Object.keys(COLORS) as Visual[])
      .filter((state) => idsByState[state]?.size)
      .map((state) => {
        const { color, icon, name } = COLORS[state];
        return `
          <div class="row">
            <span class="chip" style="background:${color}"></span>
            ${icon} ${name}: ${idsByState[state].size}
          </div>`;
      })
      .join('');

    const coverage = this.coverage;
    const title = escapeHtml(coverage?.nodeLabel ?? 'Sitemap Recorder');
    const summary = coverage ? `${coverage.covered}/${coverage.total} covered` : 'no data yet';

    this.legend.innerHTML = `
      <b>${title}</b> &mdash; ${summary}
      ${rows}
      <div class="hint">Alt+click an element for options</div>`;
  }

  private onMove(e: MouseEvent) {
    if (!this.visible() || this.menu) return this.setHover(null);

    // the smallest element under the cursor wins (innermost target)
    let found: ScannedElement | null = null;
    let foundArea = Infinity;
    for (const item of this.items) {
      if (!item.el.isConnected) continue;
      const r = boxOf(item.el);
      const inside =
        e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (inside && r.width * r.height < foundArea) {
        foundArea = r.width * r.height;
        found = item;
      }
    }
    this.setHover(found, e.clientX, e.clientY);
  }

  private setHover(item: ScannedElement | null, x = 0, y = 0) {
    if (!item) {
      this.hover.style.display = 'none';
      return;
    }

    const entry = this.coverage?.entries[item.input.fp];
    const state = this.visualOf(item.input.fp);
    const label = escapeHtml(item.input.label || item.input.tag);
    const elsewhere = entry?.inherited ? ' (covered elsewhere)' : '';
    const targets = entry?.targets.length
      ? `<br>&rarr; ${entry.targets.map(escapeHtml).join(', ')}`
      : '';

    this.hover.innerHTML = `
      <b>${label}</b><br>
      ${COLORS[state].name}${elsewhere} &middot; clicks: ${entry?.clicks ?? 0}${targets}`;
    this.hover.style.display = 'block';
    this.hover.style.left = `${Math.min(x + 14, window.innerWidth - 330)}px`;
    this.hover.style.top = `${Math.min(y + 16, window.innerHeight - 70)}px`;
  }

  openMenu(item: ScannedElement, x: number, y: number) {
    if (!this.visible()) return;
    this.closeMenu();
    const status = this.visualOf(item.input.fp);
    const m = document.createElement('div');
    m.className = 'menu';
    const title = document.createElement('div');
    title.className = 'title';
    title.textContent = item.input.label || item.input.tag;
    m.appendChild(title);
    const add = (label: string, action: HeatAction) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.closeMenu();
        this.onAction(action, item);
      });
      m.appendChild(b);
    };
    add(
      status === 'ignored' ? 'Stop ignoring' : 'Ignore (not worth clicking)',
      status === 'ignored' ? 'unignore' : 'ignore',
    );
    add(
      status === 'covered' ? 'Unmark covered' : 'Mark as covered',
      status === 'covered' ? 'uncovered' : 'covered',
    );
    m.appendChild(document.createElement('hr'));
    add('Tag as interrupt: consent / GDPR', 'interrupt-consent');
    add('Tag as interrupt: login', 'interrupt-login');
    add('Tag as interrupt: other', 'interrupt-other');
    m.style.left = Math.min(x, window.innerWidth - 220) + 'px';
    m.style.top = Math.min(y, window.innerHeight - 200) + 'px';
    this.layer.appendChild(m);
    this.menu = m;
    this.setHover(null);
  }

  closeMenu() {
    this.menu?.remove();
    this.menu = null;
  }

  isHost(node: EventTarget | null) {
    return node === this.host;
  }
}

function escapeHtml(s: string) {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}
