import { test, expect } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../../../backend/functions/package.json', import.meta.url));
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:13080';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:14099';
process.env.GCLOUD_PROJECT = 'demo-forgestudios';
process.env.STORAGE_EMULATOR_HOST = 'http://127.0.0.1:14199';
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const adminApp=initializeApp({projectId:'demo-forgestudios'},'scribeforge-tests');
const db=getFirestore(adminApp);
const password = 'Local-test-only-42!';
const modulePath = '/app/forge-test.js';

test.beforeAll(async () => {
  await db.doc('config/client').set({ cloudSyncEnabled: true, uploadsEnabled: true, publishingEnabled: true, socialEnabled: true, collaborationEnabled: false, messagingEnabled: false });
});
test.beforeEach(async ({ context, page }) => {
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.protocol === 'blob:' || ['localhost', '127.0.0.1'].includes(url.hostname) || url.hostname === 'apis.google.com' && route.request().resourceType() === 'script' ? route.continue() : route.abort();
  });
  await page.goto('/');
});
async function register(page) {
  const name = 'writer' + crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  if (!await page.getByRole('button', { name: 'Sign in / Create account' }).isVisible()) await page.locator('.forge-account summary').click();
  await page.getByRole('button', { name: 'Sign in / Create account' }).click();
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(name + '@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm Password', { exact: true }).fill(password);
  await page.getByLabel('Username', { exact: true }).fill(name);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'ForgeStudios account', exact: true })).toHaveCount(0);
  const choice = page.getByRole('dialog', { name: 'Choose Automatic Cloud Sync', exact: true });
  if (await choice.count()) await choice.getByRole('button', { name: 'Not now', exact: true }).click();
  return page.evaluate(async path => {
    const { account, waitForAccount } = await import(path);
    await waitForAccount();
    return { uid: account.user.uid, email: account.user.email };
  }, modulePath);
}

test('new accounts default to independent ScribeForge sync and show an upload notice before transfers', async ({ page }) => {
  const owner=await register(page);
  const settings=(await db.doc('users/'+owner.uid).get()).data().settings;
  expect(settings.scriptForgeSync.enabled).toBe(true);
  expect(settings.scribeForgeSync).toEqual({enabled:true,version:1});
  expect(await page.evaluate(async path=>{const {account}=await import(path);return account.autoSync;},modulePath)).toBe(false);
  expect((await db.collection('projects').where('ownerUid','==',owner.uid).get()).size).toBe(0);
  await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Keep local only',exact:true}).click();
  await expect.poll(async()=>(await db.doc('users/'+owner.uid).get()).get('settings.scribeForgeSync.enabled')).toBe(false);
  expect((await db.doc('users/'+owner.uid).get()).get('settings.scriptForgeSync.enabled')).toBe(true);
  await page.getByRole('button',{name:/New Story/i}).click();
  await page.getByRole('textbox',{name:'Manuscript editor'}).fill('Local writing remains available. 🪶');
  await expect(page.locator('#save-state')).toHaveText('Saved locally');
  expect((await db.collection('projects').where('ownerUid','==',owner.uid).get()).size).toBe(0);
});

test('legacy accounts choose explicitly; Not now pauses without changing either preference',async({page})=>{
  const owner=await register(page);
  await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Continue',exact:true}).click();
  const {FieldValue}=require('firebase-admin/firestore');
  await db.doc('users/'+owner.uid).update({'settings.scribeForgeSync':FieldValue.delete()});
  await page.evaluate(async path=>{const {refreshAutomaticSync}=await import(path);await refreshAutomaticSync();},modulePath);
  const choice=page.getByRole('dialog',{name:'Choose Automatic Cloud Sync',exact:true});
  await expect(choice).toBeVisible();
  await choice.getByRole('button',{name:'Not now',exact:true}).click();
  expect((await db.doc('users/'+owner.uid).get()).get('settings.scribeForgeSync')).toBeUndefined();
  expect(await page.evaluate(async path=>{const {account}=await import(path);return account.autoSync;},modulePath)).toBe(false);
  await page.locator('.forge-account summary').click();
  await page.getByRole('button',{name:'Account settings',exact:true}).click();
  const checkbox=page.getByRole('dialog',{name:'Account settings',exact:true}).getByRole('checkbox',{name:'Automatic Cloud Sync',exact:true});
  await checkbox.check();
  await expect.poll(async()=>(await db.doc('users/'+owner.uid).get()).get('settings.scribeForgeSync.enabled')).toBe(true);
  await expect(checkbox).toBeEnabled();await checkbox.uncheck();
  await expect.poll(async()=>(await db.doc('users/'+owner.uid).get()).get('settings.scribeForgeSync.enabled')).toBe(false);
  expect((await db.doc('users/'+owner.uid).get()).get('settings.scriptForgeSync.enabled')).toBe(true);
});

