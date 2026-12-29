import { strToU8, zipSync } from 'fflate';
import viewerBundle from '../../build/viewer.bundle.txt';
import exportTemplate from './export-page.html';
import { getShotBlob } from '../shared/db';
import { buildExportJson, ShotFiles, ViewerData } from '../shared/export';
import { hash } from '../shared/hash';
import type { DesignSystemComponent, SiteMap } from '../shared/types';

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

/** Adds one screenshot to the zip and to the thumbnails; returns without doing anything when it is missing. */
async function addShot(
  id: string,
  shotId: string | undefined,
  fileName: string,
  thumbWidth: number,
  out: { files: Record<string, Uint8Array>; names: ShotFiles; thumbs: Record<string, string> },
) {
  if (!shotId) return;
  const blob = await getShotBlob(shotId);
  if (!blob) return;
  out.names[id] = fileName;
  out.files[fileName] = new Uint8Array(await blob.arrayBuffer());
  out.thumbs[id] = await thumbnail(blob, thumbWidth);
}

export async function buildExport(
  map: SiteMap,
  designSystem: DesignSystemComponent[] = [],
): Promise<BuiltExport> {
  const out = {
    files: {} as Record<string, Uint8Array>,
    names: {} as ShotFiles,
    thumbs: {} as Record<string, string>,
  };

  for (const page of Object.values(map.pages)) {
    const name = `screenshots/pages/${slug(page.name)}-${hash(page.id).slice(0, 5)}.jpg`;
    await addShot(page.id, page.shot, name, 640, out);
  }
  for (const component of Object.values(map.components)) {
    const page = map.pages[component.pageId];
    const folder = slug(page?.name ?? 'page');
    const name = `screenshots/components/${folder}/${slug(component.name)}-${hash(component.id).slice(0, 5)}.jpg`;
    await addShot(component.id, component.shot, name, 360, out);
  }

  const exportedAt = new Date().toISOString();
  const json = JSON.stringify(buildExportJson(map, designSystem, out.names), null, 2);
  const html = buildHtml({ map, designSystem, shots: out.thumbs, exportedAt });
  out.files['sitemap.json'] = strToU8(json);
  out.files['sitemap.html'] = strToU8(html);
  return { html, json, zip: zipSync(out.files, { level: 0 }) };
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
