// What a plugin can ask of the app in its own name. All of it ends with the
// plugin: nothing it listens to reaches it once it is turned off.

import i18n from 'i18next';
import { invoke, listen, send, state } from '../app-bridge';
import { showMenu } from '../menus';

const PART = 4 * 1024 * 1024;

export const createContext = (id) => {
  const ending = [];
  let isOver = false;
  let onMediaAction = () => {};

  // for the event of the app, or only what is for this plugin
  const on = (event, listener, pick = (payload) => payload) => {
    listen(event, ({ payload }) => !isOver && listener(pick(payload))).then((stop) =>
      isOver ? stop() : ending.push(stop)
    );
  };
  const onOwn = (event, listener, name) =>
    on(event, (payload) => payload.plugin === id && listener(payload[name]));

  const ask = (command, args) =>
    isOver ? Promise.reject(new Error('the plugin is turned off')) : invoke(command, args);

  const context = {
    id,
    // called when the plugin is turned off
    onEnd: (task) => ending.push(task),

    // the program it brings: a method by the name it has there. that starts it
    call: (method, params) => ask('plugin_call', { plugin: id, method, params }),
    onEvents: (listener) => onOwn('plugin-events', listener, 'events'),
    // it broke down, the next call starts it again
    onProgramEnded: (listener) => onOwn('plugin-ended', listener),

    // a file the program keeps
    toFileUrl: (path) => `http://plugin.localhost/${id}/data?path=${encodeURIComponent(path)}`,
    saveFile: (path, name) => ask('plugin_save_file', { plugin: id, path, name }),
    // where it can write something for the user, and that it did
    getExportFolder: () => ask('plugin_export_folder'),
    tellSaved: (path) => ask('plugin_saved', { path }),
    // gives a file to the program: `use` gets its path, and it is gone afterwards
    withFile: async (file, use, onProgress = () => {}) => {
      const fileId = crypto.randomUUID();
      const name = new URLSearchParams([[file.name, '']]).toString().slice(0, -1);
      let path;

      try {
        // an empty file is one part too
        for (let start = 0; start === 0 || start < file.size; start += PART) {
          path = await invoke(
            'plugin_put_file',
            new Uint8Array(await file.slice(start, start + PART).arrayBuffer()),
            { headers: { plugin: id, id: fileId, name, first: start === 0 ? '1' : '0' } }
          );
          onProgress(Math.min(1, (start + PART) / file.size));
        }

        return await use(path);
      } finally {
        send('plugin_drop_file', { plugin: id, id: fileId });
      }
    },

    // `target` comes back when it is clicked
    notify: ({ title, body, target }) =>
      !isOver && send('plugin_notify', { plugin: id, title, body, target }),
    onNotificationClick: (listener) => onOwn('plugin-open', listener, 'target'),

    // there is one call at a time, whoever is in one of a server leaves it
    setInCall: (isActive) => send('plugin_in_call', { active: isActive }),
    // someone joined a call on a server
    onLeaveCall: (listener) => on('leave-call', listener),
    // { actionId, phase }, only during a call
    onHotkey: (listener) => on('hotkey', listener),

    // a menu at the mouse, see ui/src/menus.js
    showMenu: (...args) => !isOver && showMenu(...args),
    // the same for a file only, as Delta Chat 1.0 asks for it
    showMediaMenu: ({ isPicture }) =>
      context.showMenu(new Event('contextmenu'), {
        download: () => onMediaAction('download'),
        'copy-picture': isPicture && (() => onMediaAction('copy-picture'))
      }),
    onMediaAction: (listener) => {
      onMediaAction = listener;
    },
    copyPicture: (png) => ask('page_picture', { png }),

    // nobody can be linked to someone in an account that is gone
    forgetAccount: (serverId) =>
      send('set_links', {
        links: state
          .get()
          .links.map((link) => ({
            ...link,
            members: link.members.filter((member) => member.serverId !== serverId)
          }))
          .filter(({ members }) => members.length > 1)
      }),

    // { ru: { key: text }, en: { … } }, for `useTranslation(id)`
    addTexts: (texts) => {
      for (const [language, entries] of Object.entries(texts)) {
        i18n.addResourceBundle(language, id, entries, true, true);
      }
    }
  };

  return {
    context,
    end: () => {
      ending.splice(0).forEach((task) => {
        try {
          task();
        } catch (error) {
          console.error(`${id}: did not end well`, error);
        }
      });
      isOver = true;
    }
  };
};
