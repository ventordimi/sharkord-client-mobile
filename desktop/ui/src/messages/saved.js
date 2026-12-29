// What the user saved for themselves, "Favourites". A plugin with accounts has a chat for
// that, which is on all devices of the user: then it is the only one, and what was kept here
// moves there. Without such a plugin the notes stay on this device.

import { createValue, listen } from '../app-bridge';
import { isSavedChat, SAVED } from './contacts';

export { SAVED };

const STORE = 'notes';

// { id, text, at, files: [{ name, type, blob }] }, the oldest first
export const notes = createValue([]);

let database;

const open = () => {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('sharkord-saved', 1);

    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return database;
};

const run = async (mode, use) => {
  const transaction = (await open()).transaction(STORE, mode);
  const request = use(transaction.objectStore(STORE));

  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
};

const reload = async () =>
  notes.set((await run('readonly', (store) => store.getAll())).sort((a, b) => a.at - b.at));

export const addNote = async ({ text = '', files = [] }) => {
  const note = {
    id: crypto.randomUUID(),
    text,
    at: Date.now(),
    files: files.map((file) => ({ name: file.name, type: file.type, blob: file }))
  };

  await run('readwrite', (store) => store.put(note));
  await reload();
};

export const removeNote = async (id) => {
  await run('readwrite', (store) => store.delete(id));
  await reload();
};

// a plugin that has a chat for this, and the "server" of the chat
const findHome = (extensions) => {
  for (const { parts } of extensions) {
    const { addSaved, conversations } = parts.messages ?? {};
    const found =
      addSaved &&
      // the main one of the contact, see contacts.js
      Object.entries(conversations.get())
        .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
        .find(([, { conversations: chats }]) => chats.some(isSavedChat));

    if (found) {
      return { add: (note) => addSaved(found[0], note) };
    }
  }

  return null;
};

const toFile = ({ name, type, blob }) => new File([blob], name, { type });

let moving = Promise.resolve();

// one after the other, and each is only gone from here once it is there
export const moveNotes = (extensions) => {
  moving = moving.then(async () => {
    const home = findHome(extensions);

    for (const { id, text, files } of home ? notes.get() : []) {
      await home.add({ text, files: files.map(toFile) });
      await removeNote(id);
    }
  });
  moving = moving.catch((error) => console.warn('the notes stay here', error));

  return moving;
};

export const save = async (extensions, note) => {
  const home = findHome(extensions);

  await (home ? home.add({ files: [], ...note }) : addNote(note));
};

// for another device, as JSON

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const toBlob = (base64, type) =>
  new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type });

export const packNotes = () =>
  Promise.all(
    notes.get().map(async ({ files, ...note }) => ({
      ...note,
      files: await Promise.all(
        files.map(async ({ name, type, blob }) => ({ name, type, data: await toBase64(blob) }))
      )
    }))
  );

// the same note twice is one
export const unpackNotes = async (packed) => {
  for (const { id, text, at, files } of packed) {
    const note = {
      id: String(id),
      text: String(text ?? ''),
      at: Number(at) || Date.now(),
      files: (files ?? []).map(({ name, type, data }) => ({ name, type, blob: toBlob(data, type) }))
    };

    await run('readwrite', (store) => store.put(note));
  }

  await reload();
};

export const startSaved = ({ getExtensions, onSaved }) => {
  const update = () => moveNotes(getExtensions());

  reload().then(update, (error) => console.warn('no notes', error));
  listen('notes', ({ payload }) => unpackNotes(payload).then(update, console.warn));
  // "To favourites" in the menu of a message
  listen('save-text', ({ payload }) =>
    save(getExtensions(), { text: payload }).then(() => onSaved(null), onSaved)
  );
};
