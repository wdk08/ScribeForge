import { libraryStore } from '../scribeforge/storage.js';
import { account, observeAccount, observeSync } from './forge-account.js';
import { cloudStore } from './cache.js';

export function createUnifiedStore({ local, context, cache, changed = () => {} }) {
  const links = cache('local-associations');
  let queue = Promise.resolve();
  const owner = () => context().user?.uid ?? null;
  const link = id => links.getPreference('owner:' + id, null);
  const requireOwner = uid => { if (owner() !== uid) throw new Error('The signed-in account changed. Your local copy has been preserved.'); };
  async function target(id, uid) {
    const association = await link(id);
    requireOwner(uid);
    if (association && association !== uid) throw new Error('This manuscript belongs to another account.');
    if (uid && await cache(uid).get(id, { includeDeleted: true })) return cache(uid);
    return local;
  }
  function bound(uid) {
    const opened = new Map();
    return {
      async list() {
        const result = new Map();
        for (const row of await local.list()) {
          const association = await link(row.id);
          if (association && association !== uid) continue;
          if (uid && await cache(uid).get(row.id, { includeDeleted: true })) continue;
          result.set(row.id, row);
        }
        if (uid) for (const row of await cache(uid).list()) result.set(row.id, row);
        requireOwner(uid);
        return [...result.values()].sort((a, b) => b.updated - a.updated);
      },
      async get(id, options) {
        const store = await target(id, uid);
        const record = await store.get(id, options);
        if (record) opened.set(id, store);
        return record;
      },
      async put(current, revision = 0, activity) {
        const store = opened.get(current.documentId) ?? await target(current.documentId, uid);
        if (owner() !== uid) {
          // Finish the old editor's local save without using the replacement account.
          if (!opened.has(current.documentId)) requireOwner(uid);
          return store.put(current, revision, activity);
        }
        if (uid && store === local && !await link(current.documentId)) await links.setPreference('owner:' + current.documentId, uid);
        // Only local I/O is awaited. Network synchronization never delays an autosave.
        const next = await store.put(current, revision, activity);
        if (store !== local) context().sync?.schedule(current.documentId);
        else if (uid && context().autoSync) void migrate().catch(changed);
        changed();
        return next;
      },
      async archive(id, revision) {
        const store = await target(id, uid);
        if (store !== local) {
          const deletions = await store.getPreference('deletions', []);
          await store.setPreference('deletions', [...new Set([...deletions, id])]);
        }
        const result = await store.archive(id, revision);
        if (store !== local) context().sync?.schedule(id);
        changed();
        return result;
      },
      async restore(id, revision) {
        const store = await target(id, uid);
        const state = uid ? await cache(uid).getPreference('sync:' + id, {}) : {};
        if (state.deleted) {
          const record = await store.get(id, { includeDeleted: true });
          const copy = { ...record.current, documentId: crypto.randomUUID() };
          await cache(uid).put(copy);
          context().sync?.schedule(copy.documentId);
          changed();
          return copy.documentId;
        }
        const result = await store.restore(id, revision);
        if (store !== local) context().sync?.schedule(id);
        changed();
        return result;
      },
    };
  }
  function migrate() {
    const uid = owner();
    if (!uid || !context().autoSync || !context().sync) return Promise.resolve();
    const run = queue.then(async () => {
      const store = cache(uid);
      for (const row of await local.list()) {
        if (owner() !== uid || !context().autoSync) return;
        const association = await link(row.id);
        if (association && association !== uid) continue;
        const record = await local.get(row.id);
        if (!record || record.recovered) continue;
        await links.setPreference('owner:' + row.id, uid);
        const prior = await store.get(row.id, { includeDeleted: true });
        const source = await store.getPreference('source:' + row.id, null);
        if (!prior) {
          await store.put(record.current, 0, record.activity);
          await store.setPreference('source:' + row.id, { revision: record.revision, current: record.current });
          context().sync?.schedule(row.id);
        } else if (source && source.revision !== record.revision) {
          if (JSON.stringify(prior.current) === JSON.stringify(source.current)) {
            await store.put(record.current, prior.revision, record.activity);
            context().sync?.schedule(row.id);
          } else if (JSON.stringify(prior.current) !== JSON.stringify(record.current)) {
            // Both the old local editor and the account copy changed. Keep both.
            const copy = { ...record.current, documentId: crypto.randomUUID(), metadata: { ...record.current.metadata, title: record.current.metadata.title + ' (recovered local edits)' } };
            const recoveryKey = 'recovered:' + row.id + ':' + record.revision;
            const recoveryId = await store.getPreference(recoveryKey, null) ?? copy.documentId;
            await store.setPreference(recoveryKey, recoveryId);
            if (!await store.get(recoveryId)) await store.put({ ...copy, documentId: recoveryId });
            await context().sync?.block(recoveryId, { code: 'migration-conflict', message: 'Local and cloud edits were both preserved. Retry to upload this recovered copy.' });
          }
          await store.setPreference('source:' + row.id, { revision: record.revision, current: record.current });
        }
        await new Promise(resolve => setTimeout(resolve, 0));
      }
      changed();
    });
    queue = run.catch(() => {});
    return run;
  }
  return { bind: () => bound(owner()), migrate, repository: Object.fromEntries(['list', 'get', 'put', 'archive', 'restore'].map(name => [name, (...args) => bound(owner())[name](...args)])) };
}

