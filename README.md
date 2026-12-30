# Sitemap Recorder

A Chrome extension for building a **curated map** of a website: its pages, how they nest, and the reusable components on each page.
It works on regular sites and on Angular / Ionic apps (shadow DOM, click-handler navigation, `pushState` routing).

Nothing is added automatically. You decide what goes in the map and where:

- **Pages** (and overlays such as modals and drawers) are added by hand, each with your own name and the address that was open. You arrange them into a hierarchy.
- **Components** are picked on a page: the extension outlines what could be reusable, you click one and give it a name.
- Each component gets an **element screenshot**.
- Later the names are **mapped to a design-system list** you load (free naming first, mapping second).
- The extension **learns** from your names and suggests them for look-alike elements, never saving a suggestion until you accept it.

The result is a page tree with components below each page, a component catalog grouped by design-system component, a JSON file for automation and a zip with all screenshots.

## Install

```sh
npm install
npm run build        # writes the extension to dist/
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select the `dist/` folder.
3. Open any `http(s)` page and click the extension icon (it opens the side panel).

## Use

1. **Add the page.** Open a page and, in the panel's **Page** tab, give it a name and choose where it belongs (its parent, or top level). For a modal, drawer or popover choose _overlay_ and its parent page. Opening a modal and pressing **Add overlay** does the same for the page you are on.
2. **Select components.** Press **Select components** (or `Alt+Shift+H`). Outlines appear on everything that could be a component. Click one, type a name and press `Enter` (this saves it and starts labelling its parts), or use **Save** to stop there. A box can also be marked as a content area (see below).
   - To name a bigger element (for example the whole card rather than its title), turn on **Inspect any element** in the settings and click it.
   - "Also use this name for N similar elements" names every look-alike on the page in one go.
   - Components inside other components become children automatically (naming an element adopts the components that are already inside it).
   - **Variant** (optional free text, e.g. "Horizontal") tells apart versions of the same component.
   - Hold `Shift` while clicking to use the page normally. Turn on **Inspect any element** in the settings to pick things that are not outlined.
   - **Content area.** Tick **Content area** in the naming box for a region of the page that holds other components (a header, a sidebar, the main area). It is shown as `Content Area - Name`, can contain components, and has no parts of its own. Untick it to turn it back into a plain component (a component's parts are dropped when it becomes a content area).
   - **Label parts.** **Save & label parts** (or `Enter`) saves the component and switches to parts mode: click any element inside it (nothing has to be selected first, and there is no step-by-step walk), type a name (for example `Image`, `Title`, `Action`), check the type (image, icon, text, button, link, input, other; guessed from the tag) and press `Enter` or **Save**. The box closes and you can click the next element. Click a labelled part again to rename it or **Delete** its label. `Esc` closes the box; `Enter` or `Esc` with no box open finishes. Labelled parts stay outlined with their names whenever selecting is on. Reopen parts mode later with **Label parts** / **Edit parts** in the panel.
   - After labelling, "Apply N labels to M similar components?" copies them to look-alikes with the same name and variant (`Enter` applies, `Esc` skips). Parts are stored as a child-index path from the component, so they carry over to elements with the same markup.
3. **Review suggestions.** After you named a few elements, look-alikes on this and other pages are outlined with dashed amber boxes and a `Name?` label. `Tab` / `Shift+Tab` walk through them, `Enter` accepts, `Backspace` rejects. The panel lists them too, with **Accept all**. Hover a row to see the element on the page.
4. **Arrange.** In **Structure**, drag pages onto each other (or use the arrows) to change the hierarchy. A line between rows places a page there. In the Page tab, each component has a "contained in" setting for fixing nesting.
5. **Map to the design system.** In **Components**, load a list (JSON or CSV with `name`, `category`, `description`), then choose a design-system component for each name. The catalog below groups every instance by the component it maps to; a single instance can override its name's mapping.
6. **Export** from **Data**: `sitemap.html` (standalone viewer), `sitemap.json` (for automation) or a `.zip` with both plus all screenshots.

### Shortcuts

| Shortcut      | Action                                    |
| ------------- | ----------------------------------------- |
| `Alt+Shift+H` | start / stop selecting components         |
| `Alt+Shift+S` | take the page screenshot again            |
| `Tab`         | next suggestion (while selecting)         |
| `Enter`       | accept the highlighted suggestion         |
| `Backspace`   | reject the highlighted suggestion         |
| `Shift+click` | click through to the page while selecting |

### What counts as a candidate

Outlines are drawn for these kinds of elements (each can be switched off in _Select mode settings_):

- **Components**: custom elements, Angular component hosts (`_nghost-*`), `ion-*` tags. Components that render with `display: contents` get the box of what they render.
- **Landmarks and widgets**: `header`, `nav`, `main`, `footer`, `aside`, `form`, `table`, `dialog`, and elements with a widget or landmark ARIA role.
- **Repeated structures**: siblings that share one structure (cards, list rows).
- **Controls**: buttons, inputs, links and anything with a click listener.

Shadow DOM is searched too. Elements that are too small or as large as the page are skipped.

### How learning works

Every named element is remembered as a _signature_: its tag, role, Angular host marker, normalized classes (framework noise removed), attribute names that describe variants, the shape of its children (`div[img,h3,p]|button[]`) and a coarse size class. Text, ids and positions are ignored, so "Product Card" with different data still matches.

- A candidate that is similar enough to a labelled element is suggested with that name and variant, shown as `Card (Horizontal)?` (_high_ or _medium_ confidence; the minimum is a setting).
- Rejecting a suggestion remembers it: the same name is not suggested again for look-alikes once rejections outweigh acceptances.
- Learning is per site by default. **Share what is learned between sites** in the settings also uses names from other sites.
- The **Learned** tab lists what is remembered and lets you forget single examples or everything.

### Angular, Ionic and web components

The extension looks inside shadow DOM. A small script in the page's own world (`main-world-hooks.ts`) notes which elements get a `click` listener and when custom elements are defined or shadow roots attached, so lazily loaded components are outlined as soon as they appear. Pages that were already open when the extension was installed or reloaded need a page reload for that script to run.

### Elements that move or disappear

A component is found again by its stored selectors (a CSS path that pierces shadow roots, plus `data-testid`, `id` and text selectors). If it can no longer be found, it is marked _not found on page_ in the panel and viewer instead of being deleted.

### Normalizing URLs

_URL normalization rules_ in **Data** control which addresses count as the same page (for example `/item/:id`, ignoring the query string, ignored parameters). **Apply to whole map** re-keys the pages and merges duplicates.

### Importing and earlier versions

Import a `sitemap.json` in **Data**. Only what is missing is merged in. Maps recorded by version 1 (automatic click tracking) are converted when they are opened: pages and overlays are kept and arranged by their links into a tree; recorded elements, edges, interrupts and coverage are dropped.

## What the JSON contains

`sitemap.json` is meant for scripts and can be imported again. It has:

- `tree`: pages as you arranged them, each with its `components` (nested the way you nested them) and `children` pages.
- `pages` and `components`: flat records with their screenshot file name, `variant`, `properties` (`name`, `type`, `tag`, and `path`, the child indexes from the component root: shadow-root children first, then light children), selectors (shadow-piercing, joined with `>>>`), signature and design-system mapping.
- `catalog`: instances grouped by design-system component, `designSystem`, `mappings` and the `learned` examples.

## Limits

- Screenshots are taken only for the active tab of the focused window. Elements are scrolled into view first; an element taller or wider than the window is cut off and flagged `clipped`.
- Cross-origin iframes are not inspected.
- Closed shadow roots can only be seen after enabling **Force open shadow roots** in the settings (reload the page afterwards).
- `file://`, `chrome://` pages and the Chrome Web Store cannot be used.
- The design-system list is global (shared by all sites), the map is per site.

