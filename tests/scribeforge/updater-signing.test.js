import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validPublicKey,validateUpdaterConfig,signingConfiguration,updaterEndpoint} from '../../scripts/updater-signing.mjs';
import {configurePublicKey} from '../../scripts/set-updater-key.mjs';
import {assembleRelease,updaterAssetName,tauriBuildArgs} from '../../scripts/release-desktop.mjs';
const key=Buffer.from("untrusted comment: minisign public key: A49EF4746FA6E6D7\nRWTX5qZvdPSepDGWg2bz8n6ArQnBMwgQK1geVosorcbLzcunD+KJ+cYe").toString('base64');
const signature=Buffer.from("untrusted comment: signature from tauri secret key\nRUTX5qZvdPSepPF2zsjvP/L/TQtBLRnWRvaq+4omK1UEugtQp/USrGiI1v762sDy3id3aor7bRC9ETyeot6lMHHrWoZ5hjUM1Qc=\ntrusted comment: timestamp:1791649051\tfile:payload\tversion:2.0.0\nDDq2CLOEl5cQmC2eJRHlnZPVViOZsu1CjpPKQoei4A/XBfkDqGO0B+QMrcrHgEQ5qV3mne75tdFWhJpqUXh9AA==").toString('base64');
const config=()=>({identifier:'com.scribeforge.desktop',bundle:{createUpdaterArtifacts:true},plugins:{updater:{pubkey:key,requireSignedVersion:true,endpoints:[updaterEndpoint]}}});

test('ScribeForge signing setup binds the committed public key, repository variable and private-key presence',()=>{
 assert.notEqual(updaterAssetName('aarch64-apple-darwin','2.0.0','installer'),updaterAssetName('x86_64-apple-darwin','2.0.0','installer'));
 assert.equal(validPublicKey(key),true);assert.equal(validPublicKey('private key'),false);
 assert.equal(validateUpdaterConfig(config(),{required:true}),key);
 const environment={SCRIBEFORGE_UPDATER_PUBLIC_KEY:key,TAURI_SIGNING_PRIVATE_KEY:'opaque-test-only-credential'};
 assert.equal(signingConfiguration(config(),environment).signedUpdates,true);
 assert.throws(()=>signingConfiguration(config(),{SCRIBEFORGE_UPDATER_PUBLIC_KEY:key}),/Signed releases need/);
 const altered=config();altered.plugins.updater.pubkey='';altered.bundle.createUpdaterArtifacts=false;
 assert.equal(signingConfiguration(altered,{}).signedUpdates,false);
 assert.throws(()=>signingConfiguration(altered,{},{required:true}),/signed release requires/);
 assert.equal(signingConfiguration(altered,{SCRIBEFORGE_MANUAL_INSTALLERS_ONLY:'true'},{required:true}).signedUpdates,false);
 assert.throws(()=>validateUpdaterConfig(altered,{required:true}),/Configure/);
 assert.throws(()=>signingConfiguration(altered,environment),/Signed releases need/);
 assert.equal(signingConfiguration(config(),{SCRIBEFORGE_MANUAL_INSTALLERS_ONLY:'true'}).signedUpdates,false);
 const foreign=config();foreign.identifier='com.scriptforge.desktop';assert.throws(()=>signingConfiguration(foreign,environment),/identity/);
 const packet=Buffer.from(Buffer.from(key,'base64').toString().split('\n')[1],'base64');packet[2]^=1;
 const otherKey=Buffer.from('untrusted comment: fixture\n'+packet.toString('base64')).toString('base64');
 assert.equal(validPublicKey(otherKey),true);assert.throws(()=>signingConfiguration(config(),{...environment,SCRIBEFORGE_UPDATER_PUBLIC_KEY:otherKey}),/Signed releases need/);
});

test('public-key helper accepts only public files and enables signed artifacts without changing the application identity',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scribe-public-key-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'tauri.conf.json'),pub=join(dir,'updater.key.pub');const original=config();original.plugins.updater.pubkey='';original.bundle.createUpdaterArtifacts=false;
 await writeFile(path,JSON.stringify(original));await writeFile(pub,key);
 await assert.rejects(configurePublicKey(join(dir,'never-read.key'),path),/public .pub/);
 await configurePublicKey(pub,path);const configured=JSON.parse(await readFile(path,'utf8'));
 assert.equal(configured.plugins.updater.pubkey,key);assert.equal(configured.bundle.createUpdaterArtifacts,true);assert.equal(configured.identifier,original.identifier);
 const packet=Buffer.from(Buffer.from(key,'base64').toString().split('\n')[1],'base64');packet[2]^=1;
 await writeFile(pub,Buffer.from('untrusted comment: different fixture\n'+packet.toString('base64')).toString('base64'));
 await assert.rejects(configurePublicKey(pub,path),/rotation/);
 await writeFile(pub,'not a public key');await assert.rejects(configurePublicKey(pub,path),/PUBLIC key/);
 assert.deepEqual(JSON.parse(await readFile(path,'utf8')),configured);
});

