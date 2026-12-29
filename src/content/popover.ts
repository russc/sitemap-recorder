/** The naming popover shown next to a picked element (lives inside the overlay's shadow root). */
import type { PropertyType } from '../shared/types';
import { nameKey } from '../shared/types';
import template from './popover.html';

/** What the popover is for: a new or existing component, or a part (property) inside one. */
export type PopoverMode = 'new' | 'edit' | 'part' | 'part-edit';

export interface PopoverResult {
  name: string;
  similar: boolean;
  variant: string;
  container: boolean;
  /** only meaningful for parts */
  type: PropertyType;
}

export interface PopoverOptions {
  mode: PopoverMode;
  /** screen box of the element, used to place the popover next to it */
  anchor: { x: number; y: number; w: number; h: number };
  name: string;
  /** every name already in use, for autocomplete (property names in the part modes) */
  names: string[];
  variant: string;
  /** variants already used, by name key, for autocomplete */
  variants: Record<string, string[]>;
  container: boolean;
  /** type preselected for a part */
  partType: PropertyType;
  /** ancestors of the element, innermost first; the user can pick another level */
  crumbs: string[];
  activeCrumb: number;
  /** how many look-alike elements would get the same name */
  similarCount: number;
  onCrumb: (index: number) => void;
  onSimilarHover: (on: boolean) => void;
  onSave: (result: PopoverResult) => void;
  onDelete?: () => void;
  /** edit mode: start labelling the parts of this component */
  onParts?: () => void;
  onCancel: () => void;
}

const MARGIN = 8;

export class Popover {
  private root: HTMLElement | null = null;
  private options: PopoverOptions | null = null;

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
    this.fill();
    this.place();

    const input = this.input();
    input.focus();
    input.select();
  }

  /** Re-render after the picked level or the similar count changed. */
  update(patch: Partial<PopoverOptions>) {
    if (!this.root || !this.options) return;
    const name = this.input().value;
    const variant = this.variantInput().value;
    this.options = { ...this.options, ...patch, name, variant };
    this.fill();
    this.place();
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
    const isPart = o.mode === 'part' || o.mode === 'part-edit';
    const titles = {
      new: 'Name this component',
      edit: 'Edit component',
      part: 'Label this part',
      'part-edit': 'Edit part',
    };
    this.$('.pop-title').textContent = titles[o.mode];
    this.input().placeholder = isPart
      ? 'Property name, e.g. Image, Title'
      : 'Component name, e.g. Product Card';

    const crumbs = this.$('.crumbs');
    crumbs.replaceChildren();
    crumbs.hidden = o.mode !== 'new' || o.crumbs.length < 2;
    o.crumbs.forEach((label, index) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'crumb' + (index === o.activeCrumb ? ' active' : '');
      chip.textContent = label;
      chip.addEventListener('click', () => o.onCrumb(index));
      crumbs.appendChild(chip);
    });

    const input = this.input();
    if (!input.value) input.value = o.name;
    input.oninput = () => {
      this.renderNames();
      this.renderVariants();
    };
    input.onkeydown = (event) => this.onKey(event);
    input.onkeyup = (event) => event.stopPropagation();
    this.renderNames();

    // component-only and part-only rows
    this.$('.component-only').hidden = isPart;
    this.$('.part-only').hidden = !isPart;
    const variant = this.variantInput();
    if (!variant.value) variant.value = o.variant;
    variant.oninput = () => this.renderVariants();
    variant.onkeydown = (event) => this.onKey(event);
    variant.onkeyup = (event) => event.stopPropagation();
    this.renderVariants();
    this.$<HTMLInputElement>(
      `input[name="kind"][value="${o.container ? 'container' : 'single'}"]`,
    ).checked = true;
    this.$<HTMLSelectElement>('select.ptype').value = o.partType;

    // Enter and Esc work from every field, not just the text inputs
    const fields = this.root!.querySelectorAll<HTMLElement>('input[name="kind"], select.ptype');
    for (const field of fields) {
      field.onkeydown = (event) => this.onKey(event);
      field.onkeyup = (event) => event.stopPropagation();
    }

    const similar = this.$<HTMLLabelElement>('label.similar');
    similar.hidden = o.similarCount < 1;
    similar.querySelector('span')!.textContent =
      `Also use this name for ${o.similarCount} similar element${o.similarCount === 1 ? '' : 's'}`;
    similar.onmouseenter = () => o.onSimilarHover(true);
    similar.onmouseleave = () => o.onSimilarHover(false);

    const remove = this.$<HTMLButtonElement>('button.delete');
    remove.hidden = !o.onDelete;
    remove.onclick = () => o.onDelete?.();
    const parts = this.$<HTMLButtonElement>('button.parts');
    parts.hidden = !o.onParts;
    parts.onclick = () => o.onParts?.();
    this.$<HTMLButtonElement>('button.cancel').onclick = () => o.onCancel();
    this.$<HTMLButtonElement>('button.save').onclick = () => this.save();
  }

  private onKey(event: KeyboardEvent) {
    event.stopPropagation();
    if (event.key === 'Enter') this.save();
    else if (event.key === 'Escape') this.options!.onCancel();
  }

  /** Variants already used with the typed name, as one-click chips. */
  private renderVariants() {
    const o = this.options!;
    const list = this.$('.variants');
    list.replaceChildren();
    const typed = this.variantInput().value.trim().toLowerCase();
    const used = o.variants[nameKey(this.input().value)] ?? [];
    const matches = used.filter((v) => v.toLowerCase() !== typed);
    for (const variant of matches.slice(0, 6)) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'name-option';
      item.textContent = variant;
      item.addEventListener('click', () => {
        this.variantInput().value = variant;
        this.renderVariants();
        this.variantInput().focus();
      });
      list.appendChild(item);
    }
    list.hidden = !matches.length;
  }

  private renderNames() {
    const o = this.options!;
    const typed = this.input().value.trim().toLowerCase();
    const list = this.$('.names');
    list.replaceChildren();
    const matches = o.names
      .filter((n) => n.toLowerCase().includes(typed) && n.toLowerCase() !== typed)
      .slice(0, 6);
    for (const name of matches) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'name-option';
      item.textContent = name;
      item.addEventListener('click', () => {
        this.input().value = name;
        this.renderNames();
        this.input().focus();
      });
      list.appendChild(item);
    }
    list.hidden = !matches.length;
  }

  private save() {
    const name = this.input().value.trim();
    if (!name) {
      this.input().focus();
      return;
    }
    const similar = this.$<HTMLInputElement>('label.similar input');
    const kind = this.$<HTMLInputElement>('input[name="kind"]:checked');
    this.options!.onSave({
      name,
      similar: !this.$('label.similar').hidden && similar.checked,
      variant: this.variantInput().value.trim(),
      container: kind.value === 'container',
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
