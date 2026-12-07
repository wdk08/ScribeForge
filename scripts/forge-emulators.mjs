import { cp, mkdtemp, rm, symlink, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const backend = fileURLToPath(new URL('../../backend/', import.meta.url));
const scratch = await mkdtemp(join(tmpdir(), 'forge-studios-emulators-'));
try {
  for (const name of ['firebase.json', '.firebaserc', 'firestore.rules', 'firestore.indexes.json', 'storage.rules']) {
    await cp(join(backend, name), join(scratch, name));
  }
  const offset=Number(process.env.SCRIBEFORGE_EMULATOR_PORT_OFFSET??0);
  if(!Number.isInteger(offset)||offset<0||offset>10000)throw new Error('Invalid emulator port offset.');
  if(offset){const path=join(scratch,'firebase.json'),config=JSON.parse(await readFile(path));
   for(const name of ['auth','firestore','functions','storage'])config.emulators[name].port+=offset;
   config.emulators.hub={host:'127.0.0.1',port:4400+offset};config.emulators.logging={host:'127.0.0.1',port:4500+offset};
   await writeFile(path,JSON.stringify(config));
  }
  await symlink(join(backend, 'functions'), join(scratch, 'functions'), 'dir');
  const command = process.argv[2] ? ['emulators:exec', process.argv[2]] : ['emulators:start'];
  const child = spawn(process.execPath, [
    join(backend, 'node_modules/firebase-tools/lib/bin/firebase.js'), ...command,
    '--project', 'demo-forgestudios', '--only', 'auth,firestore,storage,functions',
  ], { cwd: scratch, stdio: 'inherit' });
  const stop = () => child.kill('SIGINT');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.exitCode = await new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
