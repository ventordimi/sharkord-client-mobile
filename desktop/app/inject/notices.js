// Notifications of messages. The client decides about those of the channels, and leaves
// out what its settings say. Two things are always told of, unless the channel is muted:
// messages that are only for the user, and those that name them. The app shows one
// message once, whoever tells of it.

const host = window.__sharkordHost;
const client = window.__sharkordClient;

const MENTION = /<[^>]*data-type="(mention|role-mention)"[^>]*>/g;
const idIn = (tag, name) => Number(tag.match(new RegExp(`${name}="(\\d+)"`))?.[1]);

const isNamed = (content, userId, roleIds) =>
  [...(content ?? '').matchAll(MENTION)].some(([tag, kind]) =>
    kind === 'mention'
      ? idIn(tag, 'data-user-id') === userId
      : roleIds.includes(idIn(tag, 'data-role-id'))
  );

// `null` when there is nothing to tell
const toNotice = ({ server, app }, message, isHidden) => {
  const channel = server.channels.find(({ id }) => id === message.channelId);
  const own = server.users.find(({ id }) => id === server.ownUserId);

  if (!channel || !message.userId || message.userId === server.ownUserId) {
    return null;
  }

  const isDm = !!channel.isDm;

  if (
    (app?.mutedChannelIds ?? []).includes(channel.id) ||
    !(isDm || isNamed(message.content, server.ownUserId, own?.roleIds ?? []))
  ) {
    return null;
  }

  const isOpen = isDm
    ? server.dmsOpen && app?.selectedDmChannelId === channel.id
    : !server.dmsOpen && server.selectedChannelId === channel.id;

  // an answer in a thread is not seen with the channel
  if (isOpen && !isHidden && !message.parentMessageId) {
    return null;
  }

  return {
    channelId: channel.id,
    messageId: message.id,
    parentMessageId: message.parentMessageId ?? undefined,
    isDm
  };
};

const toText = (html) => {
  const { body } = new DOMParser().parseFromString(
    (html ?? '').replace(/<(br|\/p|\/li|\/div)\b/g, '\n<$1'),
    'text/html'
  );

  return body.textContent.replace(/\n{2,}/g, '\n').trim();
};

const nameOf = (id) =>
  client.getStore()?.getState().server.users.find((user) => user.id === id);

const describe = (message, channelId) => {
  const user = nameOf(message?.userId);

  // what a plugin writes has a name of its own
  if (!user || message.pluginId) {
    return {};
  }

  const { avatar } = user;
  const picture = avatar && new URL(`/public/${encodeURIComponent(avatar.name)}`, location.origin);

  if (picture && avatar._accessToken) {
    picture.searchParams.set('accessToken', avatar._accessToken);
  }

  if (picture && avatar._accessTokenExpiresAt) {
    picture.searchParams.set('expires', avatar._accessTokenExpiresAt);
  }

  const { channels } = client.getStore().getState().server;

  return {
    sender: { id: user.id, name: user.name, picture: picture?.href ?? null },
    channel: channels.find(({ id }) => id === channelId)?.name ?? null
  };
};

// who a message is from. desktop-api.js adds it to what the client says
window.__sharkordSender = ({ channelId, messageId } = {}) =>
  describe(
    Object.values(client?.getStore()?.getState().server.messagesMap ?? {})
      .flat()
      .find(({ id }) => id === messageId),
    channelId
  );

// the buttons of a notification
const NOTICE_ANSWERS = {
  // whoever answers has read it
  send: async ({ channelId, message }) => {
    await client.mutate('messages.send', message);
    client.mutate('channels.markAsRead', { channelId }).catch(console.warn);
  },
  read: ({ channelId }) => client.mutate('channels.markAsRead', { channelId })
};

host?.on('notice-action', async ({ id, kind, args }) => {
  try {
    await NOTICE_ANSWERS[kind](args);
    host.send('page_answer', { id, value: null, error: null });
  } catch (error) {
    host.send('page_answer', { id, value: null, error: error.message });
  }
});

client?.waitForStore().then((store) => {
  const { dispatch } = store;
  let counts = {};

  const tell = (message) => {
    const target = toNotice(store.getState(), message, document.hidden);

    if (target) {
      const about = describe(message, message.channelId);

      host.send('notify', {
        title: about.sender?.name ?? '',
        body: toText(message.content),
        target: { type: 'message', ...target },
        ...about
      });
    }
  };

  store.dispatch = (action) => {
    const result = dispatch(action);

    if (action?.type === 'server/addMessages' && action.payload?.isLive) {
      try {
        action.payload.messages.forEach(tell);
      } catch (error) {
        console.warn('[sharkord app] could not tell of a message', error);
      }
    }

    return result;
  };

  store.subscribe(() => {
    const { readStatesMap } = store.getState().server;

    if (readStatesMap === counts) {
      return;
    }

    // read here or on another device, its notification has no use any more
    for (const [id, count] of Object.entries(counts)) {
      if (count > 0 && !readStatesMap[id]) {
        host.send('page_read', { channelId: Number(id) });
      }
    }

    counts = readStatesMap;
  });
});
