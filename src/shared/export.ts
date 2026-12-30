/** What gets exported: the numbering of parts (shared by the picture and the JSON) and the JSON tree. */
import { ComponentTreeNode, componentTree } from './doc';
import type { ExportItem } from './messages';
import { ComponentInstance, ComponentProperty, PageDoc, Rect } from './types';

/** One labelled part with its number in the picture. */
export interface LegendPart {
  n: number;
  component: ComponentInstance;
  property: ComponentProperty;
}

/** Parts numbered 1, 2, 3... in reading order of the tree (a component's parts, then its children). */
export function numberParts(doc: PageDoc): LegendPart[] {
  const out: LegendPart[] = [];
  const visit = (node: ComponentTreeNode) => {
    for (const property of node.component.properties ?? []) {
      out.push({ n: out.length + 1, component: node.component, property });
    }
    node.children.forEach(visit);
  };
  componentTree(doc).forEach(visit);
  return out;
}

export interface ExportMeta {
  exportedAt: string;
  /** file name of the annotated picture */
  screenshot: string;
  width: number;
  height: number;
  /** the picture was scaled down by this factor (1 = not scaled) */
  scale: number;
}

export interface PartJson {
  n: number;
  name: string;
  type: string;
  tag: string;
  text?: string;
  rect: Rect | null;
}

export interface NodeJson {
  id: string;
  kind: 'area' | 'component';
  name: string;
  variant?: string;
  tag: string;
  selector?: string;
  text?: string;
  /** position and size on the page in CSS pixels; null when the element was not found */
  rect: Rect | null;
  parts?: PartJson[];
  children: NodeJson[];
}

export function buildExportJson(doc: PageDoc, items: ExportItem[], meta: ExportMeta) {
  const rects = new Map(items.map((i) => [i.id, i.rect]));
  const numbers = new Map(numberParts(doc).map((p) => [`${p.component.id}|${p.property.id}`, p.n]));

  const nodeJson = (node: ComponentTreeNode): NodeJson => {
    const c = node.component;
    const parts = (c.properties ?? []).map((p) => ({
      n: numbers.get(`${c.id}|${p.id}`)!,
      name: p.name,
      type: p.type,
      tag: p.tag,
      text: p.text,
      rect: rects.get(`${c.id}|${p.id}`) ?? null,
    }));
    return {
      id: c.id,
      kind: c.contentArea ? 'area' : 'component',
      name: c.name,
      variant: c.variant,
      tag: c.tag,
      selector: c.selectors.find((s) => s.type === 'css')?.value,
      text: c.text,
      rect: rects.get(c.id) ?? null,
      parts: parts.length ? parts : undefined,
      children: node.children.map(nodeJson),
    };
  };

  const roots = componentTree(doc).map(nodeJson);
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
    areas: roots.filter((n) => n.kind === 'area'),
    components: roots.filter((n) => n.kind === 'component'),
  };
}
