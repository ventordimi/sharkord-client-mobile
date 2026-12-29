// The settings screens store what they always do, in localStorage. From there
// it goes to all servers, and what is changed on a server comes back here.

import { createSharedSettings } from '../../app/inject/shared-settings.js';
import { listen, send } from './app-bridge';
import { currentTheme, isThemeSetting, showTheme } from './themes';

const HOTKEYS = 'sharkord-hotkey-bindings';
const DEVICES = 'sharkord-devices-settings';
const MIC_MODE = 'sharkord-mic-mode';

let saveDevices;
let onThemeChange = () => {};

// the devices provider gives its function here, once it is on screen
export const connectDevices = (save) => {
  saveDevices = save;
};

export const connectThemes = (listener) => {
  onThemeChange = listener;
};

const sendTheme = () => send('set_theme', { theme: currentTheme() });

const apply = async (name, text) => {
  if (name === HOTKEYS) {
    const { hotkeys } = await import('@/lib/hotkeys/dispatcher');

    hotkeys.setBindings(JSON.parse(text));
  } else if (name === MIC_MODE) {
    const { micModeChanged } = await import('./sharkord/features');

    micModeChanged();
  } else if (name === DEVICES) {
    saveDevices?.(JSON.parse(text));
  } else if (isThemeSetting(name)) {
    showTheme();
    sendTheme();
    onThemeChange();
  }
};

export const startSharedSettings = (values) => {
  const settings = createSharedSettings({
    values,
    send: (changes) => {
      send('set_shared', { values: changes });

      if (Object.keys(changes).some(isThemeSetting)) {
        sendTheme();
      }
    },
    apply
  });

  listen('state', ({ payload }) => settings.receiveNew(payload.shared));
  showTheme();
  sendTheme();
};
