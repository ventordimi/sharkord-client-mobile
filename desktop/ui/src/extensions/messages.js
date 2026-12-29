// The accounts of plugins in the messages, next to those of the servers.

import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { SAVED } from '../messages/contacts';
import { savedParts } from '../messages/saved-chat';
import { extensions, useExtensions } from '.';

const withMessages = (list) => list.filter(({ parts }) => parts.messages);

// the plugin an account belongs to, undefined for one of a server
export const findOwner = (serverId) =>
  serverId === SAVED
    ? savedParts
    : serverId
      ? withMessages(extensions.get()).find(({ parts }) => parts.messages.owns(serverId))?.parts
      : undefined;

// several values of plugins as one, `pick` finds the value and `join` makes one of all
export const useValues = (pick, join) => {
  const list = useExtensions();
  const values = useMemo(() => list.map(({ parts }) => pick(parts)).filter(Boolean), [list]);
  const last = useRef({ parts: null, joined: null });
  const subscribe = useCallback(
    (listener) => {
      const stops = values.map((value) => value.subscribe(listener));

      return () => stops.forEach((stop) => stop());
    },
    [values]
  );

  return useSyncExternalStore(subscribe, () => {
    const parts = values.map((value) => value.get());
    const { parts: before } = last.current;

    if (!before || before.length !== parts.length || before.some((part, i) => part !== parts[i])) {
      last.current = { parts, joined: join(parts) };
    }

    return last.current.joined;
  });
};

// like the servers of the app: { id, name, iconUrl }
export const useAccounts = () =>
  useValues(
    ({ messages }) => messages?.accounts,
    (lists) => lists.flat()
  );

// like `directMessages`
export const useConversations = () =>
  useValues(
    ({ messages }) => messages?.conversations,
    (all) => Object.assign({}, ...all)
  );
