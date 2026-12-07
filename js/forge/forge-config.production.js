import { productionConfig } from './production-config.js';
export { productionConfig } from './production-config.js';
export const forgeEnvironment = () => ({ mode: 'production', live: false, emulator: false, ports: {}, functionsBase: 'https://us-central1-forge-62b54.cloudfunctions.net/', config: productionConfig });
export const forgeOrigin = 'https://forgestudios.web.app';
export const profileURL = uid => `${forgeOrigin}/#/author/${encodeURIComponent(uid)}`;
export const publicationURL = id => `${forgeOrigin}/#/read/${encodeURIComponent(id)}`;
