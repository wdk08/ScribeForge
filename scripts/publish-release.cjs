const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { retryGitHub, uploadFiles, verifyAssetSet, assertDraft } = require('./release-attachments.cjs');

// Used only by the existing tag-triggered workflow. Local development never calls it.
module.exports = async ({ github, context }) => {
  const repo = { owner: 'wdk08', repo: 'ScribeForge' };
  if (context.repo.owner !== repo.owner || context.repo.repo !== repo.repo) throw new Error('Unexpected release repository.');
  const tag = process.env.RELEASE_TAG;
  const version = JSON.parse(fs.readFileSync('package.json')).version;
  if (tag !== `v${version}`) throw new Error('Release version mismatch.');
  let ref = (await github.rest.git.getRef({ ...repo, ref: 'tags/' + tag })).data.object;
  if (ref.type === 'tag') ref = (await github.rest.git.getTag({ ...repo, tag_sha: ref.sha })).data.object;
  const commit = ref.sha;
  if (ref.type !== 'commit' || !/^[a-f0-9]{40}$/.test(commit)) throw new Error('Invalid release source.');
  const files = fs.readdirSync('dist/release-assets').sort().map(file => path.join('dist/release-assets', file));
  const expected = files.map(file => {
    const bytes = fs.readFileSync(file);
    return { name: path.basename(file), size: bytes.length, digest: 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex') };
  });
  let release;
  await retryGitHub(async () => {
    const matches = (await github.paginate(github.rest.repos.listReleases, repo)).filter(item => item.tag_name === tag);
    if (matches.length > 1) throw new Error('Ambiguous release identity.');
    release = matches[0];
    if (!release) {
      release = (await github.rest.repos.createRelease({
        ...repo, tag_name: tag, target_commitish: commit, name: 'ScribeForge ' + tag,
        body: fs.readFileSync('dist/release-notes.md', 'utf8'), draft: true, prerelease: false,
      })).data;
    }
  });
  if (!release.draft) {
    if (release.prerelease || release.target_commitish !== commit) throw new Error('Published release source mismatch.');
    verifyAssetSet(await github.paginate(github.rest.repos.listReleaseAssets, { ...repo, release_id: release.id }), expected);
    return;
  }
  assertDraft(release, version, commit);
  await uploadFiles(github, repo, { id: release.id, version, commit, files });
  const assets = await github.paginate(github.rest.repos.listReleaseAssets, { ...repo, release_id: release.id });
  verifyAssetSet(assets, expected);
  await retryGitHub(async () => {
    const fresh = (await github.rest.repos.getRelease({ ...repo, release_id: release.id })).data;
    if (!fresh.draft) {
      if (fresh.target_commitish !== commit || fresh.prerelease) throw new Error('Publication readback mismatch.');
      return;
    }
    assertDraft(fresh, version, commit);
    await github.rest.repos.updateRelease({ ...repo, release_id: release.id, draft: false, make_latest: 'true' });
  });
};
