import { describe, expect, it } from 'vitest';
import {
  addComponent,
  componentTree,
  deleteComponent,
  emptyDoc,
  canGroupAllComponentSiblings,
  canGroupWithNextSibling,
  groupAllComponentSiblings,
  groupWithNextSibling,
  insertGrouping,
  renameComponent,
  normalizeDoc,
  setKind,
  setParent,
} from '../src/shared/doc';
import { pageKeyOf } from '../src/shared/page-key';
import { componentTitle, type ElementKind } from '../src/shared/types';
import { selectorsFor, signatureOf, url } from './helpers';

function setup() {
  const doc = emptyDoc(url('/'), 'Home');
  const add = (name: string, css: string, parentId?: string, kind?: ElementKind) => {
    const r = addComponent(doc, {
      name,
      tag: 'app-card',
      selectors: selectorsFor(css),
      signature: signatureOf(),
      parentId,
      kind,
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

describe('kinds', () => {
  it('groupings come from the panel; components and properties are marked on the page', () => {
    const { doc, add } = setup();
    const area = insertGrouping(doc, null, 'Main');
    if (!area.ok) throw new Error(area.error);
    const card = add('Card', 'app-card');
    const title = add('Title', 'h3', undefined, 'property');
    expect([area.component.kind, card.kind, title.kind]).toEqual(['area', 'component', 'property']);
    expect(componentTitle(area.component)).toBe('Grouping - Main');
    expect(componentTitle(card)).toBe('Card');
    expect(componentTitle(title)).toBe('Title');
  });

  it('shows the variant after the name: "Card - Alert", "Content Area - Main - Wide"', () => {
    const { add } = setup();
    expect(componentTitle(add('Card', 'app-card'))).toBe('Card');
    expect(componentTitle({ name: 'Card', kind: 'component', variant: 'Alert' })).toBe(
      'Card - Alert',
    );
    expect(componentTitle({ name: 'Main', kind: 'area', variant: 'Wide' })).toBe(
      'Grouping - Main - Wide',
    );
  });

  it('marks cannot become groupings; only component and property', () => {
    const { doc, add } = setup();
    const first = add('Main', 'main');
    expect(addComponent(doc, { name: 'Main', tag: 'main', kind: 'area', selectors: selectorsFor('main'), signature: signatureOf() }).ok).toBe(false);
    expect(setKind(doc, first.id, 'area')).toBeUndefined();
    expect(setKind(doc, first.id, 'property')?.kind).toBe('property');
    expect(setKind(doc, first.id, 'nope' as ElementKind)).toBeUndefined();
  });

  it('group with next sibling only when both are components', () => {
    const { doc, add } = setup();
    const a = add('A', 'a', undefined, 'component');
    const b = add('B', 'b', undefined, 'component');
    const prop = add('P', 'p', undefined, 'property');
    expect(canGroupWithNextSibling(doc, a.id)).toBe(true);
    expect(canGroupWithNextSibling(doc, b.id)).toBe(false);
    expect(canGroupWithNextSibling(doc, prop.id)).toBe(false);
    const r = groupWithNextSibling(doc, a.id);
    if (!r.ok) throw new Error(r.error);
    const roots = componentTree(doc);
    expect(roots).toHaveLength(2);
    expect(roots[0].component.kind).toBe('area');
    expect(roots[0].children.map((c) => c.component.name)).toEqual(['A', 'B']);
  });

  it('group all sibling components in one grouping', () => {
    const { doc, add } = setup();
    const a = add('A', 'a', undefined, 'component');
    const b = add('B', 'b', undefined, 'component');
    const c = add('C', 'c', undefined, 'component');
    a.rect = { x: 0, y: 0, w: 10, h: 10 };
    b.rect = { x: 0, y: 20, w: 10, h: 10 };
    c.rect = { x: 0, y: 40, w: 10, h: 10 };
    expect(canGroupAllComponentSiblings(doc, a.id)).toBe(true);
    expect(canGroupAllComponentSiblings(doc, b.id)).toBe(false);
    const r = groupAllComponentSiblings(doc, a.id);
    if (!r.ok) throw new Error(r.error);
    const roots = componentTree(doc);
    expect(roots).toHaveLength(1);
    expect(roots[0].component.kind).toBe('area');
    expect(roots[0].children.map((n) => n.component.name)).toEqual(['A', 'B', 'C']);
  });

  it('grouping names are unique and groupings stay top-level', () => {
    const { doc, add } = setup();
    const g1 = insertGrouping(doc, null, 'Main');
    if (!g1.ok) throw new Error(g1.error);
    expect(insertGrouping(doc, null, 'main').ok).toBe(false);
    const g2 = insertGrouping(doc, null, 'Aside');
    if (!g2.ok) throw new Error(g2.error);
    const holder = add('Row', 'row', undefined, 'component');
    expect(setParent(doc, g1.component.id, holder.id).ok).toBe(false);
    expect(setParent(doc, g2.component.id, g1.component.id).ok).toBe(false);
  });

  it('areas hold components and properties; properties hold nothing', () => {
    const { doc, add } = setup();
    const area = insertGrouping(doc, null, 'Main');
    if (!area.ok) throw new Error(area.error);
    const card = add('Card', 'main > app-card', area.component.id);
    const title = add('Title', 'main > app-card > h3', card.id, 'property');
    const tree = componentTree(doc);
    expect(tree[0].children[0].component.id).toBe(card.id);
    expect(tree[0].children[0].children[0].component.id).toBe(title.id);
    expect(setParent(doc, card.id, title.id).ok).toBe(false);
  });

  it('turning something with children into a property moves the children up', () => {
    const { doc, add } = setup();
    const area = insertGrouping(doc, null, 'Main');
    if (!area.ok) throw new Error(area.error);
    const card = add('Card', 'app-card', area.component.id);
    const title = add('Title', 'h3', card.id);
    setKind(doc, card.id, 'property');
    expect(doc.components[title.id].parentId).toBe(area.component.id);
  });

  it('marks saved by earlier versions get a kind', () => {
    const { doc, add } = setup();
    const a = add('Old area', 'main');
    const b = add('Old card', 'app-card');
    const old = doc.components as unknown as Record<string, Record<string, unknown>>;
    delete old[a.id].kind;
    old[a.id].contentArea = true;
    delete old[b.id].kind;
    old[b.id].properties = [{ id: 'x' }];
    normalizeDoc(doc);
    expect([doc.components[a.id].kind, doc.components[b.id].kind]).toEqual(['area', 'component']);
    expect(old[b.id].properties).toBeUndefined();
  });
});
