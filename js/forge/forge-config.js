import { productionConfig } from './production-config.js';
export { productionConfig } from './production-config.js';
export function forgeEnvironment(mode=typeof __SCRIBEFORGE_FIREBASE_MODE__!=='undefined'?__SCRIBEFORGE_FIREBASE_MODE__:'emulator') {
 if(!['emulator','live','production'].includes(mode))throw new Error('Unknown Firebase mode.');
 const offset=typeof __SCRIBEFORGE_EMULATOR_OFFSET__!=='undefined'?__SCRIBEFORGE_EMULATOR_OFFSET__:0;
 const ports={auth:9099+offset,firestore:8080+offset,functions:5001+offset,storage:9199+offset};
 if(Object.values(ports).some(value=>!Number.isInteger(value)||value<1024||value>65535))throw new Error('Invalid local emulator port.');
 return {functionsBase:mode==='emulator'?`http://127.0.0.1:${ports.functions}/demo-forgestudios/us-central1/`:'https://us-central1-forge-62b54.cloudfunctions.net/',ports,mode,live:mode==='live',emulator:mode==='emulator',config:mode==='emulator'?{
  apiKey:'demo-forgestudios-key',authDomain:'localhost',projectId:'demo-forgestudios',storageBucket:'demo-forgestudios.appspot.com',appId:'1:000000000000:web:scribeforge'
 }:productionConfig};
}
export const forgeOrigin='https://forgestudios.web.app';
export const profileURL=uid=>`${forgeOrigin}/#/author/${encodeURIComponent(uid)}`;
export const publicationURL=id=>`${forgeOrigin}/#/read/${encodeURIComponent(id)}`;
