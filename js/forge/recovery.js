// A durable, idempotent local fork always precedes accepting a remote snapshot.
export async function resolveConflict({ store, api, uid, id, flush = async () => {} }) {
  await flush();
  api.requireUser(uid);
  const record = await store.get(id, { includeDeleted: true });
  if (!record) throw new Error('The local manuscript is unavailable.');
  const state = await store.getPreference('sync:' + id, {});
  const key = 'fork:' + id + ':' + record.revision;
  const recoveryId = await store.getPreference(key, null) ?? crypto.randomUUID();
  await store.setPreference(key, recoveryId);
  if (!await store.get(recoveryId, { includeDeleted: true })) {
    const copy = {
      ...record.current, documentId: recoveryId,
      metadata: { ...record.current.metadata, title: record.current.metadata.title.slice(0, 140) + ' (local changes)' },
    };
    await store.put(copy);
  }
  try {
    const remote = await api.loadProject(uid, state.remoteId ?? id);
    api.requireUser(uid);
    if (!remote.document || remote.document.documentId !== id) throw new Error('The cloud manuscript identity is invalid.');
    const revision = await store.put(remote.document, record.revision, record.activity);
    await store.setPreference('sync:' + id, {
      remoteId: state.remoteId ?? id, remoteRevision: remote.project.revision,
      hash: remote.manifest.snapshot.hash, savedLocalRevision: revision, status: 'Synced', blocked: false, error: null,
    });
    return { recoveryId, remoteLoaded: true };
  } catch (error) {
    return { recoveryId, remoteLoaded: false, error: error.message };
  }
}
