// This helper reads ONLY a public .pub file. Never pass a private key/password.
import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {validPublicKey,updaterEndpoint} from './updater-signing.mjs';
export async function configurePublicKey(path,configPath=new URL('../src-tauri/tauri.conf.json',import.meta.url)){
 if(!path||!String(path).endsWith('.pub'))throw Error('Provide the generated public .pub file only.');
 const key=(await readFile(path,'utf8')).trim();
 if(!validPublicKey(key))throw Error('Not a Tauri/minisign PUBLIC key. Configuration was not changed.');
 const config=JSON.parse(await readFile(configPath,'utf8'));
 if(config.identifier!=='com.scribeforge.desktop')throw Error('Expected ScribeForge application configuration.');
 if(config.plugins?.updater?.pubkey?.trim()&&config.plugins.updater.pubkey.trim()!==key)throw Error('A different updater public key is already configured. Preserve installed-app trust; key rotation requires a reviewed migration.');
 config.plugins??={};config.plugins.updater={...config.plugins.updater,pubkey:key,endpoints:[updaterEndpoint],requireSignedVersion:true};
 config.bundle.createUpdaterArtifacts=true;
 await writeFile(configPath,JSON.stringify(config,null,2)+'\n');
 console.log('ScribeForge public verification key configured; signed updater artifacts enabled. No private key was read.');
}
if(process.argv[1]===fileURLToPath(import.meta.url))await configurePublicKey(process.argv[2]);
