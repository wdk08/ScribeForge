import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {recovery,assertWindowsOrigin,assertSourceDiff,validateManifest,validateOutput,attachReadOnlyDMG} from '../../scripts/recover-v2.0.0.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fixture=()=>({artifact:{id:recovery.artifact,name:'scribeforge-x86_64-pc-windows-msvc',expired:false,expires_at:'2099-01-01T00:00:00Z',digest:'sha256:'+recovery.zipHash,workflow_run:{id:recovery.run,head_sha:recovery.source}},workflow:{id:recovery.run,head_sha:recovery.source,path:'.github/workflows/release.yml',status:'completed'},jobs:[{id:recovery.job,conclusion:'success',steps:['Package ScribeForge','Verify generated updater bytes and signed version through the official Tauri plugin','Run actions/upload-artifact@v4'].map(name=>({name,conclusion:'success'}))}]});
const artifacts=['ScribeForge_2.0.0_aarch64.app.tar.gz','ScribeForge_2.0.0_x64.app.tar.gz',recovery.exe];
const signature=Buffer.from('untrusted comment: test fixture only\nfixture\ntrusted comment: timestamp:1\tversion:2.0.0\nfixture').toString('base64');
const manifest=()=>({version:'2.0.0',notes:'Recovery fixture',pub_date:'2026-12-07T00:00:00Z',platforms:Object.fromEntries(['darwin-aarch64','darwin-x86_64','windows-x86_64'].map((platform,i)=>[platform,{url:'https://github.com/wdk08/ScribeForge/releases/download/v2.0.0/'+artifacts[i],signature}]))});

test('recovery accepts only the original retained Windows artifact and successful signed validation',()=>{
 const {artifact,workflow,jobs}=fixture();assertWindowsOrigin(artifact,workflow,jobs);
 for(const modify of [x=>x.artifact.id++,x=>x.artifact.expired=true,x=>x.artifact.expires_at='2000-01-01',x=>x.artifact.digest='sha256:wrong',x=>x.artifact.workflow_run.head_sha='a'.repeat(40),x=>x.workflow.path='.github/workflows/other.yml',x=>x.jobs[0].conclusion='failure',x=>x.jobs[0].steps[1].conclusion='failure']){
  const value=fixture();modify(value);assert.throws(()=>assertWindowsOrigin(value.artifact,value.workflow,value.jobs));
 }
});

test('recovery source comparison allows only reviewed packaging/controller changes',()=>{
 assertSourceDiff(['scripts/release-desktop.mjs','.github/workflows/recover-v2.0.0.yml','scripts/recover-v2.0.0.mjs']);
 for(const path of ['js/scribeforge/editor.js','src-tauri/Cargo.lock','package-lock.json','src-tauri/tauri.conf.json','.github/workflows/firebase-hosting.yml'])assert.throws(()=>assertSourceDiff(['scripts/release-desktop.mjs',path]));
 assert.throws(()=>assertSourceDiff(['scripts/recover-v2.0.0.mjs']));
});

test('recovery manifest requires all exact platforms, repository URLs, signed version and signature contents',()=>{
 validateManifest(manifest(),artifacts,()=>signature);
 for(const modify of [x=>x.version='2.0.1',x=>delete x.platforms['darwin-aarch64'],x=>x.platforms['windows-x86_64'].url=x.platforms['windows-x86_64'].url.replace('/ScribeForge/','/ScriptForge/'),x=>x.platforms['darwin-aarch64'].url=x.platforms['darwin-x86_64'].url,x=>x.platforms['windows-x86_64'].signature='',x=>x.platforms['windows-x86_64'].url+='?untrusted=1']){
  const value=manifest();modify(value);assert.throws(()=>validateManifest(value,artifacts,()=>signature));
 }
});

test('prepublication requires the complete 14-asset set, source provenance and matching checksums',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'scribe-recovery-assets-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const files=new Map(artifacts.map(name=>[name,Buffer.from('payload fixture')]));
 for(const name of artifacts)files.set(name+'.sig',Buffer.from(signature));
 for(const name of ['ScribeForge_2.0.0_aarch64.dmg','ScribeForge_2.0.0_x64.dmg','ScribeForge_2.0.0-original-source.tar.gz','ScribeForge_2.0.0-recovery-source.tar.gz','ScribeForge_2.0.0-packaging.patch','ScribeForge_2.0.0-provenance.json'])files.set(name,Buffer.from('provenance fixture'));
 files.set('latest.json',Buffer.from(JSON.stringify(manifest())));
 for(const [name,bytes] of files)await writeFile(join(dir,name),bytes);
 await writeFile(join(dir,'ScribeForge_2.0.0_SHA256SUMS.txt'),[...files].sort(([a],[b])=>a.localeCompare(b)).map(([name,bytes])=>`${digest(bytes)}  ${name}`).join('\n')+'\n');
 await validateOutput(dir);
 await writeFile(join(dir,recovery.exe),'tampered');await assert.rejects(validateOutput(dir));await writeFile(join(dir,recovery.exe),files.get(recovery.exe));
 await writeFile(join(dir,'unapproved-extra.bin'),'extra');await assert.rejects(validateOutput(dir));
});

test('recovery workflow only builds the Macs, gates publication and verifies public output',async()=>{
 const text=await readFile('.github/workflows/recover-v2.0.0.yml','utf8');
 assert.ok(text.includes('workflow_dispatch:'));assert.ok(!/^\s+push:/m.test(text));
 assert.ok(text.includes('needs: [prepare, mac, windows-validation]'));
 assert.ok(text.includes('--example verify_updater'));assert.ok(text.includes('recover-v2.0.0.mjs verify-public'));
 assert.ok(text.indexOf('recover-v2.0.0.mjs assemble')<text.indexOf("require('./scripts/publish-release.cjs')"));
 const windows=text.split('  windows-validation:')[1].split('  publish:')[0];
 assert.ok(!windows.includes('cargo '));assert.ok(!windows.includes('npm '));assert.ok(!windows.includes('tauri '));
 assert.ok(windows.includes('Get-AuthenticodeSignature'));assert.ok(windows.includes('VersionInfo'));
 assert.ok(!text.includes('firebase deploy'));assert.ok(!text.includes('id-token: write'));
});


test('read-only DMG attach answers its license prompt through stdin rather than cancelling on EOF',()=>{
 const prompt="const fs=require('node:fs');const answer=fs.readFileSync(0,'utf8');if(answer!=='Y\\n'){process.stderr.write('attach canceled');process.exit(1);}process.stdout.write('mounted');";
 assert.throws(()=>execFileSync(process.execPath,['-e',prompt],{encoding:'utf8',stdio:'pipe'}));
 const result=attachReadOnlyDMG('/fixture/ScribeForge.dmg','/fixture/mount',(command,args,options)=>{
  assert.equal(command,'hdiutil');
  assert.deepEqual(args,['attach','-nobrowse','-readonly','-mountpoint','/fixture/mount','/fixture/ScribeForge.dmg']);
  assert.equal(options.input,'Y\n');
  return execFileSync(process.execPath,['-e',prompt],options);
 });
 assert.equal(result,'mounted');
});

test('DMG attach errors remain fatal and cannot skip mounted-app verification',()=>{
 assert.throws(()=>attachReadOnlyDMG('image','mount',()=>{throw Error('mount failed');}),/mount failed/);
});
