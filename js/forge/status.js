import { account, observeAccount, observeSync } from './forge-account.js';
import { cloudStore } from './cache.js';
import { libraryChanged, synchronizeLibrary, flushOpenDocument } from './library.js';
import { resolveConflict } from './recovery.js';
import { h, button, dialog, busy } from './forge-ui.js';

export function syncIndicator(id) {
  if (!account.user) return null;
  const uid = account.user.uid, store = cloudStore(uid);
  const indicator = h('button', { type: 'button', class: 'forge-sync-icon', hidden: true });
  let generation = 0;
  const draw = async () => {
    const token = ++generation;
    const record = await store.get(id, { includeDeleted: true });
    const state = await store.getPreference('sync:' + id, {});
    if (token !== generation || account.user?.uid !== uid) { indicator.hidden = true; return; }
    indicator.hidden = !record;
    if (!record) return;
    const status = !account.autoSync ? 'Paused' : state.blocked ? state.status : record.revision !== state.savedLocalRevision ? state.status === 'Syncing' ? 'Syncing' : 'Pending' : 'Synced';
    indicator.dataset.state = status;
    indicator.title = status + (state.error ? ' — ' + state.error.message : '');
    indicator.setAttribute('aria-label', 'Cloud synchronization: ' + indicator.title);
    const icon = status === 'Synced' ? 'm9 16 2 2 4-5' : state.error ? 'M12 12v4m0 2v1' : 'M12 20v-8m-3 3 3-3 3 3';
    indicator.innerHTML = status === 'Syncing'
      ? '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="12" cy="12" r="8" stroke-dasharray="34 16"/></svg>'
      : `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M6 18a4 4 0 0 1-1-7.9A7 7 0 0 1 18.6 8a5 5 0 0 1-.6 10"/><path d="${icon}"/></svg>`;
  };
  indicator.addEventListener('click', async () => {
    const modal = dialog('Cloud synchronization');
    const state = await store.getPreference('sync:' + id, {});
    modal.body.append(h('p', {}, indicator.title));
    if (state.blocked && ['conflict', 'functions/aborted'].includes(state.error?.code)) {
      async function resolve(useCloud) {
        const result = await resolveConflict({ store, api: account.api, uid, id, flush: () => flushOpenDocument(id) });
        account.api.requireUser(uid);
        account.sync.schedule(result.recoveryId);
        libraryChanged();
        if (!result.remoteLoaded) {
          modal.body.append(button('Open recovered manuscript', () => { location.href = './editor.html?id=' + encodeURIComponent(result.recoveryId); }));
          return 'Your local recovery was saved. The cloud copy could not be loaded: ' + result.error;
        }
        location.href = './editor.html?id=' + encodeURIComponent(useCloud ? id : result.recoveryId);
      }
      modal.body.append(
        button('Keep both versions', event => busy(event.currentTarget, modal.status, () => resolve(false))),
        button('Use cloud version with recovery', event => busy(event.currentTarget, modal.status, () => resolve(true))),
      );
    } else modal.body.append(button('Retry synchronization', event => busy(event.currentTarget, modal.status, async () => {
      account.api.requireUser(uid);
      await account.sync?.retry(id);
      await synchronizeLibrary(true);
      await account.sync?.flush();
    })));
  });
  const off = observeSync(state => { if (state.id === id) void draw(); });
  const offAccount = observeAccount(() => void draw());
  const observer = new MutationObserver(() => {
    if (indicator.dataset.state && !indicator.isConnected) { off(); offAccount(); observer.disconnect(); }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  void draw();
  return indicator;
}
