// The link between these scripts and the app, runs first. `config` comes from
// src/pages.rs: { origin, captureUrl, pictureUrl, shared, theme }.

const listeners = new Map();

const host = {
  config,

  invoke: (command, args) => window.__TAURI_INTERNALS__.invoke(command, args),

  // for calls whose answer nobody waits for
  send(command, args) {
    host.invoke(command, args).catch((error) => {
      console.warn(`[sharkord app] ${command} failed`, error);
    });
  },

  on(event, listener) {
    const all = listeners.get(event) ?? new Set();

    all.add(listener);
    listeners.set(event, all);

    return () => all.delete(listener);
  },

  // the app calls this through eval
  receive(event, payload) {
    for (const listener of listeners.get(event) ?? []) {
      try {
        listener(payload);
      } catch (error) {
        console.error(`[sharkord app] ${event} listener failed`, error);
      }
    }
  }
};

Object.defineProperty(window, '__sharkordHost', { value: Object.freeze(host) });
