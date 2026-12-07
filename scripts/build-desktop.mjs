import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, context } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
export const legalFiles = ['LICENSE', 'COPYRIGHT', 'THIRD_PARTY_NOTICES.md', 'SOURCE_CODE.md'];
const assets = [
  'index.html', 'editor.html', 'ScribeForge.png', 'js/theme.js',
  ...['editor', 'home', 'files', 'layout', 'editor-features', 'theme', 'prose', 'table-read', 'profanity', 'writing-statistics', 'forge', 'updates'].map(name => `css/${name}.css`),
];

export async function copyNotices(output) {
  for (const file of legalFiles) await cp(resolve(root, file), resolve(output, file));
  const runtimeLicenses = ['jspdf', 'fflate', 'orderedmap', 'rope-sequence', 'w3c-keyname',
    '@babel/runtime', 'canvg', 'core-js', 'dompurify', 'fast-png', 'html2canvas', 'iobuffer', 'pako', 'raf', 'svg-pathdata',
    ...['commands', 'history', 'keymap', 'model', 'state', 'transform', 'view'].map(name => `prosemirror-${name}`)];
  const licenseFiles = [
    ['@grpc/grpc-js', 'LICENSE', 'firebase-apache-2'],
    ['idb', 'LICENSE', 'firebase-idb'],
    ...runtimeLicenses.map(pkg => [pkg, 'LICENSE', pkg.replace('/', '-')]),
    ['dompurify', 'LICENSE-MPL', 'dompurify-mpl'],
    ['performance-now', 'license.txt', 'performance-now'],
    ['rgbcolor', 'LICENSE.md', 'rgbcolor'],
    ['stackblur-canvas', 'LICENSE-MIT.txt', 'stackblur-canvas'],
  ];
  await mkdir(resolve(output, 'notices'), { recursive: true });
  for (const [pkg, filename, label] of licenseFiles) {
    await cp(resolve(root, 'node_modules', pkg, filename), resolve(output, 'notices', `${label}.txt`));
  }
}

export async function prepare(target, dev, watch = false) {
  await build({
    absWorkingDir: root, entryPoints: ['js/forge/sdk.js'], bundle: true, format: 'esm', minify: true,
    target: 'es2022', outfile: resolve(root, 'vendor/firebase/sdk.mjs'), legalComments: 'linked',
  });
  if (dev && !['emulator', 'live'].includes(process.env.SCRIBEFORGE_FIREBASE_MODE ?? 'emulator')) throw new Error('Invalid development Firebase mode.');
  if (dev && !Number.isInteger(Number(process.env.SCRIBEFORGE_EMULATOR_PORT_OFFSET ?? 0))) throw new Error('Invalid emulator port offset.');
  const output = resolve(root, 'dist', target);
  await rm(output, { recursive: true, force: true });
  for (const asset of assets) {
    const path = resolve(output, asset);
    await mkdir(dirname(path), { recursive: true });
    await cp(resolve(root, asset), path);
  }
  await copyNotices(output);
  const options = {
    absWorkingDir: root, entryPoints: {
      library: 'js/scribeforge/home.js', manuscript: 'js/scribeforge/editor.js',
      ...(dev && process.env.SCRIBEFORGE_TEST_MODE === 'true' ? { 'forge-test': 'tests/scribeforge/emulator/test-entry.js' } : {}),
    },
    bundle: true, splitting: true, format: 'esm', target: ['safari15.6', 'chrome105', 'firefox103'], outdir: resolve(output, 'app'),
    define: {
      __SCRIBEFORGE_DEV__: JSON.stringify(dev), __SCRIBEFORGE_OFFLINE__: 'false',
      __SCRIBEFORGE_FIREBASE_MODE__: JSON.stringify(dev ? process.env.SCRIBEFORGE_FIREBASE_MODE ?? 'emulator' : 'production'),
      __SCRIBEFORGE_EMULATOR_OFFSET__: JSON.stringify(Number(process.env.SCRIBEFORGE_EMULATOR_PORT_OFFSET ?? 0)),
    },
    plugins: dev ? [] : [{
      name: 'production-forge-config',
      setup(builder) {
        builder.onResolve({ filter: /forge-config\.js$/ }, () => ({ path: resolve(root, 'js/forge/forge-config.production.js') }));
      },
    }],
    legalComments: 'linked', minify: !dev,
  };
  if (watch) {
    const devBundle = await context(options);
    await devBundle.rebuild();
    await devBundle.watch();
  } else await build(options);
  console.log(`Prepared ScribeForge ${target}: ${output}`);
  return output;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await prepare('desktop', process.argv.includes('--dev'));
}
