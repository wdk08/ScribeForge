// One-off, exact-source recovery. No tag writes; publication uses the existing publisher.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir,readdir,stat,copyFile,mkdtemp,open} from 'node:fs/promises';
import {join,resolve,basename} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {assembleRelease,targets} from './release-desktop.mjs';
import {validateUpdaterConfig} from './updater-signing.mjs';
const require=createRequire(import.meta.url),{retryGitHub,verifyAssetSet}=require('./release-attachments.cjs');
export const recovery=Object.freeze({repo:'wdk08/ScribeForge',version:'2.0.0',tag:'v2.0.0',source:'d1d6416de309f9c24ef0c78dc68f077384eb455f',run:47927397448,job:147006319856,artifact:16109330349,zipHash:'376e6014cde48958323533e92f068a9da21abe7600c93190716d5e50a405d3f0',exeHash:'e507ac02efc5347f610c9d3941c86017e171159a20bec0f0aedfdefd9d6a5d8c',exe:'ScribeForge_2.0.0_x64-setup.exe'});
const root=fileURLToPath(new URL('..',import.meta.url));
const allowed=new Set(['scripts/release-desktop.mjs','tests/scribeforge/updater-signing.test.js','docs/RELEASE-2.0.0-RECOVERY.md','.github/workflows/recover-v2.0.0.yml','scripts/recover-v2.0.0.mjs','tests/scribeforge/recovery-release.test.js']);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const run=(cmd,args,cwd=process.cwd())=>execFileSync(cmd,args,{cwd,encoding:'utf8',maxBuffer:300*1024*1024});
const git=(...args)=>run('git',args,root).trim();
const json=async path=>JSON.parse(await readFile(path,'utf8'));
const save=async(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n');
const sources=()=>resolve(process.env.RECOVERY_SOURCE_DIR??'dist/recovery-source');
function controller(){const id=process.env.RECOVERY_CONTROLLER_SHA;assert.match(id??'',/^[a-f0-9]{40}$/);assert.equal(process.env.GITHUB_SHA,id);assert.equal(git('rev-parse','HEAD'),id);assert.equal(process.env.GITHUB_REPOSITORY,recovery.repo);return id;}
export function assertSourceDiff(paths){for(const path of paths)assert.ok(allowed.has(path),'Unexpected application/source change: '+path);assert.ok(paths.includes('scripts/release-desktop.mjs'),'Missing packaging correction');}
export function assertWindowsOrigin(artifact,workflow,jobs){
 assert.equal(artifact.id,recovery.artifact);assert.equal(artifact.name,'scribeforge-x86_64-pc-windows-msvc');assert.equal(artifact.expired,false);
 assert.ok(Date.parse(artifact.expires_at)>Date.now(),'Original artifact retention expired');
 assert.equal(artifact.digest,'sha256:'+recovery.zipHash);assert.equal(artifact.workflow_run.id,recovery.run);assert.equal(artifact.workflow_run.head_sha,recovery.source);
 assert.equal(workflow.id,recovery.run);assert.equal(workflow.head_sha,recovery.source);assert.equal(workflow.path,'.github/workflows/release.yml');assert.equal(workflow.status,'completed');
 const job=jobs.find(job=>job.id===recovery.job);assert.equal(job?.conclusion,'success');
 for(const name of ['Package ScribeForge','Verify generated updater bytes and signed version through the official Tauri plugin','Run actions/upload-artifact@v4'])assert.ok(job.steps.some(step=>step.name===name&&step.conclusion==='success'),'Missing original Windows validation: '+name);
}
async function api(path){const response=await fetch('https://api.github.com/repos/'+recovery.repo+'/'+path,{headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('GitHub read failed '+response.status+' for '+path);return response.json();}
async function tag(){let ref=(await api('git/ref/tags/'+recovery.tag)).object;const original={...ref};if(ref.type==='tag')ref=(await api('git/tags/'+ref.sha)).object;assert.equal(ref.type,'commit');assert.equal(ref.sha,recovery.source,'Existing tag moved');return original;}
async function configuration(){const config=await json(join(root,'src-tauri/tauri.conf.json'));assert.equal(config.version,recovery.version);const key=validateUpdaterConfig(config,{required:true});assert.equal(process.env.SCRIBEFORGE_UPDATER_PUBLIC_KEY?.trim(),key,'Repository key mismatch');assert.notEqual(process.env.SCRIBEFORGE_MANUAL_INSTALLERS_ONLY,'true');return config;}
async function snapshot(dir){const result=[];for(const name of (await readdir(dir)).sort()){const path=join(dir,name);assert.ok((await stat(path)).isFile());const bytes=await readFile(path);result.push({name,size:bytes.length,sha256:sha(bytes)});}return result;}
function signatureInfo(signature){const text=Buffer.from(signature.trim(),'base64').toString('utf8');assert.ok(text.startsWith('untrusted comment:'));assert.ok(text.split(/\r?\n/).some(line=>line.startsWith('trusted comment:')&&line.split('\t').includes('version:'+recovery.version)));return text;}
async function verifySignature(dir,name,key){const sig=signatureInfo(await readFile(join(dir,name+'.sig'),'utf8')),temp=await mkdtemp(join(tmpdir(),'scribe-signature-')),path=join(temp,'signature.minisig');await writeFile(path,sig);const pub=Buffer.from(key,'base64').toString().trim().split(/\r?\n/)[1];run('minisign',['-Vm',join(dir,name),'-P',pub,'-x',path]);}
async function common(){const value=await json(join(sources(),'provenance-base.json'));assert.equal(value.source,recovery.source);assert.equal(value.controller,controller());assert.equal(value.version,recovery.version);for(const item of value.sourceAssets)assert.equal(sha(await readFile(join(sources(),item.name))),item.sha256);assert.equal(sha(await readFile(join(sources(),'ScribeForge_2.0.0-packaging.patch'))),value.patchSha256);return value;}
async function prepare(){
 const head=controller(),config=await configuration(),tagObject=await tag();assert.equal(git('rev-parse','refs/tags/v2.0.0^{commit}'),recovery.source);
 assertSourceDiff(git('diff','--name-only',recovery.source,head).split('\n').filter(Boolean));
 const prior=(await api('releases?per_page=100')).find(item=>item.tag_name===recovery.tag);if(prior){assert.equal(prior.draft,true,'Release is already published; do not rebuild successful packages');assert.equal(prior.target_commitish,recovery.source);}
 const artifact=await api('actions/artifacts/'+recovery.artifact),workflow=await api('actions/runs/'+recovery.run),jobs=(await api('actions/runs/'+recovery.run+'/jobs?filter=all&per_page=100')).jobs;
 assertWindowsOrigin(artifact,workflow,jobs);
 const out=resolve('dist/recovery-source'),windows=resolve('dist/recovery-windows');await mkdir(out,{recursive:true});await mkdir(windows,{recursive:true});
 const patch=execFileSync('git',['diff','--binary',recovery.source,head,'--','scripts/release-desktop.mjs'],{cwd:root});assert.ok(patch.length>0);
 await writeFile(join(out,'ScribeForge_2.0.0-packaging.patch'),patch);
 for(const [label,commit] of [['original',recovery.source],['recovery',head]]){
  const file=join(out,`ScribeForge_2.0.0-${label}-source.tar.gz`);
  execFileSync('git',['archive','--format=tar.gz','--prefix=ScribeForge-2.0.0/','--output='+file,commit],{cwd:root});
 }
 const base={format:'scribeforge-release-recovery',version:recovery.version,tag:recovery.tag,tagObject,source:recovery.source,controller:head,patchSha256:sha(patch),patchedHelperSha256:sha(await readFile(join(root,'scripts/release-desktop.mjs'))),originalWindowsRun:recovery.run,originalWindowsJob:recovery.job,originalWindowsArtifact:recovery.artifact,originalWindowsZipSha256:recovery.zipHash,sourceAssets:await snapshot(out)};
 await save(join(out,'provenance-base.json'),base);
 const archive=execFileSync('gh',['api',`repos/${recovery.repo}/actions/artifacts/${recovery.artifact}/zip`],{maxBuffer:20000000});assert.equal(sha(archive),recovery.zipHash);const zip=join(out,'windows-original.zip');await writeFile(zip,archive);
 run('python3',['-c',`import zipfile,pathlib,sys\np=pathlib.Path(sys.argv[2]);allowed={'metadata.json','${recovery.exe}','${recovery.exe}.sig'}\nwith zipfile.ZipFile(sys.argv[1]) as z:\n assert set(z.namelist())==allowed and len(z.infolist())==3\n for f in z.infolist():\n  assert f.file_size<20000000 and not ((f.external_attr>>16)&0o170000)==0o120000\n  z.extract(f,p)`,zip,windows]);
 const descriptor=await json(join(windows,'metadata.json'));assert.deepEqual(descriptor,{target:'x86_64-pc-windows-msvc',installer:recovery.exe,updateAsset:recovery.exe,signing:'unsigned'});assert.equal(sha(await readFile(join(windows,recovery.exe))),recovery.exeHash);
 await verifySignature(windows,recovery.exe,config.plugins.updater.pubkey);
 await save(join(windows,'recovery-proof.json'),{target:descriptor.target,source:recovery.source,controller:head,patchSha256:base.patchSha256,originalRun:recovery.run,originalArtifact:recovery.artifact,originalZipSha256:recovery.zipHash,files:await snapshot(windows)});
 console.log('Original Windows bytes verified; exact source archives, patch and provenance prepared.');
}
function appDir(){return resolve(process.env.RECOVERY_APP_DIR??'app');}
async function prepareApp(){const base=await common(),app=appDir();assert.equal(run('git',['rev-parse','HEAD'],app).trim(),recovery.source);assert.equal(run('git',['status','--porcelain','--untracked-files=no'],app).trim(),'');run('git',['apply','--check',join(sources(),'ScribeForge_2.0.0-packaging.patch')],app);run('git',['apply',join(sources(),'ScribeForge_2.0.0-packaging.patch')],app);assert.equal(sha(await readFile(join(app,'scripts/release-desktop.mjs'))),base.patchedHelperSha256);assert.equal(run('git',['diff','--name-only'],app).trim(),'scripts/release-desktop.mjs');console.log('Original application source prepared with only the reviewed packaging patch.');}
// hdiutil displays the app's bundled GPL license before mounting. Closed stdin
// cancels attachment in CI; explicitly accept that license once, without
// disabling read-only mounting or any subsequent integrity validation.
export function attachReadOnlyDMG(image,mount,execute=execFileSync){
 return execute('hdiutil',['attach','-nobrowse','-readonly','-mountpoint',mount,image],{encoding:'utf8',input:'Y\n',maxBuffer:300*1024*1024});
}
async function verifyMac(){
 const base=await common(),app=appDir(),target=process.env.RECOVERY_TARGET;assert.ok(['aarch64-apple-darwin','x86_64-apple-darwin'].includes(target));
 assert.equal(run('git',['rev-parse','HEAD'],app).trim(),recovery.source);assert.equal(run('git',['diff','--name-only'],app).trim(),'scripts/release-desktop.mjs');assert.equal(sha(await readFile(join(app,'scripts/release-desktop.mjs'))),base.patchedHelperSha256);
 const bundle=join(app,'src-tauri/target',target,'release/bundle/macos/ScribeForge.app'),arch=target.startsWith('aarch64')?'arm64':'x86_64',pkg=join(app,'dist/release-package'),descriptor=await json(join(pkg,'metadata.json'));
 assert.equal(descriptor.target,target);assert.equal(descriptor.signing,'ad-hoc');
 function inspect(path){
  const plist=join(path,'Contents/Info.plist');for(const [field,value] of [['CFBundleIdentifier','com.scribeforge.desktop'],['CFBundleShortVersionString',recovery.version],['CFBundleVersion',recovery.version]])assert.equal(run('plutil',['-extract',field,'raw','-o','-',plist]).trim(),value);
  assert.equal(run('lipo',['-archs',join(path,'Contents/MacOS/scribeforge')]).trim(),arch);
  run('codesign',['--verify','--deep','--strict',path]);const result=spawnSync('codesign',['--display','--verbose=4',path],{encoding:'utf8'});assert.equal(result.status,0);assert.match(result.stderr,/Signature=adhoc/);
 }
 inspect(bundle);
 const extracted=await mkdtemp(join(tmpdir(),'scribe-archive-'));
 run('python3',['-c',`import tarfile,sys,pathlib\nwith tarfile.open(sys.argv[1]) as t:\n members=t.getmembers();assert members and sum(m.size for m in members)<512*1024*1024\n assert all(pathlib.PurePosixPath(m.name).parts[0]=='ScribeForge.app' and '..' not in pathlib.PurePosixPath(m.name).parts for m in members)\n t.extractall(sys.argv[2],filter='data')`,join(pkg,descriptor.updateAsset),extracted]);
 inspect(join(extracted,'ScribeForge.app'));run('diff',['-qr',bundle,join(extracted,'ScribeForge.app')]);
 run('hdiutil',['verify',join(pkg,descriptor.installer)]);const mount=await mkdtemp(join(tmpdir(),'scribe-dmg-'));let mounted=false;
 try{attachReadOnlyDMG(join(pkg,descriptor.installer),mount);mounted=true;inspect(join(mount,'ScribeForge.app'));run('diff',['-qr',bundle,join(mount,'ScribeForge.app')]);}finally{if(mounted)run('hdiutil',['detach',mount]);}
 await save(join(pkg,'recovery-proof.json'),{target,source:recovery.source,controller:base.controller,patchSha256:base.patchSha256,bundleIdentifier:'com.scribeforge.desktop',version:recovery.version,architecture:arch,codesign:'ad-hoc verified',dmgAndArchiveMatch:true,files:await snapshot(pkg)});
 console.log('Mac app, updater archive and mounted DMG passed identity/version, architecture and codesign checks.');
}
export function validateManifest(manifest,dirNames,readSignature){
 assert.equal(manifest.version,recovery.version);assert.ok(Number.isFinite(Date.parse(manifest.pub_date)));assert.equal(typeof manifest.notes,'string');assert.ok(manifest.notes.length);
 assert.deepEqual(Object.keys(manifest.platforms).sort(),['darwin-aarch64','darwin-x86_64','windows-x86_64']);
 for(const [platform,item] of Object.entries(manifest.platforms)){
  const url=new URL(item.url);assert.equal(url.origin,'https://github.com');assert.equal(url.pathname,`/wdk08/ScribeForge/releases/download/v2.0.0/${basename(url.pathname)}`);assert.equal(url.search,'');assert.equal(url.hash,'');
  const name=decodeURIComponent(basename(url.pathname));assert.ok(dirNames.includes(name));assert.equal(item.signature,readSignature(name).trim());signatureInfo(item.signature);
  const expected=platform==='darwin-aarch64'?/_aarch64\.app\.tar\.gz$/:platform==='darwin-x86_64'?/_x64\.app\.tar\.gz$/:/_x64-setup\.exe$/;assert.match(name,expected);
 }
}
export async function validateOutput(dir){const names=(await readdir(dir)).sort(),expected=['ScribeForge_2.0.0_aarch64.dmg','ScribeForge_2.0.0_x64.dmg',recovery.exe,'ScribeForge_2.0.0_aarch64.app.tar.gz','ScribeForge_2.0.0_x64.app.tar.gz','ScribeForge_2.0.0_aarch64.app.tar.gz.sig','ScribeForge_2.0.0_x64.app.tar.gz.sig',recovery.exe+'.sig','latest.json','ScribeForge_2.0.0-original-source.tar.gz','ScribeForge_2.0.0-recovery-source.tar.gz','ScribeForge_2.0.0-packaging.patch','ScribeForge_2.0.0-provenance.json','ScribeForge_2.0.0_SHA256SUMS.txt'].sort();assert.deepEqual(names,expected);
 const signatures=new Map();for(const name of names.filter(n=>n.endsWith('.sig')))signatures.set(name.slice(0,-4),await readFile(join(dir,name),'utf8'));
 validateManifest(await json(join(dir,'latest.json')),names,name=>signatures.get(name));
 const sums=(await readFile(join(dir,'ScribeForge_2.0.0_SHA256SUMS.txt'),'utf8')).trim().split('\n');assert.equal(sums.length,names.length-1);const checked=new Set();for(const line of sums){const match=line.match(/^([a-f0-9]{64})  ([A-Za-z0-9_.-]+)$/);assert.ok(match);assert.ok(!checked.has(match[2]));checked.add(match[2]);assert.equal(sha(await readFile(join(dir,match[2]))),match[1]);}assert.deepEqual([...checked].sort(),names.filter(n=>!n.endsWith('_SHA256SUMS.txt')));
}
async function assemble(){
 const base=await common(),config=await configuration();assert.deepEqual(await tag(),base.tagObject);
 const input=resolve('dist/downloads'),proofs=[];
 for(const folder of await readdir(input)){
  const dir=join(input,folder),proof=await json(join(dir,'recovery-proof.json')),descriptor=await json(join(dir,'metadata.json'));
  assert.equal(proof.source,recovery.source);assert.equal(proof.controller,base.controller);assert.equal(proof.patchSha256,base.patchSha256);assert.equal(proof.target,descriptor.target);assert.ok(Object.hasOwn(targets,proof.target));
  assert.deepEqual((await readdir(dir)).sort(),[...proof.files.map(file=>file.name),'recovery-proof.json'].sort());
  for(const file of proof.files){assert.equal(basename(file.name),file.name);const bytes=await readFile(join(dir,file.name));assert.equal(bytes.length,file.size);assert.equal(sha(bytes),file.sha256);}
  if(proof.target.includes('windows')){assert.equal(proof.originalRun,recovery.run);assert.equal(proof.originalArtifact,recovery.artifact);assert.equal(proof.originalZipSha256,recovery.zipHash);assert.equal(sha(await readFile(join(dir,recovery.exe))),recovery.exeHash);}else{assert.equal(proof.version,recovery.version);assert.equal(proof.bundleIdentifier,'com.scribeforge.desktop');assert.equal(proof.architecture,proof.target.startsWith('aarch64')?'arm64':'x86_64');assert.equal(proof.codesign,'ad-hoc verified');assert.equal(proof.dmgAndArchiveMatch,true);}
  proofs.push(proof);
 }
 assert.deepEqual(proofs.map(p=>p.target).sort(),Object.keys(targets).sort());
 const notes=(await readFile(join(root,'releases/scribeforge/v2.0.0.md'),'utf8')).trim()+`\n\n### Recovery source provenance\n\nThe existing v2.0.0 tag remains at ${recovery.source}. Windows bytes are reused unchanged from run ${recovery.run}, artifact ${recovery.artifact}. Both Mac applications use that same application source with only the reviewed app,dmg packaging-helper patch (SHA-256 ${base.patchSha256}). The recovery tooling/source commit is ${base.controller}: https://github.com/${recovery.repo}/commit/${base.controller}. The original-source archive corresponds to Windows; the recovery-source archive includes the identical application sources plus the corrected Mac packaging tools and recovery workflow. Both source archives, the exact patch, provenance and SHA-256 checksums are attached.\n`;
 const out=resolve('dist/release-assets');await assembleRelease(input,out,recovery.tag,config.plugins.updater.pubkey,{notes});
 for(const file of base.sourceAssets)await copyFile(join(sources(),file.name),join(out,file.name));
 await save(join(out,'ScribeForge_2.0.0-provenance.json'),{...base,recoveryRun:process.env.GITHUB_RUN_ID,recoveryAttempt:process.env.GITHUB_RUN_ATTEMPT,packages:proofs,checks:{windowsVersionAndAuthenticode:'required Windows validation-only job',mac:'codesign, architecture, version, archive and mounted-DMG equivalence',updater:'official Tauri plugin on each build; minisign on all three assembled payloads'}});
 const files=await snapshot(out);await writeFile(join(out,'ScribeForge_2.0.0_SHA256SUMS.txt'),files.map(file=>`${file.sha256}  ${file.name}`).join('\n')+'\n');await validateOutput(out);await writeFile('dist/release-notes.md',notes);console.log('All 14 release assets, three platform manifests, signatures, checksums and source provenance validated before publication.');
}
async function fetchVerified(url,path,expected){await retryGitHub(async()=>{const response=await fetch(url,{headers:{'Cache-Control':'no-cache'},signal:AbortSignal.timeout(180000)});if(!response.ok){const error=Error('Public asset unavailable: '+response.status);error.status=response.status;if(response.status===404)error.code='ASSET_CHANGED';throw error;}const file=await open(path,'w'),hash=createHash('sha256');let size=0;try{for await(const chunk of response.body){size+=chunk.length;assert.ok(size<=expected.size,'Public asset exceeds expected size');hash.update(chunk);await file.writeFile(chunk);}}finally{await file.close();}assert.equal(size,expected.size);assert.equal(hash.digest('hex'),expected.sha256);});}
async function verifyPublic(){
 const base=await common(),config=await configuration(),out=resolve('dist/release-assets');await validateOutput(out);assert.deepEqual(await tag(),base.tagObject);
 const expected=await snapshot(out),release=await api('releases/tags/v2.0.0');assert.equal(release.draft,false);assert.equal(release.prerelease,false);assert.equal(release.target_commitish,recovery.source);
 verifyAssetSet(release.assets,expected.map(file=>({name:file.name,size:file.size,digest:'sha256:'+file.sha256})));
 const dir=await mkdtemp(join(tmpdir(),'scribe-public-release-'));
 for(const item of expected)await fetchVerified(`https://github.com/${recovery.repo}/releases/download/${recovery.tag}/${item.name}`,join(dir,item.name),item);
 await validateOutput(dir);for(const name of ['ScribeForge_2.0.0_aarch64.app.tar.gz','ScribeForge_2.0.0_x64.app.tar.gz',recovery.exe])await verifySignature(dir,name,config.plugins.updater.pubkey);
 const latest=expected.find(file=>file.name==='latest.json');await fetchVerified(`https://github.com/${recovery.repo}/releases/latest/download/latest.json`,join(dir,'latest-endpoint.json'),latest);assert.deepEqual(await json(join(dir,'latest-endpoint.json')),await json(join(out,'latest.json')));assert.deepEqual(await tag(),base.tagObject);
 const summary=`## Recovered ScribeForge v2.0.0\n\n${release.html_url}\n\nAll 14 public assets and the automatic updater endpoint verified. Existing tag preserved; Windows reused without rebuilding.\n\nController/source tooling: ${base.controller}\n\n${expected.map(file=>`- ${file.name}: ${file.sha256}`).join('\n')}\n\nLimitations: macOS is ad-hoc/unnotarized, Windows has no Authenticode publisher signature; Tauri updater payloads are cryptographically signed. No real installed-app update was executed by this recovery. Hosting remains disabled.\n`;
 if(process.env.GITHUB_STEP_SUMMARY)await writeFile(process.env.GITHUB_STEP_SUMMARY,summary);console.log(summary);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const command=process.argv[2],commands={prepare,'prepare-app':prepareApp,'verify-mac':verifyMac,assemble,'verify-public':verifyPublic};assert.ok(Object.hasOwn(commands,command),'Unknown recovery command');await commands[command]();
}
