/** An infinite canvas: a world that is panned and zoomed with a CSS transform. */

import type { Rect } from '../shared/types';

export interface View {
  x: number;
  y: number;
  k: number;
}

const MIN_ZOOM = 0.03;
const MAX_ZOOM = 2;
/** pointer movement (px) before a press counts as a drag instead of a click */
const DRAG_THRESHOLD = 4;

export class Canvas {
  readonly view: View = { x: 40, y: 80, k: 1 };
  /** true right after a drag, so the click that ends it is ignored */
  dragged = false;
  onChange: (view: View) => void = () => {};

  constructor(
    readonly stage: HTMLElement,
    readonly world: HTMLElement,
  ) {
    this.bind();
    this.apply();
  }

  private apply() {
    const { x, y, k } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${k})`;
    this.stage.style.setProperty('--grid', `${24 * k}px`);
    this.stage.style.setProperty('--gx', `${x}px`);
    this.stage.style.setProperty('--gy', `${y}px`);
    this.onChange(this.view);
  }

  /** Zooms by `factor`, keeping the point (cx, cy) of the stage where it is. */
  zoomAt(cx: number, cy: number, factor: number) {
    const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.view.k * factor));
    const real = k / this.view.k;
    this.view.x = cx - (cx - this.view.x) * real;
    this.view.y = cy - (cy - this.view.y) * real;
    this.view.k = k;
    this.apply();
  }

  zoomCentre(factor: number) {
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, factor);
  }

  reset() {
    const r = this.stage.getBoundingClientRect();
    this.zoomAt(r.width / 2, r.height / 2, 1 / this.view.k);
  }

  /** Shows the given area (the whole world), with a margin; never zooms in past 100%. */
  fit(bounds: Rect | null) {
    const r = this.stage.getBoundingClientRect();
    const margin = 48;
    const top = 64; // room for the toolbar
    if (!bounds) {
      this.view.x = 40;
      this.view.y = top + margin;
      this.view.k = 1;
      return this.apply();
    }
    const k = Math.min(
      1,
      Math.max(
        MIN_ZOOM,
        Math.min((r.width - margin * 2) / bounds.w, (r.height - top - margin * 2) / bounds.h),
      ),
    );
    this.view.k = k;
    this.view.x = (r.width - bounds.w * k) / 2 - bounds.x * k;
    this.view.y = top + Math.max(margin, (r.height - top - bounds.h * k) / 2) - bounds.y * k;
    this.apply();
  }

  pan(dx: number, dy: number) {
    this.view.x += dx;
    this.view.y += dy;
    this.apply();
  }

  private bind() {
    const { stage } = this;

    let drag: { x: number; y: number; moved: boolean } | null = null;
    stage.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || (event.target as Element).closest('.toolbar, .lightbox')) return;
      drag = { x: event.clientX, y: event.clientY, moved: false };
      this.dragged = false;
    });
    window.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      if (!drag.moved) stage.setPointerCapture?.(event.pointerId);
      drag.moved = true;
      this.dragged = true;
      stage.classList.add('panning');
      drag.x = event.clientX;
      drag.y = event.clientY;
      this.pan(dx, dy);
    });
    const end = () => {
      drag = null;
      stage.classList.remove('panning');
      // the click that follows a drag arrives right after pointerup
      setTimeout(() => (this.dragged = false), 0);
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);

    // two-finger scroll pans; pinch (reported as ctrl+wheel) and Ctrl/Cmd+wheel zoom
    stage.addEventListener(
      'wheel',
      (event) => {
        if ((event.target as Element).closest('.lightbox')) return;
        event.preventDefault();
        if (event.ctrlKey || event.metaKey) {
          const r = stage.getBoundingClientRect();
          this.zoomAt(
            event.clientX - r.left,
            event.clientY - r.top,
            Math.exp(-event.deltaY * 0.01),
          );
        } else {
          this.pan(-event.deltaX, -event.deltaY);
        }
      },
      { passive: false },
    );
  }
}
