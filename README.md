# Page Annotator

A Chrome extension for annotating one web page at a time. You mark elements as one of three kinds, each with its own colour and icon:

| Kind             | Colour | Icon  | What it is                                                    |
| ---------------- | ------ | ----- | ------------------------------------------------------------- |
| **Content area** | blue   | frame | a region that holds other things (header, sidebar, main area) |
| **Component**    | green  | cube  | a reusable piece (a card, a form)                             |
| **Property**     | purple | tag   | a detail of something (a card's image, title, price)          |

Then you export:

- a **full-page screenshot** (scrolled and stitched) with the marks drawn on it, and
- a **JSON file** with the same marks as a tree, including their positions on the page.

There is no site map, no link structure and no design-system mapping. It works on regular sites and on Angular / Ionic apps (shadow DOM).

## Install

```sh
npm install
npm run build        # writes the extension to dist/
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `dist/` folder.
3. Open any `http(s)` page and click the extension icon (it opens the side panel).

## Use

1. **Select.** Press **Select** in the panel (or `Alt+Shift+H`). Nothing is outlined up front: move the pointer over the page and the element under it is highlighted. `↑` / `↓` pick a larger or smaller element than the one under the pointer (for example the whole card instead of its title).
2. **Say what it is.** Click the element. A box asks for three things: pick **Content area**, **Component** or **Property** (or press `Alt+1` / `Alt+2` / `Alt+3`), type a name and press `Enter`. A component can also get a **Variant** (for example "Horizontal"). Click a marked element again to rename it, change its kind or delete it.
   - Marks nest by position: whatever you mark inside a content area or component becomes its child, and marking a larger element adopts the marks inside it. A property holds nothing. The panel's "Inside" setting fixes the nesting by hand, and the three buttons on each row change the kind.
   - "Also use this name for N similar elements" marks every look-alike on the page the same way in one go.
   - Hold `Shift` while clicking to use the page normally.
3. **Suggestions.** After you marked a few elements, look-alikes are found and outlined with dashed amber boxes, a `Name?` label and the icon of the kind they would get. `Tab` / `Shift+Tab` walk through them, `Enter` accepts, `Backspace` rejects, or accept and reject them in the panel. Nothing is saved until you accept it.
4. **Export.** Press **Export picture + JSON** (or `Alt+Shift+S`). The page is scrolled from top to bottom and stitched together, the marks are drawn on it, and two files are downloaded:
   - `<host-and-path>-<date>-<time>.png`
   - `<host-and-path>-<date>-<time>.json`

Marks belong to the page's address (origin, path, and any query parameters that are not tracking parameters; a fragment only counts for `#/` routes). Opening the same page again shows the same marks. **Clear this page** removes them.

### Shortcuts

| Shortcut      | Action                                                 |
| ------------- | ------------------------------------------------------ |
| `Alt+Shift+H` | start / stop selecting                                 |
| `Alt+Shift+S` | export the picture and the JSON                        |
| `↑` / `↓`     | pick a larger / smaller element                        |
| `Alt+1/2/3`   | in the naming box: content area / component / property |
| `Tab`         | next suggestion (while selecting)                      |
| `Enter`       | accept the highlighted suggestion                      |
| `Backspace`   | reject the highlighted suggestion                      |
| `Shift+click` | click through to the page while selecting              |

## The exported picture

- The whole page, top to bottom. It is measured and captured from the top, so sticky and fixed elements (headers, navs) are in the picture at their own place and the boxes line up with them. They appear once, in the first screen, and are hidden for the rest so they do not repeat.
- Every mark gets a box in its colour (content areas dashed) and a tag on the top-left edge with its icon and name (`Content Area - Name` for content areas). Tags that would overlap are nudged sideways.
- The picture is scaled down if the page is very tall (the longest side stays under 16,000 px; pages above 20,000 CSS px are cut off).

## The JSON

```json
{
  "page": {
    "url": "…",
    "title": "…",
    "exportedAt": "…",
    "width": 1100,
    "height": 3200,
    "scale": 1
  },
  "screenshot": "example.com-cards-2026-12-30-1635.png",
  "elements": [
    {
      "id": "c…",
      "kind": "area",
      "name": "Main",
      "tag": "main",
      "selector": "…",
      "rect": { "x": 0, "y": 0, "w": 1100, "h": 900 },
      "children": [
        {
          "kind": "component",
          "name": "Card",
          "variant": "Horizontal",
          "rect": {},
          "children": [{ "kind": "property", "name": "Title", "rect": {}, "children": [] }]
        }
      ]
    }
  ]
}
```

`elements` is one tree: content areas hold components and properties, components hold properties, and marks outside anything are at the top level. `rect` values are in page pixels (CSS pixels from the top-left of the whole page; multiply by `scale` for picture pixels). `rect` is `null` for something that was not found on the page when exporting.

## How suggestions work

Every named element is remembered as a _signature_: its tag, role, Angular host marker, normalized classes (framework noise removed), attribute names that describe variants, the shape of its children (`div[img,h3,p]|button[]`) and a coarse size class. Text, ids and positions are ignored, so "Product Card" with different data still matches.

- Look-alikes are searched among components, landmarks, repeated structures and controls, and are not outlined until suggested. One that is similar enough to a named element is suggested with that name, kind and variant, such as `Card (Horizontal)?`. The minimum confidence is a setting.
- Rejecting a suggestion remembers it: the same name is not suggested again once rejections outweigh acceptances.
- What is learned is kept per site, on your computer. **Forget learned names** in the settings clears it for the site.

## Angular, Ionic and web components

The extension looks inside shadow DOM. A small script in the page's own world (`main-world-hooks.ts`) notes which elements get a `click` listener and when custom elements are defined or shadow roots attached, so lazily loaded components are outlined as soon as they appear. Pages that were open when the extension was installed or reloaded need a page reload for that script to run.

A component is found again by its stored selectors (a CSS path that pierces shadow roots, plus `data-testid`, `id` and text selectors). If it cannot be found, it is shown as _not found on page_ and exported with `rect: null`. It is not deleted.

## Limits

- Exporting works on the active tab of the focused window. The panel has to stay on that tab, and the screen is captured about twice a second, so a long page takes a few seconds.
- Fixed elements inside closed shadow roots, and content that loads only while scrolling after the first pass, may look different in the picture.
- Cross-origin iframes are not inspected or captured separately.
- Closed shadow roots can only be seen after enabling **Force open shadow roots** in the settings (reload the page afterwards).
- `file://`, `chrome://` pages and the Chrome Web Store cannot be used.

## Development

```sh
npm run watch         # rebuild on change
npm run typecheck
npm test              # vitest: marks and kinds, export JSON, page keys, signatures, learning
npm run format        # prettier
npm run fixture       # serves test-fixture/ at http://localhost:4173
```

`test-fixture/` is a small SPA with shadow-DOM `ion-button` / `ion-item`, a repeated Angular-style `app-card` (with `_nghost-*`) on several pages, a footer, a `pushState` router, a help modal, a cookie banner and a login page. Use it to try the extension.

### Code layout

```
src/shared/        data model and pure logic: types, kinds (colours, icons), page-key, doc (marks), signature,
                   learning, export (JSON tree), db, messages
src/background/    service worker: state, messaging, export (capture, stitch, draw, download),
                   learned store, content/panel handlers
src/content/       page side: candidates, features, overlay (+ css), popover (+ html), select-mode
                   (also moves the page for export), dom helpers, main-world-hooks
src/sidepanel/     panel: store, views/* (page, settings), actions (+ sidepanel.html / .css)
scripts/           esbuild build and icon generator
tests/             vitest
```

HTML and CSS live in their own files (`*.html`, `*.css`) and are imported as text by the build. The build is not minified by default, so `dist/` is readable and has source maps; use `node scripts/build.mjs --minify` for a smaller bundle.
