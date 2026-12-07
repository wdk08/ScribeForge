// Versioned, lossless transport. Native STF files keep their existing portable format.
import { gzip, Gunzip } from 'fflate';
import { decodeManuscript } from '../scribeforge/model.js';

export const limits = Object.freeze({ compressed: 10_000_000, expanded: 48_000_000, asset: 10_000_000, assets: 101 });
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
export const sha256 = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2, '0')).join('');
const validHash = hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);
const exact = (value, names) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));

export function compress(bytes) {
  return new Promise((resolve, reject) => {
    let cancel;
    const timer = setTimeout(() => {
      cancel?.();
      reject(new Error('The compression worker did not finish. Your local manuscript is preserved.'));
    }, 30000);
    try {
      cancel = gzip(bytes, { level: 6, mtime: 0 }, (error, data) => {
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(data);
      });
    } catch (error) { clearTimeout(timer); reject(error); }
  });
}

export async function expand(bytes, expectedBytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length > limits.compressed ||
    !Number.isSafeInteger(expectedBytes) || expectedBytes < 1 || expectedBytes > limits.expanded) throw new Error('Unsupported cloud snapshot size.');
  let size = 0;
  const chunks = [];
  const stream = new Gunzip(chunk => {
    size += chunk.length;
    if (size > expectedBytes) throw new Error('Cloud snapshot exceeds its declared decompressed size.');
    chunks.push(chunk);
  });
  // Bound work/output per input chunk and yield so large documents cannot block typing.
  for (let offset = 0; offset < bytes.length; offset += 256) {
    stream.push(bytes.subarray(offset, offset + 256), offset + 256 >= bytes.length);
    if (offset % 65536 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (size !== expectedBytes) throw new Error('Cloud snapshot is incomplete.');
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}

export async function packProject(project) {
  decodeManuscript(project);
  const assets = new Map();
  async function extract(value, artwork = false) {
    if (artwork && typeof value === 'string' && /^data:image\/(png|jpeg);base64,/.test(value)) {
      const [header, data] = value.split(',');
      const raw = atob(data);
      if (raw.length > limits.asset) throw new Error('An image exceeds the managed project-file limit.');
      const bytes = Uint8Array.from(raw, char => char.charCodeAt(0));
      const hash = await sha256(bytes);
      const mime = header.slice(5, header.indexOf(';'));
      assets.set(hash, { hash, mime, bytes });
      return { $asset: hash, mime };
    }
    if (Array.isArray(value)) return Promise.all(value.map(item => extract(item)));
    if (value && typeof value === 'object') {
      const entries = [];
      for (const [key, item] of Object.entries(value)) entries.push([key, await extract(item, key === 'backgroundImage' || key === 'src' && value.type === 'image')]);
      return Object.fromEntries(entries);
    }
    return value;
  }
  const document = await extract(project);
  const raw = encoder.encode(JSON.stringify({ format: 'scribeforge-cloud', version: 1, document }));
  if (raw.length > limits.expanded) throw new Error('The manuscript exceeds the supported cloud snapshot size. Export a local STF copy.');
  const bytes = await compress(raw);
  if (bytes.length > limits.compressed) throw new Error('The compressed manuscript exceeds the managed 10 MB project-file limit.');
  return { bytes, hash: await sha256(bytes), expandedBytes: raw.length, assets: [...assets.values()] };
}

export function validateManifest(value) {
  if (!exact(value, ['format', 'version', 'snapshot', 'assets']) || value.format !== 'scribeforge-cloud-manifest' || value.version !== 1 ||
    !exact(value.snapshot, ['fileId', 'hash', 'bytes', 'expandedBytes']) || !Array.isArray(value.assets) || value.assets.length > limits.assets) throw new Error('Unsupported cloud project format.');
  for (const item of [value.snapshot, ...value.assets]) {
    if (typeof item.fileId !== 'string' || !/^[\w-]{1,128}$/.test(item.fileId) || !validHash(item.hash) ||
      !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > limits.asset) throw new Error('Invalid cloud asset descriptor.');
  }
  if (!Number.isSafeInteger(value.snapshot.expandedBytes) || value.snapshot.expandedBytes < 1 || value.snapshot.expandedBytes > limits.expanded ||
    value.snapshot.bytes > limits.compressed || new Set(value.assets.map(item => item.hash)).size !== value.assets.length ||
    value.assets.some(item => !exact(item, ['fileId', 'hash', 'bytes', 'mime']) || !['image/png', 'image/jpeg'].includes(item.mime)) ||
    value.assets.reduce((sum, item) => sum + item.bytes, 0) > 12 * 1024 * 1024) throw new Error('Invalid cloud asset limits.');
  return value;
}

export async function unpackProject(manifest, download) {
  validateManifest(manifest);
  async function verified(item) {
    const bytes = await download(item);
    if (!(bytes instanceof Uint8Array) || bytes.length !== item.bytes || await sha256(bytes) !== item.hash) throw new Error('Cloud file integrity check failed. The local manuscript was kept.');
    return bytes;
  }
  const compressed = await verified(manifest.snapshot);
  const raw = await expand(compressed, manifest.snapshot.expandedBytes);
  const envelope = JSON.parse(decoder.decode(raw));
  if (!exact(envelope, ['format', 'version', 'document']) || envelope.format !== 'scribeforge-cloud' || envelope.version !== 1) throw new Error('Unsupported cloud serialization version.');
  const sources = new Map();
  for (const asset of manifest.assets) {
    const bytes = await verified(asset);
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
    sources.set(asset.hash, btoa(binary));
  }
  const used = new Set();
  let restoredArtworkSize = 0;
  function restore(value) {
    if (value && typeof value === 'object' && Object.hasOwn(value, '$asset')) {
      if (!exact(value, ['$asset', 'mime']) || !['image/png', 'image/jpeg'].includes(value.mime) || !sources.has(value.$asset)) throw new Error('A required cloud image is missing.');
      used.add(value.$asset);
      const url = `data:${value.mime};base64,${sources.get(value.$asset)}`;
      restoredArtworkSize += url.length;
      if (restoredArtworkSize > 12 * 1024 * 1024) throw new Error('Restored artwork exceeds the native cover limit.');
      return url;
    }
    if (Array.isArray(value)) return value.map(restore);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, restore(item)]));
    return value;
  }
  const project = restore(envelope.document);
  if (used.size !== sources.size) throw new Error('Cloud snapshot contains unreferenced image data.');
  return decodeManuscript(project);
}