test('managed compressed snapshots round-trip images through authenticated Storage, revision conflicts, quotas, and tombstones', async ({ page }) => {
  let reservations=0;
  page.on('request',request=>{if(request.url().endsWith('/reserveUpload'))reservations++;});
  const owner = await register(page);
  const result = await page.evaluate(async path => {
    const { account, newManuscript, cloudStore } = await import(path);
    const document = newManuscript('Cloud fixture', undefined, 'Chapter One\nRich text 雪 😀\fLast paragraph');
    document.content.content[1].attrs.indent = 36;
    const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9WQAAAAASUVORK5CYII=';
    document.cover={layout:'wrap',background:'#49339a',backgroundImage:image,paper:.1,spine:12,bleed:9,safe:18,guides:true,elements:[{id:'art',type:'image',src:image,x:.2,y:.2,width:.4,height:.4}]};
    const api = account.api, store = cloudStore(account.user.uid);
    const first = await api.saveProject({ uid: account.user.uid, id: document.documentId, document, expectedRevision: 0, store });
    const initialManifest=JSON.parse((await api.get('projects/'+document.documentId+'/content/part-000')).text);
    const replay=await api.call('commitCompressedProject',{projectId:document.documentId,expectedRevision:first.revision-1,title:document.metadata.title,manifest:initialManifest});
    const loaded = await api.loadProject(account.user.uid, document.documentId);
    const identical = JSON.stringify(loaded.document) === JSON.stringify(document);
    const reused = await api.saveProject({ uid: account.user.uid, id: document.documentId, document, expectedRevision: first.revision, store });
    document.metadata.title = 'Renamed on this device';
    const second = await api.saveProject({ uid: account.user.uid, id: document.documentId, document, expectedRevision: reused.revision, store });
    let serverConflict;
    try{await api.call('commitCompressedProject',{projectId:document.documentId,expectedRevision:first.revision,title:'Stale server writer',manifest:initialManifest});}catch(error){serverConflict=error.code;}
    document.metadata.title = 'Stale editor must survive';
    let conflict;
    try { await api.saveProject({ uid: account.user.uid, id: document.documentId, document, expectedRevision: first.revision, store }); }
    catch (error) { conflict = error.code; }
    let quota;
    try { await api.call('reserveUpload', { kind: 'projectFile', parentId: document.documentId, slot: 'too-large', bytes: 10000001, contentType: 'application/octet-stream' }); }
    catch (error) { quota = error.code; }

    return { id: document.documentId, identical, first, replay, reused, second, conflict, serverConflict, quota };
  }, modulePath);
  expect(result.identical).toBe(true);
  expect(result.replay).toEqual(result.first);
  expect(result.serverConflict).toBe('functions/aborted');
  expect(result.reused.revision).toBe(result.first.revision);
  expect(result.second.revision).toBe(result.first.revision + 1);
  expect(result.conflict).toBe('conflict');
  expect(result.quota).toBe('functions/invalid-argument');
  expect(reservations).toBe(4); // One shared image, two snapshots and the intentionally rejected oversized upload.
  // Quota refusal must not create a reservation or charge additional bytes.
  const quotaRef=db.doc('config/quotas');await quotaRef.set({userBytes:0});
  const usageBefore=(await db.doc('uploadUsage/global').get()).get('bytes');
  try{
    expect(await page.evaluate(async({path,id})=>{const {account}=await import(path);try{await account.api.call('reserveUpload',{kind:'projectFile',parentId:id,slot:'quota-refusal',bytes:1,contentType:'application/octet-stream'});}catch(error){return error.code;}},{path:modulePath,id:result.id})).toBe('functions/resource-exhausted');
    expect((await db.doc('uploadUsage/global').get()).get('bytes')).toBe(usageBefore);
  }finally{await quotaRef.delete();}
  const managed = (await db.doc('projects/'+result.id).get()).data();
  expect(managed.compressedStorage).toBe(1);
  let records=(await db.collection('uploadRecords').where('parentId','==',result.id).get()).docs;
  expect(records.filter(item=>item.get('cleanupAt')!==undefined)).toHaveLength(1);
  const beforeBytes=(await db.doc('uploadUsage/global').get()).get('bytes');
  // Remove artwork via the real client commit, and leave one completed but
  // uncommitted upload. Only the backend owns their leases and reclamation.
  const third=await page.evaluate(async({path,id,revision})=>{
    const {account,sha256}=await import(path),api=account.api;
    const loaded=await api.loadProject(account.user.uid,id);delete loaded.document.cover;
    const saved=await api.saveProject({uid:account.user.uid,id,document:loaded.document,expectedRevision:revision});
    const bytes=new Uint8Array([1,2,3]),hash=await sha256(bytes);
    await api.upload(new Blob([bytes],{type:'application/octet-stream'}),'projectFile',id,'asset-'+hash);
    let rejected=false;
    try {await api.sdk.updateDoc(api.sdk.doc(api.db,'projects',id),{title:'Bypassed',revision:saved.revision+1,updatedAt:api.sdk.serverTimestamp()});}catch{rejected=true;}
    return {saved,rejected};
  },{path:modulePath,id:result.id,revision:result.second.revision});
  expect(third.rejected).toBe(true);
  records=(await db.collection('uploadRecords').where('parentId','==',result.id).get()).docs;
  const due=records.filter(item=>item.get('cleanupAt')!==undefined);
  expect(due).toHaveLength(4); // Two obsolete snapshots, dropped artwork, abandoned asset.
  const charged=(await db.doc('uploadUsage/global').get()).get('bytes');
  expect(charged).toBeGreaterThan(beforeBytes);
  const {createUploads}=await import('../../../../backend/functions/uploads.js');
  const {getStorage}=require('firebase-admin/storage');
  await createUploads(db,getStorage(adminApp).bucket('demo-forgestudios.appspot.com'),()=>Date.now()+7200000).cleanup();
  const reclaimed=(await db.doc('uploadUsage/global').get()).get('bytes');
  expect(charged-reclaimed).toBe(due.reduce((total,item)=>total+item.get('bytes'),0));
  const remaining=(await db.collection('uploadRecords').where('parentId','==',result.id).get()).docs;
  expect(remaining).toHaveLength(1);expect(remaining[0].get('cleanupAt')).toBeUndefined();
  expect(await page.evaluate(async({path,id})=>{const {account}=await import(path);return (await account.api.loadProject(account.user.uid,id)).document.cover;},{path:modulePath,id:result.id})).toBeUndefined();
  await page.evaluate(async({path,id,revision})=>{const {account}=await import(path);await account.api.call('deleteProject',{projectId:id,expectedRevision:revision});},{path:modulePath,id:result.id,revision:third.saved.revision});
  const tombstone = (await db.doc('projects/' + result.id).get()).data();
  expect(tombstone.deletedAt).toBeTruthy();
  expect(tombstone.app).toBe('scribeforge');
  await db.doc('accountControls/' + owner.uid).set({ state: 'suspended' });
  const suspended = await page.evaluate(async path => {
    const { account } = await import(path);
    try { await account.api.call('initializeAccount'); return false; } catch (error) { return error.code; }
  }, modulePath);
  expect(suspended).toBe('functions/permission-denied');
  await db.doc('accountControls/' + owner.uid).set({ validAfter: Math.floor(Date.now() / 1000) + 3600 });
  const revoked = await page.evaluate(async path => {
    const { account } = await import(path);
    try { await account.api.call('initializeAccount'); return false; } catch (error) { return error.code; }
  }, modulePath);
  expect(revoked).toBe('functions/permission-denied');
});

