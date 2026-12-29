// Keeps hotkeys, devices, screen sharing and the theme the same on every
// server. The client stores them per server, in localStorage; the app holds
// the one version that counts. Also used by the app's own settings screen,
// see ui/vite.config.js.

const DEVICES = 'sharkord-devices-settings';
const NAMES = new Set([
  DEVICES,
  'sharkord-hotkey-bindings',
  'sharkord-mic-mode',
  'themes-plugin:theme',
  'themes-plugin:custom',
  'themes-plugin:anim'
]);
const DEVICE_KINDS = {
  microphoneId: 'audioinput',
  playbackId: 'audiooutput',
  webcamId: 'videoinput'
};
const LABEL = 'label:';

// the same device has another id on every server, only its name is the same
const listDevices = async (needsNames) => {
  const { mediaDevices } = navigator;

  if (!mediaDevices?.enumerateDevices) {
    return [];
  }

  const devices = await mediaDevices.enumerateDevices();

  if (!needsNames || devices.some(({ label }) => label)) {
    return devices;
  }

  // names are only told to a page that has used a device before
  try {
    const stream = await mediaDevices.getUserMedia({ audio: true });

    stream.getTracks().forEach((track) => track.stop());
  } catch {
    return devices;
  }

  return mediaDevices.enumerateDevices();
};

const parseSettings = (text) => {
  try {
    const parsed = JSON.parse(text);

    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
};

const isSpecial = (id) => !id || id === 'default' || id === 'communications';

const sorted = (settings) =>
  JSON.stringify(Object.fromEntries(Object.entries(settings).sort(([a], [b]) => (a < b ? -1 : 1))));

const toShared = async (text) => {
  const settings = parseSettings(text);

  if (!settings) {
    return null;
  }

  const ids = Object.keys(DEVICE_KINDS).map((name) => settings[name]);
  const devices = await listDevices(ids.some((id) => !isSpecial(id)));
  const shared = { ...settings };

  for (const [name, kind] of Object.entries(DEVICE_KINDS)) {
    const id = settings[name];
    const device = devices.find((entry) => entry.kind === kind && entry.deviceId === id);

    if (isSpecial(id)) {
      shared[name] = 'default';
    } else {
      shared[name] = device?.label ? `${LABEL}${device.label}` : 'default';
    }
  }

  return sorted(shared);
};

const fromShared = async (text) => {
  const settings = parseSettings(text);

  if (!settings) {
    return null;
  }

  const names = Object.keys(DEVICE_KINDS).filter((name) => settings[name]?.startsWith?.(LABEL));
  const devices = await listDevices(names.length > 0);

  for (const name of names) {
    const label = settings[name].slice(LABEL.length);
    const device = devices.find(
      (entry) =>
        entry.kind === DEVICE_KINDS[name] && entry.label === label && !isSpecial(entry.deviceId)
    );

    // unplugged, the default stands in
    settings[name] = device?.deviceId ?? 'default';
  }

  return JSON.stringify(settings);
};

// `send` passes changes to the app, `apply` brings a new value into the
// running page: (name, text) => void
const createSharedSettings = ({ values, send, apply }) => {
  const write = Storage.prototype.setItem;
  const before = localStorage.getItem(DEVICES);
  let known = { ...values };
  let hasStoredDevices = false;

  const report = async (name, text) => {
    const shared = name === DEVICES ? await toShared(text) : text;

    if (shared !== null && shared !== known[name]) {
      known = { ...known, [name]: shared };
      send({ [name]: shared });
    }
  };

  const receive = async (changes) => {
    known = { ...known, ...changes };

    for (const [name, value] of Object.entries(changes)) {
      const text = name === DEVICES ? await fromShared(value) : value;

      // a newer one may have come while the devices were listed
      if (text === null || known[name] !== value) {
        continue;
      }

      write.call(localStorage, name, text);
      apply(name, text);
    }
  };

  Storage.prototype.setItem = function setItem(name, value) {
    write.call(this, name, value);

    if (this !== localStorage || !NAMES.has(name)) {
      return;
    }

    // the client stores its devices once when it starts, that is no change
    if (name === DEVICES && !hasStoredDevices) {
      hasStoredDevices = true;

      return;
    }

    report(name, String(value));
  };

  // what can be written right away is, the client reads it when it starts
  for (const [name, value] of Object.entries(values)) {
    if (name !== DEVICES) {
      write.call(localStorage, name, value);
    }
  }

  if (values[DEVICES]) {
    receive({ [DEVICES]: values[DEVICES] });
  }

  // the first server with settings of its own gives them to all others
  for (const name of NAMES) {
    const own = name === DEVICES ? before : localStorage.getItem(name);

    if (!(name in values) && own !== null) {
      report(name, own);
    }
  }

  // from everything there is, takes what changed since
  const receiveNew = (all) => {
    const changes = Object.entries(all).filter(([name, value]) => known[name] !== value);

    if (changes.length > 0) {
      receive(Object.fromEntries(changes));
    }
  };

  return { receive, receiveNew };
};

const host = window.__sharkordHost;

if (host) {
  const client = window.__sharkordClient;
  const HOTKEYS = 'sharkord-hotkey-bindings';
  const applyDevices = async (text) => {
    const { saveDevices, devices } = await client.waitForDevices();
    const settings = JSON.parse(text);

    if (Object.entries(settings).some(([name, value]) => devices[name] !== value)) {
      saveDevices(settings);
    }
  };

  const apply = async (name, text) => {
    if (name === DEVICES) {
      await applyDevices(text);
    } else if (name === 'sharkord-mic-mode') {
      const { dispatch } = await client.waitForStore();

      dispatch({ type: 'app/setMicMode', payload: text });
    } else if (name === HOTKEYS) {
      // the app itself reacts to the keys, but the client's own list of them
      // is only read when it starts
      client.reloadUnnoticed();
    }
  };

  const settings = createSharedSettings({
    values: host.config.shared,
    send: (values) => host.send('page_shared', { values }),
    apply
  });

  host.on('shared', settings.receive);
}
