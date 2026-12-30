/** The naming popover shown next to a picked element (lives inside the overlay's shadow root). */
import type { PropertyType } from '../shared/types';
import template from './popover.html';

/** What the popover is for: a new or existing component, or a part (property) inside one. */
export type PopoverMode = 'new' | 'edit' | 'part';

export interface PopoverResult {
  name: string;
  similar: boolean;
  variant: string;
  /** only meaningful for components */
  contentArea: boolean;
  /** only meaningful for parts */
  type: PropertyType;
}

export interface PopoverOptions {
  mode: PopoverMode;
  /** screen box of the element, used to place the popover next to it */
  anchor: { x: number; y: number; w: number; h: number };
  name: string;
  variant: string;
  contentArea?: boolean;
  /** type preselected for a part */
  partType: PropertyType;
  /** how many look-alike elements would get the same name */
  similarCount: number;
  onSimilarHover: (on: boolean) => void;
  /** save (a part with an empty name is simply left unlabelled) */
  onSave: (result: PopoverResult) => void;
  /** components: save and go on to label their parts */
  onNext: (result: PopoverResult) => void;
  onDelete?: () => void;
  onCancel: () => void;
}

const MARGIN = 8;

export class Popover {
  private root: HTMLElement | null = null;
  private options: PopoverOptions | null = null;
  /** the field that last had the cursor, to give it back after the overlay was hidden */
  private lastFocused: HTMLElement | null = null;

  constructor(private parent: ShadowRoot) {}

  get isOpen() {
    return !!this.root;
  }

  contains(node: EventTarget | null): boolean {
    return !!this.root && node instanceof Node && this.root.contains(node);
  }

  open(options: PopoverOptions) {
    this.close();
    this.options = options;
    const holder = document.createElement('div');
    holder.innerHTML = template;
    const root = holder.firstElementChild as HTMLElement;
    this.root = root;
    this.parent.appendChild(root);
    this.lastFocused = null;
    root.addEventListener('focusin', (event) => {
      this.lastFocused = event.target as HTMLElement;
    });
    this.fill();
    this.place();

    const input = this.input();
    input.focus();
    input.select();
  }

  /**
   * Hiding the overlay for a screenshot takes the cursor out of the popover.
   * Call after showing it again.
   */
  refocus() {
    if (!this.root) return;
    (this.lastFocused ?? this.input()).focus();
  }

  close() {
    this.root?.remove();
    this.root = null;
    this.options = null;
  }

  // ---------------------------------------------------------------- internals

  private $<T extends HTMLElement>(selector: string) {
    return this.root!.querySelector(selector) as T;
  }
  private input() {
    return this.$<HTMLInputElement>('input.name');
  }
  private variantInput() {
    return this.$<HTMLInputElement>('input.variant');
  }

  private fill() {
    const o = this.options!;
    const isPart = o.mode === 'part';
    const titles = { new: 'Name this component', edit: 'Edit component', part: 'Label this part' };
    this.$('.pop-title').textContent = titles[o.mode];
    this.input().placeholder = isPart
      ? 'Property name, e.g. Image, Title'
      : 'Component name, e.g. Product Card';

    const input = this.input();
    if (!input.value) input.value = o.name;
    input.onkeydown = (event) => this.onKey(event);
    input.onkeyup = (event) => event.stopPropagation();

    // component-only and part-only rows
    this.$('.component-only').hidden = isPart;
    this.$('.part-only').hidden = !isPart;
    const variant = this.variantInput();
    if (!variant.value) variant.value = o.variant;
    variant.onkeydown = (event) => this.onKey(event);
    variant.onkeyup = (event) => event.stopPropagation();
    this.$<HTMLSelectElement>('select.ptype').value = o.partType;

    // Enter and Esc work from the type dropdown too, not just the text inputs
    const select = this.$<HTMLSelectElement>('select.ptype');
    select.onkeydown = (event) => this.onKey(event);
    select.onkeyup = (event) => event.stopPropagation();

    const similar = this.$<HTMLLabelElement>('label.similar');
    similar.hidden = o.similarCount < 1;
    similar.querySelector('span')!.textContent =
      `Also use this name for ${o.similarCount} similar element${o.similarCount === 1 ? '' : 's'}`;
    similar.onmouseenter = () => o.onSimilarHover(true);
    similar.onmouseleave = () => o.onSimilarHover(false);

    const area = this.areaInput();
    area.checked = !!o.contentArea;
    area.onchange = () => this.syncButtons();
    area.onkeydown = (event) => this.onKey(event);
    area.onkeyup = (event) => event.stopPropagation();

    const remove = this.$<HTMLButtonElement>('button.delete');
    remove.hidden = !o.onDelete;
    remove.onclick = () => o.onDelete?.();
    const button = (name: string) => this.$<HTMLButtonElement>(`button.${name}`);
    button('cancel').onclick = () => o.onCancel();
    button('save').onclick = () => this.submit(o.onSave);
    button('next').onclick = () => this.submit(o.onNext);
    this.syncButtons();
  }

  private areaInput() {
    return this.$<HTMLInputElement>('.area input');
  }

  /** Parts only save; a content area has no parts, so a component's "label parts" button goes away. */
  private syncButtons() {
    const o = this.options!;
    const isPart = o.mode === 'part';
    const contentArea = this.areaInput().checked;
    this.$<HTMLButtonElement>('button.next').hidden = isPart || contentArea;
    this.$('.pop-hint').textContent = isPart
      ? 'Enter: save, Esc: cancel'
      : contentArea
        ? 'Enter: save, Esc: cancel'
        : 'Enter: save and label its parts, Esc: cancel';
  }

  private onKey(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Enter') this.submit(this.nextCallback());
    else if (event.key === 'Escape') this.options!.onCancel();
  }

  /** What Enter does: parts and content areas save; other components go on to label their parts. */
  private nextCallback() {
    const o = this.options!;
    return o.mode === 'part' || this.areaInput().checked ? o.onSave : o.onNext;
  }

  /** Hand the typed values to a button's callback. A component needs a name; a skipped part does not. */
  private submit(callback?: (result: PopoverResult) => void) {
    const name = this.input().value.trim();
    const isPart = this.options!.mode === 'part';
    if (!name && !isPart) {
      this.input().focus();
      return;
    }
    const similar = this.$<HTMLInputElement>('label.similar input');
    callback?.({
      name,
      similar: !this.$('label.similar').hidden && similar.checked,
      variant: this.variantInput().value.trim(),
      contentArea: this.areaInput().checked,
      type: this.$<HTMLSelectElement>('select.ptype').value as PropertyType,
    });
  }

  /** Below the element if it fits, otherwise above, always inside the viewport. */
  private place() {
    const o = this.options!;
    const pop = this.root!;
    pop.style.left = '0px';
    pop.style.top = '0px';
    const width = pop.offsetWidth;
    const height = pop.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let top = o.anchor.y + o.anchor.h + MARGIN;
    if (top + height > vh - MARGIN) top = o.anchor.y - height - MARGIN;
    if (top < MARGIN) top = Math.max(MARGIN, Math.min(vh - height - MARGIN, o.anchor.y + MARGIN));
    const left = Math.max(MARGIN, Math.min(vw - width - MARGIN, o.anchor.x));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }
}