## Development

```sh
npm run watch         # rebuild on change
npm run typecheck
npm test              # vitest: pages, components, signatures, learning, export, migration
npm run format        # prettier
npm run fixture       # serves test-fixture/ at http://localhost:4173
```

`test-fixture/` is a small SPA with shadow-DOM `ion-button` / `ion-item`, a repeated Angular-style `app-card` (with `_nghost-*`) on several pages, a footer, a `pushState` router, a help modal, a cookie banner and a login page. Use it to try the extension.

### Code layout

```
src/shared/        data model and pure logic: types, signature, learning, map/* (pages, components,
                   properties, mappings, catalog), migrate, import, export, tree
src/background/    service worker: state, messaging, screenshots, learned store, content/panel handlers
src/content/       page side: candidates, features, overlay (+ css), popover (+ html), select-mode,
                   parts-mode and parts (labelling inner elements),
                   dom helpers, main-world-hooks
src/sidepanel/     panel: store, views/* (page, structure, components, learned, data, settings),
                   actions, export (+ sidepanel.html / .css)
src/viewer/        standalone viewer (viewer.html template, viewer.css, graph.css, d3 modules, catalog)
scripts/           esbuild build and icon generator
tests/             vitest
```

HTML and CSS live in their own files (`*.html`, `*.css`) and are imported as text by the build. The build is not minified by default, so `dist/` is readable and has source maps; use `node scripts/build.mjs --minify` for a smaller bundle.
