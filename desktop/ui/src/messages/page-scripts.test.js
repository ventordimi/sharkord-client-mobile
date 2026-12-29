// The scripts for the pages of the servers, which are no modules.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const load = (name, value) => {
  const code = readFileSync(new URL(`../../../app/inject/${name}`, import.meta.url), 'utf8');

  return new Function('window', `${code}\nreturn ${value};`)({});
};

const createEraser = load('erase-conversation.js', 'createEraser');
const createLoginKeeper = load('keep-login.js', 'createLoginKeeper');

const noticeOf = load('notices.js', 'toNotice');

const refuse = (code) => {
  throw Object.assign(new Error(code), { code });
};

// a server with the messages of a conversation, `own` is who asks
const createServer = ({ messages, canManage = false, limit = Infinity }) => {
  const left = new Map(messages.map((message) => [message.id, message]));
  let calls = 0;

  const page = (isShown, { cursor, limit: length }) => {
    const all = [...left.values()].filter(isShown).sort((a, b) => b.id - a.id);
    const rest = all.filter(({ id }) => !cursor || id < cursor.id);
    const shown = rest.slice(0, length);

    return {
      messages: shown.map((message) => ({
        ...message,
        replyCount: [...left.values()].filter(({ parent }) => parent === message.id).length
      })),
      nextCursor: rest.length > length ? { id: shown.at(-1).id } : null
    };
  };

  return {
    left,
    rest: () => {
      calls = 0;
    },
    query: async (path, input) =>
      path === 'messages.get'
        ? page(({ parent }) => !parent, input)
        : page(({ parent }) => parent === input.parentMessageId, input),
    mutate: async (_, { messageId }) => {
      calls += 1;

      if (calls > limit) {
        refuse('TOO_MANY_REQUESTS');
      }

      const message = left.get(messageId) ?? refuse('NOT_FOUND');

      if (message.userId !== 1 && !canManage) {
        refuse('FORBIDDEN');
      }

      left.delete(messageId);
      left.forEach(({ id, parent }) => parent === messageId && left.delete(id));
    }
  };
};

const eraseAll = async (server) => {
  let time = 0;
  const erase = createEraser({
    ...server,
    getOwnId: () => 1,
    wait: async (length) => {
      time += length;
      server.rest();
    },
    now: () => (time += 1)
  });
  const answers = [];

  while (answers.at(-1) !== true) {
    answers.push(await erase(7));
  }

  return answers;
};

const many = Array.from({ length: 250 }, (_, index) => ({ id: index + 1, userId: (index % 2) + 1 }));

test('without the permission only the own messages are deleted, answers too', async () => {
  const server = createServer({
    messages: [...many, { id: 300, userId: 1, parent: 2 }, { id: 301, userId: 2, parent: 2 }]
  });

  await eraseAll(server);
  assert.equal(server.left.size, 126);
  assert.ok([...server.left.values()].every(({ userId }) => userId === 2));
});

test('with the permission nothing is left', async () => {
  const server = createServer({ messages: many, canManage: true });

  await eraseAll(server);
  assert.equal(server.left.size, 0);
});

test('waits when the server takes no more, and tells how far it is', async () => {
  const server = createServer({ messages: many, limit: 20 });
  const answers = await eraseAll(server);

  assert.equal(server.left.size, 125);
  assert.ok(answers.length > 1);
  assert.ok(answers[0] > 0);
});

test('tells what went wrong and starts over after it', async () => {
  let isDown = true;
  const server = createServer({ messages: many });
  const erase = createEraser({
    ...server,
    query: (...args) => (isDown ? refuse('INTERNAL_SERVER_ERROR') : server.query(...args)),
    getOwnId: () => 1,
    wait: async () => {},
    now: () => 0
  });

  await assert.rejects(erase(7));
  isDown = false;
  assert.equal(await erase(7), true);
});

const TOKEN = 'sharkord-auto-login-token';
const KEPT = 'sharkord-app-kept-login';

const createStorage = (values = {}) => {
  const all = new Map(Object.entries(values));

  return {
    getItem: (name) => all.get(name) ?? null,
    setItem: (name, value) => all.set(name, value),
    removeItem: (name) => all.delete(name)
  };
};

const createToken = (exp) => `a.${btoa(JSON.stringify({ exp }))}.c`;
const good = createToken(Date.now() / 1000 + 3600);

