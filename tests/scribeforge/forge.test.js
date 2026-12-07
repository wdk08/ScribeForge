import test from 'node:test';
import assert from 'node:assert/strict';
import { indexedDB } from 'fake-indexeddb';
import { TextSelection } from 'prosemirror-state';
import { undo, redo } from 'prosemirror-history';
import { baseKeymap } from 'prosemirror-commands';
import { browserStore, libraryStore } from '../../js/scribeforge/storage.js';
import { newManuscript, encodeManuscript, decodeManuscript, schema } from '../../js/scribeforge/model.js';
import { editorState } from '../../js/scribeforge/editing.js';
import { blankCover } from '../../js/scribeforge/cover-model.js';
import { packProject, unpackProject, expand, limits } from '../../js/forge/codec.js';
import { createCloudSync } from '../../js/forge/sync.js';
import { createUnifiedStore } from '../../js/forge/library.js';

globalThis.indexedDB = indexedDB;
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9WQAAAAASUVORK5CYII=';
function cache() {
  const values = new Map();
  return {
    ...libraryStore(browserStore(indexedDB, crypto.randomUUID(), null)),
    async getPreference(key, fallback = null) { return structuredClone(values.get(key) ?? fallback); },
    async setPreference(key, value) { values.set(key, structuredClone(value)); },
  };
}
async function remoteManifest(document) {
  const packed = await packProject(document), files = new Map();
  const assets = packed.assets.map(item => {
    files.set(item.hash, item.bytes);
    return { hash: item.hash, fileId: item.hash, bytes: item.bytes.length, mime: item.mime };
  });
  files.set(packed.hash, packed.bytes);
  return {
    packed, files,
    manifest: { format: 'scribeforge-cloud-manifest', version: 1, snapshot: { hash: packed.hash, fileId: packed.hash, bytes: packed.bytes.length, expandedBytes: packed.expandedBytes }, assets },
  };
}

test('cloud snapshots preserve every supported STF field, image byte, Unicode mark, style and geometry', async () => {
  const original = newManuscript('My novel 🪶', undefined, 'Chapter One\nCafé 雪 😀\f\nPoetry\n  spaces remain  ');
  original.metadata.author = 'data:image/png;base64,this is intentional prose';
  original.content.content[1].attrs = { ...original.content.content[1].attrs, indent: 36, left: 12, align: 'justify', leading: 1.7, before: 8, after: 14 };
  original.content.content[1].content[0].marks = [{ type: 'font', attrs: { value: 'Times New Roman' } }, { type: 'color', attrs: { value: '#49339a' } }, { type: 'bold' }, { type: 'size', attrs: { value: 18 } }];
  original.cover = { ...blankCover(), layout: 'wrap', spine: 18, backgroundImage: image, elements: [{ id: 'picture', type: 'image', src: image.replace('image/png', 'image/jpeg'), x: .2, y: .3, width: .4, height: .5 }] };
  const { manifest, packed, files } = await remoteManifest(original);
  assert.equal(packed.assets.length, 1);
  assert.ok(packed.bytes.length < packed.expandedBytes);
  const restored = await unpackProject(manifest, async item => files.get(item.hash));
  assert.deepEqual(restored, decodeManuscript(encodeManuscript(original)));
  assert.deepEqual(restored, JSON.parse(JSON.stringify(original)));
  await assert.rejects(unpackProject(manifest, async item => item === manifest.snapshot ? new Uint8Array(item.bytes) : files.get(item.hash)), /integrity/);
  await assert.rejects(expand(packed.bytes, 10), /decompressed/);
  await assert.rejects(expand(packed.bytes, limits.expanded + 1), /size/);
  assert.throws(() => decodeManuscript({ ...original, dustJacket: { flapWidth: 40 } }), /format|invalid|unsupported/i);
});

test('Tab changes only first-line indentation, supports history and split paragraphs, and preserves old paragraph margins', () => {
  const document = newManuscript('Indentation', undefined, 'First paragraph\nSecond paragraph');
  document.content.content[0].attrs.left = 24;
  let state = editorState(document, { getSettings: () => document.settings });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1)));
  const dispatch = tr => { state = state.apply(tr); };
  const key = event => state.plugins.some(plugin => plugin.props.handleKeyDown?.({ state, dispatch }, event));
  assert.ok(key({ key: 'Tab', keyCode: 9, shiftKey: false }));
  assert.equal(state.doc.child(0).attrs.indent, 36);
  assert.equal(state.doc.child(0).attrs.left, 24);
  undo(state, dispatch);
  assert.equal(state.doc.child(0).attrs.indent, null);
  redo(state, dispatch);
  assert.equal(state.doc.child(0).attrs.indent, 36);
  baseKeymap.Enter(state, dispatch);
  assert.equal(state.doc.child(1).attrs.indent, 36);
  assert.equal(state.doc.child(1).attrs.left, 24);
  assert.ok(key({ key: 'Tab', keyCode: 9, shiftKey: true }));
  assert.equal(state.doc.child(1).attrs.indent, 0);
  assert.equal(state.doc.child(1).attrs.left, 24);
  const restored = decodeManuscript(encodeManuscript({ ...document, content: state.doc.toJSON() }));
  assert.equal(restored.content.content[1].attrs.indent, 0);
});

