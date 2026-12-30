/** The marks of a page as plain JSON: what the IA keeps and exports for each version. */
import { ComponentTreeNode, componentTree } from './doc';
import type { ExportItem } from './messages';
import { ElementKind, PageDoc, Rect } from './types';

export interface NodeJson {
  id: string;
  kind: ElementKind;
  name: string;
  variant?: string;
  tag: string;
  selector?: string;
  text?: string;
  /** position and size on the page in CSS pixels; null when the element was not found */
  rect: Rect | null;
  /** what sits inside: components and properties of a content area, properties of a component */
  children: NodeJson[];
}

/** The marks of a page as a tree (what the IA keeps for each version). */
export function buildMarksJson(doc: PageDoc, items: ExportItem[]): NodeJson[] {
  const rects = new Map(items.map((i) => [i.id, i.rect]));

  const nodeJson = (node: ComponentTreeNode): NodeJson => {
    const c = node.component;
    return {
      id: c.id,
      kind: c.kind,
      name: c.name,
      variant: c.variant,
      tag: c.tag,
      selector: c.selectors.find((s) => s.type === 'css')?.value,
      text: c.text,
      rect: rects.get(c.id) ?? null,
      children: node.children.map(nodeJson),
    };
  };

  return componentTree(doc).map(nodeJson);
}
