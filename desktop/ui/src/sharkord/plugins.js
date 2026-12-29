// The calls of the plugin screens, which the app answers instead of a server.

import i18n from 'i18next';
import { invoke } from '../app-bridge';
import { requestConfirmation } from './dialogs';

// the app names the reason, the text for it is in strings.js
const ask = async (command, args) => {
  try {
    return await invoke(command, args);
  } catch (reason) {
    const name = `error_${String(reason).replaceAll('-', '_')}`;

    throw new Error(i18n.exists(`app:${name}`) ? i18n.t(`app:${name}`) : String(reason));
  }
};

const install = {
  mutate: ({ pluginId, version }) => ask('install_plugin', { id: pluginId, version })
};

// one with a part for the app can do more than those in the pages of servers
const isTrusted = async (id) => {
  const { name, app } = (await listPlugins()).find((plugin) => plugin.id === id) ?? {};

  return (
    !app ||
    requestConfirmation({
      title: i18n.t('app:pluginInAppTitle', { name }),
      message: i18n.t(app.program ? 'app:pluginWithProgram' : 'app:pluginInApp'),
      confirmLabel: i18n.t('app:pluginEnable'),
      cancelLabel: i18n.t('app:cancel')
    })
  );
};

const client = {
  plugins: {
    install,
    update: install,
    remove: { mutate: ({ pluginId }) => ask('remove_plugin', { id: pluginId }) },
    toggle: {
      mutate: async ({ pluginId, enabled }) => {
        if (enabled && !(await isTrusted(pluginId))) {
          throw new Error(i18n.t('app:pluginStaysOff'));
        }

        await ask('set_plugin_enabled', { id: pluginId, enabled });
      }
    }
  }
};

export const getTRPCClient = () => client;
export const usePluginsEnabled = () => true;
export const fetchCatalog = () => ask('get_plugin_catalog');
export const listPlugins = () => ask('get_plugins');
export const uploadPluginArchive = async (file) =>
  ask('install_plugin_archive', new Uint8Array(await file.arrayBuffer()));
