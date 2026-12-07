export const isDesktop = () => Boolean(globalThis.window?.__TAURI__);
export const invokeDesktop = (command, args) => window.__TAURI__.core.invoke(command, args);
