// Direct messages for the app, which lists those of all servers together. The
// conversation itself is the server's own, shown without its left side bar.

const host = window.__sharkordHost;
const client = window.__sharkordClient;

const REPORT_DELAY_MS = 200;

// the app's screens do not go through the proxy of this server, if it has one
const pictureUrl = (file) => {
  if (!file) {
    return null;
  }

  const url = new URL(`/public/${encodeURIComponent(file.name)}`, location.origin);

  if (file._accessToken) {
    url.searchParams.set('accessToken', file._accessToken);
  }

  if (file._accessTokenExpiresAt) {
    url.searchParams.set('expires', file._accessTokenExpiresAt);
  }

  const { pictureUrl: prefix } = host.config;

  return prefix ? prefix + encodeURIComponent(url.href) : url.href;
};

const SHORTCODE = /:([\w+-]+):/g;
// what the page drew in place of a shortcode, for example with a plugin
const drawn = new Map();

const findDrawn = (shortcode) => {
  const known = drawn.get(shortcode);

  if (known) {
    return known;
  }

  const names = [`:${shortcode}:`, shortcode];
  const image = [...document.images].find(
    ({ alt, title, dataset, currentSrc }) =>
      /^(https?|data):/.test(currentSrc) &&
      ([alt, title].includes(names[0]) ||
        [dataset.name, dataset.emoji, dataset.shortcode].some((name) => names.includes(name)))
  );

  // the app's screens can not reach other hosts through the proxy
  if (!image || (host.config.pictureUrl && !image.currentSrc.startsWith('data:'))) {
    return null;
  }

  drawn.set(shortcode, image.currentSrc);

  return image.currentSrc;
};

// pictures for the shortcodes in a name. what is left is a common emoji or text
const findEmojis = (name) => {
  const { emojis } = client.getStore().getState().server;
  const found = {};

  for (const [, shortcode] of name.matchAll(SHORTCODE)) {
    const custom = emojis.find((emoji) => emoji.name === shortcode);
    const url = (custom && pictureUrl(custom.file)) ?? findDrawn(shortcode);

    if (url) {
      found[shortcode] = url;
    }
  }

  return found;
};

const toPerson = ({ id, name, avatar, status }) => ({
  userId: id,
  name,
  emojis: findEmojis(name),
  avatarUrl: pictureUrl(avatar),
  isOnline: !!status && status !== 'offline'
});

const summarize = ({ server }) => {
  const people = new Map(server.users.map((user) => [user.id, user]));

  return {
    isConnected: server.connected,
    isEnabled: server.publicSettings?.directMessagesEnabled !== false,
    ownUserId: server.ownUserId ?? null,
    conversations: server.directMessages
      .filter(
        ({ userId, closedAt, lastMessageAt }) =>
          people.has(userId) && (closedAt === null || lastMessageAt > closedAt)
      )
      .map(({ channelId, userId, lastMessageAt }) => ({
        ...toPerson(people.get(userId)),
        channelId,
        lastMessageAt,
        unread: server.readStatesMap[channelId] ?? 0
      }))
  };
};

// only set while the app shows a conversation of this server
const CONVERSATION = 'data-app-conversation';
const style = document.createElement('style');

style.textContent = `[${CONVERSATION}] [data-testid=left-sidebar] { display: none !important; }`;

// what was open before, to go back to
let before = null;

const markPage = (isConversation) => {
  document.documentElement.toggleAttribute(CONVERSATION, isConversation);
  document.head.append(style);
};

const showDirect = (isOpen, channelId) => {
  const { dispatch } = client.getStore();

  dispatch({ type: 'server/setDmsOpen', payload: isOpen });
  dispatch({ type: 'app/setSelectedDmChannelId', payload: channelId });
};

const answers = {
  people: () => {
    const { users, ownUserId } = client.getStore().getState().server;

    return users.filter(({ id, banned }) => id !== ownUserId && !banned).map(toPerson);
  },

  enter: async ({ userId }) => {
    const { server, app } = client.getStore().getState();

    if (!server.connected) {
      throw new Error('disconnected');
    }

    const known = summarize({ server }).conversations.find((entry) => entry.userId === userId);
    const { channelId } = known ?? (await client.mutate('dms.open', { userId }));

    before ??= {
      isOpen: server.dmsOpen,
      channelId: app.selectedDmChannelId,
      serverChannelId: server.selectedChannelId
    };
    markPage(true);
    showDirect(true, channelId);

    // the client's own click does this as well
    if (server.readStatesMap[channelId] > 0) {
      client
        .getStore()
        .dispatch({ type: 'server/setChannelReadState', payload: { channelId, count: 0 } });
      client.mutate('channels.markAsRead', { channelId }).catch(() => {});
    }

    return null;
  },

  // for another device of the user, see transfer.rs
  login: () => localStorage.getItem('sharkord-auto-login-token'),

  // the server hides it until the next message
  close: async ({ channelId }) => {
    await client.mutate('dms.close', { channelId });

    return null;
  },

  // asked for again until it is `true`, see erase-conversation.js
  erase: ({ channelId }) => window.__sharkordErase(channelId),

  leave: () => {
    markPage(false);

    if (before) {
      const { isOpen, channelId, serverChannelId } = before;

      before = null;
      showDirect(isOpen, channelId);

      // opening the messages closed it
      if (serverChannelId) {
        client
          .getStore()
          .dispatch({ type: 'server/setSelectedChannelId', payload: serverChannelId });
      }
    }

    return null;
  }
};

host.on('request', async ({ id, kind, args }) => {
  try {
    if (!client.getStore()) {
      throw new Error('disconnected');
    }

    host.send('page_answer', { id, value: await answers[kind](args), error: null });
  } catch (error) {
    host.send('page_answer', { id, value: null, error: error.message });
  }
});

client.waitForStore().then((store) => {
  let reported;
  let timer;

  const report = () => {
    timer = undefined;

    const value = summarize(store.getState());
    const serialized = JSON.stringify(value);

    if (serialized !== reported) {
      reported = serialized;
      host.send('page_direct_messages', { value });
    }
  };

  store.subscribe(() => {
    timer ??= setTimeout(report, REPORT_DELAY_MS);

    if (!before) {
      return;
    }

    const { connected, dmsOpen } = store.getState().server;

    // the app asks again once the connection is back
    if (!connected || !dmsOpen) {
      before = null;
      markPage(false);
    }

    // a link to a channel was followed, that needs the whole page
    if (connected && !dmsOpen) {
      host.send('page_left_conversation');
    }
  });
  report();
  // a page draws names later than it knows them
  setInterval(report, 5_000);
});
