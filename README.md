# Page Annotator

A Chrome extension for annotating one web page at a time. You mark elements as one of three kinds, each with its own colour and icon:

| Kind             | Colour | Icon  | What it is                                                    |
| ---------------- | ------ | ----- | ------------------------------------------------------------- |
| **Grouping** | blue   | frame | outlines related marks (siblings, children) in one dashed box |
| **Component**    | green  | cube  | a reusable piece (a card, a form)                             |
| **Property**     | purple | tag   | a detail of something (a card's image, title, price)          |

Annotated pages are then put on a **canvas**, an infinite whiteboard of **cards**. A card is a named row of **page snapshots** (shown side by side on the canvas): each time you add, the extension takes a full-page screenshot with the marks drawn on it and keeps the picture plus a copy of the marks on that card. You can add many snapshots to one card (different URLs, repeat visits, web and mobile sites, and so on). Cards go wherever you drag them; their position has nothing to do with the structure of the site. The canvas is exported as a folder: a self-contained canvas page, a JSON file and the pictures.

There is no mind map and no automatic link structure. It works on regular sites and on Angular / Ionic apps (shadow DOM).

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
2. **Say what it is.** Click the element. A box asks for three things: pick **Grouping**, **Component** or **Property** (or press `Alt+1` / `Alt+2` / `Alt+3`), type a name and press `Enter`. A component can also get a **Variant** (for example "Horizontal"). Click a marked element again to rename it, change its kind or delete it.
   - Marks nest by position: whatever you mark inside a grouping or component becomes its child, and marking a larger element adopts the marks inside it. A **grouping** is always top-level (it cannot sit inside another grouping): its dashed outline wraps every mark nested under it plus related in-page marks. Grouping names must be unique on the page; the extension does not suggest or learn groupings (only components and properties). When you create a grouping, **following** sibling marks on the same DOM parent are placed inside it automatically (earlier siblings are not); use **Inside** on other marks to adjust nesting. A property holds nothing.
   - "Also use this name for N similar elements" marks every look-alike on the page the same way in one go.
   - Hold `Shift` while clicking to use the page normally.
3. **Suggestions.** After you marked a few elements, look-alikes are found and outlined with dashed amber boxes, a `Name?` label and the icon of the kind they would get. `Tab` / `Shift+Tab` walk through them, `Enter` accepts, `Backspace` rejects, or accept and reject them in the panel. Nothing is saved until you accept it.
4. **Add to the canvas.** On the **Add to canvas** tab, pick an existing card or **New card** (give it a name) and press **Add to canvas**. The page is scrolled from top to bottom and stitched together, the marks are drawn on it, and the picture and a copy of the marks are appended to the card. A snapshot is frozen in time: marking more later does not change pictures you already added. Add again anytime to capture the page as it is now.
5. **Manage the cards.** The **Canvas** tab lists the cards and their snapshots. Use the **Canvas** dropdown to switch boards, **New** to start another, or **Delete** to remove one (you always keep at least one). Rename cards, remove individual snapshots with ✕, delete a card, or give the canvas a title. **Clear canvas** removes every card and picture on the active canvas.
6. **See and export it.** **Open canvas** shows the canvas in a tab; **Export canvas** (or `Alt+Shift+S`) saves a folder to Downloads (see below).

Marks belong to the page's address (origin, path, and any query parameters that are not tracking parameters; a fragment only counts for `#/` routes). Opening the same page again shows the same marks. **Clear this page** removes them.

### Component catalog (per site)

On the **Settings** tab you can import a JSON file for the current site's origin. The file lists component **names** and **property** name hints; it does not change how marking works (you can still type any name). Suggestions and the naming box use the catalog as extra vocabulary—especially for properties inside a component that matches a catalog label. Learned names from your past marks still win when they match.

Minimal shape:

```json
{
  "blocks": [
    { "label": "Hero Banner", "props": ["heading", "image", "cta"] },
    { "label": "Product Card", "props": ["title", "price", "image"] }
  ]
}
```

`props` may also be an object (only its top-level keys are used), so exports from design tools with extra fields are fine. **Import catalog…** loads the file; **Remove catalog** clears it for that origin only. A sample file you can import is [`examples/component-catalog.example.json`](examples/component-catalog.example.json).

### Shortcuts

| Shortcut      | Action                                                 |
| ------------- | ------------------------------------------------------ |
| `Alt+Shift+H` | start / stop selecting                                 |
| `Alt+Shift+S` | export the canvas (page, JSON and pictures)            |
| `↑` / `↓`     | pick a larger / smaller element                        |
| `Alt+1/2/3`   | in the naming box: content area / component / property |
| `Tab`         | next suggestion (while selecting)                      |
| `Enter`       | accept the highlighted suggestion                      |
| `Backspace`   | reject the highlighted suggestion                      |
| `Shift+click` | click through to the page while selecting              |

## The canvas

Every card shows its snapshots side by side under the card's name (page title or host). An empty card shows a placeholder. Very tall pages are cropped on the card, and the full picture opens on click.

- **Move a card** by dragging it. Positions are saved. (In an exported file cards cannot be moved.)
- **Pan** by dragging the background, or with two-finger scrolling or the mouse wheel.
- **Zoom** with `Ctrl`/`⌘` + wheel or by pinching, at the pointer; or use **+**, **−**, **Fit** (everything on screen) and **100%** in the toolbar (`+`, `-`, `F`, `0` on the keyboard).
- **Click a picture** to open it at the page's own width, with its address, when it was captured and the tree of its marks (icon, colour and the same labels as in the panel). `Esc` closes it.
- **Link to a card** with **Link** on the card (or on the Canvas tab). The address ends in `#card=<id>`; opening it shows that card. A link to the extension's canvas works for anyone who has the extension; a link to an exported `index.html` works for anyone who has that folder.

The canvas in the extension (**Open canvas**) follows changes as you make them. The exported canvas is the same viewer in one HTML file.

## The export

**Export canvas** (or `Alt+Shift+S`) writes a folder `<canvas-title>-<date>-<time>/` to Downloads:

```
index.html                       the canvas: open it in any browser, nothing else is needed
canvas.json                      every card with its snapshots' marks
images/<card-id>-<shot-id>.png   one picture per snapshot
```

Every picture has the marks drawn on it: a box in the mark's colour (content areas dashed) and a tag on its top-left edge with the icon and name (`Content Area - Name` for content areas; components show their variant, for example `Card - Alert`). The page is captured from the top, so sticky and fixed elements are in the picture at their own place and the boxes line up with them; they appear once, in the first screen. The picture is scaled down if the page is very tall (the longest side stays under 16,000 px; pages above 20,000 CSS px are cut off).

```json
{
  "title": "Shop",
  "exportedAt": "…",
  "cards": [
    {
      "id": "c1",
      "title": "Offers",
      "x": 0,
      "y": 0,
      "shots": [
        { "id": "s1", "url": "…", "title": "…", "capturedAt": 0, "width": 0, "height": 0, "scale": 2, "image": "images/c1-s1.png", "marks": [] }
      ]
    }
  ]
}
```

Each snapshot in `shots` holds `url`, `title`, `capturedAt`, `width`, `height`, `scale`, `image` (the file) and `marks`, one tree: content areas hold components and properties, components hold properties, and marks outside anything are at the top level. `rect` values are in page pixels (CSS pixels from the top-left of the whole page; multiply by `scale` for picture pixels) and `null` for something that was not found on the page when it was captured.

Marks are kept with the page when you add it, so the exported JSON describes exactly what is in the picture. The canvas is stored in the extension (IndexedDB, on your computer). Data from the first version of this feature (a tree of nodes) is opened as cards in a row; the tree is dropped.

## How suggestions work

Every named element is remembered as a _signature_: its tag, role, Angular host marker, normalized classes (framework noise removed), attribute names that describe variants, the shape of its children (`div[img,h3,p]|button[]`) and a coarse size class. Text, ids and positions are ignored, so "Product Card" with different data still matches.

- Look-alikes are searched among components, landmarks, repeated structures and controls, and are not outlined until suggested. One that is similar enough to a named element is suggested with that name, kind and variant, such as `Card (Horizontal)?`. **Groupings** are never suggested or learned; only components and properties. The minimum confidence is a setting.
- Rejecting a suggestion remembers it: the same name is not suggested again once rejections outweigh acceptances.
- What is learned is kept per site, on your computer. **Forget learned names** in the settings clears it for the site.

## Angular, Ionic and web components

The extension looks inside shadow DOM. A small script in the page's own world (`main-world-hooks.ts`) notes which elements get a `click` listener and when custom elements are defined or shadow roots attached, so lazily loaded components are outlined as soon as they appear. Pages that were open when the extension was installed or reloaded need a page reload for that script to run.

A component is found again by its stored selectors (a CSS path that pierces shadow roots, plus `data-testid`, `id` and text selectors). If it cannot be found, it is shown as _not found on page_ and added to the canvas with `rect: null`. It is not deleted.

## Limits

- Adding a page works on the active tab of the focused window. The panel has to stay on that tab, and the screen is captured about twice a second, so a long page takes a few seconds.
- Each canvas has its own cards and pictures. Switch canvases on the **Canvas** tab.
- Fixed elements inside closed shadow roots, and content that loads only while scrolling after the first pass, may look different in the picture.
- **Ionic / inner scroll:** pages that scroll inside `ion-content` (including tab apps with nested `ion-router-outlet` and pages in shadow DOM) are captured by scrolling the active `ion-content` and cropping the stitch to that scrollport; the bottom tab bar is hidden on each tile. Reload after install and enable **Force open shadow roots** if capture still misses the scroller. If capture fails or times out, the extension restores scroll position and any chrome it hid; reload the page only if it still looks wrong.
- Cross-origin iframes are not inspected or captured separately.
- Closed shadow roots can only be seen after enabling **Force open shadow roots** in the settings (reload the page afterwards).
- `file://`, `chrome://` pages and the Chrome Web Store cannot be used.

## Development

```sh
npm run watch         # rebuild on change
npm run typecheck
npm test              # vitest: marks and kinds, marks JSON, canvas cards and snapshots, page keys, signatures, learning
npm run format        # prettier
npm run fixture       # serves test-fixture/ at http://localhost:4173
```

`test-fixture/` is a small SPA with shadow-DOM `ion-button` / `ion-item`, a repeated Angular-style `app-card` (with `_nghost-*`) on several pages, a footer, a `pushState` router, a help modal, a cookie banner and a login page. Use it to try the extension.

### Code layout

```
src/shared/        data model and pure logic: types, kinds (colours, icons), page-key, doc (marks), signature,
                   learning, catalog (+ catalog-suggest), export (marks as JSON), canvas (cards, snapshots,
                   placement), db, messages
src/background/    service worker: state, messaging, export (capture, stitch, draw), canvas (adding pages,
                   canvas export), learned store, content/panel handlers
src/viewer/        the canvas (canvas.html page and the script inlined in the exported HTML): data, canvas
                   (pan / zoom), lightbox, viewer.css
src/content/       page side: candidates, features, overlay (+ css), popover (+ html), select-mode
                   (also moves the page for export), dom helpers, main-world-hooks
src/sidepanel/     panel: store, views/* (page, canvas, settings), actions (+ sidepanel.html / .css)
scripts/           esbuild build and icon generator
tests/             vitest
```

HTML and CSS live in their own files (`*.html`, `*.css`) and are imported as text by the build. The build also bundles the viewer twice: as `dist/canvas.js` for the canvas tab, and minified as a string (`import text from 'viewer:bundle'`) that the service worker puts into the exported HTML. The build is not minified by default, so `dist/` is readable and has source maps; use `node scripts/build.mjs --minify` for a smaller bundle.
