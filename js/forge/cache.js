import { browserStore, libraryStore } from '../scribeforge/storage.js';
import { forgeEnvironment } from './forge-config.js';

const stores = new Map();
export function cloudStore(uid) {
  if (!/^[\w-]{1,128}$/.test(uid ?? '')) throw new Error('Invalid account.');
  const key = `scribeforge.forge.${forgeEnvironment().mode}.${uid}`;
  if (stores.has(key)) return stores.get(key);
  let database;
  const open = () => database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(key + '.metadata', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('values');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  }).catch(error => { database = null; throw error; });
  async function value(action, name, fallback) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('values', action === 'get' ? 'readonly' : 'readwrite', { durability: 'strict' });
      const request = action === 'get' ? tx.objectStore('values').get(name) : tx.objectStore('values').put(fallback, name);
      tx.oncomplete = () => resolve(action === 'get' ? request.result ?? fallback : fallback);
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Account cache could not be saved.'));
    });
  }
  const store = {
    ...libraryStore(browserStore(globalThis.indexedDB, key + '.manuscripts', null)),
    getPreference: (name, fallback = null) => value('get', name, fallback),
    setPreference: (name, content) => value('set', name, content),
  };
  stores.set(key, store);
  return store;
}
