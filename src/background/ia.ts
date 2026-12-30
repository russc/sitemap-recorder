/** The information architecture: loading and saving it, filing pages into it, exporting it. */
import {
  clearIaRecord,
  clearShots,
  deleteShot,
  getIaRecord,
  getShot,
  putIaRecord,
  putShot,
} from '../shared/db';
import {
  Ia,
  IaNode,
  SLOTS,
  SLOT_LABEL,
  addNode,
  clearVersion,
  deleteNode,
  emptyIa,
  nodeList,
  renameNode,
  setParent,
  setVersion,
  shotKey,
} from '../shared/ia';
import type { IaExportResult, PanelMsg, PanelReply } from '../shared/messages';
import { pageKeyOf } from '../shared/page-key';
import type { ViewerData } from '../viewer/data';
import viewerBundle from 'viewer:bundle';
import viewerCss from '../viewer/viewer.css';
import { capturePage } from './export';
import { broadcast } from './messaging';

let cache: Ia | null = null;

export async function getIa(): Promise<Ia> {
  cache ??= (await getIaRecord()) ?? emptyIa();
  return cache;
}

const saveIa = async (ia: Ia) => putIaRecord(ia);

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

// ---------------------------------------------------------------- filing pages

type AddMsg = Extract<PanelMsg, { type: 'panel:iaAdd' }>;

/** Captures the active page with its marks and files it in the chosen node and slot. */
export async function addPageToIa(tab: chrome.tabs.Tab, msg: AddMsg): Promise<PanelReply> {
  const ia = await getIa();
  const existing = msg.nodeId ? ia.nodes[msg.nodeId] : undefined;
  if (msg.nodeId && !existing) return { ok: false, error: 'That node no longer exists.' };
  if (!existing && !msg.newNode?.title.trim())
    return { ok: false, error: 'Give the node a title.' };
  if (!SLOTS.includes(msg.slot)) return { ok: false, error: 'Choose web or mobile.' };

  const pageKey = pageKeyOf(tab.url!);
  const current = existing?.[msg.slot];
  if (current && current.pageKey !== pageKey && !msg.replace) {
    return {
      ok: false,
      confirm: `"${existing!.title}" already has a ${SLOT_LABEL[msg.slot]} version (${hostOf(current.url)}). Replace it?`,
    };
  }

  const capture = await capturePage(tab);

  let node: IaNode;
  if (existing) node = existing;
  else {
    const added = addNode(ia, msg.newNode!);
    if (!added.ok) return { ok: false, error: added.error };
    node = added.node;
  }
  const result = setVersion(ia, node.id, msg.slot, {
    pageKey,
    url: tab.url!,
    title: tab.title ?? '',
    capturedAt: Date.now(),
    width: capture.width,
    height: capture.height,
    scale: capture.scale,
    marks: capture.marks,
  });
  if (!result.ok) return { ok: false, error: result.error };
  await putShot(shotKey(node.id, msg.slot), capture.png);
  await saveIa(ia);
  broadcast();
  return { ok: true, nodeId: node.id };
}

// ---------------------------------------------------------------- editing the tree

export async function changeNode(
  msg: Extract<PanelMsg, { type: 'panel:iaNode' }>,
): Promise<PanelReply> {
  const ia = await getIa();
  const { change } = msg;
  if (!ia.nodes[msg.id]) return { ok: false, error: 'Unknown node.' };

  if ('title' in change) {
    const result = renameNode(ia, msg.id, change.title);
    if (!result.ok) return { ok: false, error: result.error };
  } else if ('parentId' in change) {
    const result = setParent(ia, msg.id, change.parentId ?? undefined);
    if (!result.ok) return { ok: false, error: result.error };
  } else if ('clearSlot' in change) {
    if (clearVersion(ia, msg.id, change.clearSlot)) {
      await deleteShot(shotKey(msg.id, change.clearSlot));
    }
  } else {
    const removed = deleteNode(ia, msg.id);
    if (removed) for (const slot of SLOTS) await deleteShot(shotKey(removed.id, slot));
  }
  await saveIa(ia);
  broadcast();
  return { ok: true };
}

