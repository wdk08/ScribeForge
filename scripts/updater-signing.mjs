// Public trust configuration only. Never log credentials or accept them on argv.
export const updaterEndpoint='https://github.com/wdk08/ScribeForge/releases/latest/download/latest.json';
export function validPublicKey(value){
 if(typeof value!=='string'||!value.trim()||!/^[A-Za-z0-9+/]+={0,2}$/.test(value.trim()))return false;
 const encoded=value.trim(),text=Buffer.from(encoded,'base64').toString('utf8');
 if(Buffer.from(text).toString('base64')!==encoded)return false;
 const lines=text.trim().split(/\r?\n/),packet=Buffer.from(lines[1]??'','base64');
 return lines.length===2&&lines[0].startsWith('untrusted comment:')&&packet.length===42&&packet.subarray(0,2).toString()==='Ed';
}
export function validateUpdaterConfig(config,{required=false}={}){
 if(config.identifier!=='com.scribeforge.desktop'||config.plugins?.updater?.endpoints?.length!==1||config.plugins.updater.endpoints[0]!==updaterEndpoint||config.plugins.updater.requireSignedVersion!==true)throw Error('Incorrect ScribeForge updater identity, endpoint or signed-version protection.');
 const key=config.plugins.updater.pubkey?.trim()??'';
 if(key&&!validPublicKey(key))throw Error('Invalid Tauri public key. Supply only the generated .pub file.');
 if(required&&!key)throw Error('Configure the ScribeForge public key with scripts/set-updater-key.mjs before signed releases.');
 if(config.bundle?.createUpdaterArtifacts!==Boolean(key))throw Error('Updater artifact generation must match the configured public key.');
 return key;
}
export function signingConfiguration(config,environment,{required=false}={}){
 const key=validateUpdaterConfig(config),publicKey=environment.SCRIBEFORGE_UPDATER_PUBLIC_KEY?.trim()??'';
 const privateKey=Boolean(environment.TAURI_SIGNING_PRIVATE_KEY?.trim());
 const manual=environment.SCRIBEFORGE_MANUAL_INSTALLERS_ONLY;
 if(manual!==undefined&&!['','false','true'].includes(manual))throw Error('Invalid manual-installer option.');
 if(manual==='true')return {signedUpdates:false,publicKey:key};
 if(required&&!key)throw Error('A signed release requires the ScribeForge public key and GitHub signing credentials. Complete docs/UPDATER-SIGNING.md or explicitly choose manual-installer mode.');
 if(!key&&!publicKey&&!privateKey)return {signedUpdates:false,publicKey:''};
 if(!key||!validPublicKey(publicKey)||publicKey!==key||!privateKey)throw Error('Signed releases need the committed ScribeForge public key, matching SCRIBEFORGE_UPDATER_PUBLIC_KEY variable and TAURI_SIGNING_PRIVATE_KEY secret. Set SCRIBEFORGE_MANUAL_INSTALLERS_ONLY=true only for an intentional manual-only build.');
 return {signedUpdates:true,publicKey:key};
}
