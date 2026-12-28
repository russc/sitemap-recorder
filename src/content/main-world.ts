// Runs in the page's MAIN world at document_start (registered only when the
// "force open shadow roots" setting is on). Closed shadow roots are invisible to
// extension content scripts, so we force every new shadow root to be open.
const original = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (this: Element, init: ShadowRootInit) {
  return original.call(this, { ...init, mode: 'open' });
};
