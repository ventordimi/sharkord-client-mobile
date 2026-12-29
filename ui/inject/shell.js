// What the app's own screens expect of Tauri besides `invoke`, and the first things they know.

const listeners = new Map();

const listen = async (event, listener) => {
  const all = listeners.get(event) ?? new Set();

  all.add(listener);
  listeners.set(event, all);

  return () => all.delete(listener);
};

// the app calls this
window.__sharkordEmit = (event, payload) => {
  for (const listener of listeners.get(event) ?? []) {
    try {
      listener({ event, payload });
    } catch (error) {
      console.error(`${event} listener failed`, error);
    }
  }
};

window.__sharkordLanguage = config.language;
window.__TAURI__ = {
  core: { invoke: window.__TAURI_INTERNALS__.invoke },
  event: { listen }
};