test('publishing creates and explicitly updates a book PDF while a private ungranted reader is denied', async ({ page, browser }) => {
  const owner = await register(page);
  const result = await page.evaluate(async path => {
    const { account, newManuscript, cloudStore, publishSnapshot, createManuscriptPDF } = await import(path);
    const document = newManuscript('Book publication 雪', undefined, 'Chapter One\nA preserved paragraph.\fNext page.');
    document.content.content[1].attrs.indent = 36;
    const fields = { title: document.metadata.title, description: 'Local emulator test', visibility: 'private', contentWarnings: 'None', genre: 'Literary', tags: ['test'], permissions: { downloads: false, comments: true, ratings: true } };
    const store = cloudStore(account.user.uid);
    const first = await publishSnapshot({ api: account.api, uid: account.user.uid, store, document, fields });
    document.metadata.author = 'Edited source only';
    const before = await account.api.get('publications/' + first.id);
    const second = await publishSnapshot({ api: account.api, uid: account.user.uid, store, document, fields, association: first });
    const proof = await createManuscriptPDF(document);
    const bytes = new Uint8Array(await proof.blob.arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return { first, second, before: before.revision, proof: btoa(binary), document };
  }, modulePath);
  const raster=Buffer.from(result.proof,'base64');
  await writeFile(test.info().outputPath('publication-proof.pdf'),raster);
  expect(raster.toString('latin1')).not.toMatch(/\/FontDescriptor\b/);
  await page.getByRole('dialog',{name:'Automatic Cloud Sync',exact:true}).getByRole('button',{name:'Keep local only',exact:true}).click();
  await page.locator('#import-picker').setInputFiles({name:'Publication.stf',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(result.document))});
  await expect(page.locator('.manuscript-page')).toHaveCount(2);
  await page.evaluate(()=>document.fonts.ready);
  const selectable=await page.pdf({path:test.info().outputPath('selectable-publication-proof.pdf'),preferCSSPageSize:true,printBackground:true});
  expect(selectable.toString('latin1')).toMatch(/\/FontDescriptor\b/);
  expect(selectable.toString('latin1')).toMatch(/\/ToUnicode\b/);
  await page.goto('/');
  expect(result.second.id).toBe(result.first.id);
  expect(result.before).toBe(result.first.revision);
  expect(result.second.revision).toBe(result.first.revision + 1);
  const item = (await db.doc('publications/' + result.first.id).get()).data();
  expect(item.category).toBe('book');
  expect(item.format).toBe('pdf');
  expect(item.pageCount).toBe(2);
  await page.evaluate(async path => { const { account } = await import(path); await account.api.sdk.signOut(account.api.auth); }, modulePath);
  await register(page);
  const denied = await page.evaluate(async ({ path, id }) => {
    const { account } = await import(path);
    try { await account.api.get('publications/' + id); return false; } catch { return true; }
  }, { path: modulePath, id: result.first.id });
  expect(denied).toBe(true);
  const reader = await page.evaluate(async path => {
    const {account} = await import(path);
    return {uid:account.user.uid,email:account.user.email};
  },modulePath);
  await page.evaluate(async ({path,owner,password,id,readerUid}) => {
    const {account,refreshAccount} = await import(path);
    await account.api.sdk.signInWithEmailAndPassword(account.api.auth,owner.email,password);
    await refreshAccount();
    await account.api.call('publishing',{action:'grant',publicationId:id,readerUid});
  },{path:modulePath,owner,password,id:result.first.id,readerUid:reader.uid});
  const authorized = await page.evaluate(async ({path,email,password,id}) => {
    const {account,refreshAccount} = await import(path);
    await account.api.sdk.signInWithEmailAndPassword(account.api.auth,email,password);
    await refreshAccount();
    return (await account.api.get('publications/'+id)).id;
  },{path:modulePath,email:reader.email,password,id:result.first.id});
  expect(authorized).toBe(result.first.id);
});

