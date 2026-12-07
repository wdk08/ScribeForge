// Copyright (C) 2026 wdk08. SPDX-License-Identifier: GPL-3.0-only
const fs = require('node:fs');

function assertRelease(release, version, commit) {
  if (!release || release.prerelease || release.tag_name !== `v${version}` || release.target_commitish !== commit) throw new Error('Expected the exact stable release tag and application commit.');
  return release;
}
function assertDraft(release, version, commit) {
  if (!release?.draft || release.prerelease || release.tag_name !== `v${version}` ||
      (commit && release.target_commitish !== commit)) throw new Error('Expected an accessible unpublished draft with the exact tag and commit.');
  return release;
}
async function ensureDraft(github, repo, {version, commit, refresh, body}) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid release version/commit.');
  const tag = `v${version}`, name = `ScribeForge ${tag}`;
  const releases = await github.paginate(github.rest.repos.listReleases, repo);
  const matches = releases.filter(r => r.tag_name === tag || (r.name === name && r.draft && r.tag_name.startsWith('untagged-')));
  if (matches.length > 1) throw new Error('Ambiguous draft identity.');
  let release = matches[0];
  if (release && (!release.draft || release.prerelease || !refresh)) throw new Error('Published releases are immutable; refreshing drafts requires explicit approval.');
  try { await github.rest.git.getRef({...repo, ref:`tags/${tag}`}); throw new Error('Tag already exists; refusing to retarget it.'); }
  catch (error) { if (error.status !== 404) throw error; }
  if (!release) {
    if (!releases.some(r => !r.draft && !r.prerelease) && version !== '1.0.0') throw new Error('The first release must be 1.0.0.');
    ({data:release} = await github.rest.repos.createRelease({...repo, tag_name:tag, target_commitish:commit, name, body, draft:true, prerelease:false}));
  } else if (release.tag_name !== tag) {
    // GitHub can assign an untagged-* placeholder when an update omits tag_name.
    ({data:release} = await github.rest.repos.updateRelease({...repo, release_id:release.id, tag_name:tag, draft:true}));
  }
  const {data:readback} = await github.rest.repos.getRelease({...repo, release_id:release.id});
  return assertDraft(readback, version);
}
function transientGitHubError(error) {
  const status = Number(error.status ?? error.response?.status), headers = error.response?.headers ?? {};
  return [408,429,500,502,503,504].includes(status)
    || status === 403 && (headers['retry-after'] !== undefined || headers['x-ratelimit-remaining'] === '0')
    || ['ECONNRESET','ETIMEDOUT','EAI_AGAIN','ECONNREFUSED','UND_ERR_CONNECT_TIMEOUT','UND_ERR_SOCKET','ASSET_CHANGED'].includes(error.code ?? error.cause?.code)
    || status === 422 && error.response?.data?.errors?.some(item => item.code === 'already_exists' && item.resource === 'ReleaseAsset');
}
async function retryGitHub(operation, {attempts=4, baseDelayMs=1000, maxDelayMs=10000, sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}) {
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 6 || !Number.isFinite(baseDelayMs) || baseDelayMs < 0 || !Number.isFinite(maxDelayMs) || maxDelayMs < baseDelayMs || maxDelayMs > 30000) throw new Error('Invalid bounded GitHub retry policy.');
  for (let attempt=0; attempt<attempts; attempt++) {
    try { return await operation(); }
    catch (error) {
      if (attempt === attempts-1 || !transientGitHubError(error)) throw error;
      const retryAfter=error.response?.headers?.['retry-after'];
      const seconds=Number(retryAfter), serverDelay=retryAfter===undefined?0:Number.isFinite(seconds)?seconds*1000:Math.max(0,Date.parse(retryAfter)-Date.now());
      // Never retry earlier than a server-requested wait; fail instead of an
      // unbounded sleep when GitHub asks for more than this operation permits.
      if (serverDelay > maxDelayMs) throw error;
      await sleep(Math.min(maxDelayMs,Math.max(baseDelayMs*2**attempt,serverDelay||0)));
    }
  }
}
function verifyAsset(asset, {name, size, digest}) {
  if (asset?.name !== name || asset.size !== size || asset.digest !== digest || asset.state !== 'uploaded') throw new Error(`Upload readback failed: ${name}`);
}
function verifyAssetSet(assets, expected) {
  if (assets.length!==expected.length || new Set(expected.map(asset=>asset.name)).size!==expected.length) throw new Error('Unexpected release asset set.');
  for (const item of expected) {
    const matches=assets.filter(asset=>asset.name===item.name);
    if(matches.length!==1 || item.id!==undefined && matches[0].id!==item.id)throw new Error(`Missing/ambiguous release asset: ${item.name}`);
    verifyAsset(matches[0],item);
  }
}
async function uploadFiles(github, repo, {id, version, commit, files, reuse = false, replaceMetadata = false, retry}) {
  const release_id=Number(id);
  const requireDraft=async()=>assertDraft((await github.rest.repos.getRelease({...repo,release_id})).data,version,commit);
  for (const file of files) {
    const bytes=fs.readFileSync(file), name=require('node:path').basename(file);
    const expected={name,size:bytes.length,digest:'sha256:'+require('node:crypto').createHash('sha256').update(bytes).digest('hex')};
    await retryGitHub(async()=>{
      await requireDraft();
      const assets=await github.paginate(github.rest.repos.listReleaseAssets,{...repo,release_id});
      const matches=assets.filter(asset=>asset.name===name);
      const complete=matches.filter(asset=>asset.state==='uploaded');
      if (complete.length>1 || matches.some(asset=>asset.state!=='uploaded' && !(asset.state==='starter' && !asset.digest))) throw new Error(`Ambiguous existing asset: ${name}`);
      // GitHub can report the full intended size on an incomplete starter.
      // State and absence of a digest identify it; never infer completion by size.
      for (const asset of matches.filter(asset=>asset.state==='starter' && !asset.digest)) {
        await requireDraft();
        const fresh=(await github.rest.repos.getReleaseAsset({...repo,asset_id:asset.id})).data;
        if(fresh.state!=='starter'||fresh.digest)throw Object.assign(new Error('Asset changed during reconciliation.'),{code:'ASSET_CHANGED'});
        try { await github.rest.repos.deleteReleaseAsset({...repo,asset_id:asset.id}); } catch (error) { if(error.status!==404)throw error; }
      }
      if (complete.length) {
        const asset=complete[0];
        if (asset.size===expected.size && asset.digest===expected.digest) {
          verifyAsset((await github.rest.repos.getReleaseAsset({...repo,asset_id:asset.id})).data,expected);return;
        }
        if (!replaceMetadata || name!=='latest.json') throw new Error(`Existing asset bytes differ: ${name}`);
        await requireDraft();
        try { await github.rest.repos.deleteReleaseAsset({...repo,asset_id:asset.id}); } catch (error) { if(error.status!==404)throw error; }
      }
      await requireDraft();
      const {data:asset}=await github.rest.repos.uploadReleaseAsset({...repo,release_id,name,data:bytes,
        headers:{'content-type':'application/octet-stream','content-length':bytes.length}});
      // Independent readback binds successful writes to their actual SHA-256,
      // including a retry whose previous response was lost after server commit.
      verifyAsset((await github.rest.repos.getReleaseAsset({...repo,asset_id:asset.id})).data,expected);
    },retry);
  }
}
async function probeAttachment(github, repo, release, version, suffix) {
  assertDraft(release, version);
  const name = `preflight-${suffix}.txt`, data = Buffer.from('ScribeForge release attachment permission check\n');
  const {data:asset} = await github.rest.repos.uploadReleaseAsset({...repo, release_id:release.id, name, data,
    headers:{'content-type':'text/plain','content-length':data.length}});
  await github.rest.repos.deleteReleaseAsset({...repo, asset_id:asset.id});
}
async function probeTagPermissions(github, repo, commit, suffix) {
  if (!/^[a-f0-9]{40}$/.test(commit) || !/^[0-9]+-[0-9]+$/.test(suffix)) throw new Error('Invalid tag probe identity.');
  const ref = `tags/scribeforge-release-preflight-${suffix}`;
  await github.rest.git.createRef({...repo, ref:`refs/${ref}`, sha:commit});
  try {
    const {data} = await github.rest.git.getRef({...repo, ref});
    if (data.object.sha !== commit) throw new Error('Tag permission probe commit mismatch.');
  } finally { await github.rest.git.deleteRef({...repo, ref}); }
}
async function publishDraft(github, repo, {id, version, commit}) {
  const {data:release} = await github.rest.repos.getRelease({...repo, release_id:Number(id)});
  assertDraft(release, version, commit);
  const tag = `v${version}`;
  let ref;
  try { ({data:ref} = await github.rest.git.getRef({...repo, ref:`tags/${tag}`})); }
  catch (error) { if (error.status !== 404) throw error; }
  if (ref && (ref.object.type !== 'commit' || ref.object.sha !== commit)) throw new Error('Existing tag does not match the validated commit.');
  if (!ref) await github.rest.git.createRef({...repo, ref:`refs/tags/${tag}`, sha:commit});
  const {data:verified} = await github.rest.git.getRef({...repo, ref:`tags/${tag}`});
  if (verified.object.sha !== commit || verified.object.type !== 'commit') throw new Error('Final tag readback mismatch.');
  await github.rest.repos.updateRelease({...repo, release_id:release.id, tag_name:tag, target_commitish:commit, draft:false, prerelease:false, make_latest:'true'});
  const {data:published} = await github.rest.repos.getRelease({...repo, release_id:release.id});
  if (published.draft || published.prerelease || published.tag_name !== tag || published.target_commitish !== commit) throw new Error('Publication readback mismatch.');
}
function verifyRun(run, jobs, workflowId, commit) {
  if (run.workflow_id !== workflowId || run.head_sha !== commit || run.head_branch !== 'main' || run.event !== 'workflow_dispatch' || run.status !== 'completed') throw new Error('Artifact run does not match the exact reviewed app commit/workflow.');
  for (const name of ['validation / source','review',
    'validation / build (macos-15, aarch64-apple-darwin, arm64, dmg,app)',
    'validation / build (macos-15-intel, x86_64-apple-darwin, x86_64, dmg,app)',
    'validation / build (windows-latest, x86_64-pc-windows-msvc, nsis)']) {
    const job = jobs.find(j => j.name === name);
    if (job?.conclusion !== 'success') throw new Error(`Required validation missing: ${name}`);
    if (name.startsWith('validation / build')) for (const step of ['Verify actual updater artifact signatures and versions','Real installed-app update and restart using signed production bytes']) {
      if (!job.steps?.some(s => s.name === step && s.conclusion === 'success')) throw new Error(`Required proof missing: ${step}`);
    }
  }
}
module.exports = {assertRelease, assertDraft, ensureDraft, uploadFiles, probeAttachment, probeTagPermissions, publishDraft, verifyRun, retryGitHub, verifyAssetSet};
