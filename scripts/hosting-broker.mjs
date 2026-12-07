import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

const broker = new URL(process.env.HOSTING_BROKER_URL ?? 'https://not-configured.invalid');
if (broker.protocol !== 'https:' || broker.hostname.endsWith('.invalid') || broker.username || broker.password || broker.hash) throw new Error('An approved ScribeForge Hosting broker is required.');
const audience = 'scribeforge-hosting';
const tokenURL = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
tokenURL.searchParams.set('audience', audience);
const tokenResponse = await fetch(tokenURL, { headers: { Authorization: 'Bearer ' + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN } });
if (!tokenResponse.ok) throw new Error('GitHub OIDC authentication failed.');
const { value: token } = await tokenResponse.json();
async function files(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filename = join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await files(filename));
    else if (entry.isFile()) {
      const data = await readFile(filename);
      result.push({ path: relative('dist/hosting', filename), sha256: createHash('sha256').update(data).digest('hex'), data: data.toString('base64') });
    } else throw new Error('Unexpected Hosting artifact.');
  }
  return result;
}
const response = await fetch(broker, {
  method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ site: 'scribe-forgestudios', projectId: 'forge-62b54', commit: process.env.HOSTING_SOURCE_COMMIT, files: await files('dist/hosting') }),
});
if (!response.ok) throw new Error('ScribeForge Hosting deployment was rejected: ' + response.status);
console.log('ScribeForge Hosting deployment accepted.');
