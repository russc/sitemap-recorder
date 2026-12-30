/** What gets exported as JSON: the marked elements of the page as a tree. */
import { ComponentTreeNode, componentTree } from './doc';
import type { ExportItem } from './messages';
import { ElementKind, PageDoc, Rect } from './types';

export interface ExportMeta {
  exportedAt: string;
  /** file name of the annotated picture */
  screenshot: string;
  width: number;
  height: number;
  /** the picture was scaled down by this factor (1 = not scaled) */
  scale: number;
}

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

export function buildExportJson(doc: PageDoc, items: ExportItem[], meta: ExportMeta) {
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

  return {
    page: {
      url: doc.url,
      title: doc.title,
      exportedAt: meta.exportedAt,
      width: meta.width,
      height: meta.height,
      scale: meta.scale,
    },
    screenshot: meta.screenshot,
    elements: componentTree(doc).map(nodeJson),
  };
}