test('two browser devices migrate a local project, synchronize edits, and retain an offline conflict', async ({ page, context, browser }) => {
  await page.getByRole('button', { name: /New Story/i }).click();
  const editor = page.getByRole('textbox', { name: 'Manuscript editor' });
  await editor.fill('Original project to migrate.');
  await expect(page.locator('#save-state')).toHaveText('Saved locally');
  const id = new URL(page.url()).searchParams.get('id');
  await expect(editor).toHaveText('Original project to migrate.');
  await expect.poll(() => page.evaluate(async ({path,id}) => {
    const {unifiedStore} = await import(path);
    return JSON.stringify((await unifiedStore.get(id)).current.content);
  }, {path:modulePath,id})).toContain('Original project to migrate.');
  const owner = await register(page);
  await page.evaluate(async path => { const { refreshAutomaticSync } = await import(path); await refreshAutomaticSync(); }, modulePath);
  await page.getByRole('dialog', { name: 'Automatic Cloud Sync', exact: true }).getByRole('button', { name: 'Continue', exact: true }).click();
  await expect.poll(async () => {
    const content = await db.doc('projects/' + id + '/content/part-000').get();
    return content.exists;
  }, { timeout: 20000 }).toBe(true);

  // Signing in intentionally returns the anonymous editor to the unified library.
  await page.getByRole('button',{name:'Untitled Manuscript',exact:true}).click();
  await expect(editor).toHaveText('Original project to migrate.');
  const other = await browser.newContext();
  try {
    await other.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.protocol === 'blob:' || ['localhost', '127.0.0.1'].includes(url.hostname) ? route.continue() : route.abort();
    });
    const remote = await other.newPage();
    await remote.goto('http://localhost:4276/');
    await remote.locator('.forge-account summary').click();
    await remote.getByRole('button', { name: 'Sign in / Create account' }).click();
    await remote.getByLabel('Email', { exact: true }).fill(owner.email);
    await remote.getByLabel('Password', { exact: true }).fill(password);
    await remote.getByRole('button', { name: 'Sign in', exact: true }).click();
    await remote.getByRole('dialog', { name: 'Automatic Cloud Sync', exact: true }).getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(remote.getByRole('button', { name: 'Untitled Manuscript', exact: true })).toBeVisible();
    await remote.getByRole('button', { name: 'Untitled Manuscript', exact: true }).click();
    await expect(remote.getByRole('textbox', { name: 'Manuscript editor' })).toHaveText('Original project to migrate.');
    await context.setOffline(true);
    await editor.fill('Offline changes must survive.');
    await expect(page.locator('#save-state')).toHaveText('Saved locally');
    await remote.getByRole('textbox', { name: 'Manuscript editor' }).fill('Edited on the other device.');
    await expect(remote.locator('#save-state')).toHaveText('Saved locally');
    await expect.poll(async () => (await db.doc('projects/' + id).get()).data().revision, { timeout: 20000 }).toBeGreaterThan(2);
    await context.setOffline(false);
    await page.evaluate(async path => {
      const { refreshAutomaticSync, synchronizeLibrary } = await import(path);
      await refreshAutomaticSync(); await synchronizeLibrary(true);
    }, modulePath);
    await expect(page.getByRole('button', { name: /Cloud synchronization: Conflict detected/ })).toBeVisible();
    await expect(editor).toHaveText('Offline changes must survive.');
    const preserved = await page.evaluate(async ({ path, id }) => {
      const { account, cloudStore } = await import(path);
      return (await cloudStore(account.user.uid).get(id)).current.content.content[0].content[0].text;
    }, { path: modulePath, id });
    expect(preserved).toBe('Offline changes must survive.');
    await page.getByRole('button', { name: /Cloud synchronization: Conflict detected/ }).click();
    await page.getByRole('button', { name: 'Use cloud version with recovery', exact: true }).click();
    await expect(editor).toHaveText('Edited on the other device.');
    const recovery = await page.evaluate(async path => {
      const {account,cloudStore} = await import(path);
      const store=cloudStore(account.user.uid);
      for(const row of await store.list()){
        const record=await store.get(row.id);
        if(record.current.metadata.title.endsWith('(local changes)'))return record.current.content.content[0].content[0].text;
      }
    },modulePath);
    expect(recovery).toBe('Offline changes must survive.');
  } finally { await other.close(); await context.setOffline(false).catch(()=>{}); }
});

test('Google emulator sign-in supports required username setup and local account sign-out', async ({ page }) => {
  await page.locator('.forge-account summary').click();
  await page.getByRole('button', { name: 'Sign in / Create account' }).click();
  const popupPromise = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Continue with Google' }).click();
  const popup = await popupPromise;
  await popup.locator('#add-account-button').click();
  await popup.locator('#email-input').fill('google-' + crypto.randomUUID().slice(0, 10) + '@example.test');
  await popup.locator('#display-name-input').fill('Local Google Writer');
  await popup.locator('#sign-in').click();
  const username = 'google' + crypto.randomUUID().replaceAll('-', '').slice(0, 8);
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByRole('button', { name: 'Complete account setup', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'ForgeStudios account', exact: true })).toHaveCount(0);
  const provider = await page.evaluate(async path => {
    const { account } = await import(path);
    return account.user.providerData[0].providerId;
  }, modulePath);
  expect(provider).toBe('google.com');
});