const createPage = (changes = {}) => ({
  reloads: 0,
  isConnected: () => false,
  isWanted: () => false,
  isBusy: () => false,
  isServerThere: async () => true,
  wait: async () => {},
  reload() {
    this.reloads += 1;
  },
  ...changes
});

test('signs in again once the server is back', async () => {
  let asked = 0;
  const local = createStorage();
  const session = createStorage();
  const page = createPage({ isServerThere: async () => (asked += 1) > 3 });

  await createLoginKeeper({ local, session, page }).onRemoved(good);
  assert.equal(asked, 4);
  assert.equal(page.reloads, 1);

  // the page that was loaded anew
  createLoginKeeper({ local, session, page }).restore();
  assert.equal(local.getItem(TOKEN), good);
  assert.equal(local.getItem(KEPT), null);
});

test('whoever signs out stays signed out', async () => {
  for (const change of [{ isConnected: () => true }, { isWanted: () => true }]) {
    const local = createStorage({ [KEPT]: good });
    const page = createPage(change);

    await createLoginKeeper({ local, session: createStorage(), page }).onRemoved(good);
    assert.equal(local.getItem(KEPT), null);
    assert.equal(page.reloads, 0);
  }
});

test('an old login is of no use', async () => {
  const local = createStorage();
  const page = createPage();

  await createLoginKeeper({ local, session: createStorage(), page }).onRemoved(createToken(1));
  assert.equal(local.getItem(KEPT), null);
  assert.equal(page.reloads, 0);
});

test('gives up when the server refuses the login again and again', async () => {
  const local = createStorage();
  const session = createStorage();
  const page = createPage();

  for (let i = 0; i < 10; i += 1) {
    await createLoginKeeper({ local, session, page }).onRemoved(i < 6 ? good : null);
    createLoginKeeper({ local, session, page }).restore();
  }

  assert.equal(page.reloads, 5);
  assert.equal(local.getItem(KEPT), null);
});

test('direct messages and mentions are always told of', () => {
  const state = {
    server: {
      ownUserId: 1,
      users: [{ id: 1, roleIds: [7] }],
      channels: [{ id: 10, isDm: true }, { id: 20 }],
      dmsOpen: false,
      selectedChannelId: 20
    },
    app: { mutedChannelIds: [], selectedDmChannelId: 10 }
  };
  const message = (channelId, content, more) => ({ id: 5, channelId, userId: 2, content, ...more });
  const user = '<p><span data-type="mention" data-user-id="1">@me</span></p>';
  const role = '<p><span data-role-id="7" data-type="role-mention">@all</span></p>';

  assert.equal(noticeOf(state, message(10, '<p>hi</p>'), false).isDm, true);
  assert.equal(noticeOf(state, message(20, '<p>hi</p>'), true), null);
  assert.equal(noticeOf(state, message(20, user), true).channelId, 20);
  assert.equal(noticeOf(state, message(20, role), true).channelId, 20);
  assert.equal(noticeOf(state, message(20, user.replace('"1"', '"2"')), true), null);
  // on the screen
  assert.equal(noticeOf(state, message(20, user), false), null);
  assert.ok(noticeOf(state, message(20, user, { parentMessageId: 3 }), false));
  // of one's own, and muted
  assert.equal(noticeOf(state, message(10, 'x', { userId: 1 }), true), null);
  state.app.mutedChannelIds = [10];
  assert.equal(noticeOf(state, message(10, 'x'), true), null);
});

test('a login from another device does not replace one', () => {
  const storage = (values) => ({
    values,
    getItem: (name) => values[name] ?? null,
    setItem: (name, value) => {
      values[name] = value;
    },
    removeItem: (name) => delete values[name]
  });
  const token = `a.${btoa(JSON.stringify({ exp: Date.now() / 1000 + 100 }))}.c`;
  const fresh = storage({});
  const used = storage({ 'sharkord-auto-login-token': 'mine' });

  createLoginKeeper({ local: fresh, session: storage({}), page: {} }).restore(token);
  createLoginKeeper({ local: used, session: storage({}), page: {} }).restore(token);
  assert.equal(fresh.values['sharkord-auto-login-token'], token);
  assert.equal(used.values['sharkord-auto-login-token'], 'mine');
});
