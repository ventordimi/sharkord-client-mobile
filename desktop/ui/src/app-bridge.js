// The link to the app: what it knows, and what the screens can ask of it.

const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;

export { invoke, listen };

// for calls whose answer nobody waits for
export const send = (command, args) =>
  invoke(command, args).catch((error) => console.error(`${command} failed`, error));

// a question to the page of a server, see app/inject/direct-messages.js
export const askPage = (serverId, kind, args = {}) => invoke('ask_page', { serverId, kind, args });

// these screens have no proxy, the app fetches for them, see app/src/media.rs
export const getPictureUrl = ({ id, proxy }, url) =>
  proxy && url ? `http://media.localhost/${id}?url=${encodeURIComponent(url)}` : url;

export const createValue = (initial) => {
  const listeners = new Set();
  let current = initial;

  return {
    get: () => current,
    set: (next) => {
      current = next;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);

      return () => listeners.delete(listener);
    }
  };
};

export const state = createValue(null);
// null while there is nothing to choose, see picker.jsx
export const offers = createValue(null);
export const directMessages = createValue({});
export const suggestedServer = createValue('');

export const setScreen = (screen) => send('set_screen', { screen });

export const start = async () => {
  await Promise.all([
    listen('state', ({ payload }) => state.set(payload)),
    listen('offers', ({ payload }) => offers.set(payload)),
    listen('suggest-server', ({ payload }) => suggestedServer.set(payload)),
    listen('direct-messages', ({ payload: { serverId, value } }) => {
      const { [serverId]: _, ...others } = directMessages.get();

      directMessages.set(value ? { ...others, [serverId]: value } : others);
    })
  ]);

  const everything = await invoke('get_state');

  offers.set(everything.offers);
  directMessages.set(everything.directMessages);
  state.set(everything.state);
};
