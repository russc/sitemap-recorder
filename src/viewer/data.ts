/** What the canvas shows, and where it gets it from. */
import { getIaRecord, getShot } from '../shared/db';
import { Ia, IaVersion, SLOTS, emptyIa, nodeList, shotKey } from '../shared/ia';

/** A version with its picture (a data URL in an exported file, a blob URL in the extension). */
export interface ViewerVersion extends IaVersion {
  image: string;
}

export interface ViewerNode {
  id: string;
  parentId?: string;
  title: string;
  createdAt: number;
  web?: ViewerVersion;
  mobile?: ViewerVersion;
}

export interface ViewerData {
  title: string;
  exportedAt?: string;
  nodes: ViewerNode[];
}

/** The nodes as an `Ia`, which is what the layout works on. */
export function asIa(data: ViewerData): Ia {
  const ia = emptyIa(data.title);
  for (const node of data.nodes) ia.nodes[node.id] = node;
  return ia;
}

/** Data embedded in an exported file, if this is one. */
export function embeddedData(): ViewerData | null {
  const el = document.getElementById('ia-data');
  return el?.textContent ? (JSON.parse(el.textContent) as ViewerData) : null;
}

let urls: string[] = [];

/** The IA kept by the extension, with its pictures as blob URLs. */
export async function storedData(): Promise<ViewerData> {
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
  const ia = (await getIaRecord()) ?? emptyIa();
  const nodes: ViewerNode[] = [];
  for (const node of nodeList(ia)) {
    const out: ViewerNode = {
      id: node.id,
      parentId: node.parentId,
      title: node.title,
      createdAt: node.createdAt,
    };
    for (const slot of SLOTS) {
      const version = node[slot];
      if (!version) continue;
      const blob = await getShot(shotKey(node.id, slot));
      const image = blob ? URL.createObjectURL(blob) : '';
      if (image) urls.push(image);
      out[slot] = { ...version, image };
    }
    nodes.push(out);
  }
  return { title: ia.title, nodes };
}
