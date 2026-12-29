// Parts of plugins for the app itself, beyond the SDK of Sharkord. What they
// can bring is in README.md.

import { useSyncExternalStore } from 'react';
import { createValue, invoke, listen } from '../app-bridge';
import { createContext } from './context';
import { provideSdk } from './sdk';

const HOST = 'http://plugin.localhost';

// { id, name, version, parts }, those that run
export const extensions = createValue([]);
export const useExtensions = () => useSyncExternalStore(extensions.subscribe, extensions.get);

// by id: { version, end, style }
const running = new Map();
let turn = 0;

const addStyle = (folder) => {
  const style = document.createElement('link');

  style.rel = 'stylesheet';
  style.href = `${folder}/style.css`;
  // right after the app's own, a theme changes both
  document.querySelector('link[rel="stylesheet"]').after(style);

  return style;
};

const end = (id) => {
  const known = running.get(id);

  running.delete(id);
  extensions.set(extensions.get().filter((extension) => extension.id !== id));
  known?.end();
  known?.style.remove();
};

const begin = async ({ id, name, version }) => {
  turn += 1;

  const { context, end: endContext } = createContext(id);
  // one that is turned on again starts anew, with all it is made of
  const folder = `${HOST}/${id}/app/${turn}`;
  const own = { version, end: endContext, style: addStyle(folder) };

  running.set(id, own);

  try {
    const { activate } = await import(/* @vite-ignore */ `${folder}/index.js`);
    const parts = await activate(context);

    // it was turned off meanwhile
    if (running.get(id) === own) {
      extensions.set([...extensions.get(), { id, name, version, parts }]);
    }
  } catch (error) {
    console.error(`the plugin ${id} does not start`, error);

    if (running.get(id) === own) {
      end(id);
    }
  }
};

const update = (manifests) => {
  const wanted = new Map(manifests.map((manifest) => [manifest.id, manifest]));

  for (const [id, { version }] of running) {
    if (wanted.get(id)?.version !== version) {
      end(id);
    }
  }

  for (const [id, manifest] of wanted) {
    if (!running.has(id)) {
      begin(manifest);
    }
  }
};

export const startExtensions = async () => {
  provideSdk();
  await listen('app-plugins', ({ payload }) => update(payload));
  update(await invoke('get_app_plugins'));
};
