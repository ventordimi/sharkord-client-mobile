// The conversation that is open in the messages, also from outside of them.

import { createValue } from '../app-bridge';

// { serverId, userId }
export const selection = createValue(null);

export const openChat = ({ serverId, userId }) => selection.set({ serverId, userId });
