import { packProject, unpackProject, validateManifest, sha256 } from './codec.js';
import {isDesktop} from './desktop.js';
import {forgeEnvironment} from './forge-config.js';
let pending;
export async function forgeAPI() {
 if(!pending)pending=initialize().catch(error=>{pending=null;throw error;});
 return pending;
}
async function initialize() {
 const sdk=await import('./sdk.js');
 const environment=forgeEnvironment(),app=sdk.initializeApp(environment.config,'scribeforge-'+environment.mode);
 const auth=isDesktop()?sdk.initializeAuth(app,{persistence:[sdk.indexedDBLocalPersistence,sdk.browserLocalPersistence,sdk.inMemoryPersistence]}):sdk.getAuth(app);
 const db=sdk.getFirestore(app),functions=sdk.getFunctions(app,'us-central1');
 if(environment.emulator) {
  sdk.connectAuthEmulator(auth,`http://127.0.0.1:${environment.ports.auth}`,{disableWarnings:true});
  sdk.connectFirestoreEmulator(db,'127.0.0.1',environment.ports.firestore);
  sdk.connectFunctionsEmulator(functions,'127.0.0.1',environment.ports.functions);
 }
 // Lite Firestore avoids a persistent private read cache and background listeners.
 const call=async(name,data={})=>(await sdk.httpsCallable(functions,name)(JSON.parse(JSON.stringify(data)))).data;
 const get=async path=>{const snap=await sdk.getDoc(sdk.doc(db,path));return snap.exists()?{...snap.data(),id:snap.id}:null;};
 const page=async(path,filters=[],cursor=null,size=20)=>{
  const constraints=[...filters,...(cursor?[sdk.startAfter(cursor)]:[]),sdk.limit(Math.min(50,size))];
  const result=await sdk.getDocs(sdk.query(sdk.collection(db,path),...constraints));
  return {items:result.docs.map(s=>({...s.data(),id:s.id})),cursor:result.size===Math.min(50,size)?result.docs.at(-1):null};
 };
 let flagCache,settingsCache,settingsReadGeneration=0;
 const flags=async(force=false)=>{if(force||!flagCache||flagCache.until<Date.now())flagCache={value:await get('config/client')??{},until:Date.now()+60000};return flagCache.value;};
 const requireUser=uid=>{if(!auth.currentUser||auth.currentUser.uid!==uid)throw new Error('Sign in to the account that owns this cloud project.');};
 const cloudSettings=async(force=false)=>{
  const uid=auth.currentUser?.uid;requireUser(uid);
  if(force||!settingsCache||settingsCache.uid!==uid||settingsCache.until<Date.now()){
   const generation=++settingsReadGeneration;let value=await get('users/'+uid);
   if(!value){await call('initializeAccount');value=await get('users/'+uid);}
   requireUser(uid);if(generation===settingsReadGeneration)settingsCache={uid,until:Date.now()+60000,value};return value;
  }
  return settingsCache.value;
 };
 const setScribeForgeSync=async(enabled,{resolveLegacy=false}={})=>{
  const uid=auth.currentUser?.uid;requireUser(uid);
  ++settingsReadGeneration;settingsCache=null;
  try{const preference=await call('setScribeForgeSync',{enabled,...(resolveLegacy?{resolveLegacy:true}:{})});requireUser(uid);return preference;}catch(error){
   if(error.code==='functions/not-found')throw Object.assign(new Error('ScribeForge cloud sync needs a backend update. Your local manuscripts are preserved.'),{code:error.code});
   throw error;
  }finally{++settingsReadGeneration;settingsCache=null;}
 };
 const createProject=async(uid,id,title)=>{
  requireUser(uid);
  const ref=sdk.doc(db,'projects',id),stamp=sdk.serverTimestamp();
  try{
   // Existing rules intentionally deny reads of nonexistent private projects.
   // A revision-1 write can create a new ID but cannot overwrite an existing project.
   await sdk.setDoc(ref,{ownerUid:uid,app:'scribeforge',title,schemaVersion:1,revision:1,createdAt:stamp,updatedAt:stamp});
   return 1;
  }catch(error){
   requireUser(uid);
   const existing=await get('projects/'+id);
   if(!existing||existing.ownerUid!==uid||existing.app!=='scribeforge'||existing.deletedAt)throw error;
   return existing.revision;
  }
 };
 const readManifest=async(uid,id)=>{
  requireUser(uid);
  for(let attempt=0;attempt<3;attempt++){
   const before=await get('projects/'+id);
   if(!before||before.ownerUid!==uid||before.app!=='scribeforge'||before.deletedAt)throw new Error('Cloud manuscript is unavailable.');
   const content=await get('projects/'+id+'/content/part-000');
   const after=await get('projects/'+id);
   requireUser(uid);
   if(after?.revision!==before.revision)continue;
   return {project:after,manifest:content?validateManifest(JSON.parse(content.text)):null};
  }
  throw new Error('The cloud manuscript is changing. Try again.');
 };
 const saveProject=async({uid,id,document,expectedRevision,packedSnapshot})=>{
  requireUser(uid);
  if(!(await flags()).cloudSyncEnabled||!(await flags()).uploadsEnabled)throw new Error('Cloud saving is currently disabled. Changes remain saved locally.');
  const preference=(await cloudSettings(true))?.settings?.scribeForgeSync;
  if(preference?.version!==1||preference.enabled!==true)throw new Error('ScribeForge Automatic Cloud Sync is paused or unavailable.');
  const title=document.metadata.title;
  if(!title.trim()||title.length>160)throw new Error('Cloud manuscript titles must contain 1–160 characters.');
  const packed=packedSnapshot??await packProject(document);
  requireUser(uid);
  let previous;
  try{previous=await get('projects/'+id);}catch(error){
   if(expectedRevision!==0||error.code!=='permission-denied')throw error;
  }
  if(previous?.deletedAt)throw Object.assign(new Error('The cloud manuscript was deleted. Recover your local edits as a new manuscript.'),{code:'conflict'});
  let revision=expectedRevision;
  if(!previous&&expectedRevision===0)revision=await createProject(uid,id,title);
  else if(previous?.ownerUid!==uid||previous?.app!=='scribeforge')throw new Error('Cloud manuscript is unavailable.');
  else if(expectedRevision===0){
   const pending=await readManifest(uid,id);
   if(pending.manifest&&pending.manifest.snapshot.hash!==packed.hash)throw Object.assign(new Error('The cloud manuscript changed.'),{code:'conflict'});
   revision=pending.project.revision;
  }
  let base=await readManifest(uid,id);
  // A lost response from an already committed snapshot is an idempotent success.
  if(base.manifest?.snapshot.hash===packed.hash)return {revision:base.project.revision,hash:packed.hash};
  if(base.project.revision!==revision)throw Object.assign(new Error('The cloud manuscript changed. Both versions have been preserved.'),{code:'conflict'});
  const descriptors=[];
  for(const asset of packed.assets){
   requireUser(uid);
   const reusable=base.manifest?.assets.find(item=>item.hash===asset.hash);
   const fileId=reusable?.fileId??await upload(new Blob([asset.bytes],{type:'application/octet-stream'}),'projectFile',id,'asset-'+asset.hash);
   descriptors.push({fileId,hash:asset.hash,bytes:asset.bytes.length,mime:asset.mime});
  }
  requireUser(uid);
  const snapshotId=await upload(new Blob([packed.bytes],{type:'application/octet-stream'}),'projectFile',id,'snapshot-'+packed.hash);
  const manifest={format:'scribeforge-cloud-manifest',version:1,snapshot:{fileId:snapshotId,hash:packed.hash,bytes:packed.bytes.length,expandedBytes:packed.expandedBytes},assets:descriptors};
  validateManifest(manifest);
  // The backend atomically validates ownership, revision, asset integrity and quota,
  // commits the manifest, and retains/reclaims referenced/abandoned immutable slots.
  requireUser(uid);
  const result=await call('commitCompressedProject',{projectId:id,expectedRevision:revision,title,manifest});
  requireUser(uid);
  if(result.hash!==packed.hash||!Number.isSafeInteger(result.revision)||result.revision<revision)throw new Error('Invalid cloud commit response. Your local manuscript is preserved.');
  return result;
 };
 const loadProject=async(uid,id)=>{
  const before=await readManifest(uid,id);
  if(!before.manifest)return {...before,document:null};
  const document=await unpackProject(before.manifest,async item=>{
   requireUser(uid);
   const blob=await managed(item.fileId,item.bytes);
   requireUser(uid);
   return new Uint8Array(await blob.arrayBuffer());
  });
  const after=await get('projects/'+id);requireUser(uid);
  if(after?.revision!==before.project.revision||after.deletedAt)throw Object.assign(new Error('The cloud project changed during download. Retry.'),{code:'unavailable'});
  return {...before,document};
 };
 async function upload(blob,kind,parentId,slot,status=()=>{}) {
  const uid=auth.currentUser?.uid;requireUser(uid);
  const digest=await sha256(await blob.arrayBuffer());
  status('Reserving upload…');
  const reservation=await call('reserveUpload',{kind,parentId,slot,bytes:blob.size,contentType:blob.type,sha256:digest,...(kind==='projectFile'&&/^(asset|snapshot)-[a-f0-9]{64}$/.test(slot)?{managedManifest:true}:{})});
  requireUser(uid);
  if(!reservation.reused){
   const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
   requireUser(uid);status('Uploading…');await call('uploadReserved',{reservationId:reservation.reservationId,data});
  }
  requireUser(uid);return reservation.fileId;
 }
 const base=environment.functionsBase;
 const managed=async (fileId,maxBytes=10000000)=>{
  const user=auth.currentUser;if(!user)throw new Error('Sign in to load this file.');
  const response=await fetch(base+'downloadManaged?fileId='+encodeURIComponent(fileId),{cache:'no-store',headers:{Authorization:'Bearer '+await user.getIdToken()}});
  requireUser(user.uid);if(!response.ok)throw new Error('The file is unavailable.');const reader=response.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes)throw new Error('The managed file exceeds its expected size.');chunks.push(value);}}finally{await reader.cancel();}
  requireUser(user.uid);return new Blob(chunks,{type:response.headers.get('Content-Type')??'application/octet-stream'});
 };
 return {sdk,auth,db,environment,call,get,page,flags,cloudSettings,setScribeForgeSync,saveProject,loadProject,upload,managed,requireUser,clear:()=>{flagCache=null;settingsCache=null;++settingsReadGeneration;}};
}
