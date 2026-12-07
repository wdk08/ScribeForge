import { desktop } from './storage.js';
import { setupUpdates } from '../forge/updates.js';

export function connectUpdates(save = async () => {}) {
  if (!desktop?.event?.listen) return;
  window.scribeForgeBeforeClose = save;
  window.scribeForgeDev = typeof __SCRIBEFORGE_DEV__ !== 'undefined' && __SCRIBEFORGE_DEV__;
  let controller;
  void setupUpdates().then(value => { controller = value; }).catch(console.error);
  return { get busy() { return controller?.busy ?? false; } };
}
