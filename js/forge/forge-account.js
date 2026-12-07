import {scribeForgePreference,automaticSyncState} from './sync-preference.js';
import {forgeAPI} from './forge-api.js';
import {cloudStore,createCloudSync} from './sync.js';
import {isDesktop,invokeDesktop} from './desktop.js';
const listeners=new Set(),syncListeners=new Set();
export const account={user:null,profile:null,api:null,sync:null,error:null,loading:false,epoch:0,autoSync:false,autoSyncNotice:false,syncPreference:null,syncChoiceRequired:false};
let ready,registration;
const preferenceKey='scribeforge-sync-preference-v1',noticeKey='scribeforge-sync-notice-v1',choiceKey='scribeforge-sync-choice-deferred-v1';
let settingsGeneration=0,settingsRefresh,changingPreference=false;
export async function configureAutomaticSync(){
 const uid=account.user?.uid;if(!uid||!account.profile||changingPreference?.uid===uid&&changingPreference.epoch===account.epoch)return;
 const epoch=account.epoch,generation=++settingsGeneration,store=cloudStore(uid);
 account.autoSync=false; // Pause transfers before the fresh cross-device read.
 let preference,known=true;
 try{
  if(globalThis.navigator?.onLine===false){
   preference=scribeForgePreference(await store.getPreference(preferenceKey,null));known=Boolean(preference);
  }else{
   const settings=await account.api.cloudSettings(true);
   preference=scribeForgePreference(settings.settings?.scribeForgeSync);
  }
  const noticeSeen=await store.getPreference(noticeKey,false);
  const choiceDeferred=await store.getPreference(choiceKey,false);
  if(epoch!==account.epoch||generation!==settingsGeneration)return;
  await store.setPreference(preferenceKey,preference);
  if(epoch!==account.epoch||generation!==settingsGeneration)return;
  Object.assign(account,automaticSyncState(preference,{noticeSeen,known}));
  if(choiceDeferred&&!preference)account.syncChoiceRequired=false;
  account.error=null;
 }catch(error){
  if(epoch===account.epoch&&generation===settingsGeneration){account.error=error;account.autoSync=false;account.autoSyncNotice=false;account.syncChoiceRequired=false;account.syncPreference=null;}
 }
}
export async function deferSyncChoice(uid=account.user?.uid,epoch=account.epoch){
 if(!uid||uid!==account.user?.uid||epoch!==account.epoch)return;
 await cloudStore(uid).setPreference(choiceKey,true);
 if(epoch===account.epoch){account.syncChoiceRequired=false;notify();}
}
export async function acknowledgeSyncNotice(uid=account.user?.uid,epoch=account.epoch){
 if(uid!==account.user?.uid||epoch!==account.epoch||!account.syncPreference?.enabled)return;
 await cloudStore(uid).setPreference(noticeKey,true);
 if(uid!==account.user?.uid||epoch!==account.epoch)return;
 account.autoSyncNotice=false;
 // Re-read before resuming: another device may have disabled sync while the
 // notice was open. A locally displayed notice never overrides that choice.
 settingsRefresh=null;await refreshAutomaticSync();
}
export async function setAutomaticSync(enabled,{resolveLegacy=false,noticeShown=false}={}){
 const uid=account.user?.uid,epoch=account.epoch;account.api.requireUser(uid);
 account.autoSync=false;++settingsGeneration;
 if(changingPreference?.uid===uid&&changingPreference.epoch===epoch)throw new Error('Wait for the current sync choice to finish.');
 const mutation={uid,epoch};changingPreference=mutation;
 try{
 const preference=scribeForgePreference(await account.api.setScribeForgeSync(enabled,{resolveLegacy}));
 account.api.requireUser(uid);if(epoch!==account.epoch)throw new Error('The account changed. Reopen settings.');
 const store=cloudStore(uid);await store.setPreference(preferenceKey,preference);
 if(noticeShown&&enabled)await store.setPreference(noticeKey,true);
 const noticeSeen=await store.getPreference(noticeKey,false);
 if(epoch!==account.epoch)return;
 Object.assign(account,automaticSyncState(preference,{noticeSeen}));account.error=null;
 notify(); // Present the saved choice/notice before resuming any upload queue.
 if(account.autoSync)await account.sync?.resume();
 return preference;
 }finally{if(changingPreference===mutation)changingPreference=false;}
}
export function refreshAutomaticSync(){
 const uid=account.user?.uid,epoch=account.epoch;if(!uid||!account.profile)return Promise.resolve();
 if(settingsRefresh?.uid===uid&&settingsRefresh.epoch===epoch)return settingsRefresh.promise;
 const refresh={uid,epoch};
 refresh.promise=(async()=>{await configureAutomaticSync();if(epoch!==account.epoch)return;notify();if(account.autoSync)await account.sync?.resume();})().finally(()=>{if(settingsRefresh===refresh)settingsRefresh=null;});
 settingsRefresh=refresh;return refresh.promise;
}

