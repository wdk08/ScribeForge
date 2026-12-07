import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import uploads from '../../scripts/release-attachments.cjs';
import { hostingReleaseCommit } from '../../scripts/hosting-release.mjs';

test('release uploads reconcile a lost response, bound retries, and reject published or mismatched assets', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'scribeforge-upload-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filename = join(directory, 'ScribeForge_aarch64.app.tar.gz');
  await writeFile(filename, 'signed fixture');
  const commit = 'a'.repeat(40), assets = [];
  let attempts = 0, published = false;
  const repos = {
    async getRelease() { return { data: { id: 1, tag_name: 'v2.0.0', target_commitish: commit, draft: !published, prerelease: false } }; },
    listReleaseAssets() {},
    async getReleaseAsset({ asset_id }) { return { data: assets.find(item => item.id === asset_id) }; },
    async uploadReleaseAsset({ name, data }) {
      attempts++;
      const item = { id: 1, name, size: data.length, digest: 'sha256:' + createHash('sha256').update(data).digest('hex'), state: 'uploaded' };
      assets.push(item);
      throw Object.assign(new Error('Response lost after upload committed'), { code: 'ECONNRESET' });
    },
  };
  const github = { rest: { repos }, paginate: async () => [...assets] };
  const args = { id: 1, version: '2.0.0', commit, files: [filename], retry: { sleep: async () => {} } };
  await uploads.uploadFiles(github, { owner: 'wdk08', repo: 'ScribeForge' }, args);
  assert.equal(attempts, 1);
  assert.equal(assets.length, 1);
  assets[0].digest = 'sha256:wrong';
  await assert.rejects(uploads.uploadFiles(github, { owner: 'wdk08', repo: 'ScribeForge' }, args), /bytes differ/);
  published = true;
  await assert.rejects(uploads.uploadFiles(github, { owner: 'wdk08', repo: 'ScribeForge' }, args), /unpublished draft/);
  let calls = 0;
  await assert.rejects(uploads.retryGitHub(async () => { calls++; throw Object.assign(new Error('server'), { status: 503 }); }, { sleep: async () => {} }));
  assert.equal(calls, 4);
});

test('Hosting requires the exact public stable release and a ScribeForge-only deployment boundary', async () => {
  const commit = 'a'.repeat(40);
  const input = { version: '2.0.0', release: { draft: false, prerelease: false, tag_name: 'v2.0.0', target_commitish: commit }, tag: { type: 'commit', sha: commit }, workflow: 'ScribeForge desktop release', workflowCommit: commit };
  assert.equal(hostingReleaseCommit(input), commit);
  assert.throws(() => hostingReleaseCommit({ ...input, workflowCommit: 'b'.repeat(40) }), /mismatch/);
  assert.throws(() => hostingReleaseCommit({ ...input, release: { ...input.release, draft: true } }), /stable/);
  const config = JSON.parse(await readFile('firebase.json'));
  assert.equal(config.hosting.site, 'scribe-forgestudios');
  assert.equal(config.hosting.public, 'dist/hosting');
  const workflow = await readFile('.github/workflows/firebase-hosting.yml', 'utf8');
  assert.match(workflow,/if: false &&/);
  assert.match(workflow, /SCRIBEFORGE_FIREBASE_DEPLOY_ENABLED/);
  assert.match(workflow, /hosting-broker\.mjs/);
  assert.doesNotMatch(workflow, /service_account:|gcloud.*add-iam|hosting:script-forgestudios/);
});
