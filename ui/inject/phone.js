// A server's page on a phone. The client has a layout for small screens, this joins it with
// the app: the list of servers stands next to the list of channels, as in Discord, and a
// chat takes the whole screen. On anything it does not find it does nothing.

const host = window.__sharkordHost;

const SIDEBAR = '[data-testid="left-sidebar"]';
const CONVERSATION = 'data-app-conversation';
// the one above the chat, the menu of the server has the same picture
const MENU_BUTTON = 'main button:has(> svg.lucide-menu)';
const BACK =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m12 19-7-7 7-7M19 12H5'/%3E%3C/svg%3E\")";
const TOOLBAR_LOOK_MS = 50;
const TOOLBAR_LOOKS = 12;
const TOOLBAR_BUTTON = 'button:has(> svg.lucide-reply)';
const PREFERENCES_MS = 5_000;

const VIEW = '[data-testid="server-view"]';
const PANEL = '[data-testid="side-panel"]';
const LIST = 'data-app-list';
// what has to be out of the way of the list: the chat, and a thread or the chat of a call on top of it
const CHAT = `:is(${VIEW} > div > main, ${VIEW} > div > ${PANEL})`;
const MEMBERS = `${VIEW} > div > [data-open]:not([data-testid])`;
const SLIDE = '260ms cubic-bezier(0.2, 0, 0, 1)';

const isPhone = matchMedia('(max-width: 767px)');
const style = document.createElement('style');

/*
 * The page fills the screen and lets the list of servers of the app shine through on its left.
 * The list of channels stays where it is and the chat slides over both, so nothing but the
 * chat moves and nothing changes its width.
 */
style.textContent = `
  @media (max-width: 767px) {
    html:has(${VIEW}), html:has(${VIEW}) body, html:has(${VIEW}) #root, ${VIEW} {
      background: transparent !important;
    }
    ${SIDEBAR} {
      left: var(--app-rail) !important; right: auto !important; z-index: 0 !important;
      /* the width of the client is one that can not be overruled */
      width: 100% !important; max-width: calc(100% - var(--app-rail)) !important;
      translate: none !important; visibility: hidden; transition: visibility 0s 260ms !important;
    }
    html[${LIST}] ${SIDEBAR} { visibility: visible; transition: none !important; }
    ${CHAT} { transition: translate ${SLIDE}, visibility 0s !important; }
    ${VIEW} > div > main { z-index: 1; box-shadow: 0 0 1.5rem rgb(0 0 0 / 0.4); }
    html[${LIST}]:not([${CONVERSATION}]) ${CHAT} {
      translate: calc(100% + 1.5rem) 0; visibility: hidden;
      transition: translate ${SLIDE}, visibility 0s 260ms !important;
    }
    ${VIEW} > div > .fixed.inset-0.z-30[class~="md:hidden"] { display: none; }
    ${VIEW} > div > .fixed.inset-0.z-30 { left: var(--app-rail); }
    html:not([${LIST}]) ${VIEW} > div > .fixed.inset-0.z-30 { left: 0; }
    html[data-app-rail] ${MEMBERS} {
      width: calc(100% - var(--app-rail)) !important; max-width: none !important;
      transition: translate ${SLIDE} !important;
    }
    [${CONVERSATION}] ${MENU_BUTTON} > svg { display: none; }
    [${CONVERSATION}] ${MENU_BUTTON}::before {
      width: 1.25rem; height: 1.25rem; background: currentColor; content: '';
      mask: ${BACK} center / contain no-repeat;
    }
    [${CONVERSATION}] ${MENU_BUTTON} ~ * { display: none; }
    * { scrollbar-width: none !important; }

    /* they stay where they are for what they open, only out of sight */
    [data-app-folded] { position: absolute !important; right: 0.5rem; visibility: hidden; }
  }
  @media (min-width: 768px) { [data-app-more] { display: none !important; } }
  * { -webkit-tap-highlight-color: transparent; }
  html { overscroll-behavior: none; background-color: #0a0a0a; }
  body:has(> #root:empty) { background-color: #0a0a0a !important; }
`;

// how much of the page lies over the list of servers. nothing where that has a place of its own
const setRail = (width) => {
  document.documentElement?.style.setProperty('--app-rail', `${width}px`);
  document.documentElement?.toggleAttribute('data-app-rail', width > 0);
};

let rail = host.config.rail ?? 0;

host.on('rail', (width) => {
  rail = width;
  setRail(width);
});

// in a call the bar above the chat has more buttons than a phone has room for. all but the
// one for its chat go into a menu, the sheet of the app
const CALL_SETTINGS = 'button:has(> svg.lucide-settings)';
const CALL_CHAT = 'button:has(> svg.lucide-message-square)';
const MORE = 'data-app-more';
const FOLDED = 'data-app-folded';
const MORE_ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/></svg>';

const labelOf = (button) =>
  (button.getAttribute('aria-label') || button.title || button.textContent).trim().slice(0, 80);
