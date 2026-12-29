// Closing and deleting a conversation of a server, see app/inject/direct-messages.js.
// Those of plugins do this themselves.

import { toast } from 'sonner';
import { askPage } from '../app-bridge';
import { requestConfirmation } from '../sharkord/dialogs';
import { isSameMember, toKey } from './contacts';
import { selection } from './selection';

// the page of a server covers what is right of the list
const PLACE = { position: 'bottom-left' };

const erasing = new Set();

const leave = (chat) => {
  if (selection.get() && isSameMember(selection.get(), chat)) {
    selection.set(null);
  }
};

const fail = (t, error, id) => {
  console.error('messages:', error);
  toast.error(t('failed', { reason: String(error?.message ?? error) }), { ...PLACE, id });
};

const close = async (chat) => {
  await askPage(chat.serverId, 'close', { channelId: chat.channelId });
  leave(chat);
};

// it comes back with the next message, as in Sharkord itself
export const closeChat = async (t, chat) => {
  try {
    await close(chat);
  } catch (error) {
    fail(t, error);
  }
};

const confirm = async (t, chat) => {
  const open = selection.get();

  // the page would cover the question
  selection.set(null);

  const isConfirmed = await requestConfirmation({
    title: t('eraseChatTitle', { name: chat.name }),
    message: t('eraseChatSure'),
    confirmLabel: t('erase'),
    cancelLabel: t('cancel'),
    variant: 'danger'
  });

  // unless another one was opened meanwhile
  if (open && !selection.get() && !(isConfirmed && isSameMember(open, chat))) {
    selection.set(open);
  }

  return isConfirmed;
};

export const eraseChat = async (t, chat) => {
  const key = toKey(chat);

  if (erasing.has(key) || !(await confirm(t, chat))) {
    return;
  }

  erasing.add(key);

  const id = toast.loading(t('eraseChatRuns', { count: 0 }), PLACE);

  try {
    for (;;) {
      const answer = await askPage(chat.serverId, 'erase', { channelId: chat.channelId });

      if (answer === true) {
        break;
      }

      if (typeof answer !== 'number') {
        throw new Error('no answer');
      }

      toast.loading(t('eraseChatRuns', { count: answer }), { ...PLACE, id });
    }

    await close(chat);
    toast.success(t('eraseChatDone'), { ...PLACE, id });
  } catch (error) {
    fail(t, error, id);
  } finally {
    erasing.delete(key);
  }
};
