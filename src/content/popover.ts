/** The naming popover shown next to a picked element (lives inside the overlay's shadow root). */
import { KINDS, KIND_ORDER, kindIconSvg } from '../shared/kinds';
import type { ElementKind } from '../shared/types';
import template from './popover.html';

export interface PopoverResult {
  name: string;
  kind: ElementKind;
  similar: boolean;
  variant: string;
}

export interface PopoverOptions {
  /** an existing mark is being edited (it can be deleted) */
  editing: boolean;
  /** screen box of the element, used to place the popover next to it */
  anchor: { x: number; y: number; w: number; h: number };
  name: string;
  variant: string;
  kind: ElementKind;
  /** how many look-alike elements would get the same name */
  similarCount: number;
  /** optional name hints (catalog + learned); input stays free text */
  nameSuggestions?: string[];
  catalogLoaded?: boolean;
  onSimilarHover: (on: boolean) => void;
  onSave: (result: PopoverResult) => void;
  onDelete?: () => void;
  onCancel: () => void;
}

const MARGIN = 8;

export class Popover {
  private root: HTMLElement | null = null;
  private options: PopoverOptions | null = null;
  private kind: ElementKind = 'component';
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
    this.kind = options.kind;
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
    this.$('.pop-title').textContent = o.editing ? 'Edit this element' : 'What is this?';

    // one button per kind, each in its colour with its icon
    const picker = this.$('.kinds');
    const kinds = o.editing && o.kind === 'area' ? KIND_ORDER : KIND_ORDER.filter((k) => k !== 'area');
    for (const kind of kinds) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'kind';
      button.dataset.kind = kind;
      button.setAttribute('role', 'radio');
      const shortcut = kinds.indexOf(kind) + 1;
      button.title =
        shortcut > 0 ? `${KINDS[kind].label} (Alt+${shortcut})` : KINDS[kind].label;
      button.innerHTML = `${kindIconSvg(kind, 18)}<span>${KINDS[kind].label}</span>`;
      button.onclick = () => this.setKind(kind);
      button.onkeydown = (event) => this.onKey(event);
      button.onkeyup = (event) => event.stopPropagation();
      picker.append(button);
    }

    const input = this.input();
    if (!input.value) input.value = o.name;
    const datalist = this.$<HTMLDataListElement>('datalist#name-suggestions');
    datalist.innerHTML = '';
    for (const name of o.nameSuggestions ?? []) {
      const opt = document.createElement('option');
      opt.value = name;
      datalist.append(opt);
    }
    const catalogHint = this.$<HTMLParagraphElement>('p.catalog-hint');
    catalogHint.hidden = !o.catalogLoaded;
    input.onkeydown = (event) => this.onKey(event);
    input.onkeyup = (event) => event.stopPropagation();

    const variant = this.variantInput();
    if (!variant.value) variant.value = o.variant;
    variant.onkeydown = (event) => this.onKey(event);
    variant.onkeyup = (event) => event.stopPropagation();

    const similar = this.$<HTMLLabelElement>('label.similar');
    similar.hidden = o.similarCount < 1;
    similar.querySelector('span')!.textContent =
      `Also use this name for ${o.similarCount} similar element${o.similarCount === 1 ? '' : 's'}`;
    similar.onmouseenter = () => o.onSimilarHover(true);
    similar.onmouseleave = () => o.onSimilarHover(false);

    const remove = this.$<HTMLButtonElement>('button.delete');
    remove.hidden = !o.editing;
    remove.onclick = () => o.onDelete?.();
    this.$<HTMLButtonElement>('button.cancel').onclick = () => o.onCancel();
    this.$<HTMLButtonElement>('button.save').onclick = () => this.submit();
    this.setKind(this.kind);
  }

  private setKind(kind: ElementKind) {
    this.kind = kind;
    for (const button of this.root!.querySelectorAll<HTMLButtonElement>('button.kind')) {
      const on = button.dataset.kind === kind;
      const info = KINDS[button.dataset.kind as ElementKind];
      button.setAttribute('aria-checked', String(on));
      button.style.background = on ? info.color : '#fff';
      button.style.borderColor = on ? info.color : '#e5e7eb';
      button.style.color = on ? '#fff' : info.color;
    }
    // a variant only makes sense for a component
    this.variantInput().hidden = kind !== 'component';
    const similar = this.root!.querySelector('label.similar') as HTMLLabelElement | null;
    if (similar) {
      if (kind === 'area') {
        similar.hidden = true;
        const box = similar.querySelector('input');
        if (box instanceof HTMLInputElement) box.checked = false;
      } else similar.hidden = (this.options?.similarCount ?? 0) < 1;
    }
  }

  private onKey(event: KeyboardEvent) {
    event.stopPropagation();
    // Alt+1/2/3 pick the kind (event.code: Alt+digit types other characters on a Mac)
    const kinds =
      this.options?.editing && this.options.kind === 'area'
        ? KIND_ORDER
        : KIND_ORDER.filter((k) => k !== 'area');
    const digit = /^Digit([1-3])$/.exec(event.code);
    if (event.altKey && digit) {
      const idx = Number(digit[1]) - 1;
      if (kinds[idx]) {
        event.preventDefault();
        this.setKind(kinds[idx]);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      this.submit();
    } else if (event.key === 'Escape') this.options!.onCancel();
  }

  /** Hand the typed values to the save callback. An element needs a name. */
  private submit() {
    const name = this.input().value.trim();
    if (!name) {
      this.input().focus();
      return;
    }
    const similar = this.$<HTMLInputElement>('label.similar input');
    this.options!.onSave({
      name,
      kind: this.kind,
      similar: !this.$('label.similar').hidden && similar.checked,
      variant: this.kind === 'component' ? this.variantInput().value.trim() : '',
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
