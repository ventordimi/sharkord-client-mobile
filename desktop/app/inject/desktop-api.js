// `window.sharkordDesktop`, what the Sharkord client looks for. The contract is
// packages/shared/src/desktop.ts in the Sharkord repository.

const host = window.__sharkordHost;

const BRIDGE_VERSION = 1;

const bridge = {
  getServerListVisible: () => host.invoke('rail_visible'),
  onServerListVisibleChange: (listener) => host.on('rail-visible', listener),
  toggleServerList: () => host.invoke('toggle_rail'),
  openSettings: () => host.invoke('open_settings'),

  setUnreadState: (unread) => host.send('page_unread', { unread }),
  setConnectionState: (connection) => host.send('page_connection', { connection }),
  setVoiceActive: (active) => host.send('page_voice', { active }),

  // a share already comes with its sound, see screen-share.js
  startSystemAudio: async () => false,
  stopSystemAudio: async () => {},

  showNotification: ({ title, body, target }) =>
    host.send('notify', {
      title,
      body,
      target: target ?? null,
      ...window.__sharkordSender(target ?? undefined)
    }),
  onNotificationClick: (listener) => host.on('notification-click', listener),

  setHotkeys: (bindings) => host.invoke('set_hotkeys', { bindings }),
  getHotkeyCapabilities: async () => ({ keyUp: true, systemManaged: false }),
  onHotkey: (listener) => host.on('hotkey', ({ actionId, phase }) => listener(actionId, phase)),
  onHotkeyErrors: () => () => {}
};

let isClaimed = false;

const entry = {
  version: BRIDGE_VERSION,

  connect(clientVersion) {
    if (isClaimed || !Number.isInteger(clientVersion)) {
      return undefined;
    }

    isClaimed = true;

    // the client goes on like in a browser then
    if (clientVersion !== BRIDGE_VERSION) {
      const mismatch = clientVersion < BRIDGE_VERSION ? 'server-outdated' : 'app-outdated';

      host.send('page_mismatch', { mismatch });

      return undefined;
    }

    host.send('page_connected');

    return bridge;
  }
};

Object.defineProperty(window, 'sharkordDesktop', { value: Object.freeze(entry) });
