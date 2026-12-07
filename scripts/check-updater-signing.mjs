import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {validateUpdaterConfig,signingConfiguration} from './updater-signing.mjs';
const args=process.argv.slice(2);
if(args.some(arg=>!['--ci','--github','--release'].includes(arg))||args.length>1)throw Error('Usage: npm run verify:updater [-- --github|--ci|--release]');
const config=JSON.parse(await readFile(new URL('../src-tauri/tauri.conf.json',import.meta.url),'utf8'));
if(args.includes('--ci')){
 const mode=signingConfiguration(config,process.env,{required:true});
 console.log(mode.signedUpdates?'ScribeForge signed updater configuration matches.':'ScribeForge explicit manual-installer mode; no updater manifest will be published.');
}else if(args.includes('--github')||args.includes('--release')){
 // Read names plus the PUBLIC variable only; GitHub never returns secret values.
 const get=path=>JSON.parse(execFileSync('gh',['api',path],{encoding:'utf8'}));
 const base='repos/wdk08/ScribeForge/actions/',variables=get(base+'variables').variables;
 const manual=variables.find(item=>item.name==='SCRIBEFORGE_MANUAL_INSTALLERS_ONLY')?.value==='true';
 const allowManual=manual&&args.includes('--release');
 const key=validateUpdaterConfig(config,{required:!allowManual});
 if(allowManual)console.log('Repository explicitly requests manual installers only; signed updater publishing is disabled.');
 else{
  if(manual)throw Error('Disable SCRIBEFORGE_MANUAL_INSTALLERS_ONLY before a signed release.');
  if(variables.find(item=>item.name==='SCRIBEFORGE_UPDATER_PUBLIC_KEY')?.value?.trim()!==key)throw Error('Repository public-key variable differs from the committed ScribeForge key.');
  for(const name of ['TAURI_SIGNING_PRIVATE_KEY','TAURI_SIGNING_PRIVATE_KEY_PASSWORD'])get(base+'secrets/'+name);
  console.log('Public key and encrypted-key secret names are configured. Secret contents/key-password matching are verified only when signing.');
 }
}else{
 validateUpdaterConfig(config,{required:true});
 console.log('ScribeForge public trust configuration is valid. Run with --github to check repository setup.');
}
