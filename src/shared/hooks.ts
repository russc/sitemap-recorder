/**
 * Names shared by the content script (isolated world) and the main-world hooks
 * script. They talk through the DOM because that is the only thing both worlds see.
 */

/** Attribute the hooks script puts on elements that have a click-like listener. */
export const CLICK_ATTR = 'data-sr-click';

/** Fired on `document` by the content script right before it scans: "mark your elements now". */
export const FLUSH_EVENT = 'sitemap-recorder:flush';

/** Fired on `document` by the hooks script: "a web component was defined or a shadow root attached". */
export const HINT_EVENT = 'sitemap-recorder:hint';
