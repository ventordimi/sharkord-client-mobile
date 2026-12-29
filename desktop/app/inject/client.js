// Reaches into the running Sharkord client: its Redux store, its device
// settings and its connection. None of that is a public interface, so every
// part copes with not finding what it looks for.

const host = window.__sharkordHost;

const FIND_EVERY_MS = 500;
// far above the numbers the client itself counts up from one
const FIRST_REQUEST_ID = 1_000_000_000;
const REQUEST_TIMEOUT_MS = 12_000;

const root = () => {
  const element = document.getElementById('root');
  const key = element && Object.keys(element).find((name) => name.startsWith('__reactContainer$'));

  return key ? element[key] : null;
};

// goes through the tree React keeps, without recursion as that can be deep
const findInTree = (pick) => {
  // the container is the first of two versions, the current one has the children
  const container = root();
  const pending = [container?.stateNode?.current ?? container];

  while (pending.length > 0) {
    const fiber = pending.pop();

    if (!fiber) {
      continue;
    }

    const found = pick(fiber.memoizedProps ?? {});

    if (found) {
      return found;
    }

    pending.push(fiber.sibling, fiber.child);
  }

  return undefined;
};

let store;

const getStore = () => {
  store ??= findInTree(({ store: candidate }) =>
    typeof candidate?.getState === 'function' && candidate.getState().server ? candidate : undefined
  );

  return store;
};

// not kept, a new one comes with every change
const getDevices = () =>
  findInTree(({ value }) =>
    typeof value?.saveDevices === 'function' && value.devices ? value : undefined
  );

const waitFor = async (find) => {
  for (;;) {
    const found = find();

    if (found) {
      return found;
    }

    await new Promise((resolve) => setTimeout(resolve, FIND_EVERY_MS));
  }
};

// the client's own connection. a second one would be a second login
let socket;
let lastRequestId = FIRST_REQUEST_ID;

const requests = new Map();

const parse = (data) => {
  try {
    const parsed = JSON.parse(data);

    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    // keep alive messages are plain text
    return [];
  }
};

const takeAnswer = ({ id, result, error }) => {
  const request = requests.get(id);

  if (request) {
    requests.delete(id);

    if (error) {
      request.reject(
        Object.assign(new Error(error.message ?? 'the server refused'), { code: error.data?.code })
      );
    } else {
      request.resolve(result?.data);
    }
  }
};

const watch = (candidate) => {
  candidate.addEventListener('open', () => {
    socket = candidate;
  });
  candidate.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') {
      parse(data).forEach(takeAnswer);
    }
  });
  candidate.addEventListener('close', () => {
    requests.forEach(({ reject }) => reject(new Error('disconnected')));
    requests.clear();
  });
};

const NativeWebSocket = window.WebSocket;

window.WebSocket = new Proxy(NativeWebSocket, {
  construct(target, args, newTarget) {
    const created = Reflect.construct(target, args, newTarget);

    if (new URL(created.url).host === location.host) {
      watch(created);
    }

    return created;
  }
});

const isJoined = () =>
  socket?.readyState === NativeWebSocket.OPEN && getStore()?.getState().server.connected;

const ask = (method, path, input) =>
  new Promise((resolve, reject) => {
    // before the client has joined, the server answers nobody
    if (!isJoined()) {
      reject(new Error('disconnected'));

      return;
    }

    lastRequestId += 1;

    const id = lastRequestId;

    requests.set(id, { resolve, reject });
    setTimeout(() => {
      if (requests.delete(id)) {
        reject(new Error('the server does not answer'));
      }
    }, REQUEST_TIMEOUT_MS);
    socket.send(JSON.stringify({ id, jsonrpc: '2.0', method, params: { path, input } }));
  });

const query = (path, input) => ask('query', path, input);
const mutate = (path, input) => ask('mutation', path, input);

let isOutdated = false;

const reload = () => {
  if (isOutdated && document.hidden && !getStore()?.getState().server.currentVoiceChannelId) {
    location.reload();
  }
};

document.addEventListener('visibilitychange', reload);
setInterval(reload, 5_000);

const client = {
  getStore,
  getDevices,
  waitForStore: () => waitFor(getStore),
  waitForDevices: () => waitFor(() => (getDevices()?.loading === false ? getDevices() : undefined)),
  query,
  mutate,

  // as soon as the page is out of sight and nobody talks in it
  reloadUnnoticed() {
    isOutdated = true;
    reload();
  }
};

Object.defineProperty(window, '__sharkordClient', { value: Object.freeze(client) });

// someone can only be in one call, whatever the number of servers
host.on('leave-voice', async () => {
  const { dispatch, getState } = await client.waitForStore();

  if (!getState().server.currentVoiceChannelId) {
    return;
  }

  // what the client's own leaveVoice does
  dispatch({
    type: 'server/updateOwnVoiceState',
    payload: { webcamEnabled: false, sharingScreen: false }
  });
  dispatch({ type: 'server/setPinnedCard', payload: undefined });
  dispatch({ type: 'server/setCurrentVoiceChannelId', payload: undefined });

  try {
    await client.mutate('voice.leave');
  } catch (error) {
    console.warn('[sharkord app] could not leave the call', error);
    // the connection going away ends the call for sure
    location.reload();
  }
});
