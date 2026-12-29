// Menus of what has none otherwise. The menu is a window of the app and knows the
// actions by name, see ITEMS in menu.jsx. What they do stays here.

import { listen, send } from './app-bridge';

let tasks = {};

listen('menu-action', async ({ payload }) => {
  try {
    await tasks[payload]?.();
  } catch (error) {
    console.error(`menu: ${payload}`, error);
  }
});

// the app itself copies the text and the address, and opens the address
export const byApp = () => {};

// `menu` is { [action]: task }, `false` and the like are left out. `text` is for
// 'copy-text' and 'copy-name', `url` for 'open-link' and 'copy-link'
export const showMenu = (event, menu, { text = '', url = '' } = {}) => {
  // the app itself takes the text to the favourites as well
  const all = menu['copy-text'] && text.trim() ? { ...menu, 'save-text': byApp } : menu;
  const entries = Object.entries(all).filter(([, task]) => task);

  event.preventDefault();
  event.stopPropagation();

  if (entries.length > 0) {
    tasks = Object.fromEntries(entries);
    send('show_items_menu', { items: { actions: Object.keys(tasks), text, url } });
  }
};