const iconOf = (button) =>
  [...(button.querySelector('svg.lucide')?.classList ?? [])]
    .find((name) => name.startsWith('lucide-'))
    ?.slice('lucide-'.length) ?? null;

let folded = [];

const more = document.createElement('button');

more.type = 'button';
more.setAttribute(MORE, '');
more.setAttribute('aria-label', host.config.language?.startsWith('en') ? 'More' : 'Ещё');
more.style.cssText =
  'display:flex;order:99;align-items:center;justify-content:center;width:2.25rem;height:2.25rem;margin-inline:-0.5rem;color:var(--muted-foreground)';
more.innerHTML = MORE_ICON;
more.addEventListener('click', () => {
  folded = folded.filter((button) => button.isConnected);
  host.send('show_buttons_menu', {
    buttons: folded.map((button) => ({ label: labelOf(button), icon: iconOf(button) }))
  });
});

host.on('press-button', (index) => folded[index]?.isConnected && folded[index].click());

const foldButtons = () => {
  const bar = document.querySelector(`${VIEW} > div > main > div:first-child > div:last-child`);
  const isCall = isPhone.matches && !!bar?.querySelector(CALL_SETTINGS) && !!bar.querySelector(CALL_CHAT);
  // one without a name could not be told apart in a menu
  const next = isCall
    ? [...bar.querySelectorAll('button')].filter(
        (button) => button !== more && !button.matches(CALL_CHAT) && labelOf(button)
      )
    : [];

  folded.filter((button) => !next.includes(button)).forEach((button) => button.removeAttribute(FOLDED));
  next.filter((button) => !button.hasAttribute(FOLDED)).forEach((button) => button.setAttribute(FOLDED, ''));
  folded = next;

  if (!isCall) {
    more.remove();
  } else if (more.parentElement !== bar) {
    bar.append(more);
  }
};

// 'none' before the client is in, 'list' with the channels, 'chat' with anything else
const readPlace = () => {
  const sidebar = document.querySelector(SIDEBAR);

  if (!sidebar) {
    return 'none';
  }

  // the settings of the client cover all of it
  if (document.getElementById('portal')?.childElementCount > 0) {
    return 'chat';
  }

  return sidebar.classList.contains('translate-x-0') ? 'list' : 'chat';
};

let place;
let isLooking = false;

const look = () => {
  isLooking = false;

  // from the first moment, or the page is white while it loads
  if (!style.isConnected) {
    (document.head ?? document.documentElement)?.append(style);
    setRail(rail);
  }

  const next = readPlace();

  foldButtons();
  // also below what covers all of the page
  document.documentElement?.toggleAttribute(
    LIST,
    !!document.querySelector(SIDEBAR)?.classList.contains('translate-x-0')
  );

  if (next !== place) {
    place = next;
    host.send('page_place', { place });
  }
};

// not on an animation frame, there are none while the page is out of sight
const lookSoon = () => {
  if (!isLooking) {
    isLooking = true;
    queueMicrotask(look);
  }
};

new MutationObserver(lookSoon).observe(document, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ['class', 'style']
});

// what is folded away lies next to the screen
const isVisible = (element) =>
  [...(element?.getClientRects() ?? [])].some(({ left, right }) => right > 0 && left < innerWidth);
const findVisible = (selector) => [...document.querySelectorAll(selector)].find(isVisible);

const press = (element) => {
  element?.click();

  return !!element;
};

host.on('open-list', () => {
  if (isPhone.matches && readPlace() === 'chat') {
    press(findVisible(MENU_BUTTON));
  }
});

const escape = () => {
  const options = { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true };

  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', options));

  return true;
};

const LAYERS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], #portal > *, #imagePortal > *';

// the back button of the phone. `true` when there was something to go back from
window.__sharkordBack = () => {
  if (findVisible(LAYERS)) {
    return escape();
  }

  // the people on the right, and what else lies over the chat
  const shade = findVisible('.fixed.inset-0.z-30');

  if (shade) {
    return press(shade);
  }

  const panel = findVisible('[data-testid="side-panel"]');
  const close = [...(panel?.querySelectorAll('button:has(> svg.lucide-x)') ?? [])].find(isVisible);

  if (close) {
    return press(close);
  }

  if (!isPhone.matches || document.documentElement.hasAttribute(CONVERSATION)) {
    return false;
  }

  return readPlace() === 'chat' && press(findVisible(MENU_BUTTON));
};