test('sync retries offline edits, skips unchanged snapshots and preserves conflicts and edits made during upload', async () => {
  const store = cache(), document = newManuscript('Sync', undefined, 'One');
  let online = false, writes = 0, revision = 0, conflict = false, duringUpload;
  const api = {
    requireUser(uid) { assert.equal(uid, 'owner'); },
    async saveProject({ document: saved }) {
      writes++;
      if (conflict) throw Object.assign(new Error('Remote changed'), { code: 'conflict' });
      await duringUpload?.(saved);
      return { revision: ++revision, hash: (await packProject(saved)).hash };
    },
    async call(name, args) { assert.equal(name, 'deleteProject'); assert.equal(args.expectedRevision, revision); },
  };
  const sync = createCloudSync({ store, api, uid: 'owner', online: () => online, delay: 60000, maxWait: 60000 });
  try {
    await store.put(document); sync.schedule(document.documentId);
    await sync.flush(); assert.equal(writes, 0);
    online = true;
    await sync.flush(); assert.equal(writes, 1);
    await store.put(document, 1); sync.schedule(document.documentId); await sync.flush(); assert.equal(writes, 1);
    let record = await store.get(document.documentId);
    record.current.metadata.title = 'Changed';
    await store.put(record.current, record.revision);
    duringUpload = async () => {
      const latest = await store.get(document.documentId);
      latest.current.metadata.author = 'Editing while uploading';
      await store.put(latest.current, latest.revision);
      duringUpload = null;
    };
    sync.schedule(document.documentId); await sync.flush();
    assert.equal((await store.getPreference('sync:' + document.documentId)).status, 'Pending');
    await sync.flush();
    conflict = true;
    record = await store.get(document.documentId);
    record.current.metadata.title = 'Conflict kept';
    await store.put(record.current, record.revision);
    sync.schedule(document.documentId); await sync.flush();
    assert.equal((await store.getPreference('sync:' + document.documentId)).status, 'Conflict detected');
    assert.equal((await store.get(document.documentId)).current.metadata.title, 'Conflict kept');
  } finally { sync.stop(); }
});

test('a unified library claims originals once, isolates accounts, and preserves a captured editor save after sign-out', async () => {
  const local = cache(), stores = new Map(), context = { user: null, autoSync: false };
  const storeFor = uid => {
    if (!stores.has(uid)) stores.set(uid, cache());
    return stores.get(uid);
  };
  const library = createUnifiedStore({ local, cache: storeFor, context: () => context });
  const manuscript = newManuscript('Local original', undefined, 'Text');
  await local.put(manuscript);
  context.user = { uid: 'alice' }; context.autoSync = true; context.sync = { schedule() {}, async block() {} };
  await library.migrate(); await library.migrate();
  assert.equal((await library.repository.list()).length, 1);
  const captured = library.bind(), record = await captured.get(manuscript.documentId);
  context.user = { uid: 'bob' };
  assert.equal((await library.repository.list()).length, 0);
  await assert.rejects(library.repository.get(manuscript.documentId), /another account/);
  record.current.metadata.title = 'Alice pending edits';
  await captured.put(record.current, record.revision);
  assert.equal((await storeFor('alice').get(manuscript.documentId)).current.metadata.title, 'Alice pending edits');
  assert.equal((await local.get(manuscript.documentId)).current.metadata.title, 'Local original');
  context.user = null;
  assert.equal((await library.repository.list()).length, 0);
  context.user = { uid: 'alice' };
  assert.equal((await library.repository.list()).length, 1);
});

test('accepting a cloud version preserves a durable local recovery and never replaces data with a failed download', async () => {
  const { resolveConflict } = await import('../../js/forge/recovery.js');
  const store = cache(), original = newManuscript('Conflict', undefined, 'My offline edits 雪');
  await store.put(original);
  const remote = structuredClone(original);
  remote.content.content[0].content[0].text = 'Cloud edits';
  const api = {
    requireUser(uid) { assert.equal(uid, 'alice'); },
    async loadProject() { throw new Error('Corrupt cloud snapshot'); },
  };
  const first = await resolveConflict({ store, api, uid: 'alice', id: original.documentId });
  const repeated = await resolveConflict({ store, api, uid: 'alice', id: original.documentId });
  assert.equal(first.remoteLoaded, false);
  assert.equal(first.recoveryId, repeated.recoveryId);
  assert.equal((await store.get(first.recoveryId)).current.content.content[0].content[0].text, 'My offline edits 雪');
  assert.equal((await store.get(original.documentId)).current.content.content[0].content[0].text, 'My offline edits 雪');
  api.loadProject = async () => ({ document: remote, project: { revision: 4 }, manifest: { snapshot: { hash: 'verified-hash' } } });
  const resolved = await resolveConflict({ store, api, uid: 'alice', id: original.documentId });
  assert.equal(resolved.remoteLoaded, true);
  assert.equal((await store.get(original.documentId)).current.content.content[0].content[0].text, 'Cloud edits');
  assert.equal((await store.get(first.recoveryId)).current.content.content[0].content[0].text, 'My offline edits 雪');
});

test('continuous edits debounce cloud writes until the two-minute checkpoint, with a five-second idle save', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const values=new Map([['sync:book',{remoteRevision:1}]]);
  let calls=0;
  const store={async getPreference(key,fallback={}){return values.get(key)??fallback;},async setPreference(key,value){values.set(key,value);},async get(){return {revision:1,deletedAt:1};}};
  const api={requireUser(){},async call(){calls++;}};
  const sync=createCloudSync({store,api,uid:'alice'});
  const settle=()=>new Promise(resolve=>setImmediate(resolve));
  try{
    sync.schedule('book');
    for(let seconds=1;seconds<120;seconds++){t.mock.timers.tick(1000);sync.schedule('book');}
    await settle();assert.equal(calls,0);
    t.mock.timers.tick(1000);await settle();assert.equal(calls,1);
    sync.schedule('book');t.mock.timers.tick(4999);await settle();assert.equal(calls,1);
    t.mock.timers.tick(1);await settle();assert.equal(calls,2);
  }finally{sync.stop();t.mock.timers.reset();}
});
