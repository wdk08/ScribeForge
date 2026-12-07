import {account} from './forge-account.js';
import {cloudStore} from './sync.js';
import {requireAccount,dialog,h,button,field,busy,external} from './forge-ui.js';
const newId = () => crypto.randomUUID();
import {createManuscriptPDF} from './pdf.js';
import {publicationURL} from './forge-config.js';

export async function compressCover(file) {
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20000000)throw new Error('Choose a JPEG, PNG, or WebP cover under 20 MB.');
 const image=await createImageBitmap(file),scale=Math.min(1,1200/Math.max(image.width,image.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*scale));canvas.height=Math.max(1,Math.round(image.height*scale));
 const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);image.close();
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.84));
 if(!blob||blob.size>2000000)throw new Error('The compressed cover exceeds 2 MB.');return blob;
}
export function readerPicker(api,epoch) {
 const selected=new Map(),root=h('section',{class:'forge-stack'}),query=h('input',{type:'search',placeholder:'Search username or display name','aria-label':'Find readers'}),scope=h('select',{'aria-label':'Reader group'}),fieldControl=h('select',{'aria-label':'Search by'}),list=h('div',{class:'forge-readers'}),picked=h('div'),status=h('p',{role:'status'});
 for(const [value,label]of [['all','Search all'],['followers','Followers'],['following','Following'],['mutual','Mutual followers']])scope.append(h('option',{value},label));
 for(const [value,label]of [['username','Username'],['displayName','Display name']])fieldControl.append(h('option',{value},label));
 let generation=0,cursor,otherCursor,first=true,otherSeen=new Set(),seen=new Map(),timer;
 const more=button('Load more',()=>load(false));more.hidden=true;
 const drawPicked=()=>picked.replaceChildren(...[...selected.values()].map(person=>button('Remove '+person.displayName,()=>{selected.delete(person.uid);drawPicked();})));
 async function load(reset) {
  const token=++generation;
  if(reset){cursor=null;otherCursor=null;first=true;list.replaceChildren();seen.clear();otherSeen.clear();}
  if(!query.value.trim()&&scope.value==='all'){status.textContent='Enter a name to search.';more.hidden=true;return;}
  const args={prefix:query.value.trim(),field:fieldControl.value,scope:scope.value==='mutual'?'followers':scope.value,limit:20,cursor};
  try {
   const result=!first&&!cursor?{items:[],cursor:null}:await api.call('profileSearch',args);
   let other;
   if(scope.value==='mutual')other=!first&&!otherCursor?{items:[],cursor:null}:await api.call('profileSearch',{...args,scope:'following',cursor:otherCursor});
   if(token!==generation||epoch!==account.epoch)return;
   cursor=result.cursor;otherCursor=other?.cursor;first=false;
   for(const person of result.items)seen.set(person.uid,person);
   for(const person of other?.items??[])otherSeen.add(person.uid);
   list.replaceChildren();
   for(const person of seen.values())if(scope.value!=='mutual'||otherSeen.has(person.uid)){
    const entry=h('div',{class:'forge-reader'}),name=person.displayName||person.username;
    entry.append(button(name+' · @'+person.username+(person.official===true?' ✓':''),()=>{
     if(selected.size>=10&&!selected.has(person.uid)){status.textContent='Choose up to ten readers at a time.';return;}
     selected.set(person.uid,{...person,displayName:name});drawPicked();
    }));list.append(entry);
    if(person.pictureFileId)void api.managed(person.pictureFileId).then(blob=>{
     if(token!==generation||epoch!==account.epoch)return;const url=URL.createObjectURL(blob),img=h('img',{src:url,alt:'',width:32,height:32});entry.prepend(img);img.onload=()=>URL.revokeObjectURL(url);
    }).catch(()=>{});
   }
   more.hidden=!cursor&&!otherCursor;status.textContent=list.childElementCount?'':'No matching readers on this page.';
  }catch(error){status.textContent=error.message;}
 }
 const search=()=>{clearTimeout(timer);timer=setTimeout(()=>load(true),300);};
 query.addEventListener('input',search);scope.addEventListener('change',()=>load(true));fieldControl.addEventListener('change',search);
 root.append(h('h2',{},'Private readers'),scope,fieldControl,query,list,more,picked,status);
 return {root,values:()=>[...selected.values()],cancel:()=>{generation++;clearTimeout(timer);}};
}