const notify=()=>{for(const listener of listeners)listener(account);};
export const observeAccount=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
export const observeSync=listener=>{syncListeners.add(listener);return()=>syncListeners.delete(listener);};
export function initializeAccount() {
 if(!ready)ready=(async()=>{
  const api=await forgeAPI();account.api=api;
  return new Promise(resolve=>api.sdk.onIdTokenChanged(api.auth,async user=>{
   const epoch=++account.epoch;
   account.sync?.stop();account.sync=null;api.clear();
   ++settingsGeneration;account.autoSync=false;account.autoSyncNotice=false;account.syncPreference=null;account.syncChoiceRequired=false;account.user=user;account.profile=null;account.error=null;account.loading=true;notify();
   if(user)try {
    await registration?.catch(()=>{});
    let profile;
    const cache=cloudStore(user.uid);
    if(globalThis.navigator?.onLine===false)profile=await cache.getPreference('profile-cache',null);
    else {
     try{profile=await api.get('profiles/'+user.uid);}
     catch(error){
      if(!['unavailable','deadline-exceeded','auth/network-request-failed'].includes(error.code))throw error;
      profile=await cache.getPreference('profile-cache',null);if(!profile)throw error;
     }
    }
    if(profile)await cache.setPreference('profile-cache',profile);
    if(epoch!==account.epoch)return;
    account.profile=profile;
    if(profile){
     await configureAutomaticSync();if(epoch!==account.epoch)return;
     if(!account.sync)account.sync=createCloudSync({store:cloudStore(user.uid),api,uid:user.uid,enabled:()=>account.user?.uid===user.uid&&account.autoSync,onState:state=>{if(epoch===account.epoch)for(const listener of syncListeners)listener(state);}});
     await account.sync.resume();
    }
   }catch(error){if(epoch===account.epoch)account.error=error;}
   if(epoch===account.epoch){account.loading=false;notify();resolve(account);}
  },error=>{account.error=error;notify();resolve(account);}));
 })().catch(error=>{account.error=error;notify();return account;});
 return ready;
}
export async function waitForAccount() {
 await initializeAccount();
 if(account.error&&!account.api)throw account.error;
 if(!account.loading)return account;
 return new Promise(resolve=>{const stop=observeAccount(()=>{if(!account.loading){stop();resolve(account);}});});
}
export async function registerAccount(email,password,fields) {
 const api=await forgeAPI();
 registration=(async()=>{
  await api.sdk.createUserWithEmailAndPassword(api.auth,email,password);
  await api.call('completeAccountSetup',fields);
  await api.sdk.sendEmailVerification(api.auth.currentUser);
 })();
 try{await registration;}finally{registration=null;}
}
export async function refreshAccount() {
 const user=account.api?.auth.currentUser;if(!user)return;
 const epoch=account.epoch,profile=await account.api.get('profiles/'+user.uid);
 if(epoch!==account.epoch)return;
 account.profile=profile;account.error=null;
 if(profile)await cloudStore(user.uid).setPreference('profile-cache',profile);
 else{account.sync?.stop();account.sync=null;}
 if(profile)await configureAutomaticSync();
 if(epoch!==account.epoch)return;
 if(profile&&!account.sync){account.sync=createCloudSync({store:cloudStore(user.uid),api:account.api,uid:user.uid,enabled:()=>account.user?.uid===user.uid&&account.autoSync,onState:s=>{for(const f of syncListeners)f(s);}});await account.sync.resume();}
 notify();
}
export async function googleSignIn({signal}={}) {
 const cancelled=()=>{if(signal?.aborted)throw new Error('Google sign-in cancelled.');};
 cancelled();
 const api=account.api??await forgeAPI();
 if(!isDesktop())return api.sdk.signInWithPopup(api.auth,new api.sdk.GoogleAuthProvider());
 const pending=await invokeDesktop('desktop_forge',{action:'google-auth-start',body:{mode:api.environment.mode,authPort:api.environment.ports.auth}});
 try {
  const until=Date.now()+180000;
  while(Date.now()<until) {
   cancelled();
   const result=await invokeDesktop('desktop_forge',{action:'google-auth-result',body:{state:pending.state}});
   if(result.error)throw new Error(result.error);
   cancelled();
   if(result.idToken)return api.sdk.signInWithCredential(api.auth,api.sdk.GoogleAuthProvider.credential(result.idToken));
   await new Promise(resolve=>setTimeout(resolve,600));
  }
  throw new Error('Google sign-in expired. Try again.');
 }finally{await invokeDesktop('desktop_forge',{action:'google-auth-cancel',body:{state:pending.state}}).catch(()=>{});}
}
if(typeof window!=='undefined'){
 let lastRefresh=0;
 const refresh=()=>{if(account.user&&Date.now()-lastRefresh>30000){lastRefresh=Date.now();void refreshAccount().then(()=>account.sync?.resume()).catch(error=>{account.autoSync=false;account.sync?.stop();account.sync=null;account.error=error;notify();});}};
 window.addEventListener('online',refresh);window.addEventListener('focus',refresh);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh();});
}
