import {account,initializeAccount,observeAccount,refreshAccount,registerAccount,googleSignIn,waitForAccount,setAutomaticSync,refreshAutomaticSync,acknowledgeSyncNotice,deferSyncChoice} from './forge-account.js';
import {forgeEnvironment,forgeOrigin,profileURL} from './forge-config.js';
import {isDesktop,invokeDesktop} from './desktop.js';
export function h(tag,attrs={},...children) {
 const node=document.createElement(tag);
 for(const [key,value] of Object.entries(attrs)) {
  if(key==='onclick')node.addEventListener('click',value);
  else if(key==='class')node.className=value;
  else if(key in node)node[key]=value;
  else node.setAttribute(key,String(value));
 }
 node.append(...children.filter(x=>x!==null&&x!==undefined&&x!==false));return node;
}
export const button=(label,click)=>h('button',{type:'button',onclick:click},label);
export const field=(label,node)=>h('label',{},label,node);
export function dialog(title) {
 const element=h('dialog',{class:'forge-dialog','aria-label':title,'data-account-owner':account.user?.uid??''}),body=h('div',{class:'forge-stack'}),status=h('p',{role:'status'});
 element.append(h('h1',{},title),body,status,button('Close',()=>element.close()));
 element.addEventListener('close',()=>element.remove());document.body.append(element);element.showModal();
 return {element,body,status};
}
export async function busy(control,status,task) {
 control.disabled=true;status.textContent='Working…';
 try{const value=await task();status.textContent=typeof value==='string'?value:'';return value;}
 catch(error){status.textContent=error.message;return null;}
 finally{control.disabled=false;}
}
export function external(url) {
 if(isDesktop())return invokeDesktop('desktop_forge',{action:'open-external',body:{url}}).catch(error=>alert(error.message));
 window.open(url,'_blank','noopener,noreferrer');
}
export async function requireAccount() {
 await waitForAccount();
 if(account.user&&account.profile)return account;
 return authDialog();
}
function passwordField(label,name,autocomplete) {
 const id='forge-'+crypto.randomUUID(),input=h('input',{id,name,type:'password',required:true,autocomplete,autocapitalize:'off',spellcheck:false});
 const toggle=button('Show',()=>{const visible=input.type==='password';input.type=visible?'text':'password';toggle.textContent=visible?'Hide':'Show';toggle.setAttribute('aria-label',(visible?'Hide ':'Show ')+label.toLowerCase());toggle.setAttribute('aria-pressed',String(visible));});
 toggle.setAttribute('aria-label','Show '+label.toLowerCase());toggle.setAttribute('aria-controls',id);toggle.setAttribute('aria-pressed','false');
 return {input,node:h('div',{class:'forge-password-field'},h('label',{htmlFor:id},label),h('div',{class:'forge-password-control'},input,toggle))};
}
export function authDialog() {
 const modal=dialog('ForgeStudios account'),googleCancellation=new AbortController();
 modal.element.addEventListener('close',()=>googleCancellation.abort(),{once:true});
 return new Promise((resolve,reject)=>{
  let complete=false;
  const unsubscribe=observeAccount(()=>{if(account.user&&account.profile){complete=true;unsubscribe();modal.element.close();resolve(account);}});
  modal.element.addEventListener('close',()=>{unsubscribe();if(!complete)reject(new Error('Sign-in cancelled.'));},{once:true});
  function render(mode='signin') {
   modal.body.replaceChildren();modal.status.textContent='';
   const email=h('input',{name:'email',type:'email',required:true,autocomplete:mode==='signin'?'username':'email'}),passwordControl=passwordField('Password','password',mode==='register'?'new-password':'current-password'),password=passwordControl.input,confirmation=passwordField('Confirm Password','confirm-password','new-password');
   const passwordError=h('span',{id:password.id+'-error',class:'forge-field-error','aria-live':'polite'}),confirmError=h('span',{id:confirmation.input.id+'-error',class:'forge-field-error','aria-live':'polite'});
   password.setAttribute('aria-describedby',passwordError.id);confirmation.input.setAttribute('aria-describedby',confirmError.id);
   function validatePasswords(force=false){
    const missing=force&&!password.value,short=mode==='register'&&password.value.length>0&&password.value.length<6;
    const mismatch=mode==='register'&&confirmation.input.value!==password.value;
    passwordError.textContent=missing?'Enter your password.':short?'Use at least 6 characters.':'';password.setAttribute('aria-invalid',String(missing||short));
    confirmError.textContent=mismatch&&(force||confirmation.input.value)?'Passwords do not match.':force&&!confirmation.input.value?'Confirm your password.':'';
    confirmation.input.setCustomValidity(mismatch?'Passwords do not match.':'');confirmation.input.setAttribute('aria-invalid',String(Boolean(confirmError.textContent)));
    return !missing&&!short&&!mismatch;
   }
   for(const input of [password,confirmation.input]){input.addEventListener('input',()=>validatePasswords());input.addEventListener('change',()=>validatePasswords());input.addEventListener('invalid',()=>validatePasswords(true));}
   const username=h('input',{required:true,pattern:'[A-Za-z0-9_]{3,24}',minLength:3,maxLength:24,autocomplete:'username'}),displayName=h('input',{maxLength:80});
   const form=h('form',{class:'forge-stack'});
   const setup=account.user&&!account.profile;
   if(setup){form.append(h('p',{},'Choose a unique username to finish your account. Your username is permanent.'));
    if(account.error){modal.status.textContent='Profile unavailable. '+account.error.message;modal.body.append(button('Retry profile',event=>busy(event.currentTarget,modal.status,async()=>{await refreshAccount();render();})));return;}}
   else form.append(field('Email',email));
   if(!setup&&mode!=='reset'){if(mode==='register')password.minLength=6;passwordControl.node.append(passwordError);form.append(passwordControl.node);if(mode==='register'){confirmation.node.append(confirmError);form.append(confirmation.node);}}
   if(setup||mode==='register')form.append(field('Username',username),field('Display name (optional)',displayName));
   const submit=h('button',{type:'submit'},setup?'Complete account setup':mode==='register'?'Create account':mode==='reset'?'Send recovery email':'Sign in');form.append(submit);
   form.addEventListener('submit',event=>{event.preventDefault();if(!setup&&mode==='register'&&!validatePasswords(true)){confirmation.input.focus();return;}void busy(submit,modal.status,async()=>{
    const api=account.api;
    if(setup){await api.call('completeAccountSetup',{username:username.value,displayName:displayName.value});await refreshAccount();}
    else if(mode==='register'){await registerAccount(email.value,password.value,{username:username.value,displayName:displayName.value});await refreshAccount();}
    else if(mode==='reset'){await api.sdk.sendPasswordResetEmail(api.auth,email.value);return 'Check your email for a recovery link.';}
    else {await api.sdk.signInWithEmailAndPassword(api.auth,email.value,password.value);await refreshAccount();}
    if(!account.profile)render();
   });});modal.body.append(form,h('p',{},'Automatic Cloud Sync can upload existing local manuscripts to your account. You will see the upload notice and any required choice before uploads begin.'));
   if(!setup){
    const google=button('Preparing Google sign-in…',event=>busy(event.currentTarget,modal.status,async()=>{await googleSignIn({signal:googleCancellation.signal});await refreshAccount();if(!account.profile)render();}));google.disabled=true;
    void waitForAccount().then(()=>{if(google.isConnected&&!googleCancellation.signal.aborted){google.textContent='Continue with Google';google.disabled=false;}}).catch(error=>{modal.status.textContent='Could not prepare Google sign-in: '+error.message;});
    modal.body.append(google,button(mode==='register'?'Sign in':'Create account',()=>render(mode==='register'?'signin':'register')),button('Forgot password?',()=>render('reset')));
   }
  }
  render();
 });
}
function settings() {
 const modal=dialog('Account settings'),user=account.user,epoch=account.epoch;
 const name=h('input',{value:account.profile?.displayName??'',maxLength:80});
 const cloud=h('input',{type:'checkbox',disabled:true});
 modal.body.append(field('Automatic Cloud Sync',cloud),h('p',{},'When enabled, existing local manuscripts and new edits upload automatically to your account. Turning this off keeps local and cloud copies.'));
 void refreshAutomaticSync().then(()=>{if(epoch!==account.epoch)return;if(account.error)throw account.error;cloud.checked=account.syncPreference?.enabled===true;cloud.disabled=false;if(account.syncChoiceRequired)modal.body.append(button('Keep local only',event=>busy(event.currentTarget,modal.status,()=>setAutomaticSync(false,{resolveLegacy:true,noticeShown:true}))));if(account.autoSyncNotice)modal.body.append(button('Start automatic sync',event=>busy(event.currentTarget,modal.status,()=>acknowledgeSyncNotice(user.uid,epoch))));}).catch(error=>{modal.status.textContent=error.message;});
 cloud.addEventListener('change',()=>{
  void busy(cloud,modal.status,async()=>{
   if(epoch!==account.epoch)throw new Error('The account changed. Reopen settings.');
   const requested=cloud.checked;
   const preference=await setAutomaticSync(requested,{resolveLegacy:!account.syncPreference,noticeShown:requested});
   return preference.enabled!==requested?'The saved choice from another device was kept. You can change it here.':'';
  }).finally(()=>{cloud.checked=account.syncPreference?.enabled===true;});
 });

 modal.body.append(h('p',{},'@'+account.profile.username),field('Display name',name),button('Save display name',event=>busy(event.currentTarget,modal.status,async()=>{
  account.api.requireUser(user.uid);await account.api.call('updateProfile',{displayName:name.value});if(epoch===account.epoch)await refreshAccount();
 })),h('p',{},user.emailVerified?'Email verified':'Email verification pending'),button('Send verification email',event=>busy(event.currentTarget,modal.status,async()=>{await account.api.sdk.sendEmailVerification(user);return 'Verification email sent.';})),button('Reset password',event=>busy(event.currentTarget,modal.status,async()=>{await account.api.sdk.sendPasswordResetEmail(account.api.auth,user.email);return 'Password recovery email sent.';})));
}
export function setupAccountMenu() {
 const target=document.querySelector('.header-actions')??document.querySelector('.library-header')??document.querySelector('header');
 if(!target)return;
 const menu=h('details',{class:'forge-account'}),summary=h('summary',{},'Sign in'),content=h('div',{class:'forge-account-options'});
 menu.append(summary,content);target.append(menu);
 menu.addEventListener('click',event=>{if(event.target.closest('button'))menu.open=false;});
 document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))menu.open=false;});
 document.addEventListener('keydown',event=>{if(event.key==='Escape')menu.open=false;});
 const render=()=>{
  for(const modal of document.querySelectorAll('.forge-dialog[data-account-owner]'))if(modal.dataset.accountOwner&&modal.dataset.accountOwner!==account.user?.uid&&modal.getAttribute('aria-label')!=='ForgeStudios account'){modal.close();modal.remove();}
  const onboarding=document.querySelector('.forge-sync-onboarding');
  const mode=account.syncChoiceRequired?'choice':account.autoSyncNotice?'notice':null;
  if(onboarding&&(!mode||onboarding.dataset.mode!==mode)){onboarding.close();onboarding.remove();}
  if(mode&&!document.querySelector('.forge-sync-onboarding')&&!document.querySelector('dialog[aria-label="Account settings"]')){
   const uid=account.user.uid,epoch=account.epoch;
   const notice=dialog(mode==='choice'?'Choose Automatic Cloud Sync':'Automatic Cloud Sync');notice.element.classList.add('forge-sync-onboarding');notice.element.dataset.mode=mode;
   notice.body.append(h('p',{},'Enabling Automatic Cloud Sync uploads existing local manuscripts and new edits to this account. Local recovery stays on this device. This setting does not change other Forge apps.'));
   if(mode==='choice'){
    notice.body.append(button('Enable automatic sync',event=>busy(event.currentTarget,notice.status,async()=>{await setAutomaticSync(true,{resolveLegacy:true,noticeShown:true});notice.element.close();})),button('Keep local only',event=>busy(event.currentTarget,notice.status,async()=>{await setAutomaticSync(false,{resolveLegacy:true,noticeShown:true});notice.element.close();})));
    const defer=async()=>{await deferSyncChoice(uid,epoch);notice.element.close();};
    notice.element.lastElementChild.replaceWith(button('Not now',()=>void defer().catch(error=>{notice.status.textContent=error.message;})));
    notice.element.addEventListener('cancel',event=>{event.preventDefault();void defer().catch(error=>{notice.status.textContent=error.message;});});
   }else{
    notice.body.append(button('Keep local only',event=>busy(event.currentTarget,notice.status,async()=>{await setAutomaticSync(false,{noticeShown:true});notice.element.close();})));
    notice.element.lastElementChild.textContent='Continue';
    notice.element.addEventListener('close',()=>{void acknowledgeSyncNotice(uid,epoch).catch(error=>{account.error=error;});},{once:true});
   }
  }
  summary.textContent=account.user?(account.profile?.displayName??'Account'):'Sign in';content.replaceChildren();
  if(!account.user)content.append(button('Sign in / Create account',()=>authDialog().catch(()=>{})));
  else {
   const profile=account.profile;
   if(account.error)content.append(h('span',{role:'status'},'Cloud synchronization paused: '+account.error.message));
   if(profile){content.append(h('strong',{},profile.displayName),h('span',{},'@'+profile.username));const badges={official:'Official',verified:'Verified',developer:'Developer',moderator:'Moderator',earlySupporter:'Early Supporter',featuredCreator:'Featured Creator',supporter:'Supporter'};
    for(const badge of new Set([...(Array.isArray(profile.badges)?profile.badges:[]),...(profile.official===true?['official']:[])]))if(badges[badge])content.append(h('span',{'aria-label':badges[badge]+' account'},'✓ '+badges[badge]));
    content.append(button('Account settings',settings),button('My ForgeStudios profile',()=>external(profileURL(account.user.uid))),button('My published works',()=>external(profileURL(account.user.uid))));
    const epoch=account.epoch;if(profile.pictureFileId)void account.api.managed(profile.pictureFileId).then(blob=>{
     if(epoch!==account.epoch)return;const url=URL.createObjectURL(blob),image=h('img',{src:url,alt:'Profile picture',width:36,height:36});content.prepend(image);image.onload=()=>URL.revokeObjectURL(url);
    }).catch(()=>{});
   }else content.append(button('Complete account setup',()=>authDialog().catch(()=>{})));
   content.append(button('Sign out',async()=>{
    if(!confirm('Sign out? Pending cloud changes stay saved on this device for this account and resume after signing back in.'))return;
    try{account.sync?.stop();await account.api.sdk.signOut(account.api.auth);}catch(error){alert(error.message);}
   }));
  }
  content.append(button('ForgeStudios',()=>external(forgeOrigin)));
 };
 render();observeAccount(render);
 if(forgeEnvironment().live){const warning=h('div',{class:'forge-live-warning',role:'alert'},'LIVE DEVELOPMENT — connected to production Firebase');document.body.prepend(warning);}
 void initializeAccount();
}
