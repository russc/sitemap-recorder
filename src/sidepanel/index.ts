/** Side panel entry point: wires events, then loads the first state. */
import { MAP_CHANGED } from '../shared/messages';
import { onChange, onClick, onHover, onHoverEnd, onInput } from './actions';
import './render';
import { clearRefreshPending, refresh, refreshPending, scheduleRefresh, store } from './store';

const app = document.getElementById('app')!;
const refreshSoon = () => scheduleRefresh(app);

app.addEventListener('click', (event) => void onClick(event));
app.addEventListener('change', (event) => void onChange(event));
app.addEventListener('input', onInput);
// Enter in a "new navigation item" field presses its Add button
app.addEventListener('keydown', (event) => {
  const field = event.target as HTMLElement;
  if (event.key !== 'Enter' || !field.dataset?.navNew) return;
  const [platform, parent] = field.dataset.navNew.split(':');
  app
    .querySelector<HTMLElement>(
      `[data-act="nav-add"][data-platform="${platform}"][data-parent="${parent}"]`,
    )
    ?.click();
});

// outlining elements on the page when hovering rows
app.addEventListener('mouseover', onHover);
app.addEventListener('mouseleave', onHoverEnd);

// remember which <details> sections are expanded (the toggle event does not bubble, so capture it)
app.addEventListener(
  'toggle',
  (event) => {
    const details = event.target as HTMLDetailsElement;
    const key = details.dataset?.section;
    if (!key) return;
    if (details.open) store.openSections.add(key);
    else store.openSections.delete(key);
  },
  true,
);

// a refresh that was skipped while the user was typing is replayed when they leave the field
app.addEventListener('focusout', () => {
  if (refreshPending) {
    clearRefreshPending();
    setTimeout(() => void refresh(), 50);
  }
});

// the service worker tells us when the annotations changed; browser events tell us the active tab changed
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === MAP_CHANGED) refreshSoon();
});
chrome.tabs.onActivated.addListener(refreshSoon);
chrome.tabs.onUpdated.addListener((_tabId, info) => {
  if (info.status === 'complete' || info.url) refreshSoon();
});
chrome.windows?.onFocusChanged.addListener(refreshSoon);

void refresh();
