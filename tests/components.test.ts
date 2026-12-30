import { describe, expect, it } from 'vitest';
import {
  addComponent,
  componentTree,
  deleteComponent,
  emptyDoc,
  renameComponent,
  setContentArea,
  setParent,
} from '../src/shared/doc';
import { pageKeyOf } from '../src/shared/page-key';
import { componentTitle } from '../src/shared/types';
import { selectorsFor, signatureOf, url } from './helpers';

function setup() {
  const doc = emptyDoc(url('/'), 'Home');
  const add = (name: string, css: string, parentId?: string, contentArea?: boolean) => {
    const r = addComponent(doc, {
      name,
      tag: 'app-card',
      selectors: selectorsFor(css),
      signature: signatureOf(),
      parentId,
      contentArea,
    });
    if (!r.ok) throw new Error(r.error);
    return r.component;
  };
  return { doc, add };
}

describe('page key', () => {
  it('drops tracking parameters and plain fragments, keeps hash routes', () => {
    expect(pageKeyOf('https://example.com/a//b?utm_source=x&b=2&a=1#top')).toBe(
      'https://example.com/a/b?a=1&b=2',
    );
    expect(pageKeyOf('https://example.com/app#/users/3')).toBe('https://example.com/app#/users/3');
    expect(pageKeyOf(url('/a'))).not.toBe(pageKeyOf(url('/b')));
  });
});

describe('components', () => {
  it('picking the same element twice updates instead of duplicating', () => {
    const { doc, add } = setup();
    const first = add('Card', 'main > app-card');
    const second = add('Product Card', 'main > app-card');
    expect(second.id).toBe(first.id);
    expect(Object.keys(doc.components)).toHaveLength(1);
    expect(doc.components[first.id].name).toBe('Product Card');
  });

  it('needs a name and a selector', () => {
    const { doc } = setup();
    const input = { tag: 'x', selectors: selectorsFor('x'), signature: signatureOf() };
    expect(addComponent(doc, { ...input, name: ' ' }).ok).toBe(false);
    expect(addComponent(doc, { ...input, name: 'A', selectors: [] }).ok).toBe(false);
  });

  it('nests components, refuses cycles, promotes children on delete', () => {
    const { doc, add } = setup();
    const list = add('List', 'ul');
    const row = add('Row', 'ul > li', list.id);
    const cell = add('Cell', 'ul > li > b', row.id);

    expect(setParent(doc, list.id, cell.id).ok).toBe(false);

    const tree = componentTree(doc);
    expect(tree).toHaveLength(1);
    expect(tree[0].children[0].children[0].component.id).toBe(cell.id);

    deleteComponent(doc, row.id);
    expect(doc.components[cell.id].parentId).toBe(list.id);
  });

  it('renames a component and reports the old name', () => {
    const { doc, add } = setup();
    const a = add('Card', 'a');
    expect(renameComponent(doc, a.id, 'Hero Card')).toMatchObject({
      ok: true,
      previousName: 'Card',
    });
    expect(renameComponent(doc, a.id, ' ').ok).toBe(false);
  });
});

describe('content areas', () => {
  it('are components marked as content areas, shown with a prefix', () => {
    const { doc, add } = setup();
    const area = add('Main', 'main', undefined, true);
    expect(area.contentArea).toBe(true);
    expect(componentTitle(area)).toBe('Content Area - Main');
    expect(componentTitle(add('Card', 'app-card'))).toBe('Card');
    expect(doc.components[area.id].contentArea).toBe(true);
  });

  it('hold components and can go back to being plain components', () => {
    const { doc, add } = setup();
    const area = add('Main', 'main', undefined, true);
    const card = add('Card', 'main > app-card', area.id);
    expect(componentTree(doc)[0].children[0].component.id).toBe(card.id);
    setContentArea(doc, area.id, false);
    expect(doc.components[area.id].contentArea).toBeUndefined();
  });
});
