// What plugins of the app can do with notifications of messages, beyond the title and the
// text of `context.notify`: `window.__SHARKORD_NOTICES__`. Plugins from before 0.12 know it
// as `__SHARKORD_PHONE__`, phones had it first.
//
//   notify(plugin, letter)    { chat, account, group, groupPicture, sender, senderId, picture,
//                               text, target }, the pictures are files of the plugin's program
//   clear(plugin, chat)       it was read
//   onAction(plugin, listener)  of its buttons: ({ kind: 'send' | 'read', text, target }) => Promise

import { listen, send } from './app-bridge';

const listeners = new Map();
// a plugin that is still starting gets them later
let waiting = [];

const answer = async ({ id, plugin, kind, text, target }) => {
  let error = null;

  try {
    await listeners.get(plugin)({ kind, text, target });
  } catch (reason) {
    error = String(reason?.message ?? reason);
  }

  send('plugin_answer_letter', { plugin, id, error });
};

export const startNotices = () => {
  listen('notice-action', ({ payload }) => {
    if (listeners.has(payload.plugin)) {
      answer(payload);
    } else {
      waiting.push(payload);
    }
  });

  window.__SHARKORD_NOTICES__ = {
    notify: (plugin, letter) => send('plugin_letter', { plugin, letter }),
    clear: (plugin, chat) => send('plugin_clear_letter', { plugin, chat: String(chat) }),
    onAction(plugin, listener) {
      listeners.set(plugin, listener);

      const due = waiting.filter((action) => action.plugin === plugin);

      waiting = waiting.filter((action) => action.plugin !== plugin);
      due.forEach(answer);

      return () => listeners.get(plugin) === listener && listeners.delete(plugin);
    }
  };
  window.__SHARKORD_PHONE__ = window.__SHARKORD_NOTICES__;
};
