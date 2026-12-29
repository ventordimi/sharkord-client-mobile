// The dialogs of the plugin screens. The client keeps the open one in its store.

import { ConfirmActionDialog } from '@/components/dialogs/confirm-action';
import { PluginInstallConfirmDialog } from '@/components/dialogs/plugin-install-confirm';
import { PluginVersionsDialog } from '@/components/dialogs/plugin-versions';
import { useSyncExternalStore } from 'react';

export const Dialog = {
  CONFIRM_ACTION: 'confirm-action',
  PLUGIN_INSTALL_CONFIRM: 'plugin-install-confirm',
  PLUGIN_VERSIONS: 'plugin-versions'
};

const COMPONENTS = {
  [Dialog.CONFIRM_ACTION]: ConfirmActionDialog,
  [Dialog.PLUGIN_INSTALL_CONFIRM]: PluginInstallConfirmDialog,
  [Dialog.PLUGIN_VERSIONS]: PluginVersionsDialog
};

const listeners = new Set();
let open = null;

const show = (next) => {
  open = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);

  return () => listeners.delete(listener);
};

export const openDialog = (dialog, props) => show({ dialog, props, key: Date.now() });
export const closeDialogs = () => show(null);
export const useDialogInfo = () => ({
  isOpen: useSyncExternalStore(subscribe, () => open) !== null
});

export const requestConfirmation = (texts) =>
  new Promise((resolve) => {
    const answer = (isConfirmed) => () => {
      closeDialogs();
      resolve(isConfirmed);
    };

    openDialog(Dialog.CONFIRM_ACTION, {
      ...texts,
      onConfirm: answer(true),
      onCancel: answer(false)
    });
  });

export const Dialogs = () => {
  const current = useSyncExternalStore(subscribe, () => open);

  if (!current) {
    return null;
  }

  const Component = COMPONENTS[current.dialog];
  // a dialog that opens the next one must not close that as well
  const close = () => open === current && closeDialogs();

  return <Component key={current.key} isOpen close={close} {...current.props} />;
};