export async function publishSnapshot({api,uid,store,document,fields,cover=null,association=null,separate=false,readers=[],status=()=>{}}) {
 api.requireUser(uid);
 const flags=await api.flags();if(!flags.publishingEnabled||!flags.uploadsEnabled)throw new Error('Publishing or uploads are currently disabled. Your manuscript stays local.');
 const coverDigest=cover?[...new Uint8Array(await crypto.subtle.digest('SHA-256',await cover.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join(''):null;
 const signature=JSON.stringify({document,fields,coverDigest,association:separate?null:association,readers:readers.map(p=>p.uid)});
 const key='publication-operation:'+document.documentId;
 let op=await store.getPreference(key,null),preparedPDF;
 if(op&&!op.complete&&op.signature!==signature)throw new Error('A previous publication is unfinished. Resume its saved snapshot before changing the publication.');
 if(!op||op.signature!==signature||op.complete){
  status('Generating manuscript PDF…');preparedPDF=await createManuscriptPDF(document);
  if(preparedPDF.blob.size>10000000||preparedPDF.pages>300)throw new Error('Publishing supports PDFs up to 10 MB and 300 pages. Local export remains available.');
  op={signature,id:!separate&&association?association.id:newId(),requestId:newId(),slot:newId(),prepared:!!(!separate&&association),updating:!!(!separate&&association),expectedRevision:!separate?association?.revision:undefined,document:structuredClone(document),fields:structuredClone(fields),cover,readers:readers.map(p=>p.uid),granted:[]};await store.setPreference(key,op);}
 const save=()=>store.setPreference(key,op);
 if(!op.prepared){status('Preparing private publication…');await api.call('publishing',{action:'preparePdf',publicationId:op.id,title:fields.title,category:'book'});op.prepared=true;await save();}
 if(!op.pdfFileId){
  status('Generating manuscript PDF…');const {blob,pages}=preparedPDF??await createManuscriptPDF(op.document);
  if(blob.size>10000000||pages>300)throw new Error('Publishing supports PDFs up to 10 MB and 300 pages. Local export remains available.');
  api.requireUser(uid);op.pdfFileId=await api.upload(blob,'publicationPdf',op.id,op.slot,status);await save();
 }
 if(op.cover&&!op.coverFileId){api.requireUser(uid);op.coverFileId=await api.upload(op.cover,'publicationCover',op.id,undefined,status);await save();}
 if(!op.result){
  api.requireUser(uid);status('Saving publication…');
  op.result=await api.call('publishing',{...op.fields,action:op.updating?'update':'publish',publicationId:op.id,requestId:op.requestId,expectedRevision:op.expectedRevision,category:'book',pdfFileId:op.pdfFileId,coverFileId:op.coverFileId});await save();
 }
 // Persist the association before granting, so a partial reader failure cannot create a duplicate.
 const result={id:op.id,revision:op.result.revision};await store.setPreference('publication:'+document.documentId,result);
 if(op.fields.visibility==='private')for(const readerUid of op.readers)if(!op.granted.includes(readerUid)){
  api.requireUser(uid);status('Granting private reader access…');await api.call('publishing',{action:'grant',publicationId:op.id,readerUid});op.granted.push(readerUid);await save();
 }
 op.complete=true;await save();return result;
}
export async function publishingDialog(getDocument) {
 await requireAccount();const api=account.api,uid=account.user.uid,epoch=account.epoch,doc=structuredClone(getDocument()),store=cloudStore(uid);
 const association=await store.getPreference('publication:'+doc.documentId,null);
 let existing=association?await api.get('publications/'+association.id):null;
 if(existing?.ownerUid!==uid)existing=null;
 if(epoch!==account.epoch)throw new Error('The signed-in account changed.');
 const modal=dialog(existing?'Update manuscript publication':'Publish manuscript');
 const pending=await store.getPreference('publication-operation:'+doc.documentId,null);
 if(pending&&!pending.complete){
  modal.body.append(h('p',{},'A publication operation is unfinished. Resume the saved snapshot to avoid publishing it twice.'),button('Resume publication',event=>busy(event.currentTarget,modal.status,async()=>{
   const result=await publishSnapshot({api,uid,store,document:pending.document,fields:pending.fields,cover:pending.cover,association:pending.updating?{id:pending.id,revision:pending.expectedRevision}:null,readers:pending.readers.map(uid=>({uid})),status:text=>{modal.status.textContent=text;}});
   modal.body.replaceChildren(h('p',{},'Publication saved.'),button('View on ForgeStudios',()=>external(publicationURL(result.id))));
  })));
  observeAccountClose(modal,epoch);return;
 }

 const title=h('input',{value:existing?.title??doc.metadata.title,required:true,maxLength:160});
 const description=h('textarea',{value:existing?.description??'',maxLength:3000,rows:4}),warnings=h('input',{value:existing?.contentWarnings??'',maxLength:240}),genre=h('input',{value:existing?.genre??'',maxLength:40}),tags=h('input',{value:existing?.tags?.join(', ')??''}),cover=h('input',{type:'file',accept:'image/png,image/jpeg,image/webp'});
 const visibility=h('select');visibility.append(h('option',{value:'private'},'Private'),h('option',{value:'public'},'Public'));visibility.value=existing?.visibility==='public'?'public':'private';
 const check=(text,checked)=>{const input=h('input',{type:'checkbox',checked});return {input,label:field(text,input)};};
 const downloads=check('Allow downloads',existing?.permissions?.downloads===true),comments=check('Allow comments',existing?.permissions?.comments!==false),ratings=check('Allow ratings and reviews',existing?.permissions?.ratings!==false),separate=check('Create a separate publication',false),keep=check('Keep the previous PDF version (counts toward quota)',false);
 const picker=readerPicker(api,epoch);picker.root.hidden=visibility.value!=='private';visibility.addEventListener('change',()=>{picker.root.hidden=visibility.value!=='private';});
 const form=h('form',{class:'forge-stack'}),submit=h('button',{type:'submit'},existing?'Update publication':'Publish');
 form.append(field('Title',title),field('Description',description),field('Cover image',cover),field('Genre',genre),field('Tags (up to eight, comma separated)',tags),field('Content warnings',warnings),h('p',{},'Category · Book'),field('Visibility',visibility),picker.root,downloads.label,comments.label,ratings.label);
 if(existing)form.append(separate.label,keep.label,button('Manage existing readers',()=>manageReaders(api,existing.id,epoch)));
 form.append(submit);modal.body.append(form);
 form.addEventListener('submit',event=>{event.preventDefault();void busy(submit,modal.status,async()=>{
  if(epoch!==account.epoch)throw new Error('The signed-in account changed. Reopen Publish.');
  const list=tags.value.split(',').map(x=>x.trim()).filter(Boolean);if(list.length>8||list.some(x=>x.length>32))throw new Error('Use up to eight tags of 32 characters each.');
  if(!title.value.trim())throw new Error('Enter a publication title.');
  const image=cover.files[0]?await compressCover(cover.files[0]):null;
  const result=await publishSnapshot({api,uid,store,document:doc,association:existing?{id:existing.id,revision:existing.revision}:null,separate:separate.input.checked,cover:image,readers:picker.values(),fields:{title:title.value.trim(),description:description.value,genre:genre.value,tags:list,contentWarnings:warnings.value,visibility:visibility.value,permissions:{downloads:downloads.input.checked,comments:comments.input.checked,ratings:ratings.input.checked},keepPrevious:keep.input.checked},status:text=>{modal.status.textContent=text;}});
  form.hidden=true;modal.body.append(h('p',{},'Publication saved.'),button('View on ForgeStudios',()=>external(publicationURL(result.id))));
 });});
 modal.element.addEventListener('close',()=>picker.cancel(),{once:true});
 observeAccountClose(modal,epoch);
}
function observeAccountClose(modal,epoch) {
 const listener=()=>{if(epoch!==account.epoch)modal.element.close();};
 // No credentials or publication details survive an account transition in the UI.
 import('./forge-account.js').then(({observeAccount})=>{const unsubscribe=observeAccount(listener);modal.element.addEventListener('close',unsubscribe,{once:true});});
}
async function manageReaders(api,id,epoch) {
 const modal=dialog('Manage private readers'),list=h('div'),picker=readerPicker(api,epoch);let cursor;
 const load=async()=>{
  const result=await api.page(`publications/${id}/allowedReaders`,[],cursor,10);cursor=result.cursor;
  for(const grant of result.items){const person=await api.get('profiles/'+grant.id);if(epoch!==account.epoch)return;
   const row=h('div',{class:'forge-reader'},person?.displayName??'Unavailable account');row.append(button('Revoke access',event=>busy(event.currentTarget,modal.status,async()=>{await api.call('publishing',{action:'revoke',publicationId:id,readerUid:grant.id});row.remove();})));list.append(row);
  }
  more.hidden=!cursor;
 };
 const more=button('Load more',event=>busy(event.currentTarget,modal.status,load));
 modal.body.append(list,more,picker.root,button('Grant selected readers',event=>busy(event.currentTarget,modal.status,async()=>{
  for(const person of picker.values())await api.call('publishing',{action:'grant',publicationId:id,readerUid:person.uid});list.replaceChildren();cursor=null;await load();
 })));
 await load();observeAccountClose(modal,epoch);modal.element.addEventListener('close',picker.cancel,{once:true});
}
