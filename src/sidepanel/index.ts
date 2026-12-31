/** Side panel entry point: wires events, then loads the first state. */
import { MAP_CHANGED, MARK_ACTIVATED } from '../shared/messages';
import { onMarkActivated } from './actions';
import {
  onChange,
  onClick,
  onInput,
  onMarkRowFocus,
  onMarkRowFocusOut,
} from './actions';
import './render';
import { clearRefreshPending, refresh, refreshPending, scheduleRefresh, store } from './store';

const app = document.getElementById('app')!;
const refreshSoon = () => scheduleRefresh(app);

app.addEventListener('click', (event) => void onClick(event));
app.addEventListener('change', (event) => void onChange(event));
app.addEventListener('input', onInput);

app.addEventListener('focusin', onMarkRowFocus);
app.addEventListener('focusout', onMarkRowFocusOut);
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
  if (message?.type === MARK_ACTIVATED) onMarkActivated(message);
});
chrome.tabs.onActivated.addListener(refreshSoon);
chrome.tabs.onUpdated.addListener((_tabId, info) => {
  if (info.status === 'complete' || info.url) refreshSoon();
});
chrome.windows?.onFocusChanged.addListener(refreshSoon);

void refresh();