test('signed manifest assembly maps both macOS archives and the Windows installer, verifies each artifact, and retains release notes',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scribe-signed-layout-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const input=join(dir,'input'),out=join(dir,'out');
 const cases=[['aarch64-apple-darwin','aarch64','darwin-aarch64'],['x86_64-apple-darwin','x64','darwin-x86_64'],['x86_64-pc-windows-msvc','x64','windows-x86_64']];
 for(const [target,arch] of cases){
  const path=join(input,target);await mkdir(path,{recursive:true});
  const windows=target.includes('windows'),installer=`ScribeForge_2.0.0_${arch}${windows?'-setup.exe':'.dmg'}`,updateAsset=updaterAssetName(target,'2.0.0',installer);
  await writeFile(join(path,installer),'test');await writeFile(join(path,updateAsset),'test');await writeFile(join(path,updateAsset+'.sig'),signature);
  await writeFile(join(path,'metadata.json'),JSON.stringify({target,installer,updateAsset,signing:windows?'unsigned':'ad-hoc'}));
 }
 const verified=[];const verify=async(artifact,publicLine,sigPath)=>{assert.equal(await readFile(artifact,'utf8'),'test');assert.equal(publicLine,Buffer.from(key,'base64').toString().split('\n')[1]);assert.match(await readFile(sigPath,'utf8'),/version:2.0.0/);verified.push(artifact);};
 await assembleRelease(input,out,'v2.0.0',key,{notes:'Release note fixture',verify});
 const manifest=JSON.parse(await readFile(join(out,'latest.json'),'utf8'));
 assert.equal(manifest.version,'2.0.0');assert.equal(manifest.notes,'Release note fixture');assert.equal(verified.length,3);
 assert.deepEqual(Object.keys(manifest.platforms).sort(),cases.map(item=>item[2]).sort());
 for(const [platform,item] of Object.entries(manifest.platforms)){
  assert.equal(item.signature,signature);assert.ok(item.url.startsWith('https://github.com/wdk08/ScribeForge/releases/download/v2.0.0/'));
  assert.ok(item.url.endsWith(platform.startsWith('darwin')?'.app.tar.gz':'.exe'));
 }
 await assert.rejects(assembleRelease(input,join(dir,'wrong-version'),'v3.0.0',key,{verify}),/must match version/);
 await assert.rejects(assembleRelease(input,join(dir,'bad-signature'),'v2.0.0',key,{verify:async()=>{throw Error('Signature verification failed');}}),/Signature verification failed/);
});


test('release preflight and CI retain signing checks, all targets and the official verifier',async()=>{
 const release=await readFile('scripts/release.mjs','utf8'),workflow=await readFile('.github/workflows/release.yml','utf8');
 assert.match(release,/npm\('verify:updater', '--', '--release'\)/);
 for(const token of ['TAURI_SIGNING_PRIVATE_KEY','TAURI_SIGNING_PRIVATE_KEY_PASSWORD','SCRIBEFORGE_UPDATER_PUBLIC_KEY','SCRIBEFORGE_MANUAL_INSTALLERS_ONLY','--example verify_updater','aarch64-apple-darwin','x86_64-apple-darwin','x86_64-pc-windows-msvc'])assert.ok(workflow.includes(token));
 assert.ok(workflow.indexOf('--ci')<workflow.indexOf('Package ScribeForge'));
});


test('signed Mac packaging explicitly selects app and dmg so Tauri creates updater archives',()=>{
 for(const target of ['aarch64-apple-darwin','x86_64-apple-darwin']){
  const args=tauriBuildArgs(target,true,'public-config.json');
  assert.deepEqual(args,['build','--target',target,'--bundles','app,dmg','--config','public-config.json']);
  assert.ok(args[args.indexOf('--bundles')+1].split(',').includes('app'));
  assert.equal(tauriBuildArgs(target,false,'config')[4],'dmg');
 }
});

test('the macOS updater fix preserves Windows NSIS selection and rejects unsupported targets',()=>{
 for(const signed of [true,false])assert.deepEqual(tauriBuildArgs('x86_64-pc-windows-msvc',signed,'config'),['build','--target','x86_64-pc-windows-msvc','--bundles','nsis','--config','config']);
 assert.throws(()=>tauriBuildArgs('unsupported',true,'config'),/Invalid/);
});
