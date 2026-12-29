// The way from a webview to the app, looks like that of Tauri: the screens and the scripts
// of the desktop client run on it as they are. `port` is given by Bridge.kt, only to the
// origin the webview is for.

const port = window.__sharkordPort;
// a message is a text, larger things go in parts
const PART = 1024 * 1024;

const waiting = new Map();
let lastId = 0;

port.onmessage = ({ data }) => {
  const { id, value, error } = JSON.parse(data);
  const call = waiting.get(id);

  waiting.delete(id);

  if (error === undefined) {
    call?.resolve(value);
  } else {
    call?.reject(error);
  }
};

const post = (command, args) =>
  new Promise((resolve, reject) => {
    lastId += 1;
    waiting.set(lastId, { resolve, reject });
    port.postMessage(JSON.stringify({ id: lastId, command, args }));
  });

const toBase64 = (bytes) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes]));
  });

const invoke = async (command, args = {}, options = {}) => {
  const isRaw = args instanceof Uint8Array || args instanceof ArrayBuffer;

  if (!isRaw) {
    return post(command, args);
  }

  const bytes = new Uint8Array(args);
  let body = null;

  for (let start = 0; start === 0 || start < bytes.length; start += PART) {
    const part = bytes.subarray(start, start + PART);

    body = await post('put_body', {
      body,
      part: part.length > 0 ? await toBase64(part) : ''
    });
  }

  return post(command, { ...options.headers, body });
};

const define = (name, value) => Object.defineProperty(window, name, { value });

define('__TAURI_INTERNALS__', Object.freeze({ invoke, metadata: config.metadata }));
