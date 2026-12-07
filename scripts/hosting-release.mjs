import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function hostingReleaseCommit({version,release,tag,workflow,workflowCommit,isAncestor=false}) {
 if(!/^\d+\.\d+\.\d+$/.test(version)||release.draft||release.prerelease||release.tag_name!==`v${version}`)throw new Error('A stable published release is required.');
 if(tag.type!=='commit'||!/^[a-f0-9]{40}$/.test(tag.sha)||release.target_commitish!==tag.sha)throw new Error('Published release and tag commit mismatch.');
 if(workflow==='ScribeForge desktop release'){
  if(tag.sha!==workflowCommit)throw new Error('Release commit mismatch.');
 }else if(workflow==='ScribeForge desktop release recovery'){
  if(!isAncestor)throw new Error('Recovered application commit must belong to the validated main history.');
 }else throw new Error('Untrusted release workflow.');
 return tag.sha;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const gh=path=>JSON.parse(execFileSync('gh',['api',path],{encoding:'utf8'}));
 const version=JSON.parse(readFileSync('package.json')).version;
 const release=gh(`repos/wdk08/ScribeForge/releases/tags/v${version}`);
 let tag=gh(`repos/wdk08/ScribeForge/git/ref/tags/v${version}`).object;
 if(tag.type==='tag')tag=gh(`repos/wdk08/ScribeForge/git/tags/${tag.sha}`).object;
 // Both refs come from GitHub; fetch-depth: 0 includes the reviewed main history.
 let isAncestor=false;if(/^[a-f0-9]{40}$/.test(tag.sha)&&/^[a-f0-9]{40}$/.test(process.env.RELEASE_WORKFLOW_COMMIT??'')){
  try{execFileSync('git',['merge-base','--is-ancestor',tag.sha,process.env.RELEASE_WORKFLOW_COMMIT]);isAncestor=true;}catch{}
 }
 const commit=hostingReleaseCommit({version,release,tag,workflow:process.env.RELEASE_WORKFLOW_NAME,workflowCommit:process.env.RELEASE_WORKFLOW_COMMIT,isAncestor});
 appendFileSync(process.env.GITHUB_OUTPUT,`commit=${commit}\n`);
 console.log(`Verified published ScribeForge v${version} source: ${commit}`);
}
