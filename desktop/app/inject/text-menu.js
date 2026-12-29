// The right click on selected text and in text fields. The menu is a window of
// the app: only there can the user's own click be told from one of the page,
// which must not get at the clipboard by itself. Also used by the app's screens.

const TEXT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'number', '']);

const findField = (target) => {
  const field = target.closest('input, textarea, [contenteditable]');

  if (!field) {
    return null;
  }

  if (field instanceof HTMLInputElement && !TEXT_TYPES.has(field.type)) {
    return null;
  }

  return field;
};

const isEditable = (field) =>
  field.isContentEditable || (!field.readOnly && !field.disabled && 'value' in field);

// the selected text is under the mouse, not just anywhere on the page
const isOnSelection = ({ clientX, clientY }) => {
  const selection = window.getSelection();

  if (!selection || selection.isCollapsed || !selection.toString().trim()) {
    return false;
  }

  for (let index = 0; index < selection.rangeCount; index += 1) {
    for (const { left, right, top, bottom } of selection.getRangeAt(index).getClientRects()) {
      if (clientX >= left - 2 && clientX <= right + 2 && clientY >= top - 2 && clientY <= bottom + 2) {
        return true;
      }
    }
  }

  return false;
};

const hasSelection = (field) => {
  if (field.isContentEditable) {
    return !window.getSelection().isCollapsed;
  }

  // numbers and mail addresses do not tell
  return field.selectionStart === null || field.selectionStart !== field.selectionEnd;
};

const describe = (event) => {
  const { target } = event;

  if (!(target instanceof Element)) {
    return null;
  }

  const field = findField(target);

  if (field) {
    const canEdit = isEditable(field);
    const canCopy = field.type !== 'password' && hasSelection(field);

    return canEdit || canCopy ? { canCopy, canEdit } : null;
  }

  return isOnSelection(event) ? { canCopy: true, canEdit: false } : null;
};

const watchTextMenu = (open) => {
  // before the menus of the client, which has one on every message
  window.addEventListener(
    'contextmenu',
    (event) => {
      const menu = describe(event);

      if (menu) {
        event.preventDefault();
        event.stopImmediatePropagation();
        open(menu);
      }
    },
    true
  );
  // Sharkord's own menus, or none
  window.addEventListener('contextmenu', (event) => event.preventDefault());
};

if (window.__sharkordHost) {
  watchTextMenu((menu) => window.__sharkordHost.send('show_text_menu', menu));
  // only Windows tells the menu that something else was clicked
  window.addEventListener(
    'pointerdown',
    ({ button }) => button !== 2 && window.__sharkordHost.send('close_menu'),
    true
  );
  // the keys stay with the page when a system gives the menu none
  window.addEventListener(
    'keydown',
    ({ key }) => key === 'Escape' && window.__sharkordHost.send('close_menu'),
    true
  );
}
