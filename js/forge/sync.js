import { cloudStore } from './cache.js';
import { packProject } from './codec.js';
export { cloudStore } from './cache.js';

const transient = error => /unavailable|deadline-exceeded|network/.test(error.code ?? '');
export function createCloudSync({ store, api, uid, enabled = () => true, online = () => globalThis.navigator?.onLine !== false, onState = () => {}, delay = 5000, maxWait = 120000 }) {
  let timer, deadline, running, stopped = false, backoff = delay;
  const pending = new Set();
  const key = id => 'sync:' + id;
  async function emit(id, state) {
    const previous = await store.getPreference(key(id), {});
    const next = { ...previous, ...state };
    await store.setPreference(key(id), next);
    if (!stopped) onState({ id, ...next });
    return next;
  }
  function schedule(id) {
    if (stopped) return;
    pending.add(id);
    onState({ id, status: online() ? 'Pending' : 'Offline' });
    clearTimeout(timer);
    if (enabled()) {
      timer = setTimeout(() => void flush().catch(console.error), delay);
      deadline ??= setTimeout(() => void flush().catch(console.error), maxWait);
    }
  }
  async function flush() {
    clearTimeout(timer); clearTimeout(deadline); timer = null; deadline = null;
    if (running) return running;
    if (stopped || !enabled() || !online()) return;
    running = (async () => {
      for (const id of [...pending].slice(0, 4)) {
        if (stopped || !enabled() || !online()) break;
        const state = await store.getPreference(key(id), {});
        if (state.blocked) { pending.delete(id); continue; }
        const record = await store.get(id, { includeDeleted: true });
        if (!record) { pending.delete(id); continue; }
        try {
          api.requireUser(uid);
          await emit(id, { status: 'Syncing', error: null });
          let result;
          if (record.deletedAt) {
            if (state.remoteRevision) await api.call('deleteProject', { projectId: state.remoteId ?? id, expectedRevision: state.remoteRevision });
            result = { revision: (state.remoteRevision ?? 0) + 1, deleted: true };
          } else {
            const packed = await packProject(record.current);
            result = packed.hash === state.hash ? { revision: state.remoteRevision, hash: state.hash } :
              await api.saveProject({ uid, id: state.remoteId ?? id, document: record.current, expectedRevision: state.remoteRevision ?? 0, store, packedSnapshot: packed });
          }
          if (stopped) break;
          api.requireUser(uid);
          const latest = await store.get(id, { includeDeleted: true });
          await emit(id, {
            remoteId: state.remoteId ?? id, remoteRevision: result.revision, hash: result.hash ?? state.hash,
            savedLocalRevision: record.revision, deleted: result.deleted ?? false,
            status: latest.revision === record.revision ? 'Synced' : 'Pending', blocked: false, error: null,
          });
          if (latest.revision === record.revision) pending.delete(id);
          backoff = delay;
        } catch (error) {
          if (stopped) break;
          const conflict = error.code === 'conflict' || error.code === 'functions/aborted';
          await emit(id, { status: conflict ? 'Conflict detected' : 'Sync failed', blocked: !transient(error), error: { code: error.code ?? 'unknown', message: error.message } });
          if (!transient(error)) pending.delete(id);
          else backoff = Math.min(backoff * 2, 60000);
        }
      }
    })().finally(() => {
      running = null;
      if (!stopped && enabled() && pending.size && online() && !timer) {
        timer = setTimeout(() => void flush().catch(console.error), backoff);
        deadline ??= setTimeout(() => void flush().catch(console.error), maxWait);
      }
    });
    return running;
  }
  return {
    schedule, flush,
    async resume() {
      const ids = new Set([...(await store.list()).map(row => row.id), ...await store.getPreference('deletions', [])]);
      for (const id of ids) {
        const record = await store.get(id, { includeDeleted: true });
        const state = await store.getPreference(key(id), {});
        if (record && record.revision !== state.savedLocalRevision && !state.blocked) schedule(id);
      }
    },
    async block(id, error) { await emit(id, { status: 'Conflict detected', blocked: true, error: { code: error.code, message: error.message } }); },
    async retry(id) { await emit(id, { blocked: false, error: null, status: 'Pending' }); schedule(id); },
    stop() { stopped = true; clearTimeout(timer); clearTimeout(deadline); },
  };
}
