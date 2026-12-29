/** The naming popover shown next to a picked element (lives inside the overlay's shadow root). */
import template from './popover.html';

export interface PopoverOptions {
  mode: 'new' | 'edit';
  /** screen box of the element, used to place the popover next to it */
  anchor: { x: number; y: number; w: number; h: number };
  name: string;
  /** every name already in use, for autocomplete */
  names: string[];
  /** ancestors of the element, innermost first; the user can pick another level */
  crumbs: string[];
  activeCrumb: number;
  /** how many look-alike elements would get the same name */
  similarCount: number;
  onCrumb: (index: number) => void;
  onSimilarHover: (on: boolean) => void;
  onSave: (result: { name: string; similar: boolean }) => void;
  onDelete?: () => void;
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
    this.options = { ...this.options, ...patch, name };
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

  private fill() {
    const o = this.options!;
    this.$('.pop-title').textContent = o.mode === 'edit' ? 'Edit component' : 'Name this component';

    const crumbs = this.$('.crumbs');
    crumbs.replaceChildren();
    crumbs.hidden = o.mode === 'edit' || o.crumbs.length < 2;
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
    input.oninput = () => this.renderNames();
    input.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') this.save();
      else if (event.key === 'Escape') o.onCancel();
    };
    input.onkeyup = (event) => event.stopPropagation();
    this.renderNames();

    const similar = this.$<HTMLLabelElement>('label.similar');
    similar.hidden = o.similarCount < 1;
    similar.querySelector('span')!.textContent =
      `Also use this name for ${o.similarCount} similar element${o.similarCount === 1 ? '' : 's'}`;
    similar.onmouseenter = () => o.onSimilarHover(true);
    similar.onmouseleave = () => o.onSimilarHover(false);

    const remove = this.$<HTMLButtonElement>('button.delete');
    remove.hidden = !o.onDelete;
    remove.onclick = () => o.onDelete?.();
    this.$<HTMLButtonElement>('button.cancel').onclick = () => o.onCancel();
    this.$<HTMLButtonElement>('button.save').onclick = () => this.save();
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
    const wantsSimilar = !this.$('label.similar').hidden && similar.checked;
    this.options!.onSave({ name, similar: wantsSimilar });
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
