import { strToU8, zipSync } from 'fflate';
import viewerBundle from '../../build/viewer.bundle.txt';
import exportTemplate from './export-page.html';
import { getShotBlob } from '../shared/db';
import { buildExportJson, ViewerData } from '../shared/export';
import { hash } from '../shared/hash';
import { nodeLabel } from '../shared/sitemap';
import type { SiteMap } from '../shared/types';

function slug(s: string): string {
  return (
    s
      .replace(/^https?:\/\//, '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'root'
  ).toLowerCase();
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

async function thumbnail(blob: Blob, maxW = 640): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, maxW / bmp.width);
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return blobToDataUrl(await c.convertToBlob({ type: 'image/jpeg', quality: 0.65 }));
}

/** Fills src/sidepanel/export-page.html with the data and the viewer bundle. */
export function buildHtml(data: ViewerData): string {
  // keep "</script>" and "<!--" sequences in the payloads from ending the inline script tags early
  const dataJson = JSON.stringify(data).replace(/</g, '\\u003c');
  const viewerJs = viewerBundle.replace(/<\/script/gi, '<\\/script');
  const title = data.map.origin.replace(/[<>&"]/g, '');

  // function replacers: the payloads may contain "$&" and similar sequences
  return exportTemplate
    .replace('{{TITLE}}', () => title)
    .replace('{{DATA}}', () => dataJson)
    .replace('{{VIEWER}}', () => viewerJs);
}

export interface BuiltExport {
  html: string;
  json: string;
  /** zip of everything: sitemap.html, sitemap.json and screenshots/ */
  zip: Uint8Array;
}

export async function buildExport(map: SiteMap): Promise<BuiltExport> {
  const files: Record<string, Uint8Array> = {};
  const nodeFiles: Record<string, string> = {};
  const clickFiles: Record<string, string> = {};
  const thumbs: Record<string, string> = {};

  for (const n of Object.values(map.nodes)) {
    if (!n.shot) continue;
    const blob = await getShotBlob(n.shot);
    if (!blob) continue;
    const name = `screenshots/${slug(n.kind === 'overlay' ? `${n.route}-${nodeLabel(n)}` : n.route)}-${hash(n.id).slice(0, 5)}.jpg`;
    nodeFiles[n.id] = name;
    files[name] = new Uint8Array(await blob.arrayBuffer());
    thumbs[n.id] = await thumbnail(blob);
  }
  for (const el of Object.values(map.elements)) {
    if (!el.clickShot) continue;
    const blob = await getShotBlob(el.clickShot);
    if (!blob) continue;
    const name = `screenshots/clicks/${slug(el.label || el.tag)}-${hash(el.id).slice(0, 6)}.jpg`;
    clickFiles[el.id] = name;
    files[name] = new Uint8Array(await blob.arrayBuffer());
  }

  const exportedAt = new Date().toISOString();
  const json = JSON.stringify(buildExportJson(map, nodeFiles, clickFiles), null, 2);
  const html = buildHtml({ map, shots: thumbs, exportedAt });
  files['sitemap.json'] = strToU8(json);
  files['sitemap.html'] = strToU8(html);
  return { html, json, zip: zipSync(files, { level: 0 }) };
}

export function download(data: BlobPart | Uint8Array, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function exportBaseName(map: SiteMap): string {
  const host = (() => {
    try {
      return new URL(map.origin).host;
    } catch {
      return 'site';
    }
  })();
  return `sitemap-${slug(host)}-${new Date().toISOString().slice(0, 10)}`;
}
