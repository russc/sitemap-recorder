# Page Annotator

A Chrome extension for annotating one web page at a time. You mark **content areas**, **components** and the **parts** inside a component, then export:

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

1. **Select.** Press **Select** in the panel (or `Alt+Shift+H`). Outlines appear on everything that could be a component. Click one, type a name and press `Enter`.
   - **Component or content area.** Tick **Content area** in the naming box for a region that holds other components (a header, a sidebar, the main area). It is shown as `Content Area - Name`, can contain components, and has no parts. Untick it to make it a plain component again (its parts are dropped when it becomes a content area).
   - **Variant** (optional free text, for example "Horizontal") tells apart versions of the same component.
   - Components inside other components become children automatically. The panel's "contained in" setting fixes the nesting by hand.
   - To mark a bigger or less obvious element, turn on **Inspect any element** in the settings and click it. Hold `Shift` while clicking to use the page normally.
2. **Label parts.** `Enter` on a component saves it and switches to parts mode (**Label parts** / **Edit parts** in the panel does the same later). Click any element inside the component, type a name (for example `Image`, `Title`, `Action`), check the type (image, icon, text, button, link, input, other) and press `Enter` or **Save**. Click a labelled part again to rename or delete it. `Esc` closes the box; `Enter` or `Esc` with nothing open leaves parts mode. Afterwards "Apply N labels to M similar components?" copies them to look-alikes.
3. **Suggestions.** After you named a few elements, look-alikes are outlined with dashed amber boxes and a `Name?` label. `Tab` / `Shift+Tab` walk through them, `Enter` accepts, `Backspace` rejects, or accept and reject them in the panel. Nothing is saved until you accept it.
4. **Export.** Press **Export picture + JSON** (or `Alt+Shift+S`). The page is scrolled from top to bottom and stitched together, the marks are drawn on it, and two files are downloaded:
   - `<host-and-path>-<date>-<time>.png`
   - `<host-and-path>-<date>-<time>.json`

Marks belong to the page's address (origin, path, and any query parameters that are not tracking parameters; a fragment only counts for `#/` routes). Opening the same page again shows the same marks. **Clear this page** removes them.

### Shortcuts

| Shortcut      | Action                                    |
| ------------- | ----------------------------------------- |
| `Alt+Shift+H` | start / stop selecting                    |
| `Alt+Shift+S` | export the picture and the JSON           |
| `Tab`         | next suggestion (while selecting)         |
| `Enter`       | accept the highlighted suggestion         |
| `Backspace`   | reject the highlighted suggestion         |
| `Shift+click` | click through to the page while selecting |

## The exported picture

- The whole page, top to bottom. Fixed and sticky elements (headers, cookie banners) appear once, in the first screen, and are hidden for the rest so they do not repeat.
- **Content areas** have a blue dashed box and a `Content Area - Name` tag, **components** a green box and a name tag.
- **Parts** are purple boxes with a number. A legend to the right of the page lists the numbers with the part names and types, grouped by component, so the numbers never cover page text.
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
  "areas": [
    {
      "id": "c…",
      "kind": "area",
      "name": "Product list",
      "tag": "app-card",
      "selector": "…",
      "rect": { "x": 0, "y": 0, "w": 0, "h": 0 },
      "children": [
        {
          "kind": "component",
          "name": "Card",
          "variant": "Horizontal",
          "parts": [{ "n": 1, "name": "Image", "type": "image", "tag": "img", "rect": {} }],
          "children": []
        }
      ]
    }
  ],
  "components": [/* components that are not inside a content area, same shape */]
}
```

`rect` values are in page pixels (CSS pixels from the top-left of the whole page; multiply by `scale` for picture pixels). `rect` is `null` for something that was not found on the page when exporting. `n` matches the number in the picture.

## What counts as a candidate

Outlines are drawn for these kinds of elements (each can be switched off in _Select mode settings_):

- **Components**: custom elements, Angular component hosts (`_nghost-*`), `ion-*` tags.
- **Landmarks and widgets**: `header`, `nav`, `main`, `footer`, `aside`, `form`, `table`, `dialog`, and elements with a widget or landmark ARIA role.
- **Repeated structures**: siblings that share one structure (cards, list rows).
- **Controls**: buttons, inputs, links and anything with a click listener.

Shadow DOM is searched too. Elements that are too small or as large as the page are skipped.

## How suggestions work

Every named element is remembered as a _signature_: its tag, role, Angular host marker, normalized classes (framework noise removed), attribute names that describe variants, the shape of its children (`div[img,h3,p]|button[]`) and a coarse size class. Text, ids and positions are ignored, so "Product Card" with different data still matches.

- A candidate that is similar enough to a named element is suggested with that name and variant, such as `Card (Horizontal)?`. The minimum confidence is a setting.
- Rejecting a suggestion remembers it: the same name is not suggested again once rejections outweigh acceptances.
- What is learned is kept per site, on your computer. **Forget learned names** in the settings clears it for the site.

## Angular, Ionic and web components

The extension looks inside shadow DOM. A small script in the page's own world (`main-world-hooks.ts`) notes which elements get a `click` listener and when custom elements are defined or shadow roots attached, so lazily loaded components are outlined as soon as they appear. Pages that were open when the extension was installed or reloaded need a page reload for that script to run.

A component is found again by its stored selectors (a CSS path that pierces shadow roots, plus `data-testid`, `id` and text selectors). If it cannot be found, it is shown as _not found on page_ and exported with `rect: null`. It is not deleted. Parts are stored as a child-index path from the component, so they carry over to elements with the same markup.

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
npm test              # vitest: marks, parts, export JSON, page keys, signatures, learning
npm run format        # prettier
npm run fixture       # serves test-fixture/ at http://localhost:4173
```

`test-fixture/` is a small SPA with shadow-DOM `ion-button` / `ion-item`, a repeated Angular-style `app-card` (with `_nghost-*`) on several pages, a footer, a `pushState` router, a help modal, a cookie banner and a login page. Use it to try the extension.

### Code layout

```
src/shared/        data model and pure logic: types, page-key, doc (marks, parts), signature,
                   learning, export (JSON tree and part numbers), db, messages
src/background/    service worker: state, messaging, export (capture, stitch, draw, download),
                   learned store, content/panel handlers
src/content/       page side: candidates, features, overlay (+ css), popover (+ html), select-mode
                   (also moves the page for export), parts-mode and parts, dom helpers,
                   main-world-hooks
src/sidepanel/     panel: store, views/* (page, settings), actions (+ sidepanel.html / .css)
scripts/           esbuild build and icon generator
tests/             vitest
```

HTML and CSS live in their own files (`*.html`, `*.css`) and are imported as text by the build. The build is not minified by default, so `dist/` is readable and has source maps; use `node scripts/build.mjs --minify` for a smaller bundle.