const listeners = new Set();
export const libraryChanged = () => { for (const listener of listeners) listener(); };
export const observeLibrary = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export const unified = createUnifiedStore({ local: libraryStore(), context: () => account, cache: cloudStore, changed: libraryChanged });
export const unifiedStore = unified.repository;
let discovery, generation = 0, lastDiscovery = 0, currentOwner = null;
export let librarySyncError = null;
let openDocument = () => null;
let flushEditor = async () => {};
export const setOpenDocument = (getter, flush) => { openDocument = getter; flushEditor = flush; };
export async function flushOpenDocument(id) {
  if (openDocument() === id) await flushEditor();
  await unified.migrate();
}

export async function synchronizeLibrary(force = false) {
  if (discovery || !account.autoSync || !account.sync || !account.profile) return discovery;
  const uid = account.user.uid, epoch = generation, api = account.api, store = cloudStore(uid);
  discovery = (async () => {
    if (globalThis.navigator?.onLine === false) return;
    if (force || Date.now() - lastDiscovery > 30000) {
      let cursor = null;
      const watermark = await store.getPreference('watermark', null);
      let newest = watermark, deferred = false;
      do {
        const filters = [api.sdk.where('ownerUid', '==', uid), api.sdk.orderBy('updatedAt', 'desc')];
        if (watermark) filters.push(api.sdk.where('updatedAt', '>=', new api.sdk.Timestamp(watermark.seconds, watermark.nanoseconds)));
        const page = await api.page('projects', filters, cursor, 20);
        if (epoch !== generation || !account.autoSync) return;
        cursor = page.cursor;
        const stamp = page.items[0]?.updatedAt;
        if (stamp && (!newest || stamp.seconds > newest.seconds || stamp.seconds === newest.seconds && stamp.nanoseconds > newest.nanoseconds)) newest = { seconds: stamp.seconds, nanoseconds: stamp.nanoseconds };
        for (const remote of page.items) {
          if (remote.app !== 'scribeforge') continue;
          if (epoch !== generation || !account.autoSync) return;
          const prior = await store.get(remote.id, { includeDeleted: true });
          const state = await store.getPreference('sync:' + remote.id, {});
          if (prior && state.remoteRevision === remote.revision) continue;
          if (prior && (prior.revision !== state.savedLocalRevision || openDocument() === remote.id)) {
            await account.sync.block(remote.id, { code: 'conflict', message: 'This manuscript changed on another device. Keep both versions or reload the cloud copy.' });
            deferred = true; continue;
          }
          if (remote.deletedAt) {
            if (prior && !prior.deletedAt) {
              const revision = await store.archive(remote.id, prior.revision);
              await store.setPreference('sync:' + remote.id, { ...state, remoteRevision: remote.revision, savedLocalRevision: revision, deleted: true, status: 'Synced' });
            }
            continue;
          }
          const snapshot = await api.loadProject(uid, remote.id);
          if (epoch !== generation || !account.autoSync) return;
          if (!snapshot.document) { deferred = true; continue; }
          if (snapshot.document.documentId !== remote.id) throw new Error('Cloud project identity mismatch.');
          const revision = await store.put(snapshot.document, prior?.revision ?? 0, prior?.activity);
          await store.setPreference('sync:' + remote.id, { remoteId: remote.id, remoteRevision: snapshot.project.revision, savedLocalRevision: revision, hash: snapshot.manifest.snapshot.hash, status: 'Synced' });
        }
      } while (cursor);
      if (newest && !deferred) await store.setPreference('watermark', newest);
      lastDiscovery = Date.now();
    }
    await unified.migrate();
    await account.sync.resume();
    librarySyncError = null;
  })().catch(error => { librarySyncError = error; }).finally(() => { discovery = null; libraryChanged(); });
  return discovery;
}
observeAccount(() => {
  const uid = account.user?.uid ?? null;
  if (uid !== currentOwner) { currentOwner = uid; generation++; lastDiscovery = 0; }
  libraryChanged();
  if (!account.loading) void synchronizeLibrary(true);
});
observeSync(libraryChanged);
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void synchronizeLibrary(true));
  window.addEventListener('focus', () => void synchronizeLibrary());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void synchronizeLibrary(); });
}
