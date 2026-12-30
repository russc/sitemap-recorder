# Page Annotator

A Chrome extension for annotating one web page at a time. You mark elements as one of three kinds, each with its own colour and icon:

| Kind             | Colour | Icon  | What it is                                                    |
| ---------------- | ------ | ----- | ------------------------------------------------------------- |
| **Content area** | blue   | frame | a region that holds other things (header, sidebar, main area) |
| **Component**    | green  | cube  | a reusable piece (a card, a form)                             |
| **Property**     | purple | tag   | a detail of something (a card's image, title, price)          |

Annotated pages are then filed in an **information architecture (IA)**: a simple tree where every node has an optional **Web** slot and an optional **Mobile** slot. Adding a page takes a full-page screenshot with the marks drawn on it and files it, with a copy of the marks, in the slot you choose. The IA is shown on an **infinite canvas** and exported as a folder: a self-contained canvas page, a JSON file and the pictures.

There is no mind map, no automatic link structure and no design-system mapping. Mobile is not a responsive view: it is simply a page from another website (for example `m.example.com`) that you file in a node's Mobile slot. It works on regular sites and on Angular / Ionic apps (shadow DOM).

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
4. **Add to the IA.** On the **Add to IA** tab, choose **Web** or **Mobile**, choose an existing node or create a new one (with a title and the node it sits inside) and press **Add page**. The page is scrolled from top to bottom and stitched together, the marks are drawn on it, and the picture and a copy of the marks are kept in that node's slot. A page is a snapshot: marking more later does not change it, add the page again to replace it (you are asked first when the slot holds another page).
5. **Arrange the IA.** The **IA** tab lists the nodes. Rename them, move one inside another with "Inside" (nodes inside a deleted node move up a level), remove a slot's version with its ✕, or give the IA a title. **Clear IA** removes everything.
6. **See and export it.** **Open canvas** shows the IA in a tab; **Export IA** (or `Alt+Shift+S`) saves a folder to Downloads (see below).

Marks belong to the page's address (origin, path, and any query parameters that are not tracking parameters; a fragment only counts for `#/` routes). Opening the same page again shows the same marks. **Clear this page** removes them.

### Shortcuts

| Shortcut      | Action                                                 |
| ------------- | ------------------------------------------------------ |
| `Alt+Shift+H` | start / stop selecting                                 |
| `Alt+Shift+S` | export the IA (canvas, JSON and pictures)              |
| `↑` / `↓`     | pick a larger / smaller element                        |
| `Alt+1/2/3`   | in the naming box: content area / component / property |
| `Tab`         | next suggestion (while selecting)                      |
| `Enter`       | accept the highlighted suggestion                      |
| `Backspace`   | reject the highlighted suggestion                      |
| `Shift+click` | click through to the page while selecting              |

## The canvas

Nodes are laid out left to right as a tree (one column per level, a parent beside its children). Each node is a card with a Web and a Mobile slot side by side; an empty slot shows a placeholder. Very tall pages are cropped on the card, and the full picture opens on click.

- **Pan** by dragging the background, or with two-finger scrolling or the mouse wheel.
- **Zoom** with `Ctrl`/`⌘` + wheel or by pinching, at the pointer; or use **+**, **−**, **Fit** (everything on screen) and **100%** in the toolbar (`+`, `-`, `F`, `0` on the keyboard).
- **Click a picture** to open it at the page's own width, next to the page's address, when it was captured and the tree of its marks (icon, colour and the same labels as in the panel). `Esc` closes it.

The canvas in the extension (**Open canvas**) follows the IA as it changes. The exported canvas is the same viewer in one HTML file.

## The export

**Export IA** (or `Alt+Shift+S`) writes a folder `<ia-title>-<date>-<time>/` to Downloads:

```
index.html                       the canvas: open it in any browser, nothing else is needed
ia.json                          the IA with every version's marks
images/<node-id>-web.png         one picture per version
images/<node-id>-mobile.png
```

Every picture has the marks drawn on it: a box in the mark's colour (content areas dashed) and a tag on its top-left edge with the icon and name (`Content Area - Name` for content areas; components show their variant, for example `Card - Alert`). The page is captured from the top, so sticky and fixed elements are in the picture at their own place and the boxes line up with them; they appear once, in the first screen. The picture is scaled down if the page is very tall (the longest side stays under 16,000 px; pages above 20,000 CSS px are cut off).

```json
{
  "title": "Shop",
  "exportedAt": "…",
  "nodes": [
    { "id": "n1", "title": "Home", "web": { "…": "see below" }, "mobile": { "…": "" } },
    { "id": "n2", "parentId": "n1", "title": "Pricing", "web": { "…": "" } }
  ]
}
```

A version (`web` / `mobile`) holds `url`, `title`, `capturedAt`, `width`, `height`, `scale`, `image` (the file) and `marks`, one tree: content areas hold components and properties, components hold properties, and marks outside anything are at the top level. `rect` values are in page pixels (CSS pixels from the top-left of the whole page; multiply by `scale` for picture pixels) and `null` for something that was not found on the page when it was captured.

Marks are kept with the version when you add the page, so the exported JSON describes exactly what is in the picture. The IA is stored in the extension (IndexedDB, on your computer).

## How suggestions work

Every named element is remembered as a _signature_: its tag, role, Angular host marker, normalized classes (framework noise removed), attribute names that describe variants, the shape of its children (`div[img,h3,p]|button[]`) and a coarse size class. Text, ids and positions are ignored, so "Product Card" with different data still matches.

- Look-alikes are searched among components, landmarks, repeated structures and controls, and are not outlined until suggested. One that is similar enough to a named element is suggested with that name, kind and variant, such as `Card (Horizontal)?`. Content areas are never suggested, only components and properties; you mark areas yourself. The minimum confidence is a setting.
- Rejecting a suggestion remembers it: the same name is not suggested again once rejections outweigh acceptances.
- What is learned is kept per site, on your computer. **Forget learned names** in the settings clears it for the site.

## Angular, Ionic and web components

The extension looks inside shadow DOM. A small script in the page's own world (`main-world-hooks.ts`) notes which elements get a `click` listener and when custom elements are defined or shadow roots attached, so lazily loaded components are outlined as soon as they appear. Pages that were open when the extension was installed or reloaded need a page reload for that script to run.

A component is found again by its stored selectors (a CSS path that pierces shadow roots, plus `data-testid`, `id` and text selectors). If it cannot be found, it is shown as _not found on page_ and added to the IA with `rect: null`. It is not deleted.

## Limits

- Adding a page works on the active tab of the focused window. The panel has to stay on that tab, and the screen is captured about twice a second, so a long page takes a few seconds.
- There is one IA. Export it (and clear it) before starting another.
- Fixed elements inside closed shadow roots, and content that loads only while scrolling after the first pass, may look different in the picture.
- Cross-origin iframes are not inspected or captured separately.
- Closed shadow roots can only be seen after enabling **Force open shadow roots** in the settings (reload the page afterwards).
- `file://`, `chrome://` pages and the Chrome Web Store cannot be used.

## Development

```sh
npm run watch         # rebuild on change
npm run typecheck
npm test              # vitest: marks and kinds, marks JSON, IA and layout, page keys, signatures, learning
npm run format        # prettier
npm run fixture       # serves test-fixture/ at http://localhost:4173
```

`test-fixture/` is a small SPA with shadow-DOM `ion-button` / `ion-item`, a repeated Angular-style `app-card` (with `_nghost-*`) on several pages, a footer, a `pushState` router, a help modal, a cookie banner and a login page. Use it to try the extension.

### Code layout

```
src/shared/        data model and pure logic: types, kinds (colours, icons), page-key, doc (marks), signature,
                   learning, export (marks as JSON), ia (IA model, canvas layout), db, messages
src/background/    service worker: state, messaging, export (capture, stitch, draw), ia (filing pages,
                   IA export), learned store, content/panel handlers
src/viewer/        the canvas (ia.html page and the script inlined in the exported HTML): data, canvas
                   (pan / zoom), lightbox, viewer.css
src/content/       page side: candidates, features, overlay (+ css), popover (+ html), select-mode
                   (also moves the page for export), dom helpers, main-world-hooks
src/sidepanel/     panel: store, views/* (page, ia, settings), actions (+ sidepanel.html / .css)
scripts/           esbuild build and icon generator
tests/             vitest
```

HTML and CSS live in their own files (`*.html`, `*.css`) and are imported as text by the build. The build also bundles the viewer twice: as `dist/ia.js` for the canvas tab, and minified as a string (`import text from 'viewer:bundle'`) that the service worker puts into the exported HTML. The build is not minified by default, so `dist/` is readable and has source maps; use `node scripts/build.mjs --minify` for a smaller bundle.
