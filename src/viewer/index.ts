/**
 * Entry point of the stand-alone sitemap viewer embedded in the exported sitemap.html.
 * It reads the data from <script id="sitemap-data"> and draws the interactive mindmap.
 */
import graphCss from './graph.css';
import { redraw } from './graph';
import { exportSvg } from './svg-export';
import { collapsed, LayoutKind, map, options, ui, ViewKind } from './state';
import template from './viewer.html';
import viewerCss from './viewer.css';
import { centerOnNode, fitToView, setupZoom } from './zoom';
import { esc } from './util';

function mount() {
  const style = document.createElement('style');
  style.textContent = viewerCss + graphCss;
  document.head.appendChild(style);
  document.title = `Sitemap - ${map.origin}`;

  document.getElementById('app')!.innerHTML = template.replace('{{ORIGIN}}', esc(map.origin));
  setupZoom();
}

function bindToolbar() {
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

  byId<HTMLSelectElement>('view').onchange = (event) => {
    options.view = (event.target as HTMLSelectElement).value as ViewKind;
    redraw();
    if (options.view === 'mindmap') fitToView();
  };

  byId<HTMLSelectElement>('layout').onchange = (event) => {
    options.layout = (event.target as HTMLSelectElement).value as LayoutKind;
    redraw();
    fitToView();
  };

  const checkboxes = {
    'opt-components': 'showComponents',
    'opt-overlays': 'showOverlays',
  } as const;
  for (const [id, key] of Object.entries(checkboxes)) {
    byId<HTMLInputElement>(id).onchange = (event) => {
      options[key] = (event.target as HTMLInputElement).checked;
      redraw();
      fitToView();
    };
  }

  byId<HTMLInputElement>('search').oninput = (event) => {
    ui.query = (event.target as HTMLInputElement).value;
    redraw();
  };

  byId('btn-fit').onclick = fitToView;
  byId('btn-svg').onclick = exportSvg;
  byId('btn-expand').onclick = () => {
    collapsed.clear();
    redraw();
    fitToView();
  };
  window.addEventListener('resize', fitToView);
}

function bindGraphClicks() {
  document.getElementById('graph')!.addEventListener('click', (event) => {
    const target = event.target as Element;

    const toggle = target.closest<SVGElement>('[data-toggle]');
    if (toggle) {
      const id = toggle.dataset.toggle!;
      if (collapsed.has(id)) collapsed.delete(id);
      else collapsed.add(id);
      redraw();
      return;
    }

    ui.selected = target.closest<SVGElement>('[data-id]')?.dataset.id ?? null;
    redraw();
  });

  document.getElementById('catalog')!.addEventListener('click', (event) => {
    ui.selected = (event.target as Element).closest<HTMLElement>('[data-id]')?.dataset.id ?? null;
    redraw();
  });

  // links inside the detail panel jump to another node
  document.getElementById('detail')!.addEventListener('click', (event) => {
    const link = (event.target as Element).closest<HTMLElement>('[data-goto]');
    if (!link) return;

    event.preventDefault();
    ui.selected = link.dataset.goto!;
    collapsed.clear(); // make sure the target is not hidden inside a collapsed branch
    redraw();
    if (options.view === 'mindmap') centerOnNode(ui.selected);
  });
}

mount();
bindToolbar();
bindGraphClicks();
redraw();
fitToView();