export async function setIaTitle(title: string): Promise<PanelReply> {
  const ia = await getIa();
  ia.title = title.trim() || emptyIa().title;
  ia.updatedAt = Date.now();
  await saveIa(ia);
  broadcast();
  return { ok: true };
}

export async function clearIa(): Promise<PanelReply> {
  cache = emptyIa();
  await clearIaRecord();
  await clearShots();
  broadcast();
  return { ok: true };
}

// ---------------------------------------------------------------- export

const slug = (s: string) =>
  s
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)
    .toLowerCase() || 'ia';

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

const textUrl = (type: string, text: string) =>
  `data:${type};charset=utf-8,${encodeURIComponent(text)}`;

/** `<` is escaped so that data cannot end the script element it sits in. */
const safeJson = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c');

/** The canvas as one HTML file: the viewer, its styles and the data, nothing to load. */
export function buildCanvasHtml(data: ViewerData): string {
  const script = viewerBundle.replace(/<\/script/gi, '<\\/script');
  const title = data.title.replace(/[<&>"]/g, '');
  return (
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>${title}</title><style>${viewerCss}</style></head><body>` +
    `<div id="app"></div>` +
    `<script id="ia-data" type="application/json">${safeJson(data)}</script>` +
    `<script>${script}</script></body></html>`
  );
}

export async function exportIa(returnData = false): Promise<IaExportResult> {
  const ia = await getIa();
  const nodes = nodeList(ia);
  if (!nodes.some((n) => n.web || n.mobile)) {
    throw new Error('Add at least one page to the IA first.');
  }

  const now = new Date();
  const stamp = now.toISOString().slice(0, 16).replace('T', '-').replace(':', '');
  const folder = `${slug(ia.title)}-${stamp}`;

  const images: Record<string, string> = {};
  const viewerNodes: ViewerData['nodes'] = [];
  const jsonNodes: unknown[] = [];
  const pngs: { name: string; url: string }[] = [];

  for (const node of nodes) {
    const viewer: ViewerData['nodes'][number] = {
      id: node.id,
      parentId: node.parentId,
      title: node.title,
      createdAt: node.createdAt,
    };
    const json: Record<string, unknown> = {
      id: node.id,
      parentId: node.parentId,
      title: node.title,
    };
    for (const slot of SLOTS) {
      const version = node[slot];
      if (!version) continue;
      const blob = await getShot(shotKey(node.id, slot));
      const file = `images/${node.id}-${slot}.png`;
      const url = blob ? await blobToDataUrl(blob) : '';
      if (blob) {
        images[file] = url;
        pngs.push({ name: `${folder}/${file}`, url });
      }
      viewer[slot] = { ...version, image: url };
      const { pageKey: _pageKey, ...rest } = version;
      json[slot] = { ...rest, image: blob ? file : undefined };
    }
    viewerNodes.push(viewer);
    jsonNodes.push(json);
  }

  const exportedAt = now.toISOString();
  const html = buildCanvasHtml({ title: ia.title, exportedAt, nodes: viewerNodes });
  const json = JSON.stringify({ title: ia.title, exportedAt, nodes: jsonNodes }, null, 2);

  const files = [`${folder}/index.html`, `${folder}/ia.json`, ...pngs.map((p) => p.name)];
  if (!returnData) {
    const download = (filename: string, url: string) =>
      chrome.downloads.download({ url, filename, conflictAction: 'uniquify' });
    await download(files[0], textUrl('text/html', html));
    await download(files[1], textUrl('application/json', json));
    for (const png of pngs) await download(png.name, png.url);
  }

  return {
    folder,
    files,
    nodes: nodes.length,
    data: returnData ? { html, json, images } : undefined,
  };
}

export const openCanvas = () => chrome.tabs.create({ url: chrome.runtime.getURL('ia.html') });
