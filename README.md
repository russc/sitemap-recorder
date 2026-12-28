# Sitemap Recorder

A Chrome extension that records the **structure** of a website while you click through it by hand.
It works on regular sites and on Angular / Ionic apps (shadow DOM, click-handler navigation, `pushState` routing).

It is not a click log. It builds one persistent map per site origin:

- **Nodes** are pages (one per normalized route) and overlays (modals, drawers, popovers on a page).
- **Elements** are every interactive thing found on a node (links, buttons, `ion-*` components, click-handler cards).
- **Edges** connect `node --element--> node`.

Visiting the same page or clicking the same element again adds nothing. Only missing nodes, elements and edges are added, so the map fills up as you explore and you can always see what is left.

## Install

```sh
npm install
npm run build        # writes the extension to dist/
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `dist/` folder.
3. Open any `http(s)` page and click the extension icon (it opens the side panel).

## Use

1. In the side panel press **Start recording** for the current site.
2. Click through the site. The panel's _Live feed_ shows `NEW page`, `NEW link`, `NEW overlay` and `Known ...` entries, so you can tell whether a click taught the map anything.
3. Watch the on-page **heatmap** (toggle with `Alt+Shift+H`):
   - green `✓`: covered (clicked and its result is known)
   - red `!`: not clicked yet
   - grey: no effect, external, or ignored
   - blue: blocked / needs auth
   - amber: resolving (click still being attributed)
4. Use the **Gaps** section to see pages that still have unseen elements and links that point to pages you never opened.
5. Export from **Export / import**: `sitemap.html` (standalone mindmap viewer), `sitemap.json` (for automation) or a `.zip` with both plus all screenshots.

### Shortcuts

| Shortcut                  | Action                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `Alt+Shift+H`             | toggle the heatmap                                                                      |
| `Alt+Shift+S`             | capture a screenshot of the current view now                                            |
| `Alt+click` on an element | open the heatmap menu: ignore, mark covered, tag as interrupt (consent / login / other) |

### Angular, Ionic and web components

The recorder looks inside shadow DOM and treats these as clickable, not just `<a>` and `<button>`:

- Angular: `routerLink` (and the dev-mode `ng-reflect-router-link`), AngularJS `ng-click`, and anything with a `(click)` handler.
- Ionic: `ion-button`, `ion-item[button|href|routerlink]`, `ion-card[button]`, tab / segment / fab / back / menu buttons, `ion-nav-link`, `ion-router-link`, `ion-chip`, and so on. Taps on the inner `<button>` inside these are attributed to the `ion-*` host.
- Any web component: a custom element with an `href`, a `tabindex >= 0`, or a shadow root with `delegatesFocus`, plus components that are `display: contents` (their box is taken from what they render).
- Click handlers that leave no trace in the markup. A small script in the page's own world (`main-world-hooks.ts`) notes which elements get a `click` / `pointerup` / `touchend` listener or an `onclick` property and marks them `data-sr-click` just before each scan. Handlers added to a shared parent (event delegation) cannot be attributed to a child this way; those fall back to the `cursor: pointer` heuristic.
- Late components: when `customElements.define()` runs (lazy-loaded Ionic / Stencil components) or a shadow root is attached, the page is re-scanned.

Pages that were already open when the extension was installed or reloaded need a page reload so the hooks script runs.

### Interrupts (GDPR banners, logins, ...)

Cookie banners and login walls are not part of the structure. They are detected by heuristics (consent text plus a dismiss button, a password field inside a dialog) or tagged by you with `Alt+click`. The map stores them separately together with the selector that dismisses them, so an automated crawler can handle them first.

### Normalizing URLs

_URL normalization rules_ in the panel control which URLs count as the same page (for example `/item/:id`, ignoring the query string, ignored parameters). **Apply to whole map** re-keys everything already recorded and merges duplicates.

### Importing

Import a previous `sitemap.json` in **Export / import**. Only what is missing is merged in.

## What the JSON contains

`sitemap.json` is meant for scripts. Besides `nodes`, `elements` and `edges` it contains, for every node, the shortest click path from the root (selector, label and href for each step), shadow-piercing selectors (joined with `>>>`), coverage per element, the interrupts with their dismiss selectors, and the links that were seen but never visited.

## Limits

- Screenshots are taken only for the active tab of the focused window.
- Cross-origin iframes are not recorded. Clicks that leave the origin are stored as `external`.
- Closed shadow roots can only be seen after enabling **Force open shadow roots** in the panel (this registers a script in the page's main world, so reload the page afterwards).
- `file://`, `chrome://` pages and the Chrome Web Store cannot be recorded.
- Back / forward and typed URLs never create edges. Only a click that leads to a new context does.

## Development

```sh
npm run watch         # rebuild on change
npm run typecheck
npm test              # vitest: idempotency, coverage, merging, import
npm run format        # prettier
npm run fixture       # serves test-fixture/ at http://localhost:4173
```

`test-fixture/` is a small SPA with shadow-DOM `ion-button` / `ion-item`, a `pushState` router, click-handler cards, a help modal, a cookie banner, a login page, a never-visited link and an external link. Use it to try the extension.

### Code layout

```
src/shared/        map data model: normalize, upsert, snapshot, coverage, rebuild, export, import, tree
src/background/    service worker: state, messaging, screenshots, pending clicks, content/panel handlers
src/content/       page side: scanner, dom helpers, heatmap (+ heatmap.css), click tracking,
                   main-world-hooks (click listeners, web component events)
src/sidepanel/     panel: store, views/*, actions, export (+ sidepanel.html / .css)
src/viewer/        standalone mindmap (viewer.html template, viewer.css, graph.css, d3 modules)
scripts/           esbuild build and icon generator
tests/             vitest
```

HTML and CSS live in their own files (`*.html`, `*.css`) and are imported as text by the build. The build is not minified by default, so `dist/` is readable and has source maps; use `node scripts/build.mjs --minify` for a smaller bundle.
