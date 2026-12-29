// Deletes the messages of a conversation. The server has no call for all of them,
// so they go one by one, as if each was deleted by hand. It lets people delete their
// own messages, and those of others only with the permission for it.

const PAGE_LENGTH = 100;
// the app waits 15 seconds for an answer
const STEP_MS = 5_000;
const PAUSE_MS = 2_000;

// `query` and `mutate` ask the server, `getOwnId` tells who asks
const createEraser = ({ query, mutate, getOwnId, wait, now }) => {
  const running = new Map();

  // every `yield` is a place to stop and tell how far it is
  const patiently = async function* (task) {
    for (;;) {
      try {
        return await task();
      } catch (error) {
        if (error.code !== 'TOO_MANY_REQUESTS') {
          throw error;
        }
      }

      await wait(PAUSE_MS);
      yield 0;
    }
  };

  const erase = async function* (path, place, rights) {
    let cursor = null;

    do {
      const page = yield* patiently(() => query(path, { ...place, cursor, limit: PAGE_LENGTH }));

      for (const { id, userId, replyCount } of page.messages) {
        const isOwn = userId === getOwnId();
        let isGone = false;

        if (isOwn || rights.hasOthers) {
          try {
            yield* patiently(() => mutate('messages.delete', { messageId: id }));
            isGone = true;
          } catch (error) {
            if (error.code === 'NOT_FOUND') {
              continue;
            }

            if (isOwn || error.code !== 'FORBIDDEN') {
              throw error;
            }

            rights.hasOthers = false;
          }
        }

        // the answers below a message go with it
        if (isGone) {
          yield 1;
        } else if (replyCount > 0) {
          yield* erase('messages.getThread', { parentMessageId: id }, rights);
        }
      }

      cursor = page.nextCursor;
    } while (cursor);
  };

  // goes on for a few seconds. `true` once nothing is left to delete, or how many
  // messages are gone so far
  return async (channelId) => {
    const work = running.get(channelId) ?? {
      steps: erase('messages.get', { channelId }, { hasOthers: true }),
      count: 0
    };
    const end = now() + STEP_MS;

    running.set(channelId, work);

    try {
      while (now() < end) {
        const { done, value } = await work.steps.next();

        if (done) {
          running.delete(channelId);

          return true;
        }

        work.count += value;
      }
    } catch (error) {
      running.delete(channelId);

      throw error;
    }

    return work.count;
  };
};

if (window.__sharkordHost) {
  const client = window.__sharkordClient;

  Object.defineProperty(window, '__sharkordErase', {
    value: createEraser({
      query: client.query,
      mutate: client.mutate,
      getOwnId: () => client.getStore().getState().server.ownUserId,
      wait: (time) => new Promise((resolve) => setTimeout(resolve, time)),
      now: () => performance.now()
    })
  });
}