// the client shows the buttons of a message a moment into a long press, and the menu of
// the app is made of those. so it waits for them
window.addEventListener(
  'contextmenu',
  (event) => {
    const { target, clientX, clientY } = event;

    if (!event.isTrusted || !(target instanceof Element)) {
      return;
    }

    // text fields keep the menu of the phone
    if (target.closest('input, textarea, [contenteditable="true"]')) {
      event.stopImmediatePropagation();

      return;
    }

    if (!target.closest('[data-testid="message-item"]')) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();

    const message = target.closest('[data-testid="message-item"]');

    const open = (looks) => {
      if (looks > 0 && !message.querySelector(TOOLBAR_BUTTON)) {
        setTimeout(open, TOOLBAR_LOOK_MS, looks - 1);

        return;
      }

      const own = new MouseEvent('contextmenu', { clientX, clientY, bubbles: true, cancelable: true });

      // the client calls this while it shows the buttons, and there would be no menu
      own.preventDefault = () => {};
      target.dispatchEvent(own);
    };

    open(TOOLBAR_LOOKS);
  },
  true
);

// a file the page made itself has no address the app could load
const saveOwn = async (link) => {
  const blob = await (await fetch(link.href)).blob();
  const bytes = new Uint8Array(await blob.arrayBuffer());

  await window.__TAURI_INTERNALS__.invoke('save_file', bytes, {
    headers: { name: link.download || 'file', type: blob.type }
  });
};

const isOwnFile = (link) => link?.hasAttribute('download') && link.href.startsWith('blob:');

const save = (link) =>
  saveOwn(link).catch((error) => console.warn('[sharkord app] could not save', error));

const { click } = HTMLElement.prototype;

HTMLAnchorElement.prototype.click = function clickLink() {
  if (isOwnFile(this)) {
    save(this);
  } else {
    click.call(this);
  }
};

window.addEventListener(
  'click',
  (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[download]') : null;

    if (event.isTrusted && isOwnFile(link)) {
      event.preventDefault();
      save(link);
    }
  },
  true
);

// what the app needs to go on without the page: the login, and what to tell about
const TOKEN = 'sharkord-auto-login-token';
const SESSION_TOKEN = 'sharkord-token';
// tells kept-session.js not to sign in again when the page is loaded anew
const LEFT = 'sharkord-app-has-left';

const readFlag = (name, isOn) => {
  const value = localStorage.getItem(name);

  return value === null ? isOn : value === 'true';
};

const readMuted = () => {
  try {
    const ids = JSON.parse(localStorage.getItem('sharkord-muted-channel-ids'));

    return Array.isArray(ids) ? ids.filter(Number.isInteger) : [];
  } catch {
    return [];
  }
};

let reported;
// whoever signs out has just touched something, or did a moment ago and is still connected
const JUST_NOW_MS = 1_500;
const TOUCH_MS = 15_000;
let hasLeft = false;
let touchedAt = -Infinity;

window.addEventListener(
  'pointerdown',
  ({ isTrusted }) => {
    if (isTrusted) {
      touchedAt = performance.now();
    }
  },
  true
);

const { removeItem } = Storage.prototype;

Storage.prototype.removeItem = function remove(name) {
  if (this === localStorage && name === TOKEN && this.getItem(TOKEN)) {
    const { connected } = window.__sharkordClient.getStore()?.getState().server ?? {};

    hasLeft = performance.now() - touchedAt < (connected ? TOUCH_MS : JUST_NOW_MS);

    if (hasLeft) {
      sessionStorage.setItem(LEFT, 'true');
    }
  }

  removeItem.call(this, name);
};

const report = () => {
  // after signing out the one of the session is still there for a moment
  const token =
    localStorage.getItem(TOKEN) ?? (hasLeft ? null : sessionStorage.getItem(SESSION_TOKEN));

  if (token) {
    hasLeft = false;
    sessionStorage.removeItem(LEFT);
  }

  const value = {
    token,
    // what the user chose. the login itself is put aside while the connection is gone
    isKept: readFlag('sharkord-auto-login', true),
    hasLeft,
    all: readFlag('sharkord-browser-notifications', true),
    mentions: readFlag('sharkord-browser-notifications-for-mentions', false),
    direct: readFlag('sharkord-browser-notifications-for-dms', true),
    replies: readFlag('sharkord-browser-notifications-for-replies', true),
    muted: readMuted()
  };
  const text = JSON.stringify(value);

  if (text !== reported) {
    reported = text;
    host.send('page_session', { value });
  }
};

try {
  // nobody wants to type a password every time the app was closed
  if (localStorage.getItem('sharkord-auto-login') === null) {
    localStorage.setItem('sharkord-auto-login', 'true');
  }

  // the channels come first on a phone
  if (localStorage.getItem('sharkord-start-on-channel-list') === null) {
    localStorage.setItem('sharkord-start-on-channel-list', 'true');
  }
} catch (error) {
  console.warn('[sharkord app] no storage', error);
}

host.on('report', report);
setInterval(report, PREFERENCES_MS);
document.addEventListener('visibilitychange', report);
window.__sharkordClient.waitForStore().then((store) => {
  let wasConnected = false;

  store.subscribe(() => {
    const { connected } = store.getState().server;

    if (connected !== wasConnected) {
      wasConnected = connected;
      hasLeft &&= !connected;
      report();
    }
  });
});
lookSoon();
